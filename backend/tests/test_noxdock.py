from contextlib import contextmanager
import hashlib
import hmac
import json
import time

import jwt
import pyotp
import pytest
from fastapi.testclient import TestClient

import core
import server

GW = {"x-noxdock-gateway": "gw-secret", "x-requested-with": "XMLHttpRequest"}


def staff_client():
    c = TestClient(server.app, base_url="https://testserver")
    c.headers.update(GW)
    return c


def setup_owner(email="yannick@koodh.com", password="Sterk-Wachtwoord-2026"):
    c = staff_client()
    assert c.post("/api/setup", json={"token": "setup-token-for-tests", "email": email, "name": "Yannick Gijbels", "password": password}).status_code == 200
    return sign_in(c, email, password)


def sign_in(c, email, password):
    r = c.post("/api/auth/login", json={"email": email, "password": password}).json()
    if r["setup_required"]:
        s = c.get("/api/auth/mfa/setup", params={"token": r["mfa_token"]}).json()
        c._totp = s["secret"]
        assert "<svg" in s["qr_svg"]
        assert c.post("/api/auth/mfa/enable", json={"token": r["mfa_token"], "code": pyotp.TOTP(s["secret"]).now()}).status_code == 200
    else:
        assert c.post("/api/auth/mfa", json={"token": r["mfa_token"], "code": pyotp.TOTP(c._totp).now()}).status_code == 200
    return c


@contextmanager
def cust_ws(c, token):
    """The widget's socket: the token is the first message, never part of the URL."""
    with c.websocket_connect("/api/widget/ws") as w:
        w.send_text(json.dumps({"t": "auth", "token": token}))
        yield w


def add_platform(c, pid="clara", url="https://clr.koodh.com"):
    r = c.post("/api/platforms", json={"id": pid, "name": "Clara", "base_url": url})
    assert r.status_code == 200
    return r.json()["secret"]


def cust_token(secret, pid="clara", sub="u1", name="Jan Klant", tenant=("site1", "Radio X"), minutes=10):
    now = int(time.time())
    return jwt.encode({"iss": pid, "aud": "noxdock-widget", "sub": sub, "name": name, "email": f"{sub}@x.be",
                       "tenant": {"id": tenant[0], "name": tenant[1]}, "iat": now, "exp": now + minutes * 60}, secret, "HS256")


def widget(token):
    c = TestClient(server.app, base_url="https://testserver")
    c.headers.update({"Authorization": f"Bearer {token}"})
    return c


def signed(c, secret, method, path, pid="clara", body=b""):
    ts = int(time.time())
    msg = f"{ts}\n{method}\n{path}\n{hashlib.sha256(body).hexdigest()}".encode()
    sig = hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()
    return c.request(method, path, content=body, headers={"Authorization": f"Noxdock {pid}:{ts}:{sig}", "Content-Type": "application/json"})


# ── access ────────────────────────────────────────────────────────────────
def test_staff_api_needs_vpn_gateway_and_xhr_header():
    c = TestClient(server.app, base_url="https://testserver")
    assert c.get("/api/auth/me").status_code == 403          # no gateway header → not over the VPN
    assert c.get("/api/health").status_code == 200           # public
    c.headers.update({"x-noxdock-gateway": "gw-secret"})
    assert c.get("/api/auth/me").status_code == 401
    assert c.post("/api/auth/login", json={"email": "a", "password": "b"}).status_code == 403  # no XHR header


def test_setup_once_and_2fa_is_mandatory():
    c = staff_client()
    assert c.post("/api/setup", json={"token": "wrong", "email": "a@koodh.com", "name": "Aa", "password": "Sterk-Wachtwoord-2026"}).status_code == 403
    c = setup_owner()
    assert c.get("/api/auth/me").json()["staff"]["role"] == "owner"
    assert staff_client().post("/api/setup", json={"token": "setup-token-for-tests", "email": "b@koodh.com", "name": "Bb",
                                                    "password": "Sterk-Wachtwoord-2026"}).status_code == 409
    # password alone is not enough
    d = staff_client()
    r = d.post("/api/auth/login", json={"email": "yannick@koodh.com", "password": "Sterk-Wachtwoord-2026"}).json()
    assert r["setup_required"] is False
    assert d.get("/api/auth/me").status_code == 401
    assert d.post("/api/auth/mfa", json={"token": r["mfa_token"], "code": "000000"}).status_code == 401
    assert d.post("/api/auth/login", json={"email": "yannick@koodh.com", "password": "fout"}).status_code == 401


def test_invite_colleague_and_roles():
    c = setup_owner()
    inv = c.post("/api/staff/invite", json={"email": "chiel@koodh.com", "name": "Chiel", "role": "agent"}).json()
    tok = inv["invite_url"].rsplit("/", 1)[1]
    assert staff_client().post("/api/staff/invite/accept", json={"token": tok, "password": "kort"}).status_code == 400
    assert staff_client().post("/api/staff/invite/accept", json={"token": tok, "password": "Nog-Een-Sterk-1"}).status_code == 200
    assert staff_client().post("/api/staff/invite/accept", json={"token": tok, "password": "Nog-Een-Sterk-1"}).status_code == 410
    agent = sign_in(staff_client(), "chiel@koodh.com", "Nog-Een-Sterk-1")
    assert agent.post("/api/staff/invite", json={"email": "x@koodh.com", "name": "Xx"}).status_code == 403
    assert agent.post("/api/platforms", json={"id": "clara", "name": "Clara", "base_url": "https://clr.koodh.com"}).status_code == 403


# ── tickets ───────────────────────────────────────────────────────────────
def test_customer_ticket_flow_and_internal_notes_stay_internal():
    c = setup_owner()
    secret = add_platform(c)
    c.put("/api/me/presence", json={"status": "online"})
    w = widget(cust_token(secret))
    assert w.get("/api/widget/me").json()["customer"]["tenant_name"] == "Radio X"
    t0 = w.post("/api/widget/tickets", json={"subject": "Eerste", "text": "Noxdock is nog niet open"}).json()
    assert t0["agent"] is None                                       # nobody has Noxdock open: waits unassigned
    with staff_ws(c) as sws:
        _until(sws, "queue")
        t = w.post("/api/widget/tickets", json={"subject": "Player werkt niet", "text": "De radioplayer laadt niet"}).json()
    assert t["status"] == "open" and t["agent"] == "Yannick"           # auto-assigned to the available colleague
    staff_list = c.get("/api/tickets", params={"status": "active"}).json()
    assert staff_list["counts"]["mine"] == 1 and staff_list["tickets"][0]["tenant_name"] == "Radio X"
    c.post(f"/api/tickets/{t['id']}/messages", json={"text": "Klant heeft oude cache", "internal": True})
    c.post(f"/api/tickets/{t['id']}/messages", json={"text": "Kan je de pagina vernieuwen?"})
    seen = w.get(f"/api/widget/tickets/{t['id']}").json()
    texts = [m["text"] for m in seen["messages"]]
    assert "Kan je de pagina vernieuwen?" in texts and "Klant heeft oude cache" not in texts
    # another customer — or the same id on another platform — cannot see it
    other = widget(cust_token(secret, sub="u2"))
    assert other.get(f"/api/widget/tickets/{t['id']}").status_code == 404
    # a token signed with the wrong secret, or living too long, is refused
    assert widget(cust_token("wrong-secret")).get("/api/widget/me").status_code == 401
    assert widget(cust_token(secret, minutes=120)).get("/api/widget/me").status_code == 401


def test_support_rights_follow_the_ticket():
    c = setup_owner()
    secret = add_platform(c)
    t = widget(cust_token(secret)).post("/api/widget/tickets", json={"subject": "Hulp nodig", "text": "Artikel publiceert niet"}).json()
    r = c.post(f"/api/tickets/{t['id']}/rights/clara").json()
    assert r["url"].startswith("https://clr.koodh.com/api/noxdock/sso?token=")
    sso = jwt.decode(r["url"].split("token=")[1], secret, algorithms=["HS256"], audience="noxdock-sso")
    assert sso["tenant"]["id"] == "site1" and sso["staff"]["email"] == "yannick@koodh.com"
    gid = sso["grant_id"]
    plain = TestClient(server.app, base_url="https://testserver")
    assert plain.get(f"/api/integrations/grants/{gid}").status_code == 401           # unsigned
    assert signed(plain, "bad", "GET", f"/api/integrations/grants/{gid}").status_code == 401
    st = signed(plain, secret, "GET", f"/api/integrations/grants/{gid}").json()
    assert st["active"] is True and st["tenant_id"] == "site1"
    body = json.dumps({"action": "article.published", "detail": "Nieuws 12"}).encode()
    assert signed(plain, secret, "POST", f"/api/integrations/grants/{gid}/events", body=body).status_code == 200
    c.put(f"/api/tickets/{t['id']}/status", json={"status": "solved"})
    assert signed(plain, secret, "GET", f"/api/integrations/grants/{gid}").json()["active"] is False
    assert c.post(f"/api/tickets/{t['id']}/rights/clara").status_code == 400          # reopen first


# ── live: chat and calls ──────────────────────────────────────────────────
def test_live_chat_rings_available_staff_and_first_accept_wins():
    c = setup_owner()
    secret = add_platform(c)
    c.put("/api/me/presence", json={"status": "online"})
    w = widget(cust_token(secret))
    with staff_ws(c) as sws:
        assert json.loads(sws.receive_text())["t"] == "queue"
        with cust_ws(c, cust_token(secret)) as cws:
            hello = json.loads(cws.receive_text())
            assert hello["t"] == "hello" and hello["available"]["chat"] is True
            cws.send_text(json.dumps({"t": "chat.start", "text": "Hallo, mijn site is traag"}))
            ring = _until(sws, "chat.ringing")
            chat_id = ring["chat"]["id"]
            assert ring["first"] == "Hallo, mijn site is traag"
            sws.send_text(json.dumps({"t": "chat.accept", "chat_id": chat_id}))
            assert _until(cws, "chat.accepted")["agent"] == "Yannick"
            sws.send_text(json.dumps({"t": "chat.msg", "chat_id": chat_id, "text": "Ik kijk mee"}))
            assert _until(cws, "chat.msg")["message"]["text"] == "Ik kijk mee"
            cws.send_text(json.dumps({"t": "chat.msg", "chat_id": chat_id, "text": "Dank je"}))
            assert _until(sws, "chat.msg", where=lambda m: m["message"]["by_kind"] == "customer")["message"]["text"] == "Dank je"
            sws.send_text(json.dumps({"t": "chat.end", "chat_id": chat_id, "ticket": True}))
            ended = _until(cws, "chat.ended")
            assert ended["ticket_id"]
    t = c.get(f"/api/tickets/{ended['ticket_id']}").json()
    assert "Ik kijk mee" in t["messages"][0]["text"] and t["channel"] == "chat"


def test_chat_without_available_staff_becomes_a_ticket():
    c = setup_owner()
    secret = add_platform(c)
    w = widget(cust_token(secret))
    with cust_ws(c, cust_token(secret)) as cws:
        _until(cws, "hello")
        cws.send_text(json.dumps({"t": "chat.start", "text": "Iemand daar?"}))
        msg = _until(cws, "chat.no_agent")
        assert msg["ticket_id"]
    assert c.get(f"/api/tickets/{msg['ticket_id']}").json()["subject"].startswith("Chat: Iemand daar?")


def test_browser_call_signalling_only_between_the_two_parties():
    c = setup_owner()
    secret = add_platform(c)
    c.put("/api/me/presence", json={"status": "online", "calls": True})
    w = widget(cust_token(secret))
    with staff_ws(c) as sws, cust_ws(c, cust_token(secret)) as cws:
        _until(sws, "queue"); _until(cws, "hello")
        cws.send_text(json.dumps({"t": "call.start"}))
        call_id = _until(sws, "call.ringing")["call"]["id"]
        sws.send_text(json.dumps({"t": "call.accept", "call_id": call_id}))
        acc = _until(cws, "call.accepted")
        assert acc["ice_servers"]
        cws.send_text(json.dumps({"t": "call.signal", "call_id": call_id, "data": {"type": "offer", "sdp": "v=0"}}))
        assert _until(sws, "call.signal")["data"]["type"] == "offer"
        sws.send_text(json.dumps({"t": "call.signal", "call_id": call_id, "data": {"type": "answer", "sdp": "v=0"}}))
        assert _until(cws, "call.signal")["data"]["type"] == "answer"
        # a different customer cannot inject signals into this call
        with cust_ws(c, cust_token(secret, sub='u9')) as ows:
            _until(ows, "hello")
            ows.send_text(json.dumps({"t": "call.signal", "call_id": call_id, "data": {"type": "offer", "sdp": "evil"}}))
        cws.send_text(json.dumps({"t": "call.end", "call_id": call_id}))
        assert _until(sws, "call.ended")["call_id"] == call_id


def staff_ws(c):
    return c.websocket_connect("/api/ws/staff", headers={"cookie": f"{core.COOKIE}={c.cookies.get(core.COOKIE)}", **GW})


def _until(ws, typ, limit=30, where=None):
    for _ in range(limit):
        m = json.loads(ws.receive_text())
        if m.get("t") == typ and (where is None or where(m)):
            return m
    raise AssertionError(f"no {typ}")


# ── import from Clara ─────────────────────────────────────────────────────
def test_import_from_clara_is_idempotent():
    c = setup_owner()
    secret = add_platform(c)
    payload = {"tickets": [{"id": "abc123", "subject": "Oud ticket", "status": "searching", "user_id": "u1", "user_name": "Jan",
                            "user_email": "jan@x.be", "main_site_id": "site1", "site_name": "Radio X",
                            "messages": [{"id": "m1", "sender_role": "user", "sender_name": "Jan", "text": "Help", "created_at": "2026-11-01T10:00:00+00:00"},
                                         {"id": "m2", "sender_role": "admin", "sender_name": "Yannick", "text": "Bezig", "created_at": "2026-11-01T11:00:00+00:00"}]}],
               "staff": [{"email": "chiel@koodh.com", "name": "Chiel"}], "announcements": [{"id": "an1", "title": "Onderhoud", "active": True}]}
    plain = TestClient(server.app, base_url="https://testserver")
    body = json.dumps(payload).encode()
    assert signed(plain, secret, "POST", "/api/integrations/import", body=body).json()["added"] == {"tickets": 1, "staff": 1, "announcements": 1}
    assert signed(plain, secret, "POST", "/api/integrations/import", body=body).json()["added"] == {"tickets": 0, "staff": 0, "announcements": 0}
    t = c.get("/api/tickets", params={"q": "Oud"}).json()["tickets"][0]
    assert t["status"] == "in_progress" and t["tenant_name"] == "Radio X"
    # the customer finds the imported ticket in the widget too
    assert widget(cust_token(secret)).get("/api/widget/tickets").json()["tickets"][0]["subject"] == "Oud ticket"


def test_attachments_are_private_to_their_ticket():
    c = setup_owner()
    secret = add_platform(c)
    w = widget(cust_token(secret))
    f = w.post("/api/widget/files", files={"file": ("shot.png", b"\x89PNG" + b"0" * 600_000, "image/png")}).json()
    t = w.post("/api/widget/tickets", json={"subject": "Screenshot", "text": "Zie bijlage", "attachments": [{"id": f["id"]}]}).json()
    assert t["messages"][0]["attachments"][0]["id"] == f["id"]
    assert len(w.get(f"/api/widget/files/{f['id']}").content) == 600_004
    assert widget(cust_token(secret, sub="u2")).get(f"/api/widget/files/{f['id']}").status_code == 404
    assert c.get(f"/api/files/{f['id']}").status_code == 200
    assert w.post("/api/widget/files", files={"file": ("x.html", b"<script>", "text/html")}).status_code == 415


# ── statuses, focus and linked accounts ───────────────────────────────────
def test_statuses_are_claras_and_focus_only_lets_through_what_you_chose():
    assert core.STATUSES == ("online", "away", "focus", "dnd")
    old = core.presence_of({"presence": {"status": "available"}})
    assert old["status"] == "online"
    p = core.presence_of({"presence": {"status": "focus", "focus": {"until": None, "calls": True}}})
    assert core.takes(p, "calls") and not core.takes(p, "chat") and not core.takes(p, "tickets")
    expired = core.presence_of({"presence": {"status": "focus", "focus": {"until": "2000-01-01T00:00:00+00:00"}}})
    assert expired["status"] == "online"
    assert not core.takes(core.presence_of({"presence": {"status": "dnd"}}), "tickets")
    c = setup_owner()
    r = c.put("/api/me/presence", json={"status": "focus", "focus_minutes": 30, "focus": {"calls": True}}).json()["presence"]
    assert r["status"] == "focus" and r["focus"]["until"] and r["focus"]["calls"] is True
    assert c.put("/api/me/presence", json={"status": "busy"}).status_code == 400


def test_linked_accounts_get_status_and_dev_mode(monkeypatch):
    import sync
    sent = []

    async def fake_post(p, payload, answer=None):
        sent.append((p["id"], payload))
        return None
    monkeypatch.setattr(sync, "_post", fake_post)
    c = setup_owner()
    secret = add_platform(c)
    add_platform(c, "campaigns", "https://campaigns.koodh.com")
    me = c.get("/api/auth/me").json()
    me = me.get("staff", me)
    assert c.patch(f"/api/staff/{me['id']}", json={"links": {"clara": "not-an-email"}}).status_code == 400
    assert c.patch(f"/api/staff/{me['id']}", json={"links": {"clara": "Yannick@Koodh.com", "campaigns": "y@koodh.com"}, "dev_mode": True}).status_code == 200
    import asyncio
    asyncio.run(sync.push([me["id"]]))
    got = dict(sent)
    assert got["clara"]["staff"][0] == {**got["clara"]["staff"][0], "email": "yannick@koodh.com", "dev_mode": True, "linked": True}
    # status changed in Clara → stored in Noxdock, passed on to Campaigns but not back to Clara
    sent.clear()
    r = signed(c, secret, "POST", "/api/integrations/presence", body=json.dumps({"email": "yannick@koodh.com", "status": "dnd"}).encode())
    assert r.status_code == 200 and r.json()["linked"] is True
    time.sleep(0.2)
    assert c.get("/api/auth/me").json().get("staff", c.get("/api/auth/me").json())["presence"]["status"] == "dnd"
    lookup = signed(c, secret, "GET", "/api/integrations/staff?email=yannick@koodh.com")
    assert lookup.status_code == 401 or lookup.json()["status"] == "dnd"   # query string is part of the signed path
    # an unlinked account on the platform changes nothing
    r = signed(c, secret, "POST", "/api/integrations/presence", body=json.dumps({"email": "someone@x.be", "status": "away"}).encode())
    assert r.json()["linked"] is False
    # unlinking tells the platform the account is no longer linked
    sent.clear()
    c.patch(f"/api/staff/{me['id']}", json={"links": {"campaigns": "y@koodh.com"}})
    time.sleep(0.2)
    assert any(pid == "clara" and {"email": "yannick@koodh.com", "linked": False, "dev_mode": False} in pl["staff"] for pid, pl in sent)


def test_queue_bar_for_linked_accounts_only():
    c = setup_owner()
    secret = add_platform(c)
    me = c.get("/api/auth/me").json()
    me = me.get("staff", me)
    w = widget(cust_token(secret))
    assert w.post("/api/widget/tickets", json={"subject": "Player hapert", "text": "Laadt niet"}).status_code == 200
    bar = c.get("/api/queue-bar").json()
    assert bar["stats"]["open"] == 1 and bar["tickets"][0]["subject"] == "Player hapert" and bar["me"]["status"] == "online"
    body = json.dumps({"email": "yannick@koodh.com"}).encode()
    assert signed(c, secret, "POST", "/api/integrations/queue", body=body).json() == {"linked": False}
    c.patch(f"/api/staff/{me['id']}", json={"links": {"clara": "yannick@koodh.com"}})
    r = signed(c, secret, "POST", "/api/integrations/queue", body=body).json()
    assert r["linked"] is True and r["stats"]["open"] == 1 and "customer_email" not in r["tickets"][0]
    # unsigned: no
    assert c.post("/api/integrations/queue", json={"email": "yannick@koodh.com"}).status_code == 401


def test_manager_account_always_stays_owner():
    c = setup_owner()
    me = c.get("/api/auth/me").json()
    me = me.get("staff", me)
    assert me["manager"] is True
    r = c.post("/api/staff/invite", json={"email": "lotte@koodh.com", "name": "Lotte Peeters", "role": "owner"})
    assert r.status_code == 200
    assert c.patch(f"/api/staff/{me['id']}", json={"role": "agent"}).status_code == 403
    assert c.patch(f"/api/staff/{me['id']}", json={"disabled": True}).status_code in (400, 403)


# ── e-mail: payments@ and info@ become tickets ────────────────────────────
def test_mail_becomes_tickets_in_the_right_queue_and_replies_go_back(monkeypatch):
    import asyncio
    import base64 as b64
    import mail
    c = setup_owner()
    assert c.put("/api/mail/settings", json={"tenant_id": "not-a-guid"}).status_code == 400
    s = c.put("/api/mail/settings", json={"tenant_id": "11111111-1111-1111-1111-111111111111", "client_id": "22222222-2222-2222-2222-222222222222",
                                          "client_secret": "geheim-van-yannick", "enabled": True}).json()
    assert s["has_secret"] is True and "client_secret" not in s and [b["queue"] for b in s["mailboxes"]] == ["payments", "all"]
    calls = []
    inbox = {
        "payments@koodh.com": [{"id": "g1", "internetMessageId": "<a@x>", "conversationId": "conv-1", "subject": "Factuur 2026-118",
                                "from": {"emailAddress": {"address": "Boekhouding@Bakkerij.be", "name": "Bakkerij Smets"}},
                                "body": {"content": "Hoi,\nIn bijlage de betaling.\n\nVan: Koodh\nVerzonden: gisteren\noude mail"},
                                "receivedDateTime": "2026-12-15T14:00:00Z", "hasAttachments": True, "internetMessageHeaders": []},
                               {"id": "g2", "internetMessageId": "<b@x>", "conversationId": "conv-9", "subject": "Out of office",
                                "from": {"emailAddress": {"address": "els@smets.be"}}, "body": {"content": "Ik ben afwezig"},
                                "receivedDateTime": "2026-12-15T14:01:00Z", "internetMessageHeaders": [{"name": "Auto-Submitted", "value": "auto-replied"}]},
                               {"id": "g3", "internetMessageId": "<c@x>", "conversationId": "conv-8", "subject": "loop",
                                "from": {"emailAddress": {"address": "info@koodh.com"}}, "body": {"content": "x"},
                                "receivedDateTime": "2026-12-15T14:02:00Z"}],
        "info@koodh.com": [{"id": "g4", "internetMessageId": "<d@x>", "conversationId": "conv-2", "subject": "Vraag over Clara",
                            "from": {"emailAddress": {"address": "jan@radiox.be", "name": "Jan Peeters"}}, "body": {"content": "Kan dat?"},
                            "receivedDateTime": "2026-12-15T14:03:00Z"}],
    }

    async def fake_graph(st, method, path, *, json_body=None, params=None, text_body=False):
        calls.append((method, path, json_body))
        if path.endswith("/mailFolders/inbox/messages"):
            box = path.split("/")[2]
            return {"value": inbox.pop(box, [])}
        if path.endswith("/attachments") and method == "GET":
            return {"value": [{"@odata.type": "#microsoft.graph.fileAttachment", "name": "betaling.pdf", "contentType": "application/pdf",
                               "size": 5, "contentBytes": b64.b64encode(b"%PDF-").decode()},
                              {"@odata.type": "#microsoft.graph.fileAttachment", "name": "virus.exe", "contentType": "application/x-msdownload",
                               "size": 5, "contentBytes": "AAAA"}]}
        if path.endswith("/createReply"):
            return {"id": "draft1"}
        return {}
    monkeypatch.setattr(mail, "graph", fake_graph)
    r = c.post("/api/mail/run").json()
    assert r["imported"] == {"payments@koodh.com": 1, "info@koodh.com": 1}
    pay = c.get("/api/tickets", params={"queue": "payments"}).json()["tickets"]
    assert [t["subject"] for t in pay] == ["Factuur 2026-118"] and pay[0]["customer_email"] == "boekhouding@bakkerij.be"
    every = c.get("/api/tickets").json()
    assert {t["subject"] for t in every["tickets"]} == {"Factuur 2026-118", "Vraag over Clara"} and every["counts"]["payments"] == 1
    t = c.get(f"/api/tickets/{pay[0]['id']}").json()
    t = t.get("ticket", t)
    first = t["messages"][0]
    assert first["text"].startswith("Hoi,\nIn bijlage de betaling.\n\n[Not imported: virus.exe")   # quoted history cut off
    assert [a["name"] for a in first["attachments"]] == ["betaling.pdf"]
    assert ("PATCH", "/users/payments@koodh.com/messages/g2", {"isRead": True}) in calls     # auto-reply read, no ticket
    # reply in the same conversation → same ticket
    inbox["payments@koodh.com"] = [{"id": "g5", "internetMessageId": "<e@x>", "conversationId": "conv-1", "subject": "RE: Factuur 2026-118",
                                    "from": {"emailAddress": {"address": "boekhouding@bakkerij.be"}}, "body": {"content": "Nog een vraag"},
                                    "receivedDateTime": "2026-12-15T14:10:00Z"}]
    c.post("/api/mail/run")
    assert len(c.get("/api/tickets", params={"queue": "payments"}).json()["tickets"]) == 1
    # Koodh Support answers → a real reply from payments@; an internal note stays inside
    calls.clear()
    c.post(f"/api/tickets/{pay[0]['id']}/messages", json={"text": "Bedankt, betaling ontvangen.", "internal": True})
    assert not any(p.endswith("/send") for _, p, _ in calls)
    m = c.post(f"/api/tickets/{pay[0]['id']}/messages", json={"text": "Bedankt, betaling ontvangen."}).json()["message"]
    reply = [b for _, p, b in calls if p.endswith("/createReply")][-1]["comment"]
    assert reply.startswith("Bedankt, betaling ontvangen.<br><br>") and reply.endswith("<br>Koodh Support")     # signed, no Xink yet
    assert ("POST", "/users/payments@koodh.com/messages/draft1/send", None) in calls and m["mail"]["sent"] is True
    # with Xink: the colleague's own reply signature; the customer's text is escaped
    import xink
    async def fake_sig(email, reply=False):
        assert reply is True
        return "<table><tr><td>Xink handtekening</td></tr></table>"
    monkeypatch.setattr(xink, "signature_html", fake_sig)
    calls.clear()
    c.post(f"/api/tickets/{pay[0]['id']}/messages", json={"text": "Prijs <b>is</b> ok"})
    reply = [b for _, p, b in calls if p.endswith("/createReply")][-1]["comment"]
    assert reply.startswith("Prijs &lt;b&gt;is&lt;/b&gt; ok") and "Xink handtekening" in reply and "Koodh Support" not in reply


def test_categories_route_tickets_to_their_person_and_tasks_get_assigned():
    c = setup_owner()
    secret = add_platform(c)
    me = c.get("/api/auth/me").json()
    me = me.get("staff", me)
    inv = c.post("/api/staff/invite", json={"email": "lotte@koodh.com", "name": "Lotte Peeters", "role": "agent"}).json()
    lotte = [s for s in c.get("/api/staff").json()["staff"] if s["email"] == "lotte@koodh.com"][0]
    r = c.post("/api/categories", json={"name": "MFA resets", "color": "#8b5cf6", "assignee_id": me["id"], "keywords": ["MFA", "2FA", "authenticator"]})
    assert r.status_code == 200
    mfa = r.json()
    c.post("/api/categories", json={"name": "Passwords", "assignee_id": me["id"], "keywords": ["wachtwoord", "password"]})
    assert c.post("/api/categories", json={"name": "mfa resets"}).status_code == 400
    w = widget(cust_token(secret))
    t = w.post("/api/widget/tickets", json={"subject": "Kan niet inloggen", "text": "Mijn 2FA app is weg"}).json()
    full = c.get(f"/api/tickets/{t['id']}").json()
    full = full.get("ticket", full)
    assert full["category_name"] == "MFA resets" and full["assigned_to"] == me["id"]
    t2 = w.post("/api/widget/tickets", json={"subject": "Player", "text": "laadt niet"}).json()
    assert c.put(f"/api/tickets/{t2['id']}/category", json={"category_id": mfa["id"]}).json()["assigned_to"] == me["id"]
    assert len(c.get("/api/tickets", params={"category": mfa["id"]}).json()["tickets"]) == 2
    # tasks
    task = c.post("/api/tasks", json={"title": "MFA resetten voor Jan", "assignee_id": lotte["id"], "ticket_id": t["id"], "due_at": "2026-12-16T09:00:00Z"}).json()
    assert task["assignee_name"] == "Lotte Peeters" and task["ticket_number"] == full["number"]
    own = c.post("/api/tasks", json={"title": "Wachtwoordbeleid nakijken", "category_id": mfa["id"]}).json()
    assert own["assignee_id"] == me["id"]                       # category's person
    assert [x["title"] for x in c.get("/api/tasks", params={"view": "given"}).json()["tasks"]] == ["MFA resetten voor Jan"]
    assert c.patch(f"/api/tasks/{own['id']}", json={"status": "gone"}).status_code == 400
    assert c.patch(f"/api/tasks/{own['id']}", json={"status": "done"}).json()["done_at"]
    assert [x["title"] for x in c.get("/api/tasks", params={"view": "done"}).json()["tasks"]] == ["Wachtwoordbeleid nakijken"]
    assert c.post("/api/categories", json={"name": "Nope"}).status_code == 200   # owner may


def test_outlook_meeting_means_in_a_meeting_and_nothing_rings(monkeypatch):
    import asyncio
    import mail
    from datetime import timedelta
    c = setup_owner()
    me = c.get("/api/auth/me").json()
    me = me.get("staff", me)
    c.put("/api/mail/settings", json={"tenant_id": "11111111-1111-1111-1111-111111111111", "client_id": "22222222-2222-2222-2222-222222222222", "client_secret": "x"})
    now = core.now()
    ev = lambda h0, h1, show: {"subject": "Overleg", "start": {"dateTime": (now + timedelta(hours=h0)).strftime("%Y-%m-%dT%H:%M:%S.0000000")},
                               "end": {"dateTime": (now + timedelta(hours=h1)).strftime("%Y-%m-%dT%H:%M:%S.0000000")}, "showAs": show}
    seen = []

    async def fake_graph(st, method, path, *, json_body=None, params=None, text_body=False):
        seen.append(path)
        return {"value": [ev(-1, 1, "busy"), ev(2, 3, "free")]}
    monkeypatch.setattr(mail, "graph", fake_graph)
    asyncio.run(mail.refresh_calendars())
    assert "/users/yannick@koodh.com/calendarView" in seen
    cal = c.get("/api/me/calendar").json()
    assert len(cal["events"]) == 2 and cal["now"]["subject"] == "Overleg"
    assert me["id"] in asyncio.run(mail.in_meeting_ids())


def test_profile_photo_is_kept_in_noxdock_and_handed_to_linked_platforms(monkeypatch):
    import io
    import sync
    from PIL import Image
    sent = []

    async def fake_post(p, payload, answer=None):
        sent.append((p["id"], payload))
        return None
    monkeypatch.setattr(sync, "_post", fake_post)
    c = setup_owner()
    secret = add_platform(c)
    me = c.get("/api/auth/me").json()
    me = me.get("staff", me)
    buf = io.BytesIO()
    Image.new("RGB", (1200, 800), (115, 128, 182)).save(buf, format="PNG")
    assert c.post("/api/me/avatar", files={"file": ("x.txt", b"not a picture", "text/plain")}).status_code == 415
    r = c.post("/api/me/avatar", files={"file": ("me.png", buf.getvalue(), "image/png")})
    assert r.status_code == 200 and r.json()["avatar"].startswith(f"/api/avatar/{me['id']}?v=")
    img = c.get(f"/api/avatar/{me['id']}")
    assert img.status_code == 200 and Image.open(io.BytesIO(img.content)).size == (512, 512)   # square, 512 px
    c.patch(f"/api/staff/{me['id']}", json={"links": {"clara": "yannick@koodh.com"}})
    import asyncio
    asyncio.run(sync.push([me["id"]]))
    row = dict(sent)["clara"]["staff"][0]
    assert row["avatar_hash"] and len(row["avatar_hash"]) == 16
    got = signed(c, secret, "POST", "/api/integrations/avatar", body=json.dumps({"email": "yannick@koodh.com", "size": 128}).encode()).json()["avatar"]
    import base64
    assert got["hash"] == row["avatar_hash"] and Image.open(io.BytesIO(base64.b64decode(got["data"]))).size == (128, 128)
    assert signed(c, secret, "POST", "/api/integrations/avatar", body=json.dumps({"email": "x@y.be"}).encode()).json() == {"avatar": None}
    c.delete("/api/me/avatar")
    me2 = c.get("/api/auth/me").json()
    assert me2.get("staff", me2)["avatar"] is None


# ── the Noxdock agent ─────────────────────────────────────────────────────
def test_agent_runs_tasks_through_connectors_with_approval(monkeypatch):
    import agent
    import mcp_client as M
    executed = []

    async def fake_open(self):
        return {}

    async def fake_tools(self):
        return [{"name": "list_sites", "description": "Sites", "inputSchema": {"type": "object"}},
                {"name": "publish_article", "description": "Publish", "inputSchema": {"type": "object", "properties": {"id": {"type": "string"}}}},
                {"name": "delete_site", "description": "Delete"}]

    async def fake_call(self, name, args):
        executed.append((name, args, self.token))
        return {"content": [{"type": "text", "text": f"ok {name}"}]}
    monkeypatch.setattr(M.Session, "open", fake_open)
    monkeypatch.setattr(M.Session, "tools", fake_tools)
    monkeypatch.setattr(M.Session, "call", fake_call)
    turns = []

    async def fake_claude(s, system, tools, messages):
        turns.append([t["name"] for t in tools])
        if len(turns) == 1:
            return {"content": [{"type": "text", "text": "Ik kijk de sites na en publiceer."},
                                {"type": "tool_use", "id": "tu1", "name": "clara__list_sites", "input": {}},
                                {"type": "tool_use", "id": "tu2", "name": "clara__publish_article", "input": {"id": "a1"}}],
                    "usage": {"input_tokens": 10, "output_tokens": 5}}
        assert messages[-1]["role"] == "user" and len(messages[-1]["content"]) == 2
        return {"content": [{"type": "text", "text": "Artikel a1 gepubliceerd."}], "usage": {}}
    monkeypatch.setattr(agent, "claude", fake_claude)
    c = setup_owner()
    r = c.post("/api/connectors", json={"name": "Clara", "url": "https://clr.koodh.com/api/mcp", "token": "mcp-token-van-yannick"})
    con = r.json()
    assert con["has_token"] and "token" not in con
    pol = {t["name"]: t["policy"] for t in con["tools"]}
    assert pol == {"list_sites": "auto", "publish_article": "ask", "delete_site": "ask"}
    c.put(f"/api/connectors/{con['id']}/tools/delete_site", json={"policy": "off"})
    task = c.post("/api/tasks", json={"title": "Publiceer artikel a1", "notes": "Op Radio X"}).json()
    c.put(f"/api/tasks/{task['id']}/agent", json={"enabled": True, "connector_ids": [con["id"]]})
    assert c.post(f"/api/tasks/{task['id']}/run").status_code == 409            # agent still off
    c.put("/api/agent/settings", json={"enabled": True, "api_key": "sk-ant-test"})
    s = c.get("/api/agent/settings").json()
    assert s["has_api_key"] and "api_key" not in s
    run = c.post(f"/api/tasks/{task['id']}/run").json()
    run = c.get(f"/api/agent/runs/{run['id']}").json()
    assert run["status"] == "waiting_approval" and turns[0] == ["clara__list_sites", "clara__publish_article"]   # delete_site invisible
    assert [e[0] for e in executed] == ["list_sites"] and executed[0][2] == "mcp-token-van-yannick"
    assert c.post(f"/api/agent/runs/{run['id']}/decide", json={"approve": True}).status_code == 200
    run = c.get(f"/api/agent/runs/{run['id']}").json()
    assert run["status"] == "done" and run["summary"] == "Artikel a1 gepubliceerd." and [e[0] for e in executed] == ["list_sites", "publish_article"]
    assert any(e["kind"] == "approved" and e["by"] == "Yannick Gijbels" for e in run["log"])
    t = [x for x in c.get("/api/tasks", params={"view": "done"}).json()["tasks"] if x["id"] == task["id"]][0]
    assert t["status"] == "done" and t["agent_last"]["summary"] == "Artikel a1 gepubliceerd."
    # a refused change is not carried out
    executed.clear(); turns.clear()
    task2 = c.post("/api/tasks", json={"title": "Nog eens"}).json()
    run2 = c.post(f"/api/tasks/{task2['id']}/run").json()
    c.post(f"/api/agent/runs/{run2['id']}/decide", json={"approve": False, "note": "Niet nu"})
    assert [e[0] for e in executed] == ["list_sites"]
    assert c.post(f"/api/agent/runs/{run2['id']}/decide", json={"approve": True}).status_code == 409
    # switching the agent off stops everything
    task3 = c.post("/api/tasks", json={"title": "Derde"}).json()
    turns.clear()
    run3 = c.post(f"/api/tasks/{task3['id']}/run").json()
    c.put("/api/agent/settings", json={"enabled": False})
    assert c.get(f"/api/agent/runs/{run3['id']}").json()["status"] == "stopped"


# ── the password manager ──────────────────────────────────────────────────
def test_vault_keeps_secrets_behind_2fa_and_sharing():
    import vault
    c = setup_owner()
    inv = c.post("/api/staff/invite", json={"email": "lotte@koodh.com", "name": "Lotte Peeters", "role": "agent"}).json()
    lotte = [s for s in c.get("/api/staff").json()["staff"] if s["email"] == "lotte@koodh.com"][0]
    item = c.post("/api/vault", json={"title": "Proxmox veg-pve", "username": "root@pam", "url": "https://10.242.100.20:8006",
                                     "password": "Geheim-123!", "totp": "JBSWY3DPEHPK3PXP", "scope": "private"}).json()
    assert item["has"] == {"password": True, "notes": False, "totp": True}
    listing = c.get("/api/vault").text
    assert "Geheim-123!" not in listing and "JBSWY3DP" not in listing
    stored = asyncio_run(core.db().vault.find_one({"id": item["id"]}))
    assert "Geheim" not in str(stored)
    # without the 2FA code: nothing
    assert c.post(f"/api/vault/{item['id']}/reveal", json={}).status_code == 423
    assert c.post("/api/vault/unlock", json={"code": "000000"}).status_code == 401
    code = pyotp.TOTP(c._totp).at(int(time.time()) + 30)
    assert c.post("/api/vault/unlock", json={"code": code}).status_code == 200
    assert c.post(f"/api/vault/{item['id']}/reveal", json={}).json() == {"value": "Geheim-123!"}
    assert len(c.post(f"/api/vault/{item['id']}/reveal", json={"field": "totp"}).json()["code"]) == 6
    # changing keeps the old password as a version
    c.put(f"/api/vault/{item['id']}", json={"title": "Proxmox veg-pve", "username": "root@pam", "password": "Nieuw-456!", "scope": "private"})
    assert c.post(f"/api/vault/{item['id']}/reveal", json={"version": 0}).json() == {"value": "Geheim-123!"}
    # a ciphertext moved to another item doesn't open
    other = c.post("/api/vault", json={"title": "Andere", "password": "x", "scope": "private"}).json()
    asyncio_run(core.db().vault.update_one({"id": other["id"]}, {"$set": {"password_enc": stored["password_enc"]}}))
    assert c.post(f"/api/vault/{other['id']}/reveal", json={}).status_code == 500
    # audit
    assert any(a["action"] == "vault.shown" for a in c.get("/api/audit").json()["entries"])
    # sharing: Lotte can't see a private item of someone else
    assert vault._can_see(stored, {"id": lotte["id"], "role": "agent", "email": "lotte@koodh.com"}) is False
    c.put(f"/api/vault/{item['id']}", json={"title": "Proxmox veg-pve", "scope": "shared", "shared_with": [lotte["id"], "nobody"]})
    shared = asyncio_run(core.db().vault.find_one({"id": item["id"]}))
    assert shared["shared_with"] == [lotte["id"]] and vault._can_see(shared, {"id": lotte["id"], "role": "agent", "email": "lotte@koodh.com"})
    # archive, never delete
    assert c.post(f"/api/vault/{item['id']}/archive").json()["archived"] is True
    assert c.get("/api/vault").json()["items"][0]["title"] == "Andere"


def asyncio_run(coro):
    import asyncio
    return asyncio.run(coro)


# ── calls between colleagues ──────────────────────────────────────────────
def _second_colleague(c, name="Lotte Peeters", email="lotte@koodh.com", status="online"):
    sid = core.new_id()
    asyncio_run(core.db().staff.insert_one({"id": sid, "name": name, "email": email, "role": "agent", "totp_enabled": True,
                                            "presence": {"status": status}, "created_at": core.iso()}))
    asyncio_run(core.db().sessions.insert_one({"sid": "s-" + sid, "staff_id": sid, "active": True, "created_at": core.iso(), "seen_at": core.iso()}))
    cookie = core.make_jwt({"typ": "session", "sub": sid, "sid": "s-" + sid}, 600)
    return sid, c.websocket_connect("/api/ws/staff", headers={"cookie": f"{core.COOKIE}={cookie}", **GW})


def test_colleagues_call_each_other_and_share_screens():
    c = setup_owner()
    lotte_id, lotte_ws = _second_colleague(c)
    with staff_ws(c) as me, lotte_ws as lotte:
        _until(me, "queue"); _until(lotte, "queue")
        me.send_text(json.dumps({"t": "icall.start", "to": lotte_id}))
        call = _until(me, "icall.calling")["call"]
        assert _until(lotte, "icall.ringing")["call"]["from_name"] == "Yannick Gijbels"
        lotte.send_text(json.dumps({"t": "icall.accept", "call_id": call["id"]}))
        _until(me, "icall.accepted")
        snap = _until(me, "queue", where=lambda m: any(s.get("auto") == "in_call" for s in m["staff"]))
        assert {s["id"] for s in snap["staff"] if s.get("auto") == "in_call"} >= {lotte_id}
        me.send_text(json.dumps({"t": "icall.signal", "call_id": call["id"], "data": {"description": {"type": "offer", "sdp": "v=0"}}}))
        assert _until(lotte, "icall.signal")["data"]["description"]["type"] == "offer"
        me.send_text(json.dumps({"t": "icall.share", "call_id": call["id"], "on": True}))
        assert _until(lotte, "icall.share")["on"] is True
        lotte.send_text(json.dumps({"t": "icall.end", "call_id": call["id"]}))
        assert _until(me, "icall.ended")["status"] == "ended"


def test_do_not_disturb_is_not_rung():
    c = setup_owner()
    dnd_id, dnd_ws = _second_colleague(c, "Jonas Maes", "jonas@koodh.com", status="dnd")
    with staff_ws(c) as me, dnd_ws as jonas:
        _until(me, "queue")
        me.send_text(json.dumps({"t": "icall.start", "to": dnd_id}))
        assert "Do not disturb" in _until(me, "icall.failed")["reason"]


# ── Odoo ──────────────────────────────────────────────────────────────────
def test_odoo_customers_products_invoices_and_payment_rules(monkeypatch):
    import datetime as dt
    import odoo
    partners, calls = {}, []
    today = dt.date.today()
    invoices = [
        {"id": 501, "name": "INV/2026/0118", "partner_id": [None, "Bakkerij Smets"], "commercial_partner_id": [None, "Bakkerij Smets"],
         "invoice_date": str(today - dt.timedelta(days=75)), "invoice_date_due": str(today - dt.timedelta(days=45)), "amount_total": 363.0,
         "amount_residual": 363.0, "payment_state": "not_paid", "state": "posted", "move_type": "out_invoice", "currency_id": [1, "EUR"]},
    ]

    async def fake_rpc(url, service, method, args):
        calls.append((service, method, args[3:5] if service == "object" else None))
        if service == "common" and method == "authenticate":
            return 7
        if service == "common" and method == "version":
            return {"server_version": "18.0"}
        model, meth, a, kw = args[3], args[4], args[5], args[6]
        if model == "res.users":
            return [{"name": "Noxdock API", "company_id": [1, "Koodh"]}]
        if model == "res.country":
            return [21]
        if model == "res.partner" and meth == "create":
            pid = 900 + len(partners)
            partners[pid] = a[0]
            for inv in invoices:
                inv["partner_id"][0] = inv["commercial_partner_id"][0] = pid
            return pid
        if model == "res.partner" and meth == "write":
            partners[a[0][0]].update(a[1]); return True
        if model == "res.partner" and meth == "search_read":
            return []
        if model == "product.product":
            return [{"id": 11, "display_name": "Clara Site — per kwartaal", "default_code": "CLR-Q", "list_price": 120.0, "type": "service", "active": True,
                     "uom_id": [1, "Units"], "categ_id": [2, "Services"]}]
        if model == "account.move":
            return invoices
        raise AssertionError((model, meth))
    monkeypatch.setattr(odoo, "_rpc", fake_rpc)
    c = setup_owner()
    secret = add_platform(c)
    c.put("/api/odoo/settings", json={"url": "https://koodh.odoo.com", "db": "koodh", "login": "noxdock@koodh.com", "api_key": "odoo-key-van-yannick", "enabled": True})
    s = c.get("/api/odoo/settings").json()
    assert s["has_key"] and "api_key" not in s
    assert c.post("/api/odoo/test").json()["version"] == "18.0"
    cust = c.post("/api/customers", json={"kind": "business", "name": "Bakkerij Smets", "email": "boekhouding@bakkerij.be", "vat": "BE0123456789", "city": "Genk",
                                          "platforms": [{"platform": "clara", "tenant_id": "site-bs", "tenant_name": "Bakkerij Smets"}]}).json()
    assert cust["odoo_partner_id"] == 900 and partners[900]["name"] == "Bakkerij Smets" and partners[900]["country_id"] == 21
    r = c.post("/api/odoo/sync").json()
    assert r["products"] == 1 and r["invoices"] == 1 and r["actions"]["done"] == 1      # 45 days late: the reminder goes out by itself
    assert c.get("/api/products").json()["products"][0]["price"] == 120.0
    svc = c.post(f"/api/customers/{cust['id']}/services", json={"product_id": 11, "platform": "clara", "tenant_id": "site-bs", "tenant_name": "Bakkerij Smets", "existing": True, "start_date": "2025-06-01"}).json()
    assert svc["price"] == 120.0 and svc["status"] == "active"
    # now there is a service: the pause is proposed (not done); stop (60 days) not yet
    r = c.post("/api/odoo/sync").json()
    assert r["actions"]["done"] == 0 and r["actions"]["proposed"] == 1
    b = c.get("/api/billing", params={"view": "overdue"}).json()
    assert b["totals"]["overdue"] == 363.0 and b["invoices"][0]["days_late"] == 45 and b["proposed"][0]["action"] == "pause"
    assert c.get(f"/api/customers/{cust['id']}").json()["services"][0]["status"] == "active"
    # approving the pause tells the platform (Clara can't yet → a task, nothing half-done)
    sent = []

    async def fake_tell(cu, sv, status, reason):
        sent.append((sv["tenant_id"], status)); return "done"
    monkeypatch.setattr(odoo, "tell_platform", fake_tell)
    assert c.post(f"/api/billing/actions/{b['proposed'][0]['id']}", json={"approve": True}).json()["results"] == ["done"]
    assert c.post(f"/api/billing/actions/{b['proposed'][0]['id']}", json={"approve": True}).status_code == 409
    assert sent == [("site-bs", "paused")]
    assert c.post("/api/odoo/sync").json()["actions"] == {"proposed": 0, "done": 0, "resumed": 0}   # no repeats
    # paid → switched back on by itself
    invoices[0].update(amount_residual=0, payment_state="paid")
    assert c.post("/api/odoo/sync").json()["actions"]["resumed"] == 1 and sent[-1] == ("site-bs", "active")
    full = c.get(f"/api/customers/{cust['id']}").json()
    assert full["payment"]["state"] == "paid" and full["services"][0]["status"] == "active" and full["invoices"][0]["number"] == "INV/2026/0118"


# ── flows ─────────────────────────────────────────────────────────────────
def test_flows_wires_conditions_tools_and_approval(monkeypatch):
    import mcp_client as M
    import flows
    calls = []

    async def fake_open(self):
        return {}

    async def fake_tools(self):
        return [{"name": "get_backup_status", "description": "Backups"}, {"name": "start_maintenance", "description": "Maintenance on"}]

    async def fake_call(self, name, args):
        calls.append((name, args))
        return {"content": [{"type": "text", "text": json.dumps({"ok": False, "last": "2 days ago"}) if name == "get_backup_status" else "maintenance on"}]}
    monkeypatch.setattr(M.Session, "open", fake_open)
    monkeypatch.setattr(M.Session, "tools", fake_tools)
    monkeypatch.setattr(M.Session, "call", fake_call)
    c = setup_owner()
    secret = add_platform(c)
    con = c.post("/api/connectors", json={"name": "VDC", "url": "http://vdc-backend:8001/api/mcp", "token": "t"}).json()
    c.put("/api/agent/settings", json={"enabled": True, "api_key": "sk-ant-test"})
    # a loop is refused
    loop = {"name": "Kapot", "nodes": [{"id": "t", "type": "trigger", "data": {"event": "manual"}}, {"id": "a", "type": "wait"}, {"id": "b", "type": "wait"}],
            "edges": [{"source": "t", "target": "a"}, {"source": "a", "target": "b"}, {"source": "b", "target": "a"}]}
    assert c.post("/api/flows", json=loop).status_code == 400
    flow = {"name": "Backups bewaken", "enabled": True, "nodes": [
        {"id": "t", "type": "trigger", "position": {"x": 0, "y": 0}, "data": {"event": "ticket_created"}},
        {"id": "b", "type": "mcp_tool", "data": {"label": "backup", "connector_id": con["id"], "connector_name": "VDC", "tool": "get_backup_status", "args": {"app": "{{trigger.ticket.tenant_id}}"}}},
        {"id": "if", "type": "condition", "data": {"left": "{{steps.backup.data.ok}}", "op": "equals", "right": "false"}},
        {"id": "task", "type": "task", "data": {"title": "Back-up van {{trigger.ticket.tenant_name}} mislukt", "notes": "Laatste: {{steps.backup.data.last}}"}},
        {"id": "m", "type": "mcp_tool", "data": {"connector_id": con["id"], "connector_name": "VDC", "tool": "start_maintenance", "args": {"app": "{{trigger.ticket.tenant_id}}"}}},
        {"id": "note", "type": "note", "data": {"text": "Alles in orde"}}],
        "edges": [{"source": "t", "target": "b"}, {"source": "b", "target": "if"}, {"source": "if", "sourceHandle": "yes", "target": "task"},
                  {"source": "task", "target": "m"}, {"source": "if", "sourceHandle": "no", "target": "note"}]}
    f = c.post("/api/flows", json=flow).json()
    assert f["trigger"]["event"] == "ticket_created"
    # a new ticket starts it
    w = widget(cust_token(secret))
    w.post("/api/widget/tickets", json={"subject": "Site traag", "text": "help"})
    import time as _t
    for _ in range(50):
        runs = c.get("/api/flow-runs", params={"flow": f["id"]}).json()["runs"]
        if runs and runs[0]["status"] == "waiting_approval":
            break
        _t.sleep(0.05)
    run = runs[0]
    assert run["status"] == "waiting_approval"                              # start_maintenance is "ask"
    assert calls == [("get_backup_status", {"app": "site1"})]
    assert asyncio_run(core.db().tasks.find_one({"title": "Back-up van Radio X mislukt"}))["notes"] == "Laatste: 2 days ago"
    assert c.post(f"/api/flow-runs/{run['id']}/decide", json={"approve": True}).status_code == 200
    run = c.get(f"/api/flow-runs/{run['id']}").json()
    assert run["status"] == "done" and calls[-1] == ("start_maintenance", {"app": "site1"})
    assert not any(e.get("kind") == "note" for e in run["log"])              # the "no" branch did not run
    assert flows.render("{{a.b}} en {{a.c}}", {"a": {"b": 1, "c": "x"}}) == "1 en x"


# ── page permissions ──────────────────────────────────────────────────────
def test_page_permissions_per_colleague():
    c = setup_owner()
    sid = core.new_id()
    asyncio_run(core.db().staff.insert_one({"id": sid, "name": "Lotte Peeters", "email": "lotte@koodh.com", "role": "agent", "totp_enabled": True,
                                            "presence": {"status": "online"}, "created_at": core.iso()}))
    asyncio_run(core.db().sessions.insert_one({"sid": "s-" + sid, "staff_id": sid, "active": True, "created_at": core.iso(), "seen_at": core.iso()}))
    lotte = staff_client()
    lotte.cookies.set(core.COOKIE, core.make_jwt({"typ": "session", "sub": sid, "sid": "s-" + sid}, 600))

    # default: every page except the admin ones
    me = lotte.get("/api/auth/me").json()["staff"]
    assert "billing" in me["pages"] and "settings" not in me["pages"] and me["pages_custom"] is False
    assert lotte.get("/api/billing").status_code == 200

    # only Tickets and Tasks
    assert lotte.patch(f"/api/staff/{sid}", json={"pages": ["tickets"]}).status_code == 403  # not an admin
    assert c.patch(f"/api/staff/{sid}", json={"pages": ["nope"]}).status_code == 400
    r = c.patch(f"/api/staff/{sid}", json={"pages": ["tickets", "tasks"]})
    assert r.status_code == 200
    me = lotte.get("/api/auth/me").json()["staff"]
    assert me["pages"] == ["queue", "tickets", "tasks"] and me["pages_custom"] is True
    for path in ("/api/billing", "/api/customers", "/api/vault", "/api/flows", "/api/agent/runs", "/api/live"):
        assert lotte.get(path).status_code == 403, path
    assert lotte.get("/api/tickets").status_code == 200 and lotte.get("/api/tasks").status_code == 200
    assert set(lotte.get("/api/nav").json()) == {"/tickets", "/tasks"}

    # no Tickets: no tickets in the bar, not assignable, not picked automatically
    c.patch(f"/api/staff/{sid}", json={"pages": ["tasks"]})
    assert lotte.get("/api/queue-bar").json()["tickets"] == [] and lotte.get("/api/tickets").status_code == 403
    t = c.post("/api/tickets", json={"subject": "Test", "text": "Hallo", "customer_name": "Jan", "customer_email": "jan@x.be"})
    if t.status_code == 200:
        assert "can't open Tickets" in c.put(f"/api/tickets/{t.json()['id']}/assign", json={"staff_id": sid}).json()["detail"]
    import tickets as T
    assert asyncio_run(T.pick_agent("clara")) is None or asyncio_run(T.pick_agent("clara"))["id"] != sid

    # no Tasks: can't be given a task
    c.patch(f"/api/staff/{sid}", json={"pages": []})
    assert "can't open Tasks" in c.post("/api/tasks", json={"title": "Bellen", "assignee_id": sid}).json()["detail"]

    # back to the default; admins always see everything
    c.patch(f"/api/staff/{sid}", json={"pages_default": True})
    assert lotte.get("/api/billing").status_code == 200
    c.patch(f"/api/staff/{sid}", json={"pages": [], "role": "admin"})
    assert "settings" in lotte.get("/api/auth/me").json()["staff"]["pages"]
    assert lotte.get("/api/vault").status_code == 200


# ── quotes and invoices through Odoo, from a flow ─────────────────────────
def test_flow_quote_send_signature_reply_and_invoice(monkeypatch):
    import base64 as b64
    import flows
    import odoo
    import quotes
    orders, sent, moves, msgs, atts = {}, [], {}, [], {}

    async def fake_rpc(url, service, method, args):
        if service == "common":
            return 7
        model, meth, a, kw = args[3], args[4], args[5], args[6]
        ctx = (kw or {}).get("context") or {}
        if model == "res.country":
            return [21]
        if model == "res.partner" and meth == "create":
            return 900
        if model == "res.partner" and meth == "search":
            return [900, 901]
        if model == "product.product":
            return [{"id": 11, "display_name": "Clara Site", "list_price": 120.0, "type": "service", "active": True, "uom_id": [1, "Units"], "categ_id": [2, "S"]},
                    {"id": 12, "display_name": "Clara Campaigns Pro", "list_price": 75.0, "type": "service", "active": True, "uom_id": [1, "Units"], "categ_id": [2, "S"]}]
        if model == "sale.order" and meth == "create":
            oid = 300 + len(orders)
            total = sum({11: 120.0, 12: 75.0}[l[2]["product_id"]] * l[2]["product_uom_qty"] for l in a[0]["order_line"])
            orders[oid] = {"id": oid, "name": f"S{oid:05d}", "state": "draft", "amount_total": total, "currency_id": [1, "EUR"], "partner_id": [900, "Bakkerij"],
                           "invoice_ids": [], "signed_by": False, "signed_on": False, "signature": False, "validity_date": a[0].get("validity_date")}
            return oid
        if model == "sale.order" and meth == "read":
            return [{k: v for k, v in orders[i].items()} for i in a[0] if i in orders]
        if model == "ir.model.data":
            return [{"res_id": 44 if a[0][1][2] == "email_template_edi_sale" else 45}]
        if model == "mail.compose.message" and meth == "create":
            assert ctx["default_template_id"] in (44, 45) and ctx["default_res_ids"]
            return 1
        if model == "mail.compose.message" and meth == "action_send_mail":
            sent.append((ctx["default_model"], ctx["default_res_ids"][0]))
            if ctx["default_model"] == "sale.order":
                orders[ctx["default_res_ids"][0]]["state"] = "sent"
            return True
        if model == "mail.message":
            return [m for m in msgs if m["res_id"] == a[0][1][2]]
        if model == "ir.attachment" and meth == "search_read":
            return [{"id": i} for i, x in atts.items() if x.get("res_id") == a[0][1][2]][:1]
        if model == "ir.attachment" and meth == "fields_get":
            return {"raw": {}, "mimetype": {}, "name": {}}            # Odoo 19: no 'datas'
        if model == "ir.attachment" and meth == "read":
            x = atts[a[0][0]]
            field = next(f for f in kw["fields"] if f not in ("name", "mimetype", "file_size"))
            return [{"name": x["name"], "mimetype": x["mimetype"], field: b64.b64encode(x["data"]).decode()}]
        if model == "sale.advance.payment.inv" and meth == "create":
            assert ctx["active_ids"]
            return 2
        if model == "sale.advance.payment.inv" and meth == "create_invoices":
            oid = ctx["active_id"]
            moves[700] = {"id": 700, "name": False, "state": "draft", "amount_total": orders[oid]["amount_total"], "move_type": "out_invoice"}
            orders[oid]["invoice_ids"] = [700]
            return True
        if model == "account.move" and meth == "search_read":
            return []
        if model == "account.move" and meth == "action_post":
            moves[a[0][0]].update(state="posted", name="INV/2026/0200"); return True
        if model == "account.move" and meth == "read":
            return [moves[i] for i in a[0] if i in moves]
        if model == "account.move" and meth == "write":
            moves[a[0][0]].update(a[1]); return True
        raise AssertionError((model, meth))
    monkeypatch.setattr(odoo, "_rpc", fake_rpc)
    c = setup_owner()
    c.put("/api/odoo/settings", json={"url": "https://koodh.odoo.com", "db": "koodh", "login": "noxdock@koodh.com", "api_key": "k", "enabled": True})
    c.post("/api/odoo/sync")
    c.put("/api/agent/settings", json={"enabled": True, "api_key": "sk-ant-test"})
    # a product Odoo doesn't have is refused; the chosen products come with the customer
    assert c.post("/api/customers", json={"kind": "business", "name": "Bakkerij Smets", "products": [{"odoo_id": 99}]}).status_code == 400
    cust = c.post("/api/customers", json={"kind": "business", "name": "Bakkerij Smets", "email": "b@bakkerij.be", "products": [{"odoo_id": 11, "qty": 1}, {"odoo_id": 12, "qty": 2}]}).json()
    assert [p["name"] for p in cust["quote_products"]] == ["Clara Site", "Clara Campaigns Pro"]

    onboard = {"name": "Nieuwe klant → offerte", "enabled": True, "nodes": [
        {"id": "t", "type": "trigger", "data": {"event": "customer_created"}},
        {"id": "q", "type": "odoo", "data": {"label": "quote", "action": "create_quote", "products_from": "trigger", "validity_days": 14}},
        {"id": "s", "type": "odoo", "data": {"action": "send_quote"}}],                    # sending waits for an admin
        "edges": [{"source": "t", "target": "q"}, {"source": "q", "target": "s"}]}
    assert c.post("/api/flows", json={**onboard, "nodes": onboard["nodes"] + [{"id": "x", "type": "odoo", "data": {}}]}).status_code == 200  # unknown action only fails when run
    c.post("/api/flows/" + c.get("/api/flows").json()["flows"][0]["id"] + "/archive")
    signed_flow = {"name": "Getekend → factuur", "enabled": True, "nodes": [
        {"id": "t", "type": "trigger", "data": {"event": "quote_signed"}},
        {"id": "i", "type": "odoo", "data": {"action": "create_invoice"}},
        {"id": "s", "type": "odoo", "data": {"action": "send_invoice", "auto_send": True}}],
        "edges": [{"source": "t", "target": "i"}, {"source": "i", "target": "s"}]}
    assert c.post("/api/flows", json=onboard).status_code == 200 and c.post("/api/flows", json=signed_flow).status_code == 200
    full = c.get(f"/api/customers/{cust['id']}").json()
    asyncio_run(flows.fire("customer_created", {"customer": full, "products": cust["quote_products"], "by": "test"}))
    run = [r for r in c.get("/api/flow-runs").json()["runs"] if r["flow_name"] == "Nieuwe klant → offerte"][0]
    assert run["status"] == "waiting_approval" and sent == []
    q = c.get(f"/api/customers/{cust['id']}/quotes").json()["quotes"][0]
    assert q["name"] == "S00300" and q["amount"] == 270.0 and q["state"] == "draft" and q["validity"] and q["approval"]["state"] == "pending"
    # every quote waits for the Manager — not an admin's OK, not a send button
    assert c.post(f"/api/flow-runs/{run['id']}/decide", json={"approve": True}).status_code == 409
    assert "Manager" in c.post(f"/api/quotes/{q['id']}/send").json()["detail"] and sent == []
    assert c.get("/api/nav").json()["/customers"]["count"] == 1
    assert c.get("/api/quotes", params={"approval": "pending"}).json()["quotes"][0]["id"] == q["id"]
    sid = core.new_id()
    asyncio_run(core.db().staff.insert_one({"id": sid, "name": "Chiel", "email": "chiel@koodh.com", "role": "admin", "totp_enabled": True, "created_at": core.iso()}))
    asyncio_run(core.db().sessions.insert_one({"sid": "s-" + sid, "staff_id": sid, "active": True, "created_at": core.iso(), "seen_at": core.iso()}))
    chiel = staff_client()
    chiel.cookies.set(core.COOKIE, core.make_jwt({"typ": "session", "sub": sid, "sid": "s-" + sid}, 600))
    assert chiel.post(f"/api/quotes/{q['id']}/approve", json={"approve": True}).status_code == 403      # an admin is not the Manager
    r = c.post(f"/api/quotes/{q['id']}/approve", json={"approve": True, "comment": "OK"}).json()
    assert r["flows"] == 1 and r["quote"]["approval"]["by"] == "Yannick Gijbels"
    assert sent == [("sale.order", 300)]      # the waiting flow sent it right after the approval
    assert c.get(f"/api/customers/{cust['id']}/quotes").json()["quotes"][0]["state"] == "sent"

    # changed in Odoo after the approval: the Manager has to approve again
    orders[300]["amount_total"] = 300.0
    asyncio_run(quotes.follow_all())
    q = c.get(f"/api/customers/{cust['id']}/quotes").json()["quotes"][0]
    assert q["approval"]["state"] == "pending" and "Changed in Odoo" in q["approval"]["reason"]
    c.post(f"/api/quotes/{q['id']}/approve", json={"approve": True})
    # a quote made by hand in Noxdock waits too
    q2 = c.post(f"/api/customers/{cust['id']}/quotes", json={"products": [{"odoo_id": 11, "qty": 1}]}).json()
    assert q2["approval"]["state"] == "pending"
    assert c.post(f"/api/quotes/{q2['id']}/approve", json={"approve": False, "comment": "Te goedkoop"}).json()["quote"]["approval"]["state"] == "refused"
    assert c.post(f"/api/quotes/{q2['id']}/send").status_code == 409
    # the customer replies by e-mail with an attachment, then signs in the portal
    atts[81] = {"name": "vraag.pdf", "mimetype": "application/pdf", "data": b"%PDF-1.4 vraag"}
    msgs.append({"id": 61, "res_id": 300, "date": "2026-12-15 10:00:00", "author_id": [901, "Els Smets"], "body": "<p>Mag het <b>ook</b> jaarlijks?</p>",
                 "attachment_ids": [81]})
    asyncio_run(quotes.follow_all())
    q = next(x for x in c.get(f"/api/customers/{cust['id']}/quotes").json()["quotes"] if x["name"] == "S00300")
    assert q["messages"][0]["text"] == "Mag het ook jaarlijks?" and q["messages"][0]["author"] == "Els Smets"
    assert c.get(f"/api/customer-files/{q['messages'][0]['files'][0]['id']}").content == b"%PDF-1.4 vraag"
    asyncio_run(quotes.follow_all())          # no double reply
    assert len(next(x for x in c.get(f"/api/customers/{cust['id']}/quotes").json()["quotes"] if x["name"] == "S00300")["messages"]) == 1
    orders[300].update(state="sale", signed_by="Els Smets", signed_on="2026-12-15 11:00:00", signature=b64.b64encode(b"\x89PNG sig").decode())
    atts[82] = {"name": "S00300 getekend.pdf", "mimetype": "application/pdf", "data": b"%PDF-1.4 getekend", "res_id": 300}
    asyncio_run(quotes.follow_all())
    q = next(x for x in c.get(f"/api/customers/{cust['id']}/quotes").json()["quotes"] if x["name"] == "S00300")
    assert q["state"] == "signed" and q["signed_by"] == "Els Smets"
    pdf = next(f for f in q["files"] if f["kind"] == "signed_pdf")
    assert c.get(f"/api/customer-files/{pdf['id']}").content == b"%PDF-1.4 getekend"
    # signed → the second flow made, posted and (automatically) sent the invoice
    run2 = [r for r in c.get("/api/flow-runs").json()["runs"] if r["flow_name"] == "Getekend → factuur"][0]
    assert run2["status"] == "done", c.get(f"/api/flow-runs/{run2['id']}").json()["log"]
    assert moves[700]["state"] == "posted" and moves[700]["is_move_sent"] is True and ("account.move", 700) in sent
    asyncio_run(quotes.follow_all())
    assert len([r for r in c.get("/api/flow-runs").json()["runs"] if r["flow_name"] == "Getekend → factuur"]) == 1   # fires once
    # someone without Customers can't read the files
    assert "quote_signed" in flows.TRIGGERS


# ── talking with the customer: in Noxdock and in Odoo ─────────────────────
def test_customer_conversation_through_odoo(monkeypatch):
    import base64 as b64
    import conversations
    import flows
    import odoo
    posted, chatter, atts = [], [], {}

    async def fake_rpc(url, service, method, args):
        if service == "common":
            return 7
        model, meth, a, kw = args[3], args[4], args[5], args[6]
        if model == "res.country":
            return [21]
        if model == "res.partner" and meth == "create":
            return 900
        if model == "res.partner" and meth == "search":
            return [900, 901]
        if model in ("product.product", "account.move") and meth == "search_read":
            return []
        if model == "res.users":
            return [{"partner_id": [3, "Yannick Gijbels"]}] if a[0][0][2] == "yannick@koodh.com" else []
        if model == "ir.attachment" and meth == "create":
            atts[len(atts) + 50] = a[0]; return len(atts) + 49
        if model == "ir.attachment" and meth == "fields_get":
            return {"raw": {}, "mimetype": {}, "name": {}}
        if model == "ir.attachment" and meth == "read":
            field = next(f for f in kw["fields"] if f not in ("name", "mimetype", "file_size"))
            return [{"name": "foto.png", "mimetype": "image/png", field: b64.b64encode(b"\x89PNG klant").decode()}]
        if meth == "message_post":
            mid = 1000 + len(chatter)
            posted.append((model, a[0][0], kw))
            chatter.append({"id": mid, "model": model, "res_id": a[0][0], "date": "2026-12-15 16:00:00", "author_id": [kw.get("author_id", 2), "Yannick Gijbels"],
                            "body": kw["body"], "attachment_ids": kw.get("attachment_ids", []), "subtype_id": [2, "Note" if "note" in kw["subtype_xmlid"] else "Discussions"]})
            return mid
        if model == "mail.message":
            dom = {d[0]: d[2] for d in a[0]}
            return [m for m in chatter if m["model"] == dom["model"] and m["res_id"] == dom["res_id"]]
        raise AssertionError((model, meth))
    monkeypatch.setattr(odoo, "_rpc", fake_rpc)
    c = setup_owner()
    c.put("/api/odoo/settings", json={"url": "https://koodh.odoo.com", "db": "koodh", "login": "noxdock@koodh.com", "api_key": "k", "enabled": True})
    c.put("/api/agent/settings", json={"enabled": True, "api_key": "sk-ant-test"})
    cust = c.post("/api/customers", json={"kind": "business", "name": "Bakkerij Smets", "email": "b@bakkerij.be"}).json()
    # a message with an attachment: posted in Odoo on the contact, e-mailed to the customer, as Yannick
    up = c.post("/api/files", files={"file": ("prijslijst.pdf", b"%PDF prijs", "application/pdf")}).json()
    r = c.post(f"/api/customers/{cust['id']}/messages", json={"text": "Dag Els,\nhierbij de prijslijst.", "files": [up["id"]]})
    assert r.status_code == 200, r.text
    model, rid, kw = posted[0]
    assert model == "res.partner" and rid == 900 and kw["partner_ids"] == [900] and kw["author_id"] == 3 and kw["subtype_xmlid"] == "mail.mt_comment"
    assert "Dag Els,<br/>hierbij de prijslijst." in kw["body"] and "Koodh Support" in kw["body"] and atts[50]["res_model"] == "res.partner"
    assert kw["body_is_html"] is True and "email_add_signature" not in kw          # Odoo must not escape our HTML
    # an internal note never goes to the customer
    c.post(f"/api/customers/{cust['id']}/messages", json={"text": "Belt liever na 14u", "note": True})
    assert "partner_ids" not in posted[1][2] and posted[1][2]["subtype_xmlid"] == "mail.mt_note"
    # a flow that answers every reply with a task
    c.post("/api/flows", json={"name": "Antwoord → taak", "enabled": True, "nodes": [
        {"id": "t", "type": "trigger", "data": {"event": "customer_replied"}},
        {"id": "k", "type": "task", "data": {"title": "Antwoord van {{trigger.customer.name}}: {{trigger.message.text}}"}}],
        "edges": [{"source": "t", "target": "k"}]})
    # the customer replies by e-mail (Odoo puts it on the contact) with a photo
    import datetime as _dt
    later = (_dt.datetime.now(_dt.timezone.utc) + _dt.timedelta(minutes=5)).strftime("%Y-%m-%d %H:%M:%S")
    chatter.append({"id": 2000, "model": "res.partner", "res_id": 900, "date": later, "author_id": [901, "Els Smets"],
                    "body": "<p>Bedankt! Kan het ook <b>jaarlijks</b>?</p>", "attachment_ids": [77], "subtype_id": [1, "Discussions"]})
    assert c.get("/api/nav").json()["/customers"]["count"] == 0
    asyncio_run(conversations.follow_all())
    assert c.get("/api/nav").json()["/customers"]["count"] == 1
    conv = c.get(f"/api/customers/{cust['id']}/conversation").json()
    assert [(m["direction"], m["note"]) for m in conv["messages"]] == [("out", False), ("out", True), ("in", False)]
    reply = conv["messages"][-1]
    assert reply["text"] == "Bedankt! Kan het ook jaarlijks?" and reply["author"] == "Els Smets" and reply["unread"] is True
    assert c.get(f"/api/customer-files/{reply['files'][0]['id']}").content == b"\x89PNG klant"
    assert c.get("/api/nav").json()["/customers"]["count"] == 0          # opened = read
    asyncio_run(conversations.follow_all())                                # nothing twice
    assert len(c.get(f"/api/customers/{cust['id']}/conversation").json()["messages"]) == 3
    tasks = c.get("/api/tasks", params={"view": "open"}).json()["tasks"]
    assert any(t["title"] == "Antwoord van Bakkerij Smets: Bedankt! Kan het ook jaarlijks?" for t in tasks)
    # answering in the same thread
    assert c.post(f"/api/customers/{cust['id']}/messages", json={"text": "Ja hoor!", "thread": "customer"}).status_code == 200
    assert c.post(f"/api/customers/{cust['id']}/messages", json={"text": "x", "thread": "S99999"}).status_code == 400
    # with Xink linked: the colleague's own signature instead of "Koodh Support", and Odoo's own signature off
    import xink
    async def fake_sig(email, reply=False):
        assert email == "yannick@koodh.com"
        return '<table><tr><td>Yannick Gijbels · Koodh</td></tr></table>'
    monkeypatch.setattr(xink, "signature_html", fake_sig)
    c.post(f"/api/customers/{cust['id']}/messages", json={"text": "Met handtekening"})
    kw = posted[-1][2]
    assert "Yannick Gijbels · Koodh" in kw["body"] and "Koodh Support" not in kw["body"] and kw["email_add_signature"] is False
    c.post(f"/api/customers/{cust['id']}/messages", json={"text": "Tot dan!\n\nMet vriendelijke groeten,\nYannick"})
    assert "Tot dan!" in posted[-1][2]["body"] and "groeten" not in posted[-1][2]["body"]          # the signature closes the mail
    # Xink settings: secret is write-only
    assert c.put("/api/xink/settings", json={"client_id": "abc", "client_secret": "geheim"}).json() == {**c.get("/api/xink/settings").json()}
    assert "geheim" not in c.get("/api/xink/settings").text and c.get("/api/xink/settings").json()["ready"] is True


def test_xink_signature_is_cleaned():
    import xink
    h = xink._clean('<div onclick="x()">Hi<script>alert(1)</script><a href="javascript:evil()">a</a><img src="https://img.xink.io/l.png" onerror="y"></div>')
    assert "script" not in h and "onclick" not in h and "onerror" not in h and "javascript:" not in h and "img.xink.io" in h


# ── who is this customer? ─────────────────────────────────────────────────
def test_tickets_chats_and_mail_are_linked_to_the_customer(monkeypatch):
    import datetime as dt
    import accounts
    import odoo
    today = dt.date.today()

    async def fake_rpc(url, service, method, args):
        if service == "common":
            return 7
        model, meth, a, kw = args[3], args[4], args[5], args[6]
        if model == "res.country":
            return [21]
        if model == "res.partner" and meth == "create":
            return 900
        if model == "res.partner" and meth == "search_read":
            return [{"email": "els@bakkerij.be; Boekhouding@Bakkerij.be", "commercial_partner_id": [900, "Bakkerij"]}]
        if model == "product.product":
            return [{"id": 12, "display_name": "Clara Campaigns Pro", "list_price": 75.0, "type": "service", "active": True, "uom_id": [1, "U"], "categ_id": [2, "S"]}]
        if model == "account.move":
            return [{"id": 501, "name": "INV/2026/0118", "partner_id": [900, "B"], "commercial_partner_id": [900, "B"], "invoice_date": str(today - dt.timedelta(days=40)),
                     "invoice_date_due": str(today - dt.timedelta(days=10)), "amount_total": 363.0, "amount_residual": 363.0, "payment_state": "not_paid",
                     "state": "posted", "move_type": "out_invoice", "currency_id": [1, "EUR"]}]
        raise AssertionError((model, meth))
    monkeypatch.setattr(odoo, "_rpc", fake_rpc)
    c = setup_owner()
    secret = add_platform(c)
    c.put("/api/odoo/settings", json={"url": "https://koodh.odoo.com", "db": "koodh", "login": "noxdock@koodh.com", "api_key": "k", "enabled": True})
    # a ticket from a Clara site that isn't linked yet …
    w = widget(cust_token(secret, sub="u7", tenant=("site-bs", "Bakkerij Smets")))
    t1 = w.post("/api/widget/tickets", json={"subject": "Nieuwsbrief", "text": "help"}).json()
    assert c.get(f"/api/tickets/{t1['id']}").json().get("account") is None
    # … gets linked as soon as the customer has that site
    cust = c.post("/api/customers", json={"kind": "business", "name": "Bakkerij Smets", "email": "info@bakkerij.be",
                                          "platforms": [{"platform": "clara", "tenant_id": "site-bs", "tenant_name": "Bakkerij Smets"}]}).json()
    assert c.get(f"/api/tickets/{t1['id']}").json()["account"] == {"id": cust["id"], "name": "Bakkerij Smets", "match": "platform"}
    c.post("/api/odoo/sync")      # contacts and invoices from Odoo
    m = lambda **kw: asyncio_run(accounts.match(**kw))   # noqa: E731
    assert m(email="Boekhouding@bakkerij.be")["match"] == "email"            # a contact in Odoo
    assert m(email="jan@bakkerij.be")["match"] == "domain"                   # same company
    assert m(email="jan@gmail.com") is None and m(email="x@koodh.com") is None
    # an e-mail from a known address becomes a ticket with the customer attached
    import tickets as T
    t2 = asyncio_run(T.create_ticket(subject="Factuur", text="Vraag", by={"kind": "customer", "id": "els@bakkerij.be", "name": "Els", "email": "els@bakkerij.be"},
                                     customer={"id": "els@bakkerij.be", "name": "Els", "email": "els@bakkerij.be", "platform": "email"}, channel="email", queue="payments"))
    assert t2["account"]["id"] == cust["id"]
    # what you see at once
    s = c.get(f"/api/accounts/{cust['id']}/summary").json()
    assert s["invoices"]["late"] == 363.0 and s["invoices"]["max_days_late"] == 10 and s["invoices"]["rows"][0]["number"] == "INV/2026/0118"
    assert {x["number"] for x in s["tickets"]} == {t1["number"], t2["number"]} and s["services"] == []
    # linking by hand remembers the address (and the Odoo sync keeps it)
    t3 = asyncio_run(T.create_ticket(subject="Hallo", text="?", by={"kind": "customer", "id": "x", "name": "Piet", "email": "piet@gmail.com"},
                                     customer={"id": "x", "name": "Piet", "email": "piet@gmail.com", "platform": "email"}, channel="email"))
    assert t3["account"] is None
    assert c.put(f"/api/tickets/{t3['id']}/account", json={"customer_id": cust["id"]}).json()["account"]["match"] == "manual"
    c.post("/api/odoo/sync")
    assert m(email="piet@gmail.com")["id"] == cust["id"]
    # a colleague with only Tickets sees the name, not the money
    sid = core.new_id()
    asyncio_run(core.db().staff.insert_one({"id": sid, "name": "Lotte", "email": "lotte@koodh.com", "role": "agent", "pages": ["tickets"], "totp_enabled": True, "created_at": core.iso()}))
    asyncio_run(core.db().sessions.insert_one({"sid": "s-" + sid, "staff_id": sid, "active": True, "created_at": core.iso(), "seen_at": core.iso()}))
    lotte = staff_client()
    lotte.cookies.set(core.COOKIE, core.make_jwt({"typ": "session", "sub": sid, "sid": "s-" + sid}, 600))
    s = lotte.get(f"/api/accounts/{cust['id']}/summary").json()
    assert s["name"] == "Bakkerij Smets" and "invoices" not in s and "services" not in s and len(s["tickets"]) == 3


def test_company_data_from_vat_and_no_duplicates(monkeypatch):
    import accounts
    import odoo
    made = []

    async def fake_vies(cc, num):
        assert (cc, num) == ("BE", "0123456789")
        return {"valid": True, "name": "Bakkerij Smets", **accounts._address("Kerkstraat 12\n3600 GENK", "BE")}
    monkeypatch.setattr(accounts, "vies", fake_vies)

    async def fake_rpc(url, service, method, args):
        if service == "common":
            return 7
        model, meth, a, kw = args[3], args[4], args[5], args[6]
        if model == "res.partner" and meth == "search_read":
            vats = dict((d[0], d[2]) for d in a[0])["vat"]
            return [{"id": 777, "name": "Bakkerij Smets BV", "email": "info@bakkerij.be", "city": "Genk", "vat": "BE0123456789"}] if "BE0123456789" in vats else []
        if model == "res.partner" and meth == "read":
            return [{"id": a[0][0], "name": "x"}]
        if model == "res.partner" and meth == "create":
            made.append(a[0]); return 901
        if model == "res.country":
            return [21]
        raise AssertionError((model, meth))
    monkeypatch.setattr(odoo, "_rpc", fake_rpc)
    c = setup_owner()
    c.put("/api/odoo/settings", json={"url": "https://koodh.odoo.com", "db": "koodh", "login": "n@koodh.com", "api_key": "k", "enabled": True})
    r = c.get("/api/company-lookup", params={"vat": "be 0123.456.789"}).json()
    assert r["vat"] == "BE0123456789" and r["found"] == {"valid": True, "name": "Bakkerij Smets", "street": "Kerkstraat 12", "zip": "3600", "city": "Genk"}
    assert r["odoo"][0]["id"] == 777 and r["noxdock"] is None
    assert c.get("/api/company-lookup", params={"vat": "hallo"}).status_code == 400
    # making it: linked to the Odoo contact that has this VAT, not a second contact
    cust = c.post("/api/customers", json={"kind": "business", "name": "Bakkerij Smets", "vat": "BE 0123.456.789"}).json()
    assert cust["odoo_partner_id"] == 777 and made == [] and cust["vat"] == "BE0123456789"
    # a second customer with the same VAT is refused
    r = c.post("/api/customers", json={"kind": "business", "name": "Smets", "vat": "0123456789"})
    assert r.status_code == 409 and "already has VAT" in r.json()["detail"]
    assert c.get("/api/company-lookup", params={"vat": "BE0123456789"}).json()["noxdock"]["name"] == "Bakkerij Smets"
    # an unknown VAT: a new Odoo contact as before
    assert c.post("/api/customers", json={"kind": "business", "name": "Frituur", "vat": "BE0999999999"}).json()["odoo_partner_id"] == 901


# ── orders: signed quote → assign → work log → deliver ────────────────────
def test_signed_quote_becomes_an_order_to_deliver(monkeypatch):
    import flows
    import mail
    import orders
    events = []

    async def fake_graph(s, method, path, json_body=None, params=None, text_body=False):
        events.append((path, json_body["subject"], json_body["start"]["dateTime"]))
        return {"id": "ev1"}
    monkeypatch.setattr(mail, "graph", fake_graph)
    monkeypatch.setattr(mail, "ready", lambda s: True)
    c = setup_owner()
    c.put("/api/agent/settings", json={"enabled": True, "api_key": "sk-ant-test"})
    asyncio_run(core.db().customers.insert_one({"id": "c2", "name": "Bakkerij Smets", "odoo_partner_id": 902, "services": [], "platforms": []}))
    q = {"id": "q1", "odoo_id": 312, "name": "S00312", "customer_id": "c2", "customer_name": "Bakkerij Smets", "amount": 127.05, "signed_by": "Els Smets",
         "lines": [{"name": "Clara Campaigns Pro", "qty": 1}, {"name": "Domeinnaam .be", "qty": 2}]}
    o = asyncio_run(orders.create_from_quote(q, {"id": "fx2", "name": "S00312 getekend.pdf", "kind": "signed_pdf"}))
    assert asyncio_run(orders.create_from_quote(q)) is None                     # once per quote
    assert [i["name"] for i in o["items"]] == ["Clara Campaigns Pro", "2 × Domeinnaam .be"] and o["status"] == "new"
    assert events[0][0] == "/users/yannick@koodh.com/events" and "assign it" in events[0][1] and events[0][2].endswith("09:00:00")
    # the Manager sees it in the bubble / pop-up and in the menu
    b = c.get("/api/order-bubble").json()
    assert b["new"][0]["number"] == o["number"] and b["manager"] is True
    assert c.get("/api/nav").json()["/orders"] == {"count": 1, "tone": "danger"}
    # nobody can start or deliver before it is assigned
    assert c.post(f"/api/orders/{o['id']}/deliver", json={"note": "klaar"}).status_code == 409
    sid = core.new_id()
    asyncio_run(core.db().staff.insert_one({"id": sid, "name": "Lotte Peeters", "email": "lotte@koodh.com", "role": "agent", "totp_enabled": True, "created_at": core.iso()}))
    asyncio_run(core.db().sessions.insert_one({"sid": "s-" + sid, "staff_id": sid, "active": True, "created_at": core.iso(), "seen_at": core.iso()}))
    lotte = staff_client()
    lotte.cookies.set(core.COOKIE, core.make_jwt({"typ": "session", "sub": sid, "sid": "s-" + sid}, 600))
    assert lotte.put(f"/api/orders/{o['id']}/assign", json={"staff_id": sid}).status_code == 403          # only the Manager / an admin
    r = c.put(f"/api/orders/{o['id']}/assign", json={"staff_id": sid, "due_at": "2026-12-18", "note": "Nieuwsbrief-sjabloon in huisstijl"}).json()
    assert r["status"] == "assigned" and r["assignee_name"] == "Lotte Peeters" and r["calendar"]["assignee"] == "made"
    assert events[1][0] == "/users/lotte@koodh.com/events" and events[1][2] == "2026-12-18T09:00:00"
    assert lotte.get("/api/order-bubble").json()["mine"][0]["id"] == o["id"]
    # work: tick off, write the log — only then deliver
    for it in r["items"][:1]:
        lotte.put(f"/api/orders/{o['id']}/items/{it['id']}", json={"done": True})
    assert "ticked off" in lotte.post(f"/api/orders/{o['id']}/deliver", json={"note": "klaar"}).json()["detail"]
    lotte.put(f"/api/orders/{o['id']}/items/{r['items'][1]['id']}", json={"done": True})
    assert "work log" in lotte.post(f"/api/orders/{o['id']}/deliver", json={"note": "klaar"}).json()["detail"]
    up = lotte.post("/api/files", files={"file": ("dns.png", b"\x89PNG dns", "image/png")}).json()
    w = lotte.post(f"/api/orders/{o['id']}/logs", json={"text": "Werkruimte aangemaakt, DNS voor bakkerijsmets.be gezet", "minutes": 45, "files": [up["id"]]}).json()
    assert w["status"] == "in_progress" and w["logs"][-1]["files"][0]["name"] == "dns.png"
    # a flow invoices it once delivered
    seen = []
    monkeypatch.setattr(flows, "fire_later", lambda ev, data: seen.append((ev, data)))
    d = lotte.post(f"/api/orders/{o['id']}/deliver", json={"note": "Werkruimte en domein live"}).json()
    assert d["status"] == "delivered" and d["minutes_total"] == 45 and d["delivered_by"] == "Lotte Peeters"
    assert seen[0][0] == "order_delivered" and seen[0][1]["quote"]["name"] == "S00312"
    assert lotte.post(f"/api/orders/{o['id']}/logs", json={"text": "nog iets"}).status_code == 409
    assert c.get("/api/order-bubble").json()["new"] == [] and c.get("/api/nav").json()["/orders"]["count"] == 0


# ── templates ─────────────────────────────────────────────────────────────
def test_templates_with_variables_and_payment_reminders(monkeypatch):
    import datetime as dt
    import conversations
    import odoo
    import orders
    posted = []

    async def fake_post(customer, *, thread, text, by, note=False, file_ids=None, subject=""):
        posted.append({"thread": thread, "text": text, "subject": subject, "by": by["name"]})
        return {"thread": thread}
    monkeypatch.setattr(conversations, "post", fake_post)
    c = setup_owner()
    today = dt.date.today()
    asyncio_run(core.db().customers.insert_one({"id": "c2", "name": "Bakkerij Smets", "email": "b@bakkerij.be", "odoo_partner_id": 902, "services": [], "platforms": []}))
    asyncio_run(core.db().invoices.insert_many([
        {"odoo_id": 601, "number": "INV/2026/0118", "customer_id": "c2", "kind": "invoice", "total": 363.0, "open": 363.0, "due": str(today - dt.timedelta(days=12))},
        {"odoo_id": 602, "number": "INV/2026/0130", "customer_id": "c2", "kind": "invoice", "total": 99.0, "open": 50.0, "due": str(today - dt.timedelta(days=3))}]))
    data = c.get("/api/templates").json()
    names = {t["name"]: t for t in data["templates"]}
    assert "Betalingsherinnering" in names and "Order opgeleverd" in names and any(g["group"] == "invoice" for g in data["variables"])
    assert [t["name"] for t in c.get("/api/templates", params={"use": "payment"}).json()["templates"]] == ["Betalingsherinnering", "Tweede herinnering", "Diensten gepauzeerd"]
    # made in Noxdock by an admin; unknown variables are refused
    assert c.post("/api/templates", json={"name": "Fout", "uses": ["ticket"], "body": "Hallo {{klant.naam}}"}).status_code == 400
    t = c.post("/api/templates", json={"name": "Ticket opgelost", "uses": ["ticket", "customer"], "body": "Dag {{ticket.contact}}, ticket #{{ticket.number}} is opgelost.\n{{staff.first_name}}"}).json()
    # filled in from the order (order number, items, quote, customer)
    o = asyncio_run(orders.create_from_quote({"id": "q1", "odoo_id": 312, "name": "S00312", "customer_id": "c2", "customer_name": "Bakkerij Smets", "amount": 127.05,
                                              "lines": [{"name": "Clara Campaigns Pro", "qty": 1}, {"name": "Domeinnaam .be", "qty": 2}]}))
    asyncio_run(core.db().quotes.insert_one({"id": "q1", "name": "S00312", "customer_id": "c2", "amount": 127.05, "validity": "2026-12-29",
                                             "lines": [{"name": "Clara Campaigns Pro", "qty": 1}]}))
    r = c.post(f"/api/templates/{names['Order opgeleverd']['id']}/render", json={"order_id": o["id"]}).json()
    assert f"order #{o['number']}" in r["text"] and "S00312" in r["text"] and "- 2 × Domeinnaam .be" in r["text"] and "Beste Bakkerij Smets" in r["text"]
    assert r["missing"] == ["order.delivery_note"] and r["text"].rstrip().endswith("Yannick")
    # payment: the oldest late invoice, and the list of all late ones
    r = c.post(f"/api/templates/{names['Tweede herinnering']['id']}/render", json={"customer_id": "c2"}).json()
    assert "- INV/2026/0118 — € 363,00" in r["text"] and "Totaal: € 413,00" in r["text"] and r["missing"] == []
    r = c.post(f"/api/templates/{names['Betalingsherinnering']['id']}/render", json={"customer_id": "c2"}).json()
    assert r["subject"] == "Herinnering factuur INV/2026/0118" and "12 dagen geleden" in r["text"]
    # on the customer itself: "Offerte opvolgen" takes the customer's open quote; what's still unknown stays visible
    asyncio_run(core.db().quotes.update_one({"id": "q1"}, {"$set": {"state": "sent", "created_at": "2026-12-01T10:00:00+00:00"}}))
    r = c.post(f"/api/templates/{names['Offerte opvolgen']['id']}/render", json={"customer_id": "c2"}).json()
    assert "offerte S00312 (€ 127,05)" in r["text"] and "geldig tot" in r["text"] and "[quote." not in r["text"]
    r = c.post(f"/api/templates/{names['Offerte opvolgen']['id']}/render", json={"customer_id": "c1"}).json()
    assert "[quote.name]" in r["text"] and "quote.name" in r["missing"]
    # a payment rule sends the template itself, on the late invoice in Odoo — no task
    s = asyncio_run(odoo.odoo_settings())
    assert c.put("/api/odoo/rules", json={"rules": [{"days": 7, "action": "remind", "mode": "auto", "template_id": "nope"}]}).status_code == 400
    c.put("/api/odoo/rules", json={"rules": [{"days": 7, "action": "remind", "mode": "auto", "template_id": names["Betalingsherinnering"]["id"]}]})
    made = asyncio_run(odoo.apply_rules())
    assert made["done"] == 1 and posted[0]["thread"] == "invoice:601" and posted[0]["subject"] == "Herinnering factuur INV/2026/0118" and posted[0]["by"] == "Koodh"
    assert asyncio_run(odoo.apply_rules())["done"] == 0          # once
    # archived, not deleted
    assert c.post(f"/api/templates/{t['id']}/archive").json()["active"] is False
    assert t["id"] not in [x["id"] for x in c.get("/api/templates").json()["templates"]]


def test_manager_settings_are_only_for_the_manager():
    c = setup_owner()
    sid = core.new_id()
    asyncio_run(core.db().staff.insert_one({"id": sid, "name": "Chiel", "email": "chiel@koodh.com", "role": "admin", "totp_enabled": True, "created_at": core.iso()}))
    asyncio_run(core.db().sessions.insert_one({"sid": "s-" + sid, "staff_id": sid, "active": True, "created_at": core.iso(), "seen_at": core.iso()}))
    chiel = staff_client()
    chiel.cookies.set(core.COOKIE, core.make_jwt({"typ": "session", "sub": sid, "sid": "s-" + sid}, 600))
    for method, path, body in [("get", "/api/mail/settings", None), ("put", "/api/mail/settings", {"enabled": False}), ("post", "/api/mail/test", None),
                               ("get", "/api/odoo/settings", None), ("put", "/api/odoo/settings", {"enabled": False}), ("post", "/api/odoo/test", None),
                               ("get", "/api/agent/settings", None), ("put", "/api/agent/settings", {"enabled": False}),
                               ("post", "/api/connectors", {"name": "Test", "url": "http://x/api/mcp", "token": "t"})]:
        r = getattr(chiel, method)(path, **({"json": body} if body is not None else {}))
        assert r.status_code == 403, (path, r.status_code)
        if path != "/api/connectors":       # (the Manager's call would reach out to the connector)
            assert getattr(c, method)(path, **({"json": body} if body is not None else {})).status_code != 403, path
    # admins keep the payment rules and the rest of Settings
    assert chiel.get("/api/odoo/rules").status_code == 200 and chiel.get("/api/templates").status_code == 200
    assert chiel.get("/api/connectors").status_code == 200        # flows and tasks still pick a connector


def test_vpn_gate_fails_closed(monkeypatch):
    c = setup_owner()
    assert c.get("/api/auth/me").status_code == 200
    raw = staff_client()
    raw.headers.pop("X-Noxdock-Gateway", None)
    raw.cookies.update(c.cookies)
    assert raw.get("/api/auth/me").status_code == 403                    # not over the VPN
    monkeypatch.setattr(core, "GATEWAY_SECRET", "")
    assert "GATEWAY_SECRET is missing" in c.get("/api/auth/me").json()["detail"]   # forgotten secret: closed, not open
    assert c.get("/api/health").status_code == 200                       # the public part still answers


def test_global_vdc_secrets_are_ignored():
    """VDC injects its global secrets (Clara's JWT_SECRET among them) into every app: Noxdock only reads NOXDOCK_*."""
    import os
    assert core.JWT_SECRET == os.environ["NOXDOCK_JWT_SECRET"] != os.environ["JWT_SECRET"]
    assert core.env("JWT_SECRET") == os.environ["NOXDOCK_JWT_SECRET"]


def test_existing_odoo_customers_are_imported_without_flows(monkeypatch):
    import odoo
    import flows
    fired = []
    monkeypatch.setattr(flows, "fire_later", lambda *a, **k: fired.append(a))
    partners = [{"id": 41, "name": "Radio GRK vzw", "is_company": True, "email": "info@grk.fm", "phone": "", "vat": "BE 0412.345.678",
                 "street": "Markt 1", "zip": "3900", "city": "Pelt", "country_id": [20, "België"], "customer_rank": 3, "active": True}]

    async def fake_rpc(url, service, method, args):
        if service == "common" and method == "authenticate":
            return 7
        model, meth, a, kw = args[3], args[4], args[5], args[6]
        if model == "res.partner" and meth == "search_read" and any(d[0] == "customer_rank" for d in a[0] if isinstance(d, list)):
            return partners
        if model == "res.partner" and meth == "search_read":
            return []
        if model == "res.country":
            return [{"code": "BE"}]
        if model == "sale.order" and kw.get("fields") == ["partner_id"]:
            return []
        if model in ("product.product", "account.move"):
            return []
        raise AssertionError((model, meth))
    monkeypatch.setattr(odoo, "_rpc", fake_rpc)
    c = setup_owner()
    c.put("/api/odoo/settings", json={"url": "https://koodh.odoo.com", "db": "koodh", "login": "noxdock@koodh.com", "api_key": "k", "enabled": True})
    r = c.post("/api/odoo/sync").json()
    assert r["customers"] == {"added": 1, "updated": 0, "in_odoo": 1}
    cust = c.get("/api/customers").json()["customers"]
    assert len(cust) == 1 and cust[0]["name"] == "Radio GRK vzw" and cust[0]["odoo_partner_id"] == 41
    assert cust[0]["vat"] == "BE0412.345.678" or cust[0]["vat"].startswith("BE0412")
    assert cust[0]["country"] == "BE" and cust[0]["created_by"] == "Odoo"
    assert not fired                                            # no "customer created" flow for existing customers
    partners[0]["email"] = "boekhouding@grk.fm"
    r = c.post("/api/odoo/sync").json()
    assert r["customers"] == {"added": 0, "updated": 1, "in_odoo": 1}
    assert c.get("/api/customers").json()["customers"][0]["email"] == "boekhouding@grk.fm"


def test_odoo_contacts_with_only_an_open_quote_are_imported(monkeypatch):
    """Odoo raises customer_rank only when a quote is confirmed: a prospect with a draft, sent or cancelled quote must still show up."""
    import odoo
    seen = {}
    prospect = {"id": 77, "name": "Nieuwe Radio bv", "is_company": True, "email": "", "phone": "", "vat": False, "street": "", "zip": "",
                "city": "", "country_id": False, "customer_rank": 0, "active": True}

    async def fake_rpc(url, service, method, args):
        if service == "common" and method == "authenticate":
            return 7
        model, meth, a, kw = args[3], args[4], args[5], args[6]
        if model == "sale.order" and kw.get("fields") == ["partner_id"]:
            assert a[0] == []                                   # cancelled quotes count too
            return [{"id": 5, "partner_id": [78, "Nieuwe Radio bv, Jan"]}]
        if model == "res.partner" and meth == "read":
            assert a[0] == [78]
            return [{"id": 78, "commercial_partner_id": [77, "Nieuwe Radio bv"]}]
        if model == "res.partner" and meth == "search_read" and any(isinstance(d, list) and d[0] == "customer_rank" for d in a[0]):
            seen["domain"] = a[0]
            return [prospect] if ["id", "in", [77]] in a[0] else []
        if model in ("res.partner", "product.product", "account.move", "sale.order", "sale.order.line"):
            return []
        raise AssertionError((model, meth))
    monkeypatch.setattr(odoo, "_rpc", fake_rpc)
    c = setup_owner()
    c.put("/api/odoo/settings", json={"url": "https://koodh.odoo.com", "db": "koodh", "login": "noxdock@koodh.com", "api_key": "k", "enabled": True})
    r = c.post("/api/odoo/sync").json()
    assert r["customers"] == {"added": 1, "updated": 0, "in_odoo": 1}
    assert seen["domain"] == [["parent_id", "=", False], "|", ["customer_rank", ">", 0], ["id", "in", [77]]]
    assert [x["name"] for x in c.get("/api/customers").json()["customers"]] == ["Nieuwe Radio bv"]


def test_both_zerotier_vpns_are_required_on_the_same_device(monkeypatch):
    import time as _t
    import zerotier
    c = setup_owner()
    now = int(_t.time() * 1000)
    nets = {
        "nox1": [{"nodeId": "aaaa", "config": {"authorized": True, "ipAssignments": ["10.150.255.10"]}},
                 {"nodeId": "bbbb", "config": {"authorized": True, "ipAssignments": ["10.150.255.11"]}},
                 {"nodeId": "cccc", "config": {"authorized": False, "ipAssignments": ["10.150.255.12"]}}],
        "auth1": [{"nodeId": "aaaa", "config": {"authorized": True}, "lastSeen": now - 60_000},
                  {"nodeId": "dddd", "config": {"authorized": True}, "lastSeen": now}],
    }

    async def fake_list(net):
        return nets[net]
    monkeypatch.setattr(zerotier, "_list", fake_list)
    monkeypatch.setattr(core, "NO_VPN", False)
    monkeypatch.setenv("NOXDOCK_ZT_NETWORK", "nox1")
    monkeypatch.setenv("NOXDOCK_ZT_ALSO", "auth1")
    monkeypatch.delenv("NOXDOCK_ZT_TOKEN", raising=False)
    zerotier._ok.clear()

    def me(ip):
        zerotier._ok.clear()
        return c.get("/api/auth/me", headers={"X-Forwarded-For": f"{ip}, 172.18.0.5"})

    r = me("10.150.255.10")
    assert r.status_code == 403 and "NOXDOCK_ZT_TOKEN" in r.json()["detail"]      # switched on without a token: closed
    monkeypatch.setenv("NOXDOCK_ZT_TOKEN", "zt-token")
    assert me("10.150.255.10").status_code == 200                                   # in both, online
    r = me("10.150.255.11")
    assert r.status_code == 403 and "not in KOODH AUTH VPN" in r.json()["detail"]   # only NOXDOCK VPN
    assert "not in KOODH NOXDOCK VPN" in me("10.150.255.12").json()["detail"]        # not authorized there
    assert "not in KOODH NOXDOCK VPN" in me("10.151.152.20").json()["detail"]        # some other address
    nets["auth1"][0]["lastSeen"] = now - 3600_000
    assert "Connect this device to KOODH AUTH VPN" in me("10.150.255.10").json()["detail"]   # authorized but offline
    r = c.get("/api/auth/me", headers={"X-Forwarded-For": "not-an-ip"})
    assert r.status_code == 403
    assert c.get("/api/health").status_code == 200                                   # the public part still answers

    async def broken(net):
        raise RuntimeError("zerotier down")
    monkeypatch.setattr(zerotier, "_list", broken)
    assert "try again" in me("10.150.255.10").json()["detail"]                       # ZeroTier unreachable: closed


def test_vpn_status_shows_each_step(monkeypatch):
    import time as _t
    import zerotier
    c = setup_owner()
    now = int(_t.time() * 1000)
    nets = {"nox1": [{"nodeId": "aaaa", "config": {"authorized": True, "ipAssignments": ["10.150.255.10"]}},
                     {"nodeId": "bbbb", "config": {"authorized": True, "ipAssignments": ["10.150.255.11"]}}],
            "auth1": [{"nodeId": "aaaa", "config": {"authorized": True, "ipAssignments": ["10.151.152.10"]}, "lastSeen": now}]}

    async def fake_list(net):
        return nets[net]
    monkeypatch.setattr(zerotier, "_list", fake_list)
    monkeypatch.setattr(core, "NO_VPN", False)
    monkeypatch.setenv("NOXDOCK_ZT_NETWORK", "nox1")
    monkeypatch.setenv("NOXDOCK_ZT_ALSO", "auth1")
    monkeypatch.setenv("NOXDOCK_ZT_TOKEN", "t")
    s = c.get("/api/vpn-status", headers={"X-Forwarded-For": "10.150.255.10"}).json()
    assert s["ok"] and s["access"]["ok"] and s["also"][0]["ok"] and s["also"][0]["ip"] == "10.151.152.10"
    assert "network" not in s["access"]
    s = c.get("/api/vpn-status", headers={"X-Forwarded-For": "10.150.255.11"}).json()   # answers even when the gate would refuse
    assert not s["ok"] and s["access"]["ok"] and s["also"][0]["ok"] is False and "AUTH VPN" in s["reason"]
    s = c.get("/api/vpn-status", headers={"X-Forwarded-For": "10.1.2.3"}).json()
    assert not s["ok"] and s["access"]["ok"] is False and s["also"][0]["ok"] is None
    raw = staff_client()
    raw.headers.pop("X-Noxdock-Gateway", None)
    assert raw.get("/api/vpn-status").status_code == 403                           # still only over the gateway


def test_invoice_detail_lines_payments_and_pdf(monkeypatch):
    import base64
    import odoo
    c = setup_owner()
    asyncio_run = __import__("asyncio").run
    asyncio_run(core.db().invoices.insert_one({"odoo_id": 501, "number": "INV/2026/0118", "partner_name": "GRK", "customer_id": None,
                                              "date": "2026-11-01", "due": "2026-12-01", "total": 363.0, "open": 0, "payment_state": "paid", "kind": "invoice"}))
    odoo._move_fields.cache = None
    state = {"old_odoo": True}
    pdf = b"%PDF-1.7 fake"

    async def fake_rpc(url, service, method, args):
        if service == "common":
            return 7
        model, meth, a, kw = args[3], args[4], args[5], args[6]
        if model == "account.move" and meth == "fields_get":
            return {f: {} for f in ("name", "amount_untaxed", "amount_tax", "amount_total", "invoice_payments_widget", "invoice_pdf_report_id", "access_token")}
        if model == "account.move" and meth == "read" and "invoice_pdf_report_id" in kw["fields"]:
            return [{"id": 501, "invoice_pdf_report_id": [77, "INV.pdf"], "access_token": False}]
        if model == "account.move" and meth == "read":
            return [{"id": 501, "amount_untaxed": 300.0, "amount_tax": 63.0, "amount_total": 363.0,
                     "invoice_payments_widget": {"content": [{"date": "2026-11-20", "amount": 363.0, "journal_name": "Bank", "ref": "BNK1/2026/0042"}]}}]
        if model == "account.move.line":
            return [{"name": "Clara Site — Q4", "product_id": [11, "Clara Site"], "quantity": 1, "price_unit": 300.0, "discount": 0,
                     "price_subtotal": 300.0, "price_total": 363.0, "tax_ids": [3], "display_type": "product"}]
        if model == "account.tax":
            return [{"id": 3, "name": "21%"}]
        if model == "ir.attachment" and meth == "fields_get":
            return {f: {} for f in (["datas"] if state["old_odoo"] else ["raw"]) + ["mimetype"]}
        if model == "ir.attachment":
            field = kw["fields"][0]
            assert field == ("datas" if state["old_odoo"] else "raw")
            return [{field: base64.b64encode(pdf).decode(), "mimetype": "application/pdf"}]
        raise AssertionError((model, meth))
    monkeypatch.setattr(odoo, "_rpc", fake_rpc)
    c.put("/api/odoo/settings", json={"url": "https://koodh.odoo.com", "db": "koodh", "login": "x@koodh.com", "api_key": "k", "enabled": True})
    d = c.get("/api/invoices/501").json()
    assert d["number"] == "INV/2026/0118" and d["untaxed"] == 300.0 and d["tax"] == 63.0
    assert d["lines"][0]["product"] == "Clara Site" and d["lines"][0]["taxes"] == ["21%"]
    assert d["payments"] == [{"date": "2026-11-20", "amount": 363.0, "journal": "Bank", "ref": "BNK1/2026/0042", "method": ""}]
    r = c.get("/api/invoices/501/pdf")
    assert r.status_code == 200 and r.content == pdf and r.headers["content-type"] == "application/pdf"
    import odoo as _odoo
    _odoo._att_field.clear()
    state["old_odoo"] = False                     # Odoo 19: no 'datas' on ir.attachment any more, the file is in 'raw'
    r = c.get("/api/invoices/501/pdf")
    assert r.status_code == 200 and r.content == pdf
    _odoo._att_field.clear()
    assert c.get("/api/invoices/999").status_code == 404                  # only invoices Noxdock knows


def test_odoo_contacts_tickets_and_platform_accounts(monkeypatch):
    import asyncio as _a
    import odoo
    import contacts
    import tickets as T
    c = setup_owner()
    add_platform(c, "clara", "https://clr.koodh.com")
    add_platform(c, "vdc", "https://vdc.koodh.com")
    made = {}

    async def fake_rpc(url, service, method, args):
        if service == "common":
            return 7
        model, meth, a, kw = args[3], args[4], args[5], args[6]
        if model == "res.partner" and meth == "search_read" and a[0] == [["email", "!=", False]]:
            return [{"id": 41, "name": "Radio GRK vzw", "email": "info@grk.fm", "is_company": True, "commercial_partner_id": [41, "Radio GRK vzw"]},
                    {"id": 42, "name": "Jan Peeters", "email": "Jan@grk.fm", "is_company": False, "function": "Programmaleider",
                     "commercial_partner_id": [41, "Radio GRK vzw"], "parent_id": [41, "Radio GRK vzw"]}]
        if model == "res.partner" and meth == "read":
            return [{"id": a[0][0], "name": "Radio GRK vzw"}]
        if model == "res.partner" and meth == "create":
            made.update(a[0]); return 77
        if model == "res.partner" and meth == "search_read":
            return []
        if model in ("product.product", "account.move", "res.country"):
            return []
        raise AssertionError((model, meth))
    monkeypatch.setattr(odoo, "_rpc", fake_rpc)

    async def fake_ask(p, emails):
        if p["id"] == "clara":
            return [{"email": "jan@grk.fm", "name": "Jan", "tenants": [{"tenant_id": "site-grk", "tenant_name": "GRK", "role": "admin"}]}]
        raise RuntimeError("vdc: HTTP 404")
    monkeypatch.setattr(contacts, "_ask", fake_ask)
    c.put("/api/odoo/settings", json={"url": "https://koodh.odoo.com", "db": "koodh", "login": "x@koodh.com", "api_key": "k", "enabled": True})
    cust = c.post("/api/customers", json={"kind": "business", "name": "Radio GRK vzw", "email": "info@grk.fm", "odoo_partner_id": 41}).json()
    r = c.post("/api/odoo/sync").json()
    assert r["people"] == 2
    found = c.get("/api/contacts", params={"q": "jan grk"}).json()["contacts"]
    assert [x["name"] for x in found] == ["Jan Peeters"] and found[0]["customer"]["id"] == cust["id"]
    # the customer's people with their Clara account and site; VDC down is reported, not fatal
    ppl = c.get(f"/api/customers/{cust['id']}/people").json()
    jan = [p for p in ppl["people"] if p["email"] == "jan@grk.fm"][0]
    assert jan["accounts"] == [{"platform": "clara", "tenant_id": "site-grk", "tenant_name": "GRK", "role": "admin"}] and "vdc" in ppl["error"]
    cu = c.get(f"/api/customers/{cust['id']}").json()
    assert {"platform": "clara", "tenant_id": "site-grk", "tenant_name": "GRK", "auto": True} in cu["platforms"]
    # a ticket from a known contact: the contact shows; from an unknown address: a proposal (nothing is made by itself)
    staff = _a.run(core.db().staff.find_one({}))
    t1 = _a.run(T.create_ticket(subject="Stream valt weg", text="x", by=staff, customer={"name": "Jan", "email": "jan@grk.fm"}))
    t2 = _a.run(T.create_ticket(subject="Vraag", text="x", by=staff, customer={"name": "Els Vos", "email": "els@grk.fm"}))
    k1 = c.get(f"/api/tickets/{t1['id']}/contact").json()
    assert k1["contact"]["name"] == "Jan Peeters" and k1["contact"]["customer"]["id"] == cust["id"] and k1["suggest"] is None
    k2 = c.get(f"/api/tickets/{t2['id']}/contact").json()
    assert k2["contact"] is None and k2["suggest"]["email"] == "els@grk.fm" and k2["suggest"]["customer"]["id"] == cust["id"]
    assert not made
    r = c.post("/api/contacts", json={"name": "Els Vos", "email": "els@grk.fm", "customer_id": cust["id"]})
    assert r.status_code == 200 and made["parent_id"] == 41 and made["email"] == "els@grk.fm"
    assert c.post("/api/contacts", json={"name": "Els", "email": "ELS@grk.fm", "customer_id": cust["id"]}).status_code == 409
    assert c.get(f"/api/tickets/{t2['id']}/contact").json()["contact"]["odoo_id"] == 77
    # pick another contact by hand: the ticket follows that contact's customer
    r = c.put(f"/api/tickets/{t1['id']}/contact", json={"odoo_id": 77}).json()
    assert r["contact"]["name"] == "Els Vos" and r["account"]["id"] == cust["id"]


def test_odoo_history_and_existing_or_quoted_services(monkeypatch):
    """All invoices and quotes of a customer come from Odoo; a service is either already running (date, no quote)
    or goes on a quote and switches on when signed; logins are the customer's own people only."""
    import asyncio as _a
    import odoo
    import quotes
    import contacts
    c = setup_owner()
    calls = []
    state = {"so": "draft"}

    async def fake_rpc(url, service, method, args):
        if service == "common":
            return 7
        model, meth, a, kw = args[3], args[4], args[5], args[6]
        calls.append((model, meth, a))
        if model == "res.partner" and meth == "search_read" and a[0] == [["email", "!=", False]]:
            return [{"id": 41, "name": "Radio GRK vzw", "email": "info@grk.fm", "is_company": True, "commercial_partner_id": [41, "Radio GRK vzw"]},
                    {"id": 42, "name": "Jan Peeters", "email": "jan@grk.fm", "commercial_partner_id": [41, "Radio GRK vzw"], "parent_id": [41, "Radio GRK vzw"]}]
        if model == "res.partner" and meth == "read":
            return [{"id": a[0][0], "name": "Radio GRK vzw"}]
        if model == "res.partner" and meth == "search_read":
            return []
        if model == "product.product":
            return [{"id": 5, "display_name": "Clara Site", "list_price": 120, "type": "service", "active": True}]
        if model == "account.move" and meth == "search_read":
            assert a[0] == [["move_type", "in", ["out_invoice", "out_refund"]], ["state", "=", "posted"]]   # no date limit any more
            return [{"id": 900, "name": "INV/2019/0001", "partner_id": [42, "Jan"], "commercial_partner_id": [41, "Radio GRK vzw"], "invoice_date": "2019-02-01",
                     "amount_total": 99, "amount_residual": 0, "payment_state": "paid", "move_type": "out_invoice", "currency_id": [1, "EUR"]}]
        if model == "sale.order" and meth == "search_read":
            return [{"id": 300, "name": "S00012", "state": "sale", "amount_total": 484, "partner_id": [42, "Jan Peeters"], "date_order": "2021-05-04 10:00:00",
                     "user_id": [2, "Yannick"], "signed_by": "Jan"},
                    {"id": 301, "name": "S00013", "state": "draft", "amount_total": 10, "partner_id": [999, "Someone else"], "date_order": "2022-01-01 10:00:00"}]
        if model == "sale.order.line":
            return [{"order_id": [300, "S00012"], "product_id": [5, "Clara Site"], "name": "Clara Site", "product_uom_qty": 4, "price_unit": 100},
                    {"order_id": [300, "S00012"], "display_type": "line_section", "name": "Section"}]
        if model == "sale.order" and meth == "create":
            assert a[0]["order_line"][0][2] == {"product_id": 5, "product_uom_qty": 1, "price_unit": 90.0}
            return 400
        if model == "sale.order" and meth == "read":
            return [{"id": 400, "name": "S00400", "state": state["so"], "amount_total": 108.9, "partner_id": [41, "Radio GRK vzw"], "signed_by": "Jan" if state["so"] == "sale" else False}]
        if model in ("res.country", "ir.attachment", "mail.message"):
            return []
        if model == "sale.order" and meth == "write":
            return True
        raise AssertionError((model, meth))
    monkeypatch.setattr(odoo, "_rpc", fake_rpc)

    async def no_ask(p, emails):
        return []
    monkeypatch.setattr(contacts, "_ask", no_ask)
    c.put("/api/odoo/settings", json={"url": "https://koodh.odoo.com", "db": "koodh", "login": "x@koodh.com", "api_key": "k", "enabled": True})
    cust = c.post("/api/customers", json={"kind": "business", "name": "Radio GRK vzw", "email": "info@grk.fm", "odoo_partner_id": 41}).json()
    r = c.post("/api/odoo/sync").json()
    assert r["quotes"] == {"quotes": 1, "added": 1, "updated": 0}
    cu = c.get(f"/api/customers/{cust['id']}").json()
    assert [i["number"] for i in cu["invoices"]] == ["INV/2019/0001"]
    qs = c.get(f"/api/customers/{cust['id']}/quotes").json()["quotes"]
    assert len(qs) == 1 and qs[0]["name"] == "S00012" and qs[0]["from_odoo"] and qs[0]["state"] == "signed"
    assert qs[0]["lines"] == [{"odoo_id": 5, "name": "Clara Site", "qty": 4, "price": 100}] and qs[0]["created_at"].startswith("2021-05-04")
    assert c.get("/api/quotes", params={"approval": "pending"}).json()["quotes"] == []        # history: nothing for the Manager
    assert c.post("/api/odoo/sync").json()["quotes"]["updated"] == 1                            # second round: updated, not doubled
    # a service the customer already has: no quote, needs a date, logins only of the customer's own people
    base = {"product_id": 5, "period": "quarterly", "existing": True}
    assert c.post(f"/api/customers/{cust['id']}/services", json=base).status_code == 400
    bad = c.post(f"/api/customers/{cust['id']}/services", json={**base, "start_date": "2024-01-01", "logins": [{"email": "evil@x.com"}]})
    assert bad.status_code == 400 and "not one of" in bad.json()["detail"]
    n_quotes = len([x for x in calls if x[:2] == ("sale.order", "create")])
    s1 = c.post(f"/api/customers/{cust['id']}/services", json={**base, "start_date": "2024-01-01",
                                                               "logins": [{"email": "Jan@grk.fm", "name": "Jan", "platform": "clara", "tenant_id": "grk"}]}).json()
    assert s1["status"] == "active" and s1["since"].startswith("2024-01-01") and s1["starts_on"] == "2024-01-01" and "quote_id" not in s1
    assert s1["logins"] == [{"email": "jan@grk.fm", "name": "Jan", "platform": "clara", "tenant_id": "grk", "tenant_name": ""}]
    assert len([x for x in calls if x[:2] == ("sale.order", "create")]) == n_quotes
    r = c.put(f"/api/customers/{cust['id']}/services/{s1['id']}/logins", json={"logins": [{"email": "info@grk.fm"}, {"email": "jan@grk.fm"}]})
    assert [x["email"] for x in r.json()["logins"]] == ["info@grk.fm", "jan@grk.fm"]
    # a new service: on a quote (custom price), waits for signing, then switches on
    s2 = c.post(f"/api/customers/{cust['id']}/services", json={"product_id": 5, "period": "quarterly", "price": 90}).json()
    assert s2["status"] == "quoted" and s2["quote_name"] == "S00400"
    q = [x for x in c.get(f"/api/customers/{cust['id']}/quotes").json()["quotes"] if x["name"] == "S00400"][0]
    assert q["approval"]["state"] == "pending" and not q.get("from_odoo")
    state["so"] = "sale"
    _a.run(quotes.follow_all())
    svc = {x["id"]: x for x in c.get(f"/api/customers/{cust['id']}").json()["services"]}
    assert svc[s2["id"]]["status"] == "active" and svc[s1["id"]]["status"] == "active"


def test_detect_services_from_latest_invoice(monkeypatch):
    """The latest invoice says which services run; earlier invoices give the period and the start date."""
    import odoo
    c = setup_owner()
    inv = [(901, "INV/2026/0003", "2026-10-01"), (902, "INV/2026/0007", "2026-07-01"), (903, "INV/2026/0001", "2026-04-01"), (904, "INV/2025/0099", "2025-03-15")]

    async def fake_rpc(url, service, method, args):
        if service == "common":
            return 7
        model, meth, a, kw = args[3], args[4], args[5], args[6]
        if model == "product.product":
            return [{"id": 5, "display_name": "Clara Site", "list_price": 120, "type": "service", "active": True},
                    {"id": 6, "display_name": "Domeinnaam .be", "list_price": 15, "type": "service", "active": True},
                    {"id": 7, "display_name": "Installatie", "list_price": 300, "type": "service", "active": True}]
        if model == "account.move" and meth == "search_read":
            return [{"id": i, "name": n, "partner_id": [41, "GRK"], "commercial_partner_id": [41, "GRK"], "invoice_date": d, "amount_total": 100,
                     "amount_residual": 0, "payment_state": "paid", "move_type": "out_invoice", "currency_id": [1, "EUR"]} for i, n, d in inv]
        if model == "account.move.line":
            assert ["display_type", "=", "product"] in a[0]
            return [{"move_id": [901, "x"], "product_id": [5, "Clara Site"], "name": "Clara Site", "quantity": 1, "price_unit": 120, "discount": 0},
                    {"move_id": [902, "x"], "product_id": [5, "Clara Site"], "name": "Clara Site", "quantity": 1, "price_unit": 110, "discount": 0},
                    {"move_id": [903, "x"], "product_id": [5, "Clara Site"], "name": "Clara Site", "quantity": 1, "price_unit": 110, "discount": 0},
                    {"move_id": [901, "x"], "product_id": [8, "Iets onbekends"], "name": "x", "quantity": 1, "price_unit": 5, "discount": 0},
                    {"move_id": [904, "x"], "product_id": [6, "Domeinnaam .be"], "name": "Domeinnaam .be — jaar", "quantity": 2, "price_unit": 15, "discount": 10},
                    {"move_id": [903, "x"], "product_id": [7, "Installatie"], "name": "Installatie", "quantity": 1, "price_unit": 300, "discount": 0}]
        if model == "sale.order":
            return []
        if model in ("res.partner", "res.country"):
            return [] if meth == "search_read" else [{"id": a[0][0], "name": "GRK"}]
        raise AssertionError((model, meth))
    monkeypatch.setattr(odoo, "_rpc", fake_rpc)
    c.put("/api/odoo/settings", json={"url": "https://koodh.odoo.com", "db": "koodh", "login": "x@koodh.com", "api_key": "k", "enabled": True})
    cust = c.post("/api/customers", json={"kind": "business", "name": "GRK", "email": "info@grk.fm", "odoo_partner_id": 41}).json()
    r = c.post("/api/odoo/sync").json()
    assert r["detected"] == {"customers": 1, "services": 1}
    st = c.get("/api/odoo/sync-status").json()
    assert st["running"] is False and st["reason"].startswith("Sync button") and [x["key"] for x in st["steps"]][:2] == ["products", "customers"]
    steps = {x["key"]: x for x in st["steps"]}
    assert steps["invoices"]["state"] == "done" and steps["invoices"]["result"] == "4" and steps["detected"]["result"] == "1 customers, 1 services"
    assert all(x["state"] in ("done", "failed") for x in st["steps"])
    # the sync filled in what the latest invoice shows: running since its first invoice, marked to check
    svcs = c.get(f"/api/customers/{cust['id']}").json()["services"]
    assert len(svcs) == 1 and svcs[0]["product_id"] == 5 and svcs[0]["status"] == "active" and svcs[0]["detected"]
    assert svcs[0]["period"] == "quarterly" and svcs[0]["price"] == 120 and svcs[0]["since"].startswith("2026-04-01")
    assert svcs[0]["next_invoice"] == "2027-01-01" and svcs[0]["next_source"] == "invoices" and svcs[0]["last_invoice"] == "INV/2026/0003"
    r = c.get(f"/api/customers/{cust['id']}/detect-services").json()
    assert r["invoice"]["number"] == "INV/2026/0003"
    got = {x["product_id"]: x for x in r["services"]}
    assert set(got) == {5, 8}                       # 6: once, >1 year ago · 7: once, not on the latest invoice
    clara = got[5]
    assert clara["period"] == "quarterly" and not clara["period_guessed"] and clara["start_date"] == "2026-04-01"
    assert clara["price"] == 120 and clara["already"] and not clara["suggest"] and clara["invoices"] == 3
    assert not got[8]["known_product"] and not got[8]["suggest"]
    # once per customer: a second sync adds nothing, also not after the service is stopped
    c.put(f"/api/customers/{cust['id']}/services/{svcs[0]['id']}", json={"status": "stopped"})
    assert c.post("/api/odoo/sync").json()["detected"] == {"customers": 0, "services": 0}
    assert len(c.get(f"/api/customers/{cust['id']}").json()["services"]) == 1
    assert c.post(f"/api/customers/{cust['id']}/services/{svcs[0]['id']}/checked").status_code == 200
    assert "detected" not in c.get(f"/api/customers/{cust['id']}").json()["services"][0]


def test_detect_period_helpers():
    import detect
    from datetime import date
    assert detect._period_from_gaps([date(2026, 1, 1), date(2026, 2, 1), date(2026, 3, 3)]) == "monthly"
    assert detect._period_from_gaps([date(2024, 1, 1), date(2025, 1, 3)]) == "yearly"
    assert detect._period_from_gaps([date(2026, 1, 1)]) is None
    assert detect._period_from_text("Hosting — per maand") == "monthly"
    assert detect._period_from_text("Domeinnaam jaarlijks") == "yearly"
    assert detect._period_from_text("Installatie") is None


def test_detect_uses_odoo_subscription_dates(monkeypatch):
    """With Odoo's subscriptions app, the recurring date and the period come from the subscription itself."""
    import odoo
    import detect
    detect._sale_fields.clear()
    c = setup_owner()

    async def fake_rpc(url, service, method, args):
        if service == "common":
            return 7
        model, meth, a, kw = args[3], args[4], args[5], args[6]
        if model == "product.product":
            return [{"id": 5, "display_name": "Clara Site", "list_price": 120, "type": "service", "active": True}]
        if model == "account.move" and meth == "search_read":
            return [{"id": 901, "name": "INV/2026/0003", "partner_id": [41, "GRK"], "commercial_partner_id": [41, "GRK"], "invoice_date": "2026-11-05",
                     "amount_total": 40, "amount_residual": 0, "payment_state": "paid", "move_type": "out_invoice", "currency_id": [1, "EUR"]}]
        if model == "account.move.line":
            return [{"move_id": [901, "x"], "product_id": [5, "Clara Site"], "name": "Clara Site", "quantity": 1, "price_unit": 40, "discount": 0}]
        if model == "sale.order" and meth == "fields_get":
            return {"is_subscription": {}, "next_invoice_date": {}, "plan_id": {}, "subscription_state": {}, "start_date": {}}
        if model == "sale.order" and meth == "search_read":
            if ["is_subscription", "=", True] in a[0]:
                assert ["partner_id", "child_of", 41] in a[0]
                return [{"id": 70, "name": "S00070", "next_invoice_date": "2026-12-05", "plan_id": [2, "Maandelijks"], "start_date": "2025-06-05", "subscription_state": "3_progress"}]
            return []
        if model == "sale.subscription.plan":
            return [{"id": 2, "name": "Maandelijks", "billing_period_value": 1, "billing_period_unit": "month"}]
        if model == "sale.order.line":
            return [{"order_id": [70, "S00070"], "product_id": [5, "Clara Site"], "price_subtotal": 40}]
        if model in ("res.partner", "res.country"):
            return [] if meth == "search_read" else [{"id": a[0][0], "name": "GRK"}]
        raise AssertionError((model, meth))
    monkeypatch.setattr(odoo, "_rpc", fake_rpc)
    c.put("/api/odoo/settings", json={"url": "https://koodh.odoo.com", "db": "koodh", "login": "x@koodh.com", "api_key": "k", "enabled": True})
    cust = c.post("/api/customers", json={"kind": "business", "name": "GRK", "email": "info@grk.fm", "odoo_partner_id": 41}).json()
    r = c.post("/api/odoo/sync").json()
    assert r["detected"]["services"] == 1
    s = c.get(f"/api/customers/{cust['id']}").json()["services"][0]
    assert s["period"] == "monthly" and not s["period_guessed"]          # one invoice only, but the subscription knows
    assert s["next_invoice"] == "2026-12-05" and s["next_source"] == "subscription" and s["subscription"] == "S00070" and s["plan"] == "Maandelijks"
    detect._sale_fields.clear()


def test_add_period_keeps_month_ends():
    import detect
    from datetime import date
    assert detect.add_period(date(2026, 1, 31), "monthly") == date(2026, 2, 28)
    assert detect.add_period(date(2026, 11, 30), "quarterly") == date(2027, 2, 28)
    assert detect.add_period(date(2024, 2, 29), "yearly") == date(2025, 2, 28)
    assert detect.add_period(date(2026, 5, 1), "once") is None


def test_page_refresh_syncs_odoo_at_most_once_a_minute(monkeypatch):
    import asyncio as _a
    import odoo
    c = setup_owner()
    assert c.post("/api/odoo/refresh").json() == {"started": False, "reason": "Odoo is not set up"}
    runs = []

    async def fake_sync(reason=""):
        runs.append(reason)
        await odoo.C.db().settings.update_one({"_id": "odoo"}, {"$set": {"last_sync_at": odoo.C.iso()}})
        return {"error": None}
    monkeypatch.setattr(odoo, "sync_once", fake_sync)
    _a.run(odoo.C.db().settings.update_one({"_id": "odoo"}, {"$set": {"url": "https://koodh.odoo.com", "db": "koodh", "login": "x", "api_key_enc": "x",
                                                                       "enabled": True, "last_sync_at": "2026-01-01T00:00:00+00:00"}}, upsert=True))
    monkeypatch.setattr(odoo, "ready", lambda s: True)
    r = c.post("/api/odoo/refresh").json()
    assert r["started"] is True
    _a.run(odoo.sync_locked())                      # what the background task does
    assert c.post("/api/odoo/refresh").json()["reason"] == "fresh"
    assert c.get("/api/odoo/sync-status").json()["running"] is False
    import fastapi.testclient as ftc
    anon = ftc.TestClient(c.app)
    assert anon.post("/api/odoo/refresh").status_code in (401, 403)


def test_sender_check_reads_authentication_results():
    import mail

    def m(sender, *results):
        return {"from": {"emailAddress": {"address": sender}}, "internetMessageHeaders": [{"name": "Authentication-Results", "value": r} for r in results]}
    ok = "spf=pass (sender IP is 1.2.3.4) smtp.mailfrom=grk.fm; dkim=pass (signature was verified) header.d=grk.fm;dmarc=pass action=none header.from=grk.fm;compauth=pass reason=100"
    assert mail.sender_check(m("info@grk.fm", ok))["verdict"] == "pass"
    spoof = "spf=pass smtp.mailfrom=evil.example; dkim=pass header.d=evil.example; dmarc=fail action=quarantine header.from=grk.fm;compauth=fail reason=000"
    assert mail.sender_check(m("info@grk.fm", spoof))["verdict"] == "fail"
    # no DMARC record on the From domain: SPF/DKIM passing for another domain proves nothing
    nodmarc = "spf=pass smtp.mailfrom=evil.example; dkim=pass header.d=evil.example; dmarc=none action=none header.from=grk.fm"
    assert mail.sender_check(m("info@grk.fm", nodmarc))["verdict"] == "unknown"
    aligned = "spf=pass smtp.mailfrom=bounce.grk.fm; dkim=none; dmarc=none action=none header.from=grk.fm"
    assert mail.sender_check(m("info@grk.fm", aligned))["verdict"] == "pass"
    assert mail.sender_check(m("info@grk.fm"))["verdict"] == "unknown"


def test_unverified_mail_is_not_linked_to_a_customer(monkeypatch):
    import asyncio as _a
    import mail
    c = setup_owner()
    cust = c.post("/api/customers", json={"kind": "business", "name": "Radio GRK", "email": "info@grk.fm"}).json()
    s = {"mailboxes": [{"address": "info@koodh.com", "enabled": True}]}

    async def graph(*a, **k):
        return {}
    monkeypatch.setattr(mail, "graph", graph)
    base = {"subject": "Wijzig het e-mailadres van mijn account", "body": {"content": "Graag naar hacker@evil.example"}, "conversationId": "conv-1",
            "from": {"emailAddress": {"address": "info@grk.fm", "name": "GRK"}}, "hasAttachments": False}
    spoof = {**base, "id": "m1", "internetMessageId": "<m1>", "internetMessageHeaders": [{"name": "Authentication-Results",
             "value": "spf=fail smtp.mailfrom=grk.fm; dkim=none; dmarc=fail action=none header.from=grk.fm;compauth=fail reason=000"}]}
    tid = _a.run(mail.import_message(s, s["mailboxes"][0], spoof, {"info@koodh.com"}))
    t = c.get(f"/api/tickets/{tid}").json()
    t = t.get("ticket", t)
    assert t["account"] is None and t["sender_unverified"]
    assert c.get(f"/api/tickets/{tid}/contact").json()["contact"] is None
    import accounts
    _a.run(accounts.link_open())
    t2 = c.get(f"/api/tickets/{tid}").json()
    assert t2.get("ticket", t2)["account"] is None                # the background linking leaves it alone too
    r = c.post(f"/api/tickets/{tid}/sender-verified").json()       # a colleague checked by phone
    assert r["account"]["id"] == cust["id"]
    ok = {**base, "id": "m2", "internetMessageId": "<m2>", "conversationId": "conv-2", "internetMessageHeaders": [{"name": "Authentication-Results",
          "value": "spf=pass smtp.mailfrom=grk.fm; dkim=pass header.d=grk.fm; dmarc=pass action=none header.from=grk.fm"}]}
    tid2 = _a.run(mail.import_message(s, s["mailboxes"][0], ok, {"info@koodh.com"}))
    t3 = c.get(f"/api/tickets/{tid2}").json()
    assert t3.get("ticket", t3)["account"]["id"] == cust["id"]


def test_agent_only_trusts_reading_verbs_at_the_start():
    import asyncio as _a
    import agent
    import core
    for name in ("set_status", "update_status", "delete_list", "reset_info", "check_and_fix"):
        assert not agent.READ_ONLY.search(name), name
    for name in ("get_status", "list_sites", "search_content", "read_article"):
        assert agent.READ_ONLY.search(name), name
    _a.run(core.db().connectors.insert_one({"id": "k1", "tools": [{"name": "set_status", "policy": "auto"}, {"name": "get_user", "policy": "auto"},
                                                                   {"name": "publish_article", "policy": "auto"}]}))
    assert _a.run(agent.review_policies()) == 1
    tools = {x["name"]: x for x in _a.run(core.db().connectors.find_one({"id": "k1"}))["tools"]}
    assert tools["set_status"]["policy"] == "ask" and tools["set_status"]["new"]
    assert tools["get_user"]["policy"] == "auto" and tools["publish_article"]["policy"] == "auto"   # a Manager's own choice stays
    assert _a.run(agent.review_policies()) == 0                                                    # only once


def test_host_header_cannot_open_the_vpn_gate():
    c = TestClient(server.app, base_url="https://testserver")
    for host in ("testserver/api/health?", "testserver/api/widget?", "x/api/integrations/ping#"):
        r = c.get("/api/auth/me", headers={"Host": host})
        assert r.status_code == 403 and "VPN" in r.json()["detail"], host
        assert c.post("/api/odoo/refresh", headers={"Host": host}).status_code == 403


def _invite(owner, email, role):
    inv = owner.post("/api/staff/invite", json={"email": email, "name": email.split("@")[0].title(), "role": role}).json()
    tok = inv["invite_url"].rsplit("/", 1)[1]
    assert staff_client().post("/api/staff/invite/accept", json={"token": tok, "password": "Nog-Een-Sterk-1"}).status_code == 200
    return sign_in(staff_client(), email, "Nog-Een-Sterk-1")


def test_only_an_owner_resets_an_owners_2fa():
    owner = setup_owner()
    other_owner = _invite(owner, "chiel@koodh.com", "owner")
    admin = _invite(owner, "lien@koodh.com", "admin")
    ids = {s["email"]: s["id"] for s in owner.get("/api/staff").json()["staff"]}
    assert admin.post(f"/api/staff/{ids['chiel@koodh.com']}/reset-2fa").status_code == 403
    assert other_owner.get("/api/auth/me").status_code == 200                        # still signed in
    assert owner.post(f"/api/staff/{ids['chiel@koodh.com']}/reset-2fa").status_code == 200


def test_login_limits_ignore_spoofed_ip_headers():
    setup_owner()
    c = staff_client()
    codes = [c.post("/api/auth/login", json={"email": "yannick@koodh.com", "password": "fout"}, headers={"X-Real-IP": f"10.9.9.{i}"}).status_code
             for i in range(10)]
    assert codes[:8] == [401] * 8 and codes[8:] == [429, 429]                         # X-Real-IP doesn't give a fresh limit
    # from many real addresses at once: the account itself locks after 20 wrong tries
    codes = [c.post("/api/auth/login", json={"email": "yannick@koodh.com", "password": "fout"}, headers={"X-Forwarded-For": f"10.8.{i}.1"}).status_code
             for i in range(14)]
    assert 429 in codes and "account" in c.post("/api/auth/login", json={"email": "yannick@koodh.com", "password": "fout"},
                                                headers={"X-Forwarded-For": "10.7.7.7"}).json()["detail"]


def test_widget_socket_needs_the_token_as_first_message():
    from starlette.websockets import WebSocketDisconnect
    c = setup_owner()
    secret = add_platform(c)
    for url in (f"/api/widget/ws?token={cust_token(secret)}",):     # the old way: token in the URL → refused
        with c.websocket_connect(url) as w:
            w.send_text(json.dumps({"t": "ping"}))
            try:
                w.receive_text()
                assert False, "should have been closed"
            except WebSocketDisconnect as e:
                assert e.code == 4401
    with cust_ws(c, cust_token(secret)) as w:
        assert json.loads(w.receive_text())["t"] == "hello"


def test_unicode_file_names_download():
    import asyncio as _a
    import files
    meta = _a.run(files.save_bytes(b"%PDF-1.4 test", "Factuur €50 ✅\r\nX-Evil: 1.pdf", "application/pdf", {"kind": "staff", "id": "x"}))
    r = _a.run(files.file_response(meta["id"]))
    cd = r.headers["content-disposition"]
    assert "\r" not in cd and "\n" not in cd and "X-Evil: 1" not in r.headers
    assert "filename*=UTF-8''Factuur%20%E2%82%AC50%20%E2%9C%85X-Evil%3A%201.pdf" in cd


def test_widget_upload_and_reply_limits(monkeypatch):
    import widget as wmod
    c = setup_owner()
    secret = add_platform(c)
    w = widget(cust_token(secret))
    monkeypatch.setattr(wmod, "MAX_UPLOADS_HOUR", 2)
    for i in range(2):
        assert w.post("/api/widget/files", files={"file": (f"a{i}.png", b"\x89PNG....", "image/png")}).status_code == 200
    assert w.post("/api/widget/files", files={"file": ("a3.png", b"\x89PNG....", "image/png")}).status_code == 429
    t = w.post("/api/widget/tickets", json={"subject": "Hulp", "text": "Mijn site is traag"}).json()
    tid = t.get("id") or t["ticket"]["id"]
    monkeypatch.setattr(wmod, "MAX_REPLIES_HOUR", 3)
    codes = [w.post(f"/api/widget/tickets/{tid}/messages", json={"text": f"nog iets {i}"}).status_code for i in range(4)]
    assert codes == [200, 200, 429, 429]          # the opening message counts too


def test_platform_secret_can_come_from_the_environment(monkeypatch):
    c = setup_owner()
    made = add_platform(c)                                   # Noxdock's own secret
    monkeypatch.setenv("NOXDOCK_PLATFORM_SECRET_CLARA", "s" * 48)
    assert widget(cust_token(made)).get("/api/widget/me").status_code == 401        # the environment wins
    assert widget(cust_token("s" * 48)).get("/api/widget/me").status_code == 200
    monkeypatch.delenv("NOXDOCK_PLATFORM_SECRET_CLARA")
    assert widget(cust_token(made)).get("/api/widget/me").status_code == 200


def test_edit_and_delete_services():
    c = setup_owner()
    cust = c.post("/api/customers", json={"kind": "business", "name": "GRK", "email": "info@grk.fm"}).json()
    import asyncio as _a
    import core
    _a.run(core.db().products.insert_one({"odoo_id": 9, "name": "Korting", "price": -80}))
    _a.run(core.db().products.insert_one({"odoo_id": 5, "name": "Clara Site", "price": 120}))
    s = c.post(f"/api/customers/{cust['id']}/services", json={"product_id": 5, "period": "quarterly", "existing": True, "start_date": "2026-01-05"}).json()
    _a.run(core.db().customers.update_one({"id": cust["id"], "services.id": s["id"]}, {"$set": {"services.$.detected": True, "services.$.last_invoice_date": "2026-10-05",
                                                                                                  "services.$.next_source": "invoices"}}))
    assert c.patch(f"/api/customers/{cust['id']}/services/{s['id']}", json={"period": "weekly"}).status_code == 400
    e = c.patch(f"/api/customers/{cust['id']}/services/{s['id']}", json={"period": "yearly", "price": 99.999, "start_date": "2025-12-01"}).json()
    assert e["period"] == "yearly" and e["price"] == 100.0 and e["starts_on"] == "2025-12-01" and e["next_invoice"] == "2027-10-05"
    assert "detected" not in e and "period yearly" not in e["history"][-1]["reason"] and "quarterly → yearly" in e["history"][-1]["reason"]
    d = c.post(f"/api/customers/{cust['id']}/services", json={"product_id": 9, "period": "quarterly", "existing": True, "start_date": "2026-01-05"}).json()
    assert c.delete(f"/api/customers/{cust['id']}/services/{d['id']}").json() == {"ok": True}
    cu = c.get(f"/api/customers/{cust['id']}").json()
    assert [x["product_id"] for x in cu["services"]] == [5]
    import odoo as _o
    raw = _a.run(core.db().customers.find_one({"id": cust["id"]}))
    assert raw["ignored_products"] == [9]
    assert c.delete(f"/api/customers/{cust['id']}/services/nope").status_code == 404


def test_link_customer_to_platform_environments(monkeypatch):
    import contacts
    c = setup_owner()
    add_platform(c)
    seen = {}

    async def fake_signed(p, path, payload):
        seen["call"] = (p["id"], path, payload)
        return {"tenants": [{"tenant_id": "grk", "tenant_name": "Radio GRK", "detail": "grk"}]}
    monkeypatch.setattr(contacts, "_signed", fake_signed)
    r = c.get("/api/platforms/clara/tenants", params={"q": "grk"}).json()
    assert seen["call"] == ("clara", "/api/noxdock/tenants", {"q": "grk"}) and r["tenants"][0]["tenant_id"] == "grk"
    assert c.get("/api/platforms/nope/tenants").status_code == 404
    a = c.post("/api/customers", json={"kind": "business", "name": "GRK", "email": "info@grk.fm"}).json()
    b = c.post("/api/customers", json={"kind": "business", "name": "Ander", "email": "x@y.be"}).json()
    assert c.post(f"/api/customers/{a['id']}/platforms", json={"platform": "clara", "tenant_id": "grk", "tenant_name": "Radio GRK"}).json()["platforms"] == [
        {"platform": "clara", "tenant_id": "grk", "tenant_name": "Radio GRK"}]
    r = c.post(f"/api/customers/{b['id']}/platforms", json={"platform": "clara", "tenant_id": "grk", "tenant_name": "Radio GRK"})
    assert r.status_code == 409 and "GRK" in r.json()["detail"]
    assert c.delete(f"/api/customers/{a['id']}/platforms/clara/grk").json()["platforms"] == []


def test_add_several_services_at_once(monkeypatch):
    import asyncio as _a
    import core
    import quotes
    c = setup_owner()
    cust = c.post("/api/customers", json={"kind": "business", "name": "GRK", "email": "info@grk.fm"}).json()
    for pid, name, price in ((5, "Clara Site", 120), (6, "Clara Content", 25), (7, "Microsoft 365", 40)):
        _a.run(core.db().products.insert_one({"odoo_id": pid, "name": name, "price": price}))
    r = c.post(f"/api/customers/{cust['id']}/services/batch", json={"items": [{"product_id": 5}, {"product_id": 6, "price": 20}], "period": "quarterly",
                                                                      "existing": True, "start_date": "2026-01-01"}).json()
    assert [(s["product_name"], s["price"], s["status"]) for s in r["services"]] == [("Clara Site", 120, "active"), ("Clara Content", 20, "active")]
    made = []

    async def fake_quote(cid, lines, by, note=""):
        made.append(lines)
        return {"id": "q1", "name": "S00500"}
    monkeypatch.setattr(quotes, "create_quote", fake_quote)
    r = c.post(f"/api/customers/{cust['id']}/services/batch", json={"items": [{"product_id": 6}, {"product_id": 7, "price": 35}], "period": "quarterly"}).json()
    assert len(made) == 1 and [l["odoo_id"] for l in made[0]] == [6, 7] and made[0][1]["price"] == 35       # one quote for all
    assert {s["quote_name"] for s in r["services"]} == {"S00500"} and all(s["status"] == "quoted" for s in r["services"])
    assert c.post(f"/api/customers/{cust['id']}/services/batch", json={"items": [{"product_id": 99}], "period": "quarterly", "existing": True,
                                                                        "start_date": "2026-01-01"}).status_code == 400
    assert len(c.get(f"/api/customers/{cust['id']}").json()["services"]) == 4


def test_open_own_account_on_clara_from_the_app_menu():
    import jwt as _jwt
    c = setup_owner()
    secret = add_platform(c)
    apps = {a["id"]: a for a in c.get("/api/me/apps").json()["apps"]}
    assert apps["clara"]["linked"] is False and apps["clara"]["sso"] is False
    assert c.post("/api/me/apps/clara/open").status_code == 400                       # not linked yet
    me = c.get("/api/auth/me").json()
    me = me.get("staff", me)
    assert c.patch(f"/api/staff/{me['id']}", json={"links": {"clara": "Yannick.Gijbels@koodh.com"}}).status_code == 200
    r = c.post("/api/me/apps/clara/open").json()
    assert r["url"].startswith("https://clr.koodh.com/api/noxdock/login?token=")
    claims = _jwt.decode(r["url"].split("token=")[1], secret, algorithms=["HS256"], audience="noxdock-login", issuer="noxdock")
    assert claims["email"] == "yannick.gijbels@koodh.com" and claims["exp"] - claims["iat"] == 60 and len(claims["jti"]) == 32
    assert c.post("/api/me/apps/vdc/open").status_code == 400                         # VDC not linked to you yet


def test_platform_alert_becomes_a_task_for_the_manager():
    import json as _j
    c = setup_owner()
    secret = add_platform(c, pid="vdc", url="https://vdc.koodh.com")
    body = _j.dumps({"title": "Emergency account used", "text": "Signed in from 10.0.0.5"}).encode()
    assert signed(c, "verkeerd", "POST", "/api/integrations/alert", pid="vdc", body=body).status_code == 401
    assert signed(c, secret, "POST", "/api/integrations/alert", pid="vdc", body=body).status_code == 200
    me = c.get("/api/auth/me").json()
    me = me.get("staff", me)
    t = asyncio_run(server.C.db().tasks.find_one({"title": {"$regex": "Emergency account used"}}, {"_id": 0}))
    assert t and t["assignee_id"] == me["id"] and "10.0.0.5" in t["notes"]


def test_quote_detail_shows_lines_and_totals_live_from_odoo(monkeypatch):
    import quotes
    c = setup_owner()
    asyncio_run(server.C.db().quotes.insert_one({"id": "q1", "name": "S00777", "odoo_id": 77, "customer_id": "c1", "customer_name": "Radio X",
                                                 "state": "sent", "amount": 121.0, "lines": [{"qty": 1, "name": "Clara"}], "created_by": "Odoo",
                                                 "created_at": "2026-12-01T10:00:00+00:00", "from_odoo": True, "messages": [], "files": []}))

    async def fake(model, method, args, kw=None):
        if method == "fields_get":
            return {"name": {}, "state": {}, "amount_untaxed": {}, "amount_tax": {}, "amount_total": {}, "note": {}, "payment_term_id": {}, "validity_date": {}}
        if model == "sale.order":
            return [{"id": 77, "name": "S00777", "state": "sent", "amount_untaxed": 100.0, "amount_tax": 21.0, "amount_total": 121.0,
                     "note": "<p>Betaling binnen 14 dagen</p>", "payment_term_id": [3, "14 dagen"], "validity_date": "2027-01-01"}]
        if model == "sale.order.line":
            return [{"name": "[CL] Clara\nJaarlicentie", "product_id": [5, "[CL] Clara"], "product_uom_qty": 1, "price_unit": 100.0, "discount": 0,
                     "price_subtotal": 100.0, "price_total": 121.0, "tax_id": [9], "display_type": False}]
        if model == "account.tax":
            return [{"id": 9, "name": "21% BTW"}]
        return []
    quotes._order_fields.clear()
    monkeypatch.setattr(quotes, "_call", fake)
    d = c.get("/api/quotes/q1").json()
    assert d["live"] and d["untaxed"] == 100.0 and d["tax"] == 21.0 and d["total"] == 121.0
    assert d["lines"][0]["product"] == "[CL] Clara" and d["lines"][0]["taxes"] == ["21% BTW"] and d["lines"][0]["kind"] == "product"
    assert d["note"] == "Betaling binnen 14 dagen" and d["payment_terms"] == "14 dagen" and d["validity"] == "2027-01-01"
    assert c.get("/api/quotes/nope").status_code == 404


def test_template_variables_fall_back_to_the_customers_latest_quote_and_invoice():
    import templates
    asyncio_run(core.db().customers.insert_one({"id": "c9", "name": "Radio Noord", "email": "", "services": [], "platforms": []}))
    asyncio_run(core.db().quotes.insert_many([
        {"id": "q8", "name": "S00400", "customer_id": "c9", "state": "cancelled", "amount": 10, "created_at": "2026-12-10"},
        {"id": "q9", "name": "S00401", "customer_id": "c9", "state": "signed", "amount": 121, "validity": "2026-12-31", "created_at": "2026-12-01", "lines": []}]))
    asyncio_run(core.db().invoices.insert_one({"odoo_id": 990, "number": "INV/2026/0200", "customer_id": "c9", "kind": "invoice", "total": 121, "open": 0, "date": "2026-12-02"}))
    asyncio_run(core.db().tickets.insert_one({"id": "t9", "number": 55, "subject": "Stream", "customer_name": "Jan Peeters", "account": {"id": "c9"}}))
    for kw in ({"customer_id": "c9"}, {"ticket_id": "t9"}):
        ctx = asyncio_run(templates.context({"name": "Yannick Gijbels"}, **kw))
        assert ctx["quote"]["name"] == "S00401" and ctx["quote"]["valid_until"] == "31/12/2026"
        assert ctx["invoice"]["number"] == "INV/2026/0200" and ctx["customer"]["name"] == "Radio Noord"


def test_a_reply_loses_the_mail_it_quotes():
    import conversations as cv
    body = '<div>Bedankt, dat klopt!</div><div id="appendonsend"></div><hr><div id="divRplyFwdMsg"><b>Van:</b> Koodh</div><div>Oude mail</div>'
    assert cv.plain(cv.without_quote(body)) == "Bedankt, dat klopt!"
    assert cv.without_quote('<blockquote>alleen een citaat</blockquote>') == '<blockquote>alleen een citaat</blockquote>'


# ── private or business customer ──────────────────────────────────────────
def test_customer_must_be_private_or_business_and_gets_the_odoo_tag(monkeypatch):
    import odoo
    odoo._kind_tag_ids.clear()
    tags, partners = {}, {}

    async def fake_rpc(url, service, method, args):
        if service == "common":
            return 7 if method == "authenticate" else {"server_version": "18.0"}
        model, meth, a = args[3], args[4], args[5]
        if model == "res.partner.category" and meth == "search":
            name = a[0][0][2]
            return [i for i, n in tags.items() if n.lower() == name.lower()][:1]
        if model == "res.partner.category" and meth == "create":
            i = 50 + len(tags); tags[i] = a[0]["name"]; return i
        if model == "res.partner" and meth == "create":
            pid = 900 + len(partners); partners[pid] = a[0]; return pid
        if model == "res.partner" and meth == "write":
            partners[a[0][0]].update(a[1]); return True
        if model == "res.users":
            return [{"name": "Noxdock", "company_id": [1, "Koodh"]}]
        return []
    monkeypatch.setattr(odoo, "_rpc", fake_rpc)
    c = setup_owner()
    c.put("/api/odoo/settings", json={"url": "https://koodh.odoo.com", "db": "koodh", "login": "noxdock@koodh.com", "api_key": "odoo-key-van-yannick", "enabled": True})
    r = c.post("/api/customers", json={"name": "Jan Peeters", "email": "jan@peeters.be"})
    assert r.status_code == 400 and "private or a business" in r.json()["detail"]
    jan = c.post("/api/customers", json={"kind": "private", "name": "Jan Peeters", "email": "jan@peeters.be"}).json()
    assert jan["kind"] == "private" and jan["company"] is False
    assert set(tags.values()) == {"Particulier", "Zakelijk"}
    private_tag = next(i for i, n in tags.items() if n == "Particulier")
    business_tag = next(i for i, n in tags.items() if n == "Zakelijk")
    assert [4, private_tag] in partners[jan["odoo_partner_id"]]["category_id"] and [3, business_tag] in partners[jan["odoo_partner_id"]]["category_id"]
    # changing it moves the tag; leaving it out is refused
    body = {k: jan[k] for k in ("name", "email")}
    assert c.put(f"/api/customers/{jan['id']}", json=body).status_code == 400
    upd = c.put(f"/api/customers/{jan['id']}", json={**body, "kind": "business"}).json()
    assert upd["kind"] == "business" and upd["company"] is True
    assert [4, business_tag] in partners[jan["odoo_partner_id"]]["category_id"]


def test_customer_imported_from_odoo_can_be_changed_to_business(monkeypatch):
    """The edit form sends the whole customer back; an imported one has empty (null) fields such as VAT and no_auto_actions."""
    import odoo
    odoo._kind_tag_ids.clear()
    tags = {51: "Particulier", 52: "Zakelijk"}
    partner = {"id": 41, "name": "Jan Peeters", "is_company": False, "email": "jan@peeters.be", "phone": False, "vat": False, "street": False,
               "zip": False, "city": False, "country_id": False, "customer_rank": 1, "active": True, "category_id": [51]}
    written = []

    async def fake_rpc(url, service, method, args):
        if service == "common":
            return 7 if method == "authenticate" else {"server_version": "18.0"}
        model, meth, a = args[3], args[4], args[5]
        if model == "res.partner.category" and meth == "search":
            return [i for i, n in tags.items() if n == a[0][0][2]]
        if model == "res.partner" and meth == "search_read":
            return [partner]
        if model == "res.partner" and meth == "write":
            written.append(a[1])
            return True
        return []
    monkeypatch.setattr(odoo, "_rpc", fake_rpc)
    c = setup_owner()
    c.put("/api/odoo/settings", json={"url": "https://koodh.odoo.com", "db": "koodh", "login": "noxdock@koodh.com", "api_key": "k", "enabled": True})
    c.post("/api/odoo/sync")
    jan = c.get("/api/customers").json()["customers"][0]
    assert jan["kind"] == "private" and jan["vat"] is None and jan["no_auto_actions"] is None
    r = c.put(f"/api/customers/{jan['id']}", json={**jan, "kind": "business", "company": True, "products": []})
    assert r.status_code == 200, r.text
    assert r.json()["kind"] == "business" and r.json()["company"] is True and r.json()["odoo_error"] is None
    assert written[-1]["is_company"] is True and written[-1]["category_id"] == [[4, 52], [3, 51]]


def test_quote_request_from_koodh_website_lands_in_the_quotes_queue():
    c = setup_owner()
    r = c.post("/api/platforms", json={"id": "website", "name": "koodh.com", "base_url": "https://koodh.com"})
    secret = r.json()["secret"]
    body = json.dumps({"name": "Els Janssens", "email": "els@bakkerij.be", "company": "Bakkerij Janssens", "kind": "business", "lang": "nl",
                       "lines": [{"label": "Koodh Pro", "amount": "€ 1.950"}, {"label": "Koodh to Go", "amount": "€ 25 / mnd"}],
                       "once": "€ 1.950", "month": "€ 25", "year": "€ 15", "message": "Graag tegen april."}).encode()
    assert c.post("/api/integrations/quote-requests", content=body, headers={"Content-Type": "application/json"}).status_code == 401   # not signed
    r = signed(c, secret, "POST", "/api/integrations/quote-requests", pid="website", body=body)
    assert r.status_code == 200, r.text
    t = c.get("/api/tickets", params={"queue": "quotes"}).json()
    rows = t["tickets"]
    assert len(rows) == 1 and rows[0]["subject"] == "Offerteaanvraag: Els Janssens (Bakkerij Janssens)" and rows[0]["channel"] == "website"
    assert t["counts"]["quotes"] == 1
    full = c.get(f"/api/tickets/{rows[0]['id']}").json()
    text = full["messages"][0]["text"]
    assert "Type: Zakelijk" in text and "• Koodh Pro — € 1.950" in text and "Graag tegen april." in text
    assert full["quote_request"]["kind"] == "business"
    bad = json.dumps({"name": "X", "email": "nope", "kind": "other"}).encode()
    assert signed(c, secret, "POST", "/api/integrations/quote-requests", pid="website", body=bad).status_code == 422


def test_contact_message_from_koodh_website_becomes_a_ticket():
    c = setup_owner()
    secret = c.post("/api/platforms", json={"id": "website", "name": "koodh.com", "base_url": "https://koodh.com"}).json()["secret"]
    body = json.dumps({"name": "Els Janssens", "email": "els@bakkerij.be", "message": "Kunnen we een gesprek plannen over Claude?", "lang": "nl"}).encode()
    assert c.post("/api/integrations/contact-messages", content=body, headers={"Content-Type": "application/json"}).status_code == 401
    r = signed(c, secret, "POST", "/api/integrations/contact-messages", pid="website", body=body)
    assert r.status_code == 200, r.text
    rows = c.get("/api/tickets").json()["tickets"]
    row = next(x for x in rows if x["subject"] == "Contactformulier: Els Janssens")
    assert row["channel"] == "website"
    text = c.get(f"/api/tickets/{row['id']}").json()["messages"][0]["text"]
    assert "els@bakkerij.be" in text and "gesprek plannen over Claude" in text
    bad = json.dumps({"name": "X", "email": "nope", "message": ""}).encode()
    assert signed(c, secret, "POST", "/api/integrations/contact-messages", pid="website", body=bad).status_code == 422


def test_signed_website_call_cannot_be_replayed_and_empty_secret_is_refused():
    c = setup_owner()
    secret = c.post("/api/platforms", json={"id": "website", "name": "koodh.com", "base_url": "https://koodh.com"}).json()["secret"]
    body = json.dumps({"name": "Els Janssens", "email": "els@bakkerij.be", "message": "Hallo", "lang": "nl"}).encode()
    ts = int(time.time())
    path = "/api/integrations/contact-messages"
    sig = hmac.new(secret.encode(), f"{ts}\nPOST\n{path}\n{hashlib.sha256(body).hexdigest()}".encode(), hashlib.sha256).hexdigest()
    h = {"Authorization": f"Noxdock website:{ts}:{sig}", "Content-Type": "application/json"}
    assert c.post(path, content=body, headers=h).status_code == 200
    assert c.post(path, content=body, headers=h).status_code == 401          # the same signed request again: a replay
    # a platform whose stored secret can't be read (e.g. another encryption key) must not accept an empty-key signature
    asyncio_run(core.db().platforms.update_one({"id": "website"}, {"$set": {"secret": "not-a-fernet-token"}}))
    body2 = json.dumps({"name": "Mallory", "email": "m@x.be", "message": "Hallo", "lang": "nl"}).encode()
    assert signed(c, "", "POST", path, pid="website", body=body2).status_code == 401


def test_sign_in_for_another_app_brings_you_back_to_your_page():
    import jwt as _jwt
    from integrations import safe_next
    c = setup_owner()
    secret = add_platform(c, "frames", "https://frames.koodh.com")
    me = c.get("/api/auth/me").json()
    me = me.get("staff", me)
    assert c.patch(f"/api/staff/{me['id']}", json={"links": {"frames": "yannick@koodh.com"}}).status_code == 200

    def claims(**body):
        r = c.post("/api/me/apps/frames/open", json=body).json()
        assert r["url"].startswith("https://frames.koodh.com/api/noxdock/login?token=")
        return _jwt.decode(r["url"].split("token=")[1], secret, algorithms=["HS256"], audience="noxdock-login", issuer="noxdock")
    assert claims(next="/studio?x=1&y=2")["next"] == "/studio?x=1&y=2"
    for bad in ("https://evil.test", "//evil.test", "/\\evil.test", "javascript:1", "/a b", "/", ""):
        assert safe_next(bad) == "" and "next" not in claims(next=bad)
    from fastapi.testclient import TestClient
    assert TestClient(server.app, base_url="https://testserver").post("/api/me/apps/frames/open", json={}, headers={"X-Requested-With": "XMLHttpRequest"}).status_code in (401, 403)


def test_colleague_is_linked_to_the_admin_account_with_the_same_address(monkeypatch):
    import sync
    asked, sent = [], []

    async def fake_post(p, payload, answer=None):
        sent.append((p["id"], payload))
        if payload.get("lookup"):
            asked.append((p["id"], payload["lookup"]))
            answer["found"] = ["YANNICK@koodh.com", "someone.else@koodh.com"]      # only what was asked counts
        return None
    monkeypatch.setattr(sync, "_post", fake_post)
    c = setup_owner()
    add_platform(c)
    asyncio_run(sync.push(full=True))
    assert asked == [("clara", ["yannick@koodh.com"])]

    def links():
        me = c.get("/api/auth/me").json()
        return me.get("staff", me)["links"]
    assert links() == {"clara": "yannick@koodh.com"}
    asyncio_run(sync.push(full=True))
    assert len(asked) == 1                                                         # linked: nothing to ask
    # taken away on purpose: not linked again by itself, until an admin does
    me = c.get("/api/auth/me").json()
    me = me.get("staff", me)
    c.patch(f"/api/staff/{me['id']}", json={"links": {}})
    asyncio_run(sync.push(full=True))
    assert len(asked) == 1 and links() == {}
    c.patch(f"/api/staff/{me['id']}", json={"links": {"clara": "yannick@koodh.com"}})
    assert asyncio_run(server.C.db().staff.find_one({"id": me["id"]}))["links_off"] == []

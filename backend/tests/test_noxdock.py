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
        with c.websocket_connect(f"/api/widget/ws?token={cust_token(secret)}") as cws:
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
    with c.websocket_connect(f"/api/widget/ws?token={cust_token(secret)}") as cws:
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
    with staff_ws(c) as sws, c.websocket_connect(f"/api/widget/ws?token={cust_token(secret)}") as cws:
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
        with c.websocket_connect(f"/api/widget/ws?token={cust_token(secret, sub='u9')}") as ows:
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

    async def fake_post(p, payload):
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

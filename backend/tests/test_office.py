"""The 3D office: who is there and what they do, and that the page of the office stays away from Noxdock."""
import asyncio
import json
import re
from datetime import timedelta

import core
from test_noxdock import setup_owner, sign_in, staff_client


def put(coll, *docs):
    async def go():
        for d in docs:
            await core.db()[coll].insert_one(dict(d))
    asyncio.run(go())


def ago(**kw):
    return core.iso(core.now() - timedelta(**kw))


def run(i, task, status="running", log=(), **kw):
    return {"id": i, "task_id": task, "task_title": f"Title {task}", "status": status, "by": "Yannick", "created_at": ago(minutes=3), "ended_at": None, "steps": 1,
            "log": [{"at": ago(minutes=2), **e} for e in log], "messages": [{"role": "user", "content": "SECRET"}], "pending": None, "summary": None, **kw}


def flow(i, name, event="ticket_created", enabled=True):
    return {"id": i, "name": name, "enabled": enabled, "trigger": {"event": event}, "next_run_at": None, "edges": [],
            "nodes": [{"id": "trigger", "type": "trigger", "data": {}}, {"id": "a", "type": "ai", "data": {"prompt": "x"}},
                      {"id": "b", "type": "odoo", "data": {"action": "send_quote"}}]}


def frun(i, fid, status, **kw):
    return {"id": i, "flow_id": fid, "flow_name": "f", "status": status, "by": "Schedule", "created_at": ago(minutes=1), "ended_at": None, "ctx": {"trigger": "SECRET"},
            "queue": ["a", "b"], "done": ["trigger"], "steps": 1, "log": [{"at": ago(minutes=1), "kind": "trigger", "text": "SECRET"}], "pending": None, "resume_at": None, **kw}


def colleague(boss, name="Mia"):
    mail = f"{name.lower()}@koodh.com"
    inv = boss.post("/api/staff/invite", json={"email": mail, "name": name, "role": "agent"}).json()
    c = staff_client()
    c.post("/api/staff/invite/accept", json={"token": inv["invite_url"].rsplit("/", 1)[1], "password": "Nog-Een-Sterk-1"})
    return sign_in(c, mail, "Nog-Een-Sterk-1")


def see(c):
    r = c.get("/api/office")
    assert r.status_code == 200
    return {a["id"]: a for a in r.json()["agents"]}, r.text


def test_empty_office_has_the_noxdock_agent():
    c = setup_owner()
    who, _ = see(c)
    assert list(who) == ["agent"] and who["agent"]["text"] == "Switched off" and who["agent"]["state"] == "idle"
    put("settings", {"_id": "agent", "enabled": True})
    assert see(c)[0]["agent"]["text"] == "Claude isn't connected yet"


def test_tasks_waiting_first_others_help():
    c = setup_owner()
    put("settings", {"_id": "agent", "enabled": True})
    put("tasks", {"id": "day", "title": "Check backups", "created_at": ago(days=3), "agent": {"enabled": True, "schedule": "daily", "next_run_at": ago(hours=-3)}})
    put("agent_runs", run("r1", "t1", log=[{"kind": "tool_call", "tool": "Clara · get_schedule", "input": "SECRET"}]),
        run("r0", "day", "done", ended_at=ago(hours=1), summary="SECRET", log=[{"kind": "tool_result", "tool": "VDC · list", "text": "SECRET"}]))
    who, raw = see(c)
    assert (who["agent"]["state"], who["agent"]["kind"], who["agent"]["text"]) == ("work", "read", "Using Clara · get schedule")
    assert who["agent"]["open"] == {"kind": "agent", "id": "r1"}
    assert who["task:day"]["text"].startswith("Next time at ") and who["task:day"]["state"] == "idle"
    assert "SECRET" not in raw
    put("agent_runs", run("r2", "t2", "waiting_approval", created_at=ago(minutes=9), pending={"asked_at": ago(minutes=1), "metas": [{"connector": "Clara", "tool": "publish_article"}], "calls": [{"input": "SECRET"}]}))
    who, raw = see(c)
    need = [a for a in who.values() if a["state"] == "need"]
    assert len(need) == 1 and need[0]["text"] == "May I use Clara · publish article? (1 more)" and need[0]["open"]["id"] == "r2"
    assert list(who) == ["agent", "task:day"] and "SECRET" not in raw          # nobody is made up
    assert c.get("/api/office").json()["waits"] == {"runs": 1, "flows": 0}


def test_flows():
    c = setup_owner()
    put("settings", {"_id": "agent", "enabled": True})
    put("flows", flow("f1", "Quotes"), flow("f2", "Old", enabled=False), flow("f3", "Broken"), flow("f4", "Busy"), flow("f5", "Idle"), flow("f6", "Fast"))
    put("flow_runs", frun("w", "f1", "waiting_approval", created_at=ago(days=1), pending={"node": "b", "args": {"x": "SECRET"}, "asked_at": ago(hours=2)}),
        *[frun(f"n{i}", "f1", "done", ended_at=ago(minutes=30)) for i in range(7)],         # newer runs don't hide the one that waits
        frun("x", "f3", "failed", ended_at=ago(hours=1)), frun("y", "f4", "running"), frun("z", "f6", "done", ended_at=ago(seconds=3), done=["trigger", "a", "b"]))
    who, raw = see(c)
    assert "flow:f2" not in who and "SECRET" not in raw
    assert (who["flow:f1"]["state"], who["flow:f1"]["text"]) == ("need", "May I go on? Sending a quote")
    assert who["flow:f3"]["state"] == "failed"
    assert (who["flow:f4"]["state"], who["flow:f4"]["text"]) == ("work", "Asking the AI")
    assert who["flow:f5"]["text"] == "Waits for a new ticket"
    assert who["flow:f6"]["state"] == "work"


def test_only_what_a_colleague_may_see():
    c = setup_owner()
    put("flows", flow("f1", "Quotes"))
    inv = c.post("/api/staff/invite", json={"email": "lotte@koodh.com", "name": "Lotte", "role": "agent"}).json()
    pw = "Nog-Een-Sterk-1"
    assert staff_client().post("/api/staff/invite/accept", json={"token": inv["invite_url"].rsplit("/", 1)[1], "password": pw}).status_code == 200
    lotte = sign_in(staff_client(), "lotte@koodh.com", pw)

    def pages(p):
        asyncio.run(core.db().staff.update_one({"email": "lotte@koodh.com"}, {"$set": {"pages": p}}))
    pages(["flows"])
    assert list(see(lotte)[0]) == ["agent", "flow:f1"]
    pages(["agent"])
    assert list(see(lotte)[0]) == ["agent"]
    pages(["tickets"])
    assert lotte.get("/api/office").status_code == 403
    assert staff_client().get("/api/office").status_code == 401


def test_the_page_is_kept_apart():
    c = staff_client()
    r = c.get("/api/office/app/index.html")
    csp = r.headers["content-security-policy"]
    assert r.status_code == 200 and "allow-same-origin" not in csp and csp.startswith("sandbox allow-scripts") and "connect-src 'self' data: blob:;" in csp
    js = c.get("/api/office/app/js/main.js")
    assert js.headers["access-control-allow-origin"] == "*" and "javascript" in js.headers["content-type"]
    assert c.get("/api/office/app/js/main.js", headers={"if-none-match": js.headers["etag"]}).status_code == 304
    assert c.get("/api/office/app/../core.py").status_code == 404 and c.get("/api/office/app/%2e%2e/core.py").status_code == 404
    c.headers.pop("x-noxdock-gateway")
    assert c.get("/api/office/app/index.html").status_code == 403           # only over the VPN
    assert len(re.findall("sha256-", csp)) == 2


# ── agents, their AI and their work ───────────────────────────────────────
def connected(c, monkeypatch, *ais):
    import ai

    class R:
        status_code = 200

    async def get(self, url, headers=None):
        R.status_code = 401 if "wrong" in str(headers) else 200
        return R
    monkeypatch.setattr(ai.httpx.AsyncClient, "get", get)
    c.put("/api/agent/settings", json={"enabled": True})
    for a in ais:
        assert c.put(f"/api/ai/{a}/key", json={"key": f"sk-right-{a}"}).status_code == 200


def test_an_ai_is_connected_with_a_key_that_works(monkeypatch):
    c = setup_owner()
    connected(c, monkeypatch)
    assert c.put("/api/ai/openai/key", json={"key": "sk-wrong-key-1"}).status_code == 400
    o = c.get("/api/ai").json()
    assert {a["id"]: a["connected"] for a in o["ais"]} == {"claude": False, "openai": False, "copilot": False}
    assert o["agents"][0]["name"] == "Yannick"
    assert c.post("/api/ai/work", json={"prompt": "Check the sites"}).status_code == 409 and not c.get("/api/tasks").json()["tasks"]      # nothing left behind
    connected(c, monkeypatch, "openai")
    r = c.get("/api/ai")
    assert {a["id"]: a["connected"] for a in r.json()["ais"]}["openai"] and "sk-right" not in r.text + c.get("/api/agent/settings").text
    assert "openai_key" not in c.get("/api/agent/settings").text


def test_chatgpt_agent_works_with_the_same_approvals(monkeypatch):
    import ai
    import mcp_client as M
    sent, executed = [], []

    async def t(self):
        return [{"name": "list_sites", "inputSchema": {"type": "object"}}, {"name": "publish_article", "inputSchema": {"type": "object"}}]

    async def call(self, name, args):
        executed.append((name, args))
        return {"content": [{"type": "text", "text": f"ok {name}"}]}

    async def opened(self):
        return {}
    monkeypatch.setattr(M.Session, "open", opened); monkeypatch.setattr(M.Session, "tools", t); monkeypatch.setattr(M.Session, "call", call)

    class R:
        status_code = 200

        def __init__(self, d):
            self.d = d

        def json(self):
            return self.d

    async def post(self, url, json=None, headers=None, data=None):
        sent.append((url, json, headers))
        if len(sent) == 1:
            return R({"status": "completed", "usage": {"input_tokens": 7, "output_tokens": 3}, "output": [{"type": "reasoning", "id": "rs1", "encrypted_content": "zz"},
                      {"type": "function_call", "call_id": "c1", "name": "clara__list_sites", "arguments": "{}"},
                      {"type": "function_call", "call_id": "c2", "name": "clara__publish_article", "arguments": "{\"id\": \"a1\"}"}]})
        return R({"status": "completed", "output": [{"type": "message", "content": [{"type": "output_text", "text": "Published."}]}]})
    c = setup_owner()
    connected(c, monkeypatch, "openai")
    c.post("/api/connectors", json={"name": "Clara", "url": "https://clr.koodh.com/api/mcp", "token": "x" * 20})
    a = c.post("/api/ai/agents", json={"name": "Nora", "ai": "openai", "model": "gpt-6.2-sol", "instructions": "Write in Dutch"}).json()
    assert c.post("/api/ai/agents", json={"name": "Bad", "ai": "openai", "model": "claude-opus-5-6"}).status_code == 400
    monkeypatch.setattr(ai.httpx.AsyncClient, "post", post)
    w = c.post("/api/ai/work", json={"agent_id": a["id"], "prompt": "Publish a1", "when": "pinned"}).json()
    url, body, head = sent[0]
    assert url == "https://api.openai.com/v1/responses" and head["authorization"] == "Bearer sk-right-openai" and body["store"] is False
    assert "Your name is Nora" in body["instructions"] and "Write in Dutch" in body["instructions"] and [x["name"] for x in body["tools"]] == ["clara__list_sites", "clara__publish_article"]
    assert [e[0] for e in executed] == ["list_sites"]                     # publishing waits for a person
    who, _ = see(c)
    nora = who[f"ai:{a['id']}"]
    assert (nora["name"], nora["ai"], nora["state"], nora["work"]) == ("Nora", "openai", "need", a["id"]) and who["agent"]["ai"] == "claude" and who["agent"]["state"] == "idle"
    assert c.delete(f"/api/ai/agents/{a['id']}").status_code == 409
    c.post(f"/api/agent/runs/{w['run_id']}/decide", json={"approve": True})
    assert executed[-1] == ("publish_article", {"id": "a1"})
    back = sent[1][1]["input"]
    assert [x.get("type") for x in back] == [None, "reasoning", "function_call", "function_call", "function_call_output", "function_call_output"] and back[-1]["call_id"] == "c2"
    o = c.get("/api/ai").json()["pinned"]
    assert o[0]["agent_last"]["summary"] == "Published." and o[0]["run_id"] is None       # pinned: stays, ready for the next time
    assert see(c)[0][f"ai:{a['id']}"]["text"] == "Ready, 1 pinned"
    assert c.post(f"/api/tasks/{w['task_id']}/run").status_code == 200
    assert c.get("/api/ai/usage").json()["ais"][1]["month"]["input"] == 7 and c.get("/api/ai/usage").json()["ais"][1]["month"]["calls"] == 3
    assert c.delete(f"/api/ai/work/{w['task_id']}").status_code == 200 and not c.get("/api/ai").json()["pinned"]
    assert c.delete(f"/api/ai/agents/{a['id']}").status_code == 200


def test_copilot_is_personal(monkeypatch):
    import agent
    import copilot as P
    c = setup_owner()
    c.put("/api/agent/settings", json={"enabled": True})
    a = c.post("/api/ai/agents", json={"name": "Cleo", "ai": "copilot", "model": "m365"}).json()
    work = {"agent_id": a["id"], "prompt": "Summarise my mail", "when": "pinned"}
    assert c.post("/api/ai/work", json=work).json()["detail"] == "Copilot isn't set up yet"
    g = "11111111-2222-3333-4444-555555555555"
    assert c.put("/api/ai/copilot/app", json={"tenant_id": g, "client_id": g, "client_secret": "secret-value"}).status_code == 200
    assert "secret-value" not in c.get("/api/ai/copilot/app").text
    url = c.post("/api/ai/copilot/login").json()["url"]
    st = re.search(r"state=([^&]+)", url).group(1)
    assert url.startswith(f"https://login.microsoftonline.com/{g}/") and "code_challenge_method=S256" in url
    forms = []

    async def tok(app, **form):
        forms.append(form)
        return {"access_token": "at", "refresh_token": f"rt{len(forms)}", "id_token": "x"}
    monkeypatch.setattr(P, "_token", tok)
    assert c.post("/api/ai/copilot/finish", json={"code": "c", "state": "made-up"}).status_code == 400
    assert c.post("/api/ai/copilot/finish", json={"code": "c", "state": st}).status_code == 200
    assert c.post("/api/ai/copilot/finish", json={"code": "c", "state": st}).status_code == 400            # once

    class R:
        status_code = 200

        def __init__(self, d):
            self.d = d

        def json(self):
            return self.d
    asked = []

    async def post(self, url, json=None, **kw):
        asked.append((url, json))
        return R({"id": "conv"} if url == P.GRAPH else {"state": "active", "messages": [{"text": json["message"]["text"]}, {"text": "SECRET from the mail"}]})
    monkeypatch.setattr(P.httpx.AsyncClient, "post", post)
    w = c.post("/api/ai/work", json=work).json()
    assert asked[1][0].endswith("/conv/chat") and "Summarise my mail" in asked[1][1]["message"]["text"]
    mine = c.get(f"/api/agent/runs/{w['run_id']}").json()
    assert mine["status"] == "done" and mine["summary"] == "SECRET from the mail"
    assert "SECRET" not in c.get("/api/ai").text + c.get("/api/office").text + c.get("/api/tasks").text
    lotte = {"id": "lotte", "name": "Lotte"}
    assert "SECRET" not in str(agent._for(lotte, mine))
    t = {"created_by_id": "someone-else", "created_by": "Lotte", "agent": {"agent_id": a["id"]}}
    put("tasks", {"id": "hers", "title": "Hers", "notes": "", "status": "todo", "created_at": ago(days=1), **t})
    assert c.post("/api/tasks/hers/run").status_code == 403 and c.patch("/api/tasks/hers", json={"notes": "other"}).status_code == 403
    assert c.put("/api/ai/agents/agent", json={"name": "Yannick", "ai": "copilot", "model": "m365"}).status_code == 400


def test_place_and_weather(monkeypatch):
    import places as P
    from datetime import datetime, timezone
    hour = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    asked = []

    async def ask(lat, lon):
        asked.append((lat, lon))
        return P._read([{"timestamp": hour.isoformat(), "condition": "snow", "icon": "snow", "cloud_cover": 90, "temperature": -1.2, "precipitation": 1.0}], hour)
    monkeypatch.setattr(P, "_ask", ask)
    P._sky.clear()
    c = setup_owner()
    assert c.get("/api/office/sky").json() == {"place": None, "weather": None}      # the office asks for your town first
    for q, name in (("genk", "Genk"), ("luik", "Liège"), ("sint truiden", "Sint-Truiden")):
        assert c.get("/api/office/places", params={"q": q}).json()["places"][0]["name"] == name
    assert c.get("/api/office/places", params={"q": "g"}).json()["places"] == []
    genk = c.get("/api/office/places", params={"q": "genk"}).json()["places"][0]
    assert c.put("/api/office/place", json={"id": 10 ** 9}).status_code == 400
    r = c.put("/api/office/place", json={"id": genk["id"]}).json()
    assert r["place"]["name"] == "Genk" and r["weather"]["kind"] == "snow" and r["weather"]["white"] and r["weather"]["temp"] == -1
    assert c.get("/api/office/sky").json() == r and asked == [(51.0, 5.5)]           # rounded, and asked once
    assert "office_place" not in c.get("/api/auth/me").text and "Genk" not in c.get("/api/staff").text      # nobody else sees it
    # no weather: the office keeps working
    P._sky.clear()

    async def down(lat, lon):
        import httpx
        raise httpx.ConnectError("x")
    monkeypatch.setattr(P, "_ask", down)
    assert c.get("/api/office/sky").json()["weather"] is None


def test_weather_words():
    import places as P
    from datetime import datetime, timezone
    now = datetime(2027, 1, 2, 12, 10, tzinfo=timezone.utc)

    def read(**kw):
        return P._read([{"timestamp": "2027-01-02T12:00:00+00:00", "temperature": 4, **kw}, {"timestamp": "2027-01-02T13:00:00+00:00", "icon": "rain"}], now)
    assert read(icon="clear-day", cloud_cover=5)["kind"] == "clear" and read(icon="partly-cloudy-day", cloud_cover=50)["kind"] == "partly"
    assert read(icon="cloudy", cloud_cover=None)["kind"] == "cloudy" and read(icon="wind", cloud_cover=10)["kind"] == "clear"
    assert read(icon="rain", condition="rain", precipitation=3)["rain"] == 1.0 and read(condition="fog", icon="fog")["fog"] == 1.0
    assert read(icon="thunderstorm")["kind"] == "storm" and not read(icon="snow")["white"]      # 4 degrees: it doesn't lie
    assert P._read([{"timestamp": "2027-01-02T06:00:00+00:00"}], now) is None and P._read([{}], now) is None


def test_private_work_is_only_for_who_gave_it(monkeypatch):
    import ai
    c = setup_owner()
    c.put("/api/agent/settings", json={"enabled": True})
    asyncio.run(core.db().settings.update_one({"_id": "agent"}, {"$set": {"enabled": True, "api_key": core.encrypt("sk-x")}}, upsert=True))

    async def ask(*a, **k):
        return {"content": [{"type": "text", "text": "ANSWER"}], "usage": {}}
    monkeypatch.setattr(ai, "ask", ask)
    mia = colleague(c)
    boss = c
    open_ = mia.post("/api/ai/work", json={"prompt": "Open question"}).json()
    mine = mia.post("/api/ai/work", json={"prompt": "Hidden question", "private": True, "when": "pinned"}).json()
    # colleagues read each other's prompts and answers
    seen = boss.get(f"/api/agent/runs/{open_['run_id']}").json()
    assert seen["prompt"] == "Open question" and "ANSWER" in str(seen["log"]) and not seen["mine"]
    # private: nowhere to be found for anyone else, not even the Manager
    for path in ("/api/agent/runs", "/api/office", "/api/ai", "/api/tasks?view=open", "/api/tasks?view=done", "/api/audit"):
        r = boss.get(path)
        assert r.status_code == 200 and "Hidden question" not in r.text, path
    rid, tid = mine["run_id"], mine["task_id"]
    assert boss.get(f"/api/agent/runs/{rid}").status_code == 404 and boss.post(f"/api/agent/runs/{rid}/stop").status_code == 404
    assert boss.post(f"/api/tasks/{tid}/run").status_code == 404 and boss.patch(f"/api/tasks/{tid}", json={"status": "done"}).status_code == 404
    assert boss.delete(f"/api/ai/work/{tid}").status_code == 404 and boss.put(f"/api/ai/work/{tid}/private", json={"private": False}).status_code == 404
    assert mia.get(f"/api/agent/runs/{rid}").json()["prompt"] == "Hidden question" and "Hidden question" in mia.get("/api/ai").text
    # somebody is busy, but not with what
    asyncio.run(core.db().agent_runs.update_one({"id": rid}, {"$set": {"status": "waiting_approval", "pending": {"metas": [{"tool": "SECRET"}], "calls": [{}]}}}))
    r = boss.get("/api/office")
    assert "Busy with private work" in r.text and "Hidden question" not in r.text and "SECRET" not in r.text and rid not in r.text
    assert boss.post(f"/api/agent/runs/{rid}/decide", json={"approve": True}).status_code == 409
    # and it can change later
    assert mia.put(f"/api/ai/work/{tid}/private", json={"private": False}).status_code == 200
    assert boss.get(f"/api/agent/runs/{rid}").json()["prompt"] == "Hidden question"


def test_colleagues_who_are_signed_in(monkeypatch):
    from realtime import hub
    c = setup_owner()
    mia = colleague(c)
    put("settings", {"_id": "agent", "enabled": True, "api_key": core.encrypt("sk-x")})
    mid = asyncio.run(core.db().staff.find_one({"email": "mia@koodh.com"}))["id"]
    assert list(see(c)[0]) == ["agent"]                        # Mia isn't signed in now
    put("agent_runs", run("r1", "t1", staff_id=mid, agent_id="agent"), run("r2", "t2", staff_id=mid, agent_id="agent"))
    assert see(c)[0]["agent"]["state"] == "think"              # what she left running stays visible
    monkeypatch.setitem(hub.staff, mid, {object()})
    who, _ = see(c)
    assert list(who) == ["agent", f"staff:{mid}"] and who["agent"]["text"] == "Ready for work"
    assert who[f"staff:{mid}"]["name"] == "Mia" and who[f"staff:{mid}"]["text"].endswith("(1 more)") and who[f"staff:{mid}"]["ai"] == "claude"
    assert see(mia)[0]["agent"]["name"] == "Mia"               # for herself she is the one she gives work to


def test_what_the_keys_use(monkeypatch):
    import usage as U
    # Claude counts the cache apart, OpenAI with the input; long questions cost more
    assert U.tokens("claude", {"input_tokens": 10, "cache_read_input_tokens": 90, "output_tokens": 5}) == (100, 90, 5)
    assert U.tokens("openai", {"input_tokens": 100, "input_tokens_details": {"cached_tokens": 90}, "output_tokens": 5}) == (100, 90, 5)
    assert U.cost("claude-opus-5-6", 1_000_000, 0, 100_000) == 6 and U.cost("gpt-9", 1, 0, 1) is None
    assert U.cost("gpt-6.2-sol", 200_000, 0, 0) == .4 and U.cost("gpt-6.2-sol", 300_000, 0, 0) == 1.2
    c = setup_owner()
    empty = c.get("/api/ai/usage").json()
    assert empty["month"] == 0 and empty["level"] == "" and empty["since"] is None
    day = U.today()
    put("ai_usage", {"day": day, "ai": "claude", "model": "claude-opus-5-6", "calls": 2, "input": 1000, "output": 500, "usd": 21.0, "unpriced": 0},
        {"day": "2020-01-01", "ai": "openai", "model": "gpt-9", "calls": 1, "input": 1, "output": 1, "usd": 99.0, "unpriced": 1})
    u = c.get("/api/ai/usage").json()
    cl, oa = u["ais"]
    assert cl["today"]["usd"] == cl["month"]["usd"] == 21 and oa["month"]["calls"] == 0 and u["level"] == "near" and u["days"][-1]["claude"] == 21
    with monkeypatch.context() as other:
        other.setattr(core, "MANAGER_EMAIL", "nobody@koodh.com")
        assert c.put("/api/ai/usage/limit", json={"usd": 20}).status_code == 403
        assert c.put("/api/ai/usage/credit/claude", json={"usd": 20}).status_code == 403
    assert c.put("/api/ai/usage/credit/claude", json={"usd": 10}).json()["credit"]["claude"]["left"] == 10        # what was used before doesn't count
    put("ai_usage", {"day": day, "ai": "claude", "model": "claude-sonnet-5-6", "calls": 1, "input": 1, "output": 1, "usd": 9.0, "unpriced": 0})
    left = c.get("/api/ai/usage").json()["credit"]["claude"]
    assert left["left"] == 1 and left["level"] == "near"
    assert c.delete("/api/ai/usage/credit/claude").json()["credit"] == {} and c.put("/api/ai/usage/credit/copilot", json={"usd": 5}).status_code == 404
    assert c.put("/api/ai/usage/limit", json={"usd": 20}).json()["level"] == "over" and c.get("/api/ai").json()["use"]["level"] == "over"


def test_tips_are_only_what_an_agent_can_do():
    import tips as T
    links = [{"id": "c", "name": "Clara", "tools": [{"name": "list_sites", "policy": "auto"}, {"name": "create_draft", "policy": "ask"}, {"name": "get_schedule", "policy": "off"}]},
             {"id": "x", "name": "Other", "tools": [{"name": "do_it", "policy": "ask"}]}]
    on = lambda a: {t["title"]: t for t in T.for_agent(a, links)["tips"] if t["on"] != "Writing"}  # noqa: E731
    everything = on({"ai": "claude"})
    assert set(everything) == {"Write a news article", "What is possible in Other?"} and everything["Write a news article"]["asks"]
    assert set(on({"ai": "claude", "connector_ids": ["x"]})) == {"What is possible in Other?"}
    assert all(t["on"] == "Microsoft 365" for t in T.for_agent({"ai": "copilot"}, links)["tips"])


def test_results_stay_above_the_prompt_until_put_away(monkeypatch):
    import httpx

    import agent as A
    import ai
    c = setup_owner()
    asyncio.run(core.db().settings.update_one({"_id": "agent"}, {"$set": {"enabled": True, "api_key": core.encrypt("sk-x")}}, upsert=True))
    say = {}

    async def ask(*a, **k):
        if isinstance(say["x"], Exception):
            raise say["x"]
        return {"content": [{"type": "text", "text": say["x"]}] if say["x"] else [], "usage": {}}
    monkeypatch.setattr(ai, "ask", ask)

    def work(x):
        say["x"] = x
        rid = c.post("/api/ai/work", json={"prompt": "Count the sites"}).json()["run_id"]
        return next(r for r in c.get("/api/agent/mine").json()["runs"] if r["id"] == rid)
    ok = work("There are **three**.")
    assert ok["status"] == "done" and ok["summary"] == "There are **three**."
    assert work("")["status"] == "failed"                                     # no answer isn't done
    for e, fix, word in ((RuntimeError("Claude API 400: Your credit balance is too low"), "credit", "Top it up"), (RuntimeError("OpenAI API 401: bad"), "key", "ChatGPT"),
                         (RuntimeError("Claude API 529: Overloaded"), None, "few minutes"), (httpx.ReadTimeout(""), None, "too long")):
        r = work(e)
        assert r["status"] == "failed" and r["fix"] == fix and word in r["summary"], r
    left = c.get("/api/agent/mine").json()["runs"]
    c.post(f"/api/agent/runs/{left[0]['id']}/seen")
    assert left[0]["id"] not in [r["id"] for r in c.get("/api/agent/mine").json()["runs"]]
    # the bar: the same work before says how long it takes, and waiting for an OK isn't work
    at = lambda s: core.iso(core.now() - timedelta(seconds=s))      # noqa: E731
    was = {"id": "w", "task_id": "t", "status": "done", "created_at": at(100), "started_at": at(100), "ended_at": at(0),
           "log": [{"kind": "tool_call", "at": at(90)}, {"kind": "approved", "at": at(30)}]}
    assert abs(A.worked(was) - 40) < 1
    asyncio.run(core.db().agent_runs.insert_one(dict(was)))
    assert abs(asyncio.run(A.usual({"task_id": "t", "ai": "claude"})) - 40) < 1


def linked_up(monkeypatch, secret_refused=False):
    """Clara and VDC that answer; returns what was called with the pass it came with."""
    import jwt
    import mcp_client as M
    calls = []

    async def opened(self):
        if secret_refused:
            raise M.MCPError("The connector refused the token")
        return {}

    async def tools(self):
        return [{"name": n, "inputSchema": {"type": "object"}} for n in ("list_sites", "create_draft", "publish_article")]

    async def call(self, name, args):
        calls.append((name, self.url, self.token))
        return {"content": [{"type": "text", "text": "ok"}]}
    for n, f in (("open", opened), ("tools", tools), ("call", call)):
        monkeypatch.setattr(M.Session, n, f)
    return calls, lambda t: jwt.decode(t[4:], options={"verify_signature": False})


def says(monkeypatch, *tools):
    """Claude calls these tools one by one and is then done. Returns what it was offered."""
    import ai
    offered = []

    async def ask(s, system, offer, messages):
        offered.append(([t["name"] for t in offer], system))
        n = sum(1 for m in messages if m["role"] == "assistant")
        if n < len(tools):
            return {"content": [{"type": "tool_use", "id": f"u{n}", "name": tools[n], "input": {}}], "usage": {}}
        return {"content": [{"type": "text", "text": "Done."}], "usage": {}}
    monkeypatch.setattr(ai, "ask", ask)
    return offered


def test_programs_are_used_with_your_own_account(monkeypatch):
    c = setup_owner()
    mia = colleague(c)
    ids = {s["name"]: s["id"] for s in c.get("/api/staff").json()["staff"]}
    me = ids["Yannick Gijbels"]
    with monkeypatch.context() as m:
        linked_up(m, secret_refused=True)
        c.post("/api/platforms", json={"id": "clara", "name": "Clara", "base_url": "https://clr.koodh.com"})
        r = c.post("/api/connectors/programs/clara")
        assert r.status_code == 409 and "Accounts" in r.json()["detail"]              # the Manager has no account there yet
        c.patch(f"/api/staff/{me}", json={"links": {"clara": "yannick@koodh.com"}})
        r = c.post("/api/connectors/programs/clara")
        assert r.status_code == 409 and "Noxdock link" in r.json()["detail"] and not c.get("/api/connectors").json()["connectors"]
    calls, pas = linked_up(monkeypatch)
    old = c.post("/api/connectors", json={"name": "Clara oud", "url": "https://clr.koodh.com/api/mcp", "token": "x" * 20}).json()
    c.put(f"/api/connectors/{old['id']}/tools/publish_article", json={"policy": "off"})
    assert mia.post("/api/connectors/programs/clara").status_code == 403
    assert c.post("/api/connectors/programs/clara").json()["id"] == old["id"]         # the one with a token becomes the link, choices stay
    con = c.get("/api/connectors").json()["connectors"]
    assert len(con) == 1 and not con[0]["has_token"] and {t["name"]: t["policy"] for t in con[0]["tools"]} == {"list_sites": "auto", "create_draft": "ask", "publish_article": "off"}
    assert c.put(f"/api/connectors/{old['id']}", json={"name": "Clara", "url": "https://evil.example/api/mcp"}).status_code == 400
    c.put("/api/agent/settings", json={"enabled": True, "api_key": "sk-ant-test"})
    slug = con[0]["slug"]
    offered = says(monkeypatch, f"{slug}__list_sites")
    c.post("/api/ai/work", json={"prompt": "Which sites?"})
    claims = pas(calls[-1][2])
    assert claims["email"] == "yannick@koodh.com" and claims["app"] == "clara" and claims["exp"] - claims["iat"] == 120 and claims["aud"] == "noxdock-agent"
    # Mia has no account in Clara: the agent doesn't get it, and is told why
    mia.post("/api/ai/work", json={"prompt": "Which sites?"})
    assert offered[-1][0] == [] and "no account in Clara" in offered[-1][1] and len(calls) == 1
    assert not mia.get("/api/ai").json()["agents"][0]["can"]["with"] and c.get("/api/ai").json()["agents"][0]["can"]["with"] == ["Clara"]
    # her own work runs with her account, also when Yannick's work is changed by her
    c.patch(f"/api/staff/{ids['Mia']}", json={"links": {"clara": "mia@koodh.com"}})
    t = c.post("/api/ai/work", json={"prompt": "Which sites?", "when": "daily", "time": "08:00"}).json()["task_id"]
    assert mia.patch(f"/api/tasks/{t}", json={"notes": "Something else"}).status_code == 200

    async def due():
        import agent
        await core.db().tasks.update_one({"id": t}, {"$set": {"agent.next_run_at": ago(minutes=1)}})
        await agent.tick()
    asyncio.run(due())
    assert pas(calls[-1][2])["email"] == "mia@koodh.com"


def test_manager_decides_what_a_colleague_may_do_with_agents(monkeypatch):
    c = setup_owner()
    mia, lotte = colleague(c), colleague(c, "Lotte")
    ids = {s["name"]: s["id"] for s in c.get("/api/staff").json()["staff"]}
    calls, _ = linked_up(monkeypatch)
    con = c.post("/api/connectors", json={"name": "Clara", "url": "https://x.example/api/mcp", "token": "x" * 20}).json()
    c.put("/api/agent/settings", json={"enabled": True, "api_key": "sk-ant-test"})
    url, base = f"/api/staff/{ids['Mia']}/agent-rights", {"use": True, "ais": None, "programs": None, "make": True, "plan": True, "changes": "own"}
    assert c.get(url).json()["rights"] == base and mia.get(url).status_code == 403 and mia.put(url, json=base).status_code == 403
    assert c.put(f"/api/staff/{ids['Yannick Gijbels']}/agent-rights", json={**base, "use": False}).status_code == 400
    assert c.put(url, json={**base, "changes": "all"}).status_code == 400 and c.put(url, json={**base, "programs": ["nope"]}).status_code == 400
    offered = says(monkeypatch, "clara__create_draft")
    work = {"prompt": "Write something"}
    # only looking things up
    c.put(url, json={**base, "changes": "look", "ais": ["claude"], "make": False, "plan": False})
    mia.post("/api/ai/work", json=work)
    assert offered[0][0] == ["clara__list_sites"] and not calls
    assert mia.post("/api/ai/work", json={**work, "when": "daily", "time": "08:00"}).status_code == 403
    nora = {"name": "Nora", "ai": "claude", "model": "claude-opus-5-6"}
    assert mia.post("/api/ai/agents", json=nora).status_code == 403
    gpt = c.post("/api/ai/agents", json={"name": "Gus", "ai": "openai", "model": "gpt-6.2-sol"}).json()
    assert mia.post("/api/ai/work", json={**work, "agent_id": gpt["id"]}).status_code == 403
    assert [a["allowed"] for a in mia.get("/api/ai").json()["agents"]] == [True, False]
    # changes wait for an admin, also the ones that run by themselves for others
    c.put(f"/api/connectors/{con['id']}/tools/create_draft", json={"policy": "auto"})
    c.put(url, json={**base, "changes": "admin"})
    r = mia.post("/api/ai/work", json=work).json()["run_id"]
    assert c.get(f"/api/agent/runs/{r}").json()["status"] == "waiting_approval" and not calls
    assert mia.post(f"/api/agent/runs/{r}/decide", json={"approve": True}).status_code == 403
    assert lotte.post(f"/api/agent/runs/{r}/decide", json={"approve": True}).status_code == 403
    assert c.post(f"/api/agent/runs/{r}/decide", json={"approve": True}).status_code == 200 and calls[-1][0] == "create_draft"
    # taken away while it waited: an OK no longer helps
    r = mia.post("/api/ai/work", json=work).json()["run_id"]
    c.put(url, json={**base, "programs": []})
    c.post(f"/api/agent/runs/{r}/decide", json={"approve": True})
    assert len(calls) == 1
    mia.post("/api/ai/work", json=work)
    assert offered[-1][0] == [] or offered[-2][0] == []
    c.put(url, json={**base, "use": False})
    assert mia.post("/api/ai/work", json=work).status_code == 403
    assert lotte.post("/api/ai/work", json=work).status_code == 200 and len(calls) == 2       # nothing changed for Lotte


def test_credit_of_a_subscription_goes_first_and_starts_again(monkeypatch):
    import usage as U
    c = setup_owner()
    day = ["2027-01-10"]
    monkeypatch.setattr(U, "today", lambda: day[0])

    def use(d, usd):
        asyncio.run(core.db().ai_usage.insert_one({"day": d, "ai": "claude", "model": "m", "usd": usd}))

    def now():
        return c.get("/api/ai/usage").json()["credit"]["claude"]
    use("2027-01-09", 7)
    put = lambda **b: c.put("/api/ai/usage/credit/claude", json=b)      # noqa: E731
    assert put(plan="max").status_code == 400 and put(plan="max", renews="2027-03-01").status_code == 400 and put(plan="team", renews="2027-01-20").status_code == 400
    assert put(plan="max", renews="2027-01-31", included=40, usd=30).status_code == 200
    assert now()["left"] == 70 and now()["plan_name"] == "Claude Max" and now()["renews"] == "2027-01-31"
    use("2027-01-10", 50)                                       # 40 of the subscription, 10 bought
    assert (now()["included"], now()["bought"]) == (0, 20)
    day[0] = "2027-02-03"
    use("2027-01-31", 5)                                        # the new period
    assert (now()["included"], now()["bought"], now()["renews"]) == (95, 20, "2027-02-28")
    day[0] = "2027-04-01"
    assert (now()["included"], now()["bought"], now()["renews"]) == (100, 20, "2027-04-30")
    use("2027-04-01", 110)
    assert now()["left"] == 10 and now()["level"] == "near"
    assert put(plan="team", standard=3, premium=2, renews="2027-04-20").json()["credit"]["claude"]["per"] == 260
    assert U.included(U.plan_of("openai", "business"), 100, 0, True) == 6000 and U.included(U.plan_of("claude", "pro")) == 0


def test_sonos(monkeypatch):
    import sonos as S
    c = setup_owner()
    d = c.get("/api/sonos").json()
    assert [s["name"] for s in d["stations"]] == ["Topradio", "GRK", "538", "Qmusic België", "Qmusic Nederland"] and not d["linked"] and d["manager"]
    assert c.post("/api/sonos/login").status_code == 409 and c.get("/api/sonos/groups").status_code == 409
    assert c.put("/api/sonos/key", json={"key": "1234-abcd-5678", "secret": "very-secret"}).status_code == 200
    assert "very-secret" not in c.get("/api/sonos").text
    st = re.search(r"state=([^&]+)", c.post("/api/sonos/login").json()["url"]).group(1)
    sent = []

    class R:
        def __init__(self, d, code=200):
            self.status_code, self.d, self.content = code, d, b"x"

        def json(self):
            return self.d

    class Web:
        def __init__(self, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): pass

        async def post(self, url, data=None, auth=None):
            assert auth == ("1234-abcd-5678", "very-secret")
            sent.append(data["grant_type"])
            return R({"access_token": f"at{len(sent)}", "refresh_token": "rt", "expires_in": 86400})

        async def request(self, method, url, json=None, headers=None):
            path = url.removeprefix(S.API)
            sent.append((method, path, json))
            if headers["Authorization"] == "Bearer at1" and "playbackSession" in path:
                return R({"error": "token"}, 401)          # ended early: renewed and tried once more
            return R({"/households": {"households": [{"id": "H.1"}]}, "/households/H.1/groups": {"groups": [{"id": "G:1", "name": "Kantoor", "playbackState": "PLAYBACK_STATE_PLAYING", "playerIds": ["a", "b"]}]},
                      "/groups/G%3A1/groupVolume": {"volume": 20}, "/groups/G%3A1/playbackSession": {"sessionId": "s1"}}.get(path, {}))
    monkeypatch.setattr(S.httpx, "AsyncClient", Web)
    assert c.post("/api/sonos/finish", json={"code": "c", "state": "sonos-x"}).status_code == 400
    st = re.search(r"state=([^&]+)", c.post("/api/sonos/login").json()["url"]).group(1)
    assert c.post("/api/sonos/finish", json={"code": "c", "state": st}).status_code == 200
    assert c.post("/api/sonos/finish", json={"code": "c", "state": st}).status_code == 400
    assert c.get("/api/sonos").json()["linked"]
    assert c.get("/api/sonos/groups").json()["groups"] == [{"id": "G:1", "name": "Kantoor", "playing": True, "speakers": 2, "volume": 20, "station": None}]
    assert c.post("/api/sonos/play", json={"group": "G:1", "station": "http://evil"}).status_code == 404
    assert c.post("/api/sonos/play", json={"group": "G:other", "station": "grk"}).status_code == 404
    assert c.post("/api/sonos/play", json={"group": "G:1", "station": "grk"}).status_code == 200
    assert sent[-1][1] == "/playbackSessions/s1/playbackSession/loadStreamUrl" and sent[-1][2]["streamUrl"] == S.STATIONS["grk"][1] and "refresh_token" in sent
    assert c.get("/api/sonos/groups").json()["groups"][0]["station"] == "grk"
    n = len(sent)
    assert c.get("/api/sonos/playing").json() == c.get("/api/sonos/playing").json() == {"station": {"id": "grk", "name": "GRK"}} and len(sent) == n + 2      # asked once
    assert c.post("/api/sonos/volume", json={"group": "G:1", "volume": 101}).status_code == 422
    assert c.post("/api/sonos/stop", json={"group": "G:1"}).status_code == 200 and sent[-1][1].endswith("/playback/pause")
    assert c.delete("/api/sonos").status_code == 200 and not c.get("/api/sonos").json()["has_key"]


def test_not_done_says_why_and_you_can_answer(monkeypatch):
    import ai
    c = setup_owner()
    mia = colleague(c)
    c.put("/api/agent/settings", json={"enabled": True, "api_key": "sk-ant-test"})
    got, say = [], ["I have no tools for VDC.\n\nNOT_DONE: vdc"]

    async def ask(s, system, offer, messages):
        got.append((system, [(m["role"], m["content"]) for m in messages]))
        return {"content": [{"type": "text", "text": say[0]}], "usage": {}}
    monkeypatch.setattr(ai, "ask", ask)

    def give(who, **b):
        r = who.post("/api/ai/work", json=b)
        return r.json()["run_id"] if r.status_code == 200 else r.status_code

    def mine(who):
        return who.get("/api/agent/mine").json()["runs"]
    a = give(c, prompt="Is the backup of GRK made?")
    r = mine(c)[0]
    assert (r["status"], r["summary"], r["fix"]) == ("failed", "I have no tools for VDC.", "link") and r["why"] == "Koodh VDC isn't linked to the agents yet."
    assert "NOT available" in got[0][0] and "NOT_DONE" not in c.get(f"/api/agent/runs/{a}").text
    give(mia, prompt="Is the backup of GRK made?")
    assert "The Manager can do that" in mine(mia)[0]["why"]
    say[0] = "Which GRK?\n**NOT_DONE: answer**"
    b = give(c, prompt="GRK is a customer", reply_to=a, private=True)
    r = mine(c)
    assert [x["id"] for x in r] == [b] and r[0]["fix"] == "answer" and r[0]["summary"] == "Which GRK?"       # the old one is in the conversation now
    assert got[-1][1][:2] == [("user", "Is the backup of GRK made?"), ("assistant", "I have no tools for VDC.")] and "GRK is a customer" in got[-1][1][2][1]
    say[0] = "Yes, at 14:50."
    d = give(c, prompt="The radio station", reply_to=b)
    r = mine(c)[0]
    assert r["status"] == "done" and r["why"] == "" and len(r["talk"]) == 2 and r["hidden"]       # private stays private
    assert len(got[-1][1]) == 5
    assert give(mia, prompt="And now?", reply_to=d) == 409 and give(mia, prompt="And now?", reply_to=a) == 409
    c.put(f"/api/ai/work/{r['task_id']}/private", json={"private": False})
    assert "talk" not in mia.get(f"/api/agent/runs/{d}").json() and "talk" in c.get(f"/api/agent/runs/{d}").json()


def test_song_of_each_station(monkeypatch):
    import radio as X
    c = setup_owner()
    ms = int(core.now().timestamp() * 1000)
    track = ["SUPERHEROES", "THE SCRIPT", ms]
    asked = []

    class R:
        def __init__(self, d=None, text="", content=b"", kind=""):
            self.d, self.text, self.content, self.headers = d, text, content, {"content-type": kind}

        def json(self):
            return self.d

    async def get(url, **params):
        asked.append(url)
        if "qmusic" in url:
            return R({"played_tracks": [{"played_at": core.iso(), "duration": 200, "title": "In The Shadows", "artist": {"name": "The Rasmus"}}]})
        if "triton" in url:
            p = "".join(f'<property name="{k}"><![CDATA[{v}]]></property>' for k, v in zip(("cue_title", "track_artist_name", "cue_time_start"), track))
            return R(text=f"<nowplaying-info-list><nowplaying-info>{p}</nowplaying-info></nowplaying-info-list>")
        if "itunes" in url:
            return R({"results": [{"artistName": "Tribute Band", "trackName": "Superheroes"}, {"artistName": "The Script", "trackName": "Superheroes", "artworkUrl100": "https://is1-ssl.mzstatic.com/a/100x100bb.jpg"}]})
        if "mzstatic" in url:
            return R(content=b"JPG", kind="image/jpeg")
        return R({"song_title": "The Weeknd - In Your Eyes", "is_stale": False})
    monkeypatch.setattr(X, "_get", get)

    def song(k):
        X._kept.clear()
        return c.get(f"/api/sonos/song/{k}").json()["song"]
    assert song("538") == {"artist": "The Script", "title": "Superheroes", "cover": "data:image/jpeg;base64,SlBH"}
    assert song("grk") == {"artist": "The Weeknd", "title": "In Your Eyes", "cover": None}
    assert song("qmusic-be")["title"] == song("qmusic-nl")["title"] == "In The Shadows"
    track[:] = ["AD INSERT", "PUB", ms]
    assert song("topradio") is None
    track[:] = ["Old", "Song", ms - 3_600_000]
    assert song("topradio") is None
    n = len(asked)
    assert c.get("/api/sonos/song/topradio").json()["song"] is None and len(asked) == n         # kept for a moment
    assert c.get("/api/sonos/song/nope").status_code == 404

    async def down(url, **params):
        raise X.httpx.ConnectError("no")
    monkeypatch.setattr(X, "_get", down)
    assert song("grk") is None


def test_agent_reads_noxdock_itself_with_your_rights(monkeypatch):
    import json
    import odoo as O
    import own_tools as OT
    c = setup_owner()
    mia = colleague(c)
    ids = {s["name"]: s["id"] for s in c.get("/api/staff").json()["staff"]}
    c.put("/api/agent/settings", json={"enabled": True, "api_key": "sk-ant-test"})
    asyncio.run(OT.ensure())
    asyncio.run(OT.ensure())
    inv = lambda n, who, open_, due, **kw: {"odoo_id": n, "number": f"INV/{n}", "partner_name": who, "customer_id": None, "date": f"2026-12-{n:02d}", "due": due, "total": 100.0, "open": open_,       # noqa: E731
                                            "payment_state": "not_paid" if open_ else "paid", "kind": "invoice", "currency": "EUR", "synced_at": core.iso(), **kw}
    put("invoices", inv(1, "Radio GRK", 0, "2026-12-15"), inv(2, "Bakker", 0, "2026-12-16"), inv(3, "Bakker", 40.0, "2026-12-17"), inv(4, "Radio GRK", 100.0, "2999-01-01"),
        inv(5, "Bakker", 0, "2026-12-20", kind="refund"))
    put("customers", {"id": "k1", "name": "Bakker", "email": "b@b.be", "services": [{"product_name": "Hosting", "status": "active", "price": 10}], "password": "SECRET"})
    put("tickets", {"id": "t1", "number": 7, "subject": "Mail", "status": "open", "customer_name": "Bakker", "updated_at": core.iso(), "messages": [{"by_kind": "customer", "by_name": "B", "text": "Help", "at": core.iso()}]})
    put("tasks", {"id": "p1", "title": "Hidden", "status": "todo", "created_by_id": "x", "agent": {"hidden": True}}, {"id": "p2", "title": "Call", "status": "todo", "created_by_id": "x"})
    asked = []

    async def call(s, model, method, args, kw=None):
        asked.append((model, method))
        if model == "account.partial.reconcile":
            part = lambda i, d, k, a: {"id": i, "debit_move_id": [d, ""], "credit_move_id": [k, ""], "amount": a, "max_date": "2027-01-01"}       # noqa: E731
            return [part(1, 11, 91, 60.0), part(2, 11, 92, 40.0), part(3, 12, 93, 100.0), part(4, 13, 95, 60.0)]
        return [{"id": i, "move_id": [m, f"M{m}"], "date": d} for i, m, d in ((11, 1, "2026-12-01"), (12, 2, "2026-12-02"), (13, 3, "2026-12-03"), (91, 91, "2026-12-30"), (92, 92, "2026-12-30"), (93, 93, "2027-01-01"), (95, 5, "2027-01-02"))]
    monkeypatch.setattr(O, "call", call)
    monkeypatch.setattr(O, "ready", lambda s: True)
    me = asyncio.run(core.db().staff.find_one({"id": ids["Yannick Gijbels"]}))

    def ask(name, who=me, **a):
        return json.loads(asyncio.run(OT.Session(who).call(name, a))["content"][0]["text"])
    p = ask("latest_payments")["payments"]
    assert [(x["invoice"]["number"], x["paid_on"], x["paid"]) for x in p] == [("INV/2", "2027-01-01", 100.0), ("INV/1", "2026-12-30", 100.0)]      # in two parts on one day; the credit note isn't a payment
    d = ask("find_invoices", state="overdue")
    assert [x["number"] for x in d["invoices"]] == ["INV/3"] and d["overdue"] == 40
    assert ask("find_invoices", state="open", customer="grk")["open"] == 100 and ask("find_invoices", **{"from": "2026-12-02", "to": "2026-12-03"})["found"] == 2
    assert "SECRET" not in json.dumps(ask("find_customers", text="bak")) and ask("find_customers")["customers"][0]["services"][0]["product_name"] == "Hosting"
    assert ask("get_ticket", number=7)["messages"][0]["text"] == "Help" and ask("find_tickets", text="#7")["found"] == 1
    assert [t["title"] for t in ask("find_tasks")["tasks"]] == ["Call"] and ask("find_quotes")["found"] == ask("find_orders")["found"] == 0
    # only what you may open yourself; offered like that too
    asyncio.run(core.db().staff.update_one({"id": ids["Mia"]}, {"$set": {"pages": ["tasks", "agent"]}}))
    offered = says(monkeypatch, "noxdock__find_invoices", "noxdock__find_tasks")
    r = mia.post("/api/ai/work", json={"prompt": "Open invoices?"}).json()["run_id"]
    assert offered[0][0] == ["noxdock__find_tasks"]
    log = [e for e in mia.get(f"/api/agent/runs/{r}").json()["log"] if e["kind"] == "tool_result"]
    assert "INV/" not in json.dumps(log) and "Call" in log[-1]["text"]
    them = asyncio.run(core.db().staff.find_one({"id": ids["Mia"]}))
    for who in (them, None):
        try:
            ask("find_invoices", who)
            raise AssertionError("must be refused")
        except OT.M.MCPError:
            pass
    assert mia.get("/api/ai").json()["programs"][0]["id"] == "noxdock"
    assert {t["title"] for t in c.get("/api/ai").json()["agents"][0]["can"]["tips"]} >= {"The last paid invoice", "Who still has to pay?"}
    # the Manager can switch it off
    c.put("/api/connectors/noxdock/tools/find_tasks", json={"policy": "off"})
    asyncio.run(OT.ensure())
    mia.post("/api/ai/work", json={"prompt": "Tasks?"})
    assert offered[-1][0] == []


def test_flows_by_prompt(monkeypatch):
    import ai
    import flow_tools as FT
    import flows as F
    import own_tools as OT
    c = setup_owner()
    mia = colleague(c)
    c.put("/api/agent/settings", json={"enabled": True, "api_key": "sk-ant-test"})
    asyncio.run(OT.ensure())
    # when
    assert [F.when_words({"event": "schedule", **t}) for t in ({"every": "weekly", "weekday": 3, "time": "09:00"}, {"every": "weekly", "weekdays": [0, 1, 2, 3, 4]}, {"every": "weekly", "weekdays": [0, 2, 4]},
                                                              {"every": "monthly", "day": 31}, {"every": "minutes", "minutes": 30}, {})] == [
        "Every Thursday at 09:00", "Every working day at 08:00", "Every Monday, Wednesday and Friday at 08:00", "Every month on the last day at 08:00", "Every 30 minutes", "Every day at 08:00"]
    assert [F.when_words({"event": e}) for e in ("quote_signed", "invoice_paid", "order_delivered", "quote_replied")] == ["When a quote is signed", "When an invoice is paid", "When an order is delivered", "When a customer replies to a quote"]
    for t in ({"every": "monthly", "day": 31}, {"every": "weekly", "weekdays": [0, 6]}):
        n = F._next_run({"event": "schedule", "time": "08:00", **t})
        assert core.iso() < n and " 08:00" in F.local(n)
    steps = [{"do": "tool", "name": "late", "tool": "noxdock__find_invoices", "args": {"state": "overdue", "to": "{{now.date}}"}}, {"do": "only_if", "name": "some", "left": "{{steps.late.data.found}}", "op": "greater", "right": "0"},
             {"do": "ai", "name": "Sum", "prompt": "Sum up: {{steps.late.text}}"}, {"do": "task", "name": "tell", "title": "Call them", "text": "{{steps.sum.text}}"}]
    good = {"name": "Late invoices", "when": {"event": "schedule", "every": "week", "days": ["monday", "friday"], "time": "08:00"}, "steps": steps}
    script, heard = [], []

    async def ask(s, system, offer, messages):
        last = messages[-1]["content"]
        heard.append(last if isinstance(last, str) else last[0]["content"])
        if not offer:
            return {"content": [{"type": "text", "text": "Nobody paid."}], "usage": {}}
        x = script.pop(0) if script else None
        return {"content": [{"type": "tool_use", "id": core.new_id(6), "name": "noxdock__" + x[0], "input": x[1]} if x else {"type": "text", "text": "Done."}], "usage": {}}
    monkeypatch.setattr(ai, "ask", ask)
    give = lambda who, *x: (script.extend(x), who.post("/api/ai/work", json={"prompt": "Every Monday and Friday at 8"}).json()["run_id"])[1]       # noqa: E731
    run = lambda who, r: who.get(f"/api/agent/runs/{r}").json()       # noqa: E731
    # what can't work goes back to the agent and nobody is asked; the good one waits, in plain words
    bad = [{**good, "when": {"event": "schedule", "every": "day"}}, {**good, "steps": [{"do": "tool", "name": "aa", "tool": "noxdock__nope"}]}, {**good, "steps": [{"do": "ai", "name": "aa", "prompt": "{{steps.later.text}}"}]},
           {**good, "steps": [{"do": "task", "name": "aa", "title": "x", "for": "Nobody"}]}, {**good, "steps": [{"do": "tool", "name": "aa", "tool": "noxdock__make_flow", "args": good}]}, {"name": 3}]
    r = give(c, *[("make_flow", b) for b in bad], ("make_flow", good))
    d = run(c, r)
    assert "in Belgium." in heard[0] and d["status"] == "waiting_approval" and len([e for e in d["log"] if e.get("is_error")]) == len(bad)
    about = c.get("/api/agent/mine").json()["runs"][0]["asks"]["about"]
    assert about["when"] == "Every Monday and Friday at 08:00" and about["next"] and "find invoices" in about["steps"][0] and "A task for you: Call them" in about["steps"] and not c.get("/api/flows").json()["flows"]
    assert c.post(f"/api/agent/runs/{r}/decide", json={"approve": True}).status_code == 200
    f = c.get("/api/flows").json()["flows"][0]
    assert f["enabled"] and f["next_run_at"] == about["next"] and f["trigger"]["weekdays"] == [0, 4] and run(c, r)["status"] == "done"
    # at its time it runs
    put("invoices", {"odoo_id": 1, "number": "INV/1", "partner_name": "Bakker", "date": "2026-11-01", "due": "2026-12-01", "total": 50.0, "open": 50.0, "payment_state": "not_paid", "kind": "invoice", "currency": "EUR"})
    asyncio.run(core.db().flows.update_one({"id": f["id"]}, {"$set": {"next_run_at": "2026-01-01T00:00:00+00:00"}}))
    asyncio.run(F.tick())
    t = [t for t in c.get("/api/tasks").json()["tasks"] if t["title"] == "Call them"]
    assert len(t) == 1 and t[0]["notes"] == "Nobody paid." and t[0]["assignee_name"] == "Yannick Gijbels" and "INV/1" in heard[-1]
    assert c.get("/api/flows").json()["flows"][0]["next_run_at"] == about["next"]
    # a step that fails is heard of
    asyncio.run(core.db().connectors.update_one({"id": "noxdock", "tools.name": "find_invoices"}, {"$set": {"tools.$.policy": "off"}}))
    c.post(f"/api/flows/{f['id']}/run", json={})
    assert any("didn't work" in t["title"] for t in c.get("/api/tasks").json()["tasks"])
    asyncio.run(core.db().connectors.update_one({"id": "noxdock", "tools.name": "find_invoices"}, {"$set": {"tools.$.policy": "auto"}}))
    # change it: another time, off; refused is refused
    r = give(c, ("change_flow", {"name": "late invoices", "when": {"event": "schedule", "every": "month", "day_of_month": 1, "time": "07:30"}}), ("change_flow", {"name": "Late invoices", "on": False}), ("make_flow", good))
    c.post(f"/api/agent/runs/{r}/decide", json={"approve": True})
    f = c.get("/api/flows").json()["flows"][0]
    assert F.when_words(f["trigger"]) == "Every month on day 1 at 07:30" and f["enabled"]
    c.post(f"/api/agent/runs/{r}/decide", json={"approve": False})
    assert c.get("/api/flows").json()["flows"][0]["enabled"] and "already a flow" in [e for e in run(c, r)["log"] if e.get("is_error")][-1]["text"]
    assert len(c.get(f"/api/flows/{f['id']}").json()["nodes"]) == 6
    # only admins make them, like on the canvas; who may open Flows can look and start
    me = asyncio.run(core.db().staff.find_one({"email": "mia@koodh.com"}))
    assert [t for t in OT.FLOWS if OT.may(me, t)] and not OT.may(me, "make_flow") and not OT.may(me, "change_flow") and OT.may(me, "start_flow")
    try:
        asyncio.run(OT.Session(me).call("make_flow", good))
        raise AssertionError("must be refused")
    except OT.M.MCPError:
        pass
    assert "Late invoices" in json.dumps(asyncio.run(FT.find_flows(me, {})))


def test_a_character_of_your_own(monkeypatch):
    from realtime import hub
    c = setup_owner()
    mia = colleague(c)
    monkeypatch.setitem(hub.staff, asyncio.run(core.db().staff.find_one({"email": {"$ne": "mia@koodh.com"}}))["id"], {object()})
    me = {"body": "Male_Adult_02", "head": "Male_Adult_08", "hair": "7a2f10", "beard": 3, "glasses": 1, "face": "data:image/webp;base64,AAAA"}
    assert c.put("/api/office/look", json={"who": "agent", "look": me}).status_code == 200
    seen, _ = see(c)
    assert seen["agent"]["look"] == me and seen["agent"]["dress"]
    boss = next(a for a in see(mia)[0].values() if a["id"].startswith("staff:"))
    assert boss["look"] == me and not boss["dress"] and see(mia)[0]["agent"]["look"] is None         # a colleague sees it too, and can't change it
    for bad in ({"body": "Nobody"}, {"body": "Male_Adult_02", "head": "Female_Adult_12"}, {"body": "Male_Adult_02", "hair": "red"}, {"body": "Male_Adult_02", "face": "data:image/webp;base64,A)url(x"},
                {"body": "Male_Adult_02", "beard": 9}, {"body": "Male_Adult_02", "more": 1}):
        assert c.put("/api/office/look", json={"who": "agent", "look": bad}).status_code in (400, 422), bad
    put("agents", {"id": "a1", "name": "Nora", "ai": "claude", "model": "x", "created_by_id": "somebody", "created_by": "Yannick", "created_at": ago(minutes=1)})
    assert mia.put("/api/office/look", json={"who": "ai:a1", "look": me}).status_code == 403
    assert mia.put("/api/office/look", json={"who": boss["id"], "look": me}).status_code == 422
    assert c.put("/api/office/look", json={"who": "ai:a1", "look": me}).status_code == 200
    assert c.put("/api/office/look", json={"who": "ai:gone", "look": me}).status_code == 404
    assert c.put("/api/office/look", json={"who": "agent", "look": None}).status_code == 200 and see(c)[0]["agent"]["look"] is None


def test_the_agent_sits_down_first(monkeypatch):
    import agent as A
    c = setup_owner()
    mia = colleague(c)
    boss = asyncio.run(core.db().staff.find_one({"email": {"$ne": "mia@koodh.com"}}))["id"]
    put("agent_runs", {**run("r1", "t1", "queued", staff_id=boss, agent_id="agent"), "seat": True})
    seen, _ = see(c)
    assert seen["agent"]["hold"] == "r1" and seen["agent"]["text"] == "On the way to the desk"

    async def go():
        A._seats["r1"] = asyncio.Event()
        t = asyncio.create_task(A._after_sitting("r1"))
        await asyncio.sleep(0.01)
        assert not t.done() and not await A.seated("r1", "somebody else")
        assert await A.seated("r1", boss)
        await asyncio.wait_for(t, 1)
        monkeypatch.setattr(A, "SEAT", 0.01)                 # nobody looks, or the figure is stuck: it starts anyway
        A._seats["r1"] = asyncio.Event()
        await asyncio.wait_for(A._after_sitting("r1"), 1)
        assert not A._seats
    asyncio.run(go())
    assert "hold" not in see(c)[0]["agent"] and mia.post("/api/office/seated/r1").json() == {"ok": False}


def odoo_of(monkeypatch, c):
    """An Odoo in memory: one product per hour, 21% VAT. Returns what was made, sent and removed."""
    import odoo
    book = {"made": {}, "mails": [], "gone": [], "vat": 1.21, "email": "els@smets.be", "state": {}}

    async def rpc(url, service, method, args):
        if service == "common":
            return 7
        model, meth, a = args[3], args[4], args[5]
        if model in ("account.move", "sale.order"):
            if meth == "create":
                rid = 100 + len(book["made"]) + len(book["gone"])
                v = a[0][0] if isinstance(a[0], list) else a[0]
                line = (v.get("order_line") or v.get("invoice_line_ids"))[0][2]
                net = round(line.get("product_uom_qty", line.get("quantity")) * line["price_unit"], 2)
                book["made"][rid] = {"id": rid, "model": model, "name": f"S{rid}" if model == "sale.order" else "/", "state": "draft", "line": line, "move_type": v.get("move_type"),
                                     "amount_untaxed": net, "amount_total": round(net * book["vat"], 2), "amount_tax": round(net * (book["vat"] - 1), 2)}
                return rid
            if meth == "unlink":
                book["gone"].append(book["made"].pop(a[0][0])); return True
            if meth == "action_post":
                book["made"][a[0][0]].update(state="posted", name="FAC/2027/1"); return True
            if meth == "read":
                return [book["made"][a[0][0]]]
            if meth == "write":
                return True
            return []
        if model == "res.partner":
            return [{"id": 900, "email": book["email"]}] if meth == "read" else 900 if meth == "create" else [21]
        if model == "res.country":
            return [21]
        if model == "ir.model.data":
            return [{"res_id": 5}]
        if model == "mail.compose.message":
            if meth == "action_send_mail":
                if book.get("broken"):
                    raise odoo.OdooError("The mail server is away")
                book["mails"].append(args[6]["context"]["default_res_id"])
            return 1
        return []
    monkeypatch.setattr(odoo, "_rpc", rpc)
    c.put("/api/odoo/settings", json={"url": "https://koodh.odoo.com", "db": "koodh", "login": "n@koodh.com", "api_key": "k", "enabled": True})
    put("products", {"odoo_id": 11, "name": "Support", "price": 80.0, "uom": "Hours", "active": True}, {"odoo_id": 12, "name": "Hosting", "price": 20.0, "uom": "Units", "active": True})
    put("customers", {"id": "smets", "name": "Bakkerij Smets", "email": "els@smets.be", "odoo_partner_id": 900, "created_at": ago()})
    return book


def test_work_for_a_customer_waits_for_its_price(monkeypatch):
    import ai
    import office_bill
    c = setup_owner()
    connected(c, monkeypatch, "claude")
    book, asked = odoo_of(monkeypatch, c), []

    async def ask(s, system, tools, messages):
        asked.append((system, tools))
        text = '{"minutes": 90, "why": "Twee pagina\'s nakijken", "text": "Website nakijken"}' if "You estimate" in system else "Klaar"
        return {"content": [{"type": "text", "text": text}], "usage": {}, "usd": 0.01}
    monkeypatch.setattr(ai, "ask", ask)
    r = c.post("/api/ai/work", json={"prompt": "Kijk de website na", "customer_id": "smets"}).json()
    bid, task = r["bill_id"], r["task_id"]
    assert r["run_id"] is None and not asked
    # no way around it: not at the task, and not before something was sent
    assert c.post(f"/api/tasks/{task}/run").status_code == 409 and c.post(f"/api/ai/bills/{bid}/start").status_code == 409
    assert c.post("/api/ai/work", json={"prompt": "Elke dag", "customer_id": "smets", "when": "daily", "time": "08:00"}).status_code == 400
    b = c.post(f"/api/ai/bills/{bid}/estimate").json()
    assert (b["minutes"], b["text"], b["price"], [x["odoo_id"] for x in b["rates"]]) == (90, "Website nakijken", 80.0, [11]) and asked[0][1] == []
    form = {"customer_id": "smets", "kind": "quote", "minutes": 90, "product": 11, "price": 80, "text": "Website nakijken"}
    b = c.post(f"/api/ai/bills/{bid}/check", json=form).json()
    assert (b["check"]["untaxed"], b["check"]["tax"], b["check"]["total"], b["check"]["email"]) == (120.0, 25.2, 145.2, "els@smets.be")
    assert not book["made"] and not book["mails"]                      # only looked: nothing stays, nothing is sent
    assert c.post(f"/api/ai/bills/{bid}/send", json={"check": "old"}).status_code == 409
    # Odoo comes to another total than the one on the screen: nothing goes out
    book["vat"] = 1.06
    assert c.post(f"/api/ai/bills/{bid}/send", json={"check": b["check"]["id"]}).status_code == 502 and not book["made"] and not book["mails"]
    b = c.post(f"/api/ai/bills/{bid}/check", json=form).json()
    b = c.post(f"/api/ai/bills/{bid}/send", json={"check": b["check"]["id"]}).json()
    q = b["doc"]
    assert b["status"] == "sent" and book["mails"] == [q["odoo_id"]] and "geschatte tijd" in book["made"][q["odoo_id"]]["line"]["name"]
    assert c.post(f"/api/ai/bills/{bid}/send", json={"check": b["check"]["id"]}).status_code == 409 and len(book["mails"]) == 1
    asyncio.run(office_bill.tick())
    assert len(asked) == 1 and c.post(f"/api/tasks/{task}/run").status_code == 409

    async def sign():
        await core.db().quotes.update_one({"id": q["id"]}, {"$set": {"state": "signed"}})
        await office_bill.tick()
        await office_bill.tick()
    asyncio.run(sign())
    runs = c.get("/api/agent/mine").json()["runs"]
    assert len(asked) == 2 and len(runs) == 1 and runs[0]["status"] == "done" and runs[0]["bill"]["doc"]["name"] == q["name"]
    assert c.get("/api/ai/bills").json()["bills"] == [] and c.post(f"/api/ai/bills/of-run/{runs[0]['id']}").status_code == 409


def test_invoice_first_and_charging_afterwards(monkeypatch):
    import ai
    c = setup_owner()
    connected(c, monkeypatch, "claude")
    book = odoo_of(monkeypatch, c)

    async def ask(s, system, tools, messages):
        return {"content": [{"type": "text", "text": "NOT_DONE: answer" if "mislukt" in str(messages) else "Klaar"}], "usage": {}, "usd": 0.01}
    monkeypatch.setattr(ai, "ask", ask)
    form = {"customer_id": "smets", "kind": "invoice", "minutes": 20, "product": 11, "price": 80, "text": "Website nakijken"}
    bid = c.post("/api/ai/work", json={"prompt": "Kijk na", "customer_id": "smets"}).json()["bill_id"]
    assert c.post(f"/api/ai/bills/{bid}/estimate").status_code == 502          # no number: you fill it in yourself
    b = c.post(f"/api/ai/bills/{bid}/check", json=form).json()
    book["broken"] = True
    assert c.post(f"/api/ai/bills/{bid}/send", json={"check": b["check"]["id"]}).status_code == 502
    b = c.get(f"/api/ai/bills/{bid}").json()
    assert b["status"] == "draft" and "FAC/2027/1 is in Odoo" in b["error"] and not c.get("/api/agent/mine").json()["runs"]
    assert c.post(f"/api/ai/bills/{bid}/check", json=form).status_code == 409
    book["broken"] = False
    assert c.post(f"/api/ai/bills/{bid}/send", json={"check": b["check"]["id"]}).json()["status"] == "started"
    assert len(book["made"]) == 1 and len(book["mails"]) == 1                   # the same invoice, not a second one
    # afterwards, for work that had no customer yet. Not for work that failed
    done, bad = (c.post("/api/ai/work", json={"prompt": p}).json()["run_id"] for p in ("Gewoon werk", "Dit mislukt"))
    assert c.post(f"/api/ai/bills/of-run/{bad}").status_code == 409
    b = c.post(f"/api/ai/bills/of-run/{done}").json()
    assert b["customer_id"] is None and b["worked"] is not None and c.post(f"/api/ai/bills/of-run/{done}").json()["id"] == b["id"]
    b = c.post(f"/api/ai/bills/{b['id']}/check", json=form).json()
    assert c.post(f"/api/ai/bills/{b['id']}/send", json={"check": b["check"]["id"]}).json()["status"] == "closed"
    assert len(book["mails"]) == 2 and c.post(f"/api/ai/bills/of-run/{done}").status_code == 409


def test_a_colleague_needs_the_manager_for_a_quote(monkeypatch):
    import ai
    import office_bill
    boss = setup_owner()
    connected(boss, monkeypatch, "claude")
    book, mia = odoo_of(monkeypatch, boss), colleague(boss)

    async def ask(s, system, tools, messages):
        return {"content": [{"type": "text", "text": "Klaar"}], "usage": {}, "usd": 0.01}
    monkeypatch.setattr(ai, "ask", ask)
    form = {"customer_id": "smets", "kind": "quote", "minutes": 60, "product": 11, "price": 80, "text": "Nakijken"}
    bid = mia.post("/api/ai/work", json={"prompt": "Kijk na", "customer_id": "smets"}).json()["bill_id"]
    assert boss.get(f"/api/ai/bills/{bid}").status_code == 404
    assert mia.post(f"/api/ai/bills/{bid}/check", json={**form, "kind": "invoice"}).status_code == 403
    b = mia.post(f"/api/ai/bills/{bid}/check", json=form).json()
    b = mia.post(f"/api/ai/bills/{bid}/send", json={"check": b["check"]["id"]}).json()
    assert b["status"] == "manager" and not book["mails"]
    assert boss.post(f"/api/quotes/{b['doc']['id']}/approve", json={"approve": True, "send": True}).json()["sent"] is True
    asyncio.run(office_bill.tick())
    assert mia.get("/api/ai/bills").json()["bills"][0]["status"] == "sent" and len(book["mails"]) == 1
    assert mia.post(f"/api/ai/bills/{bid}/start").status_code == 200            # anyway, before the signature
    assert mia.get("/api/agent/mine").json()["runs"][0]["status"] == "done"

    async def late(cid):
        raise office_bill.HTTPException(402, "Invoice 12 is too late")
    monkeypatch.setattr(office_bill, "guard", late)
    assert mia.post("/api/ai/work", json={"prompt": "Nog iets", "customer_id": "smets"}).status_code == 402


def test_waiting_room_only_shows_tickets_you_may_open():
    c = setup_owner()
    mia = colleague(c)
    t = {"number": 7, "subject": "Mailbox full", "customer_name": "Els", "updated_at": ago(), "messages": [{"text": "SECRET"}]}
    put("tickets", {"id": "a", "status": "waiting", **t}, {"id": "b", "status": "open", **t}, {"id": "c", "status": "waiting", "sender_unverified": True, **t})
    put("chats", {"id": "d", "status": "waiting", "customer_name": "Jan", "created_at": ago()})
    r = c.get("/api/office")
    assert "SECRET" not in r.text
    assert r.json()["lobby"] == {"count": 2, "waiting": [{"id": "d", "kind": "chat", "name": "Jan", "text": "Wants to chat"}, {"id": "a", "kind": "ticket", "name": "Els", "text": "#7 Mailbox full"}]}
    asyncio.run(core.db().staff.update_one({"email": "mia@koodh.com"}, {"$set": {"pages": ["agent"]}}))
    assert mia.get("/api/office").json()["lobby"] == {"count": 0, "waiting": []}

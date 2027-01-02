"""The 3D office: who is there and what they do, and that the page of the office stays away from Noxdock."""
import asyncio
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
    assert len(need) == 1 and need[0]["text"] == "May I use Clara · publish article?" and need[0]["open"]["id"] == "r2"
    assert sum(a["parent"] == "agent" for a in who.values()) == 1 and "SECRET" not in raw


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
    assert list(see(lotte)[0]) == ["flow:f1"]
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

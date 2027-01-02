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
    assert see(c)[0]["agent"]["text"] == "Ready for a task"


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
    assert (who["flow:f4"]["state"], who["flow:f4"]["text"]) == ("work", "Asking Claude")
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

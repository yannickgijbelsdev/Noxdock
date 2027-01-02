"""The 3D office: everyone at a desk is the Noxdock agent, a task that runs by itself, or a flow.

* GET /api/office       what everyone is doing now, in the shape the office page understands. Only names, steps and states:
                        no tool input and no tool results. Deciding happens in Noxdock's own windows, never in the office page.
* /api/office/app/...   the office page itself: "Agent office" by Iskandar Putra (MIT), see office_site/NOXDOCK.md. Other
                        people's code, so it is kept away from Noxdock: it runs sandboxed, without an origin of its own. It can't
                        read the session, can't call the API and can't load anything from elsewhere. OfficePage.js hands it the
                        picture with postMessage.
"""
import base64
import hashlib
import mimetypes
import re
from datetime import datetime, timedelta
from pathlib import Path
from typing import List, Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Request
from starlette.staticfiles import StaticFiles

import core as C

router = APIRouter(prefix="/api", tags=["office"])
SITE = Path(__file__).parent / "office_site"
CHIEF = "agent"                      # the Noxdock agent itself: does the tasks that are given once
FRESH = timedelta(seconds=20)        # most flows are over within a second: they stay visible this long
REMEMBER = timedelta(hours=24)       # how long an error keeps showing
LOG = 24
TZ = ZoneInfo("Europe/Brussels")

TRIGGER = {"manual": "someone starts it", "ticket_created": "a new ticket", "customer_created": "a new customer", "invoice_late": "a late invoice",
           "quote_signed": "a signed quote", "quote_replied": "a reply to a quote", "quote_cancelled": "a cancelled quote",
           "invoice_paid": "a paid invoice", "customer_replied": "a reply from a customer", "order_delivered": "a delivered order"}
ODOO = {"create_quote": "Making a quote", "send_quote": "Sending a quote", "create_invoice": "Making an invoice",
        "send_invoice": "Sending an invoice", "message": "Writing to a customer"}


def _ms(iso: Optional[str]) -> int:
    try:
        return int(datetime.fromisoformat(iso).timestamp() * 1000)
    except (TypeError, ValueError):
        return int(C.now().timestamp() * 1000)


def _younger(iso: Optional[str], than: timedelta) -> bool:
    return bool(iso) and iso > C.iso(C.now() - than)


def _clock(iso: Optional[str]) -> str:
    try:
        t = datetime.fromisoformat(iso).astimezone(TZ)
    except (TypeError, ValueError):
        return ""
    day = "" if t.date() == datetime.now(TZ).date() else t.strftime("%d/%m ")
    return f"{day}{t:%H:%M}"


def _tool_kind(tool: str) -> str:
    """Decides what somebody does with their hands: reading, or typing."""
    from agent import READ_ONLY
    return "read" if READ_ONLY.search(tool.split(" · ")[-1]) else "edit"


def _words(tool: str) -> str:
    return tool.replace("_", " ")


AGENT_LOG = {"start": "Started", "text": "Wrote something", "tool_call": "Used {tool}", "tool_result": "Got an answer from {tool}",
             "approved": "{by} allowed {tool}", "denied": "{by} refused {tool}", "end": "Ended: {status}"}
FLOW_LOG = {"trigger": "Started", "condition": "Compared two values", "wait": "Waits a while", "tool": "Used a connector", "ask": "Asked for approval",
            "approved": "{by} approved", "denied": "{by} refused", "odoo": "Worked in Odoo", "ai": "Asked the AI", "task": "Made a task",
            "note": "Wrote a note on the ticket", "notify": "Sent a message", "end": "Ended: {status}"}


def _log(runs: List[dict], words: dict) -> List[dict]:
    """The latest steps, newest first. Words of our own, never what a tool or Claude said."""
    out = []
    for r in runs:
        for e in r.get("log") or []:
            tpl = words.get(e.get("kind"))
            if not tpl:
                continue
            text = tpl.format(tool=_words(e.get("tool") or "a tool"), by=e.get("by") or "Someone", status=e.get("status") or "done")
            if e.get("is_error"):
                text += " (error)"
            out.append({"ts": _ms(e.get("at")), "type": e.get("kind"), "text": text})
    return sorted(out, key=lambda x: -x["ts"])[:LOG]


def _person(pid: str, name: str, role: str, project: str, runs: List[dict], words: dict, **kw) -> dict:
    latest = runs[0] if runs else None
    steps = [e for r in runs for e in r.get("log") or [] if e.get("kind") not in ("start", "trigger", "end", "text", "approved", "denied")]
    a = {"id": pid, "parent": None, "name": name[:40], "role": role, "project": project, "source": "noxdock", "account": "default", "model": "", "provider": "",
         "computer": "", "term": "", "job": "", "state": "idle", "kind": None, "text": "", "need": None, "ask": "", "first": 0, "order": 0, "tasks": 0, "done": 0,
         "running": 0, "helpers": 0, "turns": 0, "tools": len(steps), "errors": sum(1 for e in steps if e.get("is_error")),
         "log": _log(runs, words), "open": None, "ai": None, "work": None}
    a["since"] = _ms((latest or {}).get("ended_at") or (latest or {}).get("created_at"))
    a.update(kw)
    a["ts"] = a["log"][0]["ts"] if a["log"] else a["since"]
    return a


def _agent_run(a: dict, run: dict, idle: str):
    """What the latest run of the agent says about the person who does it."""
    a["open"] = {"kind": "agent", "id": run["id"]}
    last = (run.get("log") or [{}])[-1]
    st = run["status"]
    if st == "waiting_approval":
        meta = ((run.get("pending") or {}).get("metas") or [{}])[0]
        text = f"May I use {_words(meta.get('connector', '') + ' · ' + meta.get('tool', ''))}?"
        a.update(state="need", text=text, need={"text": text, "ts": _ms((run.get("pending") or {}).get("asked_at"))}, since=_ms((run.get("pending") or {}).get("asked_at")))
    elif st in ("queued", "running"):
        a["since"] = _ms(run.get("created_at"))
        if last.get("kind") == "tool_call":
            a.update(state="work", kind=_tool_kind(last.get("tool", "")), text=f"Using {_words(last.get('tool', 'a tool'))}")
        else:
            a.update(state="think", text="Thinking" if last.get("kind") else "Getting started")
    elif st == "failed" and _younger(run.get("ended_at"), REMEMBER):
        a.update(state="failed", text="Stopped by an error")
    else:
        a["text"] = idle


def _block(node: Optional[dict]) -> tuple:
    """(kind, words) for the block a flow is on."""
    d = (node or {}).get("data") or {}
    t = (node or {}).get("type")
    if t == "mcp_tool":
        tool = f"{d.get('connector_name', '')} · {d.get('tool', '')}"
        return _tool_kind(tool), f"Using {_words(tool)}"
    return {"ai": ("plan", "Asking the AI"), "odoo": ("edit", ODOO.get(d.get("action"), "Working in Odoo")), "task": ("edit", "Making a task"),
            "note": ("edit", "Writing a note"), "notify": ("edit", "Sending a message"), "condition": ("read", "Comparing")}.get(t, ("other", "Working"))


def _flow_run(a: dict, run: dict, flow: dict, idle: str):
    nodes = {n["id"]: n for n in flow.get("nodes") or []}
    st = run["status"]
    if st == "waiting_approval":
        p = run.get("pending") or {}
        what = _block(nodes.get(p.get("node")))[1]
        text = "The Manager has to approve a quote" if p.get("kind") == "manager_quote" else f"May I go on? {what}"
        a.update(state="need", text=text, need={"text": text, "ts": _ms(p.get("asked_at"))}, since=_ms(p.get("asked_at")))
    elif st == "running":
        done = set(run.get("done") or [])
        kind, text = _block(nodes.get(next((n for n in run.get("queue") or [] if n not in done), None)))
        a.update(state="work", kind=kind, text=text, since=_ms(run.get("created_at")))
    elif st == "waiting":
        a["text"] = f"Goes on at {_clock(run.get('resume_at'))}"
    elif st == "failed" and _younger(run.get("ended_at"), REMEMBER):
        a.update(state="failed", text="Stopped by an error")
    elif st == "done" and _younger(run.get("ended_at"), FRESH):
        last = next((nodes[n] for n in reversed(run.get("done") or []) if n in nodes and nodes[n]["type"] != "trigger"), None)
        a.update(state="work", kind=_block(last)[0], text="Has just done its work", since=_ms(run.get("created_at")))
    else:
        a["text"] = idle


async def _latest(coll, key: str, ids: List[str], fields: dict) -> dict:
    """The last five runs for each id, active ones first: a run that waits for you must never hide behind a newer one."""
    async def of(i):
        rows = await coll.find({key: i}, fields).sort("created_at", -1).to_list(5)
        seen = {r["id"] for r in rows}
        rows += [r for r in await coll.find({key: i, "status": "waiting_approval"}, fields).sort("created_at", -1).to_list(5) if r["id"] not in seen]
        rank = {"waiting_approval": 0, "running": 1, "queued": 1, "waiting": 2}
        return sorted(rows, key=lambda r: rank.get(r["status"], 3))      # stable: newest first within a rank
    return {i: await of(i) for i in ids}


async def people(tasks: bool = True, flows: bool = True, me: str = "", staff_id: str = "") -> List[dict]:
    import agent as A
    import ai as AI
    d, out = C.db(), []
    s = await A.agent_settings()
    on = s["enabled"]
    run_fields = {"_id": 0, "messages": 0}
    if tasks:
        planned = await d.tasks.find({"agent.enabled": True, "agent.schedule": {"$in": ["daily", "weekly"]}, "agent.agent_id": {"$exists": False}}, {"_id": 0, "id": 1, "title": 1, "agent": 1}).sort("created_at", 1).to_list(20)
        own = {t["id"] for t in planned}
        recent = [r for r in await d.agent_runs.find({}, run_fields).sort("created_at", -1).to_list(100) if r["task_id"] not in own]
        waiting = [r for r in await d.agent_runs.find({"status": {"$in": list(A.ACTIVE)}}, run_fields).sort("created_at", -1).to_list(100) if r["task_id"] not in own]
        pins: dict = {}
        for t in await d.tasks.find(AI.PINNED, {"_id": 0, "agent.agent_id": 1}).to_list(200):
            pins[t["agent"]["agent_id"]] = pins.get(t["agent"]["agent_id"], 0) + 1
        extra = await d.agents.find({}, {"_id": 0}).sort("created_at", 1).to_list(AI.MAX_AGENTS)
        # the Noxdock agent (under your name) and the agents your team made. More work at the same time: helpers next to the desk
        for who in [await AI.get_agent(CHIEF, s), *extra]:
            is_chief = who["id"] == CHIEF
            doing = [r for r in waiting if (r.get("agent_id") or CHIEF) == who["id"]]
            mine = doing[:1] + [r for r in recent if (r.get("agent_id") or CHIEF) == who["id"] and r["status"] not in A.ACTIVE][:4]
            pid = CHIEF if is_chief else f"ai:{who['id']}"
            a = _person(pid, me or who["name"] if is_chief else who["name"], "Noxdock agent" if is_chief else "Agent", "Tasks", mine, AGENT_LOG,
                        model=who["model"], ai=who["ai"], provider=AI.AIS[who["ai"]]["name"], helpers=len(doing[1:7]), work=who["id"])
            idle = "Switched off" if not on else f"{AI.AIS[who['ai']]['name']} isn't connected yet" if await AI.missing(s, who["ai"], staff_id) else "Ready for work"
            if pins.get(who["id"]) and idle == "Ready for work":
                idle = f"Ready, {pins[who['id']]} pinned"
            if mine:
                _agent_run(a, mine[0], idle)
                if mine[0]["status"] in A.ACTIVE:
                    a["ask"] = mine[0].get("task_title") or ""
            else:
                a["text"] = idle
            out.append(a)
            for r in doing[1:7]:
                ai = r.get("ai") or "claude"
                h = _person(f"run:{r['id']}", r.get("task_title") or "Task", "Helper", "Tasks", [r], AGENT_LOG, parent=pid, model=r.get("model") or s["model"], ai=ai, provider=AI.AIS[ai]["name"])
                _agent_run(h, r, idle)
                out.append(h)
        by = await _latest(d.agent_runs, "task_id", [t["id"] for t in planned], run_fields)
        for t in planned:
            at = _clock((t["agent"] or {}).get("next_run_at"))
            a = _person(f"task:{t['id']}", t["title"], "Planned task", "Tasks", by[t["id"]], AGENT_LOG, model=s["model"], ai=s["ai"], provider=AI.AIS[s["ai"]]["name"])
            idle = ("Next time at " + at if at else "Planned") if on else "Switched off"
            if by[t["id"]]:
                _agent_run(a, by[t["id"]][0], idle)
            else:
                a["text"] = idle
            out.append(a)
    if flows:
        rows = await d.flows.find({"archived": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1, "enabled": 1, "trigger": 1, "nodes": 1, "next_run_at": 1}).sort("name", 1).to_list(100)
        by = await _latest(d.flow_runs, "flow_id", [f["id"] for f in rows], {"_id": 0, "ctx": 0})
        for f in rows:
            runs = by[f["id"]]
            # switched off and nothing going on: not in the office
            if not f.get("enabled") and not any(r["status"] in ("running", "waiting", "waiting_approval") or _younger(r.get("ended_at"), timedelta(minutes=10)) for r in runs):
                continue
            ev = (f.get("trigger") or {}).get("event", "manual")
            idle = ("Next time at " + _clock(f.get("next_run_at")) if ev == "schedule" else f"Waits for {TRIGGER.get(ev, 'its start')}") if on and f.get("enabled") else "Switched off"
            a = _person(f"flow:{f['id']}", f["name"], "Flow", "Flows", runs, FLOW_LOG, open={"kind": "flow", "id": f["id"]},
                        ai=s["ai"] if any(n.get("type") == "ai" for n in f.get("nodes") or []) else None)
            if runs:
                _flow_run(a, runs[0], f, idle)
            else:
                a["text"] = idle
            out.append(a)
    for n, a in enumerate(out):
        a["order"] = n
    return out


@router.get("/office")
async def office(request: Request):
    import ai as AI
    staff = await C.require_page(request, "agent", "flows")
    agents = await people(C.can(staff, "agent"), C.can(staff, "flows"), AI.first_name(staff), staff["id"])      # everyone's agent has their own name
    return {"now": int(C.now().timestamp() * 1000), "events": len(agents), "agents": agents}


# ── the page ──────────────────────────────────────────────────────────────
SANDBOX = "allow-scripts allow-pointer-lock allow-downloads"


def _policy() -> str:
    """Only its own files, only the inline scripts that are in it now, and no origin: also when somebody opens it by itself."""
    html = (SITE / "index.html").read_text("utf-8")
    own = " ".join("'sha256-" + base64.b64encode(hashlib.sha256(s.encode()).digest()).decode() + "'"
                   for s in re.findall(r"<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)</script>", html))
    return (f"sandbox {SANDBOX}; default-src 'none'; script-src 'self' {own}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
            "media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; worker-src blob:; object-src 'none'; base-uri 'none'; "
            "form-action 'none'; frame-ancestors 'self'")


class OfficeFiles(StaticFiles):
    policy = _policy()

    def file_response(self, full_path, *args, **kwargs):
        r = super().file_response(full_path, *args, **kwargs)
        r.headers["Access-Control-Allow-Origin"] = "*"       # a page without an origin may only load its own scripts like this. Nothing in here is secret
        r.headers["Content-Security-Policy"] = self.policy
        r.headers["Cache-Control"] = "no-cache" if str(full_path).endswith((".html", ".js", ".css")) else "public, max-age=604800"
        return r


mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("font/woff2", ".woff2")
site = OfficeFiles(directory=SITE)

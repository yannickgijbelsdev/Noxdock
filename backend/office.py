"""The 3D office: everyone at a desk is a colleague who is signed in (with their Noxdock agent), or an agent your team made.

* GET /api/office       what everyone is doing now, in the shape the office page understands. Only names, steps and states:
                        no tool input and no tool results. Deciding happens in Noxdock's own windows, never in the office page.
* PUT /api/office/look  how somebody looks: a character from the list, or one of your own. Kept here, so that everybody sees the same.
* /api/office/app/...   the office page itself: "Agent office" by Iskandar Putra (MIT), see office_site/NOXDOCK.md. Other
                        people's code, so it is kept away from Noxdock: it runs sandboxed, without an origin of its own. It can't
                        read the session, can't call the API and can't load anything from elsewhere. OfficePage.js hands it the
                        picture with postMessage.
"""
import base64
import hashlib
import json
import mimetypes
import re
from datetime import datetime, timedelta
from pathlib import Path
from typing import List, Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from starlette.staticfiles import StaticFiles

import core as C

router = APIRouter(prefix="/api", tags=["office"])
SITE = Path(__file__).parent / "office_site"
CHIEF = "agent"                      # the Noxdock agent itself: does the tasks that are given once
FRESH = timedelta(seconds=20)        # most flows are over within a second: they stay visible this long
REMEMBER = timedelta(hours=24)       # how long an error keeps showing
LOG = 24
PLANNED = {"agent.enabled": True, "agent.schedule": {"$in": ["daily", "weekly"]}, "agent.agent_id": {"$exists": False}}
MOST = 30                            # colleagues at most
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
    if run.get("masked"):
        a.update(state="think", text="Busy with private work", since=_ms(run.get("created_at")))
        return
    a["open"] = {"kind": "agent", "id": run["id"]}
    last = (run.get("log") or [{}])[-1]
    st = run["status"]
    if st == "waiting_approval":
        meta = ((run.get("pending") or {}).get("metas") or [{}])[0]
        text = f"May I use {_words(meta.get('connector', '') + ' · ' + meta.get('tool', ''))}?"
        a.update(state="need", text=text, need={"text": text, "ts": _ms((run.get("pending") or {}).get("asked_at"))}, since=_ms((run.get("pending") or {}).get("asked_at")))
    elif st == "queued" and run.get("seat"):
        a.update(state="think", text="On the way to the desk", since=_ms(run.get("created_at")), hold=run["id"])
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


STATUS = {"online": "Online", "away": "Away", "focus": "Focusing", "dnd": "Do not disturb"}


async def present(me: dict) -> List[dict]:
    """Who is signed in to Noxdock now, you first."""
    from realtime import hub
    ids = [i for i, socks in list(hub.staff.items()) if socks and i != me["id"]]
    rows = await C.db().staff.find({"id": {"$in": ids}, "disabled": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1, "role": 1, "email": 1, "pages": 1, "presence": 1}).sort("name", 1).to_list(MOST)
    return [me, *rows]


async def people(me: dict) -> dict:
    """Everyone in the office: who is signed in, each with the work of their own Noxdock agent, the agents your team made, the planned
    tasks and the flows. Nobody is made up."""
    import agent as A
    import ai as AI
    d, out = C.db(), []
    s = await A.agent_settings()
    on, tasks, flows, boss = s["enabled"], C.can(me, "agent"), C.can(me, "flows"), C.is_admin(me) or C.is_manager(me)
    run_fields = {"_id": 0, "messages": 0}

    def shown(rows):        # private work of a colleague: you see that somebody is busy, not with what
        for r in rows:
            if not AI.hidden(r, me["id"]):
                yield r
            elif r["status"] in A.ACTIVE:
                yield {**r, "status": "running", "task_title": "Private work", "log": [], "pending": None, "masked": True}

    here = await present(me)
    chief = await AI.get_agent(CHIEF, s)
    ended, doing, pins, extra = [], [], {}, []
    rank = {"waiting_approval": 0, "running": 1}
    if tasks:
        ended = [r for r in shown(await d.agent_runs.find({}, run_fields).sort("created_at", -1).to_list(100)) if r["status"] not in A.ACTIVE]
        doing = list(shown(await d.agent_runs.find({"status": {"$in": list(A.ACTIVE)}}, run_fields).sort("created_at", -1).to_list(100)))
        alone = {t["id"] for t in await d.tasks.find(PLANNED, {"_id": 0, "id": 1}).to_list(200)}        # these have their own person
        ended, doing = [r for r in ended if r["task_id"] not in alone], [r for r in doing if r["task_id"] not in alone]
        doing.sort(key=lambda r: rank.get(r["status"], 2))        # a run that waits for somebody must never hide behind another
        for t in await d.tasks.find(AI.PINNED, {"_id": 0, "status": 1, "agent": 1, "created_by_id": 1}).to_list(200):
            if not AI.hidden(t, me["id"]):
                k = t["agent"]["agent_id"] if t["agent"]["agent_id"] != CHIEF else f"staff:{t.get('created_by_id')}"
                pins[k] = pins.get(k, 0) + 1
        extra = await d.agents.find({}, {"_id": 0}).sort("created_at", 1).to_list(AI.MAX_AGENTS)
    ids = {p["id"] for p in here}

    def chiefs(rows, sid):
        """What the Noxdock agent does for somebody. Yours also shows what somebody gave who isn't here now."""
        own = [r for r in rows if (r.get("agent_id") or CHIEF) == CHIEF and r.get("staff_id") == sid]
        if sid == me["id"]:
            own += [r for r in rows if (r.get("agent_id") or CHIEF) == CHIEF and r.get("staff_id") not in ids and r["status"] in A.ACTIVE]
            own.sort(key=lambda r: rank.get(r["status"], 2))
        return own

    async def idle_of(ai, k):
        if not on:
            return "Switched off"
        if await AI.missing(s, ai, me["id"]):
            return f"{AI.AIS[ai]['name']} isn't connected yet"
        return f"Ready, {pins[k]} pinned" if pins.get(k) else "Ready for work"

    firsts = [AI.first_name(p) for p in here]
    for n, p in enumerate(here):
        mine, can = p["id"] == me["id"], tasks and C.can(p, "agent")
        now = chiefs(doing, p["id"])
        runs = now[:1] + chiefs(ended, p["id"])[:4]
        name = firsts[n] if firsts.count(firsts[n]) == 1 else p.get("name") or firsts[n]
        a = _person(CHIEF if mine else f"staff:{p['id']}", name, "You" if mine else "Colleague", "Koodh Support", runs, AGENT_LOG,
                    **({"model": chief["model"], "ai": chief["ai"], "provider": AI.AIS[chief["ai"]]["name"]} if can else {}), work=CHIEF if mine and can else None)
        status = STATUS.get(C.presence_of(p).get("status"), "Online")
        idle = await idle_of(chief["ai"], f"staff:{p['id']}") if mine and can else status
        if runs:
            _agent_run(a, runs[0], idle)
            if runs[0]["status"] in A.ACTIVE:
                a["ask"] = runs[0].get("task_title") or ""
                if len(now) > 1:
                    a["text"] += f" ({len(now) - 1} more)"
        else:
            a["text"] = idle
        out.append(a)
    for who in extra:
        now = [r for r in doing if r.get("agent_id") == who["id"]]
        runs = now[:1] + [r for r in ended if r.get("agent_id") == who["id"]][:4]
        a = _person(f"ai:{who['id']}", who["name"], "Agent", f"Agent of {who.get('created_by') or 'the team'}", runs, AGENT_LOG,
                    model=who["model"], ai=who["ai"], provider=AI.AIS[who["ai"]]["name"], work=who["id"])
        idle = await idle_of(who["ai"], who["id"])
        if runs:
            _agent_run(a, runs[0], idle)
            if runs[0]["status"] in A.ACTIVE:
                a["ask"] = runs[0].get("task_title") or ""
                if len(now) > 1:
                    a["text"] += f" ({len(now) - 1} more)"
        else:
            a["text"] = idle
        out.append(a)
    planned = await d.tasks.find(PLANNED, {"_id": 0, "id": 1, "title": 1, "agent": 1}).sort("created_at", 1).to_list(20) if tasks else []
    by = await _latest(d.agent_runs, "task_id", [t["id"] for t in planned], run_fields)
    for t in planned:
        at, runs = _clock((t["agent"] or {}).get("next_run_at")), by[t["id"]]
        a = _person(f"task:{t['id']}", t["title"], "Planned task", "Tasks", runs, AGENT_LOG, model=s["model"], ai=s["ai"], provider=AI.AIS[s["ai"]]["name"])
        idle = ("Next time at " + at if at else "Planned") if on else "Switched off"
        if runs:
            _agent_run(a, runs[0], idle)
        else:
            a["text"] = idle
        out.append(a)
    waits = {"runs": sum(1 for r in doing if r["status"] == "waiting_approval" and (boss or r.get("staff_id") == me["id"])), "flows": 0}
    if flows:
        rows = await d.flows.find({"archived": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1, "enabled": 1, "trigger": 1, "nodes": 1, "next_run_at": 1}).sort("name", 1).to_list(100)
        by = await _latest(d.flow_runs, "flow_id", [f["id"] for f in rows], {"_id": 0, "ctx": 0})
        for f in rows:
            runs = by[f["id"]]
            waits["flows"] += any(r["status"] == "waiting_approval" for r in runs)
            # switched off and nothing going on: not in the office
            if not f.get("enabled") and not any(r["status"] in ("running", "waiting", "waiting_approval") or _younger(r.get("ended_at"), timedelta(minutes=10)) for r in runs):
                continue
            ev = (f.get("trigger") or {}).get("event", "manual")
            idle = ("Next time at " + _clock(f.get("next_run_at")) if ev == "schedule" else f"Waits for {TRIGGER.get(ev, 'its start')}") if on and f.get("enabled") else "Switched off"
            a = _person(f"flow:{f['id']}", f["name"], "Flow", "Flows", runs, FLOW_LOG, open={"kind": "flow", "id": f["id"]},
                        ai=s["ai"] if any(n.get("type") == "ai" for n in f.get("nodes") or []) else None,
                        steps=[_block(n)[1] for n in f.get("nodes") or [] if n.get("type") != "trigger"][:5])       # what they discuss in the meeting room
            if runs:
                _flow_run(a, runs[0], f, idle)
            else:
                a["text"] = idle
            out.append(a)
    looks, mine = {x["_id"]: x["look"] async for x in d.office_looks.find({})}, {w["id"] for w in extra if AI._may_change(me, w)}
    for n, a in enumerate(out):
        a["order"] = n
        a["look"] = looks.get(f"staff:{me['id']}" if a["id"] == CHIEF else a["id"])
        a["dress"] = a["id"] == CHIEF or (a["id"][3:] in mine if a["id"].startswith("ai:") else C.is_admin(me) and not a["id"].startswith("staff:"))
    return {"agents": out, "waits": waits}


LOBBY = 6                            # as many places as there are to sit


async def lobby(me: dict) -> dict:
    """Who sits in the waiting room downstairs: customers whose ticket waits for an answer of theirs, and chats nobody took yet.
    Only for who may open them, and only what the list of tickets shows too."""
    d, rows, n = C.db(), [], 0
    if C.can(me, "live"):
        q = {"status": "waiting"}
        n += await d.chats.count_documents(q)
        for c in await d.chats.find(q, {"_id": 0, "id": 1, "customer_name": 1, "tenant_name": 1}).sort("created_at", 1).to_list(LOBBY):
            rows.append({"id": c["id"], "kind": "chat", "name": str(c.get("customer_name") or c.get("tenant_name") or "Somebody")[:40], "text": "Wants to chat"})
    if C.can(me, "tickets"):
        q = {"status": "waiting", "sender_unverified": {"$ne": True}}
        n += await d.tickets.count_documents(q)
        for t in await d.tickets.find(q, {"_id": 0, "id": 1, "number": 1, "subject": 1, "customer_name": 1, "tenant_name": 1, "customer_email": 1}).sort("updated_at", -1).to_list(LOBBY):
            rows.append({"id": t["id"], "kind": "ticket", "name": str(t.get("customer_name") or t.get("tenant_name") or t.get("customer_email") or "A customer")[:40],
                         "text": f"#{t.get('number')} {t.get('subject') or ''}".strip()[:80]})
    return {"waiting": rows[:LOBBY], "count": n}


@router.get("/office")
async def office(request: Request):
    staff = await C.require_page(request, "agent", "flows")
    seen = await people(staff)
    seen["lobby"] = await lobby(staff)
    return {"now": int(C.now().timestamp() * 1000), "events": len(seen["agents"]), **seen}


@router.post("/office/seated/{run_id}")
async def seated(run_id: str, request: Request):
    """The office shows that the agent sits at its desk and has signed in: the work you gave it can start."""
    import agent as A
    staff = await C.require_page(request, "agent")
    return {"ok": await A.seated(run_id, staff["id"])}


# ── how everybody looks ───────────────────────────────────────────────────
CHARACTERS = frozenset(json.loads((SITE / "people" / "parts.json").read_text("utf-8")))
COLOUR = Field(None, pattern=r"^[0-9a-f]{6}$")


class Look(BaseModel):
    """A body (with its clothes), a head, and the colours that were chosen. The office page draws it, see office_site/js/look.js."""
    model_config = ConfigDict(extra="forbid")
    body: str = Field(max_length=40)
    head: Optional[str] = Field(None, max_length=40)
    skin: Optional[str] = COLOUR
    hair: Optional[str] = COLOUR
    top: Optional[str] = COLOUR
    low: Optional[str] = COLOUR
    shoe: Optional[str] = COLOUR
    beard: int = Field(0, ge=0, le=5)
    glasses: int = Field(0, ge=0, le=4)
    face: Optional[str] = Field(None, max_length=12000, pattern=r"^data:image/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$")       # the small picture


class LookIn(BaseModel):
    who: str = Field(max_length=60, pattern=r"^(agent|(ai|task|flow):[\w-]{1,40})$")
    look: Optional[Look] = None          # nothing: whoever is free, as before


@router.put("/office/look")
async def set_look(body: LookIn, request: Request):
    staff = await C.require_page(request, "agent", "flows")
    import ai as AI
    d, who = C.db(), body.who
    if who == CHIEF:
        who = f"staff:{staff['id']}"
    else:
        kind, key = who.split(":", 1)
        x = await d[{"ai": "agents", "task": "tasks", "flow": "flows"}[kind]].find_one({"id": key}, {"_id": 0})
        if not x:
            raise HTTPException(404, "That one isn't in the office any more")
        if not (AI._may_change(staff, x) if kind == "ai" else C.is_admin(staff)):
            raise HTTPException(403, "Only who made this agent, or an admin, can change how it looks")
    if not body.look:
        await d.office_looks.delete_one({"_id": who})
        return {"ok": True}
    look = body.look.model_dump(exclude_none=True)
    sex = lambda k: "Female" in k       # noqa: E731
    if look["body"] not in CHARACTERS or look.get("head", look["body"]) not in CHARACTERS or sex(look.get("head", look["body"])) != sex(look["body"]):
        raise HTTPException(400, "That character doesn't exist")
    await d.office_looks.update_one({"_id": who}, {"$set": {"look": look, "by": staff["id"], "at": C.iso()}}, upsert=True)
    return {"ok": True}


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

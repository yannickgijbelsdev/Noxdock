"""The AIs behind the agents, the agents themselves, and the work you give them (from the 3D office).

* An AI (Claude, ChatGPT) is connected once for everyone by the Manager with an API key; it is stored encrypted and never shown again.
* Microsoft 365 Copilot works differently, per person: see copilot.py.
* An agent is a name, an AI with a model, standing instructions and the connectors it may use. CHIEF is the Noxdock agent itself:
  its AI and model are in the agent settings, and everyone sees it under their own first name.
* Work is a task with an agent: done once, pinned (start it whenever you like), or daily/weekly. It runs in agent.py, with the same
  tool policies, approvals and limits whatever the AI is.
"""
import json
import re
from typing import List, Optional

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import copilot as P
import core as C
import own_tools as OT
import rights as R
import tips as T
import usage as U

router = APIRouter(prefix="/api/ai", tags=["ai"])
CHIEF = "agent"
MAX_AGENTS = 12
# models: the first one is what a new agent gets (claude: the model in the agent settings)
AIS = {
    "claude": {"name": "Claude", "maker": "Anthropic", "key": "api_key", "env": "ANTHROPIC_API_KEY", "hint": "sk-ant-…", "url": "https://platform.claude.com/settings/keys",
               "check": "https://api.anthropic.com/v1/models", "model": re.compile(r"^claude-[a-z0-9.\-]+$"),
               "models": [("claude-sonnet-5-6", "Sonnet 5.6"), ("claude-opus-5-6", "Opus 5.6"), ("claude-fable-5-2", "Fable 5.2"), ("claude-haiku-5-5", "Haiku 5.5")]},
    "openai": {"name": "ChatGPT", "maker": "OpenAI", "key": "openai_key", "env": "OPENAI_API_KEY", "hint": "sk-…", "url": "https://platform.openai.com/api-keys",
               "check": "https://api.openai.com/v1/models", "model": re.compile(r"^(gpt|o\d)[a-z0-9.\-]*$"),
               "models": [("gpt-6.2-sol", "GPT-6.2 Sol"), ("gpt-6.3-astra", "GPT-6.3 Astra"), ("gpt-6.1-terra", "GPT-6.1 Terra"), ("gpt-6-luna", "GPT-6 Luna")]},
    "copilot": {"name": "Copilot", "maker": "Microsoft", "model": re.compile(r"^m365$"), "models": [("m365", "Microsoft 365 Copilot")]},
}
KEYED = ("claude", "openai")          # with one API key for everyone
OPENAI_URL = C.env("OPENAI_API_URL", "https://api.openai.com/v1/responses")


def key_of(s: dict, ai: str) -> str:
    a = AIS[ai]
    if ai not in KEYED:
        return ""
    return C.decrypt(s[a["key"]]) if s.get(a["key"]) else C.env(a["env"])


# ── one question to an AI ─────────────────────────────────────────────────
def to_openai(messages: list) -> list:
    """Our runs are kept in Claude's shape. What ChatGPT said itself goes back exactly as it came (its reasoning belongs with its calls)."""
    out = []
    for m in messages:
        if m.get("raw"):
            out += m["raw"]
            continue
        if isinstance(m["content"], str):
            out.append({"role": m["role"], "content": m["content"]})
            continue
        for b in m["content"]:
            if b["type"] == "text":
                out.append({"role": m["role"], "content": b["text"]})
            elif b["type"] == "tool_use":
                out.append({"type": "function_call", "call_id": b["id"], "name": b["name"], "arguments": json.dumps(b.get("input") or {})})
            elif b["type"] == "tool_result":
                out.append({"type": "function_call_output", "call_id": b["tool_use_id"], "output": ("Error: " if b.get("is_error") else "") + str(b.get("content") or "")})
    return out


async def openai(s: dict, system: str, tools: list, messages: list) -> dict:
    body = {"model": s["model"], "instructions": system, "input": to_openai(messages), "max_output_tokens": 16000,
            "store": False, "include": ["reasoning.encrypted_content"]}        # nothing of it stays at OpenAI as a conversation
    if tools:
        body["tools"] = [{"type": "function", "name": t["name"], "description": t["description"], "parameters": t["input_schema"], "strict": False} for t in tools]
    async with httpx.AsyncClient(timeout=180) as c:
        r = await c.post(OPENAI_URL, json=body, headers={"authorization": f"Bearer {key_of(s, 'openai')}"})
    if r.status_code >= 400:
        raise RuntimeError(f"OpenAI API {r.status_code}: {_why(r)}")
    d = r.json()
    usd = await U.count("openai", s["model"], d.get("usage"))      # also when its answer turns out to be no use
    content = []
    for it in d.get("output") or []:
        if it.get("type") == "message":
            text = "\n".join(p.get("text") or p.get("refusal") or "" for p in it.get("content") or []).strip()
            if text:
                content.append({"type": "text", "text": text})
        elif it.get("type") == "function_call":
            try:
                args = json.loads(it.get("arguments") or "{}")
            except ValueError:
                raise RuntimeError("ChatGPT sent a tool call that can't be read") from None
            content.append({"type": "tool_use", "id": it["call_id"], "name": it["name"], "input": args if isinstance(args, dict) else {}})
    if d.get("status") == "incomplete":       # cut off: half an answer must not count as finished work
        raise RuntimeError("ChatGPT's answer was cut off (" + str((d.get("incomplete_details") or {}).get("reason") or "too long") + ")")
    if not content:
        raise RuntimeError("ChatGPT gave no answer")
    return {"content": content, "usage": d.get("usage") or {}, "raw": d["output"], "usd": usd}


def _why(r: httpx.Response) -> str:
    try:
        return str((r.json().get("error") or {}).get("message") or "")[:200]
    except (ValueError, AttributeError):
        return ""


async def ask(s: dict, system: str, tools: list, messages: list) -> dict:
    if s.get("ai") == "copilot":          # one question, one answer: no tools, and its answer never leads to another step
        before = "\n\n".join(f"{'Me' if m['role'] == 'user' else 'You'}: {m['content']}" for m in messages[:-1])
        return await P.ask(s["staff_id"], system, (f"What we said before:\n{before}\n\nNow: " if before else "") + messages[-1]["content"])
    if s.get("ai") == "openai":
        return await openai(s, system, tools, messages)
    from agent import claude
    return await claude(s, system, tools, [{"role": m["role"], "content": m["content"]} for m in messages])


# ── agents ────────────────────────────────────────────────────────────────
async def get_agent(aid: Optional[str], s: Optional[dict] = None) -> dict:
    """An agent with everything a run needs. No id, or CHIEF: the Noxdock agent."""
    if aid and aid != CHIEF:
        a = await C.db().agents.find_one({"id": aid}, {"_id": 0})
        if not a:
            raise HTTPException(404, "This agent no longer exists")
        return a
    from agent import agent_settings
    s = s or await agent_settings()
    return {"id": CHIEF, "name": "Noxdock agent", "ai": s["ai"], "model": s["model"], "instructions": "", "connector_ids": []}


async def missing(s: dict, ai: str, staff_id: Optional[str]) -> str:
    """What is needed before this AI can work for this person. Empty: nothing."""
    if ai == "copilot":
        me = await P.state(staff_id or "")
        return "" if me["account"] else "Sign in to Microsoft first, to use Copilot" if me["ready"] else "Copilot isn't set up yet"
    return "" if key_of(s, ai) else f"{AIS[ai]['name']} isn't connected yet: it needs an API key"


async def owner_only(task: dict, staff_id: str):
    """Work for Copilot runs with the Microsoft account of who gave it: nobody else starts it, or changes what it asks."""
    aid = (task.get("agent") or {}).get("agent_id")
    if aid and aid != CHIEF and task.get("created_by_id") != staff_id:
        a = await C.db().agents.find_one({"id": aid}, {"_id": 0, "ai": 1})
        if a and a["ai"] == "copilot":
            raise HTTPException(403, f"This is for Copilot with the account of {task.get('created_by')}. Only they can do this")


def hidden(x: dict, staff_id: str) -> bool:
    """Private work (a task or a run): only for who gave it, also not for an admin. Colleagues see the rest."""
    return bool((x.get("agent") or {}).get("hidden") if "status" in x and "agent" in x else x.get("hidden")) and (x.get("created_by_id") or x.get("staff_id")) != staff_id


def first_name(staff: dict) -> str:
    return (staff.get("name") or "").split(" ")[0] or "Noxdock agent"


def _may_change(staff: dict, a: dict) -> bool:
    return a.get("created_by_id") == staff["id"] or staff.get("role") in ("owner", "admin") or C.is_manager(staff)


PINNED = {"agent.agent_id": {"$exists": True}, "agent.enabled": True, "agent.schedule": {"$in": ["pinned", "daily", "weekly"]}}


@router.get("")
async def overview(request: Request):
    from agent import agent_settings
    staff = await C.require_page(request, "agent")
    import programs
    s, d, r = await agent_settings(), C.db(), R.of(staff)
    links = [{**c, "tools": [{**t, "policy": R.policy(r, c["id"], t["name"], t.get("policy"))} for t in c.get("tools") or [] if c.get("program") != "noxdock" or OT.may(staff, t["name"])]} for c in await T.connectors()
             if R.has(r, "programs", c["id"]) and (not c.get("program") or programs.account(staff, c["program"]))]
    chief = {**await get_agent(CHIEF, s), "name": first_name(staff), "chief": True, "can_change": C.is_manager(staff)}
    own = [{**a, "can_change": r["make"] and _may_change(staff, a)} for a in await d.agents.find({}, {"_id": 0}).sort("created_at", 1).to_list(MAX_AGENTS)]
    pins = await d.tasks.find(PINNED, {"_id": 0, "id": 1, "title": 1, "notes": 1, "status": 1, "agent": 1, "agent_last": 1, "created_by": 1, "created_by_id": 1}).sort("created_at", 1).to_list(200)
    busy = {r["task_id"]: r["id"] for r in await d.agent_runs.find({"status": {"$in": ["queued", "running", "waiting_approval"]}}, {"_id": 0, "id": 1, "task_id": 1}).to_list(200)}
    ms = await P.state(staff["id"])
    return {"on": s["enabled"], "manager": C.is_manager(staff), "rights": r, "programs": await programs.state(staff), "use": await U.short(),
            "agents": [{**a, "can": T.for_agent(a, links), "allowed": r["use"] and R.has(r, "ais", a["ai"])} for a in (chief, *own)],
            "ais": [{"id": k, "allowed": R.has(r, "ais", k), "name": a["name"], "maker": a["maker"], "hint": a.get("hint"), "url": a.get("url"), "billing": U.BILLING.get(k), "plans": U.PLANS.get(k), "personal": k not in KEYED,
                     "connected": bool(key_of(s, k)) if k in KEYED else bool(ms["account"]), **({"ready": ms["ready"], "account": ms["account"]} if k not in KEYED else {}),
                     "models": [{"id": m, "name": n} for m, n in a["models"]]} for k, a in AIS.items()],
            "connectors": [{"id": c["id"], "name": c["name"]} for c in links],
            "pinned": [{**t, "mine": t.get("created_by_id") == staff["id"], "run_id": busy.get(t["id"]), "can_change": _may_change(staff, t)} for t in pins if not hidden(t, staff["id"])]}


class KeyIn(BaseModel):
    key: str = Field(min_length=10, max_length=300)


@router.put("/{ai}/key")
async def connect(ai: str, body: KeyIn, request: Request):
    """Connects an AI. The key is tried out first, so a wrong one is clear right away and not at the first task."""
    boss = await C.require_manager(request)
    if ai not in KEYED:
        raise HTTPException(404, "Unknown AI")
    a, key = AIS[ai], body.key.strip()
    head = {"x-api-key": key, "anthropic-version": "2023-06-01"} if ai == "claude" else {"authorization": f"Bearer {key}"}
    try:
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.get(a["check"], headers=head)
    except (httpx.HTTPError, UnicodeError, ValueError):
        raise HTTPException(502, f"{a['maker']} can't be reached now. Nothing was saved") from None
    if r.status_code == 401:
        raise HTTPException(400, f"{a['maker']} doesn't accept this key")
    if r.status_code >= 500:
        raise HTTPException(502, f"{a['maker']} has a problem now ({r.status_code}). Nothing was saved")
    # 403: a key that may not list models can still be allowed to answer
    await C.db().settings.update_one({"_id": "agent"}, {"$set": {a["key"]: C.encrypt(key), "updated_at": C.iso()}}, upsert=True)
    await C.audit(boss, "ai.connected", a["name"])
    return {"ok": True}


@router.delete("/{ai}/key")
async def disconnect(ai: str, request: Request):
    boss = await C.require_manager(request)
    if ai not in KEYED:
        raise HTTPException(404, "Unknown AI")
    await C.db().settings.update_one({"_id": "agent"}, {"$unset": {AIS[ai]["key"]: ""}})
    await C.audit(boss, "ai.disconnected", AIS[ai]["name"])
    return {"ok": True}


class AgentIn(BaseModel):
    name: str = Field(min_length=2, max_length=30)
    ai: str
    model: str = Field(max_length=60)
    instructions: str = Field("", max_length=4000)
    connector_ids: List[str] = Field(default_factory=list, max_length=20)


async def _connectors(ids: List[str]):
    known = {c["id"] for c in await C.db().connectors.find({}, {"_id": 0, "id": 1}).to_list(50)}
    if any(i not in known for i in ids):
        raise HTTPException(400, "Unknown connector")


async def _checked(body: AgentIn, staff: dict) -> dict:
    R.check(staff, ai=body.ai, make=True)
    if any(not R.has(R.of(staff), "programs", i) for i in body.connector_ids):
        raise HTTPException(403, "You may not use this program with agents. The Manager can change that")
    if body.ai not in AIS or not AIS[body.ai]["model"].match(body.model):
        raise HTTPException(400, "Unknown AI or model")
    await _connectors(body.connector_ids)
    return {**body.model_dump(), "name": body.name.strip(), "instructions": body.instructions.strip()}


@router.post("/agents")
async def add_agent(body: AgentIn, request: Request):
    staff = await C.require_page(request, "agent")
    new = await _checked(body, staff)
    if await C.db().agents.count_documents({}) >= MAX_AGENTS:
        raise HTTPException(409, f"The office has room for {MAX_AGENTS} agents of your own")
    a = {"id": C.new_id(), **new, "created_by_id": staff["id"], "created_by": staff["name"], "created_at": C.iso()}
    await C.db().agents.insert_one(dict(a))
    await C.audit(staff, "ai.agent_added", a["name"], ai=a["ai"], model=a["model"])
    return a


@router.put("/agents/{aid}")
async def change_agent(aid: str, body: AgentIn, request: Request):
    staff = await C.require_page(request, "agent")
    new = await _checked(body, staff)
    if aid == CHIEF:          # its name is yours; its AI and model are settings of the whole team
        await C.require_manager(request)
        if new["ai"] not in KEYED:
            raise HTTPException(400, "Copilot is personal. Make an agent of your own for it")
        await C.db().settings.update_one({"_id": "agent"}, {"$set": {"ai": new["ai"], "model": new["model"], "updated_at": C.iso()}}, upsert=True)
    else:
        a = await get_agent(aid)
        if not _may_change(staff, a):
            raise HTTPException(403, "Only who made this agent, or an admin, can change it")
        await C.db().agents.update_one({"id": aid}, {"$set": {**new, "updated_at": C.iso()}})
    await C.audit(staff, "ai.agent_changed", new["name"], ai=new["ai"], model=new["model"])
    return {"ok": True}


@router.delete("/agents/{aid}")
async def remove_agent(aid: str, request: Request):
    from agent import ACTIVE
    staff = await C.require_page(request, "agent")
    if aid == CHIEF:
        raise HTTPException(400, "The Noxdock agent stays")
    a = await get_agent(aid)
    R.check(staff, make=True)
    if not _may_change(staff, a):
        raise HTTPException(403, "Only who made this agent, or an admin, can remove it")
    if await C.db().agent_runs.find_one({"agent_id": aid, "status": {"$in": list(ACTIVE)}}):
        raise HTTPException(409, "This agent is still working. Stop its work first")
    await C.db().agents.delete_one({"id": aid})
    await C.db().office_looks.delete_one({"_id": f"ai:{aid}"})
    await C.db().tasks.update_many({"agent.agent_id": aid}, {"$set": {"agent.enabled": False, "agent.next_run_at": None}})
    await C.audit(staff, "ai.agent_removed", a["name"])
    return {"ok": True}


# ── work ──────────────────────────────────────────────────────────────────
class WorkIn(BaseModel):
    agent_id: str = Field(CHIEF, max_length=40)
    prompt: str = Field(min_length=2, max_length=5000)
    when: str = "once"            # once · pinned · daily · weekly
    start: bool = True            # pinned: also do it now
    time: Optional[str] = Field(None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    weekday: Optional[int] = Field(None, ge=0, le=6)
    private: bool = False         # colleagues see the prompt and the answer, unless you say it's private
    seat: bool = False            # given in the office: the agent sits down at its desk before it starts
    customer_id: Optional[str] = Field(None, max_length=40)   # for a customer: it waits for a quote or an invoice (office_bill.py)
    reply_to: Optional[str] = Field(None, max_length=40)      # a run of yours: the same agent goes on with that conversation


@router.post("/work")
async def give_work(body: WorkIn, request: Request):
    import agent as A
    staff = await C.require_page(request, "agent")
    if body.when not in ("once", "pinned", "daily", "weekly"):
        raise HTTPException(400, "Unknown moment")
    if body.when in ("daily", "weekly") and not body.time:
        raise HTTPException(400, "Choose a time")
    prompt = body.prompt.strip()
    if len(prompt) < 2:
        raise HTTPException(400, "Write what has to be done")
    old = None
    if body.reply_to:
        old = await C.db().agent_runs.find_one({"id": body.reply_to, "staff_id": staff["id"]}, {"_id": 0, "id": 1, "agent_id": 1, "status": 1, "hidden": 1, "customer_id": 1, "customer_name": 1, "bill_id": 1})
        if not old or old["status"] in A.ACTIVE:
            raise HTTPException(409, "You can answer when the agent is ready")
        body.agent_id, body.private = old.get("agent_id") or CHIEF, body.private or bool(old.get("hidden"))      # private stays private
    who = await get_agent(body.agent_id)
    R.check(staff, ai=who["ai"], plan=body.when != "once")
    import office_bill
    who_for = await office_bill.customer(staff, body.customer_id) if body.customer_id and not old else None
    if who_for and body.when != "once":
        raise HTTPException(400, "Work for a customer gets its own price each time. Choose Once")
    now = body.when == "once" or (body.when == "pinned" and body.start)
    if now:
        await A.ready(who, staff["id"])            # before the task exists: nothing is left behind when it can't start
    first = prompt.split("\n")[0].strip()
    ag = {"enabled": True, "agent_id": who["id"], "connector_ids": [], "schedule": "none" if body.when == "once" else body.when, "time": body.time,
          "weekday": body.weekday, "set_by": staff["name"], "as_id": staff["id"], "set_at": C.iso(), "hidden": body.private, **({"reply_to": old["id"], **{k: old[k] for k in ("customer_id", "customer_name", "bill_id") if old.get(k)}} if old else {}),
          **({"customer_id": who_for["id"], "customer_name": who_for["name"]} if who_for else {})}
    ag["next_run_at"] = A.next_run(ag, None)
    task = {"id": C.new_id(), "title": first if len(first) <= 80 else first[:79] + "…", "notes": prompt if prompt != first or len(first) > 80 else "", "status": "todo",
            "assignee_id": staff["id"], "assignee_name": staff["name"], "category_id": None, "category_name": None, "category_color": None, "due_at": None,
            "ticket_id": None, "ticket_number": None, "ticket_subject": None, "created_by_id": staff["id"], "created_by": staff["name"],
            "created_at": C.iso(), "updated_at": C.iso(), "agent": ag}
    bill = None
    if who_for:
        bill = await office_bill.make(staff, agent=who, title=task["title"], prompt=prompt, c=who_for, task_id=task["id"])
        ag["bill_id"] = bill["id"]
    await C.db().tasks.insert_one(dict(task))
    await C.audit(staff, "ai.work", "Private work" if body.private else task["title"], agent=who["name"], when=body.when)
    run = await A.start_run(task["id"], staff["name"], staff, seat=body.seat) if now and not bill else None
    if old:
        await C.db().agent_runs.update_one({"id": old["id"]}, {"$set": {"seen": True}})      # it's in the conversation of the new one
    return {"task_id": task["id"], "run_id": run["id"] if run else None, "bill_id": bill and bill["id"]}


@router.delete("/work/{task_id}")
async def unpin(task_id: str, request: Request):
    staff = await C.require_page(request, "agent")
    t = await C.db().tasks.find_one({"id": task_id, "agent.agent_id": {"$exists": True}}, {"_id": 0})
    if not t or hidden(t, staff["id"]):
        raise HTTPException(404, "Not found")
    if not _may_change(staff, t):
        raise HTTPException(403, "Only who pinned this, or an admin, can remove it")
    await C.db().tasks.update_one({"id": task_id}, {"$set": {"agent.enabled": False, "agent.next_run_at": None, "status": "cancelled", "done_at": C.iso(), "updated_at": C.iso()}})
    await C.audit(staff, "ai.unpinned", "Private work" if t["agent"].get("hidden") else t["title"])
    return {"ok": True}


class PrivateIn(BaseModel):
    private: bool


@router.put("/work/{task_id}/private")
async def set_private(task_id: str, body: PrivateIn, request: Request):
    """Changes who sees work you gave before: the prompt, and every time it was done."""
    staff = await C.require_page(request, "agent")
    t = await C.db().tasks.find_one({"id": task_id, "agent.agent_id": {"$exists": True}, "created_by_id": staff["id"]}, {"_id": 0, "id": 1})
    if not t:
        raise HTTPException(404, "Not found")
    await C.db().tasks.update_one({"id": task_id}, {"$set": {"agent.hidden": body.private}})
    await C.db().agent_runs.update_many({"task_id": task_id}, {"$set": {"hidden": body.private}})
    return {"ok": True}

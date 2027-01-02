"""Flows by prompt: the agent makes, changes and starts the flows of flows.py for the colleague it works for.

The agent describes a flow as a row of steps; here that becomes the same blocks and wires as on the canvas, so it opens and changes under
Flows like any other. plan() says what will happen in plain words, worked out from what is really saved and not from what the AI says about
it: a person reads that before giving the OK. The rules are those of the canvas: admins only, and every tool keeps its Off, Ask or Auto."""
import re
from typing import Optional

import core as C
import mcp_client as M
import rights as R

DAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
NOW = ("date", "time", "weekday", "yesterday", "week_ago", "month_start", "last_month_start", "last_month_end")
OWN = ("make_flow", "change_flow", "start_flow")          # a flow doesn't make or start flows


def _s(text: str, **kw) -> dict:
    return {"type": "string", "description": text, **kw}


WHEN = {"type": "object", "additionalProperties": False, "required": ["event"], "description": "What starts the flow. Times are Belgian time", "properties": {
    "event": _s("schedule: at set times; manual: only when somebody starts it; the others: when that happens in Noxdock",
                enum=["schedule", "manual", "ticket_created", "customer_created", "invoice_late", "invoice_paid", "quote_signed", "quote_replied", "quote_cancelled", "customer_replied", "order_delivered"]),
    "every": _s("Only for schedule. week: on the chosen days; month: on one day of the month; minutes: every so many minutes", enum=["day", "week", "month", "minutes"]),
    "time": _s("HH:MM, for day, week and month", pattern=r"^\d{2}:\d{2}$"),
    "days": {"type": "array", "items": {"type": "string", "enum": list(DAYS)}, "description": "For week: one or more days. Working days are monday to friday"},
    "day_of_month": {"type": "integer", "minimum": 1, "maximum": 31, "description": "For month. 31 is always the last day"},
    "minutes": {"type": "integer", "minimum": 5, "maximum": 1440}}}
STEPS = {"type": "array", "minItems": 1, "maxItems": 15, "description": (
    "What happens, one after the other. Later steps use what earlier ones gave, with {{steps.NAME.text}}. Also {{now.date}}, and in the same way " + ", ".join(NOW[1:])
    + " (days are YYYY-MM-DD). Nobody is watching when it runs, so end with a task or a message with the result"),
    "items": {"type": "object", "additionalProperties": False, "required": ["do", "name"], "properties": {
        "do": _s("tool: use one of your tools, with these exact args; ai: let an AI without tools write, sum up or decide, from a prompt with the results of earlier steps in it; "
                 "task: a task in Noxdock, it stays until it is done; message: pops up for who has Noxdock open at that moment; note: internal note on the ticket that started the flow; "
                 "only_if: go on only when this is true; wait: a number of minutes", enum=["tool", "ai", "task", "message", "note", "only_if", "wait"]),
        "name": _s("Short name, letters and figures, different for every step", pattern="^[A-Za-z0-9_-]{2,30}$"),
        "tool": _s("For tool: the name of the tool as you know it"), "args": {"type": "object", "description": "For tool: its input"},
        "prompt": _s("For ai: the whole question, with {{steps.NAME.text}} where the data goes"),
        "title": _s("For task"), "text": _s("For task (its notes), message and note"),
        "for": _s("For task and message: the name of a colleague. Leave it out for the one you work for; 'everyone' works for a message"),
        "left": _s("For only_if, such as {{steps.NAME.text}} or {{steps.NAME.data.found}}"), "op": _s("For only_if", enum=["equals", "not_equals", "contains", "greater", "less", "empty", "not_empty"]),
        "right": _s("For only_if"), "minutes": {"type": "integer", "minimum": 1, "maximum": 1440}}}}
TOOLS = [
    ("find_flows", ("flows",), "The flows (automations) in Noxdock: what starts them, what they do, whether they are on, and how the last time went.", {"text": _s("Part of the name")}),
    ("make_flow", ("flows",), "Make a flow: something that happens by itself at set times or when something happens in Noxdock. Use this when somebody wants something done every day, week or month, or each time that …. "
                              "Your colleague sees what it will do and says yes before it is on, so don't ask that yourself.", {"name!": _s("Short name that says what it does"), "when!": WHEN, "steps!": STEPS}),
    ("change_flow", ("flows",), "Change a flow: switch it on or off, other times, another name, or other steps (those replace all its steps).",
     {"name!": _s("The whole name, from find_flows"), "on": {"type": "boolean"}, "when": WHEN, "steps": STEPS, "new_name": _s("Another name")}),
    ("start_flow", ("flows",), "Start a flow now, once.", {"name!": _s("The whole name, from find_flows")}),
]


def may(staff: dict, tool: str) -> bool:
    """Who may make flows on the canvas may have them made; planning is a right of its own."""
    return tool in ("find_flows", "start_flow") or (C.is_admin(staff) and R.of(staff)["plan"])


# ── from steps to blocks ──────────────────────────────────────────────────
def _trigger(w: dict) -> dict:
    import flows as F
    event = (w or {}).get("event")
    if event not in F.TRIGGERS:
        raise M.MCPError("Say what starts the flow: when.event")
    if event != "schedule":
        return {"event": event}
    every, time = w.get("every"), w.get("time") or ""
    if every == "minutes":
        if not isinstance(w.get("minutes"), int) or not 5 <= w["minutes"] <= 1440:
            raise M.MCPError("when.minutes: 5 to 1440")
        return {"event": event, "every": "minutes", "minutes": w["minutes"]}
    if every not in ("day", "week", "month"):
        raise M.MCPError("when.every: day, week, month or minutes")
    if not re.match(r"^([01]\d|2[0-3]):[0-5]\d$", time):
        raise M.MCPError("when.time looks like 08:00. Without a time, ask your colleague")
    if every == "day":
        return {"event": event, "every": "daily", "time": time}
    if every == "week":
        days = sorted({DAYS.index(d) for d in w.get("days") or [] if d in DAYS})
        if not days:
            raise M.MCPError("when.days: on which days?")
        return {"event": event, "every": "weekly", "time": time, "weekday": days[0], "weekdays": days}
    if not isinstance(w.get("day_of_month"), int) or not 1 <= w["day_of_month"] <= 31:
        raise M.MCPError("when.day_of_month: 1 to 31")
    return {"event": event, "every": "monthly", "time": time, "day": w["day_of_month"]}


async def _person(me: dict, name: Optional[str]) -> dict:
    if not name or name.strip().lower() in ("me", me["name"].lower()):
        return me
    rows = await C.db().staff.find({"name": {"$regex": re.escape(name.strip()), "$options": "i"}, "disabled": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1}).to_list(5)
    if len(rows) != 1:
        raise M.MCPError(f"{'Several colleagues are' if rows else 'No colleague is'} called {name}" + (f": {', '.join(r['name'] for r in rows)}" if rows else ""))
    return rows[0]


def _need(step: dict, *keys):
    for k in keys:
        if not str(step.get(k) or "").strip():
            raise M.MCPError(f"Step {step.get('name')}: {k} is missing")


def _refs(value, known: set, event: str, where: str):
    """A {{…}} that points at nothing would only show up at eight in the morning, when nobody looks."""
    if isinstance(value, dict):
        value = list(value.values())
    if isinstance(value, list):
        return [_refs(v, known, event, where) for v in value]
    for ref in re.findall(r"\{\{(.*?)\}\}", value, re.S) if isinstance(value, str) else []:
        p = ref.strip().split(".")
        ok = (p[0] == "steps" and len(p) > 2 and p[1].lower() in known) or (p[0] == "now" and len(p) == 2 and p[1] in NOW) or (p[0] == "trigger" and len(p) > 1 and event not in ("schedule", "manual"))
        if not ok or not re.fullmatch(r"\s*[\w.\-]+\s*", ref):
            raise M.MCPError(f"Step {where}: {{{{{ref}}}}} doesn't exist. Use {{{{steps.NAME.text}}}} of an earlier step, or {{{{now.date}}}}")


async def _blocks(me: dict, trigger: dict, steps: list, flow: str) -> tuple:
    """(nodes, edges, the steps in plain words)"""
    import agent as A
    _, tools, _ = await A._toolset({}, {}, me)
    nodes, edges, said = [{"id": "trigger", "type": "trigger", "position": {"x": 60, "y": 160}, "data": trigger}], [], []
    last, known, fails = ("trigger", "out"), set(), []
    if not isinstance(steps, list) or not 1 <= len(steps) <= 15 or not all(isinstance(x, dict) for x in steps):
        raise M.MCPError("steps: 1 to 15 steps")
    for i, x in enumerate(steps):
        do, name = x.get("do"), str(x.get("name") or "")
        if not re.fullmatch(r"[A-Za-z0-9_-]{2,30}", name) or name.lower() in known or name.lower() in ("trigger", "failed"):
            raise M.MCPError(f"Step {i + 1}: give it a short name of its own")
        _refs({k: v for k, v in x.items() if k not in ("do", "name")}, known, trigger["event"], name)
        handle, data = "out", {"label": name}
        if do == "tool":
            t = tools.get(x.get("tool") or "")
            if not t or t["tool"] in OWN:
                raise M.MCPError(f"Step {name}: you have no tool {x.get('tool')} for this")
            args = x.get("args") or {}
            con = await C.db().connectors.find_one({"id": t["connector_id"]}, {"_id": 0, "tools": 1})
            schema = next(y["input_schema"] for y in con["tools"] if y["name"] == t["tool"]) or {}
            props = schema.get("properties") or {}
            wrong = [k for k in args if props and k not in props] + [k for k in schema.get("required") or [] if k not in args]
            if wrong:
                raise M.MCPError(f"Step {name}: {t['tool']} takes {', '.join(props) or 'nothing'}; needed: {', '.join(schema.get('required') or []) or 'nothing'}")
            kind = "mcp_tool"
            data.update(connector_id=t["connector_id"], connector_name=t["connector"], tool=t["tool"], args=args)
            said.append(f"{t['connector']}: {t['tool'].replace('_', ' ')}" + (f" ({', '.join(f'{k}: {v}' for k, v in args.items())[:160]})" if args else "")
                        + (". Waits for the OK of an admin every time" if t["policy"] == "ask" else ""))
            fails.append(name)
        elif do == "ai":
            _need(x, "prompt")
            kind = "ai"
            data["prompt"] = x["prompt"][:8000]
            said.append(f"The AI gets this question: {x['prompt'][:400]}")
            fails.append(name)
        elif do in ("task", "message"):
            _need(x, "title" if do == "task" else "text")
            all_ = do == "message" and str(x.get("for") or "").strip().lower() in ("everyone", "iedereen", "all")
            p = None if all_ else await _person(me, x.get("for"))
            whom = "everyone" if all_ else "you" if p["id"] == me["id"] else p["name"]
            if do == "task":
                kind = "task"
                data.update(title=x["title"][:200], notes=(x.get("text") or "")[:5000], assignee_id=p["id"])
                said.append(f"A task for {whom}: {x['title'][:160]}")
            else:
                kind = "notify"
                data.update(text=x["text"][:1000], staff_id=p["id"] if p else None)
                said.append(f"A message in Noxdock to {whom}: {x['text'][:200]}")
        elif do == "note":
            _need(x, "text")
            if not trigger["event"].startswith("ticket"):
                raise M.MCPError(f"Step {name}: a note needs a flow that starts with a ticket. Use a task")
            kind = "note"
            data["text"] = x["text"][:8000]
            said.append(f"An internal note on the ticket: {x['text'][:200]}")
        elif do == "only_if":
            from flows import OPS
            _need(x, "left", "op")
            if x["op"] not in OPS or (x["op"] not in ("empty", "not_empty") and x.get("right") in (None, "")):
                raise M.MCPError(f"Step {name}: compare left with right")
            kind, handle = "condition", "yes"
            data.update(left=x["left"], op=x["op"], right=str(x.get("right") or ""))
            said.append(f"Goes on only if {x['left']} {x['op'].replace('_', ' ')} {data['right']}".strip())
        elif do == "wait":
            if not isinstance(x.get("minutes"), int) or not 1 <= x["minutes"] <= 1440:
                raise M.MCPError(f"Step {name}: minutes, 1 to 1440")
            kind = "wait"
            data["minutes"] = x["minutes"]
            said.append(f"Waits {x['minutes']} minutes")
        else:
            raise M.MCPError(f"Step {name}: do is tool, ai, task, message, note, only_if or wait")
        nid = f"s{i + 1}"
        nodes.append({"id": nid, "type": kind, "position": {"x": 60 + 290 * (i + 1), "y": 160}, "data": data})
        edges.append({"id": f"e{i + 1}", "source": last[0], "sourceHandle": last[1], "target": nid})
        last = (nid, handle)
        known.add(name.lower())
    if fails:            # nobody is watching, so a step that goes wrong must be heard of
        nodes.append({"id": "failed", "type": "task", "position": {"x": 350, "y": 400}, "data": {
            "label": "failed", "title": f"Flow {flow} stopped at a step that didn't work", "notes": "Open Flows, then the history of this flow, to see what went wrong.", "assignee_id": me["id"]}})
        edges += [{"id": f"x{n['id']}", "source": n["id"], "sourceHandle": "error", "target": "failed"} for n in nodes if n["type"] in ("mcp_tool", "ai")]
        said.append("If a step doesn't work, you get a task about it")
    return nodes, edges, said


async def _named(name) -> dict:
    f = await C.db().flows.find_one({"name": {"$regex": f"^{re.escape(str(name or '').strip())}$", "$options": "i"}, "archived": {"$ne": True}}, {"_id": 0})
    if not f:
        raise M.MCPError("There is no flow with that name. find_flows shows them")
    return f


async def _built(me: dict, tool: str, a: dict) -> tuple:
    """(what to save, what to tell): the same for the question beforehand and for the saving itself."""
    import flows as F
    from fastapi import HTTPException
    if tool == "make_flow":
        old, name = None, str(a.get("name") or "").strip()
    else:
        old = await _named(a.get("name"))
        name = str(a.get("new_name") or old["name"]).strip()
    if not 2 <= len(name) <= 80:
        raise M.MCPError("name: 2 to 80 letters")
    if (not old or name.lower() != old["name"].lower()) and await C.db().flows.find_one({"name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}, "archived": {"$ne": True}}, {"_id": 1}):
        raise M.MCPError("There is already a flow with that name. Change that one with change_flow, or choose another name")
    trigger = _trigger(a["when"]) if a.get("when") or not old else old["trigger"]
    if old and not a.get("steps"):
        nodes, edges, said = [{**n, "data": trigger} if n["type"] == "trigger" else n for n in old["nodes"]], old["edges"], ["What it does stays the same"]
    else:
        nodes, edges, said = await _blocks(me, trigger, a.get("steps"), name)
    on = a["on"] if isinstance(a.get("on"), bool) else old["enabled"] if old else True
    try:
        v = F.validate(F.FlowIn(name=name, enabled=on, nodes=nodes, edges=edges))
    except HTTPException as e:
        raise M.MCPError(str(e.detail)) from None
    return {"name": name, "enabled": on, **v, "next_run_at": F._next_run(v["trigger"]) if on else None}, said, old


async def plan(me: dict, tool: str, a: dict) -> Optional[dict]:
    """What a person reads before saying yes. Raises when it can't work, so that the agent mends it first and nobody is asked for nothing."""
    import flows as F
    if tool == "start_flow":
        f = await _named(a.get("name"))
        return {"title": f"Start the flow {f['name']} now?", "when": "Once, now", "steps": [], "yes": "Start it"}
    if tool not in ("make_flow", "change_flow"):
        return None
    f, said, old = await _built(me, tool, a)
    return {"title": (f"Change the flow {old['name']}" + (f" to {f['name']}" if f["name"] != old["name"] else "") if old else f"Make the flow {f['name']}") + "?",
            "when": F.when_words(f["trigger"]) if f["enabled"] else "Switched off", "next": f["next_run_at"], "steps": said, "yes": "Change it" if old else "Make it and switch it on"}


async def make_flow(me: dict, a: dict, tool: str = "make_flow") -> dict:
    import flows as F
    f, _, old = await _built(me, tool, a)
    if old:
        await C.db().flows.update_one({"id": old["id"]}, {"$set": {**f, "updated_at": C.iso(), "updated_by": me["name"], "as_id": me["id"]}})
    else:
        await C.db().flows.insert_one({"id": C.new_id(), **f, "created_by": me["name"], "as_id": me["id"], "created_at": C.iso(), "updated_at": C.iso(), "last_run": None, "by_agent": True})
    await C.audit(me, "flow.saved" if old else "flow.added", f["name"], by_agent=True, enabled=f["enabled"])
    return {"ok": True, "flow": f["name"], "on": f["enabled"], "when": F.when_words(f["trigger"]), "first_time": F.local(f["next_run_at"]), "where": "Flows in Noxdock, to look at it or change it"}


async def change_flow(me: dict, a: dict) -> dict:
    return await make_flow(me, a, "change_flow")


async def start_flow(me: dict, a: dict) -> dict:
    import flows as F
    from fastapi import HTTPException
    f = await _named(a.get("name"))
    try:
        await F.start(f, {"by": me["name"], "input": {}}, by=me["name"])
    except HTTPException as e:
        raise M.MCPError(str(e.detail)) from None
    return {"ok": True, "started": f["name"]}


async def find_flows(me: dict, a: dict) -> dict:
    import flows as F
    q = {"archived": {"$ne": True}, **({"name": {"$regex": re.escape(str(a["text"])[:80]), "$options": "i"}} if a.get("text") else {})}
    rows = await C.db().flows.find(q, {"_id": 0}).sort("name", 1).to_list(100)
    return {"flows": [{"name": f["name"], "on": f["enabled"], "starts": F.when_words(f["trigger"]), "next_time": F.local(f.get("next_run_at")), "made_by": f.get("created_by"),
                       "last_time": {"at": F.local(f["last_run"].get("at")), "result": f["last_run"].get("status"), "said": f["last_run"].get("summary")} if f.get("last_run") else None,
                       "steps": [f"{n['type'].replace('mcp_tool', 'tool')}: {n['data'].get('tool') or n['data'].get('title') or n['data'].get('text') or n['data'].get('prompt') or n['data'].get('action') or ''}"[:200]
                                 for n in f["nodes"] if n["type"] != "trigger"]} for f in rows]}

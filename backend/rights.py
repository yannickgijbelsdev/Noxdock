"""What each colleague may do with the agents. Only the Manager sets it (Koodh Support staff → Agents); enforced here, not on the screen.

staff.agent_rights, every part optional:
  use       may give work to agents at all
  ais       which AIs (None: all, also ones added later)
  programs  which linked programs, by connector id (None: all, also ones added later)
  make      may make and change agents of their own
  plan      may pin work or let it run every day or week
  changes   own    what changes something waits for their own OK (or runs by itself where the Manager chose Auto)
            admin  every change waits for the OK of an admin
            look   their agents only look things up
The Manager can always do everything."""
import re
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C

router = APIRouter(prefix="/api", tags=["agent"])
ALL = {"use": True, "ais": None, "programs": None, "make": True, "plan": True, "changes": "own"}
CHANGES = ("own", "admin", "look")
# Only looks something up when the name STARTS with a reading verb. Endings like _status or _list say nothing:
# set_status and delete_list end that way too.
READ_ONLY = re.compile(r"^(get|list|search|read|find|fetch|show|describe|count|view|query)[_\-]", re.I)


def of(staff: Optional[dict]) -> dict:
    if not staff or C.is_manager(staff):        # no person behind it: a flow or an automatic task
        return dict(ALL)
    return {**ALL, **{k: v for k, v in (staff.get("agent_rights") or {}).items() if k in ALL}}


async def person(staff_id: Optional[str]) -> Optional[dict]:
    return await C.db().staff.find_one({"id": staff_id}, {"_id": 0}) if staff_id else None


def has(r: dict, kind: str, what: str) -> bool:
    return r[kind] is None or what in r[kind]


def policy(r: dict, connector_id: str, tool: str, chosen: str) -> str:
    """off, ask or auto for this person: never more than what the Manager chose for the tool."""
    if chosen not in ("ask", "auto") or not has(r, "programs", connector_id):
        return "off"
    if r["changes"] == "own" or READ_ONLY.search(tool):
        return chosen
    return "off" if r["changes"] == "look" else "ask"


def check(staff: Optional[dict], ai: Optional[str] = None, plan: bool = False, make: bool = False):
    r = of(staff)
    who = (staff or {}).get("name") or "This colleague"
    if not r["use"]:
        raise HTTPException(403, f"{who} may not give work to agents. The Manager can change that")
    if ai and not has(r, "ais", ai):
        raise HTTPException(403, f"{who} may not use this AI. The Manager can change that")
    if plan and not r["plan"]:
        raise HTTPException(403, f"{who} may not pin or plan work. The Manager can change that")
    if make and not r["make"]:
        raise HTTPException(403, f"{who} may not make or change agents. The Manager can change that")


def check_decision(staff: dict, asker: Optional[dict]):
    """May this colleague say yes to a change that an agent wants to make for `asker`?"""
    if C.is_manager(staff):
        return
    if of(staff)["changes"] != "own":
        raise HTTPException(403, "Changes need the OK of an admin")
    if of(asker)["changes"] != "own" and staff.get("role") not in ("owner", "admin"):
        raise HTTPException(403, f"Changes for {asker['name']} need the OK of an admin")


class RightsIn(BaseModel):
    use: bool = True
    ais: Optional[List[str]] = Field(None, max_length=10)
    programs: Optional[List[str]] = Field(None, max_length=50)
    make: bool = True
    plan: bool = True
    changes: str = "own"


@router.get("/staff/{staff_id}/agent-rights")
async def get_rights(staff_id: str, request: Request):
    import ai as AI
    await C.require_manager(request)
    s = await person(staff_id)
    if not s:
        raise HTTPException(404, "Not found")
    rows = await C.db().connectors.find({}, {"_id": 0, "id": 1, "name": 1, "program": 1}).sort("name", 1).to_list(50)
    links = s.get("links") or {}
    return {"rights": of(s), "ais": [{"id": k, "name": a["name"]} for k, a in AI.AIS.items()],
            "programs": [{"id": c["id"], "name": c["name"], "account": links.get(c["program"]) or "" if c.get("program") and c["program"] != "noxdock" else None} for c in rows]}


@router.put("/staff/{staff_id}/agent-rights")
async def set_rights(staff_id: str, body: RightsIn, request: Request):
    import ai as AI
    boss = await C.require_manager(request)
    s = await person(staff_id)
    if not s:
        raise HTTPException(404, "Not found")
    if C.is_manager(s):
        raise HTTPException(400, "The Manager can always do everything")
    known = {c["id"] for c in await C.db().connectors.find({}, {"_id": 0, "id": 1}).to_list(50)}
    if body.changes not in CHANGES or any(a not in AI.AIS for a in body.ais or []) or any(p not in known for p in body.programs or []):
        raise HTTPException(400, "Unknown choice")
    r = body.model_dump()
    await C.db().staff.update_one({"id": staff_id}, {"$set": {"agent_rights": r}})
    await C.audit(boss, "staff.agent_rights", s["email"], **r)
    return {"ok": True}

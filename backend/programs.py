"""Koodh's own programs as tools for the agents: Clara, Clara Frames, Clara Campaigns and Koodh VDC.

The Manager links a program once for everyone. There is no token to copy: for every call Noxdock signs a pass of two minutes with
the secret it already shares with that program, on the name of the colleague the agent works for. The program then treats the agent
as that colleague's own account (the one under Accounts in Koodh Support staff), so it can never do more than that colleague."""
import secrets
import time
from typing import Optional

import jwt
from fastapi import APIRouter, HTTPException, Request

import core as C
import integrations as I
import mcp_client as M
import own_tools as OT

router = APIRouter(prefix="/api", tags=["agent"])
NAMES = I.APP_LOGIN        # clara, campaigns, frames, vdc
SECONDS = 120
VDC_URL = C.env("VDC_MCP_URL", "https://vdc-hooks.koodh.com/api/mcp")       # VDC itself is behind the VPN; this is its address for AI


def account(staff: Optional[dict], pid: str) -> str:
    if pid == OT.NAME:                # Noxdock itself: everybody who works here
        return "" if not staff or staff.get("disabled") else staff.get("email") or staff["id"]
    return "" if not staff or staff.get("disabled") else ((staff.get("links") or {}).get(pid) or "").strip().lower()


def address(p: dict) -> str:
    return VDC_URL if p["id"] == "vdc" else f"{(p.get('base_url') or '').rstrip('/')}/api/mcp"


async def session(pid: str, staff: Optional[dict]) -> M.Session:
    if pid == OT.NAME:
        return OT.Session(staff)
    p = await I.platform(pid)
    url = address(p) if p else ""
    if not url.startswith("https://"):
        raise M.MCPError(f"{NAMES[pid]} isn't connected to Noxdock")
    email = account(staff, pid)
    if not email:
        raise M.MCPError(f"{staff['name']} has no {NAMES[pid]} account in Noxdock (Koodh Support staff → Accounts)" if staff
                         else f"Nobody's {NAMES[pid]} account is behind this. Open it in Noxdock and save it again")
    now = int(time.time())
    tok = jwt.encode({"aud": "noxdock-agent", "iss": "noxdock", "app": pid, "email": email, "iat": now, "exp": now + SECONDS, "jti": secrets.token_hex(16)},
                     I.platform_secret(p), algorithm="HS256")
    return M.Session(url, f"nox_{tok}")


@router.post("/connectors/programs/{pid}")
async def link(pid: str, request: Request):
    """Links a program for all agents. Tried out first with the Manager's own account; nothing is saved when it doesn't answer."""
    import agent as A
    boss = await C.require_manager(request)
    if pid not in NAMES:
        raise HTTPException(404, "Unknown program")
    name = NAMES[pid]
    try:
        s = await session(pid, boss)
        await s.open()
        tools = await s.tools()
    except M.MCPError as e:
        why = str(e)
        if "refused the token" in why:
            why = f"{name} doesn't accept Noxdock yet. In VDC, press Settings → Noxdock link, then deploy Noxdock and {name}"
        elif why.startswith("HTTP 40"):
            why = f"This version of {name} can't work with agents yet. Deploy it in VDC first"
        raise HTTPException(409, why) from None
    except Exception:  # noqa: BLE001
        raise HTTPException(502, f"{name} can't be reached now") from None
    url = address(await I.platform(pid))
    # One that was added by hand with a token becomes this link: the choices per tool and the agents that use it stay.
    old = await C.db().connectors.find_one({"program": pid}, {"_id": 0}) or await C.db().connectors.find_one({"url": {"$regex": f"^{url.replace('.', '[.]')}"}}, {"_id": 0})
    cid = old["id"] if old else C.new_id()
    if old:
        await C.db().connectors.update_one({"id": cid}, {"$set": {"program": pid, "name": name, "url": url, "token": None, "enabled": True}})
    else:
        slug = A._slug(name)
        if await C.db().connectors.find_one({"slug": slug}):
            slug = f"{slug[:16]}_nox"
        await C.db().connectors.insert_one({"id": cid, "program": pid, "name": name, "slug": slug, "url": url, "enabled": True, "token": None, "tools": [], "created_at": C.iso()})
    await A.keep_tools(cid, tools)
    await C.audit(boss, "connector.program_linked", name)
    return {"id": cid, "tools": len(tools)}


async def state(staff: dict) -> list:
    """For the Agents window: each program, whether it is linked, and with which account your agents work there."""
    rows = {c["program"]: c for c in await C.db().connectors.find({"program": {"$ne": None}}, {"_id": 0, "id": 1, "program": 1, "enabled": 1, "error": 1}).to_list(20)}
    own = [{"id": OT.NAME, "name": "Noxdock", "linked": True, "connector_id": OT.ID, "account": account(staff, OT.NAME)}] if rows.get(OT.NAME, {}).get("enabled") else []
    return own + [{"id": k, "name": n, "linked": bool(rows.get(k, {}).get("enabled")), "connector_id": rows.get(k, {}).get("id"), "account": account(staff, k)} for k, n in NAMES.items()]

"""Microsoft 365 Copilot for the agents. What Microsoft allows, and so how this works:

* Only on behalf of a person: everyone signs in with their own Microsoft account, and needs a Microsoft 365 Copilot licence.
* Copilot sees that person's mail, chats and files. So an answer is only for the person who asked: not in the run for others, not
  with the task, and nobody else can start or change that work.
* It answers with text. It can't use our connectors (Clara, VDC …) and can't change anything.
* The Copilot Chat API in Microsoft Graph, a preview. Included in the licence; its successor Work IQ (same shape) is paid per use.

Microsoft sends people back to /office with a code. That page hands it in itself (finish), because the session cookie never comes
along from another site.
"""
import base64
import hashlib
import json
from datetime import timedelta
from typing import Optional
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C

router = APIRouter(prefix="/api/ai/copilot", tags=["ai"])
GRAPH = "https://graph.microsoft.com/beta/copilot/conversations"
NEEDS = ["Sites.Read.All", "Mail.Read", "People.Read.All", "OnlineMeetingTranscript.Read.All", "Chat.Read", "ChannelMessage.Read.All", "ExternalItem.Read.All"]
SCOPE = " ".join(["openid", "profile", "offline_access", *("https://graph.microsoft.com/" + n for n in NEEDS)])
GUID = r"^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$"
BACK = C.PUBLIC_URL + "/office"
AGAIN = "Sign in to Microsoft again (Office → Agents)"


async def the_app() -> Optional[dict]:
    return await C.db().settings.find_one({"_id": "copilot"}, {"_id": 0})


async def state(staff_id: str) -> dict:
    t = await C.db().copilot_tokens.find_one({"staff_id": staff_id}, {"_id": 0, "account": 1})
    return {"ready": bool(await the_app()), "account": (t or {}).get("account")}


class AppIn(BaseModel):
    tenant_id: str = Field(pattern=GUID)
    client_id: str = Field(pattern=GUID)
    client_secret: str = Field(min_length=8, max_length=300)


@router.get("/app")
async def show_app(request: Request):
    await C.require_manager(request)
    a = await the_app() or {}
    return {"tenant_id": a.get("tenant_id", ""), "client_id": a.get("client_id", ""), "has_secret": bool(a), "redirect": BACK, "permissions": NEEDS}


@router.put("/app")
async def set_app(body: AppIn, request: Request):
    boss = await C.require_manager(request)
    await C.db().settings.update_one({"_id": "copilot"}, {"$set": {"tenant_id": body.tenant_id, "client_id": body.client_id, "client_secret": C.encrypt(body.client_secret.strip()),
                                                                  "updated_at": C.iso()}}, upsert=True)
    await C.audit(boss, "ai.connected", "Microsoft 365 Copilot")
    return {"ok": True}


async def _token(app: dict, **form) -> dict:
    try:
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.post(f"https://login.microsoftonline.com/{app['tenant_id']}/oauth2/v2.0/token",
                             data={"client_id": app["client_id"], "client_secret": C.decrypt(app["client_secret"]), "scope": SCOPE, **form})
        d = r.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "Microsoft can't be reached now") from None
    if r.status_code != 200 or not d.get("access_token"):
        raise HTTPException(400, "Microsoft: " + (str(d.get("error_description") or d.get("error") or r.status_code).splitlines() or [""])[0][:250])
    return d


@router.post("/login")
async def login(request: Request):
    staff = await C.require_page(request, "agent")
    app = await the_app()
    if not app:
        raise HTTPException(409, "The Manager has to set up Copilot first")
    st, proof = C.token(), C.token(48)
    await C.db().copilot_logins.delete_many({"$or": [{"staff_id": staff["id"]}, {"at": {"$lt": C.iso(C.now() - timedelta(minutes=15))}}]})
    await C.db().copilot_logins.insert_one({"state": st, "staff_id": staff["id"], "proof": C.encrypt(proof), "at": C.iso()})
    challenge = base64.urlsafe_b64encode(hashlib.sha256(proof.encode()).digest()).decode().rstrip("=")
    return {"url": f"https://login.microsoftonline.com/{app['tenant_id']}/oauth2/v2.0/authorize?" + urlencode({
        "client_id": app["client_id"], "response_type": "code", "redirect_uri": BACK, "response_mode": "query", "scope": SCOPE, "state": st,
        "code_challenge": challenge, "code_challenge_method": "S256", "prompt": "select_account"})}


class FinishIn(BaseModel):
    code: str = Field(max_length=6000)
    state: str = Field(max_length=100)


@router.post("/finish")
async def finish(body: FinishIn, request: Request):
    staff = await C.require_page(request, "agent")
    # once, by the same person, within a quarter of an hour
    l = await C.db().copilot_logins.find_one_and_delete({"state": body.state, "staff_id": staff["id"], "at": {"$gt": C.iso(C.now() - timedelta(minutes=15))}})
    app = await the_app()
    if not l or not app:
        raise HTTPException(400, "This sign-in has expired. Try again")
    d = await _token(app, grant_type="authorization_code", code=body.code, redirect_uri=BACK, code_verifier=C.decrypt(l["proof"]))
    if not d.get("refresh_token"):
        raise HTTPException(400, "Microsoft gave no lasting access")
    await _keep(staff["id"], d, account=_account(d.get("id_token")))
    await C.audit(staff, "ai.copilot_signed_in", "Microsoft 365 Copilot")
    return {"ok": True}


def _account(id_token: Optional[str]) -> str:
    """Only to show whose account it is; it came straight from Microsoft."""
    try:
        p = id_token.split(".")[1]
        return str(json.loads(base64.urlsafe_b64decode(p + "=" * (-len(p) % 4))).get("preferred_username") or "")[:120] or "signed in"
    except (AttributeError, IndexError, ValueError):
        return "signed in"


async def _keep(staff_id: str, d: dict, **kw):
    await C.db().copilot_tokens.update_one({"staff_id": staff_id}, {"$set": {"refresh": C.encrypt(d["refresh_token"]), "at": C.iso(), **kw}}, upsert=True)


@router.delete("/login")
async def logout(request: Request):
    staff = await C.require_page(request, "agent")
    await C.db().copilot_tokens.delete_one({"staff_id": staff["id"]})
    return {"ok": True}


async def ask(staff_id: str, instructions: str, prompt: str) -> dict:
    app, t = await the_app(), await C.db().copilot_tokens.find_one({"staff_id": staff_id}, {"_id": 0})
    if not app or not t:
        raise RuntimeError(AGAIN)
    try:
        d = await _token(app, grant_type="refresh_token", refresh_token=C.decrypt(t["refresh"]))
    except HTTPException as e:
        raise RuntimeError(f"{AGAIN}. {e.detail}" if e.status_code == 400 else e.detail) from None
    if d.get("refresh_token"):
        await _keep(staff_id, d)
    body = {"message": {"text": prompt}, "locationHint": {"timeZone": "Europe/Brussels"}}
    if instructions:
        body["additionalContext"] = [{"text": instructions}]
    async with httpx.AsyncClient(timeout=180, headers={"authorization": f"Bearer {d['access_token']}"}) as c:
        r = await c.post(GRAPH, json={})
        if r.status_code < 400:
            r = await c.post(f"{GRAPH}/{r.json()['id']}/chat", json=body)
    if r.status_code >= 400:
        try:
            why = str((r.json().get("error") or {}).get("message") or "")[:200]
        except (ValueError, AttributeError):
            why = ""
        hint = " Does this account have a Microsoft 365 Copilot licence?" if r.status_code in (401, 403) else " The question may take Copilot too long." if r.status_code == 504 else ""
        raise RuntimeError(f"Copilot {r.status_code}: {why}{hint}")
    x = r.json()
    msgs = x.get("messages") or []           # the first one is the question itself
    text = str(msgs[-1].get("text") or "").strip() if len(msgs) > 1 else ""
    if x.get("state") == "disengagedForRai" or not text:
        raise RuntimeError("Copilot didn't want to answer this")
    return {"content": [{"type": "text", "text": text}], "usage": {}}

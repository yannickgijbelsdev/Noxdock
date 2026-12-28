"""Platforms connected to Noxdock (Clara, Clara Campaigns, Clara Frames, VDC) and the support rights they grant.

Each platform has one secret (shown once, stored encrypted). It is used three ways:

* Customer tokens — the platform's server signs a short JWT for its signed-in user
  (HS256, aud "noxdock-widget", iss = platform id, ≤ 30 min). The browser uses it for the public
  widget API (tickets, chat, calls). Noxdock never sees the customer's password.
* Server calls — the platform signs requests to /api/integrations/* with
  `Authorization: Noxdock <platform>:<unix ts>:<hex HMAC-SHA256(secret, ts\\nMETHOD\\npath\\nsha256(body))>`.
* Support rights — when an agent opens a customer from a ticket, Noxdock makes a grant and a
  60-second SSO JWT (aud "noxdock-sso") for the platform's /api/noxdock/sso. The platform gives
  that agent admin rights on that one customer while GET /api/integrations/grants/{id} says
  active; closing the ticket (or revoking) ends them.
* Sign-in — Noxdock is where Koodh Support signs in for every platform. A platform sends somebody without a
  session to {PUBLIC_URL}/open/<platform>?next=/page; Noxdock asks for its own sign-in (VPN, password, 2FA, clocked
  in) when needed and sends them back with a one-minute, one-time token (POST /api/me/apps/{id}/open).
"""
import hashlib
import hmac
import re
import time
from datetime import timedelta
from typing import Optional

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C

router = APIRouter(prefix="/api", tags=["integrations"])

KNOWN = {"clara": "Clara", "campaigns": "Clara Campaigns", "frames": "Clara Frames", "vdc": "Koodh VDC", "website": "koodh.com"}
GRANT_MAX_HOURS = 8
TOKEN_MAX_MINUTES = 30


async def platform(pid: str) -> Optional[dict]:
    return await C.db().platforms.find_one({"id": pid, "enabled": {"$ne": False}}, {"_id": 0})


def _public(p: dict) -> dict:
    return {"id": p["id"], "name": p.get("name"), "base_url": p.get("base_url", ""), "enabled": p.get("enabled", True),
            "created_at": p.get("created_at"), "rotated_at": p.get("rotated_at"), "last_seen_at": p.get("last_seen_at"),
            "last_sync_at": p.get("last_sync_at"), "last_sync_error": p.get("last_sync_error")}


@router.get("/platforms")
async def list_platforms(request: Request):
    await C.current_staff(request)
    rows = await C.db().platforms.find({}, {"_id": 0}).to_list(50)
    return {"platforms": [_public(p) for p in rows], "known": KNOWN}


class PlatformIn(BaseModel):
    id: str = Field(..., pattern=r"^[a-z][a-z0-9-]{1,30}$")
    name: str = Field(..., min_length=2, max_length=60)
    base_url: str = Field(..., max_length=200)


def _check_url(url: str) -> str:
    url = url.strip().rstrip("/")
    if not re.match(r"^https://[a-z0-9.-]+(:\d+)?$", url):
        raise HTTPException(400, "Base URL must be https://host (no path)")
    return url


def platform_secret(p: dict) -> str:
    """NOXDOCK_PLATFORM_SECRET_<ID> in the environment wins (VDC writes it, and the same value into the platform's own
    NOXDOCK_SECRET, so nobody ever sees it); else the secret Noxdock made when the platform was added."""
    import os
    env = os.environ.get(f"NOXDOCK_PLATFORM_SECRET_{str(p.get('id', '')).upper()}", "").strip()
    return env or C.decrypt(p.get("secret", ""))


APP_LOGIN = {"clara": "Clara", "campaigns": "Clara Campaigns", "frames": "Clara Frames", "vdc": "Koodh VDC"}   # Koodh Support staff open these from Noxdock


@router.get("/me/apps")
async def my_apps(request: Request):
    """The apps in the logo menu: which ones you can open with your Noxdock login (your own account linked in Team)."""
    staff = await C.current_staff(request)
    links = staff.get("links") or {}
    out = []
    for p in await C.db().platforms.find({"enabled": {"$ne": False}}, {"_id": 0, "id": 1, "name": 1, "base_url": 1}).to_list(20):
        sso = p["id"] in APP_LOGIN
        out.append({"id": p["id"], "name": p.get("name") or p["id"], "url": p.get("base_url") or "", "linked": bool(links.get(p["id"])),
                    "account": links.get(p["id"]) or "", "sso": sso and bool(links.get(p["id"]))})
    return {"apps": out}


class OpenIn(BaseModel):
    next: str = Field("", max_length=600)


def safe_next(path: str) -> str:
    """A page on the platform itself (/shows?x=1), never another address."""
    path = (path or "").strip()
    return path if re.match(r"^/(?![/\\])[^\s\\]*$", path) and path != "/" else ""


@router.post("/me/apps/{pid}/open")
async def open_app(pid: str, request: Request, body: Optional[OpenIn] = None):
    """A one-time, one-minute sign-in link onto your OWN account on a platform (the one linked to you in Team).
    next: the page they were on their way to; it travels inside the signed token."""
    import secrets as _s
    staff = await C.current_staff(request)
    if pid not in APP_LOGIN:
        raise HTTPException(400, "Sign in there with its own login")
    email = ((staff.get("links") or {}).get(pid) or "").strip().lower()
    if not email:
        raise HTTPException(400, f"Your {APP_LOGIN[pid]} account isn't linked to your Noxdock account yet (Koodh Support staff → your name)")
    p = await C.db().platforms.find_one({"id": pid, "enabled": {"$ne": False}}, {"_id": 0})
    if not p or not (p.get("base_url") or "").startswith("https://"):
        raise HTTPException(404, f"{APP_LOGIN[pid]} isn't connected to Noxdock")
    now = int(time.time())
    claims = {"aud": "noxdock-login", "iss": "noxdock", "sub": staff["id"], "email": email, "jti": _s.token_hex(16), "iat": now, "exp": now + 60}
    if body and safe_next(body.next):
        claims["next"] = safe_next(body.next)
    tok = jwt.encode(claims, platform_secret(p), algorithm="HS256")
    await C.audit(staff, "app.open", APP_LOGIN[pid], account=email)
    return {"url": f"{p['base_url'].rstrip('/')}/api/noxdock/login?token={tok}"}


@router.post("/platforms")
async def add_platform(body: PlatformIn, request: Request):
    admin = await C.require_admin(request)
    if await C.db().platforms.find_one({"id": body.id}):
        raise HTTPException(409, "That platform is already connected")
    secret = C.token(32)
    await C.db().platforms.insert_one({"id": body.id, "name": body.name.strip(), "base_url": _check_url(body.base_url),
                                       "secret": C.encrypt(secret), "enabled": True, "created_at": C.iso()})
    await C.audit(admin, "platform.added", body.id)
    return {"id": body.id, "secret": secret}


class PlatformUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=60)
    base_url: Optional[str] = Field(None, max_length=200)
    enabled: Optional[bool] = None


@router.patch("/platforms/{pid}")
async def update_platform(pid: str, body: PlatformUpdate, request: Request):
    admin = await C.require_admin(request)
    upd = {k: v for k, v in body.model_dump().items() if v is not None}
    if "base_url" in upd:
        upd["base_url"] = _check_url(upd["base_url"])
    res = await C.db().platforms.update_one({"id": pid}, {"$set": upd})
    if not res.matched_count:
        raise HTTPException(404, "Not found")
    await C.audit(admin, "platform.updated", pid, **upd)
    return {"ok": True}


@router.post("/platforms/{pid}/rotate")
async def rotate_platform(pid: str, request: Request):
    admin = await C.require_admin(request)
    secret = C.token(32)
    res = await C.db().platforms.update_one({"id": pid}, {"$set": {"secret": C.encrypt(secret), "rotated_at": C.iso()}})
    if not res.matched_count:
        raise HTTPException(404, "Not found")
    await C.audit(admin, "platform.secret_rotated", pid)
    return {"id": pid, "secret": secret}


# ── customer tokens (widget) ──────────────────────────────────────────────
async def customer_from_token(raw: str) -> dict:
    """The customer behind a widget token: {platform, platform_name, id, name, email, tenant_id, tenant_name, kind}."""
    try:
        unverified = jwt.decode(raw or "", options={"verify_signature": False})
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid support token")
    p = await platform(str(unverified.get("iss", "")))
    if not p or not platform_secret(p):
        raise HTTPException(401, "Unknown platform")
    try:
        claims = jwt.decode(raw, platform_secret(p), algorithms=["HS256"], audience="noxdock-widget", issuer=p["id"],
                            options={"require": ["exp", "iat", "sub"]})
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid or expired support token")
    if claims["exp"] - claims["iat"] > TOKEN_MAX_MINUTES * 60:
        raise HTTPException(401, "Support token lives too long")
    tenant = claims.get("tenant") or {}
    return {"kind": "customer", "platform": p["id"], "platform_name": p.get("name"), "id": str(claims["sub"])[:80],
            "name": str(claims.get("name") or "")[:80], "email": str(claims.get("email") or "")[:200],
            "tenant_id": str(tenant.get("id") or "")[:80], "tenant_name": str(tenant.get("name") or "")[:120],
            "page_url": str(claims.get("page_url") or "")[:300]}


# ── signed server calls ───────────────────────────────────────────────────
def sign(secret: str, ts: int, method: str, path: str, body: bytes) -> str:
    msg = f"{ts}\n{method.upper()}\n{path}\n{hashlib.sha256(body).hexdigest()}".encode()
    return hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()


async def platform_from_request(request: Request, once: bool = False) -> dict:
    """once=True: the call creates something (ticket, task, event), so the exact same signed request is refused a second time."""
    auth = request.headers.get("authorization", "")
    m = re.fullmatch(r"Noxdock ([a-z][a-z0-9-]{1,30}):(\d{10}):([0-9a-f]{64})", auth.strip())
    if not m:
        raise HTTPException(401, "Signed request required")
    pid, ts, sig = m.group(1), int(m.group(2)), m.group(3)
    if abs(time.time() - ts) > 300:
        raise HTTPException(401, "Request too old")
    p = await platform(pid)
    if not p:
        raise HTTPException(401, "Unknown platform")
    secret = platform_secret(p)
    if not secret:      # no (readable) secret: never accept a signature made with an empty key
        raise HTTPException(401, "Platform has no usable secret")
    body = await request.body()
    want = sign(secret, ts, request.method, request.scope["path"], body)
    if not hmac.compare_digest(want, sig):
        raise HTTPException(401, "Bad signature")
    if once:
        # a signed call that creates something works once: the same signature within the 5-minute window is a replay
        seen = C.db().signed_seen
        await seen.delete_many({"at": {"$lt": time.time() - 900}})
        from pymongo.errors import DuplicateKeyError
        try:
            res = await seen.update_one({"sig": sig, "platform": pid}, {"$setOnInsert": {"at": time.time()}}, upsert=True)
        except DuplicateKeyError:      # the same request at the same moment
            res = None
        if res is None or res.upserted_id is None:
            raise HTTPException(401, "Request already used")
    if (p.get("last_seen_at") or "") < C.iso(C.now() - timedelta(minutes=5)):
        await C.db().platforms.update_one({"id": pid}, {"$set": {"last_seen_at": C.iso()}})
    return p


@router.get("/integrations/ping")
async def ping(request: Request):
    p = await platform_from_request(request)
    return {"ok": True, "platform": p["id"]}


# ── support rights per ticket ─────────────────────────────────────────────
async def revoke_grants(ticket_id: str, actor: dict, reason: str):
    rows = await C.db().grants.find({"ticket_id": ticket_id, "active": True}, {"_id": 0, "id": 1, "platform": 1}).to_list(50)
    if rows:
        await C.db().grants.update_many({"ticket_id": ticket_id, "active": True}, {"$set": {"active": False, "ended_at": C.iso(), "end_reason": reason}})
        await C.audit(actor, "grant.revoked", ticket_id, reason=reason, grants=[g["id"] for g in rows])


async def open_grant(ticket: dict, staff: dict, pid: str) -> dict:
    """Admin rights for this agent on this ticket's customer, for as long as the ticket is open."""
    if ticket.get("status") in ("solved", "closed"):
        raise HTTPException(400, "Reopen the ticket to get support rights again")
    p = await platform(pid)
    if not p or not p.get("base_url"):
        raise HTTPException(400, "That platform is not connected to Noxdock")
    tenant_id = ticket.get("tenant_id") if ticket.get("platform") == pid else ""
    grant = await C.db().grants.find_one({"ticket_id": ticket["id"], "staff_id": staff["id"], "platform": pid, "active": True}, {"_id": 0})
    if not grant:
        grant = {"id": C.new_id(16), "ticket_id": ticket["id"], "ticket_subject": ticket.get("subject", ""), "staff_id": staff["id"],
                 "staff_name": staff.get("name"), "staff_email": staff.get("email"), "platform": pid,
                 "tenant_id": tenant_id, "tenant_name": ticket.get("tenant_name", "") if tenant_id else "",
                 "customer_id": ticket.get("customer_id", "") if ticket.get("platform") == pid else "",
                 "active": True, "created_at": C.iso(), "expires_at": C.iso(C.now() + timedelta(hours=GRANT_MAX_HOURS))}
        await C.db().grants.insert_one(dict(grant))
        await C.audit(staff, "grant.opened", ticket["id"], platform=pid, tenant=tenant_id, grant=grant["id"])
    sso = jwt.encode({"aud": "noxdock-sso", "iss": "noxdock", "grant_id": grant["id"], "staff": {"name": staff.get("name"), "email": staff.get("email")},
                      "tenant": {"id": grant["tenant_id"], "name": grant["tenant_name"]}, "ticket": {"id": ticket["id"], "subject": ticket.get("subject", "")},
                      "iat": int(C.now().timestamp()), "exp": C.now() + timedelta(seconds=60)}, platform_secret(p), "HS256")
    return {"grant": grant, "url": f"{p['base_url']}/api/noxdock/sso?token={sso}"}


@router.get("/integrations/grants/{grant_id}")
async def grant_status(grant_id: str, request: Request):
    """Asked by the platform while an agent works there: are the rights still valid?"""
    p = await platform_from_request(request)
    g = await C.db().grants.find_one({"id": grant_id, "platform": p["id"]}, {"_id": 0})
    if not g:
        raise HTTPException(404, "Unknown grant")
    active = bool(g.get("active")) and g.get("expires_at", "") > C.iso()
    if g.get("active") and not active:
        await C.db().grants.update_one({"id": grant_id}, {"$set": {"active": False, "ended_at": C.iso(), "end_reason": "expired"}})
    return {"active": active, "expires_at": g.get("expires_at"), "tenant_id": g.get("tenant_id"), "ticket_id": g.get("ticket_id"),
            "staff": {"name": g.get("staff_name"), "email": g.get("staff_email")}}


class GrantEvent(BaseModel):
    action: str = Field(..., max_length=80)
    detail: str = Field("", max_length=500)


@router.post("/integrations/grants/{grant_id}/events")
async def grant_event(grant_id: str, body: GrantEvent, request: Request):
    """The platform reports what an agent did with support rights; it lands in the ticket and the audit log."""
    p = await platform_from_request(request, once=True)
    g = await C.db().grants.find_one({"id": grant_id, "platform": p["id"]}, {"_id": 0})
    if not g:
        raise HTTPException(404, "Unknown grant")
    await C.audit({"id": g["staff_id"], "name": g.get("staff_name")}, f"rights.{body.action}", g["ticket_id"], platform=p["id"], detail=body.detail)
    await C.db().tickets.update_one({"id": g["ticket_id"]}, {"$push": {"events": {"at": C.iso(), "by": g.get("staff_name"),
                                                                                    "text": f"{p.get('name')}: {body.action} {body.detail}".strip()}}})
    return {"ok": True}


class AlertIn(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    text: str = Field("", max_length=4000)


@router.post("/integrations/alert")
async def platform_alert(body: AlertIn, request: Request):
    """A connected platform reports something the Manager must know (e.g. VDC's emergency account was used).
    It becomes a task for the Manager plus a live notice; it is also kept in the audit log."""
    p = await platform_from_request(request, once=True)
    title = f"{p.get('name') or p['id']}: {body.title}"
    mgr = await C.db().staff.find_one({"email": C.MANAGER_EMAIL, "disabled": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1})
    t = {"id": C.new_id(), "title": title[:200], "notes": body.text, "status": "todo",
         "assignee_id": mgr["id"] if mgr else None, "assignee_name": mgr["name"] if mgr else "Manager",
         "category_id": None, "category_name": None, "category_color": None, "due_at": None, "ticket_id": None,
         "created_by_id": "noxdock", "created_by": p.get("name") or p["id"], "created_at": C.iso(), "updated_at": C.iso()}
    await C.db().tasks.insert_one(dict(t))
    await C.audit({"id": "platform:" + p["id"], "name": p.get("name") or p["id"]}, "platform.alert", body.title, detail=body.text[:500])
    if mgr:
        from realtime import hub
        await hub.to_staff(mgr["id"], {"t": "task.assigned", "task": t, "by": p.get("name") or p["id"]})
        await hub.to_staff(mgr["id"], {"t": "notify", "title": title, "body": body.text[:300]})
    return {"ok": True}


# ── quote requests from koodh.com (the price calculator) ─────────────────
class QuoteLine(BaseModel):
    label: str = Field(..., min_length=1, max_length=200)
    amount: str = Field("", max_length=60)


class QuoteRequestIn(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    phone: str = Field("", max_length=40)
    company: str = Field("", max_length=160)
    kind: str = Field(..., pattern="^(private|business)$")
    lang: str = Field("nl", pattern="^(nl|en)$")
    lines: list[QuoteLine] = Field(default_factory=list, max_length=40)
    once: str = Field("", max_length=40)
    month: str = Field("", max_length=40)
    year: str = Field("", max_length=40)
    combo: str = Field("", max_length=120)
    message: str = Field("", max_length=4000)
    page_url: str = Field("", max_length=300)


@router.post("/integrations/quote-requests")
async def quote_request(body: QuoteRequestIn, request: Request):
    """koodh.com sends a quote request from its price calculator (signed with the "website" platform secret).
    It becomes a ticket in the Quotes queue, with the customer type and everything that was chosen."""
    p = await platform_from_request(request, once=True)
    import tickets
    kind = "Particulier" if body.kind == "private" else "Zakelijk"
    parts = [f"Offerteaanvraag via de prijscalculator op {p.get('name') or p['id']}.", "",
             f"Klant: {body.name}" + (f" ({body.company})" if body.company else ""), f"Type: {kind}", f"E-mail: {body.email}"]
    if body.phone:
        parts.append(f"Telefoon: {body.phone}")
    if body.combo:
        parts.append(f"Combinatie: {body.combo}")
    if body.lines:
        parts += ["", "Gekozen:"] + [f"• {ln.label}" + (f" — {ln.amount}" if ln.amount else "") for ln in body.lines]
    totals = [f"{k} {v}" for k, v in (("Eenmalig", body.once), ("Per maand", body.month), ("Per jaar", body.year)) if v]
    if totals:
        parts += ["", "Indicatie: " + ", ".join(totals) + " (geen btw: KOR)"]
    if body.message.strip():
        parts += ["", "Bericht:", body.message.strip()]
    customer = {"platform": p["id"], "platform_name": p.get("name") or "koodh.com", "id": body.email.lower(), "name": body.name.strip(),
                "email": body.email.strip().lower(), "page_url": body.page_url}
    by = {"kind": "customer", "id": customer["id"], "name": customer["name"]}
    t = await tickets.create_ticket(subject=f"Offerteaanvraag: {body.name.strip()}" + (f" ({body.company.strip()})" if body.company.strip() else ""),
                                    text="\n".join(parts), by=by, customer=customer, channel="website", queue="quotes")
    await C.db().tickets.update_one({"id": t["id"]}, {"$set": {"quote_request": {**body.model_dump(exclude={"page_url"}), "kind_label": kind}}})
    await C.audit({"id": "platform:" + p["id"], "name": p.get("name") or p["id"]}, "quote.requested", t["number"], customer=body.email, kind=body.kind)
    return {"ok": True, "ticket": t["number"]}


# ── contact form messages from koodh.com ─────────────────────────────────
class ContactMessageIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    email: str = Field(..., min_length=5, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    message: str = Field(..., min_length=1, max_length=4000)
    lang: str = Field("nl", pattern="^(nl|en)$")
    page_url: str = Field("", max_length=300)


@router.post("/integrations/contact-messages")
async def contact_message(body: ContactMessageIn, request: Request):
    """koodh.com sends a message from its contact form (signed with the "website" platform secret).
    It becomes an ordinary ticket in the All queue; replies go out from info@ like any other mail ticket."""
    p = await platform_from_request(request, once=True)
    import tickets
    name = " ".join(body.name.split())
    text = "\n".join([f"Bericht via het contactformulier op {p.get('name') or p['id']}.", "",
                      f"Van: {name}", f"E-mail: {body.email}", f"Taal: {'Nederlands' if body.lang == 'nl' else 'Engels'}", "",
                      body.message.strip()])
    customer = {"platform": p["id"], "platform_name": p.get("name") or "koodh.com", "id": body.email.lower(), "name": name,
                "email": body.email.strip().lower(), "page_url": body.page_url}
    by = {"kind": "customer", "id": customer["id"], "name": name}
    t = await tickets.create_ticket(subject=f"Contactformulier: {name}", text=text, by=by, customer=customer, channel="website", queue="all")
    await C.audit({"id": "platform:" + p["id"], "name": p.get("name") or p["id"]}, "contact.received", t["number"], customer=body.email)
    return {"ok": True, "ticket": t["number"]}

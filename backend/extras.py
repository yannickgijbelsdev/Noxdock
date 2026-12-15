"""Announcements to customers (banner / popup / login page on Clara, Campaigns, VDC) and the
one-time import of Clara's old support data (tickets and staff) into Noxdock."""
import re
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C
import integrations as I

router = APIRouter(prefix="/api", tags=["announcements", "import"])

STYLES = ("banner", "popup", "login")
SEVERITIES = ("info", "success", "warning", "maintenance")


class AnnouncementIn(BaseModel):
    title: str = Field(..., min_length=2, max_length=120)
    text: str = Field("", max_length=2000)
    style: str = "banner"
    severity: str = "info"
    platforms: List[str] = ["all"]
    ends_at: Optional[str] = None


@router.get("/announcements")
async def list_announcements(request: Request):
    await C.current_staff(request)
    rows = await C.db().announcements.find({}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return {"announcements": rows}


@router.post("/announcements")
async def add_announcement(body: AnnouncementIn, request: Request):
    staff = await C.require_page(request, "announcements")
    if body.style not in STYLES or body.severity not in SEVERITIES:
        raise HTTPException(400, "Pick a valid style and severity")
    a = {"id": C.new_id(), "title": body.title.strip(), "text": body.text.strip(), "style": body.style, "severity": body.severity,
         "platforms": [p for p in body.platforms if re.fullmatch(r"[a-z][a-z0-9-]{1,30}", p)] or ["all"], "ends_at": body.ends_at,
         "active": True, "by": staff["name"], "created_at": C.iso()}
    await C.db().announcements.insert_one(dict(a))
    await C.audit(staff, "announcement.created", a["id"], title=a["title"], platforms=a["platforms"])
    return a


@router.post("/announcements/{aid}/end")
async def end_announcement(aid: str, request: Request):
    staff = await C.require_page(request, "announcements")
    await C.db().announcements.update_one({"id": aid}, {"$set": {"active": False, "ended_at": C.iso(), "ended_by": staff["name"]}})
    await C.audit(staff, "announcement.ended", aid)
    return {"ok": True}


@router.get("/integrations/announcements")
async def platform_announcements(request: Request):
    """Active announcements for the calling platform (its server shows them to its users)."""
    p = await I.platform_from_request(request)
    rows = await C.db().announcements.find({"active": True, "platforms": {"$in": [p["id"], "all"]}}, {"_id": 0}).sort("created_at", -1).to_list(20)
    now = C.iso()
    return {"announcements": [a for a in rows if not a.get("ends_at") or a["ends_at"] > now]}


# ── one-time import from Clara's own support system ──────────────────────
class ImportIn(BaseModel):
    tickets: List[dict] = []
    staff: List[dict] = []
    announcements: List[dict] = []


_CLARA_STATUS = {"open": "open", "searching": "in_progress", "solved": "solved", "closed": "closed"}


@router.post("/integrations/import")
async def import_from_platform(body: ImportIn, request: Request):
    """Clara sends its existing tickets, support staff and announcements once. Running it again only adds what is new."""
    p = await I.platform_from_request(request)
    added = {"tickets": 0, "staff": 0, "announcements": 0}
    from tickets import next_number
    for t in body.tickets[:20000]:
        legacy = str(t.get("id", ""))[:40]
        if not legacy or await C.db().tickets.find_one({"legacy.platform": p["id"], "legacy.id": legacy}, {"_id": 1}):
            continue
        msgs = []
        for m in (t.get("messages") or [])[:2000]:
            role = m.get("sender_role")
            msgs.append({"id": str(m.get("id") or C.new_id(10))[:20], "by_kind": "customer" if role == "user" else "staff", "by_id": "",
                         "by_name": str(m.get("sender_name") or "")[:80], "text": str(m.get("text") or "")[:20000], "internal": False,
                         "attachments": [{"name": str(a.get("name") or a.get("filename") or "file")[:120], "legacy_url": str(a.get("url") or a.get("storage_path") or "")[:300]}
                                         for a in (m.get("attachments") or [])[:10] if isinstance(a, dict)],
                         "at": str(m.get("created_at") or t.get("created_at") or C.iso())})
        doc = {"id": C.new_id(), "number": await next_number(), "subject": str(t.get("subject") or "(no subject)")[:200],
               "status": _CLARA_STATUS.get(t.get("status"), "open"), "priority": "normal", "channel": "ticket",
               "platform": str(t.get("platform") or p["id"])[:30], "platform_name": str(t.get("platform_name") or p.get("name"))[:60],
               "tenant_id": str(t.get("main_site_id") or t.get("tenant_id") or "")[:80], "tenant_name": str(t.get("site_name") or t.get("tenant_name") or "")[:120],
               "customer_id": str(t.get("user_id") or "")[:80], "customer_name": str(t.get("user_name") or "")[:80], "customer_email": str(t.get("user_email") or "")[:200],
               "page_url": str(t.get("page_url") or "")[:300], "diagnostics": t.get("diagnostics") if isinstance(t.get("diagnostics"), dict) else None,
               "assigned_to": None, "assigned_name": str(t.get("assigned_to_name") or "")[:80] or None, "messages": msgs,
               "events": [{"at": C.iso(), "by": "Noxdock", "text": f"Imported from {p.get('name')} (ticket {legacy})"}],
               "unread_staff": bool(t.get("has_unread_admin")), "unread_customer": bool(t.get("has_unread_user")),
               "created_at": str(t.get("created_at") or C.iso()), "updated_at": str(t.get("updated_at") or C.iso()),
               "legacy": {"platform": p["id"], "id": legacy}}
        await C.db().tickets.insert_one(doc)
        added["tickets"] += 1
    for s in body.staff[:200]:
        email = str(s.get("email") or "").strip().lower()
        if "@" not in email or await C.db().staff.find_one({"email": email}, {"_id": 1}):
            continue
        # imported colleagues get an account without password: an admin sends them an invite link
        await C.db().staff.insert_one({"id": C.new_id(), "email": email, "name": str(s.get("name") or email)[:80], "role": "agent",
                                       "password_hash": "", "totp_enabled": False, "created_at": C.iso(), "imported_from": p["id"]})
        added["staff"] += 1
    for a in body.announcements[:200]:
        legacy = str(a.get("id", ""))[:40]
        if not legacy or await C.db().announcements.find_one({"legacy.id": legacy}, {"_id": 1}):
            continue
        await C.db().announcements.insert_one({"id": C.new_id(), "title": str(a.get("title") or "")[:120], "text": str(a.get("text") or a.get("message") or "")[:2000],
                                               "style": a.get("style") if a.get("style") in STYLES else "banner",
                                               "severity": a.get("severity") if a.get("severity") in SEVERITIES else "info",
                                               "platforms": ["all"], "active": bool(a.get("active")), "by": str(a.get("created_by_name") or "")[:80],
                                               "created_at": str(a.get("created_at") or C.iso()), "legacy": {"platform": p["id"], "id": legacy}})
        added["announcements"] += 1
    await C.audit({"kind": "platform", "name": p.get("name"), "id": p["id"]}, "import.done", p["id"], **added)
    return {"added": added}

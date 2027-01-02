"""Tickets: from Clara, Clara Campaigns, VDC, chats and missed calls — one queue for Koodh Support.

Statuses: open → in_progress → waiting (on the customer) → solved → closed.
New tickets go to a colleague who is available for tickets (fewest open tickets first), or wait
unassigned in the queue until someone takes them.
"""
import re
from typing import List, Optional

from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field
from pymongo import ReturnDocument

import core as C
import integrations as I
from files import file_response, save_upload

router = APIRouter(prefix="/api", tags=["tickets"])

STATUSES = ("open", "in_progress", "waiting", "solved", "closed")
PRIORITIES = ("low", "normal", "high", "urgent")
LIST_FIELDS = {"_id": 0, "messages": 0, "diagnostics": 0, "events": 0}


async def next_number() -> int:
    doc = await C.db().counters.find_one_and_update({"_id": "ticket"}, {"$inc": {"n": 1}}, upsert=True, return_document=ReturnDocument.AFTER)
    return int(doc["n"])


def _msg(by: dict, text: str, internal=False, attachments=None) -> dict:
    return {"id": C.new_id(10), "by_kind": by.get("kind", "staff"), "by_id": by.get("id", ""), "by_name": by.get("name", ""),
            "text": text, "internal": internal, "attachments": attachments or [], "at": C.iso()}


async def pick_agent(platform: str, channel: str = "tickets") -> Optional[dict]:
    """The available colleague with the fewest open tickets who takes this channel and platform."""
    rows = await C.db().staff.find({"disabled": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1, "platforms": 1, "presence": 1,
                                                                  "role": 1, "email": 1, "pages": 1}).to_list(200)
    from realtime import hub
    rows = [s for s in rows if C.can(s, "tickets")]  # never hand a ticket to someone who can't open Tickets
    # only colleagues who actually have Noxdock open (not someone who was only invited, or is signed out)
    rows = [s for s in rows if C.takes(C.presence_of(s), channel) and hub.staff.get(s["id"])
            and (not s.get("platforms") or platform in s["platforms"] or platform == "email")]
    if not rows:
        return None
    load = {}
    for s in rows:
        load[s["id"]] = await C.db().tickets.count_documents({"assigned_to": s["id"], "status": {"$in": ["open", "in_progress"]}})
    return min(rows, key=lambda s: (load[s["id"]], s["name"]))


async def settings() -> dict:
    return {"auto_assign": True, **(await C.db().settings.find_one({"_id": "settings"}, {"_id": 0}) or {})}


async def create_ticket(*, subject: str, text: str, by: dict, customer: dict, channel="ticket", priority="normal",
                        page_url="", diagnostics=None, attachments=None, assign_to: Optional[dict] = None, queue: Optional[str] = None,
                        sender_check: Optional[dict] = None) -> dict:
    t = {"id": C.new_id(), "number": await next_number(), "subject": subject.strip()[:200] or "(no subject)",
         "status": "open", "priority": priority if priority in PRIORITIES else "normal", "channel": channel,
         "platform": customer.get("platform", ""), "platform_name": customer.get("platform_name", ""),
         "tenant_id": customer.get("tenant_id", ""), "tenant_name": customer.get("tenant_name", ""),
         "customer_id": customer.get("id", ""), "customer_name": customer.get("name", ""), "customer_email": customer.get("email", ""),
         "page_url": page_url or customer.get("page_url", ""), "diagnostics": diagnostics if isinstance(diagnostics, dict) else None,
         "assigned_to": None, "assigned_name": None, "messages": [_msg(by, text, attachments=attachments)] if text else [],
         "events": [{"at": C.iso(), "by": by.get("name", ""), "text": f"Ticket created ({channel})"}],
         "unread_staff": by.get("kind") == "customer", "unread_customer": by.get("kind") != "customer",
         "created_at": C.iso(), "updated_at": C.iso(), "queue": queue or "all"}
    # which Koodh customer this is (platform, e-mail, contact or company domain)
    import accounts
    if sender_check and sender_check.get("verdict") != "pass":
        # an e-mail whose sender can't be proven: never tied to a customer (or their platform accounts) by itself
        t.update(account=None, sender_unverified=True, sender_check=sender_check)
        t["events"].append({"at": C.iso(), "by": "Noxdock", "text": f"Sender not verified ({sender_check.get('detail')}) — not linked to a customer automatically"})
    else:
        t["account"] = await accounts.match(platform=t["platform"], tenant_id=t["tenant_id"], email=t["customer_email"])
    if t["account"]:
        t["events"].append({"at": C.iso(), "by": "Noxdock", "text": f"Customer: {t['account']['name']} (by {t['account']['match']})"})
    # categories: keywords in the subject or text pick one; a category with a fixed person sends it to them
    import work
    cat = await work.match_category(t["subject"], text)
    if cat:
        t.update(category_id=cat["id"], category_name=cat["name"], category_color=cat["color"])
        t["events"].append({"at": C.iso(), "by": "Noxdock", "text": f"Category → {cat['name']}"})
    agent = assign_to or await work.owner_of(cat)
    if not agent and (await settings())["auto_assign"]:
        agent = await pick_agent(t["platform"])
    if agent:
        t.update(assigned_to=agent["id"], assigned_name=agent["name"])
        t["events"].append({"at": C.iso(), "by": "Noxdock", "text": f"Assigned to {agent['name']}"})
    await C.db().tickets.insert_one(dict(t))
    t.pop("_id", None)
    from realtime import hub
    await hub.ticket_changed(t, "ticket.new")
    import flows
    flows.fire_later("ticket_created", {"ticket": {k: t.get(k) for k in ("id", "number", "subject", "status", "priority", "channel", "platform", "platform_name",
                                                                         "tenant_id", "tenant_name", "customer_id", "customer_name", "customer_email",
                                                                         "category_id", "category_name", "assigned_to", "assigned_name", "queue", "account")},
                                         "text": (t["messages"][0]["text"] if t.get("messages") else "")[:4000]})
    return t


async def add_message(t: dict, by: dict, text: str, internal=False, attachments=None, extra: Optional[dict] = None) -> dict:
    m = _msg(by, text, internal, attachments)
    if extra:
        m.update(extra)
    upd = {"updated_at": C.iso()}
    if by.get("kind") == "customer":
        upd["unread_staff"] = True
        if t["status"] in ("waiting", "solved"):
            upd["status"] = "open" if not t.get("assigned_to") else "in_progress"
    elif not internal:
        upd["unread_customer"] = True
        if not t.get("first_response_at"):
            upd["first_response_at"] = C.iso()
    await C.db().tickets.update_one({"id": t["id"]}, {"$set": upd, "$push": {"messages": m}})
    t = await C.db().tickets.find_one({"id": t["id"]}, {"_id": 0})
    from realtime import hub
    await hub.ticket_changed(t, "ticket.message", message=m)
    return m


async def set_status(t: dict, status: str, by: dict) -> dict:
    if status not in STATUSES:
        raise HTTPException(400, "Unknown status")
    upd = {"status": status, "updated_at": C.iso(), "unread_customer": True}
    if status in ("solved", "closed"):
        upd["solved_at"] = C.iso()
        await I.revoke_grants(t["id"], by, f"ticket {status}")
    await C.db().tickets.update_one({"id": t["id"]}, {"$set": upd, "$push": {"events": {"at": C.iso(), "by": by.get("name", ""), "text": f"Status → {status}"}}})
    t = await C.db().tickets.find_one({"id": t["id"]}, {"_id": 0})
    from realtime import hub
    await hub.ticket_changed(t, "ticket.updated")
    return t


def customer_view(t: dict) -> dict:
    """What the customer may see: no internal notes, no assignment details beyond a first name."""
    out = {k: t.get(k) for k in ("id", "number", "subject", "status", "priority", "channel", "tenant_name", "created_at", "updated_at")}
    out["agent"] = (t.get("assigned_name") or "").split(" ")[0] or None
    out["messages"] = [{k: m.get(k) for k in ("id", "by_kind", "by_name", "text", "attachments", "at")}
                       for m in t.get("messages", []) if not m.get("internal")]
    out["unread"] = bool(t.get("unread_customer"))
    return out


# ── staff routes ──────────────────────────────────────────────────────────
@router.get("/tickets")
async def list_tickets(request: Request, status: str = "", platform: str = "", view: str = "", q: str = "", queue: str = "", category: str = ""):
    staff = await C.require_page(request, "tickets")
    query: dict = {}
    if status == "active":
        query["status"] = {"$in": ["open", "in_progress", "waiting"]}
    elif status in STATUSES:
        query["status"] = status
    if platform:
        query["platform"] = platform
    if queue in ("payments", "quotes"):      # Payments: mail to payments@koodh.com. Quotes: koodh.com's calculator. All: everything.
        query["queue"] = queue
    if category:
        query["category_id"] = category
    if view == "mine":
        query["assigned_to"] = staff["id"]
    elif view == "unassigned":
        query["assigned_to"] = None
    if q:
        rx = {"$regex": re.escape(q[:80]), "$options": "i"}
        ors = [{"subject": rx}, {"customer_name": rx}, {"customer_email": rx}, {"tenant_name": rx}]
        if q.strip().lstrip("#").isdigit():
            ors.append({"number": int(q.strip().lstrip("#"))})
        query["$or"] = ors
    rows = await C.db().tickets.find(query, LIST_FIELDS).sort("updated_at", -1).to_list(300)
    counts = {
        "active": await C.db().tickets.count_documents({"status": {"$in": ["open", "in_progress", "waiting"]}}),
        "unassigned": await C.db().tickets.count_documents({"assigned_to": None, "status": {"$in": ["open", "in_progress", "waiting"]}}),
        "mine": await C.db().tickets.count_documents({"assigned_to": staff["id"], "status": {"$in": ["open", "in_progress", "waiting"]}}),
        "unread": await C.db().tickets.count_documents({"unread_staff": True, "status": {"$ne": "closed"}}),
        "payments": await C.db().tickets.count_documents({"queue": "payments", "status": {"$in": ["open", "in_progress", "waiting"]}}),
        "quotes": await C.db().tickets.count_documents({"queue": "quotes", "status": {"$in": ["open", "in_progress", "waiting"]}}),
    }
    return {"tickets": rows, "counts": counts}


@router.get("/live")
async def live_history(request: Request):
    """Recent chats and calls (the live ones arrive over the websocket)."""
    await C.require_page(request, "live")
    chats = await C.db().chats.find({}, {"_id": 0, "messages": 0}).sort("created_at", -1).to_list(60)
    calls = await C.db().calls.find({}, {"_id": 0}).sort("created_at", -1).to_list(60)
    return {"chats": chats, "calls": calls}


@router.get("/live/chats/{chat_id}")
async def live_chat(chat_id: str, request: Request):
    await C.require_page(request, "live")
    chat = await C.db().chats.find_one({"id": chat_id}, {"_id": 0})
    if not chat:
        raise HTTPException(404, "Chat not found")
    return chat


@router.get("/nav")
async def nav_counts(request: Request):
    """Numbers for the side menu."""
    staff = await C.current_staff(request)
    active = {"$in": ["open", "in_progress", "waiting"]}
    out = {"/tickets": {"count": await C.db().tickets.count_documents({"assigned_to": staff["id"], "status": active, "unread_staff": True})
                         or await C.db().tickets.count_documents({"assigned_to": None, "status": active}),
                         "tone": "danger" if await C.db().tickets.count_documents({"status": active, "priority": "urgent"}) else None},
            "/live": {"count": await C.db().chats.count_documents({"status": "waiting"}) + await C.db().calls.count_documents({"status": "ringing"}),
                      "tone": "warn"},
            "/tasks": {"count": await C.db().tasks.count_documents({"assignee_id": staff["id"], "status": "todo"}),
                       "tone": "danger" if await C.db().tasks.count_documents({"assignee_id": staff["id"], "status": {"$in": ["todo", "doing"]},
                                                                               "due_at": {"$ne": None, "$lt": C.iso()}}) else None},
            "/orders": {"count": await C.db().orders.count_documents({"status": "new"}) if (C.is_manager(staff) or C.is_admin(staff))
                        else await C.db().orders.count_documents({"status": {"$in": ["assigned", "in_progress", "ready"]}, "assignee_id": staff["id"]}),
                        "tone": "danger" if (C.is_manager(staff) or C.is_admin(staff)) and await C.db().orders.count_documents({"status": "new"}) else None},
            "/customers": {"count": await C.db().customer_messages.count_documents({"unread": True})
                           + (await C.db().quotes.count_documents({"approval.state": "pending", "state": {"$in": ["draft", "sent"]}}) if C.is_manager(staff) else 0),
                           "tone": "warn"},
            "/billing": {"count": await C.db().subscription_invoices.count_documents({"status": {"$in": ["waiting", "failed", "check"]}}) if (C.is_manager(staff) or C.is_admin(staff)) else 0,
                         "tone": "warn"}}
    return {k: v for k, v in out.items() if C.can(staff, k.strip("/"))}


async def _ticket(tid: str) -> dict:
    t = await C.db().tickets.find_one({"id": tid}, {"_id": 0})
    if not t:
        raise HTTPException(404, "Ticket not found")
    return t


@router.get("/tickets/{tid}")
async def get_ticket(tid: str, request: Request):
    await C.require_page(request, "tickets")
    t = await _ticket(tid)
    if t.get("unread_staff"):
        await C.db().tickets.update_one({"id": tid}, {"$set": {"unread_staff": False}})
    t["grants"] = await C.db().grants.find({"ticket_id": tid}, {"_id": 0}).sort("created_at", -1).to_list(20)
    t["history"] = await C.db().tickets.find({"platform": t.get("platform"), "customer_id": t.get("customer_id"), "id": {"$ne": tid}},
                                              {"_id": 0, "id": 1, "number": 1, "subject": 1, "status": 1, "created_at": 1}).sort("created_at", -1).to_list(10) \
        if t.get("customer_id") else []
    return t


class StaffTicketIn(BaseModel):
    subject: str = Field(..., min_length=2, max_length=200)
    text: str = Field("", max_length=20000)
    platform: str = ""
    tenant_id: str = ""
    tenant_name: str = ""
    customer_name: str = ""
    customer_email: str = ""
    priority: str = "normal"


@router.post("/tickets")
async def staff_create_ticket(body: StaffTicketIn, request: Request):
    """A ticket made by a colleague, e.g. after a phone call or an email."""
    staff = await C.require_page(request, "tickets")
    p = await I.platform(body.platform) if body.platform else None
    customer = {"platform": body.platform if p else "", "platform_name": (p or {}).get("name", ""), "tenant_id": body.tenant_id[:80],
                "tenant_name": body.tenant_name[:120], "id": "", "name": body.customer_name[:80], "email": body.customer_email[:200]}
    t = await create_ticket(subject=body.subject, text=body.text, by={**staff, "kind": "staff"}, customer=customer, channel="staff",
                            priority=body.priority, assign_to=staff)
    await C.audit(staff, "ticket.created", t["id"])
    return t


class ReplyIn(BaseModel):
    text: str = Field("", max_length=20000)
    internal: bool = False
    attachments: List[dict] = []


async def _own_files(ids: List[dict], by_id: str) -> list:
    out = []
    for a in ids[:10]:
        meta = await C.db().files.find_one({"id": str(a.get("id", "")), "by_id": by_id}, {"_id": 0, "id": 1, "name": 1, "type": 1, "size": 1})
        if meta:
            out.append(meta)
    return out


@router.post("/tickets/{tid}/messages")
async def staff_reply(tid: str, body: ReplyIn, request: Request):
    staff = await C.require_page(request, "tickets")
    t = await _ticket(tid)
    files = await _own_files(body.attachments, staff["id"])
    if not body.text.strip() and not files:
        raise HTTPException(400, "Write a message or attach a file")
    m = await add_message(t, {**staff, "kind": "staff"}, body.text.strip(), body.internal, files)
    if t.get("channel") in ("email", "website") and not body.internal:
        import mail
        if (t.get("mail") or {}).get("last_message_id"):
            err = await mail.send_reply(t, body.text.strip(), files, signer=staff)
        else:      # no mail to answer yet (quote request from koodh.com): a new e-mail to the customer
            err = await mail.start_thread(t, body.text.strip(), files, signer=staff)
        note = f"E-mail sent from {(t.get('mail') or {}).get('mailbox', '')}" if not err else f"E-mail not sent: {err}"
        await C.db().tickets.update_one({"id": tid, "messages.id": m["id"]}, {"$set": {"messages.$.mail": {"sent": not err or err.startswith("Sent"), "note": note}},
                                                                               "$push": {"events": {"at": C.iso(), "by": "Noxdock", "text": note}}})
        m["mail"] = {"sent": not err or err.startswith("Sent"), "note": note}
    if not body.internal and t["status"] == "open":
        await set_status(await _ticket(tid), "in_progress", staff)
    if not t.get("assigned_to") and not body.internal:
        await assign(tid, AssignIn(staff_id=staff["id"]), request)
    return {"message": m}


class StatusIn(BaseModel):
    status: str


@router.put("/tickets/{tid}/status")
async def staff_status(tid: str, body: StatusIn, request: Request):
    staff = await C.require_page(request, "tickets")
    t = await set_status(await _ticket(tid), body.status, staff)
    await C.audit(staff, "ticket.status", tid, status=body.status)
    return {"status": t["status"]}


class AssignIn(BaseModel):
    staff_id: Optional[str] = None


@router.put("/tickets/{tid}/assign")
async def assign(tid: str, body: AssignIn, request: Request):
    staff = await C.require_page(request, "tickets")
    t = await _ticket(tid)
    target = await C.db().staff.find_one({"id": body.staff_id, "disabled": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1, "role": 1, "email": 1, "pages": 1}) if body.staff_id else None
    if body.staff_id and not target:
        raise HTTPException(400, "Unknown colleague")
    if target and not C.can(target, "tickets"):
        raise HTTPException(400, f"{target['name']} can't open Tickets")
    upd = {"assigned_to": target["id"] if target else None, "assigned_name": target["name"] if target else None, "updated_at": C.iso()}
    if target and t["status"] == "open":
        upd["status"] = "in_progress"
    await C.db().tickets.update_one({"id": tid}, {"$set": upd, "$push": {"events": {"at": C.iso(), "by": staff["name"],
                                                                                    "text": f"Assigned to {target['name']}" if target else "Unassigned"}}})
    t = await _ticket(tid)
    from realtime import hub
    await hub.ticket_changed(t, "ticket.updated")
    if target and target["id"] != staff["id"]:
        await hub.to_staff(target["id"], {"t": "notify", "title": f"{staff['name']} gave you #{t['number']}", "body": t["subject"], "ticket": tid})
    return {"assigned_to": upd["assigned_to"], "assigned_name": upd["assigned_name"]}


class PriorityIn(BaseModel):
    priority: str


@router.put("/tickets/{tid}/priority")
async def priority(tid: str, body: PriorityIn, request: Request):
    staff = await C.require_page(request, "tickets")
    if body.priority not in PRIORITIES:
        raise HTTPException(400, "Unknown priority")
    await C.db().tickets.update_one({"id": tid}, {"$set": {"priority": body.priority},
                                                  "$push": {"events": {"at": C.iso(), "by": staff["name"], "text": f"Priority → {body.priority}"}}})
    return {"priority": body.priority}


@router.post("/tickets/{tid}/rights/{pid}")
async def open_rights(tid: str, pid: str, request: Request):
    """Support rights on the customer's platform while this ticket is open: returns the SSO link."""
    staff = await C.require_page(request, "tickets")
    t = await _ticket(tid)
    res = await I.open_grant(t, staff, pid)
    if not t.get("assigned_to"):
        await assign(tid, AssignIn(staff_id=staff["id"]), request)
    return {"url": res["url"], "grant": res["grant"]}


@router.post("/tickets/{tid}/rights/{grant_id}/revoke")
async def revoke_right(tid: str, grant_id: str, request: Request):
    staff = await C.require_page(request, "tickets")
    res = await C.db().grants.update_one({"id": grant_id, "ticket_id": tid, "active": True},
                                         {"$set": {"active": False, "ended_at": C.iso(), "end_reason": f"revoked by {staff['name']}"}})
    if res.modified_count:
        await C.audit(staff, "grant.revoked", tid, grant=grant_id)
    return {"ok": True}


@router.post("/files")
async def staff_upload(request: Request, file: UploadFile = File(...)):
    staff = await C.require_page(request, "tickets", "tasks", "announcements", "customers", "orders")
    return await save_upload(file, {**staff, "kind": "staff"})


@router.get("/files/{fid}")
async def staff_file(fid: str, request: Request):
    await C.require_page(request, "tickets", "tasks", "announcements", "orders", "customers")
    return await file_response(fid)


class SettingsIn(BaseModel):
    auto_assign: Optional[bool] = None
    chat_ring_seconds: Optional[int] = Field(None, ge=20, le=600)
    call_ring_seconds: Optional[int] = Field(None, ge=15, le=300)
    offline_message: Optional[str] = Field(None, max_length=500)


@router.get("/settings")
async def get_settings(request: Request):
    await C.current_staff(request)
    from realtime import ring_settings
    return {**await settings(), **await ring_settings()}


@router.put("/settings")
async def put_settings(body: SettingsIn, request: Request):
    admin = await C.require_admin(request)
    upd = {k: v for k, v in body.model_dump().items() if v is not None}
    await C.db().settings.update_one({"_id": "settings"}, {"$set": upd}, upsert=True)
    await C.audit(admin, "settings.updated", "", **upd)
    return {"ok": True}

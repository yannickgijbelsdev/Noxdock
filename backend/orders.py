"""Orders: a signed quote becomes a special ticket — set it up, keep a work log, then deliver.

* A quote signed in Odoo (quotes.py) makes an order: one checklist item per quote line, the signed PDF attached.
* The Manager is told at once and keeps being told until the order has someone: a pop-up each time they open
  Noxdock, the floating order bubble, and an appointment in their Outlook calendar (next working morning).
* The Manager (or an admin) assigns it to a colleague with a deadline; that colleague gets it in Noxdock and in
  their Outlook calendar (on the deadline).
* Work log: every step is written down (text, minutes spent, files). Status: new → assigned → in progress → ready.
* Deliver: only when every item is ticked off and there is at least one log entry — by the colleague or the Manager.
  The customer can be told (a message through Odoo), and the flow trigger "order_delivered" starts (e.g. invoice it).
* Nothing is deleted: an order can be cancelled by the Manager, with a reason.
Outlook appointments need the Graph application permission Calendars.ReadWrite (without it: everything else works,
and the order says the appointment could not be made).
"""
import logging
from datetime import datetime, timedelta, timezone
from typing import List, Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C

router = APIRouter(prefix="/api", tags=["orders"])
logger = logging.getLogger("noxdock.orders")
STATUSES = ("new", "assigned", "in_progress", "ready", "delivered", "cancelled")
OPEN = ["new", "assigned", "in_progress", "ready"]
BRUSSELS = ZoneInfo("Europe/Brussels")


async def _number() -> int:
    r = await C.db().counters.find_one_and_update({"_id": "order"}, {"$inc": {"n": 1}}, upsert=True, return_document=True)
    return 1000 + int(r["n"])


async def _manager() -> Optional[dict]:
    return await C.db().staff.find_one({"email": C.MANAGER_EMAIL, "disabled": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1, "email": 1, "calendar_email": 1, "calendar_off": 1})


def _log(by: str, text: str, kind: str = "log", minutes: int = 0, files: Optional[list] = None) -> dict:
    return {"id": C.new_id(8), "at": C.iso(), "by": by, "kind": kind, "text": text[:8000], "minutes": int(minutes or 0), "files": files or []}


def next_morning(after: Optional[datetime] = None) -> datetime:
    """Next working day 09:00 in Brussels (today 09:00 if it is still before)."""
    t = (after or C.now()).astimezone(BRUSSELS)
    d = t.replace(hour=9, minute=0, second=0, microsecond=0)
    if t >= d:
        d += timedelta(days=1)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


async def _appointment(staff: Optional[dict], subject: str, start: datetime, body: str) -> Optional[str]:
    """An Outlook appointment in a colleague's own calendar. Returns an error text, or None when made (or not possible)."""
    if not staff or staff.get("calendar_off"):
        return None
    import mail
    s = await mail.mail_settings()
    if not mail.ready(s):
        return "Microsoft 365 is not connected"
    start = start.astimezone(BRUSSELS)
    ev = {"subject": subject[:250], "body": {"contentType": "text", "content": body[:4000]},
          "start": {"dateTime": start.strftime("%Y-%m-%dT%H:%M:%S"), "timeZone": "Romance Standard Time"},
          "end": {"dateTime": (start + timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:%S"), "timeZone": "Romance Standard Time"},
          "showAs": "busy", "isReminderOn": True, "reminderMinutesBeforeStart": 15, "categories": ["Noxdock"]}
    try:
        await mail.graph(s, "POST", f"/users/{staff.get('calendar_email') or staff['email']}/events", json_body=ev)
        return None
    except Exception as e:  # noqa: BLE001
        msg = str(e)
        if "403" in msg or "401" in msg:
            return "No permission to write in Outlook calendars (Graph: Calendars.ReadWrite)"
        return msg[:200]


def _link(o: dict) -> str:
    return f"{C.PUBLIC_URL}/orders/{o['id']}" if C.PUBLIC_URL else f"/orders/{o['id']}"


async def create_from_quote(q: dict, signed_pdf: Optional[dict] = None) -> Optional[dict]:
    """Once per quote."""
    if await C.db().orders.find_one({"quote_id": q["id"]}, {"_id": 1}):
        return None
    o = {"id": C.new_id(), "number": await _number(), "status": "new", "quote_id": q["id"], "quote_name": q["name"], "quote_odoo_id": q["odoo_id"],
         "customer_id": q["customer_id"], "customer_name": q["customer_name"], "amount": q.get("amount"),
         "title": f"{q['customer_name']} — {q['name']}",
         "items": [{"id": C.new_id(8), "name": f"{l['qty']:g} × {l['name']}" if l.get("qty") not in (1, 1.0) else l["name"], "done": False}
                   for l in q.get("lines") or []],
         "files": [signed_pdf] if signed_pdf else [], "assignee_id": None, "assignee_name": None, "due_at": None,
         "logs": [_log("Noxdock", f"Quote {q['name']} signed{' by ' + q['signed_by'] if q.get('signed_by') else ''} — order made", "system")],
         "calendar": {}, "created_at": C.iso(), "updated_at": C.iso()}
    await C.db().orders.insert_one(dict(o))
    o.pop("_id", None)
    m = await _manager()
    if m:
        err = await _appointment(m, f"Order #{o['number']}: {o['title']} — assign it", next_morning(),
                                 f"{o['customer_name']} signed {q['name']}. Assign it to someone who sets it up:\n{_link(o)}\n\n"
                                 + "\n".join(f"- {i['name']}" for i in o["items"]))
        await C.db().orders.update_one({"id": o["id"]}, {"$set": {"calendar.manager": "made" if not err else err}})
        from realtime import hub
        await hub.to_staff(m["id"], {"t": "order.new", "order": {k: o[k] for k in ("id", "number", "title", "customer_name", "amount")}})
    return o


def public(o: dict) -> dict:
    return o


async def _order(oid: str) -> dict:
    o = await C.db().orders.find_one({"id": oid}, {"_id": 0})
    if not o:
        raise HTTPException(404, "Order not found")
    return o


def _can_work(staff: dict, o: dict) -> bool:
    return C.is_manager(staff) or C.is_admin(staff) or staff["id"] == o.get("assignee_id")


async def _push(o: dict, kind: str = "order.updated"):
    from realtime import hub
    await hub.to_all_staff({"t": kind, "order": {k: o.get(k) for k in ("id", "number", "title", "status", "assignee_id", "assignee_name", "customer_id")}})


# ── routes ────────────────────────────────────────────────────────────────
@router.get("/orders")
async def list_orders(request: Request, view: str = "open"):
    staff = await C.require_page(request, "orders")
    f: dict = {}
    if view == "open":
        f["status"] = {"$in": OPEN}
    elif view == "mine":
        f.update(status={"$in": OPEN}, assignee_id=staff["id"])
    elif view == "new":
        f["status"] = "new"
    elif view == "delivered":
        f["status"] = "delivered"
    rows = await C.db().orders.find(f, {"_id": 0, "logs": 0}).sort("created_at", -1).to_list(300)
    counts = {"new": await C.db().orders.count_documents({"status": "new"}),
              "mine": await C.db().orders.count_documents({"status": {"$in": OPEN}, "assignee_id": staff["id"]}),
              "open": await C.db().orders.count_documents({"status": {"$in": OPEN}})}
    return {"orders": rows, "counts": counts}


@router.get("/orders/{oid}")
async def get_order(oid: str, request: Request):
    await C.require_page(request, "orders")
    return await _order(oid)


@router.get("/order-bubble")
async def bubble(request: Request):
    """What the floating bubble and the sign-in pop-up show: new orders for the Manager, your own open ones."""
    staff = await C.current_staff(request)
    if not C.can(staff, "orders"):
        return {"new": [], "mine": []}
    fields = {"_id": 0, "id": 1, "number": 1, "title": 1, "customer_name": 1, "amount": 1, "status": 1, "due_at": 1, "created_at": 1, "items": 1}
    new = await C.db().orders.find({"status": "new"}, fields).sort("created_at", 1).to_list(50) if (C.is_manager(staff) or C.is_admin(staff)) else []
    mine = await C.db().orders.find({"status": {"$in": ["assigned", "in_progress", "ready"]}, "assignee_id": staff["id"]}, fields).sort("due_at", 1).to_list(50)
    return {"new": new, "mine": mine, "manager": C.is_manager(staff)}


class AssignIn(BaseModel):
    staff_id: str = Field(max_length=40)
    due_at: Optional[str] = Field(None, max_length=40)     # ISO date or datetime
    note: str = Field("", max_length=2000)


@router.put("/orders/{oid}/assign")
async def assign(oid: str, body: AssignIn, request: Request):
    staff = await C.require_page(request, "orders")
    if not (C.is_manager(staff) or C.is_admin(staff)):
        raise HTTPException(403, "The Manager (or an admin) assigns orders")
    o = await _order(oid)
    if o["status"] in ("delivered", "cancelled"):
        raise HTTPException(409, f"Order #{o['number']} is {o['status']}")
    who = await C.db().staff.find_one({"id": body.staff_id, "disabled": {"$ne": True}}, {"_id": 0})
    if not who:
        raise HTTPException(400, "Unknown colleague")
    if not C.can(who, "orders"):
        raise HTTPException(400, f"{who['name']} can't open Orders")
    due = None
    if body.due_at:
        try:
            d = datetime.fromisoformat(body.due_at.replace("Z", "+00:00"))
            if d.tzinfo is None:
                d = d.replace(hour=9 if (d.hour, d.minute) == (0, 0) else d.hour, tzinfo=BRUSSELS)
            due = d.astimezone(timezone.utc)
        except ValueError:
            raise HTTPException(400, "That is not a date")
    text = f"Assigned to {who['name']}" + (f", due {due.astimezone(BRUSSELS).strftime('%d/%m %H:%M')}" if due else "") + (f" — {body.note.strip()}" if body.note.strip() else "")
    upd = {"assignee_id": who["id"], "assignee_name": who["name"], "due_at": C.iso(due) if due else None, "updated_at": C.iso(),
           "status": "assigned" if o["status"] == "new" else o["status"]}
    err = await _appointment(who, f"Order #{o['number']}: {o['title']}", due or next_morning(),
                             f"Set up and deliver for {o['customer_name']}:\n" + "\n".join(f"- {i['name']}" for i in o["items"])
                             + (f"\n\n{body.note.strip()}" if body.note.strip() else "") + f"\n\n{_link(o)}")
    upd["calendar.assignee"] = "made" if not err else err
    await C.db().orders.update_one({"id": oid}, {"$set": upd, "$push": {"logs": _log(staff["name"], text, "status")}})
    await C.audit(staff, "order.assigned", f"#{o['number']}", to=who["name"])
    o = await _order(oid)
    from realtime import hub
    await hub.to_staff(who["id"], {"t": "order.assigned", "order": {k: o[k] for k in ("id", "number", "title", "due_at")}, "by": staff["name"]})
    await _push(o)
    return o


class LogIn(BaseModel):
    text: str = Field(min_length=1, max_length=8000)
    minutes: int = Field(0, ge=0, le=24 * 60)
    files: List[str] = Field(default_factory=list, max_length=10)


@router.post("/orders/{oid}/logs")
async def add_log(oid: str, body: LogIn, request: Request):
    staff = await C.require_page(request, "orders")
    o = await _order(oid)
    if not _can_work(staff, o):
        raise HTTPException(403, "Only the colleague who has this order (or the Manager) writes in its log")
    if o["status"] in ("delivered", "cancelled"):
        raise HTTPException(409, f"Order #{o['number']} is {o['status']}")
    files = [f for f in [await C.db().files.find_one({"id": x}, {"_id": 0, "id": 1, "name": 1, "type": 1, "size": 1}) for x in body.files] if f]
    entry = _log(staff["name"], body.text.strip(), "log", body.minutes, files)
    upd = {"updated_at": C.iso()}
    if o["status"] == "assigned":
        upd["status"] = "in_progress"
    await C.db().orders.update_one({"id": oid}, {"$set": upd, "$push": {"logs": entry}})
    o = await _order(oid)
    await _push(o)
    return o


class ItemIn(BaseModel):
    done: bool


@router.put("/orders/{oid}/items/{iid}")
async def tick(oid: str, iid: str, body: ItemIn, request: Request):
    staff = await C.require_page(request, "orders")
    o = await _order(oid)
    if not _can_work(staff, o) or o["status"] in ("delivered", "cancelled", "new"):
        raise HTTPException(403 if not _can_work(staff, o) else 409, "Not now")
    item = next((i for i in o["items"] if i["id"] == iid), None)
    if not item:
        raise HTTPException(404, "Not found")
    await C.db().orders.update_one({"id": oid, "items.id": iid}, {"$set": {"items.$.done": body.done, "items.$.done_by": staff["name"] if body.done else None,
                                                                        "items.$.done_at": C.iso() if body.done else None, "updated_at": C.iso()},
                                                               "$push": {"logs": _log(staff["name"], f"{'✓' if body.done else '↺'} {item['name']}", "check")}})
    o = await _order(oid)
    await _push(o)
    return o


class StatusIn(BaseModel):
    status: str
    reason: str = Field("", max_length=2000)


@router.put("/orders/{oid}/status")
async def set_status(oid: str, body: StatusIn, request: Request):
    """in_progress / ready by the colleague; cancelled by the Manager (with a reason). Delivered has its own route."""
    staff = await C.require_page(request, "orders")
    o = await _order(oid)
    if body.status == "cancelled":
        if not C.is_manager(staff):
            raise HTTPException(403, "Only the Manager cancels an order")
        if not body.reason.strip():
            raise HTTPException(400, "Say why it is cancelled")
    elif body.status not in ("in_progress", "ready") or not _can_work(staff, o):
        raise HTTPException(403, "Not allowed")
    if o["status"] in ("delivered", "cancelled") or (o["status"] == "new" and body.status != "cancelled"):
        raise HTTPException(409, "Assign the order first" if o["status"] == "new" else f"Order #{o['number']} is {o['status']}")
    label = {"in_progress": "In progress", "ready": "Ready to deliver", "cancelled": "Cancelled"}[body.status]
    await C.db().orders.update_one({"id": oid}, {"$set": {"status": body.status, "updated_at": C.iso()},
                                                 "$push": {"logs": _log(staff["name"], label + (f" — {body.reason.strip()}" if body.reason.strip() else ""), "status")}})
    await C.audit(staff, f"order.{body.status}", f"#{o['number']}")
    o = await _order(oid)
    await _push(o)
    return o


class DeliverIn(BaseModel):
    note: str = Field(min_length=3, max_length=4000)          # what was delivered — goes in the log
    tell_customer: bool = False
    message: str = Field("", max_length=8000)                  # the message to the customer (through Odoo)


@router.post("/orders/{oid}/deliver")
async def deliver(oid: str, body: DeliverIn, request: Request):
    staff = await C.require_page(request, "orders")
    o = await _order(oid)
    if not _can_work(staff, o):
        raise HTTPException(403, "Only the colleague who has this order (or the Manager) delivers it")
    if o["status"] in ("new", "delivered", "cancelled"):
        raise HTTPException(409, "Assign the order first" if o["status"] == "new" else f"Order #{o['number']} is {o['status']}")
    left = [i["name"] for i in o["items"] if not i.get("done")]
    if left:
        raise HTTPException(409, "Not everything is ticked off yet: " + ", ".join(left))
    if not any(e["kind"] == "log" for e in o["logs"]):
        raise HTTPException(409, "Write in the work log what was done before delivering")
    told = None
    if body.tell_customer:
        if not body.message.strip():
            raise HTTPException(400, "Write the message for the customer")
        c = await C.db().customers.find_one({"id": o["customer_id"]}, {"_id": 0})
        import conversations
        import quotes
        try:
            m = await conversations.post(c, thread=o["quote_id"], text=body.message.strip(), by=staff)
            told = m["thread"]
        except (HTTPException, quotes.QuoteError) as e:
            raise HTTPException(502, f"Not delivered — the message to the customer failed: {getattr(e, 'detail', e)}")
    spent = sum(e.get("minutes") or 0 for e in o["logs"])
    await C.db().orders.update_one({"id": oid}, {"$set": {"status": "delivered", "delivered_at": C.iso(), "delivered_by": staff["name"], "updated_at": C.iso(),
                                                          "delivery_note": body.note.strip(), "minutes_total": spent},
                                                 "$push": {"logs": _log(staff["name"], "Delivered — " + body.note.strip() + (f" (customer told on {told})" if told else ""), "status")}})
    await C.audit(staff, "order.delivered", f"#{o['number']}", customer=o["customer_name"], minutes=spent)
    o = await _order(oid)
    await _push(o, "order.delivered")
    import flows
    flows.fire_later("order_delivered", {"order": {k: o.get(k) for k in ("id", "number", "title", "quote_id", "quote_name", "customer_id", "customer_name", "amount",
                                                                         "assignee_name", "delivered_by", "delivery_note", "minutes_total")},
                                         "customer": {"id": o["customer_id"], "name": o["customer_name"]}, "quote": {"id": o["quote_id"], "name": o["quote_name"]}})
    return o

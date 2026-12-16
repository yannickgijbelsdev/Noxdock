"""Public widget API: what a customer of Clara / Clara Campaigns / VDC sees of Koodh Support.

Authorization: Bearer <customer token signed by the platform> (see integrations.py). A customer
only ever sees their own tickets on their own platform, never internal notes or colleagues.
The widget page itself (/widget) is shown by the platform in an iframe; the token travels in the
URL fragment, so it never reaches a server log.
"""
from datetime import timedelta
from typing import List

from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field

import core as C
import integrations as I
import tickets as T
from files import file_response, save_upload
from realtime import hub, ring_settings

router = APIRouter(prefix="/api/widget", tags=["widget"])
MAX_REPLIES_HOUR = 60                        # per customer: messages on tickets
MAX_UPLOADS_HOUR = 30                        # per customer: files
MAX_UPLOAD_BYTES_DAY = 300 * 1024 * 1024     # per customer: bytes uploaded in 24 hours


async def customer(request: Request) -> dict:
    auth = request.headers.get("authorization", "")
    if not auth.lower().startswith("bearer "):
        raise HTTPException(401, "Support token required")
    return await I.customer_from_token(auth[7:].strip())


def _mine(c: dict) -> dict:
    return {"platform": c["platform"], "customer_id": c["id"]}


def _key(c: dict) -> str:
    """A customer id is only unique within its platform."""
    return f"{c['platform']}:{c['id']}"


@router.get("/me")
async def me(request: Request):
    c = await customer(request)
    rs = await ring_settings()
    unread = await C.db().tickets.count_documents({**_mine(c), "unread_customer": True})
    ann = await C.db().announcements.find({"active": True, "platforms": {"$in": [c["platform"], "all"]}}, {"_id": 0}).sort("created_at", -1).to_list(5)
    return {"customer": {k: c[k] for k in ("name", "email", "tenant_name", "platform_name")},
            "available": {"chat": bool(await hub.available("chat", c["platform"])), "calls": bool(await hub.available("calls", c["platform"])),
                          "tickets": True},
            "unread": unread, "announcements": ann, "offline_message": rs["offline_message"]}


@router.get("/tickets")
async def my_tickets(request: Request):
    c = await customer(request)
    rows = await C.db().tickets.find(_mine(c), {"_id": 0}).sort("updated_at", -1).to_list(100)
    return {"tickets": [{k: v for k, v in T.customer_view(t).items() if k != "messages"} for t in rows]}


class NewTicket(BaseModel):
    subject: str = Field(..., min_length=3, max_length=200)
    text: str = Field(..., min_length=3, max_length=20000)
    priority: str = "normal"
    page_url: str = Field("", max_length=300)
    diagnostics: dict = {}
    attachments: List[dict] = []


@router.post("/tickets")
async def new_ticket(body: NewTicket, request: Request):
    c = await customer(request)
    recent = await C.db().tickets.count_documents({**_mine(c), "created_at": {"$gt": C.iso(C.now() - timedelta(hours=1))}})
    if recent >= 10:
        raise HTTPException(429, "You opened many tickets in the last hour — add to an existing one, or try again later")
    files = await T._own_files(body.attachments, _key(c))
    diag = body.diagnostics if body.diagnostics and len(str(body.diagnostics)) < 400_000 else None
    t = await T.create_ticket(subject=body.subject, text=body.text, by=c, customer=c, channel="ticket",
                              priority=body.priority if body.priority in ("low", "normal", "high") else "normal",
                              page_url=body.page_url, diagnostics=diag, attachments=files)
    return T.customer_view(t)


async def _own(c: dict, tid: str) -> dict:
    t = await C.db().tickets.find_one({"id": tid, **_mine(c)}, {"_id": 0})
    if not t:
        raise HTTPException(404, "Ticket not found")
    return t


@router.get("/tickets/{tid}")
async def my_ticket(tid: str, request: Request):
    c = await customer(request)
    t = await _own(c, tid)
    if t.get("unread_customer"):
        await C.db().tickets.update_one({"id": tid}, {"$set": {"unread_customer": False}})
    return T.customer_view(t)


class Reply(BaseModel):
    text: str = Field("", max_length=20000)
    attachments: List[dict] = []


@router.post("/tickets/{tid}/messages")
async def reply(tid: str, body: Reply, request: Request):
    c = await customer(request)
    t = await _own(c, tid)
    if t["status"] == "closed":
        raise HTTPException(400, "This ticket is closed — open a new one")
    since = C.iso(C.now() - timedelta(hours=1))
    mine = await C.db().tickets.aggregate([{"$match": _mine(c)}, {"$unwind": "$messages"},
                                           {"$match": {"messages.by_kind": "customer", "messages.at": {"$gt": since}}}, {"$count": "n"}]).to_list(1)
    if (mine[0]["n"] if mine else 0) >= MAX_REPLIES_HOUR:
        raise HTTPException(429, "You sent many messages in the last hour — try again a bit later")
    files = await T._own_files(body.attachments, _key(c))
    if not body.text.strip() and not files:
        raise HTTPException(400, "Write a message or attach a file")
    m = await T.add_message(t, c, body.text.strip(), attachments=files)
    return {k: m[k] for k in ("id", "by_kind", "by_name", "text", "attachments", "at")}


@router.post("/tickets/{tid}/solved")
async def mark_solved(tid: str, request: Request):
    c = await customer(request)
    t = await _own(c, tid)
    await T.set_status(t, "solved", c)
    return {"ok": True}


@router.post("/files")
async def upload(request: Request, file: UploadFile = File(...)):
    c = await customer(request)
    key = _key(c)
    hour = await C.db().files.count_documents({"by_id": key, "by_kind": "customer", "at": {"$gt": C.iso(C.now() - timedelta(hours=1))}})
    if hour >= MAX_UPLOADS_HOUR:
        raise HTTPException(429, "You uploaded many files in the last hour — try again later")
    day = await C.db().files.aggregate([{"$match": {"by_id": key, "by_kind": "customer", "at": {"$gt": C.iso(C.now() - timedelta(days=1))}}},
                                        {"$group": {"_id": None, "b": {"$sum": "$size"}}}]).to_list(1)
    if (day[0]["b"] if day else 0) >= MAX_UPLOAD_BYTES_DAY:
        raise HTTPException(429, "You reached today's upload limit — try again tomorrow, or send a link")
    return await save_upload(file, {**c, "id": key})


@router.get("/files/{fid}")
async def get_file(fid: str, request: Request):
    """Only files on this customer's own tickets."""
    c = await customer(request)
    if not await C.db().tickets.find_one({**_mine(c), "messages": {"$elemMatch": {"internal": False, "attachments.id": fid}}}, {"_id": 1}):
        meta = await C.db().files.find_one({"id": fid, "by_id": _key(c), "by_kind": "customer"}, {"_id": 1})
        if not meta:
            raise HTTPException(404, "File not found")
    return await file_response(fid)

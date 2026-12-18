"""Talking with a customer from Noxdock — and the same conversation in Odoo.

A message from Noxdock is posted in Odoo's chatter (message_post) on the customer's contact, on one of their quotes or
on one of their invoices. Odoo e-mails it to the customer; their reply comes back to that same record in Odoo, and
Noxdock picks it up from there. So Odoo keeps the whole conversation, and Noxdock shows it next to the customer.

* Threads: the customer (res.partner), each quote (sale.order) and each invoice that was sent (account.move).
* Noxdock follows a thread for 90 days after the last message; quotes are followed by quotes.py.
* An internal note can also be written: it stays in Odoo's chatter as a note and never reaches the customer.
* A reply from the customer is unread in Noxdock until someone opens the customer, and starts the flow trigger
  customer_replied (on a quote: quote_replied).
"""
import base64
import html
import logging
import re
from datetime import timedelta
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C

router = APIRouter(prefix="/api", tags=["conversations"])
logger = logging.getLogger("noxdock.conv")
FOLLOW_DAYS = 90
MODELS = {"res.partner": "customer", "sale.order": "quote", "account.move": "invoice"}


_QUOTE = re.compile(r'(?is)<[^>]*(id="divRplyFwdMsg"|data-o-mail-quote|class="gmail_quote|id="appendonsend")|<blockquote\b')


def without_quote(body: str) -> str:
    """A reply minus the earlier mail it quotes (Outlook, Gmail, Odoo mark where that starts) — when something is left."""
    m = _QUOTE.search(body or "")
    if m and plain(body[:m.start()]):
        return body[:m.start()]
    return body or ""


def plain(body: str) -> str:
    t = re.sub(r"<br\s*/?>|</p>|</div>|</li>", "\n", body or "", flags=re.I)
    t = html.unescape(re.sub(r"<[^>]+>", "", t))
    return re.sub(r"\n{3,}", "\n\n", t).strip()[:8000]


def as_html(text: str) -> str:
    return "<p>" + "<br/>".join(html.escape(line) for line in text.strip().split("\n")) + "</p>"


async def _call(model, method, args, kw=None):
    import quotes
    return await quotes._call(model, method, args, kw)


async def _partners(partner_id: int) -> set:
    ids = {partner_id}
    try:
        ids |= set(await _call("res.partner", "search", [[["commercial_partner_id", "=", partner_id]]]) or [])
    except Exception:  # noqa: BLE001
        pass
    return ids


async def track(customer_id: str, model: str, res_id: int, label: str):
    """Follow a thread (again) for FOLLOW_DAYS."""
    await C.db().threads.update_one({"customer_id": customer_id, "model": model, "res_id": res_id},
                                    {"$set": {"label": label, "until": C.iso(C.now() + timedelta(days=FOLLOW_DAYS))},
                                     "$setOnInsert": {"id": C.new_id(), "created_at": C.iso()}}, upsert=True)


async def pull(customer: dict, model: str, res_id: int, label: str) -> List[dict]:
    """New messages of one Odoo record → Noxdock. Returns the new ones from the customer."""
    from quotes import _attachment
    partners = await _partners(customer["odoo_partner_id"])
    rows = await _call("mail.message", "search_read", [[["model", "=", model], ["res_id", "=", res_id], ["message_type", "in", ["email", "comment"]]]],
                       {"fields": ["id", "date", "author_id", "body", "attachment_ids", "subtype_id", "message_type"], "order": "id asc", "limit": 200})
    known = {m["odoo_id"] for m in await C.db().customer_messages.find({"model": model, "res_id": res_id}, {"_id": 0, "odoo_id": 1}).to_list(1000)}
    new_in = []
    for m in rows or []:
        if m["id"] in known:
            continue
        author = m.get("author_id") or [None, ""]
        incoming = author[0] in partners
        note = "note" in str((m.get("subtype_id") or [None, ""])[1]).lower()
        files = []
        if incoming:
            files = [f for f in [await _attachment(a, {"kind": "customer", "id": customer["id"]}) for a in (m.get("attachment_ids") or [])[:10]] if f]
        doc = {"id": C.new_id(), "odoo_id": m["id"], "customer_id": customer["id"], "model": model, "res_id": res_id, "thread": label,
               "direction": "in" if incoming else "out", "note": note, "author": author[1] or "", "text": plain(without_quote(m.get("body") or "") if incoming else m.get("body") or ""),
               "files": files, "at": (m["date"].replace(" ", "T") + "Z") if m.get("date") else C.iso(), "unread": incoming}
        if not doc["text"] and not files:
            continue    # tracking messages ("Quotation sent", stage changes) without text
        await C.db().customer_messages.update_one({"odoo_id": m["id"]}, {"$setOnInsert": doc}, upsert=True)
        if incoming:
            new_in.append(doc)
            await track(customer["id"], model, res_id, label)
    return new_in


async def announce(customer: dict, msg: dict):
    from realtime import hub
    await hub.to_all_staff({"t": "customer.message", "customer": customer["name"], "customer_id": customer["id"], "thread": msg["thread"],
                            "text": msg["text"][:300]})


async def follow_all() -> int:
    """Threads other than quotes (quotes.py follows those, with their signature)."""
    n = 0
    import flows
    from odoo import _public_customer
    for t in await C.db().threads.find({"until": {"$gte": C.iso()}, "model": {"$ne": "sale.order"}}, {"_id": 0}).to_list(1000):
        c = await C.db().customers.find_one({"id": t["customer_id"]}, {"_id": 0})
        if not c or not c.get("odoo_partner_id"):
            continue
        try:
            new = await pull(c, t["model"], t["res_id"], t["label"])
        except Exception as e:  # noqa: BLE001
            logger.warning("thread %s %s: %s", t["model"], t["res_id"], e)
            continue
        for m in new:
            n += 1
            await announce(c, m)
            await flows.fire("customer_replied", {"customer": _public_customer(c), "message": {k: m[k] for k in ("thread", "author", "text", "files", "at")}})
    return n


async def _author_partner(staff: dict) -> Optional[int]:
    """The colleague's own Odoo user, so the customer sees their name (else the Noxdock API user)."""
    try:
        rows = await _call("res.users", "search_read", [[["login", "=ilike", staff["email"]]]], {"fields": ["partner_id"], "limit": 1})
        return rows[0]["partner_id"][0] if rows else None
    except Exception:  # noqa: BLE001
        return None


async def post(customer: dict, *, thread: str, text: str, by: dict, note: bool = False, file_ids: Optional[list] = None, subject: str = "") -> dict:
    """Post in Odoo (e-mailed to the customer unless it is a note) and keep it in Noxdock."""
    from files import read_bytes
    if not customer.get("odoo_partner_id"):
        raise HTTPException(400, f"{customer['name']} is not in Odoo yet")
    model, res_id, label = await thread_of(customer, thread)
    attachments = []
    for fid in (file_ids or [])[:10]:
        meta = await C.db().files.find_one({"id": fid}, {"_id": 0})
        if not meta:
            continue
        aid = await _call("ir.attachment", "create", [{"name": meta["name"], "datas": base64.b64encode(await read_bytes(fid)).decode(),
                                                      "res_model": model, "res_id": res_id, "mimetype": meta["type"]}])
        attachments.append(aid if isinstance(aid, int) else aid[0])
    # a colleague signs with their name; Noxdock itself (payment rules, flows) doesn't add a signature
    sig = None
    if not note:
        import xink
        # a colleague: their own Xink signature; Noxdock itself (payment rules, flows): the signature set for automatic mails
        sig = await xink.signature_html(by["email"]) if by.get("email") else await xink.auto_signature_html()
    if sig:
        from templates import drop_closing
        text = drop_closing(text)                          # "Met vriendelijke groeten, …" — the signature says it
        body = as_html(text) + f'<div class="nx-signature">{sig}</div>'
    elif note or not by.get("email"):
        body = as_html(text)
    else:
        body = as_html(text + f"\n\n{by['name']}\nKoodh Support")
    kw = {"body": body, "message_type": "comment", "subtype_xmlid": "mail.mt_note" if note else "mail.mt_comment", "attachment_ids": attachments}
    if not note:
        kw["partner_ids"] = [customer["odoo_partner_id"]]
    if subject and not note:
        kw["subject"] = subject[:200]
    author = await _author_partner(by) if by.get("email") else None
    if author:
        kw["author_id"] = author
    # Odoo 17.2+ escapes a body posted over RPC unless it is told the body is HTML (else the customer sees "<p>…<br/>")
    try:
        # with a Xink signature, Odoo's own "-- Koodh" user signature stays off
        extra = {"body_is_html": True, **({"email_add_signature": False} if sig else {})}
        mid = await _call(model, "message_post", [[res_id]], {**kw, **extra})
    except Exception as e:  # noqa: BLE001 — QuoteError from Odoo
        if "email_add_signature" in str(e):
            mid = await _call(model, "message_post", [[res_id]], {**kw, "body_is_html": True})
        elif "body_is_html" in str(e):
            mid = await _call(model, "message_post", [[res_id]], kw)    # older Odoo: no such argument, and it takes HTML as is
        else:
            raise
    mid = mid if isinstance(mid, int) else (mid[0] if isinstance(mid, list) and mid else None)
    files = [await C.db().files.find_one({"id": f}, {"_id": 0, "id": 1, "name": 1, "type": 1, "size": 1}) for f in (file_ids or [])[:10]]
    doc = {"id": C.new_id(), "odoo_id": mid or ("nx-" + C.new_id(8)), "customer_id": customer["id"], "model": model, "res_id": res_id, "thread": label,
           "direction": "out", "note": note, "author": by["name"], "text": text.strip()[:8000], "files": [f for f in files if f], "at": C.iso(), "unread": False}
    await C.db().customer_messages.insert_one(dict(doc))
    await track(customer["id"], model, res_id, label)
    doc.pop("_id", None)
    return doc


async def thread_of(customer: dict, thread: str):
    """'customer', a quote id/name or 'invoice:<odoo id>' → (model, res_id, label)."""
    if not thread or thread == "customer":
        return "res.partner", customer["odoo_partner_id"], "Customer"
    if thread.startswith("invoice:"):
        inv = await C.db().invoices.find_one({"odoo_id": int(thread.split(":", 1)[1]), "customer_id": customer["id"]}, {"_id": 0})
        made = None if inv else await C.db().made_invoices.find_one({"odoo_id": int(thread.split(":", 1)[1]), "customer_id": customer["id"]}, {"_id": 0})
        if not inv and not made:
            raise HTTPException(400, "Unknown invoice for this customer")
        return "account.move", int(thread.split(":", 1)[1]), (inv or made).get("number") or "Invoice"
    q = await C.db().quotes.find_one({"$or": [{"id": thread}, {"name": thread}], "customer_id": customer["id"]}, {"_id": 0})
    if not q:
        raise HTTPException(400, "Unknown quote for this customer")
    return "sale.order", q["odoo_id"], q["name"]


async def refresh(cid: str):
    """Opening a customer fetches their newest replies right away (the contact itself and its followed invoices),
    instead of waiting for the next round of the loop. Never fails the page."""
    import asyncio
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0})
    if not c or not c.get("odoo_partner_id"):
        return
    todo = {("res.partner", c["odoo_partner_id"]): "Customer"}
    for t in await C.db().threads.find({"customer_id": cid, "until": {"$gte": C.iso()}, "model": {"$ne": "sale.order"}}, {"_id": 0}).to_list(50):
        todo[(t["model"], t["res_id"])] = t["label"]      # quotes stay with quotes.py: their replies start the quote flows
    import flows
    from odoo import _public_customer

    async def run():
        for (model, res_id), label in todo.items():
            try:
                for m in await pull(c, model, res_id, label):
                    await announce(c, m)
                    await flows.fire("customer_replied", {"customer": _public_customer(c), "message": {k: m[k] for k in ("thread", "author", "text", "files", "at")}})
            except Exception as e:  # noqa: BLE001
                logger.warning("refresh %s %s: %s", model, res_id, e)
    try:
        await asyncio.wait_for(run(), timeout=8)
    except asyncio.TimeoutError:
        pass


# ── routes ────────────────────────────────────────────────────────────────
@router.get("/customers/{cid}/conversation")
async def conversation(cid: str, request: Request):
    await C.require_page(request, "customers")
    await refresh(cid)
    rows = await C.db().customer_messages.find({"customer_id": cid}, {"_id": 0}).sort("at", 1).to_list(1000)
    await C.db().customer_messages.update_many({"customer_id": cid, "unread": True}, {"$set": {"unread": False}})
    threads = [{"id": "customer", "label": "Customer"}]
    for q in await C.db().quotes.find({"customer_id": cid}, {"_id": 0, "id": 1, "name": 1}).sort("created_at", -1).to_list(50):
        threads.append({"id": q["id"], "label": q["name"]})
    for i in await C.db().invoices.find({"customer_id": cid, "kind": "invoice"}, {"_id": 0, "odoo_id": 1, "number": 1}).sort("date", -1).to_list(20):
        threads.append({"id": f"invoice:{i['odoo_id']}", "label": i["number"]})
    return {"messages": rows, "threads": threads}


class MessageIn(BaseModel):
    thread: str = Field("customer", max_length=60)
    text: str = Field(min_length=1, max_length=8000)
    note: bool = False
    files: List[str] = Field(default_factory=list, max_length=10)


@router.post("/customers/{cid}/messages")
async def send_message(cid: str, body: MessageIn, request: Request):
    staff = await C.require_page(request, "customers")
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0})
    if not c:
        raise HTTPException(404, "Not found")
    import quotes
    try:
        doc = await post(c, thread=body.thread, text=body.text, by=staff, note=body.note, file_ids=body.files)
    except quotes.QuoteError as e:
        raise HTTPException(502, f"Odoo: {e}")
    await C.audit(staff, "customer.note" if body.note else "customer.message", c["name"], thread=doc["thread"])
    return doc

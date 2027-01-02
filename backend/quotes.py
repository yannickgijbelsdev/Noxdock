"""Quotes and invoices through Odoo, for flows (and visible on the customer in Noxdock).

* Quote = Odoo sale.order. Noxdock makes it with the customer's Odoo contact and the chosen products, and can send it
  with Odoo's own e-mail template (PDF attached, link to sign online in Odoo's customer portal).
* Noxdock follows every quote it made: the state in Odoo, the customer's replies (e-mails and portal messages on the
  quote, with their attachments) and — once signed — the signed PDF. Replies and files are kept in Noxdock.
  Each change fires a flow trigger: quote_signed, quote_replied, quote_cancelled.
* Invoice = Odoo account.move (out_invoice): made from a signed quote, or straight from products for a customer;
  posted and sent with Odoo's invoice template. A paid invoice fires invoice_paid (see odoo.sync_invoices).

Sending anything to a customer is, in a flow, an "ask" step by default: an admin approves it unless the block was
set to send automatically.

Every quote needs the Manager's approval before it can be sent — whoever or whatever made it. Sending checks it at
that moment; a flow waits for it and goes on by itself once the Manager approved. When the amount changes in Odoo
after the approval, it has to be approved again. A quote sent from Odoo itself without approval is flagged.
"""
import base64
import html
import logging
import re
from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, HTTPException, Request

import core as C

router = APIRouter(prefix="/api", tags=["quotes"])
logger = logging.getLogger("noxdock.quotes")
QUOTE_FIELDS = ["id", "name", "state", "amount_total", "amount_untaxed", "currency_id", "validity_date", "signed_by", "signed_on",
                "partner_id", "invoice_ids", "date_order"]
TEMPLATES = {"sale.order": ("sale", "email_template_edi_sale"), "account.move": ("account", "email_template_edi_invoice")}
STATE = {"draft": "draft", "sent": "sent", "sale": "signed", "done": "signed", "cancel": "cancelled"}


class QuoteError(RuntimeError):
    pass


async def _s() -> dict:
    import odoo
    s = await odoo.odoo_settings()
    if not odoo.ready(s):
        raise QuoteError("Odoo is not connected (Settings → Odoo)")
    return s


async def _call(model: str, method: str, args: list, kw: Optional[dict] = None):
    import odoo
    try:
        return await odoo.call(await _s(), model, method, args, kw)
    except odoo.OdooError as e:
        raise QuoteError(str(e))


def _id(v) -> int:
    return v[0] if isinstance(v, list) else int(v)


def _plain(body: str) -> str:
    t = re.sub(r"<br\s*/?>|</p>|</div>", "\n", body or "", flags=re.I)
    t = html.unescape(re.sub(r"<[^>]+>", "", t))
    return re.sub(r"\n{3,}", "\n\n", t).strip()[:8000]


async def _customer(cid: str) -> dict:
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0})
    if not c:
        raise QuoteError("Unknown customer")
    if not c.get("odoo_partner_id"):
        raise QuoteError(f"{c['name']} is not in Odoo yet")
    return c


async def _lines(products: list) -> list:
    """[{odoo_id, qty, price?, text?}] → order lines, only products Noxdock knows from Odoo."""
    out = []
    for p in products or []:
        pid = int(p.get("odoo_id") or 0)
        qty = float(p.get("qty") or 1)
        if pid <= 0 or qty <= 0:
            continue
        if not await C.db().products.find_one({"odoo_id": pid}):
            raise QuoteError(f"Product {pid} is not in Odoo's product list")
        out.append((pid, qty, p.get("price"), str(p.get("text") or "")[:2000]))
    if not out:
        raise QuoteError("No products chosen")
    return out


def _own(price, text: str) -> dict:
    """What differs from the product in Odoo: another price, another description."""
    return {**({"price_unit": float(price)} if price is not None else {}), **({"name": text} if text else {})}


# ── quotes ────────────────────────────────────────────────────────────────
async def create_quote(cid: str, products: list, by: str, validity_days: int = 30, note: str = "", ask: bool = True) -> dict:
    c = await _customer(cid)
    lines = await _lines(products)
    vals = {"partner_id": c["odoo_partner_id"], "order_line": [[0, 0, {"product_id": pid, "product_uom_qty": qty, **_own(price, text)}] for pid, qty, price, text in lines]}
    if validity_days:
        vals["validity_date"] = (C.now() + timedelta(days=int(validity_days))).strftime("%Y-%m-%d")
    if note:
        vals["note"] = note[:4000]
    oid = _id(await _call("sale.order", "create", [vals]))
    o = (await _call("sale.order", "read", [[oid]], {"fields": QUOTE_FIELDS}))[0]
    names = {p["odoo_id"]: p for p in await C.db().products.find({"odoo_id": {"$in": [pid for pid, *_ in lines]}}, {"_id": 0}).to_list(200)}
    q = {"id": C.new_id(), "odoo_id": oid, "name": o.get("name"), "customer_id": cid, "customer_name": c["name"], "partner_id": c["odoo_partner_id"],
         "lines": [{"odoo_id": pid, "name": names.get(pid, {}).get("name", str(pid)), "qty": qty, "price": price if price is not None else names.get(pid, {}).get("price")}
                   for pid, qty, price, _ in lines],
         "amount": o.get("amount_total") or 0, "currency": (o.get("currency_id") or [None, "EUR"])[1], "state": STATE.get(o.get("state"), "draft"),
         "validity": o.get("validity_date") or None, "signed_by": None, "signed_on": None, "sent_at": None, "messages": [], "files": [],
         "seen_message_ids": [], "invoice_ids": [], "created_by": by, "created_at": C.iso(), "updated_at": C.iso(),
         "approval": {"state": "pending", "amount": o.get("amount_total") or 0, "asked_at": C.iso()}}
    await C.db().quotes.insert_one(dict(q))
    if ask:          # not when the Manager makes and sends it at once
        await ask_manager(q, "new")
    import conversations
    await conversations.track(cid, "sale.order", oid, q["name"])
    return public(q)


async def _template(model: str) -> int:
    module, name = TEMPLATES[model]
    rows = await _call("ir.model.data", "search_read", [[["module", "=", module], ["name", "=", name], ["model", "=", "mail.template"]]],
                       {"fields": ["res_id"], "limit": 1})
    if not rows:
        raise QuoteError(f"Odoo's e-mail template {module}.{name} is missing")
    return rows[0]["res_id"]


async def _send(model: str, rid: int):
    """Odoo's own e-mail composer with the standard template: Odoo renders the PDF, sends it and logs it on the record."""
    ctx = {"default_model": model, "default_res_ids": [rid], "default_res_id": rid, "default_template_id": await _template(model),
           "default_composition_mode": "comment", "mark_so_as_sent": True, "force_email": True}
    wid = _id(await _call("mail.compose.message", "create", [{}], {"context": ctx}))
    await _call("mail.compose.message", "action_send_mail", [[wid]], {"context": ctx})


async def ask_manager(q: dict, why: str):
    """Tell the Manager a quote waits for them (new, changed after approval, or sent without approval)."""
    from realtime import hub
    m = await C.db().staff.find_one({"email": C.MANAGER_EMAIL, "disabled": {"$ne": True}}, {"_id": 0, "id": 1})
    if m:
        await hub.to_staff(m["id"], {"t": "quote.approval", "why": why, "quote": q["name"], "quote_id": q["id"], "customer": q["customer_name"],
                                     "customer_id": q["customer_id"], "amount": q.get("amount"), "by": q.get("created_by")})


def approved(q: dict) -> bool:
    a = q.get("approval") or {}
    return a.get("state") == "approved"


async def send_quote(qid: str, by: str) -> dict:
    q = await _quote(qid)
    if q["state"] in ("signed", "cancelled"):
        raise QuoteError(f"{q['name']} is {q['state']} — not sent again")
    if not approved(q):
        raise QuoteError(f"{q['name']} waits for the Manager's approval — it can't be sent yet")
    await _send("sale.order", q["odoo_id"])
    o = (await _call("sale.order", "read", [[q["odoo_id"]]], {"fields": ["state"]}))[0]
    await C.db().quotes.update_one({"id": qid}, {"$set": {"state": STATE.get(o.get("state"), "sent"), "sent_at": C.iso(), "sent_by": by, "updated_at": C.iso()}})
    return public(await _quote(qid))


async def _quote(qid: str) -> dict:
    q = await C.db().quotes.find_one({"$or": [{"id": str(qid)}, {"name": str(qid)}]}, {"_id": 0})
    if not q:
        raise QuoteError("Unknown quote")
    return q


def public(q: dict) -> dict:
    return {k: v for k, v in q.items() if k not in ("seen_message_ids",)}


# ── invoices ──────────────────────────────────────────────────────────────
async def create_invoice(*, by: str, quote_id: str = "", customer_id: str = "", products: Optional[list] = None, post: bool = True) -> dict:
    if quote_id:
        q = await _quote(quote_id)
        o = (await _call("sale.order", "read", [[q["odoo_id"]]], {"fields": ["state", "invoice_ids"]}))[0]
        if o.get("state") not in ("sale", "done"):
            raise QuoteError(f"{q['name']} is not signed or confirmed yet — no invoice")
        before = set(o.get("invoice_ids") or [])
        ctx = {"active_model": "sale.order", "active_ids": [q["odoo_id"]], "active_id": q["odoo_id"]}
        wid = _id(await _call("sale.advance.payment.inv", "create", [{"advance_payment_method": "delivered"}], {"context": ctx}))
        await _call("sale.advance.payment.inv", "create_invoices", [[wid]], {"context": ctx})
        after = (await _call("sale.order", "read", [[q["odoo_id"]]], {"fields": ["invoice_ids"]}))[0].get("invoice_ids") or []
        new = [i for i in after if i not in before]
        if not new:
            raise QuoteError("Odoo made no invoice (nothing left to invoice on this quote)")
        mid, cid, cname = max(new), q["customer_id"], q["customer_name"]
        await C.db().quotes.update_one({"id": q["id"]}, {"$addToSet": {"invoice_ids": mid}})
    else:
        c = await _customer(customer_id)
        lines = await _lines(products or [])
        mid = _id(await _call("account.move", "create", [{"move_type": "out_invoice", "partner_id": c["odoo_partner_id"],
                                                          "invoice_line_ids": [[0, 0, {"product_id": pid, "quantity": qty, **_own(price, text)}] for pid, qty, price, text in lines]}]))
        cid, cname = c["id"], c["name"]
    if post:
        await _call("account.move", "action_post", [[mid]])
    m = (await _call("account.move", "read", [[mid]], {"fields": ["name", "state", "amount_total", "invoice_date_due"]}))[0]
    await C.db().made_invoices.insert_one({"odoo_id": mid, "number": m.get("name"), "customer_id": cid, "customer_name": cname, "by": by,
                                           "quote_id": quote_id or None, "at": C.iso()})
    return {"invoice_id": mid, "number": m.get("name"), "state": m.get("state"), "amount": m.get("amount_total"), "due": m.get("invoice_date_due") or None,
            "customer_id": cid, "customer_name": cname}


async def send_invoice(invoice_id, by: str) -> dict:
    mid = int(invoice_id)
    m = (await _call("account.move", "read", [[mid]], {"fields": ["name", "state", "move_type"]}))
    if not m or m[0].get("move_type") != "out_invoice":
        raise QuoteError("Unknown invoice")
    if m[0].get("state") != "posted":
        raise QuoteError(f"{m[0].get('name') or 'This invoice'} is still a draft — post it first")
    await _send("account.move", mid)
    try:
        await _call("account.move", "write", [[mid], {"is_move_sent": True}])
    except QuoteError:
        pass  # older Odoo without the field: the e-mail is sent anyway
    made = await C.db().made_invoices.find_one({"odoo_id": mid}, {"_id": 0}) or await C.db().invoices.find_one({"odoo_id": mid}, {"_id": 0})
    if made and made.get("customer_id"):
        import conversations
        await conversations.track(made["customer_id"], "account.move", mid, m[0].get("name") or "Invoice")  # replies to the invoice mail
    return {"invoice_id": mid, "number": m[0].get("name"), "sent": True}


# ── following quotes in Odoo ──────────────────────────────────────────────
async def _attachment(aid: int, owner: dict) -> Optional[dict]:
    """One Odoo attachment → a Noxdock file; None when it can't be had (a file never stops a message from coming in).
    Odoo 19 has no 'datas' on ir.attachment any more: the field that holds the content is looked up once."""
    from files import save_bytes, ALLOWED
    import odoo
    try:
        field = await odoo._attachment_content_field(await _s())
        if not field:
            return None
        rows = await _call("ir.attachment", "read", [[aid]], {"fields": ["name", "mimetype", field]})
        data = rows[0].get(field) if rows else None
        if not data or (rows[0].get("mimetype") or "") not in ALLOWED:
            return None
        raw = base64.b64decode(data) if isinstance(data, str) else bytes(data)
        return await save_bytes(raw, rows[0].get("name") or "file", rows[0]["mimetype"], owner)
    except Exception as e:  # noqa: BLE001
        logger.warning("attachment %s: %s", aid, e)
        return None


async def follow(q: dict) -> list:
    """Look at one quote in Odoo; returns the flow events it caused."""
    events = []
    o = await _call("sale.order", "read", [[q["odoo_id"]]], {"fields": QUOTE_FIELDS})
    if not o:
        await C.db().quotes.update_one({"id": q["id"]}, {"$set": {"state": "cancelled", "gone": True, "updated_at": C.iso()}})
        return events
    o = o[0]
    state = STATE.get(o.get("state"), q["state"])
    upd = {"amount": o.get("amount_total") or q.get("amount"), "signed_by": o.get("signed_by") or None, "signed_on": o.get("signed_on") or None,
           "invoice_ids": o.get("invoice_ids") or [], "checked_at": C.iso()}
    owner = {"kind": "customer", "id": q["customer_id"]}
    # the customer's messages on the quote (e-mail replies and portal messages) — kept in the customer's conversation too
    import conversations
    cust_doc = await C.db().customers.find_one({"id": q["customer_id"]}, {"_id": 0}) or {"id": q["customer_id"], "name": q["customer_name"], "odoo_partner_id": q["partner_id"]}
    new_msgs = [{k: m[k] for k in ("odoo_id", "at", "author", "text", "files")}
                for m in await conversations.pull({**cust_doc, "odoo_partner_id": cust_doc.get("odoo_partner_id") or q["partner_id"]}, "sale.order", q["odoo_id"], q["name"])]
    seen = set(q.get("seen_message_ids") or []) | {m["odoo_id"] for m in new_msgs}
    # signed: keep the signed PDF (Odoo attaches it to the order when it confirms) and the signature
    new_files = []
    if state == "signed" and not any(f.get("kind") == "signed_pdf" for f in q.get("files") or []):
        atts = await _call("ir.attachment", "search_read", [[["res_model", "=", "sale.order"], ["res_id", "=", q["odoo_id"]],
                                                             ["mimetype", "=", "application/pdf"]]], {"fields": ["id", "create_date"], "order": "id desc", "limit": 1})
        if atts:
            f = await _attachment(atts[0]["id"], owner)
            if f:
                new_files.append({**f, "kind": "signed_pdf"})
        sig = await _call("sale.order", "read", [[q["odoo_id"]]], {"fields": ["signature"]})
        if sig and sig[0].get("signature") and not any(f.get("kind") == "signature" for f in q.get("files") or []):
            from files import save_bytes
            try:
                f = await save_bytes(base64.b64decode(sig[0]["signature"]), f"{q['name']} signature.png", "image/png", owner)
                new_files.append({**f, "kind": "signature"})
            except (HTTPException, ValueError):
                pass
    upd["state"], upd["seen_message_ids"] = state, list(seen)
    a = q.get("approval") or {}
    if state in ("draft", "sent") and a.get("state") == "approved" and abs(float(upd["amount"] or 0) - float(a.get("amount") or 0)) > 0.005:
        upd["approval"] = {"state": "pending", "amount": upd["amount"], "asked_at": C.iso(), "reason": f"Changed in Odoo after approval ({a.get('amount')} → {upd['amount']})"}
        await ask_manager({**q, "amount": upd["amount"]}, "changed")
    if state in ("sent", "signed") and q["state"] == "draft" and a.get("state") != "approved" and not q.get("sent_unapproved"):
        upd["sent_unapproved"] = True
        await ask_manager(q, "sent_unapproved")
    if new_msgs or new_files or state != q["state"]:
        upd["updated_at"] = C.iso()
    await C.db().quotes.update_one({"id": q["id"]}, {"$set": upd, "$push": {"messages": {"$each": new_msgs}, "files": {"$each": new_files}}})
    fresh = public(await _quote(q["id"]))
    cust = await C.db().customers.find_one({"id": q["customer_id"]}, {"_id": 0}) or {}
    from odoo import _public_customer
    base = {"quote": fresh, "customer": _public_customer(cust) if cust else {"id": q["customer_id"], "name": q["customer_name"]}}
    if state == "signed" and q["state"] != "signed":
        events.append(("quote_signed", {**base, "signed_pdf": next((f for f in fresh["files"] if f.get("kind") == "signed_pdf"), None)}))
    if state == "cancelled" and q["state"] != "cancelled":
        events.append(("quote_cancelled", base))
    for m in new_msgs:
        events.append(("quote_replied", {**base, "message": m}))
    return events


async def follow_all() -> int:
    """Quotes still open, and signed ones in their first days (for the signed PDF and late replies)."""
    since = C.iso(C.now() - timedelta(days=120))
    recent = C.iso(C.now() - timedelta(days=14))
    rows = await C.db().quotes.find({"gone": {"$ne": True}, "from_odoo": {"$ne": True}, "created_at": {"$gte": since},
                                     "$or": [{"state": {"$in": ["draft", "sent"]}}, {"updated_at": {"$gte": recent}}]}, {"_id": 0}).to_list(500)
    import flows
    from realtime import hub
    n = 0
    for q in rows:
        try:
            events = await follow(q)
        except QuoteError as e:
            logger.warning("quote %s: %s", q.get("name"), e)
            continue
        except Exception:  # noqa: BLE001 — one quote never stops the others
            logger.exception("quote %s", q.get("name"))
            continue
        for kind, data in events:
            n += 1
            if kind in ("quote_signed", "quote_cancelled"):   # services that were waiting on this quote
                import odoo
                try:
                    await odoo.quote_decided(data["quote"], kind == "quote_signed")
                except Exception:  # noqa: BLE001 — never block the order and the flows
                    logger.exception("services of %s", data["quote"].get("name"))
            if kind == "quote_signed":        # a signed quote becomes an order to set up and deliver
                import orders
                await orders.create_from_quote(data["quote"], data.get("signed_pdf"))
            await flows.fire(kind, data)
            if kind == "quote_replied":   # shown like every other reply of the customer
                import conversations
                await conversations.announce(data["customer"], {**data["message"], "thread": data["quote"]["name"]})
                continue
            await hub.to_all_staff({"t": "quote." + kind.split("_", 1)[1], "quote": data["quote"]["name"], "customer": data["customer"].get("name"),
                                    "customer_id": data["customer"].get("id"), "text": (data.get("message") or {}).get("text", "")[:300]})
    return n


# ── quotes made in Odoo itself ────────────────────────────────────────────
def _odoo_time(v) -> Optional[str]:
    """Odoo's '2026-03-02 14:05:00' (UTC) → ISO."""
    if not isinstance(v, str) or not v:
        return None
    return v.replace(" ", "T") + ("+00:00" if len(v) > 10 else "T00:00:00+00:00")


async def import_from_odoo(s: dict) -> dict:
    """Every quote and sales order in Odoo of a Noxdock customer shows up on that customer — also the ones made in
    Odoo itself or before Noxdock existed. They are history: no Manager approval, no flows, no orders. Quotes that
    Noxdock made itself are followed by follow() and left alone here."""
    import odoo
    customers = {c["odoo_partner_id"]: c for c in await C.db().customers.find({"odoo_partner_id": {"$ne": None}},
                                                                               {"_id": 0, "id": 1, "name": 1, "odoo_partner_id": 1}).to_list(10000)}
    if not customers:
        return {"quotes": 0}
    company_of = {r["odoo_id"]: r.get("company_odoo_id") for r in await C.db().contacts.find({}, {"_id": 0, "odoo_id": 1, "company_odoo_id": 1}).to_list(50000)}
    rows = await odoo.call(s, "sale.order", "search_read", [[]], {"fields": QUOTE_FIELDS + ["user_id"], "limit": 5000, "order": "date_order desc"})
    mine = []
    for o in rows or []:
        pid = (o.get("partner_id") or [None])[0]
        cust = customers.get(pid) or customers.get(company_of.get(pid))
        if cust:
            mine.append((o, cust))
    known = {q["odoo_id"]: q for q in await C.db().quotes.find({"odoo_id": {"$in": [o["id"] for o, _ in mine]}},
                                                               {"_id": 0, "id": 1, "odoo_id": 1, "from_odoo": 1, "state": 1}).to_list(10000)}
    todo = [(o, c) for o, c in mine if not (o["id"] in known and not known[o["id"]].get("from_odoo"))]
    lines: dict = {}
    if todo:
        for ln in await odoo.call(s, "sale.order.line", "search_read", [[["order_id", "in", [o["id"] for o, _ in todo]]]],
                                  {"fields": ["order_id", "product_id", "name", "product_uom_qty", "price_unit", "display_type"], "limit": 20000}) or []:
            if ln.get("display_type"):
                continue
            prod = ln.get("product_id") or [None, ""]
            lines.setdefault(ln["order_id"][0], []).append({"odoo_id": prod[0], "name": prod[1] or (ln.get("name") or "").split("\n")[0][:160],
                                                           "qty": ln.get("product_uom_qty") or 0, "price": ln.get("price_unit")})
    added = updated = 0
    for o, cust in todo:
        doc = {"odoo_id": o["id"], "name": o.get("name"), "customer_id": cust["id"], "customer_name": cust["name"], "partner_id": (o.get("partner_id") or [None])[0],
               "lines": lines.get(o["id"], []), "amount": o.get("amount_total") or 0, "currency": (o.get("currency_id") or [None, "EUR"])[1],
               "state": STATE.get(o.get("state"), "draft"), "validity": o.get("validity_date") or None, "signed_by": o.get("signed_by") or None,
               "signed_on": o.get("signed_on") or None, "invoice_ids": o.get("invoice_ids") or [], "from_odoo": True, "approval": {"state": "imported"},
               "created_by": (o.get("user_id") or [None, "Odoo"])[1] or "Odoo", "created_at": _odoo_time(o.get("date_order")) or C.iso(), "synced_at": C.iso()}
        if o["id"] in known:
            await C.db().quotes.update_one({"odoo_id": o["id"]}, {"$set": doc})
            updated += 1
        else:
            await C.db().quotes.insert_one({"id": C.new_id(), **doc, "sent_at": None, "messages": [], "files": [], "seen_message_ids": [], "updated_at": C.iso()})
            added += 1
    return {"quotes": len(mine), "added": added, "updated": updated}


# ── routes ────────────────────────────────────────────────────────────────
from pydantic import BaseModel, Field  # noqa: E402
from typing import List  # noqa: E402


class NewQuoteIn(BaseModel):
    products: List[dict] = Field(min_length=1, max_length=50)
    validity_days: int = Field(30, ge=1, le=365)
    note: str = Field("", max_length=4000)


@router.post("/customers/{cid}/quotes")
async def new_quote(cid: str, body: NewQuoteIn, request: Request):
    """A colleague makes a quote in Odoo from Noxdock. It waits for the Manager before it can be sent."""
    staff = await C.require_page(request, "customers")
    try:
        q = await create_quote(cid, body.products, staff["name"], body.validity_days, body.note)
    except QuoteError as e:
        raise HTTPException(400, str(e))
    await C.audit(staff, "quote.made", q["name"], customer=q["customer_name"], amount=q["amount"])
    return q


@router.get("/quotes")
async def list_quotes(request: Request, approval: str = ""):
    await C.require_page(request, "customers")
    f = {"approval.state": approval} if approval in ("pending", "approved", "refused") else {}
    if approval == "pending":
        f["state"] = {"$in": ["draft", "sent"]}
    rows = await C.db().quotes.find(f, {"_id": 0, "seen_message_ids": 0}).sort("created_at", -1).to_list(200)
    return {"quotes": rows}


class ApproveIn(BaseModel):
    approve: bool
    comment: str = Field("", max_length=1000)
    send: bool = False


@router.post("/quotes/{qid}/approve")
async def approve_quote(qid: str, body: ApproveIn, request: Request):
    """Only the Manager approves quotes."""
    staff = await C.current_staff(request)
    if not C.is_manager(staff):
        raise HTTPException(403, "Only the Manager approves quotes")
    q = await _quote(qid)
    if q["state"] in ("signed", "cancelled"):
        raise HTTPException(409, f"{q['name']} is already {q['state']}")
    a = {"state": "approved" if body.approve else "refused", "by": staff["name"], "at": C.iso(), "comment": body.comment.strip(), "amount": q.get("amount")}
    await C.db().quotes.update_one({"id": q["id"]}, {"$set": {"approval": a, "updated_at": C.iso()}})
    await C.audit(staff, "quote.approved" if body.approve else "quote.refused", q["name"], amount=q.get("amount"), comment=a["comment"])
    # flows waiting for this approval go on (or take their error wire)
    import flows
    waiting = await C.db().flow_runs.find({"status": "waiting_approval", "pending.kind": "manager_quote", "pending.quote_id": q["id"]}, {"_id": 0, "id": 1}).to_list(20)
    for r in waiting:
        await flows.resume_after_manager(r["id"], body.approve, staff["name"])
    sent = None
    if body.approve and body.send and not waiting:
        try:
            sent = await send_quote(q["id"], staff["name"])
        except QuoteError as e:
            raise HTTPException(502, f"Approved, but Odoo didn't send it: {e}")
    from realtime import hub
    await hub.to_all_staff({"t": "quote.decided", "quote": q["name"], "customer_id": q["customer_id"], "approve": body.approve})
    return {"quote": public(await _quote(q["id"])), "sent": bool(sent), "flows": len(waiting)}


@router.post("/quotes/{qid}/send")
async def send_now(qid: str, request: Request):
    staff = await C.require_page(request, "customers")
    try:
        q = await send_quote(qid, staff["name"])
    except QuoteError as e:
        raise HTTPException(409, str(e))
    await C.audit(staff, "quote.sent", q["name"], customer=q["customer_name"])
    return q

_order_fields: dict = {}


async def _sale_fields() -> set:
    if "f" not in _order_fields:
        _order_fields["f"] = set(await _call("sale.order", "fields_get", [], {"attributes": ["type"]}) or {})
    return _order_fields["f"]


async def _deliveries(ids: list) -> list:
    """Delivery slips of an order (Odoo Inventory). An Odoo user without rights on Inventory just sees none."""
    if not ids:
        return []
    try:
        rows = await _call("stock.picking", "search_read", [[["id", "in", ids], ["state", "!=", "cancel"]]],
                           {"fields": ["name", "state", "scheduled_date", "date_done"], "order": "id"})
    except QuoteError as e:
        logger.info("deliveries: %s", e)
        return []
    return [{"odoo_id": p["id"], "name": p.get("name") or "", "done": p.get("state") == "done", "date": (p.get("date_done") or p.get("scheduled_date") or "")[:10]} for p in rows]


@router.get("/quotes/{qid}")
async def quote_detail(qid: str, request: Request):
    """Everything on the quote — lines, VAT, totals, terms — read live from Odoo, plus what Noxdock keeps (approval, replies, files)."""
    await C.require_page(request, "customers")
    try:
        q = await _quote(qid)
    except QuoteError:
        raise HTTPException(404, "Not found")
    out = {**public(q), "live": False, "lines": [], "untaxed": None, "tax": None, "total": q.get("amount")}
    if not q.get("odoo_id"):
        return out
    try:
        have = await _sale_fields()
        want = [f for f in ("name", "state", "date_order", "validity_date", "amount_untaxed", "amount_tax", "amount_total", "client_order_ref",
                            "note", "payment_term_id", "user_id", "signed_by", "signed_on", "invoice_ids", "is_subscription", "plan_id",
                            "next_invoice_date", "commitment_date", "picking_ids") if f in have]
        o = ((await _call("sale.order", "read", [[q["odoo_id"]]], {"fields": want})) or [{}])[0]
        lines = await _call("sale.order.line", "search_read", [[["order_id", "=", q["odoo_id"]]]],
                            {"fields": ["name", "product_id", "product_uom_qty", "price_unit", "discount", "price_subtotal", "price_total", "tax_id", "display_type"],
                             "order": "sequence, id"})
        tax_ids = sorted({x for l in lines for x in (l.get("tax_id") or [])})
        taxes = {x["id"]: x["name"] for x in (await _call("account.tax", "read", [tax_ids], {"fields": ["name"]}) if tax_ids else [])}
        inv_ids = o.get("invoice_ids") or []
        invs = await C.db().invoices.find({"odoo_id": {"$in": inv_ids}}, {"_id": 0, "odoo_id": 1, "number": 1, "total": 1, "open": 1, "date": 1}).to_list(50) if inv_ids else []
        deliveries = await _deliveries(o.get("picking_ids") or [])
    except QuoteError as e:
        out["error"] = str(e)
        return out
    name = lambda v: (v or [None, ""])[1] if isinstance(v, list) else ""
    note = re.sub(r"<[^>]+>", " ", o.get("note") or "")
    out.update({
        "live": True, "state": STATE.get(o.get("state"), q.get("state")), "date": (o.get("date_order") or "")[:10], "validity": o.get("validity_date") or q.get("validity"),
        "untaxed": o.get("amount_untaxed"), "tax": o.get("amount_tax"), "total": o.get("amount_total"), "ref": o.get("client_order_ref") or "",
        "note": html.unescape(re.sub(r"\s+", " ", note)).strip(), "payment_terms": name(o.get("payment_term_id")), "salesperson": name(o.get("user_id")),
        "signed_by": o.get("signed_by") or q.get("signed_by"), "signed_on": o.get("signed_on") or q.get("signed_on"),
        "subscription": bool(o.get("is_subscription")), "plan": name(o.get("plan_id")), "next_invoice": o.get("next_invoice_date") or "",
        "invoices": invs, "deliveries": deliveries,
        "lines": [{"kind": l.get("display_type") or "product", "name": l.get("name") or "", "product": name(l.get("product_id")),
                   "qty": l.get("product_uom_qty"), "price": l.get("price_unit"), "discount": l.get("discount") or 0,
                   "subtotal": l.get("price_subtotal"), "total": l.get("price_total"),
                   "taxes": [taxes.get(x, "") for x in (l.get("tax_id") or [])]} for l in lines],
    })
    return out


async def _order_pdf(order_id: int, path: str, name: str, missing: str):
    """A PDF from Odoo's customer portal, opened with the order's own access token."""
    import httpx
    from fastapi import Response
    try:
        s = await _s()
        o = ((await _call("sale.order", "read", [[order_id]], {"fields": ["access_token"]})) or [{}])[0]
        token = o.get("access_token")
        if not token:
            import secrets as _sec
            token = _sec.token_hex(16)
            await _call("sale.order", "write", [[order_id], {"access_token": token}])
    except QuoteError as e:
        raise HTTPException(502, str(e))
    url = f"{s['url'].rstrip('/')}{path}?access_token={token}&report_type=pdf"
    async with httpx.AsyncClient(timeout=30, follow_redirects=True) as client:
        r = await client.get(url)
    if r.status_code == 200 and r.content[:4] == b"%PDF":
        fname = re.sub(r"[^A-Za-z0-9._-]+", "_", name) + ".pdf"
        return Response(r.content, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{fname}"', "Cache-Control": "no-store"})
    raise HTTPException(404, missing)


@router.get("/quotes/{qid}/pdf")
async def quote_pdf(qid: str, request: Request):
    """The quote PDF as Odoo renders it for the customer (via the portal link)."""
    await C.require_page(request, "customers")
    try:
        q = await _quote(qid)
    except QuoteError as e:
        raise HTTPException(502, str(e))
    if not q.get("odoo_id"):
        raise HTTPException(404, "This quote isn't in Odoo")
    return await _order_pdf(q["odoo_id"], f"/my/orders/{q['odoo_id']}", q.get("name") or "quote", "Odoo has no PDF for this quote")


@router.get("/deliveries/{picking_id}/pdf")
async def delivery_pdf(picking_id: int, request: Request):
    """The delivery slip of an order that Noxdock knows."""
    await C.require_page(request, "customers")
    try:
        p = (await _call("stock.picking", "read", [[picking_id]], {"fields": ["name", "sale_id"]}) or [{}])[0]
    except QuoteError as e:
        raise HTTPException(502, str(e))
    order = (p.get("sale_id") or [None])[0]
    if not order or not await C.db().quotes.find_one({"odoo_id": order}, {"_id": 1}):
        raise HTTPException(404, "Not found")
    return await _order_pdf(order, f"/my/picking/pdf/{picking_id}", p.get("name") or "delivery", "Odoo has no PDF for this delivery")


@router.get("/customers/{cid}/quotes")
async def customer_quotes(cid: str, request: Request):
    await C.require_page(request, "customers")
    rows = await C.db().quotes.find({"customer_id": cid}, {"_id": 0, "seen_message_ids": 0}).sort("created_at", -1).to_list(100)
    return {"quotes": rows}


@router.get("/customer-files/{fid}")
async def customer_file(fid: str, request: Request):
    """Signed quotes and the customer's attachments (Customers page)."""
    await C.require_page(request, "customers")
    if not (await C.db().quotes.find_one({"$or": [{"files.id": fid}, {"messages.files.id": fid}]}, {"_id": 1})
            or await C.db().customer_messages.find_one({"files.id": fid}, {"_id": 1})):
        raise HTTPException(404, "Not found")
    from files import file_response
    return await file_response(fid)

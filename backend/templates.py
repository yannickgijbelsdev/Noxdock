"""Templates: ready-made answers with variables, set up in Noxdock (Settings → Templates).

A template has a name, where it can be used (tickets, customer messages, orders, quotes, payments), an optional
subject and a text with {{variables}}: {{customer.name}}, {{order.number}}, {{invoice.days_late}}, {{staff.first_name}} …
Noxdock fills them in from what you are working on (a ticket, a customer, an order, a quote, an invoice).
A variable that has no value there is left empty and reported, so you see it before sending.

Payment rules can send a template to the customer (through Odoo, on the late invoice) — the payment reminders.
Only admins make or change templates; everyone uses them. Nothing is deleted: a template is archived.
"""
import re
from datetime import datetime
from typing import List, Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C

router = APIRouter(prefix="/api", tags=["templates"])
USES = ("ticket", "customer", "order", "quote", "payment")
VARIABLES = {
    "always": [("staff.name", "Your name"), ("staff.first_name", "Your first name"), ("today", "Today's date")],
    "customer": [("customer.name", "Customer name"), ("customer.email", "Customer e-mail"), ("customer.vat", "VAT number"), ("customer.city", "City")],
    "ticket": [("ticket.number", "Ticket number"), ("ticket.subject", "Ticket subject"), ("ticket.contact", "Who asked (name)"), ("ticket.site", "Site / workspace")],
    "order": [("order.number", "Order number"), ("order.title", "Order title"), ("order.items", "What is set up (list)"), ("order.assignee", "Who sets it up"),
              ("order.due", "Deadline"), ("order.delivery_note", "What was delivered")],
    "quote": [("quote.name", "Quote number (S00312)"), ("quote.amount", "Amount incl. VAT"), ("quote.valid_until", "Valid until"), ("quote.items", "Products (list)")],
    "invoice": [("invoice.number", "Invoice number"), ("invoice.amount", "Invoice amount"), ("invoice.open", "Still open"), ("invoice.due", "Due date"),
                ("invoice.days_late", "Days late"), ("late.total", "Total late (all invoices)"), ("late.list", "Every late invoice (list)"),
                ("late.count", "Number of late invoices")],
}
DEFAULTS = [
    {"name": "Ticket ontvangen", "uses": ["ticket"], "subject": "",
     "body": "Dag {{ticket.contact}},\n\nBedankt voor je bericht. We hebben je vraag goed ontvangen onder ticket #{{ticket.number}} en gaan er meteen mee aan de slag.\n\nMet vriendelijke groeten,\n{{staff.first_name}}"},
    {"name": "Order opgeleverd", "uses": ["order", "customer"], "subject": "",
     "body": "Beste {{customer.name}},\n\nGoed nieuws: je bestelling {{quote.name}} (order #{{order.number}}) is klaar en opgeleverd.\n\nWat we voor je hebben opgezet:\n{{order.items}}\n\n{{order.delivery_note}}\n\nHeb je nog vragen? Antwoord gerust op deze mail.\n\nMet vriendelijke groeten,\n{{staff.first_name}}"},
    {"name": "Order wordt opgezet", "uses": ["order", "customer"], "subject": "",
     "body": "Beste {{customer.name}},\n\nBedankt voor het ondertekenen van {{quote.name}}. {{order.assignee}} zet alles voor je op; we verwachten klaar te zijn op {{order.due}}.\n\nMet vriendelijke groeten,\n{{staff.first_name}}"},
    {"name": "Offerte opvolgen", "uses": ["quote", "customer"], "subject": "",
     "body": "Beste {{customer.name}},\n\nEven ter opvolging van onze offerte {{quote.name}} ({{quote.amount}}), geldig tot {{quote.valid_until}}. Je kan ze online ondertekenen via de link in onze vorige mail. Laat gerust weten als je nog vragen hebt.\n\nMet vriendelijke groeten,\n{{staff.first_name}}"},
    {"name": "Betalingsherinnering", "uses": ["payment", "customer"], "subject": "Herinnering factuur {{invoice.number}}",
     "body": "Beste {{customer.name}},\n\nVolgens onze gegevens staat factuur {{invoice.number}} van {{invoice.amount}} nog open; de vervaldag was {{invoice.due}} ({{invoice.days_late}} dagen geleden). Mogelijk is dit aan je aandacht ontsnapt.\n\nWil je het openstaande bedrag van {{invoice.open}} zo snel mogelijk overmaken? Heb je intussen al betaald, dan mag je deze herinnering als niet verzonden beschouwen.\n\nMet vriendelijke groeten,\nKoodh"},
    {"name": "Tweede herinnering", "uses": ["payment", "customer"], "subject": "Tweede herinnering — openstaande facturen",
     "body": "Beste {{customer.name}},\n\nOndanks onze eerdere herinnering staan de volgende facturen nog open:\n{{late.list}}\n\nTotaal: {{late.total}}. We vragen je dit bedrag binnen 7 dagen te betalen.\n\nMet vriendelijke groeten,\nKoodh"},
    {"name": "Diensten gepauzeerd", "uses": ["payment", "customer"], "subject": "Je diensten bij Koodh zijn gepauzeerd",
     "body": "Beste {{customer.name}},\n\nOmdat {{late.total}} al {{invoice.days_late}} dagen openstaat, hebben we je diensten tijdelijk gepauzeerd. Zodra de betaling binnen is, zetten we alles automatisch weer aan.\n\nOpenstaande facturen:\n{{late.list}}\n\nMet vriendelijke groeten,\nKoodh"},
]


def eur(n) -> str:
    try:
        return "€ " + f"{float(n):,.2f}".replace(",", " ").replace(".", ",").replace(" ", ".")
    except (TypeError, ValueError):
        return ""


def day(v) -> str:
    if not v:
        return ""
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        if d.tzinfo:
            d = d.astimezone(ZoneInfo("Europe/Brussels"))
        return d.strftime("%d/%m/%Y")
    except ValueError:
        return str(v)


async def context(staff: dict, *, ticket_id="", customer_id="", order_id="", quote_id="", invoice_id=None) -> dict:
    """Everything a template can use, from what you are working on."""
    from odoo import _days_late
    first = (staff.get("name") or "").split(" ")[0]
    ctx = {"staff": {"name": staff.get("name", "Koodh Support"), "first_name": first or "Koodh Support", "email": staff.get("email", "")},
           "today": day(C.iso())}
    d = C.db()
    t = await d.tickets.find_one({"id": ticket_id}, {"_id": 0}) if ticket_id else None
    if t:
        ctx["ticket"] = {"number": t["number"], "subject": t["subject"], "contact": (t.get("customer_name") or "").split(" ")[0] or t.get("customer_name", ""),
                         "site": t.get("tenant_name", "")}
        customer_id = customer_id or ((t.get("account") or {}).get("id") or "")
    o = await d.orders.find_one({"id": order_id}, {"_id": 0}) if order_id else None
    if o:
        ctx["order"] = {"number": o["number"], "title": o["title"], "items": "\n".join(f"- {i['name']}" for i in o["items"]),
                        "assignee": o.get("assignee_name") or "", "due": day(o.get("due_at")), "delivery_note": o.get("delivery_note") or ""}
        customer_id, quote_id = customer_id or o["customer_id"], quote_id or o["quote_id"]
    q = await d.quotes.find_one({"$or": [{"id": quote_id}, {"name": quote_id}]}, {"_id": 0}) if quote_id else None
    if not q and customer_id and not invoice_id:
        # written on the customer (or a ticket of theirs): the latest quote still waiting for them, else their latest quote
        q = (await d.quotes.find_one({"customer_id": customer_id, "state": {"$in": ["sent", "draft"]}}, {"_id": 0}, sort=[("created_at", -1)])
             or await d.quotes.find_one({"customer_id": customer_id, "state": {"$ne": "cancelled"}}, {"_id": 0}, sort=[("created_at", -1)]))
    if q:
        ctx["quote"] = {"name": q["name"], "amount": eur(q.get("amount")), "valid_until": day(q.get("validity")),
                        "items": "\n".join(f"- {l['qty']:g} × {l['name']}" for l in q.get("lines") or [])}
        customer_id = customer_id or q["customer_id"]
    inv = await d.invoices.find_one({"odoo_id": int(invoice_id)}, {"_id": 0}) if invoice_id else None
    if inv:
        customer_id = customer_id or inv.get("customer_id") or ""
    c = await d.customers.find_one({"id": customer_id}, {"_id": 0}) if customer_id else None
    if c:
        ctx["customer"] = {"name": c["name"], "email": c.get("email") or "", "vat": c.get("vat") or "", "city": c.get("city") or ""}
        late = [i for i in await d.invoices.find({"customer_id": c["id"], "open": {"$gt": 0}, "kind": "invoice"}, {"_id": 0}).to_list(200) if _days_late(i) > 0]
        late.sort(key=lambda i: i.get("due") or "")
        if late:
            ctx["late"] = {"total": eur(sum(i["open"] for i in late)), "count": len(late),
                           "list": "\n".join(f"- {i['number']} — {eur(i['open'])}, vervallen op {day(i['due'])} ({_days_late(i)} dagen)" for i in late)}
            inv = inv or late[0]
        if not inv:
            # no late invoice: the latest one still open, else simply the latest invoice
            inv = (await d.invoices.find_one({"customer_id": c["id"], "kind": "invoice", "open": {"$gt": 0}}, {"_id": 0}, sort=[("date", -1)])
                   or await d.invoices.find_one({"customer_id": c["id"], "kind": "invoice"}, {"_id": 0}, sort=[("date", -1)]))
    if inv:
        ctx["invoice"] = {"number": inv.get("number"), "amount": eur(inv.get("total")), "open": eur(inv.get("open")), "due": day(inv.get("due")),
                          "days_late": max(_days_late(inv), 0)}
    return ctx


def fill(text: str, ctx: dict, mark: bool = False):
    missing = []

    def one(m):
        cur = ctx
        for part in m.group(1).split("."):
            cur = cur.get(part) if isinstance(cur, dict) else None
        if cur in (None, ""):
            missing.append(m.group(1))
            return f"[{m.group(1)}]" if mark else ""     # in the composer it stays visible, so nobody sends a sentence with a hole in it
        return str(cur)
    out = re.sub(r"\{\{\s*([\w.]+)\s*\}\}", one, text or "")
    return out, sorted(set(missing))


async def ensure_defaults():
    if await C.db().templates.count_documents({}) == 0:
        for i, t in enumerate(DEFAULTS):
            await C.db().templates.insert_one({"id": C.new_id(), **t, "active": True, "order": i, "created_by": "Noxdock", "created_at": C.iso(), "updated_at": C.iso()})


# ── routes ────────────────────────────────────────────────────────────────
@router.get("/templates")
async def list_templates(request: Request, use: str = "", archived: bool = False):
    await C.current_staff(request)
    await ensure_defaults()
    f: dict = {"active": not archived}
    if use:
        f["uses"] = use
    return {"templates": await C.db().templates.find(f, {"_id": 0}).sort([("order", 1), ("name", 1)]).to_list(300),
            "variables": [{"group": g, "items": [{"name": n, "label": l} for n, l in v]} for g, v in VARIABLES.items()], "uses": USES}


class TemplateIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    uses: List[str] = Field(min_length=1, max_length=5)
    subject: str = Field("", max_length=200)
    body: str = Field(min_length=1, max_length=8000)


def _check(body: TemplateIn):
    if any(u not in USES for u in body.uses):
        raise HTTPException(400, "Unknown use")
    known = {n for v in VARIABLES.values() for n, _ in v}
    unknown = sorted({m for m in re.findall(r"\{\{\s*([\w.]+)\s*\}\}", body.body + body.subject) if m not in known})
    if unknown:
        raise HTTPException(400, "Unknown variable: " + ", ".join("{{" + u + "}}" for u in unknown))


@router.post("/templates")
async def add_template(body: TemplateIn, request: Request):
    admin = await C.require_admin(request)
    _check(body)
    t = {"id": C.new_id(), **body.model_dump(), "active": True, "order": 100, "created_by": admin["name"], "created_at": C.iso(), "updated_at": C.iso()}
    await C.db().templates.insert_one(dict(t))
    t.pop("_id", None)
    await C.audit(admin, "template.added", t["name"])
    return t


@router.put("/templates/{tid}")
async def save_template(tid: str, body: TemplateIn, request: Request):
    admin = await C.require_admin(request)
    _check(body)
    r = await C.db().templates.update_one({"id": tid}, {"$set": {**body.model_dump(), "updated_at": C.iso(), "updated_by": admin["name"]}})
    if not r.matched_count:
        raise HTTPException(404, "Not found")
    await C.audit(admin, "template.saved", body.name)
    return await C.db().templates.find_one({"id": tid}, {"_id": 0})


@router.post("/templates/{tid}/archive")
async def archive_template(tid: str, request: Request):
    admin = await C.require_admin(request)
    t = await C.db().templates.find_one({"id": tid}, {"_id": 0})
    if not t:
        raise HTTPException(404, "Not found")
    await C.db().templates.update_one({"id": tid}, {"$set": {"active": not t.get("active", True)}})
    await C.audit(admin, "template.archived" if t.get("active", True) else "template.restored", t["name"])
    return {"active": not t.get("active", True)}


class RenderIn(BaseModel):
    ticket_id: str = ""
    customer_id: str = ""
    order_id: str = ""
    quote_id: str = ""
    invoice_id: Optional[int] = None


@router.post("/templates/{tid}/render")
async def render_template(tid: str, body: RenderIn, request: Request):
    staff = await C.current_staff(request)
    t = await C.db().templates.find_one({"id": tid}, {"_id": 0})
    if not t:
        raise HTTPException(404, "Not found")
    ctx = await context(staff, **body.model_dump())
    body_src = t["body"]
    import xink
    if staff.get("email") and await xink.signature_html(staff["email"]):
        body_src = drop_closing(body_src)          # the Xink signature already closes the mail
    text, miss1 = fill(body_src, ctx, mark=True)
    subject, miss2 = fill(t.get("subject") or "", ctx, mark=True)
    return {"text": text, "subject": subject, "missing": sorted(set(miss1 + miss2))}


CLOSING = re.compile(r"(?is)\n\s*(met\s+)?(vriendelijke|hartelijke|beste|warme)?\s*groet(en|jes)?[,.!]?[ \t]*(\n[^\n]{0,60}){0,2}\s*$"
                     r"|\n\s*(kind|best|warm)\s+regards[,.!]?[ \t]*(\n[^\n]{0,60}){0,2}\s*$")


def drop_closing(text: str) -> str:
    """"Met vriendelijke groeten,\n{{staff.first_name}}" (and the like) off the end: the signature says it."""
    return CLOSING.sub("", text or "").rstrip()

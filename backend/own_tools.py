"""Noxdock's own data for the agents: invoices and payments (Odoo), customers, quotes, tickets, tasks and orders.

It looks like any other connector (program "noxdock"), so the choices per tool, the rights per colleague and the log work the same. It is
always there. Every tool here only reads (the flows are in flow_tools.py), and only what the colleague the agent works for can open in Noxdock: PAGES says which pages, the same
ones the screens ask for. Without a colleague behind it, there is nothing to read."""
import json
import re
from typing import Optional

import core as C
import flow_tools as FT
import mcp_client as M

ID = NAME = "noxdock"
DAY = {"type": "string", "pattern": r"^\d{4}-\d{2}-\d{2}$", "description": "YYYY-MM-DD"}
LIMIT = {"type": "integer", "minimum": 1, "maximum": 100}


def _s(text: str, **kw) -> dict:
    return {"type": "string", "description": text, **kw}


WHO = _s("Part of the name of a customer. Leave it out for all customers together")
MONEY = ("billing", "customers")
TOOLS = [
    ("latest_payments", MONEY, "Payments of customers on invoices, newest payment first, read live from Odoo. Use this for 'the last paid invoice', who paid, and when.",
     {"customer": WHO, "limit": LIMIT}),
    ("find_invoices", MONEY, "Invoices from Odoo with date, due date, total and what is still open, and the totals over everything that matches. For unpaid, overdue and sent invoices.",
     {"state": _s("open: something is still to be paid; overdue: past the due date", enum=["all", "open", "overdue", "paid"]), "customer": WHO, "number": _s("Part of the invoice number"),
      "from": {**DAY, "description": "Invoice date from, YYYY-MM-DD"}, "to": {**DAY, "description": "Invoice date up to and including, YYYY-MM-DD"},
      "sort": _s("newest invoice first is the default", enum=["newest", "oldest", "most_open", "longest_overdue"]), "limit": LIMIT}),
    ("get_invoice", MONEY, "One invoice, read live from Odoo: its lines, VAT and payments.", {"number!": _s("The whole invoice number")}),
    ("find_customers", ("customers",), "Customers with their contact data, services and the environments they have on Clara, Campaigns and VDC.",
     {"text": _s("Part of a name, e-mail address, VAT number or environment. Leave it out for everyone"), "limit": LIMIT}),
    ("find_quotes", ("customers",), "Quotes with amount, state (draft, sent, signed, cancelled) and approval, newest first.",
     {"customer": WHO, "state": _s("State of the quote", enum=["draft", "sent", "signed", "cancelled"]), "limit": LIMIT}),
    ("find_tickets", ("tickets",), "Support tickets, last changed first, without their messages.",
     {"text": _s("Part of the subject, the customer, the e-mail address or the environment, or the ticket number"), "state": _s("active: not solved yet", enum=["all", "active", "solved", "closed"]),
      "mine": {"type": "boolean", "description": "Only the ones assigned to the colleague you work for"}, "limit": LIMIT}),
    ("get_ticket", ("tickets",), "One ticket with its messages.", {"number!": {"type": "integer"}}),
    ("find_tasks", ("tasks",), "Tasks of colleagues, with who does them and when they are due.",
     {"text": _s("Part of the title"), "person": _s("Part of the name of who has to do it"), "state": _s("open is the default", enum=["open", "done", "all"]), "limit": LIMIT}),
    ("find_orders", ("orders",), "Orders (signed quotes that have to be set up) with their steps.",
     {"customer": WHO, "state": _s("open is the default", enum=["open", "delivered", "all"]), "limit": LIMIT}),
    *FT.TOOLS,
]
PAGES = {n: p for n, p, *_ in TOOLS}
FLOWS = {n for n, *_ in FT.TOOLS}


def listed() -> list:
    return [{"name": n, "description": d, "inputSchema": {"type": "object", "additionalProperties": False, "properties": {k.rstrip("!"): v for k, v in p.items()},
                                                          "required": [k[:-1] for k in p if k.endswith("!")]}} for n, _, d, p in TOOLS]


def may(staff: Optional[dict], tool: str) -> bool:
    return bool(staff) and not staff.get("disabled") and any(C.can(staff, p) for p in PAGES.get(tool, ())) and (tool not in FLOWS or FT.may(staff, tool))


async def ensure():
    """At the start: there, with the tools of this version. What the Manager chose for it stays."""
    import agent as A
    await C.db().connectors.update_one({"id": ID}, {"$setOnInsert": {"program": NAME, "name": "Noxdock", "slug": "noxdock", "url": C.PUBLIC_URL or "https://noxdock.com", "enabled": True, "token": None,
                                                                     "tools": [], "created_at": C.iso()}}, upsert=True)
    await A.keep_tools(ID, listed())


class Session:
    """The same three calls as a real connector (mcp_client.Session)."""
    def __init__(self, staff: Optional[dict]):
        self.staff = staff

    async def open(self):
        return {}

    async def tools(self) -> list:
        return listed()

    async def call(self, name: str, args: dict) -> dict:
        if name not in PAGES:
            raise M.MCPError("Unknown tool")
        if not may(self.staff, name):
            raise M.MCPError(f"{(self.staff or {}).get('name') or 'Nobody'} may not see this in Noxdock")
        out = await (getattr(FT, name) if name in FLOWS else globals()[f"_{name}"])(self.staff, {k: v for k, v in (args or {}).items() if v not in (None, "")})
        return {"content": [{"type": "text", "text": json.dumps(out, ensure_ascii=False, default=str)}]}


def _rx(v) -> dict:
    return {"$regex": re.escape(str(v).strip()[:80]), "$options": "i"}


def _n(a: dict, usual: int = 20) -> int:
    try:
        return max(1, min(100, int(a.get("limit") or usual)))
    except (TypeError, ValueError):
        return usual


def _day(v) -> str:
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", str(v)):
        raise M.MCPError("A day looks like 2027-01-31")
    return str(v)


def _pick(d: dict, *keys) -> dict:
    return {k: d[k] for k in keys if d.get(k) not in (None, "", [])}


def _invoice(i: dict) -> dict:
    import odoo as O
    return {"number": i["number"], "customer": i.get("partner_name"), "kind": i.get("kind"), "date": i.get("date"), "due": i.get("due"), "total": i.get("total"), "open": i.get("open"),
            "currency": i.get("currency"), "state": i.get("payment_state"), "days_late": O._days_late(i)}


async def _ids_of(customer) -> Optional[list]:
    rows = await C.db().customers.find({"$or": [{"name": _rx(customer)}, {"company": _rx(customer)}]}, {"_id": 0, "id": 1}).to_list(200)
    return [r["id"] for r in rows]


async def _whose(customer) -> dict:
    return {"$or": [{"partner_name": _rx(customer)}, {"customer_id": {"$in": await _ids_of(customer)}}]}


async def _ready() -> dict:
    import odoo as O
    s = await O.odoo_settings()
    if not O.ready(s):
        raise M.MCPError("Odoo is not connected to Noxdock")
    return s


async def _latest_payments(me: dict, a: dict) -> dict:
    """From what Odoo matched to an invoice. That is there for every way of paying, also when it came in with a bank statement."""
    import odoo as O
    s, n = await _ready(), _n(a, 10)
    domain = [["debit_move_id.move_id.move_type", "=", "out_invoice"]]
    if a.get("customer"):
        ids = [i["odoo_id"] for i in await C.db().invoices.find(await _whose(a["customer"]), {"_id": 0, "odoo_id": 1}).to_list(5000)]
        if not ids:
            return {"payments": [], "note": "No invoices of a customer with that name"}
        domain.append(["debit_move_id.move_id", "in", ids])
    parts = await O.call(s, "account.partial.reconcile", "search_read", [domain], {"fields": ["amount", "debit_move_id", "credit_move_id", "max_date"], "order": "max_date desc, id desc", "limit": n * 3 + 20})
    lines = sorted({p[k][0] for p in parts for k in ("debit_move_id", "credit_move_id")})
    line = {x["id"]: x for x in (await O.call(s, "account.move.line", "read", [lines], {"fields": ["move_id", "date"]}) if lines else [])}
    moves = sorted({x["move_id"][0] for x in line.values()})
    known = {i["odoo_id"]: i for i in await C.db().invoices.find({"odoo_id": {"$in": moves}}, {"_id": 0}).to_list(5000)}
    got: dict = {}
    for p in parts:
        inv, by = line.get(p["debit_move_id"][0]), line.get(p["credit_move_id"][0])
        if not inv or not by or known.get(by["move_id"][0], {}).get("kind") == "refund":          # a credit note is not a payment
            continue
        i, k = known.get(inv["move_id"][0]), (inv["move_id"][0], by["date"])
        if k in got:
            got[k]["paid"] = round(got[k]["paid"] + p["amount"], 2)
        else:
            got[k] = {"paid_on": by["date"], "paid": round(p["amount"], 2), "invoice": _invoice(i) if i else {"number": inv["move_id"][1]}}
    return {"payments": sorted(got.values(), key=lambda x: x["paid_on"], reverse=True)[:n], "read": "live from Odoo"}


async def _find_invoices(me: dict, a: dict) -> dict:
    import odoo as O
    q, state, both = {}, a.get("state", "all"), []
    if state in ("open", "overdue"):
        q.update(open={"$gt": 0}, kind="invoice")
    elif state == "paid":
        q["payment_state"] = {"$in": ["paid", "in_payment"]}
    if a.get("customer"):
        both.append(await _whose(a["customer"]))
    if a.get("number"):
        q["number"] = _rx(a["number"])
    day = {**({"$gte": _day(a["from"])} if a.get("from") else {}), **({"$lte": _day(a["to"])} if a.get("to") else {})}
    if day:
        q["date"] = day
    if both:
        q["$and"] = both
    rows = await C.db().invoices.find(q, {"_id": 0}).sort([("date", -1), ("odoo_id", -1)]).to_list(5000)
    if state == "overdue":
        rows = [r for r in rows if O._days_late(r) > 0]
    sort = a.get("sort")
    if sort == "oldest":
        rows.reverse()
    elif sort == "most_open":
        rows.sort(key=lambda r: -(r.get("open") or 0))
    elif sort == "longest_overdue":
        rows.sort(key=lambda r: -O._days_late(r))
    sign = lambda r: -1 if r.get("kind") == "refund" else 1          # noqa: E731
    return {"found": len(rows), "total": round(sum(sign(r) * (r.get("total") or 0) for r in rows), 2), "open": round(sum(sign(r) * abs(r.get("open") or 0) for r in rows), 2),
            "overdue": round(sum(r["open"] for r in rows if O._days_late(r) > 0), 2), "invoices": [_invoice(r) for r in rows[:_n(a)]],
            "copied_from_odoo_at": max((r.get("synced_at") or "" for r in rows), default=None),
            **({"note": "These are the newest by invoice date. latest_payments says when something was paid"} if state == "paid" else {})}


async def _get_invoice(me: dict, a: dict) -> dict:
    import odoo as O
    from fastapi import HTTPException
    i = await C.db().invoices.find_one({"number": {"$regex": f"^{re.escape(str(a.get('number', '')).strip())}$", "$options": "i"}}, {"_id": 0})
    if not i:
        raise M.MCPError("There is no invoice with that number. find_invoices can look for a part of it")
    try:
        d = await O.detail(i)
    except HTTPException as e:
        raise M.MCPError(str(e.detail)) from None
    return {**_invoice(i), **_pick(d, "untaxed", "tax", "ref", "note"), "payments": [_pick(p, "date", "amount", "journal") for p in d["payments"]],
            "lines": [_pick(x, "name", "qty", "price", "discount", "subtotal", "total") for x in d["lines"]]}


async def _find_customers(me: dict, a: dict) -> dict:
    q = {"$or": [{k: _rx(a["text"])} for k in ("name", "company", "email", "vat", "platforms.tenant_name")]} if a.get("text") else {}
    rows = await C.db().customers.find(q, {"_id": 0}).sort("name", 1).to_list(_n(a))
    return {"found": await C.db().customers.count_documents(q), "customers": [
        {**_pick(c, "name", "kind", "company", "email", "phone", "vat", "street", "zip", "city", "country"),
         "services": [_pick(s, "product_name", "status", "price", "period", "starts_on", "tenant_name") for s in c.get("services") or []],
         "environments": [_pick(p, "platform", "tenant_name") for p in c.get("platforms") or []]} for c in rows]}


async def _find_quotes(me: dict, a: dict) -> dict:
    q = {**({"$or": [{"customer_name": _rx(a["customer"])}, {"customer_id": {"$in": await _ids_of(a["customer"])}}]} if a.get("customer") else {}), **({"state": a["state"]} if a.get("state") else {})}
    rows = await C.db().quotes.find(q, {"_id": 0}).sort("created_at", -1).to_list(2000)
    return {"found": len(rows), "amount": round(sum(r.get("amount") or 0 for r in rows), 2), "quotes": [
        {**_pick(r, "name", "customer_name", "amount", "state", "created_at", "sent_at", "signed_on", "signed_by", "validity"), "approval": (r.get("approval") or {}).get("state")} for r in rows[:_n(a)]]}


TICKET = ("number", "subject", "status", "priority", "customer_name", "customer_email", "tenant_name", "platform", "assigned_name", "category_name", "created_at", "updated_at")


async def _find_tickets(me: dict, a: dict) -> dict:
    q: dict = {}
    if a.get("state") == "active":
        q["status"] = {"$in": ["open", "in_progress", "waiting"]}
    elif a.get("state") in ("solved", "closed"):
        q["status"] = a["state"]
    if a.get("mine"):
        q["assigned_to"] = me["id"]
    if a.get("text"):
        t = str(a["text"]).strip().lstrip("#")
        q["$or"] = [{k: _rx(a["text"])} for k in ("subject", "customer_name", "customer_email", "tenant_name")] + ([{"number": int(t)}] if t.isdigit() and len(t) < 10 else [])
    rows = await C.db().tickets.find(q, {"_id": 0, "messages": 0, "diagnostics": 0, "events": 0}).sort("updated_at", -1).to_list(_n(a))
    return {"found": await C.db().tickets.count_documents(q), "tickets": [_pick(r, *TICKET) for r in rows]}


async def _get_ticket(me: dict, a: dict) -> dict:
    t = await C.db().tickets.find_one({"number": a.get("number")}, {"_id": 0}) if isinstance(a.get("number"), int) else None
    if not t:
        raise M.MCPError("There is no ticket with that number")
    return {**_pick(t, *TICKET), "messages": [{"at": m.get("at"), "by": m.get("by_name"), "customer": m.get("by_kind") == "customer", "internal": bool(m.get("internal")), "text": (m.get("text") or "")[:3000]}
                                              for m in (t.get("messages") or [])[-30:]]}


async def _find_tasks(me: dict, a: dict) -> dict:
    q: dict = {"$or": [{"agent.hidden": {"$ne": True}}, {"created_by_id": me["id"]}]}          # private work for an agent stays private
    if a.get("state", "open") != "all":
        q["status"] = {"$in": ["todo", "doing"] if a.get("state", "open") == "open" else ["done", "cancelled"]}
    if a.get("text"):
        q["title"] = _rx(a["text"])
    if a.get("person"):
        q["assignee_name"] = _rx(a["person"])
    rows = await C.db().tasks.find(q, {"_id": 0}).sort([("due_at", 1), ("created_at", -1)]).to_list(_n(a))
    return {"found": await C.db().tasks.count_documents(q), "tasks": [
        {**_pick(r, "title", "status", "assignee_name", "created_by", "due_at", "category_name", "ticket_number", "created_at"), "notes": (r.get("notes") or "")[:500]} for r in rows]}


async def _find_orders(me: dict, a: dict) -> dict:
    import orders as Q
    q: dict = {"status": {"$in": Q.OPEN}} if a.get("state", "open") == "open" else {"status": "delivered"} if a.get("state") == "delivered" else {}
    if a.get("customer"):
        q["customer_name"] = _rx(a["customer"])
    rows = await C.db().orders.find(q, {"_id": 0}).sort("created_at", -1).to_list(_n(a))
    return {"found": await C.db().orders.count_documents(q), "orders": [
        {**_pick(r, "number", "title", "status", "customer_name", "amount", "assignee_name", "due_at", "quote_name", "created_at"), "steps": [_pick(i, "name", "done") for i in r.get("items") or []]} for r in rows]}

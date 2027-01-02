"""Who has an invoice that is past its due date, and what that means: everybody sees it wherever that customer shows up, and no agent
starts work for that customer until it is paid. An invoice that is open but not due yet blocks nothing.

Everything comes from Noxdock's copy of Odoo's invoices (odoo.sync_invoices, every 15 minutes). Before somebody is refused the late
invoices are looked up in Odoo itself once more, so a payment of a minute ago counts."""
import logging
import re
import time
from typing import Optional

from fastapi import APIRouter, HTTPException, Request

import core as C

router = APIRouter(prefix="/api", tags=["billing"])
logger = logging.getLogger("noxdock.billing")


def _today() -> str:
    from datetime import datetime
    from zoneinfo import ZoneInfo
    return datetime.now(ZoneInfo("Europe/Brussels")).strftime("%Y-%m-%d")


async def _late(customer_id: Optional[str] = None) -> list:
    return await C.db().invoices.find({"kind": "invoice", "open": {"$gt": 0.004}, "due": {"$ne": None, "$lt": _today()},
                                       "customer_id": customer_id or {"$ne": None}}, {"_id": 0}).sort("due", 1).to_list(5000)


def _sum(rows: list) -> dict:
    from datetime import date
    oldest = rows[0]["due"]
    return {"count": len(rows), "amount": round(sum(i["open"] for i in rows), 2), "oldest_due": oldest,
            "days_late": (date.fromisoformat(_today()) - date.fromisoformat(oldest)).days, "numbers": [i.get("number") for i in rows]}


async def blocked(customer_id: Optional[str]) -> Optional[dict]:
    """None, or what this customer still has to pay: {customer_id, name, count, amount, oldest_due, days_late, numbers}."""
    rows = await _late(customer_id) if customer_id else []
    if not rows:
        return None
    c = await C.db().customers.find_one({"id": customer_id}, {"_id": 0, "name": 1}) or {}
    return {"customer_id": customer_id, "name": c.get("name") or rows[0].get("partner_name") or "This customer", **_sum(rows)}


_asked: dict = {}


async def recheck(customer_id: str, older_than: int = 5) -> None:
    """Ask Odoo itself about the late invoices of this customer, unless that was just done. Without Odoo, what Noxdock knows stays."""
    import odoo
    if time.time() - _asked.get(customer_id, 0.0) < older_than:
        return
    rows = await _late(customer_id)
    s = await odoo.odoo_settings()
    if not rows or not odoo.ready(s):
        return
    try:
        now = {m["id"]: m for m in await odoo.call(s, "account.move", "search_read", [[["id", "in", [i["odoo_id"] for i in rows]], ["state", "=", "posted"]]],
                                                   {"fields": ["id", "amount_residual", "payment_state", "invoice_date_due", "state"]}) or []}
    except Exception as e:  # noqa: BLE001
        logger.warning("late invoices of %s: %s", customer_id, e)
        return
    _asked[customer_id] = time.time()
    for i in rows:
        m = now.get(i["odoo_id"])
        if not m:             # cancelled, or back to draft
            await C.db().invoices.update_one({"odoo_id": i["odoo_id"]}, {"$set": {"open": 0, "payment_state": "cancelled"}})
        elif "amount_residual" in m:           # payment_state stays for the sync: that is what starts the flow "invoice paid"
            await C.db().invoices.update_one({"odoo_id": i["odoo_id"]}, {"$set": {"open": m["amount_residual"] or 0, "due": m.get("invoice_date_due") or i["due"]}})


async def guard(customer_id: Optional[str]) -> None:
    """402 when agents may not start for this customer."""
    if not customer_id or not await blocked(customer_id):
        return
    await recheck(customer_id, 25)         # planned work tries again every half minute
    b = await blocked(customer_id)
    if b:
        many = b["count"] > 1
        raise HTTPException(402, f"{b['name']} has {b['count'] if many else 'an'} overdue invoice{'s' if many else ''}, {b['days_late']} day{'' if b['days_late'] == 1 else 's'} past the due date. "
                                 f"No agent can start for this customer until {'they are' if many else 'it is'} paid.")


async def customer_of(task: dict) -> Optional[str]:
    """Which customer a task is for: the one chosen with the prompt, else the one of its ticket."""
    if cid := (task.get("agent") or {}).get("customer_id") or task.get("customer_id"):
        return cid
    if task.get("ticket_id"):
        t = await C.db().tickets.find_one({"id": task["ticket_id"]}, {"_id": 0, "account": 1}) or {}
        return (t.get("account") or {}).get("id")
    return None


async def guard_task(task: dict) -> None:
    await guard(await customer_of(task))


_LEGAL = re.compile(r"\b(vzw|asbl|bv|bvba|nv|vof|srl|sa|comm\.?v|gcv|cv|ltd|gmbh|b\.v\.|n\.v\.)(?=\W|$)", re.I)


async def mentioned(text: str) -> Optional[dict]:
    """The blocked customer that is named in a prompt without being chosen. To ask about, not to refuse: the prompt can be about the unpaid invoice itself."""
    low = f" {re.sub(r'[^0-9a-zà-ÿ]+', ' ', (text or '').lower())} "
    for cid in {i["customer_id"] for i in await _late()}:
        c = await C.db().customers.find_one({"id": cid}, {"_id": 0, "name": 1, "platforms": 1}) or {}
        for n in [c.get("name"), *(p.get("tenant_name") for p in c.get("platforms") or [])]:
            n = re.sub(r"[^0-9a-zà-ÿ]+", " ", _LEGAL.sub(" ", (n or "").lower())).strip()
            if len(n) >= 3 and f" {n} " in low:
                return await blocked(cid)
    return None


@router.get("/billing/late")
async def late(request: Request):
    """Every customer with an overdue invoice. Who may not open Billing or Customers sees that it is so, not how much."""
    staff = await C.current_staff(request)
    money = C.can(staff, "billing") or C.can(staff, "customers")
    by: dict = {}
    for i in await _late():
        by.setdefault(i["customer_id"], []).append(i)
    names = {c["id"]: c["name"] for c in await C.db().customers.find({"id": {"$in": list(by)}}, {"_id": 0, "id": 1, "name": 1}).to_list(5000)}
    out = [{"customer_id": cid, "name": names[cid], **_sum(rows)} for cid, rows in by.items() if cid in names]
    if not money:
        out = [{k: x[k] for k in ("customer_id", "name", "count", "days_late")} for x in out]
    return {"customers": sorted(out, key=lambda x: -x["days_late"]), "money": money}


@router.post("/customers/{cid}/recheck-payment")
async def recheck_now(cid: str, request: Request):
    """'It has been paid': look in Odoo now instead of at the next sync."""
    await C.current_staff(request)
    await recheck(cid)
    b = await blocked(cid)
    from realtime import hub
    await hub.to_all_staff({"t": "billing.late"})
    return {"blocked": bool(b)}

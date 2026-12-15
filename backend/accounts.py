"""Which Koodh customer is this? — for every ticket, chat, call and e-mail.

Noxdock looks it up when something comes in and stores it on the ticket / chat / call as "account":
  1. platform     the Clara site, Campaigns workspace or VDC application is linked to a customer
  2. email        the sender is the customer's e-mail, or one of their contacts in Odoo
  3. domain       the sender's company domain matches the customer's (never for gmail.com, telenet.be, …)
With the account, Noxdock shows at once: open and late invoices, the customer's services and products, quotes,
and their earlier tickets (GET /api/accounts/{id}/summary). Colleagues without Customers or Billing see the name only.
"""
import logging
from typing import Optional

from fastapi import APIRouter, HTTPException, Request

import core as C

router = APIRouter(prefix="/api", tags=["accounts"])
logger = logging.getLogger("noxdock.accounts")
FREEMAIL = {"gmail.com", "googlemail.com", "hotmail.com", "hotmail.be", "outlook.com", "outlook.be", "live.com", "live.be", "msn.com",
            "yahoo.com", "yahoo.fr", "icloud.com", "me.com", "mac.com", "telenet.be", "skynet.be", "proximus.be", "scarlet.be", "gmx.com",
            "gmx.net", "proton.me", "protonmail.com", "orange.fr", "free.fr", "kpnmail.nl", "ziggo.nl", "aol.com", "mail.com", "pandora.be"}
FIELDS = {"_id": 0, "id": 1, "name": 1, "email": 1, "contact_emails": 1, "manual_emails": 1, "platforms": 1}


def _domain(email: str) -> str:
    return email.rsplit("@", 1)[-1].strip().lower() if "@" in (email or "") else ""


async def match(*, platform: str = "", tenant_id: str = "", email: str = "") -> Optional[dict]:
    """→ {"id", "name", "match": platform|email|domain} or None."""
    d = C.db().customers
    if platform and tenant_id:
        c = await d.find_one({"platforms": {"$elemMatch": {"platform": platform, "tenant_id": tenant_id}}}, FIELDS)
        if c:
            return {"id": c["id"], "name": c["name"], "match": "platform"}
    email = (email or "").strip().lower()
    if email:
        c = await d.find_one({"$or": [{"email_lc": email}, {"contact_emails": email}, {"manual_emails": email}]}, FIELDS)
        if c:
            return {"id": c["id"], "name": c["name"], "match": "email"}
        dom = _domain(email)
        if dom and dom not in FREEMAIL and not dom.endswith("koodh.com"):
            rows = await d.find({"domains": dom}, FIELDS).to_list(3)
            if len(rows) == 1:           # two customers on one domain: don't guess
                return {"id": rows[0]["id"], "name": rows[0]["name"], "match": "domain"}
    return None


async def index(c: dict):
    """Keep the lookup fields of a customer up to date (after saving it or syncing its Odoo contacts)."""
    emails = [e for e in [(c.get("email") or "").lower(), *(c.get("contact_emails") or []), *(c.get("manual_emails") or [])] if e]
    doms = sorted({_domain(e) for e in emails if _domain(e) and _domain(e) not in FREEMAIL})
    await C.db().customers.update_one({"id": c["id"]}, {"$set": {"email_lc": (c.get("email") or "").strip().lower() or None, "domains": doms}})


async def sync_contacts(s: dict) -> int:
    """E-mail addresses of every contact person of each customer in Odoo."""
    import odoo
    rows = await C.db().customers.find({"odoo_partner_id": {"$ne": None}}, {"_id": 0}).to_list(5000)
    by_partner = {c["odoo_partner_id"]: c for c in rows}
    if not by_partner:
        return 0
    contacts = await odoo.call(s, "res.partner", "search_read", [[["commercial_partner_id", "in", list(by_partner)], ["email", "!=", False]]],
                               {"fields": ["email", "commercial_partner_id"], "limit": 20000})
    found = {}
    for p in contacts or []:
        cp = (p.get("commercial_partner_id") or [None])[0]
        for e in str(p.get("email") or "").replace(";", ",").split(","):
            e = e.strip().lower()
            if "@" in e:
                found.setdefault(cp, set()).add(e)
    for pid, c in by_partner.items():
        emails = sorted(found.get(pid, set()))
        if emails != sorted(c.get("contact_emails") or []):
            await C.db().customers.update_one({"id": c["id"]}, {"$set": {"contact_emails": emails}})
        await index({**c, "contact_emails": emails})
    return len(contacts or [])


async def link_open() -> int:
    """Tickets, chats and calls that came in before their customer existed (or before a contact was added)."""
    n = 0
    for coll in ("tickets", "chats", "calls"):
        q = {"account": None} if coll != "tickets" else {"account": None, "status": {"$in": ["open", "in_progress", "waiting"]}}
        for x in await C.db()[coll].find(q, {"_id": 0, "id": 1, "platform": 1, "tenant_id": 1, "customer_email": 1}).to_list(2000):
            a = await match(platform=x.get("platform", ""), tenant_id=x.get("tenant_id", ""), email=x.get("customer_email", ""))
            if a:
                await C.db()[coll].update_one({"id": x["id"]}, {"$set": {"account": a}})
                n += 1
    return n


def _late(inv: dict) -> int:
    from odoo import _days_late
    return _days_late(inv)


@router.get("/accounts/{cid}/summary")
async def summary(cid: str, request: Request):
    """What a colleague needs to see at once while helping this customer."""
    staff = await C.current_staff(request)
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0})
    if not c:
        raise HTTPException(404, "Not found")
    out = {"id": c["id"], "name": c["name"], "email": c.get("email"), "can_open": C.can(staff, "customers")}
    if C.can(staff, "billing") or C.can(staff, "customers"):
        inv = await C.db().invoices.find({"customer_id": cid, "kind": "invoice", "open": {"$gt": 0}}, {"_id": 0}).sort("due", 1).to_list(50)
        for i in inv:
            i["days_late"] = _late(i)
        out["invoices"] = {"open": round(sum(i["open"] for i in inv), 2), "late": round(sum(i["open"] for i in inv if i["days_late"] > 0), 2),
                           "max_days_late": max([i["days_late"] for i in inv] or [0]),
                           "rows": [{k: i.get(k) for k in ("odoo_id", "number", "due", "open", "days_late")} for i in inv[:6]]}
        out["payment"] = c.get("payment")
    if C.can(staff, "customers"):
        out["services"] = [{k: s.get(k) for k in ("id", "product_name", "status", "platform", "tenant_name", "price", "period")} for s in c.get("services") or []]
        out["quotes"] = await C.db().quotes.find({"customer_id": cid, "state": {"$in": ["draft", "sent"]}},
                                                 {"_id": 0, "id": 1, "name": 1, "state": 1, "amount": 1}).sort("created_at", -1).to_list(5)
        out["unread"] = await C.db().customer_messages.count_documents({"customer_id": cid, "unread": True})
    if C.can(staff, "tickets"):
        out["tickets"] = await C.db().tickets.find({"account.id": cid}, {"_id": 0, "id": 1, "number": 1, "subject": 1, "status": 1, "created_at": 1}
                                                   ).sort("created_at", -1).to_list(8)
    return out


from pydantic import BaseModel, Field  # noqa: E402


class AccountIn(BaseModel):
    customer_id: Optional[str] = Field(None, max_length=40)   # None: not this customer
    remember: bool = True                                      # add the sender's e-mail to the customer for next time


@router.put("/tickets/{tid}/account")
async def set_account(tid: str, body: AccountIn, request: Request):
    """Link a ticket to the right customer by hand (or unlink it)."""
    staff = await C.require_page(request, "tickets")
    t = await C.db().tickets.find_one({"id": tid}, {"_id": 0, "id": 1, "number": 1, "customer_email": 1})
    if not t:
        raise HTTPException(404, "Not found")
    acc = None
    if body.customer_id:
        c = await C.db().customers.find_one({"id": body.customer_id}, {"_id": 0})
        if not c:
            raise HTTPException(400, "Unknown customer")
        acc = {"id": c["id"], "name": c["name"], "match": "manual"}
        email = (t.get("customer_email") or "").strip().lower()
        if body.remember and "@" in email and email not in (c.get("contact_emails") or []) + (c.get("manual_emails") or []) and email != (c.get("email") or "").lower():
            await C.db().customers.update_one({"id": c["id"]}, {"$addToSet": {"manual_emails": email}})   # Odoo's sync never removes these
            await index({**c, "manual_emails": [*(c.get("manual_emails") or []), email]})
    await C.db().tickets.update_one({"id": tid}, {"$set": {"account": acc or {"id": None, "name": None, "match": "none"}},
                                                  "$push": {"events": {"at": C.iso(), "by": staff["name"],
                                                                       "text": f"Customer: {acc['name']}" if acc else "Not linked to a customer"}}})
    await C.audit(staff, "ticket.account", f"#{t['number']}", customer=acc["name"] if acc else None)
    return {"account": acc}

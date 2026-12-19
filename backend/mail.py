"""Microsoft 365: e-mail as a channel (payments@koodh.com, info@koodh.com become tickets) and the colleagues' Outlook calendars.

Microsoft 365 through Microsoft Graph, with an app registration of its own (client credentials):
  * application permissions Mail.ReadWrite, Mail.Send and Calendars.ReadWrite (reading the calendars, and writing an
    appointment for a new order), admin consent;
  * limited with an Exchange ApplicationAccessPolicy to a mail-enabled security group holding only the two support
    mailboxes and the Koodh Support colleagues, so the app can't reach any other mailbox or calendar.
Calendars: today and tomorrow, every 5 minutes. In a meeting shown as Busy or Out of office you show
"In a meeting" and no chats or calls ring for you.
Tenant id, client id and client secret are entered in Noxdock → Settings → E-mail (the secret is stored encrypted
and never shown again).

Every minute Noxdock reads the new mail in each mailbox's inbox:
  * a new conversation → a new ticket (channel "email") in that mailbox's queue (payments@ → Payments, info@ → All);
  * a reply in the same conversation → a message on that ticket (reopens it when it was solved);
  * auto-replies, bounces and mail from our own mailboxes are skipped, so two systems never answer each other;
  * the mail is marked as read in Outlook, attachments of accepted types (≤ 10 MB) come along.
A reply from Koodh Support on such a ticket goes out as a real reply from that mailbox (same thread in Outlook);
internal notes never leave Noxdock.
"""
import asyncio
import base64
import logging
import os
import re
from datetime import timedelta
from typing import List, Optional

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C

router = APIRouter(prefix="/api", tags=["mail"])
logger = logging.getLogger("noxdock.mail")
GRAPH = "https://graph.microsoft.com/v1.0"
EVERY = 60
MAX_ATTACHMENT = 10 * 1024 * 1024
MAX_REPLY_ATTACHMENT = 3 * 1024 * 1024
QUEUES = {"payments": "Payments", "quotes": "Quotes", "all": "All"}
DEFAULT_MAILBOXES = [{"address": "payments@koodh.com", "queue": "payments", "enabled": True},
                     {"address": "info@koodh.com", "queue": "all", "enabled": True}]
EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[A-Za-z]{2,24}$")
GUID = re.compile(r"^[0-9a-fA-F-]{36}$")
_token: dict = {"value": None, "exp": 0.0}


# ── settings ──────────────────────────────────────────────────────────────
async def mail_settings() -> dict:
    s = await C.db().settings.find_one({"_id": "mail"}, {"_id": 0}) or {}
    s.setdefault("mailboxes", [dict(m) for m in DEFAULT_MAILBOXES])
    return s


def public_settings(s: dict) -> dict:
    return {"tenant_id": s.get("tenant_id", ""), "client_id": s.get("client_id", ""), "has_secret": bool(s.get("client_secret")),
            "enabled": bool(s.get("enabled")), "mailboxes": s.get("mailboxes", []), "last_run_at": s.get("last_run_at"),
            "last_error": s.get("last_error"), "queues": QUEUES, "calendars": s.get("calendars", True)}


def ready(s: dict) -> bool:
    return bool(s.get("enabled") and s.get("tenant_id") and s.get("client_id") and s.get("client_secret"))


# ── Graph ─────────────────────────────────────────────────────────────────
async def token(s: dict) -> str:
    import time
    if _token["value"] and _token["exp"] > time.time() + 60 and _token.get("key") == (s["tenant_id"], s["client_id"]):
        return _token["value"]
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.post(f"https://login.microsoftonline.com/{s['tenant_id']}/oauth2/v2.0/token",
                         data={"grant_type": "client_credentials", "client_id": s["client_id"], "client_secret": C.decrypt(s["client_secret"]),
                               "scope": "https://graph.microsoft.com/.default"})
    if r.status_code != 200:
        err = (r.json() if r.headers.get("content-type", "").startswith("application/json") else {}).get("error_description", "")
        raise RuntimeError(f"Microsoft sign-in failed: {err.splitlines()[0][:200] if err else r.status_code}")
    data = r.json()
    _token.update(value=data["access_token"], exp=time.time() + int(data.get("expires_in", 3600)), key=(s["tenant_id"], s["client_id"]))
    return _token["value"]


async def graph(s: dict, method: str, path: str, *, json_body=None, params=None, text_body=False):
    headers = {"Authorization": f"Bearer {await token(s)}"}
    if text_body:
        headers["Prefer"] = 'outlook.body-content-type="text"'
    if path.endswith("/calendarView"):
        headers["Prefer"] = 'outlook.timezone="UTC"'
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.request(method, GRAPH + path, headers=headers, json=json_body, params=params)
    if r.status_code >= 400:
        try:
            msg = r.json().get("error", {}).get("message", "")
        except ValueError:
            msg = ""
        raise RuntimeError(f"Graph {r.status_code}: {msg[:200]}")
    return r.json() if r.content else {}


# ── reading ───────────────────────────────────────────────────────────────
def _addr(x: dict) -> tuple:
    e = (x or {}).get("emailAddress") or {}
    return (e.get("address") or "").strip().lower(), (e.get("name") or "").strip()


def is_automatic(msg: dict, own: set) -> bool:
    sender, _ = _addr(msg.get("from"))
    if not sender or sender in own:
        return True
    if re.match(r"^(mailer-daemon|postmaster|no-?reply|noreply|do-not-reply)@", sender):
        return True
    h = {x.get("name", "").lower(): (x.get("value") or "").lower() for x in msg.get("internetMessageHeaders") or []}
    if h.get("auto-submitted", "no") != "no" or h.get("precedence") in ("bulk", "junk", "auto_reply", "list") or "x-autoreply" in h:
        return True
    return False


def _org(domain: str) -> str:
    """Rough organisational domain: the last two labels (three for co.uk-style endings)."""
    parts = [x for x in (domain or "").lower().strip(".").split(".") if x]
    n = 3 if len(parts) > 2 and len(parts[-2]) <= 3 and len(parts[-1]) == 2 and parts[-2] in ("co", "com", "org", "net", "ac", "gov") else 2
    return ".".join(parts[-n:])


def sender_check(msg: dict) -> dict:
    """Is the From address really the sender? Read from the Authentication-Results that Microsoft 365 writes.
    pass: DMARC/compauth pass, or SPF/DKIM pass for the From domain itself. fail: DMARC or compauth fail.
    unknown: no usable results. Only 'pass' links a mail to a customer by itself."""
    sender, _ = _addr(msg.get("from"))
    from_dom = sender.rsplit("@", 1)[-1] if "@" in sender else ""
    results = " ; ".join((x.get("value") or "") for x in msg.get("internetMessageHeaders") or []
                         if (x.get("name") or "").lower() in ("authentication-results", "arc-authentication-results")).lower()
    if not results:
        return {"verdict": "unknown", "detail": "no SPF/DKIM/DMARC results in the mail"}

    def res(name):
        m = re.search(rf"\b{name}=(\w+)", results)
        return m.group(1) if m else "none"

    def val(name):
        m = re.search(rf"\b{re.escape(name)}=([^\s;]+)", results)
        return m.group(1).strip('"').lower() if m else ""
    spf, dkim, dmarc, comp = res("spf"), res("dkim"), res("dmarc"), res("compauth")
    mailfrom = val("smtp.mailfrom").rsplit("@", 1)[-1]
    dkim_d = val("header.d")
    detail = f"SPF {spf}, DKIM {dkim}, DMARC {dmarc}" + (f", compauth {comp}" if comp != "none" else "")
    aligned = lambda d: bool(d) and bool(from_dom) and _org(d) == _org(from_dom)  # noqa: E731
    if dmarc == "fail" or comp == "fail":
        return {"verdict": "fail", "detail": detail}
    if dmarc in ("pass", "bestguesspass") or comp == "pass" or (spf == "pass" and aligned(mailfrom)) or (dkim == "pass" and aligned(dkim_d)):
        return {"verdict": "pass", "detail": detail}
    return {"verdict": "fail" if "fail" in (spf, dkim) else "unknown", "detail": detail}


def clean_text(body: str) -> str:
    """Plain text of the mail, without the long quoted history below a reply."""
    text = (body or "").replace("\r\n", "\n")
    for marker in (r"\n-{2,}\s*Original Message\s*-{2,}", r"\nFrom: .+\nSent: ", r"\nVan: .+\nVerzonden: ", r"\nOn .{5,80} wrote:\n", r"\nOp .{5,80} schreef .{0,60}:\n"):
        m = re.search(marker, text, flags=re.I)
        if m and m.start() > 20:
            text = text[:m.start()]
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text[:20000] or "(empty e-mail)"


async def _attachments(s: dict, mailbox: str, msg_id: str) -> tuple:
    import files as F
    saved, skipped = [], []
    data = await graph(s, "GET", f"/users/{mailbox}/messages/{msg_id}/attachments")
    for a in data.get("value", [])[:15]:
        name = (a.get("name") or "file")[:120]
        ctype = (a.get("contentType") or "").split(";")[0].lower()
        if a.get("@odata.type") != "#microsoft.graph.fileAttachment" or a.get("isInline"):
            continue
        if ctype not in F.ALLOWED or int(a.get("size") or 0) > MAX_ATTACHMENT or not a.get("contentBytes"):
            skipped.append(name)
            continue
        saved.append(await F.save_bytes(base64.b64decode(a["contentBytes"]), name, ctype, {"kind": "customer", "id": "email"}))
    return saved, skipped


async def import_message(s: dict, box: dict, msg: dict, own: set) -> Optional[str]:
    """One mail → a new ticket or a message on the ticket of its conversation. Returns the ticket id."""
    from tickets import add_message, create_ticket
    mailbox = box["address"]
    mid = msg.get("internetMessageId") or msg["id"]
    if await C.db().mail_seen.find_one({"_id": mid}):
        return None
    await C.db().mail_seen.insert_one({"_id": mid, "mailbox": mailbox, "at": C.iso()})
    await graph(s, "PATCH", f"/users/{mailbox}/messages/{msg['id']}", json_body={"isRead": True})
    if is_automatic(msg, own):
        return None
    sender, name = _addr(msg.get("from"))
    text = clean_text((msg.get("body") or {}).get("content", ""))
    files, skipped = await _attachments(s, mailbox, msg["id"]) if msg.get("hasAttachments") else ([], [])
    if skipped:
        text += f"\n\n[Not imported: {', '.join(skipped)} — open the mail in Outlook ({mailbox})]"
    customer = {"kind": "customer", "id": sender, "name": name or sender, "email": sender}
    check = sender_check(msg)
    t = await C.db().tickets.find_one({"mail.conversation_id": msg.get("conversationId"), "mail.mailbox": mailbox}, {"_id": 0})
    if t and t["status"] != "closed":
        await add_message(t, customer, text, attachments=files,
                          extra=None if check["verdict"] == "pass" else {"unverified": True, "auth": check["detail"]})
        await C.db().tickets.update_one({"id": t["id"]}, {"$set": {"mail.last_message_id": msg["id"]}})
        return t["id"]
    t = await create_ticket(subject=msg.get("subject") or "(no subject)", text=text, by=customer, channel="email",
                            customer={"platform": "email", "platform_name": f"E-mail · {mailbox}", "id": sender, "name": name or sender,
                                      "email": sender, "tenant_id": "", "tenant_name": ""},
                            attachments=files, queue=box.get("queue") or "all", sender_check=check)
    await C.db().tickets.update_one({"id": t["id"]}, {"$set": {"mail": {"mailbox": mailbox, "conversation_id": msg.get("conversationId"),
                                                                        "last_message_id": msg["id"]}}})
    return t["id"]


async def poll_once() -> dict:
    s = await mail_settings()
    if not ready(s):
        return {"skipped": "E-mail is not set up"}
    own = {b["address"].lower() for b in s["mailboxes"]}
    out, err = {}, None
    boxes = s["mailboxes"]
    for i, box in enumerate(boxes):
        if not box.get("enabled"):
            continue
        # start from the moment a mailbox is switched on: no flood of old mail
        since = box.get("cursor") or C.iso(C.now() - timedelta(minutes=5))
        try:
            data = await graph(s, "GET", f"/users/{box['address']}/mailFolders/inbox/messages", text_body=True, params={
                "$filter": f"receivedDateTime ge {since[:19]}Z", "$orderby": "receivedDateTime asc", "$top": "25",
                "$select": "id,subject,from,receivedDateTime,body,conversationId,internetMessageId,hasAttachments,internetMessageHeaders"})
            n = 0
            for msg in data.get("value", []):
                if await import_message(s, box, msg, own):
                    n += 1
                boxes[i]["cursor"] = msg.get("receivedDateTime") or since
            boxes[i].setdefault("cursor", since)
            out[box["address"]] = n
        except Exception as e:  # noqa: BLE001 — one mailbox failing must not stop the others
            err = f"{box['address']}: {e}"
            logger.warning(f"[mail] {err}")
    await C.db().settings.update_one({"_id": "mail"}, {"$set": {"mailboxes": boxes, "last_run_at": C.iso(), "last_error": err}}, upsert=True)
    return {"imported": out, "error": err}


# ── Outlook calendars of the colleagues ──────────────────────────────────
BUSY = ("busy", "oof")


async def refresh_calendars() -> dict:
    """Today and tomorrow from each colleague's Outlook calendar (their own address, or the one set in Accounts)."""
    s = await mail_settings()
    if not (s.get("tenant_id") and s.get("client_id") and s.get("client_secret") and s.get("calendars", True)):
        return {"skipped": True}
    start = C.now().replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(hours=2)
    end = start + timedelta(days=2, hours=4)
    done = {}
    for st in await C.db().staff.find({"disabled": {"$ne": True}, "calendar_off": {"$ne": True}}, {"_id": 0, "id": 1, "email": 1, "calendar_email": 1}).to_list(200):
        addr = st.get("calendar_email") or st["email"]
        try:
            data = await graph(s, "GET", f"/users/{addr}/calendarView", params={
                "startDateTime": start.strftime("%Y-%m-%dT%H:%M:%SZ"), "endDateTime": end.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "$select": "subject,start,end,showAs,isAllDay,isCancelled,location,webLink,isOnlineMeeting", "$orderby": "start/dateTime", "$top": "60"})
            events = [{"subject": (e.get("subject") or "(no subject)")[:140], "start": e["start"]["dateTime"][:19] + "Z", "end": e["end"]["dateTime"][:19] + "Z",
                       "show_as": e.get("showAs"), "all_day": bool(e.get("isAllDay")), "location": ((e.get("location") or {}).get("displayName") or "")[:120],
                       "online": bool(e.get("isOnlineMeeting")), "link": e.get("webLink")}
                      for e in data.get("value", []) if not e.get("isCancelled")]
            await C.db().calendars.update_one({"_id": st["id"]}, {"$set": {"email": addr, "events": events, "at": C.iso(), "error": None}}, upsert=True)
            done[addr] = len(events)
        except Exception as e:  # noqa: BLE001
            await C.db().calendars.update_one({"_id": st["id"]}, {"$set": {"email": addr, "at": C.iso(), "error": str(e)[:200]}}, upsert=True)
    return done


def meeting_now(cal: Optional[dict]) -> Optional[dict]:
    """The meeting someone is in right now (Busy or Out of office, not all-day), if any."""
    now = C.iso()[:19] + "Z"
    for e in (cal or {}).get("events") or []:
        if e.get("show_as") in BUSY and not e.get("all_day") and e["start"] <= now < e["end"]:
            return e
    return None


async def in_meeting_ids() -> set:
    rows = await C.db().calendars.find({}, {"_id": 1, "events": 1}).to_list(300)
    return {r["_id"] for r in rows if meeting_now(r)}


@router.get("/me/calendar")
async def my_calendar(request: Request):
    staff = await C.current_staff(request)
    cal = await C.db().calendars.find_one({"_id": staff["id"]}, {"_id": 0}) or {}
    return {"email": cal.get("email") or staff.get("calendar_email") or staff["email"], "events": cal.get("events") or [],
            "updated_at": cal.get("at"), "error": cal.get("error"), "now": meeting_now(cal), "linked": not staff.get("calendar_off")}


async def loop():
    await asyncio.sleep(20)
    n = 0
    while True:
        try:
            await poll_once()
        except Exception:  # noqa: BLE001
            logger.exception("mail loop")
        if n % 5 == 0:                       # calendars every 5 minutes
            try:
                await refresh_calendars()
                from realtime import hub
                await hub.to_all_staff(await hub.queue_snapshot())
            except Exception:  # noqa: BLE001
                logger.exception("calendar loop")
        n += 1
        await asyncio.sleep(EVERY)


def start_loop():
    if os.environ.get("NOXDOCK_MAIL_LOOP", "1") != "0":
        asyncio.get_event_loop().create_task(loop())


# ── answering ─────────────────────────────────────────────────────────────
async def send_reply(t: dict, text: str, attachments: List[dict], signer: Optional[dict] = None) -> Optional[str]:
    """Koodh Support's answer on an e-mail ticket, as a reply from the same mailbox, signed with the colleague's own
    Xink signature (or name + Koodh Support without Xink). Returns an error or None."""
    import html as _h
    import files as F
    import xink
    s = await mail_settings()
    mail = t.get("mail") or {}
    if not ready(s) or not mail.get("last_message_id"):
        return "E-mail is not set up — the answer stays in Noxdock only"
    box = mail["mailbox"]
    try:
        sig = await xink.signature_html(signer["email"], reply=True) if signer and signer.get("email") else None
        if sig:
            from templates import drop_closing
            text = drop_closing(text)
        body = "<br>".join(_h.escape(x) for x in text.split("\n"))
        if sig:
            body += f'<br><br><div class="nx-signature">{sig}</div>'
        elif signer and signer.get("email"):
            body += f"<br><br>{_h.escape(signer.get('name') or '')}<br>Koodh Support"
        draft = await graph(s, "POST", f"/users/{box}/messages/{mail['last_message_id']}/createReply",
                            json_body={"comment": body})
        too_big = []
        for a in attachments or []:
            data = await F.read_bytes(a["id"])
            if not data or len(data) > MAX_REPLY_ATTACHMENT:
                too_big.append(a.get("name", "file"))
                continue
            await graph(s, "POST", f"/users/{box}/messages/{draft['id']}/attachments", json_body={
                "@odata.type": "#microsoft.graph.fileAttachment", "name": a.get("name", "file"), "contentType": a.get("type"),
                "contentBytes": base64.b64encode(data).decode()})
        await graph(s, "POST", f"/users/{box}/messages/{draft['id']}/send")
        return f"Sent without {', '.join(too_big)} (larger than 3 MB)" if too_big else None
    except Exception as e:  # noqa: BLE001
        return str(e)[:300]


async def start_thread(t: dict, text: str, attachments: List[dict], signer: Optional[dict] = None) -> Optional[str]:
    """The first answer on a ticket that did not come in by mail (a quote request from koodh.com): a new e-mail from
    the info@ mailbox to the customer. Their reply comes back on this ticket (same conversation). Returns an error or None."""
    import html as _h
    import files as F
    import xink
    s = await mail_settings()
    to = (t.get("customer_email") or "").strip()
    if not ready(s) or "@" not in to:
        return "E-mail is not set up — the answer stays in Noxdock only"
    boxes = [b for b in (s.get("mailboxes") or DEFAULT_MAILBOXES) if b.get("enabled", True)]
    box = next((b["address"] for b in boxes if b.get("queue") == "all"), boxes[0]["address"] if boxes else "")
    if not box:
        return "No mailbox to send from"
    try:
        sig = await xink.signature_html(signer["email"]) if signer and signer.get("email") else None
        body = "<br>".join(_h.escape(x) for x in text.split("\n"))
        if sig:
            body += f'<br><br><div class="nx-signature">{sig}</div>'
        elif signer and signer.get("email"):
            body += f"<br><br>{_h.escape(signer.get('name') or '')}<br>Koodh Support"
        draft = await graph(s, "POST", f"/users/{box}/messages", json_body={
            "subject": f"{t.get('subject') or 'Koodh'} [#{t.get('number')}]", "body": {"contentType": "HTML", "content": body},
            "toRecipients": [{"emailAddress": {"address": to, "name": t.get("customer_name") or to}}]})
        too_big = []
        for a in attachments or []:
            data = await F.read_bytes(a["id"])
            if not data or len(data) > MAX_REPLY_ATTACHMENT:
                too_big.append(a.get("name", "file"))
                continue
            await graph(s, "POST", f"/users/{box}/messages/{draft['id']}/attachments", json_body={
                "@odata.type": "#microsoft.graph.fileAttachment", "name": a.get("name", "file"), "contentType": a.get("type"),
                "contentBytes": base64.b64encode(data).decode()})
        await graph(s, "POST", f"/users/{box}/messages/{draft['id']}/send")
        await C.db().tickets.update_one({"id": t["id"]}, {"$set": {"mail.mailbox": box, "mail.conversation_id": draft.get("conversationId")}})
        return f"Sent without {', '.join(too_big)} (larger than 3 MB)" if too_big else None
    except Exception as e:  # noqa: BLE001
        return str(e)[:300]


# ── admin routes ──────────────────────────────────────────────────────────
class MailboxIn(BaseModel):
    address: str = Field(max_length=254)
    queue: str = "all"
    enabled: bool = True


class MailSettingsIn(BaseModel):
    tenant_id: Optional[str] = Field(None, max_length=64)
    client_id: Optional[str] = Field(None, max_length=64)
    client_secret: Optional[str] = Field(None, max_length=200)   # write-only
    enabled: Optional[bool] = None
    calendars: Optional[bool] = None
    mailboxes: Optional[List[MailboxIn]] = None


@router.get("/mail/settings")
async def get_mail_settings(request: Request):
    await C.require_manager(request)
    return public_settings(await mail_settings())


@router.put("/mail/settings")
async def put_mail_settings(body: MailSettingsIn, request: Request):
    admin = await C.require_manager(request)
    cur = await mail_settings()
    upd = {}
    for k in ("tenant_id", "client_id"):
        v = getattr(body, k)
        if v is not None:
            v = v.strip()
            if v and not GUID.match(v):
                raise HTTPException(400, f"{k.replace('_', ' ').capitalize()} is a GUID, like 00000000-0000-0000-0000-000000000000")
            upd[k] = v
    if body.client_secret:
        upd["client_secret"] = C.encrypt(body.client_secret.strip())
    if body.enabled is not None:
        upd["enabled"] = body.enabled
    if body.calendars is not None:
        upd["calendars"] = body.calendars
    if body.mailboxes is not None:
        old = {b["address"]: b for b in cur.get("mailboxes", [])}
        boxes = []
        for b in body.mailboxes[:10]:
            addr = b.address.strip().lower()
            if not EMAIL.match(addr):
                raise HTTPException(400, f"Not an e-mail address: {addr}")
            if b.queue not in QUEUES:
                raise HTTPException(400, "Pick Payments or All")
            prev = old.get(addr, {})
            boxes.append({"address": addr, "queue": b.queue, "enabled": b.enabled,
                          "cursor": prev.get("cursor") if prev.get("enabled") and b.enabled else None})
        upd["mailboxes"] = boxes
    await C.db().settings.update_one({"_id": "mail"}, {"$set": upd}, upsert=True)
    await C.audit(admin, "mail.settings", "", **{k: ("(set)" if k == "client_secret" else v) for k, v in upd.items()})
    return public_settings(await mail_settings())


@router.post("/mail/test")
async def test_mail(request: Request):
    """Check sign-in and read access to every mailbox — reads nothing but the inbox name."""
    await C.require_manager(request)
    s = await mail_settings()
    if not (s.get("tenant_id") and s.get("client_id") and s.get("client_secret")):
        raise HTTPException(400, "Fill in tenant id, client id and client secret first")
    _token["value"] = None
    out = []
    for b in s["mailboxes"]:
        try:
            f = await graph(s, "GET", f"/users/{b['address']}/mailFolders/inbox", params={"$select": "displayName,unreadItemCount"})
            out.append({"address": b["address"], "ok": True, "unread": f.get("unreadItemCount")})
        except Exception as e:  # noqa: BLE001
            out.append({"address": b["address"], "ok": False, "error": str(e)[:200]})
    return {"mailboxes": out}


@router.post("/mail/run")
async def run_now(request: Request):
    await C.require_manager(request)
    out = await poll_once()
    out["calendars"] = await refresh_calendars()
    return out

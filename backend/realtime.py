"""Live part of Noxdock: the queue, live chat and browser calls (WebRTC audio).

Staff connect to /api/ws/staff (session cookie, over the VPN). Customers connect to
/api/widget/ws?token=… (a platform's customer token). Messages are JSON objects with a "t" field.

Chat:  customer chat.start → staff who are available for chat get chat.ringing → the first
       chat.accept wins (others get chat.taken) → chat.msg both ways → chat.end. Nobody answers
       within chat_ring_seconds: the chat becomes a ticket and the customer is told so.
Calls: same pattern with call.start / call.ringing / call.accept; then call.signal carries the
       WebRTC offer/answer/ICE between exactly those two people. Missed → ticket "call back".
"""
import asyncio
import json
import time
import logging
from collections import deque, defaultdict
from typing import Optional

from fastapi import WebSocket, WebSocketDisconnect
from pymongo import ReturnDocument

import core as C

logger = logging.getLogger("noxdock.rt")

ICE_SERVERS = [{"urls": ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"]}]


async def ring_settings() -> dict:
    s = await C.db().settings.find_one({"_id": "settings"}, {"_id": 0}) or {}
    import os
    ice = list(ICE_SERVERS)
    if C.env("TURN_URL"):
        ice.append({"urls": [C.env("TURN_URL")], "username": C.env("TURN_USER"), "credential": C.env("TURN_PASSWORD")})
    return {"chat_ring_seconds": int(s.get("chat_ring_seconds", 120)), "call_ring_seconds": int(s.get("call_ring_seconds", 60)),
            "offline_message": s.get("offline_message") or "Nobody from Koodh Support is available right now. We turned your question into a ticket and will answer as soon as possible.",
            "ice_servers": ice}


# Which page a live message belongs to: colleagues who can't open that page don't receive it.
_MSG_PAGE = (("ticket.", "tickets"), ("chat.", "live"), ("call.", "live"), ("agent.", "agent"), ("flow.run", "flows"), ("flow.approval", "flows"), ("quote.", "customers"), ("customer.", "customers"), ("subscription.", "customers"), ("order.", "orders"))


def for_staff(msg: dict, s: dict) -> Optional[dict]:
    kind = msg.get("t", "")
    if kind == "queue" and not C.can(s, "live"):
        return {**msg, "chats": [], "calls": []}  # still the colleagues' statuses, not the waiting customers
    for prefix, page in _MSG_PAGE:
        if kind.startswith(prefix) and not C.can(s, page):
            return None
    return msg


class Hub:
    def __init__(self):
        self.staff = defaultdict(set)      # staff id → websockets
        self.idle = set()                  # staff ids without mouse/keyboard for a while
        self.customers = defaultdict(set)  # "platform:customer id" → websockets
        self.timers: dict = {}

    # ── sending ───────────────────────────────────────────────────────────
    async def _send(self, sockets, msg: dict):
        data = json.dumps(msg, default=str)
        for ws in list(sockets):
            try:
                await ws.send_text(data)
            except Exception:  # noqa: BLE001 — closed socket
                sockets.discard(ws)

    async def to_staff(self, staff_id: str, msg: dict):
        await self._send(self.staff.get(staff_id, set()), msg)

    async def close_staff(self, staff_id: str):
        """Out of the queue right away, also when a connection is half dead and takes a while to really close."""
        for ws in list(self.staff.get(staff_id, set())):
            await self.staff_left(staff_id, ws)
            try:
                await ws.close(code=4409)
            except Exception:  # noqa: BLE001 — already closed
                pass

    async def staff_left(self, staff_id: str, ws):
        """One connection less. After the last one this colleague gets nothing new and the others see that."""
        socks = self.staff.get(staff_id)
        if socks is None:                        # already gone
            return
        socks.discard(ws)
        if not socks:
            self.staff.pop(staff_id, None)
            self.idle.discard(staff_id)
            import team_calls
            await team_calls.drop(self, staff_id)
            await self.to_all_staff(await self.queue_snapshot())

    async def to_all_staff(self, msg: dict, only: Optional[list] = None):
        ids = [sid for sid, socks in list(self.staff.items()) if socks and (only is None or sid in only)]
        if not ids:
            return
        docs = {s["id"]: s for s in await C.db().staff.find({"id": {"$in": ids}}, {"_id": 0, "id": 1, "role": 1, "email": 1, "pages": 1}).to_list(500)}
        for sid in ids:
            out = for_staff(msg, docs.get(sid) or {})
            if out is not None:
                await self._send(self.staff.get(sid, set()), out)

    async def to_customer(self, key: str, msg: dict):
        await self._send(self.customers.get(key, set()), msg)

    # ── who can pick something up ─────────────────────────────────────────
    async def available(self, channel: str, platform: str) -> list:
        rows = await C.db().staff.find({"disabled": {"$ne": True}}, {"_id": 0, "id": 1, "platforms": 1, "presence": 1,
                                                                      "role": 1, "email": 1, "pages": 1}).to_list(200)
        rows = [r for r in rows if C.can(r, "live")]  # only colleagues who may open Live chats & calls get rung
        from mail import in_meeting_ids
        import team_calls
        meeting = await in_meeting_ids()          # in an Outlook meeting (Busy/Out of office): nothing rings
        meeting |= await team_calls.active_ids()  # nor while talking to a colleague
        return [r["id"] for r in rows if C.takes(C.presence_of(r), channel) and r["id"] not in meeting
                and (not r.get("platforms") or platform in r["platforms"] or platform == "email") and self.staff.get(r["id"])]

    async def queue_snapshot(self) -> dict:
        chats = await C.db().chats.find({"status": "waiting"}, {"_id": 0, "messages": 0}).sort("created_at", 1).to_list(50)
        calls = await C.db().calls.find({"status": "ringing"}, {"_id": 0}).sort("created_at", 1).to_list(50)
        staff = await C.db().staff.find({"disabled": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1, "presence": 1, "avatar_color": 1, "avatar_file": 1, "avatar_hash": 1}).to_list(200)
        in_call = {c["agent_id"] for c in await C.db().calls.find({"status": "active"}, {"_id": 0, "agent_id": 1}).to_list(200) if c.get("agent_id")}
        from mail import in_meeting_ids
        import team_calls
        meeting = await in_meeting_ids()
        in_call |= await team_calls.active_ids()
        for s in staff:
            s["presence"] = C.presence_of(s)
            s["connected"] = bool(self.staff.get(s["id"]))
            s["avatar"] = f"/api/avatar/{s['id']}?v={s['avatar_hash']}" if s.pop("avatar_file", None) and s.get("avatar_hash") else None
            # automatic, on top of the chosen status — the same as in Clara
            s["auto"] = ("in_call" if s["id"] in in_call else "in_meeting" if s["id"] in meeting
                         else "idle" if s["connected"] and s["id"] in self.idle else None)
        return {"t": "queue", "chats": chats, "calls": calls, "staff": staff}

    async def presence_changed(self, staff_id: str):
        await self.to_all_staff(await self.queue_snapshot())

    async def ticket_changed(self, t: dict, kind: str, message: Optional[dict] = None):
        brief = {k: t.get(k) for k in ("id", "number", "subject", "status", "priority", "platform", "tenant_name", "customer_name",
                                         "assigned_to", "assigned_name", "updated_at", "unread_staff", "channel", "queue", "category_id", "category_name", "category_color", "account")}
        await self.to_all_staff({"t": kind, "ticket": brief, "message": message if message and message.get("by_kind") == "customer" else None})
        if t.get("customer_id") and t.get("platform"):
            from tickets import customer_view
            await self.to_customer(f"{t['platform']}:{t['customer_id']}", {"t": "ticket.updated", "ticket": customer_view(t)})

    # ── chat ──────────────────────────────────────────────────────────────
    async def chat_start(self, cust: dict, text: str, key: str) -> dict:
        existing = await C.db().chats.find_one({"customer_key": key, "status": {"$in": ["waiting", "active"]}}, {"_id": 0})
        if existing:
            return existing
        chat = {"id": C.new_id(), "status": "waiting", "customer_key": key, "platform": cust["platform"], "platform_name": cust.get("platform_name"),
                "customer_id": cust["id"], "customer_name": cust["name"], "customer_email": cust["email"], "tenant_id": cust["tenant_id"],
                "tenant_name": cust["tenant_name"], "page_url": cust.get("page_url", ""), "agent_id": None, "agent_name": None,
                "messages": [{"id": C.new_id(8), "by_kind": "customer", "by_name": cust["name"], "text": text[:4000], "at": C.iso()}] if text else [],
                "created_at": C.iso()}
        import accounts
        chat["account"] = await accounts.match(platform=chat["platform"], tenant_id=chat["tenant_id"], email=chat["customer_email"])
        await C.db().chats.insert_one(dict(chat))
        targets = await self.available("chat", cust["platform"])
        if not targets:
            await self.chat_missed(chat["id"])
            return await C.db().chats.find_one({"id": chat["id"]}, {"_id": 0})
        await self.to_all_staff({"t": "chat.ringing", "chat": {k: v for k, v in chat.items() if k != "messages"}, "first": text[:300]}, only=targets)
        await self.to_all_staff(await self.queue_snapshot())
        secs = (await ring_settings())["chat_ring_seconds"]
        self.timers[chat["id"]] = asyncio.get_event_loop().call_later(secs, lambda: asyncio.ensure_future(self.chat_missed(chat["id"])))
        return chat

    async def chat_missed(self, chat_id: str):
        self.timers.pop(chat_id, None)
        chat = _clean(await C.db().chats.find_one_and_update({"id": chat_id, "status": "waiting"}, {"$set": {"status": "missed", "ended_at": C.iso()}},
                                                      return_document=ReturnDocument.AFTER))
        if not chat:
            return
        from tickets import create_ticket
        cust = _cust_from(chat)
        text = "\n".join(m["text"] for m in chat.get("messages", []) if m["by_kind"] == "customer") or "(empty chat)"
        t = await create_ticket(subject=f"Chat: {text[:80]}", text=text, by={**cust, "kind": "customer"}, customer=cust, channel="chat")
        await C.db().chats.update_one({"id": chat_id}, {"$set": {"ticket_id": t["id"]}})
        rs = await ring_settings()
        await self.to_customer(chat["customer_key"], {"t": "chat.no_agent", "chat_id": chat_id, "ticket_id": t["id"], "text": rs["offline_message"]})
        await self.to_all_staff({"t": "chat.gone", "chat_id": chat_id})
        await self.to_all_staff(await self.queue_snapshot())

    async def chat_accept(self, staff: dict, chat_id: str):
        chat = _clean(await C.db().chats.find_one_and_update({"id": chat_id, "status": "waiting"},
                                                      {"$set": {"status": "active", "agent_id": staff["id"], "agent_name": staff["name"], "accepted_at": C.iso()}},
                                                      return_document=ReturnDocument.AFTER))
        if not chat:
            await self.to_staff(staff["id"], {"t": "chat.taken", "chat_id": chat_id})
            return
        t = self.timers.pop(chat_id, None)
        if t:
            t.cancel()
        await self.to_customer(chat["customer_key"], {"t": "chat.accepted", "chat_id": chat_id, "agent": staff["name"].split(" ")[0]})
        await self.to_all_staff({"t": "chat.gone", "chat_id": chat_id, "by": staff["name"]})
        await self.to_staff(staff["id"], {"t": "chat.open", "chat": chat})
        await self.to_all_staff(await self.queue_snapshot())
        await C.audit(staff, "chat.accepted", chat_id, customer=chat.get("customer_email"))

    async def chat_msg(self, who: dict, chat_id: str, text: str):
        text = (text or "").strip()[:4000]
        if not text:
            return
        q = {"id": chat_id, "status": "active"}
        if who["kind"] == "staff":
            q["agent_id"] = who["id"]
        else:
            q["customer_key"] = who["key"]
        m = {"id": C.new_id(8), "by_kind": who["kind"], "by_name": who["name"] if who["kind"] == "customer" else who["name"].split(" ")[0],
             "text": text, "at": C.iso()}
        chat = _clean(await C.db().chats.find_one_and_update(q, {"$push": {"messages": m}}, return_document=ReturnDocument.AFTER))
        if not chat:
            return
        await self.to_customer(chat["customer_key"], {"t": "chat.msg", "chat_id": chat_id, "message": m})
        await self.to_staff(chat["agent_id"], {"t": "chat.msg", "chat_id": chat_id, "message": m})

    async def chat_end(self, who: dict, chat_id: str, make_ticket: bool = False):
        q = {"id": chat_id, "status": {"$in": ["waiting", "active"]}}
        if who["kind"] == "staff":
            q["agent_id"] = who["id"]
        else:
            q["customer_key"] = who["key"]
        chat = _clean(await C.db().chats.find_one_and_update(q, {"$set": {"status": "ended", "ended_at": C.iso(), "ended_by": who["kind"]}},
                                                      return_document=ReturnDocument.AFTER))
        if not chat:
            return None
        t = self.timers.pop(chat_id, None)
        if t:
            t.cancel()
        ticket_id = None
        if make_ticket and who["kind"] == "staff":
            ticket_id = await self.chat_to_ticket(chat, who)
        await self.to_customer(chat["customer_key"], {"t": "chat.ended", "chat_id": chat_id, "ticket_id": ticket_id})
        if chat.get("agent_id"):
            await self.to_staff(chat["agent_id"], {"t": "chat.ended", "chat_id": chat_id, "ticket_id": ticket_id})
        await self.to_all_staff({"t": "chat.gone", "chat_id": chat_id})
        await self.to_all_staff(await self.queue_snapshot())
        return ticket_id

    async def chat_to_ticket(self, chat: dict, staff: dict) -> str:
        from tickets import create_ticket
        cust = _cust_from(chat)
        lines = [f"{m['by_name']}: {m['text']}" for m in chat.get("messages", [])]
        first = next((m["text"] for m in chat.get("messages", []) if m["by_kind"] == "customer"), "Chat")
        t = await create_ticket(subject=f"Chat: {first[:80]}", text="Chat transcript:\n\n" + "\n".join(lines), by={**cust, "kind": "customer"},
                                customer=cust, channel="chat", assign_to={"id": staff["id"], "name": staff["name"]})
        await C.db().chats.update_one({"id": chat["id"]}, {"$set": {"ticket_id": t["id"]}})
        return t["id"]

    # ── calls ─────────────────────────────────────────────────────────────
    async def call_start(self, cust: dict, key: str, ticket_id: str = "") -> dict:
        busy = await C.db().calls.find_one({"customer_key": key, "status": {"$in": ["ringing", "active"]}}, {"_id": 0})
        if busy:
            return busy
        call = {"id": C.new_id(), "status": "ringing", "customer_key": key, "platform": cust["platform"], "platform_name": cust.get("platform_name"),
                "customer_id": cust["id"], "customer_name": cust["name"], "customer_email": cust["email"], "tenant_id": cust["tenant_id"],
                "tenant_name": cust["tenant_name"], "ticket_id": ticket_id or None, "agent_id": None, "agent_name": None, "created_at": C.iso()}
        import accounts
        call["account"] = await accounts.match(platform=call["platform"], tenant_id=call["tenant_id"], email=call["customer_email"])
        await C.db().calls.insert_one(dict(call))
        targets = await self.available("calls", cust["platform"])
        if not targets:
            await self.call_missed(call["id"])
            return await C.db().calls.find_one({"id": call["id"]}, {"_id": 0})
        await self.to_all_staff({"t": "call.ringing", "call": call}, only=targets)
        await self.to_all_staff(await self.queue_snapshot())
        secs = (await ring_settings())["call_ring_seconds"]
        self.timers[call["id"]] = asyncio.get_event_loop().call_later(secs, lambda: asyncio.ensure_future(self.call_missed(call["id"])))
        return call

    async def call_missed(self, call_id: str):
        self.timers.pop(call_id, None)
        call = _clean(await C.db().calls.find_one_and_update({"id": call_id, "status": "ringing"}, {"$set": {"status": "missed", "ended_at": C.iso()}},
                                                      return_document=ReturnDocument.AFTER))
        if not call:
            return
        tid = call.get("ticket_id")
        if not tid:
            from tickets import create_ticket
            cust = _cust_from(call)
            t = await create_ticket(subject=f"Missed call from {cust['name'] or cust['email']}", by={"kind": "system", "name": "Noxdock"},
                                    text="", customer=cust, channel="call", priority="high")
            from tickets import add_message
            await add_message(t, {"kind": "system", "name": "Noxdock"}, "Missed browser call — call this customer back.", internal=True)
            tid = t["id"]
            await C.db().calls.update_one({"id": call_id}, {"$set": {"ticket_id": tid}})
        await self.to_customer(call["customer_key"], {"t": "call.missed", "call_id": call_id, "ticket_id": tid})
        await self.to_all_staff({"t": "call.gone", "call_id": call_id})
        await self.to_all_staff(await self.queue_snapshot())

    async def call_accept(self, staff: dict, call_id: str):
        call = _clean(await C.db().calls.find_one_and_update({"id": call_id, "status": "ringing"},
                                                      {"$set": {"status": "active", "agent_id": staff["id"], "agent_name": staff["name"], "accepted_at": C.iso()}},
                                                      return_document=ReturnDocument.AFTER))
        if not call:
            await self.to_staff(staff["id"], {"t": "call.taken", "call_id": call_id})
            return
        t = self.timers.pop(call_id, None)
        if t:
            t.cancel()
        rs = await ring_settings()
        await self.to_customer(call["customer_key"], {"t": "call.accepted", "call_id": call_id, "agent": staff["name"].split(" ")[0], "ice_servers": rs["ice_servers"]})
        await self.to_staff(staff["id"], {"t": "call.open", "call": call, "ice_servers": rs["ice_servers"]})
        await self.to_all_staff({"t": "call.gone", "call_id": call_id, "by": staff["name"]})
        await self.to_all_staff(await self.queue_snapshot())
        await C.audit(staff, "call.accepted", call_id, customer=call.get("customer_email"))

    async def call_signal(self, who: dict, call_id: str, data):
        q = {"id": call_id, "status": "active"}
        if who["kind"] == "staff":
            q["agent_id"] = who["id"]
        else:
            q["customer_key"] = who["key"]
        call = await C.db().calls.find_one(q, {"_id": 0, "customer_key": 1, "agent_id": 1})
        if not call or not isinstance(data, dict) or len(json.dumps(data)) > 20000:
            return
        msg = {"t": "call.signal", "call_id": call_id, "data": data}
        if who["kind"] == "staff":
            await self.to_customer(call["customer_key"], msg)
        else:
            await self.to_staff(call["agent_id"], msg)

    async def call_end(self, who: dict, call_id: str):
        q = {"id": call_id, "status": {"$in": ["ringing", "active"]}}
        if who["kind"] == "staff":
            q["agent_id"] = who["id"]
        else:
            q["customer_key"] = who["key"]
        call = _clean(await C.db().calls.find_one_and_update(q, {"$set": {"status": "ended", "ended_at": C.iso(), "ended_by": who["kind"]}},
                                                      return_document=ReturnDocument.AFTER))
        if not call:
            return
        t = self.timers.pop(call_id, None)
        if t:
            t.cancel()
        if call.get("accepted_at"):
            from datetime import datetime
            secs = int((datetime.fromisoformat(call["ended_at"]) - datetime.fromisoformat(call["accepted_at"])).total_seconds())
            await C.db().calls.update_one({"id": call_id}, {"$set": {"duration": secs}})
            if call.get("ticket_id"):
                await C.db().tickets.update_one({"id": call["ticket_id"]}, {"$push": {"events": {"at": C.iso(), "by": call.get("agent_name"),
                                                                                                  "text": f"Browser call, {secs // 60}:{secs % 60:02d}"}}})
        await self.to_customer(call["customer_key"], {"t": "call.ended", "call_id": call_id})
        if call.get("agent_id"):
            await self.to_staff(call["agent_id"], {"t": "call.ended", "call_id": call_id})
        await self.to_all_staff({"t": "call.gone", "call_id": call_id})
        await self.to_all_staff(await self.queue_snapshot())


def _clean(doc):
    if doc:
        doc.pop("_id", None)
    return doc


def _cust_from(doc: dict) -> dict:
    return {"kind": "customer", "platform": doc.get("platform", ""), "platform_name": doc.get("platform_name", ""), "id": doc.get("customer_id", ""),
            "name": doc.get("customer_name", ""), "email": doc.get("customer_email", ""), "tenant_id": doc.get("tenant_id", ""),
            "tenant_name": doc.get("tenant_name", ""), "page_url": doc.get("page_url", "")}


hub = Hub()


# ── websocket endpoints ───────────────────────────────────────────────────
async def staff_socket(ws: WebSocket):
    if not C.through_vpn(ws.headers):
        await ws.close(code=4403)
        return
    import zerotier
    if zerotier.enabled() and not C.NO_VPN and not (await zerotier.check(zerotier.client_ip(ws.headers)))[0]:
        await ws.close(code=4403)
        return
    try:
        staff = await C.staff_from_session(ws.cookies.get(C.COOKIE, ""))
    except Exception:  # noqa: BLE001
        await ws.close(code=4401)
        return
    import clock
    if not await clock.clocked_in(staff["id"]):
        await ws.close(code=4409)
        return
    await ws.accept()
    first = not hub.staff.get(staff["id"])
    hub.staff[staff["id"]].add(ws)
    try:
        await ws.send_text(json.dumps(for_staff(await hub.queue_snapshot(), staff), default=str))
        if first:                                # the colleagues see right away that you are in the queue
            await hub.to_all_staff(await hub.queue_snapshot(), only=[sid for sid in hub.staff if sid != staff["id"]])
        # what this colleague is in the middle of (after a reload)
        for chat in await C.db().chats.find({"agent_id": staff["id"], "status": "active"}, {"_id": 0}).to_list(20):
            await ws.send_text(json.dumps({"t": "chat.open", "chat": chat}, default=str))
        while True:
            try:
                msg = json.loads(await ws.receive_text())
            except ValueError:
                continue
            try:
                await _staff_message(ws, staff, msg)
            except (WebSocketDisconnect, RuntimeError):
                raise
            except Exception:  # noqa: BLE001 — one bad message must not drop the colleague's connection
                logger.exception("staff message failed")
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        await hub.staff_left(staff["id"], ws)


async def _staff_message(ws: WebSocket, staff: dict, msg: dict):
            t = msg.get("t")
            if t == "chat.accept":
                await hub.chat_accept(staff, str(msg.get("chat_id", "")))
            elif t == "chat.msg":
                await hub.chat_msg({**staff, "kind": "staff"}, str(msg.get("chat_id", "")), str(msg.get("text", "")))
            elif t == "chat.end":
                await hub.chat_end({**staff, "kind": "staff"}, str(msg.get("chat_id", "")), bool(msg.get("ticket")))
            elif t == "call.accept":
                await hub.call_accept(staff, str(msg.get("call_id", "")))
            elif t == "call.signal":
                await hub.call_signal({**staff, "kind": "staff"}, str(msg.get("call_id", "")), msg.get("data"))
            elif t == "call.end":
                await hub.call_end({**staff, "kind": "staff"}, str(msg.get("call_id", "")))
            elif str(t).startswith("icall."):
                import team_calls
                await team_calls.handle(hub, staff, msg)
            elif t == "activity":
                was = staff["id"] in hub.idle
                (hub.idle.add if msg.get("idle") else hub.idle.discard)(staff["id"])
                if was != (staff["id"] in hub.idle):
                    await hub.presence_changed(staff["id"])
            elif t == "ping":
                await ws.send_text('{"t":"pong"}')


MAX_CUSTOMER_MSGS_10S = 300     # everything on the socket, call signalling included
MAX_CHAT_MSGS_MINUTE = 30       # chat lines a customer can type


async def customer_socket(ws: WebSocket):
    from integrations import customer_from_token
    # The token comes as the first message, not in the URL: URLs end up in proxy and server logs.
    await ws.accept()
    try:
        first = json.loads(await asyncio.wait_for(ws.receive_text(), timeout=10))
        if not isinstance(first, dict) or first.get("t") != "auth":
            raise ValueError("no auth")
        cust = await customer_from_token(str(first.get("token") or ""))
    except Exception:  # noqa: BLE001 — wrong, late or missing token
        await ws.close(code=4401)
        return
    key = f"{cust['platform']}:{cust['id']}"
    hub.customers[key].add(ws)
    who = {**cust, "key": key}
    try:
        rs = await ring_settings()
        open_chat = await C.db().chats.find_one({"customer_key": key, "status": {"$in": ["waiting", "active"]}}, {"_id": 0})
        await ws.send_text(json.dumps({"t": "hello", "chat": open_chat, "available": {"chat": bool(await hub.available("chat", cust["platform"])),
                                       "calls": bool(await hub.available("calls", cust["platform"]))}, "ice_servers": rs["ice_servers"]}, default=str))
        seen, chats = deque(), deque()
        while True:
            try:
                msg = json.loads(await ws.receive_text())
            except ValueError:
                continue
            now = time.monotonic()
            seen.append(now)
            while seen and seen[0] < now - 10:
                seen.popleft()
            if len(seen) > MAX_CUSTOMER_MSGS_10S:              # flooding the socket (signalling included)
                await ws.close(code=4429)
                break
            if isinstance(msg, dict) and msg.get("t") in ("chat.start", "chat.msg"):
                chats.append(now)
                while chats and chats[0] < now - 60:
                    chats.popleft()
                if len(chats) > MAX_CHAT_MSGS_MINUTE:
                    await ws.send_text(json.dumps({"t": "chat.slow", "text": "You're sending messages very fast — wait a moment."}))
                    continue
            try:
                await _customer_message(ws, cust, who, key, msg)
            except (WebSocketDisconnect, RuntimeError):
                raise
            except Exception:  # noqa: BLE001
                logger.exception("customer message failed")
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        hub.customers[key].discard(ws)
        if not hub.customers[key]:
            hub.customers.pop(key, None)
            # a customer who closes the page hangs up a ringing/active call
            for call in await C.db().calls.find({"customer_key": key, "status": {"$in": ["ringing", "active"]}}, {"_id": 0, "id": 1}).to_list(5):
                await hub.call_end(who, call["id"])


async def _customer_message(ws: WebSocket, cust: dict, who: dict, key: str, msg: dict):
            t = msg.get("t")
            if t == "chat.start":
                chat = await hub.chat_start(cust, str(msg.get("text", ""))[:4000], key)
                await ws.send_text(json.dumps({"t": "chat.state", "chat": chat}, default=str))
            elif t == "chat.msg":
                await hub.chat_msg(who, str(msg.get("chat_id", "")), str(msg.get("text", "")))
            elif t == "chat.end":
                await hub.chat_end(who, str(msg.get("chat_id", "")))
            elif t == "call.start":
                call = await hub.call_start(cust, key, str(msg.get("ticket_id", ""))[:20])
                await ws.send_text(json.dumps({"t": "call.state", "call": call}, default=str))
            elif t == "call.signal":
                await hub.call_signal(who, str(msg.get("call_id", "")), msg.get("data"))
            elif t == "call.end":
                await hub.call_end(who, str(msg.get("call_id", "")))
            elif t == "ping":
                await ws.send_text('{"t":"pong"}')

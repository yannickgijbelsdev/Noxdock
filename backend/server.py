"""Noxdock — Koodh Support's platform. FastAPI app (VDC runs it as server:app on port 8001).

Who can reach what:
* /api/widget/*, /api/integrations/*, /api/health — public (customers via a platform token,
  platforms with signed requests).
* Everything else — only with the gateway header that Traefik adds on the KOODH AUTH VPN route,
  plus a staff session (password + 2FA). State-changing staff requests also need
  X-Requested-With: XMLHttpRequest (no cross-site form posts).
"""
import logging
import os
import re

from fastapi import FastAPI, Request, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

import core as C
import zerotier
from auth_routes import router as auth_router
from extras import router as extras_router
from integrations import router as integrations_router
from realtime import customer_socket, staff_socket
from staff_routes import router as staff_router
from sync import router as sync_router, start_loop as start_sync_loop
from mail import router as mail_router, start_loop as start_mail_loop
from work import router as work_router
from avatars import router as avatars_router
import agent as agent_mod
import programs as programs_mod
import rights as rights_mod
import ai as ai_mod
import copilot as copilot_mod
from vault import router as vault_router
import odoo as odoo_mod
import flows as flows_mod
import quotes as quotes_mod
import conversations as conv_mod
import accounts as accounts_mod
import contacts as contacts_mod
import customer_dns as dns_mod
import detect as detect_mod
import billing as billing_mod
import subscriptions as subs_mod
import orders as orders_mod
import templates as templates_mod
import xink as xink_mod
import clock as clock_mod
import printing as printing_mod
import office as office_mod
import places as places_mod
import office_bill as bill_mod
import usage as usage_mod
import sonos as sonos_mod
from tickets import router as tickets_router
from widget import router as widget_router

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")

app = FastAPI(title="Noxdock", docs_url=None, redoc_url=None, openapi_url=None)

PUBLIC = re.compile(r"^/api/(widget(/.*)?|integrations/.*|health)$")
UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}
# Platforms that show the widget (their pages call the widget API from the browser)
WIDGET_ORIGINS = C.env("WIDGET_ORIGIN_REGEX", r"^https://([a-z0-9-]+\.)*(koodh\.com|noxdock\.com)$")


@app.middleware("http")
async def gate(request: Request, call_next):
    path = request.scope["path"]          # the path that is routed — request.url is rebuilt from the Host header and can lie
    if path.startswith("/api/") and not PUBLIC.match(path):
        if not C.GATEWAY_SECRET and not C.NO_VPN:
            return JSONResponse({"detail": "Noxdock is not set up yet: GATEWAY_SECRET is missing, so everything stays closed"}, status_code=503)
        if not C.through_vpn(request.headers):
            return JSONResponse({"detail": "Noxdock is only reachable over its VPNs"}, status_code=403)
        if zerotier.enabled() and not C.NO_VPN and path != "/api/vpn-status":
            ok, why = await zerotier.check(zerotier.client_ip(request.headers))
            if not ok:
                return JSONResponse({"detail": why, "vpn": True}, status_code=403)
        if request.method in UNSAFE and request.headers.get("x-requested-with") != "XMLHttpRequest":
            return JSONResponse({"detail": "Missing request header"}, status_code=403)
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Cache-Control", "no-store")
    return response


app.add_middleware(CORSMiddleware, allow_origin_regex=WIDGET_ORIGINS, allow_credentials=False,
                   allow_methods=["GET", "POST"], allow_headers=["Authorization", "Content-Type"])

for r in (auth_router, staff_router, sync_router, mail_router, work_router, avatars_router, agent_mod.router, programs_mod.router, rights_mod.router, ai_mod.router, usage_mod.router, bill_mod.router, copilot_mod.router, vault_router, odoo_mod.router, quotes_mod.router, conv_mod.router, accounts_mod.router, contacts_mod.router, dns_mod.router, detect_mod.router, billing_mod.router, subs_mod.router, orders_mod.router, templates_mod.router, xink_mod.router, flows_mod.router, clock_mod.router, printing_mod.router, office_mod.router, places_mod.router, sonos_mod.router, tickets_router, integrations_router, widget_router, extras_router):
    app.include_router(r)
app.mount("/api/office/app", office_mod.site)


@app.get("/api/vpn-status")
async def vpn_status(request: Request):
    """Which of the two VPNs this device is in (no secrets). Only over the gateway; shown before sign-in."""
    if C.NO_VPN or not zerotier.enabled():
        return {"enabled": False, "ok": True, "access": {"name": "KOODH NOXDOCK VPN", "ok": True}, "also": [], "reason": ""}
    ip = zerotier.client_ip(request.headers)
    s = await zerotier.status(ip)
    zerotier._ok.pop(ip, None)                     # a fresh look also refreshes the gate
    s["ok"] = s["access"]["ok"] is True and all(a["ok"] is True for a in s["also"]) and not s["reason"]
    for k in ("network",):
        s["access"].pop(k, None)
        for a in s["also"]:
            a.pop(k, None)
    return s


@app.get("/api/health")
async def health():
    return {"ok": True, "service": "noxdock"}


@app.websocket("/api/ws/staff")
async def ws_staff(ws: WebSocket):
    await staff_socket(ws)


@app.websocket("/api/widget/ws")
async def ws_customer(ws: WebSocket):
    await customer_socket(ws)


@app.on_event("startup")
async def indexes():
    d = C.db()
    try:
        await d.staff.create_index("email", unique=True)
        await d.staff.create_index("id", unique=True)
        await d.sessions.create_index("sid", unique=True)
        await d.tickets.create_index("id", unique=True)
        await d.tickets.create_index([("platform", 1), ("customer_id", 1)])
        await d.tickets.create_index([("status", 1), ("updated_at", -1)])
        await d.file_chunks.create_index([("file_id", 1), ("n", 1)])
        await d.grants.create_index("id", unique=True)
        await d.audit.create_index([("at", -1)])
        await clock_mod.indexes()
        await printing_mod.indexes()
    except Exception as e:  # noqa: BLE001
        logging.getLogger("noxdock").warning(f"indexes: {e}")
    try:
        import own_tools
        await own_tools.ensure()
    except Exception as e:  # noqa: BLE001
        logging.getLogger("noxdock").warning(f"own tools: {e}")
    # chats/calls that were ringing when the server restarted: nobody can answer them anymore
    await d.chats.update_many({"status": "waiting"}, {"$set": {"status": "missed", "ended_at": C.iso()}})
    await d.calls.update_many({"status": {"$in": ["ringing", "active"]}}, {"$set": {"status": "ended", "ended_at": C.iso()}})
    # the Manager account is always an active owner
    await d.staff.update_one({"email": C.MANAGER_EMAIL}, {"$set": {"role": "owner", "disabled": False}})
    start_sync_loop()
    clock_mod.start_loop()
    start_mail_loop()
    await agent_mod.on_startup()
    odoo_mod.start_loop()
    await subs_mod.on_startup()
    dns_mod.start_loop()
    await flows_mod.on_startup()
    await d.mail_seen.create_index("at")

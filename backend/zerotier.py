"""Two ZeroTier VPNs, both required on the same device.

Traffic only reaches Noxdock over KOODH NOXDOCK VPN (Traefik allows that subnet only). On top of that, every
request is checked here: the device behind the client's NOXDOCK VPN address must also be an authorized,
currently connected member of KOODH AUTH VPN. Being in only one of the two is not enough.

Settings (VDC → Noxdock → Environment variables):
  NOXDOCK_ZT_NETWORK  the network traffic comes in over (KOODH NOXDOCK VPN, e.g. 3b19b3a7160c825a)
  NOXDOCK_ZT_ALSO     network(s) the same device must also be in, comma separated (KOODH AUTH VPN)
  NOXDOCK_ZT_TOKEN    a ZeroTier Central API token that can read both networks
Without NOXDOCK_ZT_NETWORK the check is off; with it but without a token, everything stays closed.
"""
import asyncio
import ipaddress
import logging
import time

import httpx

import core as C

logger = logging.getLogger("noxdock.zerotier")

API = "https://api.zerotier.com/api/v1"
ONLINE_WITHIN_MS = 10 * 60 * 1000          # "in the VPN" = authorized and seen in the last 10 minutes
_members: dict = {}                         # network → (fetched_at, [members])
_ok: dict = {}                              # ip → (checked_at, ok, reason)
_lock = asyncio.Lock()


def network() -> str:
    return C.env("ZT_NETWORK", "").strip().lower()


def also() -> list:
    return [n.strip().lower() for n in C.env("ZT_ALSO", "").split(",") if n.strip()]


def enabled() -> bool:
    return bool(network())


def client_ip(headers, fallback: str = "") -> str:
    """First X-Forwarded-For hop: written by Traefik, which drops whatever the client sent itself."""
    xff = (headers.get("x-forwarded-for") or "").split(",")[0].strip()
    try:
        return str(ipaddress.ip_address(xff))
    except ValueError:
        return fallback


async def _list(net: str) -> list:
    now = time.monotonic()
    hit = _members.get(net)
    if hit and now - hit[0] < 60:
        return hit[1]
    async with _lock:
        hit = _members.get(net)
        if hit and time.monotonic() - hit[0] < 60:
            return hit[1]
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.get(f"{API}/network/{net}/member", headers={"Authorization": f"token {C.env('ZT_TOKEN', '')}"})
        r.raise_for_status()
        rows = r.json() or []
        _members[net] = (time.monotonic(), rows)
        return rows


def _online(m: dict) -> bool:
    seen = max(int(m.get("lastSeen") or 0), int(m.get("lastOnline") or 0))
    return seen > 0 and (time.time() * 1000 - seen) < ONLINE_WITHIN_MS


async def check(ip: str) -> tuple:
    """(ok, reason). Cached per address for a minute."""
    if not enabled():
        return True, ""
    hit = _ok.get(ip)
    if hit and time.monotonic() - hit[0] < 60:
        return hit[1], hit[2]
    ok, reason = await _check(ip)
    _ok[ip] = (time.monotonic(), ok, reason)
    if len(_ok) > 5000:
        _ok.clear()
    return ok, reason


async def status(ip: str) -> dict:
    """Per VPN: is this device in it? For the check screen Noxdock shows when it opens."""
    out = {"enabled": enabled(), "ip": ip, "access": {"name": "KOODH NOXDOCK VPN", "network": network(), "ok": None},
           "also": [{"name": "KOODH AUTH VPN", "network": n, "ok": None} for n in also()], "reason": ""}
    if not enabled():
        out["access"]["ok"] = True
        return out
    if not C.env("ZT_TOKEN", ""):
        out["reason"] = "Noxdock's ZeroTier check is not set up (NOXDOCK_ZT_TOKEN is missing)"
        out["access"]["ok"] = False
        return out
    try:
        entry = [m for m in await _list(network()) if ip and ip in ((m.get("config") or {}).get("ipAssignments") or [])]
        if not entry or not (entry[0].get("config") or {}).get("authorized"):
            out["access"]["ok"] = False
            out["reason"] = "This device is not in KOODH NOXDOCK VPN"
            return out
        out["access"]["ok"] = True
        node = entry[0].get("nodeId")
        for a in out["also"]:
            same = [m for m in await _list(a["network"]) if m.get("nodeId") == node]
            if not same or not (same[0].get("config") or {}).get("authorized"):
                a["ok"] = False
                out["reason"] = out["reason"] or "This device is in KOODH NOXDOCK VPN but not in KOODH AUTH VPN — Noxdock needs both"
            elif not _online(same[0]):
                a["ok"] = False
                out["reason"] = out["reason"] or "Connect this device to KOODH AUTH VPN as well — Noxdock needs both"
            else:
                a["ok"] = True
                a["ip"] = ((same[0].get("config") or {}).get("ipAssignments") or [""])[0]
    except Exception as e:  # noqa: BLE001
        logger.warning("zerotier status failed: %s", e)
        out["access"]["ok"] = out["access"]["ok"] if out["access"]["ok"] else False
        out["reason"] = "Noxdock could not check the VPNs with ZeroTier right now — try again in a minute"
    return out


async def _check(ip: str) -> tuple:
    s = await status(ip)
    ok = s["access"]["ok"] is True and all(a["ok"] is True for a in s["also"]) and not s["reason"]
    return ok, s["reason"]

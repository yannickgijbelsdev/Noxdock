"""Radio in the office: the stations you can choose, and sending one to Koodh's real Sonos speakers.

* Listening yourself happens in the browser, straight from the station's own stream. Noxdock is not in between.
* The speakers are reached through Sonos' own cloud (Control API), because Noxdock runs in a data centre and the speakers hang in the
  office. Somebody links Koodh's Sonos account once: the Manager fills in the key of our integration at Sonos and signs in there.
  Sonos sends the browser back to /office with a code, like Microsoft does for Copilot; that page hands it in itself (finish).
* The speaker then fetches the stream from the station itself. Only stations of this list can be sent, never an address from outside.
"""
import asyncio
import time
from datetime import timedelta
from typing import Optional
from urllib.parse import quote, urlencode

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C

router = APIRouter(prefix="/api/sonos", tags=["office"])
# the stations' own streams. MP3 where there is one: every browser and every Sonos plays that
STATIONS = {
    "topradio": ("Topradio", "https://playerservices.streamtheworld.com/api/livestream-redirect/TOP_RADIO.mp3"),
    "grk": ("GRK", "https://grk.level27.be/stream"),
    "538": ("538", "https://playerservices.streamtheworld.com/api/livestream-redirect/RADIO538.mp3"),
    "qmusic-be": ("Qmusic België", "https://icecast-qmusicbe-cdp.triple-it.nl/qmusic.mp3"),
    "qmusic-nl": ("Qmusic Nederland", "https://stream.qmusic.nl/qmusic/mp3"),
}
LOGIN = "https://api.sonos.com/login/v3/oauth"
API = "https://api.ws.sonos.com/control/api/v1"
BACK = C.PUBLIC_URL + "/office"
STATE = "sonos-"                     # OfficePage.js tells it apart from Microsoft by this
_lock = asyncio.Lock()


async def _me(request: Request) -> dict:
    return await C.require_page(request, "agent", "flows")


async def _kept() -> dict:
    return await C.db().settings.find_one({"_id": "sonos"}, {"_id": 0}) or {}


async def _keep(**kw):
    await C.db().settings.update_one({"_id": "sonos"}, {"$set": {**kw, "updated_at": C.iso()}}, upsert=True)


@router.get("")
async def show(request: Request):
    me, s = await _me(request), await _kept()
    return {"stations": [{"id": k, "name": n, "url": u} for k, (n, u) in STATIONS.items()], "linked": bool(s.get("refresh")), "has_key": bool(s.get("key")),
            "manager": C.is_manager(me), "redirect": BACK}


class KeyIn(BaseModel):
    key: str = Field(min_length=8, max_length=200, pattern=r"^[\w-]+$")
    secret: str = Field(min_length=8, max_length=200)


@router.put("/key")
async def set_key(body: KeyIn, request: Request):
    boss = await C.require_manager(request)
    await C.db().settings.replace_one({"_id": "sonos"}, {"_id": "sonos", "key": body.key, "secret": C.encrypt(body.secret.strip()), "updated_at": C.iso()}, upsert=True)
    await C.audit(boss, "sonos.key", "Sonos")
    return {"ok": True}


@router.post("/login")
async def login(request: Request):
    boss, s = await C.require_manager(request), await _kept()
    if not s.get("key"):
        raise HTTPException(409, "Fill in the key and secret of Sonos first")
    st = STATE + C.token()
    await _keep(login={"state": st, "staff_id": boss["id"], "at": C.iso()})
    return {"url": LOGIN + "?" + urlencode({"client_id": s["key"], "response_type": "code", "state": st, "scope": "playback-control-all", "redirect_uri": BACK})}


class FinishIn(BaseModel):
    code: str = Field(max_length=3000)
    state: str = Field(max_length=100)


async def _token(s: dict, **form) -> dict:
    try:
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.post(LOGIN + "/access", data=form, auth=(s["key"], C.decrypt(s["secret"])))
        d = r.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "Sonos can't be reached now") from None
    if r.status_code != 200 or not d.get("access_token"):
        raise HTTPException(400, f"Sonos refused: {str(d.get('error_description') or d.get('error') or r.status_code)[:200]}")
    # lives for a day; renewed well before that
    await _keep(access=C.encrypt(d["access_token"]), until=C.iso(C.now() + timedelta(seconds=min(int(d.get("expires_in") or 3600), 86400) * 0.9)),
                **({"refresh": C.encrypt(d["refresh_token"])} if d.get("refresh_token") else {}))
    return d


@router.post("/finish")
async def finish(body: FinishIn, request: Request):
    boss, s = await C.require_manager(request), await _kept()
    l = s.get("login") or {}
    await C.db().settings.update_one({"_id": "sonos"}, {"$unset": {"login": ""}})              # works once
    if not l or l["state"] != body.state or l["staff_id"] != boss["id"] or l["at"] < C.iso(C.now() - timedelta(minutes=15)):
        raise HTTPException(400, "This sign-in has expired. Try again")
    d = await _token(s, grant_type="authorization_code", code=body.code, redirect_uri=BACK)
    if not d.get("refresh_token"):
        raise HTTPException(400, "Sonos gave no lasting access")
    await C.audit(boss, "sonos.linked", "Sonos")
    return {"ok": True}


@router.delete("")
async def unlink(request: Request):
    boss = await C.require_manager(request)
    await C.db().settings.delete_one({"_id": "sonos"})
    await C.audit(boss, "sonos.unlinked", "Sonos")
    return {"ok": True}


async def _access(fresh: bool = False) -> str:
    async with _lock:                # two at once would both renew it
        s = await _kept()
        if not s.get("refresh"):
            raise HTTPException(409, "The Manager has to link Sonos first")
        if not fresh and s.get("access") and s.get("until", "") > C.iso():
            return C.decrypt(s["access"])
        return (await _token(s, grant_type="refresh_token", refresh_token=C.decrypt(s["refresh"])))["access_token"]


async def call(method: str, path: str, body: Optional[dict] = None) -> dict:
    for again in (False, True):
        tok = await _access(again)
        try:
            async with httpx.AsyncClient(timeout=15) as c:
                r = await c.request(method, API + path, json=body, headers={"Authorization": f"Bearer {tok}"})
        except httpx.HTTPError:
            raise HTTPException(502, "Sonos can't be reached now") from None
        if r.status_code != 401 or again:
            break
    try:
        d = r.json() if r.content else {}
    except ValueError:
        d = {}
    if r.status_code >= 400:
        why = str(d.get("reason") or d.get("errorCode") or d.get("error") or r.status_code)[:160]
        raise HTTPException(404 if r.status_code in (404, 410) else 502, f"The speaker isn't there any more ({why})" if r.status_code in (404, 410) else f"Sonos: {why}")
    return d


async def _groups() -> list:
    out = []
    for h in (await call("GET", "/households")).get("households") or []:
        d = await call("GET", f"/households/{quote(h['id'], safe='')}/groups")
        out += [{"id": g["id"], "name": str(g.get("name") or "Speaker")[:80], "playing": g.get("playbackState") in ("PLAYBACK_STATE_PLAYING", "PLAYBACK_STATE_BUFFERING"),
                 "speakers": len(g.get("playerIds") or [])} for g in d.get("groups") or []]
    return sorted(out, key=lambda g: g["name"].lower())


@router.get("/groups")
async def groups(request: Request):
    await _me(request)
    s, L = (await _kept()).get("on") or {}, await _groups()

    async def loud(g):
        try:
            g["volume"] = (await call("GET", f"/groups/{quote(g['id'], safe='')}/groupVolume")).get("volume")
        except HTTPException:
            g["volume"] = None
        g["station"] = s.get(_key(g["id"])) if g["playing"] else None     # what was sent from here, as long as it plays
    await asyncio.gather(*(loud(g) for g in L))
    return {"groups": L}


_now: dict = {"at": 0.0, "station": None}


@router.get("/playing")
async def playing(request: Request):
    """Which of our stations the real speakers play, for the office. Everybody who has the office open asks this: Sonos hears it twice a minute at most."""
    await _me(request)
    s = await _kept()
    if not s.get("refresh"):
        return {"station": None}
    if time.monotonic() - _now["at"] > 30 or not _now["at"]:
        _now["at"] = time.monotonic()
        try:
            on = s.get("on") or {}
            _now["station"] = next((on[_key(g["id"])] for g in await _groups() if g["playing"] and on.get(_key(g["id"])) in STATIONS), None)
        except HTTPException:
            _now["station"] = None
    k = _now["station"]
    return {"station": {"id": k, "name": STATIONS[k][0]} if k else None}


@router.get("/song/{station}")
async def song(station: str, request: Request):
    """What a station plays now, for the screen in the office."""
    await _me(request)
    if station not in STATIONS:
        raise HTTPException(404, "Unknown station")
    import radio
    return {"song": await radio.song(station)}


def _key(group: str) -> str:
    return group.replace(".", "_").replace("$", "_")[:200]


class GroupIn(BaseModel):
    group: str = Field(min_length=1, max_length=200)


class PlayIn(GroupIn):
    station: str = Field(max_length=30)


async def _ours(group: str) -> dict:
    g = next((g for g in await _groups() if g["id"] == group), None)
    if not g:
        raise HTTPException(404, "This speaker isn't there any more. Speakers may have been grouped again")
    return g


@router.post("/play")
async def play(body: PlayIn, request: Request):
    me = await _me(request)
    if body.station not in STATIONS:
        raise HTTPException(404, "Unknown station")
    g, (name, url) = await _ours(body.group), STATIONS[body.station]
    at = f"/groups/{quote(g['id'], safe='')}/playbackSession"
    s = await call("POST", at, {"appId": "com.koodh.noxdock", "appContext": "office"})
    await call("POST", f"/playbackSessions/{quote(str(s.get('sessionId')), safe='')}/playbackSession/loadStreamUrl",
               {"streamUrl": url, "playOnCompletion": True, "stationMetadata": {"name": name}, "itemId": body.station})
    await _keep(**{f"on.{_key(g['id'])}": body.station})
    _now["at"] = 0.0
    await C.audit(me, "sonos.play", g["name"], station=name)
    return {"ok": True, "name": g["name"]}


@router.post("/stop")
async def stop(body: GroupIn, request: Request):
    me = await _me(request)
    g = await _ours(body.group)
    await call("POST", f"/groups/{quote(g['id'], safe='')}/playback/pause", {})
    _now["at"] = 0.0
    await C.audit(me, "sonos.stop", g["name"])
    return {"ok": True}


class VolumeIn(GroupIn):
    volume: int = Field(ge=0, le=100)


@router.post("/volume")
async def volume(body: VolumeIn, request: Request):
    await _me(request)
    await call("POST", f"/groups/{quote((await _ours(body.group))['id'], safe='')}/groupVolume", {"volume": body.volume})
    return {"ok": True}

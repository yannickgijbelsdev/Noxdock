"""Which song a station plays now, for the screen in the 3D office: artist, title and cover.

Each station tells it itself: GRK through Clara, Qmusic through its own address, Topradio and 538 through Triton, who sends out their streams.
Topradio and 538 also announce their adverts there; then, and when nobody knows, there is simply no song."""
import asyncio
import base64
import logging
import re
import time
import xml.etree.ElementTree as ET
from datetime import datetime
from typing import Optional

import httpx

import core as C

logger = logging.getLogger("noxdock.radio")
GRK = "https://clr.koodh.com/api/rds/grk/now-playing"
TRITON = "https://np.tritondigital.com/public/nowplaying?mountName={}&numberToFetch=1&eventType=track"
QMUSIC = "https://api.qmusic.{}/2.4/tracks/plays?limit=1"
COVERS = "https://itunes.apple.com/search"
FRESH, LATE, MOST = 12, 90, 400_000            # seconds a song is kept, seconds it may last longer than announced, bytes of a cover
ADS = re.compile(r"^(pub|ad insert|advert\w*|reclame|commercials?|jingle|spot ?block)$", re.I)
_kept: dict = {}
_covers: dict = {}
_locks: dict = {}


async def _get(url: str, **params) -> httpx.Response:
    async with httpx.AsyncClient(timeout=8) as c:
        r = await c.get(url, params=params or None)
    r.raise_for_status()
    return r


async def _grk() -> tuple:
    d = (await _get(GRK)).json()
    a, _, t = str(d.get("song_title") or "").partition(" - ")
    return ("", "") if d.get("is_stale") or not t else (a, t)


async def _qmusic(land: str) -> tuple:
    d = ((await _get(QMUSIC.format(land))).json().get("played_tracks") or [{}])[0]
    if not d.get("played_at") or C.now().timestamp() > datetime.fromisoformat(d["played_at"]).timestamp() + float(d.get("duration") or 240) + LATE:
        return "", ""
    return str((d.get("artist") or {}).get("name") or ""), str(d.get("title") or "")


async def _triton(mount: str) -> tuple:
    text = (await _get(TRITON.format(mount))).text
    if "<!DOCTYPE" in text[:500] or len(text) > 50_000:
        return "", ""
    x = ET.fromstring(text).find("nowplaying-info")
    if x is None:
        return "", ""
    p = {i.get("name"): (i.text or "").strip() for i in x.findall("property")}
    a, t = p.get("track_artist_name", ""), p.get("cue_title", "")
    if ADS.match(a) or ADS.match(t) or C.now().timestamp() > int(p.get("cue_time_start") or 0) / 1000 + 420:         # its own length is often wrong
        return "", ""
    return a, t


SOURCES = {"grk": _grk, "qmusic-be": lambda: _qmusic("be"), "qmusic-nl": lambda: _qmusic("nl"), "topradio": lambda: _triton("TOP_RADIO"), "538": lambda: _triton("RADIO538")}


def _word(s: str) -> str:
    return next(iter(re.findall(r"\w{2,}", re.sub(r"^the\s+", "", s.lower()))), "")


async def _cover(artist: str, title: str) -> dict:
    """The cover from Apple, as a picture in text: the office may not fetch anything from elsewhere. Also how the names are really written."""
    k = f"{artist}|{title}".lower()
    if k in _covers:
        return _covers[k]
    out: dict = {}
    try:
        rows = (await _get(COVERS, term=f"{artist} {re.sub(r'[(].*', '', title)}".strip()[:150], media="music", entity="song", country="BE", limit=5)).json().get("results") or []
        hit = next((x for x in rows if _word(artist) in str(x.get("artistName")).lower() and _word(title) in str(x.get("trackName")).lower()), None)
        url = str((hit or {}).get("artworkUrl100") or "")
        if re.match(r"https://[\w-]+\.mzstatic\.com/", url):
            r = await _get(url.replace("100x100bb", "400x400bb"))
            kind = r.headers.get("content-type", "").split(";")[0]
            out = {"artist": hit["artistName"], "title": hit["trackName"]}
            if kind in ("image/jpeg", "image/png", "image/webp") and len(r.content) <= MOST:
                out["cover"] = f"data:{kind};base64,{base64.b64encode(r.content).decode()}"
    except (httpx.HTTPError, ValueError, KeyError) as e:
        logger.info("no cover: %s", type(e).__name__)
        return {}                      # perhaps next time
    while len(_covers) >= 30:
        _covers.pop(next(iter(_covers)))
    _covers[k] = out
    return out


async def song(station: str) -> Optional[dict]:
    """{artist, title, cover} or None. Asked once every 12 seconds at most, for everybody together."""
    async with _locks.setdefault(station, asyncio.Lock()):
        at, now = _kept.get(station, (0, None))
        if at and time.monotonic() - at < FRESH:
            return now
        now = None
        try:
            a, t = (str(x).strip()[:120] for x in await SOURCES[station]())
            if t:
                c = await _cover(a, t)
                loud = (a + t).isupper()
                now = {"artist": c.get("artist", a) if loud else a, "title": c.get("title", t) if loud else t, "cover": c.get("cover")}
        except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError, IndexError, ET.ParseError) as e:
            logger.info("%s: song not known (%s)", station, type(e).__name__)
        _kept[station] = (time.monotonic(), now)
        return now

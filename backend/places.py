"""Where everyone works, and the weather there: the 3D office has the daylight and the weather of your own town.

* GET /api/office/places?q=   towns that start with these letters (places.tsv.gz: GeoNames, CC BY 4.0). A town is enough: no address, no GPS.
* PUT /api/office/place       your own town. Only you get to see it.
* GET /api/office/sky         your town and its weather now.

The weather comes from the German weather service (DWD, forecasts for the whole world) through brightsky.dev, which is free for every use
and needs no key. It only gets a place rounded to about 10 km, never who asks. Colleagues near each other share one answer for half an hour.
"""
import asyncio
import gzip
import logging
import time
import unicodedata
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Optional

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C

logger = logging.getLogger("noxdock.places")
router = APIRouter(prefix="/api/office", tags=["office"])
URL = "https://api.brightsky.dev/weather"
FRESH, RETRY, OLDEST = 1800, 300, 3 * 3600      # seconds: ask again after, try again after a failure, show at most this old
DAYS = 6                                        # of forecast, for the weather screen in the office
NEAR = ("BE", "NL", "LU")                       # listed first
_sky: dict = {}                                 # (lat, lon) -> {"at", "tried", "weather"}
_locks: dict = {}


def _plain(s: str) -> str:
    s = unicodedata.normalize("NFKD", s.lower())
    return " ".join("".join(c if c.isalnum() else " " for c in s if not unicodedata.combining(c)).split())


@lru_cache(maxsize=1)
def _all() -> tuple:
    """(rows, what you can type for each row). Read when somebody looks for a town for the first time."""
    rows = gzip.decompress((Path(__file__).parent / "places.tsv.gz").read_bytes()).decode().split("\n")
    return rows, [f" {_plain(r.split(chr(9), 3)[1])} | {_plain(r.split(chr(9), 3)[2])} " for r in rows]


def _place(i: int) -> dict:
    country, name, _, region, lat, lon, _ = _all()[0][i].split("\t")
    return {"id": i, "name": name, "region": region, "country": country, "lat": float(lat), "lon": float(lon)}


def find(q: str) -> list:
    words = _plain(q)
    if len(words) < 2:
        return []
    rows, typed = _all()
    hits = []
    for i, t in enumerate(typed):
        if f" {words}" in t:
            country, _, _, _, _, _, people = rows[i].split("\t")
            hits.append((f" {words} " not in t, country not in NEAR, not (t.startswith(f" {words}") or f"| {words}" in t), -int(people), i))
    return [_place(h[-1]) for h in sorted(hits)[:8]]


def _time(r) -> Optional[datetime]:
    try:
        return datetime.fromisoformat(r["timestamp"])
    except (KeyError, TypeError, ValueError):
        return None


def _read(rows: list, now: datetime) -> Optional[dict]:
    """What the office shows: the hour closest to now, with the hours after it for the weather screen ([seconds, temperature, kind, mm])."""
    timed = [(t, r) for r in rows if isinstance(r, dict) and (t := _time(r))]
    near = min(timed, key=lambda x: abs((x[0] - now).total_seconds()), default=None)
    if not near or abs((near[0] - now).total_seconds()) > 5400:
        return None
    out, wind = _words(near[1]), near[1].get("wind_speed")
    hours = []
    for t, r in timed:
        w = _words(r)
        if w["temp"] is not None:
            hours.append([int(t.timestamp()), w["temp"], w["kind"], round(float(r.get("precipitation") or 0), 1)])
    return {**out, "wind": round(wind) if wind is not None else None, "hours": hours}


def _words(r: dict) -> dict:
    """One hour of the forecast in the words of the office."""
    icon, cond, wet = r.get("icon") or "", r.get("condition") or "", float(r.get("precipitation") or 0)
    cloud = r.get("cloud_cover")
    cloud = float(cloud) / 100 if cloud is not None else 1.0 if icon == "cloudy" else .5 if icon.startswith("partly") else 0.0 if icon.startswith("clear") else .8
    out = {"kind": "clear", "cloud": round(min(1.0, max(0.0, cloud)), 2), "rain": 0.0, "snow": 0.0, "fog": 0.0, "white": False,
           "temp": round(r["temperature"]) if r.get("temperature") is not None else None}
    hard = round(min(1.0, .4 + wet / 5), 2)       # 3 mm an hour or more: pouring
    if "thunderstorm" in (icon, cond):
        out.update(kind="storm", cloud=1.0, rain=1.0)
    elif "snow" in (icon, cond):
        out.update(kind="snow", cloud=max(out["cloud"], .9), snow=hard, white=(out["temp"] if out["temp"] is not None else 0) <= 1)
    elif {"sleet", "hail"} & {icon, cond}:
        out.update(kind="sleet", cloud=max(out["cloud"], .9), rain=hard, snow=.4)
    elif "rain" in (icon, cond):
        out.update(kind="rain", cloud=max(out["cloud"], .8), rain=hard)
    elif "fog" in (icon, cond):
        out.update(kind="fog", cloud=max(out["cloud"], .8), fog=1.0)
    elif out["cloud"] >= .75:
        out["kind"] = "cloudy"
    elif out["cloud"] >= .25:
        out["kind"] = "partly"
    return out


async def _ask(lat: float, lon: float) -> Optional[dict]:
    now = datetime.now(timezone.utc)
    hour = now.replace(minute=0, second=0, microsecond=0)
    q = {"lat": lat, "lon": lon, "date": hour.isoformat(), "last_date": (hour + timedelta(days=DAYS)).isoformat(), "max_dist": 150000}
    async with httpx.AsyncClient(timeout=8) as c:
        r = await c.get(URL, params=q)
    r.raise_for_status()
    return _read(r.json().get("weather") or [], now)


async def weather(lat: float, lon: float) -> Optional[dict]:
    """The weather now, or None when it isn't known: then the office only follows the daylight."""
    key, t = (round(lat, 1), round(lon, 1)), time.time()
    async with _locks.setdefault(key, asyncio.Lock()):
        has = _sky.get(key) or {"at": 0, "tried": 0, "weather": None}
        if t - has["at"] >= FRESH and t - has["tried"] >= RETRY:
            has = {**has, "tried": t}
            try:
                if w := await _ask(*key):
                    has.update(at=t, weather=w)
            except (httpx.HTTPError, ValueError, TypeError, AttributeError) as e:
                logger.warning("weather: %s", type(e).__name__)
            _sky[key] = has
    return has["weather"] if t - has["at"] < OLDEST else None


@router.get("/places")
async def places(request: Request, q: str = ""):
    await C.require_page(request, "agent", "flows")
    return {"places": await asyncio.to_thread(find, q[:60])}


class PlaceIn(BaseModel):
    id: int = Field(ge=0)


@router.put("/place")
async def set_place(body: PlaceIn, request: Request):
    staff = await C.require_page(request, "agent", "flows")
    if body.id >= len((await asyncio.to_thread(_all))[0]):
        raise HTTPException(400, "Unknown town")
    p = {k: v for k, v in _place(body.id).items() if k != "id"}
    await C.db().staff.update_one({"id": staff["id"]}, {"$set": {"office_place": p}})
    return {"place": p, "weather": await weather(p["lat"], p["lon"])}


@router.get("/sky")
async def sky(request: Request):
    staff = await C.require_page(request, "agent", "flows")
    p = staff.get("office_place")
    return {"place": p, "weather": await weather(p["lat"], p["lon"]) if p else None}

/* eslint-disable */
import { useEffect, useState } from 'react';

// Mode is what the user picked: 'auto', 'light' or 'dark'.
// Theme is what's on screen right now: 'light' or 'dark'.
const MODE_KEY = 'clara-theme-mode';
const LOCATION_KEY = 'clara-theme-location';
const LEGACY_KEY = 'clara-theme';
const EVENT = 'clara-theme-change';
const MODES = ['auto', 'light', 'dark'];

// Rough coordinates per time zone, good enough to place sunset within a few minutes.
const ZONES = {
  'Europe/Brussels': [50.85, 4.35],
  'Europe/Amsterdam': [52.37, 4.9],
  'Europe/Luxembourg': [49.61, 6.13],
  'Europe/Paris': [48.86, 2.35],
  'Europe/London': [51.51, -0.13],
  'Europe/Dublin': [53.35, -6.26],
  'Europe/Berlin': [52.52, 13.4],
  'Europe/Madrid': [40.42, -3.7],
  'Europe/Lisbon': [38.72, -9.14],
  'Europe/Rome': [41.9, 12.5],
  'Europe/Zurich': [47.37, 8.54],
  'Europe/Vienna': [48.21, 16.37],
  'Europe/Copenhagen': [55.68, 12.57],
  'Europe/Stockholm': [59.33, 18.07],
  'Europe/Oslo': [59.91, 10.75],
  'Europe/Helsinki': [60.17, 24.94],
  'Europe/Warsaw': [52.23, 21.01],
  'Europe/Prague': [50.08, 14.44],
  'Europe/Athens': [37.98, 23.73],
  'Europe/Istanbul': [41.01, 28.98],
  'America/New_York': [40.71, -74.01],
  'America/Chicago': [41.88, -87.63],
  'America/Denver': [39.74, -104.99],
  'America/Los_Angeles': [34.05, -118.24],
  'Asia/Dubai': [25.2, 55.27],
  'Asia/Tokyo': [35.68, 139.69],
  'Australia/Sydney': [-33.87, 151.21],
};
const FALLBACK = ZONES['Europe/Brussels'];

// ── Sun position (after the algorithm used by suncalc / NOAA) ────────

const RAD = Math.PI / 180;
const DAY_MS = 86400000;
const J1970 = 2440588;
const J2000 = 2451545;
const OBLIQUITY = RAD * 23.4397;

const toDays = (date) => date.valueOf() / DAY_MS - 0.5 + J1970 - J2000;
const fromJulian = (j) => new Date((j + 0.5 - J1970) * DAY_MS);
const meanAnomaly = (d) => RAD * (357.5291 + 0.98560028 * d);
const eclipticLongitude = (M) =>
  M + RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) + RAD * 102.9372 + Math.PI;
const transit = (ds, M, L) => J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
const approxTransit = (ht, lw, n) => 0.0009 + (ht + lw) / (2 * Math.PI) + n;

export function sunTimes(date = new Date(), [lat, lon] = getLocation()) {
  const lw = RAD * -lon;
  const phi = RAD * lat;
  const d = toDays(date);
  const n = Math.round(d - 0.0009 - lw / (2 * Math.PI));
  const ds = approxTransit(0, lw, n);
  const M = meanAnomaly(ds);
  const L = eclipticLongitude(M);
  const dec = Math.asin(Math.sin(OBLIQUITY) * Math.sin(L));
  const noon = transit(ds, M, L);

  const h0 = RAD * -0.833; // sun's upper edge touching the horizon, refraction included
  const cosW = (Math.sin(h0) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
  if (cosW > 1) return { sunrise: null, sunset: null, polar: 'night' };
  if (cosW < -1) return { sunrise: null, sunset: null, polar: 'day' };

  const set = transit(approxTransit(Math.acos(cosW), lw, n), M, L);
  const rise = noon - (set - noon);
  return { sunrise: fromJulian(rise), sunset: fromJulian(set), polar: null };
}

export function getLocation() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCATION_KEY) || 'null');
    if (Array.isArray(saved) && saved.length === 2) return saved;
  } catch (e) {}
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return ZONES[tz] || FALLBACK;
  } catch (e) {
    return FALLBACK;
  }
}

export function setLocation(coords) {
  try {
    if (coords) localStorage.setItem(LOCATION_KEY, JSON.stringify(coords.map((v) => Math.round(v * 100) / 100)));
    else localStorage.removeItem(LOCATION_KEY);
  } catch (e) {}
  refresh();
}

export function hasCustomLocation() {
  try { return !!localStorage.getItem(LOCATION_KEY); } catch (e) { return false; }
}

// ── Mode & theme ─────────────────────────────────────────────────────

export function getMode() {
  try {
    const mode = localStorage.getItem(MODE_KEY);
    return MODES.includes(mode) ? mode : 'auto';
  } catch (e) {
    return 'auto';
  }
}

export function resolveTheme(mode = getMode(), now = new Date()) {
  if (mode === 'light' || mode === 'dark') return mode;
  const { sunrise, sunset, polar } = sunTimes(now);
  if (polar) return polar === 'day' ? 'light' : 'dark';
  return now >= sunrise && now < sunset ? 'light' : 'dark';
}

// Next sunrise or sunset after `now`, so auto mode can flip right on time.
export function nextChange(now = new Date()) {
  for (let offset = 0; offset < 3; offset++) {
    const day = new Date(now.valueOf() + offset * DAY_MS);
    const { sunrise, sunset } = sunTimes(day);
    const next = [sunrise, sunset].filter((t) => t && t > now).sort((a, b) => a - b)[0];
    if (next) return next;
  }
  return null;
}

export function getTheme() {
  return resolveTheme();
}

let switchTimer = null;
export function applyTheme(theme = getTheme()) {
  const root = document.documentElement;
  const isDark = root.classList.contains('theme-dark');
  // Fade between light and dark when the theme actually flips (not on first paint).
  if (isDark !== (theme === 'dark') && root.dataset.themeReady) {
    root.classList.add('theme-switching');
    clearTimeout(switchTimer);
    switchTimer = setTimeout(() => root.classList.remove('theme-switching'), 700);
  }
  root.dataset.themeReady = '1';
  root.classList.toggle('theme-dark', theme === 'dark');
  root.style.colorScheme = theme === 'dark' ? 'dark' : 'light';
}

function refresh() {
  const theme = getTheme();
  applyTheme(theme);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { mode: getMode(), theme } }));
  schedule();
}

export function setMode(mode) {
  if (!MODES.includes(mode)) mode = 'auto';
  try { localStorage.setItem(MODE_KEY, mode); } catch (e) {}
  refresh();
}

// Kept for callers that only know light/dark.
export function setTheme(theme) {
  setMode(theme);
}

let timer = null;
function schedule() {
  clearTimeout(timer);
  if (getMode() !== 'auto') return;
  const next = nextChange();
  // Browsers cap setTimeout around 24.8 days; we never need more than ~1 day.
  const wait = next ? Math.min(next - Date.now() + 1000, 6 * 60 * 60 * 1000) : 60 * 60 * 1000;
  timer = setTimeout(refresh, Math.max(wait, 1000));
}

let started = false;
export function startThemeClock() {
  if (started) return;
  started = true;
  try { localStorage.removeItem(LEGACY_KEY); } catch (e) {}
  applyTheme();
  schedule();
  // Timers drift while a laptop sleeps; re-check whenever the tab comes back.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
}

export function useTheme() {
  const [state, setState] = useState(() => ({ mode: getMode(), theme: getTheme() }));
  useEffect(() => {
    const onChange = (e) => setState(e.detail);
    window.addEventListener(EVENT, onChange);
    return () => window.removeEventListener(EVENT, onChange);
  }, []);
  return [state.theme, setTheme, state.mode, setMode];
}

export function formatTime(date) {
  if (!date) return '';
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

import axios from 'axios';

/* Noxdock API client: same origin, session cookie, and the header the backend asks for on every change. */
export const API = process.env.REACT_APP_BACKEND_URL || '';
export const api = axios.create({ baseURL: `${API}/api`, withCredentials: true, headers: { 'X-Requested-With': 'XMLHttpRequest' } });

// Clocked out in the meantime (by badge, or forgotten): the gate in ClockGate.js takes over the screen.
export const CLOCK_EVENT = 'noxdock:clock';
export const clockChanged = () => window.dispatchEvent(new Event(CLOCK_EVENT));
api.interceptors.response.use(undefined, (e) => {
  if (e.response?.headers?.['x-noxdock-clock'] === 'out') clockChanged();
  return Promise.reject(e);
});

export function errText(e, fallback = 'Something went wrong') {
  const d = e?.response?.data?.detail;
  if (typeof d === 'string') return d;
  if (Array.isArray(d)) return d.map((x) => x?.msg).filter(Boolean).join(' ');
  return fallback;
}

export const PLATFORM_LABEL = { clara: 'Clara', campaigns: 'Clara Campaigns', frames: 'Clara Frames', vdc: 'VDC' };
export const STATUS_LABEL = { open: 'Open', in_progress: 'In progress', waiting: 'Waiting on customer', solved: 'Solved', closed: 'Closed' };
export const STATUS_TONE = {
  open: 'bg-[#7380b6]/10 text-[#4f5c95]', in_progress: 'bg-sky-500/10 text-sky-700', waiting: 'bg-amber-500/10 text-amber-800',
  solved: 'bg-emerald-500/10 text-emerald-700', closed: 'bg-zinc-500/10 text-zinc-600',
};
export const PRIORITY_TONE = { low: 'text-zinc-400', normal: 'text-zinc-500', high: 'text-orange-600', urgent: 'text-red-600' };

export function ago(iso) {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });
}

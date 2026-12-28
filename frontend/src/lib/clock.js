/* Times of the time clock. Everything is shown in Brussels time, also on a device with another time zone. */
const TZ = 'Europe/Brussels';
export const hm = (sec) => { const m = Math.floor((sec || 0) / 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
export const clockTime = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }) : '');
export const dayName = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
export const addDays = (day, n) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/* UTC ↔ the "2026-12-28T09:00" of a datetime-local field, read as Brussels time. */
export const toLocal = (iso) => (iso ? new Date(iso).toLocaleString('sv-SE', { timeZone: TZ }).slice(0, 16).replace(' ', 'T') : '');
export function fromLocal(value) {
  if (!value) return null;
  const guess = new Date(`${value}:00Z`).getTime();
  const offset = (t) => new Date(`${toLocal(new Date(t).toISOString())}:00Z`).getTime() - t;
  let t = guess - offset(guess);
  t = guess - offset(t);                 // once more, for the hours around the change to summer or winter time
  return new Date(t).toISOString();
}

export const DONE = {
  in: ['Clocked in', 'Have a good day'], out: ['Clocked out', 'See you soon'],
  break_start: ['Break started', 'Enjoy your break'], break_end: ['Back to work', 'Your break has ended'],
  already: ['Already registered', 'Tapped twice: nothing changed'],
};

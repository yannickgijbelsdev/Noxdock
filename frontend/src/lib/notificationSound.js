// Tiny notification chime synthesizer.
//
// We don't ship an audio asset — the chime is generated on the fly with the
// Web Audio API so it loads instantly and never 404s. Two flavours:
//   • playSuccessChime()  — bright, ascending two-note "ding-dong"
//   • playFailureChime()  — low, descending two-note buzz
//
// Volume + enabled state are user-controllable via localStorage so noisy
// teammates can mute it. Browser auto-play policies require a user gesture
// before audio can play; once the user has interacted with the page (which
// happens via the navbar clicks in this app), playback works.

const ENABLED_KEY = 'vdc.notif_sound_enabled';
const VOLUME_KEY = 'vdc.notif_sound_volume';

export function isSoundEnabled() {
  try {
    const v = localStorage.getItem(ENABLED_KEY);
    return v === null ? true : v === '1';
  } catch { return true; }
}

export function setSoundEnabled(enabled) {
  try { localStorage.setItem(ENABLED_KEY, enabled ? '1' : '0'); } catch {}
}

export function getVolume() {
  try {
    const v = parseFloat(localStorage.getItem(VOLUME_KEY) || '0.4');
    if (Number.isFinite(v) && v >= 0 && v <= 1) return v;
  } catch {}
  return 0.4;
}

export function setVolume(v) {
  try { localStorage.setItem(VOLUME_KEY, String(v)); } catch {}
}

let audioCtx = null;
function getCtx() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    audioCtx = new AC();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}

// One tone with ADSR-ish envelope to avoid clicks
function tone(ctx, { freq, start, duration, vol, type = 'sine' }) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(vol, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.05);
}

export function playSuccessChime() {
  if (!isSoundEnabled()) return;
  const ctx = getCtx();
  if (!ctx) return;
  const v = getVolume();
  const t = ctx.currentTime;
  // Two-note bright "ding-dong" — G5 → C6
  tone(ctx, { freq: 783.99, start: t,          duration: 0.32, vol: v, type: 'triangle' });
  tone(ctx, { freq: 1046.50, start: t + 0.16,  duration: 0.50, vol: v, type: 'triangle' });
}

export function playFailureChime() {
  if (!isSoundEnabled()) return;
  const ctx = getCtx();
  if (!ctx) return;
  const v = getVolume();
  const t = ctx.currentTime;
  // Low buzzy descending — A3 → E3
  tone(ctx, { freq: 220.00, start: t,         duration: 0.30, vol: v, type: 'sawtooth' });
  tone(ctx, { freq: 164.81, start: t + 0.20,  duration: 0.45, vol: v, type: 'sawtooth' });
}

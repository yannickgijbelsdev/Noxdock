import { useEffect, useRef, useState } from 'react';

/*
 * Reading NFC badges in the browser, two ways:
 *  - a USB reader: it acts as a keyboard, types the badge number and presses Enter. The physical key is read
 *    (e.code), so an AZERTY keyboard setting doesn't turn the digits into &é"'(.
 *  - the device's own NFC (Web NFC): only Chrome on Android, and only after one tap on the screen.
 */
export const hasNfc = typeof window !== 'undefined' && 'NDEFReader' in window;

const KEY = (code) => {
  const m = /^(?:Digit|Numpad)(\d)$/.exec(code) || /^Key([A-F])$/.exec(code);
  return m ? m[1] : null;
};

/* on: listen for a USB reader. onBadge(number) for every scan. */
export function useUsbReader(on, onBadge) {
  const cb = useRef(onBadge);
  cb.current = onBadge;
  useEffect(() => {
    if (!on) return undefined;
    let buf = '';
    let last = 0;
    const key = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const now = e.timeStamp;                   // when the key was pressed: a busy page may handle it later
      if (now - last > 800) buf = '';            // a reader types fast; a person's stray key is dropped
      last = now;
      if (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Tab') {
        if (buf.length >= 6) { e.preventDefault(); e.stopPropagation(); cb.current(buf); }
        buf = '';
        return;
      }
      const c = KEY(e.code);
      if (c) buf += c;
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [on]);
}

/* → { state: 'none' | 'ask' | 'on' | 'error', error, start }. Starts by itself when NFC was allowed before. */
export function useNfcReader(on, onBadge) {
  const cb = useRef(onBadge);
  cb.current = onBadge;
  const stop = useRef(null);
  const [state, setState] = useState(hasNfc ? 'ask' : 'none');
  const [error, setError] = useState('');
  const start = async () => {
    if (!hasNfc) return;
    stop.current?.abort();
    const ctl = new AbortController();
    stop.current = ctl;
    try {
      const reader = new window.NDEFReader();
      reader.onreading = (e) => { setError(''); cb.current(e.serialNumber || ''); };
      reader.onreadingerror = () => setError('This badge can’t be read here. Use an NTAG badge (NTAG213, 215 or 216).');
      await reader.scan({ signal: ctl.signal });
      setError(''); setState('on');
    } catch (e) {
      if (ctl.signal.aborted) return;
      setState('error');
      setError(e.name === 'NotAllowedError' ? 'NFC is not allowed for this page. Allow it in Chrome’s site settings.'
        : e.name === 'NotSupportedError' ? 'This device has no NFC.' : 'NFC is switched off. Turn it on in the Android settings.');
    }
  };
  useEffect(() => {
    if (!on || !hasNfc) return undefined;
    navigator.permissions?.query({ name: 'nfc' }).then((p) => { if (p.state === 'granted') start(); }).catch(() => {});
    return () => { stop.current?.abort(); setState('ask'); };
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  return { state, error, start };
}

/* Puts the tag's link on an NFC tag (Chrome on Android). */
export async function writeTag(url) {
  await new window.NDEFReader().write({ records: [{ recordType: 'url', data: url }] });
}

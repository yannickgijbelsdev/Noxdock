import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';
import { useConfirm } from './ConfirmDialog';
import { softBtn, primary, field } from './bits';
import { api, errText } from '../lib/api';
import { Loader2, Play, Screencast, SpeakerHifi, Stop, Volume2 } from '../lib/icons';

/* The Sonos speakers in the office: choose a station to hear it here, or send it to Koodh's real speakers (backend/sonos.py).
   Nothing ever starts by itself: a station plays after a click, only in this browser, and stops when you leave the office. */
const KEEP = 'noxdock:radio-volume';
const LOGO = { topradio: 'topradio', grk: 'grk', 538: '538', 'qmusic-be': 'qmusic', 'qmusic-nl': 'qmusic' };      // public/brand/radio-….png, also in the 3D office
const box = 'bg-white border-0 clara-soft text-zinc-900 max-w-lg rounded-[28px] p-6 max-h-[calc(100vh-140px)] overflow-y-auto';
const round = 'w-11 h-11 rounded-full inline-flex items-center justify-center shrink-0 disabled:opacity-50';

/** The player itself. on: the station that plays here, or null. */
export function useRadio() {
  const audio = useRef(null);
  const [on, setOn] = useState(null);
  const [state, setState] = useState('');          // '', 'loading', 'playing'
  const [volume, setVol] = useState(() => { try { const v = localStorage.getItem(KEEP); return v === null ? 60 : Math.min(100, Math.max(0, Number(v) || 0)); } catch { return 60; } });
  const stop = useCallback(() => { const a = audio.current; audio.current = null; if (a) { a.onerror = a.onended = a.onplaying = a.onwaiting = null; a.pause(); a.removeAttribute('src'); a.load(); } setOn(null); setState(''); }, []);
  const play = useCallback((s) => {
    stop();
    const a = new Audio(s.url);                     // after a click only, so the browser allows it
    audio.current = a;
    a.volume = volume / 100;
    const fail = () => { if (audio.current === a) { stop(); toast.error(`${s.name} doesn't play now. Try again, or choose another station.`); } };
    a.onplaying = () => setState('playing'); a.onwaiting = () => setState('loading'); a.onerror = a.onended = fail;
    setOn(s); setState('loading');
    a.play().catch((e) => e.name !== 'AbortError' && fail());
  }, [stop, volume]);
  const setVolume = (v) => { setVol(v); if (audio.current) audio.current.volume = v / 100; try { localStorage.setItem(KEEP, String(v)); } catch { /* private window */ } };
  useEffect(() => stop, [stop]);
  return { on, state, volume, play, stop, setVolume };
}

const Badge = ({ id }) => <img src={`/brand/radio-${LOGO[id]}.png`} alt="" className="w-12 h-12 rounded-2xl shrink-0 ring-1 ring-zinc-200" style={{ background: '#fff' }} />;

export default function SonosDialog({ open, onClose, radio, onChange }) {
  const confirm = useConfirm();
  const [d, setD] = useState(null);
  const [groups, setGroups] = useState(null);      // null: not asked yet
  const [why, setWhy] = useState('');
  const [send, setSend] = useState(null);          // the station that waits for a speaker
  const [link, setLink] = useState(false);
  const [key, setKey] = useState({ key: '', secret: '' });
  const [busy, setBusy] = useState('');
  const look = useCallback(() => api.get('/sonos/groups').then(({ data }) => { setGroups(data.groups); setWhy(''); return data.groups; }).catch((e) => { setWhy(errText(e)); return null; }), []);
  const load = useCallback(() => api.get('/sonos').then(({ data }) => { setD(data); if (data.linked) look(); else setGroups(null); }).catch((e) => toast.error(errText(e))), [look]);
  useEffect(() => { if (open) { setSend(null); setLink(false); load(); } }, [open, load]);
  const seen = useRef(null);
  useEffect(() => { if (link) seen.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [link]);
  const run = async (what, f, ok) => { setBusy(what); try { await f(); if (ok) toast.success(ok); return true; } catch (e) { toast.error(errText(e)); return false; } finally { setBusy(''); } };
  const to = async (s, g) => { if (await run(`send-${g.id}`, () => api.post('/sonos/play', { group: g.id, station: s.id }), `${s.name} plays on ${g.name}`)) { setSend(null); setTimeout(() => { look(); onChange(); }, 1500); } };
  const cast = (s) => {
    if (!d.linked) { setLink(true); setSend(null); return; }
    if (groups?.length === 1) to(s, groups[0]); else { setSend(send?.id === s.id ? null : s); look(); }
  };
  const signIn = () => run('link', async () => { const { data } = await api.post('/sonos/login'); window.location.href = data.url; });
  const name = (id) => d.stations.find((s) => s.id === id)?.name;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={box} data-testid="sonos-dialog">
        <DialogHeader><DialogTitle className="font-display text-xl">Sonos speakers</DialogTitle>
          <DialogDescription className="text-zinc-500">Play a station here, only for you, or send it to the real speakers.</DialogDescription></DialogHeader>
        {!d ? <div className="h-64 rounded-2xl clara-skel mt-2" /> : (<div className="space-y-4 mt-2">
          <ul className="space-y-1">
            {d.stations.map((s) => { const here = radio.on?.id === s.id; return (
              <li key={s.id} className={`rounded-2xl px-2.5 py-2 flex items-center gap-3 ${here ? 'bg-zinc-100' : ''}`} data-testid={`station-${s.id}`}>
                <Badge id={s.id} />
                <div className="flex-1 min-w-0"><p className="text-[14px] font-semibold text-zinc-900 truncate">{s.name}</p>{here && <p className="text-[12px] text-zinc-500" role="status">{radio.state === 'playing' ? 'Playing here' : 'Connecting…'}</p>}</div>
                <button type="button" className={`${round} text-zinc-600 hover:bg-zinc-200 ${send?.id === s.id ? 'bg-zinc-200' : ''}`} onClick={() => cast(s)} disabled={!!busy} title="Send to the Sonos speakers" aria-label={`Send ${s.name} to the Sonos speakers`} data-testid={`cast-${s.id}`}><Screencast className="w-5 h-5" /></button>
                <button type="button" className={`${round} ${here ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-800 hover:bg-zinc-200'}`} onClick={() => (here ? radio.stop() : radio.play(s))} title={here ? 'Stop' : 'Play here'} aria-label={here ? `Stop ${s.name}` : `Play ${s.name} here`} data-testid={`play-${s.id}`}>
                  {here ? (radio.state === 'loading' ? <Loader2 className="w-5 h-5 animate-spin" /> : <Stop className="w-[18px] h-[18px]" weight="fill" />) : <Play className="w-[18px] h-[18px]" weight="fill" />}</button>
              </li>); })}
          </ul>
          <label className="flex items-center gap-3 px-2.5 text-[12.5px] text-zinc-500"><Volume2 className="w-[18px] h-[18px]" />Volume here<input type="range" min="0" max="100" value={radio.volume} onChange={(e) => radio.setVolume(Number(e.target.value))} className="flex-1 h-11 accent-[#7380b6]" aria-label="Volume here" /></label>

          {d.linked && (
            <section className="rounded-2xl bg-zinc-50 vdc-soft-panel p-4" data-testid="sonos-groups">
              <p className="text-[13.5px] font-semibold text-zinc-900">{send ? `Where should ${send.name} play?` : 'The speakers in the office'}</p>
              {why && <p className="mt-1 text-[12.5px] text-red-600">{why}</p>}
              {!groups && !why && <div className="mt-2 h-11 rounded-xl clara-skel" />}
              {groups?.length === 0 && <p className="mt-1 text-[12.5px] text-zinc-500">No speakers are online on this Sonos account.</p>}
              <ul className="mt-1">{(groups || []).map((g) => (
                <li key={g.id} className="min-h-[52px] flex items-center gap-3 flex-wrap">
                  <SpeakerHifi className="w-5 h-5 text-zinc-500" />
                  <div className="flex-1 min-w-[110px]"><p className="text-[13.5px] text-zinc-900">{g.name}</p>{g.playing && <p className="text-[12px] text-zinc-500">{g.station ? name(g.station) : 'Plays something else'}</p>}</div>
                  {send ? <button type="button" className={primary} disabled={!!busy} onClick={() => to(send, g)}>{busy === `send-${g.id}` ? 'Sending…' : 'Play here'}</button> : (<>
                    {g.volume !== null && <input type="range" min="0" max="100" defaultValue={g.volume} key={`${g.id}-${g.volume}`} className="w-24 h-11 accent-[#7380b6]" aria-label={`Volume of ${g.name}`} onPointerUp={(e) => run('volume', () => api.post('/sonos/volume', { group: g.id, volume: Number(e.target.value) }))} onKeyUp={(e) => run('volume', () => api.post('/sonos/volume', { group: g.id, volume: Number(e.target.value) }))} />}
                    {g.playing && <button type="button" className={`${round} bg-zinc-100 text-zinc-800 hover:bg-zinc-200`} disabled={!!busy} aria-label={`Stop ${g.name}`} title="Stop" onClick={async () => { if (await run('stop', () => api.post('/sonos/stop', { group: g.id }))) setTimeout(() => { look(); onChange(); }, 1000); }}><Stop className="w-[18px] h-[18px]" weight="fill" /></button>}</>)}
                </li>))}</ul>
              {d.manager && !send && <button type="button" className="mt-2 text-[12px] text-zinc-500 hover:text-zinc-800 h-8" onClick={async () => { if (await confirm({ title: 'Unlink Sonos?', description: 'Nobody can send a station to the speakers until you link it again.', confirmLabel: 'Unlink' }) && await run('link', () => api.delete('/sonos'), 'Unlinked')) load(); }}>Unlink Sonos</button>}
            </section>)}

          {!d.linked && (link || d.manager) && (
            <section className="rounded-2xl bg-zinc-50 vdc-soft-panel p-4" data-testid="sonos-link" ref={seen}>
              <p className="text-[13.5px] font-semibold text-zinc-900">{d.manager ? 'Link the real speakers' : 'The real speakers are not linked yet'}</p>
              {!d.manager ? <p className="mt-1 text-[12.5px] text-zinc-500">The Manager can link Koodh&apos;s Sonos account here.</p>
                : !link ? <div className="mt-2 flex items-center gap-3 flex-wrap"><p className="flex-1 min-w-[180px] text-[12.5px] text-zinc-500">Needed once, with the Sonos account of Koodh.</p><button type="button" className={softBtn} onClick={() => setLink(true)}>Link Sonos</button></div>
                  : (
                    <form className="mt-2 space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await run('link', () => api.put('/sonos/key', key))) signIn(); }}>
                      <ol className="text-[12.5px] text-zinc-600 space-y-1 list-decimal pl-5">
                        <li>Sign in at <a className="text-[#5f6ca3] hover:underline" href="https://developer.sonos.com/" target="_blank" rel="noopener noreferrer">developer.sonos.com</a> and choose New control integration. Call it Noxdock, fill in the description and category, then choose Continue.</li>
                        <li>Give the key a name, for example Noxdock, and save. Sonos then makes the key and the secret.</li>
                        <li>Add this redirect URL: <code className="font-mono text-[11px] break-all">{d.redirect}</code></li>
                        <li>Copy the key and the secret here. Then you sign in with the Sonos account of the speakers.</li>
                      </ol>
                      {[['key', 'Key'], ['secret', 'Secret']].map(([k, p]) => <input key={k} className={`${field} bg-white`} type={k === 'secret' ? 'password' : 'text'} autoComplete="new-password" value={key[k]} onChange={(e) => setKey({ ...key, [k]: e.target.value.trim() })} placeholder={p} aria-label={p} required minLength={8} />)}
                      <div className="flex justify-end gap-2 flex-wrap">{d.has_key && <button type="button" className={softBtn} disabled={!!busy} onClick={signIn}>Sign in with the saved key</button>}<button type="submit" className={primary} disabled={!!busy}>Save and sign in</button></div>
                    </form>)}
            </section>)}
        </div>)}
      </DialogContent>
    </Dialog>
  );
}

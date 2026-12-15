import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { toast } from 'sonner';
import { send, useLive } from '../lib/live';
import { createTeamCall } from '../lib/teamCall';
import { ring } from '../lib/rtc';
import { useAuth } from '../contexts/AuthContext';
import { Avatar } from './bits';
import { Phone, PhoneOff, Mic, MicOff, Screencast, Maximize, ArrowsIn, X } from '../lib/icons';

/* Calls between colleagues: ring, talk, share your screen. Lives once in the layout. */
export const callColleague = (id) => {
  navigator.mediaDevices?.getUserMedia({ audio: true }).then((s) => { s.getTracks().forEach((t) => t.stop()); send({ t: 'icall.start', to: id }); })
    .catch(() => toast.error('Allow the microphone to call'));
};

function Timer({ since }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  if (!since) return null;
  const s = Math.max(0, Math.floor((Date.now() - new Date(since).getTime()) / 1000));
  return <span className="tabular-nums">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}

export default function TeamCallLayer() {
  const { staff } = useAuth();
  const [incoming, setIncoming] = useState(null);
  const [call, setCall] = useState(null);           // {call, state, muted, sharing, theirScreen, started}
  const [screen, setScreen] = useState(null);       // remote screen stream
  const [big, setBig] = useState(true);
  const rtc = useRef(null);
  const audio = useRef(null);
  const video = useRef(null);
  const ice = useRef([]);
  const callRef = useRef(null);
  useEffect(() => { callRef.current = call; }, [call]);

  const setup = useCallback((c, polite) => {
    rtc.current = createTeamCall({
      callId: c.id, polite, iceServers: ice.current, send,
      onRemoteAudio: (s) => { if (audio.current) { audio.current.srcObject = s; audio.current.play().catch(() => {}); } },
      onRemoteScreen: (s) => setScreen(s),
      onState: (st) => setCall((x) => (x ? { ...x, state: st, started: x.started || (st === 'connected' ? new Date().toISOString() : null) } : x)),
    });
  }, []);

  const finish = useCallback(() => { rtc.current?.close(); rtc.current = null; setCall(null); setScreen(null); ring(false); }, []);

  useLive(useCallback((m) => {
    if (m.t === 'icall.ringing') { ice.current = m.ice_servers || []; setIncoming(m.call); ring(true);
      if (document.visibilityState !== 'visible' && 'Notification' in window && Notification.permission === 'granted') new Notification(`${m.call.from_name} is calling`); }
    if (m.t === 'icall.calling') { ice.current = m.ice_servers || []; setCall({ call: m.call, state: 'ringing', muted: false }); }
    if (m.t === 'icall.failed') toast.error(m.reason);
    if (m.t === 'icall.accepted') {
      ring(false); setIncoming(null);
      const cur = callRef.current;
      if (cur && cur.call.id === m.call.id && m.call.from_id === staff?.id && !rtc.current) {   // I called: I start (and offer)
        setup(m.call, false);
        rtc.current.start().catch(() => toast.error('No microphone'));
        setCall({ ...cur, call: m.call, state: 'connecting' });
      }
    }
    if (m.t === 'icall.signal' && rtc.current) rtc.current.signal(m.data);
    if (m.t === 'icall.share') setCall((x) => (x ? { ...x, theirShare: m.on } : x));
    if (m.t === 'icall.ended') {
      setIncoming((x) => (x && x.id === m.call_id ? null : x)); ring(false);
      const x = callRef.current;
      if (x && x.call.id === m.call_id) {
        if (m.status === 'missed') toast(`${x.call.to_name} didn't answer`);
        if (m.status === 'declined' && x.call.from_id === staff?.id) toast(`${x.call.to_name} can't talk right now`);
        finish();
      }
    }
  }, [setup, finish, staff?.id]));

  useEffect(() => { if (video.current) video.current.srcObject = screen; }, [screen, big]);

  const accept = async () => {
    const c = incoming;
    ring(false); setIncoming(null);
    setCall({ call: c, state: 'connecting', muted: false });
    setup(c, true);
    try { await rtc.current.start(); } catch { toast.error('No microphone'); }
    send({ t: 'icall.accept', call_id: c.id });
  };
  const decline = () => { send({ t: 'icall.decline', call_id: incoming.id }); ring(false); setIncoming(null); };
  const hangUp = () => { if (call) send({ t: 'icall.end', call_id: call.call.id }); finish(); };
  const mute = () => { rtc.current?.mute(!call.muted); setCall({ ...call, muted: !call.muted }); };
  const share = async () => {
    if (!rtc.current) return;
    if (rtc.current.sharing()) { rtc.current.stopScreen(); setCall({ ...call, sharing: false }); return; }
    try { await rtc.current.shareScreen(); setCall((x) => ({ ...x, sharing: true })); } catch { /* cancelled */ }
  };
  const other = call ? (call.call.from_id === staff?.id ? call.call.to_name : call.call.from_name) : '';

  return (
    <>
      <audio ref={audio} autoPlay />
      <AnimatePresence>
        {incoming && (
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }}
            className="fixed z-[120] right-6 bottom-[calc(var(--clara-dock-top,96px)+12px)] w-[320px] rounded-[26px] bg-zinc-900 text-white p-4 shadow-2xl" data-testid="icall-incoming">
            <div className="flex items-center gap-3">
              <span className="relative"><Avatar name={incoming.from_name} size="w-11 h-11 text-[15px]" /><span className="absolute inset-0 rounded-full nx-ring" /></span>
              <div className="flex-1 min-w-0"><p className="text-[14px] font-semibold truncate">{incoming.from_name}</p><p className="text-[12px] text-white/60">Colleague call</p></div>
            </div>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={decline} className="flex-1 h-10 rounded-full bg-white/10 hover:bg-white/20 text-[13px] font-medium inline-flex items-center justify-center gap-2"><PhoneOff className="w-4 h-4" />Not now</button>
              <button type="button" onClick={accept} className="flex-1 h-10 rounded-full bg-emerald-500 hover:bg-emerald-600 text-[13px] font-semibold inline-flex items-center justify-center gap-2" data-testid="icall-accept"><Phone className="w-4 h-4" />Answer</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {call && (
        <div className="fixed z-[115] left-1/2 -translate-x-1/2 bottom-6 rounded-full bg-zinc-900 text-white pl-2 pr-2 py-2 flex items-center gap-3 shadow-2xl" data-testid="icall-bar">
          <Avatar name={other} size="w-9 h-9 text-[13px]" />
          <div className="min-w-0 pr-2">
            <p className="text-[13px] font-semibold truncate max-w-[200px]">{other}</p>
            <p className="text-[11.5px] text-white/60">{call.state === 'ringing' ? 'Ringing…' : call.state === 'connected' ? <Timer since={call.started} /> : 'Connecting…'}
              {call.theirShare ? ' · sharing their screen' : ''}{call.sharing ? ' · you share your screen' : ''}</p>
          </div>
          {call.state !== 'ringing' && (
            <>
              <button type="button" onClick={mute} title={call.muted ? 'Unmute' : 'Mute'} className={`w-10 h-10 rounded-full flex items-center justify-center ${call.muted ? 'bg-amber-500' : 'bg-white/10 hover:bg-white/20'}`}>
                {call.muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <button type="button" onClick={share} title={call.sharing ? 'Stop sharing' : 'Share your screen'} data-testid="icall-share"
                className={`w-10 h-10 rounded-full flex items-center justify-center ${call.sharing ? 'bg-[#7380b6]' : 'bg-white/10 hover:bg-white/20'}`}>
                <Screencast className="w-4 h-4" />
              </button>
            </>
          )}
          <button type="button" onClick={hangUp} title="Hang up" className="w-10 h-10 rounded-full bg-red-500 hover:bg-red-600 flex items-center justify-center" data-testid="icall-hangup"><PhoneOff className="w-4 h-4" /></button>
        </div>
      )}

      {call && screen && (
        <div className={big ? 'fixed inset-0 z-[110] bg-zinc-950/90 backdrop-blur-sm flex flex-col p-6 pb-24' : 'fixed z-[110] right-6 top-24 w-[420px] rounded-2xl overflow-hidden shadow-2xl bg-black'} data-testid="icall-screen">
          <div className={`flex items-center gap-2 ${big ? 'mb-3 text-white' : 'absolute top-2 right-2 z-10'}`}>
            {big && <p className="flex-1 text-[13px] text-white/70">{other}'s screen</p>}
            <button type="button" onClick={() => setBig(!big)} className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center" title={big ? 'Smaller' : 'Bigger'}>
              {big ? <ArrowsIn className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
            </button>
            {big && <button type="button" onClick={() => setBig(false)} className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"><X className="w-4 h-4" /></button>}
          </div>
          <video ref={video} autoPlay playsInline muted className={big ? 'flex-1 min-h-0 w-full object-contain rounded-xl bg-black' : 'w-full aspect-video object-contain'} />
        </div>
      )}
    </>
  );
}

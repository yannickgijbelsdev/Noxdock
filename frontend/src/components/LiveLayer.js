import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { toast } from 'sonner';
import { send, useLive, useQueue } from '../lib/live';
import { createCall, ring } from '../lib/rtc';
import { useAuth } from '../contexts/AuthContext';
import { PLATFORM_LABEL } from '../lib/api';
import { AccountLine } from './AccountCard';
import { MessageCircle, PhoneIncoming, PhoneOff, Phone, Mic, MicOff, Send, X, Ticket, Minus } from '../lib/icons';

/*
 * Everything live, on every page: what is ringing (accept it), your open chats (messenger-style
 * windows next to the profile dock) and your call (bar at the top of the screen).
 */
export default function LiveLayer() {
  const { staff } = useAuth();
  const navigate = useNavigate();
  const q = useQueue();
  const [chats, setChats] = useState({});          // id → chat (with messages)
  const [minimized, setMinimized] = useState({});
  const [call, setCall] = useState(null);           // {call, state, muted, started}
  const rtc = useRef(null);
  const audio = useRef(null);

  const available = staff?.presence?.status === 'available';
  const ringingChats = available && staff?.presence?.chat !== false ? q.chats || [] : [];
  const ringingCalls = available && staff?.presence?.calls !== false && !call ? q.calls || [] : [];

  useEffect(() => { ring(ringingCalls.length > 0); return () => ring(false); }, [ringingCalls.length]);

  const onLive = useCallback((m) => {
    if (m.t === 'chat.ringing' && document.visibilityState !== 'visible' && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(`Chat from ${m.chat.customer_name || 'a customer'}`, { body: m.first || '' });
    }
    if (m.t === 'call.ringing' && document.visibilityState !== 'visible' && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(`Call from ${m.call.customer_name || 'a customer'}`, { body: m.call.tenant_name || '' });
    }
    if (m.t === 'agent.approval') {
      toast(`The agent asks your OK`, { description: `${m.task} — ${m.tool}`, duration: 20000, action: { label: 'Review', onClick: () => navigate(`/office?run=${m.run_id}`) } });
    }
    if (m.t === 'agent.finished') {
      if (window.location.pathname !== '/office') (m.status === 'failed' ? toast.error : toast)(`${m.status === 'done' ? 'Ready' : m.status === 'failed' ? 'Not done' : 'Stopped'}: ${m.task}`, { description: m.text, duration: 15000, action: { label: 'Open', onClick: () => navigate(`/office?run=${m.run_id}`) } });
    }
    if (m.t === 'flow.notice') toast(`Flow · ${m.flow}`, { description: m.text, duration: 12000 });
    if (m.t === 'flow.approval') toast('A flow asks an admin’s OK', { description: `${m.flow} — ${m.tool}`, duration: 20000 });
    if (m.t === 'quote.approval') {
      const why = { new: 'waits for your approval', changed: 'changed in Odoo — approve again', sent_unapproved: 'was sent from Odoo WITHOUT your approval' }[m.why];
      toast(`Quote ${m.quote} for ${m.customer} ${why}`, { description: m.by ? `Made by ${m.by}` : undefined, duration: 20000, action: { label: 'Review', onClick: () => navigate('/customers') } });
    }
    if (m.t === 'order.assigned') {
      toast(`${m.by} gave you order #${m.order.number}`, { description: m.order.title, duration: 20000, action: { label: 'Open', onClick: () => navigate(`/orders/${m.order.id}`) } });
    }
    if (m.t === 'customer.message') {
      toast(`${m.customer} replied (${m.thread})`, { description: m.text || undefined, duration: 15000, action: { label: 'Answer', onClick: () => navigate(`/customers/${m.customer_id}`) } });
    }
    if (m.t?.startsWith('quote.')) {
      const what = { 'quote.signed': 'signed', 'quote.cancelled': 'cancelled' }[m.t];
      if (what) toast(`${m.customer} ${what} quote ${m.quote}`, { description: m.text || undefined, duration: 15000, action: { label: 'Open', onClick: () => navigate(`/customers/${m.customer_id}`) } });
    }
    if (m.t === 'subscription.invoice') {
      const go = { label: 'Open', onClick: () => navigate(`/customers/${m.customer_id}?tab=subscriptions`) };
      if (m.what === 'ready') toast(`An invoice for ${m.customer} waits for your OK`, { id: `sub-${m.id}`, duration: 15000, action: go });
      if (m.what === 'failed') toast.error(`The invoice for ${m.customer} was not sent`, { id: `sub-${m.id}`, description: m.text, duration: 20000, action: go });
      if (m.what === 'sent') toast.success(`Invoice ${m.number || ''} sent to ${m.customer}`, { id: `sub-${m.id}`, description: undefined, duration: 6000, action: go });
    }
    if (m.t === 'task.assigned') {
      toast(`${m.by} gave you a task`, { description: m.task.title, action: { label: 'Open', onClick: () => navigate('/tasks') } });
    }
    if (m.t === 'chat.open') setChats((c) => ({ ...c, [m.chat.id]: m.chat }));
    if (m.t === 'chat.msg') setChats((c) => (c[m.chat_id] && !c[m.chat_id].messages.some((x) => x.id === m.message.id)
      ? { ...c, [m.chat_id]: { ...c[m.chat_id], messages: [...c[m.chat_id].messages, m.message] } } : c));
    if (m.t === 'chat.ended') {
      setChats((c) => ({ ...c, [m.chat_id]: c[m.chat_id] && { ...c[m.chat_id], status: 'ended', ticket_id: m.ticket_id } }));
      if (m.ticket_id) toast.success('Chat saved as a ticket', { action: { label: 'Open', onClick: () => navigate(`/tickets/${m.ticket_id}`) } });
    }
    if (m.t === 'chat.taken') toast('Someone else already took that chat');
    if (m.t === 'call.taken') toast('Someone else already answered that call');
    if (m.t === 'call.open') {
      const c = createCall({ callId: m.call.id, iceServers: m.ice_servers, send,
        onRemote: (stream) => { if (audio.current) { audio.current.srcObject = stream; audio.current.play().catch(() => {}); } },
        onState: (state) => setCall((x) => x && { ...x, state }) });
      rtc.current = c;
      setCall({ call: m.call, state: 'connecting', muted: false, started: Date.now() });
    }
    if (m.t === 'call.signal' && rtc.current) rtc.current.signal(m.data).catch((e) => console.error(e));
    if (m.t === 'call.ended') {
      if (rtc.current) rtc.current.close();
      rtc.current = null;
      setCall(null);
      toast('Call ended');
    }
  }, [navigate]);
  useLive(onLive);

  useEffect(() => { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {}); }, []);

  const accept = (kind, id) => {
    if (kind === 'call') {
      navigator.mediaDevices?.getUserMedia({ audio: true }).then((s) => { s.getTracks().forEach((t) => t.stop()); send({ t: 'call.accept', call_id: id }); })
        .catch(() => toast.error('Allow the microphone to answer calls'));
    } else send({ t: 'chat.accept', chat_id: id });
  };
  const hangUp = () => call && send({ t: 'call.end', call_id: call.call.id });
  const toggleMute = () => { if (!call) return; rtc.current?.mute(!call.muted); setCall({ ...call, muted: !call.muted }); };

  const open = Object.values(chats).filter(Boolean);
  return (
    <>
      <audio ref={audio} autoPlay playsInline className="hidden" />

      {/* ringing */}
      <div className="fixed bottom-28 right-6 z-[75] flex flex-col-reverse gap-2.5 w-[340px] max-w-[calc(100vw-48px)]" data-testid="ringing">
        <AnimatePresence>
          {[...ringingCalls.map((c) => ['call', c]), ...ringingChats.map((c) => ['chat', c])].map(([kind, item]) => (
            <motion.div key={kind + item.id} initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 24, scale: 0.96 }}
              className="rounded-[22px] bg-white clara-soft p-4 shadow-[0_24px_60px_rgba(15,23,42,0.18)]" data-testid={`ring-${kind}`}>
              <div className="flex items-center gap-3">
                <span className={`w-11 h-11 rounded-2xl flex items-center justify-center ${kind === 'call' ? 'bg-emerald-500 text-white nx-ring' : 'bg-[#7380b6]/10 text-[#4f5c95]'}`}>
                  {kind === 'call' ? <PhoneIncoming className="w-5 h-5" /> : <MessageCircle className="w-5 h-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-semibold text-zinc-900 truncate">{item.customer_name || item.customer_email || 'Customer'}</p>
                  <p className="text-[12px] text-zinc-500 truncate">{kind === 'call' ? 'Browser call' : 'Live chat'} · {PLATFORM_LABEL[item.platform] || item.platform_name}{item.tenant_name ? ` · ${item.tenant_name}` : ''}</p>
                  {item.account?.id && <div className="mt-0.5"><AccountLine account={item.account} /></div>}
                </div>
              </div>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => accept(kind, item.id)} data-testid={`accept-${kind}`}
                  className={`flex-1 h-10 rounded-full text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2 ${kind === 'call' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-[#7380b6] hover:bg-[#5f6ca3]'}`}>
                  {kind === 'call' ? <Phone className="w-4 h-4" /> : <MessageCircle className="w-4 h-4" />}{kind === 'call' ? 'Answer' : 'Take chat'}
                </button>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* call bar */}
      {call && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[85] rounded-full bg-zinc-900 text-white pl-2 pr-2 h-14 flex items-center gap-3 shadow-[0_20px_50px_rgba(0,0,0,0.35)]" data-testid="call-bar">
          <span className="w-10 h-10 rounded-full bg-emerald-500 flex items-center justify-center"><Phone className="w-4 h-4" /></span>
          <div className="min-w-0 pr-2">
            <p className="text-[13px] font-semibold truncate max-w-[220px]">{call.call.customer_name || 'Customer'}</p>
            <p className="text-[11.5px] text-white/60">{call.state === 'connected' ? <CallTimer since={call.started} /> : 'Connecting…'} · {call.call.tenant_name || PLATFORM_LABEL[call.call.platform]}</p>
            {call.call.account?.id && <AccountLine account={call.call.account} dark />}
          </div>
          {call.call.ticket_id && (
            <button type="button" onClick={() => navigate(`/tickets/${call.call.ticket_id}`)} title="Open ticket" className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"><Ticket className="w-4 h-4" /></button>
          )}
          <button type="button" onClick={toggleMute} title={call.muted ? 'Unmute' : 'Mute'} className={`w-10 h-10 rounded-full flex items-center justify-center ${call.muted ? 'bg-amber-500' : 'bg-white/10 hover:bg-white/20'}`}>
            {call.muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <button type="button" onClick={hangUp} data-testid="hang-up" className="h-10 px-4 rounded-full bg-red-500 hover:bg-red-600 inline-flex items-center gap-2 text-[13px] font-semibold"><PhoneOff className="w-4 h-4" /> Hang up</button>
        </div>
      )}

      {/* chat windows */}
      <div className="fixed bottom-6 right-[104px] z-[65] flex items-end gap-3" data-testid="chat-dock">
        {open.map((c) => (
          <ChatWindow key={c.id} chat={c} min={!!minimized[c.id]} onMin={() => setMinimized((m) => ({ ...m, [c.id]: !m[c.id] }))}
            onClose={() => setChats((x) => { const y = { ...x }; delete y[c.id]; return y; })} />
        ))}
      </div>
    </>
  );
}

function CallTimer({ since }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const s = Math.floor((Date.now() - since) / 1000);
  return <span className="tabular-nums">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}

function ChatWindow({ chat, min, onMin, onClose }) {
  const [text, setText] = useState('');
  const list = useRef(null);
  const ended = chat.status === 'ended';
  useEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight; }, [chat.messages.length, min]);
  const submit = (e) => { e.preventDefault(); if (!text.trim()) return; send({ t: 'chat.msg', chat_id: chat.id, text }); setText(''); };
  return (
    <div className={`w-[320px] rounded-[22px] bg-white clara-soft shadow-[0_24px_60px_rgba(15,23,42,0.18)] overflow-hidden flex flex-col ${min ? '' : 'h-[440px]'}`} data-testid="chat-window">
      <button type="button" onClick={onMin} className="h-14 px-4 flex items-center gap-3 border-b border-zinc-100 text-left shrink-0">
        <span className="w-8 h-8 rounded-full bg-[#7380b6]/15 text-[#4f5c95] text-[13px] font-semibold flex items-center justify-center">{(chat.customer_name || '?').charAt(0)}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold text-zinc-900 truncate">{chat.customer_name || 'Customer'}</span>
          <span className="block text-[11px] text-zinc-400 truncate">{ended ? 'Chat ended' : `${PLATFORM_LABEL[chat.platform] || ''}${chat.tenant_name ? ` · ${chat.tenant_name}` : ''}`}</span>
          {chat.account?.id && <span className="block"><AccountLine account={chat.account} /></span>}
        </span>
        <Minus className="w-4 h-4 text-zinc-400" />
        {ended && <X className="w-4 h-4 text-zinc-400" onClick={(e) => { e.stopPropagation(); onClose(); }} />}
      </button>
      {!min && (
        <>
          <div ref={list} className="flex-1 overflow-y-auto px-3 py-3 space-y-2 bg-zinc-50/60">
            {chat.messages.map((m) => (
              <div key={m.id} className={`flex ${m.by_kind === 'staff' ? 'justify-end' : 'justify-start'}`}>
                <span className={`max-w-[85%] rounded-2xl px-3 py-2 text-[13px] whitespace-pre-wrap break-words ${m.by_kind === 'staff' ? 'bg-[#7380b6] text-white rounded-br-md' : 'bg-white text-zinc-800 border border-zinc-100 rounded-bl-md'}`}>{m.text}</span>
              </div>
            ))}
          </div>
          {ended ? (
            <p className="px-4 py-3 text-[12px] text-zinc-500 border-t border-zinc-100">{chat.ticket_id ? 'Saved as a ticket.' : 'The chat has ended.'}</p>
          ) : (
            <form onSubmit={submit} className="p-2 border-t border-zinc-100 flex items-center gap-2">
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a reply…" data-testid="chat-input"
                className="flex-1 h-10 rounded-full bg-zinc-100 px-4 text-[13px] outline-none focus:ring-1 focus:ring-[#7380b6]" />
              <button type="submit" className="w-10 h-10 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white flex items-center justify-center" aria-label="Send"><Send className="w-4 h-4" /></button>
              <button type="button" title="End and save as ticket" onClick={() => send({ t: 'chat.end', chat_id: chat.id, ticket: true })}
                className="h-10 px-3 rounded-full bg-zinc-100 hover:bg-zinc-200 text-[12px] text-zinc-600 inline-flex items-center gap-1"><Ticket className="w-3.5 h-3.5" />End</button>
            </form>
          )}
        </>
      )}
    </div>
  );
}

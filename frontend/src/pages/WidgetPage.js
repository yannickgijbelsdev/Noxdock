import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { createCall } from '../lib/rtc';
import { API, ago, STATUS_LABEL, STATUS_TONE } from '../lib/api';
import { MessageCircle, Phone, PhoneOff, Mic, MicOff, Ticket, Send, Paperclip, ArrowLeft, Plus, Loader2, Megaphone, CheckCircle } from '../lib/icons';

/*
 * Koodh Support for customers, shown by Clara / Clara Campaigns / VDC in an iframe:
 *   <iframe src="https://noxdock.com/widget#token=…" allow="microphone">
 * The token (signed by the platform, ≤ 30 min) comes in the URL fragment; when it runs out the
 * widget asks the parent page for a fresh one with postMessage({type: 'noxdock:need-token'}) and the
 * parent answers {type: 'noxdock:token', token}.
 */
function tokenFromHash() { const m = window.location.hash.match(/token=([^&]+)/); return m ? decodeURIComponent(m[1]) : ''; }

export default function WidgetPage() {
  const [token, setToken] = useState(tokenFromHash());
  const [me, setMe] = useState(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState({ name: 'home' });
  const [tickets, setTickets] = useState(null);
  const [chat, setChat] = useState(null);
  const [call, setCall] = useState(null);
  const ws = useRef(null);
  const rtc = useRef(null);
  const audio = useRef(null);
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const http = useCallback(() => axios.create({ baseURL: `${API}/api/widget`, headers: { Authorization: `Bearer ${tokenRef.current}` } }), []);
  const askToken = () => window.parent !== window && window.parent.postMessage({ type: 'noxdock:need-token' }, '*');

  useEffect(() => {
    document.title = 'Koodh Support';
    document.documentElement.classList.add('nx-widget');
    const onMsg = (e) => { if (e.data?.type === 'noxdock:token' && typeof e.data.token === 'string') setToken(e.data.token); };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const loadMe = useCallback(() => {
    if (!tokenRef.current) { setErr('Open Koodh Support from Help in Clara.'); askToken(); return; }
    http().get('/me').then(({ data }) => { setMe(data); setErr(''); }).catch((e) => { if (e.response?.status === 401) askToken(); setErr('Koodh Support could not be reached.'); });
  }, [http]);
  const loadTickets = useCallback(() => http().get('/tickets').then(({ data }) => setTickets(data.tickets)).catch(() => {}), [http]);
  useEffect(() => { loadMe(); loadTickets(); const t = setInterval(() => { loadMe(); }, 30000); return () => clearInterval(t); }, [token, loadMe, loadTickets]);
  // refresh the token a little before it runs out
  useEffect(() => { const t = setInterval(askToken, 20 * 60 * 1000); return () => clearInterval(t); }, []);

  // live socket
  useEffect(() => {
    if (!token) return undefined;
    const base = (API || window.location.origin).replace(/^http/, 'ws');
    const sock = new WebSocket(`${base}/api/widget/ws`);   // the token goes in the first message, never in the URL (logs)
    ws.current = sock;
    sock.onopen = () => sock.send(JSON.stringify({ t: 'auth', token }));
    sock.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'hello' && m.chat) setChat(m.chat);
      if (m.t === 'chat.slow') setChat((c) => c && { ...c, note: m.text });
      if (m.t === 'chat.state') setChat(m.chat);
      if (m.t === 'chat.accepted') setChat((c) => c && { ...c, status: 'active', agent: m.agent });
      if (m.t === 'chat.msg') setChat((c) => c && { ...c, messages: [...(c.messages || []).filter((x) => x.id !== m.message.id), m.message] });
      if (m.t === 'chat.ended') setChat((c) => c && { ...c, status: 'ended', ticket_id: m.ticket_id });
      if (m.t === 'chat.no_agent') { setChat((c) => c && { ...c, status: 'missed', note: m.text, ticket_id: m.ticket_id }); loadTickets(); }
      if (m.t === 'call.state') setCall((c) => ({ ...(c || {}), ...m.call }));
      if (m.t === 'call.accepted') {
        const c = createCall({ callId: m.call_id, iceServers: m.ice_servers, send: (x) => sock.readyState === 1 && sock.send(JSON.stringify(x)),
          onRemote: (s) => { if (audio.current) { audio.current.srcObject = s; audio.current.play().catch(() => {}); } },
          onState: (st) => setCall((x) => x && { ...x, rtc: st }) });
        rtc.current = c;
        setCall((x) => ({ ...(x || {}), id: m.call_id, status: 'active', agent: m.agent, started: Date.now() }));
        c.offer().catch(() => setCall((x) => x && { ...x, error: 'Allow the microphone to talk to Koodh Support' }));
      }
      if (m.t === 'call.signal' && rtc.current) rtc.current.signal(m.data).catch(() => {});
      if (m.t === 'call.ended' || m.t === 'call.missed') {
        rtc.current?.close(); rtc.current = null;
        setCall((x) => x && { ...x, status: m.t === 'call.missed' ? 'missed' : 'ended' });
        if (m.t === 'call.missed') loadTickets();
      }
      if (m.t === 'ticket.updated') loadTickets();
    };
    sock.onclose = (e) => { if (e.code === 4401) askToken(); };
    return () => sock.close();
  }, [token, loadTickets]);

  const wsSend = (m) => ws.current?.readyState === 1 && ws.current.send(JSON.stringify(m));
  const startChat = (text) => { wsSend({ t: 'chat.start', text }); setView({ name: 'chat' }); };
  const startCall = async () => {
    try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach((t) => t.stop()); }
    catch { setCall({ status: 'error', error: 'Allow the microphone to call Koodh Support' }); setView({ name: 'call' }); return; }
    setCall({ status: 'ringing' }); wsSend({ t: 'call.start' }); setView({ name: 'call' });
  };
  const hangUp = () => { if (call?.id) wsSend({ t: 'call.end', call_id: call.id }); rtc.current?.close(); rtc.current = null; setCall((x) => x && { ...x, status: 'ended' }); };

  const header = (
    <div className="px-5 pt-5 pb-4 flex items-center gap-3">
      {view.name !== 'home' && <button type="button" onClick={() => { setView({ name: 'home' }); loadTickets(); }} className="w-9 h-9 rounded-full bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center" aria-label="Back"><ArrowLeft className="w-4 h-4" /></button>}
      <img src="/koodh-beak.png" alt="" className="h-6 w-auto" />
      <div className="flex-1 min-w-0">
        <p className="font-display text-[17px] font-bold tracking-tight text-zinc-900 leading-tight">Koodh Support</p>
        <p className="text-[11.5px] text-zinc-500 flex items-center gap-1.5">
          <span className={`w-2 h-2 rounded-full ${me?.available?.chat || me?.available?.calls ? 'bg-emerald-500' : 'bg-zinc-300'}`} />
          {me?.available?.chat || me?.available?.calls ? 'Someone is available now' : 'We answer your ticket as soon as possible'}
        </p>
      </div>
    </div>
  );

  if (err && !me) return <Shell>{header}<p className="px-5 text-[13px] text-zinc-500">{err}</p></Shell>;
  if (!me) return <Shell><div className="flex-1 flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin text-zinc-400" /></div></Shell>;

  return (
    <Shell>
      <audio ref={audio} autoPlay playsInline className="hidden" />
      {header}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-5">
        {view.name === 'home' && (
          <>
            {(me.announcements || []).map((a) => (
              <div key={a.id} className="mb-3 rounded-2xl bg-amber-500/10 px-4 py-3 text-[12.5px] text-amber-900 flex gap-2"><Megaphone className="w-4 h-4 shrink-0 mt-0.5" /><span><b>{a.title}</b>{a.text ? ` — ${a.text}` : ''}</span></div>
            ))}
            <p className="text-[14px] text-zinc-700">Hi {(me.customer.name || '').split(' ')[0]}, how can we help{me.customer.tenant_name ? ` with ${me.customer.tenant_name}` : ''}?</p>
            <div className="mt-4 grid gap-2.5">
              <ActionCard icon={MessageCircle} title={chat && ['waiting', 'active'].includes(chat.status) ? 'Back to your chat' : 'Chat with us'} disabled={!me.available.chat && !(chat && ['waiting', 'active'].includes(chat.status))}
                text={me.available.chat ? 'A colleague answers live.' : 'Nobody is online for chat right now.'}
                onClick={() => (chat && ['waiting', 'active'].includes(chat.status) ? setView({ name: 'chat' }) : setView({ name: 'chat-start' }))} testid="w-chat" />
              <ActionCard icon={Phone} title="Call us in the browser" disabled={!me.available.calls} text={me.available.calls ? 'Talk to Koodh Support straight from here — no phone needed.' : 'Nobody is available for calls right now.'} onClick={startCall} testid="w-call" />
              <ActionCard icon={Plus} title="Open a ticket" text="Describe the problem; we answer here and by email." onClick={() => setView({ name: 'new' })} testid="w-new" />
            </div>
            <p className="mt-6 mb-2 text-[12px] font-medium text-zinc-400">Your tickets</p>
            {!tickets ? <div className="h-16 rounded-2xl clara-skel" /> : tickets.length === 0 ? <p className="text-[12.5px] text-zinc-400">No tickets yet.</p> : (
              <ul className="space-y-1.5">
                {tickets.map((t) => (
                  <li key={t.id}>
                    <button type="button" onClick={() => setView({ name: 'ticket', id: t.id })} className="w-full text-left rounded-2xl bg-zinc-50 hover:bg-zinc-100 px-3.5 py-2.5">
                      <span className="flex items-center gap-2">
                        <span className={`flex-1 min-w-0 truncate text-[13px] ${t.unread ? 'font-semibold text-zinc-900' : 'text-zinc-800'}`}>{t.subject}</span>
                        {t.unread && <span className="w-2 h-2 rounded-full bg-[#7380b6]" />}
                        <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${STATUS_TONE[t.status]}`}>{STATUS_LABEL[t.status]}</span>
                      </span>
                      <span className="block text-[11px] text-zinc-400 mt-0.5">#{t.number} · {ago(t.updated_at)}{t.agent ? ` · ${t.agent}` : ''}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {view.name === 'chat-start' && <ChatStart onStart={startChat} />}
        {view.name === 'chat' && <ChatView chat={chat} send={wsSend} onTicket={(id) => setView({ name: 'ticket', id })} />}
        {view.name === 'call' && <CallView call={call} onHangUp={hangUp} onMute={(on) => { rtc.current?.mute(on); setCall((x) => ({ ...x, muted: on })); }} onTicket={(id) => setView({ name: 'ticket', id })} />}
        {view.name === 'new' && <NewTicket http={http} onDone={(id) => { loadTickets(); setView({ name: 'ticket', id }); }} />}
        {view.name === 'ticket' && <TicketView id={view.id} http={http} onChanged={loadTickets} />}
      </div>
    </Shell>
  );
}

function Shell({ children }) {
  return <div className="h-screen w-full bg-white flex flex-col text-zinc-900" data-testid="widget">{children}</div>;
}

function ActionCard({ icon: Icon, title, text, onClick, disabled, testid }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} data-testid={testid}
      className="w-full text-left rounded-[20px] bg-zinc-50 vdc-soft-panel hover:bg-[#7380b6]/[0.08] p-4 flex items-start gap-3 disabled:opacity-50 disabled:hover:bg-zinc-50">
      <span className="w-10 h-10 rounded-2xl bg-white flex items-center justify-center shrink-0"><Icon className="w-5 h-5 text-[#4f5c95]" /></span>
      <span className="min-w-0"><span className="block text-[14px] font-semibold text-zinc-900">{title}</span><span className="block text-[12.5px] text-zinc-500">{text}</span></span>
    </button>
  );
}

function ChatStart({ onStart }) {
  const [text, setText] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) onStart(text.trim()); }} className="space-y-3">
      <p className="text-[13.5px] text-zinc-700">What is your question? A colleague joins the chat right away.</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} autoFocus placeholder="Type your question…" className="w-full rounded-2xl bg-zinc-100 px-4 py-3 text-[13.5px] outline-none focus:ring-1 focus:ring-[#7380b6]" data-testid="w-chat-text" />
      <button type="submit" className="w-full h-11 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-[13.5px] font-semibold">Start chat</button>
    </form>
  );
}

function ChatView({ chat, send, onTicket }) {
  const [text, setText] = useState('');
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [chat?.messages?.length]);
  if (!chat) return <Loader2 className="w-5 h-5 animate-spin text-zinc-400 mx-auto mt-10" />;
  const live = chat.status === 'active';
  return (
    <div className="flex flex-col h-full">
      <p className="text-[12px] text-zinc-500 mb-3">{chat.status === 'waiting' ? 'Looking for a colleague…' : live ? `You are chatting with ${chat.agent || chat.agent_name || 'Koodh Support'}` : chat.status === 'missed' ? (chat.note || 'Nobody could answer.') : 'The chat has ended.'}</p>
      {live && chat.note && <p className="text-[12px] text-amber-600 -mt-2 mb-3">{chat.note}</p>}
      <div className="flex-1 space-y-2">
        {(chat.messages || []).map((m) => (
          <div key={m.id} className={`flex ${m.by_kind === 'customer' ? 'justify-end' : ''}`}>
            <span className={`max-w-[85%] rounded-2xl px-3 py-2 text-[13.5px] whitespace-pre-wrap break-words ${m.by_kind === 'customer' ? 'bg-[#7380b6] text-white rounded-br-md' : 'bg-zinc-100 text-zinc-800 rounded-bl-md'}`}>{m.text}</span>
          </div>
        ))}
        {chat.status === 'waiting' && <p className="text-center"><Loader2 className="w-4 h-4 animate-spin text-zinc-400 inline" /></p>}
        <div ref={end} />
      </div>
      {chat.ticket_id && <button type="button" onClick={() => onTicket(chat.ticket_id)} className="mt-3 text-[12.5px] text-[#5f6ca3] hover:underline">Open the ticket</button>}
      {['waiting', 'active'].includes(chat.status) && (
        <form onSubmit={(e) => { e.preventDefault(); if (text.trim() && live) { send({ t: 'chat.msg', chat_id: chat.id, text }); setText(''); } }} className="mt-3 flex items-center gap-2 sticky bottom-0 bg-white pt-2">
          <input value={text} onChange={(e) => setText(e.target.value)} disabled={!live} placeholder={live ? 'Write a message…' : 'Waiting for a colleague…'} className="flex-1 h-11 rounded-full bg-zinc-100 px-4 text-[13.5px] outline-none focus:ring-1 focus:ring-[#7380b6]" />
          <button type="submit" disabled={!live} className="w-11 h-11 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white flex items-center justify-center disabled:opacity-50" aria-label="Send"><Send className="w-4 h-4" /></button>
          <button type="button" onClick={() => send({ t: 'chat.end', chat_id: chat.id })} className="h-11 px-3 rounded-full bg-zinc-100 text-[12px] text-zinc-600">End</button>
        </form>
      )}
    </div>
  );
}

function CallView({ call, onHangUp, onMute, onTicket }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  if (!call) return null;
  const s = call.started ? Math.floor((Date.now() - call.started) / 1000) : 0;
  const status = call.error || { ringing: 'Calling Koodh Support…', active: call.rtc === 'connected' ? `With ${call.agent} · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${call.agent} answered — connecting…`,
    missed: 'Nobody could answer. We turned your call into a ticket and call you back.', ended: 'Call ended.' }[call.status] || '';
  const live = ['ringing', 'active'].includes(call.status);
  return (
    <div className="pt-8 text-center">
      <span className={`mx-auto w-20 h-20 rounded-full flex items-center justify-center ${live ? 'bg-emerald-500 text-white nx-ring' : 'bg-zinc-100 text-zinc-400'}`}><Phone className="w-8 h-8" /></span>
      <p className="mt-5 text-[15px] font-semibold text-zinc-900">{status}</p>
      {live && (
        <div className="mt-8 flex justify-center gap-3">
          {call.status === 'active' && <button type="button" onClick={() => onMute(!call.muted)} className={`w-14 h-14 rounded-full flex items-center justify-center ${call.muted ? 'bg-amber-500 text-white' : 'bg-zinc-100 text-zinc-700'}`} aria-label="Mute">{call.muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}</button>}
          <button type="button" onClick={onHangUp} className="w-14 h-14 rounded-full bg-red-500 hover:bg-red-600 text-white flex items-center justify-center" aria-label="Hang up"><PhoneOff className="w-5 h-5" /></button>
        </div>
      )}
      {call.ticket_id && <button type="button" onClick={() => onTicket(call.ticket_id)} className="mt-6 text-[12.5px] text-[#5f6ca3] hover:underline">Open the ticket</button>}
    </div>
  );
}

async function uploadFiles(http, list, setFiles) {
  for (const f of Array.from(list).slice(0, 5)) {
    const fd = new FormData(); fd.append('file', f);
    try { const { data } = await http().post('/files', fd); setFiles((x) => [...x, data]); } catch { /* shown by its absence */ }
  }
}

function NewTicket({ http, onDone }) {
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef(null);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const { data } = await http().post('/tickets', { subject, text, page_url: document.referrer || '', attachments: files.map((f) => ({ id: f.id })),
        diagnostics: { environment: { userAgent: navigator.userAgent, language: navigator.language, screen: `${window.screen.width}x${window.screen.height}` } } });
      onDone(data.id);
    } catch (e2) { setErr(e2.response?.data?.detail || 'Could not send the ticket'); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      {err && <p className="rounded-2xl bg-rose-500/10 text-rose-700 text-[12.5px] px-3 py-2">{typeof err === 'string' ? err : 'Check the fields'}</p>}
      <input value={subject} onChange={(e) => setSubject(e.target.value)} required minLength={3} placeholder="Short summary" className="w-full h-11 rounded-2xl bg-zinc-100 px-4 text-[13.5px] outline-none focus:ring-1 focus:ring-[#7380b6]" />
      <textarea value={text} onChange={(e) => setText(e.target.value)} required minLength={3} rows={6} placeholder="What happens, and what did you expect?" className="w-full rounded-2xl bg-zinc-100 px-4 py-3 text-[13.5px] outline-none focus:ring-1 focus:ring-[#7380b6]" />
      <input ref={fileRef} type="file" multiple hidden accept="image/*,video/*,application/pdf,text/plain" onChange={(e) => { uploadFiles(http, e.target.files, setFiles); e.target.value = ''; }} />
      <button type="button" onClick={() => fileRef.current?.click()} className="h-9 px-3 rounded-full bg-zinc-100 text-[12.5px] text-zinc-600 inline-flex items-center gap-1.5"><Paperclip className="w-4 h-4" />Add a screenshot or file{files.length ? ` (${files.length})` : ''}</button>
      <button type="submit" disabled={busy} className="w-full h-11 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2">{busy && <Loader2 className="w-4 h-4 animate-spin" />}Send ticket</button>
    </form>
  );
}

function TicketView({ id, http, onChanged }) {
  const [t, setT] = useState(null);
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]);
  const fileRef = useRef(null);
  const load = useCallback(() => http().get(`/tickets/${id}`).then(({ data }) => { setT(data); onChanged(); }).catch(() => {}), [http, id, onChanged]);
  useEffect(() => { load(); const iv = setInterval(load, 15000); return () => clearInterval(iv); }, [load]);
  if (!t) return <Loader2 className="w-5 h-5 animate-spin text-zinc-400 mx-auto mt-10" />;
  const reply = async (e) => {
    e.preventDefault(); if (!text.trim() && !files.length) return;
    await http().post(`/tickets/${id}/messages`, { text, attachments: files.map((f) => ({ id: f.id })) }); setText(''); setFiles([]); load();
  };
  return (
    <div>
      <p className="text-[11.5px] text-zinc-400">#{t.number} · {ago(t.created_at)}</p>
      <div className="flex items-start gap-2 mt-0.5"><p className="flex-1 text-[16px] font-semibold text-zinc-900">{t.subject}</p><span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${STATUS_TONE[t.status]}`}>{STATUS_LABEL[t.status]}</span></div>
      <div className="mt-4 space-y-2.5">
        {t.messages.map((m) => (
          <div key={m.id} className={`flex flex-col ${m.by_kind === 'customer' ? 'items-end' : 'items-start'}`}>
            <span className="text-[10.5px] text-zinc-400 mb-0.5">{m.by_kind === 'customer' ? 'You' : m.by_name.split(' ')[0] || 'Koodh Support'} · {ago(m.at)}</span>
            <span className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13.5px] whitespace-pre-wrap break-words ${m.by_kind === 'customer' ? 'bg-[#7380b6] text-white' : 'bg-zinc-100 text-zinc-800'}`}>
              {m.text}
              {(m.attachments || []).filter((f) => f.id).map((f) => <AttachmentLink key={f.id} f={f} http={http} />)}
            </span>
          </div>
        ))}
      </div>
      {t.status !== 'closed' && (
        <form onSubmit={reply} className="mt-4 space-y-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="Write a reply…" className="w-full rounded-2xl bg-zinc-100 px-4 py-3 text-[13.5px] outline-none focus:ring-1 focus:ring-[#7380b6]" />
          <input ref={fileRef} type="file" multiple hidden onChange={(e) => { uploadFiles(http, e.target.files, setFiles); e.target.value = ''; }} />
          <div className="flex gap-2">
            <button type="button" onClick={() => fileRef.current?.click()} className="w-11 h-11 rounded-full bg-zinc-100 flex items-center justify-center" aria-label="Attach"><Paperclip className="w-4 h-4" /></button>
            <button type="submit" className="flex-1 h-11 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2"><Send className="w-4 h-4" />Send{files.length ? ` (${files.length} file${files.length > 1 ? 's' : ''})` : ''}</button>
            {t.status !== 'solved' && <button type="button" onClick={async () => { await http().post(`/tickets/${id}/solved`); load(); }} className="h-11 px-3 rounded-full bg-emerald-500/10 text-emerald-700 text-[12.5px] inline-flex items-center gap-1"><CheckCircle className="w-4 h-4" />Solved</button>}
          </div>
        </form>
      )}
    </div>
  );
}

function AttachmentLink({ f, http }) {
  const open = async () => {
    const r = await http().get(`/files/${f.id}`, { responseType: 'blob' });
    window.open(URL.createObjectURL(r.data), '_blank', 'noopener');
  };
  return <button type="button" onClick={open} className="mt-1.5 flex items-center gap-1.5 text-[12px] underline opacity-90"><Paperclip className="w-3.5 h-3.5" />{f.name}</button>;
}

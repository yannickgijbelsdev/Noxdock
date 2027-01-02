import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';
import { useConfirm } from './ConfirmDialog';
import BrandMark from './BrandMark';
import { softBtn, primary, field, Pill } from './bits';
import { Switch } from './ui/switch';
import { ForCustomer, PickCustomer, useCustomers } from './OfficeBill';
import { api, ago, errText } from '../lib/api';
import { AlertTriangle, Check, ChevronDown, ExternalLink, Eye, Lightbulb, Loader2, Lock, MapPin, Pencil, Play, Plug, Plus, PushPin, Send, Trash2, X } from '../lib/icons';

/* Giving work to an agent, and the agents themselves with the AI behind them (backend/ai.py, copilot.py). Opened from the 3D office. */
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WHEN = [['once', 'Once, now'], ['pinned', 'Pin it'], ['daily', 'Every day'], ['weekly', 'Every week']];
const box = 'bg-white border-0 clara-soft text-zinc-900 max-w-xl rounded-[28px] p-6 max-h-[calc(100vh-140px)] overflow-y-auto';
const label = 'block text-[12px] font-medium text-zinc-500 mb-1.5 px-1';
const chip = (on) => `h-10 pl-2.5 pr-4 rounded-full text-[13px] inline-flex items-center gap-2 ${on ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`;
const seg = (on) => `h-9 px-3.5 rounded-full text-[12.5px] font-medium ${on ? 'bg-white clara-soft text-zinc-900' : 'text-zinc-500 hover:text-zinc-800'}`;
const AiIcon = ({ ai, className = 'w-4 h-4' }) => <span className="w-6 h-6 rounded-full bg-white ring-1 ring-zinc-200 inline-flex items-center justify-center shrink-0"><BrandMark brand={ai} className={className} /></span>;

export function useAi(active) {
  const [ai, setAi] = useState(null);
  const load = useCallback((quiet) => api.get('/ai').then(({ data }) => { setAi(data); return data; }).catch((e) => { if (quiet !== true) toast.error(errText(e)); return null; }), []);
  useEffect(() => { if (active) load(); }, [active, load]);
  return [ai, load];
}
const seen = (priv, a) => (priv ? 'Only you see this prompt and the answer.' : a?.ai === 'copilot' ? 'Colleagues see your prompt. Only you see what Copilot answers.' : 'Colleagues see your prompt and the answer.');
const needs = (ai, a) => {        // what has to happen before this agent can work
  const x = ai.ais.find((i) => i.id === a.ai);
  if (!ai.rights.use) return 'You may not give work to agents.';
  if (!a.allowed) return `You may not use ${x?.name || 'this AI'}.`;
  if (!ai.on) return 'The agents are switched off.';
  if (!x || x.connected) return '';
  return x.personal ? 'Sign in to Microsoft first, to use Copilot.' : `${x.name} isn't connected yet.`;
};
const switchOn = async (load) => { try { await api.put('/agent/settings', { enabled: true }); return await load(); } catch (e) { toast.error(errText(e)); return null; } };
/* What is missing, with the button that solves it. `then`: what happens after that, e.g. "and send". */
function Missing({ ai, agent, load, onAgents, and = '', onReady, className = '' }) {
  const [busy, setBusy] = useState(false);
  const why = agent ? needs(ai, agent) : '';
  if (!why) return null;
  const may = ai.rights.use && agent.allowed;
  const mine = may && (ai.manager || (ai.on && agent.ai === 'copilot'));
  const on = async () => { setBusy(true); const now = await switchOn(load); setBusy(false); const a = now?.agents.find((x) => x.id === agent.id); if (a && !needs(now, a)) onReady?.(); };
  return (
    <div className={`bg-amber-50 border border-amber-200 pl-4 pr-2 py-2 min-h-[48px] flex items-center gap-3 text-[13px] text-amber-900 ${className}`} role="status" data-testid="agents-missing">
      <AlertTriangle className="w-[18px] h-[18px] shrink-0 text-amber-600" />
      <span className="flex-1">{why}{!mine && ` The Manager can ${!may ? 'change that' : ai.on ? 'do that' : 'switch them on'}.`}{and && may && ' Your text stays here.'}</span>
      {mine && (ai.on ? <button type="button" className={`${softBtn} shrink-0`} onClick={() => onAgents('connect')}>{agent.ai === 'copilot' ? 'Sign in' : 'Connect'}</button>
        : <button type="button" className={`${primary} shrink-0`} disabled={busy} onClick={on} data-testid="switch-on">{busy && <Loader2 className="w-4 h-4 animate-spin" />}Switch on{and}</button>)}
    </div>
  );
}
const moment = (g) => (g.schedule === 'daily' ? `Every day at ${g.time}` : g.schedule === 'weekly' ? `Every ${DAYS[g.weekday || 0]} at ${g.time}` : 'Pinned');

export function WorkDialog({ open, seat, agentId, text, hide, onClose, onAgents, onStarted, onBill }) {
  const [ai, load] = useAi(open);
  const [who, setWho] = useState('agent');
  const [prompt, setPrompt] = useState('');
  const [when, setWhen] = useState('once');
  const [now, setNow] = useState(true);
  const [priv, setPriv] = useState(false);
  const [time, setTime] = useState('08:00');
  const [weekday, setWeekday] = useState(0);
  const customers = useCustomers(open);
  const [forC, setForC] = useState(null);
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState('');
  useEffect(() => { if (!open) return; setForC(null); setPick(false); setWho(agentId || 'agent'); setPriv(!!hide); setWhen('once'); if (text) { setPrompt(text); setWhen('pinned'); } }, [open, agentId, text, hide]);
  const agent = ai?.agents.find((a) => a.id === who) || ai?.agents[0];
  const why = agent ? needs(ai, agent) : '';
  const pins = (ai?.pinned || []).filter((t) => t.agent.agent_id === agent?.id);
  const starts = when === 'once' || (when === 'pinned' && now);
  const send = async (e) => {
    e.preventDefault(); setBusy('send');
    try {
      const { data } = await api.post('/ai/work', { agent_id: agent.id, prompt, ...(forC ? { customer_id: forC.id } : {}), when, start: now, private: priv, seat: !!seat, ...(when === 'daily' || when === 'weekly' ? { time } : {}), ...(when === 'weekly' ? { weekday } : {}) });
      setPrompt('');
      if (data.bill_id) { onBill(data.bill_id); return; }
      toast.success(starts ? `${agent.name} starts now` : `Pinned for ${agent.name}`);
      if (starts) onStarted(data.run_id); else load();
    } catch (err) { toast.error(errText(err)); } finally { setBusy(''); }
  };
  const again = async (t) => { setBusy(t.id); try { const { data } = await api.post(`/tasks/${t.id}/run`); toast.success(`${agent.name} starts now`); onStarted(data.id); } catch (e) { toast.error(errText(e)); } finally { setBusy(''); } };
  const unpin = async (t) => { try { await api.delete(`/ai/work/${t.id}`); load(); } catch (e) { toast.error(errText(e)); } };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={box} data-testid="work-dialog">
        <DialogHeader><DialogTitle className="font-display text-xl">Give work</DialogTitle>
          <DialogDescription className="text-zinc-500">Choose who does it and write what has to be done. Changes on a platform still wait for your OK.</DialogDescription></DialogHeader>
        {!ai ? <div className="h-48 rounded-2xl clara-skel mt-2" /> : (
          <form onSubmit={send} className="space-y-4 mt-2">
            <div><span className={label}>Who does it?</span>
              <div className="flex flex-wrap gap-2">
                {ai.agents.map((a) => <button key={a.id} type="button" className={chip(a.id === agent.id)} aria-pressed={a.id === agent.id} onClick={() => setWho(a.id)} data-testid={`who-${a.id}`}><AiIcon ai={a.ai} className="w-3.5 h-3.5" />{a.name}</button>)}
                {ai.rights.make && <button type="button" className={`${chip(false)} pl-3.5`} onClick={() => onAgents('new')} data-testid="who-new"><Plus className="w-4 h-4" />New agent</button>}
              </div></div>
            <Missing ai={ai} agent={agent} load={load} onAgents={onAgents} className="rounded-2xl" />
            <div className="rounded-2xl border border-zinc-200 overflow-hidden"><ForCustomer text={prompt} list={customers} value={forC} onChange={(c) => { setForC(c); if (c) setWhen('once'); }} onPick={() => setPick(!pick)} className="border-b-0" />
              {pick && <div className="p-2 border-t border-zinc-100"><PickCustomer list={customers} onPick={(c) => { setForC(c); setWhen('once'); setPick(false); }} /></div>}</div>
            <label className="block"><span className={label}>What has to be done?</span>
              <textarea className={`${field} h-auto py-3 min-h-[120px] leading-relaxed resize-y`} value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={5000} required minLength={2}
                placeholder={agent.ai === 'copilot' ? 'e.g. Summarise the mails about the office move that I got this week' : 'e.g. Check which sites have no show planned tonight and list them'} data-testid="work-prompt" />
            </label>
            {agent.ai === 'copilot' && <p className="text-[12px] text-zinc-500 px-1">Copilot reads your own mail, chats and files, and answers with text. Only you see the answer. It can't use Clara, Frames, Campaigns or VDC.</p>}
            <div><span className={label}>When?</span>
              <div className="inline-flex flex-wrap p-1 rounded-full bg-zinc-100">{WHEN.filter(([k]) => k === 'once' || (ai.rights.plan && !forC)).map(([k, l]) => <button key={k} type="button" className={seg(when === k)} aria-pressed={when === k} onClick={() => setWhen(k)} data-testid={`when-${k}`}>{l}</button>)}</div>
              {when === 'pinned' && <label className="mt-2 flex items-center justify-between text-[13px] text-zinc-700 px-1">Also do it now<Switch checked={now} onCheckedChange={setNow} /></label>}
              {(when === 'daily' || when === 'weekly') && (
                <div className="mt-2 flex gap-2">
                  {when === 'weekly' && <select className={`${field} w-auto`} value={weekday} onChange={(e) => setWeekday(Number(e.target.value))} aria-label="Day">{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>}
                  <input type="time" className={`${field} w-32`} value={time} onChange={(e) => setTime(e.target.value)} required aria-label="Time" />
                </div>
              )}</div>
            <label className="flex items-center justify-between gap-3 text-[13px] text-zinc-700 px-1"><span>Private<span className="block text-[12px] text-zinc-500">{seen(priv, agent)}</span></span><Switch checked={priv} onCheckedChange={setPriv} data-testid="work-private" /></label>
            <div className="flex justify-end"><button type="submit" className={primary} disabled={busy === 'send' || (starts && !!why) || prompt.trim().length < 2} data-testid="work-send">
              {busy === 'send' ? <Loader2 className="w-4 h-4 animate-spin" /> : starts ? <Send className="w-4 h-4" /> : <PushPin className="w-4 h-4" />}{forC ? 'Make the price' : starts ? 'Start' : 'Pin'}</button></div>
            {pins.length > 0 && (
              <div data-testid="pinned"><span className={label}>Pinned for {agent.name}</span>
                <ul className="space-y-2">{pins.map((t) => (
                  <li key={t.id} className="rounded-2xl bg-zinc-50 vdc-soft-panel px-3.5 py-2.5 flex items-center gap-2">
                    <span className="flex-1 min-w-0"><span className="block text-[13.5px] text-zinc-900 truncate">{t.title}</span>
                      <span className="block text-[11.5px] text-zinc-500 truncate">{moment(t.agent)}{t.agent_last ? ` · ${ago(t.agent_last.at)}: ${t.agent_last.summary}` : ''}</span></span>
                    {t.run_id ? <button type="button" className={softBtn} onClick={() => onStarted(t.run_id)}>At work</button>
                      : (agent.ai !== 'copilot' || t.mine) && <button type="button" className={softBtn} disabled={!!why || busy === t.id} onClick={() => again(t)} title="Do it now"><Play className="w-4 h-4" />Start</button>}
                    {t.can_change && <button type="button" className="w-9 h-9 rounded-full inline-flex items-center justify-center text-zinc-400 hover:text-red-600" onClick={() => unpin(t)} title="Unpin" aria-label={`Unpin ${t.title}`}><X className="w-4 h-4" /></button>}
                  </li>))}</ul></div>
            )}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export const money = (v) => (v > 0 && v < 0.01 ? '< $0.01' : `$${v.toFixed(2)}`);
/* The one thing about the API keys that needs attention: credit that runs out comes first, then the amount for the month. */
const alarm = ({ use, ais }) => {
  const low = Object.entries(use.credit).filter(([, c]) => c.level).sort((a, b) => a[1].left - b[1].left)[0];
  if (low) { const name = ais.find((x) => x.id === low[0])?.name; return { level: low[1].level, text: low[1].level === 'over' ? `The credit of ${name} looks used up. Buy credit, or its agents stop${low[1].renews ? ` until ${onDay(low[1].renews)}` : ''}.` : `The credit of ${name} is almost used up: about ${money(low[1].left)} left.` }; }
  return use.level ? { level: use.level, text: `${use.level === 'over' ? 'The API keys went over' : 'The API keys are close to'} ${money(use.warn_at)} this month: about ${money(use.month)} so far.` } : null;
};
const KEPT = 'noxdock:office:prompt';      // what you typed survives signing in to Microsoft
const kept = () => { try { return sessionStorage.getItem(KEPT) || ''; } catch { return ''; } };

/* Always there in the office: pick who, type what, send. Pinning and planning open the window above with what you typed. */
export function PromptBar({ refresh, talk, onMore, onAgents, onUse, onStarted, onBill }) {
  const [ai, load] = useAi(true);
  const [who, setWho] = useState('agent');
  const [text, setText] = useState(kept);
  const [menu, setMenu] = useState('');          // '', 'who', 'tips', 'customer'
  const customers = useCustomers(true);
  const [forC, setForC] = useState(null);        // the customer it is for; false: for nobody
  const [near, setNear] = useState(false);       // you are about to write
  const [busy, setBusy] = useState(false);
  const [hide, setPriv] = useState(false);
  const [fresh, setFresh] = useState('');        // the answer you don't go on with
  const input = useRef(null);
  useEffect(() => { load(true); }, [refresh, load]);      // an agent or an AI may have been added
  useEffect(() => { const t = setInterval(() => !document.hidden && load(true), 60000); return () => clearInterval(t); }, [load]);
  useEffect(() => {
    try { sessionStorage.setItem(KEPT, text); } catch { /* private window */ }
    const el = input.current;                    // as high as what is in it
    if (el) { el.style.height = '0px'; el.style.height = `${Math.min(el.scrollHeight, 180)}px`; }
  }, [text, !ai]);      // eslint-disable-line react-hooks/exhaustive-deps
  if (!ai) return null;
  const same = talk && talk.id !== fresh && ai.agents.find((a) => a.id === talk.agent);      // what you type answers this agent
  const agent = same || ai.agents.find((a) => a.id === who) || ai.agents[0];
  const priv = hide || !!(same && talk.hidden);
  const why = needs(ai, agent);
  const high = alarm(ai);
  const written = text.trim().length > 1;
  const start = async () => {
    setBusy(true); setMenu('');
    try { const { data } = await api.post('/ai/work', { agent_id: agent.id, prompt: text, when: 'once', private: priv, seat: true, ...(same ? { reply_to: talk.id } : forC ? { customer_id: forC.id } : {}) }); setText(''); setForC(null); if (data.bill_id) onBill(data.bill_id); else onStarted(data.run_id); }
    catch (err) { toast.error(errText(err)); load(true); } finally { setBusy(false); }
  };
  const send = async (e) => {
    e?.preventDefault();
    if (busy || !written) return;
    if (why) {           // perhaps solved in the meantime; if not, the notice above the text says what to do
      const now = await load(); const a = now?.agents.find((x) => x.id === agent.id);
      if (!a || needs(now, a)) return;
    }
    start();
  };
  const take = (t) => {
    flushSync(() => { setText(t.prompt); setMenu(''); });
    const gap = t.prompt.match(/\[[^\]]+\]/);      // the first thing to fill in is selected
    const el = input.current;
    el.focus();
    if (gap) el.setSelectionRange(gap.index, gap.index + gap[0].length);
  };
  const keys = (e) => {
    if (e.key === 'Escape') setMenu('');
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
  };
  const can = agent.can || { with: [], tips: [] };
  const panel = 'absolute left-0 bottom-full mb-2 overflow-y-auto rounded-[22px] bg-white clara-soft shadow-[0_24px_60px_rgba(15,23,42,0.22)] p-2 z-10';
  const small = 'w-10 h-10 shrink-0 rounded-full inline-flex items-center justify-center';
  return (
    <div className="relative pointer-events-auto w-full max-w-[720px]">
      {menu && <div className="fixed inset-0" onClick={() => setMenu('')} />}
      {menu === 'who' && (
        <div className={`${panel} w-[270px] max-h-[50vh]`} role="menu" data-testid="prompt-agents">
          {ai.agents.map((a) => <button key={a.id} type="button" role="menuitem" className="w-full min-h-[44px] px-2.5 rounded-xl flex items-center gap-3 text-left hover:bg-zinc-100" onClick={() => { setWho(a.id); if (same && a.id !== same.id) setFresh(talk.id); setMenu(''); }} data-testid={`prompt-pick-${a.id}`}><AiIcon ai={a.ai} className="w-3.5 h-3.5" />
            <span className="flex-1 min-w-0"><span className="block text-[13px] text-zinc-900 truncate">{a.name}</span>{needs(ai, a) && <span className="block text-[11px] text-amber-700 truncate">{needs(ai, a)}</span>}</span>{a.id === agent.id && <Check className="w-4 h-4 text-[#7380b6]" />}</button>)}
          {ai.rights.make && <button type="button" role="menuitem" className="w-full h-11 px-2.5 rounded-xl flex items-center gap-3 text-[13px] text-zinc-700 hover:bg-zinc-100" onClick={() => { setMenu(''); onAgents('new'); }}><span className="w-6 h-6 inline-flex items-center justify-center"><Plus className="w-4 h-4" /></span>New agent</button>}
        </div>)}
      {menu === 'customer' && <div className={`${panel} w-full max-w-[420px]`}><PickCustomer list={customers} onPick={(c) => { setForC(c); setMenu(''); input.current?.focus(); }} /></div>}
      {menu === 'tips' && (
        <div className={`${panel} w-full max-h-[min(52vh,460px)]`} data-testid="prompt-tips">
          <p className="px-3 pt-2 text-[14px] font-semibold text-zinc-900">What {agent.name} can do</p>
          <p className="px-3 pb-2 text-[12px] text-zinc-500">{agent.ai === 'copilot' ? 'Reads your own mail, chats and files, and answers with text. Changes nothing.' : can.with.length ? `Works with ${new Intl.ListFormat('en').format(can.with)}, with your own account. ${ai.rights.changes === 'look' ? 'It only looks things up.' : ai.rights.changes === 'admin' ? 'What changes something there waits for the OK of an admin.' : 'What changes something there waits for your OK.'}` : 'Writes and explains. Not linked to a program yet, see Agents.'}</p>
          {[...new Set(can.tips.map((t) => t.on))].map((on) => <section key={on} className="pb-2" data-testid="tips-group"><h3 className="px-3 pt-2 pb-1 text-[12px] font-semibold text-zinc-500">{on}</h3>
          <ul className="grid sm:grid-cols-2 gap-1 items-start">{can.tips.filter((t) => t.on === on).map((t) => (
            <li key={t.title}><button type="button" className="w-full px-3 py-2 rounded-xl text-left hover:bg-zinc-100" onClick={() => take(t)} data-testid="prompt-tip">
              <span className="flex items-center gap-2 text-[13px] font-medium text-zinc-900"><span className="flex-1 min-w-0 truncate">{t.title}</span>{t.asks && <span className="text-[11px] font-normal text-zinc-500 shrink-0">asks first</span>}</span>
              <span className="block mt-0.5 text-[12px] leading-snug text-zinc-500">{t.prompt}</span></button></li>))}</ul></section>)}
        </div>)}
      <form onSubmit={send} className="relative rounded-[27px] bg-white clara-soft shadow-[0_18px_50px_rgba(16,24,40,0.2)] overflow-hidden" data-testid="prompt-bar">
        <Missing ai={ai} agent={agent} load={load} onAgents={onAgents} and={written ? ' and send' : ''} onReady={written ? start : undefined} className="border-0 border-b" />
        {high && (
          <button type="button" className={`w-full text-left px-4 min-h-[44px] flex items-center gap-3 text-[13px] border-b ${high.level === 'over' ? 'bg-red-600 border-red-600 text-white' : 'bg-amber-50 border-amber-200 text-amber-900'}`} onClick={onUse} data-testid="use-high">
            <AlertTriangle className="w-[18px] h-[18px] shrink-0" /><span className="flex-1">{high.text}</span><span className="underline shrink-0">Show</span></button>)}
        {!same && (near || written || forC) && <ForCustomer text={text} list={customers} value={forC} onChange={setForC} onPick={() => setMenu(menu === 'customer' ? '' : 'customer')} />}
        {same && (
          <div className="pl-4 pr-1.5 min-h-[40px] flex items-center gap-2 text-[12.5px] text-zinc-500 border-b border-zinc-100" data-testid="prompt-reply">
            <span className="flex-1 min-w-0 truncate">You answer in <span className="font-medium text-zinc-800">{talk.title}</span></span>
            <button type="button" className="h-8 px-3 rounded-full hover:bg-zinc-100 text-zinc-700 font-medium shrink-0" onClick={() => { setWho(agent.id); setFresh(talk.id); input.current?.focus(); }} data-testid="prompt-new">New question</button></div>)}
        <div className="p-1.5 flex items-end gap-1">
          <button type="button" className="h-[42px] pl-2 pr-3 rounded-full bg-zinc-100 hover:bg-zinc-200 text-[13px] font-medium text-zinc-800 inline-flex items-center gap-2 max-w-[34%] shrink-0" onClick={() => setMenu(menu === 'who' ? '' : 'who')} aria-haspopup="menu" aria-expanded={menu === 'who'} title="Who does it?" data-testid="prompt-who">
            <AiIcon ai={agent.ai} className="w-3.5 h-3.5" /><span className="truncate">{agent.name}</span><ChevronDown className="w-3.5 h-3.5 shrink-0 text-zinc-400" /></button>
          <textarea ref={input} rows={1} className="flex-1 min-w-0 min-h-[42px] px-3 py-[11px] bg-transparent outline-none resize-none text-[14px] leading-5 text-zinc-900 placeholder:text-zinc-400 placeholder:truncate" value={text} onChange={(e) => { setText(e.target.value); if (menu) setMenu(''); }} onKeyDown={keys} onFocus={() => setNear(true)} onClick={() => !text && !same && setMenu('tips')}
            maxLength={5000} placeholder={same ? `Answer ${agent.name}` : `What should ${agent.name} do?`} aria-label={same ? `Answer ${agent.name}` : `What should ${agent.name} do?`} data-testid="prompt-text" />
          <button type="button" className={`${small} ${menu === 'tips' ? 'bg-zinc-900 text-white' : 'text-zinc-500 hover:bg-zinc-100'}`} onClick={() => setMenu(menu === 'tips' ? '' : 'tips')} title={`What can ${agent.name} do?`} aria-label="Tips" aria-expanded={menu === 'tips'} data-testid="prompt-tips-open"><Lightbulb className="w-[18px] h-[18px]" /></button>
          <button type="button" className={`h-10 min-w-[40px] shrink-0 rounded-full inline-flex items-center justify-center gap-1.5 text-[12px] ${priv ? 'px-3 bg-zinc-900 text-white' : 'px-2.5 text-zinc-500 hover:bg-zinc-100'}`} disabled={!!(same && talk.hidden)} onClick={() => setPriv(!hide)} aria-pressed={priv} title={seen(priv, agent)} aria-label="Private" data-testid="prompt-private">{priv ? <Lock className="w-4 h-4" /> : <Eye className="w-4 h-4" />}<span className="hidden sm:inline">{priv ? 'Private' : 'Colleagues'}</span></button>
          {ai.rights.plan && <button type="button" className={`${small} text-zinc-500 hover:bg-zinc-100 hidden sm:inline-flex`} onClick={() => { onMore({ agent: agent.id, prompt: text.trim(), hide: priv }); setText(''); }} title="Pin or plan it" aria-label="Pin or plan it" data-testid="prompt-pin"><PushPin className="w-[18px] h-[18px]" /></button>}
          <button type="submit" className={`${small} bg-[#7380b6] hover:bg-[#5f6ca3] text-white disabled:opacity-40`} disabled={busy || !written} title="Send" aria-label="Send" data-testid="prompt-send">{busy ? <Loader2 className="w-[18px] h-[18px] animate-spin" /> : <Send className="w-[18px] h-[18px]" />}</button>
        </div>
      </form>
    </div>
  );
}

/* What the API keys use. An estimate of ours; the bill of the maker counts. */
const count = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
const AI_TONE = { claude: 'bg-[#d97757]', openai: 'bg-[#10a37f]' };
export const onDay = (d) => new Date(`${d}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
/* How an AI is paid, and about what is left: bought credit, and the credit that comes with a subscription (backend/usage.py, PLANS). */
function Credit({ x, plans, c, manager, reload, className = 'mt-3 pt-3 border-t border-zinc-200' }) {
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const open = () => setEdit({ plan: c?.plan || '', usd: c ? c.bought.toFixed(2) : '', included: c?.per ? c.included.toFixed(2) : '', standard: c?.standard || '', premium: c?.premium || '', yearly: c?.months === 12, renews: c?.renews || '' });
  const p = edit && plans.list.find((i) => i.id === edit.plan);
  const per = !p ? 0 : (p.seats ? Math.min(p.most, edit.standard * p.seats[0] + edit.premium * p.seats[1]) : p.usd) * (p.yearly && edit.yearly ? 12 : 1);
  const set = (v) => setEdit({ ...edit, ...v });
  const run = async (f, ok) => { setBusy(true); try { await f(); setEdit(null); toast.success(ok); await reload(); } catch (err) { toast.error(errText(err)); } finally { setBusy(false); } };
  const save = (e) => { e.preventDefault(); run(() => api.put(`/ai/usage/credit/${x.id}`, { plan: p.id, usd: Number(edit.usd) || 0, standard: Number(edit.standard) || 0, premium: Number(edit.premium) || 0, yearly: !!(p.yearly && edit.yearly), ...(per ? { renews: edit.renews || null, included: edit.included === '' ? null : Number(edit.included) } : {}) }), 'Saved'); };
  const go = (url, t) => <a className="text-[#5f6ca3] hover:underline" href={url} target="_blank" rel="noopener noreferrer">{t}</a>;
  const num = (k, t, more) => <label className="block flex-1 min-w-[140px]"><span className={label}>{t}</span><input className={`${field} bg-white`} type="number" min="0" step="0.01" value={edit[k]} onChange={(e) => set({ [k]: e.target.value })} {...more} data-testid={`credit-${k}-${x.id}`} /></label>;
  if (edit) return (
    <form onSubmit={save} className={`${className} space-y-3`}>
      <label className="block"><span className={label}>Which subscription do you have?</span>
        <select className={`${field} bg-white`} value={edit.plan} onChange={(e) => set({ plan: e.target.value, included: '' })} required data-testid={`credit-plan-${x.id}`}><option value="" disabled>Choose</option>{plans.list.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
      {p && p.id !== 'prepaid' && !p.seats && !p.usd && <p className="text-[12.5px] text-amber-700 px-1">{p.name} has no credit for an API key. The agents only use credit that you buy apart from it.</p>}
      {p?.seats && <div className="flex flex-wrap gap-2">{num('standard', `Standard seats ($${p.seats[0]} each)`, { step: 1 })}{num('premium', `Premium seats ($${p.seats[1]} each)`, { step: 1 })}</div>}
      {p?.yearly && <label className="flex items-center justify-between text-[13px] text-zinc-700 px-1">Paid per year<Switch checked={edit.yearly} onCheckedChange={(v) => set({ yearly: v })} /></label>}
      {per > 0 && (<>
        <p className="text-[12.5px] text-zinc-600 px-1">{p.name} comes with {money(per)} a {p.yearly && edit.yearly ? 'year' : 'month'} for the API. You have to claim it once: {go(plans.url, plans.where)}. Link it to the organization your key is from.</p>
        <div className="flex flex-wrap gap-2">{num('included', 'Left of it now, in dollars', { placeholder: per.toFixed(2), max: per })}
          <label className="block flex-1 min-w-[140px]"><span className={label}>Starts again on</span><input className={`${field} bg-white`} type="date" value={edit.renews} onChange={(e) => set({ renews: e.target.value })} required data-testid={`credit-renews-${x.id}`} /></label></div></>)}
      {p && num('usd', 'Bought credit that is left now, in dollars', { placeholder: '0.00', required: p.id === 'prepaid' })}
      {p && <p className="text-[12px] text-zinc-500 px-1">You find both on the {go(x.billing, `billing page of ${x.maker}`)}.</p>}
      <div className="flex gap-2 items-center">{c && <button type="button" className="text-[12.5px] text-zinc-500 hover:underline" onClick={() => run(() => api.delete(`/ai/usage/credit/${x.id}`), 'Noxdock doesn’t keep track any more')}>Don't keep track</button>}<span className="flex-1" />
        <button type="button" className={softBtn} onClick={() => setEdit(null)}>Cancel</button><button type="submit" className={primary} disabled={busy || !p} data-testid={`credit-save-${x.id}`}>Save</button></div>
    </form>);
  return (
    <div className={`${className} flex items-center gap-3 text-[13px]`} data-testid={`credit-${x.id}`}>
      <span className="flex-1 min-w-0 text-zinc-600">{c ? <><strong className={`font-semibold tabular-nums ${c.level ? 'text-red-600' : 'text-zinc-900'}`}>About {money(c.left)} left</strong>
        <span className="block text-[12px] text-zinc-500">{c.plan_name || 'Bought credit'}{c.per > 0 && `, ${money(c.included)} of ${money(c.per)}, starts again on ${onDay(c.renews)}`}{c.per > 0 && c.bought > 0 && `, and ${money(c.bought)} bought`}{!c.per && c.plan_name && ', only bought credit counts'}</span></>
        : <>Subscription and credit: {manager ? 'not filled in yet' : 'the Manager can fill this in'}</>}</span>
      {manager && <button type="button" className={`${softBtn} shrink-0`} onClick={open} data-testid={`credit-edit-${x.id}`}>{c ? 'Change' : 'Fill in'}</button>}
    </div>);
}

export function UseDialog({ open, onClose }) {
  const [use, setUse] = useState(null);
  const [limit, setLimit] = useState('');
  const load = useCallback(() => api.get('/ai/usage').then(({ data }) => { setUse(data); setLimit(String(data.warn_at)); }).catch((e) => toast.error(errText(e))), []);
  useEffect(() => { if (open) load(); }, [open, load]);
  const save = async (e) => { e.preventDefault(); try { await api.put('/ai/usage/limit', { usd: Number(limit) }); toast.success('Saved'); load(); } catch (err) { toast.error(errText(err)); } };
  const top = use ? Math.max(0.01, ...use.days.map((d) => d.claude + d.openai)) : 1;
  const part = use ? Math.min(100, (use.month / use.warn_at) * 100) : 0;
  const Sum = ({ name, t }) => <div><p className="text-[12px] text-zinc-500">{name}</p><p className="text-[20px] font-semibold text-zinc-900 tabular-nums">{money(t.usd)}</p><p className="text-[12px] text-zinc-500 tabular-nums">{count(t.input)} in, {count(t.output)} out</p></div>;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={box} data-testid="use-dialog">
        <DialogHeader><DialogTitle className="font-display text-xl">Use of the API keys</DialogTitle>
          <DialogDescription className="text-zinc-500">Tokens and what they cost, counted by Noxdock. An estimate: the bill of Anthropic or OpenAI is what counts.</DialogDescription></DialogHeader>
        {!use ? <div className="h-48 rounded-2xl clara-skel mt-2" /> : (
          <div className="space-y-4 mt-2">
            <div className={`rounded-2xl px-4 py-3 ${use.level === 'over' ? 'bg-red-600 text-white' : use.level ? 'bg-amber-50 border border-amber-200 text-amber-900' : 'bg-zinc-50 vdc-soft-panel text-zinc-700'}`} role="status">
              <p className="text-[13.5px] font-medium flex items-center gap-2">{use.level && <AlertTriangle className="w-[18px] h-[18px]" />}{use.level === 'over' ? 'Over the amount for this month' : use.level ? 'Close to the amount for this month' : 'This month, all keys together'}<span className="flex-1" /><span className="tabular-nums">{money(use.month)} of {money(use.warn_at)}</span></p>
              <div className="mt-2 h-2 rounded-full bg-black/10 overflow-hidden"><div className={`h-full rounded-full ${use.level === 'over' ? 'bg-white' : use.level ? 'bg-amber-500' : 'bg-[#7380b6]'}`} style={{ width: `${part}%` }} /></div>
            </div>
            {use.ais.map((x) => (
              <section key={x.id} className="rounded-2xl bg-zinc-50 vdc-soft-panel p-4" data-testid={`use-${x.id}`}>
                <div className="flex items-center gap-2.5"><AiIcon ai={x.id} /><p className="flex-1 text-[14px] font-semibold text-zinc-900">{x.name}</p>{x.connected ? <a className="text-[12px] text-[#5f6ca3] hover:underline inline-flex items-center gap-1" href={x.page} target="_blank" rel="noopener noreferrer">At {x.maker}<ExternalLink className="w-3 h-3" /></a> : <span className="text-[12px] text-zinc-500">No key linked</span>}</div>
                {(x.connected || x.month.calls > 0) && <div className="mt-3 grid grid-cols-2 gap-3"><Sum name="Today" t={x.today} /><Sum name="This month" t={x.month} /></div>}
                {x.connected && <Credit x={x} plans={use.plans[x.id]} c={use.credit[x.id]} manager={use.manager} reload={load} />}
                {x.models.length > 1 && <ul className="mt-3 text-[12.5px] text-zinc-600">{x.models.map((m) => <li key={m.name} className="flex justify-between py-0.5"><span>{m.name}</span><span className="tabular-nums">{money(m.usd)}</span></li>)}</ul>}
                {x.month.unpriced > 0 && <p className="mt-2 text-[12px] text-amber-700">{x.month.unpriced} answers came from a model whose price Noxdock doesn't know. Their cost is not in here.</p>}
              </section>))}
            {use.since && (
              <div><p className={label}>Last 14 days</p>
                <div className="h-20 flex items-end gap-1" role="img" aria-label={`Cost per day, highest ${money(top)}`}>{use.days.map((d) => (
                  <div key={d.day} className="flex-1 h-full flex flex-col justify-end gap-[2px]" title={`${d.day}: Claude ${money(d.claude)}, ChatGPT ${money(d.openai)}`}>
                    {d.openai > 0 && <div className={AI_TONE.openai} style={{ borderRadius: 3, height: `${Math.max(3, (d.openai / top) * 90)}%` }} />}{d.claude > 0 && <div className={AI_TONE.claude} style={{ borderRadius: 3, height: `${Math.max(3, (d.claude / top) * 90)}%` }} />}<div className="h-px bg-zinc-200" /></div>))}</div>
                <p className="mt-1.5 text-[11.5px] text-zinc-500 flex gap-3">{use.ais.map((x) => <span key={x.id} className="inline-flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full ${AI_TONE[x.id]}`} />{x.name}</span>)}</p></div>)}
            {use.manager && (
              <form onSubmit={save} className="flex items-end gap-2"><label className="flex-1"><span className={label}>Warn when the month gets close to (US dollar)</span><input className={field} type="number" min="1" max="100000" step="1" value={limit} onChange={(e) => setLimit(e.target.value)} required data-testid="use-limit" /></label><button type="submit" className={softBtn} disabled={Number(limit) === use.warn_at}>Save</button></form>)}
            <p className="text-[12px] text-zinc-500">{use.since ? `Counted since ${use.since}` : 'Nothing counted yet'}, prices of {use.prices_of}. Anthropic and OpenAI don't let Noxdock ask how much credit is left, so that is a sum too. The warning doesn't stop the agents; a hard limit is set at Anthropic or OpenAI. Microsoft 365 Copilot is in the licence of each person, so there is nothing to count.</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Connect({ x, c, manager, reload }) {
  const confirm = useConfirm();
  const [key, setKey] = useState('');
  const [app, setApp] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async (f, ok) => { setBusy(true); try { await f(); if (ok) toast.success(ok); await reload(); return true; } catch (e) { toast.error(errText(e)); return false; } finally { setBusy(false); } };
  const signIn = () => run(async () => { const { data } = await api.post('/ai/copilot/login'); window.location.href = data.url; });
  const setup = () => run(async () => { const { data } = await api.get('/ai/copilot/app'); setApp({ ...data, client_secret: '' }); });
  const sub = x.personal ? (x.account ? `Signed in as ${x.account}` : x.ready ? 'Everyone signs in with their own Microsoft account' : 'Not set up yet')
    : x.connected ? 'Connected for everyone' : manager ? `Needs an API key from ${x.maker}` : 'Not connected. The Manager can do that';
  return (
    <div className="rounded-2xl bg-zinc-50 vdc-soft-panel p-3.5" data-testid={`ai-${x.id}`}>
      <div className="flex items-center gap-3 flex-wrap">
        <span className="w-10 h-10 rounded-2xl bg-white clara-soft flex items-center justify-center"><BrandMark brand={x.id} className="w-5 h-5" /></span>
        <div className="flex-1 min-w-[150px]"><p className="text-[14px] font-semibold text-zinc-900 flex items-center gap-2">{x.name}{x.connected && <Pill tone="green">Connected</Pill>}</p><p className="text-[12px] text-zinc-500">{sub}</p></div>
        {x.personal && x.ready && !x.account && <button type="button" className={primary} disabled={busy} onClick={signIn}>Sign in with Microsoft</button>}
        {x.personal && x.account && <button type="button" className={softBtn} disabled={busy} onClick={() => run(() => api.delete('/ai/copilot/login'), 'Signed out of Copilot')}>Sign out</button>}
        {x.personal && manager && !app && <button type="button" className={softBtn} disabled={busy} onClick={setup}>{x.ready ? 'Change' : 'Set up'}</button>}
        {!x.personal && x.connected && manager && <button type="button" className={softBtn} disabled={busy} onClick={async () => { if (await confirm({ title: `Disconnect ${x.name}?`, description: 'Agents that work with it stop until you add a key again.', confirmLabel: 'Disconnect' })) run(() => api.delete(`/ai/${x.id}/key`), 'Disconnected'); }}>Disconnect</button>}
      </div>
      {!x.personal && x.connected && <Credit x={x} plans={x.plans} c={c} manager={manager} reload={reload} />}
      {x.personal && x.account && <p className="mt-2 text-[12px] text-zinc-500">A prompt costs nothing extra: it's in everyone's Microsoft 365 Copilot licence.</p>}
      {!x.personal && manager && !x.connected && (
        <form className="mt-3" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.put(`/ai/${x.id}/key`, { key }), `${x.name} is connected`)) setKey(''); }}>
          <div className="flex gap-2"><input className={`${field} bg-white`} type="password" autoComplete="new-password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={x.hint} aria-label={`API key of ${x.maker}`} required minLength={10} />
            <button type="submit" className={primary} disabled={busy || key.length < 10}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}Connect</button></div>
          <a className="mt-1.5 px-1 inline-flex items-center gap-1 text-[12px] text-[#5f6ca3] hover:underline" href={x.url} target="_blank" rel="noopener noreferrer">Make a key at {x.maker}<ExternalLink className="w-3 h-3" /></a>
        </form>
      )}
      {app && (
        <form className="mt-3 space-y-2" onSubmit={async (e) => { e.preventDefault(); const { tenant_id, client_id, client_secret } = app; if (await run(() => api.put('/ai/copilot/app', { tenant_id, client_id, client_secret }), 'Saved. Everyone can sign in now')) setApp(null); }}>
          <div className="text-[12px] text-zinc-600 space-y-1 px-1">
            <p>In <a className="text-[#5f6ca3] hover:underline" href="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade" target="_blank" rel="noopener noreferrer">Microsoft Entra → App registrations</a>, make a new app for this:</p>
            <p>1. Redirect URI, type Web: <code className="font-mono text-[11px] break-all">{app.redirect}</code></p>
            <p>2. API permissions → Microsoft Graph → Delegated, then “Grant admin consent”: <code className="font-mono text-[11px] break-words">{app.permissions.join(', ')}</code></p>
            <p>3. Certificates &amp; secrets → New client secret. Copy its value here.</p>
            <p>Everyone who uses it needs a Microsoft 365 Copilot licence.</p>
          </div>
          {[['tenant_id', 'Directory (tenant) ID'], ['client_id', 'Application (client) ID'], ['client_secret', app.has_secret ? 'Client secret (type it again to change something)' : 'Client secret (value)']].map(([k, p]) => (
            <input key={k} className={`${field} bg-white`} type={k === 'client_secret' ? 'password' : 'text'} autoComplete="new-password" value={app[k]} onChange={(e) => setApp({ ...app, [k]: e.target.value.trim() })} placeholder={p} aria-label={p} required />))}
          <div className="flex justify-end gap-2"><button type="button" className={softBtn} onClick={() => setApp(null)}>Cancel</button><button type="submit" className={primary} disabled={busy}>Save</button></div>
        </form>
      )}
    </div>
  );
}

/* Clara, Clara Frames, Clara Campaigns and VDC: linked once by the Manager; an agent works there with the account of who it works for. */
function Program({ p, manager, rights, reload }) {
  const [busy, setBusy] = useState(false);
  const off = p.linked && rights.programs && !rights.programs.includes(p.connector_id);
  const link = async () => { setBusy(true); try { const { data } = await api.post(`/connectors/programs/${p.id}`); toast.success(`${p.name} is linked, with ${data.tools} tools`); await reload(); } catch (e) { toast.error(errText(e), { duration: 12000 }); } finally { setBusy(false); } };
  return (
    <div className="rounded-2xl bg-zinc-50 vdc-soft-panel px-3.5 py-2.5 min-h-[56px] flex items-center gap-3" data-testid={`program-${p.id}`}>
      <span className="w-6 h-6 inline-flex items-center justify-center shrink-0 text-zinc-500"><Plug className="w-[18px] h-[18px]" /></span><span className="flex-1 min-w-0"><span className="block text-[14px] font-medium text-zinc-900">{p.name}</span>
        <span className="block text-[12px] text-zinc-500 break-words">{!p.account ? `You have no ${p.name} account here. The Manager adds it under Koodh Support staff, Accounts.` : off ? 'Your agents may not use this. The Manager can change that.' : p.linked ? `Your agents work there as ${p.account}` : manager ? `Will use the account ${p.account} for you` : 'Not linked yet. The Manager can do that.'}</span></span>
      {p.linked && p.account && !off && <Pill tone="green">Linked</Pill>}
      {manager && !p.linked && <button type="button" className={`${softBtn} shrink-0`} disabled={busy || !p.account} onClick={link} data-testid={`link-${p.id}`}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}Link</button>}
    </div>
  );
}

export function AgentsDialog({ open, start, onClose, onWork }) {
  const confirm = useConfirm();
  const [ai, load] = useAi(open);
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const fresh = (x) => ({ name: '', ai: x.id, model: x.models[0].id, instructions: '', connector_ids: [] });
  useEffect(() => { if (!open) setEdit(null); }, [open]);
  useEffect(() => { if (open && start === 'new' && ai?.rights.make) setEdit((e) => e || fresh(ai.ais.find((x) => x.connected && x.allowed) || ai.ais.find((x) => x.allowed) || ai.ais[0])); }, [open, start, ai]);
  const x = edit && ai?.ais.find((i) => i.id === edit.ai);
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    const { name, model, instructions, connector_ids } = edit;
    const body = { name, ai: edit.ai, model, instructions: instructions || '', connector_ids: edit.ai === 'copilot' ? [] : connector_ids || [] };
    try { if (edit.id) await api.put(`/ai/agents/${edit.id}`, body); else await api.post('/ai/agents', body); toast.success(edit.id ? 'Saved' : `${name} starts in the office`); setEdit(null); load(); if (start === 'new') onWork(); }
    catch (err) { toast.error(errText(err)); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await confirm({ title: `Remove ${edit.name}?`, description: 'Work pinned for this agent stops too.', confirmLabel: 'Remove' }))) return;
    try { await api.delete(`/ai/agents/${edit.id}`); setEdit(null); load(); } catch (e) { toast.error(errText(e)); }
  };
  const models = x ? (x.models.some((m) => m.id === edit.model) ? x.models : [{ id: edit.model, name: edit.model }, ...x.models]) : [];
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={box} data-testid="agents-dialog">
        <DialogHeader><DialogTitle className="font-display text-xl">{edit ? (edit.id ? edit.name : 'New agent') : 'Agents'}</DialogTitle>
          <DialogDescription className="text-zinc-500">{edit ? 'A colleague in the office, with an AI of your choice.' : 'Who works in the office, and the AI they work with.'}</DialogDescription></DialogHeader>
        {!ai ? <div className="h-48 rounded-2xl clara-skel mt-2" /> : edit ? (
          <form onSubmit={save} className="space-y-4 mt-2">
            {!edit.chief && <label className="block"><span className={label}>Name</span><input className={field} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required minLength={2} maxLength={30} placeholder="e.g. Nora" data-testid="agent-name" /></label>}
            <div><span className={label}>AI</span><div className="flex flex-wrap gap-2">
              {ai.ais.filter((i) => i.allowed && (!edit.chief || !i.personal)).map((i) => <button key={i.id} type="button" className={chip(i.id === edit.ai)} aria-pressed={i.id === edit.ai} onClick={() => setEdit({ ...edit, ai: i.id, model: i.models[0].id })} data-testid={`pick-${i.id}`}><AiIcon ai={i.id} className="w-3.5 h-3.5" />{i.name}</button>)}</div>
              {!x.connected && <p className="mt-1.5 px-1 text-[12px] text-amber-700">{needs({ ...ai, on: true }, edit)} You can save the agent already.</p>}</div>
            {x.models.length > 1 && <label className="block"><span className={label}>Model</span><select className={field} value={edit.model} onChange={(e) => setEdit({ ...edit, model: e.target.value })}>{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
            {!edit.chief && <label className="block"><span className={label}>Always keep in mind (optional)</span><textarea className={`${field} h-auto py-3 min-h-[90px] resize-y`} value={edit.instructions} onChange={(e) => setEdit({ ...edit, instructions: e.target.value })} maxLength={4000} placeholder="e.g. You look after the websites. Answer in Dutch, short." /></label>}
            {!edit.chief && edit.ai !== 'copilot' && ai.connectors.length > 0 && (
              <div><span className={label}>May work with (nothing chosen: everything)</span><div className="flex flex-wrap gap-2">{ai.connectors.map((c) => { const on = edit.connector_ids.includes(c.id); return <button key={c.id} type="button" aria-pressed={on} className={`${chip(on)} pl-4`} onClick={() => setEdit({ ...edit, connector_ids: on ? edit.connector_ids.filter((i) => i !== c.id) : [...edit.connector_ids, c.id] })}>{on && <Check className="w-3.5 h-3.5" />}{c.name}</button>; })}</div></div>)}
            <div className="flex items-center gap-2">{edit.id && !edit.chief && <button type="button" className="text-[12.5px] text-red-600 inline-flex items-center gap-1.5 hover:underline" onClick={remove}><Trash2 className="w-4 h-4" />Remove</button>}<span className="flex-1" />
              <button type="button" className={softBtn} onClick={() => setEdit(null)}>Cancel</button><button type="submit" className={primary} disabled={busy} data-testid="agent-save"><Check className="w-4 h-4" />Save</button></div>
          </form>
        ) : (
          <div className="space-y-5 mt-2">
            {!ai.on && <Missing ai={ai} agent={ai.agents[0]} load={load} className="rounded-2xl" />}
            <ul className="space-y-2">{ai.agents.map((a) => (
              <li key={a.id} className="rounded-2xl bg-zinc-50 vdc-soft-panel px-3.5 py-2.5 flex items-center gap-3">
                <AiIcon ai={a.ai} /><span className="flex-1 min-w-0"><span className="block text-[14px] font-medium text-zinc-900 truncate">{a.name}{a.chief && <Pill className="ml-2">Noxdock agent</Pill>}</span>
                  <span className="block text-[12px] text-zinc-500 truncate">{needs(ai, a) || ai.ais.find((i) => i.id === a.ai)?.models.find((m) => m.id === a.model)?.name || a.model}</span></span>
                <button type="button" className={softBtn} onClick={() => onWork(a.id)}>Give work</button>
                {a.can_change && <button type="button" className="w-9 h-9 rounded-full inline-flex items-center justify-center text-zinc-400 hover:text-zinc-800" onClick={() => setEdit(a)} title="Change" aria-label={`Change ${a.name}`}><Pencil className="w-4 h-4" /></button>}
              </li>))}</ul>
            {ai.rights.make && <button type="button" className={softBtn} onClick={() => setEdit(fresh(ai.ais.find((i) => i.connected && i.allowed) || ai.ais.find((i) => i.allowed) || ai.ais[0]))} data-testid="agent-new"><Plus className="w-4 h-4" />New agent</button>}
            <div data-testid="programs"><span className={label}>Programs the agents work with</span><div className="space-y-2">{ai.programs.map((p) => <Program key={p.id} p={p} manager={ai.manager} rights={ai.rights} reload={load} />)}</div></div>
            <div><span className={label}>Connected AIs</span><div className="space-y-2">{ai.ais.map((i) => <Connect key={i.id} x={i} c={ai.use.credit[i.id]} manager={ai.manager} reload={load} />)}</div></div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* Your town, for the daylight and the weather in the office. Everyone chooses one before they come in. */
export function PlacePicker({ place, onDone, onClose }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return undefined; }
    let old = false;
    const t = setTimeout(() => api.get('/office/places', { params: { q } }).then(({ data }) => !old && setHits(data.places)).catch((e) => toast.error(errText(e))), 200);
    return () => { old = true; clearTimeout(t); };
  }, [q]);
  const choose = async (p) => { setBusy(true); try { const { data } = await api.put('/office/place', { id: p.id }); onDone(data); } catch (e) { toast.error(errText(e)); } finally { setBusy(false); } };
  const where = (p) => [p.region !== p.name && p.region, p.country].filter(Boolean).join(', ');
  return (
    <div className="absolute inset-0 flex items-center justify-center p-4 bg-black/45" data-testid="place-picker">
      <form className="w-full max-w-md bg-white clara-soft rounded-[28px] p-6 text-zinc-900" onSubmit={(e) => { e.preventDefault(); if (hits?.[0] && !busy) choose(hits[0]); }}>
        <h2 className="font-display text-xl font-semibold">{place ? 'Your location' : 'Where do you work?'}</h2>
        <p className="mt-1 text-[13px] text-zinc-500">The office gets the daylight and the weather of your town. Only you see which town it is.</p>
        <input autoFocus className={`${field} mt-4`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={place ? `Now: ${place.name}` : 'Type your town'} aria-label="Your town" maxLength={60} data-testid="place-q" />
        <ul className="mt-2 max-h-[300px] overflow-y-auto">
          {(hits || []).map((p) => <li key={p.id}><button type="button" disabled={busy} className="w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-left hover:bg-zinc-100" onClick={() => choose(p)} data-testid="place-hit"><MapPin className="w-[18px] h-[18px] text-zinc-400" /><span className="flex-1 text-[14px]">{p.name}</span><span className="text-[12px] text-zinc-500">{where(p)}</span></button></li>)}
          {hits?.length === 0 && <li className="px-3 py-3 text-[13px] text-zinc-500">No town found. Try a bigger one nearby.</li>}
        </ul>
        <div className="mt-3 flex items-center justify-between gap-3"><p className="text-[11px] text-zinc-400">Weather: Deutscher Wetterdienst. Towns: GeoNames.</p>{place && <button type="button" className={softBtn} onClick={onClose}>Cancel</button>}</div>
      </form>
    </div>
  );
}

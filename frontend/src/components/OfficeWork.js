import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';
import { useConfirm } from './ConfirmDialog';
import BrandMark from './BrandMark';
import { softBtn, primary, field, Pill } from './bits';
import { Switch } from './ui/switch';
import { api, ago, errText } from '../lib/api';
import { Check, ChevronDown, ExternalLink, Loader2, Pencil, Play, Plus, PushPin, Send, Trash2, X } from '../lib/icons';

/* Giving work to an agent, and the agents themselves with the AI behind them (backend/ai.py, copilot.py). Opened from the 3D office. */
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WHEN = [['once', 'Once, now'], ['pinned', 'Pin it'], ['daily', 'Every day'], ['weekly', 'Every week']];
const box = 'bg-white border-0 clara-soft text-zinc-900 max-w-xl rounded-[28px] p-6 max-h-[88vh] overflow-y-auto';
const label = 'block text-[12px] font-medium text-zinc-500 mb-1.5 px-1';
const chip = (on) => `h-10 pl-2.5 pr-4 rounded-full text-[13px] inline-flex items-center gap-2 ${on ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`;
const seg = (on) => `h-9 px-3.5 rounded-full text-[12.5px] font-medium ${on ? 'bg-white clara-soft text-zinc-900' : 'text-zinc-500 hover:text-zinc-800'}`;
const AiIcon = ({ ai, className = 'w-4 h-4' }) => <span className="w-6 h-6 rounded-full bg-white ring-1 ring-zinc-200 inline-flex items-center justify-center shrink-0"><BrandMark brand={ai} className={className} /></span>;

export function useAi(active) {
  const [ai, setAi] = useState(null);
  const load = useCallback(() => api.get('/ai').then(({ data }) => setAi(data)).catch((e) => toast.error(errText(e))), []);
  useEffect(() => { if (active) load(); }, [active, load]);
  return [ai, load];
}
const needs = (ai, a) => {        // what has to happen before this agent can work
  const x = ai.ais.find((i) => i.id === a.ai);
  if (!ai.on) return 'The agents are switched off.';
  if (!x || x.connected) return '';
  return x.personal ? 'Sign in to Microsoft first, to use Copilot.' : `${x.name} isn't connected yet.`;
};
const moment = (g) => (g.schedule === 'daily' ? `Every day at ${g.time}` : g.schedule === 'weekly' ? `Every ${DAYS[g.weekday || 0]} at ${g.time}` : 'Pinned');

export function WorkDialog({ open, agentId, text, onClose, onAgents, onStarted }) {
  const [ai, load] = useAi(open);
  const [who, setWho] = useState('agent');
  const [prompt, setPrompt] = useState('');
  const [when, setWhen] = useState('once');
  const [now, setNow] = useState(true);
  const [time, setTime] = useState('08:00');
  const [weekday, setWeekday] = useState(0);
  const [busy, setBusy] = useState('');
  useEffect(() => { if (!open) return; setWho(agentId || 'agent'); if (text) { setPrompt(text); setWhen('pinned'); } }, [open, agentId, text]);
  const agent = ai?.agents.find((a) => a.id === who) || ai?.agents[0];
  const why = agent ? needs(ai, agent) : '';
  const pins = (ai?.pinned || []).filter((t) => t.agent.agent_id === agent?.id);
  const starts = when === 'once' || (when === 'pinned' && now);
  const send = async (e) => {
    e.preventDefault(); setBusy('send');
    try {
      const { data } = await api.post('/ai/work', { agent_id: agent.id, prompt, when, start: now, ...(when === 'daily' || when === 'weekly' ? { time } : {}), ...(when === 'weekly' ? { weekday } : {}) });
      setPrompt('');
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
                <button type="button" className={`${chip(false)} pl-3.5`} onClick={() => onAgents('new')} data-testid="who-new"><Plus className="w-4 h-4" />New agent</button>
              </div></div>
            {why && (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 flex items-center gap-3 text-[13px] text-amber-900" data-testid="work-needs">
                <span className="flex-1">{why}{!ai.manager && agent.ai !== 'copilot' ? ' The Manager can do that.' : ''}</span>
                {(ai.manager || agent.ai === 'copilot') && <button type="button" className={softBtn} onClick={() => onAgents('connect')}>Connect</button>}
              </div>
            )}
            <label className="block"><span className={label}>What has to be done?</span>
              <textarea className={`${field} h-auto py-3 min-h-[120px] leading-relaxed resize-y`} value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={5000} required minLength={2}
                placeholder={agent.ai === 'copilot' ? 'e.g. Summarise the mails about the office move that I got this week' : 'e.g. Check which sites have no show planned tonight and list them'} data-testid="work-prompt" />
            </label>
            {agent.ai === 'copilot' && <p className="text-[12px] text-zinc-500 px-1">Copilot reads your own mail, chats and files, and answers with text. Only you see the answer. It can't use Clara or VDC.</p>}
            <div><span className={label}>When?</span>
              <div className="inline-flex flex-wrap p-1 rounded-full bg-zinc-100">{WHEN.map(([k, l]) => <button key={k} type="button" className={seg(when === k)} aria-pressed={when === k} onClick={() => setWhen(k)} data-testid={`when-${k}`}>{l}</button>)}</div>
              {when === 'pinned' && <label className="mt-2 flex items-center justify-between text-[13px] text-zinc-700 px-1">Also do it now<Switch checked={now} onCheckedChange={setNow} /></label>}
              {(when === 'daily' || when === 'weekly') && (
                <div className="mt-2 flex gap-2">
                  {when === 'weekly' && <select className={`${field} w-auto`} value={weekday} onChange={(e) => setWeekday(Number(e.target.value))} aria-label="Day">{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>}
                  <input type="time" className={`${field} w-32`} value={time} onChange={(e) => setTime(e.target.value)} required aria-label="Time" />
                </div>
              )}</div>
            <div className="flex justify-end"><button type="submit" className={primary} disabled={busy === 'send' || (starts && !!why) || prompt.trim().length < 2} data-testid="work-send">
              {busy === 'send' ? <Loader2 className="w-4 h-4 animate-spin" /> : starts ? <Send className="w-4 h-4" /> : <PushPin className="w-4 h-4" />}{starts ? 'Start' : 'Pin'}</button></div>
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

/* Always there in the office: pick who, type what, send. Pinning and planning open the window above with what you typed. */
export function PromptBar({ refresh, onMore, onAgents, onStarted }) {
  const [ai, load] = useAi(true);
  const [who, setWho] = useState('agent');
  const [text, setText] = useState('');
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { load(); }, [refresh, load]);      // an agent or an AI may have been added
  if (!ai) return null;
  const agent = ai.agents.find((a) => a.id === who) || ai.agents[0];
  const why = needs(ai, agent);
  const send = async (e) => {
    e.preventDefault();
    if (why) { if (ai.manager || agent.ai === 'copilot') onAgents('connect'); else toast.error(`${why} The Manager can do that.`); return; }
    setBusy(true);
    try { const { data } = await api.post('/ai/work', { agent_id: agent.id, prompt: text, when: 'once' }); setText(''); onStarted(data.run_id); }
    catch (err) { toast.error(errText(err)); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={send} className="relative pointer-events-auto w-full max-w-[680px] h-[54px] p-1.5 rounded-full bg-white clara-soft shadow-[0_18px_50px_rgba(16,24,40,0.2)] flex items-center gap-1" data-testid="prompt-bar">
      <button type="button" className="h-full pl-2 pr-3 rounded-full bg-zinc-100 hover:bg-zinc-200 text-[13px] font-medium text-zinc-800 inline-flex items-center gap-2 max-w-[40%]" onClick={() => setPick(!pick)} aria-haspopup="menu" aria-expanded={pick} title="Who does it?" data-testid="prompt-who">
        <AiIcon ai={agent.ai} className="w-3.5 h-3.5" /><span className="truncate">{agent.name}</span><ChevronDown className="w-3.5 h-3.5 shrink-0 text-zinc-400" /></button>
      <input className="flex-1 min-w-0 h-full px-3 bg-transparent outline-none text-[14px] text-zinc-900 placeholder:text-zinc-400" value={text} onChange={(e) => setText(e.target.value)} maxLength={5000} placeholder={`What should ${agent.name} do?`} aria-label={`What should ${agent.name} do?`} data-testid="prompt-text" />
      <button type="button" className="w-10 h-10 shrink-0 rounded-full inline-flex items-center justify-center text-zinc-500 hover:bg-zinc-100" onClick={() => { onMore({ agent: agent.id, prompt: text.trim() }); setText(''); }} title="Pin or plan it" aria-label="Pin or plan it" data-testid="prompt-pin"><PushPin className="w-[18px] h-[18px]" /></button>
      <button type="submit" className="w-10 h-10 shrink-0 rounded-full inline-flex items-center justify-center bg-[#7380b6] hover:bg-[#5f6ca3] text-white disabled:opacity-40" disabled={busy || text.trim().length < 2} title="Send" aria-label="Send" data-testid="prompt-send">{busy ? <Loader2 className="w-[18px] h-[18px] animate-spin" /> : <Send className="w-[18px] h-[18px]" />}</button>
      {pick && (<>
        <div className="fixed inset-0" onClick={() => setPick(false)} />
        <div className="absolute left-0 bottom-[62px] w-[270px] max-h-[50vh] overflow-y-auto rounded-[22px] bg-white clara-soft shadow-[0_24px_60px_rgba(15,23,42,0.22)] p-2" role="menu" data-testid="prompt-agents">
          {ai.agents.map((a) => <button key={a.id} type="button" role="menuitem" className="w-full min-h-[44px] px-2.5 rounded-xl flex items-center gap-3 text-left hover:bg-zinc-100" onClick={() => { setWho(a.id); setPick(false); }} data-testid={`prompt-pick-${a.id}`}><AiIcon ai={a.ai} className="w-3.5 h-3.5" />
            <span className="flex-1 min-w-0"><span className="block text-[13px] text-zinc-900 truncate">{a.name}</span>{needs(ai, a) && <span className="block text-[11px] text-amber-700 truncate">{needs(ai, a)}</span>}</span>{a.id === agent.id && <Check className="w-4 h-4 text-[#7380b6]" />}</button>)}
          <button type="button" role="menuitem" className="w-full h-11 px-2.5 rounded-xl flex items-center gap-3 text-[13px] text-zinc-700 hover:bg-zinc-100" onClick={() => { setPick(false); onAgents('new'); }}><span className="w-6 h-6 inline-flex items-center justify-center"><Plus className="w-4 h-4" /></span>New agent</button>
        </div></>)}
    </form>
  );
}

function Connect({ x, manager, reload }) {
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

export function AgentsDialog({ open, start, onClose, onWork }) {
  const confirm = useConfirm();
  const [ai, load] = useAi(open);
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const fresh = (x) => ({ name: '', ai: x.id, model: x.models[0].id, instructions: '', connector_ids: [] });
  useEffect(() => { if (!open) setEdit(null); }, [open]);
  useEffect(() => { if (open && start === 'new' && ai) setEdit((e) => e || fresh(ai.ais.find((x) => x.connected) || ai.ais[0])); }, [open, start, ai]);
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
              {ai.ais.filter((i) => !edit.chief || !i.personal).map((i) => <button key={i.id} type="button" className={chip(i.id === edit.ai)} aria-pressed={i.id === edit.ai} onClick={() => setEdit({ ...edit, ai: i.id, model: i.models[0].id })} data-testid={`pick-${i.id}`}><AiIcon ai={i.id} className="w-3.5 h-3.5" />{i.name}</button>)}</div>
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
            {!ai.on && <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 flex items-center gap-3 text-[13px] text-amber-900"><span className="flex-1">The agents are switched off.{ai.manager ? '' : ' The Manager can switch them on.'}</span>
              {ai.manager && <button type="button" className={softBtn} onClick={async () => { try { await api.put('/agent/settings', { enabled: true }); load(); } catch (e) { toast.error(errText(e)); } }}>Switch on</button>}</div>}
            <ul className="space-y-2">{ai.agents.map((a) => (
              <li key={a.id} className="rounded-2xl bg-zinc-50 vdc-soft-panel px-3.5 py-2.5 flex items-center gap-3">
                <AiIcon ai={a.ai} /><span className="flex-1 min-w-0"><span className="block text-[14px] font-medium text-zinc-900 truncate">{a.name}{a.chief && <Pill className="ml-2">Noxdock agent</Pill>}</span>
                  <span className="block text-[12px] text-zinc-500 truncate">{needs(ai, a) || ai.ais.find((i) => i.id === a.ai)?.models.find((m) => m.id === a.model)?.name || a.model}</span></span>
                <button type="button" className={softBtn} onClick={() => onWork(a.id)}>Give work</button>
                {a.can_change && <button type="button" className="w-9 h-9 rounded-full inline-flex items-center justify-center text-zinc-400 hover:text-zinc-800" onClick={() => setEdit(a)} title="Change" aria-label={`Change ${a.name}`}><Pencil className="w-4 h-4" /></button>}
              </li>))}</ul>
            <button type="button" className={softBtn} onClick={() => setEdit(fresh(ai.ais.find((i) => i.connected) || ai.ais[0]))} data-testid="agent-new"><Plus className="w-4 h-4" />New agent</button>
            <div><span className={label}>Connected AIs</span><div className="space-y-2">{ai.ais.map((i) => <Connect key={i.id} x={i} manager={ai.manager} reload={load} />)}</div></div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

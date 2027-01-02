import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { card, softBtn, primary, field, Empty, Pill } from '../components/bits';
import { Switch } from '../components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { useConfirm } from '../components/ConfirmDialog';
import { api, ago, errText } from '../lib/api';
import { useLive } from '../lib/live';
import { useAuth } from '../contexts/AuthContext';
import { ListChecks, Plug, Plus, RotateCcw, Check, X, Loader2 } from '../lib/icons';
import { money } from '../components/OfficeWork';
import BrandMark from '../components/BrandMark';
import { Plan } from '../components/OfficeResults';

/* The Noxdock agent: runs (with approvals), and for admins the switch, the Claude API key and the connectors. */
export const RUN_STATUS = {
  queued: ['Queued', 'zinc'], running: ['Running', 'blue'], waiting_approval: ['Waiting for you', 'amber'],
  done: ['Done', 'green'], failed: ['Not done', 'red'], stopped: ['Stopped', 'zinc'],
};
const POLICY = [['off', 'Off'], ['ask', 'Ask'], ['auto', 'Auto']];

export function RunView({ runId, onClose }) {
  const [run, setRun] = useState(null);
  const [note, setNote] = useState('');
  const load = useCallback(() => runId && api.get(`/agent/runs/${runId}`).then(({ data }) => setRun(data)).catch(() => {}), [runId]);
  useEffect(() => { setRun(null); load(); }, [load]);
  useLive(useCallback((m) => { if (m.t === 'agent.run' && m.run_id === runId) load(); }, [runId, load]));
  const decide = async (approve) => { try { await api.post(`/agent/runs/${runId}/decide`, { approve, note }); setNote(''); load(); } catch (e) { toast.error(errText(e)); } };
  const pending = run?.pending?.metas?.[0];
  return (
    <Dialog open={!!runId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-2xl rounded-[28px] p-6 max-h-[88vh] flex flex-col">
        <DialogHeader><DialogTitle className="font-display text-xl flex items-center gap-2"><BrandMark brand={run?.ai || 'claude'} className="w-5 h-5" />{run?.task_title || 'Run'}</DialogTitle>
          <DialogDescription className="text-zinc-500">{run ? <>Started by {run.by} · {ago(run.created_at)} · {run.steps} steps · {run.ai === 'copilot' ? 'in the Copilot licence' : run.usd === null || run.usd === undefined ? 'cost not known' : `about ${money(run.usd)}`}</> : '…'}</DialogDescription></DialogHeader>
        {run && (
          <div className="flex-1 min-h-0 overflow-y-auto space-y-2 mt-2 pr-1" data-testid="run-log">
            {run.prompt && <div className="rounded-2xl px-3.5 py-2.5 text-[13px] bg-[#7380b6]/[0.08] border border-[#7380b6]/20" data-testid="run-prompt"><p className="text-[11px] text-zinc-400 mb-0.5">{run.by} asked</p><p className="whitespace-pre-wrap break-words text-zinc-900">{run.prompt}</p></div>}
            {run.log.map((e, i) => (
              <div key={i} className={`rounded-2xl px-3.5 py-2.5 text-[13px] ${e.kind === 'text' ? 'bg-zinc-50' : e.kind === 'tool_call' ? 'bg-[#7380b6]/[0.08] border border-[#7380b6]/20' : e.kind === 'tool_result' ? (e.is_error ? 'bg-red-50' : 'bg-emerald-50/60') : e.kind === 'denied' ? 'bg-red-50' : e.kind === 'approved' ? 'bg-emerald-50' : 'bg-zinc-50 text-zinc-500'}`}>
                <p className="text-[11px] text-zinc-400 mb-0.5">{ago(e.at)} · {e.kind.replace('_', ' ')}{e.tool ? ` · ${e.tool}` : ''}{e.policy ? ` · ${e.policy}` : ''}{e.by ? ` · ${e.by}` : ''}</p>
                {e.text && <p className="whitespace-pre-wrap break-words">{e.text}</p>}
                {e.input && <pre className="text-[11.5px] font-mono whitespace-pre-wrap break-all text-zinc-600">{e.input}</pre>}
              </div>
            ))}
          </div>
        )}
        {run?.prompt && (run.mine ? (
          <label className="mt-3 flex items-center justify-between gap-3 text-[13px] text-zinc-700 px-1"><span>Private<span className="block text-[12px] text-zinc-500">{run.hidden ? 'Only you see this prompt and the answer.' : run.private ? 'Colleagues see your prompt. Only you see what Copilot answers.' : 'Colleagues see this prompt and the answer.'}</span></span>
            <Switch checked={!!run.hidden} onCheckedChange={(v) => api.put(`/ai/work/${run.task_id}/private`, { private: v }).then(load).catch((e) => toast.error(errText(e)))} data-testid="run-private" /></label>
        ) : null)}
        {run?.status === 'waiting_approval' && pending?.about && <div className="mt-3" data-testid="run-approval"><Plan about={pending.about} onDecide={decide} /></div>}
        {run?.status === 'waiting_approval' && pending && !pending.about && (
          <div className="mt-3 rounded-2xl bg-amber-50 border border-amber-200 p-3.5" data-testid="run-approval">
            <p className="text-[13px] text-amber-900 font-medium">The agent wants to run {pending.connector} · {pending.tool}</p>
            <pre className="mt-1 text-[11.5px] font-mono whitespace-pre-wrap break-all text-amber-900/80">{JSON.stringify(run.pending.calls?.[0]?.input || {}, null, 1)}</pre>
            <input className={`${field} mt-2 bg-white`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the agent (optional)" />
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" className={softBtn} onClick={() => decide(false)} data-testid="run-deny"><X className="w-4 h-4" />Refuse</button>
              <button type="button" className={primary} onClick={() => decide(true)} data-testid="run-approve"><Check className="w-4 h-4" />Allow once</button>
            </div>
          </div>
        )}
        {run && ['queued', 'running', 'waiting_approval'].includes(run.status) && (
          <div className="mt-3 flex justify-end"><button type="button" className="text-[12.5px] text-red-600 hover:underline" onClick={() => api.post(`/agent/runs/${runId}/stop`).then(load)}>Stop this run</button></div>
        )}
        {run?.summary && run.status !== 'waiting_approval' && <p className="mt-3 text-[12.5px] text-zinc-600"><Pill tone={RUN_STATUS[run.status]?.[1]}>{RUN_STATUS[run.status]?.[0]}</Pill> {run.summary}</p>}
      </DialogContent>
    </Dialog>
  );
}

export function SettingsCard() {
  const confirm = useConfirm();
  const [s, setS] = useState(null);
  const [key, setKey] = useState('');
  useEffect(() => { api.get('/agent/settings').then(({ data }) => setS(data)).catch(() => {}); }, []);
  const save = async (patch, ok = 'Saved') => { try { const { data } = await api.put('/agent/settings', patch); setS(data); toast.success(ok); } catch (e) { toast.error(errText(e)); } };
  if (!s) return null;
  return (
    <div className={card} data-testid="agent-settings">
      <div className="flex items-center gap-3">
        <span className={`w-11 h-11 rounded-2xl flex items-center justify-center ${s.enabled ? 'bg-emerald-500/[0.12]' : 'bg-zinc-100 grayscale opacity-60'}`}><BrandMark brand="claude" className="w-6 h-6" /></span>
        <div className="flex-1"><p className="text-[15px] font-semibold text-zinc-900">Agent {s.enabled ? 'on' : 'off'}</p>
          <p className="text-[12.5px] text-zinc-500">Off stops every run at once. Only tools you allow per connector; “Ask” waits for a person.</p></div>
        <Switch checked={s.enabled} data-testid="agent-switch" onCheckedChange={async (v) => {
          if (v && !(await confirm({ title: 'Switch the agent on?', description: 'Tasks given to the agent will run on Koodh platforms with the tools set to Ask or Auto below.', confirmLabel: 'Switch on' }))) return;
          save({ enabled: v }, v ? 'Agent on' : 'Agent off — everything stopped');
        }} />
      </div>
      <div className="mt-4 grid sm:grid-cols-3 gap-3">
        <label className="block"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">Model</span>
          <input className={field} defaultValue={s.model} onBlur={(e) => e.target.value !== s.model && save({ model: e.target.value })} /></label>
        <label className="block"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">Max steps per run</span>
          <input type="number" min={1} max={100} className={field} defaultValue={s.max_steps} onBlur={(e) => save({ max_steps: Number(e.target.value) })} /></label>
        <label className="block"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">Max minutes per run</span>
          <input type="number" min={1} max={120} className={field} defaultValue={s.max_minutes} onBlur={(e) => save({ max_minutes: Number(e.target.value) })} /></label>
      </div>
      <div className="mt-3 flex gap-2 items-end">
        <label className="block flex-1"><span className="flex items-center gap-1.5 text-[12px] font-medium text-zinc-500 mb-1 px-1"><BrandMark brand="claude" className="w-3.5 h-3.5" />Claude API key {s.has_api_key ? '· saved (never shown again)' : ''}</span>
          <input className={field} type="password" autoComplete="new-password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={s.has_api_key ? '••••••••  type a new one to replace it' : 'sk-ant-…'} /></label>
        <button type="button" className={softBtn} disabled={!key} onClick={async () => { await save({ api_key: key }, 'Key saved'); setKey(''); }}>Save key</button>
      </div>
    </div>
  );
}

export function ConnectorsCard() {
  const [rows, setRows] = useState(null);
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => api.get('/connectors').then(({ data }) => setRows(data.connectors)).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const save = async (e) => {
    e.preventDefault(); setBusy('save');
    try { if (edit.id) await api.put(`/connectors/${edit.id}`, edit); else await api.post('/connectors', edit); toast.success('Saved'); setEdit(null); load(); }
    catch (err) { toast.error(errText(err)); } finally { setBusy(''); }
  };
  const policy = async (c, t, p) => { try { await api.put(`/connectors/${c.id}/tools/${encodeURIComponent(t.name)}`, { policy: p }); load(); } catch (e) { toast.error(errText(e)); } };
  return (
    <div className={card} data-testid="connectors">
      <div className="flex items-center gap-2 mb-1"><Plug className="w-4 h-4 text-zinc-500" /><p className="text-[15px] font-semibold text-zinc-900 flex-1">Connectors (MCP)</p>
        <button type="button" className={softBtn} onClick={() => setEdit({ name: '', url: '', token: '', enabled: true })} data-testid="connector-add"><Plus className="w-4 h-4" />Connector</button></div>
      <p className="text-[12.5px] text-zinc-500 mb-3">Noxdock talks to them itself — every call goes through here. Off: the agent never sees the tool · Ask: a person approves each call · Auto: runs on its own.</p>
      {!rows ? <div className="h-24 rounded-2xl clara-skel" /> : rows.length === 0 ? <Empty icon={Plug} title="No connectors yet — e.g. Clara (…/api/mcp) or VDC." /> : rows.map((c) => (
        <div key={c.id} className="rounded-2xl bg-zinc-50 vdc-soft-panel p-3.5 mb-3">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-[14px] font-semibold text-zinc-900">{c.name}</p>
            <span className="text-[12px] text-zinc-400 truncate">{c.program ? 'with the account of who the agent works for' : c.url}</span>
            {!c.enabled && <Pill>off</Pill>}{c.error && <Pill tone="red">{c.error}</Pill>}
            <span className="flex-1" />
            <span className="text-[11.5px] text-zinc-400">{c.tools?.length || 0} tools · {c.refreshed_at ? `checked ${ago(c.refreshed_at)}` : 'not checked'}</span>
            <button type="button" className={softBtn} disabled={busy === c.id} onClick={async () => { setBusy(c.id); await api.post(`/connectors/${c.id}/refresh`).catch(() => {}); setBusy(''); load(); }}>
              {busy === c.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}Tools</button>
            <button type="button" className={softBtn} onClick={() => setEdit({ ...c, token: '' })}>Edit</button>
          </div>
          {(c.tools || []).length > 0 && (
            <ul className="mt-2 divide-y divide-zinc-200/70">
              {c.tools.map((t) => (
                <li key={t.name} className="py-2 flex items-center gap-3">
                  <div className="flex-1 min-w-0"><p className="text-[12.5px] font-mono text-zinc-800">{t.name}{t.new && <Pill tone="amber" className="ml-2">new</Pill>}</p>
                    <p className="text-[11.5px] text-zinc-500 truncate">{t.description}</p></div>
                  <div className="inline-flex p-0.5 rounded-full bg-white border border-zinc-200">
                    {POLICY.map(([k, l]) => (
                      <button key={k} type="button" onClick={() => policy(c, t, k)} data-testid={`policy-${t.name}-${k}`}
                        className={`h-7 px-3 rounded-full text-[11.5px] font-medium ${t.policy === k ? (k === 'auto' ? 'bg-emerald-600 text-white' : k === 'ask' ? 'bg-amber-500 text-white' : 'bg-zinc-700 text-white') : 'text-zinc-500 hover:text-zinc-800'}`}>{l}</button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-md rounded-[28px] p-6">
          <DialogHeader><DialogTitle className="font-display text-xl">{edit?.id ? edit.name : 'New connector'}</DialogTitle>
            <DialogDescription className="text-zinc-500">An MCP server (Streamable HTTP). New tools start as Ask — reading tools as Auto.</DialogDescription></DialogHeader>
          {edit && (
            <form onSubmit={save} className="space-y-3 mt-2">
              <input className={field} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Name, e.g. Clara" required minLength={2} />
              {!edit.program && <><input className={field} value={edit.url} onChange={(e) => setEdit({ ...edit, url: e.target.value })} placeholder="https://clr.koodh.com/api/mcp" required />
              <input className={field} type="password" autoComplete="new-password" value={edit.token} onChange={(e) => setEdit({ ...edit, token: e.target.value })}
                placeholder={edit.has_token ? '•••••••• keep the current token' : 'Token (stored encrypted)'} /></>}
              <label className="flex items-center justify-between text-[13px] text-zinc-700 px-1">In use<Switch checked={edit.enabled} onCheckedChange={(v) => setEdit({ ...edit, enabled: v })} /></label>
              <div className="flex justify-end gap-2"><button type="button" className={softBtn} onClick={() => setEdit(null)}>Cancel</button>
                <button type="submit" className={primary} disabled={busy === 'save'}><Check className="w-4 h-4" />Save</button></div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* Everything the agents did and are doing. In the office (History); this was the page Agent. */
export function RunsDialog({ open, onClose, onRun }) {
  const { staff } = useAuth();
  const [runs, setRuns] = useState(null);
  const [only, setOnly] = useState('all');
  const load = useCallback(() => open && api.get('/agent/runs').then(({ data }) => setRuns(data.runs)).catch(() => {}), [open]);
  useEffect(() => { load(); }, [load]);
  useLive(useCallback((m) => { if (m.t === 'agent.run' || m.t === 'agent.approval') load(); }, [load]));
  const waits = (runs || []).filter((r) => r.status === 'waiting_approval').length;
  const shown = (runs || []).filter((r) => only === 'all' || (only === 'you' ? r.status === 'waiting_approval' : ['queued', 'running'].includes(r.status)));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-2xl rounded-[28px] p-6 max-h-[88vh] flex flex-col" data-testid="runs-dialog">
        <DialogHeader><DialogTitle className="font-display text-xl">History</DialogTitle>
          <DialogDescription className="text-zinc-500">What the agents did and are doing. Every step is visible, and changes wait for your OK.</DialogDescription></DialogHeader>
        <div className="self-start inline-flex p-1 rounded-full bg-zinc-100 mt-1">{[['all', 'Everything'], ['you', `Waiting for you${waits ? ` (${waits})` : ''}`], ['busy', 'At work']].map(([k, l]) => (
          <button key={k} type="button" aria-pressed={only === k} onClick={() => setOnly(k)} className={`h-9 px-3.5 rounded-full text-[12.5px] font-medium ${only === k ? 'bg-white clara-soft text-zinc-900' : 'text-zinc-500 hover:text-zinc-800'}`}>{l}</button>))}</div>
        <div className="flex-1 min-h-0 overflow-y-auto">
          {!runs ? <div className="h-24 rounded-2xl clara-skel" /> : shown.length === 0 ? <Empty icon={ListChecks} title={only === 'all' ? 'Nothing yet. Type below in the office what an agent should do.' : 'Nothing right now'} /> : (
            <ul className="divide-y divide-zinc-100">
              {shown.map((r) => (
                <li key={r.id}><button type="button" className="w-full text-left py-3 px-2 flex items-center gap-3 hover:bg-zinc-50 rounded-xl" onClick={() => onRun(r.id)} data-testid={`run-${r.id}`}>
                  <BrandMark brand={r.ai || 'claude'} className="w-4 h-4" />
                  <span className="flex-1 min-w-0"><span className="block text-[13.5px] text-zinc-900 truncate">{r.task_title}</span>
                    <span className="block text-[11.5px] text-zinc-400 truncate">{r.agent_id && r.agent_id !== 'agent' ? `${r.agent_name} · ` : ''}{r.by} · {r.hidden ? 'private · ' : ''}{ago(r.created_at)} · {r.steps} steps{r.usd ? ` · about ${money(r.usd)}` : ''}{r.summary ? ` · ${r.summary}` : ''}</span></span>
                  <Pill tone={RUN_STATUS[r.status]?.[1]}>{RUN_STATUS[r.status]?.[0]}</Pill></button></li>
              ))}
            </ul>
          )}
        </div>
        {staff?.manager && <p className="pt-2 text-[12.5px] text-zinc-500">The on/off switch, limits and connectors are on <Link to="/manager" className="text-[#5f6ca3] hover:underline">Manager settings</Link>.</p>}
      </DialogContent>
    </Dialog>
  );
}

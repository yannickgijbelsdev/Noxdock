import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import Answer from './Answer';
import BrandMark from './BrandMark';
import { primary, softBtn } from './bits';
import { money, onDay } from './OfficeWork';
import { Charge } from './OfficeBill';
import { api, ago, errText } from '../lib/api';
import { useLive } from '../lib/live';
import { AlertTriangle, Check, ChevronDown, Clock, Copy, Loader2, Plug, X } from '../lib/icons';

/* Above the prompt: what you gave the agents, how far they are, and what came out of it. It stays until you put it away (GET /agent/mine). */
const asks = (r) => r.status === 'failed' && r.fix === 'answer';
const busy = (r) => ['queued', 'running', 'waiting_approval'].includes(r.status);
/* An estimate: it gets slower the longer it takes, and never reaches the end before the answer is there. */
const part = (t, usual) => 0.95 * (1 - Math.exp((-1.9 * t) / usual));
const words = (r, t) => {
  if (r.seat) return 'On the way to the desk, then it starts';
  if (r.asks?.about) return 'It starts only after your OK';
  if (r.status === 'waiting_approval') return `May I use ${(r.asks?.tool || 'a tool').replace(/_/g, ' ')}${r.asks?.connector ? ` in ${r.asks.connector}` : ''}?`;
  if (r.doing) return `Working with ${r.doing.replace(/_/g, ' ')}`;
  const x = t / r.progress.usual;
  return x > 1.6 ? 'Takes longer than usual, still at work' : x > 0.75 ? 'Almost ready' : r.steps ? 'Working on it' : 'Reading your question';
};

/* What this prompt cost, and right beside it what is left. Our own sum, so always "about". */
const cents = (v) => (v > 0 && v < 0.1 ? (v < 0.001 ? '< $0.001' : `$${v.toFixed(3)}`) : money(v));
export function Price({ r, c, onUse }) {
  if (r.ai === 'copilot') return <p className="text-[12.5px] text-zinc-500" data-testid="result-price">No extra cost, it's in your Copilot licence</p>;
  const cost = r.usd === null || r.usd === undefined ? 'Cost not known' : busy(r) ? `About ${cents(r.usd)} so far` : `About ${cents(r.usd)} for this prompt`;
  return (
    <button type="button" className="min-h-[32px] text-left text-[12.5px] text-zinc-500 hover:text-zinc-800 tabular-nums" onClick={onUse} title="Show what the agents use" data-testid="result-price">{cost}{' · '}
      {c ? <><strong className={`font-semibold ${c.level ? 'text-red-600' : 'text-zinc-800'}`}>about {money(c.left)} left</strong>{c.plan_name ? ` with ${c.plan_name}` : ' of your credit'}{c.renews ? `, new credit on ${onDay(c.renews)}` : ''}</> : <span className="underline">fill in your subscription to see what is left</span>}</button>);
}

/* A flow that the agent wants to make: what it does and when, worked out by Noxdock itself from what will be saved. */
export function Plan({ about, onDecide, busy: wait }) {
  return (
    <div className="rounded-2xl bg-zinc-50 p-4 text-[14px] text-zinc-800" data-testid="flow-plan">
      <p className="font-semibold text-zinc-900 break-words">{about.title}</p>
      <p className="mt-1.5 flex items-center gap-2 font-medium"><Clock className="w-4 h-4 shrink-0 text-zinc-500" />{about.when}{about.next && <span className="font-normal text-zinc-500">first time {new Date(about.next).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>}</p>
      {about.steps.length > 0 && <ol className="mt-2.5 space-y-1.5 max-h-[30vh] overflow-y-auto">{about.steps.map((s, i) => <li key={i} className="flex gap-2.5 text-[13.5px]"><span className="w-4 shrink-0 text-right tabular-nums text-zinc-400">{i + 1}</span><span className="min-w-0 break-words">{s}</span></li>)}</ol>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={wait} onClick={() => onDecide(true)} data-testid="flow-yes"><Check className="w-4 h-4" />{about.yes}</button>
        <button type="button" className={softBtn} disabled={wait} onClick={() => onDecide(false)} data-testid="flow-no">No</button></div>
    </div>);
}

function Busy({ r, price, onOpen, reload }) {
  const [sent, setSent] = useState(false);
  const decide = async (approve) => { setSent(true); try { await api.post(`/agent/runs/${r.id}/decide`, { approve }); } catch (e) { toast.error(errText(e)); } finally { setSent(false); reload(); } };
  const [t, setT] = useState(r.progress.worked);
  const waits = r.status === 'waiting_approval';
  useEffect(() => {
    setT(r.progress.worked);
    if (waits || r.seat) return undefined;
    const from = Date.now(), i = setInterval(() => setT(r.progress.worked + (Date.now() - from) / 1000), 500);
    return () => clearInterval(i);
  }, [r, waits]);
  const at = r.seat ? 0 : Math.round(part(t, r.progress.usual) * 100);
  if (r.asks?.about) return <div className="px-3 pb-3"><Plan about={r.asks.about} onDecide={decide} busy={sent} /></div>;
  return (
    <div className="px-4 pb-4">
      <div className="h-2 rounded-full bg-zinc-200 overflow-hidden" role="progressbar" aria-label="About how far it is" aria-valuemin={0} aria-valuemax={100} aria-valuenow={at} data-testid="result-progress">
        <div className={`h-full rounded-full transition-[width] duration-500 ease-linear ${waits ? 'bg-amber-500' : 'bg-[#7380b6]'}`} style={{ width: `${Math.max(3, at)}%` }} /></div>
      <div className="mt-2.5 flex items-center gap-3 text-[13px] text-zinc-600 min-h-[36px]"><span className="flex-1 min-w-0">{words(r, t)}</span>
        {waits ? <button type="button" className={primary} onClick={() => onOpen(r.id)} data-testid="result-review">Look and decide</button>
          : <button type="button" className={softBtn} onClick={() => api.post(`/agent/runs/${r.id}/stop`).then(reload).catch((e) => toast.error(errText(e)))} data-testid="result-stop">Stop</button>}</div>
      {r.steps > 0 && price}
    </div>
  );
}

/* The conversation: what was said before, your question, and then the answer. Opens at your last question. */
function Talk({ r }) {
  const box = useRef(null), last = useRef(null);
  const talk = r.talk || [];
  useEffect(() => { if (talk.length && box.current) box.current.scrollTop = last.current.offsetTop - box.current.offsetTop; }, [r.id, r.status, talk.length]);
  const Q = ({ children, ...p }) => <p className="w-fit max-w-[85%] ml-auto my-2.5 px-3.5 py-2 rounded-2xl bg-[#7380b6]/10 text-zinc-900 whitespace-pre-wrap break-words" {...p}>{children}</p>;
  return (
    <div ref={box} className="px-4 pb-3 overflow-y-auto max-h-[min(38vh,400px)] text-[14px] leading-relaxed text-zinc-800" tabIndex={0} data-testid="result-text">
      {talk.map((x, i) => <div key={i} data-testid="result-before"><Q>{x.q}</Q><Answer text={x.a} /></div>)}
      <div ref={last}>{(talk.length > 0 || (r.prompt || '').length > 60) && <Q>{r.prompt}</Q>}</div>
      {!busy(r) && <>
        {r.why && <p className={`mb-2.5 flex gap-2 font-medium ${r.fix === 'answer' ? 'text-amber-700' : 'text-red-600'}`} data-testid="result-why"><AlertTriangle className="w-[18px] h-[18px] mt-[2px] shrink-0" />{r.why}</p>}
        <div className={r.status === 'failed' && !r.why ? 'text-red-600' : ''}><Answer text={r.summary} /></div></>}
    </div>);
}

export default function Results({ refresh, manager, onOpen, onConnect, onUse, onTalk, onBill, mayBill }) {
  const [runs, setRuns] = useState([]);
  const [credit, setCredit] = useState({});
  const [open, setOpen] = useState(null);       // null: the newest one
  const [trying, setTrying] = useState(false);
  const load = useCallback(() => api.get('/agent/mine').then(({ data }) => { setRuns(data.runs); setCredit(data.credit || {}); }).catch(() => {}), []);
  useEffect(() => { setOpen(null); load(); }, [refresh, load]);
  useLive(useCallback((m) => { if (['agent.run', 'agent.approval', 'agent.finished'].includes(m.t)) load(); }, [load]));
  const some = runs.some(busy);
  useEffect(() => { const i = setInterval(() => !document.hidden && load(), some ? 4000 : 30000); return () => clearInterval(i); }, [some, load]);      // also when the live line is away
  const now = open === '' ? null : runs.find((r) => r.id === open) || runs[0];
  const talk = now && !busy(now) ? now : null;       // the one you answer when you type below
  useEffect(() => { onTalk(talk && { id: talk.id, title: talk.task_title, agent: talk.agent_id || 'agent', hidden: talk.hidden }); }, [talk?.id, talk?.hidden, onTalk]);      // eslint-disable-line react-hooks/exhaustive-deps
  if (!runs.length) return null;
  const away = (r) => { setRuns((l) => l.filter((x) => x.id !== r.id)); return api.post(`/agent/runs/${r.id}/seen`).catch(() => {}); };
  const again = async (r) => { setTrying(true); try { await api.post(`/tasks/${r.task_id}/run`); await away(r); setOpen(null); await load(); } catch (e) { toast.error(errText(e)); } finally { setTrying(false); } };
  const copy = (r) => navigator.clipboard.writeText(r.summary || '').then(() => toast.success('Copied')).catch(() => toast.error('Copying isn’t allowed here'));
  return (
    <div className="pointer-events-auto w-full max-w-[720px] lg:max-w-[clamp(440px,calc(100vw-800px),720px)] rounded-[24px] bg-white clara-soft shadow-[0_18px_50px_rgba(16,24,40,0.2)] overflow-hidden divide-y divide-zinc-100" aria-live="polite" data-testid="office-results">
      {runs.slice(0, 3).map((r) => {
        const on = r === now, bad = ['failed', 'stopped'].includes(r.status);
        return (
          <section key={r.id} data-testid={`result-${r.status}`}>
            <div className="flex items-center pr-1.5">
              <button type="button" className="flex-1 min-w-0 min-h-[52px] pl-4 pr-2 flex items-center gap-3 text-left" onClick={() => setOpen(on ? '' : r.id)} aria-expanded={on}>
                <span className="w-6 h-6 rounded-full bg-white ring-1 ring-zinc-200 inline-flex items-center justify-center shrink-0"><BrandMark brand={r.ai} className="w-3.5 h-3.5" /></span>
                <span className="flex-1 min-w-0 text-[13.5px] font-medium text-zinc-900 truncate">{r.task_title}</span>
                <span className={`shrink-0 inline-flex items-center gap-1.5 text-[12.5px] ${asks(r) ? 'text-amber-700' : r.status === 'failed' ? 'text-red-600' : r.status === 'waiting_approval' ? 'text-amber-700' : 'text-zinc-500'}`}>
                  {r.status === 'done' ? <Check className="w-4 h-4 text-emerald-600" /> : r.status === 'failed' ? <AlertTriangle className="w-4 h-4" /> : !bad && r.status !== 'waiting_approval' ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  {asks(r) ? 'Needs your answer' : { done: 'Ready', failed: 'Not done', stopped: 'Stopped', waiting_approval: 'Waits for your OK' }[r.status] || (r.seat ? 'To the desk' : 'At work')}{!busy(r) && <span className="hidden sm:inline text-zinc-400">{ago(r.ended_at)}</span>}</span>
                <ChevronDown className={`w-4 h-4 shrink-0 text-zinc-400 transition-transform ${on ? '' : '-rotate-90'}`} />
              </button>
              {!busy(r) && <button type="button" className="w-10 h-10 shrink-0 rounded-full inline-flex items-center justify-center text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" onClick={() => away(r)} title="Put away (it stays in History)" aria-label="Put away" data-testid="result-away"><X className="w-4 h-4" /></button>}
            </div>
            {on && busy(r) && r.talk?.length > 0 && <Talk r={r} />}
            {on && busy(r) && <Busy r={r} price={<Price r={r} c={credit[r.ai]} onUse={onUse} />} onOpen={onOpen} reload={load} />}
            {on && !busy(r) && (<>
              <Talk r={r} />
              <div className="px-4 pb-2"><Price r={r} c={credit[r.ai]} onUse={onUse} /></div>
              <div className="px-3 pb-3 flex flex-wrap items-center gap-2">
                {bad && r.fix === 'key' && <button type="button" className={primary} onClick={onConnect}>Open the agents</button>}
                {bad && r.fix === 'credit' && <button type="button" className={primary} onClick={onUse}>Show the credit</button>}
                {bad && r.fix === 'link' && manager && <button type="button" className={primary} onClick={onConnect} data-testid="result-link"><Plug className="w-4 h-4" />Link it under Agents</button>}
                {bad && !asks(r) && <button type="button" className={r.fix ? softBtn : primary} disabled={trying} onClick={() => again(r)} data-testid="result-again">{trying && <Loader2 className="w-4 h-4 animate-spin" />}Try again</button>}
                {!bad && <button type="button" className={softBtn} onClick={() => copy(r)} data-testid="result-copy"><Copy className="w-4 h-4" />Copy</button>}
                <button type="button" className={softBtn} onClick={() => onOpen(r.id)} data-testid="result-steps">What it did</button>
                {mayBill && <Charge r={r} onBill={onBill} />}
              </div></>)}
          </section>);
      })}
    </div>
  );
}

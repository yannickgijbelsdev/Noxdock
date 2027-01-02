import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, API } from '../lib/api';
import { useLive } from '../lib/live';
import { sunTimes, useTheme } from '../lib/theme';
import { useAuth } from '../contexts/AuthContext';
import { ArrowsIn, ArrowsOut, Buildings, Check, Coffee, Couch, Desk, Door, ExternalLink, Flask, History, ListChecks, MapPin, Office, Presentation, Pulse, Robot, SecurityCamera, Settings, Users, Volume2, VolumeX, Walk } from '../lib/icons';
import { softBtn } from '../components/bits';
import { RunsDialog, RunView } from './AgentPage';
import { RunsPanel } from './FlowsPage';
import { AgentsDialog, PromptBar, WorkDialog } from '../components/OfficeWork';
import { toast } from 'sonner';
import { errText } from '../lib/api';

/* The 3D office. The page inside the frame is other people's code (backend/office.py): it has no origin, so it can't reach Noxdock.
   It gets the picture from here, and can only ask to open a run or a flow. Approving happens in Noxdock's own windows. */
const KEEP = 'noxdock:office';
const EVERY = 3000;
const choices = () => { try { return JSON.parse(localStorage.getItem(KEEP)) || {}; } catch { return {}; } };
const sunNow = () => { const s = sunTimes(); return s.polar ? { polar: s.polar } : { rise: +s.sunrise, set: +s.sunset }; };   // the office is as light as it is outside
/* The office fills the window. Its own panels stay clear of what Noxdock keeps on top: the menu, the queue bar and the profile button. */
const PROMPT = 62;        // the prompt, above the bar
const room = () => {
  if (document.fullscreenElement) return { left: 0, top: 0, mid: 0, right: 0, bottom: PROMPT };
  const bar = document.querySelector('[data-testid="support-queue-bar"]')?.getBoundingClientRect();
  const wide = window.innerWidth >= 1024;              // the menu at the left; below that there's a menu button at the top
  return { left: wide ? 88 : 0, top: !wide ? 64 : bar && bar.width > 500 ? 60 : 0, mid: bar || !wide ? 60 : 0, right: 72, bottom: PROMPT + 9 };
};
/* The bar: what you want to do first, then where you want to look. */
const PLACES = [
  ['At work', [['overview', 'Whole office', Office], ['desks', 'Desks', Desk], ['board', 'Board', ListChecks], ['meeting', 'Meeting room', Presentation], ['lab', 'Lab', Flask], ['robots', 'Robots', Robot]]],
  ['Taking a break', [['kitchen', 'Kitchen', Coffee], ['lounge', 'Lounge', Couch], ['ground', 'Coffee bar', Coffee]]],
  ['The building', [['lobby', 'Entrance', Door], ['outside', 'Outside', Buildings], ['cctv', 'Cameras', SecurityCamera]]],
];
const item = 'w-full h-10 px-3 rounded-xl flex items-center gap-3 text-[13px] text-left text-zinc-700 hover:bg-zinc-100';
const tool = (on) => `h-11 min-w-[44px] px-3 rounded-full inline-flex items-center justify-center gap-2 text-[13px] font-medium ${on ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'}`;
const isId = (x) => typeof x === 'string' && /^[\w-]{1,40}$/.test(x);

function Tool({ icon: Icon, label, on, onClick, wide, iconOnly }) {
  return <button type="button" className={`${tool(on)}${wide ? ' hidden sm:inline-flex' : ''}`} onClick={onClick} title={label} aria-label={label} aria-pressed={!!on} data-testid={`bar-${label.toLowerCase().replace(/\s+/g, '-')}`}>
    <Icon className="w-[19px] h-[19px]" />{!iconOnly && <span className="hidden lg:inline whitespace-nowrap">{label}</span>}</button>;
}

export default function OfficePage() {
  const { staff } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [theme] = useTheme();
  const frame = useRef(null);
  const box = useRef(null);
  const ready = useRef(false);
  const themeNow = useRef(theme);
  const [open, setOpen] = useState(null);           // { kind: 'agent' | 'flow', id }
  const [edges, setEdges] = useState(room);
  const [now, setNow] = useState({ view: '', walk: false, sound: false, ready: false });     // what the office shows
  const [menu, setMenu] = useState('');               // '', 'go', 'look'
  const [work, setWork] = useState(null);             // { agent, prompt }
  const [team, setTeam] = useState(null);             // 'list' | 'new' | 'connect'
  const [history, setHistory] = useState(false);
  const mayWork = !staff?.pages || staff.pages.includes('agent');
  const isAdmin = ['owner', 'admin'].includes(staff?.role) || staff?.manager;
  const src = useMemo(() => `${API}/api/office/app/index.html#${encodeURIComponent(JSON.stringify({ theme: themeNow.current, choices: choices(), edges: room(), sun: sunNow()}))}`, []);

  const tell = useCallback((m) => frame.current?.contentWindow?.postMessage({ noxdock: 'office', ...m }, '*'), []);   // no origin of its own: '*' is the only address it has
  const look = useCallback(async () => {
    if (!ready.current || document.hidden) return;
    try { const { data } = await api.get('/office'); tell({ t: 'picture', picture: data, sun: sunNow() }); } catch { tell({ t: 'lost' }); }
  }, [tell]);
  useEffect(() => { const t = setInterval(look, EVERY); document.addEventListener('visibilitychange', look); return () => { clearInterval(t); document.removeEventListener('visibilitychange', look); }; }, [look]);
  useLive(useCallback((m) => { if (['agent.run', 'agent.approval', 'flow.run', 'flow.approval'].includes(m.t)) look(); }, [look]));
  useEffect(() => { themeNow.current = theme; tell({ t: 'theme', theme }); }, [theme, tell]);

  useEffect(() => {
    const hear = (e) => {
      if (!frame.current || e.source !== frame.current.contentWindow || e.data?.noxdock !== 'office') return;
      const m = e.data;
      if (m.t === 'ready') { ready.current = true; tell({ t: 'edges', edges: room() }); look(); }
      if (m.t === 'work' && mayWork && isId(m.agent)) setWork({ agent: m.agent });
      if (m.t === 'state' && m.state && typeof m.state === 'object') setNow({ view: String(m.state.view || ''), walk: !!m.state.walk, sound: !!m.state.sound, ready: !!m.state.ready });
      if (m.t === 'open' && ['agent', 'flow'].includes(m.what?.kind) && isId(m.what.id)) setOpen({ kind: m.what.kind, id: m.what.id });
      if (m.t === 'keep' && m.choices && typeof m.choices === 'object') {
        const text = JSON.stringify(m.choices);
        if (text.length < 30000) try { localStorage.setItem(KEEP, text); } catch { /* private window */ }
      }
    };
    window.addEventListener('message', hear);
    return () => window.removeEventListener('message', hear);
  }, [look, tell, mayWork]);

  useEffect(() => {
    const f = () => setEdges((was) => { const now = room(); return JSON.stringify(now) === JSON.stringify(was) ? was : now; });
    const t = setInterval(f, 500);                     // the queue bar comes, goes and folds by itself
    window.addEventListener('resize', f); document.addEventListener('fullscreenchange', f);
    return () => { clearInterval(t); window.removeEventListener('resize', f); document.removeEventListener('fullscreenchange', f); };
  }, []);
  useEffect(() => { tell({ t: 'edges', edges }); }, [edges, tell]);
  const toggle = () => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen?.())?.catch?.(() => {});
  const act = (what, v) => { setMenu(''); tell({ t: 'do', what, v }); };
  // from a notice, or an old link to the page Agent
  useEffect(() => {
    const run = params.get('run'), runs = params.get('runs');
    if (!run && !runs) return;
    if (mayWork && isId(run)) setOpen({ kind: 'agent', id: run }); else if (mayWork && runs) setHistory(true);
    setParams({}, { replace: true });
  }, [params, setParams, mayWork]);
  // back from Microsoft, after signing in for Copilot: hand in the code, once
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (!q.get('state') || !(q.get('code') || q.get('error'))) return;
    window.history.replaceState(null, '', '/office');
    if (q.get('error')) { toast.error(`Microsoft: ${(q.get('error_description') || q.get('error')).split('\n')[0].slice(0, 200)}`); return; }
    api.post('/ai/copilot/finish', { code: q.get('code'), state: q.get('state') }).then(() => { toast.success('Copilot is connected to your account'); setTeam('list'); }).catch((e) => toast.error(errText(e)));
  }, []);
  useEffect(() => { if ((open?.kind === 'agent' || work || team || history) && document.fullscreenElement) document.exitFullscreen(); }, [open, work, team, history]);   // its window can't show over a full screen

  const full = !!document.fullscreenElement;
  return (
    <div data-testid="office-page">
      <div ref={box} className="fixed inset-0 bg-[#121619]">
        <iframe ref={frame} title="Office" src={src} sandbox="allow-scripts allow-pointer-lock allow-downloads" allow="autoplay; fullscreen 'none'; camera 'none'; microphone 'none'; geolocation 'none'"
          className="absolute inset-0 w-full h-full border-0" data-testid="office-frame" />
        {open?.kind === 'flow' && (
          <div className="absolute right-0 w-[404px] max-w-full" style={{ top: edges.top, bottom: 136 }}>
            <RunsPanel key={open.id} flowId={open.id} isAdmin={isAdmin} onClose={() => setOpen(null)} />
            <button type="button" className={`${softBtn} absolute right-3 top-full`} onClick={() => navigate(`/flows/${open.id}`)}><ExternalLink className="w-4 h-4" />Open this flow</button>
          </div>
        )}
        {menu && <div className="absolute inset-0" onClick={() => setMenu('')} />}
        {now.ready && (
          <div className="absolute flex flex-col items-center gap-2 pointer-events-none" style={{ left: edges.left + 12, right: edges.right + 12, bottom: edges.bottom - PROMPT + 14 }}>
            {mayWork && <PromptBar refresh={`${!!work}${!!team}`} onMore={(w) => setWork(w)} onAgents={setTeam} onStarted={(id) => { look(); if (id) toast.success('At work', { action: { label: 'Follow', onClick: () => setOpen({ kind: 'agent', id }) } }); }} />}
            <nav className="relative pointer-events-auto h-[58px] px-1.5 rounded-full bg-white clara-soft shadow-[0_18px_50px_rgba(16,24,40,0.2)] flex items-center gap-1" aria-label="Office" data-testid="office-bar">
              {mayWork && <Tool icon={Users} label="Agents" onClick={() => setTeam('list')} />}
              {mayWork && <Tool icon={History} label="History" onClick={() => setHistory(true)} />}
              <Tool icon={MapPin} label="Go to" on={menu === 'go'} onClick={() => setMenu(menu === 'go' ? '' : 'go')} />
              <Tool icon={Walk} label={now.walk ? 'Stop walking' : 'Walk'} on={now.walk} onClick={() => act('walk')} wide />
              <Tool icon={Settings} label="View" on={menu === 'look'} onClick={() => setMenu(menu === 'look' ? '' : 'look')} />
              {document.fullscreenEnabled && <Tool icon={full ? ArrowsIn : ArrowsOut} label={full ? 'Leave full screen' : 'Full screen'} onClick={toggle} wide iconOnly />}
              {menu && (
                <div className="absolute bottom-[68px] right-0 w-[250px] max-h-[calc(100vh-170px)] overflow-y-auto rounded-[22px] bg-white clara-soft shadow-[0_24px_60px_rgba(15,23,42,0.22)] p-2" role="menu" data-testid={`office-menu-${menu}`}>
                  {menu === 'go' && PLACES.map(([name, list]) => (
                    <div key={name}><p className="px-3 pt-2 pb-1 text-[11.5px] text-zinc-500">{name}</p>
                      {list.map(([k, l, Icon]) => <button key={k} type="button" role="menuitem" className={item} onClick={() => act('view', k)} data-testid={`go-${k}`}><Icon className="w-[18px] h-[18px] text-zinc-500" /><span className="flex-1">{l}</span>{now.view === k && <Check className="w-4 h-4 text-[#7380b6]" />}</button>)}</div>))}
                  {menu === 'look' && (<>
                    <button type="button" role="menuitem" className={item} onClick={() => act('activity')}><Pulse className="w-[18px] h-[18px] text-zinc-500" />Live feed</button>
                    <button type="button" role="menuitem" className={item} onClick={() => act('sound')}>{now.sound ? <Volume2 className="w-[18px] h-[18px] text-zinc-500" /> : <VolumeX className="w-[18px] h-[18px] text-zinc-500" />}{now.sound ? 'Sound off' : 'Sound on'}</button>
                    <button type="button" role="menuitem" className={item} onClick={() => act('offduty')}><Coffee className="w-[18px] h-[18px] text-zinc-500" />Off duty and games</button>
                    <button type="button" role="menuitem" className={item} onClick={() => act('people')}><Users className="w-[18px] h-[18px] text-zinc-500" />How everyone looks</button>
                    <button type="button" role="menuitem" className={item} onClick={() => act('settings')}><Settings className="w-[18px] h-[18px] text-zinc-500" />Settings of the office</button>
                  </>)}
                </div>
              )}
            </nav>
          </div>
        )}
      </div>
      <WorkDialog open={!!work} agentId={work?.agent} text={work?.prompt} onClose={() => setWork(null)} onAgents={(s) => { setWork(null); setTeam(s); }} onStarted={(id) => { setWork(null); look(); if (id) setOpen({ kind: 'agent', id }); }} />
      <AgentsDialog open={!!team} start={team} onClose={() => setTeam(null)} onWork={(id) => { setTeam(null); setWork({ agent: id || null }); }} />
      <RunsDialog open={history} onClose={() => setHistory(false)} onRun={(id) => { setHistory(false); setOpen({ kind: 'agent', id }); }} />
      <RunView runId={open?.kind === 'agent' ? open.id : null} onClose={() => setOpen(null)} />
    </div>
  );
}

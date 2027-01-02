import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api, API } from '../lib/api';
import { useLive } from '../lib/live';
import { sunTimes, useTheme } from '../lib/theme';
import { useAuth } from '../contexts/AuthContext';
import { ArrowsIn, ArrowsOut, BarChart3, Buildings, Check, Coffee, Couch, Desk, Door, ExternalLink, FlowIcon, ForkKnife, Elevator, Stairs, History, ListChecks, MapPin, Office, Presentation, Pulse, Robot, SecurityCamera, Server, Settings, SpeakerHifi, Stop, Users, Volume2, VolumeX, Walk } from '../lib/icons';
import { softBtn } from '../components/bits';
import Results from '../components/OfficeResults';
import { BillDialog, Bills } from '../components/OfficeBill';
import OfficeLook from '../components/OfficeLook';
import SonosDialog, { useRadio } from '../components/OfficeSonos';
import { RunsDialog, RunView } from './AgentPage';
import FlowsDialog, { RunsPanel } from './FlowsPage';
import { AgentsDialog, PlacePicker, PromptBar, UseDialog, WorkDialog } from '../components/OfficeWork';
import { toast } from 'sonner';
import { errText } from '../lib/api';

/* The 3D office. The page inside the frame is other people's code (backend/office.py): it has no origin, so it can't reach Noxdock.
   It gets the picture from here, and can only ask to open a run or a flow. Approving happens in Noxdock's own windows. */
const KEEP = 'noxdock:office';
const EVERY = 3000;
const choices = () => { try { return JSON.parse(localStorage.getItem(KEEP)) || {}; } catch { return {}; } };
const sunNow = (at) => { const s = at ? sunTimes(new Date(), at) : sunTimes(); return s.polar ? { polar: s.polar } : { rise: +s.sunrise, set: +s.sunset }; };   // the office is as light as it is outside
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
  ['At work', [['overview', 'Whole office', Office], ['desks', 'Desks', Desk], ['second', 'Second floor', Desk], ['board', 'Board', ListChecks], ['meeting', 'Meeting room', Presentation], ['lab', 'Server room', Server], ['robots', 'Robots', Robot]]],
  ['Taking a break', [['restaurant', 'Restaurant', ForkKnife], ['kitchen', 'Kitchen', Coffee], ['lounge', 'Lounge', Couch], ['ground', 'Coffee corner', Coffee]]],
  ['The building', [['lobby', 'Entrance', Door], ['lift', 'Lift', Elevator], ['stairs', 'Stairs', Stairs], ['outside', 'Outside', Buildings], ['cctv', 'Cameras', SecurityCamera]]],
];
const item = 'w-full h-10 px-3 rounded-xl flex items-center gap-3 text-[13px] text-left text-zinc-700 hover:bg-zinc-100';
const tool = (on) => `h-11 min-w-[44px] px-3 rounded-full inline-flex items-center justify-center gap-2 text-[13px] font-medium ${on ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'}`;
const WEATHER = { clear: 'Clear', partly: 'Partly cloudy', cloudy: 'Cloudy', rain: 'Rain', storm: 'Thunderstorm', snow: 'Snow', sleet: 'Sleet', fog: 'Fog' };
const isId = (x) => typeof x === 'string' && /^[\w-]{1,40}$/.test(x);

function Tool({ icon: Icon, label, on, onClick, wide, iconOnly, waits }) {
  return <button type="button" className={`${tool(on)}${wide ? ' hidden sm:inline-flex' : ''}`} onClick={onClick} title={label} aria-label={label} aria-pressed={!!on} data-testid={`bar-${label.toLowerCase().replace(/\s+/g, '-')}`}>
    <Icon className="w-[19px] h-[19px]" />{!iconOnly && <span className="hidden lg:inline whitespace-nowrap">{label}</span>}{waits > 0 && <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-amber-500 text-[11px] font-semibold text-zinc-900 inline-flex items-center justify-center" title="Waiting for an OK">{waits}</span>}</button>;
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
  const nameNow = useRef((staff?.name || '').split(' ')[0]);
  const [open, setOpen] = useState(null);           // { kind: 'agent' | 'flow', id }
  const [edges, setEdges] = useState(room);
  const [now, setNow] = useState({ view: '', walk: false, sound: false, ready: false });     // what the office shows
  const [talk, setTalk] = useState(null);             // the answer that is open above the prompt
  const [menu, setMenu] = useState('');               // '', 'go', 'look'
  const [work, setWork] = useState(null);             // { agent, prompt }
  const [team, setTeam] = useState(null);             // 'list' | 'new' | 'connect'
  const [history, setHistory] = useState(false);
  const [started, setStarted] = useState(0);          // more work given: shown above the prompt
  const [bill, setBill] = useState(null);             // { id } or { run }: the price of work for a customer
  const [billed, setBilled] = useState(0);
  const [use, setUse] = useState(false);              // what the API keys use
  const [waits, setWaits] = useState({ runs: 0, flows: 0 });      // what waits for an OK
  const [sky, setSky] = useState(null);               // { place, weather }; null: not known yet
  const [speakers, setSpeakers] = useState(false);    // the Sonos window
  const radio = useRadio();
  const [dress, setDress] = useState('');             // whose character you change
  const [people, setPeople] = useState([]);           // the ones you may change
  const [cast, setCast] = useState([]);
  const dressed = useRef(null);
  const [moving, setMoving] = useState(false);        // choosing another town
  const at = useRef(null);
  at.current = sky?.place ? [sky.place.lat, sky.place.lon] : null;
  const { pathname } = useLocation();
  const flowPath = pathname.match(/^\/office\/flows(?:\/([\w-]{1,40}))?\/?$/);
  const mayBill = !staff?.pages || staff.pages.includes('customers');
  const mayFlows = !staff?.pages || staff.pages.includes('flows');
  const mayWork = !staff?.pages || staff.pages.includes('agent');
  const isAdmin = ['owner', 'admin'].includes(staff?.role) || staff?.manager;
  const src = useMemo(() => `${API}/api/office/app/index.html#${encodeURIComponent(JSON.stringify({ theme: themeNow.current, choices: choices(), edges: room(), sun: sunNow(), name: nameNow.current }))}`, []);

  const tell = useCallback((m) => frame.current?.contentWindow?.postMessage({ noxdock: 'office', ...m }, '*'), []);   // no origin of its own: '*' is the only address it has
  const look = useCallback(async () => {
    if (!ready.current || document.hidden) return;
    try { const { data } = await api.get('/office'); const mine = data.agents.filter((a) => a.dress).map(({ id, name, role, look }) => ({ id, name, role, look })); setPeople((w) => (JSON.stringify(w) === JSON.stringify(mine) ? w : mine)); setWaits((w) => (JSON.stringify(w) === JSON.stringify(data.waits) ? w : data.waits)); tell({ t: 'picture', picture: data, sun: sunNow(at.current) }); } catch { tell({ t: 'lost' }); }
  }, [tell]);
  useEffect(() => { const t = setInterval(look, EVERY); document.addEventListener('visibilitychange', look); return () => { clearInterval(t); document.removeEventListener('visibilitychange', look); }; }, [look]);
  useLive(useCallback((m) => { if (['agent.run', 'agent.approval', 'flow.run', 'flow.approval'].includes(m.t)) look(); }, [look]));
  const tellSky = useCallback((s) => tell({ t: 'sky', known: !!s, town: s?.place?.name || '', weather: s?.weather || null, sun: sunNow(s?.place ? [s.place.lat, s.place.lon] : null) }), [tell]);
  const skyNow = useRef(null);
  skyNow.current = sky;
  useEffect(() => { tellSky(sky); }, [sky, tellSky]);
  const quiet = useRef(radio.stop);
  quiet.current = radio.stop;
  const [real, setReal] = useState(null);             // the station on the real speakers
  const hearReal = useCallback(() => { if (!document.hidden) api.get('/sonos/playing').then(({ data }) => setReal((w) => (w?.id === data.station?.id ? w : data.station))).catch(() => {}); }, []);
  useEffect(() => { hearReal(); const t = setInterval(hearReal, 30000); return () => clearInterval(t); }, [hearReal]);
  const here = radio.state === 'playing' ? radio.on : null;
  const on = here || real;
  const [song, setSong] = useState(null);             // { of, artist, title, cover }, for the screen in the office
  useEffect(() => {
    if (!on?.id) return undefined;
    const f = () => !document.hidden && api.get(`/sonos/song/${on.id}`).then(({ data }) => setSong(data.song && { of: on.id, ...data.song })).catch(() => {});
    f();
    const t = setInterval(f, 15000);
    return () => clearInterval(t);
  }, [on?.id]);
  const plays = JSON.stringify(on ? { name: on.name, id: on.id, here: !!here, song: song?.of === on.id ? song : null } : { name: '' });
  const playsNow = useRef('{}');
  playsNow.current = plays;
  useEffect(() => { tell({ t: 'radio', ...JSON.parse(plays) }); }, [plays, tell]);
  useEffect(() => {
    const f = () => !document.hidden && api.get('/office/sky').then(({ data }) => setSky(data)).catch(() => {});
    f();
    const t = setInterval(f, 10 * 60000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { themeNow.current = theme; tell({ t: 'theme', theme }); }, [theme, tell]);

  useEffect(() => {
    const hear = (e) => {
      if (!frame.current || e.source !== frame.current.contentWindow || e.data?.noxdock !== 'office') return;
      const m = e.data;
      if (m.t === 'ready') { ready.current = true; tell({ t: 'edges', edges: room() }); tellSky(skyNow.current); tell({ t: 'radio', ...JSON.parse(playsNow.current) }); look(); }
      if (m.t === 'work' && mayWork && isId(m.agent)) setWork({ agent: m.agent });
      if (m.t === 'look' && typeof m.who === 'string' && m.who.length < 60) setDress(m.who);
      if (m.t === 'cast' && Array.isArray(m.people)) setCast(m.people.filter((p) => /^\w{1,40}$/.test(p?.id)).slice(0, 80).map((p) => ({ id: p.id, name: String(p.name), wears: String(p.wears), sex: p.sex === 'f' ? 'f' : 'm' })));
      if (m.t === 'seated' && isId(m.run)) api.post(`/office/seated/${m.run}`).then(look).catch(() => {});
      if (m.t === 'guest' && isId(m.id)) navigate(m.kind === 'chat' ? '/live' : `/tickets/${m.id}`);
      if (m.t === 'dressed') dressed.current?.(m);
      if (m.t === 'place') setMoving(true);
      if (m.t === 'sonos') setSpeakers(true);
      if (m.t === 'silence') quiet.current();
      if (m.t === 'state' && m.state && typeof m.state === 'object') setNow({ view: String(m.state.view || ''), walk: !!m.state.walk, sound: !!m.state.sound, ready: !!m.state.ready });
      if (m.t === 'open' && ['agent', 'flow'].includes(m.what?.kind) && isId(m.what.id)) setOpen({ kind: m.what.kind, id: m.what.id });
      if (m.t === 'keep' && m.choices && typeof m.choices === 'object') {
        const text = JSON.stringify(m.choices);
        if (text.length < 30000) try { localStorage.setItem(KEEP, text); } catch { /* private window */ }
      }
    };
    window.addEventListener('message', hear);
    return () => window.removeEventListener('message', hear);
  }, [look, tell, tellSky, mayWork]);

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
    if (q.get('state').startsWith('sonos-')) {       // or from Sonos, after linking the speakers
      if (q.get('error')) { toast.error(`Sonos: ${q.get('error').slice(0, 200)}`); return; }
      api.post('/sonos/finish', { code: q.get('code'), state: q.get('state') }).then(() => { toast.success('The Sonos speakers are linked'); setSpeakers(true); }).catch((e) => toast.error(errText(e)));
      return;
    }
    if (q.get('error')) { toast.error(`Microsoft: ${(q.get('error_description') || q.get('error')).split('\n')[0].slice(0, 200)}`); return; }
    api.post('/ai/copilot/finish', { code: q.get('code'), state: q.get('state') }).then(() => { toast.success('Copilot is connected to your account'); setTeam('list'); }).catch((e) => toast.error(errText(e)));
  }, []);
  useEffect(() => { if ((open?.kind === 'agent' || bill || work || team || history || use || speakers || pathname !== '/office') && document.fullscreenElement) document.exitFullscreen(); }, [open, bill, work, team, history, use, speakers, pathname]);   // its window can't show over a full screen

  const onStarted = useCallback(() => { look(); setStarted((n) => n + 1); }, [look]);
  const onBill = useCallback((id) => { setBill({ id }); setBilled((n) => n + 1); }, []);
  const closeDress = useCallback(() => setDress(''), []);
  const full = !!document.fullscreenElement;
  return (
    <div data-testid="office-page">
      <div ref={box} className={`fixed inset-0 ${theme === 'dark' ? 'bg-[#121619]' : 'bg-[#f4f4f6]'}`}>
        <iframe ref={frame} title="Office" src={src} sandbox="allow-scripts allow-pointer-lock allow-downloads" allow="autoplay; fullscreen 'none'; camera 'none'; microphone 'none'; geolocation 'none'"
          className="absolute inset-0 w-full h-full border-0" data-testid="office-frame" />
        {open?.kind === 'flow' && (
          <div className="absolute right-0 w-[404px] max-w-full" style={{ top: edges.top, bottom: 136 }}>
            <RunsPanel key={open.id} flowId={open.id} isAdmin={isAdmin} onClose={() => setOpen(null)} />
            <button type="button" className={`${softBtn} absolute right-3 top-full`} onClick={() => { navigate(`/office/flows/${open.id}`); setOpen(null); }}><ExternalLink className="w-4 h-4" />Open this flow</button>
          </div>
        )}
        {menu && <div className="absolute inset-0" onClick={() => setMenu('')} />}
        {now.ready && dress && <OfficeLook who={dress} people={people} cast={cast} tell={tell} hear={dressed} top={edges.top} onWho={setDress} onClose={closeDress} onSaved={look} />}
        {now.ready && !dress && (
          <div className="absolute flex flex-col items-center gap-2 pointer-events-none" style={{ left: edges.left + 12, right: edges.right + 12, bottom: edges.bottom - PROMPT + 14 }}>
            {mayWork && <Bills refresh={billed} onOpen={(id) => setBill({ id })} onStarted={onStarted} />}
            {mayWork && <Results onBill={setBill} mayBill={mayBill} refresh={started} manager={!!staff?.manager} onTalk={setTalk} onOpen={(id) => setOpen({ kind: 'agent', id })} onConnect={() => setTeam('connect')} onUse={() => setUse(true)} />}
            {mayWork && <PromptBar talk={talk} refresh={`${!!work}${!!team}${use}`} onMore={(w) => setWork(w)} onAgents={setTeam} onUse={() => setUse(true)} onStarted={onStarted} onBill={onBill} />}
            <nav className="relative pointer-events-auto h-[58px] px-1.5 rounded-full bg-white clara-soft shadow-[0_18px_50px_rgba(16,24,40,0.2)] flex items-center gap-1" aria-label="Office" data-testid="office-bar">
              {mayWork && <Tool icon={Users} label="Agents" onClick={() => setTeam('list')} />}
              {mayWork && <Tool icon={History} label="History" onClick={() => setHistory(true)} waits={waits.runs} />}
              {mayWork && <Tool icon={BarChart3} label="API use" onClick={() => setUse(true)} />}
              {mayFlows && <Tool icon={FlowIcon} label="Flows" onClick={() => navigate('/office/flows')} waits={waits.flows} />}
              <Tool icon={MapPin} label="Go to" on={menu === 'go'} onClick={() => setMenu(menu === 'go' ? '' : 'go')} />
              <Tool icon={Walk} label={now.walk ? 'Stop walking' : 'Walk'} on={now.walk} onClick={() => act('walk')} wide />
              <Tool icon={Settings} label="View" on={menu === 'look'} onClick={() => setMenu(menu === 'look' ? '' : 'look')} />
              {radio.on && <Tool icon={Stop} label={`Stop ${radio.on.name}`} onClick={radio.stop} on iconOnly />}
              {document.fullscreenEnabled && <Tool icon={full ? ArrowsIn : ArrowsOut} label={full ? 'Leave full screen' : 'Full screen'} onClick={toggle} wide iconOnly />}
              {menu && (
                <div className="absolute bottom-[68px] right-0 w-[250px] max-h-[calc(100vh-170px)] overflow-y-auto rounded-[22px] bg-white clara-soft shadow-[0_24px_60px_rgba(15,23,42,0.22)] p-2" role="menu" data-testid={`office-menu-${menu}`}>
                  {menu === 'go' && <button type="button" role="menuitem" className={item} onClick={() => act('order')} data-testid="go-order"><Coffee className="w-[18px] h-[18px] text-zinc-500" />Order coffee or food</button>}
                  {menu === 'go' && PLACES.map(([name, list]) => (
                    <div key={name}><p className="px-3 pt-2 pb-1 text-[11.5px] text-zinc-500">{name}</p>
                      {list.map(([k, l, Icon]) => <button key={k} type="button" role="menuitem" className={item} onClick={() => act('view', k)} data-testid={`go-${k}`}><Icon className="w-[18px] h-[18px] text-zinc-500" /><span className="flex-1">{l}</span>{now.view === k && <Check className="w-4 h-4 text-[#7380b6]" />}</button>)}</div>))}
                  {menu === 'look' && (<>
                    <button type="button" role="menuitem" className={item} onClick={() => { setMenu(''); setMoving(true); }} data-testid="look-place"><MapPin className="w-[18px] h-[18px] text-zinc-500" /><span className="flex-1">My location</span><span className="text-[11.5px] text-zinc-500 text-right truncate max-w-[130px]">{sky?.place?.name}{sky?.weather && <span className="block">{sky.weather.temp !== null && `${sky.weather.temp}° `}{WEATHER[sky.weather.kind]}</span>}</span></button>
                    <button type="button" role="menuitem" className={item} onClick={() => act('activity')}><Pulse className="w-[18px] h-[18px] text-zinc-500" />Live feed</button>
                    <button type="button" role="menuitem" className={item} onClick={() => { setMenu(''); setSpeakers(true); }} data-testid="look-sonos"><SpeakerHifi className="w-[18px] h-[18px] text-zinc-500" /><span className="flex-1">Sonos speakers</span>{radio.on && <span className="text-[11.5px] text-zinc-500">{radio.on.name}</span>}</button>
                    <button type="button" role="menuitem" className={item} onClick={() => act('sound')}>{now.sound ? <Volume2 className="w-[18px] h-[18px] text-zinc-500" /> : <VolumeX className="w-[18px] h-[18px] text-zinc-500" />}{now.sound ? 'Sound off' : 'Sound on'}</button>
                    <button type="button" role="menuitem" className={item} onClick={() => act('offduty')}><Coffee className="w-[18px] h-[18px] text-zinc-500" />Off duty and games</button>
                    <button type="button" role="menuitem" className={item} onClick={() => { setMenu(''); setDress('agent'); }} data-testid="look-character"><Users className="w-[18px] h-[18px] text-zinc-500" />Characters</button>
                    <button type="button" role="menuitem" className={item} onClick={() => act('settings')}><Settings className="w-[18px] h-[18px] text-zinc-500" />Settings of the office</button>
                  </>)}
                </div>
              )}
            </nav>
          </div>
        )}
        {sky && (!sky.place || moving) && <PlacePicker place={sky.place} onClose={() => setMoving(false)} onDone={(s) => { setSky(s); setMoving(false); }} />}
      </div>
      <WorkDialog onBill={(id) => { setWork(null); onBill(id); }} seat={now.ready} open={!!work} hide={work?.hide} agentId={work?.agent} text={work?.prompt} onClose={() => setWork(null)} onAgents={(s) => { setWork(null); setTeam(s); }} onStarted={() => { setWork(null); look(); setStarted((n) => n + 1); }} />
      {mayFlows && <FlowsDialog open={!!flowPath} id={flowPath?.[1]} />}
      <AgentsDialog open={!!team} start={team} onClose={() => setTeam(null)} onWork={(id) => { setTeam(null); setWork({ agent: id || null }); }} />
      <BillDialog id={bill?.id} runId={bill?.run} onClose={() => { setBill(null); setBilled((n) => n + 1); }} onSent={onStarted} />
      <UseDialog open={use} onClose={() => setUse(false)} />
      <SonosDialog open={speakers} onClose={() => setSpeakers(false)} radio={radio} onChange={hearReal} />
      <RunsDialog open={history} onClose={() => setHistory(false)} onRun={(id) => { setHistory(false); setOpen({ kind: 'agent', id }); }} />
      <RunView runId={open?.kind === 'agent' ? open.id : null} onClose={() => setOpen(null)} />
    </div>
  );
}

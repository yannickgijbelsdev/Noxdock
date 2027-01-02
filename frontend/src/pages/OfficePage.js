import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, API } from '../lib/api';
import { useLive } from '../lib/live';
import { sunTimes, useTheme } from '../lib/theme';
import { useAuth } from '../contexts/AuthContext';
import { ExternalLink } from '../lib/icons';
import { softBtn } from '../components/bits';
import { RunView } from './AgentPage';
import { RunsPanel } from './FlowsPage';

/* The 3D office. The page inside the frame is other people's code (backend/office.py): it has no origin, so it can't reach Noxdock.
   It gets the picture from here, and can only ask to open a run or a flow. Approving happens in Noxdock's own windows. */
const KEEP = 'noxdock:office';
const EVERY = 3000;
const choices = () => { try { return JSON.parse(localStorage.getItem(KEEP)) || {}; } catch { return {}; } };
const sunNow = () => { const s = sunTimes(); return s.polar ? { polar: s.polar } : { rise: +s.sunrise, set: +s.sunset }; };   // the office is as light as it is outside
/* The office fills the window. Its own panels stay clear of what Noxdock keeps on top: the menu, the queue bar and the profile button. */
const room = () => {
  if (document.fullscreenElement) return { left: 0, top: 0, mid: 0, right: 0, bottom: 0 };
  const bar = document.querySelector('[data-testid="support-queue-bar"]')?.getBoundingClientRect();
  const wide = window.innerWidth >= 1024;              // the menu at the left; below that there's a menu button at the top
  return { left: wide ? 88 : 0, top: !wide ? 64 : bar && bar.width > 500 ? 60 : 0, mid: bar || !wide ? 60 : 0, right: 72, bottom: 9 };
};
const isId = (x) => typeof x === 'string' && /^[\w-]{1,40}$/.test(x);

export default function OfficePage() {
  const { staff } = useAuth();
  const navigate = useNavigate();
  const [theme] = useTheme();
  const frame = useRef(null);
  const box = useRef(null);
  const ready = useRef(false);
  const themeNow = useRef(theme);
  const [open, setOpen] = useState(null);           // { kind: 'agent' | 'flow', id }
  const [edges, setEdges] = useState(room);
  const isAdmin = ['owner', 'admin'].includes(staff?.role) || staff?.manager;
  const toggle = () => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen?.())?.catch?.(() => {});
  const src = useMemo(() => `${API}/api/office/app/index.html#${encodeURIComponent(JSON.stringify({ theme: themeNow.current, choices: choices(), edges: room(), sun: sunNow(), full: !!document.fullscreenEnabled }))}`, []);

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
      if (m.t === 'full') toggle();
      if (m.t === 'open' && ['agent', 'flow'].includes(m.what?.kind) && isId(m.what.id)) setOpen({ kind: m.what.kind, id: m.what.id });
      if (m.t === 'keep' && m.choices && typeof m.choices === 'object') {
        const text = JSON.stringify(m.choices);
        if (text.length < 30000) try { localStorage.setItem(KEEP, text); } catch { /* private window */ }
      }
    };
    window.addEventListener('message', hear);
    return () => window.removeEventListener('message', hear);
  }, [look, tell]);

  useEffect(() => {
    const f = () => setEdges((was) => { const now = room(); return JSON.stringify(now) === JSON.stringify(was) ? was : now; });
    const t = setInterval(f, 500);                     // the queue bar comes, goes and folds by itself
    window.addEventListener('resize', f); document.addEventListener('fullscreenchange', f);
    return () => { clearInterval(t); window.removeEventListener('resize', f); document.removeEventListener('fullscreenchange', f); };
  }, []);
  useEffect(() => { tell({ t: 'edges', edges }); }, [edges, tell]);
  useEffect(() => { if (open?.kind === 'agent' && document.fullscreenElement) document.exitFullscreen(); }, [open]);   // its window can't show over a full screen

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
      </div>
      <RunView runId={open?.kind === 'agent' ? open.id : null} onClose={() => setOpen(null)} />
    </div>
  );
}

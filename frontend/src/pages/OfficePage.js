import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, API } from '../lib/api';
import { useLive } from '../lib/live';
import { useTheme } from '../lib/theme';
import { useAuth } from '../contexts/AuthContext';
import { ArrowsIn, ArrowsOut, ExternalLink } from '../lib/icons';
import { softBtn } from '../components/bits';
import { RunView } from './AgentPage';
import { RunsPanel } from './FlowsPage';

/* The 3D office. The page inside the frame is other people's code (backend/office.py): it has no origin, so it can't reach Noxdock.
   It gets the picture from here, and can only ask to open a run or a flow. Approving happens in Noxdock's own windows. */
const KEEP = 'noxdock:office';
const EVERY = 3000;
const choices = () => { try { return JSON.parse(localStorage.getItem(KEEP)) || {}; } catch { return {}; } };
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
  const [full, setFull] = useState(false);
  const isAdmin = ['owner', 'admin'].includes(staff?.role) || staff?.manager;
  const src = useMemo(() => `${API}/api/office/app/index.html#${encodeURIComponent(JSON.stringify({ theme: themeNow.current, choices: choices() }))}`, []);

  const tell = useCallback((m) => frame.current?.contentWindow?.postMessage({ noxdock: 'office', ...m }, '*'), []);   // no origin of its own: '*' is the only address it has
  const look = useCallback(async () => {
    if (!ready.current || document.hidden) return;
    try { const { data } = await api.get('/office'); tell({ t: 'picture', picture: data }); } catch { tell({ t: 'lost' }); }
  }, [tell]);
  useEffect(() => { const t = setInterval(look, EVERY); document.addEventListener('visibilitychange', look); return () => { clearInterval(t); document.removeEventListener('visibilitychange', look); }; }, [look]);
  useLive(useCallback((m) => { if (['agent.run', 'agent.approval', 'flow.run', 'flow.approval'].includes(m.t)) look(); }, [look]));
  useEffect(() => { themeNow.current = theme; tell({ t: 'theme', theme }); }, [theme, tell]);

  useEffect(() => {
    const hear = (e) => {
      if (!frame.current || e.source !== frame.current.contentWindow || e.data?.noxdock !== 'office') return;
      const m = e.data;
      if (m.t === 'ready') { ready.current = true; look(); }
      if (m.t === 'open' && ['agent', 'flow'].includes(m.what?.kind) && isId(m.what.id)) setOpen({ kind: m.what.kind, id: m.what.id });
      if (m.t === 'keep' && m.choices && typeof m.choices === 'object') {
        const text = JSON.stringify(m.choices);
        if (text.length < 30000) try { localStorage.setItem(KEEP, text); } catch { /* private window */ }
      }
    };
    window.addEventListener('message', hear);
    return () => window.removeEventListener('message', hear);
  }, [look]);

  useEffect(() => { const f = () => setFull(document.fullscreenElement === box.current); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  const toggle = () => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen?.());
  useEffect(() => { if (open?.kind === 'agent' && document.fullscreenElement) document.exitFullscreen(); }, [open]);   // its window can't show over a full screen

  return (
    <div data-testid="office-page">
      <div ref={box} className="relative w-full rounded-[28px] overflow-hidden bg-[#121619] clara-soft" style={{ height: full ? '100vh' : 'calc(100vh - 190px)', minHeight: 460 }}>
        <iframe ref={frame} title="Office" src={src} sandbox="allow-scripts allow-pointer-lock allow-downloads" allow="autoplay; fullscreen 'none'; camera 'none'; microphone 'none'; geolocation 'none'"
          className="absolute inset-0 w-full h-full border-0" data-testid="office-frame" />
        {open?.kind === 'flow' && <RunsPanel key={open.id} flowId={open.id} isAdmin={isAdmin} onClose={() => setOpen(null)} />}
      </div>
      <div className="mt-3 pr-20 flex flex-wrap items-center gap-3">
        {document.fullscreenEnabled && <button type="button" className={softBtn} onClick={toggle} data-testid="office-full">{full ? <ArrowsIn className="w-4 h-4" /> : <ArrowsOut className="w-4 h-4" />}Full screen</button>}
        <p className="text-[12.5px] text-zinc-500 flex-1 min-w-[240px]">Everyone at a desk is the Noxdock agent, a planned task or a flow. Somebody waves? They need your approval.</p>
        {open?.kind === 'flow' && <button type="button" className={softBtn} onClick={() => navigate(`/flows/${open.id}`)}><ExternalLink className="w-4 h-4" />Open this flow</button>}
      </div>
      <RunView runId={open?.kind === 'agent' ? open.id : null} onClose={() => setOpen(null)} />
    </div>
  );
}

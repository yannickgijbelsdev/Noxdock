import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { primary, softBtn } from '../components/bits';
import { api, errText, PLATFORM_LABEL } from '../lib/api';
import { Loader2 } from '../lib/icons';

/*
 * /open/<platform>?next=/page — Clara, Clara Campaigns, Clara Frames and VDC send colleagues here to sign in.
 * Whoever gets this far is signed in to Noxdock, on the VPN and clocked in, so they go straight back, signed in.
 */
export default function OpenAppPage() {
  const { pid } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const started = useRef(false);
  const name = PLATFORM_LABEL[pid] || 'the app';
  const next = params.get('next') || '';
  const open = useCallback(async () => {
    setError('');
    try {
      const { data } = await api.post(`/me/apps/${encodeURIComponent(pid)}/open`, { next: next.slice(0, 600) });
      window.location.replace(data.url);
    } catch (e) { setError(errText(e)); }
  }, [pid, next]);
  useEffect(() => { document.title = `Noxdock | ${name}`; if (!started.current) { started.current = true; open(); } }, [open, name]);
  return (
    <div className="min-h-screen clara-canvas-bg flex flex-col items-center justify-center gap-4 p-6 text-center" data-testid="open-app">
      {!error ? <><Loader2 className="w-5 h-5 animate-spin text-zinc-400" /><p className="text-[13.5px] text-zinc-500">Signing you in to {name}…</p></> : (
        <div className="bg-white rounded-[28px] shadow-[0_30px_80px_rgba(16,24,40,0.14)] px-7 py-8 w-[400px] max-w-full" role="alert">
          <h1 className="font-display text-[21px] font-semibold text-zinc-900">{name} didn't open</h1>
          <p className="mt-2 text-[13.5px] text-zinc-500">{error}</p>
          <div className="mt-6 flex justify-center gap-2">
            <button type="button" className={softBtn} onClick={() => navigate('/')}>To Noxdock</button>
            <button type="button" className={primary} onClick={open}>Try again</button>
          </div>
        </div>
      )}
    </div>
  );
}

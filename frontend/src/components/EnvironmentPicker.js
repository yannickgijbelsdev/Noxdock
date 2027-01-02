import React, { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';
import { api, errText } from '../lib/api';
import { Search, Loader2, Check } from '../lib/icons';

/*
 * Pick an environment on Clara (a site), Clara Frames (a project), Clara Campaigns (a workspace) or VDC (a website) — read live from the platform.
 * onPick({ platform, tenant_id, tenant_name }). When a platform can't be reached yet, its ID can still be typed by hand.
 */
const TABS = [['clara', 'Clara'], ['frames', 'Clara Frames'], ['campaigns', 'Clara Campaigns'], ['vdc', 'VDC']];

export default function EnvironmentPicker({ open, platform = 'clara', linked = [], onPick, onClose, title = 'Link an environment' }) {
  const [tab, setTab] = useState(platform);
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [manual, setManual] = useState({ tenant_id: '', tenant_name: '' });
  const seq = useRef(0);
  useEffect(() => { if (open) { setTab(platform || 'clara'); setQ(''); setManual({ tenant_id: '', tenant_name: '' }); } }, [open, platform]);
  useEffect(() => {
    if (!open) return undefined;
    const n = ++seq.current;
    setRows(null); setErr('');
    const t = setTimeout(() => {
      api.get(`/platforms/${tab}/tenants`, { params: { q } })
        .then(({ data }) => { if (n === seq.current) setRows(data.tenants || []); })
        .catch((e) => { if (n === seq.current) { setRows([]); setErr(errText(e)); } });
    }, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [open, tab, q]);
  if (!open) return null;
  const isLinked = (r) => linked.some((l) => l.platform === tab && l.tenant_id === r.tenant_id);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 w-[calc(100vw-2rem)] max-w-xl max-h-[85vh] rounded-[28px] p-6 flex flex-col overflow-hidden" data-testid="env-picker">
        <DialogHeader className="shrink-0">
          <DialogTitle className="font-display text-xl">{title}</DialogTitle>
          <DialogDescription className="text-zinc-500">The customer's site on Clara, project on Clara Frames, workspace on Clara Campaigns or website on VDC.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 rounded-2xl bg-zinc-100 p-1 text-[12.5px] mt-2 shrink-0">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" onClick={() => setTab(id)} className={`h-9 rounded-xl ${tab === id ? 'bg-[#7380b6] text-white' : 'text-zinc-600'}`} data-testid={`env-tab-${id}`}>{label}</button>
          ))}
        </div>
        <label className="mt-3 flex items-center gap-2 h-10 px-3 rounded-2xl bg-zinc-100 shrink-0">
          <Search className="w-4 h-4 text-zinc-400" />
          <input autoFocus className="flex-1 bg-transparent outline-none text-[13.5px]" placeholder="Search by name or domain…" value={q} onChange={(e) => setQ(e.target.value)} data-testid="env-search" />
          {rows === null && <Loader2 className="w-4 h-4 animate-spin text-zinc-400" />}
        </label>
        <div className="mt-2 flex-1 min-h-[160px] overflow-y-auto rounded-2xl bg-zinc-50 vdc-soft-panel p-1">
          {err ? (
            <div className="p-3 space-y-2">
              <p className="text-[12.5px] text-amber-700">{err}</p>
              <p className="text-[12px] text-zinc-500">You can still link it by hand:</p>
              <div className="grid grid-cols-2 gap-2">
                <input className="h-10 px-3 rounded-2xl bg-zinc-100 text-[13px] outline-none" placeholder="Name" value={manual.tenant_name} onChange={(e) => setManual({ ...manual, tenant_name: e.target.value })} />
                <input className="h-10 px-3 rounded-2xl bg-zinc-100 text-[13px] outline-none font-mono" placeholder="ID" value={manual.tenant_id} onChange={(e) => setManual({ ...manual, tenant_id: e.target.value })} />
              </div>
              <button type="button" disabled={!manual.tenant_id.trim()} onClick={() => onPick({ platform: tab, tenant_id: manual.tenant_id.trim(), tenant_name: manual.tenant_name.trim() || manual.tenant_id.trim() })}
                className="h-9 px-4 rounded-full bg-[#7380b6] text-white text-[12.5px] disabled:opacity-40">Link</button>
            </div>
          ) : rows && rows.length === 0 ? <p className="p-3 text-[12.5px] text-zinc-500">Nothing found{q ? ` for "${q}"` : ''}.</p> : (
            <ul className="space-y-0.5" data-testid="env-results">
              {(rows || []).map((r) => (
                <li key={r.tenant_id}>
                  <button type="button" disabled={isLinked(r)} onClick={() => onPick({ platform: tab, tenant_id: r.tenant_id, tenant_name: r.tenant_name })}
                    className="w-full text-left flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white disabled:opacity-60" data-testid="env-row">
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13px] text-zinc-900 truncate">{r.tenant_name}</span>
                      <span className="block text-[11.5px] text-zinc-500 truncate">{r.detail ? `${r.detail} · ` : ''}<span className="font-mono">{r.tenant_id}</span></span>
                    </span>
                    {isLinked(r) && <span className="text-[11.5px] text-emerald-600 inline-flex items-center gap-1"><Check className="w-3.5 h-3.5" />linked</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

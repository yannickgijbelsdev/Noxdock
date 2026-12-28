import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import PageHeader from '../components/PageHeader';
import { card, softBtn, primary, field, Empty, Pill } from '../components/bits';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { useConfirm } from '../components/ConfirmDialog';
import { PrintDialog, SIDES } from '../components/PrintButton';
import { api, ago, errText } from '../lib/api';
import { useLive } from '../lib/live';
import { useAuth } from '../contexts/AuthContext';
import { Check, Download, Monitor, Pencil, Plus, Printer, Trash2, Upload, X } from '../lib/icons';

/* Printers: what you can print on, a file from your own computer, the latest prints, and (admins) the PCs with printers. */
const dialog = 'bg-white border-0 clara-soft text-zinc-900 max-w-lg rounded-[28px] p-6 max-h-[90vh] overflow-y-auto';
const trigger = 'h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]';
const iconBtn = 'w-9 h-9 shrink-0 rounded-full bg-zinc-100 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 flex items-center justify-center';
const label = 'block text-[12px] font-medium text-zinc-500 mb-1 px-1';
const JOB = { queued: ['Waiting', 'blue'], printing: ['Printing', 'violet'], done: ['Sent to printer', 'green'], failed: ['Not printed', 'red'] };

function saveFile(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* A PC in the office: name it, download its program, start it there; this window sees it come online. */
function StationDialog({ start, stations, onClose, onMade }) {
  const [name, setName] = useState('');
  const [made, setMade] = useState(start.installer ? start : null);
  const [busy, setBusy] = useState(false);
  const make = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const { data } = await api.post('/print/stations', { name }); setMade(data); onMade(); } catch (err) { toast.error(errText(err)); setBusy(false); }
  };
  const on = made && stations.find((s) => s.id === made.id)?.online;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={dialog}>
        <DialogHeader><DialogTitle className="font-display text-xl">{made ? `Set up “${made.name}”` : 'Add a computer'}</DialogTitle>
          <DialogDescription className="text-zinc-500">{made ? 'Do this on the computer that has the printers.' : 'A Windows PC in the office that is usually on. Noxdock can use every printer installed on it, network or USB.'}</DialogDescription></DialogHeader>
        {!made ? (
          <form onSubmit={make} className="space-y-3 mt-2">
            <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Front desk" required minLength={2} maxLength={60} autoFocus data-testid="station-name" />
            <div className="flex justify-end gap-2"><button type="button" className={softBtn} onClick={onClose}>Cancel</button><button type="submit" className={primary} disabled={busy} data-testid="station-save"><Plus className="w-4 h-4" />Add</button></div>
          </form>
        ) : (
          <div className="space-y-4 mt-1 text-[13px] text-zinc-700">
            <ol className="list-decimal pl-5 space-y-2">
              <li>Check that Windows itself can print on the printer, and that the PC is in both VPNs.</li>
              <li>Download the program and double-click it on that PC. If Windows warns about it, choose <b>More info</b> and then <b>Run anyway</b>.</li>
              <li>Choose the printers here. The program then runs in the background and starts by itself when someone signs in to that Windows account.</li>
            </ol>
            <p className="text-[12.5px] text-zinc-500">The file is made for this one computer. You can only download it now, so don’t share it.</p>
            <div className={`rounded-2xl px-4 py-3 ${on ? 'bg-emerald-500/10 text-emerald-700' : 'bg-zinc-100 text-zinc-500'}`} data-testid="station-state">{on ? 'Connected. You can choose its printers now.' : 'Waiting for this computer…'}</div>
            <div className="flex justify-end gap-2">
              <button type="button" className={on ? softBtn : primary} onClick={() => saveFile(made.filename, made.installer)} data-testid="station-download"><Download className="w-4 h-4" />Download</button>
              <button type="button" className={on ? primary : softBtn} onClick={onClose}>{on ? <><Check className="w-4 h-4" />Choose printers</> : 'Close'}</button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function PrinterDialog({ printer, onClose, onDone }) {
  const [f, setF] = useState({ name: printer.name, sides: printer.sides || 'default' });
  const save = async (e) => {
    e.preventDefault();
    try {
      if (printer.id) await api.patch(`/print/printers/${printer.id}`, f);
      else await api.post('/print/printers', { ...f, station_id: printer.station_id, system_name: printer.system_name });
      toast.success('Saved'); onDone();
    } catch (err) { toast.error(errText(err)); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={dialog}>
        <DialogHeader><DialogTitle className="font-display text-xl">{printer.id ? 'Change printer' : 'Add printer'}</DialogTitle>
          <DialogDescription className="text-zinc-500">{printer.system_name} on {printer.station}</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-3 mt-2">
          <label className="block"><span className={label}>Name for colleagues</span><input className={field} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required minLength={2} maxLength={60} autoFocus data-testid="printer-name" /></label>
          <div><span className={label}>Sides, unless someone chooses otherwise</span>
            <Select value={f.sides} onValueChange={(v) => setF({ ...f, sides: v })}><SelectTrigger className={trigger}><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(SIDES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></div>
          <div className="flex justify-end gap-2 pt-1"><button type="button" className={softBtn} onClick={onClose}>Cancel</button><button type="submit" className={primary} data-testid="printer-save"><Check className="w-4 h-4" />Save</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function PrintersPage() {
  const { staff } = useAuth();
  const admin = ['owner', 'admin'].includes(staff?.role) || !!staff?.manager;
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [station, setStation] = useState(null);
  const [printer, setPrinter] = useState(null);
  const [file, setFile] = useState(null);
  const pick = useRef(null);
  const load = useCallback(() => Promise.all([
    api.get(admin ? '/print/setup' : '/print/printers').then(({ data: d }) => setData({ stations: [], ...d })),
    api.get('/print/jobs').then(({ data: d }) => setJobs(d.jobs)),
  ]).catch((e) => setData((x) => { if (!x) toast.error(errText(e)); return x || { stations: [], printers: [] }; })), [admin]);
  useEffect(() => { load(); const t = setInterval(load, station ? 3000 : 15000); return () => clearInterval(t); }, [load, station]);
  useLive(useCallback((m) => { if (m.t === 'print.job') load(); }, [load]));
  const run = async (fn, ok) => { try { await fn(); if (ok) toast.success(ok); } catch (e) { toast.error(errText(e)); } load(); };
  const removePrinter = async (p) => { if (await confirm({ title: `Remove “${p.name}”?`, description: 'Colleagues can no longer print on it from Noxdock. Nothing changes in Windows.', confirmLabel: 'Remove', destructive: true })) run(() => api.delete(`/print/printers/${p.id}`), 'Removed'); };
  const removeStation = async (s) => { if (await confirm({ title: `Remove “${s.name}”?`, description: 'Its printers disappear from Noxdock and the program on that computer stops by itself.', confirmLabel: 'Remove', destructive: true })) run(() => api.delete(`/print/stations/${s.id}`), 'Removed'); };
  const again = async (s) => {
    if (!(await confirm({ title: `New program for “${s.name}”?`, description: 'For another PC, or when the file is lost. The program that runs there now stops working.', confirmLabel: 'Make a new one' }))) return;
    try { const { data: d } = await api.post(`/print/stations/${s.id}/installer`); setStation(d); load(); } catch (e) { toast.error(errText(e)); }
  };
  if (!data) return <div className="h-60 rounded-[28px] clara-skel" />;
  return (
    <div data-testid="printers-page">
      <PageHeader title="Printers" subtitle="Print invoices, quotes and files from Noxdock straight on a printer in the office."
        actions={<>
          {data.printers.length > 0 && <button type="button" className={softBtn} onClick={() => pick.current?.click()} data-testid="print-file"><Upload className="w-4 h-4" />Print a file</button>}
          {admin && <button type="button" className={primary} onClick={() => setStation({})} data-testid="add-station"><Plus className="w-4 h-4" />Computer</button>}
        </>} />
      <input ref={pick} type="file" accept="application/pdf,image/png,image/jpeg,image/webp,image/gif" className="hidden" data-testid="print-file-input" onChange={(e) => { setFile(e.target.files?.[0] || null); e.target.value = ''; }} />
      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <div className={card}>
          <p className="text-[15px] font-semibold text-zinc-900 mb-1">Printers</p>
          {data.printers.length === 0 ? <Empty icon={Printer} title="No printers yet" text={!admin ? 'An admin can add them.' : data.stations.length ? 'Choose one from the computer on this page.' : 'Start with the computer that has the printers: the Computer button at the top.'} /> : (
            <ul className="divide-y divide-zinc-100" data-testid="printer-list">{data.printers.map((p) => (
              <li key={p.id} className="py-3 flex items-center gap-2 flex-wrap"><Printer className="w-5 h-5 text-zinc-400 mr-1" />
                <span className="flex-1 min-w-[150px]"><span className="flex items-center gap-1.5 text-[13.5px] font-medium text-zinc-900">{p.name}{p.default && <Pill tone="blue">Default</Pill>}</span>
                  <span className={`block text-[12px] ${p.ready ? 'text-zinc-500' : 'text-amber-700'}`}>{p.ready ? `${p.system_name} · ${p.station}` : p.why}</span></span>
                {admin && <>
                  <button type="button" className="h-9 px-3 rounded-full text-[12.5px] text-[#5f6ca3] hover:bg-zinc-100 disabled:opacity-40" disabled={!p.ready} onClick={() => run(() => api.post(`/print/printers/${p.id}/test`), 'Test page on its way')} data-testid="test-page">Test page</button>
                  {!p.default && <button type="button" className="h-9 px-3 rounded-full text-[12.5px] text-[#5f6ca3] hover:bg-zinc-100" onClick={() => run(() => api.patch(`/print/printers/${p.id}`, { default: true }))}>Make default</button>}
                  <button type="button" className={iconBtn} aria-label={`Change ${p.name}`} onClick={() => setPrinter(p)}><Pencil className="w-4 h-4" /></button>
                  <button type="button" className={iconBtn} aria-label={`Remove ${p.name}`} onClick={() => removePrinter(p)}><Trash2 className="w-4 h-4" /></button></>}
              </li>))}</ul>)}
        </div>
        {admin && data.stations.map((s) => (
          <div key={s.id} className={card} data-testid="station">
            <div className="flex items-center gap-2 mb-1"><Monitor className="w-5 h-5 text-zinc-400 mr-1" />
              <span className="flex-1 min-w-0"><span className="flex items-center gap-1.5 text-[15px] font-semibold text-zinc-900"><span className="truncate">{s.name}</span>{s.online ? <Pill tone="green">On</Pill> : <Pill tone="amber">Off</Pill>}</span>
                <span className="block text-[12px] text-zinc-500 truncate">{s.host}{!s.online && (s.last_seen ? ` · last seen ${ago(s.last_seen)}` : 'Not connected yet: run the program on that PC')}</span></span>
              <button type="button" className={iconBtn} title="New program" aria-label={`New program for ${s.name}`} onClick={() => again(s)}><Download className="w-4 h-4" /></button>
              <button type="button" className={iconBtn} aria-label={`Remove ${s.name}`} onClick={() => removeStation(s)}><Trash2 className="w-4 h-4" /></button></div>
            <ul className="divide-y divide-zinc-100">{s.found.map((x) => (
              <li key={x.name} className="py-2.5 flex items-center gap-3"><span className="flex-1 min-w-0"><span className="block text-[13px] text-zinc-900 truncate">{x.name}</span><span className="block text-[11.5px] text-zinc-400 truncate">{x.port}</span></span>
                {x.added ? <span className="inline-flex items-center gap-1 text-[12px] text-emerald-700"><Check className="w-3.5 h-3.5" />In Noxdock</span>
                  : <button type="button" className="h-8 px-3 rounded-full bg-zinc-100 hover:bg-zinc-200 text-[12.5px] text-zinc-700" onClick={() => setPrinter({ name: x.name.slice(0, 60), system_name: x.name, station_id: s.id, station: s.name })} data-testid="add-printer">Add</button>}
              </li>))}
              {s.last_seen && s.found.length === 0 && <li className="py-2.5 text-[13px] text-zinc-500">Windows on this PC has no printers installed.</li>}</ul>
          </div>))}
        <div className={card}>
          <p className="text-[15px] font-semibold text-zinc-900 mb-1">{admin ? 'Latest prints' : 'Your latest prints'}</p>
          {jobs.length === 0 ? <p className="text-[13px] text-zinc-400 py-2">Nothing printed yet.</p> : (
            <ul className="divide-y divide-zinc-100" data-testid="print-jobs">{jobs.map((j) => (
              <li key={j.id} className="py-2.5 flex items-center gap-3"><span className="flex-1 min-w-0"><span className="block text-[13px] text-zinc-900 truncate">{j.title}</span>
                <span className="block text-[11.5px] text-zinc-500 truncate">{j.printer} · {j.pages} page{j.pages === 1 ? '' : 's'}{j.copies > 1 ? ` × ${j.copies}` : ''}{admin ? ` · ${j.by}` : ''} · {ago(j.created_at)}</span>
                {j.error && <span className="block text-[11.5px] text-red-600">{j.error}</span>}</span>
                <Pill tone={JOB[j.status][1]}>{JOB[j.status][0]}</Pill>
                {j.status === 'queued' && <button type="button" className={iconBtn} aria-label={`Cancel ${j.title}`} onClick={() => run(() => api.delete(`/print/jobs/${j.id}`), 'Cancelled')}><X className="w-4 h-4" /></button>}
              </li>))}</ul>)}
        </div>
      </div>
      {station && <StationDialog start={station} stations={data.stations} onClose={() => setStation(null)} onMade={load} />}
      {printer && <PrinterDialog printer={printer} onClose={() => setPrinter(null)} onDone={() => { setPrinter(null); load(); }} />}
      {file && <PrintDialog file={file} name={file.name} onClose={() => setFile(null)} onSent={load} />}
    </div>
  );
}

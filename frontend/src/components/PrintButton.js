import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { softBtn, primary, field } from './bits';
import { api, errText } from '../lib/api';
import { useLive } from '../lib/live';
import { useAuth } from '../contexts/AuthContext';
import { Loader2, Printer } from '../lib/icons';

/*
 * Print straight to a printer in the office, without the browser's print window.
 * <PrintButton kind="invoice" id={…} /> for a document in Noxdock, or file={File} for one from this computer.
 */
const LAST = 'nx-printer';                       // the printer this colleague used last, on this computer
const last = () => { try { return localStorage.getItem(LAST) || ''; } catch { return ''; } };
export const SIDES = { default: 'As the printer is set', one: 'One side', two: 'Both sides' };
const trigger = 'h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]';
const label = 'block text-[12px] font-medium text-zinc-500 mb-1 px-1';

export function PrintDialog({ kind, id, file, name, onClose, onSent }) {
  const { staff } = useAuth();
  const admin = ['owner', 'admin'].includes(staff?.role) || !!staff?.manager;
  const [printers, setPrinters] = useState(null);
  const [f, setF] = useState({ printer_id: '', copies: 1, sides: 'default' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get('/print/printers').then(({ data }) => {
      const on = data.printers.filter((p) => p.ready);
      const pick = on.find((p) => p.id === last()) || on.find((p) => p.default) || on[0];
      setPrinters(data.printers);
      setF((x) => ({ ...x, printer_id: pick?.id || '' }));
    }).catch((e) => { toast.error(errText(e)); setPrinters([]); });
  }, []);
  const print = async (e) => {
    e.preventDefault();
    e.stopPropagation();                         // this form can sit inside another one on the page (React bubbles it)
    setBusy(true);
    try {
      const body = { ...f, copies: Number(f.copies) || 1 };
      if (file) {
        const fd = new FormData();
        fd.append('file', file);
        Object.entries(body).forEach(([k, v]) => fd.append(k, v));
        await api.post('/print/upload', fd);
      } else await api.post('/print/jobs', { ...body, kind, ref: String(id) });
      try { localStorage.setItem(LAST, f.printer_id); } catch { /* private window */ }
      toast(`On its way to ${printers.find((p) => p.id === f.printer_id)?.name}`);
      onSent?.();
      onClose();
    } catch (err) { toast.error(errText(err)); setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-md rounded-[28px] p-6" data-testid="print-dialog" onClick={(e) => e.stopPropagation()}>
        <DialogHeader><DialogTitle className="font-display text-xl">Print</DialogTitle>
          <DialogDescription className="text-zinc-500 truncate">{name || 'Straight to a printer in the office.'}</DialogDescription></DialogHeader>
        {!printers ? <div className="h-28 rounded-2xl clara-skel" /> : printers.length === 0 ? (
          <div className="text-[13px] text-zinc-600">
            <p>There are no printers in Noxdock yet.</p>
            {admin ? <Link to="/printers" onClick={onClose} className="mt-2 inline-block text-[#5f6ca3] hover:underline">Add a printer</Link> : <p className="mt-1 text-zinc-500">Ask an admin to add one under Printers.</p>}
          </div>
        ) : (
          <form onSubmit={print} className="space-y-3 mt-1 min-w-0">
            <div><span className={label}>Printer</span>
              <Select value={f.printer_id} onValueChange={(v) => setF({ ...f, printer_id: v })}>
                <SelectTrigger className={trigger} data-testid="print-printer"><SelectValue placeholder="No printer is on" /></SelectTrigger>
                <SelectContent>{printers.map((p) => <SelectItem key={p.id} value={p.id} disabled={!p.ready}>{p.name}{p.ready ? '' : ` (${p.why})`}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="grid grid-cols-[96px_1fr] gap-3">
              <label><span className={label}>Copies</span><input type="number" min={1} max={50} className={field} value={f.copies} onChange={(e) => setF({ ...f, copies: e.target.value })} data-testid="print-copies" /></label>
              <div><span className={label}>Sides</span>
                <Select value={f.sides} onValueChange={(v) => setF({ ...f, sides: v })}><SelectTrigger className={trigger}><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(SIDES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></div>
            </div>
            <div className="flex justify-end gap-2 pt-1"><button type="button" className={softBtn} onClick={onClose}>Cancel</button>
              <button type="submit" className={primary} disabled={busy || !f.printer_id} data-testid="print-go">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}Print</button></div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* small: the round icon next to a file. */
export default function PrintButton({ kind, id, name, small = false, disabled = false }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" disabled={disabled} onClick={(e) => { e.stopPropagation(); setOpen(true); }} aria-label={`Print ${name || ''}`.trim()} title="Print" data-testid={`print-${kind}`}
        className={small ? 'w-8 h-8 shrink-0 rounded-full inline-flex items-center justify-center text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900' : softBtn}>
        <Printer className="w-4 h-4" />{small ? null : 'Print'}</button>
      {open && <PrintDialog kind={kind} id={id} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

const PRINTABLE = /\.(pdf|png|jpe?g|webp|gif)$/i;
export function FilePrint({ f, kind = 'file' }) {
  return PRINTABLE.test(f.name || '') ? <PrintButton small kind={kind} id={f.id} name={f.name} /> : null;
}

/* Tells the colleague how their print ended, on whatever page they are by then. */
export function PrintResults() {
  useLive(useCallback((m) => {
    if (m.t !== 'print.job') return;
    if (m.job.status === 'done') toast.success(`${m.job.title} went to ${m.job.printer}`);
    else if (!m.job.error?.startsWith('Cancelled')) toast.error(`${m.job.title} was not printed on ${m.job.printer}. ${m.job.error}`, { duration: 15000 });
  }, []));
  return null;
}

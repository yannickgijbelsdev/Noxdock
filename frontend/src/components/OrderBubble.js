import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { api } from '../lib/api';
import { useLive } from '../lib/live';
import { useAuth } from '../contexts/AuthContext';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';
import { Package, X, Calendar } from '../lib/icons';
import { AssignDialog } from '../pages/OrdersPage';

/*
 * Orders that need you, always in view: a floating bubble (like a chat head) with the number, and — for the Manager —
 * a pop-up each time Noxdock opens while a signed quote has nobody yet.
 */
const eur = (n) => new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' }).format(n || 0);
const shownThisVisit = { done: false };

export default function OrderBubble() {
  const { staff } = useAuth();
  const navigate = useNavigate();
  const [b, setB] = useState({ new: [], mine: [] });
  const [open, setOpen] = useState(false);
  const [popup, setPopup] = useState(false);
  const [assign, setAssign] = useState(null);
  const may = !staff?.pages || staff.pages.includes('orders');
  const load = useCallback(() => (may ? api.get('/order-bubble').then(({ data }) => {
    setB(data);
    if (data.new.length && !shownThisVisit.done) { shownThisVisit.done = true; setPopup(true); }
  }).catch(() => {}) : Promise.resolve()), [may]);
  useEffect(() => { load(); }, [load]);
  useLive(useCallback((m) => {
    if (m.t === 'order.new') { setPopup(true); }
    if (m.t?.startsWith('order.')) load();
  }, [load]));
  const items = [...b.new.map((o) => ['new', o]), ...b.mine.map((o) => ['mine', o])];
  if (!may || !items.length) return null;
  const go = (o) => { setOpen(false); setPopup(false); navigate(`/orders/${o.id}`); };
  return (
    <>
      <div className="fixed right-6 bottom-28 z-[70] flex flex-col items-end gap-2" data-testid="order-bubble">
        <AnimatePresence>
          {open && (
            <motion.div initial={{ opacity: 0, y: 12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.96 }}
              className="w-[320px] rounded-[22px] bg-white clara-soft shadow-[0_24px_60px_rgba(15,23,42,0.18)] p-3">
              <div className="flex items-center px-1 pb-2"><p className="flex-1 text-[13.5px] font-semibold text-zinc-900">Orders</p>
                <button type="button" onClick={() => setOpen(false)} className="text-zinc-400"><X className="w-4 h-4" /></button></div>
              <ul className="space-y-1 max-h-[340px] overflow-y-auto">
                {items.map(([k, o]) => (
                  <li key={k + o.id}>
                    <button type="button" onClick={() => go(o)} className="w-full text-left rounded-2xl px-3 py-2 hover:bg-zinc-50">
                      <span className="flex items-center gap-2"><span className="font-mono text-[11.5px] text-zinc-400">#{o.number}</span>
                        <span className="flex-1 min-w-0 truncate text-[13px] text-zinc-900">{o.customer_name}</span>
                        <span className={`text-[11px] font-medium ${k === 'new' ? 'text-red-600' : 'text-[#5f6ca3]'}`}>{k === 'new' ? 'assign' : 'yours'}</span></span>
                      <span className="block text-[11.5px] text-zinc-400 truncate">{o.title.split(' — ')[1] || o.title} · {o.items.filter((i) => i.done).length}/{o.items.length} done{o.due_at ? ` · due ${new Date(o.due_at).toLocaleDateString('nl-BE')}` : ''}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </motion.div>
          )}
        </AnimatePresence>
        <button type="button" onClick={() => setOpen(!open)} title="Orders" data-testid="order-bubble-button"
          className="relative w-14 h-14 rounded-full bg-zinc-900 text-white shadow-[0_14px_34px_rgba(15,23,42,0.35)] flex items-center justify-center hover:scale-105 transition-transform">
          <Package className="w-6 h-6" />
          <span className={`absolute -top-1 -right-1 min-w-[22px] h-[22px] px-1.5 rounded-full text-[11.5px] font-bold flex items-center justify-center ring-2 ring-white ${b.new.length ? 'bg-red-500 nx-ring' : 'bg-[#7380b6]'}`}>{items.length}</span>
        </button>
      </div>

      <Dialog open={popup && b.new.length > 0} onOpenChange={setPopup}>
        <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-lg rounded-[28px] p-6" data-testid="order-popup">
          <DialogHeader>
            <DialogTitle className="font-display text-xl">{b.new.length === 1 ? 'A quote was signed' : `${b.new.length} quotes were signed`}</DialogTitle>
            <DialogDescription className="text-zinc-500">Assign {b.new.length === 1 ? 'it' : 'them'} to someone who sets it up. Also in your Outlook calendar.</DialogDescription>
          </DialogHeader>
          <ul className="mt-2 space-y-2">
            {b.new.map((o) => (
              <li key={o.id} className="rounded-2xl bg-zinc-50 vdc-soft-panel px-4 py-3">
                <div className="flex items-center gap-2"><span className="font-mono text-[12px] text-zinc-400">#{o.number}</span>
                  <span className="flex-1 min-w-0 truncate text-[14px] font-semibold text-zinc-900">{o.customer_name}</span>
                  <span className="text-[13px] tabular-nums text-zinc-700">{eur(o.amount)}</span></div>
                <p className="text-[12px] text-zinc-500 mt-0.5">{o.items.map((i) => i.name).join(' · ')}</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={() => setAssign(o)} className="h-9 px-4 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-[12.5px] font-medium" data-testid={`popup-assign-${o.id}`}>Assign</button>
                  <button type="button" onClick={() => go(o)} className="h-9 px-4 rounded-full bg-white text-zinc-700 text-[12.5px]">Open</button>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-zinc-400"><Calendar className="w-3.5 h-3.5" />Shown each time you open Noxdock until every order has someone.</p>
        </DialogContent>
      </Dialog>
      <AssignDialog order={assign} open={!!assign} onClose={() => setAssign(null)} onDone={() => load()} />
    </>
  );
}

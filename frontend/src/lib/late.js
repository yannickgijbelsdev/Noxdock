import { useEffect, useState } from 'react';
import { api } from './api';
import { useLive } from './live';

/* Customers with an invoice past its due date: one list for the whole app, fetched again when Odoo synced or somebody checked a payment. */
let data = { customers: [], money: false };
let at = 0;
const seen = new Set();
const set = (d) => { data = d; seen.forEach((f) => f(d)); };
export const loadLate = () => { at = Date.now(); return api.get('/billing/late').then(({ data: d }) => set(d)).catch(() => {}); };
const onLive = (m) => { if (m.t === 'billing.late' || m.t === 'odoo.synced') loadLate(); };

/* In the layout, once: keeps the list fresh. */
export function LateFeed() {
  useLive(onLive);
  useEffect(() => {
    loadLate();
    const t = setInterval(loadLate, 10 * 60 * 1000);      // at midnight an invoice becomes late without anybody doing something
    return () => clearInterval(t);
  }, []);
  return null;
}

export function useLate(customerId) {
  const [d, setD] = useState(data);
  useEffect(() => {
    seen.add(setD); setD(data);
    if (!at) loadLate();
    return () => { seen.delete(setD); };
  }, []);
  return customerId === undefined ? d : d.customers.find((x) => x.customer_id === customerId) || null;
}

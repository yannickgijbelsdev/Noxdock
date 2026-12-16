import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { Search as MagnifyingGlass, Check } from '../lib/icons';
import BrandMark from './BrandMark';

const eur = (n) => new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' }).format(n || 0);

/*
 * Odoo products with a search box and category chips (the categories come from Odoo).
 * `onPick(product)` fires on a click; `selected` (ids) shows a check; `hide` (ids) leaves products out.
 */
export default function ProductSearch({ onPick, selected = [], hide = [], height = 'max-h-64', autoFocus = false, testid = 'product-search' }) {
  const [products, setProducts] = useState(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  useEffect(() => { api.get('/products').then(({ data }) => setProducts(data.products || [])).catch(() => setProducts([])); }, []);

  const cats = useMemo(() => {
    const n = {};
    (products || []).forEach((p) => { const c = p.category || 'Other'; n[c] = (n[c] || 0) + 1; });
    return Object.entries(n).sort((a, b) => a[0].localeCompare(b[0]));
  }, [products]);

  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (products || []).filter((p) => !hide.includes(p.odoo_id))
      .filter((p) => !cat || (p.category || 'Other') === cat)
      .filter((p) => { const hay = `${p.name} ${p.code || ''} ${p.category || ''} ${p.description || ''}`.toLowerCase(); return words.every((w) => hay.includes(w)); });
  }, [products, q, cat, hide]);

  return (
    <div className="rounded-2xl bg-zinc-50 vdc-soft-panel p-2 w-full min-w-0 max-w-full overflow-hidden" data-testid={testid}>
      <div className="flex items-center gap-2 rounded-xl bg-white px-2.5 h-9">
        <MagnifyingGlass className="w-4 h-4 text-zinc-400 shrink-0" />
        <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus={autoFocus}
          placeholder={products && products.length ? `Search ${products.length} products — name, code, category…` : 'No products yet — sync Odoo first'}
          className="flex-1 min-w-0 bg-transparent text-[13px] outline-none" data-testid={`${testid}-q`} />
        <BrandMark brand="odoo" className="w-3.5 h-3.5 shrink-0" />
      </div>
      {cats.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto py-2 px-0.5 min-w-0 max-w-full nx-scroll-x" data-testid={`${testid}-cats`}>
          <button type="button" onClick={() => setCat('')}
            className={`h-7 px-2.5 rounded-full text-[12px] whitespace-nowrap ${!cat ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-600 hover:bg-zinc-100'}`}>All</button>
          {cats.map(([c, n]) => (
            <button key={c} type="button" onClick={() => setCat(c === cat ? '' : c)}
              className={`h-7 px-2.5 rounded-full text-[12px] whitespace-nowrap ${cat === c ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-600 hover:bg-zinc-100'}`}>
              {c.split(' / ').pop()} <span className="opacity-60">{n}</span>
            </button>
          ))}
        </div>
      )}
      <ul className={`${height} overflow-y-auto space-y-0.5 ${cats.length > 1 ? '' : 'mt-2'}`}>
        {products === null && <li className="h-9 rounded-xl clara-skel" />}
        {products && shown.length === 0 && <li className="px-3 py-3 text-[12.5px] text-zinc-500">Nothing found{q ? ` for “${q}”` : ''}.</li>}
        {shown.map((p) => {
          const on = selected.includes(p.odoo_id);
          return (
            <li key={p.odoo_id}>
              <button type="button" onClick={() => onPick(p)} data-testid={`${testid}-item-${p.odoo_id}`}
                className={`w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-left ${on ? 'bg-[#7380b6]/10' : 'hover:bg-white'}`}>
                <span className="flex-1 min-w-0">
                  <span className="block text-[13px] text-zinc-900 truncate">{p.name}{p.code ? <span className="text-zinc-400"> [{p.code}]</span> : null}</span>
                  {p.category && <span className="block text-[11px] text-zinc-400 truncate">{p.category}</span>}
                </span>
                <span className="text-[12px] text-zinc-500 tabular-nums shrink-0">{eur(p.price)}</span>
                {on && <Check className="w-4 h-4 text-[#5f6ca3] shrink-0" />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { X } from '../lib/icons';
import BrandMark from './BrandMark';
import ProductSearch from './ProductSearch';

const eur = (n) => new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' }).format(n || 0);

/* Products from Odoo with a quantity each: [{ odoo_id, name, qty, price }]. */
export default function ProductPicker({ value = [], onChange, testid = 'products' }) {
  const [products, setProducts] = useState([]);
  const [open, setOpen] = useState(false);
  useEffect(() => { api.get('/products').then(({ data }) => setProducts(data.products || [])).catch(() => {}); }, []);
  const total = value.reduce((s, v) => s + (Number(v.price) || 0) * (Number(v.qty) || 0), 0);
  return (
    <div className="rounded-2xl bg-zinc-50 vdc-soft-panel p-2.5" data-testid={testid}>
      {value.length > 0 && (
        <ul className="mb-2 space-y-1">
          {value.map((v, i) => (
            <li key={v.odoo_id} className="flex items-center gap-2 rounded-xl bg-white px-2.5 py-1.5">
              <span className="flex-1 min-w-0 truncate text-[13px] text-zinc-800">{v.name}</span>
              <span className="text-[11.5px] text-zinc-400 tabular-nums">{eur(v.price)}</span>
              <input type="number" min="0.01" step="any" value={v.qty} aria-label="Quantity"
                onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))}
                className="w-16 h-8 rounded-lg bg-zinc-100 px-2 text-[13px] text-right tabular-nums" />
              <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="text-zinc-400 hover:text-zinc-700" aria-label="Remove"><X className="w-3.5 h-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setOpen(!open)} data-testid={`${testid}-add`}
          className="h-9 flex-1 rounded-xl bg-white text-[13px] text-zinc-500 px-2.5 flex items-center gap-2 hover:text-zinc-800">
          <BrandMark brand="odoo" className="w-3.5 h-3.5" />
          <span className="flex-1 text-left truncate">{open ? 'Close the product list' : products.length ? 'Add a product from Odoo — search or pick a category' : 'No products yet — sync Odoo first'}</span>
        </button>
        {value.length > 0 && <span className="text-[12px] text-zinc-500 tabular-nums px-1">{eur(total)} excl. VAT</span>}
      </div>
      {open && (
        <div className="mt-2">
          <ProductSearch hide={value.map((v) => v.odoo_id)} autoFocus testid={`${testid}-search`}
            onPick={(p) => onChange([...value, { odoo_id: p.odoo_id, name: p.name, qty: 1, price: p.price }])} />
        </div>
      )}
    </div>
  );
}

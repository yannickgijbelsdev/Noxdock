import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Select, SelectContent, SelectItem, SelectTrigger } from './ui/select';
import { api, errText } from '../lib/api';
import { ClipboardText } from '../lib/icons';

/*
 * "Template" next to every message box: pick a ready-made answer, Noxdock fills in the variables from what you are
 * working on (ticket, customer, order, quote, invoice). Empty variables are named, so you can fill them in by hand.
 */
export default function TemplatePicker({ use, context, onPick, className = '' }) {
  const [rows, setRows] = useState([]);
  useEffect(() => { api.get('/templates', { params: { use } }).then(({ data }) => setRows(data.templates)).catch(() => {}); }, [use]);
  if (!rows.length) return null;
  const pick = async (id) => {
    try {
      const { data } = await api.post(`/templates/${id}/render`, context || {});
      onPick(data.text, data.subject);
      if (data.missing.length) toast.warning(`Fill in yourself: ${data.missing.map((m) => `{{${m}}}`).join(', ')}`, { duration: 8000 });
    } catch (e) { toast.error(errText(e)); }
  };
  return (
    <Select value="" onValueChange={pick}>
      <SelectTrigger className={`h-9 w-auto min-w-[150px] rounded-full bg-white border-0 text-[12.5px] text-zinc-600 gap-1.5 ${className}`} data-testid={`template-${use}`}>
        <ClipboardText className="w-4 h-4" /><span>Template</span>
      </SelectTrigger>
      <SelectContent>{rows.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
    </Select>
  );
}

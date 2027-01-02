/* What an AI wrote, with its headings, lists, tables and bold words. Only ever text: no HTML of its own, no pictures, and links only to https. */
const PART = /(\*\*[^*\n]+\*\*|\*[^*\s](?:[^*\n]*[^*\s])?\*|`[^`\n]+`|\[[^\]\n]+\]\(https:\/\/[^\s)]+\)|https:\/\/[^\s<>()]+[^\s<>().,;:!?])/g;
const inline = (text) => text.split(PART).map((p, i) => {
  if (i % 2 === 0) return p;
  if (p.startsWith('**')) return <strong key={i} className="font-semibold">{p.slice(2, -2)}</strong>;
  if (p.startsWith('*')) return <em key={i}>{p.slice(1, -1)}</em>;
  if (p.startsWith('`')) return <code key={i} className="px-1 rounded bg-zinc-100 text-[0.92em] font-mono">{p.slice(1, -1)}</code>;
  const m = p.match(/^\[([^\]]+)\]\((.+)\)$/);
  return <a key={i} href={m ? m[2] : p} target="_blank" rel="noopener noreferrer" className="text-[#5f6ca3] underline break-all">{m ? m[1] : p}</a>;
});
const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export default function Answer({ text, className = '' }) {
  const lines = String(text || '').split('\n'), out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], k = out.length;
    if (!l.trim() || /^\s*([-*_])\1{2,}\s*$/.test(l)) continue;
    if (l.trim().startsWith('```')) {
      const code = [];
      while (++i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i]);
      out.push(<pre key={k} className="p-3 rounded-xl bg-zinc-100 text-[12px] font-mono whitespace-pre-wrap break-words">{code.join('\n')}</pre>);
    } else if (/^#{1,6}\s/.test(l)) out.push(<p key={k} className="font-semibold text-zinc-900">{inline(l.replace(/^#+\s+/, '').replace(/\*\*/g, ''))}</p>);
    else if (l.includes('|') && /^\s*\|?[\s:|-]*-{2,}[\s:|-]*$/.test(lines[i + 1] || '')) {
      const head = cells(l), rows = [];
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) rows.push(cells(lines[i]));
      i--;
      out.push(<div key={k} className="overflow-x-auto"><table className="text-left text-[13px]"><thead><tr>{head.map((c, n) => <th key={n} className="pr-5 py-1 font-semibold border-b border-zinc-200">{inline(c)}</th>)}</tr></thead>
        <tbody>{rows.map((r, n) => <tr key={n}>{head.map((_, j) => <td key={j} className="pr-5 py-1 align-top border-b border-zinc-100">{inline(r[j] || '')}</td>)}</tr>)}</tbody></table></div>);
    } else if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
      const items = [];
      for (; i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i]); i++) { const m = lines[i].match(/^(\s*)([-*•]|\d+[.)])\s+(.*)$/); items.push([m[1].length > 1, /\d/.test(m[2]) ? m[2] : '•', m[3]]); }
      i--;
      out.push(<ul key={k} className="space-y-1">{items.map(([deep, mark, t], n) => <li key={n} className={`flex gap-2 ${deep ? 'pl-5' : ''}`}><span className="shrink-0 min-w-[14px] text-zinc-500 tabular-nums">{mark}</span><span className="min-w-0">{inline(t)}</span></li>)}</ul>);
    } else {
      const p = [l];
      while (i + 1 < lines.length && lines[i + 1].trim() && !/^\s*([-*•]\s|\d+[.)]\s|#{1,6}\s|```)/.test(lines[i + 1]) && !lines[i + 1].includes('|')) p.push(lines[++i]);
      out.push(<p key={k} className="whitespace-pre-wrap">{inline(p.join('\n'))}</p>);
    }
  }
  return <div className={`space-y-2.5 break-words ${className}`}>{out}</div>;
}

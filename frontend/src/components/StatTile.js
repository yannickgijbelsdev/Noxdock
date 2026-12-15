/*
 * The soft tile used inside cards across VDC (same as the dashboard's Deploys card):
 * small icon + label on top, a big value, an optional line under it.
 */
const VALUE_TONE = {
  ok: 'text-emerald-600', warn: 'text-orange-600', danger: 'text-red-600', info: 'text-[#5f6ca3]', muted: 'text-zinc-400', default: 'text-zinc-900',
};

export default function StatTile({ icon: Icon, label, value, sub, tone = 'default', spin, onClick, testid, title, children, className = '' }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} title={title} data-testid={testid} data-tile-click={onClick ? '' : undefined}
      className={`rounded-2xl bg-zinc-50 vdc-soft-panel p-3.5 min-w-0 text-left ${onClick ? 'hover:bg-zinc-100 transition-colors' : ''} ${className}`}>
      <div className="flex items-center gap-1.5 text-[11.5px] text-zinc-500">
        {Icon && <Icon className={`w-3.5 h-3.5 flex-shrink-0 ${spin ? 'animate-spin' : ''}`} />}
        <span className="truncate">{label}</span>
      </div>
      <p className={`mt-1 text-[17px] leading-tight font-bold tracking-tight truncate tabular-nums ${VALUE_TONE[tone] || VALUE_TONE.default}`}>{value}</p>
      {sub && <p className="mt-0.5 text-[11.5px] text-zinc-400 truncate">{sub}</p>}
      {children}
    </Tag>
  );
}

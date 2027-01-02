import { PLATFORM_LABEL, STATUS_LABEL, STATUS_TONE } from '../lib/api';

/* Small shared pieces, same shapes as in VDC. */
export const card = 'bg-white rounded-[28px] clara-soft p-5';
export const softBtn = 'h-10 px-4 rounded-full bg-white clara-soft text-[13px] text-zinc-700 hover:bg-zinc-50 inline-flex items-center gap-2 disabled:opacity-50';
export const primary = 'h-10 px-4 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-[13px] font-medium inline-flex items-center gap-2 disabled:opacity-50';
export const ghostBtn = 'h-10 px-3.5 rounded-full text-[13px] text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 inline-flex items-center gap-2 disabled:opacity-50';
export const iconBtn = 'w-9 h-9 shrink-0 rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 inline-flex items-center justify-center disabled:opacity-50';
export const field = 'h-10 rounded-2xl bg-zinc-100 px-4 text-[13px] text-zinc-800 placeholder:text-zinc-400 outline-none focus:ring-1 focus:ring-[#7380b6] w-full';

export function Pill({ children, tone = 'zinc', className = '' }) {
  const t = { zinc: 'bg-zinc-200/70 text-zinc-600', green: 'bg-emerald-500/[0.12] text-emerald-700', red: 'bg-red-500/[0.12] text-red-700',
    amber: 'bg-amber-500/15 text-amber-700', blue: 'bg-[#7380b6]/[0.12] text-[#4f5c95]', sky: 'bg-sky-500/[0.12] text-sky-700', violet: 'bg-violet-500/[0.12] text-violet-700' }[tone];
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${t} ${className}`}>{children}</span>;
}

export function StatusPill({ status }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${STATUS_TONE[status] || ''}`}>{STATUS_LABEL[status] || status}</span>;
}

const PLATFORM_TONE = { clara: 'blue', campaigns: 'sky', frames: 'violet', vdc: 'zinc', email: 'violet' };
export function PlatformPill({ platform, name }) {
  if (!platform && !name) return null;
  return <Pill tone={PLATFORM_TONE[platform] || 'zinc'}>{PLATFORM_LABEL[platform] || name || platform}</Pill>;
}

export function Avatar({ name, color, size = 'w-8 h-8 text-[12px]', src }) {
  if (src) return <img src={src} alt="" className={`${size} shrink-0 rounded-full object-cover bg-zinc-100`} />;
  return (
    <span className={`${size} shrink-0 rounded-full flex items-center justify-center text-white font-semibold`} style={{ background: color || '#7380b6' }}>
      {(name || '?').trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function Empty({ icon: Icon, title, text }) {
  return (
    <div className="py-14 text-center">
      {Icon && <Icon className="w-8 h-8 mx-auto text-zinc-300" />}
      <p className="mt-3 text-[14px] font-medium text-zinc-700">{title}</p>
      {text && <p className="mt-1 text-[12.5px] text-zinc-400 max-w-sm mx-auto">{text}</p>}
    </div>
  );
}

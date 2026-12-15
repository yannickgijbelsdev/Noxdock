/* eslint-disable */
import { Fragment } from 'react';
import { NavLink } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Tooltip, TooltipTrigger, TooltipContent } from '../ui/tooltip';
import { cn } from '../../lib/utils';
import { RefreshCw } from '../../lib/icons';

/*
 * Floating side navigation used by both the network and the site workspace.
 *
 * groups:  array of item arrays, rendered with a small divider in between
 * item:    { key, label, icon, to?, end?, onClick?, active, badge?, disabled?, testId? }
 * top:     element rendered above the first group (logo / switcher)
 * layoutId lets the active pill glide between items.
 */
export default function FloatingRail({ groups = [], top, layoutId = 'rail-active', className }) {
  const visibleGroups = groups.filter((g) => g && g.length);

  return (
    <aside
      className={cn(
        'hidden lg:flex fixed left-6 top-0 bottom-0 my-auto h-fit z-[60] w-16 rounded-[32px] clara-rail',
        'max-h-[calc(100dvh-48px)] flex-col items-center gap-0.5 px-2.5 py-3 overflow-y-auto overflow-x-hidden scrollbar-hide',
        className
      )}
      data-testid="floating-rail"
    >
      {top && <div className="mb-2 flex justify-center">{top}</div>}

      {visibleGroups.map((group, gi) => (
        <Fragment key={gi}>
          {gi > 0 && <span className="my-1.5 h-px w-5 shrink-0 bg-zinc-200" />}
          {group.map((item) => (
            <RailItem key={item.key} item={item} layoutId={layoutId} />
          ))}
        </Fragment>
      ))}
    </aside>
  );
}

const BADGE_TONE = { brand: 'bg-[#7380b6]', warn: 'bg-orange-500', danger: 'bg-red-500' };

function RailItem({ item, layoutId }) {
  const Icon = item.icon;
  const base = 'relative w-[42px] h-[42px] shrink-0 rounded-full flex items-center justify-center transition-colors duration-200';
  const tone = item.active ? 'text-white is-active' : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100';

  const inner = (
    <>
      {item.active && (
        <motion.span
          layoutId={layoutId}
          className="absolute inset-0 rounded-full bg-slate-900 shadow-lg shadow-slate-900/25 clara-rail-pill"
          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
        />
      )}
      <Icon className="relative w-[19px] h-[19px]" strokeWidth={1.8} />
      {item.badge > 0 && (
        <span className={`absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white clara-rail-badge ${BADGE_TONE[item.badgeTone] || BADGE_TONE.brand}`}
          data-testid={item.testId ? `${item.testId}-badge` : undefined}>
          {item.badge > 99 ? '99+' : item.badge}
        </span>
      )}
      {!item.badge && item.alert && (
        <span className={`absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-white clara-rail-badge ${BADGE_TONE[item.badgeTone] || BADGE_TONE.warn}`} />
      )}
      {item.busy && (
        <span className="absolute -bottom-0.5 -right-0.5 w-[17px] h-[17px] rounded-full bg-white text-[#5f6ca3] flex items-center justify-center ring-2 ring-white shadow-sm clara-rail-busy"
          data-testid={item.testId ? `${item.testId}-busy` : undefined}>
          <RefreshCw weight="bold" className="w-[11px] h-[11px] animate-spin" />
        </span>
      )}
    </>
  );

  let trigger;
  if (item.disabled) {
    trigger = (
      <span className={cn(base, 'opacity-25 cursor-not-allowed text-zinc-500')} aria-disabled="true" data-testid={item.testId}>
        <Icon className="w-[19px] h-[19px]" strokeWidth={1.8} />
      </span>
    );
  } else if (item.to) {
    trigger = (
      <NavLink to={item.to} end={item.end} onClick={item.onClick} aria-label={item.label} className={cn(base, tone)} data-testid={item.testId}>
        {inner}
      </NavLink>
    );
  } else {
    trigger = (
      <button type="button" onClick={item.onClick} aria-label={item.label} className={cn(base, tone)} data-testid={item.testId}>
        {inner}
      </button>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={14} className="z-[90] rounded-xl px-3 py-1.5 text-[13px] font-semibold clara-tip">
        {item.disabled ? `${item.label} (no license)` : item.label}
        {!item.disabled && item.hint ? <span className="block text-[11.5px] font-medium opacity-70">{item.hint}</span> : (!item.disabled && item.badge > 0 ? ` (${item.badge})` : '')}
      </TooltipContent>
    </Tooltip>
  );
}

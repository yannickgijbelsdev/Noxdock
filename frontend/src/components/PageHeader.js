import React from 'react';

/**
 * PageHeader — Clara-style minimal page header: title on the left, optional
 * actions on the right. The `help` prop is still accepted (pages pass it) but
 * no longer rendered.
 */
// eslint-disable-next-line no-unused-vars
export default function PageHeader({ title, subtitle, help, actions, testid = 'page-header' }) {
  return (
    <div className="flex items-start justify-between mb-7 gap-4 flex-wrap" data-testid={testid}>
      <div className="min-w-0">
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 truncate">
          {title}
        </h1>
        {subtitle && <p className="text-sm text-slate-500 mt-1">{subtitle}</p>}
      </div>
      {actions ? <div className="flex items-center gap-2 flex-wrap min-w-0">{actions}</div> : null}
    </div>
  );
}

import React, { useState } from 'react';
import { Sparkles } from '../lib/icons';

/*
 * The logo of the service a thing belongs to, next to everything that is Odoo or Claude.
 * The files live in /public/brand: odoo-mark.png and odoo.png (Odoo's own logo), claude.svg (Claude's
 * logo — put the official file from Anthropic there). Without a file a neutral sparkle is shown.
 */
const SRC = { odoo: '/brand/odoo-mark.png', 'odoo-word': '/brand/odoo.png', claude: '/brand/claude.svg' };
const NAME = { odoo: 'Odoo', 'odoo-word': 'Odoo', claude: 'Claude' };

export default function BrandMark({ brand, className = 'w-4 h-4', title }) {
  const [missing, setMissing] = useState(false);
  if (missing) return <Sparkles className={`${className} text-[#c96442]`} aria-label={NAME[brand]} />;
  return <img src={SRC[brand]} alt={NAME[brand]} title={title || NAME[brand]} className={`${className} object-contain shrink-0`}
    draggable="false" onError={() => setMissing(true)} data-brand={brand} />;
}

/* A small "Odoo" / "Claude" label with its logo, for buttons, pills and headings. */
export function BrandTag({ brand, children, className = '' }) {
  return <span className={`inline-flex items-center gap-1.5 ${className}`}><BrandMark brand={brand} className="w-3.5 h-3.5" />{children ?? NAME[brand]}</span>;
}

/* Drop-in icons (same props as the other icons) for places that take an icon component. */
export const ClaudeIcon = ({ className = 'w-4 h-4' }) => <BrandMark brand="claude" className={className} />;
export const OdooIcon = ({ className = 'w-4 h-4' }) => <BrandMark brand="odoo" className={className} />;

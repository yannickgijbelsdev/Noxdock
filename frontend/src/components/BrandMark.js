import React, { useState } from 'react';
import { Sparkles } from '../lib/icons';

/*
 * The logo of the service a thing belongs to, next to everything that is Odoo or Claude.
 * The files live in /public/brand: odoo-mark.png and odoo.png (Odoo's own logo), claude-mark.png and
 * claude.png (Claude's logo). Without a file a neutral sparkle is shown.
 */
const SRC = { cloudflare: '/brand/cloudflare.png', openai: '/brand/openai-mark.svg', copilot: '/brand/copilot-mark.svg', odoo: '/brand/odoo-mark.png', 'odoo-word': '/brand/odoo.png', claude: '/brand/claude-mark.png', 'claude-word': '/brand/claude.png',
  microsoft: '/brand/microsoft-mark.png', 'microsoft-word': '/brand/microsoft.png', xink: '/brand/xink-mark.png', 'xink-word': '/brand/xink.png' };
const NAME = { cloudflare: 'Cloudflare', openai: 'ChatGPT', copilot: 'Copilot', odoo: 'Odoo', 'odoo-word': 'Odoo', claude: 'Claude', 'claude-word': 'Claude', microsoft: 'Microsoft', 'microsoft-word': 'Microsoft', xink: 'Xink', 'xink-word': 'Xink' };

export default function BrandMark({ brand, className = 'w-4 h-4', title }) {
  const [missing, setMissing] = useState(false);
  if (missing) return <Sparkles className={`${className} text-[#c96442]`} aria-label={NAME[brand]} />;
  return <img src={SRC[brand]} alt={NAME[brand]} title={title || NAME[brand]} className={`${className} object-contain shrink-0${(brand === 'openai' || String(brand).startsWith('xink')) ? ' nx-logo' : ''}`}
    draggable="false" onError={() => setMissing(true)} data-brand={brand} />;
}

/* A small "Odoo" / "Claude" label with its logo, for buttons, pills and headings. */
export function BrandTag({ brand, children, className = '' }) {
  return <span className={`inline-flex items-center gap-1.5 ${className}`}><BrandMark brand={brand} className="w-3.5 h-3.5" />{children ?? NAME[brand]}</span>;
}

/* Drop-in icons (same props as the other icons) for places that take an icon component. */
export const ClaudeIcon = ({ className = 'w-4 h-4' }) => <BrandMark brand="claude" className={className} />;
export const OdooIcon = ({ className = 'w-4 h-4' }) => <BrandMark brand="odoo" className={className} />;

/* A menu icon with a small brand mark in its corner (like Windows Sessions in VDC): the page works with that service. */
export function withBrandBadge(Icon, brand) {
  const many = [].concat(brand);
  const Badged = ({ className = 'w-[19px] h-[19px]', ...rest }) => (
    <span className={`relative inline-flex ${className.replace(/\btext-\S+/g, '')}`}>
      <Icon className={`w-full h-full${many.length > 1 ? ' -translate-y-[3px]' : ''}`} {...rest} />
      {/* one mark in the corner, several in a half moon along the lower edge of the round button. Always on white: the mark of OpenAI is black */}
      {many.map((b, i) => {
        const a = ((i - (many.length - 1) / 2) * 47 * Math.PI) / 180;
        return (
          <span key={b} className={`absolute w-[13px] h-[13px] rounded-full ring-1 ring-black/10 flex items-center justify-center shadow-sm ${many.length > 1 ? 'left-1/2 top-1/2' : '-right-1.5 -bottom-1.5'}`}
            style={{ background: '#fff', ...(many.length > 1 ? { transform: `translate(calc(-50% + ${(Math.sin(a) * 19).toFixed(1)}px), calc(-50% + ${(Math.cos(a) * 19).toFixed(1)}px))` } : {}) }}>
            <img src={SRC[b]} alt="" className="w-[9.5px] h-[9.5px] object-contain" draggable="false" />
          </span>);
      })}
    </span>
  );
  Badged.displayName = `${Icon.displayName || 'Icon'}With${many.join('')}`;
  return Badged;
}

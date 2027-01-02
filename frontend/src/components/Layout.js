import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { api, errText } from '../lib/api';
import { NavLink, useNavigate, useLocation, Outlet } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import {
  Home, Ticket, MessageCircle, Megaphone, Users, Plug, History, Settings, LogOut, Menu, X, Sun, Moon, SunMoon, KeyRound, RefreshCw, ListChecks, Camera, Vault, AddressBook, Receipt,
  Package, Clock, Printer, Office, LockKey, Loader2, ExternalLink as ArrowSquareOut, ChevronDown,
} from '../lib/icons';
import { DropdownMenuItem, DropdownMenuSeparator } from './ui/dropdown-menu';
import { TooltipProvider } from './ui/tooltip';
import FloatingRail from './shell/FloatingRail';
import ProfileDock from './shell/ProfileDock';
import TopLoadingBar from './TopLoadingBar';
import useNavStatus from './shell/useNavStatus';
import PresenceMenu, { PresenceHost, usePresence } from './Presence';
import { shownStatus } from './shell/KoodhStatus';
import KoodhQueueBar from './shell/KoodhQueueBar';
import TeamCallLayer from './TeamCallLayer';
import LiveLayer from './LiveLayer';
import { LateBar } from './LateInvoices';
import { LateFeed } from '../lib/late';
import PasswordDialog from './PasswordDialog';
import { withBrandBadge } from './BrandMark';
import { connect, disconnect, useQueue, useLive } from '../lib/live';
import { useTheme, setMode, nextChange, formatTime } from '../lib/theme';
import OrderBubble from './OrderBubble';
import OdooBubble from './OdooBubble';
import ClockReminder, { SignOutDialog } from './ClockReminder';
import { PrintResults } from './PrintButton';

/*
 * App shell — exactly VDC's (and Clara's): floating rail on the left, transparent top bar with the
 * logo lockup, profile dock bottom-right, light/dark/auto theme.
 */
const mainNav = [
  { to: '/', label: 'Queue', icon: Home, end: true },
  { to: '/tickets', page: 'tickets', label: 'Tickets', icon: Ticket },
  { to: '/orders', page: 'orders', label: 'Orders', icon: Package },
  { to: '/live', page: 'live', label: 'Live chats & calls', icon: MessageCircle },
  { to: '/tasks', page: 'tasks', label: 'Tasks', icon: ListChecks },
  { to: '/clock', label: 'Time clock', icon: Clock },
  { to: '/office', page: ['agent', 'flows'], label: 'Office', icon: withBrandBadge(Office, ['claude', 'openai', 'copilot']) },
  { to: '/vault', page: 'vault', label: 'Passwords', icon: Vault },
  { to: '/customers', page: 'customers', label: 'Customers', icon: withBrandBadge(AddressBook, 'odoo') },
  { to: '/billing', page: 'billing', label: 'Billing', icon: withBrandBadge(Receipt, 'odoo') },
  { to: '/printers', label: 'Printers', icon: Printer },
  { to: '/announcements', page: 'announcements', label: 'Announcements', icon: Megaphone },
];
const adminNav = [
  { to: '/staff', label: 'Koodh Support staff', icon: Users },
  { to: '/platforms', label: 'Platforms', icon: Plug },
  { to: '/audit', label: 'Audit log', icon: History },
  { to: '/settings', label: 'Settings', icon: Settings },
  { to: '/manager', label: 'Manager settings', icon: LockKey, manager: true },
];
const THEME_LABEL = { auto: 'Auto', light: 'Light', dark: 'Dark' };
const isActive = (pathname, item) => (item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(item.to + '/'));

const APP_TILE = { clara: ['C', '#004cb4'], campaigns: ['CC', '#0284c7'], frames: ['CF', '#7380b6'], vdc: ['V', '#18181b'] };

/* The Noxdock tile at the top of the rail opens the app menu: Clara and Clara Campaigns open with your Noxdock login
   (your own account, linked in Team). */
function LogoTile() {
  const [open, setOpen] = useState(false);
  const [apps, setApps] = useState(null);
  const [busy, setBusy] = useState('');
  const box = useRef(null);
  const menu = useRef(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const navigate = useNavigate();
  useEffect(() => {
    if (!open) return undefined;
    const r = box.current?.getBoundingClientRect();
    if (r) setPos({ left: r.right + 12, top: r.top });
    api.get('/me/apps').then(({ data }) => setApps(data.apps)).catch(() => setApps([]));
    const off = (e) => { if (box.current && !box.current.contains(e.target) && !(menu.current && menu.current.contains(e.target))) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  const go = async (a) => {
    if (!a.sso) {
      if (a.url) window.open(a.url, '_blank', 'noopener,noreferrer');
      setOpen(false);
      return;
    }
    const w = window.open('about:blank', '_blank');       // opened now, inside the click, so no pop-up blocker
    setBusy(a.id);
    try {
      const { data } = await api.post(`/me/apps/${a.id}/open`);
      if (w) { w.opener = null; w.location.href = data.url; } else window.location.href = data.url;
      setOpen(false);
    } catch (e) { if (w) w.close(); toast.error(errText(e)); } finally { setBusy(''); }
  };
  return (
    <div className="relative" ref={box}>
      <button type="button" onClick={() => setOpen(!open)} title="Apps" aria-haspopup="menu" aria-expanded={open}
        className="relative w-[46px] h-[46px] rounded-[15px] flex items-center justify-center bg-white clara-logo-tile hover:scale-[1.04] transition-transform" data-testid="rail-logo">
        <img src="/brand/noxdock-mark.png" alt="Noxdock" className="w-[20px] h-[24px] object-contain" draggable="false" />
        <span className="absolute -bottom-1 -right-1 w-[18px] h-[18px] rounded-full bg-zinc-900 ring-2 ring-white flex items-center justify-center" aria-hidden="true">
          <ChevronDown className={`w-2.5 h-2.5 text-white transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open && createPortal(
        <div role="menu" ref={menu} style={{ position: 'fixed', left: pos.left, top: pos.top }} className="z-[200] w-[290px] rounded-[22px] bg-white clara-soft shadow-[0_24px_60px_rgba(15,23,42,0.22)] p-2" data-testid="app-menu">
          <p className="px-2.5 pt-1 pb-2 text-[11.5px] text-zinc-500">Open with your Noxdock login</p>
          <div className="flex items-center gap-3 px-2.5 py-2 rounded-xl bg-zinc-50">
            <span className="w-8 h-8 rounded-[10px] bg-white ring-1 ring-zinc-200 flex items-center justify-center"><img src="/brand/noxdock-mark.png" alt="" className="w-3.5 h-4 object-contain" /></span>
            <span className="flex-1 text-[13px] font-medium text-zinc-900">Noxdock</span><span className="text-[11px] text-zinc-400">here</span>
          </div>
          {apps === null ? <div className="h-24 rounded-xl clara-skel mt-1" /> : apps.map((a) => {
            const [letter, color] = APP_TILE[a.id] || [a.name.charAt(0), '#7380b6'];
            return (
              <button key={a.id} type="button" role="menuitem" onClick={() => go(a)} disabled={!!busy} data-testid={`app-${a.id}`}
                className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left hover:bg-zinc-100 disabled:opacity-60">
                <span className="w-8 h-8 rounded-[10px] text-white text-[11px] font-bold flex items-center justify-center ring-1 ring-white/15" style={{ background: color }}>{letter}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[13px] font-medium text-zinc-900">{a.name}</span>
                  <span className="block text-[11px] text-zinc-500 truncate">{a.sso ? a.account : 'Not linked — link your account under staff'}</span>
                </span>
                {busy === a.id ? <Loader2 className="w-4 h-4 animate-spin text-zinc-400" /> : <ArrowSquareOut className="w-4 h-4 text-zinc-400" />}
              </button>
            );
          })}
          {apps && apps.some((a) => !a.linked && a.id !== 'vdc') && (
            <button type="button" className="w-full text-left px-2.5 pt-2 pb-1 text-[11.5px] text-[#5f6ca3] hover:underline" onClick={() => { setOpen(false); navigate('/staff'); }}>
              Link your accounts in Koodh Support staff →</button>
          )}
        </div>, document.body)}
    </div>
  );
}

export default function Layout() {
  const { staff, setStaff, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [theme, , themeMode] = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const photoInput = useRef(null);
  const removePhoto = async () => {
    try { await api.delete('/me/avatar'); setStaff((x) => ({ ...x, avatar: null })); toast.success('Photo removed everywhere'); } catch (err) { toast.error(errText(err)); }
  };
  const [presence, , auto] = usePresence();
  const shown = shownStatus(presence.status, auto);
  const [routeLoading, setRouteLoading] = useState(false);
  const { online } = useQueue();

  useEffect(() => { connect(); return () => disconnect(); }, []);
  // Opening or refreshing Noxdock syncs Odoo in the background (at most once a minute); the Odoo bubble shows it.
  useEffect(() => { api.post('/odoo/refresh').catch(() => {}); }, []);
  useEffect(() => {
    setRouteLoading(true); setMobileOpen(false);
    const t = setTimeout(() => setRouteLoading(false), 920);
    return () => clearTimeout(t);
  }, [location.pathname]);

  const isAdmin = ['owner', 'admin'].includes(staff?.role);
  // only the pages this colleague may open (set per person under Koodh Support staff)
  const mine = mainNav.filter((i) => !i.page || !staff?.pages || [i.page].flat().some((p) => staff.pages.includes(p)));
  const admin = adminNav.filter((i) => !i.manager || staff?.manager);   // Manager settings: only for the Manager
  const nav = isAdmin ? [...mine, ...admin] : mine;
  useLive(useCallback((m) => { if (m.t === 'me.pages') setStaff((s) => (s ? { ...s, pages: m.pages } : s)); }, [setStaff]));
  const whole = /^\/office(\/|$)/.test(location.pathname);   // that page fills the window, under the menu and the bar
  const current = nav.find((i) => isActive(location.pathname, i));
  const navStatus = useNavStatus();
  const ns = (to) => { const x = navStatus[to] || {}; return { badge: x.count || 0, badgeTone: x.tone }; };
  const item = (i) => ({ key: i.to, label: i.label, icon: i.icon, to: i.to, end: i.end, active: isActive(location.pathname, i), ...ns(i.to),
    testId: `nav-${i.label.toLowerCase().replace(/[^a-z]+/g, '-')}` });
  const groups = [mine.map(item), isAdmin ? admin.map(item) : []];

  const cycleTheme = () => setMode(themeMode === 'auto' ? 'light' : themeMode === 'light' ? 'dark' : 'auto');
  const ThemeIcon = themeMode === 'auto' ? SunMoon : themeMode === 'light' ? Sun : Moon;
  const loadBar = useCallback(() => api.get('/queue-bar').then(({ data }) => data), []);
  const [barPulse, setBarPulse] = useState(0);
  useLive(useCallback((m) => { if (m.t === 'queue') setBarPulse((n) => n + 1); }, []));   // sent on every status change
  const signOut = async () => { disconnect(); await logout(); navigate('/login'); };
  const [leaving, setLeaving] = useState(null);     // still clocked in while signing out: ask first
  const askSignOut = async () => {
    try { const { data } = await api.get('/clock/me'); if (data.state !== 'out') { setLeaving(data); return; } } catch { /* sign out anyway */ }
    signOut();
  };

  return (
    <TooltipProvider delayDuration={0}>
      <div className="min-h-screen clara-canvas-bg lg:pl-[104px]" data-testid="layout">
        <TopLoadingBar active={routeLoading} />
        <header className={`h-20 relative z-40 clara-topbar ${whole ? 'pointer-events-none' : ''}`} data-testid="top-navbar">
          <div className="max-w-[1400px] mx-auto px-6 h-full flex items-center gap-3">
            <button onClick={() => setMobileOpen(true)} aria-label="Menu"
              className={`lg:hidden w-9 h-9 flex items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors ${whole ? 'bg-white clara-soft pointer-events-auto' : ''}`}>
              <Menu className="w-5 h-5" />
            </button>
            <button onClick={() => navigate('/')} className={`${whole ? 'hidden' : 'flex'} items-center gap-3 hover:opacity-80 transition-opacity shrink-0`} aria-label="Noxdock — queue">
              <img src="/brand/noxdock.png" alt="Noxdock" className="h-[22px] w-auto object-contain nx-logo" draggable="false" />
            </button>
            {current && !whole && (
              <span className="hidden sm:flex items-center gap-3 ml-3 min-w-0" data-queue-hide>
                <span className="h-1 w-1 rounded-full bg-zinc-300" />
                <span className="truncate text-[15px] font-medium text-zinc-500">{current.label}</span>
              </span>
            )}
            <div className="ml-auto flex items-center gap-2.5">
              {!online && (
                <span className="hidden md:inline-flex items-center gap-1.5 text-[12px] text-amber-700" data-testid="live-offline">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Reconnecting…
                </span>
              )}
            </div>
          </div>
        </header>

        <FloatingRail layoutId="nx-rail-active" top={<LogoTile />} groups={groups} />

        {mobileOpen && <div className="lg:hidden fixed inset-0 bg-black/40 z-[70]" onClick={() => setMobileOpen(false)} />}
        <aside className={`lg:hidden fixed top-0 left-0 h-full z-[80] w-72 bg-white border-r border-zinc-200 transform transition-transform duration-300 ease-in-out ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}>
          <div className="p-5 h-full flex flex-col">
            <div className="flex justify-between items-center mb-6">
              <div className="flex items-center gap-3">
                <img src="/brand/noxdock.png" alt="Noxdock" className="h-5 w-auto nx-logo" draggable="false" />
              </div>
              <button onClick={() => setMobileOpen(false)} className="text-zinc-400 hover:text-zinc-700" aria-label="Close menu"><X className="w-5 h-5" /></button>
            </div>
            <nav className="space-y-1 flex-1 overflow-y-auto">
              {nav.map(({ to, label, icon: Icon, end }) => (
                <NavLink key={to} to={to} end={end}
                  className={({ isActive: a }) => `flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 ${a ? 'bg-[#7380b6]/10 text-[#5f6ca3]' : 'text-zinc-500 hover:text-zinc-800 hover:bg-zinc-50'}`}>
                  <Icon className="w-5 h-5" /><span className="font-medium flex-1">{label}</span>
                  {ns(to).badge > 0 && <span className={`min-w-[20px] h-5 px-1.5 rounded-full text-white text-[11px] font-bold flex items-center justify-center ${ns(to).badgeTone === 'danger' ? 'bg-red-500' : ns(to).badgeTone === 'warn' ? 'bg-orange-500' : 'bg-[#7380b6]'}`}>{ns(to).badge}</span>}
                </NavLink>
              ))}
            </nav>
          </div>
        </aside>

        <main className="pb-28" data-testid="main-content">
          <LateFeed />
          <LateBar floating={whole} />
          <div key={whole ? 'office' : location.pathname} className="max-w-[1400px] mx-auto px-6 pt-2 clara-page-in"><Outlet /></div>
        </main>

        <LiveLayer />
        <ClockReminder />
        <SignOutDialog me={leaving} onClose={() => setLeaving(null)} signOut={signOut} />

        <ProfileDock user={staff} dotClass={shown.dot} label={shown.label} open={menuOpen} onOpenChange={setMenuOpen}>
          <PresenceMenu closeMenu={() => setMenuOpen(false)} />
          <DropdownMenuSeparator className="bg-zinc-100" />
          <div className="px-3 py-2.5 flex items-center gap-3">
            {staff?.avatar ? <img src={staff.avatar} alt="" className="w-10 h-10 rounded-full object-cover" /> : (
              <div className="w-10 h-10 rounded-full flex items-center justify-center text-white font-semibold" style={{ background: staff?.avatar_color || '#0f172a' }}>
                {(staff?.name || 'N').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-medium text-zinc-900 truncate">{staff?.name}</p>
              <p className="text-xs text-zinc-400 truncate">{staff?.email} · {staff?.role}</p>
            </div>
          </div>
          <DropdownMenuSeparator className="bg-zinc-100" />
          <DropdownMenuItem onSelect={(e) => { e.preventDefault(); photoInput.current?.click(); }} className="cursor-pointer rounded-xl text-zinc-600 focus:text-zinc-900 focus:bg-zinc-100" data-testid="change-photo">
            <Camera className="w-4 h-4 mr-2" /><span className="flex-1">Profile photo</span><span className="text-xs text-zinc-400 ml-3">everywhere</span>
          </DropdownMenuItem>
          {staff?.avatar && (
            <DropdownMenuItem onClick={removePhoto} className="cursor-pointer rounded-xl text-zinc-600 focus:text-zinc-900 focus:bg-zinc-100">
              <X className="w-4 h-4 mr-2" /> Remove photo
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => setPwOpen(true)} className="cursor-pointer rounded-xl text-zinc-600 focus:text-zinc-900 focus:bg-zinc-100">
            <KeyRound className="w-4 h-4 mr-2" /> Change password
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={(e) => { e.preventDefault(); cycleTheme(); }} className="cursor-pointer rounded-xl text-zinc-600 focus:text-zinc-900 focus:bg-zinc-100">
            <ThemeIcon className="w-4 h-4 mr-2" /><span className="flex-1">Theme</span>
            <span className="text-xs text-zinc-400 ml-3">{themeMode === 'auto' ? `Auto · ${theme === 'light' ? 'dark' : 'light'} at ${formatTime(nextChange())}` : THEME_LABEL[themeMode]}</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator className="bg-zinc-100" />
          <DropdownMenuItem onClick={askSignOut} data-testid="logout" className="cursor-pointer rounded-xl text-[#7380b6] focus:text-[#5f6ca3] focus:bg-[#7380b6]/10">
            <LogOut className="w-4 h-4 mr-2" /> Sign out
          </DropdownMenuItem>
        </ProfileDock>
        <PasswordDialog open={pwOpen} onOpenChange={setPwOpen} />
        <PresenceHost />
        <div className="fixed right-6 bottom-28 z-[70] flex flex-col items-end gap-3">
          <OrderBubble />
          <OdooBubble />
        </div>
      <TeamCallLayer />
      <PrintResults />
        <input ref={photoInput} type="file" accept="image/*" className="hidden" data-testid="photo-input" onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (!f) return;
          const fd = new FormData(); fd.append('file', f);
          try { const { data } = await api.post('/me/avatar', fd); setStaff((x) => ({ ...x, avatar: data.avatar })); toast.success('Photo changed — Clara, Campaigns and VDC follow'); }
          catch (err) { toast.error(errText(err)); }
        }} />
        <KoodhQueueBar photos pulse={barPulse} load={loadBar} open={(path) => navigate(path === '/' ? '/' : path)} />
      </div>
    </TooltipProvider>
  );
}

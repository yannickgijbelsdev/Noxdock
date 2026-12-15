import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import PageHeader from '../components/PageHeader';
import { card, softBtn, primary, field, Avatar, Empty, Pill } from '../components/bits';
import { PRESENCE } from '../components/Presence';
import { Switch } from '../components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { useConfirm } from '../components/ConfirmDialog';
import { api, ago, errText, PLATFORM_LABEL } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { UserPlus, Users, Plug, Copy, RotateCcw, Megaphone, Plus, History, Search, ShieldOff, Loader2, Check, Link2, Code } from '../lib/icons';

function OnceSecret({ title, value, text, onClose }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-lg rounded-[28px] p-6">
        <DialogHeader><DialogTitle className="font-display text-xl">{title}</DialogTitle><DialogDescription className="text-zinc-500">{text}</DialogDescription></DialogHeader>
        <div className="mt-2 rounded-2xl bg-zinc-100 p-3 font-mono text-[12.5px] break-all select-all" data-testid="once-secret">{value}</div>
        <div className="flex justify-end">
          <button type="button" className={primary} onClick={() => { navigator.clipboard?.writeText(value); setCopied(true); }}>{copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copied ? 'Copied' : 'Copy'}</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ── Koodh Support staff ──────────────────────────────────────────────── */
export function StaffPage() {
  const { staff: me } = useAuth();
  const confirm = useConfirm();
  const [rows, setRows] = useState(null);
  const [inv, setInv] = useState({ open: false, email: '', name: '', role: 'agent' });
  const [link, setLink] = useState('');
  const [acc, setAcc] = useState(null);   // the colleague whose platform accounts you are editing
  const load = useCallback(() => api.get('/staff').then(({ data }) => setRows(data.staff)).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const patch = async (id, body, ok) => { try { await api.patch(`/staff/${id}`, body); if (ok) toast.success(ok); load(); } catch (e) { toast.error(errText(e)); } };
  const invite = async (e) => {
    e.preventDefault();
    try { const { data } = await api.post('/staff/invite', { email: inv.email, name: inv.name, role: inv.role }); setInv({ open: false, email: '', name: '', role: 'agent' }); setLink(data.invite_url); load(); }
    catch (err) { toast.error(errText(err)); }
  };
  const reset2fa = async (s) => {
    if (!(await confirm({ title: `Reset 2FA for ${s.name}?`, description: 'They are signed out everywhere and set 2FA up again at their next sign-in.', confirmLabel: 'Reset 2FA', destructive: true }))) return;
    try { await api.post(`/staff/${s.id}/reset-2fa`); toast.success('2FA reset'); load(); } catch (e) { toast.error(errText(e)); }
  };
  return (
    <div data-testid="staff-page">
      <PageHeader title="Koodh Support staff" subtitle="Who works in Noxdock. Everyone signs in with their own account and 2FA, over KOODH AUTH VPN."
        actions={<button type="button" className={primary} onClick={() => setInv({ ...inv, open: true })} data-testid="invite"><UserPlus className="w-4 h-4" />Invite colleague</button>} />
      <div className={card}>
        {!rows ? <div className="h-40 rounded-2xl clara-skel" /> : rows.length === 0 ? <Empty icon={Users} title="Nobody yet" /> : (
          <ul className="divide-y divide-zinc-100">
            {rows.map((s) => {
              const pr = PRESENCE[s.presence?.status] || PRESENCE.offline;
              return (
                <li key={s.id} className={`py-3 flex items-center gap-3 flex-wrap ${s.disabled ? 'opacity-50' : ''}`}>
                  <span className="relative"><Avatar name={s.name} color={s.avatar_color} size="w-10 h-10 text-[14px]" /><span className={`absolute -right-0.5 -bottom-0.5 w-3 h-3 rounded-full ring-2 ring-white ${pr.dot}`} /></span>
                  <div className="flex-1 min-w-[200px]">
                    <p className="text-[14px] font-medium text-zinc-900">{s.name}{s.id === me?.id ? ' (you)' : ''}</p>
                    <p className="text-[12px] text-zinc-500">{s.email} · {pr.label}{!s.totp_enabled ? ' · 2FA not set up yet' : ''}</p>
                    <div className="mt-1 flex flex-wrap gap-1" data-testid={`links-${s.id}`}>
                      {Object.keys(s.links || {}).map((pid) => <Pill key={pid} tone="blue"><Link2 className="w-3 h-3" />{PLATFORM_LABEL[pid] || pid}</Pill>)}
                      {s.dev_mode && <Pill tone="violet"><Code className="w-3 h-3" />Dev mode</Pill>}
                    </div>
                  </div>
                  {(!s.manager || me?.manager) && <button type="button" className={softBtn} onClick={() => setAcc({ ...s, links: { ...(s.links || {}) } })} data-testid={`accounts-${s.id}`}><Link2 className="w-4 h-4" />Accounts</button>}
                  {s.manager ? <Pill tone="violet" className="h-9 px-4 text-[12.5px]">Manager · can do everything</Pill> : (
                  <Select value={s.role} onValueChange={(v) => patch(s.id, { role: v }, 'Role changed')} disabled={s.id === me?.id}>
                    <SelectTrigger className="h-9 w-[120px] rounded-full bg-zinc-100 border-0 text-[12.5px]"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="agent">Agent</SelectItem><SelectItem value="admin">Admin</SelectItem>{me?.role === 'owner' && <SelectItem value="owner">Owner</SelectItem>}</SelectContent>
                  </Select>)}
                  <div className="flex gap-1" title="Which platforms' customers this colleague serves (none = all)">
                    {['clara', 'campaigns', 'vdc'].map((p) => {
                      const on = (s.platforms || []).includes(p);
                      return <button key={p} type="button" onClick={() => patch(s.id, { platforms: on ? s.platforms.filter((x) => x !== p) : [...(s.platforms || []), p] })}
                        className={`h-8 px-2.5 rounded-full text-[11.5px] ${on ? 'bg-[#7380b6] text-white' : 'bg-zinc-100 text-zinc-500 hover:bg-zinc-200'}`}>{PLATFORM_LABEL[p]}</button>;
                    })}
                  </div>
                  {s.id !== me?.id && !s.manager && <button type="button" className={softBtn} onClick={() => reset2fa(s)}>Reset 2FA</button>}
                  {s.id !== me?.id && !s.manager && <button type="button" className={softBtn} onClick={() => patch(s.id, { disabled: !s.disabled }, s.disabled ? 'Unblocked' : 'Blocked')}><ShieldOff className="w-4 h-4" />{s.disabled ? 'Unblock' : 'Block'}</button>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <Dialog open={inv.open} onOpenChange={(o) => setInv({ ...inv, open: o })}>
        <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-md rounded-[28px] p-6">
          <DialogHeader><DialogTitle className="font-display text-xl">Invite a colleague</DialogTitle><DialogDescription className="text-zinc-500">They get a link (valid 48 hours, only over the VPN) to choose a password and set up 2FA.</DialogDescription></DialogHeader>
          <form onSubmit={invite} className="space-y-3 mt-2">
            <input className={field} value={inv.name} onChange={(e) => setInv({ ...inv, name: e.target.value })} placeholder="Name" required />
            <input className={field} type="email" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} placeholder="name@koodh.com" required />
            <Select value={inv.role} onValueChange={(v) => setInv({ ...inv, role: v })}>
              <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="agent">Agent</SelectItem><SelectItem value="admin">Admin</SelectItem></SelectContent>
            </Select>
            <div className="flex justify-end"><button type="submit" className={primary}><UserPlus className="w-4 h-4" />Make invite link</button></div>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={!!acc} onOpenChange={(o) => !o && setAcc(null)}>
        <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-lg rounded-[28px] p-6">
          <DialogHeader>
            <DialogTitle className="font-display text-xl">{acc?.name} on the platforms</DialogTitle>
            <DialogDescription className="text-zinc-500">The account {acc?.name?.split(' ')[0]} signs in with on each platform. Their status and focus follow them there, and dev mode is set from here.</DialogDescription>
          </DialogHeader>
          {acc && (
            <form className="space-y-3 mt-2" onSubmit={async (e) => {
              e.preventDefault();
              const links = Object.fromEntries(Object.entries(acc.links).filter(([, v]) => v && v.trim()));
              await patch(acc.id, { links, dev_mode: !!acc.dev_mode }, 'Saved — the platforms are updated');
              setAcc(null);
            }}>
              {['clara', 'campaigns', 'vdc'].map((pid) => (
                <label key={pid} className="block">
                  <span className="flex items-center justify-between text-[12px] font-medium text-zinc-500 mb-1 px-1">
                    {PLATFORM_LABEL[pid]}
                    {!acc.links[pid] && <button type="button" className="text-[#5f6ca3] hover:underline" onClick={() => setAcc({ ...acc, links: { ...acc.links, [pid]: acc.email } })}>Use {acc.email}</button>}
                  </span>
                  <input className={field} type="email" value={acc.links[pid] || ''} placeholder="Not linked" data-testid={`link-${pid}`}
                    onChange={(e) => setAcc({ ...acc, links: { ...acc.links, [pid]: e.target.value } })} />
                </label>
              ))}
              <label className="flex items-center gap-3 rounded-2xl bg-zinc-50 vdc-soft-panel px-4 py-3 cursor-pointer">
                <Code className="w-4 h-4 text-zinc-500" />
                <span className="flex-1">
                  <span className="block text-[13px] font-medium text-zinc-800">Dev mode</span>
                  <span className="block text-[11.5px] text-zinc-500">The dev mode button in Clara for this colleague's linked account. No longer set in Clara itself.</span>
                </span>
                <Switch checked={!!acc.dev_mode} onCheckedChange={(v) => setAcc({ ...acc, dev_mode: v })} data-testid="dev-mode" />
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" className={softBtn} onClick={() => setAcc(null)}>Cancel</button>
                <button type="submit" className={primary} data-testid="accounts-save"><Check className="w-4 h-4" />Save</button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <OnceSecret title="Invite link" value={link} onClose={() => setLink('')} text="Send this link to your colleague. It is shown only once and works for 48 hours." />
    </div>
  );
}

/* ── Platforms ────────────────────────────────────────────────────────── */
export function PlatformsPage() {
  const confirm = useConfirm();
  const [rows, setRows] = useState(null);
  const [secret, setSecret] = useState({ value: '', title: '' });
  const [form, setForm] = useState({ id: 'clara', name: 'Clara', base_url: 'https://clr.koodh.com' });
  const load = useCallback(() => api.get('/platforms').then(({ data }) => setRows(data.platforms)).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const add = async (e) => {
    e.preventDefault();
    try { const { data } = await api.post('/platforms', form); setSecret({ value: data.secret, title: `Secret for ${form.name}` }); load(); } catch (err) { toast.error(errText(err)); }
  };
  const syncNow = async (p) => {
    try {
      const { data } = await api.post(`/platforms/${p.id}/sync`);
      if (data.ok) toast.success(`${p.name} is up to date (${data.linked} linked ${data.linked === 1 ? 'colleague' : 'colleagues'})`); else toast.error(data.error);
      load();
    } catch (e) { toast.error(errText(e)); }
  };
  const rotate = async (p) => {
    if (!(await confirm({ title: `New secret for ${p.name}?`, description: `${p.name} stops reaching Noxdock until you put the new secret in its settings (NOXDOCK_SECRET).`, confirmLabel: 'Make new secret', destructive: true }))) return;
    try { const { data } = await api.post(`/platforms/${p.id}/rotate`); setSecret({ value: data.secret, title: `New secret for ${p.name}` }); load(); } catch (e) { toast.error(errText(e)); }
  };
  const presets = { clara: ['Clara', 'https://clr.koodh.com'], campaigns: ['Clara Campaigns', 'https://campaigns.koodh.com'], vdc: ['Koodh VDC', 'https://vdc.koodh.com'] };
  return (
    <div data-testid="platforms-page">
      <PageHeader title="Platforms" subtitle="Clara, Clara Campaigns and VDC connect to Noxdock with a secret of their own." />
      <div className="grid lg:grid-cols-[minmax(0,1fr)_360px] gap-5 items-start">
        <div className={card}>
          {!rows ? <div className="h-32 rounded-2xl clara-skel" /> : rows.length === 0 ? <Empty icon={Plug} title="Nothing connected yet" text="Connect Clara first; the secret goes into Clara's settings." /> : (
            <ul className="divide-y divide-zinc-100">
              {rows.map((p) => (
                <li key={p.id} className="py-3.5 flex items-center gap-3 flex-wrap">
                  <span className="w-10 h-10 rounded-2xl bg-zinc-100 vdc-soft-panel flex items-center justify-center"><Plug className="w-4 h-4 text-zinc-500" /></span>
                  <div className="flex-1 min-w-[200px]">
                    <p className="text-[14px] font-medium text-zinc-900">{p.name} <span className="text-zinc-400 font-normal text-[12px]">· {p.id}</span></p>
                    <p className="text-[12px] text-zinc-500">{p.base_url} · {p.last_seen_at ? `last contact ${ago(p.last_seen_at)}` : 'not heard from yet'}</p>
                    <p className={`text-[11.5px] ${p.last_sync_error ? 'text-amber-700' : 'text-zinc-400'}`} data-testid={`sync-${p.id}`}>
                      {p.last_sync_at ? `Statuses and dev mode sent ${ago(p.last_sync_at)}${p.last_sync_error ? ` — ${p.last_sync_error}` : ''}` : 'Statuses and dev mode not sent yet'}
                    </p>
                  </div>
                  {p.last_seen_at ? <Pill tone="green">Connected</Pill> : <Pill tone="amber">Waiting</Pill>}
                  <Switch checked={p.enabled !== false} onCheckedChange={(v) => api.patch(`/platforms/${p.id}`, { enabled: v }).then(load)} />
                  <button type="button" className={softBtn} onClick={() => syncNow(p)} data-testid={`sync-now-${p.id}`}><RotateCcw className="w-4 h-4" />Sync now</button>
                  <button type="button" className={softBtn} onClick={() => rotate(p)}><RotateCcw className="w-4 h-4" />New secret</button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <form onSubmit={add} className={`${card} space-y-3`}>
          <p className="text-[14px] font-semibold text-zinc-900">Connect a platform</p>
          <Select value={form.id} onValueChange={(v) => setForm({ id: v, name: presets[v][0], base_url: presets[v][1] })}>
            <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(presets).map(([k, [n]]) => <SelectItem key={k} value={k}>{n}</SelectItem>)}</SelectContent>
          </Select>
          <input className={field} value={form.base_url} onChange={(e) => setForm({ ...form, base_url: e.target.value })} placeholder="https://…" />
          <button type="submit" className={`${primary} w-full justify-center`}><Plus className="w-4 h-4" />Connect</button>
          <p className="text-[11.5px] text-zinc-400">You get the secret once. Put it in the platform's settings as NOXDOCK_SECRET (with NOXDOCK_URL=https://noxdock.com).</p>
        </form>
      </div>
      <OnceSecret title={secret.title} value={secret.value} onClose={() => setSecret({ value: '', title: '' })} text="Shown only once. Put it in the platform's settings — never in chat or email." />
    </div>
  );
}

/* ── Announcements ────────────────────────────────────────────────────── */
export function AnnouncementsPage() {
  const [rows, setRows] = useState(null);
  const [f, setF] = useState({ title: '', text: '', style: 'banner', severity: 'info', platforms: ['all'] });
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get('/announcements').then(({ data }) => setRows(data.announcements)).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const add = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await api.post('/announcements', f); setF({ ...f, title: '', text: '' }); toast.success('Announcement is live'); load(); } catch (err) { toast.error(errText(err)); } finally { setBusy(false); }
  };
  const SEV = { info: 'blue', success: 'green', warning: 'amber', maintenance: 'red' };
  return (
    <div data-testid="announcements-page">
      <PageHeader title="Announcements" subtitle="Messages to every customer of Clara, Clara Campaigns or VDC — a banner, a popup or on the login page." />
      <div className="grid lg:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
        <div className={card}>
          {!rows ? <div className="h-32 rounded-2xl clara-skel" /> : rows.length === 0 ? <Empty icon={Megaphone} title="No announcements" /> : (
            <ul className="divide-y divide-zinc-100">
              {rows.map((a) => (
                <li key={a.id} className={`py-3 flex items-start gap-3 ${a.active ? '' : 'opacity-55'}`}>
                  <Megaphone className="w-4 h-4 mt-1 text-zinc-400" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[13.5px] font-medium text-zinc-900">{a.title}</p>
                    {a.text && <p className="text-[12.5px] text-zinc-500">{a.text}</p>}
                    <p className="mt-1 text-[11.5px] text-zinc-400">{a.style} · {(a.platforms || []).map((p) => (p === 'all' ? 'everywhere' : PLATFORM_LABEL[p] || p)).join(', ')} · {a.by} · {ago(a.created_at)}</p>
                  </div>
                  <Pill tone={SEV[a.severity]}>{a.severity}</Pill>
                  {a.active && <button type="button" className={softBtn} onClick={() => api.post(`/announcements/${a.id}/end`).then(load)}>End</button>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <form onSubmit={add} className={`${card} space-y-3`}>
          <p className="text-[14px] font-semibold text-zinc-900">New announcement</p>
          <input className={field} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Title" required minLength={2} />
          <textarea value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} rows={3} placeholder="Message (optional)" className="w-full rounded-2xl bg-zinc-100 px-4 py-3 text-[13px] outline-none focus:ring-1 focus:ring-[#7380b6]" />
          <div className="grid grid-cols-2 gap-2">
            <Select value={f.style} onValueChange={(v) => setF({ ...f, style: v })}><SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="banner">Banner</SelectItem><SelectItem value="popup">Popup</SelectItem><SelectItem value="login">Login page</SelectItem></SelectContent></Select>
            <Select value={f.severity} onValueChange={(v) => setF({ ...f, severity: v })}><SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="info">Info</SelectItem><SelectItem value="success">Good news</SelectItem><SelectItem value="warning">Warning</SelectItem><SelectItem value="maintenance">Maintenance</SelectItem></SelectContent></Select>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[['all', 'Everywhere'], ['clara', 'Clara'], ['campaigns', 'Campaigns'], ['vdc', 'VDC']].map(([k, l]) => {
              const on = f.platforms.includes(k);
              return <button key={k} type="button" onClick={() => setF({ ...f, platforms: k === 'all' ? ['all'] : on ? f.platforms.filter((x) => x !== k).length ? f.platforms.filter((x) => x !== k) : ['all'] : [...f.platforms.filter((x) => x !== 'all'), k] })}
                className={`h-8 px-3 rounded-full text-[12px] ${on ? 'bg-[#7380b6] text-white' : 'bg-zinc-100 text-zinc-600'}`}>{l}</button>;
            })}
          </div>
          <button type="submit" disabled={busy} className={`${primary} w-full justify-center`}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Megaphone className="w-4 h-4" />}Publish</button>
        </form>
      </div>
    </div>
  );
}

/* ── Audit log ────────────────────────────────────────────────────────── */
export function AuditPage() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  useEffect(() => { const t = setTimeout(() => api.get('/audit', { params: { q } }).then(({ data }) => setRows(data.entries)).catch(() => {}), 250); return () => clearTimeout(t); }, [q]);
  return (
    <div data-testid="audit-page">
      <PageHeader title="Audit log" subtitle="Every sign-in, every support right and everything done with it." />
      <div className={card}>
        <div className="relative mb-3 max-w-sm"><Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search action, person, ticket…" className={`${field} pl-10`} /></div>
        {!rows ? <div className="h-40 rounded-2xl clara-skel" /> : rows.length === 0 ? <Empty icon={History} title="Nothing found" /> : (
          <table className="w-full text-[12.5px]">
            <thead><tr className="text-left text-zinc-400"><th className="py-2 font-medium w-36">When</th><th className="font-medium">Who</th><th className="font-medium">What</th><th className="font-medium">On</th></tr></thead>
            <tbody className="divide-y divide-zinc-100">
              {rows.map((r) => (
                <tr key={r.id}><td className="py-2 text-zinc-400" title={r.at}>{ago(r.at)}</td><td className="text-zinc-700">{r.actor}</td>
                  <td className="font-mono text-[12px] text-zinc-800">{r.action}</td><td className="text-zinc-500 truncate max-w-[260px]">{r.target}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* ── Settings ─────────────────────────────────────────────────────────── */
export function SettingsPage() {
  const [s, setS] = useState(null);
  useEffect(() => { api.get('/settings').then(({ data }) => setS(data)).catch(() => {}); }, []);
  const save = async (patch) => { setS({ ...s, ...patch }); try { await api.put('/settings', patch); toast.success('Saved'); } catch (e) { toast.error(errText(e)); } };
  if (!s) return <div className="h-60 rounded-[28px] clara-skel" />;
  return (
    <div data-testid="settings-page">
      <PageHeader title="Settings" subtitle="How the Koodh Support queue behaves." />
      <div className={`${card} space-y-5 max-w-3xl`}>
        <label className="flex items-center justify-between gap-4"><span><span className="block text-[14px] font-medium text-zinc-900">Assign new tickets automatically</span><span className="block text-[12.5px] text-zinc-500">To the available colleague with the fewest open tickets. Off: tickets wait unassigned.</span></span>
          <Switch checked={!!s.auto_assign} onCheckedChange={(v) => save({ auto_assign: v })} /></label>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block"><span className="block text-[13px] font-medium text-zinc-800 mb-1">A chat rings for (seconds)</span>
            <input type="number" min={20} max={600} defaultValue={s.chat_ring_seconds} onBlur={(e) => save({ chat_ring_seconds: Number(e.target.value) })} className={field} /></label>
          <label className="block"><span className="block text-[13px] font-medium text-zinc-800 mb-1">A call rings for (seconds)</span>
            <input type="number" min={15} max={300} defaultValue={s.call_ring_seconds} onBlur={(e) => save({ call_ring_seconds: Number(e.target.value) })} className={field} /></label>
        </div>
        <label className="block"><span className="block text-[13px] font-medium text-zinc-800 mb-1">When nobody is available</span>
          <textarea defaultValue={s.offline_message} onBlur={(e) => save({ offline_message: e.target.value })} rows={3} className="w-full rounded-2xl bg-zinc-100 px-4 py-3 text-[13px] outline-none focus:ring-1 focus:ring-[#7380b6]" />
          <span className="block text-[11.5px] text-zinc-400 mt-1">Shown to the customer; their chat or call becomes a ticket.</span></label>
        <p className="text-[12px] text-zinc-500">Calls: {s.ice_servers?.length > 1 ? 'STUN + TURN relay configured.' : 'STUN only — behind strict company firewalls a TURN relay (TURN_URL) is needed.'}</p>
      </div>
    </div>
  );
}

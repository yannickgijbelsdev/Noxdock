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
import { UserPlus, Users, Plug, Copy, RotateCcw, Megaphone, Plus, History, Search, ShieldOff, Loader2, Check, Link2, Code, Ticket, MessageCircle, ListChecks, Robot, FlowIcon, Vault, AddressBook, Receipt, Eye, ClipboardText, Package } from '../lib/icons';
import BrandMark from '../components/BrandMark';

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

/* What a colleague may do with the agents in the Office (backend/rights.py). Only the Manager gets here. */
const CHANGES = [['own', 'After their own OK', 'What changes something asks them first.'], ['admin', 'After the OK of an admin', 'Every change waits for an admin.'], ['look', 'Nothing', 'Their agents only look things up.']];
function AgentRights({ who, onClose }) {
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const id = who?.id, first = who?.name?.split(' ')[0];
  useEffect(() => { setD(null); if (id) api.get(`/staff/${id}/agent-rights`).then(({ data }) => setD(data)).catch((e) => toast.error(errText(e))); }, [id]);
  const r = d?.rights;
  const set = (x) => setD({ ...d, rights: { ...r, ...x } });
  const has = (k, v) => r[k] === null || r[k].includes(v);
  // everything on: also what is added later
  const flip = (k, all, v) => { const now = all.map((x) => x.id).filter((i) => (i === v ? !has(k, v) : has(k, i))); set({ [k]: now.length === all.length ? null : now }); };
  const save = async () => { setBusy(true); try { await api.put(`/staff/${id}/agent-rights`, r); toast.success(`Saved. It counts for ${first} right away`); onClose(); } catch (e) { toast.error(errText(e)); } finally { setBusy(false); } };
  const row = (k, text, hint, on, change) => (
    <li key={k}><label className="flex items-center gap-3 px-4 py-2.5 min-h-[52px] cursor-pointer"><span className="flex-1 min-w-0"><span className="block text-[13px] font-medium text-zinc-800">{text}</span>{hint && <span className="block text-[11.5px] text-zinc-500 break-words">{hint}</span>}</span>
      <Switch checked={on} onCheckedChange={change} data-testid={`right-${k}`} /></label></li>);
  const list = 'rounded-2xl bg-zinc-50 vdc-soft-panel divide-y divide-zinc-100', head = 'text-[12px] font-medium text-zinc-500 mb-1.5 px-1';
  return (
    <Dialog open={!!who} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-lg rounded-[28px] p-6 max-h-[calc(100vh-140px)] overflow-y-auto" data-testid="agent-rights">
        <DialogHeader><DialogTitle className="font-display text-xl">What {first} can do with agents</DialogTitle>
          <DialogDescription className="text-zinc-500">An agent never gets more than {first}'s own account in a program. Noxdock itself refuses what is off.</DialogDescription></DialogHeader>
        {!r ? <div className="h-64 rounded-2xl clara-skel mt-2" /> : (
          <div className="space-y-4 mt-2">
            <ul className={list}>{row('use', 'Work with agents', 'Give them work in the Office', r.use, (v) => set({ use: v }))}</ul>
            {r.use && (<>
              <div><p className={head}>AI</p><ul className={list}>{d.ais.map((a) => row(a.id, a.name, '', has('ais', a.id), () => flip('ais', d.ais, a.id)))}</ul></div>
              {d.programs.length > 0 && <div><p className={head}>Programs</p><ul className={list}>{d.programs.map((p) => row(p.id, p.name, p.account === null ? '' : p.account ? `As ${p.account}` : `${first} has no account here yet (Accounts)`, has('programs', p.id), () => flip('programs', d.programs, p.id)))}</ul></div>}
              <div><p className={head}>What may their agents change in a program?</p>
                <ul className={list} role="radiogroup" aria-label="Changes">{CHANGES.map(([k, text, hint]) => (
                  <li key={k}><button type="button" role="radio" aria-checked={r.changes === k} className="w-full px-4 py-2.5 min-h-[52px] flex items-center gap-3 text-left" onClick={() => set({ changes: k })} data-testid={`changes-${k}`}><span className="flex-1"><span className="block text-[13px] font-medium text-zinc-800">{text}</span><span className="block text-[11.5px] text-zinc-500">{hint}</span></span>
                    <span className={`w-5 h-5 rounded-full shrink-0 inline-flex items-center justify-center ${r.changes === k ? 'bg-[#7380b6] text-white' : 'ring-1 ring-zinc-300'}`}>{r.changes === k && <Check className="w-3 h-3" />}</span></button></li>))}</ul></div>
              <ul className={list}>{row('make', 'Make agents', 'Agents of their own, with a name and instructions', r.make, (v) => set({ make: v }))}{row('plan', 'Pin and plan work', 'Also every day or every week', r.plan, (v) => set({ plan: v }))}</ul>
            </>)}
            <div className="flex justify-end gap-2"><button type="button" className={softBtn} onClick={onClose}>Cancel</button><button type="button" className={primary} disabled={busy} onClick={save} data-testid="rights-save"><Check className="w-4 h-4" />Save</button></div>
          </div>)}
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
  const [pg, setPg] = useState(null);
  const [ag, setAg] = useState(null);       // whose rights with the agents are open     // the colleague whose pages you are editing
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
                  <span className="relative"><Avatar name={s.name} color={s.avatar_color} size="w-10 h-10 text-[14px]" src={s.avatar} /><span className={`absolute -right-0.5 -bottom-0.5 w-3 h-3 rounded-full ring-2 ring-white ${pr.dot}`} /></span>
                  <div className="flex-1 min-w-[200px]">
                    <p className="text-[14px] font-medium text-zinc-900">{s.name}{s.id === me?.id ? ' (you)' : ''}</p>
                    <p className="text-[12px] text-zinc-500">{s.email} · {pr.label}{!s.totp_enabled ? ' · 2FA not set up yet' : ''}</p>
                    <div className="mt-1 flex flex-wrap gap-1" data-testid={`links-${s.id}`}>
                      {Object.keys(s.links || {}).map((pid) => <Pill key={pid} tone="blue"><Link2 className="w-3 h-3" />{PLATFORM_LABEL[pid] || pid}</Pill>)}
                      {s.dev_mode && <Pill tone="violet"><Code className="w-3 h-3" />Dev mode</Pill>}
                      {s.pages_custom && <Pill tone="amber"><Eye className="w-3 h-3" />{s.pages.length - 1} of {PAGE_LIST.length} pages</Pill>}
                    </div>
                  </div>
                  {(!s.manager || me?.manager) && s.id !== me?.id && (
                    <label className={`${softBtn} cursor-pointer`} title="Profile photo — the same on Clara, Campaigns and VDC">
                      Photo
                      <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
                        const f = e.target.files?.[0]; e.target.value = '';
                        if (!f) return;
                        const fd = new FormData(); fd.append('file', f);
                        try { await api.post(`/staff/${s.id}/avatar`, fd); toast.success(`Photo of ${s.name} changed everywhere`); load(); } catch (err) { toast.error(errText(err)); }
                      }} />
                    </label>
                  )}
                  {(!s.manager || me?.manager) && <button type="button" className={softBtn} onClick={() => setAcc({ ...s, links: { ...(s.links || {}) } })} data-testid={`accounts-${s.id}`}><Link2 className="w-4 h-4" />Accounts</button>}
                  {!s.manager && s.role === 'agent' && <button type="button" className={softBtn} onClick={() => setPg({ ...s, chosen: s.pages.filter((x) => x !== 'queue') })} data-testid={`pages-${s.id}`}><Eye className="w-4 h-4" />Pages</button>}
                  {me?.manager && !s.manager && <button type="button" className={softBtn} onClick={() => setAg(s)} data-testid={`agents-${s.id}`}><Robot className="w-4 h-4" />Agents</button>}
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
            <DialogDescription className="text-zinc-500">The account {acc?.name?.split(' ')[0]} signs in with on each platform. Admins of a whole platform can only sign in there through Noxdock. Their status and focus follow them, and dev mode is set from here.</DialogDescription>
          </DialogHeader>
          {acc && (
            <form className="space-y-3 mt-2" onSubmit={async (e) => {
              e.preventDefault();
              const links = Object.fromEntries(Object.entries(acc.links).filter(([, v]) => v && v.trim()));
              await patch(acc.id, { links, dev_mode: !!acc.dev_mode, calendar_email: acc.calendar_email || '', calendar_off: !!acc.calendar_off }, 'Saved — the platforms are updated');
              setAcc(null);
            }}>
              {['clara', 'campaigns', 'frames', 'vdc'].map((pid) => (
                <label key={pid} className="block">
                  <span className="flex items-center justify-between text-[12px] font-medium text-zinc-500 mb-1 px-1">
                    {PLATFORM_LABEL[pid]}
                    {!acc.links[pid] && <button type="button" className="text-[#5f6ca3] hover:underline" onClick={() => setAcc({ ...acc, links: { ...acc.links, [pid]: acc.email } })}>Use {acc.email}</button>}
                  </span>
                  <input className={field} type="email" value={acc.links[pid] || ''} placeholder="Not linked" data-testid={`link-${pid}`}
                    onChange={(e) => setAcc({ ...acc, links: { ...acc.links, [pid]: e.target.value } })} />
                </label>
              ))}
              <label className="block">
                <span className="flex items-center justify-between text-[12px] font-medium text-zinc-500 mb-1 px-1">
                  Outlook calendar
                  <span className="flex items-center gap-2 font-normal">Linked<Switch checked={!acc.calendar_off} onCheckedChange={(v) => setAcc({ ...acc, calendar_off: !v })} data-testid="calendar-on" /></span>
                </span>
                <input className={field} type="email" value={acc.calendar_email || ''} placeholder={acc.email} onChange={(e) => setAcc({ ...acc, calendar_email: e.target.value })} disabled={acc.calendar_off} />
              </label>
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
      <Dialog open={!!pg} onOpenChange={(o) => !o && setPg(null)}>
        <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-lg rounded-[28px] p-6">
          <DialogHeader>
            <DialogTitle className="font-display text-xl">What {pg?.name?.split(' ')[0]} can open</DialogTitle>
            <DialogDescription className="text-zinc-500">Pages that are off disappear from the menu and are refused by Noxdock itself. Queue is always there; admins always see everything.</DialogDescription>
          </DialogHeader>
          {pg && (
            <div className="mt-1">
              <div className="flex flex-wrap gap-1.5 mb-3">
                {PAGE_PRESETS.map(([label, keys]) => (
                  <button key={label} type="button" onClick={() => setPg({ ...pg, chosen: keys })}
                    className={`h-8 px-3 rounded-full text-[12px] ${PAGE_LIST.every(([k]) => keys.includes(k) === pg.chosen.includes(k)) ? 'bg-[#7380b6] text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'}`}>{label}</button>
                ))}
              </div>
              <ul className="rounded-2xl bg-zinc-50 vdc-soft-panel divide-y divide-zinc-100">
                {PAGE_LIST.map(([k, label, hint, Icon, brand]) => (
                  <li key={k}>
                    <label className="flex items-center gap-3 px-4 py-2.5 cursor-pointer">
                      <Icon className="w-4 h-4 text-zinc-500" />
                      <span className="flex-1 min-w-0">
                        <span className="flex items-center gap-1.5 text-[13px] font-medium text-zinc-800">{label}{brand && <BrandMark brand={brand} className="w-3.5 h-3.5" />}</span>
                        <span className="block text-[11.5px] text-zinc-500">{hint}</span>
                      </span>
                      <Switch checked={pg.chosen.includes(k)} data-testid={`page-${k}`}
                        onCheckedChange={(v) => setPg({ ...pg, chosen: v ? [...pg.chosen, k] : pg.chosen.filter((x) => x !== k) })} />
                    </label>
                  </li>
                ))}
              </ul>
              {!pg.chosen.includes('tickets') && <p className="mt-2 text-[11.5px] text-amber-700 px-1">Without Tickets, {pg.name.split(' ')[0]} gets no tickets assigned — also not through a category.</p>}
              {!pg.chosen.includes('live') && <p className="mt-1 text-[11.5px] text-amber-700 px-1">Without Live chats & calls, chats and calls never ring for {pg.name.split(' ')[0]}.</p>}
              <div className="flex justify-end gap-2 pt-3">
                <button type="button" className={softBtn} onClick={() => setPg(null)}>Cancel</button>
                <button type="button" className={primary} data-testid="pages-save" onClick={async () => {
                  const all = PAGE_LIST.every(([k]) => pg.chosen.includes(k));
                  await patch(pg.id, all ? { pages_default: true } : { pages: pg.chosen }, `Saved — ${pg.name.split(' ')[0]} sees it right away`);
                  setPg(null);
                }}><Check className="w-4 h-4" />Save</button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <AgentRights who={ag} onClose={() => setAg(null)} />
      <OnceSecret title="Invite link" value={link} onClose={() => setLink('')} text="Send this link to your colleague. It is shown only once and works for 48 hours." />
    </div>
  );
}

/* Pages a colleague can be given (the same list as the server's). */
const PAGE_LIST = [
  ['tickets', 'Tickets', 'Customer tickets and the Payments mailbox', Ticket],
  ['orders', 'Orders', 'Signed quotes to set up and deliver', Package],
  ['live', 'Live chats & calls', 'Answer chats and calls from the platforms', MessageCircle],
  ['tasks', 'Tasks', 'Their own tasks and tasks on tickets', ListChecks],
  ['agent', 'Office: agents', 'Give work to the agents in the 3D office, approve it and see what they did', Robot],
  ['flows', 'Flows', 'Automations with blocks and wires, also seen in the office', FlowIcon],
  ['vault', 'Passwords', 'The password manager (shared and team items)', Vault],
  ['customers', 'Customers', 'Customers, platforms and services', AddressBook, 'odoo'],
  ['billing', 'Billing', 'Invoices and payment actions', Receipt, 'odoo'],
  ['announcements', 'Announcements', 'Post notices on the platforms', Megaphone],
];
const PAGE_PRESETS = [
  ['Everything', PAGE_LIST.map(([k]) => k)],
  ['Support', ['tickets', 'orders', 'live', 'tasks', 'vault']],
  ['Accounting', ['tickets', 'tasks', 'customers', 'billing']],
  ['Tasks only', ['tasks']],
];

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
  const presets = { clara: ['Clara', 'https://clr.koodh.com'], campaigns: ['Clara Campaigns', 'https://campaigns.koodh.com'], frames: ['Clara Frames', 'https://frames.koodh.com'], vdc: ['Koodh VDC', 'https://vdc.koodh.com'] };
  return (
    <div data-testid="platforms-page">
      <PageHeader title="Platforms" subtitle="Clara, Clara Campaigns, Clara Frames and VDC connect to Noxdock with a secret of their own." />
      <div className="grid lg:grid-cols-[minmax(0,1fr)_360px] gap-5 items-start">
        <div className={card}>
          {!rows ? <div className="h-32 rounded-2xl clara-skel" /> : rows.length === 0 ? <Empty icon={Plug} title="Nothing connected yet" text="Connect Clara first; the secret goes into Clara's settings." /> : (
            <ul className="divide-y divide-zinc-100">
              {rows.map((p) => {
                // Clara Frames never calls Noxdock by itself; a sync it accepted proves the link just as well
                const contact = [p.last_seen_at, p.last_sync_error ? null : p.last_sync_at].filter(Boolean).sort().pop();
                return (
                <li key={p.id} className="py-3.5 flex items-center gap-3 flex-wrap">
                  <span className="w-10 h-10 rounded-2xl bg-zinc-100 vdc-soft-panel flex items-center justify-center"><Plug className="w-4 h-4 text-zinc-500" /></span>
                  <div className="flex-1 min-w-[200px]">
                    <p className="text-[14px] font-medium text-zinc-900">{p.name} <span className="text-zinc-400 font-normal text-[12px]">· {p.id}</span></p>
                    <p className="text-[12px] text-zinc-500">{p.base_url} · {contact ? `last contact ${ago(contact)}` : 'not heard from yet'}</p>
                    <p className={`text-[11.5px] ${p.last_sync_error ? 'text-amber-700' : 'text-zinc-400'}`} data-testid={`sync-${p.id}`}>
                      {p.last_sync_at ? `Statuses and dev mode sent ${ago(p.last_sync_at)}${p.last_sync_error ? ` — ${p.last_sync_error}` : ''}` : 'Statuses and dev mode not sent yet'}
                    </p>
                  </div>
                  {contact ? <Pill tone="green">Connected</Pill> : <Pill tone="amber">Waiting</Pill>}
                  <Switch checked={p.enabled !== false} onCheckedChange={(v) => api.patch(`/platforms/${p.id}`, { enabled: v }).then(load)} />
                  <button type="button" className={softBtn} onClick={() => syncNow(p)} data-testid={`sync-now-${p.id}`}><RotateCcw className="w-4 h-4" />Sync now</button>
                  <button type="button" className={softBtn} onClick={() => rotate(p)}><RotateCcw className="w-4 h-4" />New secret</button>
                </li>
                );
              })}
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
      <CategoriesCard />
      <TemplatesCard />
      <PaymentRulesCard />
    </div>
  );
}

/* ── Categories: keywords route tickets to a fixed person ─────────────── */
function CategoriesCard() {
  const [cats, setCats] = useState(null);
  const [colors, setColors] = useState([]);
  const [staff, setStaff] = useState([]);
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => api.get('/categories').then(({ data }) => { setCats(data.categories); setColors(data.colors); }).catch(() => {}), []);
  useEffect(() => { load(); api.get('/staff').then(({ data }) => setStaff(data.staff.filter((x) => !x.disabled))).catch(() => {}); }, [load]);
  const save = async (e) => {
    e.preventDefault();
    const body = { name: edit.name, color: edit.color, assignee_id: edit.assignee_id || null, active: edit.active !== false,
      keywords: String(edit.keywords_text || '').split(',').map((k) => k.trim()).filter(Boolean) };
    try { if (edit.id) await api.put(`/categories/${edit.id}`, body); else await api.post('/categories', body); toast.success('Saved'); setEdit(null); load(); }
    catch (err) { toast.error(errText(err)); }
  };
  return (
    <div className={`${card} max-w-3xl mt-5`} data-testid="categories-card">
      <div className="flex items-center justify-between gap-3 mb-1">
        <p className="text-[15px] font-semibold text-zinc-900">Categories</p>
        <button type="button" className={softBtn} onClick={() => setEdit({ name: '', color: colors[0] || '#7380b6', assignee_id: '', keywords_text: '', active: true })} data-testid="add-category"><Plus className="w-4 h-4" />Category</button>
      </div>
      <p className="text-[12.5px] text-zinc-500 mb-3">A ticket whose subject or text has one of the words gets the category — and goes straight to its person. Also for tasks.</p>
      {!cats ? <div className="h-20 rounded-2xl clara-skel" /> : cats.length === 0 ? <p className="text-[13px] text-zinc-400 py-3">No categories yet — for example “MFA resets” with the words MFA, 2FA, authenticator.</p> : (
        <ul className="divide-y divide-zinc-100">
          {cats.map((c) => (
            <li key={c.id} className={`py-3 flex items-center gap-3 ${c.active === false ? 'opacity-50' : ''}`}>
              <span className="w-3 h-3 rounded-full shrink-0" style={{ background: c.color }} />
              <div className="flex-1 min-w-0">
                <p className="text-[13.5px] font-medium text-zinc-900">{c.name}{c.assignee_name ? <span className="font-normal text-zinc-500"> → {c.assignee_name}</span> : ''}</p>
                <p className="text-[12px] text-zinc-500 truncate">{(c.keywords || []).join(', ') || 'No words — only chosen by hand'}</p>
              </div>
              <button type="button" className={softBtn} onClick={() => setEdit({ ...c, keywords_text: (c.keywords || []).join(', ') })}>Edit</button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-md rounded-[28px] p-6">
          <DialogHeader><DialogTitle className="font-display text-xl">{edit?.id ? 'Category' : 'New category'}</DialogTitle>
            <DialogDescription className="text-zinc-500">Words separated by commas; whole words, upper or lower case doesn't matter.</DialogDescription></DialogHeader>
          {edit && (
            <form onSubmit={save} className="space-y-3 mt-2">
              <input className={field} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="e.g. MFA resets" required minLength={2} data-testid="category-name" />
              <div className="flex flex-wrap gap-2">
                {colors.map((col) => <button key={col} type="button" onClick={() => setEdit({ ...edit, color: col })} className={`w-7 h-7 rounded-full ${edit.color === col ? 'ring-2 ring-offset-2 ring-zinc-900' : ''}`} style={{ background: col }} aria-label={col} />)}
              </div>
              <Select value={edit.assignee_id || 'none'} onValueChange={(v) => setEdit({ ...edit, assignee_id: v === 'none' ? '' : v })}>
                <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]" data-testid="category-assignee"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="none">Nobody fixed — normal queue</SelectItem>{staff.map((x) => <SelectItem key={x.id} value={x.id}>Always to {x.name}</SelectItem>)}</SelectContent>
              </Select>
              <input className={field} value={edit.keywords_text} onChange={(e) => setEdit({ ...edit, keywords_text: e.target.value })} placeholder="MFA, 2FA, authenticator" data-testid="category-keywords" />
              {edit.id && <label className="flex items-center justify-between text-[13px] text-zinc-700 px-1">In use<Switch checked={edit.active !== false} onCheckedChange={(v) => setEdit({ ...edit, active: v })} /></label>}
              <div className="flex justify-end gap-2"><button type="button" className={softBtn} onClick={() => setEdit(null)}>Cancel</button><button type="submit" className={primary} data-testid="category-save"><Check className="w-4 h-4" />Save</button></div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ── Microsoft 365: payments@ and info@ as tickets, Outlook calendars ─── */
export function MicrosoftCard() {
  const [m, setM] = useState(null);
  const [secret, setSecret] = useState('');
  const [test, setTest] = useState(null);
  const [busy, setBusy] = useState('');
  useEffect(() => { api.get('/mail/settings').then(({ data }) => setM(data)).catch(() => {}); }, []);
  const save = async (patch, ok = 'Saved') => { try { const { data } = await api.put('/mail/settings', patch); setM(data); toast.success(ok); } catch (e) { toast.error(errText(e)); } };
  if (!m) return null;
  const boxes = m.mailboxes || [];
  return (
    <div className={`${card} space-y-4`} data-testid="microsoft-card">
      <div>
        <p className="flex items-center gap-2.5 text-[15px] font-semibold text-zinc-900"><BrandMark brand="microsoft-word" className="h-5 w-auto" /><span className="text-zinc-400 font-normal">365 — e-mail and calendars</span></p>
        <p className="text-[12.5px] text-zinc-500">Mail to these addresses becomes a ticket; an answer in Noxdock goes out as a reply from the same address. Calendars: today and tomorrow of every colleague — in a meeting (Busy) nothing rings.</p>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">Tenant ID</span>
          <input className={field} defaultValue={m.tenant_id} onBlur={(e) => e.target.value !== m.tenant_id && save({ tenant_id: e.target.value })} placeholder="00000000-0000-0000-0000-000000000000" data-testid="ms-tenant" /></label>
        <label className="block"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">Client ID (app registration)</span>
          <input className={field} defaultValue={m.client_id} onBlur={(e) => e.target.value !== m.client_id && save({ client_id: e.target.value })} placeholder="00000000-0000-0000-0000-000000000000" data-testid="ms-client" /></label>
      </div>
      <div className="flex gap-2 items-end">
        <label className="block flex-1"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">Client secret {m.has_secret ? '· saved (never shown again)' : ''}</span>
          <input className={field} type="password" autoComplete="new-password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={m.has_secret ? '••••••••  type a new one to replace it' : 'Paste the secret'} data-testid="ms-secret" /></label>
        <button type="button" className={softBtn} disabled={!secret} onClick={async () => { await save({ client_secret: secret }, 'Secret saved'); setSecret(''); }}>Save secret</button>
      </div>
      <div>
        <p className="text-[12px] font-medium text-zinc-500 mb-1 px-1">Mailboxes</p>
        <ul className="divide-y divide-zinc-100">
          {boxes.map((b, i) => (
            <li key={b.address} className="py-2.5 flex items-center gap-3 flex-wrap">
              <span className="flex-1 min-w-[180px] text-[13.5px] text-zinc-900">{b.address}</span>
              <Select value={b.queue} onValueChange={(v) => save({ mailboxes: boxes.map((x, j) => (j === i ? { ...x, queue: v } : x)) })}>
                <SelectTrigger className="h-9 w-[150px] rounded-full bg-zinc-100 border-0 text-[12.5px]"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(m.queues || {}).map(([k, l]) => <SelectItem key={k} value={k}>Under {l}</SelectItem>)}</SelectContent>
              </Select>
              <Switch checked={!!b.enabled} onCheckedChange={(v) => save({ mailboxes: boxes.map((x, j) => (j === i ? { ...x, enabled: v } : x)) })} />
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[13px] text-zinc-700"><Switch checked={!!m.enabled} onCheckedChange={(v) => save({ enabled: v }, v ? 'E-mail on — new mail becomes tickets' : 'E-mail off')} data-testid="ms-enabled" />Read the mailboxes</label>
        <label className="flex items-center gap-2 text-[13px] text-zinc-700"><Switch checked={m.calendars !== false} onCheckedChange={(v) => save({ calendars: v })} />Outlook calendars</label>
        <span className="flex-1" />
        <button type="button" className={softBtn} disabled={busy === 'test'} onClick={async () => { setBusy('test'); try { const { data } = await api.post('/mail/test'); setTest(data.mailboxes); } catch (e) { toast.error(errText(e)); } finally { setBusy(''); } }} data-testid="ms-test">
          {busy === 'test' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}Test connection</button>
        <button type="button" className={softBtn} disabled={!m.enabled || busy === 'run'} onClick={async () => { setBusy('run'); try { await api.post('/mail/run'); const { data } = await api.get('/mail/settings'); setM(data); toast.success('Mail and calendars fetched'); } catch (e) { toast.error(errText(e)); } finally { setBusy(''); } }}>Fetch now</button>
      </div>
      {test && <ul className="text-[12.5px] space-y-1">{test.map((x) => <li key={x.address} className={x.ok ? 'text-emerald-700' : 'text-red-600'}>{x.address}: {x.ok ? `OK · ${x.unread ?? 0} unread` : x.error}</li>)}</ul>}
      <p className={`text-[12px] ${m.last_error ? 'text-amber-700' : 'text-zinc-400'}`}>{m.last_run_at ? `Last fetched ${ago(m.last_run_at)}${m.last_error ? ` — ${m.last_error}` : ''}` : 'Not fetched yet'}</p>
    </div>
  );
}


/* ── Xink: each colleague's own e-mail signature under the mails Noxdock sends for them ─── */
export function XinkCard() {
  const [x, setX] = useState(null);
  const [secret, setSecret] = useState('');
  const [test, setTest] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/xink/settings').then(({ data }) => setX(data)).catch(() => {}); }, []);
  const save = async (patch, ok = 'Saved') => { try { const { data } = await api.put('/xink/settings', patch); setX(data); toast.success(ok); } catch (e) { toast.error(errText(e)); } };
  if (!x) return null;
  return (
    <div className={`${card} space-y-4`} data-testid="xink-card">
      <div>
        <p className="flex items-center gap-2.5 text-[15px] font-semibold text-zinc-900"><BrandMark brand="xink-word" className="h-5 w-auto" /><span className="text-zinc-400 font-normal">e-mail signatures</span></p>
        <p className="text-[12.5px] text-zinc-500">Every e-mail a colleague sends from Noxdock (through Odoo) gets their own Xink signature — the one set as default for new mails. Without Xink it ends with their name and "Koodh Support".
          Make an API user in Xink (Preferences → Admins) with the scope <span className="font-mono">employeesignaturesread</span>.</p>
      </div>
      <label className="block"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">Client ID (Xink API user)</span>
        <input className={field} defaultValue={x.client_id} disabled={x.from_env} onBlur={(e) => e.target.value !== x.client_id && save({ client_id: e.target.value })} data-testid="xink-client" /></label>
      <div className="flex gap-2 items-end">
        <label className="block flex-1"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">Client secret {x.has_secret ? '· saved (never shown again)' : ''}</span>
          <input className={field} type="password" autoComplete="new-password" value={secret} disabled={x.from_env} onChange={(e) => setSecret(e.target.value)} placeholder={x.has_secret ? '••••••••  type a new one to replace it' : 'Paste the secret'} data-testid="xink-secret" /></label>
        <button type="button" className={softBtn} disabled={!secret} onClick={async () => { await save({ client_secret: secret }, 'Secret saved'); setSecret(''); }}>Save secret</button>
      </div>
      <label className="block"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">Signature under automatic mails (payment reminders, flows) — a colleague's e-mail, empty = none</span>
        <input className={field} defaultValue={x.auto_from} onBlur={(e) => e.target.value.trim().toLowerCase() !== (x.auto_from || '') && save({ auto_from: e.target.value })} placeholder="e.g. yannick.gijbels@koodh.com" data-testid="xink-auto-from" /></label>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[13px] text-zinc-700"><Switch checked={!!x.enabled} onCheckedChange={(v) => save({ enabled: v }, v ? 'Xink signatures on' : 'Xink signatures off')} />Use Xink signatures</label>
        <span className="flex-1" />
        <button type="button" className={softBtn} disabled={busy || !x.ready} onClick={async () => { setBusy(true); try { const { data } = await api.post('/xink/test'); setTest(data); } catch (e) { toast.error(errText(e)); } finally { setBusy(false); } }} data-testid="xink-test">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}Show my signature</button>
      </div>
      {x.from_env && <p className="text-[12px] text-zinc-400">Set on the server (environment) — change it there.</p>}
      {test && (test.found ? (
        <div className="rounded-2xl bg-white ring-1 ring-zinc-200 overflow-hidden">
          <iframe title="Xink signature" sandbox="" srcDoc={`<!doctype html><meta charset="utf-8"><body style="margin:12px;font-family:sans-serif;background:#fff">${test.html}</body>`} className="w-full h-48 bg-white" />
        </div>
      ) : <p className="text-[12.5px] text-amber-700">Xink works, but has no signature for {test.email}.</p>)}
      {test?.shape && <details className="text-[11.5px] text-zinc-500"><summary className="cursor-pointer">Technical details (how Xink sends the signature)</summary>
        <pre className="mt-1 whitespace-pre-wrap break-all font-mono text-[11px]" data-testid="xink-shape">{JSON.stringify(test.shape, null, 1)}</pre></details>}
      {x.error && !test && <p className="text-[12px] text-amber-700">Last check: {x.error}</p>}
    </div>
  );
}

/* ── Templates: ready-made answers with variables ──────────────────── */
const USE_LABEL = { ticket: 'Tickets', customer: 'Customer messages', order: 'Orders', quote: 'Quotes', payment: 'Payment reminders' };

function TemplatesCard() {
  const [data, setData] = useState(null);
  const [edit, setEdit] = useState(null);
  const [archived, setArchived] = useState(false);
  const load = useCallback(() => api.get('/templates', { params: { archived } }).then(({ data: d }) => setData(d)).catch(() => {}), [archived]);
  useEffect(() => { load(); }, [load]);
  const save = async (e) => {
    e.preventDefault();
    const body = { name: edit.name, uses: edit.uses, subject: edit.subject || '', body: edit.body };
    try { if (edit.id) await api.put(`/templates/${edit.id}`, body); else await api.post('/templates', body); toast.success('Template saved'); setEdit(null); load(); }
    catch (err) { toast.error(errText(err)); }
  };
  const insert = (v) => {
    const el = document.getElementById('template-body');
    const at = el ? el.selectionStart : (edit.body || '').length;
    const token = `{{${v}}}`;
    setEdit((x) => ({ ...x, body: (x.body || '').slice(0, at) + token + (x.body || '').slice(at) }));
    setTimeout(() => { if (el) { el.focus(); el.selectionStart = el.selectionEnd = at + token.length; } }, 0);
  };
  return (
    <div className={card} data-testid="templates-card">
      <div className="flex items-center gap-2 mb-1"><ClipboardText className="w-4 h-4 text-zinc-500" /><p className="text-[15px] font-semibold text-zinc-900 flex-1">Templates</p>
        <button type="button" className={softBtn} onClick={() => setArchived(!archived)}>{archived ? 'Active' : 'Archived'}</button>
        <button type="button" className={primary} onClick={() => setEdit({ name: '', uses: ['customer'], subject: '', body: '' })} data-testid="template-new"><Plus className="w-4 h-4" />Template</button></div>
      <p className="text-[12.5px] text-zinc-500 mb-3">Ready-made answers. <span className="font-mono text-[11.5px]">{'{{variables}}'}</span> are filled in from the ticket, customer, order, quote or invoice you are working on. Payment rules can send one by themselves.</p>
      {!data ? <div className="h-24 rounded-2xl clara-skel" /> : (
        <ul className="divide-y divide-zinc-100">
          {data.templates.map((x) => (
            <li key={x.id} className="py-2.5 flex items-center gap-3">
              <div className="flex-1 min-w-0"><p className="text-[13.5px] font-medium text-zinc-900">{x.name}</p>
                <p className="text-[12px] text-zinc-500 truncate">{x.body.split('\n').find((l) => l.trim() && !l.startsWith('Beste') && !l.startsWith('Dag')) || x.body}</p></div>
              <div className="hidden md:flex gap-1">{x.uses.map((u) => <Pill key={u} tone={u === 'payment' ? 'amber' : 'blue'}>{USE_LABEL[u]}</Pill>)}</div>
              <button type="button" className={softBtn} onClick={() => setEdit({ ...x })}>Edit</button>
              <button type="button" className="text-[12px] text-zinc-400 hover:text-zinc-700" onClick={async () => { await api.post(`/templates/${x.id}/archive`); load(); }}>{archived ? 'Restore' : 'Archive'}</button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-3xl rounded-[28px] p-6 max-h-[92vh] overflow-y-auto">
          <DialogHeader><DialogTitle className="font-display text-xl">{edit?.id ? edit.name : 'New template'}</DialogTitle>
            <DialogDescription className="text-zinc-500">Click a variable to put it where your cursor is.</DialogDescription></DialogHeader>
          {edit && data && (
            <form onSubmit={save} className="grid md:grid-cols-[minmax(0,1fr)_230px] gap-4 mt-2">
              <div className="space-y-3">
                <input className={field} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Name (e.g. Betalingsherinnering)" required minLength={2} data-testid="template-name" />
                <div className="flex flex-wrap gap-1.5">{data.uses.map((u) => {
                  const on = edit.uses.includes(u);
                  return <button key={u} type="button" onClick={() => setEdit({ ...edit, uses: on ? edit.uses.filter((x) => x !== u) : [...edit.uses, u] })}
                    className={`h-8 px-3 rounded-full text-[12px] ${on ? 'bg-[#7380b6] text-white' : 'bg-zinc-100 text-zinc-500 hover:bg-zinc-200'}`}>{USE_LABEL[u]}</button>;
                })}</div>
                <input className={field} value={edit.subject || ''} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} placeholder="E-mail subject (optional)" />
                <textarea id="template-body" className="w-full rounded-2xl bg-zinc-100 px-3 py-2.5 text-[13px] min-h-[300px] font-[inherit]" value={edit.body}
                  onChange={(e) => setEdit({ ...edit, body: e.target.value })} required data-testid="template-body" placeholder={'Beste {{customer.name}},\n\n…'} />
                <div className="flex justify-end gap-2"><button type="button" className={softBtn} onClick={() => setEdit(null)}>Cancel</button>
                  <button type="submit" className={primary} disabled={!edit.uses.length} data-testid="template-save"><Check className="w-4 h-4" />Save</button></div>
              </div>
              <div className="rounded-2xl bg-zinc-50 vdc-soft-panel p-3 max-h-[520px] overflow-y-auto">
                {data.variables.map((g) => (
                  <div key={g.group} className="mb-3">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-400 mb-1">{g.group}</p>
                    {g.items.map((v) => (
                      <button key={v.name} type="button" onClick={() => insert(v.name)} className="w-full text-left rounded-lg px-2 py-1 hover:bg-white">
                        <span className="block font-mono text-[11px] text-[#5f6ca3]">{`{{${v.name}}}`}</span><span className="block text-[11px] text-zinc-500">{v.label}</span></button>
                    ))}
                  </div>
                ))}
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ── Odoo: connection and payment rules ─────────────────────────────── */
const RULE_ACTION = { remind: 'Reminder task', pause: 'Pause services', stop: 'Stop services' };
export function OdooCard() {
  const [o, setO] = useState(null);
  const [key, setKey] = useState('');
  const [test, setTest] = useState(null);
  const [busy, setBusy] = useState('');
  useEffect(() => { api.get('/odoo/settings').then(({ data }) => setO(data)).catch(() => {}); }, []);
  const save = async (patch, ok = 'Saved') => { try { const { data } = await api.put('/odoo/settings', patch); setO(data); toast.success(ok); } catch (e) { toast.error(errText(e)); } };
  if (!o) return null;
  return (
    <div className={`${card} space-y-4`} data-testid="odoo-card">
      <div><p className="text-[15px] font-semibold text-zinc-900"><BrandMark brand="odoo-word" className="h-6 w-auto" /></p>
        <p className="text-[12.5px] text-zinc-500">Customers made in Noxdock appear in Odoo; products and invoices come from Odoo every 15 minutes. Use a separate Odoo user for Noxdock with its own API key.</p></div>
      <div className="grid sm:grid-cols-3 gap-3">
        <label className="block"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">Address</span>
          <input className={field} defaultValue={o.url || ''} onBlur={(e) => e.target.value !== (o.url || '') && save({ url: e.target.value })} placeholder="e.g. https://koodh.odoo.com" data-testid="odoo-url" /></label>
        <label className="block"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">Database</span>
          <input className={field} defaultValue={o.db} onBlur={(e) => e.target.value !== o.db && save({ db: e.target.value })} placeholder="e.g. koodh" /></label>
        <label className="block"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">Odoo user (login)</span>
          <input className={field} defaultValue={o.login} onBlur={(e) => e.target.value !== o.login && save({ login: e.target.value })} placeholder="e.g. noxdock@koodh.com" /></label>
      </div>
      <div className="flex gap-2 items-end">
        <label className="block flex-1"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">API key {o.has_key ? '· saved (never shown again)' : ''}</span>
          <input className={field} type="password" autoComplete="new-password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={o.has_key ? '••••••••  type a new one to replace it' : 'From Odoo: My profile → Account security → New API key'} /></label>
        <button type="button" className={softBtn} disabled={!key} onClick={async () => { await save({ api_key: key }, 'Key saved'); setKey(''); }}>Save key</button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[13px] text-zinc-700"><Switch checked={!!o.enabled} onCheckedChange={(v) => save({ enabled: v }, v ? 'Odoo on' : 'Odoo off')} data-testid="odoo-enabled" />Connected</label>
        <span className="flex-1" />
        <button type="button" className={softBtn} disabled={busy === 'test'} onClick={async () => { setBusy('test'); try { const { data } = await api.post('/odoo/test'); setTest(data); } catch (e) { toast.error(errText(e)); setTest(null); } finally { setBusy(''); } }}>
          {busy === 'test' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}Test connection</button>
        <button type="button" className={softBtn} disabled={!o.enabled || busy === 'sync'} onClick={async () => { setBusy('sync'); try { const { data } = await api.post('/odoo/sync'); if (data.error) toast.error(data.error); else toast.success(`${data.products} products, ${data.invoices} invoices`); const r = await api.get('/odoo/settings'); setO(r.data); } catch (e) { toast.error(errText(e)); } finally { setBusy(''); } }}>Fetch now</button>
      </div>
      {test && <p className="text-[12.5px] text-emerald-700">Connected to Odoo {test.version} as {test.user}{test.company ? ` (${test.company})` : ''}.</p>}
      <p className={`text-[12px] ${o.last_error ? 'text-amber-700' : 'text-zinc-400'}`}>{o.last_sync_at ? `Last fetched ${ago(o.last_sync_at)} · ${o.products} products${o.last_error ? ` — ${o.last_error}` : ''}` : 'Not fetched yet'}</p>
    </div>
  );
}

/* Payment rules (admins): what happens when a customer doesn't pay. The Odoo connection itself is on Manager settings. */
function PaymentRulesCard() {
  const confirm = useConfirm();
  const [o, setO] = useState(null);
  const [payTemplates, setPayTemplates] = useState([]);
  useEffect(() => {
    api.get('/odoo/rules').then(({ data }) => setO(data)).catch(() => {});
    api.get('/templates', { params: { use: 'payment' } }).then(({ data }) => setPayTemplates(data.templates)).catch(() => {});
  }, []);
  const saveRules = async (rules) => { try { const { data } = await api.put('/odoo/rules', { rules }); setO({ ...o, rules: data.rules }); toast.success('Payment rules saved'); } catch (e) { toast.error(errText(e)); } };
  if (!o) return null;
  const setRule = async (i, patch) => {
    if (patch.mode === 'auto' && o.rules[i].action !== 'remind' && !(await confirm({ title: 'Let this rule act by itself?', description: `${RULE_ACTION[o.rules[i].action]} ${o.rules[i].days} days after the due date — without asking an admin first. Customers marked “never automatically” stay excluded; paid again, paused services come back on.`, confirmLabel: 'Automatic', destructive: true }))) return;
    saveRules(o.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  };
  return (
    <div className={`${card} max-w-3xl mt-5`} data-testid="payment-rules">
      <div>
        <p className="text-[15px] font-semibold text-zinc-900 flex items-center gap-2">When a customer doesn't pay</p>
        <p className="text-[12.5px] text-zinc-500 mb-2">Days after the due date of the oldest open invoice. “Propose” waits for an admin under Billing; “Automatic” acts by itself.</p>
        <ul className="divide-y divide-zinc-100">
          {(o.rules || []).map((r, i) => (
            <li key={r.id} className={`py-2.5 flex items-center gap-3 flex-wrap ${r.enabled ? '' : 'opacity-50'}`}>
              <input type="number" min={1} max={365} defaultValue={r.days} onBlur={(e) => Number(e.target.value) !== r.days && setRule(i, { days: Number(e.target.value) })} className="h-10 w-[80px] rounded-2xl bg-zinc-100 px-3 text-[13px] text-zinc-800 outline-none focus:ring-1 focus:ring-[#7380b6]" />
              <span className="text-[13px] text-zinc-600">days late →</span>
              <span className="flex-1 text-[13.5px] font-medium text-zinc-900">{RULE_ACTION[r.action]}</span>
              <Select value={r.template_id || 'none'} onValueChange={(v) => setRule(i, { template_id: v === 'none' ? null : v })}>
                <SelectTrigger className="h-9 w-[210px] rounded-full bg-zinc-100 border-0 text-[12px]" data-testid={`rule-${r.action}-template`}><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="none">{r.action === 'remind' ? 'No e-mail — a task for Payments' : 'Tell the customer: no'}</SelectItem>
                  {payTemplates.map((x) => <SelectItem key={x.id} value={x.id}>E-mail: {x.name}</SelectItem>)}</SelectContent>
              </Select>
              <div className="inline-flex p-0.5 rounded-full bg-zinc-100">
                {[['propose', 'Propose'], ['auto', 'Automatic']].map(([k, l]) => (
                  <button key={k} type="button" onClick={() => setRule(i, { mode: k })} data-testid={`rule-${r.action}-${k}`}
                    className={`h-7 px-3 rounded-full text-[11.5px] font-medium ${r.mode === k ? (k === 'auto' ? 'bg-amber-500 text-white' : 'bg-white text-zinc-900 shadow-sm') : 'text-zinc-500'}`}>{l}</button>
                ))}
              </div>
              <Switch checked={r.enabled} onCheckedChange={(v) => setRule(i, { enabled: v })} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

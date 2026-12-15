import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import PageHeader from '../components/PageHeader';
import { card, softBtn, primary, field, Empty, Pill } from '../components/bits';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { api, ago, errText } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { Plus, Search, Vault, Copy, Eye, EyeSlash, LockKey, LockKeyOpen, ExternalLink, Users, User, Check, RotateCcw, Password } from '../lib/icons';

/* Koodh Support's password manager. Secrets come from the server only after your 2FA code, one at a time. */
const SCOPE = { private: ['Only you', User], shared: ['Chosen colleagues', Users], team: ['All of Koodh Support', Users] };

function generate(len = 20) {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%&*-_=+?'];
  const all = sets.join('');
  const pick = (chars) => chars[crypto.getRandomValues(new Uint32Array(1))[0] % chars.length];
  const out = sets.map(pick);
  while (out.length < len) out.push(pick(all));
  for (let i = out.length - 1; i > 0; i -= 1) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.join('');
}

async function copySecret(text, what = 'Password') {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied — cleared from the clipboard in 30 seconds`);
    setTimeout(() => { navigator.clipboard.readText().then((t) => { if (t === text) navigator.clipboard.writeText(''); }).catch(() => navigator.clipboard.writeText('').catch(() => {})); }, 30000);
  } catch { toast.error('Copying is not allowed in this browser'); }
}

function Unlock({ open, onOpenChange, onDone }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const { data } = await api.post('/vault/unlock', { code }); setCode(''); onOpenChange(false); onDone(data.unlocked_until); }
    catch (err) { toast.error(errText(err)); setCode(''); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-sm rounded-[28px] p-6">
        <DialogHeader><DialogTitle className="font-display text-xl">Open the password manager</DialogTitle>
          <DialogDescription className="text-zinc-500">Your 2FA code from your authenticator app. Open for 5 minutes in this session.</DialogDescription></DialogHeader>
        <form onSubmit={go} className="space-y-3 mt-2">
          <input className={`${field} text-center tracking-[0.5em] font-mono text-lg h-12`} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric" autoComplete="one-time-code" placeholder="000000" autoFocus data-testid="vault-code" />
          <button type="submit" className={`${primary} w-full justify-center`} disabled={code.length !== 6 || busy}><LockKeyOpen className="w-4 h-4" />Open</button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Editor({ item, onClose, onSaved, staff, me }) {
  const [f, setF] = useState(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!item) return;
    setF({ title: item.title || '', username: item.username || '', url: item.url || '', folder: item.folder || '', scope: item.scope || 'private',
      shared_with: item.shared_with || [], password: item.id ? undefined : generate(), notes: item.id ? undefined : '', totp: item.id ? undefined : '' });
    setShow(!item.id);
  }, [item]);
  if (!item || !f) return null;
  const save = async (e) => {
    e.preventDefault();
    const body = { ...f };
    ['password', 'notes', 'totp'].forEach((k) => { if (body[k] === undefined) delete body[k]; });
    try { if (item.id) await api.put(`/vault/${item.id}`, body); else await api.post('/vault', body); toast.success('Saved, encrypted'); onSaved(); onClose(); }
    catch (err) { toast.error(errText(err)); }
  };
  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-lg rounded-[28px] p-6">
        <DialogHeader><DialogTitle className="font-display text-xl">{item.id ? item.title : 'New item'}</DialogTitle>
          <DialogDescription className="text-zinc-500">Stored encrypted. {item.id ? 'Leave a secret field empty to keep it; type to replace it. The old password is kept as a version.' : ''}</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-3 mt-2">
          <input className={field} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Name, e.g. Proxmox veg-pve" required data-testid="vault-title" />
          <div className="grid grid-cols-2 gap-3">
            <input className={field} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} placeholder="Username" autoComplete="off" />
            <input className={field} value={f.folder} onChange={(e) => setF({ ...f, folder: e.target.value })} placeholder="Folder (optional)" />
          </div>
          <input className={field} value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="Address (optional)" />
          <div className="flex gap-2">
            <input className={`${field} font-mono`} type={show ? 'text' : 'password'} autoComplete="new-password" value={f.password ?? ''}
              onChange={(e) => setF({ ...f, password: e.target.value })} placeholder={item.id ? '•••••••• keep the current password' : 'Password'} data-testid="vault-password" />
            <button type="button" className={softBtn} onClick={() => setShow(!show)} title={show ? 'Hide' : 'Show'}>{show ? <EyeSlash className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
            <button type="button" className={softBtn} onClick={() => { setF({ ...f, password: generate() }); setShow(true); }} title="Generate a strong password"><RotateCcw className="w-4 h-4" /></button>
          </div>
          <input className={`${field} font-mono`} autoComplete="off" value={f.totp ?? ''} onChange={(e) => setF({ ...f, totp: e.target.value })}
            placeholder={item.id && item.has?.totp ? '2FA secret saved — type to replace' : "2FA secret of the account (optional) — Noxdock shows the code"} />
          <textarea className="w-full rounded-2xl bg-zinc-100 px-4 py-3 text-[13px] outline-none focus:ring-1 focus:ring-[#7380b6]" rows={2} value={f.notes ?? ''}
            onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder={item.id && item.has?.notes ? 'Notes saved — type to replace' : 'Notes (optional, encrypted)'} />
          <Select value={f.scope} onValueChange={(v) => setF({ ...f, scope: v })}>
            <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]" data-testid="vault-scope"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(SCOPE).map(([k, [l]]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
          </Select>
          {f.scope === 'shared' && (
            <div className="flex flex-wrap gap-1.5">
              {staff.filter((x) => x.id !== me?.id).map((x) => {
                const on = f.shared_with.includes(x.id);
                return <button key={x.id} type="button" onClick={() => setF({ ...f, shared_with: on ? f.shared_with.filter((i) => i !== x.id) : [...f.shared_with, x.id] })}
                  className={`h-8 px-3 rounded-full text-[12px] ${on ? 'bg-[#7380b6] text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'}`}>{x.name}</button>;
              })}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1"><button type="button" className={softBtn} onClick={onClose}>Cancel</button>
            <button type="submit" className={primary} data-testid="vault-save"><Check className="w-4 h-4" />Save</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Row({ it, unlocked, needUnlock, onEdit, onChanged }) {
  const [shown, setShown] = useState(null);
  const [code, setCode] = useState(null);
  useEffect(() => { if (!unlocked) { setShown(null); setCode(null); } }, [unlocked]);
  const reveal = async (field, then) => {
    if (!unlocked) return needUnlock(() => reveal(field, then));
    try { const { data } = await api.post(`/vault/${it.id}/reveal`, { field }); then(data); }
    catch (e) { if (e.response?.status === 423) needUnlock(() => reveal(field, then)); else toast.error(errText(e)); }
  };
  useEffect(() => { if (!shown) return undefined; const t = setTimeout(() => setShown(null), 20000); return () => clearTimeout(t); }, [shown]);
  const [Icon] = [SCOPE[it.scope]?.[1] || User];
  return (
    <li className={`py-3 flex items-center gap-3 flex-wrap ${it.archived ? 'opacity-50' : ''}`} data-testid={`vault-${it.id}`}>
      <span className="w-10 h-10 rounded-2xl bg-[#7380b6]/10 text-[#5f6ca3] flex items-center justify-center shrink-0"><Password className="w-5 h-5" /></span>
      <div className="flex-1 min-w-[200px]">
        <p className="text-[14px] font-medium text-zinc-900">{it.title}{it.folder ? <span className="text-zinc-400 font-normal"> · {it.folder}</span> : ''}</p>
        <p className="text-[12px] text-zinc-500 flex items-center gap-2 flex-wrap">
          {it.username && <button type="button" onClick={() => copySecret(it.username, 'Username')} className="hover:text-zinc-800" title="Copy username">{it.username}</button>}
          <span className="inline-flex items-center gap-1"><Icon className="w-3 h-3" />{SCOPE[it.scope]?.[0]}</span>
          {it.password_changed_at && <span>changed {ago(it.password_changed_at)}</span>}
          {it.last_shown_at && <span className="text-zinc-400">shown {ago(it.last_shown_at)} by {it.last_shown_by}</span>}
        </p>
        {shown !== null && <p className="mt-1 font-mono text-[13px] text-zinc-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5 inline-block select-all" data-testid="vault-shown">{shown}</p>}
      </div>
      {it.has?.totp && (
        <button type="button" className={softBtn} onClick={() => reveal('totp', (d) => { setCode(d); copySecret(d.code, '2FA code'); })} title="2FA code of this account">
          {code ? <span className="font-mono tracking-widest">{code.code}</span> : '2FA code'}
        </button>
      )}
      {it.url && <a href={/^https?:\/\//.test(it.url) ? it.url : `https://${it.url}`} target="_blank" rel="noopener noreferrer" className={softBtn} title="Open"><ExternalLink className="w-4 h-4" /></a>}
      {it.has?.password && <>
        <button type="button" className={softBtn} onClick={() => (shown !== null ? setShown(null) : reveal('password', (d) => setShown(d.value)))} title={shown !== null ? 'Hide' : 'Show'} data-testid={`vault-show-${it.id}`}>
          {shown !== null ? <EyeSlash className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
        <button type="button" className={primary} onClick={() => reveal('password', (d) => copySecret(d.value))} data-testid={`vault-copy-${it.id}`}><Copy className="w-4 h-4" />Copy</button>
      </>}
      {it.can_edit && <button type="button" className={softBtn} onClick={() => onEdit(it)}>Edit</button>}
      {it.can_edit && <button type="button" className="text-[12px] text-zinc-400 hover:text-zinc-700" onClick={async () => { await api.post(`/vault/${it.id}/archive`); onChanged(); }}>{it.archived ? 'Restore' : 'Archive'}</button>}
    </li>
  );
}

export default function VaultPage() {
  const { staff: me } = useAuth();
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const [archived, setArchived] = useState(false);
  const [edit, setEdit] = useState(null);
  const [staff, setStaff] = useState([]);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [after, setAfter] = useState(null);
  const [until, setUntil] = useState(null);
  const load = useCallback(() => api.get('/vault', { params: { q, archived } }).then(({ data: d }) => { setData(d); setUntil(d.unlocked_until); })
    .catch((e) => setData({ items: [], error: errText(e) })), [q, archived]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  useEffect(() => { api.get('/staff').then(({ data: d }) => setStaff(d.staff.filter((x) => !x.disabled))).catch(() => {}); }, []);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 5000); return () => clearInterval(t); }, []);
  const unlocked = !!until && new Date(until) > new Date();
  const folders = useMemo(() => [...new Set((data?.items || []).map((i) => i.folder).filter(Boolean))].sort(), [data]);
  const needUnlock = (fn) => { setAfter(() => fn); setUnlockOpen(true); };
  return (
    <div data-testid="vault-page">
      <PageHeader title="Passwords" subtitle="Koodh Support's password manager — encrypted, shared per colleague, every look logged."
        actions={<div className="flex gap-2">
          {unlocked
            ? <button type="button" className={softBtn} onClick={async () => { await api.post('/vault/lock'); setUntil(null); }} data-testid="vault-lock"><LockKeyOpen className="w-4 h-4 text-emerald-600" />Open · lock now</button>
            : <button type="button" className={softBtn} onClick={() => setUnlockOpen(true)} data-testid="vault-unlock"><LockKey className="w-4 h-4" />Locked</button>}
          <button type="button" className={primary} onClick={() => setEdit({})} data-testid="vault-new"><Plus className="w-4 h-4" />New</button></div>} />
      <div className={card}>
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <div className="relative flex-1 min-w-[220px]"><Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, username, address, folder…" className={`${field} pl-10`} /></div>
          {folders.map((fo) => <button key={fo} type="button" onClick={() => setQ(fo)} className="h-8 px-3 rounded-full bg-zinc-100 text-[12px] text-zinc-600 hover:bg-zinc-200">{fo}</button>)}
          <button type="button" onClick={() => setArchived(!archived)} className={`h-8 px-3 rounded-full text-[12px] ${archived ? 'bg-zinc-900 text-white' : 'text-zinc-500 hover:bg-zinc-100'}`}>Archive</button>
        </div>
        {data?.error ? <p className="text-[13px] text-amber-700 py-4">{data.error}</p> : !data ? <div className="h-40 rounded-2xl clara-skel" /> : data.items.length === 0
          ? <Empty icon={Vault} title={archived ? 'Nothing archived.' : 'No passwords yet.'} /> : (
            <ul className="divide-y divide-zinc-100">{data.items.map((it) => <Row key={it.id} it={it} unlocked={unlocked} needUnlock={needUnlock} onEdit={setEdit} onChanged={load} />)}</ul>
          )}
        <p className="mt-3 text-[11.5px] text-zinc-400 flex items-center gap-1.5"><Pill tone="violet">Encrypted</Pill>Passwords leave the server only after your 2FA code, one at a time; copies are cleared from the clipboard after 30 seconds.</p>
      </div>
      <Unlock open={unlockOpen} onOpenChange={setUnlockOpen} onDone={(u) => { setUntil(u); if (after) { const fn = after; setAfter(null); setTimeout(fn, 50); } }} />
      <Editor item={edit} onClose={() => setEdit(null)} onSaved={load} staff={staff} me={me} />
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import PageHeader from '../components/PageHeader';
import { card, Empty, Pill, PlatformPill } from '../components/bits';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { api, ago } from '../lib/api';
import { send, useLive, useQueue } from '../lib/live';
import { MessageCircle, Phone, PhoneIncoming, Ticket } from '../lib/icons';
import { AccountLine } from '../components/AccountCard';

const TONE = { waiting: 'amber', ringing: 'amber', active: 'green', ended: 'zinc', missed: 'red' };

/* Live chats and browser calls: what is waiting now, and the recent ones (with transcript). */
export default function LivePage() {
  const q = useQueue();
  const [hist, setHist] = useState(null);
  const [open, setOpen] = useState(null);
  const load = useCallback(() => api.get('/live').then(({ data }) => setHist(data)).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  useLive(useCallback((m) => { if (/^(chat|call)\.(gone|ended)/.test(m.t || '')) load(); }, [load]));
  const showChat = (id) => api.get(`/live/chats/${id}`).then(({ data }) => setOpen(data)).catch(() => {});
  const waiting = [...(q.calls || []).map((c) => ['call', c]), ...(q.chats || []).map((c) => ['chat', c])];

  return (
    <div data-testid="live-page">
      <PageHeader title="Live chats & calls" subtitle="Customers reach you from Help → Koodh Support in Clara and Clara Campaigns." />
      <div className={card}>
        <p className="text-[14px] font-semibold text-zinc-900 mb-2">Waiting now</p>
        {waiting.length === 0 ? <Empty icon={MessageCircle} title="Nothing waiting" text="New chats and calls ring here and on every page while you are available." /> : (
          <ul className="divide-y divide-zinc-100">
            {waiting.map(([kind, c]) => (
              <li key={kind + c.id} className="py-3 flex items-center gap-3">
                {kind === 'call' ? <PhoneIncoming className="w-4 h-4 text-emerald-600" /> : <MessageCircle className="w-4 h-4 text-[#7380b6]" />}
                <span className="flex-1 min-w-0 text-[13px] text-zinc-800 truncate">{c.customer_name} <span className="text-zinc-400">· {c.tenant_name} · {ago(c.created_at)}</span>
                  {c.account?.id && <span className="block"><AccountLine account={c.account} /></span>}</span>
                <PlatformPill platform={c.platform} name={c.platform_name} />
                <button type="button" onClick={() => send(kind === 'call' ? { t: 'call.accept', call_id: c.id } : { t: 'chat.accept', chat_id: c.id })}
                  className={`h-9 px-4 rounded-full text-white text-[12.5px] font-medium ${kind === 'call' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-[#7380b6] hover:bg-[#5f6ca3]'}`}>{kind === 'call' ? 'Answer' : 'Take'}</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="grid lg:grid-cols-2 gap-5 mt-5">
        {[['chats', 'Recent chats', MessageCircle], ['calls', 'Recent calls', Phone]].map(([k, title, Icon]) => (
          <div key={k} className={card}>
            <p className="text-[14px] font-semibold text-zinc-900 mb-2">{title}</p>
            {!hist ? <div className="h-40 rounded-2xl clara-skel" /> : hist[k].length === 0 ? <Empty icon={Icon} title="None yet" /> : (
              <ul className="divide-y divide-zinc-100">
                {hist[k].map((c) => (
                  <li key={c.id} className="py-2.5 flex items-center gap-3">
                    <Icon className="w-4 h-4 text-zinc-400" />
                    <button type="button" disabled={k !== 'chats'} onClick={() => showChat(c.id)} className="flex-1 min-w-0 text-left">
                      <span className="block text-[13px] text-zinc-800 truncate">{c.customer_name || c.customer_email}{c.account?.id && <span className="text-[#5f6ca3]"> · {c.account.name}</span>}</span>
                      <span className="block text-[11.5px] text-zinc-400 truncate">{c.tenant_name} · {ago(c.created_at)}{c.agent_name ? ` · ${c.agent_name}` : ''}{c.duration ? ` · ${Math.floor(c.duration / 60)}:${String(c.duration % 60).padStart(2, '0')}` : ''}</span>
                    </button>
                    <Pill tone={TONE[c.status]}>{c.status}</Pill>
                    {c.ticket_id && <Link to={`/tickets/${c.ticket_id}`} title="Ticket" className="text-zinc-400 hover:text-[#5f6ca3]"><Ticket className="w-4 h-4" /></Link>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-lg rounded-[28px] p-6">
          <DialogHeader>
            <DialogTitle className="font-display text-xl">Chat with {open?.customer_name}</DialogTitle>
            <DialogDescription className="text-zinc-500">{open?.tenant_name} · {ago(open?.created_at)}{open?.agent_name ? ` · ${open.agent_name}` : ''}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto space-y-2 mt-2">
            {(open?.messages || []).map((m) => (
              <div key={m.id} className={`flex ${m.by_kind === 'staff' ? 'justify-end' : ''}`}>
                <span className={`max-w-[85%] rounded-2xl px-3 py-2 text-[13px] whitespace-pre-wrap ${m.by_kind === 'staff' ? 'bg-[#7380b6] text-white' : 'bg-zinc-100 text-zinc-800'}`}>{m.text}</span>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from './ui/dropdown-menu';
import { Switch } from './ui/switch';
import { api, errText } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import { Check, ChevronDown } from '../lib/icons';

/* Your place in the queue: status + which channels you take. Lives in the top bar and the rail tile. */
export const PRESENCE = {
  available: { label: 'Available', dot: 'bg-emerald-500', hint: 'You get tickets, chats and calls' },
  busy: { label: 'Busy', dot: 'bg-orange-500', hint: 'In the queue, but nothing new rings' },
  away: { label: 'Away', dot: 'bg-amber-400', hint: 'Back soon' },
  offline: { label: 'Not in queue', dot: 'bg-zinc-400', hint: 'Nothing comes to you' },
};
const CHANNELS = [['tickets', 'Tickets'], ['chat', 'Live chat'], ['calls', 'Calls']];

export function usePresence() {
  const { staff, setStaff } = useAuth();
  const p = staff?.presence || { status: 'offline', tickets: true, chat: true, calls: true };
  const set = async (patch) => {
    try { const { data } = await api.put('/me/presence', patch); setStaff((s) => ({ ...s, presence: data.presence })); }
    catch (e) { toast.error(errText(e, 'Could not change your status')); }
  };
  return [p, set];
}

export default function PresenceMenu({ compact = false }) {
  const [p, set] = usePresence();
  const cur = PRESENCE[p.status] || PRESENCE.offline;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" data-testid="presence-trigger"
          className={`inline-flex items-center gap-2 rounded-full bg-white clara-soft h-10 ${compact ? 'px-3' : 'pl-3.5 pr-3'} text-[13px] font-medium text-zinc-700 hover:bg-zinc-50 transition-colors`}>
          <span className={`w-2.5 h-2.5 rounded-full ${cur.dot} ${p.status === 'available' ? 'nx-pulse' : ''}`} />
          {cur.label}
          <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-72 rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-lg">
        {Object.entries(PRESENCE).map(([k, v]) => (
          <DropdownMenuItem key={k} onClick={() => set({ status: k })} data-testid={`presence-${k}`}
            className="cursor-pointer rounded-xl px-3 py-2.5 focus:bg-zinc-100">
            <span className={`w-2.5 h-2.5 rounded-full ${v.dot} mr-3`} />
            <span className="flex-1">
              <span className="block text-[13px] font-medium text-zinc-800">{v.label}</span>
              <span className="block text-[11.5px] text-zinc-400">{v.hint}</span>
            </span>
            {p.status === k && <Check className="w-4 h-4 text-[#7380b6]" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator className="bg-zinc-100" />
        <p className="px-3 pt-1.5 pb-1 text-[11px] font-medium text-zinc-400">What can reach you</p>
        {CHANNELS.map(([k, label]) => (
          <label key={k} className="flex items-center justify-between px-3 py-2 rounded-xl hover:bg-zinc-50 text-[13px] text-zinc-700 cursor-pointer">
            {label}
            <Switch checked={p[k] !== false} onCheckedChange={(v) => set({ [k]: v })} data-testid={`presence-ch-${k}`} />
          </label>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent } from '../ui/dropdown-menu';

/*
 * Profile button floating in the bottom-right corner — same look as Clara's
 * ProfileDock. The menu content is passed in by the layout.
 */
export default function ProfileDock({ user, children, dotClass = "bg-emerald-500", open, onOpenChange, label }) {
  const initials = (user?.name || user?.email || '?')
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

  return (
    <div className="fixed bottom-6 right-6 z-[60] clara-dock-in" data-testid="profile-dock">
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={user?.name ? `Profile: ${user.name}${label ? ` (${label})` : ''}` : 'Profile'}
            className="relative w-14 h-14 rounded-full border-4 border-white bg-slate-900 text-white text-[15px] font-semibold flex items-center justify-center shadow-[0_18px_40px_rgba(15,23,42,0.22)] transition-transform hover:scale-105 active:scale-95 clara-dock-avatar"
            data-testid="user-menu-trigger"
          >
            {user?.avatar ? (
              <img src={user.avatar} alt="" className="w-full h-full rounded-full object-cover" data-testid="user-avatar-img" />
            ) : (
              initials
            )}
            <span className={`absolute right-[-3px] bottom-[-3px] w-3.5 h-3.5 rounded-full ${dotClass} ring-[3px] ring-white`} data-testid="presence-dot" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end" sideOffset={12} className="w-64 rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-lg">
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

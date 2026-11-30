import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Keyboard, LayoutGrid, LogOut, ShieldCheck } from 'lucide-react';
import type { AuthUser } from '../utils/auth';
import { getUserInitials } from '../utils/enterpriseHelpers';

export type DisplayDensity = 'comfortable' | 'compact';

interface StaffAccountMenuProps {
  currentUser: AuthUser;
  density: DisplayDensity;
  onChangeDensity: (density: DisplayDensity) => void;
  onOpenShortcuts: () => void;
  onOpenAdminAudit?: () => void;
  onLogout: () => void;
}

export const StaffAccountMenu: React.FC<StaffAccountMenuProps> = ({
  currentUser,
  density,
  onChangeDensity,
  onOpenShortcuts,
  onOpenAdminAudit,
  onLogout,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const initials = getUserInitials(currentUser.displayName, currentUser.username);
  const roleLabel =
    currentUser.badgeTitle?.trim() ||
    (currentUser.role === 'admin'
      ? 'System Admin'
      : currentUser.role === 'nurse'
        ? 'Infirmary Nurse'
        : 'Hostel Warden');

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        data-testid="staff-account-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        title={`${currentUser.displayName} · Account & Workspace Preferences`}
        className="h-9 pl-1.5 pr-2.5 bg-white border border-zinc-200/90 hover:bg-zinc-50 hover:border-zinc-300 rounded-xl transition-colors duration-150 flex items-center gap-2 cursor-pointer"
      >
        <span className="w-6 h-6 rounded-lg bg-zinc-900 text-white text-[11px] font-semibold flex items-center justify-center shrink-0 tabular-nums">
          {initials}
        </span>
        <span className="hidden 2xl:inline text-xs font-medium text-zinc-800 max-w-[110px] truncate">
          {currentUser.displayName}
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
      </button>

      {open && (
        <div
          role="menu"
          data-testid="staff-account-menu-popover"
          className="dropdown-enter-down absolute right-0 mt-2 w-64 rounded-2xl bg-white border border-zinc-200/90 shadow-[0_16px_40px_-10px_rgba(9,9,11,0.14)] overflow-hidden z-50"
        >
          {/* Identity Header */}
          <div className="px-4 py-3 border-b border-zinc-100 bg-zinc-50/50">
            <div className="text-sm font-semibold text-zinc-950 truncate">
              {currentUser.displayName}
            </div>
            <div className="text-xs text-zinc-500 mt-0.5 truncate">
              {roleLabel} · @{currentUser.username}
            </div>
          </div>

          {/* Display Density Switcher */}
          <div className="px-4 py-3 border-b border-zinc-100 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-600">
              <LayoutGrid className="w-3.5 h-3.5 text-zinc-400" />
              <span>Display Density</span>
            </div>
            <div
              role="group"
              aria-label="Workspace display density"
              className="grid grid-cols-2 gap-1 p-0.5 bg-zinc-100 rounded-lg"
            >
              <button
                type="button"
                data-testid="density-comfortable-btn"
                aria-pressed={density === 'comfortable'}
                onClick={() => onChangeDensity('comfortable')}
                className={`h-7 rounded-md text-xs cursor-pointer ${
                  density === 'comfortable'
                    ? 'bg-white text-zinc-950 font-semibold shadow-2xs ring-1 ring-zinc-200/80'
                    : 'text-zinc-600 font-medium hover:text-zinc-950'
                }`}
              >
                Comfortable
              </button>
              <button
                type="button"
                data-testid="density-compact-btn"
                aria-pressed={density === 'compact'}
                onClick={() => onChangeDensity('compact')}
                className={`h-7 rounded-md text-xs cursor-pointer ${
                  density === 'compact'
                    ? 'bg-white text-zinc-950 font-semibold shadow-2xs ring-1 ring-zinc-200/80'
                    : 'text-zinc-600 font-medium hover:text-zinc-950'
                }`}
              >
                Compact
              </button>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="p-1.5 space-y-0.5">
            <button
              type="button"
              role="menuitem"
              data-testid="menu-open-shortcuts-btn"
              onClick={() => {
                setOpen(false);
                onOpenShortcuts();
              }}
              className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 flex items-center justify-between gap-2 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Keyboard className="w-3.5 h-3.5 text-zinc-400" />
                <span>Keyboard Shortcuts</span>
              </span>
              <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-semibold text-zinc-500 bg-zinc-100 border border-zinc-200/80 rounded">
                ?
              </kbd>
            </button>

            {currentUser.role === 'admin' && onOpenAdminAudit && (
              <button
                type="button"
                role="menuitem"
                data-testid="menu-open-audit-btn"
                onClick={() => {
                  setOpen(false);
                  onOpenAdminAudit();
                }}
                className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 flex items-center gap-2 transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-zinc-400" />
                <span>Security &amp; Audit Log</span>
              </button>
            )}

            <div className="my-1 border-t border-zinc-100" />

            <button
              type="button"
              role="menuitem"
              data-testid="menu-logout-btn"
              onClick={() => {
                setOpen(false);
                onLogout();
              }}
              className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-rose-700 hover:text-rose-900 hover:bg-rose-50/80 flex items-center gap-2 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Lock Terminal / Sign Out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

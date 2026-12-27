import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Keyboard,
  LayoutGrid,
  LogOut,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { AuthUser } from '../utils/auth';
import { getUserInitials } from '../utils/enterpriseHelpers';

export type DisplayDensity = 'comfortable' | 'compact';

interface StaffAccountMenuProps {
  currentUser: AuthUser;
  density: DisplayDensity;
  onChangeDensity: (density: DisplayDensity) => void;
  onOpenQuickSearch?: () => void;
  onOpenShortcuts: () => void;
  onOpenExports?: () => void;
  onOpenAdmin?: () => void;
  onOpenAdminAudit?: () => void;
  onLogout: () => void;
}

export const StaffAccountMenu: React.FC<StaffAccountMenuProps> = ({
  currentUser,
  density,
  onChangeDensity,
  onOpenQuickSearch,
  onOpenShortcuts,
  onOpenExports,
  onOpenAdmin,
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
        : 'School Store');

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        data-testid="staff-account-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${currentUser.displayName} account menu`}
        onClick={() => setOpen((prev) => !prev)}
        title={`${currentUser.displayName} · Menu`}
        className="w-8 h-8 rounded-full bg-zinc-100 hover:bg-zinc-200/80 text-zinc-800 text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums transition-colors duration-150 cursor-pointer"
      >
        {initials}
      </button>

      {open && (
        <div
          role="menu"
          data-testid="staff-account-menu-popover"
          className="dropdown-enter-down absolute right-0 mt-2 w-60 rounded-2xl bg-white border border-zinc-200/90 shadow-[0_12px_32px_-8px_rgba(9,9,11,0.12)] overflow-hidden z-50"
        >
          {/* Identity Header */}
          <div className="px-4 py-3 border-b border-zinc-100">
            <div className="text-sm font-semibold text-zinc-950 truncate">
              {currentUser.displayName}
            </div>
            <div className="text-xs text-zinc-500 mt-0.5 truncate">
              {roleLabel} · @{currentUser.username}
            </div>
          </div>

          {/* Navigation & Workspace Links */}
          <div className="p-1.5 space-y-0.5 border-b border-zinc-100">
            {onOpenQuickSearch && (
              <button
                type="button"
                role="menuitem"
                data-testid="global-quick-jump-trigger"
                onClick={() => {
                  setOpen(false);
                  onOpenQuickSearch();
                }}
                className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 flex items-center justify-between gap-2 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Search className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Quick Search</span>
                </span>
                <span className="text-[11px] text-zinc-400">Ctrl K</span>
              </button>
            )}

            {onOpenExports && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onOpenExports();
                }}
                className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 flex items-center gap-2 transition-colors cursor-pointer"
              >
                {currentUser.role === 'admin' ? (
                  <FileSpreadsheet className="w-3.5 h-3.5 text-zinc-400" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-zinc-400" />
                )}
                <span>{currentUser.role === 'admin' ? 'Sheets, PDF & Excel' : 'PDF & Excel Exports'}</span>
              </button>
            )}

            {currentUser.role === 'admin' && onOpenAdmin && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onOpenAdmin();
                }}
                className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 flex items-center gap-2 transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-zinc-400" />
                <span>Admin Console</span>
              </button>
            )}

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
          </div>

          {/* Display Density Switcher */}
          <div className="px-4 py-2.5 border-b border-zinc-100 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500">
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
                    ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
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
                    ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                    : 'text-zinc-600 font-medium hover:text-zinc-950'
                }`}
              >
                Compact
              </button>
            </div>
          </div>

          {/* Secondary & Sign Out */}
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
              <span className="text-[11px] text-zinc-400">?</span>
            </button>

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
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  FileSpreadsheet,
  Keyboard,
  KeyRound,
  LogOut,
  Search,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import type { AuthUser } from '../utils/auth';
import { getUserInitials } from '../utils/enterpriseHelpers';

interface StaffAccountMenuProps {
  currentUser: AuthUser;
  onOpenQuickSearch?: () => void;
  onOpenShortcuts?: () => void;
  onOpenExports?: () => void;
  onOpenSettings?: () => void;
  onBackToInfirmary?: () => void;
  onOpenAdmin?: () => void;
  onOpenAdminAudit?: () => void;
  autoLoginEnabled?: boolean;
  autoLoginBusy?: boolean;
  onToggleAutoLogin?: () => void;
  onLogout: () => void;
  roleLabelOverride?: string;
  exportsLabelOverride?: string;
  triggerSize?: 'default' | 'mobile';
}

export const StaffAccountMenu: React.FC<StaffAccountMenuProps> = ({
  currentUser,
  onOpenQuickSearch,
  onOpenShortcuts,
  onOpenExports,
  onOpenSettings,
  onBackToInfirmary,
  onOpenAdmin,
  onOpenAdminAudit,
  autoLoginEnabled = false,
  autoLoginBusy = false,
  onToggleAutoLogin,
  onLogout,
  roleLabelOverride,
  exportsLabelOverride,
  triggerSize = 'default',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (!menuRef.current) return;
      const items = Array.from(
        menuRef.current.querySelectorAll<HTMLButtonElement>(
          '[role="menuitem"], [role="menuitemcheckbox"]'
        )
      );
      if (items.length === 0) return;
      const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        items[(currentIdx + 1) % items.length]?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        items[(currentIdx - 1 + items.length) % items.length]?.focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        items[0]?.focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        items[items.length - 1]?.focus();
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const initials = getUserInitials(currentUser.displayName, currentUser.username);
  const roleLabel =
    roleLabelOverride ||
    currentUser.badgeTitle?.trim() ||
    (currentUser.role === 'admin'
      ? 'System Admin'
      : currentUser.role === 'nurse'
        ? 'Infirmary Nurse'
        : 'Storekeeper');

  const menuItemClass =
    triggerSize === 'mobile'
      ? 'w-full px-3 py-2.5 rounded-xl text-left text-sm font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 focus:bg-zinc-50 focus:outline-none flex items-center gap-2.5 transition-colors cursor-pointer'
      : 'w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 focus:bg-zinc-50 focus:outline-none flex items-center gap-2 transition-colors cursor-pointer';

  const hasPrimaryLinks = Boolean(
    onOpenQuickSearch ||
      onOpenExports ||
      onOpenSettings ||
      onBackToInfirmary ||
      (currentUser.role === 'admin' && (onOpenAdmin || onOpenAdminAudit))
  );

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        data-testid="staff-account-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${currentUser.displayName} account menu`}
        onClick={() => setOpen((prev) => !prev)}
        title={`${currentUser.displayName} · Menu`}
        className={`${
          triggerSize === 'mobile' ? 'w-10 h-10' : 'w-9 h-9'
        } rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-900 text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums transition-colors duration-150 cursor-pointer border border-zinc-200/80`}
      >
        {initials}
      </button>

      {open && (
        <div
          ref={menuRef}
          role="menu"
          data-testid="staff-account-menu-popover"
          className="dropdown-enter-down absolute right-0 mt-2 w-64 rounded-2xl bg-white border border-zinc-200/90 shadow-[0_14px_36px_-12px_rgba(0,0,0,0.16)] overflow-hidden z-50"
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
          {hasPrimaryLinks && (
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
                  className={menuItemClass}
                >
                  <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500" />
                  <span>Quick Search</span>
                </button>
              )}

              {onOpenSettings && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onOpenSettings();
                  }}
                  className={menuItemClass}
                >
                  <Settings className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500" />
                  <span>Lists &amp; Settings</span>
                </button>
              )}

              {onBackToInfirmary && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onBackToInfirmary();
                  }}
                  className={menuItemClass}
                >
                  <ArrowLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500" />
                  <span>Back to Infirmary</span>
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
                  className={menuItemClass}
                >
                  {currentUser.role === 'admin' ? (
                    <FileSpreadsheet className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500" />
                  ) : (
                    <Download className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500" />
                  )}
                  <span>
                    {exportsLabelOverride ||
                      (currentUser.role === 'admin'
                        ? 'Sheets, PDF & Excel'
                        : 'PDF & Excel Exports')}
                  </span>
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
                  className={menuItemClass}
                >
                  <ShieldCheck className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500" />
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
                  className={menuItemClass}
                >
                  <ShieldCheck className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500" />
                  <span>Security &amp; Audit Log</span>
                </button>
              )}
            </div>
          )}

          {/* Secondary, Auto Login & Sign Out */}
          <div className="p-1.5 space-y-0.5">
            {onToggleAutoLogin && (
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={Boolean(autoLoginEnabled)}
                disabled={autoLoginBusy}
                data-testid="menu-autologin-toggle"
                onClick={() => {
                  onToggleAutoLogin();
                }}
                className={`${menuItemClass} justify-between disabled:opacity-60`}
              >
                <span className="inline-flex items-center gap-2">
                  <KeyRound className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500" />
                  <span>Auto Login</span>
                </span>
                <span
                  data-testid="menu-autologin-status"
                  className={
                    autoLoginBusy
                      ? 'text-xs font-medium text-zinc-400'
                      : autoLoginEnabled
                        ? 'text-xs font-semibold text-[#14593C]'
                        : 'text-xs font-medium text-zinc-500'
                  }
                >
                  {autoLoginBusy ? 'Saving…' : autoLoginEnabled ? 'On' : 'Off'}
                </span>
              </button>
            )}

            {onOpenShortcuts && (
              <button
                type="button"
                role="menuitem"
                data-testid="menu-open-shortcuts-btn"
                onClick={() => {
                  setOpen(false);
                  onOpenShortcuts();
                }}
                className={`${menuItemClass} justify-between`}
              >
                <span className="inline-flex items-center gap-2">
                  <Keyboard className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500" />
                  <span>Keyboard Shortcuts</span>
                </span>
                <span className="text-xs font-mono text-zinc-500">?</span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              data-testid="menu-logout-btn"
              onClick={() => {
                setOpen(false);
                onLogout();
              }}
              className={
                triggerSize === 'mobile'
                  ? 'w-full px-3 py-2.5 rounded-xl text-left text-sm font-medium text-rose-700 hover:text-rose-900 hover:bg-rose-50/80 focus:bg-rose-50/80 focus:outline-none flex items-center gap-2.5 transition-colors cursor-pointer'
                  : 'w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-rose-700 hover:text-rose-900 hover:bg-rose-50/80 focus:bg-rose-50/80 focus:outline-none flex items-center gap-2 transition-colors cursor-pointer'
              }
            >
              <LogOut className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

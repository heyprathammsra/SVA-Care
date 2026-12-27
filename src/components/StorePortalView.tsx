import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Settings,
  LogOut,
  ArrowLeft,
  Printer,
  CheckCircle2,
  AlertCircle,
  X,
  Plus,
  ArrowLeftRight,
  Package,
  History,
  Receipt,
} from 'lucide-react';
import {
  computeStoreDashboardStats,
  createEmptyStoreDatabase,
  formatStoreCurrency,
  formatStoreDateTime,
  formatStoreNumber,
  getStoreTxnLabel,
  normalizeStoreDatabase,
  type StoreDatabase,
  type StoreItemRecord,
  type StoreSettings,
  type StoreTransactionRecord,
} from '../utils/storeLogic';
import {
  SCHOOL_LOGO_FALLBACK_URL,
  SCHOOL_LOGO_URL,
  SCHOOL_NAME,
} from '../utils/seedData';
import type { AuthUser } from '../utils/auth';
import { getUserInitials } from '../utils/enterpriseHelpers';
import { StoreQuickRegisterTab, type QuickRegisterMode } from './StoreQuickRegisterTab';
import { StoreInventoryTab } from './StoreInventoryTab';
import { StoreLedgerTab } from './StoreLedgerTab';
import { StoreBillsTab } from './StoreBillsTab';
import { StoreQuickSearchModal, type StoreSearchAction } from './StoreQuickSearchModal';
import { ModalDialog } from './ModalDialog';

export type StorePortalTab = 'register' | 'inventory' | 'history' | 'bills';

interface StorePortalViewProps {
  currentUser: AuthUser;
  authToken: string;
  onLogout: () => void;
  onBackToInfirmary?: () => void;
}

interface ToastItem {
  id: number;
  type: 'success' | 'error';
  message: string;
}

type SettingsListKey =
  | 'categories'
  | 'units'
  | 'departments'
  | 'locations'
  | 'staff_names'
  | 'vendor_names';

const SETTINGS_LIST_META: Array<{
  key: SettingsListKey;
  label: string;
  shortLabel: string;
  placeholder: string;
  helper: string;
}> = [
  {
    key: 'categories',
    label: 'Item Categories',
    shortLabel: 'Categories',
    placeholder: 'e.g. Art Supplies',
    helper: 'Groups inventory items and vendor bills.',
  },
  {
    key: 'units',
    label: 'Measurement Units',
    shortLabel: 'Units',
    placeholder: 'e.g. carton, jar, tin',
    helper: 'Shown next to quantities when issuing or receiving.',
  },
  {
    key: 'departments',
    label: 'Departments & Sections',
    shortLabel: 'Departments',
    placeholder: 'e.g. Music Room',
    helper: 'Optional tag when issuing supplies to staff.',
  },
  {
    key: 'locations',
    label: 'Storage Locations & Racks',
    shortLabel: 'Locations',
    placeholder: 'e.g. Rack D, Basement',
    helper: 'Helps find items quickly in the storeroom.',
  },
  {
    key: 'staff_names',
    label: 'Saved Staff Names',
    shortLabel: 'Staff',
    placeholder: 'e.g. Mr. Rajesh Kumar',
    helper: 'New names entered on Issue slips are saved automatically.',
  },
  {
    key: 'vendor_names',
    label: 'Saved Vendors & Suppliers',
    shortLabel: 'Vendors',
    placeholder: 'e.g. National Stationers',
    helper: 'New vendors entered on Receive slips are saved automatically.',
  },
];

const CLIENT_DEVICE_ID = `store-${Math.random().toString(36).slice(2, 10)}`;

export const StorePortalView: React.FC<StorePortalViewProps> = ({
  currentUser,
  authToken,
  onLogout,
  onBackToInfirmary,
}) => {
  const [db, setDb] = useState<StoreDatabase>(() => createEmptyStoreDatabase());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<StorePortalTab>('register');
  const [inventoryLowStockInit, setInventoryLowStockInit] = useState(false);
  const [registerPrefill, setRegisterPrefill] = useState<{
    mode: QuickRegisterMode;
    itemId?: string;
    nonce: number;
  } | null>(null);

  const [showSearch, setShowSearch] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const mobileAccountMenuRef = useRef<HTMLDivElement>(null);
  const [slipModalId, setSlipModalId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeqRef = useRef(0);

  // Interactive Settings list editor state
  const [settingsDraft, setSettingsDraft] = useState<StoreSettings>(() => createEmptyStoreDatabase().settings);
  const [activeSettingsKey, setActiveSettingsKey] = useState<SettingsListKey>('categories');
  const [newListEntry, setNewListEntry] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  const pushToast = useCallback((type: 'success' | 'error', message: string) => {
    const id = ++toastSeqRef.current;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const fetchStoreState = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch('/api/store/state', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok || data.status !== 'ok') {
        throw new Error(data.message || 'Unable to load School Store database.');
      }
      setDb(normalizeStoreDatabase(data.storeDb));
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to connect to School Store server.'
      );
    } finally {
      setLoading(false);
    }
  }, [authToken, onLogout]);

  useEffect(() => {
    void fetchStoreState();
  }, [fetchStoreState]);

  // Close account popover on outside click / Escape
  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inDesktop = accountMenuRef.current?.contains(target);
      const inMobile = mobileAccountMenuRef.current?.contains(target);
      if (!inDesktop && !inMobile) {
        setAccountMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [accountMenuOpen]);

  // Real-time SSE listener (strictly isolated to store-state-update events)
  useEffect(() => {
    if (!authToken) return;
    let source: EventSource | null = null;
    let cancelled = false;

    const connect = async () => {
      try {
        const res = await fetch('/api/auth/stream-ticket', {
          method: 'POST',
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!data?.ticket || cancelled) return;

        source = new EventSource(`/api/stream?ticket=${encodeURIComponent(data.ticket)}`);
        source.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data);
            if (payload?.type === 'store-state-update' && payload.storeDb) {
              if (payload.sourceDeviceId && payload.sourceDeviceId === CLIENT_DEVICE_ID) return;
              setDb(normalizeStoreDatabase(payload.storeDb));
            }
          } catch {
            // Ignore malformed SSE heartbeats
          }
        };
      } catch {
        // Non-fatal: manual refresh / next mutation still fetches latest
      }
    };

    void connect();
    return () => {
      cancelled = true;
      source?.close();
    };
  }, [authToken]);

  // Global keyboard shortcut: Ctrl+/ or Ctrl+K opens isolated Store Quick Search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key.toLowerCase() === 'k' || e.key === '/')) {
        e.preventDefault();
        setShowSearch((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleMutate = useCallback(
    async (
      action: string,
      payload: Record<string, unknown>
    ): Promise<{
      ok: boolean;
      message: string;
      slipId?: string;
      item?: StoreItemRecord;
      transactions?: StoreTransactionRecord[];
    }> => {
      try {
        const res = await fetch('/api/store/mutate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            action,
            deviceId: CLIENT_DEVICE_ID,
            ...payload,
          }),
        });
        if (res.status === 401) {
          onLogout();
          return { ok: false, message: 'Session expired. Please sign in again.' };
        }
        const data = await res.json();
        if (!res.ok || data.status !== 'ok') {
          return { ok: false, message: data.message || 'Could not save entry.' };
        }
        if (data.storeDb) {
          setDb(normalizeStoreDatabase(data.storeDb));
        }
        return {
          ok: true,
          message: data.message || 'Saved.',
          slipId: data.slipId,
          item: data.item,
          transactions: data.transactions,
        };
      } catch {
        return { ok: false, message: 'Network error. Please try again.' };
      }
    },
    [authToken, onLogout]
  );

  const openSettings = () => {
    setSettingsDraft({
      categories: [...db.settings.categories],
      units: [...db.settings.units],
      departments: [...db.settings.departments],
      locations: [...db.settings.locations],
      staff_names: [...db.settings.staff_names],
      vendor_names: [...db.settings.vendor_names],
      currency_symbol: db.settings.currency_symbol || '₹',
    });
    setActiveSettingsKey('categories');
    setNewListEntry('');
    setShowSettings(true);
  };

  const handleAddSettingEntry = () => {
    const clean = newListEntry.trim().slice(0, 80);
    if (!clean) return;
    setSettingsDraft((prev) => {
      const currentList = prev[activeSettingsKey];
      if (currentList.some((entry) => entry.toLowerCase() === clean.toLowerCase())) {
        pushToast('error', `"${clean}" is already in this list.`);
        return prev;
      }
      return {
        ...prev,
        [activeSettingsKey]: [...currentList, clean],
      };
    });
    setNewListEntry('');
  };

  const handleRemoveSettingEntry = (key: SettingsListKey, entry: string) => {
    setSettingsDraft((prev) => ({
      ...prev,
      [key]: prev[key].filter((v) => v !== entry),
    }));
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await handleMutate('updateSettings', {
        settings: {
          ...settingsDraft,
          currency_symbol: settingsDraft.currency_symbol.trim() || '₹',
        },
      });
      if (!res.ok) {
        pushToast('error', res.message);
        return;
      }
      pushToast('success', res.message);
      setShowSettings(false);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleExecuteSearch = (action: StoreSearchAction) => {
    setShowSearch(false);
    if (action.kind === 'tab') {
      if (action.tab === 'inventory') setInventoryLowStockInit(false);
      setActiveTab(action.tab);
    } else if (action.kind === 'issue') {
      setRegisterPrefill({ mode: 'issue', itemId: action.itemId, nonce: Date.now() });
      setActiveTab('register');
    } else if (action.kind === 'receive') {
      setRegisterPrefill({ mode: 'receive', itemId: action.itemId, nonce: Date.now() });
      setActiveTab('register');
    } else if (action.kind === 'slip') {
      setSlipModalId(action.slipId);
    }
  };

  const stats = useMemo(() => computeStoreDashboardStats(db), [db]);
  const slipTransactions = useMemo(
    () => (slipModalId ? db.transactions.filter((t) => t.slip_id === slipModalId) : []),
    [db.transactions, slipModalId]
  );

  const slipFirst = slipTransactions[0];
  const currency = db.settings.currency_symbol || '₹';
  // Only incoming goods receipts show purchase rates/amounts; staff issues are for school use (no charge)
  const slipHasCost = useMemo(
    () =>
      slipFirst?.type === 'receive_goods' &&
      slipTransactions.some((t) => t.line_total !== undefined && t.line_total > 0),
    [slipFirst?.type, slipTransactions]
  );
  const slipTotal = useMemo(
    () =>
      slipFirst?.type === 'receive_goods'
        ? slipTransactions.reduce((sum, t) => sum + Number(t.line_total || 0), 0)
        : 0,
    [slipFirst?.type, slipTransactions]
  );

  const navItems: Array<{
    id: StorePortalTab;
    label: string;
    mobileLabel: string;
    badge?: number;
  }> = [
    { id: 'register', label: 'Issue & Receive', mobileLabel: 'Register' },
    {
      id: 'inventory',
      label: 'Inventory',
      mobileLabel: 'Inventory',
      badge: stats.lowStockCount > 0 ? stats.lowStockCount : undefined,
    },
    { id: 'history', label: 'Stock History', mobileLabel: 'History' },
    {
      id: 'bills',
      label: 'Bills',
      mobileLabel: 'Bills',
      badge: stats.pendingBillsCount > 0 ? stats.pendingBillsCount : undefined,
    },
  ];

  const jumpToIssue = (itemId?: string) => {
    setRegisterPrefill({ mode: 'issue', itemId, nonce: Date.now() });
    setActiveTab('register');
  };

  const initials = getUserInitials(currentUser.displayName, currentUser.username);
  const activeSettingsMeta =
    SETTINGS_LIST_META.find((m) => m.key === activeSettingsKey) || SETTINGS_LIST_META[0];
  const activeSettingsList = settingsDraft[activeSettingsKey];

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-950 flex flex-col font-sans selection:bg-zinc-900 selection:text-white">
      {/* DESKTOP HEADER — Crisp 3-zone rhythm matching Infirmary */}
      <header className="hidden sm:flex sticky top-0 z-40 chrome-sticky bg-white border-b border-zinc-200/80 h-16 px-4 lg:px-8 items-center justify-between gap-4 print:hidden">
        {/* Zone 1: School Crest + Store Identity */}
        <button
          type="button"
          onClick={() => setActiveTab('register')}
          className="flex items-center gap-3 min-w-0 shrink-0 text-left cursor-pointer"
        >
          <img
            src={SCHOOL_LOGO_URL}
            onError={(e) => {
              const target = e.currentTarget;
              if (target.src !== SCHOOL_LOGO_FALLBACK_URL) {
                target.src = SCHOOL_LOGO_FALLBACK_URL;
              }
            }}
            alt={SCHOOL_NAME}
            className="h-9 w-auto object-contain select-none shrink-0 sva-logo-crisp"
          />
          <div className="min-w-0 leading-tight">
            <div className="text-xs font-semibold text-teal-700">School Store</div>
            <div className="text-[15px] font-semibold font-display text-zinc-950 tracking-tight truncate max-w-[180px] lg:max-w-[260px]">
              {SCHOOL_NAME}
            </div>
          </div>
        </button>

        {/* Zone 2: Clean h-16 underline navigation */}
        <nav
          className="flex items-center gap-1 text-sm font-medium text-zinc-500"
          aria-label="School Store navigation"
        >
          {navItems.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id === 'inventory') setInventoryLowStockInit(false);
                  setActiveTab(tab.id);
                }}
                className={`relative h-16 px-3.5 flex items-center gap-1.5 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-zinc-950 font-semibold after:content-[""] after:absolute after:bottom-0 after:left-2.5 after:right-2.5 after:h-[2px] after:rounded-full after:bg-zinc-900'
                    : 'hover:text-zinc-900'
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`text-xs tabular-nums font-semibold ${
                      tab.id === 'inventory' ? 'text-amber-700' : 'text-zinc-500'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Quick Search + Primary CTA + Account Avatar Popover */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSearch(true)}
            aria-label="Quick search store (Ctrl+/)"
            title="Quick Search (Ctrl+/)"
            className="h-9 w-9 rounded-xl text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Search className="w-4 h-4" />
          </button>

          {activeTab !== 'register' && (
            <button
              type="button"
              onClick={() => jumpToIssue()}
              className="h-9 px-3.5 text-xs font-semibold rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 bg-zinc-900 text-white hover:bg-zinc-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.25]" />
              <span>Issue / Receive</span>
            </button>
          )}

          {/* Account Menu Popover matching StaffAccountMenu */}
          <div ref={accountMenuRef} className="relative shrink-0">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={accountMenuOpen}
              aria-label={`${currentUser.displayName} account menu`}
              onClick={() => setAccountMenuOpen((prev) => !prev)}
              title={`${currentUser.displayName} · Menu`}
              className="w-9 h-9 rounded-full bg-zinc-100 hover:bg-zinc-200/80 text-zinc-800 text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums transition-colors cursor-pointer"
            >
              {initials}
            </button>

            {accountMenuOpen && (
              <div
                role="menu"
                className="dropdown-enter-down absolute right-0 mt-2 w-60 rounded-2xl bg-white border border-zinc-200/90 shadow-[0_12px_32px_-8px_rgba(9,9,11,0.12)] overflow-hidden z-50"
              >
                <div className="px-4 py-3 border-b border-zinc-100">
                  <div className="text-sm font-semibold text-zinc-950 truncate">
                    {currentUser.displayName}
                  </div>
                  <div className="text-xs text-zinc-500 mt-0.5 truncate">
                    {currentUser.role === 'admin' ? 'System Admin' : 'Storekeeper'} · @{currentUser.username}
                  </div>
                </div>

                <div className="p-1.5 space-y-0.5 border-b border-zinc-100">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setShowSearch(true);
                    }}
                    className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Search className="w-3.5 h-3.5 text-zinc-400" />
                      <span>Quick Search</span>
                    </span>
                    <span className="text-xs text-zinc-400 font-mono">Ctrl /</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      openSettings();
                    }}
                    className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 flex items-center gap-2 cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5 text-zinc-400" />
                    <span>Lists &amp; Settings</span>
                  </button>

                  {onBackToInfirmary && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onBackToInfirmary();
                      }}
                      className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 flex items-center gap-2 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5 text-zinc-400" />
                      <span>Back to Infirmary</span>
                    </button>
                  )}
                </div>

                <div className="p-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-rose-700 hover:text-rose-900 hover:bg-rose-50/80 flex items-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* MOBILE HEADER — Clean chrome matching Infirmary */}
      <header className="sm:hidden sticky top-0 z-40 chrome-sticky bg-white border-b border-zinc-200/80 px-4 h-14 flex items-center justify-between gap-2 print:hidden">
        <button
          type="button"
          onClick={() => setActiveTab('register')}
          className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
        >
          <img
            src={SCHOOL_LOGO_URL}
            onError={(e) => {
              const target = e.currentTarget;
              if (target.src !== SCHOOL_LOGO_FALLBACK_URL) {
                target.src = SCHOOL_LOGO_FALLBACK_URL;
              }
            }}
            alt={SCHOOL_NAME}
            className="h-8 w-auto object-contain shrink-0 sva-logo-crisp"
          />
          <div className="min-w-0 leading-tight">
            <div className="text-xs font-semibold text-teal-700">School Store</div>
            <div className="text-sm font-semibold text-zinc-950 font-display tracking-tight truncate">
              {SCHOOL_NAME}
            </div>
          </div>
        </button>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSearch(true)}
            aria-label="Search store"
            className="h-9 w-9 rounded-xl text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Search className="w-[18px] h-[18px]" />
          </button>

          <div ref={mobileAccountMenuRef} className="relative shrink-0">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={accountMenuOpen}
              aria-label={`${currentUser.displayName} account menu`}
              onClick={() => setAccountMenuOpen((prev) => !prev)}
              className="w-9 h-9 rounded-full bg-zinc-100 hover:bg-zinc-200/80 text-zinc-800 text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums transition-colors cursor-pointer"
            >
              {initials}
            </button>

            {accountMenuOpen && (
              <div
                role="menu"
                className="dropdown-enter-down absolute right-0 mt-2 w-60 rounded-2xl bg-white border border-zinc-200/90 shadow-[0_12px_32px_-8px_rgba(9,9,11,0.12)] overflow-hidden z-50"
              >
                <div className="px-4 py-3 border-b border-zinc-100">
                  <div className="text-sm font-semibold text-zinc-950 truncate">
                    {currentUser.displayName}
                  </div>
                  <div className="text-xs text-zinc-500 mt-0.5 truncate">
                    {currentUser.role === 'admin' ? 'System Admin' : 'Storekeeper'} · @{currentUser.username}
                  </div>
                </div>

                <div className="p-1.5 space-y-0.5 border-b border-zinc-100">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      openSettings();
                    }}
                    className="w-full px-3 py-2.5 rounded-xl text-left text-sm font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Settings className="w-4 h-4 text-zinc-400" />
                    <span>Lists &amp; Settings</span>
                  </button>

                  {onBackToInfirmary && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onBackToInfirmary();
                      }}
                      className="w-full px-3 py-2.5 rounded-xl text-left text-sm font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 flex items-center gap-2.5 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4 text-zinc-400" />
                      <span>Back to Infirmary</span>
                    </button>
                  )}
                </div>

                <div className="p-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full px-3 py-2.5 rounded-xl text-left text-sm font-medium text-rose-700 hover:text-rose-900 hover:bg-rose-50/80 flex items-center gap-2.5 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="max-w-6xl w-full mx-auto px-4 sm:px-8 pt-4 pb-24 sm:py-6 flex-1 flex flex-col gap-5 print:hidden">

        {loading ? (
          <div className="space-y-5">
            <div className="h-16 bg-white border border-zinc-200/80 rounded-2xl animate-pulse" />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 h-96 bg-white border border-zinc-200/80 rounded-2xl animate-pulse" />
              <div className="lg:col-span-4 h-72 bg-white border border-zinc-200/80 rounded-2xl animate-pulse" />
            </div>
          </div>
        ) : loadError ? (
          <div className="max-w-md mx-auto mt-12 p-6 bg-white border border-rose-200/80 rounded-2xl text-center">
            <AlertCircle className="w-6 h-6 text-rose-600 mx-auto" />
            <p className="mt-2.5 text-sm font-semibold text-zinc-950 font-display">
              Could not load School Store
            </p>
            <p className="mt-1 text-xs text-zinc-600">{loadError}</p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void fetchStoreState();
              }}
              className="mt-4 h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : (
          <div key={activeTab} className="page-enter">
            {activeTab === 'register' && (
              <StoreQuickRegisterTab
                db={db}
                prefill={registerPrefill}
                onMutate={handleMutate}
                onJumpToInventory={(lowOnly) => {
                  setInventoryLowStockInit(Boolean(lowOnly));
                  setActiveTab('inventory');
                }}
                onJumpToHistory={() => setActiveTab('history')}
                onOpenSlip={(slipId) => setSlipModalId(slipId)}
                onToast={pushToast}
              />
            )}

            {activeTab === 'inventory' && (
              <StoreInventoryTab
                key={inventoryLowStockInit ? 'inv-low' : 'inv-all'}
                db={db}
                initialLowStockOnly={inventoryLowStockInit}
                onMutate={handleMutate}
                onQuickIssueItem={(itemId) => {
                  setRegisterPrefill({ mode: 'issue', itemId, nonce: Date.now() });
                  setActiveTab('register');
                }}
                onQuickReceiveItem={(itemId) => {
                  setRegisterPrefill({ mode: 'receive', itemId, nonce: Date.now() });
                  setActiveTab('register');
                }}
                onToast={pushToast}
              />
            )}

            {activeTab === 'history' && (
              <StoreLedgerTab
                db={db}
                onMutate={handleMutate}
                onOpenSlip={(slipId) => setSlipModalId(slipId)}
                onToast={pushToast}
              />
            )}

            {activeTab === 'bills' && (
              <StoreBillsTab
                db={db}
                onMutate={handleMutate}
                onOpenSlip={(slipId) => setSlipModalId(slipId)}
                onToast={pushToast}
              />
            )}
          </div>
        )}
      </main>

      {/* MOBILE FIXED 4-TAB BOTTOM NAVIGATION BAR (matching Infirmary) */}
      <nav
        aria-label="School Store mobile navigation"
        className="sm:hidden fixed bottom-0 inset-x-0 z-40 chrome-sticky bg-white/95 backdrop-blur-md border-t border-zinc-200/80 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] pt-1.5 print:hidden"
      >
        <div className="grid grid-cols-4 items-center px-1.5">
          {navItems.map((tab) => {
            const active = activeTab === tab.id;
            const Icon =
              tab.id === 'register'
                ? ArrowLeftRight
                : tab.id === 'inventory'
                  ? Package
                  : tab.id === 'history'
                    ? History
                    : Receipt;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id === 'inventory') setInventoryLowStockInit(false);
                  setActiveTab(tab.id);
                }}
                className={`flex flex-col items-center justify-center py-1 px-1 rounded-xl transition-colors duration-150 cursor-pointer ${
                  active ? 'text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-zinc-700'
                }`}
              >
                <div
                  className={`relative p-1.5 rounded-lg transition-colors duration-150 ${
                    active ? 'bg-zinc-100 text-zinc-950' : ''
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  {tab.badge !== undefined && (
                    <span
                      className={`absolute -top-0.5 -right-1 px-1 min-w-[17px] h-[17px] text-white text-[10px] font-semibold rounded-full flex items-center justify-center ring-2 ring-white tabular-nums ${
                        tab.id === 'inventory' ? 'bg-amber-600' : 'bg-zinc-900'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </div>
                <span className="text-xs leading-tight mt-0.5 whitespace-nowrap">
                  {tab.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Quiet Footer */}
      <footer className="hidden sm:block border-t border-zinc-200/80 px-4 sm:px-8 py-4 mt-8 print:hidden">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-400">
          <span>{SCHOOL_NAME} · School Store Portal</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={openSettings}
              className="hover:text-zinc-700 transition-colors cursor-pointer"
            >
              Lists &amp; Settings
            </button>
            <button
              type="button"
              onClick={() => setShowSearch(true)}
              className="hover:text-zinc-700 transition-colors cursor-pointer"
            >
              Quick Search (Ctrl+/)
            </button>
          </div>
        </div>
      </footer>

      {/* Printable Slip Modal */}
      {slipModalId && slipFirst && (
        <ModalDialog
          open
          onClose={() => setSlipModalId(null)}
          title={
            slipFirst.type === 'issue_staff'
              ? 'Staff Issue Slip'
              : slipFirst.type === 'receive_goods'
                ? 'Goods Received Slip'
                : 'Stock Adjustment Record'
          }
          subtitle={`${slipFirst.slip_id} · ${formatStoreDateTime(slipFirst.txn_datetime || slipFirst.created_at)}`}
          maxWidthClass="max-w-xl"
          footer={
            <>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Slip
              </button>
              <button
                type="button"
                onClick={() => setSlipModalId(null)}
                className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl cursor-pointer"
              >
                Done
              </button>
            </>
          }
        >
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 bg-zinc-50/70 rounded-xl p-4">
              {slipFirst.staff_name && (
                <div>
                  <div className="text-xs text-zinc-500">Issued To</div>
                  <div className="font-semibold text-zinc-950 mt-0.5">{slipFirst.staff_name}</div>
                </div>
              )}
              {slipFirst.department && (
                <div>
                  <div className="text-xs text-zinc-500">Department</div>
                  <div className="font-medium text-zinc-900 mt-0.5">{slipFirst.department}</div>
                </div>
              )}
              {slipFirst.vendor_name && (
                <div>
                  <div className="text-xs text-zinc-500">Supplier / Vendor</div>
                  <div className="font-semibold text-zinc-950 mt-0.5">{slipFirst.vendor_name}</div>
                </div>
              )}
              {slipFirst.bill_number && (
                <div>
                  <div className="text-xs text-zinc-500">Bill / Challan No.</div>
                  <div className="font-medium text-zinc-900 mt-0.5 tabular-nums">
                    {slipFirst.bill_number}
                  </div>
                </div>
              )}
              <div>
                <div className="text-xs text-zinc-500">Recorded By</div>
                <div className="font-medium text-zinc-900 mt-0.5">{slipFirst.recorded_by}</div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Movement</div>
                <div className="font-medium text-zinc-900 mt-0.5">
                  {slipFirst.is_reversal ? 'Reversal' : getStoreTxnLabel(slipFirst.type)} ·{' '}
                  <span className="tabular-nums">
                    {slipTransactions.length} item{slipTransactions.length === 1 ? '' : 's'}
                  </span>
                </div>
              </div>
            </div>

            {slipFirst.type === 'issue_staff' && (
              <div className="text-xs text-zinc-500">
                Issued for school / internal use — no charge.
              </div>
            )}

            <div className="border-y border-zinc-200/80 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-200/80 text-xs font-semibold text-zinc-500">
                    <th className="py-2.5 pr-3">Item</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    {slipHasCost && <th className="py-2.5 px-3 text-right">Rate</th>}
                    {slipHasCost && <th className="py-2.5 px-3 text-right">Amount</th>}
                    <th className="py-2.5 pl-3 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 text-sm">
                  {slipTransactions.map((t) => (
                    <tr key={t.txn_id}>
                      <td className="py-3 pr-3">
                        <div className="font-medium text-zinc-950">{t.item_name}</div>
                        {t.reference_note && (
                          <div className="text-xs text-zinc-500 mt-0.5">{t.reference_note}</div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-semibold tabular-nums whitespace-nowrap">
                        {t.change_qty > 0 ? '+' : ''}
                        {formatStoreNumber(t.change_qty)} {t.item_unit}
                      </td>
                      {slipHasCost && (
                        <td className="py-3 px-3 text-right text-zinc-500 tabular-nums whitespace-nowrap">
                          {t.unit_cost !== undefined ? formatStoreCurrency(t.unit_cost, currency) : '—'}
                        </td>
                      )}
                      {slipHasCost && (
                        <td className="py-3 px-3 text-right font-medium text-zinc-900 tabular-nums whitespace-nowrap">
                          {t.line_total !== undefined ? formatStoreCurrency(t.line_total, currency) : '—'}
                        </td>
                      )}
                      <td className="py-3 pl-3 text-right text-zinc-600 tabular-nums whitespace-nowrap">
                        {formatStoreNumber(t.balance_after)} {t.item_unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {slipHasCost && slipTotal > 0 && (
              <div className="text-right text-sm text-zinc-600 tabular-nums">
                Total Purchase Value:{' '}
                <span className="font-semibold text-zinc-950">
                  {formatStoreCurrency(slipTotal, currency)}
                </span>
              </div>
            )}
          </div>
        </ModalDialog>
      )}

      {/* Print-only institutional slip layout */}
      {slipModalId && slipFirst && (
        <div className="hidden print:block p-8 bg-white text-zinc-900 max-w-2xl mx-auto">
          <div className="border-b-2 border-zinc-900 pb-4 mb-5 flex justify-between items-center gap-4">
            <div className="flex items-center gap-3">
              <img
                src={SCHOOL_LOGO_URL}
                alt={SCHOOL_NAME}
                className="h-12 w-auto object-contain"
              />
              <div>
                <h1 className="text-lg font-bold tracking-tight">{SCHOOL_NAME}</h1>
                <p className="text-xs text-zinc-600 font-medium">
                  School Store ·{' '}
                  {slipFirst.type === 'issue_staff'
                    ? 'Staff Issue Slip'
                    : slipFirst.type === 'receive_goods'
                      ? 'Goods Received Slip'
                      : 'Stock Adjustment Record'}
                </p>
              </div>
            </div>
            <div className="text-right text-xs tabular-nums">
              <div className="font-bold text-zinc-950">{slipFirst.slip_id}</div>
              <div className="text-zinc-600 mt-0.5">
                {formatStoreDateTime(slipFirst.txn_datetime || slipFirst.created_at)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs mb-5 bg-zinc-50 border border-zinc-200 rounded-lg p-3">
            {slipFirst.staff_name && (
              <div>
                <span className="text-zinc-500">Issued To:</span>{' '}
                <strong>{slipFirst.staff_name}</strong>
              </div>
            )}
            {slipFirst.department && (
              <div>
                <span className="text-zinc-500">Department:</span>{' '}
                <strong>{slipFirst.department}</strong>
              </div>
            )}
            {slipFirst.vendor_name && (
              <div>
                <span className="text-zinc-500">Supplier:</span>{' '}
                <strong>{slipFirst.vendor_name}</strong>
              </div>
            )}
            {slipFirst.bill_number && (
              <div>
                <span className="text-zinc-500">Bill / Challan:</span>{' '}
                <strong className="tabular-nums">{slipFirst.bill_number}</strong>
              </div>
            )}
            <div>
              <span className="text-zinc-500">Recorded By:</span> {slipFirst.recorded_by}
            </div>
            <div>
              <span className="text-zinc-500">Total Items:</span>{' '}
              <span className="tabular-nums">{slipTransactions.length}</span>
            </div>
            {slipFirst.type === 'issue_staff' && (
              <div className="col-span-2 text-zinc-600 italic">
                Issued for school / internal use — no charge.
              </div>
            )}
          </div>

          <table className="w-full text-xs border-collapse border border-zinc-300">
            <thead>
              <tr className="bg-zinc-100">
                <th className="border border-zinc-300 py-2 px-3 text-left w-10">#</th>
                <th className="border border-zinc-300 py-2 px-3 text-left">Item</th>
                <th className="border border-zinc-300 py-2 px-3 text-right">Qty</th>
                {slipHasCost && (
                  <th className="border border-zinc-300 py-2 px-3 text-right">Rate</th>
                )}
                {slipHasCost && (
                  <th className="border border-zinc-300 py-2 px-3 text-right">Amount</th>
                )}
                <th className="border border-zinc-300 py-2 px-3 text-left">Note</th>
              </tr>
            </thead>
            <tbody>
              {slipTransactions.map((t, idx) => (
                <tr key={t.txn_id}>
                  <td className="border border-zinc-300 py-2 px-3 tabular-nums text-zinc-500">
                    {idx + 1}
                  </td>
                  <td className="border border-zinc-300 py-2 px-3 font-medium">{t.item_name}</td>
                  <td className="border border-zinc-300 py-2 px-3 text-right tabular-nums whitespace-nowrap">
                    {formatStoreNumber(Math.abs(t.change_qty))} {t.item_unit}
                  </td>
                  {slipHasCost && (
                    <td className="border border-zinc-300 py-2 px-3 text-right tabular-nums whitespace-nowrap">
                      {t.unit_cost !== undefined ? formatStoreCurrency(t.unit_cost, currency) : '—'}
                    </td>
                  )}
                  {slipHasCost && (
                    <td className="border border-zinc-300 py-2 px-3 text-right tabular-nums whitespace-nowrap">
                      {t.line_total !== undefined ? formatStoreCurrency(t.line_total, currency) : '—'}
                    </td>
                  )}
                  <td className="border border-zinc-300 py-2 px-3 text-zinc-600">
                    {t.reference_note || ''}
                  </td>
                </tr>
              ))}
            </tbody>
            {slipHasCost && slipTotal > 0 && (
              <tfoot>
                <tr className="bg-zinc-50 font-semibold">
                  <td
                    colSpan={4}
                    className="border border-zinc-300 py-2 px-3 text-right"
                  >
                    Total
                  </td>
                  <td className="border border-zinc-300 py-2 px-3 text-right tabular-nums">
                    {formatStoreCurrency(slipTotal, currency)}
                  </td>
                  <td className="border border-zinc-300 py-2 px-3" />
                </tr>
              </tfoot>
            )}
          </table>

          <div className="mt-16 flex justify-between text-xs pt-2">
            <div className="border-t border-zinc-400 pt-1.5 w-44 text-center">Storekeeper Signature</div>
            <div className="border-t border-zinc-400 pt-1.5 w-44 text-center">
              {slipFirst.type === 'issue_staff' ? 'Received By (Staff)' : 'Checked & Verified By'}
            </div>
          </div>
        </div>
      )}

      {/* Interactive Store Lists & Settings Modal */}
      {showSettings && (
        <ModalDialog
          open
          onClose={() => setShowSettings(false)}
          title="Store Lists & Preferences"
          subtitle="Manage quick-select dropdown options. New staff, vendors, and categories are also added automatically."
          maxWidthClass="max-w-2xl"
          footer={
            <>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="store-settings-form"
                disabled={savingSettings}
                className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {savingSettings ? 'Saving...' : 'Save Changes'}
              </button>
            </>
          }
        >
          <form id="store-settings-form" onSubmit={handleSaveSettings} className="space-y-5">
            {/* List Switcher Tabs */}
            <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-xl overflow-x-auto no-scrollbar">
              {SETTINGS_LIST_META.map((meta) => {
                const active = activeSettingsKey === meta.key;
                const count = settingsDraft[meta.key].length;
                return (
                  <button
                    key={meta.key}
                    type="button"
                    onClick={() => {
                      setActiveSettingsKey(meta.key);
                      setNewListEntry('');
                    }}
                    className={`px-3 py-1.5 text-xs rounded-lg whitespace-nowrap transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                      active
                        ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                        : 'text-zinc-600 hover:text-zinc-950 font-medium'
                    }`}
                  >
                    <span>{meta.shortLabel}</span>
                    <span className="text-xs text-zinc-400 tabular-nums">{count}</span>
                  </button>
                );
              })}
            </div>

            {/* Active List Editor */}
            <div className="space-y-3">
              <div>
                <div className="text-sm font-semibold text-zinc-950">{activeSettingsMeta.label}</div>
                <p className="text-xs text-zinc-500 mt-0.5">{activeSettingsMeta.helper}</p>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newListEntry}
                  onChange={(e) => setNewListEntry(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSettingEntry();
                    }
                  }}
                  placeholder={activeSettingsMeta.placeholder}
                  className="flex-1 h-10 px-3.5 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 transition-colors"
                />
                <button
                  type="button"
                  onClick={handleAddSettingEntry}
                  disabled={!newListEntry.trim()}
                  className="h-10 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl disabled:opacity-40 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              </div>

              {activeSettingsList.length === 0 ? (
                <div className="py-8 text-center text-sm text-zinc-400 bg-zinc-50/60 rounded-xl border border-dashed border-zinc-200">
                  No saved entries yet. Add one above or type a new value directly on any form.
                </div>
              ) : (
                <div className="flex flex-wrap gap-2 max-h-52 overflow-y-auto enterprise-scroll p-1">
                  {activeSettingsList.map((entry) => (
                    <span
                      key={entry}
                      className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 rounded-lg bg-zinc-100 text-xs font-medium text-zinc-800"
                    >
                      <span>{entry}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${entry}`}
                        onClick={() => handleRemoveSettingEntry(activeSettingsKey, entry)}
                        className="w-5 h-5 rounded-md flex items-center justify-center text-zinc-400 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Currency Symbol */}
            <div className="pt-4 border-t border-zinc-100 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-zinc-900">Purchase Currency Symbol</div>
                <div className="text-xs text-zinc-500">Used only on incoming purchase bills and receipts.</div>
              </div>
              <input
                type="text"
                maxLength={4}
                aria-label="Currency symbol"
                value={settingsDraft.currency_symbol}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({ ...prev, currency_symbol: e.target.value }))
                }
                className="w-20 h-9 px-3 text-center text-sm font-semibold bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 transition-colors"
              />
            </div>
          </form>
        </ModalDialog>
      )}

      {/* Isolated Store Quick Search */}
      <StoreQuickSearchModal
        isOpen={showSearch}
        db={db}
        onClose={() => setShowSearch(false)}
        onExecute={handleExecuteSearch}
      />

      {/* Toast Stack matching Infirmary */}
      {toasts.length > 0 && (
        <div className="fixed top-20 right-4 z-[100] space-y-2 max-w-sm print:hidden">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`toast-enter px-4 py-3 rounded-xl border shadow-lg text-xs font-medium flex items-center gap-2.5 ${
                toast.type === 'success'
                  ? 'bg-emerald-900 text-white border-emerald-700'
                  : 'bg-rose-50 text-rose-900 border-rose-200'
              }`}
            >
              {toast.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span className="flex-1">{toast.message}</span>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                className="opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

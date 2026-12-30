import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Printer,
  CheckCircle2,
  AlertCircle,
  X,
  Plus,
  Pencil,
  RotateCcw,
  ArrowLeftRight,
  Package,
  History,
  Receipt,
  Download,
  FileText,
  FileSpreadsheet,
  Loader2,
} from 'lucide-react';
import {
  buildStoreBillsCsv,
  buildStoreInventoryCsv,
  buildStoreIssuanceCsv,
  buildStoreLedgerCsv,
  buildStoreReceivingCsv,
  computeStoreDashboardStats,
  computeStoreMonthlySummaryReport,
  createEmptyStoreDatabase,
  downloadTextFile,
  filterStoreBillsByMonth,
  filterStoreTransactionsByMonth,
  formatStoreDateTime,
  formatStoreNumber,
  formatStoreYearMonthLabel,
  getStoreAvailableMonths,
  getStoreTxnLabel,
  normalizeStoreDatabase,
  type StoreDatabase,
  type StoreItemRecord,
  type StoreSettings,
  type StoreStaffRecord,
  type StoreTransactionRecord,
} from '../utils/storeLogic';
import {
  downloadStoreExcelReport,
  exportStoreBillsPdf,
  exportStoreInventoryPdf,
  exportStoreIssuancePdf,
  exportStoreLedgerPdf,
  exportStoreMonthlySummaryPdf,
  exportStoreReceivingPdf,
} from '../utils/storeReportExport';
import {
  SCHOOL_LOGO_FALLBACK_URL,
  SCHOOL_LOGO_URL,
  SCHOOL_NAME,
} from '../utils/seedData';
import type { AuthUser } from '../utils/auth';
import { StoreQuickRegisterTab, type QuickRegisterMode } from './StoreQuickRegisterTab';
import { StoreInventoryTab } from './StoreInventoryTab';
import { StoreLedgerTab } from './StoreLedgerTab';
import { StoreBillsTab } from './StoreBillsTab';
import { StoreQuickSearchModal, type StoreSearchAction } from './StoreQuickSearchModal';
import { StaffAccountMenu } from './StaffAccountMenu';
import { KeyboardShortcutsModal } from './KeyboardShortcutsModal';
import { ModalDialog } from './ModalDialog';
import { StoreSmartSelect } from './StoreSmartSelect';

export type StorePortalTab = 'register' | 'inventory' | 'history' | 'bills';

interface StorePortalViewProps {
  currentUser: AuthUser;
  authToken: string;
  autoLoginEnabled?: boolean;
  autoLoginBusy?: boolean;
  onToggleAutoLogin?: () => void;
  onRefreshSession?: () => Promise<string | null>;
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
  autoLoginEnabled = false,
  autoLoginBusy = false,
  onToggleAutoLogin,
  onRefreshSession,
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
    staffId?: string;
    staffName?: string;
    department?: string;
    nonce: number;
  } | null>(null);

  const [showSearch, setShowSearch] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showReportsModal, setShowReportsModal] = useState(false);
  const [reportMonth, setReportMonth] = useState('');
  const [reportBusyKey, setReportBusyKey] = useState<string | null>(null);
  const [slipModalId, setSlipModalId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeqRef = useRef(0);

  // Interactive Settings list editor + Teacher/Staff Directory state
  const [settingsDraft, setSettingsDraft] = useState<StoreSettings>(() => createEmptyStoreDatabase().settings);
  const [activeSettingsKey, setActiveSettingsKey] = useState<SettingsListKey>('categories');
  const [newListEntry, setNewListEntry] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StoreStaffRecord | null>(null);
  const [staffFullNameInput, setStaffFullNameInput] = useState('');
  const [staffCodeInput, setStaffCodeInput] = useState('');
  const [staffDeptInput, setStaffDeptInput] = useState('');
  const [staffRoleInput, setStaffRoleInput] = useState('');
  const [savingStaff, setSavingStaff] = useState(false);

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
      let activeToken = authToken;
      let res = await fetch('/api/store/state', {
        headers: { Authorization: `Bearer ${activeToken}` },
        credentials: 'same-origin',
      });
      if (res.status === 401 && onRefreshSession) {
        const refreshed = await onRefreshSession();
        if (refreshed) {
          activeToken = refreshed;
          res = await fetch('/api/store/state', {
            headers: { Authorization: `Bearer ${activeToken}` },
            credentials: 'same-origin',
          });
        }
      }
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
  }, [authToken, onRefreshSession, onLogout]);

  useEffect(() => {
    void fetchStoreState();
  }, [fetchStoreState]);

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

  // Global keyboard shortcuts: Ctrl+K / Ctrl+/ / Ctrl+Shift+S opens isolated Store Quick Search, '?' opens Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        (e.key.toLowerCase() === 'k' ||
          e.key === '/' ||
          (e.shiftKey && e.key.toLowerCase() === 's'))
      ) {
        e.preventDefault();
        setShowShortcuts(false);
        setShowSearch((prev) => !prev);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const inEditable =
        tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable;
      if (inEditable) return;
      if (e.key === '?' && !showSearch && !showSettings && !slipModalId) {
        e.preventDefault();
        setShowShortcuts((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showSearch, showSettings, slipModalId]);

  const handleMutate = useCallback(
    async (
      action: string,
      payload: Record<string, unknown>
    ): Promise<{
      ok: boolean;
      message: string;
      slipId?: string;
      item?: StoreItemRecord;
      staff?: StoreStaffRecord;
      transactions?: StoreTransactionRecord[];
    }> => {
      try {
        let activeToken = authToken;
        let res = await fetch('/api/store/mutate', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeToken}`,
          },
          body: JSON.stringify({
            action,
            deviceId: CLIENT_DEVICE_ID,
            ...payload,
          }),
        });
        if (res.status === 401 && onRefreshSession) {
          const refreshed = await onRefreshSession();
          if (refreshed) {
            activeToken = refreshed;
            res = await fetch('/api/store/mutate', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${activeToken}`,
              },
              body: JSON.stringify({
                action,
                deviceId: CLIENT_DEVICE_ID,
                ...payload,
              }),
            });
          }
        }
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
          staff: data.staff,
          transactions: data.transactions,
        };
      } catch {
        return { ok: false, message: 'Network error. Please try again.' };
      }
    },
    [authToken, onRefreshSession, onLogout]
  );

  const resetStaffForm = () => {
    setEditingStaff(null);
    setStaffFullNameInput('');
    setStaffCodeInput('');
    setStaffDeptInput('');
    setStaffRoleInput('');
  };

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
    resetStaffForm();
    setShowSettings(true);
  };

  const handleSaveStaffRecord = async () => {
    const cleanName = staffFullNameInput.trim();
    if (!cleanName) {
      pushToast('error', 'Enter teacher or staff full name.');
      return;
    }
    setSavingStaff(true);
    try {
      const res = await handleMutate('upsertStaff', {
        staff: {
          staff_id: editingStaff?.staff_id,
          full_name: cleanName,
          staff_code: staffCodeInput.trim() || undefined,
          department: staffDeptInput.trim(),
          designation: staffRoleInput.trim() || undefined,
          active_status: editingStaff?.active_status || 'Active',
        },
      });
      if (!res.ok) {
        pushToast('error', res.message);
        return;
      }
      pushToast('success', res.message);
      resetStaffForm();
    } finally {
      setSavingStaff(false);
    }
  };

  const handleArchiveOrDeleteStaff = async (member: StoreStaffRecord) => {
    setSavingStaff(true);
    try {
      if (member.active_status === 'Archived') {
        const res = await handleMutate('upsertStaff', {
          staff: { ...member, active_status: 'Active' },
        });
        if (!res.ok) pushToast('error', res.message);
        else pushToast('success', `Restored ${member.full_name}.`);
      } else {
        const res = await handleMutate('deleteStaff', { staff_id: member.staff_id });
        if (!res.ok) pushToast('error', res.message);
        else pushToast('success', res.message);
      }
    } finally {
      setSavingStaff(false);
    }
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
      const activeStaffNames = db.staff
        .filter((s) => s.active_status !== 'Archived')
        .map((s) => s.full_name);
      const res = await handleMutate('updateSettings', {
        settings: {
          ...settingsDraft,
          staff_names: activeStaffNames.length > 0 ? activeStaffNames : settingsDraft.staff_names,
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
      setRegisterPrefill({
        mode: 'issue',
        itemId: action.itemId,
        staffId: action.staffId,
        staffName: action.staffName,
        department: action.department,
        nonce: Date.now(),
      });
      setActiveTab('register');
    } else if (action.kind === 'receive') {
      setRegisterPrefill({ mode: 'receive', itemId: action.itemId, nonce: Date.now() });
      setActiveTab('register');
    } else if (action.kind === 'slip') {
      setSlipModalId(action.slipId);
    } else if (action.kind === 'reports') {
      setShowReportsModal(true);
    }
  };

  const availableReportMonths = useMemo(() => getStoreAvailableMonths(db), [db]);
  const monthlyReportPreview = useMemo(
    () => computeStoreMonthlySummaryReport(db, reportMonth || null),
    [db, reportMonth]
  );

  const handleRunStoreExcel = async (
    tab:
      | 'Inventory'
      | 'Staff'
      | 'Stock Ledger'
      | 'Monthly Issuance'
      | 'Monthly Receiving'
      | 'Bills'
      | 'Monthly Summary'
      | 'All'
  ) => {
    setReportBusyKey(`xlsx:${tab}`);
    try {
      const res = await downloadStoreExcelReport(authToken, tab, reportMonth || null);
      pushToast(res.ok ? 'success' : 'error', res.message);
    } finally {
      setReportBusyKey(null);
    }
  };

  const handleRunStorePdf = async (
    kind:
      | 'Inventory'
      | 'Stock Ledger'
      | 'Monthly Issuance'
      | 'Monthly Receiving'
      | 'Bills'
      | 'Monthly Summary'
  ) => {
    setReportBusyKey(`pdf:${kind}`);
    try {
      const monthVal = reportMonth || null;
      let filename = '';
      if (kind === 'Monthly Summary') {
        filename = await exportStoreMonthlySummaryPdf(db, monthVal);
      } else if (kind === 'Inventory') {
        filename = await exportStoreInventoryPdf(db, db.items);
      } else if (kind === 'Stock Ledger') {
        const txns = filterStoreTransactionsByMonth(db.transactions, monthVal);
        filename = await exportStoreLedgerPdf(db, txns, { month: monthVal });
      } else if (kind === 'Monthly Issuance') {
        const txns = filterStoreTransactionsByMonth(db.transactions, monthVal);
        filename = await exportStoreIssuancePdf(db, txns, { month: monthVal });
      } else if (kind === 'Monthly Receiving') {
        const txns = filterStoreTransactionsByMonth(db.transactions, monthVal);
        filename = await exportStoreReceivingPdf(db, txns, { month: monthVal });
      } else if (kind === 'Bills') {
        const bills = filterStoreBillsByMonth(db.bills, monthVal);
        filename = await exportStoreBillsPdf(db, bills, { month: monthVal });
      }
      pushToast('success', `Downloaded PDF: ${filename}`);
    } catch {
      pushToast('error', `Unable to generate Store ${kind} PDF right now.`);
    } finally {
      setReportBusyKey(null);
    }
  };

  const stats = useMemo(() => computeStoreDashboardStats(db), [db]);
  const slipTransactions = useMemo(
    () => (slipModalId ? db.transactions.filter((t) => t.slip_id === slipModalId) : []),
    [db.transactions, slipModalId]
  );

  const slipFirst = slipTransactions[0];
  const slipCommonNote = useMemo(() => {
    const notes = slipTransactions.map((t) => (t.reference_note || '').trim());
    const firstNote = notes[0] || '';
    if (!firstNote) return '';
    return notes.every((n) => n === firstNote) ? firstNote : '';
  }, [slipTransactions]);
  const slipHasRowNotes = useMemo(
    () =>
      !slipCommonNote &&
      slipTransactions.some((t) => Boolean((t.reference_note || '').trim())),
    [slipCommonNote, slipTransactions]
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
      mobileLabel: 'Stock',
      badge: stats.lowStockCount > 0 ? stats.lowStockCount : undefined,
    },
    { id: 'history', label: 'Stock History', mobileLabel: 'History' },
    {
      id: 'bills',
      label: 'Receipts',
      mobileLabel: 'Receipts',
    },
  ];

  const jumpToIssue = (itemId?: string) => {
    setRegisterPrefill({ mode: 'issue', itemId, nonce: Date.now() });
    setActiveTab('register');
  };

  const activeSettingsMeta =
    SETTINGS_LIST_META.find((m) => m.key === activeSettingsKey) || SETTINGS_LIST_META[0];
  const activeSettingsList = settingsDraft[activeSettingsKey];

  return (
    <div className="min-h-screen bg-[#F4F6F7] text-slate-900 flex flex-col font-sans selection:bg-[#D4F0E1] selection:text-[#14593C]">
      {/* DESKTOP HEADER — Crisp 3-zone rhythm matching Infirmary */}
      <header className="hidden sm:flex sticky top-0 z-40 chrome-sticky bg-white/90 backdrop-blur-md border-b border-slate-200/70 h-16 px-4 lg:px-8 items-center justify-between gap-4 print:hidden">
        {/* Zone 1: School Crest + Store Identity */}
        <button
          type="button"
          onClick={() => setActiveTab('register')}
          className="flex items-center gap-2.5 lg:gap-3 min-w-0 shrink-0 text-left cursor-pointer"
        >
          <img
            src={SCHOOL_LOGO_URL}
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = SCHOOL_LOGO_FALLBACK_URL;
            }}
            alt={SCHOOL_NAME}
            className="h-9 w-auto object-contain select-none shrink-0 sva-logo-crisp"
          />
          <div className="min-w-0 leading-tight">
            <div className="text-xs font-semibold text-zinc-500">School Store</div>
            <div className="hidden md:block text-[15px] font-semibold font-display text-zinc-950 tracking-tight truncate max-w-[180px] lg:max-w-[260px]">
              {SCHOOL_NAME}
            </div>
          </div>
        </button>

        {/* Zone 2: Clean centered underline navigation */}
        <nav
          className="flex items-center gap-0.5 lg:gap-1 text-sm font-medium text-zinc-500"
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
                className={`relative py-1.5 px-2.5 lg:px-3.5 flex items-center gap-1.5 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-slate-900 font-semibold after:content-[""] after:absolute after:bottom-0 after:left-2.5 after:right-2.5 after:h-[2px] after:rounded-full after:bg-[#2E8B63]'
                    : 'hover:text-slate-900'
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span className="text-xs tabular-nums font-medium text-zinc-500">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Quick Search + Primary CTA + Shared Account Menu */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSearch(true)}
            aria-label="Quick search store"
            title="Quick Search"
            className="h-9 w-9 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 border border-slate-200/70 bg-white transition-colors flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Search className="w-4 h-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setShowReportsModal(true)}
            title="Store Reports & Excel Downloads"
            className="hidden lg:inline-flex h-9 px-3 rounded-xl text-xs font-medium text-slate-700 bg-white border border-slate-200/80 hover:bg-slate-50 items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500" />
            <span>Reports</span>
          </button>

          <button
            type="button"
            onClick={() => jumpToIssue()}
            aria-label="Issue / Receive"
            title="Issue / Receive"
            className="h-9 w-9 rounded-xl transition-colors flex items-center justify-center shrink-0 bg-[#E4F5EC] text-[#14593C] border border-[#B0DEC5] hover:bg-[#D2EEDF] hover:text-[#0F462F] shadow-[0_1px_2px_rgba(46,139,99,0.08)] cursor-pointer"
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>

          <StaffAccountMenu
            currentUser={currentUser}
            roleLabelOverride={currentUser.role === 'admin' ? 'System Admin' : 'Storekeeper'}
            exportsLabelOverride="Store Reports & Exports"
            onOpenQuickSearch={() => setShowSearch(true)}
            onOpenExports={() => setShowReportsModal(true)}
            onOpenSettings={openSettings}
            onBackToInfirmary={onBackToInfirmary}
            onOpenShortcuts={() => setShowShortcuts(true)}
            autoLoginEnabled={autoLoginEnabled}
            autoLoginBusy={autoLoginBusy}
            onToggleAutoLogin={onToggleAutoLogin}
            onLogout={onLogout}
          />
        </div>
      </header>

      {/* MOBILE HEADER — Clean chrome matching Infirmary */}
      <header className="sm:hidden sticky top-0 z-40 chrome-sticky bg-white/90 backdrop-blur-md border-b border-zinc-200/80 px-3.5 h-15 flex items-center justify-between gap-2 print:hidden">
        <button
          type="button"
          onClick={() => setActiveTab('register')}
          className="flex items-center gap-2.5 flex-1 min-w-0 text-left cursor-pointer"
        >
          <img
            src={SCHOOL_LOGO_URL}
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = SCHOOL_LOGO_FALLBACK_URL;
            }}
            alt={SCHOOL_NAME}
            className="h-8 w-auto object-contain shrink-0 sva-logo-crisp"
          />
          <span className="text-sm font-semibold text-zinc-950 font-display tracking-tight truncate">
            School Store
          </span>
        </button>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowSearch(true)}
            aria-label="Search store"
            className="h-10 w-10 rounded-xl bg-white border border-zinc-200/80 text-zinc-600 hover:text-zinc-950 active:bg-zinc-100 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <Search className="w-4 h-4" />
          </button>

          <StaffAccountMenu
            currentUser={currentUser}
            triggerSize="mobile"
            roleLabelOverride={currentUser.role === 'admin' ? 'System Admin' : 'Storekeeper'}
            exportsLabelOverride="Store Reports & Exports"
            onOpenQuickSearch={() => setShowSearch(true)}
            onOpenExports={() => setShowReportsModal(true)}
            onOpenSettings={openSettings}
            onBackToInfirmary={onBackToInfirmary}
            onOpenShortcuts={() => setShowShortcuts(true)}
            autoLoginEnabled={autoLoginEnabled}
            autoLoginBusy={autoLoginBusy}
            onToggleAutoLogin={onToggleAutoLogin}
            onLogout={onLogout}
          />
        </div>
      </header>

      {/* Main Content Container */}
      <main className="max-w-6xl w-full mx-auto px-4 sm:px-8 pt-4 pb-28 sm:py-6 flex-1 flex flex-col gap-5 print:hidden">

        {loading ? (
          <div className="space-y-5" aria-busy="true">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="bg-white border border-slate-200/75 rounded-2xl p-4 space-y-2.5"
                >
                  <div className="h-3 w-20 rounded sva-skeleton-block" />
                  <div className="h-6 w-14 rounded-md sva-skeleton-block" />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 bg-white border border-slate-200/75 rounded-2xl p-5 space-y-4">
                <div className="h-10 w-full rounded-xl sva-skeleton-block" />
                <div className="space-y-2.5">
                  {[0, 1, 2, 3, 4].map((row) => (
                    <div key={row} className="h-10 w-full rounded-xl sva-skeleton-block" />
                  ))}
                </div>
              </div>
              <div className="lg:col-span-4 bg-white border border-slate-200/75 rounded-2xl p-5 space-y-3.5">
                <div className="h-5 w-32 rounded sva-skeleton-block" />
                {[0, 1, 2, 3].map((row) => (
                  <div key={row} className="h-11 w-full rounded-xl sva-skeleton-block" />
                ))}
              </div>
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
                authToken={authToken}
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
                authToken={authToken}
                isAdmin={currentUser.role === 'admin'}
                onMutate={handleMutate}
                onOpenSlip={(slipId) => setSlipModalId(slipId)}
                onQuickIssue={() => {
                  setRegisterPrefill({ mode: 'issue', nonce: Date.now() });
                  setActiveTab('register');
                }}
                onQuickReceive={() => {
                  setRegisterPrefill({ mode: 'receive', nonce: Date.now() });
                  setActiveTab('register');
                }}
                onToast={pushToast}
              />
            )}

            {activeTab === 'bills' && (
              <StoreBillsTab
                db={db}
                authToken={authToken}
                onMutate={handleMutate}
                onOpenSlip={(slipId) => setSlipModalId(slipId)}
                onToast={pushToast}
              />
            )}
          </div>
        )}
      </main>

      {/* MOBILE FLOATING FROSTED GLASS NAVIGATION PILL (matching Infirmary) */}
      <nav
        aria-label="School Store mobile navigation"
        className="sm:hidden fixed inset-x-3 bottom-[max(0.65rem,env(safe-area-inset-bottom,0px))] z-40 mobile-nav-pill rounded-[26px] px-1.5 py-1.5 print:hidden"
      >
        <div className="grid grid-cols-4 items-center gap-0.5">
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
                className={`flex flex-col items-center justify-center py-1 px-1 rounded-[20px] transition-all duration-150 cursor-pointer ${
                  active
                    ? 'bg-[#ECF8F1] text-[#14593C] font-semibold'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <div className="relative p-1">
                  <Icon className="w-[19px] h-[19px]" />
                  {tab.badge !== undefined && (
                    <span className="absolute -top-0.5 -right-1.5 px-1 min-w-[17px] h-[17px] bg-[#E4F5EC] text-[#14593C] border border-[#B0DEC5] text-[10px] font-semibold rounded-full flex items-center justify-center ring-2 ring-white tabular-nums">
                      {tab.badge}
                    </span>
                  )}
                </div>
                <span className="text-[11px] leading-tight mt-0.5 whitespace-nowrap">
                  {tab.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Quiet Footer */}
      <footer className="hidden sm:block border-t border-zinc-200/80 px-4 sm:px-8 py-4 mt-8 print:hidden">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500">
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
              Quick Search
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
                  <div className="font-semibold text-zinc-950 mt-0.5">
                    {slipFirst.staff_name}
                  </div>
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
                  <div className="text-xs text-zinc-500">Challan / Receipt No.</div>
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
              {slipCommonNote && (
                <div className="col-span-2">
                  <div className="text-xs text-zinc-500">
                    {slipFirst.type === 'issue_staff' ? 'Purpose / Note' : 'Note / Remarks'}
                  </div>
                  <div className="font-medium text-zinc-900 mt-0.5">{slipCommonNote}</div>
                </div>
              )}
            </div>

            <div className="border-y border-zinc-200/80 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-200/80 text-xs font-semibold text-zinc-500">
                    <th className="py-2.5 pr-3">Item</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 pl-3 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 text-sm">
                  {slipTransactions.map((t) => (
                    <tr key={t.txn_id}>
                      <td className="py-3 pr-3">
                        <div className="font-medium text-zinc-950">{t.item_name}</div>
                        {slipHasRowNotes && t.reference_note && (
                          <div className="text-xs text-zinc-500 mt-0.5">{t.reference_note}</div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-semibold tabular-nums whitespace-nowrap">
                        {t.change_qty > 0 ? '+' : ''}
                        {formatStoreNumber(t.change_qty)} {t.item_unit}
                      </td>
                      <td className="py-3 pl-3 text-right text-zinc-600 tabular-nums whitespace-nowrap">
                        {formatStoreNumber(t.balance_after)} {t.item_unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
                <span className="text-zinc-500">Challan / Receipt:</span>{' '}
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
            {slipCommonNote && (
              <div className="col-span-2">
                <span className="text-zinc-500">
                  {slipFirst.type === 'issue_staff' ? 'Purpose / Note:' : 'Note / Remarks:'}
                </span>{' '}
                <strong>{slipCommonNote}</strong>
              </div>
            )}
          </div>

          <table className="w-full text-xs border-collapse border border-zinc-300">
            <thead>
              <tr className="bg-zinc-100">
                <th className="border border-zinc-300 py-2 px-3 text-left w-10">#</th>
                <th className="border border-zinc-300 py-2 px-3 text-left">Item</th>
                <th className="border border-zinc-300 py-2 px-3 text-right">Qty</th>
                {slipHasRowNotes && (
                  <th className="border border-zinc-300 py-2 px-3 text-left">Note</th>
                )}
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
                  {slipHasRowNotes && (
                    <td className="border border-zinc-300 py-2 px-3 text-zinc-600">
                      {t.reference_note || ''}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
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
                const count =
                  meta.key === 'staff_names'
                    ? db.staff.filter((s) => s.active_status !== 'Archived').length
                    : settingsDraft[meta.key].length;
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
                    <span className="text-xs text-zinc-500 tabular-nums">{count}</span>
                  </button>
                );
              })}
            </div>

            {activeSettingsKey === 'staff_names' ? (
              <div className="space-y-3.5">
                <div>
                  <div className="text-sm font-semibold text-zinc-950">Teachers &amp; Staff Directory</div>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Add teachers and staff here for faster issuing. New names typed on Issue slips are added automatically.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-zinc-50/70 border border-zinc-200/80 rounded-xl p-3">
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                      Full Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={staffFullNameInput}
                      onChange={(e) => setStaffFullNameInput(e.target.value)}
                      placeholder="e.g. Ms. Priya Sharma"
                      className="w-full h-9 px-3 text-xs bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                      Department
                    </label>
                    <input
                      type="text"
                      value={staffDeptInput}
                      onChange={(e) => setStaffDeptInput(e.target.value)}
                      list="store-staff-dept-suggestions"
                      placeholder="e.g. Primary Wing"
                      className="w-full h-9 px-3 text-xs bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                    />
                    <datalist id="store-staff-dept-suggestions">
                      {settingsDraft.departments.map((d) => (
                        <option key={d} value={d} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                      Staff Code (Optional)
                    </label>
                    <input
                      type="text"
                      value={staffCodeInput}
                      onChange={(e) => setStaffCodeInput(e.target.value)}
                      placeholder="e.g. EMP-104"
                      className="w-full h-9 px-3 text-xs bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                      Designation (Optional)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={staffRoleInput}
                        onChange={(e) => setStaffRoleInput(e.target.value)}
                        placeholder="e.g. Science Teacher"
                        className="flex-1 min-w-0 h-9 px-3 text-xs bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                      />
                      <button
                        type="button"
                        disabled={savingStaff || !staffFullNameInput.trim()}
                        onClick={() => void handleSaveStaffRecord()}
                        className="h-9 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg disabled:opacity-40 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {editingStaff ? 'Update' : 'Add'}
                      </button>
                      {editingStaff && (
                        <button
                          type="button"
                          onClick={resetStaffForm}
                          className="h-9 px-2.5 text-xs font-medium text-zinc-600 bg-white border border-zinc-200 rounded-lg hover:bg-zinc-50 cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {db.staff.length === 0 ? (
                  <div className="py-6 text-center text-xs text-zinc-500 bg-zinc-50/60 rounded-xl border border-dashed border-zinc-200">
                    No teachers or staff registered yet. Add one above or issue an item to auto-register.
                  </div>
                ) : (
                  <div className="max-h-56 overflow-y-auto enterprise-scroll divide-y divide-zinc-100 border border-zinc-200/80 rounded-xl bg-white">
                    {db.staff.map((member) => {
                      const archived = member.active_status === 'Archived';
                      return (
                        <div
                          key={member.staff_id}
                          className={`px-3.5 py-2.5 flex items-center justify-between gap-3 ${
                            archived ? 'opacity-60 bg-zinc-50/50' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-zinc-950 truncate">
                              {member.full_name}
                              {archived && <span className="ml-1.5 text-zinc-500 font-normal">· Archived</span>}
                            </div>
                            <div className="text-[11px] text-zinc-500 truncate mt-0.5 tabular-nums">
                              {[member.staff_code, member.department, member.designation]
                                .filter(Boolean)
                                .join(' · ') || 'Staff member'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              aria-label={`Edit ${member.full_name}`}
                              onClick={() => {
                                setEditingStaff(member);
                                setStaffFullNameInput(member.full_name);
                                setStaffCodeInput(member.staff_code || '');
                                setStaffDeptInput(member.department || '');
                                setStaffRoleInput(member.designation || '');
                              }}
                              className="w-7 h-7 flex items-center justify-center text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 rounded-md cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={savingStaff}
                              aria-label={archived ? `Restore ${member.full_name}` : `Remove ${member.full_name}`}
                              onClick={() => void handleArchiveOrDeleteStaff(member)}
                              className="w-7 h-7 flex items-center justify-center text-zinc-500 hover:text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer disabled:opacity-40"
                            >
                              {archived ? <RotateCcw className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* Active List Editor */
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
                    className="flex-1 h-10 px-3.5 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 transition-colors"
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
                  <div className="py-8 text-center text-sm text-zinc-500 bg-zinc-50/60 rounded-xl border border-dashed border-zinc-200">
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
                          className="w-6 h-6 sm:w-5 sm:h-5 rounded-md flex items-center justify-center text-zinc-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </form>
        </ModalDialog>
      )}

      {/* School Store Reports & Downloads Modal */}
      {showReportsModal && (
        <ModalDialog
          open={showReportsModal}
          onClose={() => setShowReportsModal(false)}
          title="Store Reports & Downloads"
          subtitle="Download formatted PDF, Excel (.xlsx), or CSV registers — no passwords required."
          maxWidthClass="max-w-2xl"
          footer={
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowReportsModal(false)}
                className="h-9 px-4 text-xs font-medium text-zinc-700 bg-white border border-zinc-200 rounded-xl hover:bg-zinc-50 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={reportBusyKey !== null}
                onClick={() => void handleRunStoreExcel('All')}
                className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                {reportBusyKey === 'xlsx:All' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                )}
                <span>Download All Sheets (.xlsx)</span>
              </button>
            </div>
          }
        >
          <div className="space-y-4">
            {/* Period Picker + Live Summary */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-zinc-50 border border-zinc-200/80 rounded-xl">
              <div>
                <div className="text-xs font-semibold text-zinc-900">Report Period</div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  Filters Summary, Issuance, Receiving, Ledger, and Receipts exports.
                </div>
              </div>
              <StoreSmartSelect
                ariaLabel="Store report month"
                searchable={false}
                size="sm"
                value={reportMonth}
                onChange={setReportMonth}
                options={[
                  { value: '', label: 'All Time (Full History)' },
                  ...availableReportMonths.map((ym) => ({
                    value: ym,
                    label: formatStoreYearMonthLabel(ym),
                  })),
                ]}
                className="min-w-[230px]"
              />
            </div>

            {/* Period Snapshot Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-3 bg-white border border-zinc-200/80 rounded-xl">
                <div className="text-[11px] text-zinc-500">Active items</div>
                <div className="text-base font-semibold font-mono text-zinc-950 tabular-nums mt-0.5">
                  {monthlyReportPreview.totalActiveItems}
                </div>
              </div>
              <div className="p-3 bg-white border border-zinc-200/80 rounded-xl">
                <div className="text-[11px] text-zinc-500">Received qty</div>
                <div className="text-base font-semibold font-mono text-[#14593C] tabular-nums mt-0.5">
                  +{formatStoreNumber(monthlyReportPreview.totalReceivedQty)}
                </div>
              </div>
              <div className="p-3 bg-white border border-zinc-200/80 rounded-xl">
                <div className="text-[11px] text-zinc-500">Issued qty</div>
                <div className="text-base font-semibold font-mono text-zinc-950 tabular-nums mt-0.5">
                  {formatStoreNumber(monthlyReportPreview.totalIssuedQty)}
                </div>
              </div>
              <div className="p-3 bg-white border border-zinc-200/80 rounded-xl">
                <div className="text-[11px] text-zinc-500">Low stock</div>
                <div className="text-base font-semibold font-mono text-zinc-950 tabular-nums mt-0.5">
                  {monthlyReportPreview.lowStockItemsCount}
                </div>
              </div>
            </div>

            {/* Register List */}
            <div className="border border-zinc-200/80 rounded-xl divide-y divide-zinc-100 overflow-hidden bg-white">
              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-zinc-950">
                    Monthly Stock &amp; Issue Summary ({monthlyReportPreview.periodLabel})
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Opening, received, issued, closing balances, and department breakdown.
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={reportBusyKey !== null}
                    onClick={() => void handleRunStorePdf('Monthly Summary')}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-800 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {reportBusyKey === 'pdf:Monthly Summary' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    PDF
                  </button>
                  <button
                    type="button"
                    disabled={reportBusyKey !== null}
                    onClick={() => void handleRunStoreExcel('Monthly Summary')}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-700 bg-zinc-100/80 hover:bg-zinc-200/70 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {reportBusyKey === 'xlsx:Monthly Summary' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    Excel
                  </button>
                </div>
              </div>

              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-zinc-950">
                    Monthly Issuance Register ({monthlyReportPreview.periodLabel})
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {monthlyReportPreview.issueSlipsCount} issue slip{monthlyReportPreview.issueSlipsCount === 1 ? '' : 's'} · {formatStoreNumber(monthlyReportPreview.totalIssuedQty)} units issued to staff &amp; departments.
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={reportBusyKey !== null}
                    onClick={() => void handleRunStorePdf('Monthly Issuance')}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-800 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {reportBusyKey === 'pdf:Monthly Issuance' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    PDF
                  </button>
                  <button
                    type="button"
                    disabled={reportBusyKey !== null}
                    onClick={() => void handleRunStoreExcel('Monthly Issuance')}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-700 bg-zinc-100/80 hover:bg-zinc-200/70 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {reportBusyKey === 'xlsx:Monthly Issuance' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const rows = filterStoreTransactionsByMonth(
                        db.transactions,
                        reportMonth || null
                      );
                      const csv = buildStoreIssuanceCsv(rows);
                      downloadTextFile(
                        `school-store-issuance-${reportMonth || new Date().toISOString().slice(0, 10)}.csv`,
                        `\uFEFF${csv}`,
                        'text/csv;charset=utf-8'
                      );
                      pushToast('success', 'Exported Monthly Issuance to CSV.');
                    }}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                  >
                    CSV
                  </button>
                </div>
              </div>

              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-zinc-950">
                    Monthly Receiving Register ({monthlyReportPreview.periodLabel})
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {monthlyReportPreview.receiveSlipsCount} receipt slip{monthlyReportPreview.receiveSlipsCount === 1 ? '' : 's'} · {formatStoreNumber(monthlyReportPreview.totalReceivedQty)} units received from vendors.
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={reportBusyKey !== null}
                    onClick={() => void handleRunStorePdf('Monthly Receiving')}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-800 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {reportBusyKey === 'pdf:Monthly Receiving' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    PDF
                  </button>
                  <button
                    type="button"
                    disabled={reportBusyKey !== null}
                    onClick={() => void handleRunStoreExcel('Monthly Receiving')}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-700 bg-zinc-100/80 hover:bg-zinc-200/70 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {reportBusyKey === 'xlsx:Monthly Receiving' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const rows = filterStoreTransactionsByMonth(
                        db.transactions,
                        reportMonth || null
                      );
                      const csv = buildStoreReceivingCsv(rows);
                      downloadTextFile(
                        `school-store-receiving-${reportMonth || new Date().toISOString().slice(0, 10)}.csv`,
                        `\uFEFF${csv}`,
                        'text/csv;charset=utf-8'
                      );
                      pushToast('success', 'Exported Monthly Receiving to CSV.');
                    }}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                  >
                    CSV
                  </button>
                </div>
              </div>

              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-zinc-950">Store Inventory Register</div>
                  <div className="text-[11px] text-zinc-500">
                    {db.items.length} item{db.items.length === 1 ? '' : 's'} with balances, categories, and rack locations.
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={reportBusyKey !== null || db.items.length === 0}
                    onClick={() => void handleRunStorePdf('Inventory')}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-800 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {reportBusyKey === 'pdf:Inventory' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    PDF
                  </button>
                  <button
                    type="button"
                    disabled={reportBusyKey !== null || db.items.length === 0}
                    onClick={() => void handleRunStoreExcel('Inventory')}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-700 bg-zinc-100/80 hover:bg-zinc-200/70 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {reportBusyKey === 'xlsx:Inventory' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    Excel
                  </button>
                  <button
                    type="button"
                    disabled={db.items.length === 0}
                    onClick={() => {
                      downloadTextFile(
                        `school-store-inventory-${new Date().toISOString().slice(0, 10)}.csv`,
                        `\uFEFF${buildStoreInventoryCsv(db.items)}`,
                        'text/csv;charset=utf-8'
                      );
                      pushToast('success', 'Exported Inventory to CSV.');
                    }}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    CSV
                  </button>
                </div>
              </div>

              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-zinc-950">Teachers &amp; Staff Directory</div>
                  <div className="text-[11px] text-zinc-500">
                    {db.staff.length} registered recipient{db.staff.length === 1 ? '' : 's'} with departments &amp; roles.
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={reportBusyKey !== null || db.staff.length === 0}
                    onClick={() => void handleRunStoreExcel('Staff')}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-700 bg-zinc-100/80 hover:bg-zinc-200/70 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {reportBusyKey === 'xlsx:Staff' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    Excel
                  </button>
                </div>
              </div>

              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-zinc-950">Stock Movement Ledger</div>
                  <div className="text-[11px] text-zinc-500">
                    Issues, goods receipts, adjustments &amp; reversals ({monthlyReportPreview.periodLabel}).
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={reportBusyKey !== null}
                    onClick={() => void handleRunStorePdf('Stock Ledger')}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-800 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {reportBusyKey === 'pdf:Stock Ledger' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    PDF
                  </button>
                  <button
                    type="button"
                    disabled={reportBusyKey !== null}
                    onClick={() => void handleRunStoreExcel('Stock Ledger')}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-700 bg-zinc-100/80 hover:bg-zinc-200/70 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {reportBusyKey === 'xlsx:Stock Ledger' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const rows = filterStoreTransactionsByMonth(
                        db.transactions,
                        reportMonth || null
                      );
                      downloadTextFile(
                        `school-store-ledger-${reportMonth || new Date().toISOString().slice(0, 10)}.csv`,
                        `\uFEFF${buildStoreLedgerCsv(rows)}`,
                        'text/csv;charset=utf-8'
                      );
                      pushToast('success', `Exported ${rows.length} ledger rows to CSV.`);
                    }}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                  >
                    CSV
                  </button>
                </div>
              </div>

              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-zinc-950">Receipts &amp; Challans Register</div>
                  <div className="text-[11px] text-zinc-500">
                    {monthlyReportPreview.totalBillsCount} delivery receipt{monthlyReportPreview.totalBillsCount === 1 ? '' : 's'} ({monthlyReportPreview.periodLabel}).
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={reportBusyKey !== null}
                    onClick={() => void handleRunStorePdf('Bills')}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-800 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {reportBusyKey === 'pdf:Bills' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    PDF
                  </button>
                  <button
                    type="button"
                    disabled={reportBusyKey !== null}
                    onClick={() => void handleRunStoreExcel('Bills')}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-700 bg-zinc-100/80 hover:bg-zinc-200/70 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {reportBusyKey === 'xlsx:Bills' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const rows = filterStoreBillsByMonth(db.bills, reportMonth || null);
                      downloadTextFile(
                        `school-store-receipts-${reportMonth || new Date().toISOString().slice(0, 10)}.csv`,
                        `\uFEFF${buildStoreBillsCsv(rows)}`,
                        'text/csv;charset=utf-8'
                      );
                      pushToast('success', `Exported ${rows.length} receipts to CSV.`);
                    }}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                  >
                    CSV
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalDialog>
      )}

      {/* Isolated Store Quick Search */}
      <StoreQuickSearchModal
        isOpen={showSearch}
        db={db}
        onClose={() => setShowSearch(false)}
        onExecute={handleExecuteSearch}
      />

      {/* School Store Keyboard Shortcuts */}
      <KeyboardShortcutsModal
        open={showShortcuts}
        onClose={() => setShowShortcuts(false)}
        portal="store"
      />

      {/* Toast Stack matching Infirmary ToastCenter */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          aria-atomic="false"
          className="fixed z-[70] top-16 left-4 right-4 sm:top-auto sm:left-auto sm:bottom-5 sm:right-5 flex flex-col gap-2 sm:w-[360px] pointer-events-none print:hidden"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role={toast.type === 'error' ? 'alert' : 'status'}
              className={`pointer-events-auto toast-enter px-4 py-3 rounded-2xl border shadow-[0_12px_32px_-8px_rgba(0,0,0,0.14)] text-xs font-medium flex items-center gap-2.5 ${
                toast.type === 'success'
                  ? 'bg-zinc-900 text-white border-[#B0DEC5]'
                  : 'bg-rose-50 text-rose-900 border-rose-200'
              }`}
            >
              {toast.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-[#14593C] shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span className="flex-1">{toast.message}</span>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                className="p-1 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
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

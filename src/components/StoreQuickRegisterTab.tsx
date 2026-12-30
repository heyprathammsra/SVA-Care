import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ArrowDownLeft,
  Plus,
  Printer,
  ImagePlus,
  X,
  Check,
  AlertCircle,
  PackagePlus,
  RotateCcw,
  Clock,
} from 'lucide-react';
import {
  computeStoreDashboardStats,
  computeSuggestedRestockQty,
  formatStoreDateTime,
  formatStoreNumber,
  getStoreNowDatetimeLocal,
  isStoreItemLowStock,
  resolveStaffDepartmentAutofill,
  roundStoreQty,
  type StoreDatabase,
  type StoreItemRecord,
  type StoreStaffRecord,
  type StoreTransactionRecord,
} from '../utils/storeLogic';
import { StoreSmartSelect, type StoreSelectOption } from './StoreSmartSelect';
import { DateTimePicker } from './DateTimePicker';
import { ModalDialog } from './ModalDialog';

export type QuickRegisterMode = 'issue' | 'receive';

const INITIAL_ROW_COUNT = 10;
const ADD_ROWS_BATCH = 5;
const LAST_ITEM_DEFAULTS_KEY = 'sva-store-last-item-defaults';

function readLastItemDefaults(): { category?: string; unit?: string; location?: string } {
  try {
    const raw = window.localStorage.getItem(LAST_ITEM_DEFAULTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLastItemDefaults(defaults: { category: string; unit: string; location: string }) {
  try {
    window.localStorage.setItem(LAST_ITEM_DEFAULTS_KEY, JSON.stringify(defaults));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

interface IssueRowDraft {
  id: string;
  item_id: string;
  qty: string;
  note: string;
}

interface ReceiveRowDraft {
  id: string;
  item_id: string;
  new_item_name?: string;
  qty: string;
  note: string;
}

interface RecentSlipSummary {
  slip_id: string;
  type: StoreTransactionRecord['type'];
  party: string;
  itemSummary: string;
  datetime: string;
  txns: StoreTransactionRecord[];
}

interface StoreQuickRegisterTabProps {
  db: StoreDatabase;
  prefill?: {
    mode: QuickRegisterMode;
    itemId?: string;
    staffId?: string;
    staffName?: string;
    department?: string;
    nonce: number;
  } | null;
  onMutate: (
    action: string,
    payload: Record<string, unknown>
  ) => Promise<{
    ok: boolean;
    message: string;
    item?: StoreItemRecord;
    staff?: StoreStaffRecord;
    transactions?: StoreTransactionRecord[];
    slipId?: string;
  }>;
  onJumpToInventory: (filterLowStock?: boolean) => void;
  onJumpToHistory: () => void;
  onOpenSlip: (slipId: string) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}

function makeRowId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function makeBlankIssueRow(): IssueRowDraft {
  return { id: makeRowId(), item_id: '', qty: '', note: '' };
}

function makeBlankReceiveRow(): ReceiveRowDraft {
  return { id: makeRowId(), item_id: '', qty: '', note: '' };
}

function padIssueRows(rows: IssueRowDraft[], minCount = INITIAL_ROW_COUNT): IssueRowDraft[] {
  if (rows.length >= minCount) return rows;
  return [...rows, ...Array.from({ length: minCount - rows.length }, () => makeBlankIssueRow())];
}

function padReceiveRows(rows: ReceiveRowDraft[], minCount = INITIAL_ROW_COUNT): ReceiveRowDraft[] {
  if (rows.length >= minCount) return rows;
  return [...rows, ...Array.from({ length: minCount - rows.length }, () => makeBlankReceiveRow())];
}

function isIssueRowEmpty(row: IssueRowDraft): boolean {
  return !row.item_id && !row.qty.trim() && !row.note.trim();
}

function isReceiveRowEmpty(row: ReceiveRowDraft): boolean {
  return (
    !row.item_id &&
    !(row.new_item_name && row.new_item_name.trim()) &&
    !row.qty.trim() &&
    !row.note.trim()
  );
}

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxDim = 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Image compression unavailable.'));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function focusCellById(id: string, selectText = false): void {
  requestAnimationFrame(() => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) return;
    el.focus();
    if (selectText && typeof el.select === 'function') {
      el.select();
    }
  });
}

export const StoreQuickRegisterTab: React.FC<StoreQuickRegisterTabProps> = ({
  db,
  prefill,
  onMutate,
  onJumpToInventory,
  onJumpToHistory,
  onOpenSlip,
  onToast,
}) => {
  const activeItems = useMemo(
    () =>
      db.items
        .filter((item) => item.active_status !== 'Archived')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [db.items]
  );

  // First-run default: if store catalog is empty, open directly in Receive mode
  const [mode, setMode] = useState<QuickRegisterMode>(() =>
    activeItems.length === 0 ? 'receive' : 'issue'
  );
  const autoSwitchedRef = useRef(false);
  const lastAutoDeptRef = useRef('');
  const formCardRef = useRef<HTMLElement>(null);
  const flashTimerRef = useRef<number | null>(null);

  const [saving, setSaving] = useState(false);
  const [undoingSlip, setUndoingSlip] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errorRowId, setErrorRowId] = useState<string | null>(null);
  const [flashRowId, setFlashRowId] = useState<string | null>(null);
  const [lastSavedSlip, setLastSavedSlip] = useState<{
    slipId: string;
    message: string;
    mode: QuickRegisterMode;
    partyName?: string;
    txnIds: string[];
  } | null>(null);

  // Issue to Staff fields
  const [issueDatetime, setIssueDatetime] = useState<string>(() => getStoreNowDatetimeLocal());
  const [staffId, setStaffId] = useState('');
  const [staffName, setStaffName] = useState('');
  const [department, setDepartment] = useState('');
  const [issueNote, setIssueNote] = useState('');
  const [showIssueExtra, setShowIssueExtra] = useState(false);
  const [issueRows, setIssueRows] = useState<IssueRowDraft[]>(() => padIssueRows([]));

  // Receive Goods fields
  const [receiveDatetime, setReceiveDatetime] = useState<string>(() => getStoreNowDatetimeLocal());
  const [vendorName, setVendorName] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [billCategory, setBillCategory] = useState<string>(
    db.settings.categories[0] || 'General Supplies'
  );
  const [receiveNote, setReceiveNote] = useState('');
  const [receiptImage, setReceiptImage] = useState<string>('');
  const [showReceiveMeta, setShowReceiveMeta] = useState(false);
  const [showReceiptExtra, setShowReceiptExtra] = useState(false);
  const [receiveRows, setReceiveRows] = useState<ReceiveRowDraft[]>(() => padReceiveRows([]));

  // Quick-add brand-new item modal (+ remembers which row triggered it to auto-select!)
  const [showQuickAddItem, setShowQuickAddItem] = useState(false);
  const [quickAddTarget, setQuickAddTarget] = useState<{
    mode: QuickRegisterMode;
    rowId?: string;
  } | null>(null);
  const [quickItemName, setQuickItemName] = useState('');
  const [quickItemSku, setQuickItemSku] = useState('');
  const [quickItemCategory, setQuickItemCategory] = useState(
    db.settings.categories[0] || 'General Supplies'
  );
  const [quickItemUnit, setQuickItemUnit] = useState(db.settings.units[0] || 'pcs');
  const [quickItemOpening, setQuickItemOpening] = useState('0');
  const [quickItemMinAlert, setQuickItemMinAlert] = useState('5');
  const [quickItemLocation, setQuickItemLocation] = useState('');
  const [quickItemError, setQuickItemError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const triggerRowFlash = (rowId: string) => {
    setFlashRowId(rowId);
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setFlashRowId(null);
      flashTimerRef.current = null;
    }, 950);
  };

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  // One-time smart sync when DB finishes loading initially empty
  useEffect(() => {
    if (autoSwitchedRef.current || prefill) return;
    if (activeItems.length === 0 && db.transactions.length === 0) {
      setMode('receive');
    } else if (activeItems.length > 0) {
      autoSwitchedRef.current = true;
    }
  }, [activeItems.length, db.transactions.length, prefill]);

  useEffect(() => {
    if (!prefill) return;
    autoSwitchedRef.current = true;
    setMode(prefill.mode);
    setFormError(null);
    setErrorRowId(null);
    setLastSavedSlip(null);
    if (prefill.mode === 'issue' && (prefill.staffName || prefill.staffId)) {
      setStaffId(prefill.staffId || '');
      if (prefill.staffName) setStaffName(prefill.staffName);
      if (prefill.department) setDepartment(prefill.department);
      if (!prefill.itemId) {
        focusCellById('issue-item-0');
      }
      formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (prefill.itemId) {
      if (prefill.mode === 'issue') {
        const first: IssueRowDraft = {
          id: makeRowId(),
          item_id: prefill.itemId,
          qty: '1',
          note: '',
        };
        setIssueRows(padIssueRows([first]));
        focusCellById('issue-qty-0', true);
      } else {
        const first: ReceiveRowDraft = {
          id: makeRowId(),
          item_id: prefill.itemId,
          qty: '',
          note: '',
        };
        setReceiveRows(padReceiveRows([first]));
        focusCellById('rcv-qty-0', true);
      }
      formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [prefill?.nonce]);

  const itemsById = useMemo(
    () => new Map(db.items.map((it) => [it.item_id, it])),
    [db.items]
  );

  const staffByName = useMemo(() => {
    const map = new Map<string, StoreStaffRecord>();
    for (const s of db.staff) {
      if (s.active_status === 'Archived') continue;
      map.set(s.full_name.trim().toLowerCase(), s);
    }
    return map;
  }, [db.staff]);

  // Silent staff -> department lookup from real issue history (no chips shown)
  const staffLastDepartment = useMemo(() => {
    const map = new Map<string, string>();
    for (const txn of db.transactions) {
      if (txn.type !== 'issue_staff' || txn.is_reversal || !txn.staff_name || !txn.department) {
        continue;
      }
      const key = txn.staff_name.trim().toLowerCase();
      if (!map.has(key)) map.set(key, txn.department.trim());
    }
    return map;
  }, [db.transactions]);

  const openQuickAdd = (target?: { mode: QuickRegisterMode; rowId?: string }) => {
    const saved = readLastItemDefaults();
    setQuickAddTarget(target || null);
    setQuickItemName('');
    setQuickItemSku('');
    setQuickItemCategory(saved.category || db.settings.categories[0] || 'General Supplies');
    setQuickItemUnit(saved.unit || db.settings.units[0] || 'pcs');
    setQuickItemOpening(target?.mode === 'issue' ? '1' : '0');
    setQuickItemMinAlert('5');
    setQuickItemLocation(saved.location || '');
    setQuickItemError(null);
    setShowQuickAddItem(true);
  };

  const issueItemOptions: StoreSelectOption[] = useMemo(
    () =>
      activeItems.map((item) => {
        const out = item.current_stock <= 0;
        const low = isStoreItemLowStock(item);
        return {
          value: item.item_id,
          label: item.name,
          sublabel: `${item.category}${item.location ? ` · ${item.location}` : ''}`,
          meta: out ? 'Out of stock' : `${formatStoreNumber(item.current_stock)} ${item.unit}`,
          metaTone: out ? 'danger' : low ? 'warning' : 'default',
          disabled: out,
        };
      }),
    [activeItems]
  );

  const receiveItemOptions: StoreSelectOption[] = useMemo(
    () =>
      activeItems.map((item) => {
        const out = item.current_stock <= 0;
        const low = isStoreItemLowStock(item);
        return {
          value: item.item_id,
          label: item.name,
          sublabel: `${item.category}${item.location ? ` · ${item.location}` : ''}`,
          meta: `Now ${formatStoreNumber(item.current_stock)} ${item.unit}`,
          metaTone: out ? 'danger' : low ? 'warning' : 'default',
        };
      }),
    [activeItems]
  );

  const staffOptions: StoreSelectOption[] = useMemo(() => {
    const list: StoreSelectOption[] = [];
    const seen = new Set<string>();
    for (const staff of db.staff) {
      if (staff.active_status === 'Archived') continue;
      const key = staff.full_name.trim().toLowerCase();
      seen.add(key);
      const subParts = [staff.department, staff.designation, staff.staff_code].filter(Boolean);
      list.push({
        value: staff.full_name,
        label: staff.full_name,
        sublabel: subParts.length > 0 ? subParts.join(' · ') : undefined,
      });
    }
    for (const name of db.settings.staff_names) {
      const clean = name.trim();
      if (!clean || seen.has(clean.toLowerCase())) continue;
      seen.add(clean.toLowerCase());
      list.push({ value: clean, label: clean });
    }
    return list;
  }, [db.staff, db.settings.staff_names]);

  const departmentOptions: StoreSelectOption[] = useMemo(
    () => db.settings.departments.map((d) => ({ value: d, label: d })),
    [db.settings.departments]
  );

  const vendorOptions: StoreSelectOption[] = useMemo(
    () => db.settings.vendor_names.map((v) => ({ value: v, label: v })),
    [db.settings.vendor_names]
  );

  const categoryOptions: StoreSelectOption[] = useMemo(() => {
    const set = new Set<string>(db.settings.categories);
    for (const it of db.items) if (it.category?.trim()) set.add(it.category.trim());
    return Array.from(set).map((c) => ({ value: c, label: c }));
  }, [db.settings.categories, db.items]);

  const unitOptions: StoreSelectOption[] = useMemo(() => {
    const set = new Set<string>(db.settings.units);
    for (const it of db.items) if (it.unit?.trim()) set.add(it.unit.trim());
    return Array.from(set).map((u) => ({ value: u, label: u }));
  }, [db.settings.units, db.items]);

  const locationOptions: StoreSelectOption[] = useMemo(() => {
    const set = new Set<string>(db.settings.locations);
    for (const it of db.items) if (it.location?.trim()) set.add(it.location.trim());
    return Array.from(set).map((l) => ({ value: l, label: l }));
  }, [db.settings.locations, db.items]);

  const stats = useMemo(() => computeStoreDashboardStats(db), [db]);

  const recentSlips = useMemo<RecentSlipSummary[]>(() => {
    const groups = new Map<string, StoreTransactionRecord[]>();
    for (const txn of db.transactions) {
      if (txn.is_reversal) continue;
      const list = groups.get(txn.slip_id);
      if (list) {
        list.push(txn);
      } else {
        if (groups.size >= 6) break;
        groups.set(txn.slip_id, [txn]);
      }
    }
    return Array.from(groups.entries())
      .slice(0, 6)
      .map(([slip_id, txns]) => {
        const first = txns[0];
        const firstName = first.item_name;
        const summary =
          txns.length === 1
            ? `${firstName} (${first.change_qty > 0 ? '+' : ''}${formatStoreNumber(first.change_qty)} ${first.item_unit})`
            : `${firstName} + ${txns.length - 1} more`;
        return {
          slip_id,
          type: first.type,
          party:
            first.staff_name ||
            first.vendor_name ||
            (first.type === 'adjustment' ? 'Stock audit' : 'Direct stock'),
          itemSummary: summary,
          datetime: first.txn_datetime || first.created_at,
          txns,
        };
      });
  }, [db.transactions]);

  const allLowStockItems = useMemo(
    () =>
      activeItems
        .filter((it) => isStoreItemLowStock(it))
        .sort((a, b) => a.current_stock - b.current_stock),
    [activeItems]
  );

  const lowStockItems = useMemo(() => allLowStockItems.slice(0, 5), [allLowStockItems]);

  const issueSummary = useMemo(() => {
    let filledRows = 0;
    let totalQty = 0;
    for (const row of issueRows) {
      const q = Number(row.qty);
      if (row.item_id && Number.isFinite(q) && q > 0) {
        filledRows += 1;
        totalQty = roundStoreQty(totalQty + q);
      }
    }
    return { filledRows, totalQty };
  }, [issueRows]);

  const receiveSummary = useMemo(() => {
    let filledRows = 0;
    let totalQty = 0;
    for (const row of receiveRows) {
      const q = Number(row.qty);
      if ((row.item_id || row.new_item_name?.trim()) && Number.isFinite(q) && q > 0) {
        filledRows += 1;
        totalQty = roundStoreQty(totalQty + q);
      }
    }
    return { filledRows, totalQty };
  }, [receiveRows]);

  // Issue item cell change with duplicate auto-+1 merge
  const handleSelectIssueItem = (rowIndex: number, itemId: string) => {
    setFormError(null);
    setErrorRowId(null);

    const row = issueRows[rowIndex];
    if (!row) return;

    if (!itemId) {
      setIssueRows((prev) =>
        prev.map((r, i) => (i === rowIndex ? { ...r, item_id: '', qty: '' } : r))
      );
      return;
    }

    const item = itemsById.get(itemId);
    if (!item || item.active_status === 'Archived') return;
    if (item.current_stock <= 0) {
      onToast('error', `${item.name} is out of stock. Restock it first.`);
      return;
    }

    const existingIdx = issueRows.findIndex((r, i) => i !== rowIndex && r.item_id === itemId);
    if (existingIdx >= 0) {
      const existingRow = issueRows[existingIdx];
      const currentQty = Number(existingRow.qty) || 0;
      const nextQty = roundStoreQty(currentQty + 1);
      if (nextQty > item.current_stock) {
        onToast(
          'error',
          `Only ${formatStoreNumber(item.current_stock)} ${item.unit} of ${item.name} available (row ${existingIdx + 1}).`
        );
        setIssueRows((prev) =>
          prev.map((r, i) => {
            if (i === rowIndex) return makeBlankIssueRow();
            if (i === existingIdx) return { ...r, qty: String(item.current_stock) };
            return r;
          })
        );
      } else {
        setIssueRows((prev) =>
          prev.map((r, i) => {
            if (i === rowIndex) return makeBlankIssueRow();
            if (i === existingIdx) return { ...r, qty: String(nextQty) };
            return r;
          })
        );
        onToast(
          'success',
          `Added +1 to row ${existingIdx + 1} (${item.name}: ${formatStoreNumber(nextQty)} ${item.unit})`
        );
      }
      triggerRowFlash(existingRow.id);
      focusCellById(`issue-item-${rowIndex}`);
      return;
    }

    setIssueRows((prev) =>
      prev.map((r, i) =>
        i === rowIndex
          ? {
              ...r,
              item_id: itemId,
              qty: r.qty.trim() ? r.qty : '1',
            }
          : r
      )
    );
    focusCellById(`issue-qty-${rowIndex}`, true);
  };

  // Receive item cell change: matches existing items by ID or name, or keeps new inline item name (zero modal!)
  const handleSelectReceiveItem = (rowIndex: number, rawVal: string) => {
    setFormError(null);
    setErrorRowId(null);

    const row = receiveRows[rowIndex];
    if (!row) return;

    const trimmed = rawVal.trim();
    if (!trimmed) {
      setReceiveRows((prev) =>
        prev.map((r, i) =>
          i === rowIndex ? { ...r, item_id: '', new_item_name: '', qty: '' } : r
        )
      );
      return;
    }

    const itemById = itemsById.get(trimmed);
    const itemByName =
      !itemById
        ? activeItems.find((it) => it.name.trim().toLowerCase() === trimmed.toLowerCase())
        : undefined;
    const item = itemById || itemByName;

    if (item && item.active_status !== 'Archived') {
      const existingIdx = receiveRows.findIndex((r, i) => i !== rowIndex && r.item_id === item.item_id);
      if (existingIdx >= 0) {
        const existingRow = receiveRows[existingIdx];
        const nextQty = roundStoreQty((Number(existingRow.qty) || 0) + 1);
        setReceiveRows((prev) =>
          prev.map((r, i) => {
            if (i === rowIndex) return makeBlankReceiveRow();
            if (i === existingIdx) return { ...r, qty: String(nextQty) };
            return r;
          })
        );
        triggerRowFlash(existingRow.id);
        onToast(
          'success',
          `Added +1 to row ${existingIdx + 1} (${item.name}: ${formatStoreNumber(nextQty)} ${item.unit})`
        );
        focusCellById(`rcv-item-${rowIndex}`);
        return;
      }

      setReceiveRows((prev) =>
        prev.map((r, i) =>
          i === rowIndex
            ? {
                ...r,
                item_id: item.item_id,
                new_item_name: '',
              }
            : r
        )
      );
      focusCellById(`rcv-qty-${rowIndex}`, true);
      return;
    }

    // Brand-new inline item: merge duplicate new names on the same slip
    const existingNewIdx = receiveRows.findIndex(
      (r, i) =>
        i !== rowIndex &&
        !r.item_id &&
        (r.new_item_name || '').trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (existingNewIdx >= 0) {
      const existingRow = receiveRows[existingNewIdx];
      const nextQty = roundStoreQty((Number(existingRow.qty) || 0) + 1);
      setReceiveRows((prev) =>
        prev.map((r, i) => {
          if (i === rowIndex) return makeBlankReceiveRow();
          if (i === existingNewIdx) return { ...r, qty: String(nextQty) };
          return r;
        })
      );
      triggerRowFlash(existingRow.id);
      onToast(
        'success',
        `Added +1 to row ${existingNewIdx + 1} (${existingRow.new_item_name}: ${formatStoreNumber(nextQty)})`
      );
      focusCellById(`rcv-item-${rowIndex}`);
      return;
    }

    setReceiveRows((prev) =>
      prev.map((r, i) =>
        i === rowIndex
          ? {
              ...r,
              item_id: '',
              new_item_name: trimmed,
            }
          : r
      )
    );
    focusCellById(`rcv-qty-${rowIndex}`, true);
  };

  // Excel-like Enter & vertical Arrow key navigation
  const handleIssueCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIndex: number
  ) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (rowIndex < issueRows.length - 1) {
        focusCellById(`issue-qty-${rowIndex + 1}`, true);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (rowIndex > 0) {
        focusCellById(`issue-qty-${rowIndex - 1}`, true);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const currentRow = issueRows[rowIndex];
      if (rowIndex === issueRows.length - 1 && currentRow && !isIssueRowEmpty(currentRow)) {
        setIssueRows((prev) => [
          ...prev,
          ...Array.from({ length: ADD_ROWS_BATCH }, () => makeBlankIssueRow()),
        ]);
      }
      focusCellById(`issue-item-${rowIndex + 1}`);
    }
  };

  const handleReceiveCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIndex: number
  ) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (rowIndex < receiveRows.length - 1) {
        focusCellById(`rcv-qty-${rowIndex + 1}`, true);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (rowIndex > 0) {
        focusCellById(`rcv-qty-${rowIndex - 1}`, true);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const currentRow = receiveRows[rowIndex];
      if (rowIndex === receiveRows.length - 1 && currentRow && !isReceiveRowEmpty(currentRow)) {
        setReceiveRows((prev) => [
          ...prev,
          ...Array.from({ length: ADD_ROWS_BATCH }, () => makeBlankReceiveRow()),
        ]);
      }
      focusCellById(`rcv-item-${rowIndex + 1}`);
    }
  };

  const loadAllLowStockForRestock = () => {
    if (allLowStockItems.length === 0) return;
    setMode('receive');
    setFormError(null);
    setErrorRowId(null);
    setLastSavedSlip(null);
    const filled: ReceiveRowDraft[] = allLowStockItems.map((item) => ({
      id: makeRowId(),
      item_id: item.item_id,
      qty: String(computeSuggestedRestockQty(item)),
      note: '',
    }));
    setReceiveRows(padReceiveRows(filled));
    onToast(
      'success',
      `Loaded ${allLowStockItems.length} low-stock item${allLowStockItems.length === 1 ? '' : 's'} with suggested quantities.`
    );
    focusCellById('rcv-qty-0', true);
    formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const jumpToRestockItem = (item: StoreItemRecord) => {
    setMode('receive');
    setFormError(null);
    setErrorRowId(null);
    setLastSavedSlip(null);
    const first: ReceiveRowDraft = {
      id: makeRowId(),
      item_id: item.item_id,
      qty: String(computeSuggestedRestockQty(item)),
      note: '',
    };
    setReceiveRows(padReceiveRows([first]));
    focusCellById('rcv-qty-0', true);
    formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const repeatRecentSlip = (slip: RecentSlipSummary) => {
    setFormError(null);
    setErrorRowId(null);
    setLastSavedSlip(null);
    if (slip.type === 'issue_staff') {
      const first = slip.txns[0];
      const matchedStaff = first.staff_name
        ? staffByName.get(first.staff_name.trim().toLowerCase())
        : undefined;
      setMode('issue');
      setStaffId(first.staff_id || matchedStaff?.staff_id || '');
      setStaffName(first.staff_name || '');
      lastAutoDeptRef.current = '';
      setDepartment(first.department || matchedStaff?.department || '');
      setIssueDatetime(getStoreNowDatetimeLocal());
      const nextRows: IssueRowDraft[] = [];
      let skippedOut = 0;
      for (const txn of slip.txns) {
        const item = itemsById.get(txn.item_id);
        if (!item || item.active_status === 'Archived' || item.current_stock <= 0) {
          skippedOut += 1;
          continue;
        }
        const desired = Math.abs(txn.change_qty) || 1;
        nextRows.push({
          id: makeRowId(),
          item_id: item.item_id,
          qty: String(Math.min(desired, item.current_stock)),
          note: '',
        });
      }
      setIssueRows(padIssueRows(nextRows));
      if (skippedOut > 0) {
        onToast(
          'error',
          `Repeated slip — ${skippedOut} item${skippedOut === 1 ? '' : 's'} skipped (out of stock).`
        );
      } else {
        onToast('success', `Loaded ${first.staff_name || 'staff'}'s slip — review & save.`);
      }
      formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (slip.type === 'receive_goods') {
      const first = slip.txns[0];
      setMode('receive');
      setVendorName(first.vendor_name || '');
      setBillNumber('');
      setReceiveDatetime(getStoreNowDatetimeLocal());
      const nextRows: ReceiveRowDraft[] = [];
      for (const txn of slip.txns) {
        const item = itemsById.get(txn.item_id);
        if (!item || item.active_status === 'Archived') continue;
        nextRows.push({
          id: makeRowId(),
          item_id: item.item_id,
          qty: String(Math.abs(txn.change_qty) || 1),
          note: '',
        });
      }
      setReceiveRows(padReceiveRows(nextRows));
      onToast('success', 'Loaded items from previous delivery — update challan no. & save.');
      formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleSubmitIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setErrorRowId(null);
    setLastSavedSlip(null);

    if (!staffName.trim()) {
      setFormError('Enter or select the staff member receiving the items.');
      focusCellById('store-issue-staff');
      return;
    }

    if (!department.trim()) {
      setFormError('Select or enter the department / section.');
      focusCellById('store-issue-dept');
      return;
    }

    const nonEmpty = issueRows
      .map((row, idx) => ({ row, rowNum: idx + 1 }))
      .filter(({ row }) => !isIssueRowEmpty(row));

    if (nonEmpty.length === 0) {
      setFormError('Fill at least one item row in the sheet before saving.');
      focusCellById('issue-item-0');
      return;
    }

    const totalsByItem = new Map<string, number>();
    const payloadLines: Array<{ item_id: string; qty: number; note: string }> = [];

    for (const { row, rowNum } of nonEmpty) {
      if (!row.item_id) {
        setErrorRowId(row.id);
        setFormError(`Row ${rowNum}: Select an item or clear this row.`);
        focusCellById(`issue-item-${rowNum - 1}`);
        return;
      }
      const qty = Number(row.qty);
      if (!Number.isFinite(qty) || qty <= 0) {
        setErrorRowId(row.id);
        setFormError(`Row ${rowNum}: Enter a quantity greater than 0.`);
        focusCellById(`issue-qty-${rowNum - 1}`, true);
        return;
      }
      const item = itemsById.get(row.item_id);
      const nextSum = roundStoreQty((totalsByItem.get(row.item_id) || 0) + qty);
      if (item && nextSum > item.current_stock) {
        setErrorRowId(row.id);
        setFormError(
          `Row ${rowNum} (${item.name}): Only ${formatStoreNumber(item.current_stock)} ${item.unit} available.`
        );
        focusCellById(`issue-qty-${rowNum - 1}`, true);
        return;
      }
      totalsByItem.set(row.item_id, nextSum);
      payloadLines.push({ item_id: row.item_id, qty, note: row.note.trim() });
    }

    setSaving(true);
    try {
      const matchedStaff = staffByName.get(staffName.trim().toLowerCase());
      const res = await onMutate('recordIssueSlip', {
        staff_id: matchedStaff?.staff_id || staffId || undefined,
        staff_name: staffName.trim(),
        department: department.trim(),
        reference_note: issueNote.trim(),
        txn_datetime: issueDatetime || getStoreNowDatetimeLocal(),
        lines: payloadLines,
      });
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      if (res.staff?.staff_id) {
        setStaffId(res.staff.staff_id);
      }
      onToast('success', res.message);
      const reversibleIds = (res.transactions || [])
        .filter((t) => !t.is_reversal && !t.reversed_by_txn_id)
        .map((t) => t.txn_id);
      setLastSavedSlip(
        res.slipId
          ? {
              slipId: res.slipId,
              message: res.message,
              mode: 'issue',
              partyName: staffName.trim(),
              txnIds: reversibleIds,
            }
          : null
      );
      setIssueNote('');
      setShowIssueExtra(false);
      setIssueDatetime(getStoreNowDatetimeLocal());
      setIssueRows(padIssueRows([]));
      focusCellById('issue-item-0');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setErrorRowId(null);
    setLastSavedSlip(null);

    const nonEmpty = receiveRows
      .map((row, idx) => ({ row, rowNum: idx + 1 }))
      .filter(({ row }) => !isReceiveRowEmpty(row));

    if (nonEmpty.length === 0) {
      setFormError('Fill at least one item row in the sheet before saving.');
      focusCellById('rcv-item-0');
      return;
    }

    const payloadLines: Array<{
      item_id?: string;
      new_item?: {
        name: string;
        category: string;
        unit: string;
        min_stock_alert: number;
      };
      qty: number;
      note: string;
    }> = [];

    const defaultCategory = billCategory.trim() || db.settings.categories[0] || 'General Supplies';
    const defaultUnit = db.settings.units[0] || 'pcs';

    for (const { row, rowNum } of nonEmpty) {
      const newName = (row.new_item_name || '').trim();
      if (!row.item_id && !newName) {
        setErrorRowId(row.id);
        setFormError(`Row ${rowNum}: Enter an item name or clear this row.`);
        focusCellById(`rcv-item-${rowNum - 1}`);
        return;
      }
      const qty = Number(row.qty);
      if (!Number.isFinite(qty) || qty <= 0) {
        setErrorRowId(row.id);
        setFormError(`Row ${rowNum}: Enter a quantity received greater than 0.`);
        focusCellById(`rcv-qty-${rowNum - 1}`, true);
        return;
      }
      if (row.item_id) {
        payloadLines.push({
          item_id: row.item_id,
          qty,
          note: row.note.trim(),
        });
      } else {
        payloadLines.push({
          new_item: {
            name: newName,
            category: defaultCategory,
            unit: defaultUnit,
            min_stock_alert: 5,
          },
          qty,
          note: row.note.trim(),
        });
      }
    }

    setSaving(true);
    try {
      const res = await onMutate('recordReceiveSlip', {
        vendor_name: vendorName.trim(),
        bill_number: billNumber.trim(),
        bill_category: billCategory,
        reference_note: receiveNote.trim(),
        txn_datetime: receiveDatetime || getStoreNowDatetimeLocal(),
        image_data_url: receiptImage || undefined,
        lines: payloadLines,
      });
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      onToast('success', res.message);
      const reversibleIds = (res.transactions || [])
        .filter((t) => !t.is_reversal && !t.reversed_by_txn_id)
        .map((t) => t.txn_id);
      setLastSavedSlip(
        res.slipId
          ? {
              slipId: res.slipId,
              message: res.message,
              mode: 'receive',
              partyName: vendorName.trim() || undefined,
              txnIds: reversibleIds,
            }
          : null
      );
      setVendorName('');
      setBillNumber('');
      setReceiveNote('');
      setReceiptImage('');
      setShowReceiveMeta(false);
      setShowReceiptExtra(false);
      setReceiveDatetime(getStoreNowDatetimeLocal());
      setReceiveRows(padReceiveRows([]));
      focusCellById('store-rcv-vendor');
    } finally {
      setSaving(false);
    }
  };

  const handleUndoLastSlip = async () => {
    if (!lastSavedSlip || lastSavedSlip.txnIds.length === 0 || undoingSlip) return;
    setUndoingSlip(true);
    try {
      const remaining = [...lastSavedSlip.txnIds];
      let undoneCount = 0;
      while (remaining.length > 0) {
        const txnId = remaining[0];
        const res = await onMutate('reverseTransaction', {
          txn_id: txnId,
          reason: 'Undid slip right after saving',
        });
        if (!res.ok) {
          setLastSavedSlip((prev) => (prev ? { ...prev, txnIds: remaining } : null));
          onToast('error', res.message);
          return;
        }
        remaining.shift();
        undoneCount += 1;
      }
      setLastSavedSlip(null);
      onToast(
        'success',
        `Undid slip (${undoneCount} item${undoneCount === 1 ? '' : 's'} restored).`
      );
    } finally {
      setUndoingSlip(false);
    }
  };

  const handleFormShortcutKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !saving) {
      e.preventDefault();
      e.currentTarget.requestSubmit();
    }
  };

  const handleReceiptFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setReceiptImage(compressed);
    } catch {
      onToast('error', 'Could not attach image. Please pick a JPG, PNG, or WebP photo.');
    } finally {
      e.target.value = '';
    }
  };

  const handleQuickAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuickItemError(null);

    const trimmedName = quickItemName.trim();
    if (!trimmedName) {
      setQuickItemError('Please enter an item name.');
      return;
    }

    const openingVal = quickItemOpening.trim() === '' ? 0 : Number(quickItemOpening);
    if (!Number.isFinite(openingVal) || openingVal < 0) {
      setQuickItemError('Opening stock must be 0 or greater.');
      return;
    }

    const minAlertVal = quickItemMinAlert.trim() === '' ? 0 : Number(quickItemMinAlert);
    if (!Number.isFinite(minAlertVal) || minAlertVal < 0) {
      setQuickItemError('Min alert level must be 0 or greater.');
      return;
    }

    setSaving(true);
    try {
      const res = await onMutate('upsertItem', {
        item: {
          name: trimmedName,
          sku: quickItemSku.trim() || undefined,
          category: quickItemCategory.trim() || 'General Supplies',
          unit: quickItemUnit.trim() || 'pcs',
          current_stock: openingVal,
          min_stock_alert: minAlertVal,
          location: quickItemLocation.trim(),
        },
      });
      if (!res.ok) {
        setQuickItemError(res.message);
        return;
      }

      if (res.item && quickAddTarget?.rowId) {
        const created = res.item;
        if (quickAddTarget.mode === 'issue') {
          if (created.current_stock > 0) {
            const idx = issueRows.findIndex((r) => r.id === quickAddTarget.rowId);
            setIssueRows((prev) =>
              prev.map((row) =>
                row.id === quickAddTarget.rowId
                  ? { ...row, item_id: created.item_id, qty: row.qty.trim() || '1' }
                  : row
              )
            );
            onToast('success', res.message);
            if (idx >= 0) {
              window.setTimeout(() => focusCellById(`issue-qty-${idx}`, true), 60);
            }
          } else {
            onToast(
              'success',
              `Saved "${created.name}" with 0 stock — receive stock before issuing.`
            );
          }
        } else {
          const idx = receiveRows.findIndex((r) => r.id === quickAddTarget.rowId);
          setReceiveRows((prev) =>
            prev.map((row) =>
              row.id === quickAddTarget.rowId
                ? {
                    ...row,
                    item_id: created.item_id,
                    new_item_name: '',
                  }
                : row
            )
          );
          onToast('success', res.message);
          if (idx >= 0) {
            window.setTimeout(() => focusCellById(`rcv-qty-${idx}`, true), 60);
          }
        }
      } else {
        onToast('success', res.message);
      }

      writeLastItemDefaults({
        category: quickItemCategory.trim() || 'General Supplies',
        unit: quickItemUnit.trim() || 'pcs',
        location: quickItemLocation.trim(),
      });
      setShowQuickAddItem(false);
      setQuickAddTarget(null);
      setQuickItemName('');
      setQuickItemSku('');
      setQuickItemOpening('0');
      setQuickItemLocation('');
      setQuickItemError(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Page Title Row + Compact Inline Inventory Counters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold font-display text-zinc-950 tracking-tight">
            Issue &amp; Receive
          </h1>
          <p className="text-xs sm:hidden text-zinc-500 mt-0.5 tabular-nums">
            {stats.totalActiveItems} active item{stats.totalActiveItems === 1 ? '' : 's'}
            {stats.lowStockCount > 0 && (
              <button
                type="button"
                onClick={() => onJumpToInventory(true)}
                className="text-zinc-700 hover:text-zinc-950 font-medium hover:underline cursor-pointer"
              >
                {' '}· {stats.lowStockCount} low stock
              </button>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:inline-flex items-center h-10 bg-white border border-slate-200/80 rounded-xl divide-x divide-slate-200/80 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <button
              type="button"
              onClick={() => onJumpToInventory(false)}
              title="Open Inventory"
              className="h-full px-3 inline-flex items-center gap-2 text-xs text-slate-500 hover:text-slate-900 hover:bg-slate-50/80 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Active items</span>
              <span className="font-mono font-semibold text-sm text-slate-900 tabular-nums">
                {stats.totalActiveItems}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onJumpToInventory(stats.lowStockCount > 0)}
              title={stats.lowStockCount > 0 ? 'View low-stock items' : 'Open Inventory'}
              className={`h-full px-3 inline-flex items-center gap-2 text-xs transition-colors cursor-pointer whitespace-nowrap ${
                stats.lowStockCount > 0
                  ? 'bg-[#ECF8F1]/70 text-[#14593C] hover:bg-[#ECF8F1]'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-slate-50/80'
              }`}
            >
              <span>Low stock</span>
              <span
                className={`font-mono font-semibold text-sm tabular-nums ${
                  stats.lowStockCount > 0 ? 'text-[#14593C]' : 'text-slate-900'
                }`}
              >
                {stats.lowStockCount}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => openQuickAdd()}
            className="h-10 px-3.5 sm:px-4 text-xs sm:text-sm font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl inline-flex items-center gap-1.5 sm:gap-2 shrink-0 whitespace-nowrap cursor-pointer shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            <PackagePlus className="w-4 h-4 text-zinc-500" />
            <span className="sm:hidden">New Item</span>
            <span className="hidden sm:inline">New Store Item</span>
          </button>
        </div>
      </div>

      {/* Full-Width Spreadsheet Register Card */}
      <section
        ref={formCardRef}
        className="bg-white border border-slate-200/80 rounded-[20px] overflow-hidden scroll-mt-20 shadow-[0_1px_3px_rgba(15,23,42,0.03),0_12px_30px_-22px_rgba(15,23,42,0.09)]"
      >
        {/* Segmented Mode Bar */}
        <div className="px-4 sm:px-6 py-3 bg-[#F8FAFB] border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div
            className="flex sm:inline-flex items-center gap-1 p-1 bg-[#EEF2F5] rounded-xl w-full sm:w-auto"
            role="tablist"
            aria-label="Register mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'issue'}
              onClick={() => {
                setMode('issue');
                setFormError(null);
                setErrorRowId(null);
              }}
              className={`flex-1 sm:flex-initial justify-center inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                mode === 'issue'
                  ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              Issue to Staff
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'receive'}
              onClick={() => {
                setMode('receive');
                setFormError(null);
                setErrorRowId(null);
              }}
              className={`flex-1 sm:flex-initial justify-center inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                mode === 'receive'
                  ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4" />
              Receive Goods
            </button>
          </div>
          <span className="text-xs text-zinc-500">
            {mode === 'issue'
              ? 'Select staff, purpose & items'
              : 'Stock in from delivery or purchase'}
          </span>
        </div>

        <div className="p-4 sm:p-6">
          {formError && (
            <div
              role="alert"
              className="banner-enter mb-4 px-3.5 py-3 border border-rose-200/80 bg-rose-50/90 rounded-xl flex items-start gap-2.5 text-xs font-medium text-rose-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
              <span className="flex-1">{formError}</span>
              <button
                type="button"
                aria-label="Dismiss error"
                onClick={() => {
                  setFormError(null);
                  setErrorRowId(null);
                }}
                className="w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center rounded-md text-rose-600 hover:text-rose-900 hover:bg-rose-100 shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {lastSavedSlip && (
            <div
              role="status"
              aria-live="polite"
              className="banner-enter mb-4 px-4 py-3 border border-zinc-200 bg-zinc-50 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs font-medium text-zinc-900"
            >
              <div className="flex items-start sm:items-center gap-2 min-w-0">
                <Check className="w-4 h-4 shrink-0 text-zinc-700 mt-0.5 sm:mt-0" />
                <span className="leading-snug break-words">{lastSavedSlip.message}</span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {lastSavedSlip.txnIds.length > 0 && (
                  <button
                    type="button"
                    disabled={undoingSlip}
                    onClick={() => void handleUndoLastSlip()}
                    className="inline-flex items-center gap-1 text-zinc-600 hover:text-rose-700 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {undoingSlip ? 'Undoing...' : 'Undo'}
                  </button>
                )}
                {lastSavedSlip.mode === 'issue' && staffName && (
                  <button
                    type="button"
                    onClick={() => {
                      setStaffId('');
                      setStaffName('');
                      lastAutoDeptRef.current = '';
                      setDepartment('');
                      setLastSavedSlip(null);
                      focusCellById('store-issue-staff');
                    }}
                    className="text-zinc-600 hover:text-zinc-950 cursor-pointer"
                  >
                    Next staff
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenSlip(lastSavedSlip.slipId)}
                  className="inline-flex items-center gap-1 font-semibold text-zinc-900 hover:text-zinc-950 underline underline-offset-2 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Slip
                </button>
              </div>
            </div>
          )}

          {mode === 'issue' ? (
            <form
              onSubmit={handleSubmitIssue}
              onKeyDown={handleFormShortcutKeyDown}
              className="space-y-5"
            >
              {/* Clean 3-Field Recipient & Purpose Header */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <div>
                    <label
                      htmlFor="store-issue-staff"
                      className="block text-xs font-medium text-zinc-600 mb-1.5"
                    >
                      Staff Member <span className="text-rose-500">*</span>
                    </label>
                    <StoreSmartSelect
                      id="store-issue-staff"
                      value={staffName}
                      onChange={(val) => {
                        setStaffName(val);
                        const matched = staffByName.get(val.trim().toLowerCase());
                        setStaffId(matched?.staff_id || '');
                        const inferredDept =
                          matched?.department ||
                          staffLastDepartment.get(val.trim().toLowerCase()) ||
                          '';
                        const resolved = resolveStaffDepartmentAutofill({
                          currentDepartment: department,
                          lastAutoDepartment: lastAutoDeptRef.current,
                          nextInferredDepartment: inferredDept,
                        });
                        lastAutoDeptRef.current = resolved.lastAutoDepartment;
                        if (resolved.department !== department) {
                          setDepartment(resolved.department);
                        }
                      }}
                      options={staffOptions}
                      allowCustom
                      clearable
                      customLabelPrefix="Use staff"
                      placeholder="Select or type staff name..."
                      emptyMessage="Type a staff name to add"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="store-issue-dept"
                      className="block text-xs font-medium text-zinc-600 mb-1.5"
                    >
                      Department / Section <span className="text-rose-500">*</span>
                    </label>
                    <StoreSmartSelect
                      id="store-issue-dept"
                      value={department}
                      onChange={(val) => {
                        lastAutoDeptRef.current = '';
                        setDepartment(val);
                      }}
                      options={departmentOptions}
                      allowCustom
                      clearable
                      customLabelPrefix="Use dept"
                      placeholder="Select or type department..."
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-1">
                    <label
                      htmlFor="store-issue-note"
                      className="block text-xs font-medium text-zinc-600 mb-1.5"
                    >
                      Purpose / Note
                    </label>
                    <input
                      id="store-issue-note"
                      type="text"
                      value={issueNote}
                      onChange={(e) => setIssueNote(e.target.value)}
                      placeholder="Why items are taken (e.g. Exam duty)"
                      className="w-full h-10 px-3.5 text-sm text-zinc-950 bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setShowIssueExtra((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    {showIssueExtra ? 'Hide date & time' : 'Time: Now · Edit date & time'}
                  </button>

                  {showIssueExtra && (
                    <div className="max-w-xs mt-3 pt-3 border-t border-zinc-100">
                      <label
                        htmlFor="store-issue-dt"
                        className="block text-xs font-medium text-zinc-600 mb-1.5"
                      >
                        Date &amp; Time
                      </label>
                      <DateTimePicker
                        id="store-issue-dt"
                        mode="datetime"
                        ariaLabel="Issue Date & Time"
                        value={issueDatetime}
                        onChange={setIssueDatetime}
                        required
                      />
                    </div>
                  )}
                </div>
              </div>

              {activeItems.length === 0 ? (
                <div className="py-12 px-4 text-center rounded-xl bg-zinc-50/60 border border-dashed border-zinc-200">
                  <p className="text-sm font-semibold text-zinc-900">Your store catalog is empty</p>
                  <p className="text-xs text-zinc-500 mt-1 max-w-sm mx-auto">
                    Add items in Receive Goods first — every new item is saved straight to inventory.
                  </p>
                  <button
                    type="button"
                    onClick={() => setMode('receive')}
                    className="mt-4 h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl cursor-pointer"
                  >
                    Go to Receive Goods
                  </button>
                </div>
              ) : (
                /* Excel-like 10-Row Issue Spreadsheet (Item + Qty only, zero prices!) */
                <div className="border border-zinc-200 rounded-xl overflow-hidden bg-white">
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-sm">
                      <thead>
                        <tr className="bg-zinc-50 border-b border-zinc-200 text-xs font-semibold text-zinc-600">
                          <th className="sticky left-0 z-10 bg-zinc-50 w-9 sm:w-10 py-2.5 text-center border-r border-zinc-200 tabular-nums">
                            #
                          </th>
                          <th className="py-2.5 px-3 text-left border-r border-zinc-200">
                            Item
                          </th>
                          <th className="w-24 sm:w-40 py-2.5 px-2 sm:px-3 text-center border-r border-zinc-200 whitespace-nowrap">
                            Qty
                          </th>
                          <th className="w-9 sm:w-10 py-2.5" aria-label="Clear row" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200">
                        {issueRows.map((row, index) => {
                          const selected = row.item_id ? itemsById.get(row.item_id) : undefined;
                          const qtyNum = Number(row.qty);
                          const hasQty = row.qty.trim() !== '' && Number.isFinite(qtyNum) && qtyNum > 0;
                          const isOver = Boolean(selected) && hasQty && qtyNum > (selected ? selected.current_stock : 0);
                          const isError = errorRowId === row.id || isOver;
                          const isFlash = flashRowId === row.id;
                          const hasContent = !isIssueRowEmpty(row);

                          return (
                            <tr
                              key={row.id}
                              className={`transition-colors duration-300 ${
                                isFlash
                                  ? 'bg-zinc-50'
                                  : isError
                                    ? 'bg-rose-50/50'
                                    : 'hover:bg-zinc-50/50'
                              }`}
                            >
                              <td
                                className={`sticky left-0 z-10 border-r border-zinc-200 text-center text-xs tabular-nums select-none transition-colors duration-300 ${
                                  isFlash
                                    ? 'bg-zinc-100 text-zinc-900 font-semibold'
                                    : isError
                                      ? 'bg-rose-50 text-rose-700 font-semibold'
                                      : 'bg-zinc-50/80 text-zinc-500'
                                }`}
                              >
                                {index + 1}
                              </td>
                              <td className="p-0 border-r border-zinc-200">
                                <StoreSmartSelect
                                  id={`issue-item-${index}`}
                                  variant="cell"
                                  ariaLabel={`Issue row ${index + 1} item`}
                                  value={row.item_id}
                                  onChange={(val) => handleSelectIssueItem(index, val)}
                                  onArrowVertical={(dir) => {
                                    const next = index + dir;
                                    if (next >= 0 && next < issueRows.length) {
                                      focusCellById(`issue-item-${next}`);
                                    }
                                  }}
                                  options={issueItemOptions}
                                  placeholder="Search item..."
                                  footerAction={{
                                    label: 'Create new store item',
                                    onClick: () =>
                                      openQuickAdd({ mode: 'issue', rowId: row.id }),
                                  }}
                                />
                              </td>
                              <td className="p-0 w-24 sm:w-40 border-r border-zinc-200">
                                <div className="relative flex items-center">
                                  <input
                                    id={`issue-qty-${index}`}
                                    type="number"
                                    min="0.001"
                                    step="any"
                                    aria-label={`Issue row ${index + 1} quantity`}
                                    title={
                                      isOver && selected
                                        ? `Only ${formatStoreNumber(selected.current_stock)} ${selected.unit} available`
                                        : undefined
                                    }
                                    value={row.qty}
                                    onChange={(e) => {
                                      setErrorRowId((prev) => (prev === row.id ? null : prev));
                                      setIssueRows((prev) =>
                                        prev.map((r) =>
                                          r.id === row.id ? { ...r, qty: e.target.value } : r
                                        )
                                      );
                                    }}
                                    onKeyDown={(e) => handleIssueCellKeyDown(e, index)}
                                    placeholder=""
                                    className={`w-full h-10 ${selected ? 'pl-8 pr-9 sm:pl-11 sm:pr-11' : 'px-2 sm:px-3'} text-center text-sm tabular-nums bg-transparent focus:bg-white border-0 focus:outline-none focus:ring-2 focus:ring-inset transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                      isOver
                                        ? 'text-rose-700 font-semibold focus:ring-rose-500'
                                        : 'text-zinc-950 font-medium focus:ring-[#2E8B63]/65'
                                    }`}
                                  />
                                  {selected && (
                                    <span className="pointer-events-none absolute right-1.5 sm:right-2.5 text-[11px] sm:text-xs text-zinc-500 select-none max-w-[30px] sm:max-w-[40px] truncate">
                                      {selected.unit}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="p-0 w-9 sm:w-10 text-center">
                                {hasContent && (
                                  <button
                                    type="button"
                                    tabIndex={-1}
                                    aria-label={`Clear row ${index + 1}`}
                                    onClick={() => {
                                      setErrorRowId((prev) => (prev === row.id ? null : prev));
                                      setIssueRows((prev) =>
                                        prev.map((r) =>
                                          r.id === row.id ? makeBlankIssueRow() : r
                                        )
                                      );
                                    }}
                                    className="w-9 h-9 sm:w-8 sm:h-8 inline-flex items-center justify-center text-zinc-500 hover:text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Table Footer Strip */}
                  <div className="px-3.5 py-2.5 bg-zinc-50/90 border-t border-zinc-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setIssueRows((prev) => [
                          ...prev,
                          ...Array.from({ length: ADD_ROWS_BATCH }, () => makeBlankIssueRow()),
                        ])
                      }
                      className="inline-flex items-center gap-1 font-semibold text-zinc-800 hover:text-zinc-950 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add {ADD_ROWS_BATCH} more rows
                    </button>
                    <div className="text-zinc-600 tabular-nums">
                      {issueSummary.filledRows > 0 ? (
                        <>
                          <strong className="text-zinc-950">{issueSummary.filledRows}</strong> item
                          {issueSummary.filledRows === 1 ? '' : 's'} ·{' '}
                          <strong className="text-zinc-950">
                            {formatStoreNumber(issueSummary.totalQty)}
                          </strong>{' '}
                          total qty
                        </>
                      ) : (
                        <span className="text-zinc-500">
                          {issueRows.length} rows ready — blank rows are ignored
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Full-Bleed Save Footer */}
              <div className="-mx-4 -mb-4 sm:-mx-6 sm:-mb-6 px-4 sm:px-6 py-4 bg-zinc-50/80 border-t border-zinc-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-xs text-zinc-500">
                  Enter jumps to next row · Ctrl+Enter saves · Blank rows are ignored.
                </span>
                <div className="flex items-center gap-3 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setStaffId('');
                      setStaffName('');
                      lastAutoDeptRef.current = '';
                      setDepartment('');
                      setIssueNote('');
                      setShowIssueExtra(false);
                      setFormError(null);
                      setErrorRowId(null);
                      setIssueRows(padIssueRows([]));
                    }}
                    className="h-11 sm:h-10 px-4 text-xs sm:text-sm font-medium text-zinc-600 hover:text-zinc-950 cursor-pointer"
                  >
                    Clear
                  </button>
                  <button
                    type="submit"
                    disabled={saving || activeItems.length === 0}
                    className="flex-1 sm:flex-initial justify-center inline-flex items-center gap-2 h-11 sm:h-10 px-5 text-sm font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <ArrowUpRight className="w-4 h-4" />
                    {saving ? 'Saving...' : 'Save Issue Slip'}
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <form
              onSubmit={handleSubmitReceive}
              onKeyDown={handleFormShortcutKeyDown}
              className="space-y-5"
            >
              {activeItems.length === 0 && (
                <div className="px-4 py-3 rounded-xl bg-zinc-100/80 border border-zinc-200 text-xs text-zinc-800">
                  <strong>First-time setup:</strong> Type any new item name right into Row 1 — it will be added to stock automatically when you save.
                </div>
              )}

              {/* Clean 3-Field Delivery Header */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 items-end">
                  <div>
                    <label
                      htmlFor="store-rcv-vendor"
                      className="block text-xs font-medium text-zinc-600 mb-1.5"
                    >
                      Supplier / Vendor
                    </label>
                    <StoreSmartSelect
                      id="store-rcv-vendor"
                      value={vendorName}
                      onChange={setVendorName}
                      options={vendorOptions}
                      allowCustom
                      clearable
                      customLabelPrefix="Use vendor"
                      placeholder="Select or type vendor name"
                      emptyMessage="Type supplier name to add"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="store-rcv-bill"
                      className="block text-xs font-medium text-zinc-600 mb-1.5"
                    >
                      Challan / Receipt No.
                    </label>
                    <input
                      id="store-rcv-bill"
                      type="text"
                      value={billNumber}
                      onChange={(e) => setBillNumber(e.target.value)}
                      placeholder="e.g. CH-2026-042"
                      className="w-full h-10 px-3.5 text-sm text-zinc-950 bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-1">
                    <label
                      htmlFor="store-rcv-note"
                      className="block text-xs font-medium text-zinc-600 mb-1.5"
                    >
                      Note / Remarks
                    </label>
                    <input
                      id="store-rcv-note"
                      type="text"
                      value={receiveNote}
                      onChange={(e) => setReceiveNote(e.target.value)}
                      placeholder="e.g. Monthly stationery supply"
                      className="w-full h-10 px-3.5 text-sm text-zinc-950 bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 transition-colors"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => setShowReceiveMeta((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    {showReceiveMeta ? 'Hide date & time' : 'Received: Now · Edit date & time'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowReceiptExtra((prev) => !prev)}
                    className="text-xs font-medium text-zinc-700 hover:text-zinc-950 cursor-pointer"
                  >
                    {showReceiptExtra
                      ? '− Hide category & photo'
                      : '+ Category & receipt photo'}
                  </button>
                </div>

                {showReceiveMeta && (
                  <div className="max-w-xs pt-3 border-t border-zinc-100">
                    <label
                      htmlFor="store-rcv-dt"
                      className="block text-xs font-medium text-zinc-600 mb-1.5"
                    >
                      Received Date &amp; Time
                    </label>
                    <DateTimePicker
                      id="store-rcv-dt"
                      mode="datetime"
                      ariaLabel="Received Date & Time"
                      value={receiveDatetime}
                      onChange={setReceiveDatetime}
                      required
                    />
                  </div>
                )}

                {showReceiptExtra && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-3 border-t border-zinc-100 max-w-xl">
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                        Category
                      </label>
                      <StoreSmartSelect
                        ariaLabel="Category"
                        value={billCategory}
                        onChange={setBillCategory}
                        options={categoryOptions}
                        allowCustom
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                        Receipt Photo
                      </label>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleReceiptFileChange}
                        className="hidden"
                      />
                      {receiptImage ? (
                        <div className="h-10 px-2 border border-zinc-200/90 rounded-xl flex items-center justify-between gap-2 bg-zinc-50/70">
                          <div className="flex items-center gap-2 min-w-0">
                            <img
                              src={receiptImage}
                              alt="Receipt preview"
                              className="w-7 h-7 rounded-md object-cover border border-zinc-200 shrink-0"
                            />
                            <span className="text-xs font-medium text-zinc-700 truncate">
                              Attached
                            </span>
                          </div>
                          <button
                            type="button"
                            aria-label="Remove receipt photo"
                            onClick={() => setReceiptImage('')}
                            className="w-7 h-7 flex items-center justify-center rounded-md text-zinc-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="w-full h-10 px-3 border border-dashed border-zinc-300 rounded-xl text-xs font-medium text-zinc-600 hover:bg-zinc-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <ImagePlus className="w-3.5 h-3.5" />
                          Attach photo
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Excel-like 10-Row Receive Spreadsheet */}
              <div className="sm:hidden flex items-center justify-end text-xs text-zinc-500 -mb-1.5">
                <span>Swipe table right for Current &amp; Qty &rarr;</span>
              </div>
              <div className="border border-zinc-200 rounded-xl overflow-hidden bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] border-collapse text-sm">
                    <thead>
                      <tr className="bg-zinc-50 border-b border-zinc-200 text-xs font-semibold text-zinc-600">
                        <th className="sticky left-0 z-10 bg-zinc-50 w-10 py-2.5 text-center border-r border-zinc-200 tabular-nums">
                          #
                        </th>
                        <th className="min-w-[220px] py-2.5 px-3 text-left border-r border-zinc-200">
                          Item
                        </th>
                        <th className="w-32 py-2.5 px-3 text-right border-r border-zinc-200 whitespace-nowrap">
                          Current
                        </th>
                        <th className="w-28 sm:w-36 py-2.5 px-3 text-center border-r border-zinc-200 whitespace-nowrap">
                          Qty
                        </th>
                        <th className="w-10 py-2.5" aria-label="Clear row" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200">
                      {receiveRows.map((row, index) => {
                        const selected = row.item_id ? itemsById.get(row.item_id) : undefined;
                        const isInlineNew = !selected && Boolean(row.new_item_name?.trim());
                        const q = Number(row.qty);
                        const hasQty = row.qty.trim() !== '' && Number.isFinite(q) && q > 0;
                        const newBalance =
                          selected && hasQty
                            ? roundStoreQty(selected.current_stock + q)
                            : isInlineNew && hasQty
                              ? roundStoreQty(q)
                              : null;
                        const isError = errorRowId === row.id;
                        const isFlash = flashRowId === row.id;
                        const hasContent = !isReceiveRowEmpty(row);

                        return (
                          <tr
                            key={row.id}
                            className={`transition-colors duration-300 ${
                              isFlash
                                ? 'bg-zinc-50'
                                : isError
                                  ? 'bg-rose-50/50'
                                  : 'hover:bg-zinc-50/50'
                            }`}
                          >
                            <td
                              className={`sticky left-0 z-10 border-r border-zinc-200 text-center text-xs tabular-nums select-none transition-colors duration-300 ${
                                isFlash
                                  ? 'bg-zinc-100 text-zinc-900 font-semibold'
                                  : isError
                                    ? 'bg-rose-50 text-rose-700 font-semibold'
                                    : 'bg-zinc-50/80 text-zinc-500'
                              }`}
                            >
                              {index + 1}
                            </td>
                            <td className="p-0 border-r border-zinc-200">
                              <StoreSmartSelect
                                id={`rcv-item-${index}`}
                                variant="cell"
                                ariaLabel={`Receive row ${index + 1} item`}
                                value={row.item_id || row.new_item_name || ''}
                                onChange={(val) => handleSelectReceiveItem(index, val)}
                                onArrowVertical={(dir) => {
                                  const next = index + dir;
                                  if (next >= 0 && next < receiveRows.length) {
                                    focusCellById(`rcv-item-${next}`);
                                  }
                                }}
                                options={receiveItemOptions}
                                allowCustom
                                customMode="commit"
                                customLabelPrefix="Add new item"
                                placeholder="Search or type new item..."
                                emptyMessage="Type a name and press Enter to add it"
                              />
                            </td>
                            <td className="px-3 h-10 border-r border-zinc-200 text-right text-xs tabular-nums whitespace-nowrap">
                              {selected ? (
                                <span className="text-zinc-600">
                                  {formatStoreNumber(selected.current_stock)}
                                  {newBalance !== null ? (
                                    <span className="text-zinc-950 font-semibold">
                                      {' '}
                                      → {formatStoreNumber(newBalance)}
                                    </span>
                                  ) : (
                                    <span className="text-zinc-500"> {selected.unit}</span>
                                  )}
                                </span>
                              ) : isInlineNew ? (
                                <span className="text-zinc-900 font-medium">
                                  New
                                  {newBalance !== null && (
                                    <span className="font-semibold">
                                      {' '}
                                      · 0 → {formatStoreNumber(newBalance)}
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span className="text-zinc-300">—</span>
                              )}
                            </td>
                            <td className="p-0 w-28 sm:w-36 border-r border-zinc-200">
                              <div className="relative flex items-center">
                                <input
                                  id={`rcv-qty-${index}`}
                                  type="number"
                                  min="0.001"
                                  step="any"
                                  aria-label={`Receive row ${index + 1} quantity`}
                                  value={row.qty}
                                  onChange={(e) => {
                                    setErrorRowId((prev) => (prev === row.id ? null : prev));
                                    setReceiveRows((prev) =>
                                      prev.map((r) =>
                                        r.id === row.id ? { ...r, qty: e.target.value } : r
                                      )
                                    );
                                  }}
                                  onKeyDown={(e) => handleReceiveCellKeyDown(e, index)}
                                  placeholder=""
                                  className={`w-full h-10 ${selected ? 'pl-10 pr-10' : 'px-3'} text-center text-sm font-medium text-zinc-950 tabular-nums bg-transparent focus:bg-white border-0 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#2E8B63]/65 transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`}
                                />
                                {selected && (
                                  <span className="pointer-events-none absolute right-2 text-xs text-zinc-500 select-none max-w-[36px] truncate">
                                    {selected.unit}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="p-0 w-10 text-center">
                              {hasContent && (
                                <button
                                  type="button"
                                  tabIndex={-1}
                                  aria-label={`Clear row ${index + 1}`}
                                  onClick={() => {
                                    setErrorRowId((prev) => (prev === row.id ? null : prev));
                                    setReceiveRows((prev) =>
                                      prev.map((r) =>
                                        r.id === row.id ? makeBlankReceiveRow() : r
                                      )
                                    );
                                  }}
                                  className="w-9 h-9 sm:w-8 sm:h-8 inline-flex items-center justify-center text-zinc-500 hover:text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Table Footer Strip */}
                <div className="px-3.5 py-2.5 bg-zinc-50/90 border-t border-zinc-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setReceiveRows((prev) => [
                        ...prev,
                        ...Array.from({ length: ADD_ROWS_BATCH }, () => makeBlankReceiveRow()),
                      ])
                    }
                    className="inline-flex items-center gap-1 font-semibold text-zinc-800 hover:text-zinc-950 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add {ADD_ROWS_BATCH} more rows
                  </button>
                  <div className="text-zinc-600 tabular-nums">
                    {receiveSummary.filledRows > 0 ? (
                      <>
                        <strong className="text-zinc-950">{receiveSummary.filledRows}</strong> item
                        {receiveSummary.filledRows === 1 ? '' : 's'} ·{' '}
                        <strong className="text-zinc-950">
                          {formatStoreNumber(receiveSummary.totalQty)}
                        </strong>{' '}
                        total qty
                      </>
                    ) : (
                      <span className="text-zinc-500">
                        {receiveRows.length} rows ready — blank rows are ignored
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Full-Bleed Save Footer */}
              <div className="-mx-4 -mb-4 sm:-mx-6 sm:-mb-6 px-4 sm:px-6 py-4 bg-zinc-50/80 border-t border-zinc-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-xs text-zinc-500">
                  Linked delivery receipt saved automatically when receipt info is added.
                </span>
                <div className="flex items-center gap-3 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setVendorName('');
                      setBillNumber('');
                      setReceiveNote('');
                      setReceiptImage('');
                      setShowReceiveMeta(false);
                      setShowReceiptExtra(false);
                      setFormError(null);
                      setErrorRowId(null);
                      setReceiveRows(padReceiveRows([]));
                    }}
                    className="h-11 sm:h-10 px-4 text-xs sm:text-sm font-medium text-zinc-600 hover:text-zinc-950 cursor-pointer"
                  >
                    Clear
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex-1 sm:flex-initial justify-center inline-flex items-center gap-2 h-11 sm:h-10 px-5 text-sm font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <ArrowDownLeft className="w-4 h-4" />
                    {saving ? 'Saving...' : 'Save Stock Receipt'}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </section>

      {/* Quiet 3-Column Below-Sheet Summary Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        {/* Today Summary */}
        <section className="bg-white border border-zinc-200/90 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 bg-zinc-50/60 border-b border-zinc-200/80">
            <h2 className="text-sm font-semibold text-zinc-950">Today</h2>
          </div>
          <div className="grid grid-cols-3 divide-x divide-zinc-100">
            <div className="p-4">
              <div className="text-xs font-medium text-zinc-500">Issued</div>
              <div className="text-2xl font-semibold text-zinc-950 tabular-nums mt-1 leading-none">
                {stats.issuedTodayLines}
              </div>
              <div className="text-xs text-zinc-500 mt-1.5 tabular-nums">
                {stats.issuedTodaySlips} slip{stats.issuedTodaySlips === 1 ? '' : 's'}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs font-medium text-zinc-500">Received</div>
              <div className="text-2xl font-semibold text-zinc-950 tabular-nums mt-1 leading-none">
                {stats.receivedTodayLines}
              </div>
              <div className="text-xs text-zinc-500 mt-1.5 tabular-nums">
                {stats.receivedTodaySlips} receipt{stats.receivedTodaySlips === 1 ? '' : 's'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onJumpToInventory(true)}
              className="p-4 text-left hover:bg-zinc-50/80 transition-colors cursor-pointer"
            >
              <div className="text-xs font-medium text-zinc-500">Low stock</div>
              <div
                className="text-2xl font-semibold tabular-nums mt-1 leading-none text-zinc-950"
              >
                {stats.lowStockCount}
              </div>
              <div
                className={`text-xs mt-1.5 tabular-nums font-medium ${
                  stats.outOfStockCount > 0
                    ? 'text-rose-600'
                    : stats.lowStockCount > 0
                      ? 'text-zinc-700'
                      : 'text-zinc-500 font-normal'
                }`}
              >
                {stats.outOfStockCount > 0
                  ? `${stats.outOfStockCount} out`
                  : stats.lowStockCount > 0
                    ? 'reorder'
                    : 'all good'}
              </div>
            </button>
          </div>
        </section>

        {/* Needs Restock */}
        <section className="bg-white border border-zinc-200/90 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 bg-white border-b border-zinc-100 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-zinc-950">Needs Restock</h2>
            <div className="flex items-center gap-3 text-xs">
              {allLowStockItems.length > 1 && (
                <button
                  type="button"
                  onClick={loadAllLowStockForRestock}
                  className="font-semibold text-zinc-800 hover:text-zinc-950 cursor-pointer"
                >
                  Restock all
                </button>
              )}
              {stats.lowStockCount > 0 && (
                <button
                  type="button"
                  onClick={() => onJumpToInventory(true)}
                  className="font-medium text-zinc-600 hover:text-zinc-950 cursor-pointer"
                >
                  All ({stats.lowStockCount})
                </button>
              )}
            </div>
          </div>
          {lowStockItems.length === 0 ? (
            <div className="px-4 py-7 text-center text-xs text-zinc-500">
              All items are stocked above alert level.
            </div>
          ) : (
            <div className="divide-y divide-zinc-100">
              {lowStockItems.map((item) => (
                <div
                  key={item.item_id}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-zinc-900 truncate">{item.name}</div>
                    <div
                      className={`text-xs font-medium tabular-nums mt-0.5 ${
                        item.current_stock <= 0 ? 'text-rose-600' : 'text-zinc-700'
                      }`}
                    >
                      {item.current_stock <= 0
                        ? 'Out of stock'
                        : `${formatStoreNumber(item.current_stock)} ${item.unit} left`}
                      <span className="text-zinc-500 font-normal">
                        {' '}
                        · min {formatStoreNumber(item.min_stock_alert)}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => jumpToRestockItem(item)}
                    className="text-xs font-semibold text-zinc-800 hover:text-zinc-950 hover:underline underline-offset-2 cursor-pointer shrink-0"
                  >
                    Restock
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Slips */}
        <section className="bg-white border border-zinc-200/90 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 bg-zinc-50/60 border-b border-zinc-200/80 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-950">Recent Slips</h2>
            <button
              type="button"
              onClick={onJumpToHistory}
              className="text-xs font-medium text-zinc-700 hover:text-zinc-950 cursor-pointer"
            >
              View all
            </button>
          </div>
          {recentSlips.length === 0 ? (
            <div className="px-4 py-7 text-center text-xs text-zinc-500">
              Completed slips and receipts will appear here.
            </div>
          ) : (
            <div className="divide-y divide-zinc-100">
              {recentSlips.map((slip) => (
                <div
                  key={slip.slip_id}
                  className="px-4 py-3 hover:bg-zinc-50/60 transition-colors flex items-start justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => onOpenSlip(slip.slip_id)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="text-sm font-medium text-zinc-900 truncate">{slip.party}</div>
                    <div className="text-xs text-zinc-500 truncate mt-0.5">{slip.itemSummary}</div>
                    <div className="text-xs text-zinc-500 tabular-nums mt-0.5">
                      {formatStoreDateTime(slip.datetime)}
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0 pt-0.5">
                    {(slip.type === 'issue_staff' || slip.type === 'receive_goods') && (
                      <button
                        type="button"
                        onClick={() => repeatRecentSlip(slip)}
                        title="Repeat into sheet"
                        aria-label={`Repeat slip for ${slip.party}`}
                        className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenSlip(slip.slip_id)}
                      title="Print slip"
                      aria-label={`Print slip for ${slip.party}`}
                      className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Quick Add New Store Item Modal */}
      {showQuickAddItem && (
        <ModalDialog
          open
          onClose={() => {
            setShowQuickAddItem(false);
            setQuickAddTarget(null);
            setQuickItemError(null);
          }}
          title="New Store Item"
          subtitle={
            quickAddTarget?.rowId
              ? 'It will be saved to inventory and placed right into that row.'
              : 'Add an item to the School Store inventory catalog.'
          }
          maxWidthClass="max-w-md"
        >
          <form onSubmit={handleQuickAddItem} noValidate className="space-y-3.5">
            {quickItemError && (
              <div
                role="alert"
                className="banner-enter px-3 py-2.5 bg-rose-50/90 border border-rose-200/80 rounded-xl flex items-start gap-2 text-xs text-rose-900"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{quickItemError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Item Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={quickItemName}
                  onChange={(e) => {
                    setQuickItemName(e.target.value);
                    if (quickItemError) setQuickItemError(null);
                  }}
                  placeholder="e.g. Whiteboard Marker (Blue)"
                  className="w-full h-10 px-3.5 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Code / SKU</label>
                <input
                  type="text"
                  value={quickItemSku}
                  onChange={(e) => {
                    setQuickItemSku(e.target.value);
                    if (quickItemError) setQuickItemError(null);
                  }}
                  placeholder="Optional"
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Category</label>
                <StoreSmartSelect
                  ariaLabel="Category"
                  value={quickItemCategory}
                  onChange={setQuickItemCategory}
                  options={categoryOptions}
                  allowCustom
                  customLabelPrefix="Add category"
                  placeholder="Category"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Unit</label>
                <StoreSmartSelect
                  ariaLabel="Unit"
                  value={quickItemUnit}
                  onChange={setQuickItemUnit}
                  options={unitOptions}
                  allowCustom
                  customLabelPrefix="Add unit"
                  placeholder="pcs, box, ream..."
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Opening Stock
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={quickItemOpening}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    setQuickItemOpening(e.target.value);
                    if (quickItemError) setQuickItemError(null);
                  }}
                  placeholder="0"
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Min Alert</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={quickItemMinAlert}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    setQuickItemMinAlert(e.target.value);
                    if (quickItemError) setQuickItemError(null);
                  }}
                  placeholder="0"
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Location / Rack (Optional)
              </label>
              <StoreSmartSelect
                ariaLabel="Location / Rack (Optional)"
                value={quickItemLocation}
                onChange={setQuickItemLocation}
                options={locationOptions}
                allowCustom
                clearable
                customLabelPrefix="Add location"
                placeholder="e.g. Rack A, Cupboard 2"
              />
            </div>
            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowQuickAddItem(false);
                  setQuickAddTarget(null);
                  setQuickItemError(null);
                }}
                className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Adding...' : quickAddTarget?.rowId ? 'Add to Row' : 'Add Item'}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}
    </div>
  );
};

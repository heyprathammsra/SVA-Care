import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ArrowDownLeft,
  Plus,
  Minus,
  Trash2,
  Printer,
  ImagePlus,
  X,
  Check,
  AlertCircle,
  PackagePlus,
} from 'lucide-react';
import {
  STORE_BILL_STATUS_OPTIONS,
  computeStoreDashboardStats,
  formatStoreCurrency,
  formatStoreDateTime,
  formatStoreNumber,
  getStoreNowDatetimeLocal,
  isStoreItemLowStock,
  roundStoreMoney,
  roundStoreQty,
  type StoreBillPaymentStatus,
  type StoreDatabase,
  type StoreItemRecord,
  type StoreTransactionRecord,
} from '../utils/storeLogic';
import { StoreSmartSelect, type StoreSelectOption } from './StoreSmartSelect';
import { ModalDialog } from './ModalDialog';

export type QuickRegisterMode = 'issue' | 'receive';

interface IssueLineDraft {
  id: string;
  item_id: string;
  qty: string;
  note: string;
}

interface ReceiveLineDraft {
  id: string;
  mode: 'existing' | 'new';
  item_id: string;
  new_name: string;
  new_category: string;
  new_unit: string;
  new_location: string;
  new_min_alert: string;
  qty: string;
  unit_cost: string;
  note: string;
}

interface RecentSlipSummary {
  slip_id: string;
  type: StoreTransactionRecord['type'];
  party: string;
  itemSummary: string;
  itemCount: number;
  datetime: string;
  is_reversal?: boolean;
}

interface StoreQuickRegisterTabProps {
  db: StoreDatabase;
  prefill?: { mode: QuickRegisterMode; itemId?: string; nonce: number } | null;
  onMutate: (
    action: string,
    payload: Record<string, unknown>
  ) => Promise<{
    ok: boolean;
    message: string;
    item?: StoreItemRecord;
    transactions?: StoreTransactionRecord[];
    slipId?: string;
  }>;
  onJumpToInventory: (filterLowStock?: boolean) => void;
  onJumpToHistory: () => void;
  onOpenSlip: (slipId: string) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}

function makeDraftId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function makeReceiveLine(
  db: StoreDatabase,
  mode: 'existing' | 'new' = 'existing',
  itemId = '',
  unitCost = ''
): ReceiveLineDraft {
  return {
    id: makeDraftId(),
    mode,
    item_id: itemId,
    new_name: '',
    new_category: db.settings.categories[0] || 'General Supplies',
    new_unit: db.settings.units[0] || 'pcs',
    new_location: '',
    new_min_alert: '5',
    qty: '',
    unit_cost: unitCost,
    note: '',
  };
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

  // Smart first-run default: if store catalog is empty, open directly in Receive mode with Row 1 ready for a new item
  const [mode, setMode] = useState<QuickRegisterMode>(() =>
    activeItems.length === 0 ? 'receive' : 'issue'
  );
  const autoSwitchedRef = useRef(false);
  const formCardRef = useRef<HTMLElement>(null);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lastSavedSlip, setLastSavedSlip] = useState<{
    slipId: string;
    message: string;
    mode: QuickRegisterMode;
    partyName?: string;
  } | null>(null);

  // Issue to Staff fields
  const [issueDatetime, setIssueDatetime] = useState<string>(() => getStoreNowDatetimeLocal());
  const [staffName, setStaffName] = useState('');
  const [department, setDepartment] = useState('');
  const [issueNote, setIssueNote] = useState('');
  const [issueLines, setIssueLines] = useState<IssueLineDraft[]>([
    { id: makeDraftId(), item_id: '', qty: '1', note: '' },
  ]);
  const [openNoteRows, setOpenNoteRows] = useState<Record<string, boolean>>({});

  // Receive Goods fields
  const [receiveDatetime, setReceiveDatetime] = useState<string>(() => getStoreNowDatetimeLocal());
  const [vendorName, setVendorName] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [billCategory, setBillCategory] = useState<string>(db.settings.categories[0] || 'General Supplies');
  const [paymentStatus, setPaymentStatus] = useState<StoreBillPaymentStatus>('Recorded');
  const [receiveNote, setReceiveNote] = useState('');
  const [receiptImage, setReceiptImage] = useState<string>('');
  const [showReceiptExtra, setShowReceiptExtra] = useState(false);
  const [receiveLines, setReceiveLines] = useState<ReceiveLineDraft[]>(() => [
    makeReceiveLine(db, activeItems.length === 0 ? 'new' : 'existing'),
  ]);

  // Quick-add brand-new item modal (+ remembers which row triggered it to auto-select!)
  const [showQuickAddItem, setShowQuickAddItem] = useState(false);
  const [quickAddTarget, setQuickAddTarget] = useState<{
    mode: QuickRegisterMode;
    rowId?: string;
  } | null>(null);
  const [quickItemName, setQuickItemName] = useState('');
  const [quickItemCategory, setQuickItemCategory] = useState(db.settings.categories[0] || 'General Supplies');
  const [quickItemUnit, setQuickItemUnit] = useState(db.settings.units[0] || 'pcs');
  const [quickItemOpening, setQuickItemOpening] = useState('0');
  const [quickItemMinAlert, setQuickItemMinAlert] = useState('5');
  const [quickItemLocation, setQuickItemLocation] = useState('');
  const [quickItemCost, setQuickItemCost] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // One-time smart sync when DB finishes loading initially empty
  useEffect(() => {
    if (autoSwitchedRef.current || prefill) return;
    if (activeItems.length === 0 && db.transactions.length === 0) {
      setMode('receive');
      setReceiveLines((prev) =>
        prev.length === 1 && !prev[0].item_id && !prev[0].new_name
          ? [{ ...prev[0], mode: 'new' }]
          : prev
      );
    } else if (activeItems.length > 0) {
      autoSwitchedRef.current = true;
    }
  }, [activeItems.length, db.transactions.length, prefill]);

  useEffect(() => {
    if (!prefill) return;
    autoSwitchedRef.current = true;
    setMode(prefill.mode);
    setFormError(null);
    setLastSavedSlip(null);
    if (prefill.itemId) {
      if (prefill.mode === 'issue') {
        setIssueLines([{ id: makeDraftId(), item_id: prefill.itemId, qty: '1', note: '' }]);
      } else {
        const matched = db.items.find((it) => it.item_id === prefill.itemId);
        setReceiveLines([
          makeReceiveLine(
            db,
            'existing',
            prefill.itemId,
            matched?.default_unit_cost !== undefined ? String(matched.default_unit_cost) : ''
          ),
        ]);
      }
      formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [prefill?.nonce]);

  const itemsById = useMemo(
    () => new Map(db.items.map((it) => [it.item_id, it])),
    [db.items]
  );

  const openQuickAdd = (target?: { mode: QuickRegisterMode; rowId?: string }) => {
    setQuickAddTarget(target || null);
    setQuickItemName('');
    setQuickItemCategory(db.settings.categories[0] || 'General Supplies');
    setQuickItemUnit(db.settings.units[0] || 'pcs');
    setQuickItemOpening(target?.mode === 'issue' ? '1' : '0');
    setQuickItemMinAlert('5');
    setQuickItemLocation('');
    setQuickItemCost('');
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

  const staffOptions: StoreSelectOption[] = useMemo(
    () => db.settings.staff_names.map((name) => ({ value: name, label: name })),
    [db.settings.staff_names]
  );

  const departmentOptions: StoreSelectOption[] = useMemo(
    () => db.settings.departments.map((d) => ({ value: d, label: d })),
    [db.settings.departments]
  );

  const vendorOptions: StoreSelectOption[] = useMemo(
    () => db.settings.vendor_names.map((v) => ({ value: v, label: v })),
    [db.settings.vendor_names]
  );

  const categoryOptions: StoreSelectOption[] = useMemo(
    () => db.settings.categories.map((c) => ({ value: c, label: c })),
    [db.settings.categories]
  );

  const unitOptions: StoreSelectOption[] = useMemo(
    () => db.settings.units.map((u) => ({ value: u, label: u })),
    [db.settings.units]
  );

  const locationOptions: StoreSelectOption[] = useMemo(
    () => db.settings.locations.map((l) => ({ value: l, label: l })),
    [db.settings.locations]
  );

  const stats = useMemo(() => computeStoreDashboardStats(db), [db]);

  // Group recent transactions by slip so multi-item slips read cleanly
  const recentSlips = useMemo<RecentSlipSummary[]>(() => {
    const groups = new Map<string, StoreTransactionRecord[]>();
    for (const txn of db.transactions) {
      const list = groups.get(txn.slip_id);
      if (list) list.push(txn);
      else groups.set(txn.slip_id, [txn]);
      if (groups.size >= 6 && !groups.has(txn.slip_id)) break;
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
          party: first.staff_name || first.vendor_name || (first.type === 'adjustment' ? 'Stock audit' : 'Direct stock'),
          itemSummary: summary,
          itemCount: txns.length,
          datetime: first.txn_datetime || first.created_at,
          is_reversal: first.is_reversal,
        };
      });
  }, [db.transactions]);

  const lowStockItems = useMemo(
    () =>
      activeItems
        .filter((it) => isStoreItemLowStock(it))
        .sort((a, b) => a.current_stock - b.current_stock)
        .slice(0, 5),
    [activeItems]
  );

  // Requested qty totals per item across all Issue rows (for multi-row validation)
  const issueRequestedTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const line of issueLines) {
      if (!line.item_id) continue;
      const q = Number(line.qty);
      if (Number.isFinite(q) && q > 0) {
        totals.set(line.item_id, roundStoreQty((totals.get(line.item_id) || 0) + q));
      }
    }
    return totals;
  }, [issueLines]);

  const issueSummary = useMemo(() => {
    let validRows = 0;
    let totalUnits = 0;
    for (const line of issueLines) {
      const q = Number(line.qty);
      if (line.item_id && Number.isFinite(q) && q > 0) {
        validRows += 1;
        totalUnits = roundStoreQty(totalUnits + q);
      }
    }
    return { validRows, totalUnits };
  }, [issueLines]);

  const receiveSummary = useMemo(() => {
    let validRows = 0;
    let totalUnits = 0;
    let grandTotal = 0;
    for (const line of receiveLines) {
      const q = Number(line.qty);
      const c = Number(line.unit_cost);
      const hasItem = line.mode === 'existing' ? Boolean(line.item_id) : Boolean(line.new_name.trim());
      if (hasItem && Number.isFinite(q) && q > 0) {
        validRows += 1;
        totalUnits = roundStoreQty(totalUnits + q);
      }
      if (Number.isFinite(q) && q > 0 && Number.isFinite(c) && c > 0) {
        grandTotal += q * c;
      }
    }
    return { validRows, totalUnits, grandTotal: roundStoreMoney(grandTotal) };
  }, [receiveLines]);

  const jumpToRestockItem = (item: StoreItemRecord) => {
    setMode('receive');
    setFormError(null);
    setReceiveLines([
      makeReceiveLine(
        db,
        'existing',
        item.item_id,
        item.default_unit_cost !== undefined ? String(item.default_unit_cost) : ''
      ),
    ]);
    formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const adjustIssueQty = (rowId: string, delta: number, maxStock?: number) => {
    setIssueLines((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const curr = Number(row.qty) || 0;
        let next = roundStoreQty(curr + delta);
        if (next < 1) next = 1;
        if (maxStock !== undefined && maxStock > 0 && next > maxStock) next = maxStock;
        return { ...row, qty: String(next) };
      })
    );
  };

  const handleSubmitIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setLastSavedSlip(null);

    if (!staffName.trim()) {
      setFormError('Enter or select the staff member receiving the items.');
      return;
    }

    const parsedLines = issueLines.map((line) => ({
      item_id: line.item_id,
      qty: Number(line.qty),
      note: line.note.trim(),
    }));

    if (parsedLines.some((l) => !l.item_id)) {
      setFormError('Please select an item on every row.');
      return;
    }
    if (parsedLines.some((l) => !Number.isFinite(l.qty) || l.qty <= 0)) {
      setFormError('Enter a valid quantity greater than 0 on every row.');
      return;
    }

    for (const [itemId, sum] of issueRequestedTotals.entries()) {
      const item = itemsById.get(itemId);
      if (item && sum > item.current_stock) {
        setFormError(
          `${item.name}: Only ${formatStoreNumber(item.current_stock)} ${item.unit} available in stock.`
        );
        return;
      }
    }

    setSaving(true);
    try {
      const res = await onMutate('recordIssueSlip', {
        staff_name: staffName.trim(),
        department: department.trim(),
        reference_note: issueNote.trim(),
        txn_datetime: issueDatetime || getStoreNowDatetimeLocal(),
        lines: parsedLines,
      });
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      onToast('success', res.message);
      setLastSavedSlip(
        res.slipId
          ? { slipId: res.slipId, message: res.message, mode: 'issue', partyName: staffName.trim() }
          : null
      );
      setIssueNote('');
      setIssueDatetime(getStoreNowDatetimeLocal());
      setIssueLines([{ id: makeDraftId(), item_id: '', qty: '1', note: '' }]);
      setOpenNoteRows({});
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setLastSavedSlip(null);

    const payloadLines = [];
    for (let i = 0; i < receiveLines.length; i += 1) {
      const line = receiveLines[i];
      const qty = Number(line.qty);
      if (!Number.isFinite(qty) || qty <= 0) {
        setFormError(`Item ${i + 1}: Enter a quantity received greater than 0.`);
        return;
      }
      const unitCost = line.unit_cost.trim() !== '' ? Number(line.unit_cost) : undefined;
      if (unitCost !== undefined && (!Number.isFinite(unitCost) || unitCost < 0)) {
        setFormError(`Item ${i + 1}: Unit cost cannot be negative.`);
        return;
      }

      if (line.mode === 'existing') {
        if (!line.item_id) {
          setFormError(`Item ${i + 1}: Choose an existing item or switch to "New item".`);
          return;
        }
        payloadLines.push({
          item_id: line.item_id,
          qty,
          unit_cost: unitCost,
          note: line.note.trim(),
        });
      } else {
        if (!line.new_name.trim()) {
          setFormError(`Item ${i + 1}: Enter the new item name.`);
          return;
        }
        payloadLines.push({
          new_item: {
            name: line.new_name.trim(),
            category: line.new_category.trim() || 'General Supplies',
            unit: line.new_unit.trim() || 'pcs',
            location: line.new_location.trim(),
            min_stock_alert: Number(line.new_min_alert || 5),
          },
          qty,
          unit_cost: unitCost,
          note: line.note.trim(),
        });
      }
    }

    setSaving(true);
    try {
      const res = await onMutate('recordReceiveSlip', {
        vendor_name: vendorName.trim(),
        bill_number: billNumber.trim(),
        bill_category: billCategory,
        payment_status: paymentStatus,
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
      setLastSavedSlip(
        res.slipId
          ? {
              slipId: res.slipId,
              message: res.message,
              mode: 'receive',
              partyName: vendorName.trim() || undefined,
            }
          : null
      );
      setVendorName('');
      setBillNumber('');
      setPaymentStatus('Recorded');
      setReceiveNote('');
      setReceiptImage('');
      setShowReceiptExtra(false);
      setReceiveDatetime(getStoreNowDatetimeLocal());
      setReceiveLines([makeReceiveLine(db, 'existing')]);
    } finally {
      setSaving(false);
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
    if (!quickItemName.trim()) {
      onToast('error', 'Please enter an item name.');
      return;
    }
    setSaving(true);
    try {
      const res = await onMutate('upsertItem', {
        item: {
          name: quickItemName.trim(),
          category: quickItemCategory.trim() || 'General Supplies',
          unit: quickItemUnit.trim() || 'pcs',
          current_stock: Number(quickItemOpening || 0),
          min_stock_alert: Number(quickItemMinAlert || 5),
          location: quickItemLocation.trim(),
          default_unit_cost:
            !(quickAddTarget?.mode === 'issue' && Boolean(quickAddTarget?.rowId)) &&
            quickItemCost.trim() !== ''
              ? Number(quickItemCost)
              : undefined,
        },
      });
      if (!res.ok) {
        onToast('error', res.message);
        return;
      }
      onToast('success', res.message);

      // Immediately select the newly created item into the active row!
      if (res.item) {
        const created = res.item;
        if (quickAddTarget?.mode === 'issue' && quickAddTarget.rowId && created.current_stock > 0) {
          setIssueLines((prev) =>
            prev.map((row) =>
              row.id === quickAddTarget.rowId ? { ...row, item_id: created.item_id } : row
            )
          );
        } else if (quickAddTarget?.mode === 'receive' && quickAddTarget.rowId) {
          setReceiveLines((prev) =>
            prev.map((row) =>
              row.id === quickAddTarget.rowId
                ? {
                    ...row,
                    mode: 'existing',
                    item_id: created.item_id,
                    unit_cost:
                      created.default_unit_cost !== undefined
                        ? String(created.default_unit_cost)
                        : row.unit_cost,
                  }
                : row
            )
          );
        }
      }

      setShowQuickAddItem(false);
      setQuickAddTarget(null);
      setQuickItemName('');
      setQuickItemOpening('0');
      setQuickItemLocation('');
      setQuickItemCost('');
    } finally {
      setSaving(false);
    }
  };

  const currency = db.settings.currency_symbol || '₹';
  const isIssueQuickAdd = quickAddTarget?.mode === 'issue' && Boolean(quickAddTarget?.rowId);

  return (
    <div className="space-y-5">
      {/* Page Title Row */}
      <div className="flex items-start sm:items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold font-display text-zinc-950 tracking-tight">
            Issue &amp; Receive
          </h1>
          <p className="text-sm text-zinc-500 mt-0.5 tabular-nums">
            {stats.totalActiveItems} active item{stats.totalActiveItems === 1 ? '' : 's'}
            {stats.lowStockCount > 0 ? (
              <button
                type="button"
                onClick={() => onJumpToInventory(true)}
                className="text-amber-700 font-medium hover:underline cursor-pointer"
              >
                {' '}· {stats.lowStockCount} low stock
              </button>
            ) : (
              <span> · Stock healthy</span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => openQuickAdd()}
          className="h-10 px-3.5 sm:px-4 text-xs sm:text-sm font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl inline-flex items-center gap-1.5 sm:gap-2 shrink-0 whitespace-nowrap cursor-pointer"
        >
          <PackagePlus className="w-4 h-4 text-zinc-500" />
          <span className="sm:hidden">New Item</span>
          <span className="hidden sm:inline">New Store Item</span>
        </button>
      </div>

      {/* Main Balanced Two-Column Workbench (8 + 4 gives forms generous breathing room) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Primary Desk Card */}
        <section
          ref={formCardRef}
          className="lg:col-span-8 bg-white border border-zinc-200/80 rounded-2xl overflow-hidden scroll-mt-20"
        >
          {/* Segmented Mode Bar */}
          <div className="px-4 sm:px-5 py-3 bg-zinc-50/70 border-b border-zinc-200/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div
              className="flex sm:inline-flex items-center gap-1 p-1 bg-zinc-200/60 rounded-xl w-full sm:w-auto"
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
                ? 'For school use — no charge'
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
                  onClick={() => setFormError(null)}
                  className="text-rose-400 hover:text-rose-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {lastSavedSlip && (
              <div className="banner-enter mb-4 px-4 py-3 border border-emerald-200/80 bg-emerald-50/90 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs font-medium text-emerald-900">
                <div className="flex items-center gap-2 min-w-0">
                  <Check className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span className="truncate">{lastSavedSlip.message}</span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {lastSavedSlip.mode === 'issue' && staffName && (
                    <button
                      type="button"
                      onClick={() => {
                        setStaffName('');
                        setDepartment('');
                        setLastSavedSlip(null);
                      }}
                      className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
                    >
                      Next staff
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenSlip(lastSavedSlip.slipId)}
                    className="inline-flex items-center gap-1 font-semibold text-emerald-900 hover:text-emerald-950 underline underline-offset-2 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Slip
                  </button>
                </div>
              </div>
            )}

            {mode === 'issue' ? (
              <form onSubmit={handleSubmitIssue} className="space-y-6">
                {/* Step 1: Recipient Details */}
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-zinc-900">1. Who is receiving?</h2>
                    {(staffName || department) && (
                      <button
                        type="button"
                        onClick={() => {
                          setStaffName('');
                          setDepartment('');
                        }}
                        className="text-xs font-medium text-zinc-500 hover:text-zinc-900 cursor-pointer"
                      >
                        Switch staff
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="store-issue-staff" className="block text-xs font-medium text-zinc-600 mb-1.5">
                        Staff Member <span className="text-rose-500">*</span>
                      </label>
                      <StoreSmartSelect
                        id="store-issue-staff"
                        value={staffName}
                        onChange={setStaffName}
                        options={staffOptions}
                        allowCustom
                        clearable
                        customLabelPrefix="Use staff"
                        placeholder="Select or type staff name..."
                        emptyMessage="Type a staff name to add"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-issue-dept" className="block text-xs font-medium text-zinc-600 mb-1.5">
                        Department / Section
                      </label>
                      <StoreSmartSelect
                        id="store-issue-dept"
                        value={department}
                        onChange={setDepartment}
                        options={departmentOptions}
                        allowCustom
                        clearable
                        customLabelPrefix="Use dept"
                        placeholder="Optional (e.g. Science Lab)"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-issue-dt" className="block text-xs font-medium text-zinc-600 mb-1.5">
                        Date &amp; Time
                      </label>
                      <input
                        id="store-issue-dt"
                        type="datetime-local"
                        value={issueDatetime}
                        onChange={(e) => setIssueDatetime(e.target.value)}
                        className="w-full h-10 px-3 text-sm text-zinc-950 bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-issue-note" className="block text-xs font-medium text-zinc-600 mb-1.5">
                        Purpose / Room
                      </label>
                      <input
                        id="store-issue-note"
                        type="text"
                        value={issueNote}
                        onChange={(e) => setIssueNote(e.target.value)}
                        placeholder="Optional (e.g. Exam hall, Class 8B)"
                        className="w-full h-10 px-3.5 text-sm text-zinc-950 bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 transition-colors"
                      />
                    </div>
                  </div>
                </div>

                {/* Step 2: Items */}
                <div className="pt-5 border-t border-zinc-100 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-zinc-900">2. Items to issue</h2>
                    <button
                      type="button"
                      onClick={() =>
                        setIssueLines((prev) => [
                          ...prev,
                          { id: makeDraftId(), item_id: '', qty: '1', note: '' },
                        ])
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Add item
                    </button>
                  </div>

                  {activeItems.length === 0 ? (
                    <div className="py-10 px-4 text-center rounded-2xl bg-zinc-50/70 border border-dashed border-zinc-200">
                      <p className="text-sm font-semibold text-zinc-900">
                        Your store catalog is empty
                      </p>
                      <p className="text-xs text-zinc-500 mt-1 max-w-sm mx-auto">
                        Record your first delivery in Receive Goods — every new item is added to inventory automatically.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('receive');
                          setReceiveLines([makeReceiveLine(db, 'new')]);
                        }}
                        className="mt-4 h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl cursor-pointer"
                      >
                        Receive First Delivery
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="divide-y divide-zinc-100">
                        {issueLines.map((line, index) => {
                          const selected = itemsById.get(line.item_id);
                          const qtyNum = Number(line.qty);
                          const totalForItem = line.item_id
                            ? issueRequestedTotals.get(line.item_id) || 0
                            : 0;
                          const isOver = Boolean(selected && totalForItem > selected.current_stock);
                          const remaining =
                            selected && Number.isFinite(qtyNum) && qtyNum > 0
                              ? roundStoreQty(selected.current_stock - totalForItem)
                              : null;
                          const dropsLow =
                            selected &&
                            remaining !== null &&
                            remaining >= 0 &&
                            remaining <= selected.min_stock_alert;
                          const firstSameIndex = line.item_id
                            ? issueLines.findIndex((r) => r.item_id === line.item_id)
                            : -1;
                          const isDuplicate = firstSameIndex >= 0 && firstSameIndex < index;

                          const mergeIntoFirst = () => {
                            if (!isDuplicate) return;
                            const firstRow = issueLines[firstSameIndex];
                            const mergedQty = roundStoreQty(
                              (Number(firstRow.qty) || 0) + (Number(line.qty) || 0)
                            );
                            const mergedNote = [firstRow.note.trim(), line.note.trim()]
                              .filter(Boolean)
                              .join('; ');
                            setIssueLines((prev) =>
                              prev
                                .filter((r) => r.id !== line.id)
                                .map((r) =>
                                  r.id === firstRow.id
                                    ? {
                                        ...r,
                                        qty: String(mergedQty || 1),
                                        note: mergedNote,
                                      }
                                    : r
                                )
                            );
                          };

                          return (
                            <div key={line.id} className="py-3 first:pt-0.5 last:pb-1 space-y-2">
                              {/* Primary Line: index + item picker + delete button */}
                              <div className="flex items-center gap-2">
                                <span className="w-5 text-xs font-medium text-zinc-400 tabular-nums text-right shrink-0">
                                  {index + 1}.
                                </span>
                                <div className="flex-1 min-w-0">
                                  <label className="sr-only">Item row {index + 1}</label>
                                  <StoreSmartSelect
                                    ariaLabel={`Issue item row ${index + 1}`}
                                    value={line.item_id}
                                    onChange={(itemId) =>
                                      setIssueLines((prev) =>
                                        prev.map((row) =>
                                          row.id === line.id ? { ...row, item_id: itemId } : row
                                        )
                                      )
                                    }
                                    options={issueItemOptions}
                                    clearable
                                    placeholder="Search & pick an item..."
                                    footerAction={{
                                      label: 'Create new store item',
                                      onClick: () => openQuickAdd({ mode: 'issue', rowId: line.id }),
                                    }}
                                  />
                                </div>

                                {issueLines.length > 1 && (
                                  <button
                                    type="button"
                                    aria-label={`Remove row ${index + 1}`}
                                    onClick={() =>
                                      setIssueLines((prev) => prev.filter((r) => r.id !== line.id))
                                    }
                                    className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center text-zinc-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors shrink-0 cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>

                              {/* Expanded compact controls ONLY when an item is selected */}
                              {selected && (
                                <div className="pl-7 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <div
                                        className={`flex items-center w-28 h-9 bg-zinc-50/70 focus-within:bg-white border rounded-xl overflow-hidden transition-colors ${
                                          isOver
                                            ? 'border-rose-400 focus-within:border-rose-600'
                                            : 'border-zinc-200/90 focus-within:border-zinc-900'
                                        }`}
                                      >
                                        <button
                                          type="button"
                                          aria-label="Decrease quantity"
                                          onClick={() =>
                                            adjustIssueQty(line.id, -1, selected.current_stock)
                                          }
                                          className="w-8 h-full flex items-center justify-center text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 cursor-pointer shrink-0"
                                        >
                                          <Minus className="w-3.5 h-3.5" />
                                        </button>
                                        <input
                                          type="number"
                                          min="0.001"
                                          step="any"
                                          aria-label={`Quantity row ${index + 1}`}
                                          value={line.qty}
                                          onChange={(e) =>
                                            setIssueLines((prev) =>
                                              prev.map((row) =>
                                                row.id === line.id ? { ...row, qty: e.target.value } : row
                                              )
                                            )
                                          }
                                          placeholder="Qty"
                                          className="w-full h-full px-1 text-center text-sm font-semibold text-zinc-950 bg-transparent focus:outline-none tabular-nums"
                                        />
                                        <button
                                          type="button"
                                          aria-label="Increase quantity"
                                          onClick={() =>
                                            adjustIssueQty(line.id, 1, selected.current_stock)
                                          }
                                          className="w-8 h-full flex items-center justify-center text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 cursor-pointer shrink-0"
                                        >
                                          <Plus className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                      <span className="text-xs text-zinc-500 font-medium truncate max-w-[64px]">
                                        {selected.unit}
                                      </span>
                                    </div>

                                    <div className="flex items-center gap-2 text-xs tabular-nums">
                                      {selected.current_stock <= 0 ? (
                                        <button
                                          type="button"
                                          onClick={() => jumpToRestockItem(selected)}
                                          className="font-semibold text-teal-700 hover:underline cursor-pointer"
                                        >
                                          Out · Restock
                                        </button>
                                      ) : (
                                        <span
                                          className={
                                            isOver
                                              ? 'text-rose-600 font-semibold'
                                              : dropsLow
                                                ? 'text-amber-700 font-medium'
                                                : 'text-zinc-500'
                                          }
                                        >
                                          {formatStoreNumber(selected.current_stock)}
                                          {remaining !== null && (
                                            <>
                                              {' '}→ <strong>{formatStoreNumber(remaining)}</strong> left
                                            </>
                                          )}
                                          {isOver ? ' (too high)' : dropsLow ? ' (low)' : ''}
                                        </span>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setOpenNoteRows((prev) => ({
                                            ...prev,
                                            [line.id]: !prev[line.id],
                                          }))
                                        }
                                        className="font-medium text-zinc-500 hover:text-zinc-900 pl-1 cursor-pointer whitespace-nowrap"
                                      >
                                        {openNoteRows[line.id] || line.note ? 'Hide note' : '+ Note'}
                                      </button>
                                    </div>
                                  </div>

                                  {isDuplicate && (
                                    <div className="flex items-center justify-between gap-2 text-xs text-amber-800 bg-amber-50/80 border border-amber-200/70 rounded-lg px-2.5 py-1.5">
                                      <span>Already added on row {firstSameIndex + 1}</span>
                                      <button
                                        type="button"
                                        onClick={mergeIntoFirst}
                                        className="font-semibold text-amber-900 underline underline-offset-2 hover:text-zinc-950 cursor-pointer shrink-0"
                                      >
                                        Merge qty
                                      </button>
                                    </div>
                                  )}

                                  {/* Toggleable per-line note */}
                                  {(openNoteRows[line.id] || line.note) && (
                                    <input
                                      type="text"
                                      aria-label={`Item note row ${index + 1}`}
                                      value={line.note}
                                      onChange={(e) =>
                                        setIssueLines((prev) =>
                                          prev.map((row) =>
                                            row.id === line.id ? { ...row, note: e.target.value } : row
                                          )
                                        )
                                      }
                                      placeholder="Optional note (e.g. exam duty, returned old marker)"
                                      className="w-full h-9 px-3 text-sm text-zinc-800 bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-lg placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 transition-colors"
                                    />
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setIssueLines((prev) => [
                            ...prev,
                            { id: makeDraftId(), item_id: '', qty: '1', note: '' },
                          ])
                        }
                        className="w-full h-10 border border-dashed border-zinc-200 hover:border-zinc-400 hover:bg-zinc-50/80 rounded-xl text-xs font-semibold text-zinc-600 hover:text-zinc-950 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        Add another item
                      </button>
                    </div>
                  )}
                </div>

                {/* Tinted Full-Bleed Summary & Submit Footer */}
                <div className="-mx-4 -mb-4 sm:-mx-6 sm:-mb-6 px-4 sm:px-6 py-4 bg-zinc-50/80 border-t border-zinc-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center justify-between sm:justify-start gap-4 text-xs sm:text-sm">
                    {issueSummary.validRows > 0 ? (
                      <span className="text-zinc-600 tabular-nums">
                        <strong className="text-zinc-950">{issueSummary.validRows}</strong> item
                        {issueSummary.validRows === 1 ? '' : 's'} ·{' '}
                        <strong className="text-zinc-950">
                          {formatStoreNumber(issueSummary.totalUnits)}
                        </strong>{' '}
                        qty · <span className="text-zinc-500">No charge</span>
                      </span>
                    ) : (
                      <span className="text-zinc-500 text-xs">For school use — no charge</span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setStaffName('');
                        setDepartment('');
                        setIssueNote('');
                        setFormError(null);
                        setIssueLines([{ id: makeDraftId(), item_id: '', qty: '1', note: '' }]);
                        setOpenNoteRows({});
                      }}
                      className="font-medium text-zinc-500 hover:text-zinc-950 cursor-pointer shrink-0"
                    >
                      Clear
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={saving || activeItems.length === 0}
                    className="w-full sm:w-auto justify-center inline-flex items-center gap-2 h-11 sm:h-10 px-5 text-sm font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <ArrowUpRight className="w-4 h-4" />
                    {saving ? 'Saving Issue...' : 'Save Issue Slip'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleSubmitReceive} className="space-y-6">
                {activeItems.length === 0 && (
                  <div className="px-4 py-3 rounded-xl bg-teal-50/70 border border-teal-200/70 text-xs text-teal-900">
                    <strong>First-time setup:</strong> Enter your incoming items below using{' '}
                    <strong>New item</strong>. Each item is created in your inventory automatically with its opening stock.
                  </div>
                )}

                {/* Step 1: Balanced 2x2 Supplier & Delivery Details */}
                <div className="space-y-3.5">
                  <h2 className="text-sm font-semibold text-zinc-900">1. Delivery details (optional)</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="store-rcv-vendor" className="block text-xs font-medium text-zinc-600 mb-1.5">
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
                      <label htmlFor="store-rcv-bill" className="block text-xs font-medium text-zinc-600 mb-1.5">
                        Bill / Challan No.
                      </label>
                      <input
                        id="store-rcv-bill"
                        type="text"
                        value={billNumber}
                        onChange={(e) => setBillNumber(e.target.value)}
                        placeholder="e.g. INV-2026-042"
                        className="w-full h-10 px-3.5 text-sm text-zinc-950 bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-rcv-dt" className="block text-xs font-medium text-zinc-600 mb-1.5">
                        Received Date &amp; Time
                      </label>
                      <input
                        id="store-rcv-dt"
                        type="datetime-local"
                        value={receiveDatetime}
                        onChange={(e) => setReceiveDatetime(e.target.value)}
                        className="w-full h-10 px-3 text-sm text-zinc-950 bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-rcv-note" className="block text-xs font-medium text-zinc-600 mb-1.5">
                        Delivery Note / Remarks
                      </label>
                      <input
                        id="store-rcv-note"
                        type="text"
                        value={receiveNote}
                        onChange={(e) => setReceiveNote(e.target.value)}
                        placeholder="e.g. Monthly stationery supply"
                        className="w-full h-10 px-3.5 text-sm text-zinc-950 bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 transition-colors"
                      />
                    </div>
                  </div>
                </div>

                {/* Step 2: Items Received */}
                <div className="pt-5 border-t border-zinc-100 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-zinc-900">2. Items received</h2>
                    <button
                      type="button"
                      onClick={() =>
                        setReceiveLines((prev) => [
                          ...prev,
                          makeReceiveLine(db, activeItems.length === 0 ? 'new' : 'existing'),
                        ])
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Add another item
                    </button>
                  </div>

                  <div className="divide-y divide-zinc-100">
                    {receiveLines.map((line, index) => {
                      const matched = line.item_id ? itemsById.get(line.item_id) : undefined;
                      const q = Number(line.qty);
                      const c = Number(line.unit_cost);
                      const afterStock =
                        matched && Number.isFinite(q) && q > 0
                          ? roundStoreQty(matched.current_stock + q)
                          : null;
                      const rowTotal =
                        Number.isFinite(q) && q > 0 && Number.isFinite(c) && c > 0
                          ? roundStoreMoney(q * c)
                          : null;

                      return (
                        <div key={line.id} className="py-4 first:pt-1 last:pb-0 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <span className="text-xs font-semibold text-zinc-600 tabular-nums">
                                Item {index + 1}
                              </span>
                              <div className="inline-flex items-center p-0.5 bg-zinc-100 rounded-lg">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReceiveLines((prev) =>
                                      prev.map((r) =>
                                        r.id === line.id ? { ...r, mode: 'existing' } : r
                                      )
                                    )
                                  }
                                  className={`px-2.5 py-1 text-xs rounded-md cursor-pointer ${
                                    line.mode === 'existing'
                                      ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                                      : 'text-zinc-500 hover:text-zinc-900'
                                  }`}
                                >
                                  Existing
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReceiveLines((prev) =>
                                      prev.map((r) =>
                                        r.id === line.id ? { ...r, mode: 'new' } : r
                                      )
                                    )
                                  }
                                  className={`px-2.5 py-1 text-xs rounded-md cursor-pointer ${
                                    line.mode === 'new'
                                      ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                                      : 'text-zinc-500 hover:text-zinc-900'
                                  }`}
                                >
                                  New item
                                </button>
                              </div>
                            </div>

                            {receiveLines.length > 1 && (
                              <button
                                type="button"
                                aria-label={`Remove receive row ${index + 1}`}
                                onClick={() =>
                                  setReceiveLines((prev) => prev.filter((r) => r.id !== line.id))
                                }
                                className="w-8 h-8 flex items-center justify-center text-zinc-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>

                          {line.mode === 'existing' ? (
                            <div className="space-y-2">
                              <div className="grid grid-cols-12 gap-3">
                                <div className="col-span-12 sm:col-span-6">
                                  <label className="block text-xs font-medium text-zinc-600 mb-1">
                                    Item <span className="text-rose-500">*</span>
                                  </label>
                                  <StoreSmartSelect
                                    ariaLabel={`Receive item row ${index + 1}`}
                                    value={line.item_id}
                                    onChange={(itemId) => {
                                      const item = itemsById.get(itemId);
                                      setReceiveLines((prev) =>
                                        prev.map((r) =>
                                          r.id === line.id
                                            ? {
                                                ...r,
                                                item_id: itemId,
                                                unit_cost:
                                                  r.unit_cost ||
                                                  (item?.default_unit_cost !== undefined
                                                    ? String(item.default_unit_cost)
                                                    : ''),
                                              }
                                            : r
                                        )
                                      );
                                    }}
                                    options={receiveItemOptions}
                                    clearable
                                    placeholder="Choose existing item..."
                                    emptyMessage="No items yet — switch to 'New item'"
                                    footerAction={{
                                      label: 'Register as a brand-new item',
                                      onClick: () =>
                                        setReceiveLines((prev) =>
                                          prev.map((r) =>
                                            r.id === line.id ? { ...r, mode: 'new' } : r
                                          )
                                        ),
                                    }}
                                  />
                                </div>
                                <div className="col-span-6 sm:col-span-3">
                                  <label className="block text-xs font-medium text-zinc-600 mb-1">
                                    {matched ? `Qty (${matched.unit})` : 'Qty received'}{' '}
                                    <span className="text-rose-500">*</span>
                                  </label>
                                  <input
                                    type="number"
                                    min="0.001"
                                    step="any"
                                    aria-label={`Qty received row ${index + 1}`}
                                    value={line.qty}
                                    onChange={(e) =>
                                      setReceiveLines((prev) =>
                                        prev.map((r) =>
                                          r.id === line.id ? { ...r, qty: e.target.value } : r
                                        )
                                      )
                                    }
                                    placeholder="0"
                                    className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                                  />
                                </div>
                                <div className="col-span-6 sm:col-span-3">
                                  <label className="block text-xs font-medium text-zinc-600 mb-1">
                                    Purchase rate ({currency})
                                  </label>
                                  <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    aria-label={`Unit cost row ${index + 1}`}
                                    value={line.unit_cost}
                                    onChange={(e) =>
                                      setReceiveLines((prev) =>
                                        prev.map((r) =>
                                          r.id === line.id ? { ...r, unit_cost: e.target.value } : r
                                        )
                                      )
                                    }
                                    placeholder="Optional"
                                    className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                                  />
                                </div>
                              </div>

                              {(matched || rowTotal !== null) && (
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums pl-0.5">
                                  <div className="text-zinc-500">
                                    {matched && (
                                      <>
                                        Current:{' '}
                                        <strong className="text-zinc-800">
                                          {formatStoreNumber(matched.current_stock)} {matched.unit}
                                        </strong>
                                        {afterStock !== null && (
                                          <span className="text-teal-700 font-semibold">
                                            {' '}
                                            → New balance: {formatStoreNumber(afterStock)} {matched.unit}
                                          </span>
                                        )}
                                      </>
                                    )}
                                  </div>
                                  {rowTotal !== null && (
                                    <div className="text-zinc-500">
                                      Purchase total:{' '}
                                      <strong className="text-zinc-900">
                                        {formatStoreCurrency(rowTotal, currency)}
                                      </strong>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-3">
                              <div className="grid grid-cols-12 gap-3">
                                <div className="col-span-12 sm:col-span-6">
                                  <label className="block text-xs font-medium text-zinc-600 mb-1">
                                    Item name <span className="text-rose-500">*</span>
                                  </label>
                                  <input
                                    type="text"
                                    value={line.new_name}
                                    onChange={(e) =>
                                      setReceiveLines((prev) =>
                                        prev.map((r) =>
                                          r.id === line.id ? { ...r, new_name: e.target.value } : r
                                        )
                                      )
                                    }
                                    placeholder="e.g. A4 Copier Paper"
                                    className="w-full h-10 px-3.5 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 transition-colors"
                                  />
                                </div>
                                <div className="col-span-7 sm:col-span-3">
                                  <label className="block text-xs font-medium text-zinc-600 mb-1">
                                    Category
                                  </label>
                                  <StoreSmartSelect
                                    value={line.new_category}
                                    onChange={(val) =>
                                      setReceiveLines((prev) =>
                                        prev.map((r) =>
                                          r.id === line.id ? { ...r, new_category: val } : r
                                        )
                                      )
                                    }
                                    options={categoryOptions}
                                    allowCustom
                                    placeholder="Category"
                                  />
                                </div>
                                <div className="col-span-5 sm:col-span-3">
                                  <label className="block text-xs font-medium text-zinc-600 mb-1">
                                    Unit
                                  </label>
                                  <StoreSmartSelect
                                    value={line.new_unit}
                                    onChange={(val) =>
                                      setReceiveLines((prev) =>
                                        prev.map((r) =>
                                          r.id === line.id ? { ...r, new_unit: val } : r
                                        )
                                      )
                                    }
                                    options={unitOptions}
                                    allowCustom
                                    placeholder="Unit"
                                  />
                                </div>
                              </div>

                              <div className="grid grid-cols-12 gap-3">
                                <div className="col-span-6 sm:col-span-3">
                                  <label className="block text-xs font-medium text-zinc-600 mb-1">
                                    Qty received <span className="text-rose-500">*</span>
                                  </label>
                                  <input
                                    type="number"
                                    min="0.001"
                                    step="any"
                                    value={line.qty}
                                    onChange={(e) =>
                                      setReceiveLines((prev) =>
                                        prev.map((r) =>
                                          r.id === line.id ? { ...r, qty: e.target.value } : r
                                        )
                                      )
                                    }
                                    placeholder="0"
                                    className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                                  />
                                </div>
                                <div className="col-span-6 sm:col-span-3">
                                  <label className="block text-xs font-medium text-zinc-600 mb-1">
                                    Purchase rate ({currency})
                                  </label>
                                  <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    value={line.unit_cost}
                                    onChange={(e) =>
                                      setReceiveLines((prev) =>
                                        prev.map((r) =>
                                          r.id === line.id ? { ...r, unit_cost: e.target.value } : r
                                        )
                                      )
                                    }
                                    placeholder="Optional"
                                    className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                                  />
                                </div>
                                <div className="col-span-6 sm:col-span-3">
                                  <label className="block text-xs font-medium text-zinc-600 mb-1">
                                    Min alert
                                  </label>
                                  <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    value={line.new_min_alert}
                                    onChange={(e) =>
                                      setReceiveLines((prev) =>
                                        prev.map((r) =>
                                          r.id === line.id
                                            ? { ...r, new_min_alert: e.target.value }
                                            : r
                                        )
                                      )
                                    }
                                    placeholder="5"
                                    title="Low stock alert threshold"
                                    className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                                  />
                                </div>
                                <div className="col-span-6 sm:col-span-3">
                                  <label className="block text-xs font-medium text-zinc-600 mb-1">
                                    Rack / shelf
                                  </label>
                                  <StoreSmartSelect
                                    value={line.new_location}
                                    onChange={(val) =>
                                      setReceiveLines((prev) =>
                                        prev.map((r) =>
                                          r.id === line.id ? { ...r, new_location: val } : r
                                        )
                                      )
                                    }
                                    options={locationOptions}
                                    allowCustom
                                    placeholder="Optional"
                                  />
                                </div>
                              </div>

                              {rowTotal !== null && (
                                <div className="text-xs text-zinc-500 text-right tabular-nums">
                                  Purchase total:{' '}
                                  <strong className="text-zinc-900">
                                    {formatStoreCurrency(rowTotal, currency)}
                                  </strong>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setReceiveLines((prev) => [
                        ...prev,
                        makeReceiveLine(db, activeItems.length === 0 ? 'new' : 'existing'),
                      ])
                    }
                    className="w-full h-10 border border-dashed border-zinc-200 hover:border-zinc-400 hover:bg-zinc-50/80 rounded-xl text-xs font-semibold text-zinc-600 hover:text-zinc-950 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add another item
                  </button>
                </div>

                {/* Optional Bill / Photo Details */}
                <div className="pt-4 border-t border-zinc-100 space-y-3">
                  <button
                    type="button"
                    onClick={() => setShowReceiptExtra((prev) => !prev)}
                    className="text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
                  >
                    {showReceiptExtra
                      ? '− Hide bill status & receipt photo'
                      : '+ Add payment status, category or receipt photo (optional)'}
                  </button>

                  {showReceiptExtra && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-1">
                      <div>
                        <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                          Bill Category
                        </label>
                        <StoreSmartSelect
                          value={billCategory}
                          onChange={setBillCategory}
                          options={categoryOptions}
                          allowCustom
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                          Payment Status
                        </label>
                        <StoreSmartSelect
                          value={paymentStatus}
                          onChange={(val) => setPaymentStatus(val as StoreBillPaymentStatus)}
                          options={STORE_BILL_STATUS_OPTIONS.map((s) => ({ value: s, label: s }))}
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
                              className="text-zinc-400 hover:text-rose-600 p-1 cursor-pointer"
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

                {/* Tinted Full-Bleed Receipt Summary & Submit Footer */}
                <div className="-mx-4 -mb-4 sm:-mx-6 sm:-mb-6 px-4 sm:px-6 py-4 bg-zinc-50/80 border-t border-zinc-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs sm:text-sm text-zinc-600 tabular-nums">
                    {receiveSummary.grandTotal > 0 ? (
                      <>
                        {receiveSummary.validRows} item{receiveSummary.validRows === 1 ? '' : 's'} · Purchase bill est.{' '}
                        <strong className="text-zinc-950 font-semibold">
                          {formatStoreCurrency(receiveSummary.grandTotal, currency)}
                        </strong>
                      </>
                    ) : receiveSummary.validRows > 0 ? (
                      <>
                        <strong className="text-zinc-950">{receiveSummary.validRows}</strong> item
                        {receiveSummary.validRows === 1 ? '' : 's'} ·{' '}
                        <strong className="text-zinc-950">
                          {formatStoreNumber(receiveSummary.totalUnits)}
                        </strong>{' '}
                        units incoming
                      </>
                    ) : (
                      <span className="text-zinc-500 text-xs">Linked bill saved automatically when bill info is added</span>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full sm:w-auto justify-center inline-flex items-center gap-2 h-11 sm:h-10 px-5 text-sm font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <ArrowDownLeft className="w-4 h-4" />
                    {saving ? 'Saving Receipt...' : 'Save Stock Receipt'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </section>

        {/* Right: Quiet Summary + Watchlist + Recent Slips */}
        <aside className="lg:col-span-4 space-y-5">
          {/* Today Overview */}
          <div className="bg-white border border-zinc-200/80 rounded-2xl grid grid-cols-3 divide-x divide-zinc-100 overflow-hidden">
            <div className="p-4">
              <div className="text-xs font-medium text-zinc-500">Issued</div>
              <div className="text-2xl font-semibold text-zinc-950 tabular-nums mt-1 leading-none">
                {stats.issuedTodayLines}
              </div>
              <div className="text-xs text-zinc-400 mt-1.5 tabular-nums">
                {stats.issuedTodaySlips} slip{stats.issuedTodaySlips === 1 ? '' : 's'}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs font-medium text-zinc-500">Received</div>
              <div className="text-2xl font-semibold text-teal-700 tabular-nums mt-1 leading-none">
                {stats.receivedTodayLines}
              </div>
              <div className="text-xs text-zinc-400 mt-1.5 tabular-nums">
                {stats.receivedTodaySlips} bill{stats.receivedTodaySlips === 1 ? '' : 's'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onJumpToInventory(true)}
              className="p-4 text-left hover:bg-zinc-50/80 transition-colors cursor-pointer"
            >
              <div className="text-xs font-medium text-zinc-500">Low stock</div>
              <div
                className={`text-2xl font-semibold tabular-nums mt-1 leading-none ${
                  stats.lowStockCount > 0 ? 'text-amber-700' : 'text-zinc-950'
                }`}
              >
                {stats.lowStockCount}
              </div>
              <div
                className={`text-xs mt-1.5 tabular-nums font-medium ${
                  stats.outOfStockCount > 0
                    ? 'text-rose-600'
                    : stats.lowStockCount > 0
                      ? 'text-amber-700'
                      : 'text-zinc-400 font-normal'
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

          {/* Low Stock Watchlist (prioritized above history when actionable) */}
          {lowStockItems.length > 0 && (
            <section className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
              <div className="px-4 py-3.5 bg-zinc-50/60 border-b border-zinc-200/80 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-950">Needs Restock</h2>
                <button
                  type="button"
                  onClick={() => onJumpToInventory(true)}
                  className="text-xs font-medium text-amber-700 hover:text-amber-900 cursor-pointer"
                >
                  All ({stats.lowStockCount})
                </button>
              </div>
              <div className="divide-y divide-zinc-100">
                {lowStockItems.map((item) => (
                  <div
                    key={item.item_id}
                    className="px-4 py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-zinc-900 truncate">
                        {item.name}
                      </div>
                      <div
                        className={`text-xs font-medium tabular-nums mt-0.5 ${
                          item.current_stock <= 0 ? 'text-rose-600' : 'text-amber-700'
                        }`}
                      >
                        {item.current_stock <= 0
                          ? 'Out of stock'
                          : `${formatStoreNumber(item.current_stock)} ${item.unit} left`}
                        <span className="text-zinc-400 font-normal">
                          {' '}· min {formatStoreNumber(item.min_stock_alert)}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => jumpToRestockItem(item)}
                      className="h-8 px-3 text-xs font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-lg cursor-pointer shrink-0"
                    >
                      Restock
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Recent Slips */}
          <section className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
            <div className="px-4 py-3.5 bg-zinc-50/60 border-b border-zinc-200/80 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-950">Recent Slips</h2>
              <button
                type="button"
                onClick={onJumpToHistory}
                className="text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
              >
                View all
              </button>
            </div>
            {recentSlips.length === 0 ? (
              <div className="px-4 py-9 text-center text-sm text-zinc-400">
                Completed issue slips and stock receipts will appear here.
              </div>
            ) : (
              <div className="divide-y divide-zinc-100">
                {recentSlips.map((slip) => (
                  <button
                    key={slip.slip_id}
                    type="button"
                    onClick={() => onOpenSlip(slip.slip_id)}
                    className="w-full px-4 py-3.5 text-left hover:bg-zinc-50/80 transition-colors flex items-start justify-between gap-2.5 cursor-pointer"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className={`mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                          slip.type === 'receive_goods'
                            ? 'bg-teal-50 text-teal-700'
                            : slip.type === 'adjustment'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-zinc-100 text-zinc-700'
                        }`}
                      >
                        {slip.type === 'receive_goods' ? (
                          <ArrowDownLeft className="w-4 h-4" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-zinc-900 truncate">
                          {slip.party}
                        </div>
                        <div className="text-xs text-zinc-500 truncate mt-0.5">
                          {slip.itemSummary}
                        </div>
                        <div className="text-xs text-zinc-400 tabular-nums mt-0.5">
                          {formatStoreDateTime(slip.datetime)}
                        </div>
                      </div>
                    </div>
                    <Printer className="w-4 h-4 text-zinc-300 shrink-0 mt-1" />
                  </button>
                ))}
              </div>
            )}
          </section>
        </aside>
      </div>

      {/* Quick Add New Store Item Modal */}
      {showQuickAddItem && (
        <ModalDialog
          open
          onClose={() => {
            setShowQuickAddItem(false);
            setQuickAddTarget(null);
          }}
          title="New Store Item"
          subtitle={
            quickAddTarget?.rowId
              ? 'It will be saved to inventory and selected automatically in your current row.'
              : 'Add an item to the School Store inventory catalog.'
          }
          maxWidthClass="max-w-md"
        >
          <form onSubmit={handleQuickAddItem} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Item Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                autoFocus
                required
                value={quickItemName}
                onChange={(e) => setQuickItemName(e.target.value)}
                placeholder="e.g. Whiteboard Marker (Blue)"
                className="w-full h-10 px-3.5 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 transition-colors"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Category</label>
                <StoreSmartSelect
                  value={quickItemCategory}
                  onChange={setQuickItemCategory}
                  options={categoryOptions}
                  allowCustom
                  placeholder="Category"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Unit</label>
                <StoreSmartSelect
                  value={quickItemUnit}
                  onChange={setQuickItemUnit}
                  options={unitOptions}
                  allowCustom
                  placeholder="pcs, box, ream..."
                />
              </div>
            </div>
            <div className={`grid gap-3 ${isIssueQuickAdd ? 'grid-cols-2' : 'grid-cols-3'}`}>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  {isIssueQuickAdd ? 'Opening Stock' : 'Opening'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={quickItemOpening}
                  onChange={(e) => setQuickItemOpening(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Min Alert</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={quickItemMinAlert}
                  onChange={(e) => setQuickItemMinAlert(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                />
              </div>
              {!isIssueQuickAdd && (
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                    Purchase Cost ({currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={quickItemCost}
                    onChange={(e) => setQuickItemCost(e.target.value)}
                    placeholder="Opt"
                    className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                  />
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Location / Rack (Optional)
              </label>
              <StoreSmartSelect
                value={quickItemLocation}
                onChange={setQuickItemLocation}
                options={locationOptions}
                allowCustom
                placeholder="e.g. Rack A, Cupboard 2"
              />
            </div>
            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowQuickAddItem(false);
                  setQuickAddTarget(null);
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
                {saving ? 'Adding...' : quickAddTarget?.rowId ? 'Add & Select' : 'Add Item'}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}
    </div>
  );
};

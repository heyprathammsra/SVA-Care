import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Pencil,
  Trash2,
  ArrowUpRight,
  ArrowDownLeft,
  Download,
  FileText,
  FileSpreadsheet,
  ChevronDown,
  Loader2,
  SlidersHorizontal,
  X,
  RotateCcw,
  AlertCircle,
} from 'lucide-react';
import {
  buildStoreInventoryCsv,
  downloadTextFile,
  formatStoreDateOnly,
  formatStoreNumber,
  isStoreItemLowStock,
  roundStoreQty,
  type StoreDatabase,
  type StoreItemRecord,
} from '../utils/storeLogic';
import {
  downloadStoreExcelReport,
  exportStoreInventoryPdf,
} from '../utils/storeReportExport';
import { computeSimilarSpellingScore } from '../utils/smartAutocomplete';
import { StoreSmartSelect } from './StoreSmartSelect';
import { ModalDialog } from './ModalDialog';

interface StoreInventoryTabProps {
  db: StoreDatabase;
  authToken: string;
  initialLowStockOnly?: boolean;
  onMutate: (
    action: string,
    payload: Record<string, unknown>
  ) => Promise<{ ok: boolean; message: string }>;
  onQuickIssueItem: (itemId: string) => void;
  onQuickReceiveItem: (itemId: string) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}

type InventorySortKey = 'name' | 'stock_asc' | 'updated';
type StockFilterKey = 'all' | 'low' | 'out';

const ADJUST_REASON_CHIPS = [
  'Physical stock count',
  'Damaged / expired',
  'Found extra',
  'Returned by staff',
];

export const StoreInventoryTab: React.FC<StoreInventoryTabProps> = ({
  db,
  authToken,
  initialLowStockOnly = false,
  onMutate,
  onQuickIssueItem,
  onQuickReceiveItem,
  onToast,
}) => {
  const [exportBusy, setExportBusy] = useState<'pdf' | 'xlsx' | null>(null);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [stockFilter, setStockFilter] = useState<StockFilterKey>(
    initialLowStockOnly ? 'low' : 'all'
  );
  const [showArchived, setShowArchived] = useState(false);
  const [sortBy, setSortBy] = useState<InventorySortKey>(
    initialLowStockOnly ? 'stock_asc' : 'name'
  );

  const [editingItem, setEditingItem] = useState<StoreItemRecord | null>(null);
  const [showItemModal, setShowItemModal] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [skuInput, setSkuInput] = useState('');
  const [categoryInput, setCategoryInput] = useState(db.settings.categories[0] || 'General Supplies');
  const [unitInput, setUnitInput] = useState(db.settings.units[0] || 'pcs');
  const [stockInput, setStockInput] = useState('0');
  const [minAlertInput, setMinAlertInput] = useState('5');
  const [locationInput, setLocationInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [itemModalError, setItemModalError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [adjustItem, setAdjustItem] = useState<StoreItemRecord | null>(null);
  const [adjustDelta, setAdjustDelta] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustModalError, setAdjustModalError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<StoreItemRecord | null>(null);

  useEffect(() => {
    if (!showExportMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowExportMenu(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showExportMenu]);

  const summary = useMemo(() => {
    const active = db.items.filter((i) => i.active_status !== 'Archived');
    const archivedCount = db.items.length - active.length;
    const lowStockCount = active.filter((i) => isStoreItemLowStock(i)).length;
    const outOfStockCount = active.filter((i) => i.current_stock <= 0).length;
    return {
      activeCount: active.length,
      archivedCount,
      lowStockCount,
      outOfStockCount,
    };
  }, [db.items]);

  const categories = useMemo(() => {
    const set = new Set<string>(db.settings.categories);
    for (const item of db.items) if (item.category?.trim()) set.add(item.category.trim());
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [db.settings.categories, db.items]);

  const units = useMemo(() => {
    const set = new Set<string>(db.settings.units);
    for (const item of db.items) if (item.unit?.trim()) set.add(item.unit.trim());
    return Array.from(set);
  }, [db.settings.units, db.items]);

  const locations = useMemo(() => {
    const set = new Set<string>(db.settings.locations);
    for (const item of db.items) if (item.location?.trim()) set.add(item.location.trim());
    return Array.from(set);
  }, [db.settings.locations, db.items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = db.items.filter((item) => {
      if (!showArchived && item.active_status === 'Archived') return false;
      if (selectedCategory !== 'ALL' && item.category !== selectedCategory) return false;
      if (stockFilter === 'low' && !isStoreItemLowStock(item)) return false;
      if (stockFilter === 'out' && (item.active_status === 'Archived' || item.current_stock > 0)) {
        return false;
      }
      if (q) {
        return Math.max(
          computeSimilarSpellingScore(q, item.item_id),
          computeSimilarSpellingScore(q, item.name),
          computeSimilarSpellingScore(q, item.sku || ''),
          computeSimilarSpellingScore(q, item.category),
          computeSimilarSpellingScore(q, item.location || ''),
          computeSimilarSpellingScore(q, item.notes || '')
        ) > 0;
      }
      return true;
    });

    if (sortBy === 'stock_asc') {
      return list.sort((a, b) => a.current_stock - b.current_stock || a.name.localeCompare(b.name));
    }
    if (sortBy === 'updated') {
      return list.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
    }
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [db.items, search, selectedCategory, stockFilter, showArchived, sortBy]);

  const openCreateModal = () => {
    setEditingItem(null);
    setNameInput('');
    setSkuInput('');
    setCategoryInput(db.settings.categories[0] || 'General Supplies');
    setUnitInput(db.settings.units[0] || 'pcs');
    setStockInput('0');
    setMinAlertInput('5');
    setLocationInput('');
    setNotesInput('');
    setItemModalError(null);
    setShowItemModal(true);
  };

  const openEditModal = (item: StoreItemRecord) => {
    setEditingItem(item);
    setNameInput(item.name);
    setSkuInput(item.sku || '');
    setCategoryInput(item.category);
    setUnitInput(item.unit);
    setStockInput(String(item.current_stock));
    setMinAlertInput(String(item.min_stock_alert));
    setLocationInput(item.location || '');
    setNotesInput(item.notes || '');
    setItemModalError(null);
    setShowItemModal(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setItemModalError(null);

    const trimmedName = nameInput.trim();
    if (!trimmedName) {
      setItemModalError('Item name is required.');
      return;
    }

    const stockVal = stockInput.trim() === '' ? 0 : Number(stockInput);
    if (!Number.isFinite(stockVal) || stockVal < 0) {
      setItemModalError('Stock quantity must be 0 or greater.');
      return;
    }

    const minAlertVal = minAlertInput.trim() === '' ? 0 : Number(minAlertInput);
    if (!Number.isFinite(minAlertVal) || minAlertVal < 0) {
      setItemModalError('Min alert level must be 0 or greater.');
      return;
    }

    setSaving(true);
    try {
      const res = await onMutate('upsertItem', {
        item: {
          item_id: editingItem?.item_id,
          name: trimmedName,
          sku: skuInput.trim(),
          category: categoryInput.trim() || 'General Supplies',
          unit: unitInput.trim() || 'pcs',
          current_stock: stockVal,
          min_stock_alert: minAlertVal,
          location: locationInput.trim(),
          default_unit_cost: editingItem?.default_unit_cost,
          notes: notesInput.trim(),
          active_status: editingItem?.active_status || 'Active',
        },
      });
      if (!res.ok) {
        setItemModalError(res.message);
        return;
      }
      onToast('success', res.message);
      setShowItemModal(false);
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreItem = async (item: StoreItemRecord) => {
    setSaving(true);
    try {
      const res = await onMutate('upsertItem', {
        item: {
          ...item,
          active_status: 'Active',
        },
      });
      if (!res.ok) {
        onToast('error', res.message);
        return;
      }
      onToast('success', `Restored "${item.name}" to active inventory.`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdjustModalError(null);
    if (!adjustItem) return;
    const delta = Number(adjustDelta);
    if (!Number.isFinite(delta) || delta === 0) {
      setAdjustModalError('Enter a positive or negative quantity (e.g. 5 or -2).');
      return;
    }
    if (roundStoreQty(adjustItem.current_stock + delta) < 0) {
      setAdjustModalError(
        `Stock cannot go below 0 (current balance: ${adjustItem.current_stock} ${adjustItem.unit}).`
      );
      return;
    }
    if (!adjustReason.trim()) {
      setAdjustModalError('Enter or tap a reason for this adjustment.');
      return;
    }
    setSaving(true);
    try {
      const res = await onMutate('adjustStock', {
        item_id: adjustItem.item_id,
        change_qty: delta,
        reference_note: adjustReason.trim(),
      });
      if (!res.ok) {
        setAdjustModalError(res.message);
        return;
      }
      onToast('success', res.message);
      setAdjustItem(null);
      setAdjustDelta('');
      setAdjustReason('');
      setAdjustModalError(null);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      const res = await onMutate('deleteItem', {
        item_id: deleteTarget.item_id,
      });
      if (!res.ok) {
        onToast('error', res.message);
        return;
      }
      onToast('success', res.message);
      setDeleteTarget(null);
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildStoreInventoryCsv(filteredItems);
    downloadTextFile(
      `school-store-inventory-${new Date().toISOString().slice(0, 10)}.csv`,
      `\uFEFF${csv}`,
      'text/csv;charset=utf-8'
    );
    onToast('success', `Exported ${filteredItems.length} item${filteredItems.length === 1 ? '' : 's'} to CSV.`);
  };

  const handleExportPdf = async () => {
    setExportBusy('pdf');
    try {
      const filename = await exportStoreInventoryPdf(db, filteredItems);
      onToast('success', `Downloaded PDF: ${filename}`);
    } catch {
      onToast('error', 'Unable to generate Store Inventory PDF right now.');
    } finally {
      setExportBusy(null);
    }
  };

  const handleExportExcel = async () => {
    setExportBusy('xlsx');
    try {
      const res = await downloadStoreExcelReport(authToken, 'Inventory');
      onToast(res.ok ? 'success' : 'error', res.message);
    } finally {
      setExportBusy(null);
    }
  };

  const targetHasHistory = useMemo(
    () =>
      deleteTarget ? db.transactions.some((t) => t.item_id === deleteTarget.item_id) : false,
    [deleteTarget, db.transactions]
  );

  const adjustPreviewBalance = useMemo(() => {
    if (!adjustItem || !adjustDelta.trim()) return null;
    const d = Number(adjustDelta);
    if (!Number.isFinite(d) || d === 0) return null;
    return roundStoreQty(adjustItem.current_stock + d);
  }, [adjustItem, adjustDelta]);

  const hasFilters =
    Boolean(search.trim()) ||
    selectedCategory !== 'ALL' ||
    stockFilter !== 'all';

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="flex items-start sm:items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold font-display text-zinc-950 tracking-tight">
            Store Inventory
          </h1>
          <p className="text-sm text-zinc-500 mt-0.5 tabular-nums">
            Track stock balances, low-stock alerts, and rack locations.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div ref={exportMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setShowExportMenu((prev) => !prev)}
              disabled={exportBusy !== null || (db.items.length === 0 && filteredItems.length === 0)}
              aria-haspopup="menu"
              aria-expanded={showExportMenu}
              title="Download Inventory Report"
              className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            >
              {exportBusy !== null ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-500" />
              ) : (
                <Download className="w-3.5 h-3.5 text-zinc-500" />
              )}
              <span>Download</span>
              <ChevronDown className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${showExportMenu ? 'rotate-180' : ''}`} />
            </button>

            {showExportMenu && (
              <div
                role="menu"
                aria-label="Download inventory formats"
                className="absolute right-0 mt-1.5 w-44 bg-white border border-slate-200/90 rounded-xl shadow-[0_10px_28px_-10px_rgba(15,23,42,0.16)] py-1 z-30"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={exportBusy !== null || filteredItems.length === 0}
                  onClick={() => {
                    setShowExportMenu(false);
                    void handleExportPdf();
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950 flex items-center gap-2 disabled:opacity-45 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-500" />
                  <span>PDF (.pdf)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={exportBusy !== null || db.items.length === 0}
                  onClick={() => {
                    setShowExportMenu(false);
                    void handleExportExcel();
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950 flex items-center gap-2 disabled:opacity-45 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500" />
                  <span>Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={filteredItems.length === 0}
                  onClick={() => {
                    setShowExportMenu(false);
                    handleExportCsv();
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950 flex items-center gap-2 disabled:opacity-45 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" />
                  <span>CSV (.csv)</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            aria-label="Add Item"
            title="Add Item"
            className="h-9 w-9 text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.25]" />
          </button>
        </div>
      </div>

      {/* Compact Single-Row Summary Filter Bar */}
      <div className="bg-white border border-slate-200/80 rounded-2xl grid grid-cols-3 divide-x divide-slate-100 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <button
          type="button"
          onClick={() => setStockFilter('all')}
          className={`px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
            stockFilter === 'all' ? 'bg-[#F8FAFB] text-slate-900' : 'text-slate-500 hover:bg-[#F8FAFB]/70'
          }`}
        >
          <span className="text-xs font-medium truncate">Active items</span>
          <span className="text-base sm:text-lg font-semibold font-mono text-slate-900 tabular-nums leading-none shrink-0">
            {summary.activeCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStockFilter((prev) => (prev === 'low' ? 'all' : 'low'))}
          className={`px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
            stockFilter === 'low' ? 'bg-[#ECF8F1] text-[#14593C]' : 'text-slate-500 hover:bg-[#F8FAFB]/70'
          }`}
        >
          <span className="text-xs font-medium truncate">Low stock</span>
          <span
            className={`text-base sm:text-lg font-semibold font-mono tabular-nums leading-none shrink-0 ${
              summary.lowStockCount > 0 ? 'text-[#14593C]' : 'text-slate-900'
            }`}
          >
            {summary.lowStockCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStockFilter((prev) => (prev === 'out' ? 'all' : 'out'))}
          className={`px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
            stockFilter === 'out' ? 'bg-rose-50/80 text-rose-800' : 'text-slate-500 hover:bg-[#F8FAFB]/70'
          }`}
        >
          <span className="text-xs font-medium truncate">Out of stock</span>
          <span
            className={`text-base sm:text-lg font-semibold font-mono tabular-nums leading-none shrink-0 ${
              summary.outOfStockCount > 0 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {summary.outOfStockCount}
          </span>
        </button>
      </div>

      {/* Unified Single-Surface Register Card */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
        {/* Search, Sort & Toggle Bar */}
        <div className="px-4 py-3 border-b border-zinc-200/80 bg-zinc-50/50 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search items, code, category, rack..."
              className="w-full h-10 sm:h-9 pl-9 pr-9 text-xs bg-white border border-zinc-200/90 rounded-xl placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 transition-colors"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StoreSmartSelect
              ariaLabel="Sort inventory"
              searchable={false}
              size="sm"
              value={sortBy}
              onChange={(val) => setSortBy(val as InventorySortKey)}
              options={[
                { value: 'name', label: 'Sort: Name (A–Z)' },
                { value: 'stock_asc', label: 'Sort: Lowest stock' },
                { value: 'updated', label: 'Sort: Recently updated' },
              ]}
              className="min-w-[178px]"
            />

            {summary.archivedCount > 0 && (
              <button
                type="button"
                onClick={() => setShowArchived((prev) => !prev)}
                className={`h-9 px-3 text-xs font-medium rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                  showArchived
                    ? 'bg-zinc-900 border-zinc-900 text-white font-semibold'
                    : 'bg-white border-zinc-200/90 text-zinc-600 hover:text-zinc-950 hover:bg-zinc-50'
                }`}
              >
                Archived ({summary.archivedCount})
              </button>
            )}
          </div>
        </div>

        {/* Category Filter Strip */}
        <div className="px-4 py-2 border-b border-zinc-100 bg-white flex items-center gap-1 overflow-x-auto md:flex-wrap md:overflow-visible no-scrollbar">
          <button
            type="button"
            onClick={() => setSelectedCategory('ALL')}
            className={`px-2.5 py-1.5 text-xs rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
              selectedCategory === 'ALL'
                ? 'bg-zinc-100 text-zinc-950 font-semibold'
                : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-50 font-medium'
            }`}
          >
            All Categories
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-2.5 py-1.5 text-xs rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-zinc-100 text-zinc-950 font-semibold'
                  : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-50 font-medium'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Empty State */}
        {filteredItems.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-zinc-900 font-display">
              {db.items.length === 0
                ? 'Your School Store inventory is empty'
                : 'No items match your current filter'}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              {db.items.length === 0
                ? 'Add items here or receive your first stock delivery from Issue & Receive.'
                : 'Try clearing your search text or resetting filters.'}
            </p>
            {db.items.length === 0 ? (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-4 h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl cursor-pointer"
              >
                Add First Item
              </button>
            ) : hasFilters ? (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setSelectedCategory('ALL');
                  setStockFilter('all');
                }}
                className="mt-4 h-9 px-4 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 cursor-pointer"
              >
                Reset Filters
              </button>
            ) : null}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-200/80 bg-zinc-50/40 text-xs font-semibold text-zinc-500">
                    <th className="py-3 px-4">Item</th>
                    <th className="py-3 px-3">Category</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Stock Balance</th>
                    <th className="py-3 px-4">Location</th>
                    <th className="py-3 px-3">Updated</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 text-sm">
                  {filteredItems.map((item) => {
                    const archived = item.active_status === 'Archived';
                    const low = isStoreItemLowStock(item);
                    const out = item.current_stock <= 0;
                    return (
                      <tr
                        key={item.item_id}
                        className={`hover:bg-zinc-50/80 transition-colors ${
                          archived ? 'opacity-60' : ''
                        }`}
                      >
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-zinc-950">{item.name}</div>
                          <div className="text-xs text-zinc-500 tabular-nums mt-0.5">
                            {item.sku ? `${item.sku} · ` : ''}
                            Min alert {formatStoreNumber(item.min_stock_alert)} {item.unit}
                            {archived ? ' · Archived' : ''}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-zinc-600">{item.category}</td>
                        <td className="py-3.5 px-4 text-right align-middle whitespace-nowrap">
                          <div
                            className={`font-semibold tabular-nums leading-tight ${
                              archived
                                ? 'text-zinc-600'
                                : out
                                  ? 'text-rose-700'
                                  : low
                                    ? 'text-zinc-800'
                                    : 'text-zinc-950'
                            }`}
                          >
                            {formatStoreNumber(item.current_stock)} {item.unit}
                          </div>
                          {!archived && (out || low) && (
                            <div className="mt-1 inline-flex items-center justify-end gap-1.5">
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  out ? 'bg-rose-500' : 'bg-slate-400'
                                }`}
                                aria-hidden="true"
                              />
                              <span
                                className={`text-[11px] font-medium leading-none ${
                                  out ? 'text-rose-600' : 'text-slate-600'
                                }`}
                              >
                                {out ? 'Out' : 'Low'}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 align-middle text-zinc-600">{item.location || '—'}</td>
                        <td className="py-3.5 px-3 text-xs text-zinc-500 tabular-nums whitespace-nowrap">
                          {formatStoreDateOnly(item.updated_at)}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center justify-end gap-1">
                            {archived ? (
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => handleRestoreItem(item)}
                                className="h-8 px-2.5 text-xs font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200/80 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Restore
                              </button>
                            ) : (
                              <>
                                {!out && (
                                  <button
                                    type="button"
                                    onClick={() => onQuickIssueItem(item.item_id)}
                                    className="h-8 px-2.5 text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                    Issue
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onQuickReceiveItem(item.item_id)}
                                  className="h-8 px-2.5 text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <ArrowDownLeft className="w-3.5 h-3.5" />
                                  {out ? 'Restock' : 'Receive'}
                                </button>
                                <button
                                  type="button"
                                  title="Adjust stock count"
                                  aria-label={`Adjust stock for ${item.name}`}
                                  onClick={() => {
                                    setAdjustItem(item);
                                    setAdjustDelta('');
                                    setAdjustReason('');
                                    setAdjustModalError(null);
                                  }}
                                  className="w-8 h-8 flex items-center justify-center text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg cursor-pointer"
                                >
                                  <SlidersHorizontal className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              title="Edit item"
                              aria-label={`Edit ${item.name}`}
                              onClick={() => openEditModal(item)}
                              className="w-8 h-8 flex items-center justify-center text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Delete item"
                              aria-label={`Delete ${item.name}`}
                              onClick={() => setDeleteTarget(item)}
                              className="w-8 h-8 flex items-center justify-center text-zinc-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-zinc-100">
              {filteredItems.map((item) => {
                const archived = item.active_status === 'Archived';
                const low = isStoreItemLowStock(item);
                const out = item.current_stock <= 0;
                return (
                  <div
                    key={item.item_id}
                    className={`p-4 space-y-2.5 ${archived ? 'opacity-60' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-zinc-950 truncate">
                          {item.name}
                        </div>
                        <div className="text-xs text-zinc-500 mt-0.5">
                          {item.sku ? `${item.sku} · ` : ''}
                          {item.category}
                          {item.location ? ` · ${item.location}` : ''}
                          {archived ? ' · Archived' : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div
                          className={`text-sm font-semibold ${
                            out ? 'text-rose-700' : low ? 'text-zinc-700' : 'text-zinc-950'
                          }`}
                        >
                          {formatStoreNumber(item.current_stock)} {item.unit}
                        </div>
                        <div className="text-xs text-zinc-500">
                          min {formatStoreNumber(item.min_stock_alert)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1.5">
                        {archived ? (
                          <button
                            type="button"
                            onClick={() => handleRestoreItem(item)}
                            className="h-8 px-3 text-xs font-semibold text-zinc-800 bg-zinc-100 rounded-lg inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Restore
                          </button>
                        ) : (
                          <>
                            {!out && (
                              <button
                                type="button"
                                onClick={() => onQuickIssueItem(item.item_id)}
                                className="h-8 px-3 text-xs font-medium text-zinc-800 bg-zinc-100 rounded-lg inline-flex items-center gap-1"
                              >
                                <ArrowUpRight className="w-3.5 h-3.5" />
                                Issue
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onQuickReceiveItem(item.item_id)}
                              className="h-8 px-3 text-xs font-semibold text-zinc-800 bg-zinc-100 rounded-lg inline-flex items-center gap-1"
                            >
                              <ArrowDownLeft className="w-3.5 h-3.5" />
                              {out ? 'Restock' : 'Receive'}
                            </button>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        {!archived && (
                          <button
                            type="button"
                            aria-label="Adjust stock"
                            onClick={() => {
                              setAdjustItem(item);
                              setAdjustDelta('');
                              setAdjustReason('');
                              setAdjustModalError(null);
                            }}
                            className="p-2 text-zinc-500 hover:bg-zinc-100 rounded-lg"
                          >
                            <SlidersHorizontal className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label="Edit item"
                          onClick={() => openEditModal(item)}
                          className="p-2 text-zinc-500 hover:bg-zinc-100 rounded-lg"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label="Delete item"
                          onClick={() => setDeleteTarget(item)}
                          className="w-9 h-9 flex items-center justify-center text-zinc-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Item Modal */}
      {showItemModal && (
        <ModalDialog
          open
          onClose={() => {
            setShowItemModal(false);
            setItemModalError(null);
          }}
          title={editingItem ? 'Edit Store Item' : 'Add Store Item'}
          subtitle={
            editingItem
              ? 'Keep names, units, and alert levels consistent.'
              : 'Add a new item to your School Store catalog.'
          }
          maxWidthClass="max-w-lg"
        >
          <form onSubmit={handleSaveItem} noValidate className="space-y-3.5">
            {itemModalError && (
              <div
                role="alert"
                className="banner-enter px-3 py-2.5 bg-rose-50/90 border border-rose-200/80 rounded-xl flex items-start gap-2 text-xs text-rose-900"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{itemModalError}</span>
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
                  value={nameInput}
                  onChange={(e) => {
                    setNameInput(e.target.value);
                    if (itemModalError) setItemModalError(null);
                  }}
                  placeholder="e.g. A4 Copier Paper Ream"
                  className="w-full h-10 px-3.5 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Code / SKU</label>
                <input
                  type="text"
                  value={skuInput}
                  onChange={(e) => {
                    setSkuInput(e.target.value);
                    if (itemModalError) setItemModalError(null);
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
                  value={categoryInput}
                  onChange={setCategoryInput}
                  options={categories.map((c) => ({ value: c, label: c }))}
                  allowCustom
                  customLabelPrefix="Add category"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Unit</label>
                <StoreSmartSelect
                  ariaLabel="Unit"
                  value={unitInput}
                  onChange={setUnitInput}
                  options={units.map((u) => ({ value: u, label: u }))}
                  allowCustom
                  customLabelPrefix="Add unit"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  {editingItem ? 'Current Stock' : 'Opening Stock'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={stockInput}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    setStockInput(e.target.value);
                    if (itemModalError) setItemModalError(null);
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
                  value={minAlertInput}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    setMinAlertInput(e.target.value);
                    if (itemModalError) setItemModalError(null);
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
                value={locationInput}
                onChange={setLocationInput}
                options={locations.map((l) => ({ value: l, label: l }))}
                allowCustom
                clearable
                customLabelPrefix="Add location"
                placeholder="e.g. Rack B, Shelf 2"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">Notes (Optional)</label>
              <textarea
                rows={2}
                value={notesInput}
                onChange={(e) => setNotesInput(e.target.value)}
                placeholder="Brand preference, pack details, reorder vendor..."
                className="w-full px-3.5 py-2.5 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 resize-none transition-colors"
              />
            </div>

            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowItemModal(false);
                  setItemModalError(null);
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
                {saving ? 'Saving...' : editingItem ? 'Save Changes' : 'Add Item'}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}

      {/* Adjust Stock Modal with Live Preview & Quick Reasons */}
      {adjustItem && (
        <ModalDialog
          open
          onClose={() => {
            setAdjustItem(null);
            setAdjustModalError(null);
          }}
          title="Adjust Stock Count"
          subtitle={`${adjustItem.name} · Current balance: ${formatStoreNumber(adjustItem.current_stock)} ${adjustItem.unit}`}
          maxWidthClass="max-w-sm"
        >
          <form onSubmit={handleSaveAdjust} noValidate className="space-y-4">
            {adjustModalError && (
              <div
                role="alert"
                className="banner-enter px-3 py-2.5 bg-rose-50/90 border border-rose-200/80 rounded-xl flex items-start gap-2 text-xs text-rose-900"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{adjustModalError}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Quantity Change (use - to subtract)
              </label>
              <input
                type="number"
                step="any"
                autoFocus
                required
                value={adjustDelta}
                onChange={(e) => {
                  setAdjustDelta(e.target.value);
                  if (adjustModalError) setAdjustModalError(null);
                }}
                placeholder="e.g. -2 or 10"
                className="w-full h-10 px-3.5 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              {adjustPreviewBalance !== null && (
                <div
                  className={`mt-1.5 text-xs font-medium tabular-nums ${
                    adjustPreviewBalance < 0 ? 'text-rose-600' : 'text-zinc-950'
                  }`}
                >
                  New balance: {formatStoreNumber(adjustPreviewBalance)} {adjustItem.unit}
                  {adjustPreviewBalance < 0 ? ' (cannot be negative)' : ''}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Reason <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={adjustReason}
                onChange={(e) => {
                  setAdjustReason(e.target.value);
                  if (adjustModalError) setAdjustModalError(null);
                }}
                placeholder="Select a quick reason or type..."
                className="w-full h-10 px-3.5 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 transition-colors"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {ADJUST_REASON_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setAdjustReason(chip)}
                    className={`px-2.5 py-1 text-xs rounded-md cursor-pointer transition-colors ${
                      adjustReason === chip
                        ? 'bg-zinc-900 text-white font-medium'
                        : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 hover:text-zinc-950'
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjustItem(null)}
                className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || (adjustPreviewBalance !== null && adjustPreviewBalance < 0)}
                className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Applying...' : 'Apply Adjustment'}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}

      {/* Delete Item Confirmation Modal */}
      {deleteTarget && (
        <ModalDialog
          open
          onClose={() => setDeleteTarget(null)}
          title="Delete Store Item?"
          subtitle={deleteTarget.name}
          maxWidthClass="max-w-sm"
        >
          <p className="text-xs text-zinc-600 leading-relaxed">
            {targetHasHistory
              ? 'This removes the item from Inventory and dropdowns. All previous stock history and reports for this item will stay intact.'
              : 'This item has no stock history and will be permanently removed from Inventory.'}
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleDeleteConfirm}
              className="h-9 px-4 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Deleting...' : 'Delete Item'}
            </button>
          </div>
        </ModalDialog>
      )}
    </div>
  );
};

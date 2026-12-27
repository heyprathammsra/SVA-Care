import React, { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Pencil,
  Trash2,
  ArrowUpRight,
  ArrowDownLeft,
  Download,
  SlidersHorizontal,
  X,
  RotateCcw,
} from 'lucide-react';
import {
  buildStoreInventoryCsv,
  downloadTextFile,
  formatStoreCurrency,
  formatStoreDateOnly,
  formatStoreNumber,
  isStoreItemLowStock,
  roundStoreMoney,
  roundStoreQty,
  type StoreDatabase,
  type StoreItemRecord,
} from '../utils/storeLogic';
import { StoreSmartSelect } from './StoreSmartSelect';
import { ModalDialog } from './ModalDialog';

interface StoreInventoryTabProps {
  db: StoreDatabase;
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
  initialLowStockOnly = false,
  onMutate,
  onQuickIssueItem,
  onQuickReceiveItem,
  onToast,
}) => {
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
  const [costInput, setCostInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [saving, setSaving] = useState(false);

  const [adjustItem, setAdjustItem] = useState<StoreItemRecord | null>(null);
  const [adjustDelta, setAdjustDelta] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<StoreItemRecord | null>(null);

  const currency = db.settings.currency_symbol || '₹';

  const summary = useMemo(() => {
    const active = db.items.filter((i) => i.active_status !== 'Archived');
    const archivedCount = db.items.length - active.length;
    const lowStockCount = active.filter((i) => isStoreItemLowStock(i)).length;
    const outOfStockCount = active.filter((i) => i.current_stock <= 0).length;
    const totalValue = active.reduce((acc, i) => {
      if (i.default_unit_cost !== undefined && i.current_stock > 0) {
        return acc + i.current_stock * i.default_unit_cost;
      }
      return acc;
    }, 0);
    return {
      activeCount: active.length,
      archivedCount,
      lowStockCount,
      outOfStockCount,
      totalValue: roundStoreMoney(totalValue),
    };
  }, [db.items]);

  const categories = useMemo(() => {
    const set = new Set<string>(db.settings.categories);
    for (const item of db.items) set.add(item.category);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [db.settings.categories, db.items]);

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
        const hay = `${item.name} ${item.sku || ''} ${item.category} ${item.location || ''} ${item.notes || ''}`.toLowerCase();
        return hay.includes(q);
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
    setCostInput('');
    setNotesInput('');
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
    setCostInput(item.default_unit_cost !== undefined ? String(item.default_unit_cost) : '');
    setNotesInput(item.notes || '');
    setShowItemModal(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim()) {
      onToast('error', 'Item name is required.');
      return;
    }
    setSaving(true);
    try {
      const res = await onMutate('upsertItem', {
        item: {
          item_id: editingItem?.item_id,
          name: nameInput.trim(),
          sku: skuInput.trim(),
          category: categoryInput.trim() || 'General Supplies',
          unit: unitInput.trim() || 'pcs',
          current_stock: Number(stockInput || 0),
          min_stock_alert: Number(minAlertInput || 0),
          location: locationInput.trim(),
          default_unit_cost: costInput.trim() !== '' ? Number(costInput) : undefined,
          notes: notesInput.trim(),
          active_status: editingItem?.active_status || 'Active',
        },
      });
      if (!res.ok) {
        onToast('error', res.message);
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
    if (!adjustItem) return;
    const delta = Number(adjustDelta);
    if (!Number.isFinite(delta) || delta === 0) {
      onToast('error', 'Enter a positive or negative quantity (e.g. 5 or -2).');
      return;
    }
    if (roundStoreQty(adjustItem.current_stock + delta) < 0) {
      onToast('error', `Stock cannot go below 0 (current balance: ${adjustItem.current_stock} ${adjustItem.unit}).`);
      return;
    }
    if (!adjustReason.trim()) {
      onToast('error', 'Enter or tap a reason for this adjustment.');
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
        onToast('error', res.message);
        return;
      }
      onToast('success', res.message);
      setAdjustItem(null);
      setAdjustDelta('');
      setAdjustReason('');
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
        forceDelete: false,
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
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold font-display text-zinc-950 tracking-tight">
            Store Inventory
          </h1>
          <p className="text-sm text-zinc-500 mt-0.5 tabular-nums">
            Track stock balances, low-stock alerts, racks, and last purchase cost.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredItems.length === 0}
            className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-zinc-400" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.25]" />
            Add Item
          </button>
        </div>
      </div>

      {/* Single-Surface Summary Strip */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-x divide-zinc-100 overflow-hidden">
        <button
          type="button"
          onClick={() => setStockFilter('all')}
          className={`p-4 text-left transition-colors cursor-pointer ${
            stockFilter === 'all' ? 'bg-zinc-50/80' : 'hover:bg-zinc-50/60'
          }`}
        >
          <div className="text-xs font-medium text-zinc-500">Active items</div>
          <div className="text-2xl font-semibold text-zinc-950 tabular-nums mt-1 leading-none">
            {summary.activeCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStockFilter((prev) => (prev === 'low' ? 'all' : 'low'))}
          className={`p-4 text-left transition-colors cursor-pointer ${
            stockFilter === 'low' ? 'bg-amber-50/70' : 'hover:bg-zinc-50/60'
          }`}
        >
          <div className="text-xs font-medium text-zinc-500">Low stock</div>
          <div
            className={`text-2xl font-semibold tabular-nums mt-1 leading-none ${
              summary.lowStockCount > 0 ? 'text-amber-700' : 'text-zinc-950'
            }`}
          >
            {summary.lowStockCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStockFilter((prev) => (prev === 'out' ? 'all' : 'out'))}
          className={`p-4 text-left transition-colors cursor-pointer ${
            stockFilter === 'out' ? 'bg-rose-50/70' : 'hover:bg-zinc-50/60'
          }`}
        >
          <div className="text-xs font-medium text-zinc-500">Out of stock</div>
          <div
            className={`text-2xl font-semibold tabular-nums mt-1 leading-none ${
              summary.outOfStockCount > 0 ? 'text-rose-700' : 'text-zinc-950'
            }`}
          >
            {summary.outOfStockCount}
          </div>
        </button>

        <div className="p-4">
          <div className="text-xs font-medium text-zinc-500">Purchase value</div>
          <div className="text-2xl font-semibold text-zinc-950 tabular-nums mt-1 leading-none truncate">
            {formatStoreCurrency(summary.totalValue, currency)}
          </div>
        </div>
      </div>

      {/* Unified Single-Surface Register Card */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
        {/* Search, Sort & Toggle Bar */}
        <div className="px-4 py-3 border-b border-zinc-200/80 bg-zinc-50/50 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search items, code, rack..."
              className="w-full h-9 pl-9 pr-8 text-xs bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 transition-colors"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Sort inventory"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as InventorySortKey)}
              className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 cursor-pointer"
            >
              <option value="name">Sort: Name (A–Z)</option>
              <option value="stock_asc">Sort: Lowest stock</option>
              <option value="updated">Sort: Recently updated</option>
            </select>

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
        <div className="px-4 py-2 border-b border-zinc-100 bg-white flex items-center gap-1 overflow-x-auto no-scrollbar">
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
                    <th className="py-3 px-3 text-right">Stock Balance</th>
                    <th className="py-3 px-3">Location</th>
                    <th className="py-3 px-3 text-right">Last Cost</th>
                    <th className="py-3 px-3">Updated</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 text-sm">
                  {filteredItems.map((item) => {
                    const archived = item.active_status === 'Archived';
                    const low = isStoreItemLowStock(item);
                    const out = item.current_stock <= 0;
                    const ratio =
                      item.min_stock_alert > 0
                        ? Math.min(100, Math.round((item.current_stock / (item.min_stock_alert * 2)) * 100))
                        : out
                          ? 0
                          : 100;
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
                        <td className="py-3.5 px-3 text-right whitespace-nowrap">
                          <div
                            className={`font-semibold tabular-nums ${
                              archived
                                ? 'text-zinc-600'
                                : out
                                  ? 'text-rose-700'
                                  : low
                                    ? 'text-amber-700'
                                    : 'text-zinc-950'
                            }`}
                          >
                            {formatStoreNumber(item.current_stock)} {item.unit}
                          </div>
                          {!archived && (
                            <div className="mt-1 flex items-center justify-end gap-1.5">
                              <span
                                className={`text-xs font-medium ${
                                  out ? 'text-rose-600' : low ? 'text-amber-700' : 'text-zinc-400'
                                }`}
                              >
                                {out ? 'Out' : low ? 'Low' : 'Healthy'}
                              </span>
                              <div className="w-14 h-1 rounded-full bg-zinc-100 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    out
                                      ? 'bg-rose-500'
                                      : low
                                        ? 'bg-amber-500'
                                        : 'bg-teal-600'
                                  }`}
                                  style={{ width: `${Math.max(out ? 0 : 8, ratio)}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-zinc-600">{item.location || '—'}</td>
                        <td className="py-3.5 px-3 text-right text-zinc-600 tabular-nums whitespace-nowrap">
                          {item.default_unit_cost !== undefined
                            ? formatStoreCurrency(item.default_unit_cost, currency)
                            : '—'}
                        </td>
                        <td className="py-3.5 px-3 text-xs text-zinc-400 tabular-nums whitespace-nowrap">
                          {formatStoreDateOnly(item.updated_at)}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center justify-end gap-1">
                            {archived ? (
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => handleRestoreItem(item)}
                                className="h-8 px-2.5 text-xs font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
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
                                  className="h-8 px-2.5 text-xs font-medium text-teal-700 hover:text-teal-900 hover:bg-teal-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <ArrowDownLeft className="w-3.5 h-3.5" />
                                  {out ? 'Restock' : 'Receive'}
                                </button>
                                <button
                                  type="button"
                                  title="Adjust stock count"
                                  onClick={() => {
                                    setAdjustItem(item);
                                    setAdjustDelta('');
                                    setAdjustReason('');
                                  }}
                                  className="p-1.5 text-zinc-400 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg cursor-pointer"
                                >
                                  <SlidersHorizontal className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              title="Edit item"
                              onClick={() => openEditModal(item)}
                              className="p-1.5 text-zinc-400 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Archive or delete item"
                              onClick={() => setDeleteTarget(item)}
                              className="p-1.5 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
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
                          {item.category}
                          {item.location ? ` · ${item.location}` : ''}
                          {archived ? ' · Archived' : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div
                          className={`text-sm font-semibold ${
                            out ? 'text-rose-700' : low ? 'text-amber-700' : 'text-zinc-950'
                          }`}
                        >
                          {formatStoreNumber(item.current_stock)} {item.unit}
                        </div>
                        <div className="text-xs text-zinc-400">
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
                            className="h-8 px-3 text-xs font-semibold text-teal-700 bg-teal-50 rounded-lg inline-flex items-center gap-1"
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
                              className="h-8 px-3 text-xs font-semibold text-teal-700 bg-teal-50 rounded-lg inline-flex items-center gap-1"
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
                          aria-label="Archive or delete"
                          onClick={() => setDeleteTarget(item)}
                          className="p-2 text-zinc-400 hover:text-rose-600 rounded-lg"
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
          onClose={() => setShowItemModal(false)}
          title={editingItem ? 'Edit Store Item' : 'Add Store Item'}
          subtitle="Keep item names, units, and alert levels consistent for quick issuing."
          maxWidthClass="max-w-lg"
        >
          <form onSubmit={handleSaveItem} className="space-y-3.5">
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
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="e.g. A4 Copier Paper Ream"
                  className="w-full h-10 px-3.5 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Code / SKU</label>
                <input
                  type="text"
                  value={skuInput}
                  onChange={(e) => setSkuInput(e.target.value)}
                  placeholder="Opt"
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Category</label>
                <StoreSmartSelect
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
                  value={unitInput}
                  onChange={setUnitInput}
                  options={db.settings.units.map((u) => ({ value: u, label: u }))}
                  allowCustom
                  customLabelPrefix="Add unit"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  {editingItem ? 'Current Stock' : 'Opening Stock'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={stockInput}
                  onChange={(e) => setStockInput(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Min Alert</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={minAlertInput}
                  onChange={(e) => setMinAlertInput(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Cost ({currency})
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={costInput}
                  onChange={(e) => setCostInput(e.target.value)}
                  placeholder="Opt"
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Location / Rack (Optional)
              </label>
              <StoreSmartSelect
                value={locationInput}
                onChange={setLocationInput}
                options={db.settings.locations.map((l) => ({ value: l, label: l }))}
                allowCustom
                clearable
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
                onClick={() => setShowItemModal(false)}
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
          onClose={() => setAdjustItem(null)}
          title="Adjust Stock Count"
          subtitle={`${adjustItem.name} · Current balance: ${formatStoreNumber(adjustItem.current_stock)} ${adjustItem.unit}`}
          maxWidthClass="max-w-sm"
        >
          <form onSubmit={handleSaveAdjust} className="space-y-4">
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
                onChange={(e) => setAdjustDelta(e.target.value)}
                placeholder="e.g. -2 or 10"
                className="w-full h-10 px-3.5 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
              />
              {adjustPreviewBalance !== null && (
                <div
                  className={`mt-1.5 text-xs font-medium tabular-nums ${
                    adjustPreviewBalance < 0 ? 'text-rose-600' : 'text-teal-700'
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
                onChange={(e) => setAdjustReason(e.target.value)}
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

      {/* Delete / Archive Confirmation Modal */}
      {deleteTarget && (
        <ModalDialog
          open
          onClose={() => setDeleteTarget(null)}
          title={targetHasHistory ? 'Archive Store Item?' : 'Delete Store Item?'}
          subtitle={deleteTarget.name}
          maxWidthClass="max-w-sm"
        >
          <p className="text-xs text-zinc-600 leading-relaxed">
            {targetHasHistory
              ? 'This item has past stock history. Archiving hides it from active issue dropdowns while keeping past slips intact. You can restore it anytime from Archived.'
              : 'This item has no stock history and will be removed permanently.'}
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
              {saving ? 'Processing...' : targetHasHistory ? 'Archive Item' : 'Delete Item'}
            </button>
          </div>
        </ModalDialog>
      )}
    </div>
  );
};

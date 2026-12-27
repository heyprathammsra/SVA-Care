import React, { useMemo, useState } from 'react';
import {
  Search,
  Download,
  RotateCcw,
  Printer,
  X,
  ArrowUpRight,
  ArrowDownLeft,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
} from 'lucide-react';
import {
  buildStoreLedgerCsv,
  downloadTextFile,
  formatStoreCurrency,
  formatStoreDateTime,
  formatStoreNumber,
  getStoreTxnLabel,
  roundStoreMoney,
  type StoreDatabase,
  type StoreTransactionRecord,
  type StoreTransactionType,
} from '../utils/storeLogic';
import { ModalDialog } from './ModalDialog';

interface StoreLedgerTabProps {
  db: StoreDatabase;
  onMutate: (
    action: string,
    payload: Record<string, unknown>
  ) => Promise<{ ok: boolean; message: string }>;
  onOpenSlip: (slipId: string) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}

interface SlipGroup {
  slip_id: string;
  type: StoreTransactionType;
  datetime: string;
  party: string;
  submeta: string;
  recorded_by: string;
  totalValue: number;
  allReversed: boolean;
  txns: StoreTransactionRecord[];
}

export const StoreLedgerTab: React.FC<StoreLedgerTabProps> = ({
  db,
  onMutate,
  onOpenSlip,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | StoreTransactionType>('all');
  const [monthFilter, setMonthFilter] = useState('');
  const [viewMode, setViewMode] = useState<'slips' | 'lines'>('slips');
  const [expandedSlips, setExpandedSlips] = useState<Set<string>>(() => new Set());
  const [reverseTarget, setReverseTarget] = useState<StoreTransactionRecord | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reversing, setReversing] = useState(false);

  const currency = db.settings.currency_symbol || '₹';

  const filteredTxns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.transactions.filter((txn) => {
      if (typeFilter !== 'all' && txn.type !== typeFilter) return false;
      if (monthFilter) {
        const dt = String(txn.txn_datetime || txn.created_at || '').slice(0, 7);
        if (dt !== monthFilter) return false;
      }
      if (q) {
        const hay = `${txn.item_name} ${txn.staff_name || ''} ${txn.department || ''} ${txn.vendor_name || ''} ${txn.bill_number || ''} ${txn.reference_note || ''} ${txn.slip_id} ${txn.recorded_by}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [db.transactions, search, typeFilter, monthFilter]);

  const slipGroups = useMemo<SlipGroup[]>(() => {
    const map = new Map<string, StoreTransactionRecord[]>();
    for (const txn of filteredTxns) {
      const existing = map.get(txn.slip_id);
      if (existing) existing.push(txn);
      else map.set(txn.slip_id, [txn]);
    }
    return Array.from(map.entries()).map(([slip_id, txns]) => {
      const primary = txns.find((t) => !t.is_reversal) || txns[0];
      const party =
        primary.staff_name ||
        primary.vendor_name ||
        (primary.type === 'adjustment' ? 'Stock Adjustment' : 'Direct Stock Entry');
      const parts: string[] = [];
      if (primary.department) parts.push(primary.department);
      if (primary.bill_number) parts.push(`Bill ${primary.bill_number}`);
      if (primary.reference_note && txns.length === 1) parts.push(primary.reference_note);
      const totalValue =
        primary.type === 'receive_goods'
          ? roundStoreMoney(
              txns.reduce((sum, t) => sum + (t.is_reversal ? 0 : Number(t.line_total || 0)), 0)
            )
          : 0;
      const nonReversal = txns.filter((t) => !t.is_reversal);
      const allReversed =
        nonReversal.length > 0 && nonReversal.every((t) => Boolean(t.reversed_by_txn_id));
      return {
        slip_id,
        type: primary.type,
        datetime: primary.txn_datetime || primary.created_at,
        party,
        submeta: parts.join(' · '),
        recorded_by: primary.recorded_by,
        totalValue,
        allReversed,
        txns,
      };
    });
  }, [filteredTxns]);

  const filterStats = useMemo(() => {
    let issued = 0;
    let received = 0;
    for (const t of filteredTxns) {
      if (t.is_reversal) continue;
      if (t.type === 'issue_staff') issued += 1;
      if (t.type === 'receive_goods') received += 1;
    }
    return { issued, received };
  }, [filteredTxns]);

  const toggleExpand = (slipId: string) => {
    setExpandedSlips((prev) => {
      const next = new Set(prev);
      if (next.has(slipId)) next.delete(slipId);
      else next.add(slipId);
      return next;
    });
  };

  const handleExportCsv = () => {
    const csv = buildStoreLedgerCsv(filteredTxns);
    downloadTextFile(
      `school-store-ledger-${monthFilter || new Date().toISOString().slice(0, 10)}.csv`,
      `\uFEFF${csv}`,
      'text/csv;charset=utf-8'
    );
    onToast('success', `Exported ${filteredTxns.length} ledger row${filteredTxns.length === 1 ? '' : 's'} to CSV.`);
  };

  const handleConfirmReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    setReversing(true);
    try {
      const res = await onMutate('reverseTransaction', {
        txn_id: reverseTarget.txn_id,
        reason: reverseReason.trim() || 'Reversed from Stock History',
      });
      if (!res.ok) {
        onToast('error', res.message);
        return;
      }
      onToast('success', res.message);
      setReverseTarget(null);
      setReverseReason('');
    } finally {
      setReversing(false);
    }
  };

  const renderTypeIcon = (type: StoreTransactionType) => {
    if (type === 'receive_goods') {
      return (
        <span className="w-7 h-7 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
          <ArrowDownLeft className="w-3.5 h-3.5" />
        </span>
      );
    }
    if (type === 'adjustment') {
      return (
        <span className="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
          <SlidersHorizontal className="w-3.5 h-3.5" />
        </span>
      );
    }
    return (
      <span className="w-7 h-7 rounded-lg bg-zinc-100 text-zinc-700 flex items-center justify-center shrink-0">
        <ArrowUpRight className="w-3.5 h-3.5" />
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold font-display text-zinc-950 tracking-tight">
            Stock History
          </h1>
          <p className="text-sm text-zinc-500 mt-0.5 tabular-nums">
            {slipGroups.length} slip{slipGroups.length === 1 ? '' : 's'} · {filterStats.issued} issued ·{' '}
            {filterStats.received} received
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center gap-1 p-1 bg-zinc-200/60 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('slips')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all cursor-pointer ${
                viewMode === 'slips'
                  ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              By Slip
            </button>
            <button
              type="button"
              onClick={() => setViewMode('lines')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all cursor-pointer ${
                viewMode === 'lines'
                  ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              All Lines
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredTxns.length === 0}
            className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-zinc-400" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Unified Single-Surface Workspace Card */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
        {/* Integrated Filter Strip */}
        <div className="px-4 py-3 border-b border-zinc-200/80 bg-zinc-50/50 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search item, staff, vendor, bill, slip ID..."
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
            <div className="inline-flex items-center gap-1 p-1 bg-zinc-200/60 rounded-xl">
              {(
                [
                  { key: 'all', label: 'All' },
                  { key: 'issue_staff', label: 'Issued' },
                  { key: 'receive_goods', label: 'Received' },
                  { key: 'adjustment', label: 'Adjusted' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setTypeFilter(opt.key)}
                  className={`px-3 py-1 text-xs font-medium rounded-lg transition-all cursor-pointer ${
                    typeFilter === opt.key
                      ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                      : 'text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <input
              type="month"
              aria-label="Filter by month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums"
            />
            {monthFilter && (
              <button
                type="button"
                onClick={() => setMonthFilter('')}
                className="text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
              >
                Clear month
              </button>
            )}
          </div>
        </div>

        {/* Empty State */}
        {filteredTxns.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-zinc-900 font-display">
              No stock movements found
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              {db.transactions.length === 0
                ? 'Every staff issue, goods receipt, and manual adjustment appears here automatically.'
                : 'Adjust your search or month filter to see more records.'}
            </p>
          </div>
        ) : viewMode === 'slips' ? (
          /* GROUPED BY SLIP VIEW (default, human-friendly) */
          <div className="divide-y divide-zinc-100">
            {slipGroups.map((group) => {
              const isExpanded = expandedSlips.has(group.slip_id);
              const primaryItem = group.txns[0];
              const summaryLine =
                group.txns.length === 1
                  ? `${primaryItem.item_name} (${primaryItem.change_qty > 0 ? '+' : ''}${formatStoreNumber(primaryItem.change_qty)} ${primaryItem.item_unit})`
                  : `${group.txns.filter((t) => !t.is_reversal).length} items: ${group.txns
                      .filter((t) => !t.is_reversal)
                      .slice(0, 3)
                      .map((t) => t.item_name)
                      .join(', ')}${group.txns.filter((t) => !t.is_reversal).length > 3 ? '…' : ''}`;

              return (
                <div key={group.slip_id} className={group.allReversed ? 'opacity-60' : ''}>
                  <div className="px-4 sm:px-5 py-3.5 hover:bg-zinc-50/70 transition-colors flex items-start sm:items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => toggleExpand(group.slip_id)}
                      className="flex items-start gap-3 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      {renderTypeIcon(group.type)}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-sm font-semibold text-zinc-950 truncate">
                            {group.party}
                          </span>
                          <span
                            className={`text-xs font-medium ${
                              group.type === 'receive_goods'
                                ? 'text-teal-700'
                                : group.type === 'adjustment'
                                  ? 'text-amber-700'
                                  : 'text-zinc-500'
                            }`}
                          >
                            {getStoreTxnLabel(group.type)}
                          </span>
                          {group.allReversed && (
                            <span className="text-xs font-medium text-rose-600">Reversed</span>
                          )}
                        </div>
                        <div className="text-sm text-zinc-700 truncate mt-0.5">{summaryLine}</div>
                        <div className="text-xs text-zinc-400 tabular-nums mt-0.5">
                          {formatStoreDateTime(group.datetime)}
                          {group.submeta ? ` · ${group.submeta}` : ''}
                          {' · '}
                          {group.slip_id}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      {group.type === 'receive_goods' && group.totalValue > 0 && (
                        <span className="hidden sm:inline text-sm font-semibold text-zinc-900 tabular-nums mr-1">
                          {formatStoreCurrency(group.totalValue, currency)}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenSlip(group.slip_id)}
                        className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5 text-zinc-400" />
                        <span className="hidden sm:inline">Slip</span>
                      </button>
                      <button
                        type="button"
                        aria-label={isExpanded ? 'Collapse slip items' : 'Expand slip items'}
                        onClick={() => toggleExpand(group.slip_id)}
                        className="w-8 h-8 flex items-center justify-center text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg cursor-pointer"
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="px-4 sm:pl-14 sm:pr-5 pb-3.5 bg-zinc-50/40 border-t border-zinc-100 divide-y divide-zinc-100">
                      {group.txns.map((txn) => (
                        <div
                          key={txn.txn_id}
                          className={`py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm ${
                            txn.reversed_by_txn_id ? 'opacity-55' : ''
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-zinc-900">
                              {txn.item_name}
                              {txn.is_reversal && (
                                <span className="text-amber-700 font-normal"> · Reversal</span>
                              )}
                              {txn.reversed_by_txn_id && (
                                <span className="text-rose-600 font-normal"> · Reversed</span>
                              )}
                            </div>
                            {txn.reference_note && (
                              <div className="text-xs text-zinc-500 mt-0.5 truncate">
                                {txn.reference_note}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-4 shrink-0 tabular-nums">
                            <span
                              className={`font-semibold ${
                                txn.change_qty > 0 ? 'text-teal-700' : 'text-zinc-950'
                              }`}
                            >
                              {txn.change_qty > 0 ? '+' : ''}
                              {formatStoreNumber(txn.change_qty)} {txn.item_unit}
                            </span>
                            <span className="text-xs text-zinc-400">
                              Bal {formatStoreNumber(txn.balance_after)}
                            </span>
                            {!txn.is_reversal && !txn.reversed_by_txn_id && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReverseTarget(txn);
                                  setReverseReason('');
                                }}
                                className="text-xs font-medium text-rose-600 hover:underline cursor-pointer"
                              >
                                Reverse
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          /* ALL LINES AUDIT TABLE VIEW */
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200/80 bg-zinc-50/40 text-xs font-semibold text-zinc-500">
                  <th className="py-3 px-4">Date &amp; Time</th>
                  <th className="py-3 px-3">Type</th>
                  <th className="py-3 px-3">Item</th>
                  <th className="py-3 px-3 text-right">Change</th>
                  <th className="py-3 px-3 text-right">Balance</th>
                  <th className="py-3 px-3">Staff / Vendor &amp; Note</th>
                  <th className="py-3 px-3">By</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-sm">
                {filteredTxns.map((txn) => (
                  <tr
                    key={txn.txn_id}
                    className={`hover:bg-zinc-50/80 transition-colors ${
                      txn.reversed_by_txn_id ? 'opacity-55' : ''
                    }`}
                  >
                    <td className="py-3.5 px-4 text-xs text-zinc-500 tabular-nums whitespace-nowrap">
                      {formatStoreDateTime(txn.txn_datetime || txn.created_at)}
                    </td>
                    <td className="py-3.5 px-3 text-xs font-semibold whitespace-nowrap">
                      <span
                        className={
                          txn.type === 'receive_goods'
                            ? 'text-teal-700'
                            : txn.type === 'issue_staff'
                              ? 'text-zinc-900'
                              : 'text-amber-700'
                        }
                      >
                        {txn.is_reversal ? 'Reversal' : getStoreTxnLabel(txn.type)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="font-semibold text-zinc-950">{txn.item_name}</div>
                      {txn.type === 'receive_goods' && txn.line_total !== undefined && (
                        <div className="text-xs text-zinc-500 tabular-nums mt-0.5">
                          {formatStoreCurrency(txn.line_total, currency)}
                        </div>
                      )}
                    </td>
                    <td
                      className={`py-3.5 px-3 text-right font-semibold tabular-nums whitespace-nowrap ${
                        txn.change_qty > 0 ? 'text-teal-700' : 'text-zinc-950'
                      }`}
                    >
                      {txn.change_qty > 0 ? '+' : ''}
                      {formatStoreNumber(txn.change_qty)} {txn.item_unit}
                    </td>
                    <td className="py-3.5 px-3 text-right text-zinc-600 tabular-nums whitespace-nowrap">
                      {formatStoreNumber(txn.balance_after)} {txn.item_unit}
                    </td>
                    <td className="py-3.5 px-3 max-w-[260px]">
                      <div className="text-zinc-900 truncate font-medium">
                        {txn.staff_name || txn.vendor_name || '—'}
                        {txn.department ? ` · ${txn.department}` : ''}
                        {txn.bill_number ? ` · Bill ${txn.bill_number}` : ''}
                      </div>
                      {txn.reference_note && (
                        <div className="text-xs text-zinc-500 truncate mt-0.5">
                          {txn.reference_note}
                        </div>
                      )}
                      {txn.reversed_by_txn_id && (
                        <div className="text-xs text-rose-600 font-medium mt-0.5">
                          Reversed
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-xs text-zinc-500 whitespace-nowrap">
                      {txn.recorded_by}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          title="View / print slip"
                          onClick={() => onOpenSlip(txn.slip_id)}
                          className="p-1.5 text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        {!txn.is_reversal && !txn.reversed_by_txn_id && (
                          <button
                            type="button"
                            title="Reverse entry"
                            onClick={() => {
                              setReverseTarget(txn);
                              setReverseReason('');
                            }}
                            className="p-1.5 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Reverse Entry Confirmation */}
      {reverseTarget && (
        <ModalDialog
          open
          onClose={() => setReverseTarget(null)}
          title="Reverse Stock Entry?"
          subtitle={`${reverseTarget.item_name} (${reverseTarget.change_qty > 0 ? '+' : ''}${formatStoreNumber(reverseTarget.change_qty)} ${reverseTarget.item_unit})`}
          maxWidthClass="max-w-sm"
        >
          <form onSubmit={handleConfirmReverse} className="space-y-3.5">
            <p className="text-xs text-zinc-600 leading-relaxed">
              This will restore the item balance with an opposite audit entry of{' '}
              <span className="font-semibold text-zinc-950 tabular-nums">
                {-reverseTarget.change_qty > 0 ? '+' : ''}
                {formatStoreNumber(-reverseTarget.change_qty)} {reverseTarget.item_unit}
              </span>
              . The original entry stays visible for audit tracking.
            </p>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Reason (Optional)
              </label>
              <input
                type="text"
                autoFocus
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                placeholder="e.g. Entered wrong quantity"
                className="w-full h-10 px-3.5 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 transition-colors"
              />
            </div>
            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReverseTarget(null)}
                className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reversing}
                className="h-9 px-4 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {reversing ? 'Reversing...' : 'Reverse Entry'}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}
    </div>
  );
};

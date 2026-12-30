import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Download,
  FileText,
  FileSpreadsheet,
  Loader2,
  RotateCcw,
  Trash2,
  Printer,
  X,
  ArrowUpRight,
  ArrowDownLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
} from 'lucide-react';
import {
  buildStoreIssuanceCsv,
  buildStoreLedgerCsv,
  buildStoreReceivingCsv,
  computeStoreMonthlySummaryReport,
  downloadTextFile,
  extractStoreYearMonthKey,
  filterStoreTransactionsByDate,
  filterStoreTransactionsByMonth,
  formatStoreDateOnly,
  formatStoreDateTime,
  formatStoreNumber,
  formatStoreYearMonthLabel,
  getStoreAvailableMonths,
  getStoreDailyLogSummary,
  getStoreLatestActiveDate,
  getStoreTodayDate,
  getStoreTxnLabel,
  type StoreDatabase,
  type StoreTransactionRecord,
  type StoreTransactionType,
} from '../utils/storeLogic';
import {
  downloadStoreExcelReport,
  exportStoreDailyLogPdf,
  exportStoreIssuancePdf,
  exportStoreLedgerPdf,
  exportStoreMonthlySummaryPdf,
  exportStoreReceivingPdf,
} from '../utils/storeReportExport';
import { computeSimilarSpellingScore } from '../utils/smartAutocomplete';
import { DateTimePicker } from './DateTimePicker';
import { StoreSmartSelect } from './StoreSmartSelect';
import { ModalDialog } from './ModalDialog';

interface StoreLedgerTabProps {
  db: StoreDatabase;
  authToken: string;
  isAdmin?: boolean;
  onMutate: (
    action: string,
    payload: Record<string, unknown>
  ) => Promise<{ ok: boolean; message: string }>;
  onOpenSlip: (slipId: string) => void;
  onQuickIssue?: () => void;
  onQuickReceive?: () => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}

type PeriodMode = 'day' | 'month' | 'all';

interface SlipGroup {
  slip_id: string;
  type: StoreTransactionType;
  datetime: string;
  party: string;
  submeta: string;
  recorded_by: string;
  allReversed: boolean;
  txns: StoreTransactionRecord[];
}

function parseYmd(ymd: string): Date {
  const parts = ymd.split('-').map(Number);
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }
  return new Date();
}

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const StoreLedgerTab: React.FC<StoreLedgerTabProps> = ({
  db,
  authToken,
  isAdmin = false,
  onMutate,
  onOpenSlip,
  onQuickIssue,
  onQuickReceive,
  onToast,
}) => {
  const todayDate = getStoreTodayDate();
  const availableMonths = useMemo(() => getStoreAvailableMonths(db), [db]);
  const [periodMode, setPeriodMode] = useState<PeriodMode>('month');
  const [selectedDate, setSelectedDate] = useState<string>(todayDate);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => todayDate.slice(0, 7));
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | StoreTransactionType>('all');
  const [viewMode, setViewMode] = useState<'slips' | 'lines'>('slips');
  const [expandedSlips, setExpandedSlips] = useState<Set<string>>(() => new Set());
  const [reverseTarget, setReverseTarget] = useState<StoreTransactionRecord | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reversing, setReversing] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StoreTransactionRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [exportBusy, setExportBusy] = useState<string | null>(null);
  const [showDownloadsMenu, setShowDownloadsMenu] = useState(false);
  const downloadsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showDownloadsMenu) return;
    const onMouseDown = (e: MouseEvent) => {
      if (downloadsMenuRef.current && !downloadsMenuRef.current.contains(e.target as Node)) {
        setShowDownloadsMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowDownloadsMenu(false);
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showDownloadsMenu]);

  const effectiveMonth = selectedMonth || availableMonths[0] || todayDate.slice(0, 7);

  const yesterdayDate = useMemo(() => {
    const base = parseYmd(todayDate);
    base.setDate(base.getDate() - 1);
    return toYmd(base);
  }, [todayDate]);

  const stepDate = (deltaDays: number) => {
    const base = parseYmd(selectedDate);
    base.setDate(base.getDate() + deltaDays);
    const next = toYmd(base);
    if (next <= todayDate) {
      setSelectedDate(next);
    }
  };

  useEffect(() => {
    if (periodMode !== 'day') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (e.key === '[') {
        e.preventDefault();
        stepDate(-1);
      } else if (e.key === ']' && selectedDate < todayDate) {
        e.preventDefault();
        stepDate(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [periodMode, selectedDate, todayDate]);

  const periodTxns = useMemo(() => {
    if (periodMode === 'day') {
      return filterStoreTransactionsByDate(db.transactions, selectedDate);
    }
    if (periodMode === 'month') {
      return filterStoreTransactionsByMonth(db.transactions, effectiveMonth);
    }
    return db.transactions;
  }, [db.transactions, periodMode, selectedDate, effectiveMonth]);

  const filteredTxns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return periodTxns.filter((txn) => {
      if (typeFilter !== 'all' && txn.type !== typeFilter) return false;
      if (q) {
        return (
          Math.max(
            computeSimilarSpellingScore(q, txn.item_name),
            computeSimilarSpellingScore(q, txn.staff_name || ''),
            computeSimilarSpellingScore(q, txn.department || ''),
            computeSimilarSpellingScore(q, txn.vendor_name || ''),
            computeSimilarSpellingScore(q, txn.bill_number || ''),
            computeSimilarSpellingScore(q, txn.reference_note || ''),
            computeSimilarSpellingScore(q, txn.slip_id),
            computeSimilarSpellingScore(q, txn.recorded_by)
          ) > 0
        );
      }
      return true;
    });
  }, [periodTxns, search, typeFilter]);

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
        (primary.type === 'adjustment'
          ? 'Stock Adjustment'
          : primary.slip_id.startsWith('STR-OPN')
            ? 'Opening Stock'
            : 'Direct Stock Entry');
      const parts: string[] = [];
      if (primary.department) parts.push(primary.department);
      if (primary.bill_number) parts.push(`Challan ${primary.bill_number}`);
      if (primary.reference_note && txns.length === 1) parts.push(primary.reference_note);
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
        allReversed,
        txns,
      };
    });
  }, [filteredTxns]);

  const dailySummary = useMemo(
    () => getStoreDailyLogSummary(db.transactions, selectedDate),
    [db.transactions, selectedDate]
  );

  const monthlySummary = useMemo(
    () => computeStoreMonthlySummaryReport(db, periodMode === 'month' ? effectiveMonth : null),
    [db, periodMode, effectiveMonth]
  );

  const latestActive = useMemo(
    () => getStoreLatestActiveDate(db.transactions),
    [db.transactions]
  );

  const filterStats = useMemo(() => {
    let issuedLines = 0;
    let receivedLines = 0;
    let adjustedLines = 0;
    for (const t of periodTxns) {
      if (t.is_reversal) continue;
      if (t.type === 'issue_staff') issuedLines += 1;
      else if (t.type === 'receive_goods') receivedLines += 1;
      else if (t.type === 'adjustment') adjustedLines += 1;
    }
    const slipSet = new Set(periodTxns.map((t) => t.slip_id));
    return { slips: slipSet.size, issuedLines, receivedLines, adjustedLines };
  }, [periodTxns]);

  const dateBadgeLabel = useMemo(() => {
    if (periodMode !== 'day') return null;
    if (selectedDate === todayDate) return 'Today';
    if (selectedDate === yesterdayDate) return 'Yesterday';
    return null;
  }, [periodMode, selectedDate, todayDate, yesterdayDate]);

  const toggleExpand = (slipId: string) => {
    setExpandedSlips((prev) => {
      const next = new Set(prev);
      if (next.has(slipId)) next.delete(slipId);
      else next.add(slipId);
      return next;
    });
  };

  const formatTimeOnly = (isoOrLocal: string): string => {
    const full = formatStoreDateTime(isoOrLocal);
    const parts = full.split(',');
    return parts.length > 1 ? parts[parts.length - 1].trim() : full;
  };

  const handleDailyPdf = async () => {
    setExportBusy('daily-pdf');
    try {
      const txnsForPdf =
        typeFilter === 'all' ? periodTxns : periodTxns.filter((t) => t.type === typeFilter);
      const filename = await exportStoreDailyLogPdf(db, selectedDate, txnsForPdf);
      onToast('success', `Downloaded PDF: ${filename}`);
    } catch {
      onToast('error', 'Unable to generate Daily Log PDF right now.');
    } finally {
      setExportBusy(null);
    }
  };

  const handleDailyCsv = () => {
    const txnsForCsv =
      typeFilter === 'all' ? periodTxns : periodTxns.filter((t) => t.type === typeFilter);
    const csv = buildStoreLedgerCsv(txnsForCsv);
    downloadTextFile(
      `school-store-daily-${selectedDate}.csv`,
      `\uFEFF${csv}`,
      'text/csv;charset=utf-8'
    );
    onToast('success', `Exported ${txnsForCsv.length} daily row${txnsForCsv.length === 1 ? '' : 's'} to CSV.`);
  };

  const handleLedgerPdf = async () => {
    setExportBusy('ledger-pdf');
    try {
      const filename = await exportStoreLedgerPdf(db, filteredTxns, {
        month: periodMode === 'month' ? effectiveMonth : null,
      });
      onToast('success', `Downloaded PDF: ${filename}`);
    } catch {
      onToast('error', 'Unable to generate Stock Ledger PDF right now.');
    } finally {
      setExportBusy(null);
      setShowDownloadsMenu(false);
    }
  };

  const handleLedgerCsv = () => {
    const stamp =
      periodMode === 'day'
        ? selectedDate
        : periodMode === 'month'
          ? effectiveMonth
          : todayDate;
    const csv = buildStoreLedgerCsv(filteredTxns);
    downloadTextFile(`school-store-ledger-${stamp}.csv`, `\uFEFF${csv}`, 'text/csv;charset=utf-8');
    onToast('success', `Exported ${filteredTxns.length} row${filteredTxns.length === 1 ? '' : 's'} to CSV.`);
    setShowDownloadsMenu(false);
  };

  const handleLedgerExcel = async () => {
    setExportBusy('ledger-xlsx');
    try {
      const res = await downloadStoreExcelReport(
        authToken,
        'Stock Ledger',
        periodMode === 'month' ? effectiveMonth : null
      );
      onToast(res.ok ? 'success' : 'error', res.message);
    } finally {
      setExportBusy(null);
      setShowDownloadsMenu(false);
    }
  };

  const handleMonthlyPdf = async (
    kind: 'Monthly Summary' | 'Monthly Issuance' | 'Monthly Receiving'
  ) => {
    const monthVal = periodMode === 'month' ? effectiveMonth : null;
    setExportBusy(`pdf:${kind}`);
    try {
      let filename = '';
      if (kind === 'Monthly Summary') {
        filename = await exportStoreMonthlySummaryPdf(db, monthVal);
      } else if (kind === 'Monthly Issuance') {
        const txns = filterStoreTransactionsByMonth(db.transactions, monthVal);
        filename = await exportStoreIssuancePdf(db, txns, { month: monthVal });
      } else {
        const txns = filterStoreTransactionsByMonth(db.transactions, monthVal);
        filename = await exportStoreReceivingPdf(db, txns, { month: monthVal });
      }
      onToast('success', `Downloaded PDF: ${filename}`);
    } catch {
      onToast('error', `Unable to generate ${kind} PDF right now.`);
    } finally {
      setExportBusy(null);
      setShowDownloadsMenu(false);
    }
  };

  const handleMonthlyExcel = async (
    tab: 'Monthly Summary' | 'Monthly Issuance' | 'Monthly Receiving' | 'All'
  ) => {
    setExportBusy(`xlsx:${tab}`);
    try {
      const res = await downloadStoreExcelReport(
        authToken,
        tab,
        periodMode === 'month' ? effectiveMonth : null
      );
      onToast(res.ok ? 'success' : 'error', res.message);
    } finally {
      setExportBusy(null);
      setShowDownloadsMenu(false);
    }
  };

  const handleMonthlyCsv = (kind: 'Monthly Issuance' | 'Monthly Receiving') => {
    const monthVal = periodMode === 'month' ? effectiveMonth : null;
    const rows = filterStoreTransactionsByMonth(db.transactions, monthVal);
    const stamp = monthVal || todayDate;
    if (kind === 'Monthly Issuance') {
      downloadTextFile(
        `school-store-issuance-${stamp}.csv`,
        `\uFEFF${buildStoreIssuanceCsv(rows)}`,
        'text/csv;charset=utf-8'
      );
      onToast('success', 'Exported Issuance Register to CSV.');
    } else {
      downloadTextFile(
        `school-store-receiving-${stamp}.csv`,
        `\uFEFF${buildStoreReceivingCsv(rows)}`,
        'text/csv;charset=utf-8'
      );
      onToast('success', 'Exported Receiving Register to CSV.');
    }
    setShowDownloadsMenu(false);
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

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await onMutate('deleteTransaction', {
        txn_id: deleteTarget.txn_id,
      });
      if (!res.ok) {
        onToast('error', res.message);
        return;
      }
      onToast('success', res.message);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const renderTypeIcon = (type: StoreTransactionType) => {
    if (type === 'receive_goods') {
      return (
        <span className="w-8 h-8 rounded-xl bg-[#ECF8F1] text-[#14593C] flex items-center justify-center shrink-0">
          <ArrowDownLeft className="w-3.5 h-3.5" />
        </span>
      );
    }
    if (type === 'adjustment') {
      return (
        <span className="w-8 h-8 rounded-xl bg-[#F4F7F9] text-slate-600 flex items-center justify-center shrink-0">
          <SlidersHorizontal className="w-3.5 h-3.5" />
        </span>
      );
    }
    return (
      <span className="w-8 h-8 rounded-xl bg-[#F4F7F9] text-slate-700 flex items-center justify-center shrink-0">
        <ArrowUpRight className="w-3.5 h-3.5" />
      </span>
    );
  };

  const subtitleText =
    periodMode === 'day'
      ? `${formatStoreDateOnly(selectedDate)} · ${dailySummary.issuedLines} issued · ${dailySummary.receivedLines} received${dailySummary.adjustedLines > 0 ? ` · ${dailySummary.adjustedLines} adjusted` : ''}`
      : periodMode === 'month'
        ? `${formatStoreYearMonthLabel(effectiveMonth)} · ${filterStats.slips} slip${filterStats.slips === 1 ? '' : 's'} · ${filterStats.issuedLines} issued · ${filterStats.receivedLines} received`
        : `All history · ${filterStats.slips} slip${filterStats.slips === 1 ? '' : 's'} · ${filterStats.issuedLines} issued · ${filterStats.receivedLines} received`;

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold font-display text-zinc-950 tracking-tight">
              Stock History
            </h1>
            {dateBadgeLabel && (
              <span className="text-xs font-medium text-[#14593C] bg-[#ECF8F1] border border-[#C8E9D7] px-2 py-0.5 rounded-lg">
                {dateBadgeLabel}
              </span>
            )}
          </div>
          <p className="text-sm text-zinc-500 mt-0.5 tabular-nums">{subtitleText}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Period Mode Toggle: By Day | By Month | All */}
          <div className="inline-flex items-center gap-1 p-1 bg-zinc-200/60 rounded-xl">
            {(
              [
                { key: 'day', label: 'By Day' },
                { key: 'month', label: 'By Month' },
                { key: 'all', label: 'All' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setPeriodMode(opt.key);
                  setShowDownloadsMenu(false);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                  periodMode === opt.key
                    ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {periodMode === 'day' ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDailyPdf()}
                disabled={exportBusy !== null || periodTxns.length === 0}
                title="Download Daily Log PDF"
                className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {exportBusy === 'daily-pdf' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-500" />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-zinc-500" />
                )}
                Daily PDF
              </button>
              <button
                type="button"
                onClick={handleDailyCsv}
                disabled={periodTxns.length === 0}
                title="Download Daily Log CSV"
                className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-zinc-500" />
                Daily CSV
              </button>
            </div>
          ) : (
            <div className="relative" ref={downloadsMenuRef}>
              <button
                type="button"
                aria-expanded={showDownloadsMenu}
                onClick={() => setShowDownloadsMenu((prev) => !prev)}
                className="h-9 px-3.5 text-xs font-semibold text-[#14593C] bg-[#E4F5EC] border border-[#B0DEC5] hover:bg-[#D2EEDF] rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                {exportBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{periodMode === 'month' ? 'Monthly Downloads' : 'Downloads'}</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showDownloadsMenu ? 'rotate-180' : ''}`} />
              </button>

              {showDownloadsMenu && (
                <div className="absolute right-0 mt-2 w-[310px] sm:w-[340px] bg-white border border-zinc-200/90 rounded-2xl shadow-[0_16px_40px_-10px_rgba(15,23,42,0.16)] z-30 p-2 divide-y divide-zinc-100">
                  <div className="px-2.5 py-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-900">
                      {periodMode === 'month' ? formatStoreYearMonthLabel(effectiveMonth) : 'All History'}
                    </span>
                    <button
                      type="button"
                      disabled={exportBusy !== null}
                      onClick={() => void handleMonthlyExcel('All')}
                      className="text-xs font-medium text-[#14593C] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      All Sheets
                    </button>
                  </div>

                  {[
                    {
                      title: 'Issuance Register',
                      sub: `${monthlySummary.issueSlipsCount} ${monthlySummary.issueSlipsCount === 1 ? 'slip' : 'slips'} · ${formatStoreNumber(monthlySummary.totalIssuedQty)} units`,
                      pdf: () => void handleMonthlyPdf('Monthly Issuance'),
                      xlsx: () => void handleMonthlyExcel('Monthly Issuance'),
                      csv: () => handleMonthlyCsv('Monthly Issuance'),
                    },
                    {
                      title: 'Receiving Register',
                      sub: `${monthlySummary.receiveSlipsCount} ${monthlySummary.receiveSlipsCount === 1 ? 'slip' : 'slips'} · ${formatStoreNumber(monthlySummary.totalReceivedQty)} units`,
                      pdf: () => void handleMonthlyPdf('Monthly Receiving'),
                      xlsx: () => void handleMonthlyExcel('Monthly Receiving'),
                      csv: () => handleMonthlyCsv('Monthly Receiving'),
                    },
                    {
                      title: 'Stock & Issue Summary',
                      sub: 'Opening, received, issued & closing balance',
                      pdf: () => void handleMonthlyPdf('Monthly Summary'),
                      xlsx: () => void handleMonthlyExcel('Monthly Summary'),
                    },
                    {
                      title: 'Full Stock Ledger',
                      sub: `${filteredTxns.length} matching ${filteredTxns.length === 1 ? 'row' : 'rows'}`,
                      pdf: () => void handleLedgerPdf(),
                      xlsx: () => void handleLedgerExcel(),
                      csv: handleLedgerCsv,
                    },
                  ].map((item) => (
                    <div key={item.title} className="px-2.5 py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-900 truncate">{item.title}</div>
                        <div className="text-[11px] text-zinc-500 truncate">{item.sub}</div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={exportBusy !== null}
                          onClick={item.pdf}
                          className="h-7 px-2 text-xs font-medium text-zinc-800 bg-white border border-zinc-200 hover:bg-zinc-50 rounded-lg cursor-pointer disabled:opacity-50"
                        >
                          PDF
                        </button>
                        <button
                          type="button"
                          disabled={exportBusy !== null}
                          onClick={item.xlsx}
                          className="h-7 px-2 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200/70 rounded-lg cursor-pointer disabled:opacity-50"
                        >
                          Excel
                        </button>
                        {item.csv && (
                          <button
                            type="button"
                            disabled={exportBusy !== null}
                            onClick={item.csv}
                            className="h-7 px-2 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            CSV
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Period Navigator & KPI Row (shown for By Day & By Month) */}
      {periodMode !== 'all' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {periodMode === 'day' ? (
            <div className="lg:col-span-5 bg-white border border-zinc-200/80 rounded-2xl p-2.5 flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label="Previous day"
                onClick={() => stepDate(-1)}
                className="h-9 w-9 rounded-xl border border-zinc-200/80 bg-zinc-50/70 hover:bg-zinc-100 text-zinc-700 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex-1 min-w-0">
                <DateTimePicker
                  mode="date"
                  size="sm"
                  ariaLabel="Select daily log date"
                  value={selectedDate}
                  max={todayDate}
                  onChange={(val) => {
                    if (val && val <= todayDate) setSelectedDate(val);
                  }}
                  triggerClassName="w-full justify-center font-semibold text-zinc-950"
                />
              </div>

              <button
                type="button"
                aria-label="Next day"
                disabled={selectedDate >= todayDate}
                onClick={() => stepDate(1)}
                className="h-9 w-9 rounded-xl border border-zinc-200/80 bg-zinc-50/70 hover:bg-zinc-100 text-zinc-700 flex items-center justify-center shrink-0 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              {selectedDate !== todayDate && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayDate)}
                  className="h-9 px-2.5 text-xs font-medium text-[#14593C] bg-[#ECF8F1] hover:bg-[#DCF2E6] rounded-xl whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  Today
                </button>
              )}
            </div>
          ) : (
            <div className="lg:col-span-5 bg-white border border-zinc-200/80 rounded-2xl p-2.5 flex items-center gap-2.5">
              <span className="text-xs font-medium text-zinc-500 pl-2 shrink-0">Month</span>
              <StoreSmartSelect
                ariaLabel="Filter stock history by month"
                searchable={false}
                size="sm"
                value={effectiveMonth}
                onChange={setSelectedMonth}
                options={availableMonths.map((ym) => ({
                  value: ym,
                  label: formatStoreYearMonthLabel(ym),
                }))}
                className="flex-1 min-w-0"
              />
            </div>
          )}

          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-white border border-zinc-200/80 rounded-2xl px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-zinc-500">Total slips</div>
              <div className="text-lg font-semibold font-mono text-zinc-950 tabular-nums mt-0.5">
                {filterStats.slips}
              </div>
            </div>
            <div className="bg-white border border-zinc-200/80 rounded-2xl px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-zinc-500">
                {periodMode === 'day' ? 'Issued items' : 'Units issued'}
              </div>
              <div className="text-lg font-semibold font-mono text-zinc-950 tabular-nums mt-0.5">
                {periodMode === 'day'
                  ? filterStats.issuedLines
                  : formatStoreNumber(monthlySummary.totalIssuedQty)}
              </div>
            </div>
            <div className="bg-white border border-zinc-200/80 rounded-2xl px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-zinc-500">
                {periodMode === 'day' ? 'Received items' : 'Units received'}
              </div>
              <div className="text-lg font-semibold font-mono text-[#14593C] tabular-nums mt-0.5">
                {periodMode === 'day'
                  ? filterStats.receivedLines
                  : `+${formatStoreNumber(monthlySummary.totalReceivedQty)}`}
              </div>
            </div>
            <div className="bg-white border border-zinc-200/80 rounded-2xl px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-zinc-500">Adjusted</div>
              <div className="text-lg font-semibold font-mono text-zinc-950 tabular-nums mt-0.5">
                {filterStats.adjustedLines}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unified Single-Surface Workspace Card */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
        {/* Integrated Filter Strip */}
        <div className="px-4 py-3 border-b border-zinc-200/80 bg-zinc-50/50 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search item, staff, vendor, challan, slip no..."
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
            <div className="inline-flex max-w-full overflow-x-auto no-scrollbar items-center gap-1 p-1 bg-zinc-200/60 rounded-xl">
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

            <div className="inline-flex items-center gap-1 p-1 bg-zinc-200/60 rounded-xl">
              <button
                type="button"
                onClick={() => setViewMode('slips')}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-all cursor-pointer ${
                  viewMode === 'slips'
                    ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                Slips
              </button>
              <button
                type="button"
                onClick={() => setViewMode('lines')}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-all cursor-pointer ${
                  viewMode === 'lines'
                    ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                Lines
              </button>
            </div>
          </div>
        </div>

        {/* Empty State */}
        {filteredTxns.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-zinc-900 font-display">
              {periodMode === 'day'
                ? `No store activity on ${formatStoreDateOnly(selectedDate)}`
                : 'No stock movements found'}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              {periodTxns.length === 0
                ? 'Issues, deliveries, and stock adjustments recorded for this period appear here.'
                : 'Adjust your search or type filter to see more records.'}
            </p>
            {periodTxns.length === 0 && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {periodMode === 'day' && latestActive && latestActive.date !== selectedDate && (
                  <button
                    type="button"
                    onClick={() => setSelectedDate(latestActive.date)}
                    className="h-9 px-3.5 text-xs font-medium text-zinc-800 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl cursor-pointer"
                  >
                    Jump to {formatStoreDateOnly(latestActive.date)} ({latestActive.count})
                  </button>
                )}
                {periodMode === 'month' && latestActive && (
                  <button
                    type="button"
                    onClick={() => {
                      const latestYm = extractStoreYearMonthKey(latestActive.date);
                      if (latestYm) setSelectedMonth(latestYm);
                    }}
                    className="h-9 px-3.5 text-xs font-medium text-zinc-800 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl cursor-pointer"
                  >
                    Jump to {formatStoreYearMonthLabel(extractStoreYearMonthKey(latestActive.date))}
                  </button>
                )}
                {onQuickIssue && (
                  <button
                    type="button"
                    onClick={onQuickIssue}
                    className="h-9 px-3.5 text-xs font-semibold text-[#14593C] bg-[#E4F5EC] border border-[#B0DEC5] hover:bg-[#D2EEDF] rounded-xl cursor-pointer"
                  >
                    Issue Stock
                  </button>
                )}
                {onQuickReceive && (
                  <button
                    type="button"
                    onClick={onQuickReceive}
                    className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl cursor-pointer"
                  >
                    Receive Stock
                  </button>
                )}
              </div>
            )}
          </div>
        ) : viewMode === 'slips' ? (
          /* GROUPED BY SLIP VIEW */
          <div className="divide-y divide-zinc-100">
            {slipGroups.map((group) => {
              const isExpanded = expandedSlips.has(group.slip_id);
              const activeTxns = group.txns.filter((t) => !t.is_reversal);
              const primaryItem = activeTxns[0] || group.txns[0];
              const summaryLine =
                group.txns.length === 1
                  ? `${primaryItem.item_name} (${primaryItem.change_qty > 0 ? '+' : ''}${formatStoreNumber(primaryItem.change_qty)} ${primaryItem.item_unit})`
                  : `${activeTxns.length} item${activeTxns.length === 1 ? '' : 's'}: ${activeTxns
                      .slice(0, 3)
                      .map((t) => t.item_name)
                      .join(', ')}${activeTxns.length > 3 ? '…' : ''}`;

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
                                ? 'text-[#14593C]'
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
                        <div className="text-xs text-zinc-500 tabular-nums mt-0.5">
                          {periodMode === 'day'
                            ? formatTimeOnly(group.datetime)
                            : formatStoreDateTime(group.datetime)}
                          {group.submeta ? ` · ${group.submeta}` : ''}
                          {' · '}
                          {group.slip_id}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenSlip(group.slip_id)}
                        className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5 text-zinc-500" />
                        <span className="hidden sm:inline">Slip</span>
                      </button>
                      <button
                        type="button"
                        aria-label={isExpanded ? 'Collapse slip items' : 'Expand slip items'}
                        onClick={() => toggleExpand(group.slip_id)}
                        className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg cursor-pointer"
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
                                txn.change_qty > 0 ? 'text-[#14593C]' : 'text-zinc-950'
                              }`}
                            >
                              {txn.change_qty > 0 ? '+' : ''}
                              {formatStoreNumber(txn.change_qty)} {txn.item_unit}
                            </span>
                            <span className="text-xs text-zinc-500">
                              Bal {formatStoreNumber(txn.balance_after)}
                            </span>
                            {isAdmin ? (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(txn)}
                                className="text-xs font-medium text-rose-600 hover:underline cursor-pointer"
                              >
                                Delete
                              </button>
                            ) : (
                              !txn.is_reversal &&
                              !txn.reversed_by_txn_id && (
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
                              )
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
          /* ALL LINES TABLE VIEW */
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200/80 bg-zinc-50/40 text-xs font-semibold text-zinc-500">
                  <th className="py-3 px-4">{periodMode === 'day' ? 'Time' : 'Date & Time'}</th>
                  <th className="py-3 px-3">Type</th>
                  <th className="py-3 px-3">Item</th>
                  <th className="py-3 px-3 text-right">Change</th>
                  <th className="py-3 px-3 text-right">Balance</th>
                  <th className="py-3 px-3">Staff / Vendor &amp; Note</th>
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
                      {periodMode === 'day'
                        ? formatTimeOnly(txn.txn_datetime || txn.created_at)
                        : formatStoreDateTime(txn.txn_datetime || txn.created_at)}
                    </td>
                    <td className="py-3.5 px-3 text-xs font-semibold whitespace-nowrap">
                      <span
                        className={
                          txn.type === 'receive_goods'
                            ? 'text-[#14593C]'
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
                    </td>
                    <td
                      className={`py-3.5 px-3 text-right font-semibold tabular-nums whitespace-nowrap ${
                        txn.change_qty > 0 ? 'text-[#14593C]' : 'text-zinc-950'
                      }`}
                    >
                      {txn.change_qty > 0 ? '+' : ''}
                      {formatStoreNumber(txn.change_qty)} {txn.item_unit}
                    </td>
                    <td className="py-3.5 px-3 text-right text-zinc-600 tabular-nums whitespace-nowrap">
                      {formatStoreNumber(txn.balance_after)} {txn.item_unit}
                    </td>
                    <td className="py-3.5 px-3 max-w-[280px]">
                      <div className="text-zinc-900 truncate font-medium">
                        {txn.staff_name ||
                          txn.vendor_name ||
                          (txn.slip_id.startsWith('STR-OPN') ? 'Opening Stock' : '—')}
                        {txn.department ? ` · ${txn.department}` : ''}
                        {txn.bill_number ? ` · Challan ${txn.bill_number}` : ''}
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
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          title="View / print slip"
                          onClick={() => onOpenSlip(txn.slip_id)}
                          className="w-8 h-8 flex items-center justify-center text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        {isAdmin ? (
                          <button
                            type="button"
                            title="Delete entry"
                            aria-label={`Delete entry for ${txn.item_name}`}
                            onClick={() => setDeleteTarget(txn)}
                            className="w-8 h-8 flex items-center justify-center text-zinc-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          !txn.is_reversal &&
                          !txn.reversed_by_txn_id && (
                            <button
                              type="button"
                              title="Reverse entry"
                              aria-label={`Reverse entry for ${txn.item_name}`}
                              onClick={() => {
                                setReverseTarget(txn);
                                setReverseReason('');
                              }}
                              className="w-8 h-8 flex items-center justify-center text-zinc-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )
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
      {/* Delete Entry Confirmation (Admin only) */}
      {deleteTarget && (
        <ModalDialog
          open
          onClose={() => setDeleteTarget(null)}
          title="Delete Stock Entry?"
          subtitle={`${deleteTarget.item_name} (${deleteTarget.change_qty > 0 ? '+' : ''}${formatStoreNumber(deleteTarget.change_qty)} ${deleteTarget.item_unit})`}
          maxWidthClass="max-w-sm"
        >
          <form onSubmit={handleConfirmDelete} className="space-y-3.5">
            <p className="text-xs text-zinc-600 leading-relaxed">
              {deleteTarget.reversed_by_txn_id && !deleteTarget.is_reversal ? (
                <>
                  This entry and its paired reversal entry will be permanently deleted. Current
                  stock balance will stay unchanged.
                </>
              ) : deleteTarget.is_reversal ? (
                <>
                  This reversal entry will be permanently deleted and stock balance will be adjusted
                  by{' '}
                  <span className="font-semibold text-zinc-950 tabular-nums">
                    {-deleteTarget.change_qty > 0 ? '+' : ''}
                    {formatStoreNumber(-deleteTarget.change_qty)} {deleteTarget.item_unit}
                  </span>
                  . The original entry will become active again.
                </>
              ) : (
                <>
                  This entry will be permanently removed from Stock History and the item balance
                  will be adjusted by{' '}
                  <span className="font-semibold text-zinc-950 tabular-nums">
                    {-deleteTarget.change_qty > 0 ? '+' : ''}
                    {formatStoreNumber(-deleteTarget.change_qty)} {deleteTarget.item_unit}
                  </span>
                  .
                </>
              )}
            </p>
            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={deleting}
                className="h-9 px-4 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}
    </div>
  );
};

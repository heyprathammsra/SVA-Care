import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  ChevronRight,
  ArrowUpRight,
  ArrowDownLeft,
  Package,
  History,
  Receipt,
  User,
  FileSpreadsheet,
  X,
} from 'lucide-react';
import {
  formatStoreNumber,
  isStoreItemLowStock,
  type StoreDatabase,
} from '../utils/storeLogic';
import { computeSimilarSpellingScore } from '../utils/smartAutocomplete';

export type StoreSearchAction =
  | { kind: 'issue'; itemId?: string; staffId?: string; staffName?: string; department?: string }
  | { kind: 'receive'; itemId?: string }
  | { kind: 'tab'; tab: 'register' | 'inventory' | 'history' | 'bills' }
  | { kind: 'slip'; slipId: string }
  | { kind: 'reports' };

interface SearchEntry {
  id: string;
  label: string;
  sublabel?: string;
  meta?: string;
  metaTone?: 'default' | 'warning' | 'danger';
  group: string;
  iconKey: 'issue' | 'receive' | 'inventory' | 'history' | 'bills' | 'item' | 'user' | 'reports';
  action: StoreSearchAction;
}

interface StoreQuickSearchModalProps {
  isOpen: boolean;
  db: StoreDatabase;
  onClose: () => void;
  onExecute: (action: StoreSearchAction) => void;
}

function renderStoreIcon(iconKey: SearchEntry['iconKey'], isActive: boolean) {
  const tone = isActive ? 'text-[#14593C]' : 'text-slate-600';
  switch (iconKey) {
    case 'issue':
      return <ArrowUpRight className={`w-4 h-4 ${tone}`} />;
    case 'receive':
      return <ArrowDownLeft className={`w-4 h-4 ${tone}`} />;
    case 'inventory':
    case 'item':
      return <Package className={`w-4 h-4 ${tone}`} />;
    case 'history':
      return <History className={`w-4 h-4 ${tone}`} />;
    case 'bills':
      return <Receipt className={`w-4 h-4 ${tone}`} />;
    case 'user':
      return <User className={`w-4 h-4 ${tone}`} />;
    case 'reports':
      return <FileSpreadsheet className={`w-4 h-4 ${tone}`} />;
  }
}

export const StoreQuickSearchModal: React.FC<StoreQuickSearchModalProps> = ({
  isOpen,
  db,
  onClose,
  onExecute,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    setQuery('');
    setActiveIndex(0);
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      cancelAnimationFrame(raf);
      if (previousFocusRef.current && document.body.contains(previousFocusRef.current)) {
        previousFocusRef.current.focus();
      }
      previousFocusRef.current = null;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleGlobalKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleGlobalKey);
    };
  }, [isOpen, onClose]);

  const results = useMemo<SearchEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const quickActions: SearchEntry[] = [
      {
        id: 'act-issue',
        label: 'Issue goods to staff',
        sublabel: 'Open Stock Out form',
        group: 'Quick actions',
        iconKey: 'issue',
        action: { kind: 'issue' },
      },
      {
        id: 'act-receive',
        label: 'Receive goods into stock',
        sublabel: 'Open Stock In form',
        group: 'Quick actions',
        iconKey: 'receive',
        action: { kind: 'receive' },
      },
      {
        id: 'act-inv',
        label: 'Store Inventory',
        sublabel: 'Browse items & low-stock alerts',
        group: 'Quick actions',
        iconKey: 'inventory',
        action: { kind: 'tab', tab: 'inventory' },
      },
      {
        id: 'act-hist',
        label: 'Stock History',
        sublabel: 'Daily & monthly logs, slips & report downloads',
        group: 'Quick actions',
        iconKey: 'history',
        action: { kind: 'tab', tab: 'history' },
      },
      {
        id: 'act-bills',
        label: 'Receipts & Challans',
        sublabel: 'Delivery challans & photos',
        group: 'Quick actions',
        iconKey: 'bills',
        action: { kind: 'tab', tab: 'bills' },
      },
      {
        id: 'act-reports',
        label: 'Store Reports & Exports',
        sublabel: 'Monthly Summary, Excel workbook & PDF registers',
        group: 'Quick actions',
        iconKey: 'reports',
        action: { kind: 'reports' },
      },
    ];

    const scoreFields = (fields: Array<string | undefined>): number => {
      if (!q) return 1;
      let best = 0;
      for (const f of fields) {
        if (!f) continue;
        const s = computeSimilarSpellingScore(q, f);
        if (s > best) best = s;
      }
      return best;
    };

    const itemEntries: SearchEntry[] = db.items
      .filter((it) => it.active_status !== 'Archived')
      .map((it) => ({
        it,
        score: scoreFields([it.name, it.item_id, it.sku, it.category, it.location]),
      }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || a.it.name.localeCompare(b.it.name))
      .slice(0, q ? 8 : 4)
      .map(({ it }) => {
        const out = it.current_stock <= 0;
        const low = isStoreItemLowStock(it);
        return {
          id: `item-${it.item_id}`,
          label: it.name,
          sublabel: `${it.category}${it.location ? ` · ${it.location}` : ''}`,
          meta: out
            ? 'Out · Restock'
            : `${formatStoreNumber(it.current_stock)} ${it.unit}`,
          metaTone: out ? 'danger' : low ? 'warning' : 'default',
          group: 'Store items',
          iconKey: 'item',
          action: out
            ? { kind: 'receive', itemId: it.item_id }
            : { kind: 'issue', itemId: it.item_id },
        };
      });

    const staffEntries: SearchEntry[] = db.staff
      .filter((st) => st.active_status !== 'Archived')
      .map((st) => ({
        st,
        score: scoreFields([st.full_name, st.staff_id, st.staff_code, st.department, st.designation]),
      }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || a.st.full_name.localeCompare(b.st.full_name))
      .slice(0, q ? 5 : 2)
      .map(({ st }) => ({
        id: `staff-${st.staff_id}`,
        label: st.full_name,
        sublabel: [st.department, st.designation, st.staff_code].filter(Boolean).join(' · ') || undefined,
        meta: 'Issue',
        group: 'Teachers & Staff',
        iconKey: 'user',
        action: {
          kind: 'issue',
          staffId: st.staff_id,
          staffName: st.full_name,
          department: st.department || undefined,
        },
      }));

    const recentEntries: SearchEntry[] = db.transactions
      .map((t) => ({
        t,
        score: scoreFields([t.item_name, t.item_id, t.staff_name, t.staff_id, t.vendor_name, t.bill_number, t.bill_id, t.slip_id, t.txn_id]),
      }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, q ? 6 : 4)
      .map(({ t }) => ({
        id: `txn-${t.txn_id}`,
        label: `${t.item_name} (${t.change_qty > 0 ? '+' : ''}${formatStoreNumber(t.change_qty)} ${t.item_unit})`,
        sublabel: t.staff_name || t.vendor_name || t.slip_id,
        meta: 'Slip',
        group: 'Recent activity',
        iconKey: t.staff_name ? 'user' : 'history',
        action: { kind: 'slip', slipId: t.slip_id },
      }));

    const matchedQuick = q
      ? quickActions
          .map((a) => ({ a, score: scoreFields([a.label, a.sublabel]) }))
          .filter(({ score }) => score > 0)
          .sort((x, y) => y.score - x.score)
          .map(({ a }) => a)
      : quickActions;

    return [...matchedQuick, ...itemEntries, ...staffEntries, ...recentEntries];
  }, [db.items, db.staff, db.transactions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (results.length > 0) setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length > 0) setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === 'Enter' && results[activeIndex]) {
      e.preventDefault();
      onExecute(results[activeIndex].action);
    }
  };

  let lastGroup = '';

  return (
    <div
      className="modal-backdrop-enter fixed inset-0 z-50 flex items-start justify-center pt-[10vh] sm:pt-[13vh] px-4 bg-slate-900/20 backdrop-blur-[3px] overflow-y-auto no-scrollbar"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Quick search School Store"
        onKeyDown={handleKeyDown}
        className="modal-panel-enter w-full max-w-[580px] space-y-2.5 my-2"
      >
        {/* TOP FLOATING SEARCH INPUT */}
        <div className="group bg-white border border-slate-200/90 focus-within:border-[#2E8B63]/65 focus-within:ring-4 focus-within:ring-[#2E8B63]/10 rounded-2xl shadow-[0_12px_36px_-10px_rgba(15,23,42,0.14)] px-4 h-14 flex items-center gap-3 transition-all duration-150">
          <Search
            className="w-[18px] h-[18px] text-slate-400 group-focus-within:text-[#2E8B63] shrink-0 pointer-events-none transition-colors duration-150"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            aria-label="Search store items, staff, vendors, slips, or actions"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search items, staff, vendors, slips, or actions..."
            className="spotlight-search-input w-full h-full bg-transparent text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="px-2 py-1 text-xs font-medium text-slate-500 hover:text-slate-800 bg-slate-100/80 hover:bg-slate-100 border border-slate-200/80 rounded-lg leading-none shrink-0 cursor-pointer transition-colors"
          >
            Esc
          </button>
        </div>

        {/* BOTTOM RESULTS PANEL */}
        <div
          role="listbox"
          aria-label="Store search results"
          className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_20px_48px_-14px_rgba(15,23,42,0.16)] overflow-hidden"
        >
          <div className="max-h-[54dvh] overflow-y-auto no-scrollbar p-2">
            {results.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <div className="w-10 h-10 mx-auto rounded-xl bg-slate-100/80 border border-slate-200/70 flex items-center justify-center">
                  <Search className="w-4 h-4 text-slate-400" />
                </div>
                <p className="text-sm font-semibold text-slate-800">
                  No match for &ldquo;{query.trim()}&rdquo;
                </p>
                <p className="text-xs text-slate-500">
                  Try searching by item name, category, staff name, vendor, or slip number.
                </p>
              </div>
            ) : (
              results.map((entry, idx) => {
                const showGroup = entry.group !== lastGroup;
                const isFirstGroup = lastGroup === '';
                lastGroup = entry.group;
                const isActive = idx === activeIndex;
                const metaClass =
                  entry.metaTone === 'danger'
                    ? 'text-rose-600 font-semibold'
                    : entry.metaTone === 'warning'
                      ? 'text-slate-700 font-semibold'
                      : 'text-slate-500';
                return (
                  <React.Fragment key={entry.id}>
                    {showGroup && (
                      <div
                        className={`px-3 pt-1.5 pb-1 text-xs font-medium text-slate-500 ${
                          !isFirstGroup ? 'mt-2 pt-2.5 border-t border-slate-100' : ''
                        }`}
                      >
                        {entry.group}
                      </div>
                    )}
                    <button
                      ref={(el) => {
                        itemRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => onExecute(entry.action)}
                      className={`w-full px-3 py-2.5 rounded-xl text-left flex items-center justify-between gap-3 transition-colors duration-100 cursor-pointer ${
                        isActive
                          ? 'bg-[#ECF8F1] ring-1 ring-[#C8E9D7]'
                          : 'hover:bg-slate-50/90'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors duration-100 ${
                            isActive
                              ? 'bg-[#E4F5EC] border-[#B0DEC5]'
                              : 'bg-slate-50/90 border-slate-200/70'
                          }`}
                        >
                          {renderStoreIcon(entry.iconKey, isActive)}
                        </div>
                        <div className="min-w-0">
                          <div
                            className={`text-sm font-medium truncate ${
                              isActive ? 'text-[#0F462F]' : 'text-slate-900'
                            }`}
                          >
                            {entry.label}
                          </div>
                          {entry.sublabel && (
                            <div className="text-xs text-slate-500 truncate tabular-nums mt-0.5">
                              {entry.sublabel}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {entry.meta && (
                          <span className={`text-xs tabular-nums whitespace-nowrap ${metaClass}`}>
                            {entry.meta}
                          </span>
                        )}
                        <ChevronRight
                          className={`w-4 h-4 shrink-0 transition-transform duration-100 ${
                            isActive ? 'text-[#2E8B63] translate-x-0.5' : 'text-slate-300'
                          }`}
                        />
                      </div>
                    </button>
                  </React.Fragment>
                );
              })
            )}
          </div>
          <div className="hidden sm:flex items-center justify-between px-4 py-2 border-t border-slate-100 bg-slate-50/60 text-xs text-slate-500">
            <div className="flex items-center gap-3">
              <span>↑↓ Navigate</span>
              <span>↵ Open</span>
            </div>
            <span>Esc to close</span>
          </div>
        </div>
      </div>
    </div>
  );
};

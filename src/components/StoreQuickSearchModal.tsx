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
} from 'lucide-react';
import {
  formatStoreNumber,
  isStoreItemLowStock,
  type StoreDatabase,
} from '../utils/storeLogic';

export type StoreSearchAction =
  | { kind: 'issue'; itemId?: string }
  | { kind: 'receive'; itemId?: string }
  | { kind: 'tab'; tab: 'register' | 'inventory' | 'history' | 'bills' }
  | { kind: 'slip'; slipId: string };

interface SearchEntry {
  id: string;
  label: string;
  sublabel?: string;
  meta?: string;
  metaTone?: 'default' | 'warning' | 'danger';
  group: string;
  icon: React.ReactNode;
  action: StoreSearchAction;
}

interface StoreQuickSearchModalProps {
  isOpen: boolean;
  db: StoreDatabase;
  onClose: () => void;
  onExecute: (action: StoreSearchAction) => void;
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
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  const results = useMemo<SearchEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const quickActions: SearchEntry[] = [
      {
        id: 'act-issue',
        label: 'Issue goods to staff',
        sublabel: 'Open Stock Out form',
        group: 'Quick actions',
        icon: <ArrowUpRight className="w-4 h-4 text-zinc-500" />,
        action: { kind: 'issue' },
      },
      {
        id: 'act-receive',
        label: 'Receive goods into stock',
        sublabel: 'Open Stock In form',
        group: 'Quick actions',
        icon: <ArrowDownLeft className="w-4 h-4 text-teal-700" />,
        action: { kind: 'receive' },
      },
      {
        id: 'act-inv',
        label: 'Store Inventory',
        sublabel: 'Browse items & low-stock alerts',
        group: 'Quick actions',
        icon: <Package className="w-4 h-4 text-zinc-500" />,
        action: { kind: 'tab', tab: 'inventory' },
      },
      {
        id: 'act-hist',
        label: 'Stock History',
        sublabel: 'Slips, ledger & CSV exports',
        group: 'Quick actions',
        icon: <History className="w-4 h-4 text-zinc-500" />,
        action: { kind: 'tab', tab: 'history' },
      },
      {
        id: 'act-bills',
        label: 'Bills & Receipts',
        sublabel: 'Vendor invoices & photos',
        group: 'Quick actions',
        icon: <Receipt className="w-4 h-4 text-zinc-500" />,
        action: { kind: 'tab', tab: 'bills' },
      },
    ];

    const itemEntries: SearchEntry[] = db.items
      .filter((it) => it.active_status !== 'Archived')
      .filter((it) =>
        q
          ? `${it.name} ${it.sku || ''} ${it.category} ${it.location || ''}`
              .toLowerCase()
              .includes(q)
          : true
      )
      .slice(0, q ? 8 : 4)
      .map((it) => {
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
          icon: <Package className="w-4 h-4 text-zinc-500" />,
          action: out
            ? { kind: 'receive', itemId: it.item_id }
            : { kind: 'issue', itemId: it.item_id },
        };
      });

    const recentEntries: SearchEntry[] = db.transactions
      .filter((t) =>
        q
          ? `${t.item_name} ${t.staff_name || ''} ${t.vendor_name || ''} ${t.slip_id}`
              .toLowerCase()
              .includes(q)
          : true
      )
      .slice(0, q ? 6 : 4)
      .map((t) => ({
        id: `txn-${t.txn_id}`,
        label: `${t.item_name} (${t.change_qty > 0 ? '+' : ''}${formatStoreNumber(t.change_qty)} ${t.item_unit})`,
        sublabel: `${t.staff_name || t.vendor_name || t.slip_id}`,
        meta: 'Slip',
        group: 'Recent activity',
        icon: t.staff_name ? (
          <User className="w-4 h-4 text-zinc-500" />
        ) : (
          <History className="w-4 h-4 text-zinc-500" />
        ),
        action: { kind: 'slip', slipId: t.slip_id },
      }));

    const matchedQuick = q
      ? quickActions.filter((a) => `${a.label} ${a.sublabel || ''}`.toLowerCase().includes(q))
      : quickActions;

    return [...matchedQuick, ...itemEntries, ...recentEntries];
  }, [db.items, db.transactions, query]);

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
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] sm:pt-[12vh] px-4 bg-zinc-950/35 modal-backdrop-enter"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick search School Store"
        onKeyDown={handleKeyDown}
        className="w-full max-w-xl bg-white border border-zinc-200/90 rounded-2xl shadow-[0_24px_64px_-12px_rgba(0,0,0,0.18)] overflow-hidden modal-panel-enter"
      >
        <div className="px-4 py-3.5 border-b border-zinc-100 flex items-center gap-3">
          <Search className="w-4 h-4 text-zinc-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search items, staff, vendors, slips, or actions..."
            className="w-full text-sm text-zinc-950 placeholder:text-zinc-400 focus:outline-none bg-transparent"
          />
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-mono text-zinc-400 hover:text-zinc-700 bg-zinc-100 border border-zinc-200/80 rounded-md px-2 py-0.5 shrink-0 cursor-pointer"
          >
            Esc
          </button>
        </div>
        <div className="max-h-[54vh] overflow-y-auto no-scrollbar p-2">
          {results.length === 0 ? (
            <div className="py-10 text-center text-sm text-zinc-400">
              No store items or activity matched "{query}".
            </div>
          ) : (
            results.map((entry, idx) => {
              const showGroup = entry.group !== lastGroup;
              lastGroup = entry.group;
              const metaClass =
                entry.metaTone === 'danger'
                  ? 'text-rose-600 font-semibold'
                  : entry.metaTone === 'warning'
                    ? 'text-amber-700 font-semibold'
                    : 'text-zinc-400';
              return (
                <React.Fragment key={entry.id}>
                  {showGroup && (
                    <div className="px-3 pt-2.5 pb-1 text-xs font-semibold text-zinc-400">
                      {entry.group}
                    </div>
                  )}
                  <button
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => onExecute(entry.action)}
                    className={`w-full px-3 py-2.5 rounded-xl text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      idx === activeIndex ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-800 hover:bg-zinc-50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="shrink-0">{entry.icon}</span>
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{entry.label}</div>
                        {entry.sublabel && (
                          <div className="text-xs text-zinc-500 truncate tabular-nums">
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
                      <ChevronRight className="w-4 h-4 text-zinc-300 shrink-0" />
                    </div>
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>
        <div className="hidden sm:flex items-center justify-between px-4 py-2.5 border-t border-zinc-100 bg-zinc-50/70 text-xs text-zinc-400">
          <span>Use ↑↓ to move, Enter to open</span>
          <span className="font-mono">Ctrl /</span>
        </div>
      </div>
    </div>
  );
};

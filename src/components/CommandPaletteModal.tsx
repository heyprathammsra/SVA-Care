import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  FileSpreadsheet,
  HeartHandshake,
  History,
  Keyboard,
  LayoutGrid,
  Lock,
  Package,
  Pill,
  Plus,
  Printer,
  Receipt,
  Search,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Tent,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  buildCommandPaletteItems,
  type CommandPaletteCategory,
  type CommandPaletteItem,
} from '../utils/enterpriseHelpers';
import type {
  ItemInventoryRecord,
  MedicineInventoryRecord,
  StudentRecord,
} from '../utils/nurseLogic';

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  isAdmin: boolean;
  students: StudentRecord[];
  medicines: MedicineInventoryRecord[];
  items?: ItemInventoryRecord[];
  recentStudentIds: string[];
  todayVisitCount: number;
  activeDispatchCount?: number;
  onExecuteItem: (item: CommandPaletteItem) => void;
  onOpenStudentProfile: (studentId: string) => void;
}

const CATEGORY_ORDER: CommandPaletteCategory[] = [
  'Quick Actions',
  'Recent Students',
  'Students',
  'Pages & Features',
  'Medicines',
  'Items & Supplies',
];

function renderItemIcon(item: CommandPaletteItem, isActive: boolean) {
  const tone = isActive ? 'text-[#14593C]' : 'text-slate-600';
  switch (item.iconKey) {
    case 'student':
      return <User className={`w-4 h-4 ${tone}`} />;
    case 'visit':
      return <Plus className={`w-4 h-4 ${tone}`} />;
    case 'group':
      return <Users className={`w-4 h-4 ${tone}`} />;
    case 'passes':
      return <Bell className={`w-4 h-4 ${tone}`} />;
    case 'print':
      return <Printer className={`w-4 h-4 ${tone}`} />;
    case 'shortcuts':
      return <Keyboard className={`w-4 h-4 ${tone}`} />;
    case 'lock':
      return <Lock className={`w-4 h-4 ${tone}`} />;
    case 'desk':
      return <LayoutGrid className={`w-4 h-4 ${tone}`} />;
    case 'vitals':
      return <Activity className={`w-4 h-4 ${tone}`} />;
    case 'daily-log':
      return <CalendarDays className={`w-4 h-4 ${tone}`} />;
    case 'medicines':
      return <Pill className={`w-4 h-4 ${tone}`} />;
    case 'items':
      return <Package className={`w-4 h-4 ${tone}`} />;
    case 'bills':
      return <Receipt className={`w-4 h-4 ${tone}`} />;
    case 'ledger':
      return <History className={`w-4 h-4 ${tone}`} />;
    case 'programs':
      return <Sparkles className={`w-4 h-4 ${tone}`} />;
    case 'insights':
      return <BarChart3 className={`w-4 h-4 ${tone}`} />;
    case 'doctor':
      return <Stethoscope className={`w-4 h-4 ${tone}`} />;
    case 'opd':
      return <Building2 className={`w-4 h-4 ${tone}`} />;
    case 'camps':
      return <Tent className={`w-4 h-4 ${tone}`} />;
    case 'checkups':
      return <ClipboardList className={`w-4 h-4 ${tone}`} />;
    case 'menstrual':
      return <HeartHandshake className="w-4 h-4 text-rose-600" />;
    case 'exports':
      return <FileSpreadsheet className={`w-4 h-4 ${tone}`} />;
    case 'admin':
    case 'audit':
      return <ShieldCheck className={`w-4 h-4 ${tone}`} />;
    default:
      if (item.category === 'Recent Students' || item.category === 'Students') {
        return <User className={`w-4 h-4 ${tone}`} />;
      }
      if (item.category === 'Medicines') {
        return <Pill className={`w-4 h-4 ${tone}`} />;
      }
      return <ArrowRight className={`w-4 h-4 ${tone}`} />;
  }
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  isAdmin,
  students,
  medicines,
  items = [],
  recentStudentIds,
  todayVisitCount,
  activeDispatchCount = 0,
  onExecuteItem,
  onOpenStudentProfile,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const activeItemRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    setQuery('');
    setActiveIndex(0);
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => {
      cancelAnimationFrame(raf);
      if (previousFocusRef.current && document.body.contains(previousFocusRef.current)) {
        previousFocusRef.current.focus();
      }
      previousFocusRef.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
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
  }, [open, onClose]);

  const results = useMemo(
    () =>
      buildCommandPaletteItems({
        query,
        isAdmin,
        students,
        medicines,
        items,
        recentStudentIds,
        todayVisitCount,
        activeDispatchCount,
      }),
    [query, isAdmin, students, medicines, items, recentStudentIds, todayVisitCount, activeDispatchCount]
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    activeItemRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const grouped = useMemo(() => {
    const groups: Array<{
      category: CommandPaletteCategory;
      items: Array<{ item: CommandPaletteItem; flatIdx: number }>;
    }> = [];
    let flatIdx = 0;
    const byCategory = new Map<CommandPaletteCategory, CommandPaletteItem[]>();
    for (const item of results) {
      const list = byCategory.get(item.category) || [];
      list.push(item);
      byCategory.set(item.category, list);
    }
    for (const cat of CATEGORY_ORDER) {
      const catItems = byCategory.get(cat);
      if (!catItems || catItems.length === 0) continue;
      groups.push({
        category: cat,
        items: catItems.map((item) => ({ item, flatIdx: flatIdx++ })),
      });
    }
    return groups;
  }, [results]);

  const flatOrderedItems = useMemo(
    () => grouped.flatMap((g) => g.items.map((entry) => entry.item)),
    [grouped]
  );

  const triggerSelected = () => {
    const selected = flatOrderedItems[activeIndex] || flatOrderedItems[0];
    if (!selected) return;
    onClose();
    onExecuteItem(selected);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (flatOrderedItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatOrderedItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + flatOrderedItems.length) % flatOrderedItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      triggerSelected();
    }
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick search"
      className="no-print modal-backdrop-enter fixed inset-0 z-50 flex items-start justify-center px-4 pt-[10vh] sm:pt-[13vh] bg-slate-900/20 backdrop-blur-[3px] overflow-y-auto no-scrollbar"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        data-testid="global-quick-jump-modal"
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
            data-testid="global-quick-jump-input"
            aria-label="Search students, pages, features, medicines, or quick actions"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search student, roll number, medicine, or page..."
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
          aria-label="Command palette results"
          className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_20px_48px_-14px_rgba(15,23,42,0.16)] overflow-hidden"
        >
          <div className="p-2 max-h-[54dvh] overflow-y-auto no-scrollbar">
            {grouped.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <div className="w-10 h-10 mx-auto rounded-xl bg-slate-100/80 border border-slate-200/70 flex items-center justify-center">
                  <Search className="w-4 h-4 text-slate-400" />
                </div>
                <p className="text-sm font-semibold text-slate-800">
                  No match for &ldquo;{query.trim()}&rdquo;
                </p>
                <p className="text-xs text-slate-500 max-w-xs mx-auto">
                  Try a student name, roll number, class section, medicine, or page name.
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                {grouped.map((group, groupIdx) => {
                  const isDefaultRecentSection =
                    !query.trim() && group.category === 'Recent Students';
                  const headingLabel =
                    query.trim().length > 0
                      ? group.category
                      : isDefaultRecentSection
                        ? 'Recent activity'
                        : group.category === 'Quick Actions'
                          ? 'Quick actions'
                          : null;
                  return (
                    <div
                      key={group.category}
                      className={groupIdx > 0 ? 'pt-2 mt-2 border-t border-slate-100' : ''}
                    >
                      {headingLabel && (
                        <div className="px-3 pt-1 pb-1.5 text-xs font-medium text-slate-500 flex items-center justify-between">
                          <span>{headingLabel}</span>
                          {query.trim().length > 0 && (
                            <span className="tabular-nums text-[11px] text-slate-400">
                              {group.items.length}
                            </span>
                          )}
                        </div>
                      )}
                      <div className="space-y-0.5">
                        {group.items.map(({ item, flatIdx }) => {
                          const isActive = flatIdx === activeIndex;
                          const isStudentItem = Boolean(item.studentId);
                          return (
                            <div
                              key={item.id}
                              ref={isActive ? activeItemRef : null}
                              role="option"
                              aria-selected={isActive}
                              data-testid={`command-item-${item.id}`}
                              onMouseEnter={() => setActiveIndex(flatIdx)}
                              onClick={() => {
                                onClose();
                                onExecuteItem(item);
                              }}
                              className={`px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 transition-colors duration-100 cursor-pointer ${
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
                                  {renderItemIcon(item, isActive)}
                                </div>
                                <div className="min-w-0">
                                  <div
                                    className={`text-sm font-medium truncate ${
                                      isActive ? 'text-[#0F462F]' : 'text-slate-900'
                                    }`}
                                  >
                                    {item.title}
                                  </div>
                                  {item.subtitle && (
                                    <div className="text-xs text-slate-500 truncate mt-0.5">
                                      {item.subtitle}
                                    </div>
                                  )}
                                </div>
                              </div>

                              {isStudentItem && item.studentId ? (
                                <div
                                  className="flex items-center gap-1.5 shrink-0"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    data-testid={isActive ? 'quick-jump-profile-btn' : undefined}
                                    onClick={() => {
                                      onClose();
                                      onOpenStudentProfile(item.studentId!);
                                    }}
                                    className="h-8 sm:h-7 px-2.5 rounded-lg text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200/90 transition-colors cursor-pointer whitespace-nowrap"
                                  >
                                    Profile
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={isActive ? 'quick-jump-log-visit-btn' : undefined}
                                    onClick={() => {
                                      onClose();
                                      onExecuteItem(item);
                                    }}
                                    className="h-8 sm:h-7 px-2.5 rounded-lg text-xs font-semibold text-[#14593C] bg-[#E4F5EC] hover:bg-[#D2EEDF] hover:text-[#0F462F] border border-[#B0DEC5] transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Visit</span>
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-2 shrink-0">
                                  {item.shortcut && (
                                    <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[11px] font-mono font-medium text-slate-500 bg-white border border-slate-200/80 rounded-md leading-none">
                                      {item.shortcut}
                                    </kbd>
                                  )}
                                  <ChevronRight
                                    className={`w-4 h-4 transition-transform duration-100 ${
                                      isActive ? 'text-[#2E8B63] translate-x-0.5' : 'text-slate-300'
                                    }`}
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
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

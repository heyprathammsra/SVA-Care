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

function renderItemIcon(item: CommandPaletteItem) {
  switch (item.iconKey) {
    case 'student':
      return <User className="w-4 h-4 text-zinc-600" />;
    case 'visit':
      return <Plus className="w-4 h-4 text-zinc-700" />;
    case 'group':
      return <Users className="w-4 h-4 text-zinc-700" />;
    case 'passes':
      return <Bell className="w-4 h-4 text-amber-700" />;
    case 'print':
      return <Printer className="w-4 h-4 text-zinc-600" />;
    case 'shortcuts':
      return <Keyboard className="w-4 h-4 text-zinc-600" />;
    case 'lock':
      return <Lock className="w-4 h-4 text-zinc-600" />;
    case 'desk':
      return <LayoutGrid className="w-4 h-4 text-zinc-600" />;
    case 'vitals':
      return <Activity className="w-4 h-4 text-zinc-600" />;
    case 'daily-log':
      return <CalendarDays className="w-4 h-4 text-zinc-600" />;
    case 'medicines':
      return <Pill className="w-4 h-4 text-zinc-600" />;
    case 'items':
      return <Package className="w-4 h-4 text-zinc-600" />;
    case 'bills':
      return <Receipt className="w-4 h-4 text-zinc-600" />;
    case 'ledger':
      return <History className="w-4 h-4 text-zinc-600" />;
    case 'programs':
      return <Sparkles className="w-4 h-4 text-zinc-600" />;
    case 'insights':
      return <BarChart3 className="w-4 h-4 text-zinc-600" />;
    case 'doctor':
      return <Stethoscope className="w-4 h-4 text-zinc-600" />;
    case 'opd':
      return <Building2 className="w-4 h-4 text-zinc-600" />;
    case 'camps':
      return <Tent className="w-4 h-4 text-zinc-600" />;
    case 'checkups':
      return <ClipboardList className="w-4 h-4 text-zinc-600" />;
    case 'menstrual':
      return <HeartHandshake className="w-4 h-4 text-rose-700" />;
    case 'exports':
      return <FileSpreadsheet className="w-4 h-4 text-zinc-600" />;
    case 'admin':
    case 'audit':
      return <ShieldCheck className="w-4 h-4 text-zinc-600" />;
    default:
      if (item.category === 'Recent Students' || item.category === 'Students') {
        return <User className="w-4 h-4 text-zinc-600" />;
      }
      if (item.category === 'Medicines') {
        return <Pill className="w-4 h-4 text-zinc-600" />;
      }
      return <ArrowRight className="w-4 h-4 text-zinc-600" />;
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
  const activeItemRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleGlobalEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleGlobalEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleGlobalEsc);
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
      className="no-print modal-backdrop-enter fixed inset-0 z-50 flex items-start justify-center px-4 pt-[11vh] sm:pt-[14vh] bg-zinc-950/25 backdrop-blur-sm overflow-y-auto no-scrollbar"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        data-testid="global-quick-jump-modal"
        className="modal-panel-enter w-full max-w-[560px] space-y-2.5 my-2"
      >
        {/* TOP FLOATING SEARCH INPUT PILL (MAC SPOTLIGHT STYLE) */}
        <div className="bg-white border-2 border-sky-500/85 focus-within:border-sky-500 focus-within:ring-3 focus-within:ring-sky-500/15 rounded-2xl shadow-[0_14px_36px_-10px_rgba(0,0,0,0.16)] px-4 h-13 flex items-center gap-3 transition-colors">
          <Search
            className="w-4 h-4 text-zinc-500 shrink-0 pointer-events-none"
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
            placeholder="Search student, roll no, medicine, or /command..."
            className="w-full h-full bg-transparent text-sm text-zinc-950 placeholder:text-zinc-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="w-7 h-7 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <div className="hidden sm:flex items-center gap-1.5 shrink-0 select-none">
            <kbd className="px-2 py-1 text-[11px] font-medium text-zinc-500 bg-zinc-50 border border-zinc-200/90 rounded-lg leading-none">
              Ctrl
            </kbd>
            <kbd className="px-2 py-1 text-[11px] font-medium text-zinc-500 bg-zinc-50 border border-zinc-200/90 rounded-lg leading-none">
              /
            </kbd>
          </div>
        </div>

        {/* BOTTOM DETACHED FLOATING RESULTS / SUGGESTIONS CARD (WITHOUT SCROLLBAR) */}
        <div
          role="listbox"
          aria-label="Command palette results"
          className="bg-white border border-zinc-200/90 rounded-2xl shadow-[0_20px_48px_-12px_rgba(0,0,0,0.18)] p-2 max-h-[380px] overflow-y-auto no-scrollbar"
        >
          {grouped.length === 0 ? (
            <div className="py-9 px-4 text-center space-y-1">
              <p className="text-sm font-semibold text-zinc-800">
                No match for &ldquo;{query.trim()}&rdquo;
              </p>
              <p className="text-xs text-zinc-400">
                Try searching by student name, roll number, class, page name, or medicine.
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {grouped.map((group, groupIdx) => {
                const isDefaultRecentSection =
                  !query.trim() && group.category === 'Recent Students';
                return (
                  <div
                    key={group.category}
                    className={groupIdx > 0 ? 'pt-1.5 mt-1.5 border-t border-zinc-100' : ''}
                  >
                    {query.trim().length > 0 ? (
                      <div className="px-3 py-1 text-[11px] font-semibold text-zinc-400">
                        {group.category}
                      </div>
                    ) : isDefaultRecentSection ? (
                      <div className="px-3 pt-1.5 pb-1 text-xs font-medium text-zinc-500">
                        Recent activity
                      </div>
                    ) : null}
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
                            className={`px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                              isActive ? 'bg-zinc-100/90' : 'hover:bg-zinc-50'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-xl bg-zinc-100/90 border border-zinc-200/60 flex items-center justify-center shrink-0">
                                {renderItemIcon(item)}
                              </div>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-zinc-900 truncate">
                                  {item.title}
                                </div>
                                {item.subtitle && (
                                  <div className="text-xs text-zinc-500 truncate mt-0.5">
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
                                  className="h-7 px-2.5 rounded-lg text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-100 border border-zinc-200/90 transition-colors cursor-pointer whitespace-nowrap"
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
                                  className="h-7 px-2.5 rounded-lg text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>Visit</span>
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2 shrink-0">
                                {item.shortcut && (
                                  <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono font-medium text-zinc-400 bg-zinc-50 border border-zinc-200/80 rounded">
                                    {item.shortcut}
                                  </kbd>
                                )}
                                <ChevronRight className="w-4 h-4 text-zinc-400" />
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
      </div>
    </div>
  );
};

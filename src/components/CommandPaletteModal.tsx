import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Command,
  Keyboard,
  Lock,
  Pill,
  Plus,
  Printer,
  Search,
  User,
  Users,
} from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import {
  buildCommandPaletteItems,
  type CommandPaletteCategory,
  type CommandPaletteItem,
} from '../utils/enterpriseHelpers';
import type { MedicineInventoryRecord, StudentRecord } from '../utils/nurseLogic';

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  isAdmin: boolean;
  students: StudentRecord[];
  medicines: MedicineInventoryRecord[];
  recentStudentIds: string[];
  todayVisitCount: number;
  onExecuteItem: (item: CommandPaletteItem) => void;
  onOpenStudentProfile: (studentId: string) => void;
}

const CATEGORY_ORDER: CommandPaletteCategory[] = [
  'Recent Students',
  'Students',
  'Quick Actions',
  'Navigate',
  'Medicines',
];

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  isAdmin,
  students,
  medicines,
  recentStudentIds,
  todayVisitCount,
  onExecuteItem,
  onOpenStudentProfile,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeItemRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [open]);

  const items = useMemo(
    () =>
      buildCommandPaletteItems({
        query,
        isAdmin,
        students,
        medicines,
        recentStudentIds,
        todayVisitCount,
      }),
    [query, isAdmin, students, medicines, recentStudentIds, todayVisitCount]
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    activeItemRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const grouped = useMemo(() => {
    const groups: Array<{ category: CommandPaletteCategory; items: Array<{ item: CommandPaletteItem; flatIdx: number }> }> = [];
    let flatIdx = 0;
    const byCategory = new Map<CommandPaletteCategory, CommandPaletteItem[]>();
    for (const item of items) {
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
  }, [items]);

  const flatOrderedItems = useMemo(
    () => grouped.flatMap((g) => g.items.map((entry) => entry.item)),
    [grouped]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (flatOrderedItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatOrderedItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + flatOrderedItems.length) % flatOrderedItems.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveIndex(flatOrderedItems.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const selected = flatOrderedItems[activeIndex] || flatOrderedItems[0];
      if (selected) {
        onClose();
        onExecuteItem(selected);
      }
    }
  };

  const renderItemIcon = (item: CommandPaletteItem) => {
    if (item.category === 'Students' || item.category === 'Recent Students') {
      return <User className="w-3.5 h-3.5 text-teal-700 shrink-0" />;
    }
    if (item.category === 'Medicines') {
      return <Pill className="w-3.5 h-3.5 text-zinc-500 shrink-0" />;
    }
    if (item.action.kind === 'new-visit') {
      return <Plus className="w-3.5 h-3.5 text-zinc-700 shrink-0" />;
    }
    if (item.action.kind === 'group-visit') {
      return <Users className="w-3.5 h-3.5 text-zinc-600 shrink-0" />;
    }
    if (item.action.kind === 'print-today') {
      return <Printer className="w-3.5 h-3.5 text-zinc-600 shrink-0" />;
    }
    if (item.action.kind === 'shortcuts') {
      return <Keyboard className="w-3.5 h-3.5 text-zinc-600 shrink-0" />;
    }
    if (item.action.kind === 'lock') {
      return <Lock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />;
    }
    return <ArrowRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />;
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Command Palette"
      titleId="global-quick-jump-title"
      subtitle="Search students, medicines, screens, or run instant infirmary actions"
      icon={<Command className="w-4 h-4 text-zinc-700" />}
      maxWidthClass="max-w-xl"
      footer={
        <div className="w-full flex items-center justify-between gap-3 text-[11px] text-zinc-500">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 font-mono text-[10px] bg-white border border-zinc-200 rounded">
                ↑↓
              </kbd>
              Move
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 font-mono text-[10px] bg-white border border-zinc-200 rounded">
                Enter
              </kbd>
              Select
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 font-mono text-[10px] bg-white border border-zinc-200 rounded">
                Esc
              </kbd>
              Close
            </span>
          </div>
          <span className="tabular-nums text-zinc-400">
            {flatOrderedItems.length} {flatOrderedItems.length === 1 ? 'result' : 'results'}
          </span>
        </div>
      }
    >
      <div data-testid="global-quick-jump-modal" className="space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            data-testid="global-quick-jump-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a student name, roll no, medicine, or command..."
            className="w-full h-10 pl-10 pr-3 rounded-xl border border-zinc-300 bg-zinc-50/70 focus:bg-white text-sm text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900"
          />
        </div>

        <div
          role="listbox"
          aria-label="Command palette results"
          className="max-h-80 overflow-y-auto rounded-xl border border-zinc-200/90 divide-y divide-zinc-100"
        >
          {grouped.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-zinc-500">
              No matching students, medicines, or commands found.
            </div>
          ) : (
            grouped.map((group) => (
              <div key={group.category} className="py-1.5">
                <div className="px-3.5 py-1 text-[11px] font-semibold text-zinc-400">
                  {group.category}
                </div>
                <div className="divide-y divide-zinc-100/60">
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
                        className={`px-3.5 py-2 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          isActive ? 'bg-teal-50/60' : 'hover:bg-zinc-50'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-7 h-7 rounded-lg bg-zinc-100/90 border border-zinc-200/70 flex items-center justify-center shrink-0">
                            {renderItemIcon(item)}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-zinc-950 truncate">
                              {item.title}
                            </div>
                            {item.subtitle && (
                              <div className="text-xs text-zinc-500 truncate tabular-nums">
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
                              data-testid="quick-jump-profile-btn"
                              onClick={() => {
                                onClose();
                                onOpenStudentProfile(item.studentId!);
                              }}
                              className="h-7 px-2.5 rounded-lg text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-100 transition-colors cursor-pointer"
                            >
                              Profile
                            </button>
                            <button
                              type="button"
                              data-testid="quick-jump-log-visit-btn"
                              onClick={() => {
                                onClose();
                                onExecuteItem(item);
                              }}
                              className="h-7 px-2.5 rounded-lg text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 transition-colors inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Visit</span>
                            </button>
                          </div>
                        ) : item.shortcut ? (
                          <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-semibold text-zinc-500 bg-white border border-zinc-200/90 rounded-md shrink-0">
                            {item.shortcut}
                          </kbd>
                        ) : isActive ? (
                          <span className="text-[11px] font-medium text-teal-800 shrink-0">
                            Enter ↵
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </ModalDialog>
  );
};

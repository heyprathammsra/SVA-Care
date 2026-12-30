import React, { useState, useRef, useEffect, useLayoutEffect, useId, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, Plus, Search } from 'lucide-react';
import {
  addCustomDropdownOption,
  mergeDropdownOptions,
  useCustomDropdownOptions,
} from '../utils/customDropdownStore';
import { computeSimilarSpellingScore } from '../utils/smartAutocomplete';

export interface CustomSelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface CustomSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: CustomSelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  size?: 'xs' | 'sm' | 'md';
  variant?: 'default' | 'subtle';
  className?: string;
  triggerClassName?: string;
  menuMinWidth?: number;
  leadingIcon?: React.ReactNode;
  allowCustom?: boolean;
  customOptionKey?: string;
  searchable?: boolean;
}

interface MenuCoords {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

function isDateOrTemporalField(descriptor: string, options: CustomSelectOption[]): boolean {
  if (/\b(month|date|year|period|quarter|academic\s*year)\b/i.test(descriptor)) {
    return true;
  }
  // Check if all options look like YYYY-MM or 4-digit years or month names
  if (
    options.length > 0 &&
    options.every(
      (o) =>
        /^\d{4}(-\d{2})?$/.test(o.value) ||
        /^\d{4}-\d{2,4}$/.test(o.value) ||
        /^(january|february|march|april|may|june|july|august|september|october|november|december)/i.test(
          o.label
        )
    )
  ) {
    return true;
  }
  return false;
}

function isStructuredEntityIdOptions(options: CustomSelectOption[]): boolean {
  if (options.length === 0) return false;
  // Detect dropdowns whose values are internal entity IDs (MED-001, ITM-001, DOC-001, __create_session__, etc.)
  // or strict enum filters ("all", "given", "none") where value !== label for most items
  return options.some(
    (o) =>
      /^(MED|ITM|DOC|STU|CAMP|VIS|OPD|CHK|REP|BILL)-\w+/i.test(o.value) ||
      o.value.startsWith('__')
  );
}

export const CustomSelect: React.FC<CustomSelectProps> = ({
  id,
  value,
  onChange,
  options,
  placeholder = 'Select...',
  ariaLabel,
  disabled = false,
  size = 'md',
  variant = 'default',
  className = '',
  triggerClassName = '',
  menuMinWidth,
  leadingIcon,
  allowCustom,
  customOptionKey,
  searchable = true,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState<number>(0);
  const [menuCoords, setMenuCoords] = useState<MenuCoords | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const generatedId = useId();
  const listboxId = `${id || generatedId}-listbox`;

  const descriptor = `${customOptionKey || ''} ${id || ''} ${ariaLabel || ''} ${placeholder || ''}`.trim();
  const temporal = useMemo(() => isDateOrTemporalField(descriptor, options), [descriptor, options]);
  const structuredIds = useMemo(() => isStructuredEntityIdOptions(options), [options]);

  const canCreateCustom =
    allowCustom !== undefined ? allowCustom : !temporal && !structuredIds;
  const showSearchInput = canCreateCustom || (searchable && !temporal && options.length >= 4);

  const resolvedStorageKey = useMemo(() => {
    if (!canCreateCustom) return undefined;
    return customOptionKey || id || ariaLabel || placeholder || 'custom_select';
  }, [canCreateCustom, customOptionKey, id, ariaLabel, placeholder]);

  // Subscribe to shared custom options for this dropdown key
  useCustomDropdownOptions(resolvedStorageKey);

  const mergedOptions = useMemo<CustomSelectOption[]>(() => {
    const baseMerged = canCreateCustom
      ? mergeDropdownOptions(resolvedStorageKey, options)
      : [...options];
    // Ensure current non-empty value is always represented in options so it renders cleanly
    const cleanVal = String(value || '').trim();
    if (
      cleanVal &&
      canCreateCustom &&
      !baseMerged.some(
        (o) =>
          o.value.toLowerCase() === cleanVal.toLowerCase() ||
          o.label.toLowerCase() === cleanVal.toLowerCase()
      )
    ) {
      return [...baseMerged, { value: cleanVal, label: cleanVal }];
    }
    return baseMerged;
  }, [canCreateCustom, resolvedStorageKey, options, value]);

  const filteredOptions = useMemo<CustomSelectOption[]>(() => {
    const q = searchQuery.trim();
    if (!q) return mergedOptions;
    const scored: Array<{ opt: CustomSelectOption; score: number }> = [];
    for (const opt of mergedOptions) {
      const labelScore = computeSimilarSpellingScore(q, opt.label);
      const subScore = opt.sublabel ? computeSimilarSpellingScore(q, opt.sublabel) : 0;
      const valScore = computeSimilarSpellingScore(q, opt.value);
      const best = Math.max(labelScore, subScore, valScore);
      if (best > 0) {
        scored.push({ opt, score: best });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.map((s) => s.opt);
  }, [mergedOptions, searchQuery]);

  const trimmedQuery = searchQuery.replace(/\s+/g, ' ').trim();
  const hasExactOptionMatch = useMemo(() => {
    if (!trimmedQuery) return true;
    const lower = trimmedQuery.toLowerCase();
    return mergedOptions.some(
      (o) => o.label.trim().toLowerCase() === lower || o.value.trim().toLowerCase() === lower
    );
  }, [mergedOptions, trimmedQuery]);

  const showAddCustomRow = canCreateCustom && trimmedQuery.length > 0 && !hasExactOptionMatch;
  const totalNavigableCount = filteredOptions.length + (showAddCustomRow ? 1 : 0);

  const selectedIndex = mergedOptions.findIndex((o) => o.value === value);
  const selectedOption = selectedIndex >= 0 ? mergedOptions[selectedIndex] : null;

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    if (rect.bottom < 0 || rect.top > vh) {
      setIsOpen(false);
      return;
    }

    const gutter = 8;
    const desiredWidth = Math.max(rect.width, menuMinWidth || (showSearchInput ? 220 : 0));
    const width = Math.min(desiredWidth, vw - gutter * 2);
    const left = Math.max(gutter, Math.min(rect.left, vw - width - gutter));

    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openBelow = spaceBelow >= 220 || spaceBelow >= spaceAbove;

    if (openBelow) {
      setMenuCoords({
        top: rect.bottom + 6,
        left,
        width,
        maxHeight: Math.max(140, Math.min(310, spaceBelow)),
      });
    } else {
      setMenuCoords({
        bottom: vh - rect.top + 6,
        left,
        width,
        maxHeight: Math.max(140, Math.min(310, spaceAbove)),
      });
    }
  }, [menuMinWidth, showSearchInput]);

  useLayoutEffect(() => {
    if (!isOpen) {
      setMenuCoords(null);
      return;
    }
    updateMenuPosition();
  }, [isOpen, updateMenuPosition]);

  useEffect(() => {
    if (!isOpen) {
      setSearchQuery('');
      return;
    }
    if (showSearchInput) {
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    }
  }, [isOpen, showSearchInput]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (listRef.current?.contains(target)) return;
      setIsOpen(false);
    };

    const handleScrollOrResize = (e: Event) => {
      if (e.target && listRef.current && listRef.current.contains(e.target as Node)) {
        return;
      }
      updateMenuPosition();
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('resize', handleScrollOrResize, { passive: true });
    window.addEventListener('scroll', handleScrollOrResize, { passive: true, capture: true });
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, { capture: true });
    };
  }, [isOpen, updateMenuPosition]);

  const handleToggle = () => {
    if (disabled) return;
    if (!isOpen) {
      setSearchQuery('');
      setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0);
      setIsOpen(true);
    } else {
      setIsOpen(false);
    }
  };

  const handleSelect = (optionValue: string) => {
    onChange(optionValue);
    setIsOpen(false);
    setSearchQuery('');
  };

  const handleAddAndUseCustom = () => {
    if (!trimmedQuery) return;
    if (resolvedStorageKey) {
      addCustomDropdownOption(resolvedStorageKey, trimmedQuery);
    }
    onChange(trimmedQuery);
    setIsOpen(false);
    setSearchQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setSearchQuery('');
        setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0);
        setIsOpen(true);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (totalNavigableCount > 0) {
        setHighlightedIndex((prev) => (prev + 1) % totalNavigableCount);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (totalNavigableCount > 0) {
        setHighlightedIndex(
          (prev) => (prev - 1 + totalNavigableCount) % totalNavigableCount
        );
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
        handleSelect(filteredOptions[highlightedIndex].value);
      } else if (showAddCustomRow) {
        handleAddAndUseCustom();
      }
    } else if (e.key === ' ' && e.target !== searchInputRef.current) {
      e.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
        handleSelect(filteredOptions[highlightedIndex].value);
      }
    } else if (e.key === 'Tab') {
      setIsOpen(false);
    }
  };

  const heightClasses =
    size === 'xs'
      ? 'h-8 px-2.5 text-xs rounded-lg'
      : size === 'sm'
        ? 'h-9 px-3 text-xs rounded-xl'
        : 'h-10 px-3.5 text-xs rounded-xl';
  const surfaceClasses = triggerClassName
    ? triggerClassName
    : variant === 'subtle'
      ? 'bg-zinc-50/80 hover:bg-zinc-100/80 border-zinc-200/90'
      : 'bg-white hover:bg-zinc-50 border-zinc-200/90';

  const menuPortal =
    isOpen && menuCoords && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={listRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              top: menuCoords.top !== undefined ? `${menuCoords.top}px` : undefined,
              bottom: menuCoords.bottom !== undefined ? `${menuCoords.bottom}px` : undefined,
              left: `${menuCoords.left}px`,
              width: `${menuCoords.width}px`,
              maxHeight: `${menuCoords.maxHeight}px`,
            }}
            className={`z-[120] flex flex-col bg-white border border-slate-200/80 rounded-[18px] shadow-[0_18px_42px_-12px_rgba(15,23,42,0.16)] overflow-hidden ${
              menuCoords.top !== undefined ? 'dropdown-enter-down' : 'dropdown-enter-up'
            }`}
          >
            {showSearchInput && (
              <div className="p-2 border-b border-slate-100 bg-[#F8FAFB] shrink-0">
                <div className="relative flex items-center">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setHighlightedIndex(0);
                    }}
                    onKeyDown={handleKeyDown}
                    placeholder={
                      canCreateCustom ? 'Type to search or add new...' : 'Filter options...'
                    }
                    className="spotlight-search-input w-full h-9 sm:h-8 pl-8 pr-2.5 text-xs bg-white border border-slate-200/80 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2E8B63]"
                  />
                </div>
              </div>
            )}

            <div className="overflow-y-auto overscroll-contain no-scrollbar p-1.5 space-y-0.5">
              {filteredOptions.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={`${opt.value}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => handleSelect(opt.value)}
                    className={`w-full px-3 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2 transition-colors duration-150 cursor-pointer ${
                      isSelected
                        ? 'bg-[#ECF8F1] text-[#14593C] font-semibold'
                        : isHighlighted
                          ? 'bg-[#F4F7F9] text-slate-900 font-medium'
                          : 'text-slate-700 hover:bg-[#F4F7F9]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block truncate">{opt.label}</span>
                      {opt.sublabel && (
                        <span className="block text-xs text-slate-500 truncate mt-0.5">
                          {opt.sublabel}
                        </span>
                      )}
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#2E8B63] shrink-0" />}
                  </button>
                );
              })}

              {showAddCustomRow && (
                <button
                  type="button"
                  role="option"
                  aria-selected={highlightedIndex === filteredOptions.length}
                  onMouseEnter={() => setHighlightedIndex(filteredOptions.length)}
                  onClick={handleAddAndUseCustom}
                  className={`w-full px-3 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2 transition-colors duration-150 cursor-pointer border-t border-slate-100 mt-0.5 ${
                    highlightedIndex === filteredOptions.length
                      ? 'bg-[#E4F5EC] text-[#14593C] font-semibold'
                      : 'text-slate-800 bg-[#F8FAFB] hover:bg-[#ECF8F1] font-medium'
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0 truncate">
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Add &amp; use &ldquo;{trimmedQuery}&rdquo;</span>
                  </span>
                  <span
                    className={`text-xs shrink-0 ${
                      highlightedIndex === filteredOptions.length
                        ? 'text-[#2E8B63]'
                        : 'text-slate-500'
                    }`}
                  >
                    Save option
                  </span>
                </button>
              )}

              {filteredOptions.length === 0 && !showAddCustomRow && (
                <div className="px-3 py-2.5 text-xs text-slate-500 text-center">
                  No matching options
                </div>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
        className={`w-full ${heightClasses} ${surfaceClasses} border font-medium text-slate-800 flex items-center justify-between gap-2 transition-colors duration-150 focus:outline-none focus:bg-white focus:border-[#2E8B63] focus:ring-2 focus:ring-[#2E8B63]/12 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer select-none no-press`}
      >
        <span
          className={`flex items-center gap-1.5 min-w-0 truncate text-left ${
            selectedOption ? 'text-slate-900' : 'text-slate-500'
          }`}
        >
          {leadingIcon && <span className="shrink-0 flex items-center">{leadingIcon}</span>}
          <span className="truncate">
            {selectedOption ? selectedOption.label : value || placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-150 ease-out ${
            isOpen ? 'rotate-180 text-slate-800' : ''
          }`}
        />
      </button>

      {menuPortal}
    </div>
  );
};

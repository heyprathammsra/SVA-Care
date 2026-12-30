import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Plus, Check } from 'lucide-react';
import { computeSimilarSpellingScore } from '../utils/smartAutocomplete';

export interface StoreSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  meta?: string;
  metaTone?: 'default' | 'warning' | 'danger';
  disabled?: boolean;
}

interface StoreSmartSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: StoreSelectOption[];
  placeholder?: string;
  allowCustom?: boolean;
  customMode?: 'live' | 'commit';
  customLabelPrefix?: string;
  emptyMessage?: string;
  ariaLabel?: string;
  className?: string;
  inputClassName?: string;
  disabled?: boolean;
  clearable?: boolean;
  searchable?: boolean;
  variant?: 'default' | 'cell';
  size?: 'sm' | 'md';
  onArrowVertical?: (direction: -1 | 1) => void;
  footerAction?: {
    label: string;
    onClick: () => void;
  };
}

function matchScore(query: string, option: StoreSelectOption): number {
  const q = query.trim();
  if (!q) return 1;
  const labelScore = computeSimilarSpellingScore(q, option.label);
  const subScore = option.sublabel ? Math.round(computeSimilarSpellingScore(q, option.sublabel) * 0.85) : 0;
  const metaScore = option.meta ? Math.round(computeSimilarSpellingScore(q, option.meta) * 0.6) : 0;
  return Math.max(labelScore, subScore, metaScore);
}

export const StoreSmartSelect: React.FC<StoreSmartSelectProps> = ({
  id,
  value,
  onChange,
  options,
  placeholder = 'Select or type...',
  allowCustom = false,
  customMode = 'live',
  customLabelPrefix = 'Add & use',
  emptyMessage = 'No matches found',
  ariaLabel,
  className = '',
  inputClassName = '',
  disabled = false,
  clearable = false,
  searchable = true,
  variant = 'default',
  size = 'md',
  onArrowVertical,
  footerAction,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const didCommitOrCloseRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hasTyped, setHasTyped] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    flipUp: boolean;
  } | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  );

  const displayText = open ? query : selectedOption ? selectedOption.label : value;

  const { filtered, isFuzzyOnly, hasStrongMatch } = useMemo(() => {
    const q = hasTyped ? query.trim() : '';
    if (!q) return { filtered: options, isFuzzyOnly: false, hasStrongMatch: true };
    const scored = options
      .map((opt) => ({ opt, score: matchScore(q, opt) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.opt.label.localeCompare(b.opt.label));
    const hasExactOrSub = scored.some((item) => item.score >= 70);
    return {
      filtered: scored.map((item) => item.opt),
      isFuzzyOnly: scored.length > 0 && !hasExactOrSub,
      hasStrongMatch: hasExactOrSub,
    };
  }, [options, query, hasTyped]);

  const showCustomOption = useMemo(() => {
    if (!allowCustom) return false;
    const trimmed = query.trim();
    if (!trimmed) return false;
    if (!hasTyped && customMode === 'live' && trimmed === value) {
      return false;
    }
    return !options.some(
      (opt) =>
        opt.label.toLowerCase() === trimmed.toLowerCase() ||
        opt.value.toLowerCase() === trimmed.toLowerCase()
    );
  }, [allowCustom, customMode, hasTyped, query, options, value]);

  const totalChoices = filtered.length + (showCustomOption ? 1 : 0);

  const updateCoords = () => {
    const el = wrapperRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const bottomReserve = window.innerWidth < 640 ? 72 : 12;
    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - bottomReserve);
    const spaceAbove = Math.max(0, rect.top - 12);
    const flipUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const availableSpace = flipUp ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(120, Math.min(288, availableSpace - 6));
    const maxWidth = Math.max(180, window.innerWidth - 24);
    const width = Math.min(Math.max(rect.width, 250), maxWidth);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    setCoords({
      top: flipUp ? rect.top - 6 : rect.bottom + 6,
      left,
      width,
      maxHeight,
      flipUp,
    });
  };

  useEffect(() => {
    if (!open) return;
    updateCoords();
    const handleScrollOrResize = () => updateCoords();
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const commitDraft = (rawQuery: string) => {
    if (!allowCustom) return;
    const trimmed = rawQuery.trim();
    if (trimmed) {
      if (customMode === 'commit') {
        const exact = options.find(
          (opt) =>
            opt.label.toLowerCase() === trimmed.toLowerCase() ||
            opt.value.toLowerCase() === trimmed.toLowerCase()
        );
        const nextVal = exact ? exact.value : trimmed;
        if (nextVal !== value) onChange(nextVal);
      } else if (trimmed !== value) {
        onChange(trimmed);
      }
    } else if (customMode === 'commit' && !selectedOption && value) {
      onChange('');
    }
  };

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: PointerEvent | MouseEvent) => {
      const target = e.target as Node | null;
      if (target && wrapperRef.current?.contains(target)) return;
      if (target && menuRef.current?.contains(target)) return;
      if (!didCommitOrCloseRef.current) {
        if (hasTyped) commitDraft(query);
        didCommitOrCloseRef.current = true;
      }
      setOpen(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [open, allowCustom, customMode, hasTyped, options, query, onChange, selectedOption, value]);

  const isSearchable = searchable || allowCustom;
  const triggerLabel = ariaLabel || placeholder;
  const listboxId = `${id || triggerLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-listbox`;

  const handleOpen = () => {
    if (disabled) return;
    didCommitOrCloseRef.current = false;
    setHasTyped(false);
    if (isSearchable) {
      if (allowCustom && customMode === 'commit') {
        setQuery(selectedOption ? '' : value);
      } else {
        setQuery(allowCustom ? value : '');
      }
    } else {
      setQuery('');
    }
    const selectedIdx = options.findIndex((o) => o.value === value && !o.disabled);
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0);
    setOpen(true);
    updateCoords();
  };

  const commitOption = (val: string) => {
    didCommitOrCloseRef.current = true;
    setHasTyped(false);
    onChange(val);
    setQuery(allowCustom && customMode === 'live' ? val : '');
    setOpen(false);
    if (isSearchable) {
      inputRef.current?.blur();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'Enter' || (!isSearchable && e.key === ' ')) {
        e.preventDefault();
        handleOpen();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (onArrowVertical) onArrowVertical(1);
        else handleOpen();
      } else if (e.key === 'ArrowUp' && onArrowVertical) {
        e.preventDefault();
        onArrowVertical(-1);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (totalChoices > 0) setActiveIndex((prev) => (prev + 1) % totalChoices);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (totalChoices > 0) setActiveIndex((prev) => (prev - 1 + totalChoices) % totalChoices);
    } else if (e.key === 'Enter' || (!isSearchable && e.key === ' ')) {
      e.preventDefault();
      if (activeIndex < filtered.length && filtered[activeIndex] && !filtered[activeIndex].disabled) {
        commitOption(filtered[activeIndex].value);
      } else if (showCustomOption && query.trim()) {
        commitOption(query.trim());
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      didCommitOrCloseRef.current = true;
      setHasTyped(false);
      setOpen(false);
      if (isSearchable) inputRef.current?.blur();
    } else if (e.key === 'Tab') {
      if (!didCommitOrCloseRef.current) {
        if (hasTyped) commitDraft(query);
        didCommitOrCloseRef.current = true;
      }
      setHasTyped(false);
      setOpen(false);
    }
  };

  const showClear = clearable && !disabled && !open && Boolean(value);
  const heightClass = size === 'sm' ? 'h-9 text-xs' : 'h-10 text-sm';

  return (
    <div ref={wrapperRef} className={`relative ${className}`}>
      {isSearchable ? (
        <>
          <input
            ref={inputRef}
            id={id}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={open ? listboxId : undefined}
            aria-autocomplete="list"
            aria-label={triggerLabel}
            autoComplete="off"
            disabled={disabled}
            value={displayText}
            placeholder={placeholder}
            onFocus={handleOpen}
            onClick={() => {
              if (!open) handleOpen();
            }}
        onBlur={(e) => {
          const nextTarget = e.relatedTarget as Node | null;
          if (
            nextTarget &&
            (wrapperRef.current?.contains(nextTarget) || menuRef.current?.contains(nextTarget))
          ) {
            return;
          }
          if (open && !didCommitOrCloseRef.current) {
            if (hasTyped) commitDraft(query);
            didCommitOrCloseRef.current = true;
            setOpen(false);
          }
        }}
        onChange={(e) => {
          const next = e.target.value;
          const trimmed = next.trim();
          didCommitOrCloseRef.current = false;
          setHasTyped(true);
          setQuery(next);
          if (allowCustom && trimmed) {
            const scored = options
              .map((opt) => ({ opt, score: matchScore(trimmed, opt) }))
              .filter((item) => item.score > 0);
            const hasStrong = scored.some((item) => item.score >= 70);
            const isExactOrInList = options.some(
              (opt) =>
                opt.label.toLowerCase() === trimmed.toLowerCase() ||
                opt.value.toLowerCase() === trimmed.toLowerCase()
            );
            setActiveIndex(!hasStrong && !isExactOrInList ? scored.length : 0);
          } else {
            setActiveIndex(0);
          }
          if (!open) {
            setOpen(true);
            updateCoords();
          }
          if (allowCustom && customMode === 'live') {
            onChange(next);
          } else if (next === '' && customMode === 'live') {
            onChange('');
          }
        }}
        onKeyDown={handleKeyDown}
        className={
          variant === 'cell'
            ? `w-full h-10 pl-3 ${showClear ? 'pr-16' : 'pr-9'} text-sm font-medium text-zinc-950 bg-transparent focus:bg-white border-0 rounded-none placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#2E8B63]/65 transition-colors disabled:bg-zinc-50 disabled:text-zinc-400 truncate ${inputClassName}`
            : `w-full ${heightClass} pl-3.5 ${showClear ? 'pr-16' : 'pr-10'} text-zinc-950 bg-[#F4F7F9] focus:bg-white border border-slate-200/80 rounded-xl placeholder:text-slate-400 focus:outline-none focus:border-[#2E8B63]/70 focus:ring-3 focus:ring-[#2E8B63]/13 transition-colors disabled:bg-zinc-100/70 disabled:text-zinc-400 ${inputClassName}`
        }
      />
      <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
        {showClear && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={`Clear ${triggerLabel}`}
            onMouseDown={(e) => {
              e.preventDefault();
              setHasTyped(false);
              onChange('');
              setQuery('');
            }}
            className="w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-900 hover:bg-slate-200/70 cursor-pointer"
          >
            <span className="text-sm leading-none">&times;</span>
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          aria-label="Toggle options"
          disabled={disabled}
          onMouseDown={(e) => {
            e.preventDefault();
            if (open) {
              if (hasTyped && !didCommitOrCloseRef.current) {
                commitDraft(query);
                didCommitOrCloseRef.current = true;
              }
              setOpen(false);
            } else if (document.activeElement === inputRef.current) {
              handleOpen();
            } else {
              inputRef.current?.focus();
            }
          }}
          className="w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-900 hover:bg-slate-100/80 cursor-pointer disabled:pointer-events-none"
        >
          <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-150 ${open ? 'rotate-180 text-[#2E8B63]' : ''}`} />
        </button>
      </div>
        </>
      ) : (
        <button
          id={id}
          type="button"
          role="combobox"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-label={triggerLabel}
          onClick={() => {
            if (open) setOpen(false);
            else handleOpen();
          }}
          onKeyDown={handleKeyDown}
          className={`w-full ${heightClass} px-3.5 text-left font-medium bg-[#F4F7F9] hover:bg-[#EEF2F5]/80 border rounded-xl flex items-center justify-between gap-2 transition-colors focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
            open
              ? 'bg-white border-[#2E8B63]/70 ring-3 ring-[#2E8B63]/13'
              : 'border-slate-200/80 focus:bg-white focus:border-[#2E8B63]/70 focus:ring-3 focus:ring-[#2E8B63]/13'
          } ${inputClassName}`}
        >
          <span className={`truncate ${selectedOption ? 'text-slate-900' : 'text-slate-400 font-normal'}`}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
              open ? 'rotate-180 text-[#2E8B63]' : 'text-slate-400'
            }`}
          />
        </button>
      )}

      {open &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={`${triggerLabel} options`}
            style={{
              position: 'fixed',
              top: coords.flipUp ? undefined : coords.top,
              bottom: coords.flipUp ? window.innerHeight - coords.top : undefined,
              left: Math.max(8, Math.min(coords.left, window.innerWidth - coords.width - 8)),
              width: Math.min(coords.width, window.innerWidth - 16),
              maxHeight: coords.maxHeight,
              zIndex: 9999,
            }}
            className={`bg-white border border-slate-200/80 rounded-[18px] shadow-[0_18px_42px_-12px_rgba(15,23,42,0.16)] overflow-hidden flex flex-col ${
              coords.flipUp ? 'dropdown-enter-up' : 'dropdown-enter-down'
            }`}
          >
            <div className="overflow-y-auto enterprise-scroll p-1.5 space-y-0.5 flex-1">
              {isFuzzyOnly && !hasStrongMatch && (
                <div className="px-3 pt-1.5 pb-1 text-xs font-medium text-slate-500">
                  Closest matches
                </div>
              )}
              {filtered.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === activeIndex;
                const metaColor =
                  opt.metaTone === 'danger'
                    ? 'text-rose-600 font-semibold'
                    : opt.metaTone === 'warning'
                      ? 'text-[#14593C] font-medium'
                      : 'text-slate-500 font-medium';
                return (
                  <button
                    key={opt.value}
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      if (!opt.disabled) commitOption(opt.value);
                    }}
                    className={`w-full px-3 py-2 rounded-xl text-left flex items-center justify-between gap-2 text-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      isSelected
                        ? 'bg-[#ECF8F1] text-[#14593C]'
                        : isHighlighted
                          ? 'bg-[#F4F7F9] text-slate-900'
                          : 'text-slate-800 hover:bg-[#F4F7F9]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className={`truncate ${isSelected ? 'font-semibold' : 'font-medium'}`}>
                        {opt.label}
                      </div>
                      {opt.sublabel && (
                        <div className="text-xs text-slate-500 truncate mt-0.5 tabular-nums">
                          {opt.sublabel}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {opt.meta && (
                        <span className={`text-xs font-mono tabular-nums whitespace-nowrap ${metaColor}`}>
                          {opt.meta}
                        </span>
                      )}
                      {isSelected && <Check className="w-4 h-4 text-[#2E8B63]" />}
                    </div>
                  </button>
                );
              })}

              {showCustomOption && (
                <button
                  ref={(el) => {
                    itemRefs.current[filtered.length] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={activeIndex === filtered.length}
                  onMouseEnter={() => setActiveIndex(filtered.length)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commitOption(query.trim());
                  }}
                  className={`w-full px-3 py-2 rounded-xl text-left flex items-center gap-2 text-sm mt-0.5 border-t border-slate-100 cursor-pointer ${
                    activeIndex === filtered.length
                      ? 'bg-[#ECF8F1] text-[#14593C] font-semibold'
                      : 'text-slate-800 hover:bg-[#F4F7F9]'
                  }`}
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {customLabelPrefix} <span className="font-semibold">"{query.trim()}"</span>
                  </span>
                </button>
              )}

              {filtered.length === 0 && !showCustomOption && (
                <div className="px-3 py-5 text-sm text-slate-500 text-center">{emptyMessage}</div>
              )}
            </div>

            {footerAction && (
              <div className="border-t border-slate-100 bg-[#F8FAFB] p-1.5 shrink-0">
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setOpen(false);
                    footerAction.onClick();
                  }}
                  className="w-full px-3 py-2 rounded-xl text-left flex items-center gap-2 text-sm font-semibold text-[#14593C] hover:bg-[#ECF8F1] transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span className="truncate">{footerAction.label}</span>
                </button>
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};

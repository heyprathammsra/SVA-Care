import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Plus, Check } from 'lucide-react';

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
  customLabelPrefix?: string;
  emptyMessage?: string;
  ariaLabel?: string;
  className?: string;
  inputClassName?: string;
  disabled?: boolean;
  clearable?: boolean;
  footerAction?: {
    label: string;
    onClick: () => void;
  };
}

function matchScore(query: string, option: StoreSelectOption): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const label = option.label.toLowerCase();
  const sub = (option.sublabel || '').toLowerCase();
  const meta = (option.meta || '').toLowerCase();
  if (label === q) return 100;
  if (label.startsWith(q)) return 80;
  if (label.includes(q)) return 60;
  if (sub.includes(q) || meta.includes(q)) return 40;
  return 0;
}

export const StoreSmartSelect: React.FC<StoreSmartSelectProps> = ({
  id,
  value,
  onChange,
  options,
  placeholder = 'Select or type...',
  allowCustom = false,
  customLabelPrefix = 'Add & use',
  emptyMessage = 'No matches found',
  ariaLabel,
  className = '',
  inputClassName = '',
  disabled = false,
  clearable = false,
  footerAction,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; flipUp: boolean } | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  );

  const displayText = open ? query : selectedOption ? selectedOption.label : value;

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return options;
    return options
      .map((opt) => ({ opt, score: matchScore(q, opt) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.opt.label.localeCompare(b.opt.label))
      .map((item) => item.opt);
  }, [options, query]);

  const showCustomOption = useMemo(() => {
    if (!allowCustom) return false;
    const trimmed = query.trim();
    if (!trimmed) return false;
    return !options.some(
      (opt) => opt.label.toLowerCase() === trimmed.toLowerCase() || opt.value.toLowerCase() === trimmed.toLowerCase()
    );
  }, [allowCustom, query, options]);

  const totalChoices = filtered.length + (showCustomOption ? 1 : 0);

  const updateCoords = () => {
    const el = wrapperRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const bottomReserve = window.innerWidth < 640 ? 72 : 12;
    const spaceBelow = window.innerHeight - rect.bottom - bottomReserve;
    const flipUp = spaceBelow < 240 && rect.top > spaceBelow;
    const maxWidth = Math.max(180, window.innerWidth - 24);
    const width = Math.min(Math.max(rect.width, 250), maxWidth);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    setCoords({
      top: flipUp ? rect.top - 6 : rect.bottom + 6,
      left,
      width,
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

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapperRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      if (allowCustom && query.trim()) {
        onChange(query.trim());
      }
      setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open, allowCustom, query, onChange]);

  const handleOpen = () => {
    if (disabled) return;
    setQuery(allowCustom ? value : '');
    const selectedIdx = options.findIndex((o) => o.value === value && !o.disabled);
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0);
    setOpen(true);
    updateCoords();
  };

  const commitOption = (val: string) => {
    onChange(val);
    setQuery(allowCustom ? val : '');
    setOpen(false);
    inputRef.current?.blur();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        e.preventDefault();
        handleOpen();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (totalChoices > 0) setActiveIndex((prev) => (prev + 1) % totalChoices);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (totalChoices > 0) setActiveIndex((prev) => (prev - 1 + totalChoices) % totalChoices);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex < filtered.length && filtered[activeIndex] && !filtered[activeIndex].disabled) {
        commitOption(filtered[activeIndex].value);
      } else if (showCustomOption && query.trim()) {
        commitOption(query.trim());
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      inputRef.current?.blur();
    } else if (e.key === 'Tab') {
      if (allowCustom && query.trim()) {
        onChange(query.trim());
      }
      setOpen(false);
    }
  };

  const showClear = clearable && !disabled && !open && Boolean(value);

  return (
    <div ref={wrapperRef} className={`relative ${className}`}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
        autoComplete="off"
        disabled={disabled}
        value={displayText}
        placeholder={placeholder}
        onFocus={handleOpen}
        onClick={() => {
          if (!open) handleOpen();
        }}
        onChange={(e) => {
          const next = e.target.value;
          setQuery(next);
          setActiveIndex(0);
          if (!open) setOpen(true);
          if (allowCustom) {
            onChange(next);
          } else if (next === '') {
            onChange('');
          }
        }}
        onKeyDown={handleKeyDown}
        className={`w-full h-10 pl-3.5 ${showClear ? 'pr-13' : 'pr-8'} text-sm text-zinc-950 bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 transition-colors disabled:bg-zinc-100/70 disabled:text-zinc-400 ${inputClassName}`}
      />
      <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
        {showClear && (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Clear selection"
            onMouseDown={(e) => {
              e.preventDefault();
              onChange('');
              setQuery('');
            }}
            className="w-5 h-5 rounded-md flex items-center justify-center text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200/70 cursor-pointer"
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
            if (open) setOpen(false);
            else {
              inputRef.current?.focus();
              handleOpen();
            }
          }}
          className="w-5 h-5 flex items-center justify-center text-zinc-400 hover:text-zinc-700 cursor-pointer disabled:pointer-events-none"
        >
          <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {open &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: coords.flipUp ? undefined : coords.top,
              bottom: coords.flipUp ? window.innerHeight - coords.top : undefined,
              left: Math.max(8, Math.min(coords.left, window.innerWidth - coords.width - 8)),
              width: Math.min(coords.width, window.innerWidth - 16),
              zIndex: 9999,
            }}
            className={`bg-white border border-zinc-200/90 rounded-xl shadow-[0_16px_36px_-10px_rgba(0,0,0,0.14)] overflow-hidden flex flex-col max-h-72 ${
              coords.flipUp ? 'dropdown-enter-up' : 'dropdown-enter-down'
            }`}
          >
            <div className="overflow-y-auto no-scrollbar p-1 flex-1">
              {filtered.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === activeIndex;
                const metaColor =
                  opt.metaTone === 'danger'
                    ? 'text-rose-600 font-semibold'
                    : opt.metaTone === 'warning'
                      ? 'text-amber-700 font-semibold'
                      : 'text-zinc-500 font-medium';
                return (
                  <button
                    key={opt.value}
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    disabled={opt.disabled}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      if (!opt.disabled) commitOption(opt.value);
                    }}
                    className={`w-full px-3 py-2.5 rounded-lg text-left flex items-center justify-between gap-2 text-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      isHighlighted ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-800 hover:bg-zinc-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{opt.label}</div>
                      {opt.sublabel && (
                        <div className="text-xs text-zinc-500 truncate mt-0.5 tabular-nums">
                          {opt.sublabel}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {opt.meta && (
                        <span className={`text-xs tabular-nums whitespace-nowrap ${metaColor}`}>
                          {opt.meta}
                        </span>
                      )}
                      {isSelected && <Check className="w-4 h-4 text-teal-700" />}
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
                  onMouseEnter={() => setActiveIndex(filtered.length)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commitOption(query.trim());
                  }}
                  className={`w-full px-3 py-2.5 rounded-lg text-left flex items-center gap-2 text-sm mt-0.5 border-t border-zinc-100 cursor-pointer ${
                    activeIndex === filtered.length
                      ? 'bg-zinc-100 text-zinc-950'
                      : 'text-teal-700 hover:bg-zinc-50'
                  }`}
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {customLabelPrefix} <span className="font-semibold">"{query.trim()}"</span>
                  </span>
                </button>
              )}

              {filtered.length === 0 && !showCustomOption && (
                <div className="px-3 py-5 text-sm text-zinc-400 text-center">{emptyMessage}</div>
              )}
            </div>

            {footerAction && (
              <div className="border-t border-zinc-100 bg-zinc-50/70 p-1 shrink-0">
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setOpen(false);
                    footerAction.onClick();
                  }}
                  className="w-full px-3 py-2.5 rounded-lg text-left flex items-center gap-2 text-sm font-semibold text-teal-700 hover:bg-teal-50/80 transition-colors cursor-pointer"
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

import React, { useState, useRef, useEffect, useLayoutEffect, useId, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';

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
}

interface MenuCoords {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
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
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [menuCoords, setMenuCoords] = useState<MenuCoords | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const generatedId = useId();
  const listboxId = `${id || generatedId}-listbox`;

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Close if the trigger scrolled completely out of the viewport
    if (rect.bottom < 0 || rect.top > vh) {
      setIsOpen(false);
      return;
    }

    const gutter = 8;
    const desiredWidth = Math.max(rect.width, menuMinWidth || 0);
    const width = Math.min(desiredWidth, vw - gutter * 2);
    const left = Math.max(gutter, Math.min(rect.left, vw - width - gutter));

    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openBelow = spaceBelow >= 200 || spaceBelow >= spaceAbove;

    if (openBelow) {
      setMenuCoords({
        top: rect.bottom + 6,
        left,
        width,
        maxHeight: Math.max(120, Math.min(280, spaceBelow)),
      });
    } else {
      setMenuCoords({
        bottom: vh - rect.top + 6,
        left,
        width,
        maxHeight: Math.max(120, Math.min(280, spaceAbove)),
      });
    }
  }, [menuMinWidth]);

  useLayoutEffect(() => {
    if (!isOpen) {
      setMenuCoords(null);
      return;
    }
    updateMenuPosition();
  }, [isOpen, updateMenuPosition]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (listRef.current?.contains(target)) return;
      setIsOpen(false);
    };

    const handleScrollOrResize = (e: Event) => {
      // Ignore scrolling inside the dropdown list itself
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

  useEffect(() => {
    if (isOpen && listRef.current && highlightedIndex >= 0) {
      const itemEl = listRef.current.children[highlightedIndex] as HTMLElement | undefined;
      if (itemEl && typeof itemEl.scrollIntoView === 'function') {
        itemEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [isOpen, highlightedIndex]);

  const handleToggle = () => {
    if (disabled) return;
    if (!isOpen) {
      setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0);
      setIsOpen(true);
    } else {
      setIsOpen(false);
    }
  };

  const handleSelect = (optionValue: string) => {
    onChange(optionValue);
    setIsOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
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
      setHighlightedIndex((prev) => (prev + 1) % Math.max(1, options.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev - 1 + Math.max(1, options.length)) % Math.max(1, options.length));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < options.length) {
        handleSelect(options[highlightedIndex].value);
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
            className={`z-[120] overflow-y-auto overscroll-contain bg-white border border-zinc-200 rounded-xl shadow-[0_12px_32px_-8px_rgba(15,23,42,0.16)] p-1 ${
              menuCoords.top !== undefined ? 'dropdown-enter-down' : 'dropdown-enter-up'
            }`}
          >
            {options.map((opt, idx) => {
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
                  className={`w-full px-3 py-2 rounded-lg text-left text-xs flex items-center justify-between gap-2 transition-colors duration-150 cursor-pointer ${
                    isSelected
                      ? 'bg-zinc-100 text-zinc-950 font-semibold'
                      : isHighlighted
                        ? 'bg-zinc-50 text-zinc-900 font-medium'
                        : 'text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <span className="block truncate">{opt.label}</span>
                    {opt.sublabel && (
                      <span className="block text-xs text-zinc-400 truncate mt-0.5">
                        {opt.sublabel}
                      </span>
                    )}
                  </div>
                  {isSelected && <Check className="w-3.5 h-3.5 text-zinc-900 shrink-0" />}
                </button>
              );
            })}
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
        className={`w-full ${heightClasses} ${surfaceClasses} border font-medium text-zinc-800 flex items-center justify-between gap-2 transition-colors duration-150 focus:outline-none focus:bg-white focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer select-none no-press`}
      >
        <span className={`flex items-center gap-1.5 min-w-0 truncate text-left ${selectedOption ? 'text-zinc-900' : 'text-zinc-400'}`}>
          {leadingIcon && <span className="shrink-0 flex items-center">{leadingIcon}</span>}
          <span className="truncate">{selectedOption ? selectedOption.label : placeholder}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-zinc-400 shrink-0 transition-transform duration-150 ease-out ${
            isOpen ? 'rotate-180 text-zinc-800' : ''
          }`}
        />
      </button>

      {menuPortal}
    </div>
  );
};

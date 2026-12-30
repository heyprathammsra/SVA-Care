import React, {
  createContext,
  useContext,
  useMemo,
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  useId,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, CornerDownLeft, Plus } from 'lucide-react';
import type { NurseDatabase } from '../utils/nurseLogic';
import {
  buildSmartAutocompleteIndex,
  querySmartSuggestions,
  type AutocompleteDomain,
  type SuggestionEntry,
  type RankedSuggestion,
} from '../utils/smartAutocomplete';
import {
  addCustomDropdownOption,
  learnCustomDropdownValue,
  mergeStringDropdownOptions,
  useCustomDropdownOptions,
} from '../utils/customDropdownStore';
import {
  getCaretPlainTextOffset,
  renderRichRunsToElement,
  serializeRichElementToCanonical,
  setCaretPlainTextOffset,
  stripRichFormatting,
} from '../utils/richText';

interface SmartAutocompleteContextValue {
  index: SuggestionEntry[];
}

const SmartAutocompleteContext = createContext<SmartAutocompleteContextValue>({
  index: [],
});

export const SmartAutocompleteProvider: React.FC<{
  db: NurseDatabase;
  children: React.ReactNode;
}> = ({ db, children }) => {
  const index = useMemo(() => buildSmartAutocompleteIndex(db), [db]);
  const value = useMemo(() => ({ index }), [index]);
  return (
    <SmartAutocompleteContext.Provider value={value}>
      {children}
    </SmartAutocompleteContext.Provider>
  );
};

export function useSmartAutocompleteIndex(): SuggestionEntry[] {
  return useContext(SmartAutocompleteContext).index;
}

interface DropdownCoords {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

function renderHighlightedText(item: RankedSuggestion): React.ReactNode {
  const { text, matchStart, matchEnd } = item;
  if (matchStart < 0 || matchEnd <= matchStart || matchEnd > text.length) {
    return <span>{text}</span>;
  }
  const before = text.slice(0, matchStart);
  const match = text.slice(matchStart, matchEnd);
  const after = text.slice(matchEnd);
  return (
    <>
      {before && <span className="text-zinc-600">{before}</span>}
      <span className="font-semibold text-zinc-950">{match}</span>
      {after && <span className="text-zinc-600">{after}</span>}
    </>
  );
}

function extractActiveSegment(
  fullText: string,
  separator?: string
): { prefixBeforeSegment: string; activeSegment: string; existingSegmentsLower: Set<string> } {
  if (!separator) {
    return {
      prefixBeforeSegment: '',
      activeSegment: fullText,
      existingSegmentsLower: new Set<string>(),
    };
  }
  const lastCommaIdx = fullText.lastIndexOf(',');
  if (lastCommaIdx === -1) {
    return {
      prefixBeforeSegment: '',
      activeSegment: fullText,
      existingSegmentsLower: new Set<string>(),
    };
  }
  const before = fullText.slice(0, lastCommaIdx);
  const existingSegmentsLower = new Set(
    before
      .split(',')
      .map((s) => stripRichFormatting(s).trim().toLowerCase())
      .filter(Boolean)
  );
  return {
    prefixBeforeSegment: `${before.trimEnd()}, `,
    activeSegment: fullText.slice(lastCommaIdx + 1).replace(/^\s+/, ''),
    existingSegmentsLower,
  };
}

interface MirrorStyle {
  fontFamily: string;
  fontSize: string;
  fontWeight: string;
  fontStyle: string;
  letterSpacing: string;
  paddingLeft: string;
  paddingTop: string;
  paddingBottom: string;
}

export interface SmartAutocompleteInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: string;
  onValueChange: (nextValue: string) => void;
  domain?: AutocompleteDomain | AutocompleteDomain[];
  localSuggestions?: string[];
  wrapperClassName?: string;
  maxResults?: number;
  disableGhost?: boolean;
  enableRichFormatting?: boolean;
  showOnFocus?: boolean;
  showDropdownChevron?: boolean;
  multiValueSeparator?: string;
  onSuggestionSelect?: (selectedText: string) => void;
  customOptionKey?: string;
}

export const SmartAutocompleteInput = React.forwardRef<
  HTMLInputElement,
  SmartAutocompleteInputProps
>(function SmartAutocompleteInput(
  {
    value,
    onValueChange,
    domain = 'any',
    localSuggestions,
    wrapperClassName = '',
    maxResults = 8,
    disableGhost = false,
    enableRichFormatting = false,
    showOnFocus = true,
    showDropdownChevron,
    multiValueSeparator,
    onSuggestionSelect,
    customOptionKey,
    className = '',
    onFocus,
    onBlur,
    onKeyDown,
    onScroll,
    disabled,
    readOnly,
    id,
    placeholder,
    ...rest
  },
  forwardedRef
) {
  const index = useSmartAutocompleteIndex();
  const [isFocused, setIsFocused] = useState(false);
  const [dismissedForValue, setDismissedForValue] = useState<string | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [caretAtEnd, setCaretAtEnd] = useState(true);
  const [coords, setCoords] = useState<DropdownCoords | null>(null);
  const [mirrorStyle, setMirrorStyle] = useState<MirrorStyle | null>(null);

  const innerInputRef = useRef<HTMLInputElement | null>(null);
  const innerEditableRef = useRef<HTMLDivElement | null>(null);
  const lastRichValueRef = useRef<string | null>(null);
  const ghostLayerRef = useRef<HTMLDivElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const generatedId = useId();
  const listboxId = `${id || generatedId}-autocomplete-list`;

  const resolvedCustomKey = useMemo(() => {
    if (customOptionKey) return customOptionKey;
    const primaryDomain = Array.isArray(domain) ? domain[0] : domain;
    return `autocomplete_${primaryDomain || 'any'}`;
  }, [customOptionKey, domain]);

  useCustomDropdownOptions(resolvedCustomKey);

  const mergedLocalSuggestions = useMemo(
    () => mergeStringDropdownOptions(resolvedCustomKey, localSuggestions || []),
    [resolvedCustomKey, localSuggestions]
  );

  const hasChevron =
    showDropdownChevron !== undefined
      ? showDropdownChevron
      : Boolean(localSuggestions && localSuggestions.length > 0);

  const plainValue = useMemo(
    () => (enableRichFormatting ? stripRichFormatting(value) : value),
    [enableRichFormatting, value]
  );

  const { prefixBeforeSegment, activeSegment, existingSegmentsLower } = useMemo(
    () => extractActiveSegment(plainValue, multiValueSeparator),
    [plainValue, multiValueSeparator]
  );

  const getActiveControl = useCallback((): HTMLElement | null => {
    return enableRichFormatting ? innerEditableRef.current : innerInputRef.current;
  }, [enableRichFormatting]);

  const setRefs = useCallback(
    (node: HTMLInputElement | null) => {
      innerInputRef.current = node;
      if (typeof forwardedRef === 'function') {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    },
    [forwardedRef]
  );

  const setRichRefs = useCallback(
    (node: HTMLDivElement | null) => {
      innerEditableRef.current = node;
      if (typeof forwardedRef === 'function') {
        forwardedRef(node as unknown as HTMLInputElement | null);
      } else if (forwardedRef) {
        forwardedRef.current = node as unknown as HTMLInputElement | null;
      }
    },
    [forwardedRef]
  );

  const isDismissed = dismissedForValue !== null && dismissedForValue === plainValue;

  const queryResult = useMemo(() => {
    if (!isFocused || disabled || readOnly) {
      return { suggestions: [], ghostCompletion: null, ghostSuffix: '' };
    }
    if (!activeSegment.trim() && !showOnFocus) {
      return { suggestions: [], ghostCompletion: null, ghostSuffix: '' };
    }
    const raw = querySmartSuggestions(index, activeSegment, domain, {
      maxResults: maxResults + existingSegmentsLower.size,
      localSuggestions: mergedLocalSuggestions,
      showOnEmpty: showOnFocus,
    });
    if (existingSegmentsLower.size === 0) {
      return {
        ...raw,
        suggestions: raw.suggestions.slice(0, maxResults),
      };
    }
    const filtered = raw.suggestions
      .filter((s) => !existingSegmentsLower.has(s.text.trim().toLowerCase()))
      .slice(0, maxResults);
    return {
      ...raw,
      suggestions: filtered,
    };
  }, [
    index,
    activeSegment,
    domain,
    maxResults,
    mergedLocalSuggestions,
    showOnFocus,
    existingSegmentsLower,
    isFocused,
    disabled,
    readOnly,
  ]);

  const suggestions = queryResult.suggestions;

  const trimmedActiveSegment = activeSegment.trim();
  const canSaveNewSegment = useMemo(() => {
    if (trimmedActiveSegment.length < 2) return false;
    const lower = trimmedActiveSegment.toLowerCase();
    return !suggestions.some((s) => s.text.trim().toLowerCase() === lower);
  }, [trimmedActiveSegment, suggestions]);

  const isDropdownOpen =
    isFocused &&
    !isDismissed &&
    !disabled &&
    !readOnly &&
    (suggestions.length > 0 || canSaveNewSegment);

  // Determine active ghost completion (only when not using multiValueSeparator or on first segment)
  const activeGhost = useMemo<{ completion: string; suffix: string } | null>(() => {
    if (
      disableGhost ||
      multiValueSeparator ||
      !isFocused ||
      isDismissed ||
      disabled ||
      readOnly ||
      !plainValue ||
      !caretAtEnd
    ) {
      return null;
    }
    if (highlightedIndex >= 0 && highlightedIndex < suggestions.length) {
      const candidate = suggestions[highlightedIndex];
      if (
        candidate.isPrefix &&
        candidate.text.slice(0, plainValue.length).toLowerCase() === plainValue.toLowerCase() &&
        candidate.text.length > plainValue.length
      ) {
        return {
          completion: candidate.text,
          suffix: candidate.text.slice(plainValue.length),
        };
      }
    }
    if (queryResult.ghostCompletion && queryResult.ghostSuffix) {
      return {
        completion: queryResult.ghostCompletion,
        suffix: queryResult.ghostSuffix,
      };
    }
    return null;
  }, [
    disableGhost,
    multiValueSeparator,
    isFocused,
    isDismissed,
    disabled,
    readOnly,
    plainValue,
    caretAtEnd,
    highlightedIndex,
    suggestions,
    queryResult.ghostCompletion,
    queryResult.ghostSuffix,
  ]);

  const syncScrollAndCaret = useCallback(() => {
    if (enableRichFormatting) {
      const el = innerEditableRef.current;
      if (!el) return;
      if (ghostLayerRef.current) {
        ghostLayerRef.current.scrollLeft = el.scrollLeft;
      }
      const offsets = getCaretPlainTextOffset(el);
      const len = (el.textContent || '').replace(/\u00a0/g, ' ').length;
      if (offsets) {
        setCaretAtEnd(offsets.start === len && offsets.end === len);
      } else {
        setCaretAtEnd(true);
      }
      return;
    }

    const input = innerInputRef.current;
    if (!input) return;
    if (ghostLayerRef.current) {
      ghostLayerRef.current.scrollLeft = input.scrollLeft;
    }
    const selStart = input.selectionStart ?? value.length;
    const selEnd = input.selectionEnd ?? value.length;
    setCaretAtEnd(selStart === value.length && selEnd === value.length);
  }, [enableRichFormatting, value.length]);

  const measureMirrorStyle = useCallback(() => {
    const control = getActiveControl();
    if (!control || typeof window === 'undefined') return;
    const cs = window.getComputedStyle(control);
    const padLeft = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.borderLeftWidth) || 0);
    const padTop = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.borderTopWidth) || 0);
    const padBottom = (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    setMirrorStyle({
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      fontStyle: cs.fontStyle,
      letterSpacing: cs.letterSpacing,
      paddingLeft: `${padLeft}px`,
      paddingTop: `${padTop}px`,
      paddingBottom: `${padBottom}px`,
    });
  }, [getActiveControl]);

  const updateDropdownPosition = useCallback(() => {
    const control = getActiveControl();
    if (!control) return;
    const rect = control.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    if (rect.bottom < 0 || rect.top > vh) {
      setCoords(null);
      return;
    }

    const gutter = 8;
    const width = Math.min(Math.max(rect.width, 240), vw - gutter * 2);
    const left = Math.max(gutter, Math.min(rect.left, vw - width - gutter));
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openBelow = spaceBelow >= 175 || spaceBelow >= spaceAbove;

    if (openBelow) {
      setCoords({
        top: rect.bottom + 5,
        left,
        width,
        maxHeight: Math.max(120, Math.min(268, spaceBelow)),
      });
    } else {
      setCoords({
        bottom: vh - rect.top + 5,
        left,
        width,
        maxHeight: Math.max(120, Math.min(268, spaceAbove)),
      });
    }
  }, [getActiveControl]);

  useLayoutEffect(() => {
    if (!enableRichFormatting) return;
    const el = innerEditableRef.current;
    if (!el) return;
    const domCanonical = serializeRichElementToCanonical(el);
    if (domCanonical !== value || lastRichValueRef.current === null) {
      const isActive = typeof document !== 'undefined' && document.activeElement === el;
      const prevOffsets = isActive ? getCaretPlainTextOffset(el) : null;
      renderRichRunsToElement(el, value);
      lastRichValueRef.current = value;
      if (isActive && prevOffsets) {
        const plainLen = stripRichFormatting(value).length;
        setCaretPlainTextOffset(
          el,
          Math.min(prevOffsets.start, plainLen),
          Math.min(prevOffsets.end, plainLen)
        );
      }
    }
  }, [enableRichFormatting, value]);

  useEffect(() => {
    if (!enableRichFormatting || !id || typeof document === 'undefined') return;
    const handleDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const labelEl = target?.closest('label') as HTMLLabelElement | null;
      if (labelEl && labelEl.htmlFor === id) {
        const el = innerEditableRef.current;
        if (el && !disabled && !readOnly) {
          e.preventDefault();
          el.focus();
          const len = (el.textContent || '').length;
          setCaretPlainTextOffset(el, len, len);
        }
      }
    };
    document.addEventListener('click', handleDocClick);
    return () => document.removeEventListener('click', handleDocClick);
  }, [enableRichFormatting, id, disabled, readOnly]);

  useLayoutEffect(() => {
    if (isFocused) {
      measureMirrorStyle();
    }
  }, [isFocused, className, measureMirrorStyle]);

  useLayoutEffect(() => {
    if (isFocused) {
      syncScrollAndCaret();
    }
  }, [isFocused, value, activeGhost?.suffix, syncScrollAndCaret]);

  useLayoutEffect(() => {
    if (!isDropdownOpen) {
      setCoords(null);
      return;
    }
    updateDropdownPosition();
  }, [isDropdownOpen, plainValue, suggestions.length, canSaveNewSegment, updateDropdownPosition]);

  useEffect(() => {
    setHighlightedIndex(-1);
  }, [plainValue]);

  useEffect(() => {
    if (!isDropdownOpen) return;

    const handleScrollOrResize = (e: Event) => {
      if (e.target && dropdownRef.current?.contains(e.target as Node)) return;
      updateDropdownPosition();
    };

    window.addEventListener('resize', handleScrollOrResize, { passive: true });
    window.addEventListener('scroll', handleScrollOrResize, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, { capture: true });
    };
  }, [isDropdownOpen, updateDropdownPosition]);

  const acceptSuggestion = useCallback(
    (chosenText: string) => {
      const nextText = multiValueSeparator
        ? `${prefixBeforeSegment}${chosenText}`
        : chosenText;
      learnCustomDropdownValue(resolvedCustomKey, chosenText, localSuggestions);
      onValueChange(nextText);
      onSuggestionSelect?.(chosenText);
      setDismissedForValue(stripRichFormatting(nextText));
      setHighlightedIndex(-1);
      requestAnimationFrame(() => {
        if (enableRichFormatting) {
          const el = innerEditableRef.current;
          if (el) {
            renderRichRunsToElement(el, nextText);
            lastRichValueRef.current = nextText;
            el.focus();
            const plainLen = stripRichFormatting(nextText).length;
            setCaretPlainTextOffset(el, plainLen, plainLen);
            if (ghostLayerRef.current) {
              ghostLayerRef.current.scrollLeft = el.scrollLeft;
            }
          }
          return;
        }
        const input = innerInputRef.current;
        if (input) {
          input.focus();
          try {
            input.setSelectionRange(nextText.length, nextText.length);
          } catch {
            // Ignore selection errors on unsupported input types
          }
          if (ghostLayerRef.current) {
            ghostLayerRef.current.scrollLeft = input.scrollLeft;
          }
        }
      });
    },
    [
      enableRichFormatting,
      localSuggestions,
      multiValueSeparator,
      onSuggestionSelect,
      onValueChange,
      prefixBeforeSegment,
      resolvedCustomKey,
    ]
  );

  const handleSaveCustomTypedSegment = useCallback(() => {
    if (!trimmedActiveSegment) return;
    addCustomDropdownOption(resolvedCustomKey, trimmedActiveSegment);
    const nextText = multiValueSeparator
      ? `${prefixBeforeSegment}${trimmedActiveSegment}`
      : trimmedActiveSegment;
    onValueChange(nextText);
    onSuggestionSelect?.(trimmedActiveSegment);
    setDismissedForValue(stripRichFormatting(nextText));
    setHighlightedIndex(-1);
  }, [
    multiValueSeparator,
    onSuggestionSelect,
    onValueChange,
    prefixBeforeSegment,
    resolvedCustomKey,
    trimmedActiveSegment,
  ]);

  const totalOptionsCount = suggestions.length + (canSaveNewSegment ? 1 : 0);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isDropdownOpen || activeGhost) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setDismissedForValue(plainValue);
        setHighlightedIndex(-1);
        onKeyDown?.(e);
        return;
      }

      if (e.key === 'Tab' && !e.shiftKey && activeGhost) {
        e.preventDefault();
        acceptSuggestion(activeGhost.completion);
        return;
      }

      if (e.key === 'ArrowRight' && activeGhost && caretAtEnd) {
        const input = innerInputRef.current;
        const atEnd =
          !input ||
          ((input.selectionStart ?? value.length) === value.length &&
            (input.selectionEnd ?? value.length) === value.length);
        if (atEnd) {
          e.preventDefault();
          acceptSuggestion(activeGhost.completion);
          return;
        }
      }

      if (e.key === 'ArrowDown' && isDropdownOpen && totalOptionsCount > 0) {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % totalOptionsCount);
        return;
      }

      if (e.key === 'ArrowUp' && isDropdownOpen && totalOptionsCount > 0) {
        e.preventDefault();
        setHighlightedIndex((prev) =>
          prev <= 0 ? totalOptionsCount - 1 : prev - 1
        );
        return;
      }

      if (e.key === 'Enter' && isDropdownOpen && highlightedIndex >= 0) {
        if (highlightedIndex < suggestions.length) {
          e.preventDefault();
          acceptSuggestion(suggestions[highlightedIndex].text);
          return;
        }
        if (canSaveNewSegment && highlightedIndex === suggestions.length) {
          e.preventDefault();
          handleSaveCustomTypedSegment();
          return;
        }
      }
    } else if (e.key === 'ArrowDown' && !disabled && !readOnly) {
      e.preventDefault();
      setDismissedForValue(null);
      setIsFocused(true);
      return;
    }

    onKeyDown?.(e);
  };

  const handleRichKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'b' || k === 'i' || k === 'u') {
        if (disabled || readOnly) return;
        e.preventDefault();
        e.stopPropagation();
        const cmd = k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline';
        try {
          document.execCommand(cmd, false);
        } catch {
          // Ignore unsupported browser commands
        }
        const el = innerEditableRef.current;
        if (el) {
          const nextCanonical = serializeRichElementToCanonical(el);
          lastRichValueRef.current = nextCanonical;
          if (nextCanonical !== value) {
            setDismissedForValue(null);
            onValueChange(nextCanonical);
          }
          requestAnimationFrame(syncScrollAndCaret);
        }
        return;
      }
    }

    if (isDropdownOpen || activeGhost) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setDismissedForValue(plainValue);
        setHighlightedIndex(-1);
        return;
      }

      if (e.key === 'Tab' && !e.shiftKey && activeGhost) {
        e.preventDefault();
        acceptSuggestion(activeGhost.completion);
        return;
      }

      if (e.key === 'ArrowRight' && activeGhost && caretAtEnd) {
        const el = innerEditableRef.current;
        const offsets = el ? getCaretPlainTextOffset(el) : null;
        const len = (el?.textContent || '').replace(/\u00a0/g, ' ').length;
        if (!offsets || (offsets.start === len && offsets.end === len)) {
          e.preventDefault();
          acceptSuggestion(activeGhost.completion);
          return;
        }
      }

      if (e.key === 'ArrowDown' && isDropdownOpen && totalOptionsCount > 0) {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % totalOptionsCount);
        return;
      }

      if (e.key === 'ArrowUp' && isDropdownOpen && totalOptionsCount > 0) {
        e.preventDefault();
        setHighlightedIndex((prev) =>
          prev <= 0 ? totalOptionsCount - 1 : prev - 1
        );
        return;
      }

      if (
        e.key === 'Enter' &&
        !e.ctrlKey &&
        !e.metaKey &&
        isDropdownOpen &&
        highlightedIndex >= 0
      ) {
        if (highlightedIndex < suggestions.length) {
          e.preventDefault();
          acceptSuggestion(suggestions[highlightedIndex].text);
          return;
        }
        if (canSaveNewSegment && highlightedIndex === suggestions.length) {
          e.preventDefault();
          handleSaveCustomTypedSegment();
          return;
        }
      }
    }

    if (e.key === 'Enter') {
      e.preventDefault();
    }

    onKeyDown?.(e as unknown as React.KeyboardEvent<HTMLInputElement>);
  };

  const handleBlurCommitCustom = useCallback(() => {
    if (trimmedActiveSegment.length >= 2) {
      learnCustomDropdownValue(resolvedCustomKey, trimmedActiveSegment, localSuggestions);
    }
  }, [trimmedActiveSegment, resolvedCustomKey, localSuggestions]);

  const hasFillButton = Boolean(activeGhost);
  const rightPaddingRem = hasFillButton
    ? '3.65rem'
    : hasChevron
      ? '2.1rem'
      : undefined;

  const dropdownPortal =
    isDropdownOpen && coords && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={dropdownRef}
            id={listboxId}
            role="listbox"
            aria-label="Autocomplete suggestions"
            style={{
              position: 'fixed',
              top: coords.top !== undefined ? `${coords.top}px` : undefined,
              bottom: coords.bottom !== undefined ? `${coords.bottom}px` : undefined,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              maxHeight: `${coords.maxHeight}px`,
            }}
            className={`z-[130] flex flex-col bg-white border border-slate-200/80 rounded-[18px] shadow-[0_18px_42px_-12px_rgba(15,23,42,0.16)] overflow-hidden ${
              coords.top !== undefined ? 'dropdown-enter-down' : 'dropdown-enter-up'
            }`}
          >
            <div className="overflow-y-auto overscroll-contain no-scrollbar p-1.5 space-y-0.5">
              {suggestions.map((item, idx) => {
                const isActive =
                  idx === highlightedIndex ||
                  (highlightedIndex === -1 && idx === 0 && item.isPrefix);
                return (
                  <button
                    key={`${item.text}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={idx === highlightedIndex}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      acceptSuggestion(item.text);
                    }}
                    className={`relative w-full pl-3.5 pr-2.5 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2.5 transition-colors duration-100 cursor-pointer ${
                      idx === highlightedIndex
                        ? 'bg-[#ECF8F1] text-[#14593C]'
                        : isActive
                          ? 'bg-[#F4F7F9] text-slate-900 hover:bg-[#ECF8F1]'
                          : 'text-slate-700 hover:bg-[#F4F7F9]'
                    }`}
                  >
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className={`absolute left-1.5 top-2 bottom-2 w-0.5 rounded-full ${
                          idx === highlightedIndex ? 'bg-[#2E8B63]' : 'bg-slate-400'
                        }`}
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate leading-snug">
                      {renderHighlightedText(item)}
                    </span>
                    <span className="text-xs font-medium text-slate-400 shrink-0 whitespace-nowrap">
                      {item.source}
                    </span>
                  </button>
                );
              })}

              {canSaveNewSegment && (
                <button
                  type="button"
                  role="option"
                  aria-selected={highlightedIndex === suggestions.length}
                  onMouseEnter={() => setHighlightedIndex(suggestions.length)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSaveCustomTypedSegment();
                  }}
                  className={`w-full pl-3 pr-2.5 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2 transition-colors duration-100 cursor-pointer border-t border-slate-100 mt-0.5 ${
                    highlightedIndex === suggestions.length
                      ? 'bg-[#E4F5EC] text-[#14593C] font-semibold'
                      : 'text-slate-800 bg-[#F8FAFB] hover:bg-[#ECF8F1] font-medium'
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0 truncate">
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      Add &amp; use &ldquo;{trimmedActiveSegment}&rdquo;
                    </span>
                  </span>
                  <span
                    className={`text-xs shrink-0 ${
                      highlightedIndex === suggestions.length
                        ? 'text-[#2E8B63]'
                        : 'text-slate-400'
                    }`}
                  >
                    Save option
                  </span>
                </button>
              )}
            </div>
            <div className="hidden sm:flex items-center justify-between px-2.5 py-1 bg-zinc-50/85 border-t border-zinc-100 text-xs text-zinc-500 select-none">
              <span>
                {multiValueSeparator
                  ? 'Click or Enter to append with comma'
                  : 'Click, Enter, or Tab to select'}
              </span>
              <span>↑↓ select · Esc close</span>
            </div>
          </div>,
          document.body
        )
      : null;

  const chevronButton =
    hasChevron && !hasFillButton && !disabled && !readOnly ? (
      <button
        type="button"
        tabIndex={-1}
        aria-label="Toggle suggestions dropdown"
        onMouseDown={(e) => {
          e.preventDefault();
          const ctrl = getActiveControl();
          if (!isFocused) {
            setDismissedForValue(null);
            ctrl?.focus();
          } else if (isDropdownOpen) {
            setDismissedForValue(plainValue);
          } else {
            setDismissedForValue(null);
            ctrl?.focus();
          }
        }}
        className="absolute right-2 top-1/2 -translate-y-1/2 z-[3] p-1 text-zinc-400 hover:text-zinc-700 cursor-pointer select-none"
      >
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform duration-150 ${
            isDropdownOpen ? 'rotate-180 text-zinc-800' : ''
          }`}
        />
      </button>
    ) : null;

  if (enableRichFormatting) {
    const shellClassName = className
      .replace(/\bfocus:/g, 'focus-within:')
      .trim();

    return (
      <div className={`relative w-full ${wrapperClassName}`}>
        <div
          onMouseDown={(e) => {
            const el = innerEditableRef.current;
            if (!el || disabled || readOnly) return;
            if (e.target === e.currentTarget) {
              e.preventDefault();
              el.focus();
              const len = (el.textContent || '').length;
              setCaretPlainTextOffset(el, len, len);
            }
          }}
          className={`${shellClassName} flex items-center relative cursor-text`}
          style={
            rightPaddingRem
              ? { ...rest.style, paddingRight: rightPaddingRem }
              : rest.style
          }
        >
          <div className="relative flex-1 min-w-0 flex items-center">
            {!plainValue && placeholder && (
              <span
                aria-hidden="true"
                className="pointer-events-none select-none absolute inset-0 flex items-center text-zinc-400 font-normal tracking-[-0.006em] truncate"
              >
                {placeholder}
              </span>
            )}

            <div
              ref={setRichRefs}
              id={id}
              contentEditable={!disabled && !readOnly}
              suppressContentEditableWarning
              spellCheck={rest.spellCheck ?? true}
              role="combobox"
              aria-autocomplete="both"
              aria-expanded={isDropdownOpen}
              aria-controls={isDropdownOpen ? listboxId : undefined}
              aria-label={rest['aria-label'] || placeholder || undefined}
              aria-disabled={disabled || undefined}
              aria-readonly={readOnly || undefined}
              tabIndex={disabled ? -1 : (rest.tabIndex ?? 0)}
              data-rich-editable="true"
              onInput={(e) => {
                const el = e.currentTarget;
                const next = serializeRichElementToCanonical(el);
                lastRichValueRef.current = next;
                setDismissedForValue(null);
                onValueChange(next);
                requestAnimationFrame(syncScrollAndCaret);
              }}
              onPaste={(e) => {
                if (disabled || readOnly) return;
                e.preventDefault();
                const text = (e.clipboardData?.getData('text/plain') || '').replace(/\r?\n/g, ' ');
                if (!text) return;
                try {
                  if (document.execCommand('insertText', false, text)) {
                    const el = e.currentTarget;
                    const next = serializeRichElementToCanonical(el);
                    lastRichValueRef.current = next;
                    setDismissedForValue(null);
                    onValueChange(next);
                    requestAnimationFrame(syncScrollAndCaret);
                    return;
                  }
                } catch {
                  // Fallback below
                }
                const sel = window.getSelection();
                if (sel && sel.rangeCount > 0) {
                  const range = sel.getRangeAt(0);
                  range.deleteContents();
                  const textNode = document.createTextNode(text);
                  range.insertNode(textNode);
                  range.setStartAfter(textNode);
                  range.collapse(true);
                  sel.removeAllRanges();
                  sel.addRange(range);
                  const el = e.currentTarget;
                  const next = serializeRichElementToCanonical(el);
                  lastRichValueRef.current = next;
                  setDismissedForValue(null);
                  onValueChange(next);
                  requestAnimationFrame(syncScrollAndCaret);
                }
              }}
              onFocus={(e) => {
                setIsFocused(true);
                setDismissedForValue(null);
                measureMirrorStyle();
                syncScrollAndCaret();
                onFocus?.(e as unknown as React.FocusEvent<HTMLInputElement>);
              }}
              onBlur={(e) => {
                handleBlurCommitCustom();
                setIsFocused(false);
                setHighlightedIndex(-1);
                onBlur?.(e as unknown as React.FocusEvent<HTMLInputElement>);
              }}
              onKeyDown={handleRichKeyDown}
              onKeyUp={() => syncScrollAndCaret()}
              onClick={() => {
                setDismissedForValue(null);
                syncScrollAndCaret();
              }}
              onSelect={() => syncScrollAndCaret()}
              onScroll={(e) => {
                syncScrollAndCaret();
                onScroll?.(e as unknown as React.UIEvent<HTMLInputElement>);
              }}
              className="relative z-[1] w-full bg-transparent outline-none whitespace-pre overflow-x-auto no-scrollbar leading-snug [&_b]:font-bold [&_strong]:font-bold [&_i]:italic [&_em]:italic [&_u]:underline [&_u]:underline-offset-2"
            />

            {activeGhost && mirrorStyle && (
              <div
                ref={ghostLayerRef}
                aria-hidden="true"
                data-testid="smart-autocomplete-ghost"
                style={{
                  fontFamily: mirrorStyle.fontFamily,
                  fontSize: mirrorStyle.fontSize,
                  fontWeight: mirrorStyle.fontWeight,
                  fontStyle: mirrorStyle.fontStyle,
                  letterSpacing: mirrorStyle.letterSpacing,
                }}
                className="pointer-events-none select-none absolute inset-0 z-[2] overflow-hidden whitespace-pre flex items-center"
              >
                <span className="invisible whitespace-pre">{plainValue}</span>
                <span className="text-zinc-400/80 whitespace-pre">{activeGhost.suffix}</span>
              </div>
            )}
          </div>
        </div>

        {activeGhost && (
          <button
            type="button"
            tabIndex={-1}
            data-testid="smart-autocomplete-fill-btn"
            aria-label={`Auto-write ${activeGhost.completion}`}
            title={`Fill "${activeGhost.completion}" (Tab)`}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              acceptSuggestion(activeGhost.completion);
            }}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 z-[3] h-6 px-2 rounded-lg bg-[#E4F5EC] border border-[#B0DEC5] hover:bg-[#D2EEDF] active:scale-[0.97] text-[#14593C] text-[11px] font-semibold tracking-tight inline-flex items-center gap-0.5 transition-all duration-150 cursor-pointer select-none"
          >
            <CornerDownLeft className="w-2.5 h-2.5 stroke-[2.5] shrink-0" />
            <span>Fill</span>
          </button>
        )}

        {chevronButton}
        {dropdownPortal}
      </div>
    );
  }

  return (
    <div className={`relative w-full ${wrapperClassName}`}>
      <input
        {...rest}
        ref={setRefs}
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="both"
        aria-expanded={isDropdownOpen}
        aria-controls={isDropdownOpen ? listboxId : undefined}
        onChange={(e) => {
          const next = e.target.value;
          setDismissedForValue(null);
          onValueChange(next);
          requestAnimationFrame(syncScrollAndCaret);
        }}
        onFocus={(e) => {
          setIsFocused(true);
          setDismissedForValue(null);
          measureMirrorStyle();
          syncScrollAndCaret();
          onFocus?.(e);
        }}
        onBlur={(e) => {
          handleBlurCommitCustom();
          setIsFocused(false);
          setHighlightedIndex(-1);
          onBlur?.(e);
        }}
        onKeyDown={handleKeyDown}
        onKeyUp={() => syncScrollAndCaret()}
        onClick={() => {
          setDismissedForValue(null);
          syncScrollAndCaret();
        }}
        onSelect={() => syncScrollAndCaret()}
        onScroll={(e) => {
          syncScrollAndCaret();
          onScroll?.(e);
        }}
        style={
          rightPaddingRem
            ? { ...rest.style, paddingRight: rightPaddingRem }
            : rest.style
        }
        className={className}
      />

      {activeGhost && mirrorStyle && (
        <div
          ref={ghostLayerRef}
          aria-hidden="true"
          data-testid="smart-autocomplete-ghost"
          style={{
            fontFamily: mirrorStyle.fontFamily,
            fontSize: mirrorStyle.fontSize,
            fontWeight: mirrorStyle.fontWeight,
            fontStyle: mirrorStyle.fontStyle,
            letterSpacing: mirrorStyle.letterSpacing,
            paddingLeft: mirrorStyle.paddingLeft,
            paddingRight: '3.65rem',
            paddingTop: mirrorStyle.paddingTop,
            paddingBottom: mirrorStyle.paddingBottom,
          }}
          className="pointer-events-none select-none absolute inset-0 z-[2] overflow-hidden whitespace-pre flex items-center"
        >
          <span className="invisible whitespace-pre">{value}</span>
          <span className="text-zinc-400/80 whitespace-pre">{activeGhost.suffix}</span>
        </div>
      )}

      {activeGhost && (
        <button
          type="button"
          tabIndex={-1}
          data-testid="smart-autocomplete-fill-btn"
          aria-label={`Auto-write ${activeGhost.completion}`}
          title={`Fill "${activeGhost.completion}" (Tab)`}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            acceptSuggestion(activeGhost.completion);
          }}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 z-[3] h-6 px-2 rounded-lg bg-[#E4F5EC] border border-[#B0DEC5] hover:bg-[#D2EEDF] active:scale-[0.97] text-[#14593C] text-[11px] font-semibold tracking-tight inline-flex items-center gap-0.5 transition-all duration-150 cursor-pointer select-none"
        >
          <CornerDownLeft className="w-2.5 h-2.5 stroke-[2.5] shrink-0" />
          <span>Fill</span>
        </button>
      )}

      {chevronButton}
      {dropdownPortal}
    </div>
  );
});

export interface SmartAutocompleteTextareaProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> {
  value: string;
  onValueChange: (nextValue: string) => void;
  domain?: AutocompleteDomain | AutocompleteDomain[];
  localSuggestions?: string[];
  wrapperClassName?: string;
  maxResults?: number;
  showOnFocus?: boolean;
  multiValueSeparator?: string;
  customOptionKey?: string;
}

export const SmartAutocompleteTextarea = React.forwardRef<
  HTMLTextAreaElement,
  SmartAutocompleteTextareaProps
>(function SmartAutocompleteTextarea(
  {
    value,
    onValueChange,
    domain = 'notes',
    localSuggestions,
    wrapperClassName = '',
    maxResults = 6,
    showOnFocus = true,
    multiValueSeparator,
    customOptionKey,
    className = '',
    onFocus,
    onBlur,
    onKeyDown,
    disabled,
    readOnly,
    id,
    ...rest
  },
  forwardedRef
) {
  const index = useSmartAutocompleteIndex();
  const [isFocused, setIsFocused] = useState(false);
  const [dismissedForValue, setDismissedForValue] = useState<string | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [coords, setCoords] = useState<DropdownCoords | null>(null);

  const innerRef = useRef<HTMLTextAreaElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const generatedId = useId();
  const listboxId = `${id || generatedId}-textarea-autocomplete`;

  const resolvedCustomKey = useMemo(() => {
    if (customOptionKey) return customOptionKey;
    const primaryDomain = Array.isArray(domain) ? domain[0] : domain;
    return `autocomplete_${primaryDomain || 'notes'}`;
  }, [customOptionKey, domain]);

  useCustomDropdownOptions(resolvedCustomKey);

  const mergedLocalSuggestions = useMemo(
    () => mergeStringDropdownOptions(resolvedCustomKey, localSuggestions || []),
    [resolvedCustomKey, localSuggestions]
  );

  const { prefixBeforeSegment, activeSegment, existingSegmentsLower } = useMemo(
    () => extractActiveSegment(value, multiValueSeparator),
    [value, multiValueSeparator]
  );

  const setRefs = useCallback(
    (node: HTMLTextAreaElement | null) => {
      innerRef.current = node;
      if (typeof forwardedRef === 'function') {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    },
    [forwardedRef]
  );

  const isDismissed = dismissedForValue !== null && dismissedForValue === value;

  const queryResult = useMemo(() => {
    if (!isFocused || disabled || readOnly || value.includes('\n')) {
      return { suggestions: [], ghostCompletion: null, ghostSuffix: '' };
    }
    if (!activeSegment.trim() && !showOnFocus) {
      return { suggestions: [], ghostCompletion: null, ghostSuffix: '' };
    }
    const raw = querySmartSuggestions(index, activeSegment, domain, {
      maxResults: maxResults + existingSegmentsLower.size,
      localSuggestions: mergedLocalSuggestions,
      showOnEmpty: showOnFocus,
    });
    if (existingSegmentsLower.size === 0) {
      return {
        ...raw,
        suggestions: raw.suggestions.slice(0, maxResults),
      };
    }
    return {
      ...raw,
      suggestions: raw.suggestions
        .filter((s) => !existingSegmentsLower.has(s.text.trim().toLowerCase()))
        .slice(0, maxResults),
    };
  }, [
    index,
    value,
    activeSegment,
    domain,
    maxResults,
    mergedLocalSuggestions,
    showOnFocus,
    existingSegmentsLower,
    isFocused,
    disabled,
    readOnly,
  ]);

  const suggestions = queryResult.suggestions;
  const isDropdownOpen =
    isFocused && !isDismissed && !disabled && !readOnly && suggestions.length > 0;
  const topPrefix = isDropdownOpen && !multiValueSeparator ? queryResult.ghostCompletion : null;

  const updateDropdownPosition = useCallback(() => {
    const el = innerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (rect.bottom < 0 || rect.top > vh) {
      setCoords(null);
      return;
    }
    const gutter = 8;
    const width = Math.min(Math.max(rect.width, 240), vw - gutter * 2);
    const left = Math.max(gutter, Math.min(rect.left, vw - width - gutter));
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openBelow = spaceBelow >= 175 || spaceBelow >= spaceAbove;
    if (openBelow) {
      setCoords({
        top: rect.bottom + 5,
        left,
        width,
        maxHeight: Math.max(120, Math.min(240, spaceBelow)),
      });
    } else {
      setCoords({
        bottom: vh - rect.top + 5,
        left,
        width,
        maxHeight: Math.max(120, Math.min(240, spaceAbove)),
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (!isDropdownOpen) {
      setCoords(null);
      return;
    }
    updateDropdownPosition();
  }, [isDropdownOpen, value, suggestions.length, updateDropdownPosition]);

  useEffect(() => {
    setHighlightedIndex(-1);
  }, [value]);

  useEffect(() => {
    if (!isDropdownOpen) return;
    const handleScrollOrResize = (e: Event) => {
      if (e.target && dropdownRef.current?.contains(e.target as Node)) return;
      updateDropdownPosition();
    };
    window.addEventListener('resize', handleScrollOrResize, { passive: true });
    window.addEventListener('scroll', handleScrollOrResize, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, { capture: true });
    };
  }, [isDropdownOpen, updateDropdownPosition]);

  const acceptSuggestion = useCallback(
    (chosenText: string) => {
      const nextText = multiValueSeparator
        ? `${prefixBeforeSegment}${chosenText}`
        : chosenText;
      learnCustomDropdownValue(resolvedCustomKey, chosenText, localSuggestions);
      onValueChange(nextText);
      setDismissedForValue(nextText);
      setHighlightedIndex(-1);
      requestAnimationFrame(() => {
        const el = innerRef.current;
        if (el) {
          el.focus();
          try {
            el.setSelectionRange(nextText.length, nextText.length);
          } catch {
            // ignore
          }
        }
      });
    },
    [localSuggestions, multiValueSeparator, onValueChange, prefixBeforeSegment, resolvedCustomKey]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isDropdownOpen) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setDismissedForValue(value);
        setHighlightedIndex(-1);
        onKeyDown?.(e);
        return;
      }
      if (e.key === 'Tab' && !e.shiftKey && topPrefix) {
        e.preventDefault();
        acceptSuggestion(topPrefix);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIndex((prev) =>
          prev <= 0 ? suggestions.length - 1 : prev - 1
        );
        return;
      }
      if (e.key === 'Enter' && highlightedIndex >= 0 && highlightedIndex < suggestions.length) {
        e.preventDefault();
        acceptSuggestion(suggestions[highlightedIndex].text);
        return;
      }
    }
    onKeyDown?.(e);
  };

  const dropdownPortal =
    isDropdownOpen && coords && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={dropdownRef}
            id={listboxId}
            role="listbox"
            aria-label="Autocomplete suggestions"
            style={{
              position: 'fixed',
              top: coords.top !== undefined ? `${coords.top}px` : undefined,
              bottom: coords.bottom !== undefined ? `${coords.bottom}px` : undefined,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              maxHeight: `${coords.maxHeight}px`,
            }}
            className={`z-[130] flex flex-col bg-white border border-slate-200/80 rounded-[18px] shadow-[0_18px_42px_-12px_rgba(15,23,42,0.16)] overflow-hidden ${
              coords.top !== undefined ? 'dropdown-enter-down' : 'dropdown-enter-up'
            }`}
          >
            <div className="overflow-y-auto overscroll-contain no-scrollbar p-1.5 space-y-0.5">
              {suggestions.map((item, idx) => {
                const isActive =
                  idx === highlightedIndex ||
                  (highlightedIndex === -1 && idx === 0 && item.isPrefix);
                return (
                  <button
                    key={`${item.text}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={idx === highlightedIndex}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      acceptSuggestion(item.text);
                    }}
                    className={`relative w-full pl-3.5 pr-2.5 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2.5 transition-colors duration-100 cursor-pointer ${
                      idx === highlightedIndex
                        ? 'bg-[#ECF8F1] text-[#14593C]'
                        : isActive
                          ? 'bg-[#F4F7F9] text-slate-900 hover:bg-[#ECF8F1]'
                          : 'text-slate-700 hover:bg-[#F4F7F9]'
                    }`}
                  >
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className={`absolute left-1.5 top-2 bottom-2 w-0.5 rounded-full ${
                          idx === highlightedIndex ? 'bg-[#2E8B63]' : 'bg-slate-400'
                        }`}
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate leading-snug">
                      {renderHighlightedText(item)}
                    </span>
                    <span className="text-xs font-medium text-slate-400 shrink-0 whitespace-nowrap">
                      {item.source}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className={`relative w-full ${wrapperClassName}`}>
      <textarea
        {...rest}
        ref={setRefs}
        id={id}
        value={value}
        disabled={disabled}
        readOnly={readOnly}
        autoComplete="off"
        onChange={(e) => {
          setDismissedForValue(null);
          onValueChange(e.target.value);
        }}
        onFocus={(e) => {
          setIsFocused(true);
          setDismissedForValue(null);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          if (activeSegment.trim().length >= 2) {
            learnCustomDropdownValue(resolvedCustomKey, activeSegment.trim(), localSuggestions);
          }
          setIsFocused(false);
          setHighlightedIndex(-1);
          onBlur?.(e);
        }}
        onKeyDown={handleKeyDown}
        className={className}
      />

      {topPrefix && (
        <button
          type="button"
          tabIndex={-1}
          data-testid="smart-autocomplete-fill-btn"
          aria-label={`Auto-write ${topPrefix}`}
          title={`Fill "${topPrefix}" (Tab)`}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            acceptSuggestion(topPrefix);
          }}
          className="absolute right-2 top-2 z-[3] h-6 px-2 rounded-lg bg-[#E4F5EC] border border-[#B0DEC5] hover:bg-[#D2EEDF] active:scale-[0.97] text-[#14593C] text-[11px] font-semibold tracking-tight inline-flex items-center gap-0.5 transition-all duration-150 cursor-pointer select-none"
        >
          <CornerDownLeft className="w-2.5 h-2.5 stroke-[2.5] shrink-0" />
          <span>Fill</span>
        </button>
      )}

      {dropdownPortal}
    </div>
  );
});

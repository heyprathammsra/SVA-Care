import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react';
import {
  type DateTimePickerMode,
  WEEKDAY_SHORT,
  buildCalendarGrid,
  formatDateStr,
  formatDatetimeStr,
  formatDisplayValue,
  formatTimeStr,
  getLocalNowDatetimeStr,
  getLocalNowTimeStr,
  getLocalTodayStr,
  getMonthLabel,
  getMonthShortLabel,
  getMonthYearOptions,
  parseDateStr,
  parseTimeStr,
  shiftMonth,
  to12Hour,
  to24Hour,
} from '../utils/dateTimePickerUtils';

export interface DateTimePickerProps {
  id?: string;
  mode?: DateTimePickerMode;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  required?: boolean;
  clearable?: boolean;
  size?: 'xs' | 'sm' | 'md';
  variant?: 'default' | 'subtle' | 'inline';
  min?: string;
  max?: string;
  className?: string;
  triggerClassName?: string;
  title?: string;
}

const HOURS_12 = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const QUICK_MINUTES = [0, 15, 30, 45];
const ALL_MINUTES = Array.from({ length: 60 }, (_, i) => i);

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export const DateTimePicker: React.FC<DateTimePickerProps> = ({
  id,
  mode = 'date',
  value,
  onChange,
  placeholder,
  ariaLabel,
  disabled = false,
  required = false,
  clearable = false,
  size = 'md',
  variant = 'default',
  min,
  max,
  className = '',
  triggerClassName = '',
  title,
}) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const hourListRef = useRef<HTMLDivElement>(null);
  const minListRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [showMonthYearJump, setShowMonthYearJump] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    flipUp: boolean;
    sideBySide: boolean;
  } | null>(null);

  const parsedDate = useMemo(() => parseDateStr(value), [value]);
  const parsedTime = useMemo(() => parseTimeStr(value), [value]);

  const now = new Date();
  const [viewYear, setViewYear] = useState(parsedDate?.year ?? now.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsedDate?.month ?? now.getMonth());

  // Sync calendar view whenever opened or external value changes while closed
  useEffect(() => {
    if (!open) return;
    const d = parseDateStr(value);
    const current = new Date();
    setViewYear(d?.year ?? current.getFullYear());
    setViewMonth(d?.month ?? current.getMonth());
    setShowMonthYearJump(false);
  }, [open, value]);

  const activeTime = useMemo(() => {
    if (parsedTime) return parsedTime;
    const current = new Date();
    return { hour24: current.getHours(), minute: current.getMinutes() };
  }, [parsedTime]);

  const { hour12, period } = to12Hour(activeTime.hour24);

  const selectedDateStr = parsedDate
    ? formatDateStr(parsedDate.year, parsedDate.month, parsedDate.day)
    : undefined;
  const todayStr = getLocalTodayStr();

  const calendarCells = useMemo(
    () => buildCalendarGrid(viewYear, viewMonth, selectedDateStr, todayStr),
    [viewYear, viewMonth, selectedDateStr, todayStr]
  );

  const yearOptions = useMemo(() => getMonthYearOptions(viewYear), [viewYear]);

  const updateCoords = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gutter = 10;
    const sideBySide = mode === 'datetime' && vw >= 540;
    const desiredWidth = sideBySide ? 492 : mode === 'time' ? 256 : 292;
    const estimatedHeight = sideBySide
      ? 338
      : mode === 'datetime'
        ? 490
        : mode === 'date'
          ? 340
          : 296;
    const spaceBelow = vh - rect.bottom - gutter - 6;
    const spaceAbove = rect.top - gutter - 6;
    const flipUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const width = Math.min(desiredWidth, vw - gutter * 2);
    const left = Math.max(gutter, Math.min(rect.left, vw - width - gutter));
    const availableSpace = Math.max(220, flipUp ? spaceAbove : spaceBelow);
    const maxHeight = Math.min(availableSpace, vh - gutter * 2);
    setCoords({
      top: flipUp ? rect.top - 6 : rect.bottom + 6,
      left,
      width,
      maxHeight,
      flipUp,
      sideBySide,
    });
  }, [mode]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    updateCoords();
  }, [open, updateCoords]);

  // Auto-scroll active hour & minute into view when popover opens
  useEffect(() => {
    if (!open || mode === 'date') return;
    requestAnimationFrame(() => {
      hourListRef.current
        ?.querySelector('[data-active="true"]')
        ?.scrollIntoView({ block: 'center' });
      minListRef.current
        ?.querySelector('[data-active="true"]')
        ?.scrollIntoView({ block: 'center' });
    });
  }, [open, mode]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (target && triggerRef.current?.contains(target)) return;
      if (target && popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const handleScrollOrResize = (e: Event) => {
      if (e.target && popoverRef.current?.contains(e.target as Node)) return;
      updateCoords();
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleScrollOrResize, { passive: true });
    window.addEventListener('scroll', handleScrollOrResize, { passive: true, capture: true });
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, { capture: true });
    };
  }, [open, updateCoords]);

  const minDatePart = min ? min.slice(0, 10) : undefined;
  const maxDatePart = max ? max.slice(0, 10) : undefined;

  const isDateDisabled = (dateStr: string): boolean => {
    if (minDatePart && /^\d{4}-\d{2}-\d{2}$/.test(minDatePart) && dateStr < minDatePart) {
      return true;
    }
    if (maxDatePart && /^\d{4}-\d{2}-\d{2}$/.test(maxDatePart) && dateStr > maxDatePart) {
      return true;
    }
    return false;
  };

  const commitDate = (year: number, month0: number, day: number) => {
    const nextDateStr = formatDateStr(year, month0, day);
    if (isDateDisabled(nextDateStr)) return;
    if (mode === 'date') {
      onChange(nextDateStr);
      setOpen(false);
      triggerRef.current?.focus();
    } else {
      onChange(formatDatetimeStr({ year, month: month0, day }, activeTime));
      setViewYear(year);
      setViewMonth(month0);
    }
  };

  const commitTime = (nextHour24: number, nextMinute: number) => {
    if (mode === 'time') {
      onChange(formatTimeStr(nextHour24, nextMinute));
      return;
    }
    const baseDate = parsedDate ?? {
      year: new Date().getFullYear(),
      month: new Date().getMonth(),
      day: new Date().getDate(),
    };
    onChange(formatDatetimeStr(baseDate, { hour24: nextHour24, minute: nextMinute }));
  };

  const handleQuickNow = () => {
    if (mode === 'date') {
      const today = getLocalTodayStr();
      if (!isDateDisabled(today)) onChange(today);
      setOpen(false);
      triggerRef.current?.focus();
    } else if (mode === 'time') {
      onChange(getLocalNowTimeStr());
      setOpen(false);
      triggerRef.current?.focus();
    } else {
      onChange(getLocalNowDatetimeStr());
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  const displayText = formatDisplayValue(value, mode);
  const resolvedPlaceholder =
    placeholder ||
    (mode === 'date'
      ? 'Select date'
      : mode === 'time'
        ? 'Select time'
        : 'Select date & time');

  const sizeClasses =
    size === 'xs'
      ? 'h-8 px-2.5 text-xs rounded-lg'
      : size === 'sm'
        ? 'h-9 px-3 text-xs rounded-xl'
        : 'h-10 px-3 text-sm rounded-xl';

  const surfaceClasses = triggerClassName
    ? triggerClassName
    : variant === 'inline'
      ? 'bg-transparent border-0 shadow-none px-0 h-auto hover:text-slate-950'
      : variant === 'subtle'
        ? 'bg-white border border-slate-200/90 hover:bg-[#F8FAFB]'
        : 'bg-[#F4F7F9] border border-slate-200/80 hover:bg-[#EEF2F5]/80';

  const showClear = clearable && !required && !disabled && Boolean(displayText);

  const LeadIcon = mode === 'time' ? Clock : Calendar;

  return (
    <div className={`relative ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        title={title}
        aria-label={ariaLabel || resolvedPlaceholder}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        className={`w-full ${sizeClasses} ${surfaceClasses} flex items-center justify-between gap-2 text-left transition-colors duration-150 focus:outline-none ${
          open
            ? 'bg-white border-[#2E8B63]/70 ring-3 ring-[#2E8B63]/13'
            : variant !== 'inline'
              ? 'focus:bg-white focus:border-[#2E8B63]/70 focus:ring-3 focus:ring-[#2E8B63]/13'
              : ''
        } disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer select-none`}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          <LeadIcon
            className={`shrink-0 ${
              size === 'xs' ? 'w-3.5 h-3.5' : 'w-4 h-4'
            } ${open ? 'text-[#2E8B63]' : 'text-slate-400'}`}
          />
          <span
            className={`truncate tabular-nums ${
              displayText ? 'text-slate-900 font-medium' : 'text-slate-400 font-normal'
            }`}
          >
            {displayText || resolvedPlaceholder}
          </span>
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {showClear && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Clear date"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="w-5 h-5 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-800 hover:bg-slate-200/70 transition-colors cursor-pointer"
            >
              <X className="w-3 h-3" />
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
              open ? 'rotate-180 text-[#2E8B63]' : ''
            }`}
          />
        </span>
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={ariaLabel || resolvedPlaceholder}
            style={{
              position: 'fixed',
              top: coords.flipUp ? undefined : coords.top,
              bottom: coords.flipUp ? window.innerHeight - coords.top : undefined,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight,
              zIndex: 10000,
            }}
            className={`bg-white border border-slate-200/80 rounded-[18px] shadow-[0_20px_48px_-14px_rgba(15,23,42,0.22)] overflow-hidden flex flex-col ${
              coords.flipUp ? 'dropdown-enter-up' : 'dropdown-enter-down'
            }`}
          >
            <div
              className={`overflow-y-auto enterprise-scroll min-h-0 flex-1 ${
                coords.sideBySide ? 'grid grid-cols-[1fr_208px]' : ''
              }`}
            >
              {mode !== 'time' && (
                <div className="p-3 pb-2.5 min-w-0">
                  {/* Month & Year Header */}
                  <div className="flex items-center justify-between gap-1 mb-2.5">
                    <button
                      type="button"
                      aria-label="Previous month"
                      onClick={() => {
                        const prev = shiftMonth(viewYear, viewMonth, -1);
                        setViewYear(prev.year);
                        setViewMonth(prev.month);
                      }}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-[#F2F5F7] transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowMonthYearJump((prev) => !prev)}
                      className="px-2.5 py-1 rounded-lg text-sm font-semibold text-slate-900 hover:bg-[#F2F5F7] inline-flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <span>
                        {getMonthLabel(viewMonth)} {viewYear}
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
                          showMonthYearJump ? 'rotate-180 text-[#2E8B63]' : ''
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      aria-label="Next month"
                      onClick={() => {
                        const next = shiftMonth(viewYear, viewMonth, 1);
                        setViewYear(next.year);
                        setViewMonth(next.month);
                      }}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-[#F2F5F7] transition-colors cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  {showMonthYearJump ? (
                    <div className="space-y-2.5 py-1">
                      <div className="grid grid-cols-4 gap-1">
                        {Array.from({ length: 12 }, (_, mIdx) => {
                          const active = mIdx === viewMonth;
                          return (
                            <button
                              key={mIdx}
                              type="button"
                              onClick={() => {
                                setViewMonth(mIdx);
                                setShowMonthYearJump(false);
                              }}
                              className={`h-8 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#E4F5EC] text-[#14593C] border border-[#B0DEC5] font-semibold'
                                  : 'text-slate-700 hover:bg-[#F2F5F7]'
                              }`}
                            >
                              {getMonthShortLabel(mIdx)}
                            </button>
                          );
                        })}
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-500 pl-1">Year</span>
                        <div className="flex gap-1 overflow-x-auto enterprise-scroll pb-0.5 max-w-[205px]">
                          {yearOptions.map((y) => {
                            const active = y === viewYear;
                            return (
                              <button
                                key={y}
                                type="button"
                                onClick={() => {
                                  setViewYear(y);
                                  setShowMonthYearJump(false);
                                }}
                                className={`px-2 h-7 rounded-lg text-xs font-mono tabular-nums shrink-0 transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#E4F5EC] text-[#14593C] border border-[#B0DEC5] font-semibold'
                                    : 'text-slate-600 hover:bg-[#F2F5F7]'
                                }`}
                              >
                                {y}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Weekday Row */}
                      <div className="grid grid-cols-7 mb-1">
                        {WEEKDAY_SHORT.map((wd) => (
                          <div
                            key={wd}
                            className="h-7 flex items-center justify-center text-[11px] font-medium text-slate-400 select-none"
                          >
                            {wd}
                          </div>
                        ))}
                      </div>

                      {/* 6-Week Calendar Grid */}
                      <div className="grid grid-cols-7 gap-y-0.5">
                        {calendarCells.map((cell) => {
                          const cellDisabled = isDateDisabled(cell.dateStr);
                          return (
                            <button
                              key={cell.dateStr}
                              type="button"
                              disabled={cellDisabled}
                              aria-label={formatDisplayValue(cell.dateStr, 'date')}
                              aria-pressed={cell.isSelected}
                              onClick={() => commitDate(cell.year, cell.month, cell.day)}
                              className={`h-8 w-8 mx-auto rounded-lg text-xs font-mono tabular-nums flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                                cell.isSelected
                                  ? 'bg-[#2E8B63] text-white font-semibold shadow-2xs'
                                  : cell.isToday
                                    ? 'bg-[#ECF8F1] text-[#14593C] font-semibold ring-1 ring-[#B0DEC5]'
                                    : cell.inCurrentMonth
                                      ? 'text-slate-800 hover:bg-[#F2F5F7]'
                                      : 'text-slate-300 hover:bg-[#F8FAFB] hover:text-slate-500'
                              }`}
                            >
                              {cell.day}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              )}

              {mode !== 'date' && (
                <div
                  className={`${
                    coords.sideBySide
                      ? 'border-l border-slate-100 bg-[#F8FAFB]/70 p-3 flex flex-col justify-between'
                      : mode === 'datetime'
                        ? 'border-t border-slate-100 bg-[#F8FAFB]/70 px-3 py-2.5'
                        : 'p-3'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        Time
                      </span>
                      <span className="text-xs font-mono font-semibold text-slate-900 tabular-nums">
                        {hour12}:{pad2(activeTime.minute)} {period}
                      </span>
                    </div>

                    <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
                      <div>
                        <div className="text-[11px] font-medium text-slate-400 text-center mb-1">
                          Hour
                        </div>
                        <div
                          ref={hourListRef}
                          role="listbox"
                          aria-label="Hour"
                          className={`${
                            coords.sideBySide
                              ? 'h-[172px]'
                              : mode === 'datetime'
                                ? 'h-24'
                                : 'h-32'
                          } overflow-y-auto enterprise-scroll rounded-xl border border-slate-200/70 bg-white p-1 space-y-0.5`}
                        >
                          {HOURS_12.map((h) => {
                            const active = h === hour12;
                            return (
                              <button
                                key={h}
                                type="button"
                                role="option"
                                aria-selected={active}
                                data-active={active ? 'true' : undefined}
                                onClick={() => commitTime(to24Hour(h, period), activeTime.minute)}
                                className={`w-full h-7 rounded-lg text-xs font-mono tabular-nums flex items-center justify-center transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#E4F5EC] text-[#14593C] font-semibold'
                                    : 'text-slate-700 hover:bg-[#F4F7F9]'
                                }`}
                              >
                                {pad2(h)}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px] font-medium text-slate-400 text-center mb-1">
                          Min
                        </div>
                        <div
                          ref={minListRef}
                          role="listbox"
                          aria-label="Minute"
                          className={`${
                            coords.sideBySide
                              ? 'h-[172px]'
                              : mode === 'datetime'
                                ? 'h-24'
                                : 'h-32'
                          } overflow-y-auto enterprise-scroll rounded-xl border border-slate-200/70 bg-white p-1 space-y-0.5`}
                        >
                          {ALL_MINUTES.map((min) => {
                            const active = min === activeTime.minute;
                            return (
                              <button
                                key={min}
                                type="button"
                                role="option"
                                aria-selected={active}
                                data-active={active ? 'true' : undefined}
                                onClick={() => commitTime(activeTime.hour24, min)}
                                className={`w-full h-7 rounded-lg text-xs font-mono tabular-nums flex items-center justify-center transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#E4F5EC] text-[#14593C] font-semibold'
                                    : 'text-slate-700 hover:bg-[#F4F7F9]'
                                }`}
                              >
                                {pad2(min)}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex flex-col">
                        <div className="text-[11px] font-medium text-slate-400 text-center mb-1">
                          Period
                        </div>
                        <div className="flex flex-col gap-1">
                          {(['AM', 'PM'] as const).map((p) => (
                            <button
                              key={p}
                              type="button"
                              aria-pressed={period === p}
                              onClick={() => commitTime(to24Hour(hour12, p), activeTime.minute)}
                              className={`h-9 px-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                period === p
                                  ? 'bg-[#E4F5EC] text-[#14593C] border border-[#B0DEC5]'
                                  : 'bg-white text-slate-600 border border-slate-200/70 hover:bg-[#F4F7F9]'
                              }`}
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1 pt-2.5">
                    {QUICK_MINUTES.map((qm) => (
                      <button
                        key={qm}
                        type="button"
                        onClick={() => commitTime(activeTime.hour24, qm)}
                        className={`flex-1 h-7 rounded-lg text-[11px] font-mono tabular-nums transition-colors cursor-pointer ${
                          activeTime.minute === qm
                            ? 'bg-[#ECF8F1] text-[#14593C] font-semibold ring-1 ring-[#B0DEC5]/80'
                            : 'bg-white text-slate-600 border border-slate-200/70 hover:bg-[#F2F5F7]'
                        }`}
                      >
                        :{pad2(qm)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer Actions */}
            <div className="px-3 py-2 border-t border-slate-100 bg-[#F8FAFB] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleQuickNow}
                  className="h-7 px-2.5 rounded-lg text-xs font-medium text-[#14593C] hover:bg-[#ECF8F1] transition-colors cursor-pointer"
                >
                  {mode === 'date' ? 'Today' : 'Now'}
                </button>
                {clearable && !required && value && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange('');
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                    className="h-7 px-2 rounded-lg text-xs font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  if (!value && mode !== 'date') {
                    onChange(
                      mode === 'time'
                        ? formatTimeStr(activeTime.hour24, activeTime.minute)
                        : getLocalNowDatetimeStr()
                    );
                  }
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                className="h-7 px-3 rounded-lg text-xs font-semibold bg-[#E4F5EC] hover:bg-[#D2EEDF] text-[#14593C] border border-[#B0DEC5] transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

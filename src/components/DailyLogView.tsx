import React, { useState, useMemo, useRef, useEffect } from 'react';
import { matchesFuzzySearch } from '../utils/fuzzySearch';
import { Printer, Search, ArrowRight, Pencil, Check, X, Plus, ChevronLeft, ChevronRight, Calendar } from 'lucide-react';
import {
  formatTimeFromDatetime,
  formatMedicineDisplay,
  classifyVisitShift,
  resolveVisitShiftPeriod,
  formatShiftPeriodLabel,
  getDailyVisitLog,
  getAllClassSections,
  formatStudentName,
  DEFAULT_INFIRMARY_SETTINGS,
  type DailyLogEntry,
  type StudentRecord,
  type VisitRecord,
  type MedicineStatus,
  type VisitShiftPeriod,
  type InfirmarySettings,
} from '../utils/nurseLogic';
import { getTodayLocalDateString } from '../utils/seedData';
import { CustomSelect } from './CustomSelect';
import { DateTimePicker } from './DateTimePicker';
import { ModalDialog } from './ModalDialog';
import { SmartAutocompleteInput } from './SmartAutocomplete';
import { HighlightedText } from './HighlightedText';
import { FormattedClinicalText } from './FormattedClinicalText';
import { stripRichFormatting } from '../utils/richText';
import { DateBadge } from './DateBadge';

interface DailyLogViewProps {
  students: StudentRecord[];
  visits: VisitRecord[];
  settings?: InfirmarySettings;
  isAdmin?: boolean;
  onOpenPrintPreview: (date: string, entries: DailyLogEntry[]) => void;
  onOpenStudentProfile: (studentId: string) => void;
  onStartNewVisit: () => void;
  onFollowUpVisit?: (entry: DailyLogEntry) => void;
  onPrintSingleVisit?: (entry: DailyLogEntry) => void;
  onUpdateVisit?: (
    visitId: string,
    updates: Partial<
      Pick<
        VisitRecord,
        | 'visit_datetime'
        | 'shift_period'
        | 'shift_overridden'
        | 'reason'
        | 'observations'
        | 'action_taken'
        | 'medicine_status'
        | 'medicine_name'
        | 'dosage'
        | 'dosage_unit'
        | 'route'
        | 'administration_time'
        | 'notes'
        | 'recorded_by'
      >
    >
  ) => Promise<void> | void;
}

export const DailyLogView: React.FC<DailyLogViewProps> = ({
  students,
  visits,
  settings = DEFAULT_INFIRMARY_SETTINGS,
  isAdmin = false,
  onOpenPrintPreview,
  onOpenStudentProfile,
  onStartNewVisit,
  onFollowUpVisit,
  onPrintSingleVisit,
  onUpdateVisit,
}) => {
  const todayDate = getTodayLocalDateString();
  const [selectedDate, setSelectedDate] = useState<string>(todayDate);
  const [sectionFilter, setSectionFilter] = useState<string>('ALL');
  const [calendarOpen, setCalendarOpen] = useState<boolean>(false);
  const calendarPopoverRef = useRef<HTMLDivElement | null>(null);

  const parseYmd = (ymd: string): Date => {
    const parts = ymd.split('-').map(Number);
    return parts.length === 3 && parts.every((n) => !Number.isNaN(n))
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date();
  };

  const toYmd = (d: Date): string => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const yesterdayDate = useMemo(() => {
    const base = parseYmd(todayDate);
    base.setDate(base.getDate() - 1);
    return toYmd(base);
  }, [todayDate]);

  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>(() => {
    const d = parseYmd(todayDate);
    return { year: d.getFullYear(), month: d.getMonth() };
  });

  useEffect(() => {
    const d = parseYmd(selectedDate);
    setCalendarMonth({ year: d.getFullYear(), month: d.getMonth() });
  }, [selectedDate]);

  useEffect(() => {
    if (!calendarOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (calendarPopoverRef.current && !calendarPopoverRef.current.contains(e.target as Node)) {
        setCalendarOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCalendarOpen(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [calendarOpen]);

  const visitCountByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of visits) {
      const ymd = String(v.visit_datetime || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
        map.set(ymd, (map.get(ymd) || 0) + 1);
      }
    }
    return map;
  }, [visits]);

  const latestActiveDateSummary = useMemo(() => {
    let latestYmd = '';
    for (const [ymd, count] of visitCountByDate.entries()) {
      if (count > 0 && ymd > latestYmd) {
        latestYmd = ymd;
      }
    }
    if (!latestYmd) return null;
    const count = visitCountByDate.get(latestYmd) || 0;
    const d = parseYmd(latestYmd);
    const label = d.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    return { date: latestYmd, count, label };
  }, [visitCountByDate]);

  const formattedSelectedDate = useMemo(() => {
    const d = parseYmd(selectedDate);
    const shortMonth = d.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const weekdayShort = d.toLocaleDateString('en-GB', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    if (selectedDate === todayDate) {
      return {
        mobile: `Today, ${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}`,
        desktop: `Today · ${shortMonth}`,
        full: weekdayShort,
      };
    }
    if (selectedDate === yesterdayDate) {
      return {
        mobile: `Yest, ${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}`,
        desktop: `Yesterday · ${shortMonth}`,
        full: weekdayShort,
      };
    }
    return {
      mobile: shortMonth,
      desktop: weekdayShort,
      full: weekdayShort,
    };
  }, [selectedDate, todayDate, yesterdayDate]);

  const calendarDays = useMemo(() => {
    const { year, month } = calendarMonth;
    const firstDayOfWeek = new Date(year, month, 1).getDay(); // 0 = Sun
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ ymd: string | null; day: number | null }> = [];
    for (let i = 0; i < firstDayOfWeek; i++) {
      cells.push({ ymd: null, day: null });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const m = String(month + 1).padStart(2, '0');
      const d = String(day).padStart(2, '0');
      cells.push({ ymd: `${year}-${m}-${d}`, day });
    }
    return cells;
  }, [calendarMonth]);

  const stepCalendarMonth = (deltaMonths: number) => {
    setCalendarMonth((prev) => {
      const next = new Date(prev.year, prev.month + deltaMonths, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  const stepSelectedDate = (deltaDays: number) => {
    const base = parseYmd(selectedDate);
    base.setDate(base.getDate() + deltaDays);
    setSelectedDate(toYmd(base));
  };

  // Keyboard date stepping with [ and ] when not typing in an input or inside an open dialog
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const target = e.target as HTMLElement | null;
      const isEditable = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );
      if (isEditable) return;
      if (e.key === '[') {
        e.preventDefault();
        stepSelectedDate(-1);
      } else if (e.key === ']' && selectedDate < todayDate) {
        e.preventDefault();
        stepSelectedDate(1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedDate, todayDate]);

  const [shiftFilter, setShiftFilter] = useState<'ALL' | VisitShiftPeriod>('ALL');
  const [query, setQuery] = useState<string>('');
  const [editingEntry, setEditingEntry] = useState<DailyLogEntry | null>(null);
  const [editDatetime, setEditDatetime] = useState('');
  const [editShiftPeriod, setEditShiftPeriod] = useState<VisitShiftPeriod>('school_hours');
  const [editReason, setEditReason] = useState('');
  const [editAction, setEditAction] = useState('');
  const [editObservations, setEditObservations] = useState('');
  const [editMedStatus, setEditMedStatus] = useState<MedicineStatus>('none');
  const [editMedName, setEditMedName] = useState('');
  const [editDosage, setEditDosage] = useState('');
  const [editDosageUnit, setEditDosageUnit] = useState('');
  const [editRoute, setEditRoute] = useState('Oral');
  const [editNotes, setEditNotes] = useState('');
  const [editRecordedBy, setEditRecordedBy] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const entries = useMemo(
    () => getDailyVisitLog(visits, students, selectedDate),
    [visits, students, selectedDate]
  );

  const availableSections = useMemo(
    () => getAllClassSections(students),
    [students]
  );

  const openEditVisitModal = (entry: DailyLogEntry) => {
    const v = entry.visit;
    setEditingEntry(entry);
    setEditError(null);
    setEditDatetime(v.visit_datetime.slice(0, 16));
    setEditShiftPeriod(resolveVisitShiftPeriod(v, settings));
    setEditReason(v.reason || '');
    setEditAction(v.action_taken || '');
    setEditObservations(v.observations || '');
    setEditMedStatus(v.medicine_status || 'none');
    setEditMedName(v.medicine_name || '');
    setEditDosage(v.dosage || '');
    setEditDosageUnit(v.dosage_unit || '');
    setEditRoute(v.route || 'Oral');
    setEditNotes(v.notes || '');
    setEditRecordedBy(v.recorded_by || '');
  };

  const submitEditVisit = async () => {
    if (!editingEntry || !onUpdateVisit || editSaving) return;
    if (!stripRichFormatting(editReason).trim() || !stripRichFormatting(editAction).trim()) {
      setEditError('Please enter both Reason for Visit and Care Provided before saving.');
      return;
    }
    if (editMedStatus === 'given' && !stripRichFormatting(editMedName).trim()) {
      setEditError('Please enter a Medicine Name when Medicine Status is set to Medicine Given.');
      return;
    }
    setEditError(null);
    setEditSaving(true);
    try {
      const nextDatetime = editDatetime || editingEntry.visit.visit_datetime;
      const autoShift = classifyVisitShift(nextDatetime, settings);
      await onUpdateVisit(editingEntry.visit.visit_id, {
        visit_datetime: nextDatetime,
        shift_period: editShiftPeriod,
        shift_overridden: editShiftPeriod !== autoShift,
        reason: editReason.trim(),
        action_taken: editAction.trim(),
        observations: editObservations.trim(),
        medicine_status: editMedStatus,
        medicine_name: editMedStatus === 'given' ? editMedName.trim() : '',
        dosage: editMedStatus === 'given' ? editDosage.trim() : '',
        dosage_unit: editMedStatus === 'given' ? editDosageUnit.trim() : '',
        route: editMedStatus === 'given' ? editRoute.trim() : '',
        notes: editNotes.trim(),
        recorded_by: editRecordedBy.trim() || editingEntry.visit.recorded_by,
      });
      setEditingEntry(null);
    } catch (err) {
      setEditError(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to save visit changes right now. Please try again.'
      );
    } finally {
      setEditSaving(false);
    }
  };

  const handleSaveEditVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitEditVisit();
  };

  const shiftCounts = entries.reduce(
    (acc, item) => {
      const sp = resolveVisitShiftPeriod(item.visit, settings);
      acc[sp] += 1;
      return acc;
    },
    { school_hours: 0, night: 0 }
  );

  const filteredEntries = entries.filter(({ visit, student }) => {
    if (sectionFilter !== 'ALL' && student.section !== sectionFilter) {
      return false;
    }
    if (shiftFilter !== 'ALL' && resolveVisitShiftPeriod(visit, settings) !== shiftFilter) {
      return false;
    }
    const q = query.trim();
    if (!q) return true;
    return matchesFuzzySearch(q, [
      student.full_name,
      student.roll_number,
      student.section,
      stripRichFormatting(visit.reason),
      stripRichFormatting(visit.action_taken),
      stripRichFormatting(visit.medicine_name),
      stripRichFormatting(visit.observations || ''),
      stripRichFormatting(visit.notes || ''),
    ]);
  });

  const medicineGivenCount = filteredEntries.filter(
    (e) => e.visit.medicine_status === 'given'
  ).length;

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      {/* Header & Date Selector */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <DateBadge
            date={selectedDate}
            tone={selectedDate === todayDate ? 'green' : 'default'}
            size="md"
          />
          <div className="flex flex-col gap-0.5 min-w-0">
            <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 font-display tracking-tight">
              Daily Visit Log
            </h1>
            <p className="text-xs text-slate-500 tabular-nums">
              <span data-testid="daily-log-count" className="font-semibold text-slate-800">
                {filteredEntries.length} {filteredEntries.length === 1 ? 'visit' : 'visits'}
              </span>{' '}
              on <span className="font-medium text-slate-700">{formattedSelectedDate.full}</span> ·{' '}
              <span>{medicineGivenCount} with medicine</span>
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 shrink-0 w-full sm:w-auto">
          <div ref={calendarPopoverRef} className="relative shrink-0 w-full sm:w-auto">
            <div className="flex sm:inline-flex w-full sm:w-auto items-center bg-white border border-zinc-200/90 rounded-xl shadow-2xs overflow-hidden">
              <button
                type="button"
                onClick={() => stepSelectedDate(-1)}
                aria-label="Previous day"
                title="Previous day"
                className="h-10 w-10 sm:h-8 sm:w-8 flex items-center justify-center text-zinc-500 hover:text-zinc-950 hover:bg-zinc-50 active:bg-zinc-100 border-r border-zinc-200/80 transition-colors duration-75 shrink-0 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <button
                id="daily-log-date"
                type="button"
                onClick={() => setCalendarOpen((prev) => !prev)}
                aria-label="Filter visits by date"
                aria-expanded={calendarOpen}
                className="h-10 sm:h-8 flex-1 sm:flex-none px-2.5 sm:px-3 flex items-center justify-center gap-1.5 text-xs font-semibold tabular-nums text-zinc-900 hover:bg-zinc-50 active:bg-zinc-100 transition-colors duration-75 whitespace-nowrap cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <span className="sm:hidden">{formattedSelectedDate.mobile}</span>
                <span className="hidden sm:inline">{formattedSelectedDate.desktop}</span>
              </button>

              <button
                type="button"
                onClick={() => stepSelectedDate(1)}
                disabled={selectedDate >= todayDate}
                aria-label="Next day"
                title={selectedDate >= todayDate ? 'Already on today' : 'Next day'}
                className="h-10 w-10 sm:h-8 sm:w-8 flex items-center justify-center text-zinc-500 hover:text-zinc-950 hover:bg-zinc-50 active:bg-zinc-100 disabled:opacity-35 disabled:pointer-events-none border-l border-zinc-200/80 transition-colors duration-75 shrink-0 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {calendarOpen && (
              <div
                role="dialog"
                aria-label="Select visit log date"
                className="dropdown-enter-down absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-72 max-w-[calc(100vw-2rem)] bg-white border border-zinc-200/90 rounded-2xl shadow-[0_14px_36px_-12px_rgba(0,0,0,0.16)] p-3.5 z-50"
              >
                {/* Quick Shortcuts */}
                <div className="flex items-center gap-1.5 pb-2.5 mb-2.5 border-b border-zinc-100">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDate(todayDate);
                      setCalendarOpen(false);
                    }}
                    className={`flex-1 h-8 sm:h-7 px-2.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                      selectedDate === todayDate
                        ? 'bg-zinc-900 text-white border-zinc-900'
                        : 'bg-zinc-50 text-zinc-700 border-zinc-200/80 hover:bg-zinc-100'
                    }`}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDate(yesterdayDate);
                      setCalendarOpen(false);
                    }}
                    className={`flex-1 h-8 sm:h-7 px-2.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                      selectedDate === yesterdayDate
                        ? 'bg-zinc-900 text-white border-zinc-900'
                        : 'bg-zinc-50 text-zinc-700 border-zinc-200/80 hover:bg-zinc-100'
                    }`}
                  >
                    Yesterday
                  </button>
                </div>

                {/* Month Navigation */}
                <div className="flex items-center justify-between mb-2">
                  <button
                    type="button"
                    onClick={() => stepCalendarMonth(-1)}
                    aria-label="Previous month"
                    className="h-7 w-7 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-semibold text-zinc-900">
                    {new Date(calendarMonth.year, calendarMonth.month, 1).toLocaleDateString('en-GB', {
                      month: 'long',
                      year: 'numeric',
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => stepCalendarMonth(1)}
                    aria-label="Next month"
                    className="h-7 w-7 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                {/* Weekday Headers */}
                <div className="grid grid-cols-7 gap-0.5 text-center mb-1">
                  {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((wd) => (
                    <div key={wd} className="text-xs font-semibold text-zinc-500 py-1">
                      {wd}
                    </div>
                  ))}
                </div>

                {/* Calendar Day Grid */}
                <div className="grid grid-cols-7 gap-0.5">
                  {calendarDays.map((cell, idx) => {
                    if (!cell.ymd || !cell.day) {
                      return <div key={`empty-${idx}`} className="h-8" />;
                    }
                    const isSelected = cell.ymd === selectedDate;
                    const isToday = cell.ymd === todayDate;
                    const count = visitCountByDate.get(cell.ymd) || 0;
                    return (
                      <button
                        key={cell.ymd}
                        type="button"
                        onClick={() => {
                          setSelectedDate(cell.ymd!);
                          setCalendarOpen(false);
                        }}
                        title={
                          count > 0
                            ? `${cell.ymd}: ${count} ${count === 1 ? 'visit' : 'visits'}`
                            : cell.ymd
                        }
                        className={`relative h-8 rounded-lg text-xs tabular-nums flex flex-col items-center justify-center transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-zinc-900 text-white font-semibold'
                            : isToday
                              ? 'bg-zinc-100 text-zinc-900 font-semibold hover:bg-zinc-200'
                              : count > 0
                                ? 'text-zinc-900 font-medium hover:bg-zinc-100'
                                : 'text-zinc-500 hover:bg-zinc-50'
                        }`}
                      >
                        <span className="leading-none">{cell.day}</span>
                        {count > 0 && (
                          <span
                            className={`w-1 h-1 rounded-full mt-0.5 ${
                              isSelected ? 'bg-white' : 'bg-zinc-900'
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Legend */}
                <div className="mt-2.5 pt-2 border-t border-zinc-100 flex items-center justify-between text-xs text-zinc-500">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-zinc-900" />
                    Days with visits
                  </span>
                  <span className="font-medium text-zinc-700 tabular-nums">
                    {(() => {
                      const monthPrefix = `${calendarMonth.year}-${String(calendarMonth.month + 1).padStart(2, '0')}-`;
                      let monthTotal = 0;
                      visitCountByDate.forEach((c, d) => {
                        if (d.startsWith(monthPrefix)) monthTotal += c;
                      });
                      const selCount = visitCountByDate.get(selectedDate) || 0;
                      return selCount > 0
                        ? `${selCount} today · ${monthTotal} in month`
                        : `${monthTotal} in month`;
                    })()}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            {selectedDate !== todayDate && (
              <button
                type="button"
                onClick={() => setSelectedDate(todayDate)}
                className="h-9 sm:h-8 flex-1 sm:flex-none px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 transition-colors duration-75 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Today
              </button>
            )}

            <button
              type="button"
              onClick={onStartNewVisit}
              className="h-9 sm:h-8 flex-1 sm:flex-none px-2.5 sm:px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 transition-colors duration-75 flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Log Visit</span>
              <span className="sm:hidden">Visit</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenPrintPreview(selectedDate, filteredEntries)}
              className="h-9 sm:h-8 flex-1 sm:flex-none px-3 text-xs font-semibold text-[#14593C] bg-[#E4F5EC] border border-[#B0DEC5] rounded-xl hover:bg-[#D2EEDF] hover:text-[#0F462F] transition-colors duration-150 flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Print Log</span>
              <span className="sm:hidden">Print</span>
            </button>
          </div>
        </div>
      </div>

      {/* Unified Single-Surface Daily Log Card */}
      <div className="bg-white border border-slate-200/80 rounded-[20px] overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.03),0_12px_30px_-22px_rgba(15,23,42,0.09)]">
        {/* Integrated Toolbar Strip: Search + Shift Tabs + Class Filter */}
        <div className="px-3.5 py-2.5 border-b border-slate-100 bg-[#F8FAFB] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search within daily log"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search student, symptom, or medicine..."
              className={`w-full h-9 sm:h-8 pl-8.5 ${query ? 'pr-9' : 'pr-3'} text-xs bg-white border border-slate-200/80 rounded-xl focus:outline-none focus:border-[#2E8B63] transition-colors`}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear log filter"
                className="absolute right-0.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-900 hover:bg-[#F2F5F7] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 shrink-0">
            <div
              role="group"
              aria-label="Filter visits by shift"
              className="grid grid-cols-3 sm:inline-flex items-center gap-0.5 p-0.5 bg-[#EEF2F5] rounded-xl w-full sm:w-auto shrink-0"
            >
              {(
                [
                  { key: 'ALL', mobileLabel: `All (${entries.length})`, label: `All (${entries.length})` },
                  { key: 'school_hours', mobileLabel: `School (${shiftCounts.school_hours})`, label: `School (${shiftCounts.school_hours})` },
                  { key: 'night', mobileLabel: `Night (${shiftCounts.night})`, label: `Night (${shiftCounts.night})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setShiftFilter(opt.key)}
                  className={`h-8 sm:h-7 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap text-center cursor-pointer tabular-nums ${
                    shiftFilter === opt.key
                      ? 'bg-white text-zinc-950 shadow-2xs font-semibold'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  <span className="sm:hidden">{opt.mobileLabel}</span>
                  <span className="hidden sm:inline">{opt.label}</span>
                </button>
              ))}
            </div>

            <CustomSelect
              ariaLabel="Filter by section"
              size="xs"
              value={sectionFilter}
              onChange={setSectionFilter}
              options={[
                { value: 'ALL', label: 'All Classes' },
                ...availableSections.map((sec) => ({
                  value: sec,
                  label: sec,
                })),
              ]}
              className="w-full sm:w-40 shrink-0"
            />
          </div>
        </div>

        {/* Chronological Visit List */}
        {filteredEntries.length === 0 ? (
          <div
            data-testid="daily-log-empty"
            className="py-14 px-4 text-center max-w-md mx-auto space-y-3"
          >
            <div>
              <p className="text-sm font-semibold text-zinc-900 font-display">
                {entries.length > 0
                  ? `No visits match your filter on ${selectedDate}`
                  : `No visits logged on ${selectedDate}`}
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                {entries.length > 0
                  ? `${entries.length} ${entries.length === 1 ? 'visit is' : 'visits are'} hidden by the current search, shift, or class filter.`
                  : 'Pick another date above or jump to the latest active day.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {(query.trim() !== '' || sectionFilter !== 'ALL' || shiftFilter !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setSectionFilter('ALL');
                    setShiftFilter('ALL');
                  }}
                  className="h-8 px-3 text-xs font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200/80 rounded-xl transition-colors cursor-pointer"
                >
                  Clear filters
                </button>
              )}

              {entries.length === 0 && (
                <button
                  type="button"
                  onClick={onStartNewVisit}
                  className="h-9 sm:h-8 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Log Visit</span>
                </button>
              )}

              {entries.length === 0 &&
                latestActiveDateSummary &&
                latestActiveDateSummary.date !== selectedDate && (
                  <button
                    type="button"
                    onClick={() => setSelectedDate(latestActiveDateSummary.date)}
                    className="h-9 sm:h-8 px-3.5 text-xs font-semibold text-zinc-900 bg-zinc-100 hover:bg-zinc-200/80 border border-zinc-200/90 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer tabular-nums"
                  >
                    <span>
                      Latest active day ({latestActiveDateSummary.label} ·{' '}
                      {latestActiveDateSummary.count}{' '}
                      {latestActiveDateSummary.count === 1 ? 'visit' : 'visits'})
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-zinc-600" />
                  </button>
                )}
            </div>
          </div>
        ) : (
          <div className="divide-y divide-zinc-100">
            {filteredEntries.map((entry, idx) => {
              const { visit, student } = entry;
              return (
                <div
                  key={visit.visit_id}
                  className="group px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 hover:bg-[#F8FAFB] transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <span className="w-7 h-7 rounded-lg bg-[#F4F7F9] text-slate-500 font-mono tabular-nums text-xs font-medium flex items-center justify-center shrink-0 mt-0.5">
                      {idx + 1}
                    </span>

                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <button
                          type="button"
                          onClick={() => onOpenStudentProfile(student.student_id)}
                          className="text-sm font-medium text-zinc-950 hover:text-zinc-700 hover:underline underline-offset-2 text-left transition-colors duration-75 cursor-pointer"
                        >
                          <HighlightedText
                            text={formatStudentName(student.full_name) || student.full_name}
                            query={query}
                          />
                        </button>
                        <span className="text-xs text-zinc-500 tabular-nums">
                          {student.section} · #{student.roll_number}
                        </span>
                        <span className="tabular-nums text-xs text-zinc-500">
                          · {formatTimeFromDatetime(visit.visit_datetime)}
                        </span>
                        <span className="text-xs font-medium text-zinc-500">
                          · {formatShiftPeriodLabel(resolveVisitShiftPeriod(visit, settings), true)}
                        </span>
                      </div>

                      <p className="text-xs font-medium text-zinc-900">
                        <FormattedClinicalText text={visit.reason} query={query} />
                      </p>

                      {visit.observations && (
                        <p className="text-xs text-zinc-500">
                          Observations: <FormattedClinicalText text={visit.observations} query={query} />
                        </p>
                      )}

                      <p className="text-xs text-zinc-600 leading-relaxed">
                        <FormattedClinicalText text={visit.action_taken} query={query} /> ·{' '}
                        <span className="font-medium text-zinc-800">
                          <FormattedClinicalText text={formatMedicineDisplay(visit)} query={query} />
                        </span>
                      </p>

                      {visit.notes && (
                        <p className="text-xs text-zinc-500 italic">
                          Note: <FormattedClinicalText text={visit.notes} query={query} />
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 pl-9 sm:pl-0">
                    {onFollowUpVisit && (
                      <button
                        type="button"
                        data-testid="daily-log-followup-btn"
                        onClick={() => onFollowUpVisit(entry)}
                        title="Log a follow-up visit for this student pre-filled with this complaint"
                        className="h-9 sm:h-7 px-2.5 text-xs font-medium text-[#14593C] hover:text-[#0F462F] bg-[#ECF8F1] border border-[#B0DEC5]/80 hover:bg-[#E4F5EC] rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        Follow-Up
                      </button>
                    )}
                    {isAdmin && onUpdateVisit && (
                      <button
                        type="button"
                        onClick={() => openEditVisitModal(entry)}
                        className="h-9 sm:h-7 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 bg-white border border-zinc-200/80 hover:bg-zinc-50 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        Edit
                      </button>
                    )}
                    {onPrintSingleVisit && (
                      <button
                        type="button"
                        onClick={() => onPrintSingleVisit(entry)}
                        className="h-9 sm:h-7 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 border border-zinc-200/80 bg-white hover:bg-zinc-50 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Printer className="w-3 h-3" />
                        Slip
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ADMIN-ONLY: EDIT VISIT RECORD MODAL */}
      <ModalDialog
        open={Boolean(isAdmin && onUpdateVisit && editingEntry)}
        onClose={() => setEditingEntry(null)}
        title="Edit Visit Entry"
        titleId="edit-visit-modal-title"
        subtitle={
          editingEntry
            ? `${formatStudentName(editingEntry.student.full_name) || editingEntry.student.full_name} · ${editingEntry.student.section} (Roll ${editingEntry.student.roll_number})`
            : undefined
        }
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingEntry(null)}
              className="h-9 px-3.5 text-xs font-medium text-zinc-600 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="daily-log-edit-visit-form"
              disabled={editSaving}
              className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl disabled:opacity-60 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{editSaving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </>
        }
      >
        <form
          id="daily-log-edit-visit-form"
          onSubmit={handleSaveEditVisit}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !editSaving) {
              e.preventDefault();
              void submitEditVisit();
            }
          }}
          className="space-y-4"
        >
          {editError && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200/80 text-xs font-medium text-rose-800"
            >
              {editError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="edit-visit-datetime" className="block text-xs font-medium text-zinc-700 mb-1.5">
                Date &amp; Time *
              </label>
              <DateTimePicker
                id="edit-visit-datetime"
                mode="datetime"
                ariaLabel="Date & Time"
                value={editDatetime}
                onChange={setEditDatetime}
                required
              />
            </div>
            <div>
              <label htmlFor="edit-visit-recorded-by" className="block text-xs font-medium text-zinc-700 mb-1.5">
                Recorded By
              </label>
              <SmartAutocompleteInput
                id="edit-visit-recorded-by"
                domain="staff"
                enableRichFormatting
                value={editRecordedBy}
                onValueChange={setEditRecordedBy}
                className="w-full h-10 px-3 text-xs bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1.5">
              Visit Shift
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { key: 'school_hours', label: 'School Hours' },
                  { key: 'night', label: 'Night / After-School' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setEditShiftPeriod(opt.key)}
                  className={`h-9 px-3 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                    editShiftPeriod === opt.key
                      ? 'bg-zinc-900 text-white border-zinc-900'
                      : 'bg-zinc-50 text-zinc-600 border-zinc-200 hover:bg-zinc-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="edit-visit-reason" className="block text-xs font-medium text-zinc-700 mb-1.5">
              Reason for Visit *
            </label>
            <SmartAutocompleteInput
              id="edit-visit-reason"
              domain="reason"
              enableRichFormatting
              value={editReason}
              onValueChange={setEditReason}
              className="w-full h-10 px-3 text-xs bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
          </div>

          <div>
            <label htmlFor="edit-visit-action" className="block text-xs font-medium text-zinc-700 mb-1.5">
              Care Provided *
            </label>
            <SmartAutocompleteInput
              id="edit-visit-action"
              domain="action"
              enableRichFormatting
              value={editAction}
              onValueChange={setEditAction}
              className="w-full h-10 px-3 text-xs bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
          </div>

          <div>
            <label htmlFor="edit-visit-observations" className="block text-xs font-medium text-zinc-700 mb-1.5">
              Observations
            </label>
            <SmartAutocompleteInput
              id="edit-visit-observations"
              domain="observation"
              enableRichFormatting
              value={editObservations}
              onValueChange={setEditObservations}
              className="w-full h-10 px-3 text-xs bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="edit-visit-med-status" className="block text-xs font-medium text-zinc-700 mb-1.5">
                Medicine Status
              </label>
              <CustomSelect
                id="edit-visit-med-status"
                ariaLabel="Medicine status"
                variant="subtle"
                value={editMedStatus}
                onChange={(val) => setEditMedStatus(val as MedicineStatus)}
                options={[
                  { value: 'none', label: 'No Medicine Given' },
                  { value: 'given', label: 'Medicine Given' },
                  { value: 'not_recorded', label: 'Not Recorded' },
                ]}
                className="w-full"
              />
            </div>

            {editMedStatus === 'given' && (
              <div>
                <label htmlFor="edit-visit-med-name" className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Medicine Name
                </label>
                <SmartAutocompleteInput
                  id="edit-visit-med-name"
                  domain="medicine"
                  enableRichFormatting
                  value={editMedName}
                  onValueChange={setEditMedName}
                  className="w-full h-10 px-3 text-xs bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                />
              </div>
            )}
          </div>

          {editMedStatus === 'given' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="edit-visit-dosage" className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Dosage
                </label>
                <input
                  id="edit-visit-dosage"
                  type="text"
                  value={editDosage}
                  onChange={(e) => setEditDosage(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                />
              </div>
              <div>
                <label htmlFor="edit-visit-unit" className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Unit
                </label>
                <CustomSelect
                  id="edit-visit-unit"
                  ariaLabel="Dosage unit"
                  value={editDosageUnit}
                  onChange={(val) => setEditDosageUnit(val)}
                  placeholder="Unit"
                  options={Array.from(
                    new Set([
                      ...(editDosageUnit ? [editDosageUnit] : []),
                      'ml',
                      'mg',
                      'g',
                      'tablet',
                      'sachet',
                      'drops',
                      'application',
                    ])
                  ).map((u) => ({ value: u, label: u }))}
                  className="w-full h-10 text-xs bg-zinc-50/70 border-zinc-200/90 rounded-xl"
                />
              </div>
              <div className="col-span-2 sm:col-span-1">
                <label htmlFor="edit-visit-route" className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Route
                </label>
                <SmartAutocompleteInput
                  id="edit-visit-route"
                  domain="route"
                  enableRichFormatting
                  value={editRoute}
                  onValueChange={setEditRoute}
                  className="w-full h-10 px-3 text-xs bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="edit-visit-notes" className="block text-xs font-medium text-zinc-700 mb-1.5">
              Notes
            </label>
            <SmartAutocompleteInput
              id="edit-visit-notes"
              domain="notes"
              enableRichFormatting
              value={editNotes}
              onValueChange={setEditNotes}
              className="w-full h-10 px-3 text-xs bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};

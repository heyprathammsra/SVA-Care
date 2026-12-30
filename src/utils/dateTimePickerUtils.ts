export type DateTimePickerMode = 'date' | 'time' | 'datetime';

export interface ParsedDateParts {
  year: number;
  month: number; // 0-indexed (0 = Jan, 11 = Dec)
  day: number; // 1-31
}

export interface ParsedTimeParts {
  hour24: number; // 0-23
  minute: number; // 0-59
}

export interface CalendarCell {
  dateStr: string; // YYYY-MM-DD
  year: number;
  month: number; // 0-indexed
  day: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
}

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MONTH_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const WEEKDAY_SHORT = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function pad2(n: number): string {
  return String(Math.floor(Math.max(0, n))).padStart(2, '0');
}

export function getLocalTodayStr(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function getLocalNowTimeStr(now: Date = new Date()): string {
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

export function getLocalNowDatetimeStr(now: Date = new Date()): string {
  return `${getLocalTodayStr(now)}T${getLocalNowTimeStr(now)}`;
}

export function isValidCalendarDate(year: number, month0: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month0) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2100 || month0 < 0 || month0 > 11 || day < 1 || day > 31) return false;
  const d = new Date(year, month0, day);
  return d.getFullYear() === year && d.getMonth() === month0 && d.getDate() === day;
}

export function parseDateStr(value?: string): ParsedDateParts | null {
  if (!value) return null;
  const m = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (!isValidCalendarDate(year, month, day)) return null;
  return { year, month, day };
}

export function parseTimeStr(value?: string): ParsedTimeParts | null {
  if (!value) return null;
  const raw = String(value).trim();
  const m = raw.match(/(?:^|T|\s)(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return null;
  const hour24 = Number(m[1]);
  const minute = Number(m[2]);
  if (
    !Number.isInteger(hour24) ||
    !Number.isInteger(minute) ||
    hour24 < 0 ||
    hour24 > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  return { hour24, minute };
}

export function formatDateStr(year: number, month0: number, day: number): string {
  return `${year}-${pad2(month0 + 1)}-${pad2(day)}`;
}

export function formatTimeStr(hour24: number, minute: number): string {
  const h = Math.max(0, Math.min(23, Math.floor(hour24)));
  const min = Math.max(0, Math.min(59, Math.floor(minute)));
  return `${pad2(h)}:${pad2(min)}`;
}

export function formatDatetimeStr(date: ParsedDateParts, time: ParsedTimeParts): string {
  return `${formatDateStr(date.year, date.month, date.day)}T${formatTimeStr(time.hour24, time.minute)}`;
}

export function to12Hour(hour24: number): { hour12: number; period: 'AM' | 'PM' } {
  const h = ((Math.floor(hour24) % 24) + 24) % 24;
  const period: 'AM' | 'PM' = h >= 12 ? 'PM' : 'AM';
  const rem = h % 12;
  return { hour12: rem === 0 ? 12 : rem, period };
}

export function to24Hour(hour12: number, period: 'AM' | 'PM'): number {
  const clamped = Math.max(1, Math.min(12, Math.floor(hour12)));
  if (period === 'AM') {
    return clamped === 12 ? 0 : clamped;
  }
  return clamped === 12 ? 12 : clamped + 12;
}

export function formatDisplayValue(value: string | undefined, mode: DateTimePickerMode): string {
  const raw = String(value || '').trim();
  if (!raw) return '';

  if (mode === 'time') {
    const t = parseTimeStr(raw);
    if (!t) return '';
    const { hour12, period } = to12Hour(t.hour24);
    return `${hour12}:${pad2(t.minute)} ${period}`;
  }

  const d = parseDateStr(raw);
  if (!d) return '';
  const datePart = `${pad2(d.day)} ${MONTH_SHORT[d.month]} ${d.year}`;

  if (mode === 'date') {
    return datePart;
  }

  const t = parseTimeStr(raw);
  if (!t) return datePart;
  const { hour12, period } = to12Hour(t.hour24);
  return `${datePart} · ${hour12}:${pad2(t.minute)} ${period}`;
}

export function getMonthLabel(month0: number): string {
  return MONTH_LONG[((month0 % 12) + 12) % 12];
}

export function getMonthShortLabel(month0: number): string {
  return MONTH_SHORT[((month0 % 12) + 12) % 12];
}

export function shiftMonth(year: number, month0: number, delta: number): { year: number; month: number } {
  const d = new Date(year, month0 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

export function buildCalendarGrid(
  viewYear: number,
  viewMonth0: number,
  selectedDateStr?: string,
  todayStr: string = getLocalTodayStr()
): CalendarCell[] {
  const firstDay = new Date(viewYear, viewMonth0, 1);
  // Convert JS Sun=0..Sat=6 to Mon=0..Sun=6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const gridStart = new Date(viewYear, viewMonth0, 1 - startOffset);

  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const cellDate = new Date(
      gridStart.getFullYear(),
      gridStart.getMonth(),
      gridStart.getDate() + i
    );
    const y = cellDate.getFullYear();
    const m = cellDate.getMonth();
    const d = cellDate.getDate();
    const dateStr = formatDateStr(y, m, d);
    cells.push({
      dateStr,
      year: y,
      month: m,
      day: d,
      inCurrentMonth: y === viewYear && m === viewMonth0,
      isToday: dateStr === todayStr,
      isSelected: Boolean(selectedDateStr) && dateStr === selectedDateStr,
    });
  }
  return cells;
}

export function getMonthYearOptions(centerYear: number): number[] {
  const start = Math.min(2015, centerYear - 5);
  const end = Math.max(2035, centerYear + 5);
  const years: number[] = [];
  for (let y = start; y <= end; y += 1) {
    years.push(y);
  }
  return years;
}

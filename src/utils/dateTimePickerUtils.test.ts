import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalendarGrid,
  formatDateStr,
  formatDatetimeStr,
  formatDisplayValue,
  formatTimeStr,
  parseDateStr,
  parseTimeStr,
  shiftMonth,
  to12Hour,
  to24Hour,
} from './dateTimePickerUtils';

test('to12Hour and to24Hour round-trip every hour cleanly including midnight and noon', () => {
  assert.deepEqual(to12Hour(0), { hour12: 12, period: 'AM' });
  assert.deepEqual(to12Hour(1), { hour12: 1, period: 'AM' });
  assert.deepEqual(to12Hour(11), { hour12: 11, period: 'AM' });
  assert.deepEqual(to12Hour(12), { hour12: 12, period: 'PM' });
  assert.deepEqual(to12Hour(13), { hour12: 1, period: 'PM' });
  assert.deepEqual(to12Hour(23), { hour12: 11, period: 'PM' });

  for (let h = 0; h < 24; h += 1) {
    const { hour12, period } = to12Hour(h);
    assert.equal(to24Hour(hour12, period), h);
  }
});

test('parseDateStr validates real calendar dates and rejects invalid leap day', () => {
  assert.deepEqual(parseDateStr('2024-02-29'), { year: 2024, month: 1, day: 29 });
  assert.equal(parseDateStr('2026-02-29'), null);
  assert.equal(parseDateStr('2026-13-01'), null);
  assert.deepEqual(parseDateStr('2026-12-29T08:30'), { year: 2026, month: 11, day: 29 });
  assert.equal(parseDateStr(''), null);
});

test('parseTimeStr parses standalone HH:mm and datetime-local strings', () => {
  assert.deepEqual(parseTimeStr('08:05'), { hour24: 8, minute: 5 });
  assert.deepEqual(parseTimeStr('2026-12-29T23:59'), { hour24: 23, minute: 59 });
  assert.deepEqual(parseTimeStr('00:00:00'), { hour24: 0, minute: 0 });
  assert.equal(parseTimeStr('24:00'), null);
  assert.equal(parseTimeStr('12:60'), null);
});

test('formatDisplayValue produces clean human-readable labels for all modes', () => {
  assert.equal(formatDisplayValue('2026-12-29', 'date'), '29 Dec 2026');
  assert.equal(formatDisplayValue('08:30', 'time'), '8:30 AM');
  assert.equal(formatDisplayValue('00:05', 'time'), '12:05 AM');
  assert.equal(formatDisplayValue('12:00', 'time'), '12:00 PM');
  assert.equal(formatDisplayValue('2026-12-29T16:45', 'datetime'), '29 Dec 2026 · 4:45 PM');
  assert.equal(formatDisplayValue('', 'datetime'), '');
});

test('formatDateStr, formatTimeStr, and formatDatetimeStr preserve native wire formats', () => {
  assert.equal(formatDateStr(2026, 0, 5), '2026-01-05');
  assert.equal(formatTimeStr(9, 7), '09:07');
  assert.equal(
    formatDatetimeStr({ year: 2026, month: 11, day: 29 }, { hour24: 14, minute: 30 }),
    '2026-12-29T14:30'
  );
});

test('shiftMonth wraps cleanly across year boundaries', () => {
  assert.deepEqual(shiftMonth(2026, 11, 1), { year: 2027, month: 0 });
  assert.deepEqual(shiftMonth(2026, 0, -1), { year: 2025, month: 11 });
});

test('buildCalendarGrid produces 42 Monday-first cells with accurate flags', () => {
  const grid = buildCalendarGrid(2026, 11, '2026-12-29', '2026-12-29');
  assert.equal(grid.length, 42);
  // Dec 1, 2026 is a Tuesday, so Monday Nov 30, 2026 should be index 0
  assert.equal(grid[0].dateStr, '2026-11-30');
  assert.equal(grid[0].inCurrentMonth, false);
  assert.equal(grid[1].dateStr, '2026-12-01');
  assert.equal(grid[1].inCurrentMonth, true);
  const selected = grid.find((c) => c.dateStr === '2026-12-29');
  assert.ok(selected);
  assert.equal(selected.isSelected, true);
  assert.equal(selected.isToday, true);
  assert.equal(grid.filter((c) => c.inCurrentMonth).length, 31);
});

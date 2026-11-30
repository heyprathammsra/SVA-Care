import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseRichTextRuns,
  serializeRichRuns,
  stripRichFormatting,
} from './richText.ts';

test('parseRichTextRuns parses bold, italic, underline, bold+italic, and combined styles accurately', () => {
  const runs = parseRichTextRuns(
    '**Fever** with *mild cough* and __parent notified__ plus ***urgent*** and **__monitor closely__**'
  );

  assert.deepEqual(runs, [
    { text: 'Fever', bold: true, italic: false, underline: false },
    { text: ' with ', bold: false, italic: false, underline: false },
    { text: 'mild cough', bold: false, italic: true, underline: false },
    { text: ' and ', bold: false, italic: false, underline: false },
    { text: 'parent notified', bold: false, italic: false, underline: true },
    { text: ' plus ', bold: false, italic: false, underline: false },
    { text: 'urgent', bold: true, italic: true, underline: false },
    { text: ' and ', bold: false, italic: false, underline: false },
    { text: 'monitor closely', bold: true, italic: false, underline: true },
  ]);
});

test('stripRichFormatting removes formatting markers while preserving clinical punctuation and math', () => {
  assert.equal(
    stripRichFormatting('**High fever** (102.4F) — *given __Paracetamol__*'),
    'High fever (102.4F) — given Paracetamol'
  );
  // Preserves isolated asterisks / underscores that are not inline formatting spans
  assert.equal(stripRichFormatting('Dose 5 * 2 * 3 ml'), 'Dose 5 * 2 * 3 ml');
  assert.equal(stripRichFormatting('temp_check_am note'), 'temp_check_am note');
  // Unclosed markers remain literal plain text
  assert.equal(stripRichFormatting('**unclosed bold'), '**unclosed bold');
});

test('serializeRichRuns merges adjacent identical runs and strips markers when plain', () => {
  const canonical = serializeRichRuns([
    { text: 'Head', bold: true, italic: false, underline: false },
    { text: 'ache', bold: true, italic: false, underline: false },
    { text: ' · ', bold: false, italic: false, underline: false },
    { text: 'Rest', bold: false, italic: true, underline: true },
    { text: ' ', bold: false, italic: false, underline: false },
    { text: 'all', bold: true, italic: true, underline: true },
  ]);

  assert.equal(canonical, '**Headache** · __*Rest*__ __***all***__');
  assert.deepEqual(parseRichTextRuns(canonical), [
    { text: 'Headache', bold: true, italic: false, underline: false },
    { text: ' · ', bold: false, italic: false, underline: false },
    { text: 'Rest', bold: false, italic: true, underline: true },
    { text: ' ', bold: false, italic: false, underline: false },
    { text: 'all', bold: true, italic: true, underline: true },
  ]);
  assert.equal(stripRichFormatting(canonical), 'Headache · Rest all');
});

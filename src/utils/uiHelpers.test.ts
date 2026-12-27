import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getHighlightSegments,
  computeStudentBmiSummary,
  computeVisitFormProgress,
  buildWorkspaceBreadcrumbs,
  stepRosterHighlightIndex,
} from './uiHelpers';

test('getHighlightSegments splits case-insensitive matches safely without regex injection', () => {
  const segs = getHighlightSegments('Ajinkya Balu Gurav', 'balu');
  assert.deepEqual(segs, [
    { text: 'Ajinkya ', match: false },
    { text: 'Balu', match: true },
    { text: ' Gurav', match: false },
  ]);

  // Special regex characters are treated literally
  const literal = getHighlightSegments('ORS (200 ml) + Rest', '(200');
  assert.deepEqual(literal, [
    { text: 'ORS ', match: false },
    { text: '(200', match: true },
    { text: ' ml) + Rest', match: false },
  ]);

  // Blank query returns single non-matched segment
  assert.deepEqual(getHighlightSegments('Paracetamol', '   '), [
    { text: 'Paracetamol', match: false },
  ]);
});

test('computeStudentBmiSummary calculates BMI and clinical note accurately and rejects invalid bounds', () => {
  const normal = computeStudentBmiSummary(150, 42);
  assert.ok(normal);
  assert.equal(normal.bmi, '18.7');
  assert.equal(normal.note, 'Normal range');
  assert.equal(normal.tone, 'teal');

  const low = computeStudentBmiSummary(150, 31);
  assert.ok(low);
  assert.equal(low.note, 'Low BMI');
  assert.equal(low.tone, 'amber');

  const high = computeStudentBmiSummary(150, 62);
  assert.ok(high);
  assert.equal(high.note, 'Elevated BMI');
  assert.equal(high.tone, 'amber');

  assert.equal(computeStudentBmiSummary(0, 40), null);
  assert.equal(computeStudentBmiSummary(150, 0), null);
  assert.equal(computeStudentBmiSummary(undefined, undefined), null);
});

test('computeVisitFormProgress tracks 3-step readiness across manual and medicine-given flows', () => {
  const empty = computeVisitFormProgress({
    hasStudent: false,
    hasReason: false,
    hasAction: false,
    medicineStatus: 'none',
    hasMedicineName: false,
  });
  assert.equal(empty.readyToSave, false);
  assert.equal(empty.completedSteps, 0);

  const readyNoMed = computeVisitFormProgress({
    hasStudent: true,
    hasReason: true,
    hasAction: true,
    medicineStatus: 'none',
    hasMedicineName: false,
  });
  assert.equal(readyNoMed.studentDone, true);
  assert.equal(readyNoMed.clinicalDone, true);
  assert.equal(readyNoMed.readyToSave, true);
  assert.equal(readyNoMed.completedSteps, 3);

  const missingMed = computeVisitFormProgress({
    hasStudent: true,
    hasReason: true,
    hasAction: true,
    medicineStatus: 'given',
    hasMedicineName: false,
  });
  assert.equal(missingMed.readyToSave, false);
  assert.equal(missingMed.completedSteps, 2);

  const readyWithMed = computeVisitFormProgress({
    hasStudent: true,
    hasReason: true,
    hasAction: true,
    medicineStatus: 'given',
    hasMedicineName: true,
  });
  assert.equal(readyWithMed.readyToSave, true);
  assert.equal(readyWithMed.completedSteps, 3);
});

test('buildWorkspaceBreadcrumbs builds accurate navigation trails for all screens', () => {
  assert.deepEqual(buildWorkspaceBreadcrumbs('home'), []);

  const studentCrumbs = buildWorkspaceBreadcrumbs('students', {
    selectedStudentName: 'Ajinkya Balu Gurav',
  });
  assert.equal(studentCrumbs.length, 3);
  assert.equal(studentCrumbs[0].label, 'Infirmary Desk');
  assert.equal(studentCrumbs[1].label, 'Student Directory');
  assert.equal(studentCrumbs[1].clearSelectedStudent, true);
  assert.equal(studentCrumbs[2].label, 'Ajinkya Balu Gurav');
  assert.equal(studentCrumbs[2].isCurrent, true);

  const visitCrumbs = buildWorkspaceBreadcrumbs('new-visit', {
    selectedStudentName: 'Ankita Ghige',
  });
  assert.equal(visitCrumbs.length, 3);
  assert.equal(visitCrumbs[1].label, 'Record Visit');
  assert.equal(visitCrumbs[2].isCurrent, true);

  const dailyCrumbs = buildWorkspaceBreadcrumbs('daily-log');
  assert.equal(dailyCrumbs.length, 2);
  assert.equal(dailyCrumbs[1].label, 'Daily Visit Log');
});

test('stepRosterHighlightIndex clamps cleanly across bounds and empty lists', () => {
  assert.equal(stepRosterHighlightIndex(-1, 'ArrowDown', 0), -1);
  assert.equal(stepRosterHighlightIndex(-1, 'ArrowDown', 5), 0);
  assert.equal(stepRosterHighlightIndex(0, 'ArrowDown', 5), 1);
  assert.equal(stepRosterHighlightIndex(4, 'ArrowDown', 5), 4);
  assert.equal(stepRosterHighlightIndex(2, 'ArrowUp', 5), 1);
  assert.equal(stepRosterHighlightIndex(0, 'ArrowUp', 5), 0);
  assert.equal(stepRosterHighlightIndex(2, 'Home', 5), 0);
  assert.equal(stepRosterHighlightIndex(1, 'End', 5), 4);
});

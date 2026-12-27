import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {
  generateImportTemplateWorkbook,
  parseExcelImportBuffer,
  applyParsedExcelImportToDb,
} from '../../serverExcelImport.ts';
import {
  extractDatePart,
  normalizeSheetSyncPayload,
  PURGED_TEST_VISIT_IDS,
  PURGED_TEST_STOCK_TXN_IDS,
  type NurseDatabase,
} from './nurseLogic.ts';
import { createInitialSeedDatabase } from './seedData.ts';

test('PURGED_TEST_VISIT_IDS and PURGED_TEST_STOCK_TXN_IDS block all test entries and incorrect 25 Nov photo-uploaded entries', () => {
  const seed = createInitialSeedDatabase();
  const payload = normalizeSheetSyncPayload(
    {
      visits: [
        {
          visit_id: 'VIS-2026-0160', // bulk test entry
          student_id: seed.students[0].student_id,
          student_name: seed.students[0].full_name,
          section: seed.students[0].section,
          visit_datetime: '2026-11-27T16:08',
          reason: 'test',
          observations: '',
          action_taken: 'test',
          medicine_status: 'none',
          medicine_name: '',
          dosage: '',
          dosage_unit: '',
          route: '',
          administration_time: '',
          notes: '',
          recorded_by: 'School Nurse',
          created_at: '2026-11-27T10:38:00Z',
        },
        {
          visit_id: 'VIS-2026-0130', // old incorrect 25 Nov photo entry
          student_id: seed.students[0].student_id,
          student_name: seed.students[0].full_name,
          section: seed.students[0].section,
          visit_datetime: '2026-11-25T09:30',
          reason: 'Stomach pain',
          observations: '',
          action_taken: 'Medicine given',
          medicine_status: 'given',
          medicine_name: 'Tab. Cyclopam',
          dosage: '1',
          dosage_unit: 'tablet',
          route: 'Oral',
          administration_time: '09:30',
          notes: '',
          recorded_by: 'Kanchan',
          created_at: '2026-11-25T04:00:00Z',
        },
      ],
      stockTransactions: [
        {
          txn_id: 'TXN-2026-0075', // orphaned 25 Nov stock txn
          target_type: 'medicine',
          target_id: 'MED-2026-0001',
          target_name: 'Tab. Cyclopam',
          change_qty: -1,
          balance_after: 10,
          reason: 'visit',
          reference_id: 'VIS-2026-0130',
          recorded_by: 'Kanchan',
          created_at: '2026-11-25T04:00:00Z',
        },
      ],
    },
    seed
  );

  assert.equal(PURGED_TEST_VISIT_IDS.has('VIS-2026-0160'), true);
  assert.equal(PURGED_TEST_VISIT_IDS.has('VIS-2026-0130'), true);
  assert.equal(PURGED_TEST_VISIT_IDS.has('VIS-2026-0196'), true);
  assert.equal(PURGED_TEST_STOCK_TXN_IDS.has('TXN-2026-0075'), true);
  assert.equal(payload.visits.length, 0);
  assert.equal((payload.stockTransactions || []).length, 0);
});

test('Students Excel template round-trips and supports create, update, and unchanged detection', async () => {
  const db: NurseDatabase = createInitialSeedDatabase();
  const existingStudent = db.students[0];

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Students');
  ws.addRow(['Full Name', 'Class / Section', 'Roll No', 'GR No', 'Status']);
  // Row 2: Unchanged existing student
  ws.addRow([
    existingStudent.full_name,
    existingStudent.section,
    existingStudent.roll_number,
    existingStudent.gr_number || '',
    'Active',
  ]);
  // Row 3: Update existing student #2 GR number
  const secondStudent = db.students[1];
  ws.addRow([
    secondStudent.full_name,
    secondStudent.section,
    secondStudent.roll_number,
    'GR-9988',
    'Active',
  ]);
  // Row 4: Brand new student
  ws.addRow(['Aarav Ramesh Kulkarni', 'Sparkle', '99', 'GR-9999', 'Active']);

  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const preview = await parseExcelImportBuffer(buf, 'students.xlsx', 'students', db, {
    defaultRecordedBy: 'Kanchan',
  });

  assert.equal(preview.errorCount, 0);
  assert.equal(preview.createCount, 1);
  assert.equal(preview.updateCount, 1);
  assert.equal(preview.duplicateOrUnchangedCount, 1);

  const applied = applyParsedExcelImportToDb(db, preview, '2026-11-30T12:00:00Z');
  assert.equal(applied.createdStudents.length, 1);
  assert.equal(applied.createdStudents[0].full_name, 'Aarav Ramesh Kulkarni');
  assert.equal(applied.createdStudents[0].roll_number, '99');
  assert.equal(applied.updatedStudents.length, 1);
  assert.equal(applied.updatedStudents[0].gr_number, 'GR-9988');
});

test('Visits Excel/CSV import allows uploading corrected 25 Nov visits with fresh non-purged IDs and detects duplicates', async () => {
  const db: NurseDatabase = createInitialSeedDatabase();
  const targetStudent = db.students[0];

  const csvContent = [
    'Date,Time,Student Name,Class / Section,Roll No,Reason,Observations,Care Provided,Medicine,Dosage,Unit,Route,Notes,Recorded By',
    `25/11/2026,10:15 AM,${targetStudent.full_name},${targetStudent.section},${targetStudent.roll_number},Headache and fatigue,Temp 98.4 F,Rest and tablet given,Tab. Crocin,1/2,tablet,Oral,Reviewed,Kanchan`,
    // Missing student row should be reported as error
    '25/11/2026,11:00 AM,Nonexistent Student XYZ,UnknownClass,99,Cough,,,None,,,,,Kanchan',
  ].join('\n');

  const csvBuf = Buffer.from(csvContent, 'utf8');
  const preview = await parseExcelImportBuffer(csvBuf, 'nov25_corrected.csv', 'visits', db, {
    defaultRecordedBy: 'Kanchan',
  });

  assert.equal(preview.createCount, 1);
  assert.equal(preview.errorCount, 1);
  assert.match(preview.errors[0].message, /not found/i);

  const applied = applyParsedExcelImportToDb(db, preview, '2026-11-30T12:00:00Z');
  assert.equal(applied.createdVisits.length, 1);
  const newVisit = applied.createdVisits[0];
  assert.equal(extractDatePart(newVisit.visit_datetime), '2026-11-25');
  assert.equal(newVisit.visit_datetime, '2026-11-25T10:15');
  assert.equal(newVisit.student_id, targetStudent.student_id);
  assert.equal(newVisit.medicine_status, 'given');
  assert.equal(PURGED_TEST_VISIT_IDS.has(newVisit.visit_id), false);
  // Fresh ID must be >= VIS-2026-0197 (higher than all purged IDs)
  const seq = Number(newVisit.visit_id.split('-')[2]);
  assert.ok(seq >= 197, `Expected visit_id sequence >= 197, got ${newVisit.visit_id}`);

  // Re-importing the exact same CSV against the updated DB marks the row as duplicate
  const secondPreview = await parseExcelImportBuffer(
    csvBuf,
    'nov25_corrected.csv',
    'visits',
    applied.nextDb,
    { defaultRecordedBy: 'Kanchan' }
  );
  assert.equal(secondPreview.createCount, 0);
  assert.equal(secondPreview.duplicateOrUnchangedCount, 1);
});

test('generateImportTemplateWorkbook produces valid downloadable .xlsx templates for students and visits', async () => {
  const stuTpl = await generateImportTemplateWorkbook('students');
  assert.equal(stuTpl.filename, 'SVA_Students_Import_Template.xlsx');
  assert.ok(stuTpl.buffer.byteLength > 1000);

  const visTpl = await generateImportTemplateWorkbook('visits');
  assert.equal(visTpl.filename, 'SVA_Visits_Import_Template.xlsx');
  assert.ok(visTpl.buffer.byteLength > 1000);
});

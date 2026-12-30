import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import ExcelJS from 'exceljs';
import type { MedicineInventoryRecord, NurseDatabase, StockTransactionRecord } from './nurseLogic.ts';
import {
  buildBursarMonthlyStockReport,
  estimateBursarExcelRowHeight,
  estimateWrappedLineCount,
  formatBalanceWithUnit,
  formatBursarQty,
  paginateBursarReportSheets,
} from './bursarStockReport.ts';
import {
  buildBursarStockReportWorkbook,
  getBursarStockReportExcelFilename,
} from './bursarStockReportExcel.ts';
import { buildPrintReportPdfDoc, getPrintReportPdfFilename } from './pdfExport.ts';

function extractPdfText(buffer: ArrayBuffer): string {
  const bytes = Buffer.from(buffer);
  const latin = bytes.toString('latin1');
  const chunks: string[] = [latin];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m: RegExpExecArray | null;
  while ((m = streamRe.exec(latin)) !== null) {
    try {
      const inflated = zlib.inflateSync(Buffer.from(m[1], 'latin1'));
      chunks.push(inflated.toString('latin1'));
    } catch {
      // ignore non-deflate streams
    }
  }
  return chunks.join('\n');
}

function makeMed(overrides: Partial<MedicineInventoryRecord> & Pick<MedicineInventoryRecord, 'medicine_id' | 'name' | 'current_stock'>): MedicineInventoryRecord {
  return {
    category: 'OTC',
    form_strength: '',
    unit: 'tablets',
    batch_number: '',
    expiry_date: '',
    min_stock_alert: 5,
    updated_at: '2026-11-30T10:00',
    ...overrides,
  };
}

function makeTxn(overrides: Partial<StockTransactionRecord> & Pick<StockTransactionRecord, 'txn_id' | 'target_id' | 'target_name' | 'change_qty' | 'created_at'>): StockTransactionRecord {
  return {
    target_type: 'medicine',
    reason: overrides.change_qty > 0 ? 'bill_restock' : 'visit',
    recorded_by: 'Nurse',
    ...overrides,
  };
}

test('buildBursarMonthlyStockReport reconciles opening, received, total, issued, and closing balances including fractional quantities and student medicines', () => {
  const db: NurseDatabase = {
    students: [{ student_id: 'stu-1', full_name: 'Sairaj Patel', roll_number: '10', section: '8th', active_status: 'Active', created_at: '2026-01-01', updated_at: '2026-01-01' }],
    visits: [],
    measurements: [],
    healthProfiles: [],
    medicines: [
      makeMed({ medicine_id: 'm1', name: 'Tab. Ibuprofen', current_stock: 99.5, unit: 'tablets' }),
      makeMed({ medicine_id: 'm2', name: 'Aloe Body lotion', current_stock: 2, unit: 'bottle' }),
      makeMed({ medicine_id: 'm3', name: 'T.Himalaya Liv 52', current_stock: 0, unit: 'tablets', notes: 'Student: Sairaj 8th' }),
    ],
    stockTransactions: [
      // Tab. Ibuprofen in Nov: received 150, issued 50.5 -> closing 99.5, opening 0, total 150
      makeTxn({ txn_id: 't1', target_id: 'm1', target_name: 'Tab. Ibuprofen', change_qty: 150, created_at: '2026-11-02T10:00' }),
      makeTxn({ txn_id: 't2', target_id: 'm1', target_name: 'Tab. Ibuprofen', change_qty: -50.5, created_at: '2026-11-12T10:00' }),
      // Future txn in Dec (+20) should be rolled back when viewing Nov
      makeTxn({ txn_id: 't3', target_id: 'm2', target_name: 'Aloe Body lotion', change_qty: 5, created_at: '2026-12-03T10:00' }),
      // Student medicine txns in Nov
      makeTxn({ txn_id: 't4', target_id: 'm3', target_name: 'T.Himalaya Liv 52', change_qty: 100, created_at: '2026-11-01T10:00' }),
      makeTxn({ txn_id: 't5', target_id: 'm3', target_name: 'T.Himalaya Liv 52', change_qty: -100, created_at: '2026-11-25T10:00' }),
    ],
  };

  // Bump m2 current_stock to reflect the Dec +5 restock
  db.medicines![1].current_stock = 7;

  const report = buildBursarMonthlyStockReport(db, '2026-11');
  assert.equal(report.monthName, 'November');
  assert.equal(report.previousMonthName, 'October');
  assert.equal(report.monthLabelUpper, 'NOVEMBER 2026');
  assert.equal(report.rows.length, 2);
  assert.equal(report.studentMedicines.length, 1);

  const aloe = report.rows[0];
  assert.equal(aloe.medicineName, 'Aloe Body lotion');
  assert.equal(aloe.openingBalance, 2);
  assert.equal(aloe.receivedInMonth, 0);
  assert.equal(aloe.totalStock, 2);
  assert.equal(aloe.issuedInMonth, 0);
  assert.equal(aloe.closingBalance, 2);
  assert.equal(aloe.balanceDisplay, '2 bottles');

  const ibu = report.rows[1];
  assert.equal(ibu.medicineName, 'Tab. Ibuprofen');
  assert.equal(ibu.openingBalance, 0);
  assert.equal(ibu.receivedInMonth, 150);
  assert.equal(ibu.totalStock, 150);
  assert.equal(ibu.issuedInMonth, 50.5);
  assert.equal(ibu.closingBalance, 99.5);
  assert.equal(ibu.balanceDisplay, '99.5 tablets');

  const sm = report.studentMedicines[0];
  assert.equal(sm.medicineName, 'T.Himalaya Liv 52');
  assert.equal(sm.studentName, 'Sairaj 8th');
  assert.equal(sm.receivedInMonth, 100);
  assert.equal(sm.issuedInMonth, 100);
  assert.equal(sm.balance, 0);

  assert.equal(formatBursarQty(0, true), '—');
  assert.equal(formatBalanceWithUnit(1, 'bottles'), '1 bottle');
  assert.equal(formatBalanceWithUnit(0, 'bottles'), '0');
});

test('buildBursarStockReportWorkbook exports exact gold/navy Excel workbook with formulas, Nurse/Bursar/Principal, and no word signature', async () => {
  const db: NurseDatabase = {
    students: [],
    visits: [],
    measurements: [],
    healthProfiles: [],
    medicines: [
      makeMed({ medicine_id: 'm1', name: 'Aloe Body lotion', current_stock: 2, unit: 'bottle' }),
      makeMed({ medicine_id: 'm2', name: 'T.Himalaya Liv 52', current_stock: 0, unit: 'tablets', notes: 'Student: Sairaj 8th' }),
    ],
    stockTransactions: [
      makeTxn({ txn_id: 't1', target_id: 'm2', target_name: 'T.Himalaya Liv 52', change_qty: 100, created_at: '2026-11-01T10:00' }),
      makeTxn({ txn_id: 't2', target_id: 'm2', target_name: 'T.Himalaya Liv 52', change_qty: -100, created_at: '2026-11-15T10:00' }),
    ],
  };

  const report = buildBursarMonthlyStockReport(db, '2026-11');
  assert.equal(getBursarStockReportExcelFilename(report), 'Monthly-Stock-Report-2026-11.xlsx');

  const wb = await buildBursarStockReportWorkbook(report);
  const buffer = await wb.xlsx.writeBuffer();
  assert.ok(buffer.byteLength > 2000);

  const reloaded = new ExcelJS.Workbook();
  await reloaded.xlsx.load(buffer);
  const ws = reloaded.worksheets[0];
  assert.equal(ws.getCell('A1').value, 'MONTHLY STOCK REPORT – NOVEMBER 2026');
  assert.equal((ws.getCell('A1').fill as ExcelJS.FillPattern).fgColor?.argb, 'FFFFC000');
  assert.equal((ws.getCell('A4').fill as ExcelJS.FillPattern).fgColor?.argb, 'FF002060');
  assert.equal(ws.getCell('C4').value, 'Balance Stock of October');
  assert.equal(ws.getCell('D4').value, 'Received in November');
  assert.equal((ws.getCell('E5').value as ExcelJS.CellFormulaValue).formula, 'C5+D5');
  assert.equal((ws.getCell('G5').value as ExcelJS.CellFormulaValue).formula, 'E5-F5');
  assert.equal(ws.getCell('A1').font?.name, 'Comic Sans MS');
  assert.equal(ws.getCell('A4').font?.name, 'Comic Sans MS');
  assert.equal(ws.getCell('B5').font?.name, 'Comic Sans MS');

  const allText: string[] = [];
  ws.eachRow((row) => {
    row.eachCell((cell) => {
      allText.push(String(cell.value ?? ''));
    });
  });
  const joined = allText.join(' | ');
  assert.ok(joined.includes('Nurse'));
  assert.ok(joined.includes('Bursar'));
  assert.ok(joined.includes('Principal'));
  assert.ok(joined.includes('T.Himalaya Liv 52'));
  assert.ok(joined.includes('Sairaj 8th'));
  assert.equal(/signature/i.test(joined), false);
});

test('buildPrintReportPdfDoc generates Bursar Monthly Stock Report PDF with exact title, columns, Nurse/Bursar/Principal, and no word signature', () => {
  const db: NurseDatabase = {
    students: [],
    visits: [],
    measurements: [],
    healthProfiles: [],
    medicines: [
      makeMed({ medicine_id: 'm1', name: 'Tab. Paracetamol', current_stock: 40, unit: 'tablets' }),
      makeMed({ medicine_id: 'm2', name: 'T.Urisotop', current_stock: 0, unit: 'tablets', notes: 'Student: Sairaj' }),
    ],
    stockTransactions: [
      makeTxn({ txn_id: 't1', target_id: 'm1', target_name: 'Tab. Paracetamol', change_qty: -35, created_at: '2026-11-10T10:00' }),
      makeTxn({ txn_id: 't2', target_id: 'm2', target_name: 'T.Urisotop', change_qty: 15, created_at: '2026-11-02T10:00' }),
      makeTxn({ txn_id: 't3', target_id: 'm2', target_name: 'T.Urisotop', change_qty: -15, created_at: '2026-11-20T10:00' }),
    ],
  };

  const report = buildBursarMonthlyStockReport(db, '2026-11');
  const config = { type: 'monthly-bursar-stock-report' as const, report };
  assert.equal(getPrintReportPdfFilename(config), 'Monthly-Stock-Report-2026-11.pdf');

  const { doc } = buildPrintReportPdfDoc(config, 'Sister Kavita Nair, RN', '2026-11-30');
  const text = extractPdfText(doc.output('arraybuffer'));
  assert.ok(text.includes('ComicNeue'));
  assert.ok(text.includes('MONTHLY STOCK REPORT - NOVEMBER 2026'));
  assert.ok(text.includes('Balance Stock of October'));
  assert.ok(text.includes('Received in November'));
  assert.ok(text.includes('Total Stock'));
  assert.ok(text.includes('Tab. Paracetamol'));
  assert.ok(text.includes('40 tablets'));
  assert.ok(text.includes('T.Urisotop'));
  assert.ok(text.includes('Sairaj'));
  assert.ok(text.includes('Nurse'));
  assert.ok(text.includes('Bursar'));
  assert.ok(text.includes('Principal'));
  assert.equal(/signature/i.test(text), false);
});

test('estimateWrappedLineCount and Bursar Excel export expand row heights for multi-line medicine and student names', async () => {
  assert.equal(estimateWrappedLineCount('Tab. PCM', 18), 1);
  assert.equal(
    estimateWrappedLineCount('Amoxicillin + Potassium Clavulanate Oral Suspension 228.5mg/5ml', 18),
    5
  );
  assert.ok(
    estimateBursarExcelRowHeight(
      'Amoxicillin + Potassium Clavulanate Oral Suspension 228.5mg/5ml',
      32
    ) > 30
  );

  const longMedName = 'Amoxicillin and Potassium Clavulanate Oral Suspension 228.5mg per 5ml Bottle';
  const longStudentName = 'Aaravendra Pratap Singhania (Class 9A)';
  const db: NurseDatabase = {
    students: [],
    visits: [],
    measurements: [],
    healthProfiles: [],
    medicines: [
      makeMed({ medicine_id: 'm1', name: 'Tab. PCM', current_stock: 10, unit: 'tablets' }),
      makeMed({ medicine_id: 'm2', name: longMedName, current_stock: 5, unit: 'bottle' }),
      makeMed({
        medicine_id: 'm3',
        name: longMedName,
        current_stock: 2,
        unit: 'bottle',
        notes: `Student: ${longStudentName}`,
      }),
    ],
    stockTransactions: [],
  };

  const report = buildBursarMonthlyStockReport(db, '2026-09');
  const wb = await buildBursarStockReportWorkbook(report);
  const buffer = await wb.xlsx.writeBuffer();
  const reloaded = new ExcelJS.Workbook();
  await reloaded.xlsx.load(buffer);
  const ws = reloaded.worksheets[0];

  // Header must fit "Balance Stock of August" / "Received in September" cleanly
  assert.ok((ws.getRow(4).height ?? 0) >= 30);
  // First row (sorted alphabetically) is the long medicine name
  assert.ok((ws.getRow(5).height ?? 0) >= 34);
  // Short row remains crisp at base height
  assert.equal(ws.getRow(6).height, 20);
  // Student medicine row enables wrapping and expands height for long names
  const studentRow = ws.getRow(10);
  assert.equal(studentRow.getCell(1).alignment?.wrapText, true);
  assert.equal(studentRow.getCell(3).alignment?.wrapText, true);
  assert.ok((studentRow.height ?? 0) >= 34);
});

test('paginateBursarReportSheets prevents clipping with long wrapped medicine names and large student medicine lists', () => {
  const longMeds: MedicineInventoryRecord[] = Array.from({ length: 22 }, (_, i) =>
    makeMed({
      medicine_id: `m-${i}`,
      name: `Compound Medicine Formulation #${String(i + 1).padStart(2, '0')} Extra Long Description 500mg`,
      current_stock: 10 + i,
      unit: 'tablets',
    })
  );
  const personalMeds: MedicineInventoryRecord[] = Array.from({ length: 30 }, (_, i) =>
    makeMed({
      medicine_id: `p-${i}`,
      name: `Personal Prescription Syrup ${i + 1} (Special Pediatric Formula)`,
      current_stock: 1,
      unit: 'bottle',
      notes: `Student: Student Name ${i + 1} Grade 8`,
    })
  );

  const db: NurseDatabase = {
    students: [],
    visits: [],
    measurements: [],
    healthProfiles: [],
    medicines: [...longMeds, ...personalMeds],
    stockTransactions: [],
  };

  const report = buildBursarMonthlyStockReport(db, '2026-11');
  const sheets = paginateBursarReportSheets(report);

  // Every main medicine row and student medicine row must appear exactly once
  const renderedMain = sheets.flatMap((s) => s.rows);
  const renderedStudents = sheets.flatMap((s) => s.studentMedicines);
  assert.equal(renderedMain.length, longMeds.length);
  assert.equal(renderedStudents.length, personalMeds.length);

  // Nurse/Bursar/Principal sign-off block appears exactly once
  assert.equal(sheets.filter((s) => s.showSignOff).length, 1);

  // Wrapped rows must trigger multiple sheets rather than stuffing 22 wrapped rows onto 1 sheet
  assert.ok(sheets.length >= 3);

  // Empty state stays on 1 clean sheet with sign-off
  const emptyReport = buildBursarMonthlyStockReport(
    { students: [], visits: [], measurements: [], healthProfiles: [], medicines: [], stockTransactions: [] },
    '2026-11'
  );
  const emptySheets = paginateBursarReportSheets(emptyReport);
  assert.equal(emptySheets.length, 1);
  assert.equal(emptySheets[0].showEmptyState, true);
  assert.equal(emptySheets[0].showSignOff, true);
});


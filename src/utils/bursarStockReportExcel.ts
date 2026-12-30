import ExcelJS from 'exceljs';
import { SCHOOL_NAME } from './seedData.ts';
import {
  estimateBursarExcelRowHeight,
  type BursarMonthlyStockReportData,
} from './bursarStockReport.ts';

// Exact colors extracted from report_for_bursar_542b2026.pdf
const FILL_GOLD = 'FFFFC000'; // #FFC000
const FILL_NAVY = 'FF002060'; // #002060
const FILL_WHITE = 'FFFFFFFF';
const FILL_ALT = 'FFF6F8FA'; // #F6F8FA
const TEXT_NAVY = 'FF16365D'; // #16365D
const TEXT_DARK = 'FF18181B';
const BORDER_COLOR = 'FFAAB6C3'; // #AAB6C3

const THIN_BORDER: Partial<ExcelJS.Border> = {
  style: 'thin',
  color: { argb: BORDER_COLOR },
};

const ALL_GRID_BORDERS: Partial<ExcelJS.Borders> = {
  top: THIN_BORDER,
  bottom: THIN_BORDER,
  left: THIN_BORDER,
  right: THIN_BORDER,
};

export function getBursarStockReportExcelFilename(report: BursarMonthlyStockReportData): string {
  return `Monthly-Stock-Report-${report.month}.xlsx`;
}

export async function buildBursarStockReportWorkbook(
  report: BursarMonthlyStockReportData
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  wb.creator = SCHOOL_NAME;
  wb.created = new Date();
  wb.title = `Monthly Stock Report - ${report.monthLabel}`;

  const ws = wb.addWorksheet(`Stock Report ${report.monthName}`, {
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: {
        left: 0.35,
        right: 0.35,
        top: 0.35,
        bottom: 0.35,
        header: 0.15,
        footer: 0.15,
      },
    },
    views: [{ showGridLines: true }],
  });

  ws.columns = [
    { key: 'sno', width: 8 },
    { key: 'name', width: 32 },
    { key: 'opening', width: 20 },
    { key: 'received', width: 20 },
    { key: 'total', width: 14 },
    { key: 'issued', width: 14 },
    { key: 'balance', width: 18 },
  ];

  // Row 1: Gold Banner Title
  ws.mergeCells('A1:G1');
  const titleCell = ws.getCell('A1');
  titleCell.value = `MONTHLY STOCK REPORT – ${report.monthLabelUpper}`;
  titleCell.font = { name: 'Comic Sans MS', size: 14, bold: true, color: { argb: TEXT_NAVY } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL_GOLD } };
  ws.getRow(1).height = 28;

  // Row 2: Gold Banner Subtitle
  ws.mergeCells('A2:G2');
  const subCell = ws.getCell('A2');
  subCell.value = `${SCHOOL_NAME} | School Infirmary & Student Health`;
  subCell.font = { name: 'Comic Sans MS', size: 9, bold: false, color: { argb: TEXT_NAVY } };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL_GOLD } };
  ws.getRow(2).height = 18;

  // Row 3: Blank spacer row
  ws.getRow(3).height = 10;

  // Row 4: Navy Table Header
  const headerRowIdx = 4;
  const headerRow = ws.getRow(headerRowIdx);
  const headers = [
    'S. No.',
    'Medicine Name',
    `Balance Stock of ${report.previousMonthName}`,
    `Received in ${report.monthName}`,
    'Total Stock',
    'Issued',
    'Balance',
  ];
  const mainColWidths = [8, 32, 20, 20, 14, 14, 18];
  headers.forEach((label, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = label;
    cell.font = { name: 'Comic Sans MS', size: 9.5, bold: true, color: { argb: FILL_WHITE } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL_NAVY } };
    cell.alignment = {
      horizontal: idx === 1 ? 'left' : 'center',
      vertical: 'middle',
      wrapText: true,
    };
    cell.border = ALL_GRID_BORDERS;
  });
  headerRow.height = Math.max(
    30,
    ...headers.map((label, idx) =>
      estimateBursarExcelRowHeight(label, mainColWidths[idx], {
        minHeight: 30,
        lineHeight: 14,
        padding: 8,
      })
    )
  );

  // Data Rows
  let curRow = headerRowIdx + 1;
  if (report.rows.length === 0) {
    ws.mergeCells(`A${curRow}:G${curRow}`);
    const emptyCell = ws.getCell(`A${curRow}`);
    emptyCell.value = 'No medicine stock records available for this month.';
    emptyCell.font = { name: 'Comic Sans MS', size: 9.5, italic: true, color: { argb: 'FF71717A' } };
    emptyCell.alignment = { horizontal: 'center', vertical: 'middle' };
    emptyCell.border = ALL_GRID_BORDERS;
    ws.getRow(curRow).height = 22;
    curRow += 1;
  } else {
    report.rows.forEach((item, idx) => {
      const r = ws.getRow(curRow);
      const rowFill = idx % 2 === 1 ? FILL_ALT : FILL_WHITE;

      const c1 = r.getCell(1);
      c1.value = item.serialNo;
      c1.alignment = { horizontal: 'center', vertical: 'middle' };

      const c2 = r.getCell(2);
      c2.value = item.medicineName;
      c2.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

      const c3 = r.getCell(3);
      c3.value = item.openingBalance;
      c3.alignment = { horizontal: 'center', vertical: 'middle' };
      c3.numFmt = item.openingBalance % 1 === 0 ? '0' : '0.###';

      const c4 = r.getCell(4);
      c4.value = item.receivedInMonth;
      c4.alignment = { horizontal: 'center', vertical: 'middle' };
      c4.numFmt = item.receivedInMonth % 1 === 0 ? '0' : '0.###';

      const c5 = r.getCell(5);
      c5.value = { formula: `C${curRow}+D${curRow}`, result: item.totalStock };
      c5.alignment = { horizontal: 'center', vertical: 'middle' };
      c5.numFmt = item.totalStock % 1 === 0 ? '0' : '0.###';

      const c6 = r.getCell(6);
      if (item.issuedInMonth === 0) {
        c6.value = 0;
        c6.numFmt = '"—"';
      } else {
        c6.value = item.issuedInMonth;
        c6.numFmt = item.issuedInMonth % 1 === 0 ? '0' : '0.###';
      }
      c6.alignment = { horizontal: 'center', vertical: 'middle' };

      const c7 = r.getCell(7);
      const unitSuffix = item.unitLabel ? ` "${item.unitLabel}"` : '';
      if (item.closingBalance <= 0) {
        c7.value = { formula: `E${curRow}-F${curRow}`, result: 0 };
        c7.numFmt = '0';
      } else {
        c7.value = { formula: `E${curRow}-F${curRow}`, result: item.closingBalance };
        c7.numFmt =
          item.closingBalance % 1 === 0 ? `0${unitSuffix}` : `0.###${unitSuffix}`;
      }
      c7.alignment = { horizontal: 'right', vertical: 'middle' };

      for (let col = 1; col <= 7; col++) {
        const cell = r.getCell(col);
        cell.font = { name: 'Comic Sans MS', size: 9, color: { argb: TEXT_DARK } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowFill } };
        cell.border = ALL_GRID_BORDERS;
      }
      r.height = Math.max(
        estimateBursarExcelRowHeight(item.medicineName, 32, {
          minHeight: 20,
          lineHeight: 14,
          padding: 6,
        }),
        estimateBursarExcelRowHeight(item.balanceDisplay, 18, {
          minHeight: 20,
          lineHeight: 14,
          padding: 6,
        })
      );
      curRow += 1;
    });
  }

  // Blank space before sign-off row
  ws.getRow(curRow).height = 24;
  curRow += 1;

  // Nurse / Bursar / Principal sign-off row (top border line above each label)
  const signRow = ws.getRow(curRow);
  const topLine: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: TEXT_NAVY } };
  ws.mergeCells(`A${curRow}:B${curRow}`);
  const nurseCell = ws.getCell(`A${curRow}`);
  nurseCell.value = 'Nurse';
  nurseCell.font = { name: 'Comic Sans MS', size: 9.5, bold: true, color: { argb: TEXT_NAVY } };
  nurseCell.alignment = { horizontal: 'left', vertical: 'top' };
  ws.getCell(`A${curRow}`).border = { top: topLine };
  ws.getCell(`B${curRow}`).border = { top: topLine };

  ws.mergeCells(`D${curRow}:E${curRow}`);
  const bursarCell = ws.getCell(`D${curRow}`);
  bursarCell.value = 'Bursar';
  bursarCell.font = { name: 'Comic Sans MS', size: 9.5, bold: true, color: { argb: TEXT_NAVY } };
  bursarCell.alignment = { horizontal: 'left', vertical: 'top' };
  ws.getCell(`D${curRow}`).border = { top: topLine };
  ws.getCell(`E${curRow}`).border = { top: topLine };

  ws.getCell(`G${curRow}`).value = 'Principal';
  ws.getCell(`G${curRow}`).font = { name: 'Comic Sans MS', size: 9.5, bold: true, color: { argb: TEXT_NAVY } };
  ws.getCell(`G${curRow}`).alignment = { horizontal: 'left', vertical: 'top' };
  ws.getCell(`G${curRow}`).border = { top: topLine };
  signRow.height = 18;
  curRow += 1;

  // Optional Student-Specific / Personal Medicines Sub-Table (exact match to bottom table in PDF)
  if (report.studentMedicines.length > 0) {
    ws.getRow(curRow).height = 14;
    curRow += 1;

    const subHeaderRow = ws.getRow(curRow);
    ws.mergeCells(`A${curRow}:B${curRow}`);
    const subColSpecs = [
      { col: 1, label: 'Medicine Name', align: 'left' as const },
      { col: 3, label: 'Student Name', align: 'left' as const },
      { col: 4, label: `Received in ${report.monthName}`, align: 'center' as const },
      { col: 5, label: 'Issued', align: 'center' as const },
      { col: 6, label: 'Balance', align: 'center' as const },
    ];
    subColSpecs.forEach(({ col, label, align }) => {
      const cell = subHeaderRow.getCell(col);
      cell.value = label;
      cell.font = { name: 'Comic Sans MS', size: 9, bold: true, color: { argb: FILL_WHITE } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL_NAVY } };
      cell.alignment = { horizontal: align, vertical: 'middle', wrapText: true };
      cell.border = ALL_GRID_BORDERS;
    });
    subHeaderRow.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL_NAVY } };
    subHeaderRow.getCell(2).border = ALL_GRID_BORDERS;
    subHeaderRow.height = Math.max(
      26,
      estimateBursarExcelRowHeight(`Received in ${report.monthName}`, 20, {
        minHeight: 26,
        lineHeight: 14,
        padding: 8,
      })
    );
    curRow += 1;

    report.studentMedicines.forEach((sm, idx) => {
      const sr = ws.getRow(curRow);
      const fill = idx % 2 === 1 ? FILL_ALT : FILL_WHITE;
      ws.mergeCells(`A${curRow}:B${curRow}`);
      const specs = [
        { col: 1, value: sm.medicineName, align: 'left' as const, wrap: true },
        { col: 3, value: sm.studentName, align: 'left' as const, wrap: true },
        { col: 4, value: sm.receivedInMonth, align: 'center' as const, wrap: false },
        { col: 5, value: sm.issuedInMonth, align: 'center' as const, wrap: false },
        { col: 6, value: sm.balance, align: 'center' as const, wrap: false },
      ];
      specs.forEach(({ col, value, align, wrap }) => {
        const cell = sr.getCell(col);
        cell.value = value;
        cell.font = { name: 'Comic Sans MS', size: 9, color: { argb: TEXT_DARK } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
        cell.alignment = { horizontal: align, vertical: 'middle', wrapText: wrap };
        cell.border = ALL_GRID_BORDERS;
      });
      sr.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
      sr.getCell(2).border = ALL_GRID_BORDERS;
      sr.height = Math.max(
        estimateBursarExcelRowHeight(sm.medicineName, 40, {
          minHeight: 20,
          lineHeight: 14,
          padding: 6,
        }),
        estimateBursarExcelRowHeight(sm.studentName, 20, {
          minHeight: 20,
          lineHeight: 14,
          padding: 6,
        })
      );
      curRow += 1;
    });
  }

  return wb;
}

export async function downloadBursarStockReportExcel(
  report: BursarMonthlyStockReportData
): Promise<string> {
  const wb = await buildBursarStockReportWorkbook(report);
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const filename = getBursarStockReportExcelFilename(report);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

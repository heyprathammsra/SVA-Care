import ExcelJS from 'exceljs';
import {
  computeStoreMonthlySummaryReport,
  filterStoreBillsByMonth,
  filterStoreTransactionsByMonth,
  filterStoreTransactionsByType,
  formatStoreYearMonthLabel,
  getStoreTxnLabel,
  isStoreItemLowStock,
  isValidStoreYearMonth,
  type StoreBillRecord,
  type StoreDatabase,
  type StoreItemRecord,
  type StoreStaffRecord,
  type StoreTransactionRecord,
} from './src/utils/storeLogic.ts';
import { SCHOOL_NAME } from './src/utils/seedData.ts';

export type StoreExcelTab =
  | 'Inventory'
  | 'Staff'
  | 'Stock Ledger'
  | 'Monthly Issuance'
  | 'Monthly Receiving'
  | 'Bills'
  | 'Monthly Summary'
  | 'All';

export const ALLOWED_STORE_EXCEL_TABS = new Set<StoreExcelTab>([
  'Inventory',
  'Staff',
  'Stock Ledger',
  'Monthly Issuance',
  'Monthly Receiving',
  'Bills',
  'Monthly Summary',
  'All',
]);

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) in text cells.
 */
function sanitizeExcelText(value: unknown): string {
  const s = String(value ?? '').trim();
  if (!s) return '';
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

function formatSourceParty(t: StoreTransactionRecord): string {
  if (t.staff_name) return sanitizeExcelText(t.staff_name);
  if (t.vendor_name) return sanitizeExcelText(t.vendor_name);
  if (t.slip_id && t.slip_id.startsWith('STR-OPN')) return 'Opening Stock';
  if (t.type === 'adjustment') return 'Stock Adjustment';
  return '';
}

function formatNoteWithReversal(t: StoreTransactionRecord): string {
  const note = String(t.reference_note || '').trim();
  if (t.is_reversal) return sanitizeExcelText(note ? `[Reversal] ${note}` : '[Reversal]');
  if (t.reversed_by_txn_id) return sanitizeExcelText(note ? `[Reversed] ${note}` : '[Reversed]');
  return sanitizeExcelText(note);
}

const DATA_ROW_BORDER: Partial<ExcelJS.Borders> = {
  bottom: { style: 'thin', color: { argb: 'FFE4E4E7' } },
};

const TOTAL_ROW_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF18181B' } },
  bottom: { style: 'medium', color: { argb: 'FF18181B' } },
};

const HEADER_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFD4D4D8' } },
  bottom: { style: 'medium', color: { argb: 'FF18181B' } },
};

const TITLE_RULE_BORDER: Partial<ExcelJS.Borders> = {
  bottom: { style: 'medium', color: { argb: 'FF18181B' } },
};

interface StoreColDef {
  header: string;
  key: string;
  width: number;
  alignment?: Partial<ExcelJS.Alignment>;
}

function setupStoreSheet(
  workbook: ExcelJS.Workbook,
  sheetName: string,
  title: string,
  recordCount: number,
  columns: StoreColDef[]
): ExcelJS.Worksheet {
  const ws = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: 4, showGridLines: false }],
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
      margins: {
        left: 0.4,
        right: 0.4,
        top: 0.5,
        bottom: 0.5,
        header: 0.25,
        footer: 0.25,
      },
    },
  });

  const colCount = columns.length;
  const generatedStr = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = `${SCHOOL_NAME}  ·  ${title}`;
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF111111' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
  titleCell.alignment = { vertical: 'bottom', horizontal: 'left' };
  ws.getRow(1).height = 28;

  ws.mergeCells(2, 1, 2, colCount);
  const metaCell = ws.getCell(2, 1);
  metaCell.value = `School Store Register    ·    ${recordCount} ${recordCount === 1 ? 'record' : 'records'}    ·    Generated ${generatedStr}`;
  metaCell.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF6B7280' } };
  metaCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
  metaCell.alignment = { vertical: 'top', horizontal: 'left' };
  for (let c = 1; c <= colCount; c++) {
    ws.getCell(2, c).border = TITLE_RULE_BORDER;
  }
  ws.getRow(2).height = 20;

  ws.getRow(3).height = 10;

  ws.columns = columns.map((c) => ({
    key: c.key,
    width: c.width,
  }));

  const headerRow = ws.getRow(4);
  headerRow.height = 28;
  columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    const hAlign = col.alignment?.horizontal || 'left';
    cell.value = col.header;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF111111' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F4F5' } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: hAlign,
      indent: hAlign === 'left' ? 1 : 0,
      wrapText: true,
    };
    cell.border = HEADER_BORDER;
  });

  ws.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: 4, column: colCount },
  };
  ws.pageSetup.printTitlesRow = '1:4';

  return ws;
}

function excelCellDisplayText(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object' && 'text' in val && typeof val.text === 'string') {
    return val.text;
  }
  return String(val);
}

function autoFitStoreColumns(ws: ExcelJS.Worksheet): void {
  const headerRow = ws.getRow(4);
  const colCount = ws.columnCount || headerRow.cellCount;

  for (let c = 1; c <= colCount; c++) {
    const col = ws.getColumn(c);
    const baseWidth = typeof col.width === 'number' && col.width > 0 ? col.width : 14;
    const headerVal = excelCellDisplayText(headerRow.getCell(c).value).trim();
    let maxLineLen = headerVal.length;

    for (let r = 5; r <= ws.rowCount; r++) {
      const val = ws.getRow(r).getCell(c).value;
      if (val === null || val === undefined) continue;
      const str = excelCellDisplayText(val).trim();
      if (!str || str === '-') continue;
      for (const part of str.split(/\r?\n/)) {
        const len = part.trim().length;
        if (len > maxLineLen) maxLineLen = len;
      }
    }

    const minCap = Math.max(8, Math.min(baseWidth, 16));
    const maxCap = Math.max(baseWidth + 6, 40);
    const fitted = Math.max(minCap, Math.min(maxCap, maxLineLen + 5));
    col.width = Math.round(fitted * 10) / 10;
  }
}

function styleStoreDataRow(
  row: ExcelJS.Row,
  index: number,
  columns: StoreColDef[],
  highlightColIdx?: number,
  highlightText?: string
): void {
  const isEven = index % 2 === 1;
  let maxWrappedLines = 1;

  columns.forEach((col, idx) => {
    const cell = row.getCell(idx + 1);
    const rawStr = excelCellDisplayText(cell.value);
    const colWidth = Math.max(10, (col.width ?? 18) - 2);
    if (rawStr.length > 0) {
      const lines = rawStr.split(/\r?\n/).reduce((acc, part) => {
        return acc + Math.max(1, Math.ceil(part.length / colWidth));
      }, 0);
      if (lines > maxWrappedLines) maxWrappedLines = lines;
    }

    const hAlign = col.alignment?.horizontal || 'left';
    cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF18181B' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isEven ? 'FFFAFAFB' : 'FFFFFFFF' },
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal: hAlign,
      indent: hAlign === 'left' ? 1 : 0,
      wrapText: true,
    };
    cell.border = DATA_ROW_BORDER;
  });

  if (highlightColIdx !== undefined) {
    const val = String(highlightText || row.getCell(highlightColIdx + 1).value || '').trim().toLowerCase();
    const cell = row.getCell(highlightColIdx + 1);
    if (val === 'low stock' || val === 'out of stock') {
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF991B1B' } };
    } else if (val === 'in stock' || val === 'active' || val === 'received') {
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF14593C' } };
    }
  }

  row.height = Math.max(22, Math.min(84, maxWrappedLines * 14 + 8));
}

function appendStoreSignBlock(ws: ExcelJS.Worksheet, lastDataRow: number): void {
  const headerRow = ws.getRow(4);
  const colCount = Math.max(3, ws.columnCount || headerRow.cellCount);

  ws.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: Math.max(4, lastDataRow), column: colCount },
  };

  const spacerRow = ws.addRow([]);
  spacerRow.height = 18;

  const b1Start = 1;
  const b1End = Math.max(1, Math.floor(colCount / 3));
  const b2Start = b1End + 1;
  const b2End = Math.max(b2Start, Math.floor((colCount * 2) / 3));
  const b3Start = Math.min(colCount, b2End + 1);
  const b3End = colCount;

  const blocks = [
    { label: 'Storekeeper', start: b1Start, end: b1End },
    { label: 'Bursar', start: b2Start, end: b2End },
    { label: 'Principal', start: b3Start, end: b3End },
  ];

  const lineRow = ws.addRow([]);
  lineRow.height = 38;
  const lineRowNum = lineRow.number;

  const labelRow = ws.addRow([]);
  labelRow.height = 22;
  const labelRowNum = labelRow.number;

  for (const blk of blocks) {
    if (blk.end > blk.start) {
      ws.mergeCells(lineRowNum, blk.start, lineRowNum, blk.end);
      ws.mergeCells(labelRowNum, blk.start, labelRowNum, blk.end);
    }
    const lineCell = ws.getCell(lineRowNum, blk.start);
    lineCell.value = '______________________';
    lineCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF71717A' } };
    lineCell.alignment = { vertical: 'bottom', horizontal: 'center', wrapText: false };

    const titleCell = ws.getCell(labelRowNum, blk.start);
    titleCell.value = blk.label;
    titleCell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF18181B' } };
    titleCell.alignment = { vertical: 'top', horizontal: 'center' };
  }
}

function addStoreInventoryWorksheet(workbook: ExcelJS.Workbook, items: StoreItemRecord[]): void {
  const sorted = [...items].sort((a, b) => {
    if (a.active_status !== b.active_status) {
      return a.active_status === 'Active' ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });

  const columns: StoreColDef[] = [
    { header: 'Sr No', key: 'sr', width: 8, alignment: { horizontal: 'center' } },
    { header: 'Item Name', key: 'name', width: 28 },
    { header: 'SKU', key: 'sku', width: 13 },
    { header: 'Category', key: 'category', width: 20 },
    { header: 'Current Stock', key: 'current_stock', width: 14, alignment: { horizontal: 'right' } },
    { header: 'Unit', key: 'unit', width: 10, alignment: { horizontal: 'center' } },
    { header: 'Min Alert', key: 'min_stock_alert', width: 11, alignment: { horizontal: 'right' } },
    { header: 'Status', key: 'status', width: 14, alignment: { horizontal: 'center' } },
    { header: 'Rack / Location', key: 'location', width: 18 },
    { header: 'Notes', key: 'notes', width: 26 },
  ];

  const ws = setupStoreSheet(workbook, 'Inventory', 'Store Inventory Register', sorted.length, columns);
  sorted.forEach((item, idx) => {
    const status =
      item.active_status === 'Archived'
        ? 'Archived'
        : item.current_stock <= 0
          ? 'Out of Stock'
          : isStoreItemLowStock(item)
            ? 'Low Stock'
            : 'In Stock';

    const row = ws.addRow({
      sr: idx + 1,
      name: sanitizeExcelText(item.name),
      sku: sanitizeExcelText(item.sku || ''),
      category: sanitizeExcelText(item.category),
      current_stock: Number(item.current_stock) || 0,
      unit: sanitizeExcelText(item.unit),
      min_stock_alert: Number(item.min_stock_alert) || 0,
      status,
      location: sanitizeExcelText(item.location || ''),
      notes: sanitizeExcelText(item.notes || ''),
    });
    styleStoreDataRow(row, idx, columns, 7, status);
  });
}

function addStoreStaffWorksheet(workbook: ExcelJS.Workbook, staff: StoreStaffRecord[]): void {
  const sorted = [...staff].sort((a, b) => a.full_name.localeCompare(b.full_name));

  const columns: StoreColDef[] = [
    { header: 'Sr No', key: 'sr', width: 8, alignment: { horizontal: 'center' } },
    { header: 'Full Name', key: 'full_name', width: 26 },
    { header: 'Emp Code', key: 'staff_code', width: 14 },
    { header: 'Department / Wing', key: 'department', width: 22 },
    { header: 'Designation', key: 'designation', width: 20 },
    { header: 'Status', key: 'active_status', width: 12, alignment: { horizontal: 'center' } },
    { header: 'Notes', key: 'notes', width: 26 },
  ];

  const ws = setupStoreSheet(workbook, 'Staff', 'Teachers & Staff Directory', sorted.length, columns);
  sorted.forEach((st, idx) => {
    const row = ws.addRow({
      sr: idx + 1,
      full_name: sanitizeExcelText(st.full_name),
      staff_code: sanitizeExcelText(st.staff_code || ''),
      department: sanitizeExcelText(st.department || ''),
      designation: sanitizeExcelText(st.designation || ''),
      active_status: st.active_status,
      notes: sanitizeExcelText(st.notes || ''),
    });
    styleStoreDataRow(row, idx, columns, 5, st.active_status);
  });
}

function addStoreLedgerWorksheet(
  workbook: ExcelJS.Workbook,
  transactions: StoreTransactionRecord[]
): void {
  const sorted = [...transactions].sort((a, b) =>
    (b.txn_datetime || b.created_at || '').localeCompare(a.txn_datetime || a.created_at || '')
  );

  const columns: StoreColDef[] = [
    { header: 'Sr No', key: 'sr', width: 8, alignment: { horizontal: 'center' } },
    { header: 'Date & Time', key: 'txn_datetime', width: 18 },
    { header: 'Slip No.', key: 'slip_id', width: 16, alignment: { horizontal: 'center' } },
    { header: 'Type', key: 'type', width: 14, alignment: { horizontal: 'center' } },
    { header: 'Item Name', key: 'item_name', width: 26 },
    { header: 'Qty Change', key: 'change_qty', width: 12, alignment: { horizontal: 'right' } },
    { header: 'Unit', key: 'unit', width: 9, alignment: { horizontal: 'center' } },
    { header: 'Balance After', key: 'balance_after', width: 13, alignment: { horizontal: 'right' } },
    { header: 'Staff / Vendor', key: 'party', width: 24 },
    { header: 'Department', key: 'department', width: 18 },
    { header: 'Challan No.', key: 'bill_number', width: 16 },
    { header: 'Remarks', key: 'note', width: 26 },
    { header: 'Recorded By', key: 'recorded_by', width: 14 },
  ];

  const ws = setupStoreSheet(workbook, 'Stock Ledger', 'Stock Movement Ledger', sorted.length, columns);
  sorted.forEach((t, idx) => {
    const typeLabel = t.is_reversal
      ? 'Reversal'
      : t.slip_id?.startsWith('STR-OPN')
        ? 'Opening'
        : getStoreTxnLabel(t.type);
    const row = ws.addRow({
      sr: idx + 1,
      txn_datetime: sanitizeExcelText((t.txn_datetime || t.created_at || '').replace('T', ' ')),
      slip_id: sanitizeExcelText(t.slip_id),
      type: sanitizeExcelText(typeLabel),
      item_name: sanitizeExcelText(t.item_name),
      change_qty: Number(t.change_qty) || 0,
      unit: sanitizeExcelText(t.item_unit),
      balance_after: Number(t.balance_after) || 0,
      party: formatSourceParty(t),
      department: sanitizeExcelText(t.department || ''),
      bill_number: sanitizeExcelText(t.bill_number || ''),
      note: formatNoteWithReversal(t),
      recorded_by: sanitizeExcelText(t.recorded_by || 'Storekeeper'),
    });
    styleStoreDataRow(row, idx, columns, 3, getStoreTxnLabel(t.type));
  });
}

function addStoreIssuanceWorksheet(
  workbook: ExcelJS.Workbook,
  transactions: StoreTransactionRecord[]
): void {
  const sorted = filterStoreTransactionsByType(transactions, 'issue_staff').sort((a, b) =>
    (b.txn_datetime || b.created_at || '').localeCompare(a.txn_datetime || a.created_at || '')
  );

  const columns: StoreColDef[] = [
    { header: 'Sr No', key: 'sr', width: 8, alignment: { horizontal: 'center' } },
    { header: 'Date & Time', key: 'txn_datetime', width: 18 },
    { header: 'Slip No.', key: 'slip_id', width: 16, alignment: { horizontal: 'center' } },
    { header: 'Item Name', key: 'item_name', width: 26 },
    { header: 'Qty Issued', key: 'qty_issued', width: 12, alignment: { horizontal: 'right' } },
    { header: 'Unit', key: 'unit', width: 9, alignment: { horizontal: 'center' } },
    { header: 'Balance After', key: 'balance_after', width: 13, alignment: { horizontal: 'right' } },
    { header: 'Issued To (Staff)', key: 'staff_name', width: 24 },
    { header: 'Department', key: 'department', width: 18 },
    { header: 'Purpose / Note', key: 'note', width: 28 },
    { header: 'Recorded By', key: 'recorded_by', width: 14 },
  ];

  const ws = setupStoreSheet(
    workbook,
    'Monthly Issuance',
    'Monthly Issuance Register',
    sorted.length,
    columns
  );
  sorted.forEach((t, idx) => {
    const row = ws.addRow({
      sr: idx + 1,
      txn_datetime: sanitizeExcelText((t.txn_datetime || t.created_at || '').replace('T', ' ')),
      slip_id: sanitizeExcelText(t.slip_id),
      item_name: sanitizeExcelText(t.item_name),
      qty_issued: t.is_reversal ? -Math.abs(Number(t.change_qty) || 0) : Math.abs(Number(t.change_qty) || 0),
      unit: sanitizeExcelText(t.item_unit),
      balance_after: Number(t.balance_after) || 0,
      staff_name: sanitizeExcelText(t.staff_name || ''),
      department: sanitizeExcelText(t.department || ''),
      note: formatNoteWithReversal(t),
      recorded_by: sanitizeExcelText(t.recorded_by || 'Storekeeper'),
    });
    styleStoreDataRow(row, idx, columns);
  });
}

function addStoreReceivingWorksheet(
  workbook: ExcelJS.Workbook,
  transactions: StoreTransactionRecord[]
): void {
  const sorted = filterStoreTransactionsByType(transactions, 'receive_goods').sort((a, b) =>
    (b.txn_datetime || b.created_at || '').localeCompare(a.txn_datetime || a.created_at || '')
  );

  const columns: StoreColDef[] = [
    { header: 'Sr No', key: 'sr', width: 8, alignment: { horizontal: 'center' } },
    { header: 'Date & Time', key: 'txn_datetime', width: 18 },
    { header: 'Slip No.', key: 'slip_id', width: 16, alignment: { horizontal: 'center' } },
    { header: 'Item Name', key: 'item_name', width: 26 },
    { header: 'Qty Received', key: 'qty_received', width: 13, alignment: { horizontal: 'right' } },
    { header: 'Unit', key: 'unit', width: 9, alignment: { horizontal: 'center' } },
    { header: 'Balance After', key: 'balance_after', width: 13, alignment: { horizontal: 'right' } },
    { header: 'Vendor / Source', key: 'vendor_name', width: 24 },
    { header: 'Challan No.', key: 'bill_number', width: 18 },
    { header: 'Remarks', key: 'note', width: 26 },
    { header: 'Recorded By', key: 'recorded_by', width: 14 },
  ];

  const ws = setupStoreSheet(
    workbook,
    'Monthly Receiving',
    'Monthly Receiving Register',
    sorted.length,
    columns
  );
  sorted.forEach((t, idx) => {
    const row = ws.addRow({
      sr: idx + 1,
      txn_datetime: sanitizeExcelText((t.txn_datetime || t.created_at || '').replace('T', ' ')),
      slip_id: sanitizeExcelText(t.slip_id),
      item_name: sanitizeExcelText(t.item_name),
      qty_received: t.is_reversal ? -Math.abs(Number(t.change_qty) || 0) : Math.abs(Number(t.change_qty) || 0),
      unit: sanitizeExcelText(t.item_unit),
      balance_after: Number(t.balance_after) || 0,
      vendor_name: formatSourceParty(t),
      bill_number: sanitizeExcelText(t.bill_number || ''),
      note: formatNoteWithReversal(t),
      recorded_by: sanitizeExcelText(t.recorded_by || 'Storekeeper'),
    });
    styleStoreDataRow(row, idx, columns);
  });
}

function addStoreBillsWorksheet(
  workbook: ExcelJS.Workbook,
  bills: StoreBillRecord[]
): void {
  const sorted = [...bills].sort((a, b) =>
    (b.bill_date || b.created_at || '').localeCompare(a.bill_date || a.created_at || '')
  );

  const columns: StoreColDef[] = [
    { header: 'Sr No', key: 'sr', width: 8, alignment: { horizontal: 'center' } },
    { header: 'Date', key: 'bill_date', width: 13, alignment: { horizontal: 'center' } },
    { header: 'Challan / Receipt No.', key: 'bill_number', width: 20 },
    { header: 'Vendor / Supplier', key: 'vendor_name', width: 26 },
    { header: 'Category', key: 'category', width: 20 },
    { header: 'Slip No.', key: 'slip_id', width: 16, alignment: { horizontal: 'center' } },
    { header: 'Notes', key: 'notes', width: 28 },
    { header: 'Recorded By', key: 'recorded_by', width: 15 },
  ];

  const ws = setupStoreSheet(workbook, 'Receipts', 'Store Receipts & Challans Register', sorted.length, columns);
  sorted.forEach((b, idx) => {
    const row = ws.addRow({
      sr: idx + 1,
      bill_date: sanitizeExcelText(b.bill_date),
      bill_number: sanitizeExcelText(b.bill_number || ''),
      vendor_name: sanitizeExcelText(b.vendor_name || ''),
      category: sanitizeExcelText(b.category),
      slip_id: sanitizeExcelText(b.slip_id || ''),
      notes: sanitizeExcelText(b.notes || ''),
      recorded_by: sanitizeExcelText(b.recorded_by || 'Storekeeper'),
    });
    styleStoreDataRow(row, idx, columns);
  });
}

function addStoreMonthlySummaryWorksheet(
  workbook: ExcelJS.Workbook,
  db: StoreDatabase,
  month: string | null
): number {
  const report = computeStoreMonthlySummaryReport(db, month);
  const columns: StoreColDef[] = [
    { header: 'Sr No', key: 'sr', width: 8, alignment: { horizontal: 'center' } },
    { header: 'Item Name', key: 'name', width: 28 },
    { header: 'Category', key: 'category', width: 18 },
    { header: 'Unit', key: 'unit', width: 9, alignment: { horizontal: 'center' } },
    { header: 'Opening', key: 'opening', width: 11, alignment: { horizontal: 'right' } },
    { header: 'Received', key: 'received', width: 12, alignment: { horizontal: 'right' } },
    { header: 'Issued', key: 'issued', width: 11, alignment: { horizontal: 'right' } },
    { header: 'Adjusted', key: 'adjusted', width: 11, alignment: { horizontal: 'right' } },
    { header: 'Closing', key: 'closing', width: 11, alignment: { horizontal: 'right' } },
    { header: 'Min Alert', key: 'min_alert', width: 11, alignment: { horizontal: 'right' } },
    { header: 'Status', key: 'status', width: 14, alignment: { horizontal: 'center' } },
  ];

  const title = `Monthly Stock Summary (${report.periodLabel})`;
  const ws = setupStoreSheet(workbook, 'Monthly Summary', title, report.rows.length, columns);

  report.rows.forEach((r, idx) => {
    const status =
      r.closing_stock <= 0 ? 'Out of Stock' : r.low_stock ? 'Low Stock' : 'In Stock';
    const row = ws.addRow({
      sr: idx + 1,
      name: sanitizeExcelText(r.name),
      category: sanitizeExcelText(r.category),
      unit: sanitizeExcelText(r.unit),
      opening: r.opening_stock,
      received: r.received_qty,
      issued: r.issued_qty,
      adjusted: r.adjustment_qty,
      closing: r.closing_stock,
      min_alert: r.min_stock_alert,
      status,
    });
    styleStoreDataRow(row, idx, columns, 10, status);
  });

  const lastDataRow = ws.rowCount;
  if (report.rows.length > 0) {
    const totalOpening = report.rows.reduce((sum, r) => sum + r.opening_stock, 0);
    const totalClosing = report.rows.reduce((sum, r) => sum + r.closing_stock, 0);
    const totRow = ws.addRow({
      sr: '',
      name: 'TOTAL (All Units Combined)',
      category: '',
      unit: '',
      opening: totalOpening,
      received: report.totalReceivedQty,
      issued: report.totalIssuedQty,
      adjusted: report.totalAdjustmentNet,
      closing: totalClosing,
      min_alert: '',
      status: '',
    });
    totRow.height = 24;
    columns.forEach((col, idx) => {
      const cell = totRow.getCell(idx + 1);
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF111111' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F4F5' } };
      cell.border = TOTAL_ROW_BORDER;
      cell.alignment = {
        vertical: 'middle',
        horizontal: col.alignment?.horizontal || 'left',
        indent: (col.alignment?.horizontal || 'left') === 'left' ? 1 : 0,
      };
    });
  }
  return lastDataRow;
}

export async function generateStoreExcelWorkbook(
  db: StoreDatabase,
  tab: StoreExcelTab,
  options?: { month?: string | null }
): Promise<{ buffer: Buffer; filename: string }> {
  const requestedMonth = options?.month ?? null;
  const validMonth = isValidStoreYearMonth(requestedMonth) ? requestedMonth.trim() : null;

  const filteredTxns = filterStoreTransactionsByMonth(db.transactions || [], validMonth);
  const filteredBills = filterStoreBillsByMonth(db.bills || [], validMonth);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = `${SCHOOL_NAME} — School Store`;
  workbook.created = new Date();
  workbook.modified = new Date();

  const lastDataRowBySheet = new Map<string, number>();

  if (tab === 'Inventory' || tab === 'All') {
    addStoreInventoryWorksheet(workbook, db.items || []);
  }
  if (tab === 'Staff' || tab === 'All') {
    addStoreStaffWorksheet(workbook, db.staff || []);
  }
  if (tab === 'Stock Ledger' || tab === 'All') {
    addStoreLedgerWorksheet(workbook, filteredTxns);
  }
  if (tab === 'Monthly Issuance') {
    addStoreIssuanceWorksheet(workbook, filteredTxns);
  }
  if (tab === 'Monthly Receiving') {
    addStoreReceivingWorksheet(workbook, filteredTxns);
  }
  if (tab === 'Bills' || tab === 'All') {
    addStoreBillsWorksheet(workbook, filteredBills);
  }
  if (tab === 'Monthly Summary' || tab === 'All') {
    const lastRow = addStoreMonthlySummaryWorksheet(workbook, db, validMonth);
    lastDataRowBySheet.set('Monthly Summary', lastRow);
  }

  for (const ws of workbook.worksheets) {
    autoFitStoreColumns(ws);
    if (validMonth && ws.name !== 'Inventory' && ws.name !== 'Staff' && ws.name !== 'Monthly Summary') {
      const periodLabel = formatStoreYearMonthLabel(validMonth);
      const metaCell = ws.getCell(2, 1);
      const existing = String(metaCell.value || '');
      metaCell.value = `Period: ${periodLabel}    ·    ${existing}`;
    }
    appendStoreSignBlock(ws, lastDataRowBySheet.get(ws.name) ?? ws.rowCount);
  }

  const rawBuffer = Buffer.from(await workbook.xlsx.writeBuffer());
  const stamp = validMonth || new Date().toISOString().slice(0, 10);
  const filename =
    tab === 'All'
      ? `SVA_School_Store_All_Sheets_${stamp}.xlsx`
      : `SVA_Store_${tab.replace(/\s+/g, '_')}_${stamp}.xlsx`;

  return { buffer: rawBuffer, filename };
}

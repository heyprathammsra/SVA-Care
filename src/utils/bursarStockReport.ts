import {
  extractDatePart,
  formatYearMonthLabel,
  getCurrentLocalYearMonth,
  isValidYearMonth,
  shiftYearMonth,
  type MedicineInventoryRecord,
  type NurseDatabase,
  type StockTransactionRecord,
  type StudentRecord,
} from './nurseLogic.ts';

export interface BursarStockReportRow {
  serialNo: number;
  medicineId: string;
  medicineName: string;
  openingBalance: number;
  receivedInMonth: number;
  totalStock: number;
  issuedInMonth: number;
  closingBalance: number;
  unitLabel: string;
  balanceDisplay: string;
}

export interface BursarStudentMedicineRow {
  medicineId: string;
  medicineName: string;
  studentName: string;
  receivedInMonth: number;
  issuedInMonth: number;
  balance: number;
}

export interface BursarMonthlyStockReportData {
  month: string; // YYYY-MM
  previousMonth: string; // YYYY-MM
  monthName: string; // e.g. "November"
  previousMonthName: string; // e.g. "October"
  monthLabel: string; // e.g. "November 2026"
  monthLabelUpper: string; // e.g. "NOVEMBER 2026"
  rows: BursarStockReportRow[];
  studentMedicines: BursarStudentMedicineRow[];
  totals: {
    totalItems: number;
    totalOpening: number;
    totalReceived: number;
    totalStock: number;
    totalIssued: number;
    totalBalance: number;
    studentMedicineCount: number;
  };
}

function roundQty(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Number(val.toFixed(3));
}

function getMonthOnlyName(yearMonth: string): string {
  const full = formatYearMonthLabel(yearMonth);
  const idx = full.indexOf(' ');
  return idx > 0 ? full.slice(0, idx) : full;
}

function extractYearMonth(raw?: string | null): string {
  const d = extractDatePart(String(raw ?? ''));
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.slice(0, 7) : '';
}

export function formatBursarQty(val: number, dashIfZero = false): string {
  const rounded = roundQty(val);
  if (Math.abs(rounded) < 1e-6) {
    return dashIfZero ? '—' : '0';
  }
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function normalizeUnitWord(rawUnit: string, qty: number): string {
  const u = String(rawUnit || '').trim().toLowerCase();
  if (!u || u === 'unit' || u === 'units' || u === 'pcs' || u === 'pc' || u === 'each') return '';
  const isSingular = Math.abs(qty - 1) < 1e-6;
  if (/^tab/.test(u)) return isSingular ? 'tablet' : 'tablets';
  if (/^cap/.test(u)) return isSingular ? 'capsule' : 'capsules';
  if (/^bot/.test(u)) return isSingular ? 'bottle' : 'bottles';
  if (/^vial/.test(u)) return isSingular ? 'vial' : 'vials';
  if (/^tube/.test(u)) return isSingular ? 'tube' : 'tubes';
  if (/^sachet/.test(u)) return isSingular ? 'sachet' : 'sachets';
  if (/^strip/.test(u)) return isSingular ? 'strip' : 'strips';
  if (/^pack/.test(u)) return isSingular ? 'pack' : 'packs';
  if (/^spray/.test(u)) return isSingular ? 'spray' : 'sprays';
  if (/^jar/.test(u)) return isSingular ? 'jar' : 'jars';
  if (/^box/.test(u)) return isSingular ? 'box' : 'boxes';
  if (/^amp/.test(u)) return isSingular ? 'ampoule' : 'ampoules';
  if (/^drop/.test(u)) return isSingular ? 'drop' : 'drops';
  return u;
}

export function formatBalanceWithUnit(qty: number, rawUnit: string): string {
  const rounded = roundQty(qty);
  if (rounded <= 0) return '0';
  const qtyStr = Number.isInteger(rounded) ? String(rounded) : String(rounded);
  const unitWord = normalizeUnitWord(rawUnit, rounded);
  return unitWord ? `${qtyStr} ${unitWord}` : qtyStr;
}

const STUDENT_NOTE_TAG_RE =
  /\b(?:student\s*[:\-]\s*|personal\s+(?:medicine\s+)?(?:for|of)\s+|for\s+student\s*[:\-]?\s*)([^;,|\n]+)/i;

function detectStudentNameForMedicine(
  med: MedicineInventoryRecord,
  students: StudentRecord[]
): string | null {
  const note = String(med.notes || '').trim();
  if (!note) return null;

  const taggedMatch = STUDENT_NOTE_TAG_RE.exec(note);
  if (taggedMatch && taggedMatch[1]) {
    const candidate = taggedMatch[1].trim();
    if (candidate.length >= 2) return candidate;
  }

  // Only treat category explicitly marked as personal / student medicine
  if (/personal|student/i.test(String(med.category || ''))) {
    const lowerNote = note.toLowerCase();
    for (const s of students) {
      const fullName = String(s.full_name || '').trim();
      if (fullName.length >= 3 && lowerNote.includes(fullName.toLowerCase())) {
        return fullName;
      }
    }
    if (note.length <= 40) return note;
  }

  return null;
}

export function buildBursarMonthlyStockReport(
  db: NurseDatabase,
  monthArg?: string | null
): BursarMonthlyStockReportData {
  const month = isValidYearMonth(monthArg) ? monthArg.trim() : getCurrentLocalYearMonth();
  const previousMonth = shiftYearMonth(month, -1);

  const monthName = getMonthOnlyName(month);
  const previousMonthName = getMonthOnlyName(previousMonth);
  const monthLabel = formatYearMonthLabel(month);
  const monthLabelUpper = monthLabel.toUpperCase();

  const medicines = Array.isArray(db.medicines) ? db.medicines : [];
  const allTxns = Array.isArray(db.stockTransactions) ? db.stockTransactions : [];
  const students = Array.isArray(db.students) ? db.students : [];

  // Index medicine stock transactions by target_id and normalized target_name
  const txnsById = new Map<string, StockTransactionRecord[]>();
  const txnsByName = new Map<string, StockTransactionRecord[]>();

  for (const t of allTxns) {
    if (t.target_type !== 'medicine') continue;
    if (t.target_id) {
      const list = txnsById.get(t.target_id) || [];
      list.push(t);
      txnsById.set(t.target_id, list);
    }
    const nameKey = String(t.target_name || '').trim().toLowerCase();
    if (nameKey) {
      const list = txnsByName.get(nameKey) || [];
      list.push(t);
      txnsByName.set(nameKey, list);
    }
  }

  const getTxnsForMedicine = (med: MedicineInventoryRecord): StockTransactionRecord[] => {
    const seen = new Set<string>();
    const combined: StockTransactionRecord[] = [];
    const byId = txnsById.get(med.medicine_id) || [];
    const byName = txnsByName.get(String(med.name || '').trim().toLowerCase()) || [];
    for (const t of [...byId, ...byName]) {
      const key = t.txn_id || `${t.created_at}|${t.change_qty}|${t.target_name}`;
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(t);
      }
    }
    return combined;
  };

  const mainRows: BursarStockReportRow[] = [];
  const studentRows: BursarStudentMedicineRow[] = [];

  const sortedMedicines = [...medicines].sort((a, b) =>
    String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' })
  );

  for (const med of sortedMedicines) {
    const medTxns = getTxnsForMedicine(med);

    let received = 0;
    let issued = 0;
    let netAfterMonth = 0;

    for (const t of medTxns) {
      const ym = extractYearMonth(t.created_at);
      const qty = Number(t.change_qty) || 0;
      if (!ym) continue;
      if (ym === month) {
        if (qty > 0) received += qty;
        else if (qty < 0) issued += Math.abs(qty);
      } else if (ym > month) {
        netAfterMonth += qty;
      }
    }

    received = roundQty(received);
    issued = roundQty(issued);
    const liveStock = Number(med.current_stock) || 0;
    const closingBalance = Math.max(0, roundQty(liveStock - netAfterMonth));
    const openingBalance = Math.max(0, roundQty(closingBalance - (received - issued)));
    const totalStock = roundQty(openingBalance + received);

    const detectedStudent = detectStudentNameForMedicine(med, students);
    if (detectedStudent) {
      studentRows.push({
        medicineId: med.medicine_id,
        medicineName: String(med.name || '').trim(),
        studentName: detectedStudent,
        receivedInMonth: received > 0 ? received : totalStock,
        issuedInMonth: issued,
        balance: closingBalance,
      });
      continue;
    }

    mainRows.push({
      serialNo: mainRows.length + 1,
      medicineId: med.medicine_id,
      medicineName: String(med.name || '').trim(),
      openingBalance,
      receivedInMonth: received,
      totalStock,
      issuedInMonth: issued,
      closingBalance,
      unitLabel: normalizeUnitWord(med.unit, closingBalance),
      balanceDisplay: formatBalanceWithUnit(closingBalance, med.unit),
    });
  }

  return {
    month,
    previousMonth,
    monthName,
    previousMonthName,
    monthLabel,
    monthLabelUpper,
    rows: mainRows,
    studentMedicines: studentRows,
    totals: {
      totalItems: mainRows.length,
      totalOpening: roundQty(mainRows.reduce((s, r) => s + r.openingBalance, 0)),
      totalReceived: roundQty(mainRows.reduce((s, r) => s + r.receivedInMonth, 0)),
      totalStock: roundQty(mainRows.reduce((s, r) => s + r.totalStock, 0)),
      totalIssued: roundQty(mainRows.reduce((s, r) => s + r.issuedInMonth, 0)),
      totalBalance: roundQty(mainRows.reduce((s, r) => s + r.closingBalance, 0)),
      studentMedicineCount: studentRows.length,
    },
  };
}

/**
 * Estimates how many visual lines a string will occupy when word-wrapped inside
 * a fixed-width cell (accounting for explicit line breaks and long unbroken tokens).
 */
export function estimateWrappedLineCount(
  text: string | undefined | null,
  charsPerLine: number
): number {
  const clean = String(text ?? '').trim();
  if (!clean) return 1;
  const maxChars = Math.max(4, Math.floor(charsPerLine));
  let totalLines = 0;
  for (const para of clean.split(/\r?\n/)) {
    const trimmed = para.trim();
    if (!trimmed) {
      totalLines += 1;
      continue;
    }
    const words = trimmed.split(/\s+/);
    let currentLen = 0;
    let lines = 1;
    for (const word of words) {
      if (word.length > maxChars) {
        if (currentLen > 0) {
          lines += 1;
          currentLen = 0;
        }
        lines += Math.ceil(word.length / maxChars) - 1;
        currentLen = word.length % maxChars || maxChars;
      } else if (currentLen === 0) {
        currentLen = word.length;
      } else if (currentLen + 1 + word.length <= maxChars) {
        currentLen += 1 + word.length;
      } else {
        lines += 1;
        currentLen = word.length;
      }
    }
    totalLines += lines;
  }
  return Math.max(1, totalLines);
}

/**
 * Computes a safe Excel row height (in points) for Comic Sans MS wrapped text
 * so multi-line medicine names or student names do not clip vertically.
 * Excel column widths are measured in narrow Calibri digits, so we apply a
 * conservative factor for Comic Sans MS glyph widths.
 */
export function estimateBursarExcelRowHeight(
  text: string | undefined | null,
  columnWidthChars: number,
  options?: { minHeight?: number; lineHeight?: number; padding?: number }
): number {
  const minHeight = options?.minHeight ?? 20;
  const lineHeight = options?.lineHeight ?? 14;
  const padding = options?.padding ?? 6;
  const effectiveCharsPerLine = Math.max(8, Math.floor(columnWidthChars * 0.82));
  const lines = estimateWrappedLineCount(text, effectiveCharsPerLine);
  return Math.max(minHeight, Math.ceil(lines * lineHeight + padding));
}

export interface BursarPaginatedSheet {
  rows: BursarStockReportRow[];
  showBanner: boolean;
  showSignOff: boolean;
  studentMedicines: BursarStudentMedicineRow[];
  showStudentHeader: boolean;
  showEmptyState: boolean;
}

// Conservative A4 inner budget (INNER_HEIGHT_PX = 1047px, minus cushion for Comic Sans/Neue variance)
const BURSAR_PAGE_BUDGET_PX = 990;
const BURSAR_BANNER_BLOCK_PX = 86; // gold banner + table top margin
const BURSAR_CONT_HEADER_PX = 48; // continuation header + table top margin
const BURSAR_MAIN_HEADER_PX = 68; // 7-col navy header (up to 3 wrapped lines at 12px)
const BURSAR_EMPTY_ROW_PX = 68;
const BURSAR_SIGN_OFF_PX = 64; // mt-8 + top rule + Nurse/Bursar/Principal label
const BURSAR_STUDENT_BLOCK_MARGIN_PX = 20; // mt-5 above student medicines table
const BURSAR_STUDENT_HEADER_PX = 52; // 5-col navy header

function estimateMainRowHeightPx(row: BursarStockReportRow): number {
  // Medicine Name column: 23% of 710px ≈ 163px - 18px padding/borders = 145px (~18 Comic Sans chars/line)
  const nameLines = estimateWrappedLineCount(row.medicineName, 18);
  // Balance column: 14% of 710px, normally 1 line; guard against unusually verbose units
  const balanceLines = estimateWrappedLineCount(row.balanceDisplay, 14);
  const lines = Math.max(nameLines, balanceLines);
  return Math.max(29, lines * 16 + 15);
}

function estimateStudentRowHeightPx(sm: BursarStudentMedicineRow): number {
  // Sub-table width is 92% of 710px ≈ 653px: Medicine Name 32% (~24 chars/line), Student Name 22% (~16 chars/line)
  const medLines = estimateWrappedLineCount(sm.medicineName, 24);
  const studentLines = estimateWrappedLineCount(sm.studentName, 16);
  const lines = Math.max(medLines, studentLines);
  return Math.max(29, lines * 16 + 15);
}

/**
 * Paginates the Bursar Monthly Stock Report across A4 portrait sheets using
 * conservative visual row-height budgets so wrapped medicine names,
 * Nurse/Bursar/Principal sign-offs, and personal medicine rows never clip.
 */
export function paginateBursarReportSheets(
  report: BursarMonthlyStockReportData
): BursarPaginatedSheet[] {
  const sheets: BursarPaginatedSheet[] = [];
  const mainHeaderBase = BURSAR_MAIN_HEADER_PX;
  const studentRows = report.studentMedicines;

  // Estimate height needed for the closing block (sign-off + student table header + all student rows)
  const fullStudentTablePx =
    studentRows.length > 0
      ? BURSAR_STUDENT_BLOCK_MARGIN_PX +
        BURSAR_STUDENT_HEADER_PX +
        studentRows.reduce((sum, sm) => sum + estimateStudentRowHeightPx(sm), 0)
      : 0;
  const closingWithAllStudentsPx = BURSAR_SIGN_OFF_PX + fullStudentTablePx;

  const appendStudentContinuationSheets = (startIdx: number) => {
    let sCursor = startIdx;
    while (sCursor < studentRows.length) {
      let remainingBudget =
        BURSAR_PAGE_BUDGET_PX -
        BURSAR_CONT_HEADER_PX -
        BURSAR_STUDENT_HEADER_PX;
      const chunk: BursarStudentMedicineRow[] = [];
      while (sCursor < studentRows.length) {
        const h = estimateStudentRowHeightPx(studentRows[sCursor]);
        if (chunk.length > 0 && h > remainingBudget) break;
        chunk.push(studentRows[sCursor]);
        remainingBudget -= h;
        sCursor += 1;
      }
      sheets.push({
        rows: [],
        showBanner: false,
        showSignOff: false,
        studentMedicines: chunk,
        showStudentHeader: true,
        showEmptyState: false,
      });
    }
  };

  if (report.rows.length === 0) {
    const firstUsed =
      BURSAR_BANNER_BLOCK_PX + mainHeaderBase + BURSAR_EMPTY_ROW_PX;
    if (firstUsed + closingWithAllStudentsPx <= BURSAR_PAGE_BUDGET_PX) {
      sheets.push({
        rows: [],
        showBanner: true,
        showSignOff: true,
        studentMedicines: studentRows,
        showStudentHeader: studentRows.length > 0,
        showEmptyState: true,
      });
    } else if (firstUsed + BURSAR_SIGN_OFF_PX <= BURSAR_PAGE_BUDGET_PX) {
      sheets.push({
        rows: [],
        showBanner: true,
        showSignOff: true,
        studentMedicines: [],
        showStudentHeader: false,
        showEmptyState: true,
      });
      appendStudentContinuationSheets(0);
    } else {
      sheets.push({
        rows: [],
        showBanner: true,
        showSignOff: false,
        studentMedicines: [],
        showStudentHeader: false,
        showEmptyState: true,
      });
      const signUsed = BURSAR_CONT_HEADER_PX + BURSAR_SIGN_OFF_PX;
      if (signUsed + fullStudentTablePx <= BURSAR_PAGE_BUDGET_PX) {
        sheets.push({
          rows: [],
          showBanner: false,
          showSignOff: true,
          studentMedicines: studentRows,
          showStudentHeader: studentRows.length > 0,
          showEmptyState: false,
        });
      } else {
        sheets.push({
          rows: [],
          showBanner: false,
          showSignOff: true,
          studentMedicines: [],
          showStudentHeader: false,
          showEmptyState: false,
        });
        appendStudentContinuationSheets(0);
      }
    }
    return sheets;
  }

  let cursor = 0;
  let isFirst = true;

  while (cursor < report.rows.length) {
    const chromePx = isFirst ? BURSAR_BANNER_BLOCK_PX : BURSAR_CONT_HEADER_PX;
    let remainingBudget = BURSAR_PAGE_BUDGET_PX - chromePx - mainHeaderBase;
    const chunk: BursarStockReportRow[] = [];

    while (cursor < report.rows.length) {
      const h = estimateMainRowHeightPx(report.rows[cursor]);
      if (chunk.length > 0 && h > remainingBudget) break;
      chunk.push(report.rows[cursor]);
      remainingBudget -= h;
      cursor += 1;
    }

    const isLastMainChunk = cursor >= report.rows.length;
    if (isLastMainChunk && remainingBudget >= closingWithAllStudentsPx) {
      sheets.push({
        rows: chunk,
        showBanner: isFirst,
        showSignOff: true,
        studentMedicines: studentRows,
        showStudentHeader: studentRows.length > 0,
        showEmptyState: false,
      });
    } else if (isLastMainChunk && remainingBudget >= BURSAR_SIGN_OFF_PX && studentRows.length === 0) {
      sheets.push({
        rows: chunk,
        showBanner: isFirst,
        showSignOff: true,
        studentMedicines: [],
        showStudentHeader: false,
        showEmptyState: false,
      });
    } else if (isLastMainChunk && remainingBudget >= BURSAR_SIGN_OFF_PX) {
      // Fit sign-off and as many student rows as comfortably fit on this page
      const afterSign = remainingBudget - BURSAR_SIGN_OFF_PX - BURSAR_STUDENT_BLOCK_MARGIN_PX - BURSAR_STUDENT_HEADER_PX;
      let fitStudents = 0;
      let usedStudentPx = 0;
      while (fitStudents < studentRows.length) {
        const sh = estimateStudentRowHeightPx(studentRows[fitStudents]);
        if (usedStudentPx + sh > afterSign) break;
        usedStudentPx += sh;
        fitStudents += 1;
      }
      if (fitStudents === studentRows.length) {
        sheets.push({
          rows: chunk,
          showBanner: isFirst,
          showSignOff: true,
          studentMedicines: studentRows,
          showStudentHeader: true,
          showEmptyState: false,
        });
      } else if (fitStudents > 0) {
        sheets.push({
          rows: chunk,
          showBanner: isFirst,
          showSignOff: true,
          studentMedicines: studentRows.slice(0, fitStudents),
          showStudentHeader: true,
          showEmptyState: false,
        });
        appendStudentContinuationSheets(fitStudents);
      } else {
        sheets.push({
          rows: chunk,
          showBanner: isFirst,
          showSignOff: true,
          studentMedicines: [],
          showStudentHeader: false,
          showEmptyState: false,
        });
        appendStudentContinuationSheets(0);
      }
    } else {
      sheets.push({
        rows: chunk,
        showBanner: isFirst,
        showSignOff: false,
        studentMedicines: [],
        showStudentHeader: false,
        showEmptyState: false,
      });
    }

    isFirst = false;
  }

  // If the final medicine sheet had no room for sign-offs, append a closing sheet
  if (!sheets.some((s) => s.showSignOff)) {
    const signBudget = BURSAR_PAGE_BUDGET_PX - BURSAR_CONT_HEADER_PX - BURSAR_SIGN_OFF_PX;
    if (fullStudentTablePx <= signBudget) {
      sheets.push({
        rows: [],
        showBanner: false,
        showSignOff: true,
        studentMedicines: studentRows,
        showStudentHeader: studentRows.length > 0,
        showEmptyState: false,
      });
    } else {
      let fitStudents = 0;
      let studentRem = signBudget - BURSAR_STUDENT_BLOCK_MARGIN_PX - BURSAR_STUDENT_HEADER_PX;
      while (fitStudents < studentRows.length) {
        const sh = estimateStudentRowHeightPx(studentRows[fitStudents]);
        if (sh > studentRem) break;
        studentRem -= sh;
        fitStudents += 1;
      }
      sheets.push({
        rows: [],
        showBanner: false,
        showSignOff: true,
        studentMedicines: studentRows.slice(0, fitStudents),
        showStudentHeader: fitStudents > 0,
        showEmptyState: false,
      });
      appendStudentContinuationSheets(fitStudents);
    }
  }

  return sheets;
}


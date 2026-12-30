import ExcelJS from 'exceljs';
import {
  classifyVisitShift,
  DEFAULT_INFIRMARY_SETTINGS,
  extractDatePart,
  formatStudentName,
  generatePermanentId,
  normalizeDateOnlyString,
  normalizeDatetimeString,
  normalizeDosageString,
  normalizeSectionName,
  normalizeTimeOnlyString,
  PURGED_TEST_VISIT_IDS,
  type MedicineStatus,
  type NurseDatabase,
  type StudentRecord,
  type VisitRecord,
  type VisitShiftPeriod,
} from './src/utils/nurseLogic.ts';

export type ExcelImportKind = 'students' | 'visits';

export const MAX_EXCEL_IMPORT_BYTES = 8 * 1024 * 1024; // 8 MB decoded limit
export const MAX_EXCEL_IMPORT_ROWS = 2000;

export interface ExcelImportRowError {
  rowNumber: number;
  message: string;
}

export interface ParsedStudentImportItem {
  rowNumber: number;
  action: 'create' | 'update' | 'unchanged';
  existingStudentId?: string;
  student: Omit<StudentRecord, 'student_id' | 'created_at' | 'updated_at'> & {
    student_id?: string;
  };
}

export interface ParsedVisitImportItem {
  rowNumber: number;
  action: 'create' | 'duplicate';
  visit: Omit<VisitRecord, 'visit_id' | 'created_at'>;
}

export interface ExcelImportPreviewResult {
  kind: ExcelImportKind;
  sheetName: string;
  totalRows: number;
  validRows: number;
  createCount: number;
  updateCount: number;
  duplicateOrUnchangedCount: number;
  errorCount: number;
  newClasses: string[];
  errors: ExcelImportRowError[];
  previewRows: Array<Record<string, string>>;
  parsedStudents?: ParsedStudentImportItem[];
  parsedVisits?: ParsedVisitImportItem[];
}

function cleanCellText(raw: unknown, maxLen: number): string {
  if (raw === null || raw === undefined) return '';
  let str = '';
  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.text === 'string') {
      str = obj.text;
    } else if (Array.isArray(obj.richText)) {
      str = obj.richText.map((r: { text?: string }) => String(r?.text || '')).join('');
    } else if (obj.result !== undefined && obj.result !== null) {
      str = String(obj.result);
    } else if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
      const y = raw.getFullYear();
      const m = String(raw.getMonth() + 1).padStart(2, '0');
      const d = String(raw.getDate()).padStart(2, '0');
      const hh = String(raw.getHours()).padStart(2, '0');
      const mm = String(raw.getMinutes()).padStart(2, '0');
      str = hh === '00' && mm === '00' ? `${y}-${m}-${d}` : `${y}-${m}-${d}T${hh}:${mm}`;
    } else {
      str = String(raw);
    }
  } else {
    str = String(raw);
  }
  // Strip unsafe ASCII control characters and spreadsheet formula leading quotes
  const cleaned = str
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^'(?=[=+\-@])/, '');
  return cleaned.slice(0, maxLen);
}

function normalizeHeaderKey(header: string): string {
  return header
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeRollValue(rawRoll: string): string {
  const cleaned = rawRoll.replace(/^#/, '').trim();
  if (!cleaned) return '';
  if (/^\d+$/.test(cleaned)) {
    return cleaned.padStart(2, '0');
  }
  return cleaned;
}

function normalizeNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const text = csvText.replace(/^\uFEFF/, '');

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function parseFlexibleDate(raw: unknown): string {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 90000) {
    // Excel serial date (days since 1899-12-30)
    const utcMs = Math.round((raw - 25569) * 86400 * 1000);
    const dt = new Date(utcMs);
    if (!Number.isNaN(dt.getTime())) {
      const y = dt.getUTCFullYear();
      const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const d = String(dt.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }
  const s = cleanCellText(raw, 60);
  if (!s) return '';

  // ISO YYYY-MM-DD (optionally with time)
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    const [, y, m, d] = iso;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY (standard Indian school date format)
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmy) {
    const day = parseInt(dmy[1], 10);
    const mon = parseInt(dmy[2], 10);
    let yr = parseInt(dmy[3], 10);
    if (yr < 100) yr += 2000;
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
      return `${yr}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // DD MMM YYYY (e.g. "25 Nov 2026" or "25-Nov-2026")
  const named = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s,-]+(\d{2,4})$/);
  if (named) {
    const monthNames: Record<string, number> = {
      jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
      jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
    };
    const day = parseInt(named[1], 10);
    const mon = monthNames[named[2].slice(0, 4).toLowerCase()] || monthNames[named[2].slice(0, 3).toLowerCase()];
    let yr = parseInt(named[3], 10);
    if (yr < 100) yr += 2000;
    if (mon && day >= 1 && day <= 31) {
      return `${yr}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const normalized = normalizeDateOnlyString(s);
  return /^\d{4}-\d{2}-\d{2}$/.test(normalized) ? normalized : '';
}

function parseFlexibleTime24(raw: unknown): string {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const hh = String(raw.getHours()).padStart(2, '0');
    const mm = String(raw.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw < 1) {
    const totalMins = Math.round(raw * 24 * 60) % (24 * 60);
    const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
    const mm = String(totalMins % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }
  const s = cleanCellText(raw, 40);
  if (!s) return '';

  const m12 = s.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)/i);
  if (m12) {
    let h = parseInt(m12[1], 10);
    const min = parseInt(m12[2], 10);
    const ampm = m12[3].toUpperCase();
    if (ampm === 'PM' && h < 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
      return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    }
  }

  const m24 = s.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\b/);
  if (m24) {
    const h = parseInt(m24[1], 10);
    const min = parseInt(m24[2], 10);
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
      return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    }
  }
  return '';
}

const STUDENT_HEADER_ALIASES: Record<string, string[]> = {
  student_id: ['student id', 'id', 'permanent id'],
  full_name: ['student name', 'full name', 'name', 'pupil name', 'student'],
  section: ['class', 'section', 'class section', 'class name', 'grade', 'std', 'division'],
  roll_number: ['roll', 'roll no', 'roll number', 'roll num', 'r no', 'sr no'],
  gr_number: ['gr no', 'gr number', 'gr', 'general register', 'admission no', 'reg no'],
  active_status: ['status', 'active status', 'state'],
};

const VISIT_HEADER_ALIASES: Record<string, string[]> = {
  student_id: ['student id', 'permanent id'],
  student_name: ['student name', 'full name', 'name', 'student'],
  section: ['class', 'section', 'class section', 'class name', 'grade'],
  roll_number: ['roll', 'roll no', 'roll number', 'roll num', 'r no'],
  gr_number: ['gr no', 'gr number', 'gr'],
  visit_date: ['date', 'visit date', 'date of visit', 'visit datetime', 'datetime', 'date time'],
  visit_time: ['time', 'visit time', 'time of visit'],
  shift_period: ['shift', 'shift period', 'period'],
  reason: ['reason', 'reason for visit', 'complaint', 'chief complaint', 'symptom', 'symptoms', 'problem', 'illness'],
  observations: ['observations', 'observation', 'vitals', 'examination', 'clinical notes'],
  action_taken: ['care provided', 'action taken', 'action', 'treatment', 'first aid', 'care', 'treatment given'],
  medicine_name: ['medicine', 'medicine name', 'medicine given', 'medication', 'drug', 'medicine dosage'],
  dosage: ['dosage', 'dose', 'qty', 'quantity'],
  dosage_unit: ['unit', 'dosage unit', 'dose unit'],
  route: ['route', 'administration route'],
  administration_time: ['admin time', 'administration time', 'medicine time'],
  notes: ['notes', 'remarks', 'remark', 'follow up', 'additional notes'],
  recorded_by: ['recorded by', 'nurse', 'staff', 'entered by', 'attended by'],
};

function mapHeaderColumns(
  headerRow: unknown[],
  aliases: Record<string, string[]>
): Record<string, number> {
  const mapping: Record<string, number> = {};
  headerRow.forEach((cell, idx) => {
    const norm = normalizeHeaderKey(cleanCellText(cell, 80));
    if (!norm) return;
    for (const [field, names] of Object.entries(aliases)) {
      if (mapping[field] !== undefined) continue;
      if (names.includes(norm)) {
        mapping[field] = idx;
        break;
      }
    }
  });
  return mapping;
}

function findHeaderRowIndex(
  matrix: unknown[][],
  kind: ExcelImportKind
): { headerIdx: number; colMap: Record<string, number> } | null {
  const aliases = kind === 'students' ? STUDENT_HEADER_ALIASES : VISIT_HEADER_ALIASES;
  const maxScan = Math.min(matrix.length, 12);
  let best: { headerIdx: number; colMap: Record<string, number>; score: number } | null = null;

  for (let i = 0; i < maxScan; i++) {
    const row = matrix[i] || [];
    const colMap = mapHeaderColumns(row, aliases);
    const score = Object.keys(colMap).length;
    const hasEssential =
      kind === 'students'
        ? colMap.full_name !== undefined && (colMap.section !== undefined || colMap.roll_number !== undefined)
        : (colMap.student_name !== undefined || colMap.student_id !== undefined || colMap.roll_number !== undefined) &&
          colMap.reason !== undefined;
    if (hasEssential && (!best || score > best.score)) {
      best = { headerIdx: i, colMap, score };
    }
  }
  return best ? { headerIdx: best.headerIdx, colMap: best.colMap } : null;
}

async function extractSpreadsheetRows(
  buffer: Buffer,
  fileName: string,
  kind: ExcelImportKind
): Promise<{ sheetName: string; matrix: unknown[][] }> {
  if (!buffer || buffer.length === 0) {
    throw new Error('The uploaded file is empty.');
  }
  if (buffer.length > MAX_EXCEL_IMPORT_BYTES) {
    throw new Error('File is too large. Please upload an Excel or CSV file under 8 MB.');
  }

  const lowerName = (fileName || '').toLowerCase();
  const isZipXlsx = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
  const isOleEncryptedOrLegacy =
    buffer.length >= 4 && buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;

  if (isOleEncryptedOrLegacy) {
    throw new Error(
      'This Excel file is either password-protected or saved in legacy .xls format. Please save it as an unprotected .xlsx or .csv file and try again.'
    );
  }

  if (lowerName.endsWith('.csv') || (!isZipXlsx && !lowerName.endsWith('.xlsx'))) {
    const text = buffer.toString('utf8');
    if (text.includes('\u0000')) {
      throw new Error('Unsupported file format. Please upload a valid .xlsx Excel workbook or .csv file.');
    }
    return {
      sheetName: fileName || 'CSV Import',
      matrix: parseCsvRows(text),
    };
  }

  const workbook = new ExcelJS.Workbook();
  try {
    const arrayBuffer = buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength
    ) as ArrayBuffer;
    await workbook.xlsx.load(arrayBuffer);
  } catch {
    throw new Error(
      'Unable to read this .xlsx workbook. Make sure the file is a valid, unprotected Excel (.xlsx) spreadsheet.'
    );
  }

  if (workbook.worksheets.length === 0) {
    throw new Error('This workbook does not contain any sheets.');
  }

  // Prefer a worksheet matching the requested kind (e.g. "Students" or "Visits"), else fall back to first sheet with matching headers
  const targetHint = kind === 'students' ? 'student' : 'visit';
  const sortedSheets = [...workbook.worksheets].sort((a, b) => {
    const aMatch = a.name.toLowerCase().includes(targetHint) ? 0 : 1;
    const bMatch = b.name.toLowerCase().includes(targetHint) ? 0 : 1;
    return aMatch - bMatch;
  });

  let fallback: { sheetName: string; matrix: unknown[][] } | null = null;
  for (const ws of sortedSheets) {
    const matrix: unknown[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      if (matrix.length > MAX_EXCEL_IMPORT_ROWS + 25) return;
      const vals = Array.isArray(row.values) ? row.values.slice(1) : [];
      matrix.push(vals);
    });
    if (!fallback) fallback = { sheetName: ws.name, matrix };
    if (findHeaderRowIndex(matrix, kind)) {
      return { sheetName: ws.name, matrix };
    }
  }

  return fallback || { sheetName: workbook.worksheets[0].name, matrix: [] };
}

export async function parseExcelImportBuffer(
  buffer: Buffer,
  fileName: string,
  kind: ExcelImportKind,
  db: NurseDatabase,
  options?: { defaultRecordedBy?: string }
): Promise<ExcelImportPreviewResult> {
  const { sheetName, matrix } = await extractSpreadsheetRows(buffer, fileName, kind);
  const headerInfo = findHeaderRowIndex(matrix, kind);

  if (!headerInfo) {
    throw new Error(
      kind === 'students'
        ? 'Could not find required Students columns. Please include columns like "Student Name", "Class / Section", and "Roll No" (or use the downloadable template).'
        : 'Could not find required Visits columns. Please include columns like "Student Name" (or "Class" + "Roll No"), "Date", and "Reason" (or use the downloadable template).'
    );
  }

  const { headerIdx, colMap } = headerInfo;
  const rawDataRows = matrix.slice(headerIdx + 1);
  if (rawDataRows.length > MAX_EXCEL_IMPORT_ROWS) {
    throw new Error(
      `This sheet has ${rawDataRows.length} rows, which exceeds the ${MAX_EXCEL_IMPORT_ROWS}-row per-upload limit. Please split it into smaller files.`
    );
  }

  const existingClassesLower = new Set(
    [...(db.classes || []), ...(db.students || []).map((s) => s.section)]
      .filter(Boolean)
      .map((c) => normalizeSectionName(c).toLowerCase())
  );
  const discoveredNewClasses = new Map<string, string>();
  const errors: ExcelImportRowError[] = [];
  const previewRows: Array<Record<string, string>> = [];

  const getCell = (row: unknown[], field: string): unknown => {
    const idx = colMap[field];
    return idx !== undefined ? row[idx] : undefined;
  };

  if (kind === 'students') {
    const byId = new Map<string, StudentRecord>();
    const bySlot = new Map<string, StudentRecord>();
    const byGr = new Map<string, StudentRecord>();
    for (const s of db.students || []) {
      byId.set(s.student_id, s);
      const slot = `${normalizeSectionName(s.section).toLowerCase()}|${normalizeRollValue(s.roll_number).toLowerCase()}`;
      bySlot.set(slot, s);
      if (s.gr_number) byGr.set(s.gr_number.trim().toLowerCase(), s);
    }

    const seenInFileSlots = new Set<string>();
    const parsedStudents: ParsedStudentImportItem[] = [];
    let totalNonEmpty = 0;

    rawDataRows.forEach((row, offset) => {
      const rowNumber = headerIdx + 2 + offset;
      const fullNameRaw = cleanCellText(getCell(row, 'full_name'), 120);
      const sectionRaw = cleanCellText(getCell(row, 'section'), 40);
      const rollRaw = cleanCellText(getCell(row, 'roll_number'), 20);
      const grRaw = cleanCellText(getCell(row, 'gr_number'), 40);
      const idRaw = cleanCellText(getCell(row, 'student_id'), 40);
      const statusRaw = cleanCellText(getCell(row, 'active_status'), 20);

      if (!fullNameRaw && !sectionRaw && !rollRaw && !grRaw && !idRaw) return;
      // Skip signature/footer rows if someone re-uploads an exported PDF/Excel sheet with trailing notes
      if (/^(nurse|bursar|principal|generated|saraswati vidya academy)/i.test(fullNameRaw) && !rollRaw) {
        return;
      }

      totalNonEmpty++;

      const fullName = formatStudentName(fullNameRaw);
      const section = sectionRaw ? normalizeSectionName(sectionRaw) : '';
      const rollNumber = normalizeRollValue(rollRaw);

      if (!fullName) {
        errors.push({ rowNumber, message: 'Missing student name.' });
        return;
      }
      if (!section) {
        errors.push({ rowNumber, message: `Missing class / section for "${fullName}".` });
        return;
      }
      if (!rollNumber) {
        errors.push({ rowNumber, message: `Missing roll number for "${fullName}" (${section}).` });
        return;
      }

      const slotKey = `${section.toLowerCase()}|${rollNumber.toLowerCase()}`;
      if (seenInFileSlots.has(slotKey)) {
        errors.push({
          rowNumber,
          message: `Duplicate Class + Roll (${section} · #${rollNumber}) inside uploaded file.`,
        });
        return;
      }
      seenInFileSlots.add(slotKey);

      if (!existingClassesLower.has(section.toLowerCase())) {
        discoveredNewClasses.set(section.toLowerCase(), section);
      }

      const activeStatus: 'Active' | 'Inactive' =
        statusRaw.toLowerCase() === 'inactive' ? 'Inactive' : 'Active';

      const existing =
        (idRaw ? byId.get(idRaw) : undefined) ||
        (grRaw ? byGr.get(grRaw.toLowerCase()) : undefined) ||
        bySlot.get(slotKey);

      let action: 'create' | 'update' | 'unchanged' = 'create';
      if (existing) {
        const sameName = formatStudentName(existing.full_name) === fullName;
        const sameSection = normalizeSectionName(existing.section) === section;
        const sameRoll = normalizeRollValue(existing.roll_number) === rollNumber;
        const sameGr = (existing.gr_number || '').trim() === grRaw;
        const sameStatus = (existing.active_status || 'Active') === activeStatus;
        action = sameName && sameSection && sameRoll && sameGr && sameStatus ? 'unchanged' : 'update';
      }

      parsedStudents.push({
        rowNumber,
        action,
        existingStudentId: existing?.student_id,
        student: {
          student_id: existing?.student_id,
          full_name: fullName,
          section,
          roll_number: rollNumber,
          ...(grRaw ? { gr_number: grRaw } : existing?.gr_number ? { gr_number: existing.gr_number } : {}),
          active_status: activeStatus,
        },
      });

      if (previewRows.length < 15) {
        previewRows.push({
          Row: String(rowNumber),
          Status: action === 'create' ? 'New' : action === 'update' ? 'Update' : 'Unchanged',
          'Student Name': fullName,
          Class: section,
          'Roll No': rollNumber,
          'GR No': grRaw || existing?.gr_number || '—',
        });
      }
    });

    const createCount = parsedStudents.filter((p) => p.action === 'create').length;
    const updateCount = parsedStudents.filter((p) => p.action === 'update').length;
    const unchangedCount = parsedStudents.filter((p) => p.action === 'unchanged').length;

    return {
      kind: 'students',
      sheetName,
      totalRows: totalNonEmpty,
      validRows: createCount + updateCount,
      createCount,
      updateCount,
      duplicateOrUnchangedCount: unchangedCount,
      errorCount: errors.length,
      newClasses: Array.from(discoveredNewClasses.values()),
      errors: errors.slice(0, 50),
      previewRows,
      parsedStudents,
    };
  }

  // VISITS IMPORT
  const studentById = new Map<string, StudentRecord>();
  const studentByGr = new Map<string, StudentRecord>();
  const studentBySlot = new Map<string, StudentRecord>();
  const studentBySectionAndName = new Map<string, StudentRecord>();
  const studentsByName = new Map<string, StudentRecord[]>();

  for (const s of db.students || []) {
    studentById.set(s.student_id, s);
    if (s.gr_number) studentByGr.set(s.gr_number.trim().toLowerCase(), s);
    const secKey = normalizeSectionName(s.section).toLowerCase();
    const rollKey = normalizeRollValue(s.roll_number).toLowerCase();
    studentBySlot.set(`${secKey}|${rollKey}`, s);
    const nameKey = normalizeNameKey(formatStudentName(s.full_name) || s.full_name);
    if (nameKey) {
      studentBySectionAndName.set(`${secKey}|${nameKey}`, s);
      const list = studentsByName.get(nameKey) || [];
      list.push(s);
      studentsByName.set(nameKey, list);
    }
  }

  const existingVisitFingerprints = new Set<string>();
  for (const v of db.visits || []) {
    if (PURGED_TEST_VISIT_IDS.has(v.visit_id)) continue;
    const fp = `${v.student_id}|${normalizeDatetimeString(v.visit_datetime)}|${(v.reason || '').trim().toLowerCase()}`;
    existingVisitFingerprints.add(fp);
  }

  const settings = db.settings || DEFAULT_INFIRMARY_SETTINGS;
  const fallbackRecorder = cleanCellText(options?.defaultRecordedBy, 80) || 'School Nurse';
  const parsedVisits: ParsedVisitImportItem[] = [];
  let totalNonEmpty = 0;

  rawDataRows.forEach((row, offset) => {
    const rowNumber = headerIdx + 2 + offset;
    const stuIdRaw = cleanCellText(getCell(row, 'student_id'), 40);
    const stuNameRaw = cleanCellText(getCell(row, 'student_name'), 120);
    const secRaw = cleanCellText(getCell(row, 'section'), 40);
    const rollRaw = cleanCellText(getCell(row, 'roll_number'), 20);
    const grRaw = cleanCellText(getCell(row, 'gr_number'), 40);
    const dateCell = getCell(row, 'visit_date');
    const timeCell = getCell(row, 'visit_time');
    const reasonRaw = cleanCellText(getCell(row, 'reason'), 300);
    const obsRaw = cleanCellText(getCell(row, 'observations'), 400);
    const actionRaw = cleanCellText(getCell(row, 'action_taken'), 400);
    const medRaw = cleanCellText(getCell(row, 'medicine_name'), 140);
    const dosageRaw = cleanCellText(getCell(row, 'dosage'), 40);
    const dosageUnitRaw = cleanCellText(getCell(row, 'dosage_unit'), 30);
    const routeRaw = cleanCellText(getCell(row, 'route'), 40);
    const adminTimeRaw = cleanCellText(getCell(row, 'administration_time'), 30);
    const notesRaw = cleanCellText(getCell(row, 'notes'), 500);
    const shiftRaw = cleanCellText(getCell(row, 'shift_period'), 30);
    const recordedByRaw = cleanCellText(getCell(row, 'recorded_by'), 80);

    if (!stuIdRaw && !stuNameRaw && !rollRaw && !reasonRaw && !cleanCellText(dateCell, 30)) return;
    if (/^(nurse|bursar|principal|generated|saraswati vidya academy)/i.test(stuNameRaw) && !reasonRaw) {
      return;
    }

    totalNonEmpty++;

    // Match student
    const normSec = secRaw ? normalizeSectionName(secRaw) : '';
    const normRoll = normalizeRollValue(rollRaw);
    const normName = normalizeNameKey(stuNameRaw);

    let matchedStudent: StudentRecord | undefined;
    if (stuIdRaw) matchedStudent = studentById.get(stuIdRaw);
    if (!matchedStudent && grRaw) matchedStudent = studentByGr.get(grRaw.toLowerCase());
    if (!matchedStudent && normSec && normRoll) {
      matchedStudent = studentBySlot.get(`${normSec.toLowerCase()}|${normRoll.toLowerCase()}`);
    }
    if (!matchedStudent && normSec && normName) {
      matchedStudent = studentBySectionAndName.get(`${normSec.toLowerCase()}|${normName}`);
    }
    if (!matchedStudent && normName) {
      const candidates = studentsByName.get(normName) || [];
      if (candidates.length === 1) {
        matchedStudent = candidates[0];
      } else if (candidates.length > 1) {
        errors.push({
          rowNumber,
          message: `Multiple students named "${stuNameRaw}". Add Class or Roll No to disambiguate.`,
        });
        return;
      }
    }

    if (!matchedStudent) {
      errors.push({
        rowNumber,
        message: `Student not found in roster (${stuNameRaw || `${normSec} #${normRoll}` || stuIdRaw || 'blank'}). Upload the student roster first or check spelling/roll.`,
      });
      return;
    }

    const parsedDate = parseFlexibleDate(dateCell);
    if (!parsedDate) {
      errors.push({
        rowNumber,
        message: `Invalid or missing Visit Date for "${matchedStudent.full_name}". Use YYYY-MM-DD or DD/MM/YYYY.`,
      });
      return;
    }

    // Parse time from dedicated Time column or embedded in Date column
    let parsedTime = parseFlexibleTime24(timeCell);
    if (!parsedTime) {
      parsedTime = parseFlexibleTime24(dateCell) || '10:00';
    }
    const visitDatetime = normalizeDatetimeString(`${parsedDate}T${parsedTime}`);

    if (!reasonRaw) {
      errors.push({
        rowNumber,
        message: `Missing Reason / Symptom for "${matchedStudent.full_name}" on ${parsedDate}.`,
      });
      return;
    }

    const medLower = medRaw.toLowerCase();
    let medicineStatus: MedicineStatus = 'none';
    let medicineName = 'None (No medicine given)';
    if (!medRaw || medLower === 'none' || medLower === 'no' || medLower === 'na' || medLower === 'n/a' || medLower === 'none (no medicine given)' || medLower === 'no medicine given' || medLower === '-') {
      medicineStatus = 'none';
      medicineName = 'None (No medicine given)';
    } else if (medLower === 'not recorded') {
      medicineStatus = 'not_recorded';
      medicineName = 'Not recorded';
    } else {
      medicineStatus = 'given';
      medicineName = medRaw;
    }

    let shiftPeriod: VisitShiftPeriod;
    let shiftOverridden = false;
    const sl = shiftRaw.toLowerCase();
    if (sl.includes('night') || sl.includes('hostel')) {
      shiftPeriod = 'night';
      shiftOverridden = true;
    } else if (sl.includes('school')) {
      shiftPeriod = 'school_hours';
      shiftOverridden = true;
    } else {
      shiftPeriod = classifyVisitShift(visitDatetime, settings);
    }

    const stuSec = normalizeSectionName(matchedStudent.section);
    const stuRoll = normalizeRollValue(matchedStudent.roll_number);
    const stuFullName = formatStudentName(matchedStudent.full_name) || matchedStudent.full_name;
    const actionTaken = actionRaw || 'Observed in infirmary';

    const fp = `${matchedStudent.student_id}|${visitDatetime}|${reasonRaw.toLowerCase()}`;
    const isDup = existingVisitFingerprints.has(fp);
    if (!isDup) {
      existingVisitFingerprints.add(fp);
    }

    parsedVisits.push({
      rowNumber,
      action: isDup ? 'duplicate' : 'create',
      visit: {
        student_id: matchedStudent.student_id,
        student_name: stuFullName,
        section: stuSec,
        class: stuSec,
        roll_number: stuRoll,
        roll_no: stuRoll,
        visit_datetime: visitDatetime,
        shift_period: shiftPeriod,
        shift_overridden: shiftOverridden,
        reason: reasonRaw,
        observations: obsRaw,
        action_taken: actionTaken,
        medicine_status: medicineStatus,
        medicine_name: medicineName,
        dosage: medicineStatus === 'given' ? normalizeDosageString(dosageRaw) : '',
        dosage_unit: medicineStatus === 'given' ? dosageUnitRaw : '',
        route: medicineStatus === 'given' ? routeRaw || 'Oral' : '',
        administration_time:
          medicineStatus === 'given' ? normalizeTimeOnlyString(adminTimeRaw || parsedTime) : '',
        notes: notesRaw,
        recorded_by: recordedByRaw || fallbackRecorder,
      },
    });

    if (previewRows.length < 15) {
      previewRows.push({
        Row: String(rowNumber),
        Status: isDup ? 'Duplicate' : 'New',
        Date: extractDatePart(visitDatetime),
        Student: `${stuFullName} (${stuSec} #${stuRoll})`,
        Reason: reasonRaw,
        Medicine: medicineStatus === 'given' ? medicineName : 'None',
      });
    }
  });

  const createCount = parsedVisits.filter((v) => v.action === 'create').length;
  const dupCount = parsedVisits.filter((v) => v.action === 'duplicate').length;

  return {
    kind: 'visits',
    sheetName,
    totalRows: totalNonEmpty,
    validRows: createCount,
    createCount,
    updateCount: 0,
    duplicateOrUnchangedCount: dupCount,
    errorCount: errors.length,
    newClasses: [],
    errors: errors.slice(0, 50),
    previewRows,
    parsedVisits,
  };
}

export async function generateImportTemplateWorkbook(
  kind: ExcelImportKind
): Promise<{ buffer: Buffer; filename: string }> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Saraswati Vidya Academy Infirmary';
  wb.created = new Date();

  if (kind === 'students') {
    const ws = wb.addWorksheet('Students');
    ws.columns = [
      { header: 'Student Name', key: 'full_name', width: 28 },
      { header: 'Class / Section', key: 'section', width: 18 },
      { header: 'Roll No', key: 'roll_number', width: 12 },
      { header: 'GR No', key: 'gr_number', width: 16 },
      { header: 'Status', key: 'active_status', width: 14 },
    ];
    ws.getRow(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF111111' } };
    ws.getRow(1).border = { bottom: { style: 'medium', color: { argb: 'FF18181B' } } };
    ws.addRow({
      full_name: 'Aarav Suresh Kulkarni',
      section: 'Sparkle',
      roll_number: '36',
      gr_number: 'GR-2026-301',
      active_status: 'Active',
    });
    const out = await wb.xlsx.writeBuffer();
    return {
      buffer: Buffer.from(out),
      filename: 'SVA_Students_Import_Template.xlsx',
    };
  }

  const ws = wb.addWorksheet('Visits');
  ws.columns = [
    { header: 'Date', key: 'visit_date', width: 14 },
    { header: 'Time', key: 'visit_time', width: 12 },
    { header: 'Student Name', key: 'student_name', width: 26 },
    { header: 'Class / Section', key: 'section', width: 16 },
    { header: 'Roll No', key: 'roll_number', width: 10 },
    { header: 'Reason', key: 'reason', width: 26 },
    { header: 'Observations', key: 'observations', width: 24 },
    { header: 'Care Provided', key: 'action_taken', width: 28 },
    { header: 'Medicine', key: 'medicine_name', width: 22 },
    { header: 'Dosage', key: 'dosage', width: 12 },
    { header: 'Unit', key: 'dosage_unit', width: 10 },
    { header: 'Route', key: 'route', width: 12 },
    { header: 'Notes', key: 'notes', width: 22 },
    { header: 'Recorded By', key: 'recorded_by', width: 16 },
  ];
  ws.getRow(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF111111' } };
  ws.getRow(1).border = { bottom: { style: 'medium', color: { argb: 'FF18181B' } } };
  ws.addRow({
    visit_date: '2026-11-25',
    visit_time: '10:30 AM',
    student_name: 'Ajinkya Balu Gurav',
    section: 'Sparkle',
    roll_number: '01',
    reason: 'Cold and cough',
    observations: 'Afebrile',
    action_taken: 'Steam inhalation and rest',
    medicine_name: 'Tab.sinarest (200)',
    dosage: '1/2',
    dosage_unit: 'tablet',
    route: 'Oral',
    notes: '',
    recorded_by: 'Kanchan',
  });

  const out = await wb.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(out),
    filename: 'SVA_Visits_Import_Template.xlsx',
  };
}

export function applyParsedExcelImportToDb(
  db: NurseDatabase,
  preview: ExcelImportPreviewResult,
  nowIso: string = new Date().toISOString()
): {
  nextDb: NurseDatabase;
  createdStudents: StudentRecord[];
  updatedStudents: StudentRecord[];
  createdVisits: VisitRecord[];
  createdClasses: string[];
} {
  if (preview.kind === 'students') {
    const students = [...(db.students || [])];
    const studentIndexById = new Map<string, number>();
    students.forEach((s, idx) => studentIndexById.set(s.student_id, idx));

    const existingIds = students.map((s) => s.student_id);
    const createdStudents: StudentRecord[] = [];
    const updatedStudents: StudentRecord[] = [];
    const createdClasses: string[] = [];

    const existingClasses = new Set((db.classes || []).map((c) => normalizeSectionName(c).toLowerCase()));
    const nextClasses = [...(db.classes || [])];
    for (const cls of preview.newClasses) {
      if (!existingClasses.has(cls.toLowerCase())) {
        existingClasses.add(cls.toLowerCase());
        nextClasses.push(cls);
        createdClasses.push(cls);
      }
    }

    for (const item of preview.parsedStudents || []) {
      if (item.action === 'unchanged') continue;
      if (item.action === 'update' && item.existingStudentId) {
        const idx = studentIndexById.get(item.existingStudentId);
        if (idx !== undefined) {
          const prev = students[idx];
          const updated: StudentRecord = {
            ...prev,
            full_name: item.student.full_name,
            section: item.student.section,
            roll_number: item.student.roll_number,
            ...(item.student.gr_number ? { gr_number: item.student.gr_number } : {}),
            active_status: item.student.active_status,
            updated_at: nowIso,
          };
          students[idx] = updated;
          updatedStudents.push(updated);
        }
      } else if (item.action === 'create') {
        const newId = generatePermanentId('STU', existingIds);
        existingIds.push(newId);
        const created: StudentRecord = {
          student_id: newId,
          full_name: item.student.full_name,
          section: item.student.section,
          roll_number: item.student.roll_number,
          ...(item.student.gr_number ? { gr_number: item.student.gr_number } : {}),
          active_status: item.student.active_status,
          created_at: nowIso,
          updated_at: nowIso,
        };
        students.push(created);
        studentIndexById.set(newId, students.length - 1);
        createdStudents.push(created);
      }
    }

    return {
      nextDb: {
        ...db,
        students,
        classes: nextClasses,
      },
      createdStudents,
      updatedStudents,
      createdVisits: [],
      createdClasses,
    };
  }

  // Visits commit
  const existingVisitIds = [
    ...(db.visits || []).map((v) => v.visit_id),
    ...Array.from(PURGED_TEST_VISIT_IDS),
  ];
  const createdVisits: VisitRecord[] = [];

  for (const item of preview.parsedVisits || []) {
    if (item.action !== 'create') continue;
    const visitId = generatePermanentId('VIS', existingVisitIds);
    existingVisitIds.push(visitId);
    createdVisits.push({
      ...item.visit,
      visit_id: visitId,
      created_at: nowIso,
    });
  }

  return {
    nextDb: {
      ...db,
      visits: [...createdVisits, ...(db.visits || [])],
    },
    createdStudents: [],
    updatedStudents: [],
    createdVisits,
    createdClasses: [],
  };
}

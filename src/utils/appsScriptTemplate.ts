import type { NurseDatabase } from './nurseLogic';
import { stripRichFormatting } from './richText';

export const APPS_SCRIPT_VERSION = '3.11.0';
export const APPS_SCRIPT_UPDATED_DATE = '2026-12-28';

export const GOOGLE_APPS_SCRIPT_CODE = String.raw`/**
 * SARASWATI VIDYA ACADEMY — SCHOOL INFIRMARY & STORE BACKEND (Code.gs)
 * Version: 3.11.0
 * Last Updated: December 28, 2026 (2026-12-28)
 * Google Sheets Database + Google Drive Documents + Google Apps Script Backend
 *
 * Update Log (2026-12-28 — v3.11.0):
 * - Added 5 School Store database tabs (Store Items, Store Staff, Store Transactions, Store Bills,
 *   Store Settings) with persistent database IDs (item_id, staff_id, txn_id, slip_id, bill_id).
 * - Added Store Staff directory table (staff_id, staff_code, full_name, department, designation)
 *   and staff_id foreign key on Store Transactions for accurate teacher-wise issue tracking.
 * - Added School Store Bills Google Drive archiving (uploadStoreBillImage -> "SVA Infirmary
 *   Documents / School Store Bills") plus storeUpsertItem, storeDeleteItem, storeUpsertStaff,
 *   storeDeleteStaff, storeAddTransactions, storeUpsertBill, storeDeleteBill, and
 *   storeUpdateSettings actions, and integrated all 5 Store tabs into doGet & syncFullDatabase.
 *
 * Update Log (2026-12-02 — v3.10.0):
 * - Added shared custom_dropdown_options and dropdown_options_updated_at persistence in
 *   the Settings tab (readSettingsObject, updateSettings, syncFullDatabase) so newly
 *   typed dropdown options sync across all staff and devices.
 * - Added deleteHealthProfile POST action (and deletedHealthProfileIds support in
 *   bulkUpdateStudentSheet) so optional/cleared allergy & medical condition entries are
 *   removed cleanly from the Health Profiles tab.
 * - Added createClass POST action so Excel import class creation syncs cleanly without
 *   returning an unsupported action error.
 *
 * Update Log (2026-11-30 — v3.9.0):
 * - Added automatic spreadsheet row cleanup (purgeSheetRowsByIds) during syncFullDatabase
 *   and purgeDeletedRecords so all purged test entries and removed 25 Nov photo-uploaded
 *   visits (plus their 19 linked stock transactions) are physically deleted from the
 *   Google Sheet Visits and Stock Transactions tabs upon Push Full Backup.
 * - Added batchCreateVisits POST action for fast single-request syncing when uploading
 *   multiple visits via the new Excel / CSV Upload feature.
 *
 * Update Log (2026-11-29 — v3.8.0):
 * - Added automatic column schema checks (ensureSheetColumns) for Medicines, Items, and
 *   Stock Transactions in doGet and doPost so existing Google Spreadsheets automatically
 *   receive form_strength (pack size e.g. 60ml, 100ml, 15g), current_stock, min_stock_alert,
 *   and stock ledger columns without manual header editing.
 * - Added 3-decimal fractional stock cell normalization in protectSheetTextCell for
 *   medicine_qty, item_qty, current_stock, min_stock_alert, change_qty, and balance_after
 *   so unit-aware fractional deductions for syrups, lotions, creams, ointments, and drops
 *   (e.g. 0.083 bottles, 0.033 tubes, 0.05 bottles) are saved cleanly in Google Sheets
 *   without floating-point noise.
 * - Synchronized header documentation comments for Medicines, Items, and Stock Transactions
 *   with exact SHEET_SCHEMAS column definitions.
 *
 * Update Log (2026-11-29 — v3.7.0):
 * - Expanded Google Drive clinical attachment archiving & retrieval (uploadOpdImage,
 *   uploadMedicalReportImage, uploadBillImage, and getDriveImage) to support PDF (.pdf)
 *   and Microsoft Word (.doc, .docx) documents alongside JPG, PNG, and WebP images.
 * - Validated allowed clinical file MIME types cleanly in saveDriveImageFile & readDriveImageAsBase64
 *   and included file_name metadata on getDriveImage responses.
 *
 * Update Log (2026-11-29 — v3.6.0):
 * - Hardened OPD slip & Student Medical Report Google Drive image uploads (uploadOpdImage,
 *   uploadMedicalReportImage, uploadBillImage): runs without waiting on Spreadsheet LockService
 *   or full-sheet schema scans so multi-page uploads never time out, wraps Drive link-sharing in
 *   try/catch for restricted Google Workspace domains, and supports JPG/PNG/WebP cleanly.
 * - Added getDriveImage POST action so the authenticated infirmary server can fetch archived
 *   Drive images even when school Workspace policy disables public link sharing.
 * - Added automatic column schema checks (ensureSheetColumns) for OPD, Medical Reports, and
 *   Bills tabs alongside Students, Measurements, and Visits so drive_file_id & image_url columns
 *   are always present on existing spreadsheets.
 *
 * Update Log (2026-11-28 — v3.5.0):
 * - Added hb_g_dl, temperature, and skin_problem columns to the Measurements tab and schema
 *   along with automatic schema upgrade (ensureMeasurementColumnsInSheet) so existing sheets
 *   receive the new Health Sheet columns cleanly without disturbing existing data.
 *
 * Update Log (2026-11-28 — v3.4.0):
 * - Added server & Google Sheets Settings persistence for custom visit presets
 *   (visit_presets & presets_updated_at keys) so custom presets work across devices
 *   and survive browser revisits / full backups.
 *
 * Update Log (2026-11-27 — v3.3.0):
 * - Added automatic Students tab schema upgrade (ensureStudentColumnsInSheet) so existing
 *   spreadsheets automatically receive the gr_number column without losing data.
 * - Added bulkUpdateStudentSheet batch action for the Excel-style Student Records Sheet
 *   (updates GR numbers, height & weight measurements, and medical conditions in one call).
 * - Upgraded syncFullDatabase to upsert Students, Measurements, and Health Profiles in place
 *   by ID so edited GR numbers, same-day measurements, and condition statuses stay synced.
 *
 * Spreadsheet Tabs & Exact Columns:
 * 1. Students:
 *    student_id, gr_number, full_name, section, roll_number, active_status, created_at, updated_at
 * 2. Visits:
 *    visit_id, student_id, student_name, class, roll_no, visit_datetime, shift_period,
 *    shift_overridden, reason, observations, action_taken, medicine_name, dosage,
 *    dosage_unit, route, administration_time, medicine_id, medicine_qty, item_id,
 *    item_name, item_qty, notes, recorded_by, created_at
 * 3. Measurements:
 *    measurement_id, student_id, measurement_date, height_cm, weight_kg, hb_g_dl, temperature, skin_problem, notes, updated_at
 * 4. Health Profiles:
 *    health_record_id, student_id, condition_or_note, status, date_recorded, last_reviewed
 * 5. Users (Staff login accounts — Admin only):
 *    username, password, role, display_name, badge_title, active_status
 * 6. Medicines (Infirmary Medicines Inventory):
 *    medicine_id, name, category, form_strength, unit, batch_number, expiry_date,
 *    current_stock, min_stock_alert, notes, updated_at
 * 7. Items (Infirmary Supplies & Equipment Inventory):
 *    item_id, name, category, unit, current_stock, min_stock_alert, notes, updated_at
 * 8. Stock Transactions (Inventory Audit Trail):
 *    txn_id, target_type, target_id, target_name, change_qty, balance_after, reason,
 *    reference_id, notes, recorded_by, created_at
 * 9. Bills (Infirmary Bills & Receipts — links to Google Drive photos):
 *    bill_id, bill_number, vendor_name, bill_date, category, total_amount,
 *    drive_file_id, image_url, notes, recorded_by, created_at
 * 10. Settings (Infirmary Configuration, e.g. School Hours Start & End):
 *    key, value, updated_at
 * 11. Doctor Visits (Weekly Visiting Physician Sessions):
 *    doctor_visit_id, visit_date, session_time, doctor_name, specialization, campus_notes, recorded_by, created_at
 * 12. Doctor Visit Cases (Students Seen During Weekly Doctor Visits):
 *    case_id, doctor_visit_id, student_id, student_name, section, roll_number, complaint, findings,
 *    prescription_or_advice, follow_up_needed, notes, recorded_by, created_at
 * 13. OPD (External Hospital / Clinic Referrals — links to Google Drive OPD slip photos):
 *    opd_id, student_id, student_name, section, roll_number, referral_datetime, hospital_or_clinic,
 *    doctor_name, reason, escort_or_parent, diagnosis_and_advice, follow_up_date, status,
 *    drive_file_id, image_url, notes, recorded_by, created_at
 * 14. Medical Camps (School Health & Screening Camps):
 *    camp_id, camp_title, camp_type, organizer, camp_date, target_classes, doctor_team, summary,
 *    recorded_by, created_at
 * 15. Camp Screenings (Individual Student Screening Findings):
 *    screening_id, camp_id, student_id, student_name, section, roll_number, findings,
 *    referral_needed, notes, recorded_by, created_at
 * 16. Annual Checkups (Yearly Physical Health Checkups per Academic Year):
 *    checkup_id, academic_year, student_id, student_name, section, roll_number, checkup_date,
 *    height_cm, weight_kg, bmi, vision_left, vision_right, dental_status, ent_notes,
 *    blood_group, hemoglobin, general_fitness, parent_referral, doctor_remarks, recorded_by, created_at
 * 17. Menstrual Log (Confidential — Nurse & Admin Only):
 *    menstrual_id, student_id, student_name, section, roll_number, cycle_start_date, cycle_end_date,
 *    flow_or_pain_notes, pads_issued, item_id, item_name, irregular_flag, private_notes, recorded_by, created_at
 * 18. Medical Reports (Student Lab Reports, Prescriptions & Scans — links to Google Drive photos):
 *    report_id, student_id, student_name, section, roll_number, report_date, report_title, category,
 *    hospital_or_lab, doctor_name, summary_notes, drive_file_id, image_url, recorded_by, created_at, updated_at
 * 19. Store Items (School Store Inventory Master — item_id primary key):
 *    item_id, sku, name, category, unit, current_stock, min_stock_alert, location, default_unit_cost,
 *    notes, active_status, updated_at
 * 20. Store Staff (Teachers & Staff Directory — staff_id primary key):
 *    staff_id, staff_code, full_name, department, designation, notes, active_status, created_at, updated_at
 * 21. Store Transactions (Store Stock Movement & Issue/Receive/Reversal Ledger):
 *    txn_id, slip_id, type, item_id, item_name, item_unit, change_qty, balance_after, unit_cost,
 *    line_total, staff_id, staff_name, department, vendor_name, bill_number, bill_id,
 *    reference_note, txn_datetime, recorded_by, reversed_by_txn_id, is_reversal, reverses_txn_id, created_at
 * 22. Store Bills (School Store Vendor Bills & Challans — links to Google Drive photos):
 *    bill_id, bill_number, vendor_name, bill_date, category, total_amount, payment_status, slip_id,
 *    drive_file_id, image_url, notes, recorded_by, created_at
 * 23. Store Settings (School Store Dropdown Lists & Currency Config):
 *    key, value, updated_at
 *
 * Notes:
 * - Classes use section names ONLY (e.g. Sparkle, Twinkle, Topaz, Sapphire) without grade numbers.
 * - Clinical & operational records are stored in plain readable text.
 * - Bill & OPD slip photos are saved to a Google Drive folder named "SVA Infirmary Documents"
 *   and linked via drive_file_id + image_url in the Bills and OPD tabs.
 * - Student Medical Report photos are saved inside "SVA Infirmary Documents / Student Medical Reports"
 *   and linked via drive_file_id + image_url in the Medical Reports tab.
 * - School Store Vendor Bill photos are saved inside "SVA Infirmary Documents / School Store Bills"
 *   and linked via drive_file_id + image_url in the Store Bills tab.
 */

const DRIVE_DOCS_FOLDER_NAME = 'SVA Infirmary Documents';
const DRIVE_MEDICAL_REPORTS_SUBFOLDER_NAME = 'Student Medical Reports';
const DRIVE_STORE_BILLS_SUBFOLDER_NAME = 'School Store Bills';

const PURGED_VISIT_IDS_MAP = {
  'VIS-2026-0001': true, 'VIS-2026-0002': true, 'VIS-2026-0003': true, 'VIS-2026-0004': true,
  'VIS-2026-0005': true, 'VIS-2026-0006': true, 'VIS-2026-0007': true, 'VIS-2026-0008': true,
  'VIS-2026-0009': true, 'VIS-2026-0010': true, 'VIS-2026-0011': true, 'VIS-2026-0012': true,
  'VIS-2026-0013': true, 'VIS-2026-0014': true, 'VIS-2026-0015': true, 'VIS-2026-0016': true,
  'VIS-2026-0017': true, 'VIS-2026-0018': true, 'VIS-2026-0019': true, 'VIS-2026-0020': true,
  'VIS-2026-0021': true, 'VIS-2026-0022': true, 'VIS-2026-0023': true, 'VIS-2026-0024': true,
  'VIS-2026-0025': true, 'VIS-2026-0026': true, 'VIS-2026-0027': true, 'VIS-2026-0028': true,
  'VIS-2026-0029': true, 'VIS-2026-0030': true, 'VIS-2026-0032': true, 'VIS-2026-0033': true,
  'VIS-2026-0035': true, 'VIS-2026-0087': true, 'VIS-2026-0093': true, 'VIS-2026-0094': true,
  'VIS-2026-0095': true, 'VIS-2026-0121': true, 'VIS-2026-0122': true, 'VIS-2026-0123': true,
  'VIS-2026-0124': true, 'VIS-2026-0125': true, 'VIS-2026-0126': true, 'VIS-2026-0127': true,
  'VIS-2026-0128': true, 'VIS-2026-0129': true, 'VIS-2026-0130': true, 'VIS-2026-0131': true,
  'VIS-2026-0132': true, 'VIS-2026-0133': true, 'VIS-2026-0134': true, 'VIS-2026-0135': true,
  'VIS-2026-0136': true, 'VIS-2026-0137': true, 'VIS-2026-0138': true, 'VIS-2026-0139': true,
  'VIS-2026-0140': true, 'VIS-2026-0141': true, 'VIS-2026-0142': true, 'VIS-2026-0143': true,
  'VIS-2026-0144': true, 'VIS-2026-0145': true, 'VIS-2026-0146': true, 'VIS-2026-0147': true,
  'VIS-2026-0148': true, 'VIS-2026-0149': true, 'VIS-2026-0150': true, 'VIS-2026-0151': true,
  'VIS-2026-0152': true, 'VIS-2026-0153': true, 'VIS-2026-0154': true, 'VIS-2026-0155': true,
  'VIS-2026-0156': true, 'VIS-2026-0157': true, 'VIS-2026-0158': true, 'VIS-2026-0159': true,
  'VIS-2026-0160': true, 'VIS-2026-0161': true, 'VIS-2026-0162': true, 'VIS-2026-0163': true,
  'VIS-2026-0164': true, 'VIS-2026-0165': true, 'VIS-2026-0166': true, 'VIS-2026-0167': true,
  'VIS-2026-0168': true, 'VIS-2026-0169': true, 'VIS-2026-0170': true, 'VIS-2026-0171': true,
  'VIS-2026-0172': true, 'VIS-2026-0173': true, 'VIS-2026-0174': true, 'VIS-2026-0196': true
};

const PURGED_STOCK_TXN_IDS_MAP = {
  'TXN-2026-0072': true, 'TXN-2026-0073': true, 'TXN-2026-0074': true, 'TXN-2026-0075': true,
  'TXN-2026-0076': true, 'TXN-2026-0077': true, 'TXN-2026-0078': true, 'TXN-2026-0079': true,
  'TXN-2026-0080': true, 'TXN-2026-0081': true, 'TXN-2026-0082': true, 'TXN-2026-0083': true,
  'TXN-2026-0084': true, 'TXN-2026-0085': true, 'TXN-2026-0086': true, 'TXN-2026-0087': true,
  'TXN-2026-0088': true, 'TXN-2026-0089': true, 'TXN-2026-0090': true
};

const SHEET_SCHEMAS = {
  'Students': [
    'student_id', 'gr_number', 'full_name', 'section', 'roll_number',
    'active_status', 'created_at', 'updated_at'
  ],
  'Visits': [
    'visit_id', 'student_id', 'student_name', 'class', 'roll_no',
    'visit_datetime', 'shift_period', 'shift_overridden', 'reason', 'observations',
    'action_taken', 'medicine_name', 'dosage', 'dosage_unit', 'route',
    'administration_time', 'medicine_id', 'medicine_qty', 'item_id', 'item_name',
    'item_qty', 'notes', 'recorded_by', 'created_at', 'updated_at'
  ],
  'Measurements': [
    'measurement_id', 'student_id', 'measurement_date',
    'height_cm', 'weight_kg', 'hb_g_dl', 'temperature', 'skin_problem', 'notes', 'updated_at'
  ],
  'Health Profiles': [
    'health_record_id', 'student_id', 'condition_or_note',
    'status', 'date_recorded', 'last_reviewed'
  ],
  'Users': [
    'username', 'password', 'role', 'display_name', 'badge_title', 'active_status'
  ],
  'Medicines': [
    'medicine_id', 'name', 'category', 'form_strength', 'unit',
    'batch_number', 'expiry_date', 'current_stock', 'min_stock_alert',
    'pack_size', 'pack_unit', 'open_remaining', 'notes', 'updated_at'
  ],
  'Items': [
    'item_id', 'name', 'category', 'unit', 'current_stock',
    'min_stock_alert', 'notes', 'updated_at'
  ],
  'Stock Transactions': [
    'txn_id', 'target_type', 'target_id', 'target_name', 'change_qty',
    'balance_after', 'reason', 'reference_id', 'notes', 'recorded_by', 'created_at'
  ],
  'Bills': [
    'bill_id', 'bill_number', 'vendor_name', 'bill_date', 'category',
    'total_amount', 'drive_file_id', 'image_url',
    'notes', 'recorded_by', 'created_at'
  ],
  'Settings': [
    'key', 'value', 'updated_at'
  ],
  'Doctor Visits': [
    'doctor_visit_id', 'visit_date', 'session_time', 'doctor_name',
    'specialization', 'campus_notes', 'recorded_by', 'created_at'
  ],
  'Doctor Visit Cases': [
    'case_id', 'doctor_visit_id', 'student_id', 'student_name', 'section', 'roll_number',
    'complaint', 'findings', 'prescription_or_advice', 'follow_up_needed',
    'notes', 'recorded_by', 'created_at'
  ],
  'OPD': [
    'opd_id', 'student_id', 'student_name', 'section', 'roll_number',
    'referral_datetime', 'hospital_or_clinic', 'doctor_name', 'reason',
    'escort_or_parent', 'diagnosis_and_advice', 'follow_up_date', 'status',
    'drive_file_id', 'image_url', 'notes', 'recorded_by', 'created_at'
  ],
  'Medical Camps': [
    'camp_id', 'camp_title', 'camp_type', 'organizer', 'camp_date',
    'target_classes', 'doctor_team', 'summary', 'recorded_by', 'created_at'
  ],
  'Camp Screenings': [
    'screening_id', 'camp_id', 'student_id', 'student_name', 'section', 'roll_number',
    'findings', 'referral_needed', 'notes', 'recorded_by', 'created_at'
  ],
  'Annual Checkups': [
    'checkup_id', 'academic_year', 'student_id', 'student_name', 'section', 'roll_number',
    'checkup_date', 'height_cm', 'weight_kg', 'bmi', 'vision_left', 'vision_right',
    'dental_status', 'ent_notes', 'blood_group', 'hemoglobin', 'general_fitness',
    'parent_referral', 'doctor_remarks', 'recorded_by', 'created_at'
  ],
  'Menstrual Log': [
    'menstrual_id', 'student_id', 'student_name', 'section', 'roll_number',
    'cycle_start_date', 'cycle_end_date', 'flow_or_pain_notes', 'pads_issued',
    'item_id', 'item_name', 'irregular_flag', 'private_notes', 'recorded_by', 'created_at'
  ],
  'Medical Reports': [
    'report_id', 'student_id', 'student_name', 'section', 'roll_number',
    'report_date', 'report_title', 'category', 'hospital_or_lab', 'doctor_name',
    'summary_notes', 'drive_file_id', 'image_url', 'recorded_by', 'created_at', 'updated_at'
  ],
  'Store Items': [
    'item_id', 'sku', 'name', 'category', 'unit', 'current_stock',
    'min_stock_alert', 'location', 'default_unit_cost', 'notes', 'active_status', 'updated_at'
  ],
  'Store Staff': [
    'staff_id', 'staff_code', 'full_name', 'department', 'designation',
    'notes', 'active_status', 'created_at', 'updated_at'
  ],
  'Store Transactions': [
    'txn_id', 'slip_id', 'type', 'item_id', 'item_name', 'item_unit',
    'change_qty', 'balance_after', 'unit_cost', 'line_total', 'staff_id', 'staff_name',
    'department', 'vendor_name', 'bill_number', 'bill_id', 'reference_note',
    'txn_datetime', 'recorded_by', 'reversed_by_txn_id', 'is_reversal', 'reverses_txn_id', 'created_at'
  ],
  'Store Bills': [
    'bill_id', 'bill_number', 'vendor_name', 'bill_date', 'category',
    'total_amount', 'payment_status', 'slip_id', 'drive_file_id', 'image_url',
    'notes', 'recorded_by', 'created_at'
  ],
  'Store Settings': [
    'key', 'value', 'updated_at'
  ]
};

/**
 * Run this function once in the Apps Script Editor to create any missing tabs
 * (safely preserves all existing tabs & data) and authorize Google Drive access.
 */
function setupSpreadsheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEET_SCHEMAS).forEach(function(tabName) {
    let sheet = ss.getSheetByName(tabName);
    if (!sheet) {
      sheet = ss.insertSheet(tabName);
    }
    const headers = SHEET_SCHEMAS[tabName];
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
  });
  return { status: 'ok', message: 'All 23 tabs (Infirmary + School Store) initialized.' };
}

/**
 * GET endpoint: returns all records from all Infirmary and School Store tabs.
 * Automatically backfills student IDs and ensures column schemas are up to date.
 */
function doGet(e) {
  try {
    setupSpreadsheet();
    ensureStudentColumnsInSheet();
    ensureMeasurementColumnsInSheet();
    ensureStudentIdsInSheet();
    ensureVisitColumnsInSheet();
    // v3.6.0–v3.11.0: Ensure inventory, store & attachment columns exist on existing sheets
    ensureSheetColumns('Medicines');
    ensureSheetColumns('Items');
    ensureSheetColumns('Stock Transactions');
    ensureSheetColumns('Bills');
    ensureSheetColumns('OPD');
    ensureSheetColumns('Medical Reports');
    ensureSheetColumns('Store Items');
    ensureSheetColumns('Store Staff');
    ensureSheetColumns('Store Transactions');
    ensureSheetColumns('Store Bills');
    const data = {
      status: 'ok',
      version: '3.11.0',
      updated_date: '2026-12-28',
      students: readSheetObjects('Students'),
      visits: readSheetObjects('Visits'),
      measurements: readSheetObjects('Measurements'),
      healthProfiles: readSheetObjects('Health Profiles'),
      users: readSheetObjects('Users'),
      medicines: readSheetObjects('Medicines'),
      items: readSheetObjects('Items'),
      stockTransactions: readSheetObjects('Stock Transactions'),
      bills: readSheetObjects('Bills'),
      doctorVisits: readSheetObjects('Doctor Visits'),
      doctorVisitCases: readSheetObjects('Doctor Visit Cases'),
      opdRecords: readSheetObjects('OPD'),
      medicalCamps: readSheetObjects('Medical Camps'),
      campScreenings: readSheetObjects('Camp Screenings'),
      annualCheckups: readSheetObjects('Annual Checkups'),
      menstrualLogs: readSheetObjects('Menstrual Log'),
      medicalReports: readSheetObjects('Medical Reports'),
      settings: readSettingsObject(),
      storeItems: readSheetObjects('Store Items'),
      storeStaff: readSheetObjects('Store Staff'),
      storeTransactions: readSheetObjects('Store Transactions'),
      storeBills: readSheetObjects('Store Bills'),
      storeSettings: readStoreSettingsObject()
    };
    return ContentService
      .createTextOutput(JSON.stringify(data))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return jsonError(err.message || 'Failed to read spreadsheet');
  }
}

function readSettingsObject() {
  const rows = readSheetObjects('Settings');
  const map = {};
  rows.forEach(function(r) {
    const k = String(r.key || '').trim();
    if (k) {
      map[k] = String(r.value || '').trim();
      if (r.updated_at && (!map.updated_at || String(r.updated_at) > map.updated_at)) {
        map.updated_at = String(r.updated_at);
      }
    }
  });
  let parsedPresets = [];
  if (map.visit_presets) {
    try {
      const candidate = JSON.parse(map.visit_presets);
      if (Array.isArray(candidate)) parsedPresets = candidate;
    } catch (e) {
      Logger.log('Failed to parse visit_presets setting JSON: ' + String(e));
    }
  }
  let parsedDropdownOptions = {};
  if (map.custom_dropdown_options) {
    try {
      const candidate = JSON.parse(map.custom_dropdown_options);
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        parsedDropdownOptions = candidate;
      }
    } catch (e) {
      Logger.log('Failed to parse custom_dropdown_options setting JSON: ' + String(e));
    }
  }
  return {
    school_hours_start: map.school_hours_start || '07:30',
    school_hours_end: map.school_hours_end || '15:30',
    custom_visit_presets: parsedPresets,
    has_visit_presets: Object.prototype.hasOwnProperty.call(map, 'visit_presets'),
    presets_updated_at: map.presets_updated_at || '',
    custom_dropdown_options: parsedDropdownOptions,
    has_dropdown_options: Object.prototype.hasOwnProperty.call(map, 'custom_dropdown_options'),
    dropdown_options_updated_at: map.dropdown_options_updated_at || '',
    updated_at: map.updated_at || ''
  };
}

function upsertSettingKey(key, value, updatedAt) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Settings');
  if (!sheet) return;
  const ts = updatedAt || new Date().toISOString();
  const rawVal = String(value || '').trim();
  const safeVal = /^\d{1,2}:\d{2}$/.test(rawVal) ? "'" + rawVal : rawVal;
  if (sheet.getLastRow() >= 2) {
    const range = sheet.getDataRange();
    const values = range.getValues();
    const headers = values[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
    const keyIdx = headers.indexOf('key');
    const valIdx = headers.indexOf('value');
    const updIdx = headers.indexOf('updated_at');
    for (let r = 1; r < values.length; r++) {
      if (String(values[r][keyIdx] || '').trim() === key) {
        if (valIdx !== -1) values[r][valIdx] = safeVal;
        if (updIdx !== -1) values[r][updIdx] = ts;
        range.setValues(values);
        return;
      }
    }
  }
  appendRowBySchema('Settings', { key: key, value: safeVal, updated_at: ts });
}

function readStoreSettingsObject() {
  const rows = readSheetObjects('Store Settings');
  const map = {};
  rows.forEach(function(r) {
    const k = String(r.key || '').trim();
    if (k) {
      map[k] = String(r.value || '').trim();
      if (r.updated_at && (!map.updated_at || String(r.updated_at) > map.updated_at)) {
        map.updated_at = String(r.updated_at);
      }
    }
  });
  function parseList(raw) {
    if (!raw) return undefined;
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : undefined;
    } catch (e) {
      return undefined;
    }
  }
  return {
    categories: parseList(map.categories),
    units: parseList(map.units),
    departments: parseList(map.departments),
    locations: parseList(map.locations),
    staff_names: parseList(map.staff_names),
    vendor_names: parseList(map.vendor_names),
    currency_symbol: map.currency_symbol || '₹',
    updated_at: map.updated_at || ''
  };
}

function upsertStoreSettingKey(key, value, updatedAt) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Store Settings');
  if (!sheet) return;
  const ts = updatedAt || new Date().toISOString();
  const safeVal = String(value || '').trim();
  if (sheet.getLastRow() >= 2) {
    const range = sheet.getDataRange();
    const values = range.getValues();
    const headers = values[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
    const keyIdx = headers.indexOf('key');
    const valIdx = headers.indexOf('value');
    const updIdx = headers.indexOf('updated_at');
    for (let r = 1; r < values.length; r++) {
      if (String(values[r][keyIdx] || '').trim() === key) {
        if (valIdx !== -1) values[r][valIdx] = safeVal;
        if (updIdx !== -1) values[r][updIdx] = ts;
        range.setValues(values);
        return;
      }
    }
  }
  appendRowBySchema('Store Settings', { key: key, value: safeVal, updated_at: ts });
}

function applyStoreSettingsToSheet(storeSettings, updatedAt) {
  if (!storeSettings || typeof storeSettings !== 'object') return;
  const ts = updatedAt || storeSettings.updated_at || new Date().toISOString();
  const listKeys = ['categories', 'units', 'departments', 'locations', 'staff_names', 'vendor_names'];
  listKeys.forEach(function(k) {
    if (Array.isArray(storeSettings[k])) {
      upsertStoreSettingKey(k, JSON.stringify(storeSettings[k]), ts);
    }
  });
  if (storeSettings.currency_symbol) {
    upsertStoreSettingKey('currency_symbol', String(storeSettings.currency_symbol), ts);
  }
}

/**
 * Automatically ensures any sheet tab header contains all columns defined in SHEET_SCHEMAS
 * without disturbing existing rows or column order.
 * Version 3.6.0 (2026-11-29)
 */
function ensureSheetColumns(tabName) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(tabName);
  if (!sheet || sheet.getLastRow() < 1) return;

  const lastCol = Math.max(1, sheet.getLastColumn());
  const headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const headersLower = headerRow.map(function(h) {
    return String(h || '').trim().toLowerCase().replace(/[\s._-]+/g, '_');
  });
  const requiredCols = SHEET_SCHEMAS[tabName] || [];
  const missingCols = requiredCols.filter(function(col) {
    return headersLower.indexOf(col) === -1;
  });
  if (missingCols.length > 0) {
    const startCol = lastCol + 1;
    sheet.getRange(1, startCol, 1, missingCols.length).setValues([missingCols]);
    sheet.getRange(1, startCol, 1, missingCols.length).setFontWeight('bold');
  }
}

/**
 * Automatically ensures the Students sheet header contains any newer columns
 * (such as gr_number added for the Student Records Sheet) without disturbing existing rows.
 * Updated: 2026-11-29 (v3.6.0)
 */
function ensureStudentColumnsInSheet() {
  ensureSheetColumns('Students');
}

/**
 * Automatically ensures the Measurements sheet header contains newer Health Sheet columns
 * (hb_g_dl, temperature, skin_problem) without disturbing existing rows.
 * Updated: 2026-11-29 (v3.6.0)
 */
function ensureMeasurementColumnsInSheet() {
  ensureSheetColumns('Measurements');
}

/**
 * Automatically backfills missing student_id, section, roll_number, and active_status
 * when a teacher or staff member pastes student names directly into the Students tab.
 */
function ensureStudentIdsInSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Students');
  if (!sheet || sheet.getLastRow() < 2) return;
  const range = sheet.getDataRange();
  const values = range.getValues();
  const headers = values[0];
  const idIdx = headers.indexOf('student_id');
  const nameIdx = headers.indexOf('full_name');
  const secIdx = headers.indexOf('section');
  const rollIdx = headers.indexOf('roll_number');
  const statusIdx = headers.indexOf('active_status');
  const createdIdx = headers.indexOf('created_at');
  const updatedIdx = headers.indexOf('updated_at');
  if (idIdx === -1 || nameIdx === -1) return;

  let maxSeq = 0;
  for (let r = 1; r < values.length; r++) {
    const rawId = String(values[r][idIdx] || '').trim();
    const m = rawId.match(/^STU-\d{4}-(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxSeq) maxSeq = n;
    }
  }

  let modified = false;
  const nowIso = new Date().toISOString();
  for (let r = 1; r < values.length; r++) {
    const nameVal = String(values[r][nameIdx] || '').trim();
    if (!nameVal) continue;
    if (!String(values[r][idIdx] || '').trim()) {
      maxSeq++;
      const seqStr = ('0000' + maxSeq).slice(-4);
      values[r][idIdx] = 'STU-2026-' + seqStr;
      modified = true;
    }
    if (secIdx !== -1) {
      const rawSec = String(values[r][secIdx] || '').trim();
      const cleanedSec = sanitizeSectionNameOnly(rawSec);
      if (!cleanedSec) {
        values[r][secIdx] = 'Sparkle';
        modified = true;
      } else if (cleanedSec !== rawSec) {
        values[r][secIdx] = cleanedSec;
        modified = true;
      }
    }
    if (rollIdx !== -1 && !String(values[r][rollIdx] || '').trim()) {
      values[r][rollIdx] = ('0' + r).slice(-2);
      modified = true;
    }
    if (statusIdx !== -1 && !String(values[r][statusIdx] || '').trim()) {
      values[r][statusIdx] = 'Active';
      modified = true;
    }
    if (createdIdx !== -1 && !String(values[r][createdIdx] || '').trim()) {
      values[r][createdIdx] = nowIso;
      modified = true;
    }
    if (updatedIdx !== -1 && !String(values[r][updatedIdx] || '').trim()) {
      values[r][updatedIdx] = nowIso;
      modified = true;
    }
  }

  if (modified) {
    range.setValues(values);
  }
}

/**
 * Normalizes class section names so grade numbers are never stored (section name only).
 */
function sanitizeSectionNameOnly(raw) {
  let cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  cleaned = cleaned
    .replace(/\b(?:class|grade|std|standard)\b/gi, ' ')
    .replace(/\b\d+(?:st|nd|rd|th)?\b/gi, ' ')
    .replace(/[•·\-_/|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned
    .split(' ')
    .map(function(part) {
      return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    })
    .join(' ');
}

/**
 * Automatically upgrades existing Visits sheet with student_name/class/roll_no
 * and appends any newly added Phase 1 columns (shift_period, inventory linkage) safely.
 */
function ensureVisitColumnsInSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Visits');
  if (!sheet || sheet.getLastRow() < 1) return;

  let lastCol = Math.max(1, sheet.getLastColumn());
  let headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  let headersLower = headerRow.map(function(h) {
    return String(h || '').trim().toLowerCase();
  });

  const hasName = headersLower.indexOf('student_name') !== -1 ||
    headersLower.indexOf('student name') !== -1 ||
    headersLower.indexOf('full_name') !== -1;
  const hasClass = headersLower.indexOf('class') !== -1 ||
    headersLower.indexOf('section') !== -1;
  const hasRoll = headersLower.indexOf('roll_no') !== -1 ||
    headersLower.indexOf('roll no') !== -1 ||
    headersLower.indexOf('roll_number') !== -1 ||
    headersLower.indexOf('roll no.') !== -1;

  if (!hasName || !hasClass || !hasRoll) {
    const stuIdIdx = headersLower.indexOf('student_id');
    const insertAfterCol = stuIdIdx !== -1 ? stuIdIdx + 1 : 2;

    sheet.insertColumnsAfter(insertAfterCol, 3);
    sheet.getRange(1, insertAfterCol + 1, 1, 3).setValues([['student_name', 'class', 'roll_no']]);
    sheet.getRange(1, insertAfterCol + 1, 1, 3).setFontWeight('bold');

    const studentsSheet = ss.getSheetByName('Students');
    if (studentsSheet && studentsSheet.getLastRow() >= 2 && sheet.getLastRow() >= 2) {
      const stuValues = studentsSheet.getDataRange().getValues();
      const sHeaders = stuValues[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
      const sIdIdx = sHeaders.indexOf('student_id');
      const sNameIdx = sHeaders.indexOf('full_name') !== -1 ? sHeaders.indexOf('full_name') : sHeaders.indexOf('student_name');
      const sSecIdx = sHeaders.indexOf('section') !== -1 ? sHeaders.indexOf('section') : sHeaders.indexOf('class');
      const sRollIdx = sHeaders.indexOf('roll_number') !== -1 ? sHeaders.indexOf('roll_number') : sHeaders.indexOf('roll_no');

      const studentMap = {};
      for (let i = 1; i < stuValues.length; i++) {
        const sid = String(stuValues[i][sIdIdx] || '').trim();
        if (sid) {
          studentMap[sid] = {
            name: String(stuValues[i][sNameIdx] || ''),
            sec: String(stuValues[i][sSecIdx] || ''),
            roll: String(stuValues[i][sRollIdx] || '')
          };
        }
      }

      const numRows = sheet.getLastRow() - 1;
      const idColValues = sheet.getRange(2, stuIdIdx + 1, numRows, 1).getValues();
      const backfillData = [];
      for (let r = 0; r < numRows; r++) {
        const sid = String(idColValues[r][0] || '').trim();
        const sInfo = studentMap[sid] || { name: '', sec: '', roll: '' };
        backfillData.push([sInfo.name, sInfo.sec, sInfo.roll]);
      }
      sheet.getRange(2, insertAfterCol + 1, numRows, 3).setValues(backfillData);
    }

    lastCol = Math.max(1, sheet.getLastColumn());
    headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    headersLower = headerRow.map(function(h) {
      return String(h || '').trim().toLowerCase();
    });
  }

  // Safely append any missing Phase 1 optional columns at the right end of Visits
  const extraVisitCols = [
    'shift_period', 'shift_overridden', 'medicine_id', 'medicine_qty',
    'item_id', 'item_name', 'item_qty', 'updated_at'
  ];
  const missingCols = extraVisitCols.filter(function(col) {
    return headersLower.indexOf(col) === -1;
  });
  if (missingCols.length > 0) {
    sheet.getRange(1, lastCol + 1, 1, missingCols.length).setValues([missingCols]);
    sheet.getRange(1, lastCol + 1, 1, missingCols.length).setFontWeight('bold');
  }
}

/**
 * Looks up student details from the Students sheet by student_id.
 */
function lookupStudentInfo(studentId) {
  if (!studentId) return { name: '', sec: '', roll: '' };
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Students');
  if (!sheet || sheet.getLastRow() < 2) return { name: '', sec: '', roll: '' };

  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
  const idIdx = headers.indexOf('student_id');
  const nameIdx = headers.indexOf('full_name') !== -1 ? headers.indexOf('full_name') : headers.indexOf('student_name');
  const secIdx = headers.indexOf('section') !== -1 ? headers.indexOf('section') : headers.indexOf('class');
  const rollIdx = headers.indexOf('roll_number') !== -1 ? headers.indexOf('roll_number') : headers.indexOf('roll_no');

  for (let r = 1; r < values.length; r++) {
    if (String(values[r][idIdx] || '').trim() === String(studentId).trim()) {
      return {
        name: String(values[r][nameIdx] || ''),
        sec: String(values[r][secIdx] || ''),
        roll: String(values[r][rollIdx] || '')
      };
    }
  }
  return { name: '', sec: '', roll: '' };
}

/**
 * Gets or creates the Google Drive folder used for storing uploaded bill/OPD photos.
 */
function getOrCreateDocumentsFolder() {
  const folders = DriveApp.getFoldersByName(DRIVE_DOCS_FOLDER_NAME);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(DRIVE_DOCS_FOLDER_NAME);
}

/**
 * Gets or creates the dedicated subfolder inside "SVA Infirmary Documents"
 * for student medical report images.
 */
function getOrCreateMedicalReportsFolder() {
  const root = getOrCreateDocumentsFolder();
  const subFolders = root.getFoldersByName(DRIVE_MEDICAL_REPORTS_SUBFOLDER_NAME);
  if (subFolders.hasNext()) {
    return subFolders.next();
  }
  return root.createFolder(DRIVE_MEDICAL_REPORTS_SUBFOLDER_NAME);
}

/**
 * Gets or creates the dedicated subfolder inside "SVA Infirmary Documents"
 * for School Store vendor bill & challan images.
 */
function getOrCreateStoreBillsFolder() {
  const root = getOrCreateDocumentsFolder();
  const subFolders = root.getFoldersByName(DRIVE_STORE_BILLS_SUBFOLDER_NAME);
  if (subFolders.hasNext()) {
    return subFolders.next();
  }
  return root.createFolder(DRIVE_STORE_BILLS_SUBFOLDER_NAME);
}

/**
 * Saves a base64 / data-URL clinical attachment (Image, PDF, or Word doc) into the target Google Drive folder.
 * Version 3.7.0 (2026-11-29):
 * - Supports JPG, PNG, WebP, PDF (.pdf), and Microsoft Word (.doc, .docx).
 * - Wraps public link sharing in try/catch so restricted Google Workspace domains
 *   still archive the file cleanly and return drive_file_id + image_url.
 */
function saveDriveImageFile(folder, payload, defaultPrefix) {
  let mimeType = String(payload.mimeType || '').trim().toLowerCase();
  let base64Body = String(payload.base64Data || '').trim();
  if (!base64Body && payload.image_data_url) {
    const rawDataUrl = String(payload.image_data_url || '').trim();
    const match = rawDataUrl.match(/^data:([^;]+);base64,(.+)$/i);
    if (match) {
      mimeType = match[1].trim().toLowerCase();
      base64Body = match[2];
    } else {
      base64Body = rawDataUrl;
    }
  }
  if (!base64Body) {
    return jsonError('Missing base64Data or image_data_url for attachment upload.');
  }

  const rawFilename = String(payload.filename || '').trim();
  if (!mimeType || mimeType === 'application/octet-stream') {
    const lowerName = rawFilename.toLowerCase();
    if (lowerName.endsWith('.pdf')) mimeType = 'application/pdf';
    else if (lowerName.endsWith('.docx')) mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    else if (lowerName.endsWith('.doc')) mimeType = 'application/msword';
    else if (lowerName.endsWith('.png')) mimeType = 'image/png';
    else if (lowerName.endsWith('.webp')) mimeType = 'image/webp';
    else mimeType = 'image/jpeg';
  }

  const allowedMimes = {
    'image/jpeg': { ext: 'jpg', mime: 'image/jpeg' },
    'image/jpg': { ext: 'jpg', mime: 'image/jpeg' },
    'image/png': { ext: 'png', mime: 'image/png' },
    'image/webp': { ext: 'webp', mime: 'image/webp' },
    'application/pdf': { ext: 'pdf', mime: 'application/pdf' },
    'application/msword': { ext: 'doc', mime: 'application/msword' },
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
      ext: 'docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    }
  };
  const spec = allowedMimes[mimeType];
  if (!spec) {
    return jsonError('Unsupported clinical attachment MIME type: ' + mimeType);
  }
  const ext = spec.ext;
  const normalizedMime = spec.mime;
  const fallbackName = defaultPrefix + '_' + new Date().getTime() + '.' + ext;
  let safeName = (rawFilename || fallbackName).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!safeName.toLowerCase().endsWith('.' + ext)) {
    safeName = safeName.replace(/\.[^.]+$/, '') + '.' + ext;
  }

  const bytes = Utilities.base64Decode(base64Body);
  if (!bytes || bytes.length === 0) {
    return jsonError('Decoded attachment payload was empty.');
  }
  const blob = Utilities.newBlob(bytes, normalizedMime, safeName);
  const file = folder.createFile(blob);
  let sharedPublicly = false;
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    sharedPublicly = true;
  } catch (shareErr) {
    // Google Workspace for Education domains may restrict ANYONE_WITH_LINK sharing.
    // The file is still archived safely in Drive and served via getDriveImage.
    sharedPublicly = false;
  }
  const fileId = file.getId();
  const viewUrl = 'https://drive.google.com/uc?export=view&id=' + fileId;
  return jsonSuccess({
    drive_file_id: fileId,
    image_url: viewUrl,
    web_view_url: file.getUrl(),
    file_name: safeName,
    mime_type: normalizedMime,
    shared_publicly: sharedPublicly
  });
}

/**
 * Reads an archived Google Drive clinical attachment (Image, PDF, or Word doc) by file_id as base64
 * for the authenticated infirmary server proxy (enables reliable viewing even on restricted Workspace domains).
 * Version 3.7.0 (2026-11-29)
 */
function readDriveImageAsBase64(fileId) {
  const cleanId = String(fileId || '').trim();
  if (!/^[a-zA-Z0-9_-]{10,120}$/.test(cleanId)) {
    return jsonError('Invalid Google Drive file_id.');
  }
  const file = DriveApp.getFileById(cleanId);
  const blob = file.getBlob();
  const fileName = String(file.getName() || '');
  let mimeType = String(blob.getContentType() || 'image/jpeg').split(';')[0].trim().toLowerCase();
  if (mimeType === 'application/x-pdf' || mimeType === 'application/acrobat' || mimeType === 'text/pdf') {
    mimeType = 'application/pdf';
  } else if (mimeType === 'application/x-msword' || mimeType === 'application/vnd.ms-word') {
    mimeType = 'application/msword';
  } else if (!mimeType || mimeType === 'application/octet-stream') {
    const lowerName = fileName.toLowerCase();
    if (lowerName.endsWith('.pdf')) mimeType = 'application/pdf';
    else if (lowerName.endsWith('.docx')) mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    else if (lowerName.endsWith('.doc')) mimeType = 'application/msword';
    else if (lowerName.endsWith('.png')) mimeType = 'image/png';
    else if (lowerName.endsWith('.webp')) mimeType = 'image/webp';
  }
  const isAllowed =
    mimeType.indexOf('image/') === 0 ||
    mimeType === 'application/pdf' ||
    mimeType === 'application/msword' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (!isAllowed) {
    return jsonError('Requested Drive file is not an allowed clinical image, PDF, or Word document.');
  }
  const bytes = blob.getBytes();
  if (!bytes || bytes.length === 0 || bytes.length > 8 * 1024 * 1024) {
    return jsonError('Attachment file is empty or exceeds the 8MB limit.');
  }
  return jsonSuccess({
    file_id: cleanId,
    file_name: file.getName(),
    mimeType: mimeType,
    base64Data: Utilities.base64Encode(bytes)
  });
}

/**
 * Upserts a single record by primary ID column on any sheet tab.
 */
function upsertRowById(tabName, idField, recordObj) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(tabName);
  if (!sheet || !recordObj || !recordObj[idField]) return false;

  const targetId = String(recordObj[idField]).trim();
  if (sheet.getLastRow() >= 2) {
    const range = sheet.getDataRange();
    const values = range.getValues();
    const headers = values[0];
    const headersLower = headers.map(function(h) {
      return String(h || '').trim().toLowerCase().replace(/[\s._-]+/g, '_');
    });
    const idIdx = headersLower.indexOf(idField);
    if (idIdx !== -1) {
      for (let r = 1; r < values.length; r++) {
        if (String(values[r][idIdx] || '').trim() === targetId) {
          for (let c = 0; c < headers.length; c++) {
            const rawKey = String(headers[c] || '').trim();
            const key = headersLower[c];
            if (recordObj[rawKey] !== undefined && recordObj[rawKey] !== null) {
              values[r][c] = protectSheetTextCell(key, recordObj[rawKey]);
            } else if (recordObj[key] !== undefined && recordObj[key] !== null) {
              values[r][c] = protectSheetTextCell(key, recordObj[key]);
            } else if (key === 'student_name' || key === 'full_name' || key === 'name') {
              const fallbackName = recordObj.student_name || recordObj.full_name || recordObj.name;
              if (fallbackName !== undefined && fallbackName !== null) values[r][c] = fallbackName;
            } else if (key === 'class' || key === 'section') {
              const fallbackSec = recordObj.class || recordObj.section;
              if (fallbackSec !== undefined && fallbackSec !== null) values[r][c] = fallbackSec;
            } else if (key === 'roll_no' || key === 'roll_number' || key === 'roll') {
              const fallbackRoll = recordObj.roll_no || recordObj.roll_number;
              if (fallbackRoll !== undefined && fallbackRoll !== null) values[r][c] = protectSheetTextCell(key, fallbackRoll);
            }
          }
          range.setValues(values);
          return true;
        }
      }
    }
  }
  appendRowBySchema(tabName, recordObj);
  return false;
}

/**
 * Deletes matching row(s) by primary ID column on any sheet tab.
 */
function deleteRowById(tabName, idField, targetIdVal) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(tabName);
  const targetId = String(targetIdVal || '').trim();
  if (!sheet || !targetId || sheet.getLastRow() < 2) return false;
  const values = sheet.getDataRange().getValues();
  const headersLower = values[0].map(function(h) {
    return String(h || '').trim().toLowerCase().replace(/[\s._-]+/g, '_');
  });
  const idIdx = headersLower.indexOf(idField);
  if (idIdx === -1) return false;
  for (let r = values.length - 1; r >= 1; r--) {
    if (String(values[r][idIdx] || '').trim() === targetId) {
      sheet.deleteRow(r + 1);
      return true;
    }
  }
  return false;
}

/**
 * Deletes ALL matching rows by a foreign-key or field column (used for cascade deletes).
 */
function deleteRowsByField(tabName, fieldName, targetVal) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(tabName);
  const target = String(targetVal || '').trim();
  if (!sheet || !target || sheet.getLastRow() < 2) return 0;
  const values = sheet.getDataRange().getValues();
  const headersLower = values[0].map(function(h) {
    return String(h || '').trim().toLowerCase().replace(/[\s._-]+/g, '_');
  });
  const colIdx = headersLower.indexOf(fieldName);
  if (colIdx === -1) return 0;
  let removed = 0;
  for (let r = values.length - 1; r >= 1; r--) {
    if (String(values[r][colIdx] || '').trim() === target) {
      sheet.deleteRow(r + 1);
      removed++;
    }
  }
  return removed;
}

/**
 * Physically removes any rows whose primary ID (or optional reference column) is in a purged ID map.
 * Used during syncFullDatabase & purgeDeletedRecords to keep the Google Sheet clean of test entries
 * and removed 25 Nov photo-upload entries in a single batch write.
 */
function purgeSheetRowsByIds(tabName, idField, purgedMap, refField, refPurgedMap) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(tabName);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const lastRow = sheet.getLastRow();
  const lastCol = Math.max(1, sheet.getLastColumn());
  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headersLower = values[0].map(function(h) {
    return String(h || '').trim().toLowerCase().replace(/[\s._-]+/g, '_');
  });
  const idIdx = headersLower.indexOf(idField);
  const refIdx = refField ? headersLower.indexOf(refField) : -1;
  if (idIdx === -1 && refIdx === -1) return 0;

  const keptRows = [values[0]];
  let removedCount = 0;
  for (let r = 1; r < values.length; r++) {
    const idVal = idIdx !== -1 ? String(values[r][idIdx] || '').trim() : '';
    const refVal = refIdx !== -1 ? String(values[r][refIdx] || '').trim() : '';
    const shouldPurge =
      (idVal && purgedMap && purgedMap[idVal]) ||
      (refVal && refPurgedMap && refPurgedMap[refVal]);
    if (shouldPurge) {
      removedCount++;
    } else {
      keptRows.push(values[r]);
    }
  }

  if (removedCount > 0) {
    sheet.getRange(1, 1, keptRows.length, lastCol).setValues(keptRows);
    if (lastRow > keptRows.length) {
      sheet.deleteRows(keptRows.length + 1, lastRow - keptRows.length);
    }
  }
  return removedCount;
}

/**
 * POST endpoint: handles clinical, inventory, bills, settings, Drive upload, and backup sync actions.
 * Version 3.6.0 (2026-11-29):
 * - Handles Google Drive image reads/uploads without contending on the Spreadsheet write lock
 *   or scanning all 18 Sheet tabs, making multi-page OPD & Medical Report uploads fast and reliable.
 * - Uses LockService to safely handle simultaneous Spreadsheet row mutations.
 */
function doPost(e) {
  let payload;
  try {
    payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (parseErr) {
    return jsonError('Invalid JSON request payload.');
  }
  const action = payload.action;

  // v3.6.0 (2026-11-29): Pure Google Drive image actions run without Spreadsheet LockService contention
  if (action === 'getDriveImage') {
    try {
      return readDriveImageAsBase64(payload.file_id || payload.drive_file_id);
    } catch (driveReadErr) {
      return jsonError(driveReadErr.message || 'Unable to read image from Google Drive.');
    }
  }

  if (action === 'uploadBillImage') {
    try {
      const folder = getOrCreateDocumentsFolder();
      return saveDriveImageFile(folder, payload, 'bill');
    } catch (billImgErr) {
      return jsonError(billImgErr.message || 'Failed to archive bill image in Google Drive.');
    }
  }

  if (action === 'uploadOpdImage') {
    try {
      const folder = getOrCreateDocumentsFolder();
      return saveDriveImageFile(folder, payload, 'opd_slip');
    } catch (opdImgErr) {
      return jsonError(opdImgErr.message || 'Failed to archive OPD slip image in Google Drive.');
    }
  }

  if (action === 'uploadMedicalReportImage') {
    try {
      const folder = getOrCreateMedicalReportsFolder();
      return saveDriveImageFile(folder, payload, 'medical_report');
    } catch (rptImgErr) {
      return jsonError(rptImgErr.message || 'Failed to archive medical report image in Google Drive.');
    }
  }

  if (action === 'uploadStoreBillImage') {
    try {
      const folder = getOrCreateStoreBillsFolder();
      return saveDriveImageFile(folder, payload, 'store_bill');
    } catch (storeImgErr) {
      return jsonError(storeImgErr.message || 'Failed to archive store bill image in Google Drive.');
    }
  }

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    setupSpreadsheet();
    ensureStudentColumnsInSheet();
    ensureMeasurementColumnsInSheet();
    ensureVisitColumnsInSheet();
    ensureSheetColumns('Medicines');
    ensureSheetColumns('Items');
    ensureSheetColumns('Stock Transactions');
    ensureSheetColumns('Bills');
    ensureSheetColumns('OPD');
    ensureSheetColumns('Medical Reports');
    ensureSheetColumns('Store Items');
    ensureSheetColumns('Store Staff');
    ensureSheetColumns('Store Transactions');
    ensureSheetColumns('Store Bills');

    if (action === 'createVisit') {
      const v = payload.visit;
      if (!v || !v.visit_id || !v.student_id || !v.visit_datetime || !v.reason || !v.action_taken) {
        return jsonError('Missing required visit fields on server validation.');
      }
      const existingVisits = readSheetObjects('Visits');
      const duplicate = existingVisits.some(function(row) {
        return String(row.visit_id) === String(v.visit_id);
      });
      if (duplicate) {
        return jsonSuccess({ visit_id: v.visit_id, deduplicated: true });
      }

      if (!v.student_name || !v.class || !v.roll_no) {
        const sInfo = lookupStudentInfo(v.student_id);
        if (!v.student_name) v.student_name = sInfo.name;
        if (!v.full_name) v.full_name = sInfo.name;
        if (!v.class) v.class = sInfo.sec;
        if (!v.section) v.section = sInfo.sec;
        if (!v.roll_no) v.roll_no = sInfo.roll;
        if (!v.roll_number) v.roll_number = sInfo.roll;
      }

      upsertRowById('Visits', 'visit_id', v);
      return jsonSuccess({ visit_id: v.visit_id });
    }

    if (action === 'updateVisit') {
      const v = payload.visit;
      if (!v || !v.visit_id) {
        return jsonError('Missing required visit_id for updateVisit.');
      }
      if (!v.student_name || !v.class || !v.roll_no) {
        const sInfo = lookupStudentInfo(v.student_id);
        if (!v.student_name) v.student_name = sInfo.name;
        if (!v.full_name) v.full_name = sInfo.name;
        if (!v.class) v.class = sInfo.sec;
        if (!v.section) v.section = sInfo.sec;
        if (!v.roll_no) v.roll_no = sInfo.roll;
        if (!v.roll_number) v.roll_number = sInfo.roll;
      }
      const updated = upsertRowById('Visits', 'visit_id', v);
      return jsonSuccess({ visit_id: v.visit_id, updated: updated });
    }

    if (action === 'addMeasurement') {
      const m = payload.measurement;
      if (!m || !m.measurement_id || !m.student_id || !m.measurement_date) {
        return jsonError('Missing required measurement fields.');
      }
      upsertRowById('Measurements', 'measurement_id', m);
      return jsonSuccess({ measurement_id: m.measurement_id });
    }

    if (action === 'addHealthProfile') {
      const h = payload.healthProfile;
      if (!h || !h.health_record_id || !h.student_id || !h.condition_or_note) {
        return jsonError('Missing required health profile fields.');
      }
      upsertRowById('Health Profiles', 'health_record_id', h);
      return jsonSuccess({ health_record_id: h.health_record_id });
    }

    if (action === 'deleteHealthProfile') {
      const recordId = String(payload.health_record_id || '').trim();
      if (!recordId) {
        return jsonError('Missing health_record_id for deletion.');
      }
      const deleted = deleteRowById('Health Profiles', 'health_record_id', recordId);
      return jsonSuccess({ health_record_id: recordId, deleted: deleted });
    }

    if (action === 'createClass') {
      const cleanClass = sanitizeSectionNameOnly(payload.className) || String(payload.className || '').trim();
      if (!cleanClass) {
        return jsonError('Missing className.');
      }
      return jsonSuccess({ className: cleanClass, recorded: true });
    }

    if (action === 'createStudent') {
      const s = payload.student;
      if (!s || !s.student_id || !s.full_name || !s.section || !s.roll_number) {
        return jsonError('Missing required student fields.');
      }
      s.section = sanitizeSectionNameOnly(s.section) || String(s.section).trim();
      upsertRowById('Students', 'student_id', s);
      return jsonSuccess({ student_id: s.student_id });
    }

    if (action === 'updateStudent') {
      const s = payload.student;
      if (!s || !s.student_id) {
        return jsonError('Missing student_id for update.');
      }
      const cleanSection = sanitizeSectionNameOnly(s.section) || String(s.section || '').trim();
      s.section = cleanSection;
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const sheet = ss.getSheetByName('Students');
      let updatedExisting = false;
      if (sheet && sheet.getLastRow() >= 2) {
        const range = sheet.getDataRange();
        const values = range.getValues();
        const headers = values[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
        const idIdx = headers.indexOf('student_id');
        for (let r = 1; r < values.length; r++) {
          if (String(values[r][idIdx] || '').trim() === String(s.student_id).trim()) {
            const setIfExists = function(colName, val) {
              const idx = headers.indexOf(colName);
              if (idx !== -1 && val !== undefined) values[r][idx] = val;
            };
            setIfExists('gr_number', protectSheetTextCell('gr_number', s.gr_number));
            setIfExists('full_name', s.full_name);
            setIfExists('section', cleanSection);
            setIfExists('roll_number', protectSheetTextCell('roll_number', s.roll_number));
            setIfExists('active_status', s.active_status || 'Active');
            setIfExists('updated_at', s.updated_at || new Date().toISOString());
            range.setValues(values);
            updatedExisting = true;
            break;
          }
        }
      }
      if (!updatedExisting) {
        appendRowBySchema('Students', s);
      }

      const studentLinkedTabs = [
        'Visits',
        'Doctor Visit Cases',
        'OPD',
        'Camp Screenings',
        'Annual Checkups',
        'Menstrual Log',
        'Medical Reports'
      ];
      studentLinkedTabs.forEach(function(tabName) {
        const linkedSheet = ss.getSheetByName(tabName);
        if (!linkedSheet || linkedSheet.getLastRow() < 2) return;
        const lRange = linkedSheet.getDataRange();
        const lValues = lRange.getValues();
        const lHeaders = lValues[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
        const lStuIdIdx = lHeaders.indexOf('student_id');
        if (lStuIdIdx === -1) return;
        const lNameIdx = lHeaders.indexOf('student_name') !== -1 ? lHeaders.indexOf('student_name') : lHeaders.indexOf('full_name');
        const lClassIdx = lHeaders.indexOf('class') !== -1 ? lHeaders.indexOf('class') : lHeaders.indexOf('section');
        const lRollIdx = lHeaders.indexOf('roll_no') !== -1 ? lHeaders.indexOf('roll_no') : lHeaders.indexOf('roll_number');
        let modified = false;
        for (let r = 1; r < lValues.length; r++) {
          if (String(lValues[r][lStuIdIdx] || '').trim() === String(s.student_id).trim()) {
            if (lNameIdx !== -1 && s.full_name) { lValues[r][lNameIdx] = s.full_name; modified = true; }
            if (lClassIdx !== -1 && cleanSection) { lValues[r][lClassIdx] = cleanSection; modified = true; }
            if (lRollIdx !== -1 && s.roll_number) { lValues[r][lRollIdx] = protectSheetTextCell('roll_number', s.roll_number); modified = true; }
          }
        }
        if (modified) lRange.setValues(lValues);
      });

      return jsonSuccess({ student_id: s.student_id, updated: updatedExisting, created: !updatedExisting });
    }

    if (action === 'renameClass') {
      const oldName = String(payload.oldName || '').trim().toLowerCase();
      const newName = sanitizeSectionNameOnly(payload.newName) || String(payload.newName || '').trim();
      if (!oldName || !newName) {
        return jsonError('Missing class names for rename.');
      }
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const classLinkedTabs = [
        'Students',
        'Visits',
        'Doctor Visit Cases',
        'OPD',
        'Camp Screenings',
        'Annual Checkups',
        'Menstrual Log',
        'Medical Reports'
      ];
      classLinkedTabs.forEach(function(tabName) {
        const linkedSheet = ss.getSheetByName(tabName);
        if (!linkedSheet || linkedSheet.getLastRow() < 2) return;
        const range = linkedSheet.getDataRange();
        const values = range.getValues();
        const headers = values[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
        const secIdx = headers.indexOf('section') !== -1 ? headers.indexOf('section') : headers.indexOf('class');
        if (secIdx !== -1) {
          let changed = false;
          for (let r = 1; r < values.length; r++) {
            if (String(values[r][secIdx] || '').trim().toLowerCase() === oldName) {
              values[r][secIdx] = newName;
              changed = true;
            }
          }
          if (changed) range.setValues(values);
        }
      });

      return jsonSuccess({ renamed: true, newName: newName });
    }

    if (action === 'upsertUser') {
      const u = payload.user;
      if (!u || !u.username || !u.password) {
        return jsonError('Missing username or password.');
      }
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const sheet = ss.getSheetByName('Users');
      if (sheet && sheet.getLastRow() >= 2) {
        const range = sheet.getDataRange();
        const values = range.getValues();
        const headers = values[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
        const userIdx = headers.indexOf('username');
        for (let r = 1; r < values.length; r++) {
          if (String(values[r][userIdx] || '').trim().toLowerCase() === String(u.username).trim().toLowerCase()) {
            const setIfExists = function(colName, val) {
              const idx = headers.indexOf(colName);
              if (idx !== -1 && val !== undefined) values[r][idx] = val;
            };
            setIfExists('password', u.password);
            setIfExists('role', u.role || 'nurse');
            setIfExists('display_name', u.display_name || '');
            setIfExists('badge_title', u.badge_title || '');
            setIfExists('active_status', u.active_status || 'Active');
            range.setValues(values);
            return jsonSuccess({ username: u.username, updated: true });
          }
        }
      }
      appendRowBySchema('Users', u);
      return jsonSuccess({ username: u.username, created: true });
    }

    if (action === 'deleteUser') {
      const targetUsername = String(payload.username || '').trim().toLowerCase();
      if (!targetUsername) {
        return jsonError('Missing username for deletion.');
      }
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const sheet = ss.getSheetByName('Users');
      if (sheet && sheet.getLastRow() >= 2) {
        const values = sheet.getDataRange().getValues();
        const headers = values[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
        const userIdx = headers.indexOf('username');
        for (let r = values.length - 1; r >= 1; r--) {
          if (String(values[r][userIdx] || '').trim().toLowerCase() === targetUsername) {
            sheet.deleteRow(r + 1);
            return jsonSuccess({ username: targetUsername, deleted: true });
          }
        }
      }
      return jsonSuccess({ username: targetUsername, deleted: false });
    }

    // ---- PHASE 1: SETTINGS, INVENTORY & BILLS + GOOGLE DRIVE UPLOAD ----
    if (action === 'updateSettings') {
      const settings = payload.settings || {};
      const ts = settings.updated_at || settings.presets_updated_at || new Date().toISOString();
      if (settings.school_hours_start) {
        upsertSettingKey('school_hours_start', String(settings.school_hours_start), ts);
      }
      if (settings.school_hours_end) {
        upsertSettingKey('school_hours_end', String(settings.school_hours_end), ts);
      }
      if (settings.visit_presets !== undefined) {
        upsertSettingKey('visit_presets', String(settings.visit_presets || '[]'), ts);
      } else if (Array.isArray(settings.custom_visit_presets)) {
        upsertSettingKey('visit_presets', JSON.stringify(settings.custom_visit_presets), ts);
      }
      if (settings.presets_updated_at) {
        upsertSettingKey('presets_updated_at', String(settings.presets_updated_at), ts);
      }
      if (settings.custom_dropdown_options !== undefined) {
        const rawOpt =
          typeof settings.custom_dropdown_options === 'string'
            ? settings.custom_dropdown_options
            : JSON.stringify(settings.custom_dropdown_options || {});
        upsertSettingKey('custom_dropdown_options', rawOpt, ts);
      }
      if (settings.dropdown_options_updated_at) {
        upsertSettingKey(
          'dropdown_options_updated_at',
          String(settings.dropdown_options_updated_at),
          ts
        );
      }
      return jsonSuccess({ settings: readSettingsObject() });
    }

    if (action === 'upsertMedicine') {
      const med = payload.medicine;
      if (!med || !med.medicine_id || !med.name) {
        return jsonError('Missing required medicine fields.');
      }
      const updated = upsertRowById('Medicines', 'medicine_id', med);
      return jsonSuccess({ medicine_id: med.medicine_id, updated: updated });
    }

    if (action === 'deleteMedicine') {
      const deleted = deleteRowById('Medicines', 'medicine_id', payload.medicine_id);
      return jsonSuccess({ medicine_id: payload.medicine_id, deleted: deleted });
    }

    if (action === 'upsertItem') {
      const item = payload.item;
      if (!item || !item.item_id || !item.name) {
        return jsonError('Missing required item fields.');
      }
      const updated = upsertRowById('Items', 'item_id', item);
      return jsonSuccess({ item_id: item.item_id, updated: updated });
    }

    if (action === 'deleteItem') {
      const deleted = deleteRowById('Items', 'item_id', payload.item_id);
      return jsonSuccess({ item_id: payload.item_id, deleted: deleted });
    }

    if (action === 'addStockTransaction') {
      const txn = payload.transaction;
      if (!txn || !txn.txn_id || !txn.target_id) {
        return jsonError('Missing required stock transaction fields.');
      }
      upsertRowById('Stock Transactions', 'txn_id', txn);
      return jsonSuccess({ txn_id: txn.txn_id });
    }

    // uploadBillImage is handled lock-free above in doPost (v3.6.0, 2026-11-29).

    if (action === 'upsertBill') {
      const bill = payload.bill;
      if (!bill || !bill.bill_id || !bill.vendor_name) {
        return jsonError('Missing required bill fields.');
      }
      const updated = upsertRowById('Bills', 'bill_id', bill);
      return jsonSuccess({ bill_id: bill.bill_id, updated: updated });
    }

    if (action === 'deleteBill') {
      const deleted = deleteRowById('Bills', 'bill_id', payload.bill_id);
      return jsonSuccess({ bill_id: payload.bill_id, deleted: deleted });
    }

    // ---- PHASE 2: WEEKLY DOCTOR VISITS, EXTERNAL OPD & MEDICAL CAMPS ----
    if (action === 'upsertDoctorVisit') {
      const sess = payload.doctorVisit;
      if (!sess || !sess.doctor_visit_id || !sess.doctor_name) {
        return jsonError('Missing required doctor visit fields.');
      }
      const updated = upsertRowById('Doctor Visits', 'doctor_visit_id', sess);
      return jsonSuccess({ doctor_visit_id: sess.doctor_visit_id, updated: updated });
    }

    if (action === 'deleteDoctorVisit') {
      const deleted = deleteRowById('Doctor Visits', 'doctor_visit_id', payload.doctor_visit_id);
      const removedCases = deleteRowsByField('Doctor Visit Cases', 'doctor_visit_id', payload.doctor_visit_id);
      return jsonSuccess({ doctor_visit_id: payload.doctor_visit_id, deleted: deleted, removedCases: removedCases });
    }

    if (action === 'upsertDoctorVisitCase') {
      const c = payload.doctorVisitCase;
      if (!c || !c.case_id || !c.doctor_visit_id || !c.student_id) {
        return jsonError('Missing required doctor visit case fields.');
      }
      const updated = upsertRowById('Doctor Visit Cases', 'case_id', c);
      return jsonSuccess({ case_id: c.case_id, updated: updated });
    }

    if (action === 'deleteDoctorVisitCase') {
      const deleted = deleteRowById('Doctor Visit Cases', 'case_id', payload.case_id);
      return jsonSuccess({ case_id: payload.case_id, deleted: deleted });
    }

    // uploadOpdImage is handled lock-free above in doPost (v3.6.0, 2026-11-29).

    if (action === 'upsertOpd') {
      const opd = payload.opd;
      if (!opd || !opd.opd_id || !opd.student_id || !opd.hospital_or_clinic) {
        return jsonError('Missing required OPD fields.');
      }
      const updated = upsertRowById('OPD', 'opd_id', opd);
      return jsonSuccess({ opd_id: opd.opd_id, updated: updated });
    }

    if (action === 'deleteOpd') {
      const deleted = deleteRowById('OPD', 'opd_id', payload.opd_id);
      return jsonSuccess({ opd_id: payload.opd_id, deleted: deleted });
    }

    if (action === 'upsertMedicalCamp') {
      const camp = payload.medicalCamp;
      if (!camp || !camp.camp_id || !camp.camp_title) {
        return jsonError('Missing required medical camp fields.');
      }
      const updated = upsertRowById('Medical Camps', 'camp_id', camp);
      return jsonSuccess({ camp_id: camp.camp_id, updated: updated });
    }

    if (action === 'deleteMedicalCamp') {
      const deleted = deleteRowById('Medical Camps', 'camp_id', payload.camp_id);
      const removedScreenings = deleteRowsByField('Camp Screenings', 'camp_id', payload.camp_id);
      return jsonSuccess({ camp_id: payload.camp_id, deleted: deleted, removedScreenings: removedScreenings });
    }

    if (action === 'upsertCampScreening') {
      const screening = payload.campScreening;
      if (!screening || !screening.screening_id || !screening.camp_id || !screening.student_id) {
        return jsonError('Missing required camp screening fields.');
      }
      const updated = upsertRowById('Camp Screenings', 'screening_id', screening);
      return jsonSuccess({ screening_id: screening.screening_id, updated: updated });
    }

    if (action === 'deleteCampScreening') {
      const deleted = deleteRowById('Camp Screenings', 'screening_id', payload.screening_id);
      return jsonSuccess({ screening_id: payload.screening_id, deleted: deleted });
    }

    // ---- PHASE 3: ANNUAL HEALTH CHECKUPS & PRIVATE MENSTRUAL LOG ----
    if (action === 'upsertAnnualCheckup') {
      const checkup = payload.annualCheckup;
      if (!checkup || !checkup.checkup_id || !checkup.student_id) {
        return jsonError('Missing required annual checkup fields.');
      }
      const updated = upsertRowById('Annual Checkups', 'checkup_id', checkup);
      return jsonSuccess({ checkup_id: checkup.checkup_id, updated: updated });
    }

    if (action === 'deleteAnnualCheckup') {
      const deleted = deleteRowById('Annual Checkups', 'checkup_id', payload.checkup_id);
      return jsonSuccess({ checkup_id: payload.checkup_id, deleted: deleted });
    }

    if (action === 'upsertMenstrualLog') {
      const log = payload.menstrualLog;
      if (!log || !log.menstrual_id || !log.student_id) {
        return jsonError('Missing required menstrual log fields.');
      }
      const updated = upsertRowById('Menstrual Log', 'menstrual_id', log);
      return jsonSuccess({ menstrual_id: log.menstrual_id, updated: updated });
    }

    if (action === 'deleteMenstrualLog') {
      const deleted = deleteRowById('Menstrual Log', 'menstrual_id', payload.menstrual_id);
      return jsonSuccess({ menstrual_id: payload.menstrual_id, deleted: deleted });
    }

    // uploadMedicalReportImage is handled lock-free above in doPost (v3.6.0, 2026-11-29).

    if (action === 'upsertMedicalReport') {
      const report = payload.medicalReport;
      if (!report || !report.report_id || !report.student_id || !report.report_title) {
        return jsonError('Missing required medical report fields.');
      }
      const updated = upsertRowById('Medical Reports', 'report_id', report);
      return jsonSuccess({ report_id: report.report_id, updated: updated });
    }

    if (action === 'deleteMedicalReport') {
      const deleted = deleteRowById('Medical Reports', 'report_id', payload.report_id);
      return jsonSuccess({ report_id: payload.report_id, deleted: deleted });
    }

    if (action === 'syncStudentsBatch') {
      const students = payload.students;
      if (!Array.isArray(students) || students.length === 0) {
        return jsonError('No students array provided.');
      }
      const addedCount = batchAppendUniqueRows('Students', 'student_id', students);
      return jsonSuccess({ added: addedCount });
    }

    // Updated: 2026-11-27 — Atomic batch upsert for the Excel-style Student Records Sheet
    if (action === 'bulkUpdateStudentSheet') {
      const studentsList = Array.isArray(payload.students) ? payload.students : [];
      const measurementsList = Array.isArray(payload.measurements) ? payload.measurements : [];
      const healthProfilesList = Array.isArray(payload.healthProfiles) ? payload.healthProfiles : [];

      const normalizedStudents = studentsList.map(function(s) {
        if (!s || typeof s !== 'object') return s;
        const copy = Object.assign({}, s);
        if (copy.section) {
          copy.section = sanitizeSectionNameOnly(copy.section) || String(copy.section).trim();
        }
        return copy;
      });

      const updatedStudents = normalizedStudents.length > 0
        ? batchUpsertRowsById('Students', 'student_id', normalizedStudents)
        : 0;
      const updatedMeasurements = measurementsList.length > 0
        ? batchUpsertRowsById('Measurements', 'measurement_id', measurementsList)
        : 0;
      const deletedHealthIds = Array.isArray(payload.deletedHealthProfileIds)
        ? payload.deletedHealthProfileIds
        : [];
      let deletedProfiles = 0;
      deletedHealthIds.forEach(function(id) {
        if (id && deleteRowById('Health Profiles', 'health_record_id', id)) {
          deletedProfiles++;
        }
      });

      const updatedProfiles = healthProfilesList.length > 0
        ? batchUpsertRowsById('Health Profiles', 'health_record_id', healthProfilesList)
        : 0;

      return jsonSuccess({
        updatedStudents: updatedStudents,
        updatedMeasurements: updatedMeasurements,
        updatedProfiles: updatedProfiles,
        deletedProfiles: deletedProfiles
      });
    }

    if (action === 'batchCreateVisits') {
      const visitsList = Array.isArray(payload.visits) ? payload.visits : [];
      if (visitsList.length === 0) {
        return jsonError('No visits array provided for batchCreateVisits.');
      }
      const validVisits = visitsList.filter(function(v) {
        return v && v.visit_id && !PURGED_VISIT_IDS_MAP[String(v.visit_id).trim()];
      });
      const upsertedVisits = validVisits.length > 0
        ? batchUpsertRowsById('Visits', 'visit_id', validVisits)
        : 0;
      return jsonSuccess({ upsertedVisits: upsertedVisits });
    }

    if (action === 'purgeDeletedRecords') {
      const extraVisits = Array.isArray(payload.purgedVisitIds) ? payload.purgedVisitIds : [];
      const extraTxns = Array.isArray(payload.purgedStockTxnIds) ? payload.purgedStockTxnIds : [];
      const visitMap = Object.assign({}, PURGED_VISIT_IDS_MAP);
      const txnMap = Object.assign({}, PURGED_STOCK_TXN_IDS_MAP);
      extraVisits.forEach(function(id) { if (id) visitMap[String(id).trim()] = true; });
      extraTxns.forEach(function(id) { if (id) txnMap[String(id).trim()] = true; });
      const removedVisits = purgeSheetRowsByIds('Visits', 'visit_id', visitMap);
      const removedTxns = purgeSheetRowsByIds('Stock Transactions', 'txn_id', txnMap, 'reference_id', visitMap);
      return jsonSuccess({ removedVisits: removedVisits, removedStockTransactions: removedTxns });
    }

    if (action === 'syncFullDatabase') {
      const db = payload.db || {};
      const visitPurgeMap = Object.assign({}, PURGED_VISIT_IDS_MAP);
      const txnPurgeMap = Object.assign({}, PURGED_STOCK_TXN_IDS_MAP);
      if (Array.isArray(payload.purgedVisitIds)) {
        payload.purgedVisitIds.forEach(function(id) {
          if (id) visitPurgeMap[String(id).trim()] = true;
        });
      }
      if (Array.isArray(payload.purgedStockTxnIds)) {
        payload.purgedStockTxnIds.forEach(function(id) {
          if (id) txnPurgeMap[String(id).trim()] = true;
        });
      }
      const purgedVisitsRemoved = purgeSheetRowsByIds('Visits', 'visit_id', visitPurgeMap);
      const purgedTxnsRemoved = purgeSheetRowsByIds(
        'Stock Transactions',
        'txn_id',
        txnPurgeMap,
        'reference_id',
        visitPurgeMap
      );
      const addedStudents = Array.isArray(db.students)
        ? batchUpsertRowsById('Students', 'student_id', db.students)
        : 0;
      const addedVisits = Array.isArray(db.visits)
        ? batchUpsertRowsById('Visits', 'visit_id', db.visits)
        : 0;
      const addedMeasurements = Array.isArray(db.measurements)
        ? batchUpsertRowsById('Measurements', 'measurement_id', db.measurements)
        : 0;
      const addedProfiles = Array.isArray(db.healthProfiles)
        ? batchUpsertRowsById('Health Profiles', 'health_record_id', db.healthProfiles)
        : 0;
      const addedUsers = Array.isArray(db.users)
        ? batchUpsertRowsById('Users', 'username', db.users)
        : 0;
      const addedMedicines = Array.isArray(db.medicines)
        ? batchUpsertRowsById('Medicines', 'medicine_id', db.medicines)
        : 0;
      const addedItems = Array.isArray(db.items)
        ? batchUpsertRowsById('Items', 'item_id', db.items)
        : 0;
      const addedStockTransactions = Array.isArray(db.stockTransactions)
        ? batchAppendUniqueRows('Stock Transactions', 'txn_id', db.stockTransactions)
        : 0;
      const addedBills = Array.isArray(db.bills)
        ? batchUpsertRowsById('Bills', 'bill_id', db.bills)
        : 0;
      const addedDoctorVisits = Array.isArray(db.doctorVisits)
        ? batchUpsertRowsById('Doctor Visits', 'doctor_visit_id', db.doctorVisits)
        : 0;
      const addedDoctorVisitCases = Array.isArray(db.doctorVisitCases)
        ? batchUpsertRowsById('Doctor Visit Cases', 'case_id', db.doctorVisitCases)
        : 0;
      const addedOpdRecords = Array.isArray(db.opdRecords)
        ? batchUpsertRowsById('OPD', 'opd_id', db.opdRecords)
        : 0;
      const addedMedicalCamps = Array.isArray(db.medicalCamps)
        ? batchUpsertRowsById('Medical Camps', 'camp_id', db.medicalCamps)
        : 0;
      const addedCampScreenings = Array.isArray(db.campScreenings)
        ? batchUpsertRowsById('Camp Screenings', 'screening_id', db.campScreenings)
        : 0;
      const addedAnnualCheckups = Array.isArray(db.annualCheckups)
        ? batchUpsertRowsById('Annual Checkups', 'checkup_id', db.annualCheckups)
        : 0;
      const addedMenstrualLogs = Array.isArray(db.menstrualLogs)
        ? batchUpsertRowsById('Menstrual Log', 'menstrual_id', db.menstrualLogs)
        : 0;
      const addedMedicalReports = Array.isArray(db.medicalReports)
        ? batchUpsertRowsById('Medical Reports', 'report_id', db.medicalReports)
        : 0;

      // School Store tabs (optional storeDb payload on push)
      const storeDb = payload.storeDb || {};
      const addedStoreItems = Array.isArray(storeDb.items)
        ? batchUpsertRowsById('Store Items', 'item_id', storeDb.items)
        : 0;
      const addedStoreStaff = Array.isArray(storeDb.staff)
        ? batchUpsertRowsById('Store Staff', 'staff_id', storeDb.staff)
        : 0;
      const addedStoreTransactions = Array.isArray(storeDb.transactions)
        ? batchUpsertRowsById('Store Transactions', 'txn_id', storeDb.transactions)
        : 0;
      const addedStoreBills = Array.isArray(storeDb.bills)
        ? batchUpsertRowsById('Store Bills', 'bill_id', storeDb.bills)
        : 0;
      if (storeDb.settings) {
        applyStoreSettingsToSheet(storeDb.settings, storeDb.updatedAt || new Date().toISOString());
      }

      if (db.settings) {
        const ts = db.settings.updated_at || db.settings.presets_updated_at || new Date().toISOString();
        if (db.settings.school_hours_start) {
          upsertSettingKey('school_hours_start', String(db.settings.school_hours_start), ts);
        }
        if (db.settings.school_hours_end) {
          upsertSettingKey('school_hours_end', String(db.settings.school_hours_end), ts);
        }
        if (db.settings.visit_presets !== undefined) {
          upsertSettingKey('visit_presets', String(db.settings.visit_presets || '[]'), ts);
        } else if (Array.isArray(db.settings.custom_visit_presets)) {
          upsertSettingKey('visit_presets', JSON.stringify(db.settings.custom_visit_presets), ts);
        }
        if (db.settings.presets_updated_at) {
          upsertSettingKey('presets_updated_at', String(db.settings.presets_updated_at), ts);
        }
        if (db.settings.custom_dropdown_options !== undefined) {
          const rawOpt =
            typeof db.settings.custom_dropdown_options === 'string'
              ? db.settings.custom_dropdown_options
              : JSON.stringify(db.settings.custom_dropdown_options || {});
          upsertSettingKey('custom_dropdown_options', rawOpt, ts);
        }
        if (db.settings.dropdown_options_updated_at) {
          upsertSettingKey(
            'dropdown_options_updated_at',
            String(db.settings.dropdown_options_updated_at),
            ts
          );
        }
      }
      return jsonSuccess({
        purgedVisitsRemoved: purgedVisitsRemoved,
        purgedTxnsRemoved: purgedTxnsRemoved,
        addedStudents: addedStudents,
        addedVisits: addedVisits,
        addedMeasurements: addedMeasurements,
        addedProfiles: addedProfiles,
        addedUsers: addedUsers,
        addedMedicines: addedMedicines,
        addedItems: addedItems,
        addedStockTransactions: addedStockTransactions,
        addedBills: addedBills,
        addedDoctorVisits: addedDoctorVisits,
        addedDoctorVisitCases: addedDoctorVisitCases,
        addedOpdRecords: addedOpdRecords,
        addedMedicalCamps: addedMedicalCamps,
        addedCampScreenings: addedCampScreenings,
        addedAnnualCheckups: addedAnnualCheckups,
        addedMenstrualLogs: addedMenstrualLogs,
        addedMedicalReports: addedMedicalReports,
        addedStoreItems: addedStoreItems,
        addedStoreStaff: addedStoreStaff,
        addedStoreTransactions: addedStoreTransactions,
        addedStoreBills: addedStoreBills
      });
    }

    // ---- SCHOOL STORE MODULE (v3.11.0, 2026-12-28) ----
    if (action === 'storeUpsertItem') {
      const itemsList = Array.isArray(payload.items)
        ? payload.items
        : payload.item
          ? [payload.item]
          : [];
      if (itemsList.length === 0) {
        return jsonError('Missing required store item payload.');
      }
      const processed = batchUpsertRowsById('Store Items', 'item_id', itemsList);
      return jsonSuccess({ processed: processed });
    }

    if (action === 'storeDeleteItem') {
      const deleted = deleteRowById('Store Items', 'item_id', payload.item_id);
      return jsonSuccess({ item_id: payload.item_id, deleted: deleted });
    }

    if (action === 'storeUpsertStaff') {
      const staffList = Array.isArray(payload.staffList)
        ? payload.staffList
        : payload.staff
          ? [payload.staff]
          : [];
      if (staffList.length === 0) {
        return jsonError('Missing required store staff payload.');
      }
      const processed = batchUpsertRowsById('Store Staff', 'staff_id', staffList);
      return jsonSuccess({ processed: processed });
    }

    if (action === 'storeDeleteStaff') {
      const deleted = deleteRowById('Store Staff', 'staff_id', payload.staff_id);
      return jsonSuccess({ staff_id: payload.staff_id, deleted: deleted });
    }

    if (action === 'storeAddTransactions') {
      const txnList = Array.isArray(payload.transactions)
        ? payload.transactions
        : payload.transaction
          ? [payload.transaction]
          : [];
      if (txnList.length === 0) {
        return jsonError('Missing store transactions payload.');
      }
      const processed = batchUpsertRowsById('Store Transactions', 'txn_id', txnList);
      return jsonSuccess({ processed: processed });
    }

    if (action === 'storeDeleteTransaction') {
      const deleted = deleteRowById('Store Transactions', 'txn_id', payload.txn_id);
      return jsonSuccess({ txn_id: payload.txn_id, deleted: deleted });
    }

    if (action === 'storeUpsertBill') {
      const bill = payload.bill;
      if (!bill || !bill.bill_id) {
        return jsonError('Missing required store bill payload.');
      }
      const updated = upsertRowById('Store Bills', 'bill_id', bill);
      return jsonSuccess({ bill_id: bill.bill_id, updated: updated });
    }

    if (action === 'storeDeleteBill') {
      const deleted = deleteRowById('Store Bills', 'bill_id', payload.bill_id);
      return jsonSuccess({ bill_id: payload.bill_id, deleted: deleted });
    }

    if (action === 'storeUpdateSettings') {
      applyStoreSettingsToSheet(payload.settings || {}, payload.updated_at || new Date().toISOString());
      return jsonSuccess({ settings: readStoreSettingsObject() });
    }

    return jsonError('Unsupported action: ' + action);
  } catch (err) {
    return jsonError(err.message || 'Server error while saving to Google Sheets');
  } finally {
    lock.releaseLock();
  }
}

function protectSheetTextCell(key, val) {
  if (val === undefined || val === null) return '';
  const fractionalStockKeys = {
    medicine_qty: true,
    item_qty: true,
    current_stock: true,
    min_stock_alert: true,
    change_qty: true,
    balance_after: true
  };
  if (fractionalStockKeys[key]) {
    if (typeof val === 'number' && isFinite(val)) {
      return Number(val.toFixed(3));
    }
    if (typeof val === 'string') {
      const numTrimmed = val.trim();
      if (!numTrimmed) return '';
      const parsedNum = Number(numTrimmed);
      if (isFinite(parsedNum)) {
        return Number(parsedNum.toFixed(3));
      }
    }
  }
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (!trimmed || trimmed.charAt(0) === "'") return val;
  const plainTextKeys = {
    dosage: true,
    roll_no: true,
    roll_number: true,
    roll: true,
    vision_left: true,
    vision_right: true,
    blood_pressure: true,
    batch_number: true,
    administration_time: true,
    gr_number: true,
    sku: true,
    staff_code: true,
    bill_number: true
  };
  if (plainTextKeys[key] && (/[\/\-]/.test(trimmed) || /^0\d+$/.test(trimmed))) {
    return "'" + trimmed;
  }
  return val;
}

function batchUpsertRowsById(tabName, idField, records) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(tabName);
  if (!sheet || !Array.isArray(records) || records.length === 0) return 0;

  const lastRow = sheet.getLastRow();
  const lastCol = Math.max(1, sheet.getLastColumn());
  const range = sheet.getRange(1, 1, Math.max(1, lastRow), lastCol);
  const values = range.getValues();
  const headers = values[0];
  const headersLower = headers.map(function(h) {
    return String(h || '').trim().toLowerCase().replace(/[\s._-]+/g, '_');
  });
  const idIdx = headersLower.indexOf(idField);
  if (idIdx === -1) return 0;

  const rowIndexById = {};
  for (let r = 1; r < values.length; r++) {
    const existingId = String(values[r][idIdx] || '').trim();
    if (existingId && rowIndexById[existingId] === undefined) {
      rowIndexById[existingId] = r;
    }
  }

  let updatedAny = false;
  let processedCount = 0;
  const newRows = [];

  records.forEach(function(rec) {
    if (!rec || !rec[idField]) return;
    const recId = String(rec[idField]).trim();
    if (!recId) return;
    processedCount++;

    if (rowIndexById[recId] >= 1) {
      const r = rowIndexById[recId];
      for (let c = 0; c < headers.length; c++) {
        const rawKey = String(headers[c] || '').trim();
        const key = headersLower[c];
        if (rec[rawKey] !== undefined && rec[rawKey] !== null) {
          values[r][c] = protectSheetTextCell(key, rec[rawKey]);
        } else if (rec[key] !== undefined && rec[key] !== null) {
          values[r][c] = protectSheetTextCell(key, rec[key]);
        }
      }
      updatedAny = true;
    } else if (rowIndexById[recId] === undefined) {
      const row = headers.map(function(colHeader, idx) {
        const rawKey = String(colHeader || '').trim();
        const key = headersLower[idx];
        if (rec[rawKey] !== undefined && rec[rawKey] !== null) {
          return protectSheetTextCell(key, rec[rawKey]);
        }
        if (rec[key] !== undefined && rec[key] !== null) {
          return protectSheetTextCell(key, rec[key]);
        }
        return '';
      });
      rowIndexById[recId] = -1;
      newRows.push(row);
    }
  });

  if (updatedAny && values.length >= 2) {
    range.setValues(values);
  }
  if (newRows.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, headers.length).setValues(newRows);
  }
  return processedCount;
}

function batchAppendUniqueRows(tabName, idField, records) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(tabName);
  if (!sheet) return 0;
  const lastCol = Math.max(1, sheet.getLastColumn());
  const actualHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const existing = readSheetObjects(tabName);
  const existingIds = new Set(existing.map(function(r) { return String(r[idField]); }));
  const newRows = [];

  records.forEach(function(rec) {
    if (rec && rec[idField] && !existingIds.has(String(rec[idField]))) {
      existingIds.add(String(rec[idField]));
      const row = actualHeaders.map(function(colHeader) {
        const rawKey = String(colHeader || '').trim();
        const key = rawKey.toLowerCase().replace(/[\s._-]+/g, '_');
        if (rec[rawKey] !== undefined && rec[rawKey] !== null) return protectSheetTextCell(key, rec[rawKey]);
        if (rec[key] !== undefined && rec[key] !== null) return protectSheetTextCell(key, rec[key]);
        if (key === 'student_name' || key === 'full_name' || key === 'name') {
          return rec.student_name || rec.full_name || rec.name || '';
        }
        if (key === 'class' || key === 'section') {
          return rec.class || rec.section || '';
        }
        if (key === 'roll_no' || key === 'roll_number' || key === 'roll') {
          return protectSheetTextCell(key, rec.roll_no || rec.roll_number || '');
        }
        return '';
      });
      newRows.push(row);
    }
  });

  if (newRows.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, actualHeaders.length).setValues(newRows);
  }
  return newRows.length;
}

function readSheetObjects(tabName) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(tabName);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  return values.slice(1).map(function(row) {
    const obj = {};
    headers.forEach(function(h, i) {
      obj[h] = row[i] !== undefined && row[i] !== null ? String(row[i]) : '';
    });
    return obj;
  });
}

function appendRowBySchema(tabName, recordObj) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(tabName);
  if (!sheet) return;

  const lastCol = Math.max(1, sheet.getLastColumn());
  const actualHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const row = actualHeaders.map(function(colHeader) {
    const rawKey = String(colHeader || '').trim();
    const key = rawKey.toLowerCase().replace(/[\s._-]+/g, '_');
    if (recordObj[rawKey] !== undefined && recordObj[rawKey] !== null) {
      return protectSheetTextCell(key, recordObj[rawKey]);
    }
    if (recordObj[key] !== undefined && recordObj[key] !== null) {
      return protectSheetTextCell(key, recordObj[key]);
    }
    if (key === 'student_name' || key === 'full_name' || key === 'name') {
      return recordObj.student_name || recordObj.full_name || recordObj.name || '';
    }
    if (key === 'class' || key === 'section') {
      return recordObj.class || recordObj.section || '';
    }
    if (key === 'roll_no' || key === 'roll_number' || key === 'roll') {
      return protectSheetTextCell(key, recordObj.roll_no || recordObj.roll_number || '');
    }
    return '';
  });
  sheet.appendRow(row);
}

function jsonSuccess(extra) {
  return ContentService
    .createTextOutput(JSON.stringify(Object.assign({ status: 'ok' }, extra)))
    .setMimeType(ContentService.MimeType.JSON);
}

function jsonError(msg) {
  return ContentService
    .createTextOutput(JSON.stringify({ status: 'error', message: msg }))
    .setMimeType(ContentService.MimeType.JSON);
}

`;

function escapeCsvCell(val: string | number | undefined | null): string {
  let str = val === undefined || val === null ? '' : String(val);
  // Neutralize CSV / Excel formula injection (cells starting with =, +, -, @, tab, or CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportSheetTabToCsv(
  db: NurseDatabase,
  tabName: 'Students' | 'Visits' | 'Measurements' | 'Health Profiles'
): string {
  if (tabName === 'Students') {
    const headers = [
      'student_id',
      'full_name',
      'section',
      'roll_number',
      'gr_number',
      'active_status',
      'created_at',
      'updated_at',
    ];
    const rows = db.students.map((s) =>
      [
        s.student_id,
        s.full_name,
        s.section,
        s.roll_number,
        s.gr_number || '',
        s.active_status,
        s.created_at,
        s.updated_at,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    return [headers.join(','), ...rows].join('\n');
  }

  if (tabName === 'Visits') {
    const headers = [
      'visit_id',
      'student_id',
      'student_name',
      'class',
      'roll_no',
      'visit_datetime',
      'reason',
      'observations',
      'action_taken',
      'medicine_name',
      'dosage',
      'dosage_unit',
      'route',
      'administration_time',
      'medicine_qty',
      'item_name',
      'item_qty',
      'notes',
      'recorded_by',
      'created_at',
    ];
    const rows = db.visits.map((v) => {
      const student = db.students.find((s) => s.student_id === v.student_id);
      const studentName = v.student_name || student?.full_name || '';
      const studentClass = v.class || v.section || student?.section || '';
      const studentRoll = v.roll_no || v.roll_number || student?.roll_number || '';
      const sheetMedicineName =
        v.medicine_status === 'none'
          ? 'None (No medicine given)'
          : v.medicine_status === 'not_recorded'
            ? 'Not recorded'
            : stripRichFormatting(v.medicine_name);
      return [
        v.visit_id,
        v.student_id,
        studentName,
        studentClass,
        studentRoll,
        v.visit_datetime,
        stripRichFormatting(v.reason),
        stripRichFormatting(v.observations),
        stripRichFormatting(v.action_taken),
        sheetMedicineName,
        v.dosage,
        v.dosage_unit,
        v.route,
        v.administration_time,
        v.medicine_qty ?? '',
        v.item_name ?? '',
        v.item_qty ?? '',
        stripRichFormatting(v.notes),
        v.recorded_by,
        v.created_at,
      ]
        .map(escapeCsvCell)
        .join(',');
    });
    return [headers.join(','), ...rows].join('\n');
  }

  if (tabName === 'Measurements') {
    const headers = [
      'measurement_id',
      'student_id',
      'measurement_date',
      'height_cm',
      'weight_kg',
      'hb_g_dl',
      'temperature',
      'skin_problem',
      'notes',
      'updated_at',
    ];
    const rows = db.measurements.map((m) =>
      [
        m.measurement_id,
        m.student_id,
        m.measurement_date,
        m.height_cm || '',
        m.weight_kg || '',
        m.hb_g_dl ?? '',
        m.temperature ?? '',
        m.skin_problem ?? '',
        m.notes,
        m.updated_at,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    return [headers.join(','), ...rows].join('\n');
  }

  const headers = [
    'health_record_id',
    'student_id',
    'condition_or_note',
    'status',
    'date_recorded',
    'last_reviewed',
  ];
  const rows = db.healthProfiles.map((h) =>
    [
      h.health_record_id,
      h.student_id,
      h.condition_or_note,
      h.status,
      h.date_recorded,
      h.last_reviewed,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}

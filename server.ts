import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { createInitialSeedDatabase } from './src/utils/seedData.ts';
import {
  SERVER_DEFAULT_USERS,
  AUTO_LOGIN_COOKIE_NAME,
  authenticateServerUserWithMeta,
  createSession,
  getSessionByToken,
  extendSessionLifetime,
  revokeSession,
  revokeSessionsForUsername,
  parseCookieHeader,
  buildAutoLoginCookieHeader,
  issueTrustedDeviceToken,
  verifyTrustedDeviceToken,
  revokeTrustedDeviceToken,
  revokeTrustedDevicesForUsername,
  exportTrustedDevices,
  importTrustedDevices,
  createStreamTicket,
  consumeStreamTicket,
  checkLoginRateLimit,
  recordFailedLogin,
  clearLoginFailures,
  checkApiRateLimit,
  sanitizeDbForRole,
  sanitizeStateForRole,
  isMutationAllowedForRole,
  hasForbiddenPrototypeKeys,
  hasDangerousControlChars,
  isValidStaffUsername,
  recordSecurityEvent,
  getRecentSecurityEvents,
  getActiveSessionCount,
  type TrustedDeviceRecord,
} from './serverAuth.ts';
import {
  RUNTIME_DATA_DIR,
  hashPassword,
  isPasswordHash,
  verifyPassword,
  ensureUsersHashed,
  decryptRemoteSheetPayload,
  encryptStateFileEnvelope,
  decryptStateFileEnvelope,
  getCryptoPosture,
} from './serverCrypto.ts';
import {
  ALLOWED_EXCEL_TABS,
  generateEncryptedExcelWorkbook,
  type ClinicalExcelTab,
} from './serverExcel.ts';
import { generateEncryptedMenstrualPdf } from './serverPdf.ts';
import {
  MAX_EXCEL_IMPORT_BYTES,
  parseExcelImportBuffer,
  generateImportTemplateWorkbook,
  applyParsedExcelImportToDb,
  type ExcelImportKind,
} from './serverExcelImport.ts';
import {
  loadStoreDatabase,
  saveStoreDatabase,
  applyStoreMutation,
} from './serverStore.ts';
import {
  ALLOWED_STORE_EXCEL_TABS,
  generateStoreExcelWorkbook,
  type StoreExcelTab,
} from './serverStoreExcel.ts';
import {
  buildStoreBillsCsv,
  buildStoreInventoryCsv,
  buildStoreLedgerCsv,
  isValidStoreYearMonth,
  mergeStoreDatabasesFromRemote,
  type StoreBillRecord,
  type StoreDatabase,
  type StoreItemRecord,
  type StoreSettings,
  type StoreStaffRecord,
  type StoreTransactionRecord,
} from './src/utils/storeLogic.ts';
import type { AuthRole, AuthUser } from './src/utils/auth.ts';
import {
  normalizeSectionName,
  sanitizeClassSectionName,
  getAllClassSections,
  normalizeSheetSyncPayload,
  formatStudentName,
  isPlaceholderSheetPassword,
  normalizeDatetimeString,
  normalizeDateOnlyString,
  normalizeTimeOnlyString,
  normalizeDosageString,
  normalizeSlashTextString,
  isOrphanedEncryptedVisit,
  isUnreadableEncryptedPlaceholder,
  normalizeHHMM,
  parseFractionalQuantity,
  classifyVisitShift,
  resolveVisitShiftPeriod,
  classifyAppsScriptError,
  type AppsScriptErrorKind,
  type SheetsSyncHealth,
  generatePermanentId,
  calculateBmi,
  isValidYearMonth,
  getCurrentAcademicYear,
  DEFAULT_INFIRMARY_SETTINGS,
  PURGED_TEST_VISIT_IDS,
  PURGED_TEST_STOCK_TXN_IDS,
  PURGED_TEST_MEASUREMENT_IDS,
  PURGED_TEST_HEALTH_PROFILE_IDS,
  type NurseDatabase,
  type StudentRecord,
  type VisitRecord,
  type MeasurementRecord,
  type HealthProfileRecord,
  type AppUserRecord,
  type MedicineInventoryRecord,
  type ItemInventoryRecord,
  type StockTransactionRecord,
  type BillRecord,
  type DoctorVisitSession,
  type DoctorVisitCase,
  getOpdImages,
  getAttachmentMimeType,
  getAttachmentExtension,
  isValidClinicalAttachmentDataUrl,
  CLINICAL_ATTACHMENT_DATA_URL_REGEX,
  type OpdRecord,
  type OpdImageAttachment,
  type OpdStatus,
  type MedicalCampRecord,
  type CampScreeningRecord,
  type AnnualCheckupRecord,
  type AnnualCheckupFitness,
  type MenstrualLogRecord,
  getMedicalReportImages,
  type MedicalReportRecord,
  type MedicalReportCategory,
  type InfirmarySettings,
  normalizeVisitPresets,
  normalizeCustomDropdownOptions,
  mergeCustomDropdownOptions,
  combineMedicineLinesForStorage,
  formatSingleMedicineLine,
  extractDatePart,
  type ContainerPackUnit,
  type MedicineDeductMode,
  type VisitMedicineLine,
} from './src/utils/nurseLogic.ts';
import {
  applyOpenContainerDispense,
  classifyMedicineStockKind,
  formatPackUnitLabel,
  getContainerWord,
  isValidPackUnit,
  resolveContainerConfig,
  roundStockQty,
} from './src/utils/medicineStockMath.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = RUNTIME_DATA_DIR;
const STATE_FILE = path.join(DATA_DIR, 'school-nurse-state.json');

// Kept strictly on the server — NEVER bundled into public frontend JavaScript
const DEFAULT_APPS_SCRIPT_URL =
  (process.env.APPS_SCRIPT_URL || '').trim() ||
  'https://script.google.com/macros/s/AKfycbxpB8pHEpmaZwnp6Zgzksl5xpFRi55EdE_srVOC7STWHcwiWp-lN-t4R1Zt207diPaLqQ/exec';

interface QueuedSheetWrite {
  id: string;
  action: string;
  payload: Record<string, unknown>;
  entityKey?: string;
  createdAt: string;
  attempts: number;
  nextRetryAt?: number;
}

interface ServerState {
  db: NurseDatabase;
  appsScriptUrl: string;
  autoSyncEnabled: boolean;
  updatedAt: string;
  adminStudentOverrides?: Record<string, StudentRecord>;
  adminUserOverrides?: Record<string, AppUserRecord>;
  deletedUsernames?: string[];
  deletedRecords?: Record<string, string[]>;
  classRenames?: Record<string, string>;
  adminSettingsOverride?: InfirmarySettings | null;
  pendingSheetQueue?: QueuedSheetWrite[];
  trustedDevices?: TrustedDeviceRecord[];
}

function normalizeDbSections(db: NurseDatabase): NurseDatabase {
  const seenStudentSlots = new Set<string>();
  const seenStudentIds = new Set<string>();
  const students: StudentRecord[] = [];
  for (const s of db.students || []) {
    const rawRoll = String(s.roll_number || '').trim();
    if (/^\d+\.\d+$/.test(rawRoll)) continue;
    const section = normalizeSectionName(s.section);
    const roll_number = /^\d+$/.test(rawRoll) ? rawRoll.padStart(2, '0') : rawRoll;
    const slotKey = `${section.toLowerCase()}|${roll_number.toLowerCase()}`;
    if (seenStudentSlots.has(slotKey) || seenStudentIds.has(s.student_id)) continue;
    seenStudentSlots.add(slotKey);
    seenStudentIds.add(s.student_id);
    students.push({
      ...s,
      full_name: formatStudentName(s.full_name) || s.full_name,
      section,
      roll_number,
    });
  }

  const seenVisitIds = new Set<string>();
  const visits: VisitRecord[] = [];
  for (const v of db.visits || []) {
    if (
      !v.visit_id ||
      PURGED_TEST_VISIT_IDS.has(v.visit_id) ||
      seenVisitIds.has(v.visit_id) ||
      isOrphanedEncryptedVisit(v)
    ) {
      continue;
    }
    seenVisitIds.add(v.visit_id);
    const matched = students.find((s) => s.student_id === v.student_id);
    const stuName = formatStudentName(v.student_name || matched?.full_name || '');
    const stuSec = normalizeSectionName(v.section || v.class || matched?.section || '');
    const rawR = String(v.roll_no || v.roll_number || matched?.roll_number || '').trim();
    const stuR = /^\d+$/.test(rawR) ? rawR.padStart(2, '0') : rawR;
    const normalizedDt = normalizeDatetimeString(v.visit_datetime);
    const settingsForShift: InfirmarySettings = {
      school_hours_start: normalizeHHMM(
        db.settings?.school_hours_start,
        DEFAULT_INFIRMARY_SETTINGS.school_hours_start
      ),
      school_hours_end: normalizeHHMM(
        db.settings?.school_hours_end,
        DEFAULT_INFIRMARY_SETTINGS.school_hours_end
      ),
      updated_at: db.settings?.updated_at,
    };
    visits.push({
      ...v,
      student_name: stuName,
      section: stuSec,
      class: stuSec,
      roll_number: stuR,
      roll_no: stuR,
      visit_datetime: normalizedDt,
      shift_period: resolveVisitShiftPeriod(
        {
          visit_datetime: normalizedDt,
          shift_period: v.shift_period,
          shift_overridden: v.shift_overridden,
        },
        settingsForShift
      ),
      reason: isUnreadableEncryptedPlaceholder(v.reason) ? 'Archived entry' : v.reason,
      observations: isUnreadableEncryptedPlaceholder(v.observations) ? '' : v.observations,
      action_taken: isUnreadableEncryptedPlaceholder(v.action_taken) ? '' : v.action_taken,
      dosage: isUnreadableEncryptedPlaceholder(v.dosage) ? '' : normalizeDosageString(v.dosage),
      notes: isUnreadableEncryptedPlaceholder(v.notes) ? '' : v.notes,
      administration_time: normalizeTimeOnlyString(v.administration_time),
    });
  }

  const seenMeasIds = new Set<string>();
  const measurements: MeasurementRecord[] = [];
  for (const m of db.measurements || []) {
    if (
      !m.measurement_id ||
      PURGED_TEST_MEASUREMENT_IDS.has(m.measurement_id) ||
      seenMeasIds.has(m.measurement_id)
    ) {
      continue;
    }
    seenMeasIds.add(m.measurement_id);
    measurements.push({
      ...m,
      measurement_date: normalizeDateOnlyString(m.measurement_date),
    });
  }

  const seenProfileIds = new Set<string>();
  const healthProfiles: HealthProfileRecord[] = [];
  for (const h of db.healthProfiles || []) {
    if (
      !h.health_record_id ||
      PURGED_TEST_HEALTH_PROFILE_IDS.has(h.health_record_id) ||
      seenProfileIds.has(h.health_record_id)
    ) {
      continue;
    }
    seenProfileIds.add(h.health_record_id);
    healthProfiles.push({
      ...h,
      date_recorded: normalizeDateOnlyString(h.date_recorded),
      last_reviewed: normalizeDateOnlyString(h.last_reviewed),
    });
  }

  const dispatches = Array.isArray(db.dispatches)
    ? db.dispatches.map((d) => ({
        ...d,
        student_name: formatStudentName(d.student_name) || d.student_name,
      }))
    : [];
  let users = Array.isArray(db.users) && db.users.length > 0 ? [...db.users] : [...SERVER_DEFAULT_USERS];
  const hasActiveAdmin = users.some(
    (u) => u.role === 'admin' && u.active_status !== 'Inactive' && Boolean(u.username)
  );
  if (!hasActiveAdmin) {
    const defaultAdmin = SERVER_DEFAULT_USERS.find((u) => u.role === 'admin');
    if (defaultAdmin && !users.some((u) => u.username.toLowerCase() === defaultAdmin.username.toLowerCase())) {
      users = [defaultAdmin, ...users];
    }
  }

  const classes = getAllClassSections(students, db.classes);
  const medicines = Array.isArray(db.medicines) ? db.medicines : [];
  const items = Array.isArray(db.items) ? db.items : [];
  const stockTransactions = Array.isArray(db.stockTransactions)
    ? db.stockTransactions.filter(
        (t) =>
          !PURGED_TEST_STOCK_TXN_IDS.has(String(t?.txn_id || '').trim()) &&
          !PURGED_TEST_VISIT_IDS.has(String(t?.reference_id || '').trim())
      )
    : [];
  const bills = Array.isArray(db.bills) ? db.bills : [];
  const doctorVisits = Array.isArray(db.doctorVisits) ? db.doctorVisits : [];
  const doctorVisitCases = Array.isArray(db.doctorVisitCases)
    ? db.doctorVisitCases.map((c) => ({
        ...c,
        ...(c.student_name ? { student_name: formatStudentName(c.student_name) } : {}),
      }))
    : [];
  const opdRecords = Array.isArray(db.opdRecords)
    ? db.opdRecords.map((o) => ({
        ...o,
        ...(o.student_name ? { student_name: formatStudentName(o.student_name) } : {}),
      }))
    : [];
  const medicalCamps = Array.isArray(db.medicalCamps) ? db.medicalCamps : [];
  const campScreenings = Array.isArray(db.campScreenings)
    ? db.campScreenings.map((sc) => ({
        ...sc,
        ...(sc.student_name ? { student_name: formatStudentName(sc.student_name) } : {}),
      }))
    : [];
  const annualCheckups = Array.isArray(db.annualCheckups)
    ? db.annualCheckups.map((chk) => ({
        ...chk,
        ...(chk.student_name ? { student_name: formatStudentName(chk.student_name) } : {}),
      }))
    : [];
  const menstrualLogs = Array.isArray(db.menstrualLogs)
    ? db.menstrualLogs.map((m) => ({
        ...m,
        ...(m.student_name ? { student_name: formatStudentName(m.student_name) } : {}),
      }))
    : [];
  const medicalReports = Array.isArray(db.medicalReports)
    ? db.medicalReports.map((r) => ({
        ...r,
        ...(r.student_name ? { student_name: formatStudentName(r.student_name) } : {}),
      }))
    : [];
  const settings: InfirmarySettings = {
    school_hours_start: normalizeHHMM(
      db.settings?.school_hours_start,
      DEFAULT_INFIRMARY_SETTINGS.school_hours_start
    ),
    school_hours_end: normalizeHHMM(
      db.settings?.school_hours_end,
      DEFAULT_INFIRMARY_SETTINGS.school_hours_end
    ),
    custom_visit_presets: normalizeVisitPresets(db.settings?.custom_visit_presets),
    custom_dropdown_options: normalizeCustomDropdownOptions(db.settings?.custom_dropdown_options),
    updated_at: db.settings?.updated_at,
    presets_updated_at: db.settings?.presets_updated_at,
    dropdown_options_updated_at: db.settings?.dropdown_options_updated_at,
  };

  return {
    students,
    visits,
    measurements,
    healthProfiles,
    dispatches,
    users,
    classes,
    medicines,
    items,
    stockTransactions,
    bills,
    doctorVisits,
    doctorVisitCases,
    opdRecords,
    medicalCamps,
    campScreenings,
    annualCheckups,
    menstrualLogs,
    medicalReports,
    settings,
  };
}

type DeletableEntityType =
  | 'healthProfiles'
  | 'medicines'
  | 'items'
  | 'bills'
  | 'doctorVisits'
  | 'doctorVisitCases'
  | 'opdRecords'
  | 'medicalCamps'
  | 'campScreenings'
  | 'annualCheckups'
  | 'menstrualLogs'
  | 'medicalReports'
  | 'storeItems'
  | 'storeStaff'
  | 'storeBills'
  | 'storeTransactions';

function recordDeletedEntityIds(entityType: DeletableEntityType, ids: string[]): void {
  const cleanIds = ids.map((id) => String(id || '').trim()).filter(Boolean);
  if (cleanIds.length === 0) return;
  const current = serverState.deletedRecords || {};
  const nextSet = new Set(current[entityType] || []);
  for (const id of cleanIds) nextSet.add(id);
  serverState.deletedRecords = {
    ...current,
    [entityType]: Array.from(nextSet),
  };
}

function clearDeletedEntityIds(entityType: DeletableEntityType, ids: string[]): void {
  const removeSet = new Set(ids.map((id) => String(id || '').trim()).filter(Boolean));
  if (removeSet.size === 0 || !serverState.deletedRecords?.[entityType]?.length) return;
  const remaining = serverState.deletedRecords[entityType].filter((id) => !removeSet.has(id));
  const next = { ...serverState.deletedRecords };
  if (remaining.length > 0) {
    next[entityType] = remaining;
  } else {
    delete next[entityType];
  }
  serverState.deletedRecords = next;
}

function applyAdminOverridesToDb(
  baseDb: NurseDatabase,
  state: Pick<
    ServerState,
    | 'adminStudentOverrides'
    | 'adminUserOverrides'
    | 'deletedUsernames'
    | 'deletedRecords'
    | 'classRenames'
    | 'adminSettingsOverride'
  >
): NurseDatabase {
  const classRenames = state.classRenames || {};
  const mapClass = (sec: string): string => {
    let curr = normalizeSectionName(sec);
    const seen = new Set<string>();
    while (curr && !seen.has(curr.toLowerCase())) {
      seen.add(curr.toLowerCase());
      const next = classRenames[curr.toLowerCase()];
      if (!next) break;
      curr = next;
    }
    return curr;
  };

  const studentOverrides = state.adminStudentOverrides || {};
  const studentMap = new Map<string, StudentRecord>();
  for (const s of baseDb.students) {
    const mappedSec = mapClass(s.section);
    studentMap.set(s.student_id, {
      ...s,
      full_name: formatStudentName(s.full_name) || s.full_name,
      section: mappedSec,
    });
  }
  for (const [sid, overrideStu] of Object.entries(studentOverrides)) {
    const mappedSec = mapClass(overrideStu.section);
    studentMap.set(sid, {
      ...overrideStu,
      full_name: formatStudentName(overrideStu.full_name) || overrideStu.full_name,
      section: mappedSec,
    });
  }
  const mergedStudents = Array.from(studentMap.values());

  const deletedSet = new Set((state.deletedUsernames || []).map((u) => u.toLowerCase()));
  const userOverrides = state.adminUserOverrides || {};
  const userMap = new Map<string, AppUserRecord>();
  for (const u of baseDb.users || []) {
    const key = u.username.toLowerCase();
    if (!deletedSet.has(key)) {
      userMap.set(key, u);
    }
  }
  for (const [uname, overrideUser] of Object.entries(userOverrides)) {
    const key = uname.toLowerCase();
    if (!deletedSet.has(key)) {
      userMap.set(key, overrideUser);
    }
  }
  const mergedUsers = Array.from(userMap.values());

  const mergedClasses = getAllClassSections(
    mergedStudents,
    (baseDb.classes || []).map(mapClass)
  );

  const effectiveSettings: InfirmarySettings = state.adminSettingsOverride
    ? {
        school_hours_start: normalizeHHMM(
          state.adminSettingsOverride.school_hours_start,
          DEFAULT_INFIRMARY_SETTINGS.school_hours_start
        ),
        school_hours_end: normalizeHHMM(
          state.adminSettingsOverride.school_hours_end,
          DEFAULT_INFIRMARY_SETTINGS.school_hours_end
        ),
        custom_visit_presets: normalizeVisitPresets(baseDb.settings?.custom_visit_presets),
        custom_dropdown_options: normalizeCustomDropdownOptions(
          baseDb.settings?.custom_dropdown_options
        ),
        updated_at: state.adminSettingsOverride.updated_at,
        presets_updated_at: baseDb.settings?.presets_updated_at,
        dropdown_options_updated_at: baseDb.settings?.dropdown_options_updated_at,
      }
    : {
        ...(baseDb.settings || DEFAULT_INFIRMARY_SETTINGS),
        custom_visit_presets: normalizeVisitPresets(baseDb.settings?.custom_visit_presets),
        custom_dropdown_options: normalizeCustomDropdownOptions(
          baseDb.settings?.custom_dropdown_options
        ),
      };

  const mergedVisits = baseDb.visits.map((v) => {
    const stu = studentMap.get(v.student_id);
    const baseUpdated = !stu
      ? {
          ...v,
          ...(v.student_name ? { student_name: formatStudentName(v.student_name) } : {}),
          section: mapClass(v.section || v.class || ''),
          class: mapClass(v.class || v.section || ''),
        }
      : {
          ...v,
          student_name: stu.full_name,
          section: stu.section,
          class: stu.section,
          roll_number: stu.roll_number,
          roll_no: stu.roll_number,
        };
    if (state.adminSettingsOverride && !baseUpdated.shift_overridden) {
      return {
        ...baseUpdated,
        shift_period: classifyVisitShift(baseUpdated.visit_datetime, effectiveSettings),
      };
    }
    return baseUpdated;
  });

  const mergedDispatches = (baseDb.dispatches || []).map((d) => {
    const stu = studentMap.get(d.student_id);
    if (!stu) {
      return {
        ...d,
        student_name: formatStudentName(d.student_name) || d.student_name,
        section: mapClass(d.section),
      };
    }
    return {
      ...d,
      student_name: stu.full_name,
      section: stu.section,
      roll_number: stu.roll_number,
    };
  });

  const syncStudentName = <
    T extends {
      student_id: string;
      student_name?: string;
      section?: string;
      roll_number?: string;
    },
  >(
    rows?: T[]
  ): T[] =>
    (rows || []).map((row) => {
      const stu = studentMap.get(row.student_id);
      if (stu) {
        return {
          ...row,
          student_name: stu.full_name,
          section: stu.section,
          roll_number: stu.roll_number,
        };
      }
      return {
        ...row,
        ...(row.student_name
          ? { student_name: formatStudentName(row.student_name) || row.student_name }
          : {}),
        ...(row.section ? { section: mapClass(row.section) } : {}),
      };
    });

  const deletedMap = state.deletedRecords || {};
  const filterTombstones = <T>(
    rows: T[] | undefined,
    entityType: DeletableEntityType,
    getId: (row: T) => string
  ): T[] => {
    const list = rows || [];
    const tombstones = deletedMap[entityType];
    if (!Array.isArray(tombstones) || tombstones.length === 0) return list;
    const deletedIds = new Set(tombstones);
    return list.filter((row) => !deletedIds.has(getId(row)));
  };

  return {
    ...baseDb,
    students: mergedStudents,
    visits: mergedVisits,
    dispatches: mergedDispatches,
    healthProfiles: filterTombstones(
      baseDb.healthProfiles,
      'healthProfiles',
      (h) => h.health_record_id
    ),
    medicines: filterTombstones(baseDb.medicines, 'medicines', (m) => m.medicine_id),
    items: filterTombstones(baseDb.items, 'items', (it) => it.item_id),
    bills: filterTombstones(baseDb.bills, 'bills', (b) => b.bill_id),
    doctorVisits: filterTombstones(baseDb.doctorVisits, 'doctorVisits', (d) => d.doctor_visit_id),
    doctorVisitCases: filterTombstones(
      syncStudentName(baseDb.doctorVisitCases),
      'doctorVisitCases',
      (c) => c.case_id
    ),
    opdRecords: filterTombstones(syncStudentName(baseDb.opdRecords), 'opdRecords', (o) => o.opd_id),
    medicalCamps: filterTombstones(baseDb.medicalCamps, 'medicalCamps', (c) => c.camp_id),
    campScreenings: filterTombstones(
      syncStudentName(baseDb.campScreenings),
      'campScreenings',
      (sc) => sc.screening_id
    ),
    annualCheckups: filterTombstones(
      syncStudentName(baseDb.annualCheckups),
      'annualCheckups',
      (chk) => chk.checkup_id
    ),
    menstrualLogs: filterTombstones(
      syncStudentName(baseDb.menstrualLogs),
      'menstrualLogs',
      (m) => m.menstrual_id
    ),
    medicalReports: filterTombstones(
      syncStudentName(baseDb.medicalReports),
      'medicalReports',
      (r) => r.report_id
    ),
    users: mergedUsers,
    classes: mergedClasses,
    settings: effectiveSettings,
  };
}

const KNOWN_PLACEHOLDER_PASSWORDS = [
  'CHANGE_ADMIN_PASSWORD',
  'CHANGE_NURSE_PASSWORD',
  'CHANGE_WARDEN_PASSWORD',
];

// Bounded cache of scrypt hashes already verified NOT to be poisoned placeholder passwords.
// Prevents 6x synchronous scryptSync calls per user on every Google Sheets sync cycle (which froze the event loop).
const verifiedNonPoisonedHashes = new Set<string>();
const MAX_VERIFIED_HASH_CACHE = 1000;

function isPoisonedPlaceholderPassword(storedPassword: string): boolean {
  if (isPlaceholderSheetPassword(storedPassword)) return true;
  if (isPasswordHash(storedPassword)) {
    if (verifiedNonPoisonedHashes.has(storedPassword)) {
      return false;
    }
    const poisoned = KNOWN_PLACEHOLDER_PASSWORDS.some(
      (placeholder) => verifyPassword(placeholder, storedPassword).valid
    );
    if (!poisoned) {
      if (verifiedNonPoisonedHashes.size >= MAX_VERIFIED_HASH_CACHE) {
        verifiedNonPoisonedHashes.clear();
      }
      verifiedNonPoisonedHashes.add(storedPassword);
    }
    return poisoned;
  }
  return false;
}

function healPoisonedPlaceholderUsers(users: AppUserRecord[]): AppUserRecord[] {
  const cleaned: AppUserRecord[] = [];
  for (const u of users || []) {
    if (isPoisonedPlaceholderPassword(String(u.password || ''))) {
      // Drop synthetic placeholder rows (e.g. seeded placeholder passwords).
      // Never re-inject deleted default/seed accounts.
      continue;
    }
    if (String(u.role || '').trim().toLowerCase() === 'warden') {
      // Warden role has been removed from the application.
      continue;
    }
    cleaned.push(u);
  }

  // Only ensure at least one active admin exists so administrators can never be locked out
  const hasActiveAdmin = cleaned.some(
    (u) => u.role === 'admin' && u.active_status !== 'Inactive' && Boolean(u.username)
  );
  if (!hasActiveAdmin) {
    const defaultAdmin = SERVER_DEFAULT_USERS.find((u) => u.role === 'admin');
    if (defaultAdmin && !cleaned.some((u) => u.username.toLowerCase() === defaultAdmin.username.toLowerCase())) {
      cleaned.unshift({ ...defaultAdmin });
    }
  }

  return ensureUsersHashed(cleaned.length > 0 ? cleaned : [...SERVER_DEFAULT_USERS]).users;
}

function mergePreservingHashedPasswords(
  incomingUsers: AppUserRecord[],
  existingUsers: AppUserRecord[]
): AppUserRecord[] {
  const existingMap = new Map<string, AppUserRecord>();
  for (const u of existingUsers || []) {
    existingMap.set(u.username.toLowerCase(), u);
  }
  const merged = (incomingUsers || [])
    .filter((u) => !isPlaceholderSheetPassword(u.password))
    .map((u) => {
      const prev = existingMap.get(u.username.toLowerCase());
      if (prev && prev.password === u.password) {
        return u;
      }
      if (prev && isPasswordHash(prev.password) && !isPasswordHash(u.password)) {
        if (!u.password || verifyPassword(u.password, prev.password).valid) {
          return { ...u, password: prev.password };
        }
      }
      return u;
    });
  const baseList = merged.length > 0 ? merged : existingUsers;
  return healPoisonedPlaceholderUsers(baseList);
}

function loadServerState(): ServerState {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    if (fs.existsSync(STATE_FILE)) {
      const rawFile = fs.readFileSync(STATE_FILE, 'utf-8');
      const decryptedJson = decryptStateFileEnvelope(rawFile);
      const parsed = JSON.parse(decryptedJson) as Partial<ServerState>;
      if (parsed && parsed.db && Array.isArray(parsed.db.students)) {
        const savedUrl =
          typeof parsed.appsScriptUrl === 'string' && parsed.appsScriptUrl.trim()
            ? parsed.appsScriptUrl.trim()
            : DEFAULT_APPS_SCRIPT_URL;
        const loaded: ServerState = {
          db: normalizeDbSections(parsed.db),
          appsScriptUrl: savedUrl,
          autoSyncEnabled: parsed.autoSyncEnabled !== false,
          updatedAt: parsed.updatedAt || new Date().toISOString(),
          adminStudentOverrides: parsed.adminStudentOverrides || {},
          adminUserOverrides: parsed.adminUserOverrides || {},
          deletedUsernames: Array.isArray(parsed.deletedUsernames) ? parsed.deletedUsernames : [],
          deletedRecords:
            parsed.deletedRecords && typeof parsed.deletedRecords === 'object'
              ? parsed.deletedRecords
              : {},
          classRenames: parsed.classRenames || {},
          adminSettingsOverride: parsed.adminSettingsOverride || null,
          pendingSheetQueue: Array.isArray(parsed.pendingSheetQueue) ? parsed.pendingSheetQueue : [],
          trustedDevices: Array.isArray(parsed.trustedDevices) ? parsed.trustedDevices : [],
        };
        importTrustedDevices(loaded.trustedDevices);
        loaded.db = normalizeDbSections(applyAdminOverridesToDb(loaded.db, loaded));
        // Self-heal any medicine/item stock balances reverted by an earlier stale Google Sheets pull
        loaded.db = normalizeDbSections(normalizeSheetSyncPayload({}, loaded.db));
        // Automatically heal any accounts poisoned by Google Sheet placeholder passwords & hash with salted scrypt
        loaded.db.users = healPoisonedPlaceholderUsers(loaded.db.users || []);
        // Seed the default 'store' account on existing installs only if no store-role user exists and 'store' was not deleted
        const hasStoreUser = loaded.db.users.some((u) => u.role === 'store');
        const storeWasDeleted = (loaded.deletedUsernames || []).some(
          (u) => String(u).trim().toLowerCase() === 'store'
        );
        if (!hasStoreUser && !storeWasDeleted) {
          const defaultStore = SERVER_DEFAULT_USERS.find((u) => u.role === 'store');
          if (
            defaultStore &&
            !loaded.db.users.some(
              (u) => u.username.toLowerCase() === defaultStore.username.toLowerCase()
            )
          ) {
            loaded.db.users = ensureUsersHashed([...loaded.db.users, { ...defaultStore }]).users;
          }
        }
        if (loaded.adminUserOverrides) {
          for (const [uname, override] of Object.entries(loaded.adminUserOverrides)) {
            if (override.password && !isPasswordHash(override.password)) {
              loaded.adminUserOverrides[uname] = {
                ...override,
                password: hashPassword(override.password),
              };
            }
          }
        }
        saveServerState(loaded, true);
        return loaded;
      }
    }
  } catch (err) {
    console.error('Failed to read server state file, initializing fresh seed database:', err);
  }

  const initialDb = normalizeDbSections(createInitialSeedDatabase());
  initialDb.users = ensureUsersHashed(initialDb.users || SERVER_DEFAULT_USERS).users;

  const initial: ServerState = {
    db: initialDb,
    appsScriptUrl: DEFAULT_APPS_SCRIPT_URL,
    autoSyncEnabled: true,
    updatedAt: new Date().toISOString(),
    adminStudentOverrides: {},
    adminUserOverrides: {},
    deletedUsernames: [],
    deletedRecords: {},
    classRenames: {},
    adminSettingsOverride: null,
    pendingSheetQueue: [],
    trustedDevices: [],
  };
  importTrustedDevices([]);
  saveServerState(initial, true);
  return initial;
}

let lastSavedDbSignature = '';

function computeDbSignature(db: NurseDatabase): string {
  return JSON.stringify({
    students: db.students,
    visits: db.visits,
    measurements: db.measurements,
    healthProfiles: db.healthProfiles,
    dispatches: db.dispatches || [],
    users: db.users || [],
    classes: db.classes || [],
    medicines: db.medicines || [],
    items: db.items || [],
    stockTransactions: db.stockTransactions || [],
    bills: db.bills || [],
    doctorVisits: db.doctorVisits || [],
    doctorVisitCases: db.doctorVisitCases || [],
    opdRecords: db.opdRecords || [],
    medicalCamps: db.medicalCamps || [],
    campScreenings: db.campScreenings || [],
    annualCheckups: db.annualCheckups || [],
    menstrualLogs: db.menstrualLogs || [],
    medicalReports: db.medicalReports || [],
    settings: db.settings || DEFAULT_INFIRMARY_SETTINGS,
  });
}

function writeEncryptedStateAtomically(state: ServerState): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  state.trustedDevices = exportTrustedDevices();
  const encryptedEnvelope = encryptStateFileEnvelope(JSON.stringify(state));
  const tmpFile = `${STATE_FILE}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpFile, encryptedEnvelope, { encoding: 'utf-8', mode: 0o600 });
  try {
    fs.chmodSync(tmpFile, 0o600);
  } catch {
    // Ignore chmod on non-POSIX filesystems
  }
  fs.renameSync(tmpFile, STATE_FILE);
  try {
    fs.chmodSync(STATE_FILE, 0o600);
  } catch {
    // Ignore chmod on non-POSIX filesystems
  }
}

function saveServerState(state: ServerState, force: boolean = false): boolean {
  const sig = computeDbSignature(state.db);
  if (!force && sig === lastSavedDbSignature && fs.existsSync(STATE_FILE)) {
    return false;
  }
  try {
    state.updatedAt = new Date().toISOString();
    writeEncryptedStateAtomically(state);
    lastSavedDbSignature = sig;
    return true;
  } catch (err) {
    console.error('Failed to persist server state:', err);
    return false;
  }
}

let serverState: ServerState = loadServerState();
lastSavedDbSignature = computeDbSignature(serverState.db);

// Completely isolated School Store database (stored separately in school-store-state.json)
let storeDb: StoreDatabase = loadStoreDatabase();

// Track authenticated SSE clients with their role so non-admins NEVER receive staff passwords or Apps Script URL
// and Store users NEVER receive Infirmary/student clinical events
interface SseClientEntry {
  res: express.Response;
  role: AuthRole;
  username: string;
}
const sseClients = new Set<SseClientEntry>();

function broadcastStateUpdate(sourceDeviceId: string = '') {
  const payloadCache = new Map<AuthRole, string>();
  const getPayloadForRole = (role: AuthRole): string => {
    const cached = payloadCache.get(role);
    if (cached) return cached;
    const safe = sanitizeStateForRole(serverState, role, DEFAULT_APPS_SCRIPT_URL);
    const serialized = JSON.stringify({
      type: 'state-update',
      sourceDeviceId,
      ...safe,
      ...(role === 'admin' || role === 'nurse'
        ? { sheetsSyncHealth: getSheetsSyncHealth() }
        : {}),
    });
    payloadCache.set(role, serialized);
    return serialized;
  };

  for (const client of sseClients) {
    // Store terminals are strictly isolated from Infirmary/clinical updates
    if (client.role === 'store') continue;
    try {
      client.res.write(`data: ${getPayloadForRole(client.role)}\n\n`);
    } catch {
      sseClients.delete(client);
    }
  }
}

function broadcastStoreUpdate(sourceDeviceId: string = '') {
  const serialized = JSON.stringify({
    type: 'store-state-update',
    sourceDeviceId,
    storeDb,
    updatedAt: storeDb.updatedAt,
  });
  for (const client of sseClients) {
    // Only School Store staff and Administrators receive store inventory updates
    if (client.role !== 'store' && client.role !== 'admin') continue;
    try {
      client.res.write(`data: ${serialized}\n\n`);
    } catch {
      sseClients.delete(client);
    }
  }
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number = 12000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function safeParseJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const SHEETS_PERMISSION_COOLDOWN_MS = 10 * 60 * 1000; // 10 min pause on write-permission denial
let sheetsWriteBlockedUntil = 0;
let sheetsWriteBlockReason: string | null = null;
let sheetsWriteBlockLogged = false;
let lastRemoteVisitIds: Set<string> | null = null;
let lastRemoteTxnIds: Set<string> | null = null;
let lastSheetsSyncAt: string | null = null;
let lastSheetsSyncMessage: string | null = null;

function getSheetsSyncHealth(): SheetsSyncHealth {
  const queue = serverState.pendingSheetQueue || [];
  let unsyncedVisitsCount = 0;
  if (lastRemoteVisitIds) {
    for (const v of serverState.db.visits || []) {
      if (v.visit_id && !lastRemoteVisitIds.has(v.visit_id)) {
        unsyncedVisitsCount += 1;
      }
    }
  } else {
    unsyncedVisitsCount = queue.filter(
      (q) => q.action === 'createVisit' || q.action === 'recordVisit'
    ).length;
  }

  let unsyncedStockTxnsCount = 0;
  if (lastRemoteTxnIds) {
    for (const t of serverState.db.stockTransactions || []) {
      if (t.txn_id && !lastRemoteTxnIds.has(t.txn_id)) {
        unsyncedStockTxnsCount += 1;
      }
    }
  } else {
    unsyncedStockTxnsCount = queue.filter(
      (q) => q.action === 'addStockTransaction' || q.action === 'upsertMedicine' || q.action === 'upsertItem'
    ).length;
  }

  const unsyncedCount = Math.max(unsyncedVisitsCount + unsyncedStockTxnsCount, queue.length);
  return {
    writeBlocked: Boolean(sheetsWriteBlockReason),
    unsyncedCount,
    unsyncedVisitsCount,
    unsyncedStockTxnsCount,
    lastError: sheetsWriteBlockReason,
    lastSyncedAt: lastSheetsSyncAt,
  };
}

function resetSheetsWriteCircuitBreaker(): void {
  sheetsWriteBlockedUntil = 0;
  sheetsWriteBlockReason = null;
  sheetsWriteBlockLogged = false;
}

function isSheetsWriteBlocked(): boolean {
  if (sheetsWriteBlockedUntil > Date.now()) {
    return true;
  }
  if (sheetsWriteBlockedUntil !== 0) {
    // Cooldown expired — allow one fresh probe without losing last reason until write succeeds
    sheetsWriteBlockedUntil = 0;
    sheetsWriteBlockLogged = false;
  }
  return false;
}

function recordSheetsWritePermissionBlock(friendlyMessage: string): void {
  const wasBlocked = Boolean(sheetsWriteBlockReason);
  sheetsWriteBlockedUntil = Date.now() + SHEETS_PERMISSION_COOLDOWN_MS;
  sheetsWriteBlockReason = friendlyMessage;
  const health = getSheetsSyncHealth();
  lastSheetsSyncAt = new Date().toISOString();
  lastSheetsSyncMessage =
    health.unsyncedCount > 0
      ? `Read from Google Sheets, but ${health.unsyncedVisitsCount} visit(s) and ${health.unsyncedStockTxnsCount} stock update(s) are waiting for Sheet write permission. ${friendlyMessage}`
      : friendlyMessage;
  if (!sheetsWriteBlockLogged) {
    sheetsWriteBlockLogged = true;
    console.warn(`[Google Sheets] ${friendlyMessage}`);
  }
  if (!wasBlocked) {
    broadcastStateUpdate('sheets-health');
  }
}

async function forwardToAppsScriptWithData(
  payload: Record<string, unknown>,
  timeoutMs: number = 15000
): Promise<{
  ok: boolean;
  data: Record<string, unknown> | null;
  errorKind?: AppsScriptErrorKind;
  errorMessage?: string;
}> {
  const url = serverState.appsScriptUrl.trim();
  if (!url) {
    return {
      ok: false,
      data: null,
      errorKind: 'other',
      errorMessage: 'No Google Apps Script URL configured.',
    };
  }
  try {
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        redirect: 'follow',
      },
      timeoutMs
    );
    if (!res.ok) {
      return {
        ok: false,
        data: null,
        errorKind: 'other',
        errorMessage: `Google Sheets returned HTTP ${res.status}.`,
      };
    }
    const rawText = await res.text();
    const data = safeParseJsonObject(rawText);
    if (!data) {
      return {
        ok: false,
        data: null,
        errorKind: 'other',
        errorMessage: 'Google Sheets returned a non-JSON response (check Web App access permissions).',
      };
    }
    if (data.status === 'error') {
      const classified = classifyAppsScriptError(data.message);
      if (classified.kind === 'duplicate') {
        resetSheetsWriteCircuitBreaker();
        return { ok: true, data };
      }
      if (classified.kind === 'permission') {
        recordSheetsWritePermissionBlock(classified.friendlyMessage);
        return {
          ok: false,
          data,
          errorKind: 'permission',
          errorMessage: classified.friendlyMessage,
        };
      }
      if (classified.kind === 'lock_timeout') {
        console.warn(`[Google Sheets] Action "${String(payload.action || '')}" hit lock timeout; retrying later.`);
        return {
          ok: false,
          data,
          errorKind: 'lock_timeout',
          errorMessage: classified.friendlyMessage,
        };
      }
      console.error(
        'Google Apps Script error for action',
        payload.action,
        ':',
        classified.friendlyMessage
      );
      return {
        ok: false,
        data,
        errorKind: classified.kind,
        errorMessage: classified.friendlyMessage,
      };
    }
    resetSheetsWriteCircuitBreaker();
    return { ok: true, data };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[Google Sheets] Network error forwarding action:', msg);
    return { ok: false, data: null, errorKind: 'other', errorMessage: msg };
  }
}

async function forwardToAppsScript(payload: Record<string, unknown>): Promise<boolean> {
  const result = await forwardToAppsScriptWithData(payload, 25000);
  return result.ok;
}

// Monotonic counter incremented on every local mutation so an in-flight background pull
// from Google Sheets can NEVER overwrite newer local Admin/clinical changes.
let mutationGeneration = 0;

function markLocalMutation(): void {
  mutationGeneration += 1;
}

function persistStateMetadataOnly(): void {
  try {
    writeEncryptedStateAtomically(serverState);
  } catch (err) {
    console.error('Failed to persist queue state:', err);
  }
}

const MAX_SHEET_WRITE_ATTEMPTS = 6;
const MAX_PENDING_QUEUE_SIZE = 500;
const SHEET_RETRY_BACKOFF_MS = [2000, 4000, 8000, 15000, 30000];
let sheetWriteWorkerRunning = false;
let inFlightQueueItemId: string | null = null;
let sheetWriteRetryTimer: ReturnType<typeof setTimeout> | null = null;

function hasPendingSheetWrites(): boolean {
  return sheetWriteWorkerRunning || (serverState.pendingSheetQueue?.length || 0) > 0;
}

function enqueueSheetWrite(
  payload: Record<string, unknown>,
  entityKey?: string
): void {
  markLocalMutation();
  const queue = Array.isArray(serverState.pendingSheetQueue)
    ? [...serverState.pendingSheetQueue]
    : [];

  // Coalesce superseded queued writes for the same entity (without disturbing an in-flight item)
  const filtered = entityKey
    ? queue.filter((item) => item.id === inFlightQueueItemId || item.entityKey !== entityKey)
    : queue;

  const entry: QueuedSheetWrite = {
    id: crypto.randomUUID(),
    action: String(payload.action || ''),
    payload,
    entityKey,
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  filtered.push(entry);

  if (filtered.length > MAX_PENDING_QUEUE_SIZE) {
    filtered.splice(0, filtered.length - MAX_PENDING_QUEUE_SIZE);
  }
  serverState.pendingSheetQueue = filtered;
  persistStateMetadataOnly();
  void drainSheetWriteQueue();
}

function enqueueSheetWritesBatch(
  entries: Array<{ payload: Record<string, unknown>; entityKey?: string }>
): void {
  if (entries.length === 0) return;
  markLocalMutation();
  let queue = Array.isArray(serverState.pendingSheetQueue)
    ? [...serverState.pendingSheetQueue]
    : [];
  const nowIso = new Date().toISOString();

  for (const { payload, entityKey } of entries) {
    if (entityKey) {
      queue = queue.filter((item) => item.id === inFlightQueueItemId || item.entityKey !== entityKey);
    }
    queue.push({
      id: crypto.randomUUID(),
      action: String(payload.action || ''),
      payload,
      entityKey,
      createdAt: nowIso,
      attempts: 0,
    });
  }

  if (queue.length > MAX_PENDING_QUEUE_SIZE) {
    queue.splice(0, queue.length - MAX_PENDING_QUEUE_SIZE);
  }
  serverState.pendingSheetQueue = queue;
  persistStateMetadataOnly();
  void drainSheetWriteQueue();
}

function onSheetWriteSucceeded(item: QueuedSheetWrite): void {
  // Keep in-memory remote ID caches immediately consistent with confirmed queued writes
  if (item.action === 'createVisit' || item.action === 'recordVisit') {
    const vid = String((item.payload.visit as { visit_id?: string } | undefined)?.visit_id || '').trim();
    if (vid && lastRemoteVisitIds) {
      lastRemoteVisitIds.add(vid);
    }
  } else if (item.action === 'addStockTransaction') {
    const tid = String(
      (item.payload.transaction as { txn_id?: string } | undefined)?.txn_id || ''
    ).trim();
    if (tid && lastRemoteTxnIds) {
      lastRemoteTxnIds.add(tid);
    }
  }

  const remainingQueue = serverState.pendingSheetQueue || [];
  const hasNewerForSameEntity = Boolean(
    item.entityKey && remainingQueue.some((q) => q.entityKey === item.entityKey)
  );
  if (hasNewerForSameEntity) return;

  if (item.action === 'upsertUser' && item.entityKey?.startsWith('user:')) {
    const uname = item.entityKey.slice('user:'.length).toLowerCase();
    if (serverState.adminUserOverrides && uname in serverState.adminUserOverrides) {
      const next = { ...serverState.adminUserOverrides };
      delete next[uname];
      serverState.adminUserOverrides = next;
    }
  } else if (item.action === 'deleteUser' && item.entityKey?.startsWith('user:')) {
    const uname = item.entityKey.slice('user:'.length).toLowerCase();
    serverState.deletedUsernames = (serverState.deletedUsernames || []).filter(
      (u) => u.toLowerCase() !== uname
    );
  } else if (
    (item.action === 'createStudent' || item.action === 'updateStudent') &&
    item.entityKey?.startsWith('student:')
  ) {
    const sid = item.entityKey.slice('student:'.length);
    if (serverState.adminStudentOverrides && sid in serverState.adminStudentOverrides) {
      const next = { ...serverState.adminStudentOverrides };
      delete next[sid];
      serverState.adminStudentOverrides = next;
    }
  } else if (item.action === 'updateSettings' && item.entityKey === 'settings:hours') {
    serverState.adminSettingsOverride = null;
  } else if (item.action === 'renameClass' && item.entityKey?.startsWith('renameClass:')) {
    const oldLower = item.entityKey.slice('renameClass:'.length).toLowerCase();
    if (serverState.classRenames && oldLower in serverState.classRenames) {
      const next = { ...serverState.classRenames };
      delete next[oldLower];
      serverState.classRenames = next;
    }
    // Also clear per-student overrides created by this class rename if no newer student write is queued
    const newNameLower = String(item.payload.newName || '').trim().toLowerCase();
    if (newNameLower && serverState.adminStudentOverrides) {
      const nextStuOverrides = { ...serverState.adminStudentOverrides };
      for (const [sid, stu] of Object.entries(nextStuOverrides)) {
        const hasPendingStu = remainingQueue.some((q) => q.entityKey === `student:${sid}`);
        if (!hasPendingStu && stu.section.toLowerCase() === newNameLower) {
          delete nextStuOverrides[sid];
        }
      }
      serverState.adminStudentOverrides = nextStuOverrides;
    }
  } else if (item.action === 'deleteMedicine' && item.payload.medicine_id) {
    clearDeletedEntityIds('medicines', [String(item.payload.medicine_id)]);
  } else if (item.action === 'deleteItem' && item.payload.item_id) {
    clearDeletedEntityIds('items', [String(item.payload.item_id)]);
  } else if (item.action === 'deleteBill' && item.payload.bill_id) {
    clearDeletedEntityIds('bills', [String(item.payload.bill_id)]);
  } else if (item.action === 'deleteDoctorVisit' && item.payload.doctor_visit_id) {
    clearDeletedEntityIds('doctorVisits', [String(item.payload.doctor_visit_id)]);
  } else if (item.action === 'deleteDoctorVisitCase' && item.payload.case_id) {
    clearDeletedEntityIds('doctorVisitCases', [String(item.payload.case_id)]);
  } else if (item.action === 'deleteOpd' && item.payload.opd_id) {
    clearDeletedEntityIds('opdRecords', [String(item.payload.opd_id)]);
  } else if (item.action === 'deleteMedicalCamp' && item.payload.camp_id) {
    clearDeletedEntityIds('medicalCamps', [String(item.payload.camp_id)]);
  } else if (item.action === 'deleteCampScreening' && item.payload.screening_id) {
    clearDeletedEntityIds('campScreenings', [String(item.payload.screening_id)]);
  } else if (item.action === 'deleteAnnualCheckup' && item.payload.checkup_id) {
    clearDeletedEntityIds('annualCheckups', [String(item.payload.checkup_id)]);
  } else if (item.action === 'deleteMenstrualLog' && item.payload.menstrual_id) {
    clearDeletedEntityIds('menstrualLogs', [String(item.payload.menstrual_id)]);
  } else if (item.action === 'deleteMedicalReport' && item.payload.report_id) {
    clearDeletedEntityIds('medicalReports', [String(item.payload.report_id)]);
  } else if (item.action === 'storeDeleteItem' && item.payload.item_id) {
    clearDeletedEntityIds('storeItems', [String(item.payload.item_id)]);
  } else if (item.action === 'storeDeleteStaff' && item.payload.staff_id) {
    clearDeletedEntityIds('storeStaff', [String(item.payload.staff_id)]);
  } else if (item.action === 'storeDeleteBill' && item.payload.bill_id) {
    clearDeletedEntityIds('storeBills', [String(item.payload.bill_id)]);
  } else if (item.action === 'storeDeleteTransaction' && item.payload.txn_id) {
    clearDeletedEntityIds('storeTransactions', [String(item.payload.txn_id)]);
  }
}

async function drainSheetWriteQueue(): Promise<void> {
  if (sheetWriteWorkerRunning) return;
  const url = serverState.appsScriptUrl.trim();
  if (!url) return;
  if (isSheetsWriteBlocked()) return;

  if (sheetWriteRetryTimer) {
    clearTimeout(sheetWriteRetryTimer);
    sheetWriteRetryTimer = null;
  }

  sheetWriteWorkerRunning = true;
  try {
    while (serverState.pendingSheetQueue && serverState.pendingSheetQueue.length > 0) {
      if (isSheetsWriteBlocked()) {
        break;
      }
      const now = Date.now();
      const readyIdx = serverState.pendingSheetQueue.findIndex(
        (item) => !item.nextRetryAt || item.nextRetryAt <= now
      );
      if (readyIdx === -1) {
        const earliest = Math.min(
          ...serverState.pendingSheetQueue.map((i) => i.nextRetryAt || now + 3000)
        );
        const delay = Math.max(500, earliest - now);
        sheetWriteRetryTimer = setTimeout(() => {
          sheetWriteRetryTimer = null;
          void drainSheetWriteQueue();
        }, delay);
        break;
      }

      const item = serverState.pendingSheetQueue[readyIdx];
      inFlightQueueItemId = item.id;
      const result = await forwardToAppsScriptWithData(item.payload, 25000);
      inFlightQueueItemId = null;

      if (result.ok) {
        serverState.pendingSheetQueue = (serverState.pendingSheetQueue || []).filter(
          (q) => q.id !== item.id
        );
        onSheetWriteSucceeded(item);
        persistStateMetadataOnly();
      } else if (result.errorKind === 'permission') {
        // Keep the record safely queued locally and pause retries until permissions are restored
        const resumeAt = Date.now() + SHEETS_PERMISSION_COOLDOWN_MS;
        serverState.pendingSheetQueue = (serverState.pendingSheetQueue || []).map((q) =>
          q.id === item.id ? { ...q, nextRetryAt: resumeAt } : q
        );
        persistStateMetadataOnly();
        sheetWriteRetryTimer = setTimeout(() => {
          sheetWriteRetryTimer = null;
          void drainSheetWriteQueue();
        }, SHEETS_PERMISSION_COOLDOWN_MS);
        break;
      } else {
        const nextAttempts = (item.attempts || 0) + 1;
        if (nextAttempts >= MAX_SHEET_WRITE_ATTEMPTS) {
          console.warn(
            `[Google Sheets] Deferred write "${item.action}" after ${nextAttempts} failed attempts (local record preserved).`
          );
          serverState.pendingSheetQueue = (serverState.pendingSheetQueue || []).filter(
            (q) => q.id !== item.id
          );
          persistStateMetadataOnly();
        } else {
          const backoffMs =
            SHEET_RETRY_BACKOFF_MS[Math.min(nextAttempts - 1, SHEET_RETRY_BACKOFF_MS.length - 1)];
          serverState.pendingSheetQueue = (serverState.pendingSheetQueue || []).map((q) =>
            q.id === item.id
              ? { ...q, attempts: nextAttempts, nextRetryAt: Date.now() + backoffMs }
              : q
          );
          persistStateMetadataOnly();
          sheetWriteRetryTimer = setTimeout(() => {
            sheetWriteRetryTimer = null;
            void drainSheetWriteQueue();
          }, backoffMs);
          break;
        }
      }
    }
  } finally {
    inFlightQueueItemId = null;
    sheetWriteWorkerRunning = false;
  }
}

async function flushSheetWriteQueue(maxWaitMs: number = 18000): Promise<void> {
  if (!serverState.pendingSheetQueue || serverState.pendingSheetQueue.length === 0) {
    return;
  }
  // Clear backoff timers so manual sync flushes immediately
  serverState.pendingSheetQueue = serverState.pendingSheetQueue.map((item) => ({
    ...item,
    nextRetryAt: undefined,
  }));
  void drainSheetWriteQueue();
  const deadline = Date.now() + maxWaitMs;
  while (hasPendingSheetWrites() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

interface RemoteBackfillPayload {
  students?: Array<Partial<StudentRecord>>;
  visits?: Array<Partial<VisitRecord>>;
  measurements?: Array<Partial<Record<keyof MeasurementRecord, string | number>>>;
  healthProfiles?: Array<Partial<HealthProfileRecord>>;
  medicines?: Array<Partial<MedicineInventoryRecord>>;
  items?: Array<Partial<ItemInventoryRecord>>;
  stockTransactions?: Array<Partial<StockTransactionRecord>>;
  bills?: Array<Partial<BillRecord>>;
  doctorVisits?: Array<Partial<DoctorVisitSession>>;
  doctorVisitCases?: Array<Partial<DoctorVisitCase>>;
  opdRecords?: Array<Partial<OpdRecord>>;
  medicalCamps?: Array<Partial<MedicalCampRecord>>;
  campScreenings?: Array<Partial<CampScreeningRecord>>;
  annualCheckups?: Array<Partial<AnnualCheckupRecord>>;
  menstrualLogs?: Array<Partial<MenstrualLogRecord>>;
  medicalReports?: Array<Partial<MedicalReportRecord>>;
  storeItems?: Array<Partial<StoreItemRecord>>;
  storeStaff?: Array<Partial<StoreStaffRecord>>;
  storeTransactions?: Array<Partial<StoreTransactionRecord>>;
  storeBills?: Array<Partial<StoreBillRecord>>;
  storeSettings?: Partial<StoreSettings> | null;
}

function isTimestampNewer(localTs?: string, remoteTs?: string): boolean {
  const localMs = localTs ? Date.parse(localTs) : Number.NaN;
  const remoteMs = remoteTs ? Date.parse(remoteTs) : Number.NaN;
  if (Number.isFinite(localMs) && Number.isFinite(remoteMs)) {
    return localMs > remoteMs;
  }
  return Boolean(localTs && !remoteTs);
}

function getAttachmentExtFromMime(mimeType: string): 'pdf' | 'doc' | 'docx' | 'png' | 'webp' | 'jpg' {
  const lower = mimeType.toLowerCase();
  if (lower === 'application/pdf' || lower.includes('pdf')) return 'pdf';
  if (
    lower === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lower.includes('wordprocessingml')
  ) {
    return 'docx';
  }
  if (lower === 'application/msword' || lower.includes('msword')) return 'doc';
  if (lower.includes('png')) return 'png';
  if (lower.includes('webp')) return 'webp';
  return 'jpg';
}

const ALLOWED_CLINICAL_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

async function uploadImageDataUrlToDrive(params: {
  action: 'uploadBillImage' | 'uploadOpdImage' | 'uploadMedicalReportImage' | 'uploadStoreBillImage';
  idField: 'bill_id' | 'opd_id' | 'report_id';
  recordId: string;
  filenameBase: string;
  imageDataUrl: string;
  originalFileName?: string;
}): Promise<{ drive_file_id?: string; image_url?: string } | null> {
  if (!serverState.appsScriptUrl.trim()) return null;
  const commaIdx = params.imageDataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = params.imageDataUrl.slice(0, commaIdx);
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const rawMime = mimeMatch ? mimeMatch[1].trim().toLowerCase() : 'image/jpeg';
  if (!ALLOWED_CLINICAL_UPLOAD_MIMES.has(rawMime)) return null;
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const base64Data = params.imageDataUrl.slice(commaIdx + 1).trim();
  if (!base64Data) return null;
  const ext = getAttachmentExtFromMime(mimeType);
  const stemSlug = params.originalFileName
    ? params.originalFileName
        .replace(/\.[^.]+$/, '')
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32)
    : '';
  const filename = stemSlug
    ? `${params.filenameBase}_${stemSlug}.${ext}`
    : `${params.filenameBase}.${ext}`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const driveUpload = await forwardToAppsScriptWithData(
      {
        action: params.action,
        [params.idField]: params.recordId,
        filename,
        mimeType,
        base64Data,
      },
      30000
    );
    if (driveUpload.ok && driveUpload.data) {
      const rawFileId =
        typeof driveUpload.data.drive_file_id === 'string'
          ? driveUpload.data.drive_file_id.trim()
          : '';
      const drive_file_id = /^[a-zA-Z0-9_-]{10,120}$/.test(rawFileId)
        ? rawFileId.slice(0, 128)
        : undefined;
      const rawUrl =
        typeof driveUpload.data.image_url === 'string'
          ? driveUpload.data.image_url.trim()
          : '';
      const image_url =
        rawUrl && /^https:\/\/[^\s]+$/i.test(rawUrl)
          ? rawUrl.slice(0, 400)
          : drive_file_id
            ? `https://drive.google.com/uc?export=view&id=${encodeURIComponent(drive_file_id)}`
            : undefined;
      if (drive_file_id || image_url) {
        return { drive_file_id, image_url };
      }
    }
    if (driveUpload.errorKind === 'permission' || driveUpload.errorKind === 'unsupported') {
      break;
    }
    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
  }
  return null;
}

let pendingDriveUploadInFlight = false;

/**
 * Retries archiving any local OPD, Student Medical Report, or Bill files (images, PDFs, Word docs)
 * that were saved locally (image_data_url) while Google Drive was temporarily unreachable.
 */
async function retryPendingAttachmentDriveUploads(maxUploads: number = 6): Promise<number> {
  if (pendingDriveUploadInFlight) return 0;
  if (!serverState.appsScriptUrl.trim() || isSheetsWriteBlocked()) return 0;
  pendingDriveUploadInFlight = true;
  let uploadedCount = 0;
  let stateChanged = false;
  try {
    // 1. Pending OPD slip / report attachments
    const nextOpd = [...(serverState.db.opdRecords || [])];
    for (let idx = 0; idx < nextOpd.length && uploadedCount < maxUploads; idx++) {
      const record = nextOpd[idx];
      const imgs = getOpdImages(record);
      const needsUpload = imgs.some((img) => img.image_data_url && !img.drive_file_id && !img.image_url);
      if (!needsUpload) continue;
      const safeStuSlug = (record.student_name || 'Student').replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 24) || 'Student';
      let recordUpdated = false;
      const updatedImgs: OpdImageAttachment[] = [];
      for (let i = 0; i < imgs.length; i++) {
        const img = imgs[i];
        if (img.image_data_url && !img.drive_file_id && !img.image_url && uploadedCount < maxUploads) {
          const suffix = imgs.length > 1 ? `_${i + 1}` : '';
          const uploaded = await uploadImageDataUrlToDrive({
            action: 'uploadOpdImage',
            idField: 'opd_id',
            recordId: record.opd_id,
            filenameBase: `${record.opd_id}_${safeStuSlug}${suffix}`,
            imageDataUrl: img.image_data_url,
            originalFileName: img.file_name || img.label,
          });
          if (uploaded) {
            uploadedCount++;
            recordUpdated = true;
            updatedImgs.push({
              ...img,
              drive_file_id: uploaded.drive_file_id,
              image_url: uploaded.image_url,
            });
            continue;
          }
        }
        updatedImgs.push(img);
      }
      if (recordUpdated) {
        const primary = updatedImgs[0];
        nextOpd[idx] = {
          ...record,
          drive_file_id: primary?.drive_file_id,
          image_url: primary?.image_url,
          image_data_url: primary?.image_data_url,
          images: updatedImgs,
        };
        stateChanged = true;
      }
    }
    if (stateChanged) {
      serverState.db.opdRecords = nextOpd;
    }

    // 2. Pending Student Medical Report attachments
    let reportsChanged = false;
    const nextReports = [...(serverState.db.medicalReports || [])];
    for (let idx = 0; idx < nextReports.length && uploadedCount < maxUploads; idx++) {
      const record = nextReports[idx];
      const imgs = getMedicalReportImages(record);
      const needsUpload = imgs.some((img) => img.image_data_url && !img.drive_file_id && !img.image_url);
      if (!needsUpload) continue;
      const safeStuSlug = (record.student_name || 'Student').replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 24) || 'Student';
      let recordUpdated = false;
      const updatedImgs: OpdImageAttachment[] = [];
      for (let i = 0; i < imgs.length; i++) {
        const img = imgs[i];
        if (img.image_data_url && !img.drive_file_id && !img.image_url && uploadedCount < maxUploads) {
          const suffix = imgs.length > 1 ? `_p${i + 1}` : '';
          const uploaded = await uploadImageDataUrlToDrive({
            action: 'uploadMedicalReportImage',
            idField: 'report_id',
            recordId: record.report_id,
            filenameBase: `${record.report_id}_${safeStuSlug}${suffix}`,
            imageDataUrl: img.image_data_url,
            originalFileName: img.file_name || img.label,
          });
          if (uploaded) {
            uploadedCount++;
            recordUpdated = true;
            updatedImgs.push({
              ...img,
              drive_file_id: uploaded.drive_file_id,
              image_url: uploaded.image_url,
            });
            continue;
          }
        }
        updatedImgs.push(img);
      }
      if (recordUpdated) {
        const primary = updatedImgs[0];
        nextReports[idx] = {
          ...record,
          drive_file_id: primary?.drive_file_id,
          image_url: primary?.image_url,
          image_data_url: primary?.image_data_url,
          images: updatedImgs,
        };
        reportsChanged = true;
        stateChanged = true;
      }
    }
    if (reportsChanged) {
      serverState.db.medicalReports = nextReports;
    }

    // 3. Pending Bill receipt images
    let billsChanged = false;
    const nextBills = [...(serverState.db.bills || [])];
    for (let idx = 0; idx < nextBills.length && uploadedCount < maxUploads; idx++) {
      const bill = nextBills[idx];
      if (!bill.image_data_url || bill.drive_file_id || bill.image_url) continue;
      const safeVendorSlug = (bill.vendor_name || 'Bill').replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 28) || 'Bill';
      const uploaded = await uploadImageDataUrlToDrive({
        action: 'uploadBillImage',
        idField: 'bill_id',
        recordId: bill.bill_id,
        filenameBase: `${bill.bill_id}_${safeVendorSlug}`,
        imageDataUrl: bill.image_data_url,
      });
      if (uploaded) {
        uploadedCount++;
        nextBills[idx] = {
          ...bill,
          drive_file_id: uploaded.drive_file_id,
          image_url: uploaded.image_url,
        };
        billsChanged = true;
        stateChanged = true;
      }
    }
    if (billsChanged) {
      serverState.db.bills = nextBills;
    }

    // 4. Pending School Store bill receipt images (stored in SVAI Docs / School Store Bills)
    let storeBillsChanged = false;
    const nextStoreBills = [...(storeDb.bills || [])];
    for (let idx = 0; idx < nextStoreBills.length && uploadedCount < maxUploads; idx++) {
      const bill = nextStoreBills[idx];
      if (!bill.image_data_url || bill.drive_file_id || bill.image_url) continue;
      const safeVendorSlug =
        (bill.vendor_name || 'StoreBill').replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 28) || 'StoreBill';
      const uploaded = await uploadImageDataUrlToDrive({
        action: 'uploadStoreBillImage',
        idField: 'bill_id',
        recordId: bill.bill_id,
        filenameBase: `${bill.bill_id}_${safeVendorSlug}`,
        imageDataUrl: bill.image_data_url,
      });
      if (uploaded) {
        uploadedCount++;
        const updatedBill: StoreBillRecord = {
          ...bill,
          drive_file_id: uploaded.drive_file_id,
          image_url: uploaded.image_url,
        };
        nextStoreBills[idx] = updatedBill;
        storeBillsChanged = true;
      }
    }
    if (storeBillsChanged) {
      storeDb = {
        ...storeDb,
        bills: nextStoreBills,
        revision: (storeDb.revision || 0) + 1,
        updatedAt: new Date().toISOString(),
      };
      saveStoreDatabase(storeDb);
      broadcastStoreUpdate('drive-backfill');
    }

    if (stateChanged) {
      saveServerState(serverState, true);
      broadcastStateUpdate('drive-backfill');
    }
  } finally {
    pendingDriveUploadInFlight = false;
  }
  return uploadedCount;
}

function sanitizeStoreBillForSheet(bill: StoreBillRecord) {
  const { image_data_url: _omit, ...rest } = bill;
  return rest;
}

function serializeStoreDbForSheet(sdb: StoreDatabase) {
  return {
    items: sdb.items || [],
    staff: sdb.staff || [],
    transactions: (sdb.transactions || []).map((t) => ({
      ...t,
      is_reversal: t.is_reversal ? 'true' : '',
    })),
    bills: (sdb.bills || []).map(sanitizeStoreBillForSheet),
    settings: sdb.settings,
    updatedAt: sdb.updatedAt,
  };
}

async function pushMissingToAppsScript(remoteData: RemoteBackfillPayload): Promise<number> {
  const url = serverState.appsScriptUrl.trim();
  if (!url) return 0;
  if (isSheetsWriteBlocked()) return 0;

  // First retry any OPD, Medical Report, or Bill photos that still only exist locally
  await retryPendingAttachmentDriveUploads(6);

  const remoteVisitIds = new Set(
    (Array.isArray(remoteData.visits) ? remoteData.visits : [])
      .map((v) => String(v?.visit_id || '').trim())
      .filter(Boolean)
  );
  // Push visits in chronological order so older visits appear first in the sheet
  const missingVisits = [...serverState.db.visits]
    .filter((v) => v.visit_id && !remoteVisitIds.has(v.visit_id))
    .reverse();

  const remoteMeasIds = new Set(
    (Array.isArray(remoteData.measurements) ? remoteData.measurements : [])
      .map((m) => String(m?.measurement_id || '').trim())
      .filter(Boolean)
  );
  const missingMeasurements = [...serverState.db.measurements]
    .filter((m) => m.measurement_id && !remoteMeasIds.has(m.measurement_id))
    .reverse();

  const remoteProfileIds = new Set(
    (Array.isArray(remoteData.healthProfiles) ? remoteData.healthProfiles : [])
      .map((h) => String(h?.health_record_id || '').trim())
      .filter(Boolean)
  );
  const missingProfiles = [...serverState.db.healthProfiles]
    .filter((h) => h.health_record_id && !remoteProfileIds.has(h.health_record_id))
    .reverse();

  const remoteTxnIds = new Set(
    (Array.isArray(remoteData.stockTransactions) ? remoteData.stockTransactions : [])
      .map((t) => String(t?.txn_id || '').trim())
      .filter(Boolean)
  );
  const missingStockTxns = [...(serverState.db.stockTransactions || [])]
    .filter((t) => t.txn_id && !remoteTxnIds.has(t.txn_id))
    .reverse();

  const remoteMedById = new Map<string, Partial<MedicineInventoryRecord>>();
  for (const rm of Array.isArray(remoteData.medicines) ? remoteData.medicines : []) {
    const id = String(rm?.medicine_id || '').trim();
    if (id) remoteMedById.set(id, rm);
  }
  const changedMedicines = (serverState.db.medicines || []).filter((m) => {
    const rm = remoteMedById.get(m.medicine_id);
    if (!rm) return true;
    const remoteStock = Number(rm.current_stock);
    return (
      isTimestampNewer(m.updated_at, String(rm.updated_at || '')) ||
      (Number.isFinite(remoteStock) && remoteStock !== m.current_stock && !isTimestampNewer(String(rm.updated_at || ''), m.updated_at))
    );
  });

  const remoteItemById = new Map<string, Partial<ItemInventoryRecord>>();
  for (const ri of Array.isArray(remoteData.items) ? remoteData.items : []) {
    const id = String(ri?.item_id || '').trim();
    if (id) remoteItemById.set(id, ri);
  }
  const changedItems = (serverState.db.items || []).filter((it) => {
    const ri = remoteItemById.get(it.item_id);
    if (!ri) return true;
    const remoteStock = Number(ri.current_stock);
    return (
      isTimestampNewer(it.updated_at, String(ri.updated_at || '')) ||
      (Number.isFinite(remoteStock) && remoteStock !== it.current_stock && !isTimestampNewer(String(ri.updated_at || ''), it.updated_at))
    );
  });

  const remoteBillIds = new Set(
    (Array.isArray(remoteData.bills) ? remoteData.bills : [])
      .map((b) => String(b?.bill_id || '').trim())
      .filter(Boolean)
  );
  const missingBills = (serverState.db.bills || [])
    .filter((b) => b.bill_id && !remoteBillIds.has(b.bill_id))
    .map(({ image_data_url: _omit, ...rest }) => rest);

  const remoteDocVisitIds = new Set(
    (Array.isArray(remoteData.doctorVisits) ? remoteData.doctorVisits : [])
      .map((d) => String(d?.doctor_visit_id || '').trim())
      .filter(Boolean)
  );
  const missingDoctorVisits = (serverState.db.doctorVisits || []).filter(
    (d) => d.doctor_visit_id && !remoteDocVisitIds.has(d.doctor_visit_id)
  );

  const remoteDocCaseIds = new Set(
    (Array.isArray(remoteData.doctorVisitCases) ? remoteData.doctorVisitCases : [])
      .map((c) => String(c?.case_id || '').trim())
      .filter(Boolean)
  );
  const missingDoctorVisitCases = (serverState.db.doctorVisitCases || []).filter(
    (c) => c.case_id && !remoteDocCaseIds.has(c.case_id)
  );

  const remoteOpdById = new Map<string, Partial<OpdRecord>>();
  for (const o of Array.isArray(remoteData.opdRecords) ? remoteData.opdRecords : []) {
    const id = String(o?.opd_id || '').trim();
    if (id) remoteOpdById.set(id, o);
  }
  const missingOpdRecords = (serverState.db.opdRecords || [])
    .filter((o) => {
      if (!o.opd_id) return false;
      const remote = remoteOpdById.get(o.opd_id);
      if (!remote) return true;
      const localDriveIds = getOpdImages(o).map((i) => i.drive_file_id).filter(Boolean).join('\n');
      const remoteDriveIds = String(remote.drive_file_id || '').trim();
      return Boolean(localDriveIds && localDriveIds !== remoteDriveIds);
    })
    .map((o) => {
      const imgs = getOpdImages(o);
      const { image_data_url: _omit, images: _omitImages, ...rest } = o;
      return {
        ...rest,
        drive_file_id: imgs.map((i) => i.drive_file_id).filter(Boolean).join('\n'),
        image_url: imgs.map((i) => i.image_url).filter(Boolean).join('\n'),
      };
    });

  const remoteCampIds = new Set(
    (Array.isArray(remoteData.medicalCamps) ? remoteData.medicalCamps : [])
      .map((c) => String(c?.camp_id || '').trim())
      .filter(Boolean)
  );
  const missingMedicalCamps = (serverState.db.medicalCamps || []).filter(
    (c) => c.camp_id && !remoteCampIds.has(c.camp_id)
  );

  const remoteScreeningIds = new Set(
    (Array.isArray(remoteData.campScreenings) ? remoteData.campScreenings : [])
      .map((s) => String(s?.screening_id || '').trim())
      .filter(Boolean)
  );
  const missingCampScreenings = (serverState.db.campScreenings || []).filter(
    (s) => s.screening_id && !remoteScreeningIds.has(s.screening_id)
  );

  const remoteCheckupIds = new Set(
    (Array.isArray(remoteData.annualCheckups) ? remoteData.annualCheckups : [])
      .map((c) => String(c?.checkup_id || '').trim())
      .filter(Boolean)
  );
  const missingAnnualCheckups = (serverState.db.annualCheckups || []).filter(
    (c) => c.checkup_id && !remoteCheckupIds.has(c.checkup_id)
  );

  const remoteMenstrualIds = new Set(
    (Array.isArray(remoteData.menstrualLogs) ? remoteData.menstrualLogs : [])
      .map((m) => String(m?.menstrual_id || '').trim())
      .filter(Boolean)
  );
  const missingMenstrualLogs = (serverState.db.menstrualLogs || []).filter(
    (m) => m.menstrual_id && !remoteMenstrualIds.has(m.menstrual_id)
  );

  const remoteMedicalReportsById = new Map<string, Partial<MedicalReportRecord>>();
  for (const r of Array.isArray(remoteData.medicalReports) ? remoteData.medicalReports : []) {
    const id = String(r?.report_id || '').trim();
    if (id) remoteMedicalReportsById.set(id, r);
  }
  const missingMedicalReports = (serverState.db.medicalReports || [])
    .filter((r) => {
      if (!r.report_id) return false;
      const remote = remoteMedicalReportsById.get(r.report_id);
      if (!remote) return true;
      const localDriveIds = getMedicalReportImages(r).map((i) => i.drive_file_id).filter(Boolean).join('\n');
      const remoteDriveIds = String(remote.drive_file_id || '').trim();
      return Boolean(localDriveIds && localDriveIds !== remoteDriveIds);
    })
    .map((r) => {
      const imgs = getMedicalReportImages(r);
      const { image_data_url: _omit, images: _omitImages, ...rest } = r;
      return {
        ...rest,
        drive_file_id: imgs.map((i) => i.drive_file_id).filter(Boolean).join('\n'),
        image_url: imgs.map((i) => i.image_url).filter(Boolean).join('\n'),
      };
    });

  // School Store backfill diff (only sends missing/newer items, staff, transactions, bills, and settings)
  const remoteStoreItemById = new Map<string, Partial<StoreItemRecord>>();
  for (const si of Array.isArray(remoteData.storeItems) ? remoteData.storeItems : []) {
    const id = String(si?.item_id || '').trim();
    if (id) remoteStoreItemById.set(id, si);
  }
  const changedStoreItems = (storeDb.items || []).filter((it) => {
    const remote = remoteStoreItemById.get(it.item_id);
    if (!remote) return true;
    const remoteStock = Number(remote.current_stock);
    return (
      isTimestampNewer(it.updated_at, String(remote.updated_at || '')) ||
      (Number.isFinite(remoteStock) &&
        remoteStock !== it.current_stock &&
        !isTimestampNewer(String(remote.updated_at || ''), it.updated_at))
    );
  });

  const remoteStoreStaffById = new Map<string, Partial<StoreStaffRecord>>();
  for (const ss of Array.isArray(remoteData.storeStaff) ? remoteData.storeStaff : []) {
    const id = String(ss?.staff_id || '').trim();
    if (id) remoteStoreStaffById.set(id, ss);
  }
  const changedStoreStaff = (storeDb.staff || []).filter((st) => {
    const remote = remoteStoreStaffById.get(st.staff_id);
    if (!remote) return true;
    return isTimestampNewer(st.updated_at, String(remote.updated_at || ''));
  });

  const remoteStoreTxnById = new Map<string, Partial<StoreTransactionRecord>>();
  for (const stx of Array.isArray(remoteData.storeTransactions) ? remoteData.storeTransactions : []) {
    const id = String(stx?.txn_id || '').trim();
    if (id) remoteStoreTxnById.set(id, stx);
  }
  const changedStoreTxns = [...(storeDb.transactions || [])]
    .filter((t) => {
      if (!t.txn_id) return false;
      const remote = remoteStoreTxnById.get(t.txn_id);
      if (!remote) return true;
      return Boolean(t.reversed_by_txn_id && !remote.reversed_by_txn_id);
    })
    .reverse()
    .map((t) => ({
      ...t,
      is_reversal: t.is_reversal ? 'true' : '',
    }));

  const remoteStoreBillById = new Map<string, Partial<StoreBillRecord>>();
  for (const sb of Array.isArray(remoteData.storeBills) ? remoteData.storeBills : []) {
    const id = String(sb?.bill_id || '').trim();
    if (id) remoteStoreBillById.set(id, sb);
  }
  const changedStoreBills = (storeDb.bills || [])
    .filter((b) => {
      if (!b.bill_id) return false;
      const remote = remoteStoreBillById.get(b.bill_id);
      if (!remote) return true;
      return Boolean(b.drive_file_id && String(remote.drive_file_id || '').trim() !== b.drive_file_id);
    })
    .map(sanitizeStoreBillForSheet);

  const remoteStoreSettingsEmpty =
    !remoteData.storeSettings ||
    !Array.isArray(remoteData.storeSettings.categories) ||
    remoteData.storeSettings.categories.length === 0;
  const hasLocalStoreData =
    (storeDb.items || []).length > 0 ||
    (storeDb.staff || []).length > 0 ||
    (storeDb.transactions || []).length > 0 ||
    (storeDb.bills || []).length > 0;
  const storeSettingsNeedPush = remoteStoreSettingsEmpty && hasLocalStoreData;

  const totalStoreMissing =
    changedStoreItems.length +
    changedStoreStaff.length +
    changedStoreTxns.length +
    changedStoreBills.length +
    (storeSettingsNeedPush ? 1 : 0);

  const totalMissing =
    missingVisits.length +
    missingMeasurements.length +
    missingProfiles.length +
    missingStockTxns.length +
    changedMedicines.length +
    changedItems.length +
    missingBills.length +
    missingDoctorVisits.length +
    missingDoctorVisitCases.length +
    missingOpdRecords.length +
    missingMedicalCamps.length +
    missingCampScreenings.length +
    missingAnnualCheckups.length +
    missingMenstrualLogs.length +
    missingMedicalReports.length +
    totalStoreMissing;

  if (totalMissing === 0) return 0;

  // Use a single atomic syncFullDatabase batch call whenever records need backfill
  // (avoids dozens of sequential LockService round-trips and covers every clinical, stock & store tab)
  const batchRes = await forwardToAppsScriptWithData(
    {
      action: 'syncFullDatabase',
      db: {
        visits: missingVisits,
        measurements: missingMeasurements,
        healthProfiles: missingProfiles,
        medicines: changedMedicines,
        items: changedItems,
        stockTransactions: missingStockTxns,
        bills: missingBills,
        doctorVisits: missingDoctorVisits,
        doctorVisitCases: missingDoctorVisitCases,
        opdRecords: missingOpdRecords,
        medicalCamps: missingMedicalCamps,
        campScreenings: missingCampScreenings,
        annualCheckups: missingAnnualCheckups,
        menstrualLogs: missingMenstrualLogs,
        medicalReports: missingMedicalReports,
      },
      storeDb:
        totalStoreMissing > 0
          ? {
              items: changedStoreItems,
              staff: changedStoreStaff,
              transactions: changedStoreTxns,
              bills: changedStoreBills,
              ...(storeSettingsNeedPush ? { settings: storeDb.settings } : {}),
              updatedAt: storeDb.updatedAt,
            }
          : undefined,
    },
    60000
  );
  if (batchRes.ok) {
    if (lastRemoteVisitIds) {
      for (const v of missingVisits) lastRemoteVisitIds.add(v.visit_id);
    }
    if (lastRemoteTxnIds) {
      for (const t of missingStockTxns) lastRemoteTxnIds.add(t.txn_id);
    }
    broadcastStateUpdate('sheets-backfill');
    return totalMissing;
  }
  if (batchRes.errorKind === 'permission' || batchRes.errorKind === 'lock_timeout') {
    return 0;
  }
  if (batchRes.errorKind !== 'unsupported') {
    return 0;
  }

  // Fallback for legacy Apps Script deployments that do not support syncFullDatabase
  let pushedCount = 0;
  let consecutiveFailures = 0;

  for (const visit of missingVisits) {
    if (isSheetsWriteBlocked() || consecutiveFailures >= 2) break;
    const res = await forwardToAppsScriptWithData({
      action: 'createVisit',
      visit,
    }, 25000);
    if (res.ok) {
      remoteVisitIds.add(visit.visit_id);
      lastRemoteVisitIds?.add(visit.visit_id);
      pushedCount++;
      consecutiveFailures = 0;
    } else {
      if (res.errorKind === 'permission') break;
      consecutiveFailures++;
    }
  }

  for (const med of changedMedicines) {
    if (isSheetsWriteBlocked() || consecutiveFailures >= 2) break;
    const res = await forwardToAppsScriptWithData({
      action: 'upsertMedicine',
      medicine: med,
    }, 25000);
    if (res.ok) {
      pushedCount++;
      consecutiveFailures = 0;
    } else {
      if (res.errorKind === 'permission') break;
      consecutiveFailures++;
    }
  }

  for (const item of changedItems) {
    if (isSheetsWriteBlocked() || consecutiveFailures >= 2) break;
    const res = await forwardToAppsScriptWithData({
      action: 'upsertItem',
      item,
    }, 25000);
    if (res.ok) {
      pushedCount++;
      consecutiveFailures = 0;
    } else {
      if (res.errorKind === 'permission') break;
      consecutiveFailures++;
    }
  }

  for (const txn of missingStockTxns) {
    if (isSheetsWriteBlocked() || consecutiveFailures >= 2) break;
    const res = await forwardToAppsScriptWithData({
      action: 'addStockTransaction',
      transaction: txn,
    }, 25000);
    if (res.ok) {
      remoteTxnIds.add(txn.txn_id);
      lastRemoteTxnIds?.add(txn.txn_id);
      pushedCount++;
      consecutiveFailures = 0;
    } else {
      if (res.errorKind === 'permission') break;
      consecutiveFailures++;
    }
  }

  for (const measurement of missingMeasurements) {
    if (isSheetsWriteBlocked() || consecutiveFailures >= 2) break;
    const res = await forwardToAppsScriptWithData({
      action: 'addMeasurement',
      measurement,
    }, 25000);
    if (res.ok) {
      remoteMeasIds.add(measurement.measurement_id);
      pushedCount++;
      consecutiveFailures = 0;
    } else {
      if (res.errorKind === 'permission') break;
      consecutiveFailures++;
    }
  }

  for (const healthProfile of missingProfiles) {
    if (isSheetsWriteBlocked() || consecutiveFailures >= 2) break;
    const res = await forwardToAppsScriptWithData({
      action: 'addHealthProfile',
      healthProfile,
    }, 25000);
    if (res.ok) {
      remoteProfileIds.add(healthProfile.health_record_id);
      pushedCount++;
      consecutiveFailures = 0;
    } else {
      if (res.errorKind === 'permission') break;
      consecutiveFailures++;
    }
  }

  return pushedCount;
}

let inFlightSyncPromise: Promise<{ ok: boolean; message: string }> | null = null;
let isPushingMissing = false;

async function pushMissingInBackground(remotePayload: RemoteBackfillPayload): Promise<void> {
  if (isPushingMissing) return;
  isPushingMissing = true;
  try {
    await pushMissingToAppsScript(remotePayload);
  } catch (err) {
    console.error('Background backfill error:', err instanceof Error ? err.message : err);
  } finally {
    isPushingMissing = false;
  }
}

async function pullFromAppsScript(
  waitForPush: boolean = false,
  isManual: boolean = false
): Promise<{ ok: boolean; message: string }> {
  const url = serverState.appsScriptUrl.trim();
  if (!url) {
    return { ok: false, message: 'No Google Apps Script URL configured yet.' };
  }

  // Never let an automated background pull overwrite pending local writes that are still syncing
  if (!isManual && hasPendingSheetWrites()) {
    return {
      ok: true,
      message: 'Local changes are syncing to Google Sheets in the background.',
    };
  }

  if (isManual && hasPendingSheetWrites()) {
    await flushSheetWriteQueue(15000);
  }

  if (inFlightSyncPromise) {
    return inFlightSyncPromise;
  }

  inFlightSyncPromise = (async () => {
    try {
      const pullStartGen = mutationGeneration;
      const separator = url.includes('?') ? '&' : '?';
      const response = await fetchWithTimeout(
        `${url}${separator}action=getAll&t=${Date.now()}`,
        {
          method: 'GET',
          redirect: 'follow',
        },
        15000
      );
      if (!response.ok) {
        return { ok: false, message: `Google Sheets returned status ${response.status}.` };
      }
      const rawText = await response.text();
      const data = safeParseJsonObject(rawText);
      if (!data || data.status !== 'ok') {
        return {
          ok: false,
          message: String(data?.message || 'Google Sheets returned an unexpected response.'),
        };
      }

      // Guard against stale GET snapshots: if any local mutation occurred while this ~7.6s GET was in-flight,
      // discard the stale snapshot so newly saved Admin/clinical changes are NEVER reverted!
      if (mutationGeneration !== pullStartGen || (!isManual && hasPendingSheetWrites())) {
        return {
          ok: true,
          message: 'Kept newer local changes; next sync will refresh after Google Sheets finishes saving.',
        };
      }

      const rawRemotePayload = {
        students: data.students as Array<Partial<StudentRecord>>,
        visits: data.visits as Array<Partial<VisitRecord>>,
        measurements: data.measurements as Array<
          Partial<Record<keyof MeasurementRecord, string | number>>
        >,
        healthProfiles: data.healthProfiles as Array<Partial<HealthProfileRecord>>,
        users: data.users as Array<Record<string, unknown>>,
        medicines: data.medicines as Array<Partial<MedicineInventoryRecord>>,
        items: data.items as Array<Partial<ItemInventoryRecord>>,
        stockTransactions: data.stockTransactions as Array<Partial<StockTransactionRecord>>,
        bills: data.bills as Array<Partial<BillRecord>>,
        doctorVisits: data.doctorVisits as Array<Partial<DoctorVisitSession>>,
        doctorVisitCases: data.doctorVisitCases as Array<Partial<DoctorVisitCase>>,
        opdRecords: data.opdRecords as Array<Partial<OpdRecord>>,
        medicalCamps: data.medicalCamps as Array<Partial<MedicalCampRecord>>,
        campScreenings: data.campScreenings as Array<Partial<CampScreeningRecord>>,
        annualCheckups: data.annualCheckups as Array<Partial<AnnualCheckupRecord>>,
        menstrualLogs: data.menstrualLogs as Array<Partial<MenstrualLogRecord>>,
        medicalReports: data.medicalReports as Array<Partial<MedicalReportRecord>>,
        settings: data.settings as
          | Partial<InfirmarySettings>
          | Array<{ setting_key?: string; setting_value?: string }>,
        storeItems: Array.isArray(data.storeItems)
          ? (data.storeItems as Array<Partial<StoreItemRecord>>)
          : undefined,
        storeStaff: Array.isArray(data.storeStaff)
          ? (data.storeStaff as Array<Partial<StoreStaffRecord>>)
          : undefined,
        storeTransactions: Array.isArray(data.storeTransactions)
          ? (data.storeTransactions as Array<Partial<StoreTransactionRecord>>)
          : undefined,
        storeBills: Array.isArray(data.storeBills)
          ? (data.storeBills as Array<Partial<StoreBillRecord>>)
          : undefined,
        storeSettings:
          data.storeSettings && typeof data.storeSettings === 'object'
            ? (data.storeSettings as Partial<StoreSettings>)
            : undefined,
      };

      // Transparently decrypt any AES-256-GCM encrypted clinical fields from Google Sheets
      const remotePayload = {
        ...decryptRemoteSheetPayload(rawRemotePayload),
        medicines: rawRemotePayload.medicines,
        items: rawRemotePayload.items,
        stockTransactions: rawRemotePayload.stockTransactions,
        bills: rawRemotePayload.bills,
        doctorVisits: rawRemotePayload.doctorVisits,
        doctorVisitCases: rawRemotePayload.doctorVisitCases,
        opdRecords: rawRemotePayload.opdRecords,
        medicalCamps: rawRemotePayload.medicalCamps,
        campScreenings: rawRemotePayload.campScreenings,
        annualCheckups: rawRemotePayload.annualCheckups,
        menstrualLogs: rawRemotePayload.menstrualLogs,
        medicalReports: rawRemotePayload.medicalReports,
        settings: rawRemotePayload.settings,
        storeItems: rawRemotePayload.storeItems,
        storeStaff: rawRemotePayload.storeStaff,
        storeTransactions: rawRemotePayload.storeTransactions,
        storeBills: rawRemotePayload.storeBills,
        storeSettings: rawRemotePayload.storeSettings,
      };

      const previousUsers = serverState.db.users || [];
      const mergedFromRemote = normalizeSheetSyncPayload(remotePayload, serverState.db);
      const nextDb = normalizeDbSections(applyAdminOverridesToDb(mergedFromRemote, serverState));
      nextDb.users = mergePreservingHashedPasswords(nextDb.users || [], previousUsers);
      serverState.db = nextDb;
      const changed = saveServerState(serverState);
      if (changed) {
        broadcastStateUpdate('sheets-sync');
      }

      // Merge School Store data from Google Sheets if Code.gs v3.11.0+ returned Store tabs
      if (
        Array.isArray(rawRemotePayload.storeItems) ||
        Array.isArray(rawRemotePayload.storeStaff) ||
        Array.isArray(rawRemotePayload.storeTransactions) ||
        Array.isArray(rawRemotePayload.storeBills) ||
        rawRemotePayload.storeSettings
      ) {
        const mergedStore = mergeStoreDatabasesFromRemote(
          storeDb,
          {
            items: rawRemotePayload.storeItems as StoreItemRecord[] | undefined,
            staff: rawRemotePayload.storeStaff as StoreStaffRecord[] | undefined,
            transactions: rawRemotePayload.storeTransactions as StoreTransactionRecord[] | undefined,
            bills: rawRemotePayload.storeBills as StoreBillRecord[] | undefined,
            settings: rawRemotePayload.storeSettings,
          },
          {
            items: serverState.deletedRecords?.storeItems,
            staff: serverState.deletedRecords?.storeStaff,
            bills: serverState.deletedRecords?.storeBills,
            transactions: serverState.deletedRecords?.storeTransactions,
          }
        );
        if (mergedStore.changed) {
          storeDb = mergedStore.db;
          saveStoreDatabase(storeDb);
          broadcastStoreUpdate('sheets-sync');
        }
      }

      // Record which visit & stock-transaction IDs currently exist on Google Sheets so health counts are exact
      lastRemoteVisitIds = new Set(
        (Array.isArray(remotePayload.visits) ? remotePayload.visits : [])
          .map((v) => String(v?.visit_id || '').trim())
          .filter(Boolean)
      );
      lastRemoteTxnIds = new Set(
        (Array.isArray(remotePayload.stockTransactions) ? remotePayload.stockTransactions : [])
          .map((t) => String(t?.txn_id || '').trim())
          .filter(Boolean)
      );

      // Prune queued visit/stock-transaction writes that Google Sheets already confirmed present
      if (Array.isArray(serverState.pendingSheetQueue) && serverState.pendingSheetQueue.length > 0) {
        const beforeLen = serverState.pendingSheetQueue.length;
        serverState.pendingSheetQueue = serverState.pendingSheetQueue.filter((item) => {
          if (item.id === inFlightQueueItemId) return true;
          const key = String(item.entityKey || '');
          if (item.action === 'createVisit' && key.startsWith('visit:')) {
            return !lastRemoteVisitIds?.has(key.slice('visit:'.length));
          }
          if (item.action === 'addStockTransaction' && key.startsWith('txn:')) {
            return !lastRemoteTxnIds?.has(key.slice('txn:'.length));
          }
          return true;
        });
        if (serverState.pendingSheetQueue.length !== beforeLen) {
          persistStateMetadataOnly();
        }
      }

      // Prune deletion tombstones once Google Sheets no longer contains those IDs
      if (serverState.deletedRecords && Object.keys(serverState.deletedRecords).length > 0) {
        const remoteIdSets: Record<DeletableEntityType, Set<string>> = {
          healthProfiles: new Set((remotePayload.healthProfiles || []).map((r) => String(r?.health_record_id || '').trim()).filter(Boolean)),
          medicines: new Set((remotePayload.medicines || []).map((r) => String(r?.medicine_id || '').trim()).filter(Boolean)),
          items: new Set((remotePayload.items || []).map((r) => String(r?.item_id || '').trim()).filter(Boolean)),
          bills: new Set((remotePayload.bills || []).map((r) => String(r?.bill_id || '').trim()).filter(Boolean)),
          doctorVisits: new Set((remotePayload.doctorVisits || []).map((r) => String(r?.doctor_visit_id || '').trim()).filter(Boolean)),
          doctorVisitCases: new Set((remotePayload.doctorVisitCases || []).map((r) => String(r?.case_id || '').trim()).filter(Boolean)),
          opdRecords: new Set((remotePayload.opdRecords || []).map((r) => String(r?.opd_id || '').trim()).filter(Boolean)),
          medicalCamps: new Set((remotePayload.medicalCamps || []).map((r) => String(r?.camp_id || '').trim()).filter(Boolean)),
          campScreenings: new Set((remotePayload.campScreenings || []).map((r) => String(r?.screening_id || '').trim()).filter(Boolean)),
          annualCheckups: new Set((remotePayload.annualCheckups || []).map((r) => String(r?.checkup_id || '').trim()).filter(Boolean)),
          menstrualLogs: new Set((remotePayload.menstrualLogs || []).map((r) => String(r?.menstrual_id || '').trim()).filter(Boolean)),
          medicalReports: new Set((remotePayload.medicalReports || []).map((r) => String(r?.report_id || '').trim()).filter(Boolean)),
          storeItems: new Set((remotePayload.storeItems || []).map((r) => String(r?.item_id || '').trim()).filter(Boolean)),
          storeStaff: new Set((remotePayload.storeStaff || []).map((r) => String(r?.staff_id || '').trim()).filter(Boolean)),
          storeBills: new Set((remotePayload.storeBills || []).map((r) => String(r?.bill_id || '').trim()).filter(Boolean)),
          storeTransactions: new Set((remotePayload.storeTransactions || []).map((r) => String(r?.txn_id || '').trim()).filter(Boolean)),
        };
        const nextDeleted: Record<string, string[]> = {};
        let tombstonesChanged = false;
        for (const [entityKey, ids] of Object.entries(serverState.deletedRecords)) {
          const remoteSet = remoteIdSets[entityKey as DeletableEntityType];
          if (!remoteSet || !Array.isArray(ids)) continue;
          const stillOnRemote = ids.filter((id) => remoteSet.has(id));
          if (stillOnRemote.length !== ids.length) {
            tombstonesChanged = true;
          }
          if (stillOnRemote.length > 0) {
            nextDeleted[entityKey] = stillOnRemote;
          }
        }
        if (tombstonesChanged) {
          serverState.deletedRecords = nextDeleted;
          persistStateMetadataOnly();
        }
      }

      // Push any local records missing from the Sheet without blocking UI sync checks
      if (waitForPush) {
        await pushMissingInBackground(remotePayload);
      } else {
        void pushMissingInBackground(remotePayload);
      }

      const health = getSheetsSyncHealth();
      const remoteVisitCount = lastRemoteVisitIds.size;
      const successMsg =
        health.writeBlocked && health.unsyncedCount > 0
          ? `Read from Google Sheets (${serverState.db.students.length} students, ${remoteVisitCount} sheet visits), but ${health.unsyncedVisitsCount} visit(s) and ${health.unsyncedStockTxnsCount} stock update(s) are waiting for Sheet write permission. ${health.lastError || ''}`
          : `Synced with Google Sheets (${serverState.db.students.length} students, ${serverState.db.visits.length} visits).`;
      lastSheetsSyncAt = new Date().toISOString();
      lastSheetsSyncMessage = successMsg;

      return {
        ok: true,
        message: successMsg,
      };
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Google Sheets sync timed out; shared school records remain active.'
          : err instanceof Error
            ? err.message
            : 'Could not reach Google Sheets.';
      lastSheetsSyncAt = new Date().toISOString();
      lastSheetsSyncMessage = msg;
      return {
        ok: false,
        message: msg,
      };
    } finally {
      inFlightSyncPromise = null;
    }
  })();

  return inFlightSyncPromise;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;

  // Global defense-in-depth HTTP security headers (iframe-compatible CSP + HSTS on HTTPS)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Permissions-Policy',
      'camera=(self), microphone=(), geolocation=()'
    );
    res.setHeader('X-XSS-Protection', '0');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Download-Options', 'noopen');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    const isDevMode = process.env.NODE_ENV !== 'production';
    const scriptSrc = isDevMode
      ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:"
      : "script-src 'self' 'unsafe-inline' blob:";
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; ${scriptSrc}; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com ws: wss: blob: data:; frame-src 'self' blob:; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`
    );
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  app.use(express.json({ limit: '60mb' }));

  // Global API defense layer: rate limiting, CSRF Origin check, prototype pollution & control-char guard
  app.use('/api', (req, res, next) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const apiLimit = checkApiRateLimit(`api:${clientIp}`);
    if (!apiLimit.allowed) {
      res.setHeader('Retry-After', String(apiLimit.retryAfterSeconds));
      recordSecurityEvent('rate_limited', 'anonymous', `API rate limit exceeded on ${req.path}`, clientIp);
      return res.status(429).json({
        status: 'error',
        message: 'Too many requests. Please wait a moment and try again.',
      });
    }

    // Strict same-origin check on state-changing requests (proxy-aware: honors Host & X-Forwarded-Host)
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      const origin = req.headers.origin;
      if (origin) {
        const candidateHosts = new Set<string>();
        const addHostCandidate = (rawVal?: string | string[]) => {
          if (!rawVal) return;
          const rawStr = Array.isArray(rawVal) ? rawVal.join(',') : rawVal;
          for (const part of rawStr.split(',')) {
            const cleaned = part.trim().toLowerCase();
            if (cleaned) {
              candidateHosts.add(cleaned);
              const hostOnly = cleaned.replace(/:\d+$/, '');
              if (hostOnly) candidateHosts.add(hostOnly);
            }
          }
        };
        addHostCandidate(req.headers.host);
        addHostCandidate(req.headers['x-forwarded-host']);
        addHostCandidate(req.hostname);

        if (candidateHosts.size > 0) {
          try {
            const parsedOrigin = new URL(origin);
            const originHost = parsedOrigin.host.toLowerCase();
            const originHostname = parsedOrigin.hostname.toLowerCase();
            if (!candidateHosts.has(originHost) && !candidateHosts.has(originHostname)) {
              return res.status(403).json({
                status: 'error',
                message: 'Cross-origin request blocked.',
              });
            }
          } catch {
            return res.status(403).json({ status: 'error', message: 'Invalid origin header.' });
          }
        }
      }
    }

    if (req.body && (hasForbiddenPrototypeKeys(req.body) || hasDangerousControlChars(req.body))) {
      return res.status(400).json({ status: 'error', message: 'Invalid request payload.' });
    }
    next();
  });

  type AuthedRequest = express.Request & { authUser?: AuthUser; authToken?: string };

  const extractBearerToken = (req: express.Request): string | null => {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    return null;
  };

  const requireAuth = (req: AuthedRequest, res: express.Response, next: express.NextFunction) => {
    const token = extractBearerToken(req);
    const ua = req.headers['user-agent'] || '';
    const session = getSessionByToken(token, ua);
    if (!session) {
      // Detect if token itself was valid but User-Agent didn't match (possible token theft)
      if (token && getSessionByToken(token, undefined)) {
        const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
        recordSecurityEvent(
          'session_hijack_blocked',
          'unknown',
          `Token replay blocked due to mismatched client fingerprint on ${req.path}`,
          clientIp
        );
      }
      return res.status(401).json({
        status: 'error',
        message: 'Authentication required. Please log in again.',
      });
    }
    req.authUser = session.user;
    req.authToken = token || undefined;
    next();
  };

  const requireAdmin = (req: AuthedRequest, res: express.Response, next: express.NextFunction) => {
    if (!req.authUser || req.authUser.role !== 'admin') {
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      recordSecurityEvent(
        'rbac_blocked',
        req.authUser?.username || 'anonymous',
        `Non-admin attempted ${req.method} ${req.path}`,
        clientIp
      );
      return res.status(403).json({
        status: 'error',
        message: 'Administrator privileges are required for this action.',
      });
    }
    next();
  };

  const requireStoreOrAdmin = (
    req: AuthedRequest,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (!req.authUser || (req.authUser.role !== 'store' && req.authUser.role !== 'admin')) {
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      recordSecurityEvent(
        'rbac_blocked',
        req.authUser?.username || 'anonymous',
        `Role "${req.authUser?.role || 'anonymous'}" blocked from School Store endpoint ${req.method} ${req.path}`,
        clientIp
      );
      return res.status(403).json({
        status: 'error',
        message: 'School Store or Administrator access is required.',
      });
    }
    next();
  };

  const isHttpsRequest = (req: express.Request): boolean => {
    const xfProto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(req.secure || xfProto === 'https');
  };

  // Minimal health check (contains zero school or student data)
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // 0. Server-side login with salted scrypt KDF, brute-force rate limiting & UA-bound cryptographic sessions
  app.post('/api/auth/login', async (req, res) => {
    const body = req.body || {};
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const userAgent = req.headers['user-agent'] || '';
    const ipKey = `ip:${clientIp}:${username || 'unknown'}`;
    const userKey = username ? `user:${username}` : '';

    const ipLimit = checkLoginRateLimit(ipKey);
    if (!ipLimit.allowed) {
      recordSecurityEvent('login_lockout', username || 'anonymous', 'IP login lockout active', clientIp);
      return res.status(429).json({
        status: 'error',
        message: `Too many failed login attempts. Please try again in ${ipLimit.retryAfterSeconds} seconds.`,
        retryAfterSeconds: ipLimit.retryAfterSeconds,
      });
    }
    if (userKey) {
      const userLimit = checkLoginRateLimit(userKey);
      if (!userLimit.allowed) {
        recordSecurityEvent('login_lockout', username, 'Account login lockout active', clientIp);
        return res.status(429).json({
          status: 'error',
          message: `This account is temporarily locked due to failed attempts. Try again in ${userLimit.retryAfterSeconds} seconds.`,
          retryAfterSeconds: userLimit.retryAfterSeconds,
        });
      }
    }

    const authResult = authenticateServerUserWithMeta(username, password, serverState.db.users);
    if (!authResult) {
      recordFailedLogin(ipKey);
      if (userKey) recordFailedLogin(userKey);
      recordSecurityEvent('login_failed', username || 'anonymous', 'Invalid credentials submitted', clientIp);
      // Uniform slight delay to slow down automated credential stuffing
      await new Promise((resolve) => setTimeout(resolve, 250));
      return res.status(401).json({
        status: 'error',
        message: 'Incorrect username or password. Please try again.',
      });
    }

    const { user, needsRehash } = authResult;

    // Transparently upgrade any legacy plaintext password to a salted scrypt hash
    if (needsRehash) {
      const hashed = hashPassword(password);
      serverState.db.users = (serverState.db.users || []).map((u) =>
        u.username.toLowerCase() === user.username.toLowerCase()
          ? { ...u, password: hashed, updated_at: new Date().toISOString() }
          : u
      );
      const updatedUser = serverState.db.users.find(
        (u) => u.username.toLowerCase() === user.username.toLowerCase()
      );
      if (updatedUser) {
        serverState.adminUserOverrides = {
          ...(serverState.adminUserOverrides || {}),
          [updatedUser.username.toLowerCase()]: updatedUser,
        };
        saveServerState(serverState, true);
        enqueueSheetWrite(
          { action: 'upsertUser', user: updatedUser },
          `user:${updatedUser.username.toLowerCase()}`
        );
        recordSecurityEvent('password_rehashed', user.username, 'Upgraded legacy password to scrypt hash', clientIp);
      }
    }

    clearLoginFailures(ipKey);
    if (userKey) clearLoginFailures(userKey);

    const { token, expiresAt } = createSession(user, userAgent);
    const existingAutoToken = parseCookieHeader(req.headers.cookie)[AUTO_LOGIN_COOKIE_NAME];
    const isHttps = isHttpsRequest(req);
    let autoLoginEnabled = false;

    if (body.autoLogin === true) {
      if (existingAutoToken) {
        revokeTrustedDeviceToken(existingAutoToken);
      }
      const issued = issueTrustedDeviceToken(user.username, userAgent);
      saveServerState(serverState, true);
      res.setHeader('Set-Cookie', buildAutoLoginCookieHeader(issued.token, isHttps));
      autoLoginEnabled = true;
      recordSecurityEvent('auto_login_enabled', user.username, 'Enabled Auto Login on sign-in', clientIp);
    } else if (body.autoLogin === false) {
      if (existingAutoToken) {
        if (revokeTrustedDeviceToken(existingAutoToken)) {
          saveServerState(serverState, true);
        }
        res.setHeader('Set-Cookie', buildAutoLoginCookieHeader('', isHttps, true));
      }
      autoLoginEnabled = false;
    } else if (existingAutoToken) {
      const existingTrusted = verifyTrustedDeviceToken(existingAutoToken, userAgent);
      autoLoginEnabled = Boolean(
        existingTrusted && existingTrusted.record.username === user.username.toLowerCase()
      );
    }

    const safeState = sanitizeStateForRole(serverState, user.role, DEFAULT_APPS_SCRIPT_URL);
    recordSecurityEvent('login_success', user.username, `Authenticated as ${user.role}`, clientIp);

    return res.json({
      status: 'ok',
      token,
      expiresAt,
      user,
      autoLoginEnabled,
      ...safeState,
      ...(user.role === 'admin' || user.role === 'nurse'
        ? { sheetsSyncHealth: getSheetsSyncHealth() }
        : {}),
      ...(user.role === 'admin'
        ? { lastSheetsSyncAt, lastSheetsSyncMessage }
        : {}),
    });
  });

  // Seamless trusted-device resume via HttpOnly cookie + UA fingerprint + CSRF custom header
  app.post('/api/auth/auto-login/resume', (req, res) => {
    if (String(req.headers['x-requested-with'] || '').toLowerCase() !== 'fetch') {
      return res.status(403).json({
        status: 'error',
        message: 'Forbidden request.',
      });
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const userAgent = req.headers['user-agent'] || '';
    const isHttps = isHttpsRequest(req);
    const cookieToken = parseCookieHeader(req.headers.cookie)[AUTO_LOGIN_COOKIE_NAME];
    const verified = verifyTrustedDeviceToken(cookieToken, userAgent);

    if (!verified) {
      if (cookieToken) {
        res.setHeader('Set-Cookie', buildAutoLoginCookieHeader('', isHttps, true));
      }
      return res.status(401).json({
        status: 'error',
        reason: 'no_trusted_device',
        message: 'Please sign in to continue.',
      });
    }

    const candidateUsers =
      Array.isArray(serverState.db.users) && serverState.db.users.length > 0
        ? serverState.db.users
        : SERVER_DEFAULT_USERS;
    const matched = candidateUsers.find(
      (u) => String(u.username || '').trim().toLowerCase() === verified.record.username
    );

    if (
      !matched ||
      matched.active_status === 'Inactive' ||
      (matched.role !== 'admin' && matched.role !== 'nurse' && matched.role !== 'store')
    ) {
      revokeTrustedDevicesForUsername(verified.record.username);
      saveServerState(serverState, true);
      res.setHeader('Set-Cookie', buildAutoLoginCookieHeader('', isHttps, true));
      return res.status(401).json({
        status: 'error',
        reason: 'account_revoked',
        message: 'Account access has changed. Please sign in again.',
      });
    }

    const user: AuthUser = {
      username: matched.username.trim().toLowerCase(),
      role: matched.role,
      displayName:
        matched.display_name ||
        (matched.role === 'admin'
          ? 'Infirmary Administrator'
          : matched.role === 'nurse'
            ? 'School Nurse'
            : 'School Storekeeper'),
      badgeTitle:
        matched.badge_title ||
        (matched.role === 'admin'
          ? 'System Admin'
          : matched.role === 'nurse'
            ? 'Infirmary Nurse'
            : 'School Store'),
      loginTime: new Date().toISOString(),
    };

    const now = Date.now();
    if (now - verified.previousLastUsedAt > 5 * 60 * 1000) {
      saveServerState(serverState, true);
    }
    if (now - verified.previousLastUsedAt > 15 * 60 * 1000) {
      recordSecurityEvent(
        'auto_login_resumed',
        user.username,
        `Resumed Auto Login as ${user.role}`,
        clientIp
      );
    }

    const { token, expiresAt } = createSession(user, userAgent);
    const safeState = sanitizeStateForRole(serverState, user.role, DEFAULT_APPS_SCRIPT_URL);

    return res.json({
      status: 'ok',
      token,
      expiresAt,
      user,
      autoLoginEnabled: true,
      ...safeState,
      ...(user.role === 'admin' || user.role === 'nurse'
        ? { sheetsSyncHealth: getSheetsSyncHealth() }
        : {}),
      ...(user.role === 'admin'
        ? { lastSheetsSyncAt, lastSheetsSyncMessage }
        : {}),
    });
  });

  // Enable or turn off Auto Login on the current device for the signed-in staff user
  app.post('/api/auth/auto-login', requireAuth, (req: AuthedRequest, res) => {
    const body = req.body || {};
    if (typeof body.enabled !== 'boolean') {
      return res.status(400).json({
        status: 'error',
        message: 'Expected boolean "enabled" flag.',
      });
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const userAgent = req.headers['user-agent'] || '';
    const isHttps = isHttpsRequest(req);
    const existingCookieToken = parseCookieHeader(req.headers.cookie)[AUTO_LOGIN_COOKIE_NAME];

    if (body.enabled) {
      if (existingCookieToken) {
        revokeTrustedDeviceToken(existingCookieToken);
      }
      const issued = issueTrustedDeviceToken(req.authUser!.username, userAgent);
      saveServerState(serverState, true);
      res.setHeader('Set-Cookie', buildAutoLoginCookieHeader(issued.token, isHttps));
      recordSecurityEvent(
        'auto_login_enabled',
        req.authUser!.username,
        'Enabled Auto Login from account menu',
        clientIp
      );
      return res.json({ status: 'ok', autoLoginEnabled: true });
    }

    const revoked = revokeTrustedDeviceToken(existingCookieToken);
    if (revoked) {
      saveServerState(serverState, true);
    }
    res.setHeader('Set-Cookie', buildAutoLoginCookieHeader('', isHttps, true));
    recordSecurityEvent(
      'auto_login_revoked',
      req.authUser!.username,
      'Turned off Auto Login from account menu',
      clientIp
    );
    return res.json({ status: 'ok', autoLoginEnabled: false });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    const session = getSessionByToken(token, undefined);
    revokeSession(token);
    const isHttps = isHttpsRequest(req);
    const cookieToken = parseCookieHeader(req.headers.cookie)[AUTO_LOGIN_COOKIE_NAME];
    const revokedTrusted = revokeTrustedDeviceToken(cookieToken);
    if (cookieToken) {
      res.setHeader('Set-Cookie', buildAutoLoginCookieHeader('', isHttps, true));
    }
    if (revokedTrusted) {
      saveServerState(serverState, true);
    }
    if (session) {
      recordSecurityEvent('logout', session.user.username, 'Session revoked on sign-out', req.ip);
    } else if (revokedTrusted) {
      recordSecurityEvent('auto_login_revoked', 'staff', 'Auto Login revoked on sign-out', req.ip);
    }
    res.json({ status: 'ok' });
  });

  // Issues a short-lived (30s) single-use UA-bound ticket for SSE EventSource so session tokens never appear in URLs
  app.post('/api/auth/stream-ticket', requireAuth, (req: AuthedRequest, res) => {
    const ticket = createStreamTicket(req.authUser!, req.headers['user-agent'] || '');
    res.json({ status: 'ok', ticket });
  });

  // Extends active session lifetime when staff click "Stay Signed In" or when Auto Login is active
  app.post('/api/auth/keepalive', requireAuth, (req: AuthedRequest, res) => {
    const userAgent = req.headers['user-agent'] || '';
    const cookieToken = parseCookieHeader(req.headers.cookie)[AUTO_LOGIN_COOKIE_NAME];
    if (cookieToken && req.authUser) {
      const trusted = verifyTrustedDeviceToken(cookieToken, userAgent);
      if (trusted && trusted.record.username === req.authUser.username.toLowerCase()) {
        extendSessionLifetime(req.authToken, userAgent);
      }
    }
    res.json({ status: 'ok', serverTime: new Date().toISOString() });
  });

  // Admin-only live cryptographic & security posture overview
  app.get('/api/security/status', requireAuth, requireAdmin, (_req: AuthedRequest, res) => {
    const users = serverState.db.users || [];
    const hashedUsersCount = users.filter((u) => isPasswordHash(u.password)).length;
    res.json({
      status: 'ok',
      crypto: getCryptoPosture(),
      activeSessions: getActiveSessionCount(),
      hashedUsersCount,
      totalUsersCount: users.length,
      appsScriptEncryption: false,
      recentEvents: getRecentSecurityEvents().slice(0, 50),
    });
  });

  // 1. Get shared school state (STRICTLY authenticated & role-sanitized)
  app.get('/api/state', requireAuth, (req: AuthedRequest, res) => {
    const safeState = sanitizeStateForRole(serverState, req.authUser!.role, DEFAULT_APPS_SCRIPT_URL);
    res.json({
      status: 'ok',
      ...safeState,
      ...(req.authUser!.role === 'admin' || req.authUser!.role === 'nurse'
        ? { sheetsSyncHealth: getSheetsSyncHealth() }
        : {}),
      ...(req.authUser!.role === 'admin'
        ? { lastSheetsSyncAt, lastSheetsSyncMessage }
        : {}),
      connectedDevices: sseClients.size,
    });
  });

  // 2. Real-time Server-Sent Events (SSE) stream (STRICTLY authenticated via single-use UA-bound ticket)
  app.get('/api/stream', (req, res) => {
    const ticket = typeof req.query.ticket === 'string' ? req.query.ticket : '';
    const ua = req.headers['user-agent'] || '';
    let user = consumeStreamTicket(ticket, ua);
    if (!user) {
      const bearer = extractBearerToken(req);
      user = getSessionByToken(bearer, ua)?.user || null;
    }
    if (!user) {
      return res.status(401).json({ status: 'error', message: 'Unauthorized stream connection.' });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    if (req.httpVersionMajor < 2) {
      res.setHeader('Connection', 'keep-alive');
    }
    res.flushHeaders?.();

    const entry: SseClientEntry = {
      res,
      role: user.role,
      username: user.username,
    };
    sseClients.add(entry);

    // Send initial connected event
    res.write(
      `data: ${JSON.stringify({
        type: 'connected',
        connectedDevices: sseClients.size,
        updatedAt: serverState.updatedAt,
      })}\n\n`
    );

    const heartbeat = setInterval(() => {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(entry);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(entry);
    });
  });

  // 3. Apply idempotent mutations from any authenticated school device with strict server-side RBAC
  app.post('/api/mutate', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const body = req.body || {};
      const action = String(body.action || '');
      const deviceId = String(body.deviceId || '');
      const role = req.authUser!.role;

      if (!isMutationAllowedForRole(action, role, body)) {
        recordSecurityEvent(
          'rbac_blocked',
          req.authUser!.username,
          `Blocked ${role} mutation: ${action}`,
          req.ip
        );
        return res.status(403).json({
          status: 'error',
          message: 'You do not have permission to perform this action.',
        });
      }

      const safeDb = () => sanitizeDbForRole(serverState.db, role);

      if ((action === 'recordVisit' || action === 'createVisit') && body.visit) {
        const rawVisit = body.visit as VisitRecord;
        const studentId = String(rawVisit.student_id || '').trim();
        const reason = String(rawVisit.reason || '').trim().slice(0, 500);
        const actionTaken = String(rawVisit.action_taken || '').trim().slice(0, 1000);
        if (!studentId || !reason || !actionTaken) {
          return res.status(400).json({
            status: 'error',
            message: 'Student, Reason for Visit, and Care Provided are required.',
          });
        }
        const medStatus: 'given' | 'none' | 'not_recorded' =
          rawVisit.medicine_status === 'given' ||
          rawVisit.medicine_status === 'none' ||
          rawVisit.medicine_status === 'not_recorded'
            ? rawVisit.medicine_status
            : 'none';
        const rawMedName = String(rawVisit.medicine_name || '').trim().slice(0, 400);
        if (medStatus === 'given' && !rawMedName) {
          return res.status(400).json({
            status: 'error',
            message: 'Please specify the medicine name when Medicine Given is selected.',
          });
        }

        const sanitizedExtraMeds: VisitMedicineLine[] =
          medStatus === 'given' && Array.isArray(rawVisit.extra_medicines)
            ? rawVisit.extra_medicines
                .map((em): VisitMedicineLine | null => {
                  if (!em || typeof em !== 'object') return null;
                  const name = String(em.medicine_name || '').trim().slice(0, 160);
                  if (!name) return null;
                  const dose = normalizeDosageString(String(em.dosage || '').trim().slice(0, 60));
                  const unit = String(em.dosage_unit || '').trim().slice(0, 40);
                  const rt = String(em.route || '').trim().slice(0, 60);
                  const mId = em.medicine_id ? String(em.medicine_id).trim().slice(0, 64) : undefined;
                  const mQtyRaw = mId ? parseFractionalQuantity(em.medicine_qty) ?? 0 : 0;
                  const mQty = Math.min(10000, Math.max(0, mQtyRaw));
                  return {
                    medicine_name: name,
                    dosage: dose,
                    dosage_unit: unit,
                    route: rt,
                    ...(mId ? { medicine_id: mId } : {}),
                    ...(mId && mQty > 0 ? { medicine_qty: mQty } : {}),
                  };
                })
                .filter((x): x is VisitMedicineLine => x !== null)
            : [];

        const rawPrimaryDose =
          medStatus === 'given'
            ? normalizeDosageString(String(rawVisit.dosage || '').trim().slice(0, 160))
            : '';
        const rawPrimaryUnit =
          medStatus === 'given' ? String(rawVisit.dosage_unit || '').trim().slice(0, 40) : '';
        const rawPrimaryRoute =
          medStatus === 'given' ? String(rawVisit.route || '').trim().slice(0, 120) : '';

        const combinedVisitMed =
          medStatus === 'given' && sanitizedExtraMeds.length > 0 && !rawMedName.includes(' + ')
            ? combineMedicineLinesForStorage(
                {
                  medicine_name: rawMedName,
                  dosage: rawPrimaryDose,
                  dosage_unit: rawPrimaryUnit,
                  route: rawPrimaryRoute,
                },
                sanitizedExtraMeds
              )
            : null;

        const medName =
          medStatus === 'none'
            ? 'None (No medicine given)'
            : medStatus === 'not_recorded'
              ? 'Not recorded'
              : combinedVisitMed
                ? combinedVisitMed.medicine_name.slice(0, 400)
                : rawMedName;

        const matched = serverState.db.students.find((s) => s.student_id === studentId);
        const rawStuName = String(rawVisit.student_name || matched?.full_name || '').trim();
        const stuName = formatStudentName(rawStuName) || rawStuName;
        const stuSec = normalizeSectionName(rawVisit.section || rawVisit.class || matched?.section || '');
        const rawR = String(rawVisit.roll_no || rawVisit.roll_number || matched?.roll_number || '').trim();
        const stuR = /^\d+$/.test(rawR) ? rawR.padStart(2, '0') : rawR;
        const normalizedDt = normalizeDatetimeString(rawVisit.visit_datetime);
        const shiftOverridden = Boolean(rawVisit.shift_overridden);
        const shiftPeriod =
          shiftOverridden && (rawVisit.shift_period === 'school_hours' || rawVisit.shift_period === 'night')
            ? rawVisit.shift_period
            : classifyVisitShift(normalizedDt, serverState.db.settings);

        const rawVisitAny = rawVisit as VisitRecord & {
          mark_container_finished?: boolean;
          save_pack_size?: { pack_size?: unknown; pack_unit?: unknown };
        };
        const rawDeductMode = String(rawVisit.medicine_deduct_mode || '').trim();
        const medDeductMode: MedicineDeductMode | undefined =
          rawDeductMode === 'open_container' ||
          rawDeductMode === 'whole_container' ||
          rawDeductMode === 'direct'
            ? rawDeductMode
            : undefined;
        const markContainerFinished = Boolean(rawVisitAny.mark_container_finished);
        const rawSavePack =
          rawVisitAny.save_pack_size && typeof rawVisitAny.save_pack_size === 'object'
            ? rawVisitAny.save_pack_size
            : null;
        const validatedSavePack: { pack_size: number; pack_unit: ContainerPackUnit } | null = (() => {
          if (!rawSavePack) return null;
          const ps = Number(rawSavePack.pack_size);
          const pu = String(rawSavePack.pack_unit || '').trim().toLowerCase();
          if (Number.isFinite(ps) && ps > 0 && ps <= 50000 && isValidPackUnit(pu)) {
            return { pack_size: roundStockQty(ps), pack_unit: pu };
          }
          return null;
        })();

        const rawMedQty =
          medStatus === 'given' && rawVisit.medicine_id
            ? parseFractionalQuantity(rawVisit.medicine_qty) ?? 0
            : 0;
        const medQty = Math.min(10000, Math.max(0, rawMedQty));
        const rawItemQty = rawVisit.item_id ? parseFractionalQuantity(rawVisit.item_qty) ?? 0 : 0;
        const itemQty = Math.min(10000, Math.max(0, rawItemQty));
        const visitId =
          String(rawVisit.visit_id || '').trim() ||
          generatePermanentId(
            'VIS',
            serverState.db.visits.map((v) => v.visit_id)
          );

        const visit: VisitRecord = {
          ...rawVisit,
          visit_id: visitId,
          student_id: studentId,
          student_name: stuName,
          section: stuSec,
          class: stuSec,
          roll_number: stuR,
          roll_no: stuR,
          visit_datetime: normalizedDt,
          shift_period: shiftPeriod,
          shift_overridden: shiftOverridden,
          reason,
          observations: String(rawVisit.observations || '').trim().slice(0, 1000),
          action_taken: actionTaken,
          medicine_status: medStatus,
          medicine_name: medName,
          medicine_id: medStatus === 'given' && rawVisit.medicine_id ? String(rawVisit.medicine_id).trim() : undefined,
          medicine_qty: medStatus === 'given' && medQty > 0 ? medQty : undefined,
          medicine_deduct_mode: medStatus === 'given' && rawVisit.medicine_id ? medDeductMode : undefined,
          extra_medicines:
            medStatus === 'given' && sanitizedExtraMeds.length > 0 ? sanitizedExtraMeds : undefined,
          item_id: rawVisit.item_id ? String(rawVisit.item_id).trim() : undefined,
          item_name: rawVisit.item_name ? String(rawVisit.item_name).trim().slice(0, 120) : undefined,
          item_qty: itemQty > 0 ? itemQty : undefined,
          dosage:
            medStatus === 'given'
              ? combinedVisitMed
                ? combinedVisitMed.dosage.slice(0, 160)
                : rawPrimaryDose
              : '',
          dosage_unit:
            medStatus === 'given'
              ? combinedVisitMed
                ? combinedVisitMed.dosage_unit
                : rawPrimaryUnit
              : '',
          route:
            medStatus === 'given'
              ? combinedVisitMed
                ? combinedVisitMed.route.slice(0, 120)
                : rawPrimaryRoute
              : '',
          administration_time:
            medStatus === 'given'
              ? normalizeTimeOnlyString(String(rawVisit.administration_time || '').trim().slice(0, 20))
              : '',
          notes: String(rawVisit.notes || '').trim().slice(0, 1000),
          recorded_by: String(rawVisit.recorded_by || '').trim().slice(0, 100) || req.authUser!.displayName,
          created_at: rawVisit.created_at || new Date().toISOString(),
        };
        // Strip transient request-only helper properties before persisting VisitRecord
        delete (visit as unknown as Record<string, unknown>).mark_container_finished;
        delete (visit as unknown as Record<string, unknown>).save_pack_size;

        const exists = serverState.db.visits.some((v) => v.visit_id === visit.visit_id);
        const generatedTxns: StockTransactionRecord[] = [];
        let updatedMedForSheet: MedicineInventoryRecord | null = null;
        const updatedExtraMedsForSheet: MedicineInventoryRecord[] = [];
        let updatedItemForSheet: ItemInventoryRecord | null = null;

        if (!exists) {
          const nowIso = new Date().toISOString();
          serverState.db.visits = [visit, ...serverState.db.visits];

          // Atomic stock deduction for dispensed medicine from Medicines Inventory
          if (visit.medicine_id && (medQty > 0 || markContainerFinished || validatedSavePack)) {
            const meds = serverState.db.medicines || [];
            const medIdx = meds.findIndex((m) => m.medicine_id === visit.medicine_id);
            if (medIdx !== -1) {
              const prevMed = meds[medIdx];
              const medWithPack: MedicineInventoryRecord = validatedSavePack
                ? {
                    ...prevMed,
                    pack_size: validatedSavePack.pack_size,
                    pack_unit: validatedSavePack.pack_unit,
                  }
                : prevMed;

              if (medDeductMode === 'open_container') {
                const containerCfg = resolveContainerConfig(medWithPack);
                if (
                  containerCfg.configured &&
                  containerCfg.packSize &&
                  containerCfg.packSize > 0 &&
                  (medQty > 0 || markContainerFinished)
                ) {
                  const dispenseRes = applyOpenContainerDispense({
                    currentStock: medWithPack.current_stock,
                    openRemaining: medWithPack.open_remaining ?? 0,
                    packSize: containerCfg.packSize,
                    dispenseAmount: medQty,
                    markFinished: markContainerFinished,
                  });
                  const updatedMed: MedicineInventoryRecord = {
                    ...medWithPack,
                    pack_size: containerCfg.packSize,
                    pack_unit: containerCfg.packUnit,
                    current_stock: dispenseRes.nextStock,
                    open_remaining: dispenseRes.nextOpenRemaining,
                    updated_at: nowIso,
                  };
                  serverState.db.medicines = meds.map((m, idx) => (idx === medIdx ? updatedMed : m));
                  updatedMedForSheet = updatedMed;

                  if (dispenseRes.containersDeducted > 0) {
                    const cWord = getContainerWord(prevMed.unit, dispenseRes.containersDeducted > 1);
                    const pUnitLabel = formatPackUnitLabel(containerCfg.packUnit, medQty);
                    const txnId = generatePermanentId('TXN', [
                      ...(serverState.db.stockTransactions || []).map((t) => t.txn_id),
                      ...generatedTxns.map((t) => t.txn_id),
                    ]);
                    generatedTxns.push({
                      txn_id: txnId,
                      target_type: 'medicine',
                      target_id: prevMed.medicine_id,
                      target_name: prevMed.name,
                      change_qty: -dispenseRes.containersDeducted,
                      balance_after: dispenseRes.nextStock,
                      reason: 'visit',
                      reference_id: visit.visit_id,
                      notes: markContainerFinished
                        ? `Marked ${cWord} finished during visit for ${stuName || visit.student_id}${medQty > 0 ? ` (${medQty} ${pUnitLabel})` : ''}`
                        : `Open ${cWord} finished (${medQty} ${pUnitLabel} dispensed to ${stuName || visit.student_id})`,
                      recorded_by: visit.recorded_by || req.authUser!.displayName,
                      created_at: nowIso,
                    });
                  }
                } else if (validatedSavePack) {
                  const updatedMed: MedicineInventoryRecord = {
                    ...medWithPack,
                    updated_at: nowIso,
                  };
                  serverState.db.medicines = meds.map((m, idx) => (idx === medIdx ? updatedMed : m));
                  updatedMedForSheet = updatedMed;
                }
              } else if (medQty > 0) {
                const nextStock = Math.max(0, Number((medWithPack.current_stock - medQty).toFixed(3)));
                const updatedMed: MedicineInventoryRecord = {
                  ...medWithPack,
                  current_stock: nextStock,
                  ...(nextStock <= 0 && medWithPack.open_remaining ? { open_remaining: 0 } : {}),
                  updated_at: nowIso,
                };
                serverState.db.medicines = meds.map((m, idx) => (idx === medIdx ? updatedMed : m));
                updatedMedForSheet = updatedMed;
                const txnId = generatePermanentId('TXN', [
                  ...(serverState.db.stockTransactions || []).map((t) => t.txn_id),
                  ...generatedTxns.map((t) => t.txn_id),
                ]);
                generatedTxns.push({
                  txn_id: txnId,
                  target_type: 'medicine',
                  target_id: prevMed.medicine_id,
                  target_name: prevMed.name,
                  change_qty: -medQty,
                  balance_after: nextStock,
                  reason: 'visit',
                  reference_id: visit.visit_id,
                  notes:
                    medDeductMode === 'whole_container'
                      ? `Whole ${getContainerWord(prevMed.unit, medQty > 1)} issued to ${stuName || visit.student_id}`
                      : `Dispensed to ${stuName || visit.student_id}`,
                  recorded_by: visit.recorded_by || req.authUser!.displayName,
                  created_at: nowIso,
                });
              } else if (validatedSavePack) {
                const updatedMed: MedicineInventoryRecord = {
                  ...medWithPack,
                  updated_at: nowIso,
                };
                serverState.db.medicines = meds.map((m, idx) => (idx === medIdx ? updatedMed : m));
                updatedMedForSheet = updatedMed;
              }
            }
          }

          // Atomic stock deduction for any additional medicines (extra_medicines) in this visit
          if (sanitizedExtraMeds.length > 0) {
            for (const extraMed of sanitizedExtraMeds) {
              if (!extraMed.medicine_id || !extraMed.medicine_qty || extraMed.medicine_qty <= 0) {
                continue;
              }
              const meds = serverState.db.medicines || [];
              const medIdx = meds.findIndex((m) => m.medicine_id === extraMed.medicine_id);
              if (medIdx === -1) continue;
              const prevMed = meds[medIdx];
              const deductQty = Math.min(10000, Math.max(0, extraMed.medicine_qty));
              const nextStock = Math.max(0, Number((prevMed.current_stock - deductQty).toFixed(3)));
              const updatedMed: MedicineInventoryRecord = {
                ...prevMed,
                current_stock: nextStock,
                ...(nextStock <= 0 && prevMed.open_remaining ? { open_remaining: 0 } : {}),
                updated_at: nowIso,
              };
              serverState.db.medicines = meds.map((m, idx) => (idx === medIdx ? updatedMed : m));
              updatedExtraMedsForSheet.push(updatedMed);
              const txnId = generatePermanentId('TXN', [
                ...(serverState.db.stockTransactions || []).map((t) => t.txn_id),
                ...generatedTxns.map((t) => t.txn_id),
              ]);
              generatedTxns.push({
                txn_id: txnId,
                target_type: 'medicine',
                target_id: prevMed.medicine_id,
                target_name: prevMed.name,
                change_qty: -deductQty,
                balance_after: nextStock,
                reason: 'visit',
                reference_id: visit.visit_id,
                notes: `Dispensed to ${stuName || visit.student_id}`,
                recorded_by: visit.recorded_by || req.authUser!.displayName,
                created_at: nowIso,
              });
            }
          }

          // Atomic stock deduction for infirmary item used during visit
          if (visit.item_id && itemQty > 0) {
            const items = serverState.db.items || [];
            const itemIdx = items.findIndex((it) => it.item_id === visit.item_id);
            if (itemIdx !== -1) {
              const prevItem = items[itemIdx];
              const nextStock = Math.max(0, Number((prevItem.current_stock - itemQty).toFixed(3)));
              const updatedItem: ItemInventoryRecord = {
                ...prevItem,
                current_stock: nextStock,
                updated_at: nowIso,
              };
              serverState.db.items = items.map((it, idx) => (idx === itemIdx ? updatedItem : it));
              updatedItemForSheet = updatedItem;
              if (!visit.item_name) visit.item_name = prevItem.name;
              const txnId = generatePermanentId('TXN', [
                ...(serverState.db.stockTransactions || []).map((t) => t.txn_id),
                ...generatedTxns.map((t) => t.txn_id),
              ]);
              generatedTxns.push({
                txn_id: txnId,
                target_type: 'item',
                target_id: prevItem.item_id,
                target_name: prevItem.name,
                change_qty: -itemQty,
                balance_after: nextStock,
                reason: 'visit',
                reference_id: visit.visit_id,
                notes: `Used for ${stuName || visit.student_id}`,
                recorded_by: visit.recorded_by || req.authUser!.displayName,
                created_at: nowIso,
              });
            }
          }

          if (generatedTxns.length > 0) {
            serverState.db.stockTransactions = [
              ...generatedTxns,
              ...(serverState.db.stockTransactions || []),
            ];
          }

          saveServerState(serverState, true);
          broadcastStateUpdate(deviceId);
        }

        // Prefix slash/hyphen/leading-zero text values with ' so Google Sheets stores them as literal Plain Text (never auto-parsed as Dates)
        const protectSheetText = (val: string | undefined): string => {
          const clean = String(val || '').trim();
          if (!clean) return '';
          if (/[/\-]/.test(clean) || /^0\d+$/.test(clean)) {
            return `'${clean}`;
          }
          return clean;
        };

        enqueueSheetWrite(
          {
            action: 'createVisit',
            visit: {
              ...visit,
              dosage: protectSheetText(visit.dosage),
              student_name: stuName,
              full_name: stuName,
              class: stuSec,
              section: stuSec,
              roll_no: protectSheetText(stuR),
              roll_number: protectSheetText(stuR),
            },
          },
          `visit:${visit.visit_id}`
        );
        if (updatedMedForSheet) {
          enqueueSheetWrite(
            { action: 'upsertMedicine', medicine: updatedMedForSheet },
            `medicine:${updatedMedForSheet.medicine_id}`
          );
        }
        for (const extraUpdatedMed of updatedExtraMedsForSheet) {
          enqueueSheetWrite(
            { action: 'upsertMedicine', medicine: extraUpdatedMed },
            `medicine:${extraUpdatedMed.medicine_id}`
          );
        }
        if (updatedItemForSheet) {
          enqueueSheetWrite(
            { action: 'upsertItem', item: updatedItemForSheet },
            `item:${updatedItemForSheet.item_id}`
          );
        }
        for (const txn of generatedTxns) {
          enqueueSheetWrite({ action: 'addStockTransaction', transaction: txn }, `txn:${txn.txn_id}`);
        }

        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (
        (action === 'updateVisit' || action === 'updateVisitOutcome') &&
        body.visit_id &&
        body.updates &&
        typeof body.updates === 'object'
      ) {
        const visitId = String(body.visit_id).trim();
        const existingIdx = serverState.db.visits.findIndex((v) => v.visit_id === visitId);
        if (existingIdx === -1) {
          return res.status(404).json({
            status: 'error',
            message: 'Visit record not found.',
          });
        }

        const prevVisit = serverState.db.visits[existingIdx];
        const incomingUpdates = body.updates as Partial<VisitRecord>;
        const rawUpdates: Partial<VisitRecord> =
          action === 'updateVisitOutcome'
            ? {
                ...(incomingUpdates.notes !== undefined ? { notes: incomingUpdates.notes } : {}),
                ...(incomingUpdates.action_taken !== undefined
                  ? { action_taken: incomingUpdates.action_taken }
                  : {}),
              }
            : incomingUpdates;
        const matched = serverState.db.students.find((s) => s.student_id === prevVisit.student_id);
        const stuName = prevVisit.student_name || matched?.full_name || '';
        const stuSec = normalizeSectionName(
          prevVisit.section || prevVisit.class || matched?.section || ''
        );
        const rawR = String(
          prevVisit.roll_no || prevVisit.roll_number || matched?.roll_number || ''
        ).trim();
        const stuR = /^\d+$/.test(rawR) ? rawR.padStart(2, '0') : rawR;

        const nextDatetime = rawUpdates.visit_datetime
          ? normalizeDatetimeString(String(rawUpdates.visit_datetime))
          : prevVisit.visit_datetime;
        const shiftOverridden =
          rawUpdates.shift_overridden !== undefined
            ? Boolean(rawUpdates.shift_overridden)
            : Boolean(prevVisit.shift_overridden);
        const rawShiftPeriod = rawUpdates.shift_period ?? prevVisit.shift_period;
        const shiftPeriod =
          shiftOverridden && (rawShiftPeriod === 'school_hours' || rawShiftPeriod === 'night')
            ? rawShiftPeriod
            : classifyVisitShift(nextDatetime, serverState.db.settings);

        const nextReason =
          rawUpdates.reason !== undefined
            ? String(rawUpdates.reason).trim().slice(0, 500)
            : prevVisit.reason;
        const nextAction =
          rawUpdates.action_taken !== undefined
            ? String(rawUpdates.action_taken).trim().slice(0, 1000)
            : prevVisit.action_taken;
        if (!nextReason || !nextAction) {
          return res.status(400).json({
            status: 'error',
            message: 'Both Reason for Visit and Care Provided are required.',
          });
        }

        const nextMedStatus: 'given' | 'none' | 'not_recorded' =
          rawUpdates.medicine_status === 'given' ||
          rawUpdates.medicine_status === 'none' ||
          rawUpdates.medicine_status === 'not_recorded'
            ? rawUpdates.medicine_status
            : prevVisit.medicine_status;
        const rawMedName =
          rawUpdates.medicine_name !== undefined
            ? String(rawUpdates.medicine_name).trim().slice(0, 160)
            : prevVisit.medicine_name;
        const nextMedName =
          nextMedStatus === 'none'
            ? 'None (No medicine given)'
            : nextMedStatus === 'not_recorded'
              ? 'Not recorded'
              : rawMedName;
        if (nextMedStatus === 'given' && !nextMedName) {
          return res.status(400).json({
            status: 'error',
            message: 'Please specify the medicine name when Medicine Given is selected.',
          });
        }
        const nextDosage =
          nextMedStatus === 'given'
            ? normalizeDosageString(
                rawUpdates.dosage !== undefined
                  ? String(rawUpdates.dosage).trim().slice(0, 60)
                  : prevVisit.dosage
              )
            : '';
        const nextDosageUnit =
          nextMedStatus === 'given'
            ? (rawUpdates.dosage_unit !== undefined
                ? String(rawUpdates.dosage_unit).trim().slice(0, 40)
                : prevVisit.dosage_unit)
            : '';
        const nextRoute =
          nextMedStatus === 'given'
            ? (rawUpdates.route !== undefined
                ? String(rawUpdates.route).trim().slice(0, 60)
                : prevVisit.route)
            : '';
        const nextAdminTime =
          nextMedStatus === 'given'
            ? normalizeTimeOnlyString(
                rawUpdates.administration_time !== undefined
                  ? String(rawUpdates.administration_time).trim().slice(0, 20)
                  : prevVisit.administration_time
              )
            : '';

        const nowIso = new Date().toISOString();
        const updatedVisit: VisitRecord = {
          ...prevVisit,
          student_name: stuName,
          section: stuSec,
          class: stuSec,
          roll_number: stuR,
          roll_no: stuR,
          visit_datetime: nextDatetime,
          shift_period: shiftPeriod,
          shift_overridden: shiftOverridden,
          reason: nextReason,
          observations:
            rawUpdates.observations !== undefined
              ? String(rawUpdates.observations).trim().slice(0, 1000)
              : prevVisit.observations,
          action_taken: nextAction,
          medicine_status: nextMedStatus,
          medicine_name: nextMedName,
          medicine_id: nextMedStatus === 'given' ? prevVisit.medicine_id : undefined,
          medicine_qty: nextMedStatus === 'given' ? prevVisit.medicine_qty : undefined,
          dosage: nextDosage,
          dosage_unit: nextDosageUnit,
          route: nextRoute,
          administration_time: nextAdminTime,
          notes:
            rawUpdates.notes !== undefined
              ? String(rawUpdates.notes).trim().slice(0, 1000)
              : prevVisit.notes,
          recorded_by:
            (rawUpdates.recorded_by !== undefined
              ? String(rawUpdates.recorded_by).trim().slice(0, 100)
              : prevVisit.recorded_by) ||
            prevVisit.recorded_by ||
            req.authUser!.displayName,
          updated_at: nowIso,
        };

        serverState.db.visits = serverState.db.visits.map((v, idx) =>
          idx === existingIdx ? updatedVisit : v
        );
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);

        const protectSheetText = (val: string | undefined): string => {
          const clean = String(val || '').trim();
          if (!clean) return '';
          if (/[/\-]/.test(clean) || /^0\d+$/.test(clean)) {
            return `'${clean}`;
          }
          return clean;
        };

        enqueueSheetWrite(
          {
            action: 'updateVisit',
            visit: {
              ...updatedVisit,
              medicine_id: updatedVisit.medicine_id ?? '',
              medicine_qty: updatedVisit.medicine_qty ?? '',
              dosage: protectSheetText(updatedVisit.dosage),
              student_name: stuName,
              full_name: stuName,
              class: stuSec,
              section: stuSec,
              roll_no: protectSheetText(stuR),
              roll_number: protectSheetText(stuR),
            },
          },
          `visit:${updatedVisit.visit_id}`
        );

        return res.json({
          status: 'ok',
          visit: updatedVisit,
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'recordBulkVisits') {
        const rawStudentIds: unknown[] = Array.isArray(body.studentIds) ? body.studentIds : [];
        const uniqueStudentIds: string[] = Array.from(
          new Set(
            rawStudentIds
              .map((id: unknown) => String(id ?? '').trim())
              .filter((id: string) => id.length > 0 && id.length <= 64)
          )
        );
        if (uniqueStudentIds.length === 0) {
          return res.status(400).json({
            status: 'error',
            message: 'Please select at least one student for bulk visits.',
          });
        }
        if (uniqueStudentIds.length > 300) {
          return res.status(400).json({
            status: 'error',
            message: 'Bulk visits are limited to 300 students per batch.',
          });
        }

        const tpl = (body.template && typeof body.template === 'object'
          ? body.template
          : {}) as Record<string, unknown>;
        const reason = String(tpl.reason ?? '').trim().slice(0, 500);
        const observations = String(tpl.observations ?? '').trim().slice(0, 1000);
        const actionTaken = String(tpl.action_taken ?? '').trim().slice(0, 1000);
        const rawMedStatus = String(tpl.medicine_status ?? 'none').trim();
        const medicineStatus: 'given' | 'none' | 'not_recorded' =
          rawMedStatus === 'given' || rawMedStatus === 'not_recorded' ? rawMedStatus : 'none';
        const medicineNameInput = String(tpl.medicine_name ?? '').trim().slice(0, 400);
        const medicineId =
          medicineStatus === 'given' && tpl.medicine_id
            ? String(tpl.medicine_id).trim().slice(0, 64)
            : undefined;
        const itemId = tpl.item_id ? String(tpl.item_id).trim().slice(0, 64) : undefined;
        const itemNameInput = tpl.item_name ? String(tpl.item_name).trim().slice(0, 160) : undefined;
        const dosageInput =
          medicineStatus === 'given'
            ? normalizeDosageString(String(tpl.dosage ?? '').trim().slice(0, 160))
            : '';
        const dosageUnitInput =
          medicineStatus === 'given' ? String(tpl.dosage_unit ?? '').trim().slice(0, 40) : '';
        const routeInput =
          medicineStatus === 'given' ? String(tpl.route ?? '').trim().slice(0, 120) : '';
        const adminTime =
          medicineStatus === 'given'
            ? normalizeTimeOnlyString(String(tpl.administration_time ?? '').trim().slice(0, 20))
            : '';
        const notes = String(tpl.notes ?? '').trim().slice(0, 1000);
        const recordedBy =
          String(tpl.recorded_by ?? '').trim().slice(0, 100) ||
          req.authUser?.displayName ||
          'School Nurse';

        const sanitizedBulkExtraMeds: VisitMedicineLine[] =
          medicineStatus === 'given' && Array.isArray(tpl.extra_medicines)
            ? tpl.extra_medicines
                .map((em: unknown): VisitMedicineLine | null => {
                  if (!em || typeof em !== 'object') return null;
                  const rec = em as Record<string, unknown>;
                  const name = String(rec.medicine_name || '').trim().slice(0, 160);
                  if (!name) return null;
                  const dose = normalizeDosageString(String(rec.dosage || '').trim().slice(0, 60));
                  const unit = String(rec.dosage_unit || '').trim().slice(0, 40);
                  const rt = String(rec.route || '').trim().slice(0, 60);
                  const mId = rec.medicine_id
                    ? String(rec.medicine_id).trim().slice(0, 64)
                    : undefined;
                  const mQtyRaw = mId
                    ? parseFractionalQuantity(rec.medicine_qty as string | number | undefined) ?? 0
                    : 0;
                  const mQty = Math.min(1000, Math.max(0, mQtyRaw));
                  return {
                    medicine_name: name,
                    dosage: dose,
                    dosage_unit: unit,
                    route: rt,
                    ...(mId ? { medicine_id: mId } : {}),
                    ...(mId && mQty > 0 ? { medicine_qty: mQty, medicine_deduct_mode: 'direct' } : {}),
                  };
                })
                .filter((x): x is VisitMedicineLine => x !== null)
            : [];

        const combinedBulkMed =
          medicineStatus === 'given' &&
          sanitizedBulkExtraMeds.length > 0 &&
          !medicineNameInput.includes(' + ')
            ? combineMedicineLinesForStorage(
                {
                  medicine_name: medicineNameInput,
                  dosage: dosageInput,
                  dosage_unit: dosageUnitInput,
                  route: routeInput,
                },
                sanitizedBulkExtraMeds
              )
            : null;

        const storedMedicineName =
          medicineStatus === 'none'
            ? 'None (No medicine given)'
            : medicineStatus === 'not_recorded'
              ? 'Not recorded'
              : combinedBulkMed
                ? combinedBulkMed.medicine_name.slice(0, 400)
                : medicineNameInput;
        const dosage =
          medicineStatus === 'given'
            ? combinedBulkMed
              ? combinedBulkMed.dosage.slice(0, 160)
              : dosageInput
            : '';
        const dosageUnit =
          medicineStatus === 'given'
            ? combinedBulkMed
              ? combinedBulkMed.dosage_unit
              : dosageUnitInput
            : '';
        const route =
          medicineStatus === 'given'
            ? combinedBulkMed
              ? combinedBulkMed.route.slice(0, 120)
              : routeInput
            : '';

        if (!reason) {
          return res.status(400).json({
            status: 'error',
            message: 'Reason for visit is required.',
          });
        }
        if (!actionTaken) {
          return res.status(400).json({
            status: 'error',
            message: 'Care provided / action taken is required.',
          });
        }
        if (medicineStatus === 'given' && !medicineNameInput) {
          return res.status(400).json({
            status: 'error',
            message: 'Medicine name is required when Medicine Given is selected.',
          });
        }

        // Optional Bulk Doctor Visit config
        const rawDocVisit =
          body.doctor_visit && typeof body.doctor_visit === 'object'
            ? (body.doctor_visit as Record<string, unknown>)
            : null;

        const studentMap = new Map(serverState.db.students.map((s) => [s.student_id, s]));
        const matchedStudents = uniqueStudentIds
          .map((id) => studentMap.get(id))
          .filter((s): s is StudentRecord => Boolean(s));

        if (matchedStudents.length === 0) {
          return res.status(400).json({
            status: 'error',
            message: 'No valid students were found for this bulk visit.',
          });
        }

        const normalizedDt = normalizeDatetimeString(String(tpl.visit_datetime ?? ''));
        const shiftOverridden = Boolean(tpl.shift_overridden);
        const shiftPeriod =
          shiftOverridden && (tpl.shift_period === 'school_hours' || tpl.shift_period === 'night')
            ? tpl.shift_period
            : classifyVisitShift(normalizedDt, serverState.db.settings);

        const rawBulkDeductMode = String(tpl.medicine_deduct_mode ?? '').trim();
        const bulkDeductMode: MedicineDeductMode | undefined =
          rawBulkDeductMode === 'open_container' ||
          rawBulkDeductMode === 'whole_container' ||
          rawBulkDeductMode === 'direct'
            ? rawBulkDeductMode
            : undefined;
        const bulkMarkFinished = Boolean(tpl.mark_container_finished);
        const rawBulkSavePack =
          tpl.save_pack_size && typeof tpl.save_pack_size === 'object'
            ? (tpl.save_pack_size as { pack_size?: unknown; pack_unit?: unknown })
            : null;
        const validatedBulkSavePack: { pack_size: number; pack_unit: ContainerPackUnit } | null = (() => {
          if (!rawBulkSavePack) return null;
          const ps = Number(rawBulkSavePack.pack_size);
          const pu = String(rawBulkSavePack.pack_unit || '').trim().toLowerCase();
          if (Number.isFinite(ps) && ps > 0 && ps <= 50000 && isValidPackUnit(pu)) {
            return { pack_size: roundStockQty(ps), pack_unit: pu };
          }
          return null;
        })();

        const rawMedQty =
          medicineStatus === 'given' && medicineId
            ? parseFractionalQuantity(tpl.medicine_qty as string | number | undefined) ?? 0
            : 0;
        const medQtyPerStudent = Math.min(1000, Math.max(0, rawMedQty));
        const rawItemQty = itemId
          ? parseFractionalQuantity(tpl.item_qty as string | number | undefined) ?? 0
          : 0;
        const itemQtyPerStudent = Math.min(1000, Math.max(0, rawItemQty));

        const nowIso = new Date().toISOString();
        const existingVisitIds = [
          ...serverState.db.visits.map((v) => v.visit_id),
          ...Array.from(PURGED_TEST_VISIT_IDS),
        ];

        const resolvedItemName =
          itemNameInput ||
          (itemId ? (serverState.db.items || []).find((it) => it.item_id === itemId)?.name : undefined);

        // Handle Bulk Doctor Visit Session & Cases creation if requested
        let createdOrMatchedDoctorSession: DoctorVisitSession | null = null;
        let isNewDoctorSession = false;
        const createdDoctorCases: DoctorVisitCase[] = [];

        if (rawDocVisit) {
          const existingDocList = serverState.db.doctorVisits || [];
          const reqDocId = String(rawDocVisit.doctor_visit_id || '').trim();
          const matchedDocSession = reqDocId
            ? existingDocList.find((d) => d.doctor_visit_id === reqDocId) || null
            : null;

          if (matchedDocSession) {
            createdOrMatchedDoctorSession = matchedDocSession;
          } else {
            const docName = String(rawDocVisit.doctor_name || '').trim().slice(0, 120);
            if (!docName) {
              return res.status(400).json({
                status: 'error',
                message: 'Doctor name is required for bulk doctor visits.',
              });
            }
            const docId = generatePermanentId(
              'DOC',
              existingDocList.map((d) => d.doctor_visit_id)
            );
            const rawDocDate = String(rawDocVisit.visit_date || '').trim();
            const docVisitDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDocDate)
              ? rawDocDate
              : extractDatePart(normalizedDt) || nowIso.slice(0, 10);
            const newDocSession: DoctorVisitSession = {
              doctor_visit_id: docId,
              visit_date: docVisitDate,
              session_time: String(rawDocVisit.session_time || '').trim().slice(0, 60) || undefined,
              doctor_name: docName,
              specialization:
                String(rawDocVisit.specialization || '').trim().slice(0, 100) || undefined,
              campus_notes: notes || undefined,
              recorded_by: recordedBy,
              created_at: nowIso,
            };
            serverState.db.doctorVisits = [newDocSession, ...existingDocList];
            createdOrMatchedDoctorSession = newDocSession;
            isNewDoctorSession = true;
          }

          const existingCaseList = serverState.db.doctorVisitCases || [];
          const existingCaseIds = existingCaseList.map((c) => c.case_id);
          const followUpNeeded = Boolean(rawDocVisit.follow_up_needed);
          const medAdviceSuffix =
            medicineStatus === 'given'
              ? ` · Medicine: ${
                  combinedBulkMed
                    ? combinedBulkMed.medicine_name
                    : formatSingleMedicineLine({
                        medicine_name: medicineNameInput,
                        dosage: dosageInput,
                        dosage_unit: dosageUnitInput,
                        route: routeInput,
                      })
                }`
              : '';
          const adviceText = `${actionTaken}${medAdviceSuffix}`.slice(0, 500);

          for (const student of matchedStudents) {
            const caseId = generatePermanentId('DC', existingCaseIds);
            existingCaseIds.push(caseId);
            const stuSec = normalizeSectionName(student.section || '');
            const rawR = String(student.roll_number || '').trim();
            const stuR = /^\d+$/.test(rawR) ? rawR.padStart(2, '0') : rawR;
            createdDoctorCases.push({
              case_id: caseId,
              doctor_visit_id: createdOrMatchedDoctorSession.doctor_visit_id,
              student_id: student.student_id,
              student_name: student.full_name,
              section: stuSec,
              roll_number: stuR,
              complaint: reason,
              findings: observations || undefined,
              prescription_or_advice: adviceText,
              follow_up_needed: followUpNeeded,
              notes: notes || undefined,
              recorded_by: recordedBy,
              created_at: nowIso,
            });
          }

          serverState.db.doctorVisitCases = [...createdDoctorCases, ...existingCaseList];
        }

        const shouldCreateInfirmaryVisits =
          !rawDocVisit ||
          rawDocVisit.also_log_infirmary_visit !== false ||
          medicineStatus === 'given' ||
          Boolean(itemId);

        const createdVisits: VisitRecord[] = [];
        if (shouldCreateInfirmaryVisits) {
          for (const student of matchedStudents) {
            const visitId = generatePermanentId('VIS', existingVisitIds);
            existingVisitIds.push(visitId);

            const stuSec = normalizeSectionName(student.section || '');
            const rawR = String(student.roll_number || '').trim();
            const stuR = /^\d+$/.test(rawR) ? rawR.padStart(2, '0') : rawR;

            createdVisits.push({
              visit_id: visitId,
              student_id: student.student_id,
              student_name: student.full_name,
              section: stuSec,
              class: stuSec,
              roll_number: stuR,
              roll_no: stuR,
              visit_datetime: normalizedDt,
              shift_period: shiftPeriod,
              shift_overridden: shiftOverridden,
              reason:
                createdOrMatchedDoctorSession && !reason.toLowerCase().includes('doctor')
                  ? `${reason} (Doctor Visit: ${createdOrMatchedDoctorSession.doctor_name})`
                  : reason,
              observations,
              action_taken: actionTaken,
              medicine_status: medicineStatus,
              medicine_name: storedMedicineName,
              medicine_id: medicineId,
              medicine_qty: medQtyPerStudent > 0 ? medQtyPerStudent : undefined,
              medicine_deduct_mode: medicineId ? bulkDeductMode : undefined,
              extra_medicines:
                medicineStatus === 'given' && sanitizedBulkExtraMeds.length > 0
                  ? sanitizedBulkExtraMeds
                  : undefined,
              item_id: itemId,
              item_name: resolvedItemName,
              item_qty: itemQtyPerStudent > 0 ? itemQtyPerStudent : undefined,
              dosage,
              dosage_unit: dosageUnit,
              route,
              administration_time: adminTime,
              notes,
              recorded_by: recordedBy,
              created_at: nowIso,
            });
          }

          // Prepend created visits (preserving student order cleanly)
          serverState.db.visits = [...createdVisits, ...serverState.db.visits];
        }

        const batchCount = matchedStudents.length;
        const generatedTxns: StockTransactionRecord[] = [];
        let updatedMedForSheet: MedicineInventoryRecord | null = null;
        const updatedExtraMedsForSheet: MedicineInventoryRecord[] = [];
        let updatedItemForSheet: ItemInventoryRecord | null = null;
        let totalMedDeducted = 0;
        let totalItemDeducted = 0;
        let openContainerSummary:
          | {
              dispensedAmount: number;
              packSize: number;
              packUnit: ContainerPackUnit;
              openRemaining: number;
              containersDeducted: number;
            }
          | undefined;
        const firstVisitId =
          createdVisits[0]?.visit_id || createdDoctorCases[0]?.case_id || '';
        const lastVisitId =
          createdVisits[createdVisits.length - 1]?.visit_id ||
          createdDoctorCases[createdDoctorCases.length - 1]?.case_id ||
          '';
        const bulkRef =
          batchCount === 1 ? firstVisitId : `${firstVisitId}..${lastVisitId}`;

        // Single atomic medicine stock deduction for the entire batch (primary medicine)
        if (medicineId && (medQtyPerStudent > 0 || bulkMarkFinished || validatedBulkSavePack)) {
          const meds = serverState.db.medicines || [];
          const medIdx = meds.findIndex((m) => m.medicine_id === medicineId);
          if (medIdx !== -1) {
            const prevMed = meds[medIdx];
            const medWithPack: MedicineInventoryRecord = validatedBulkSavePack
              ? {
                  ...prevMed,
                  pack_size: validatedBulkSavePack.pack_size,
                  pack_unit: validatedBulkSavePack.pack_unit,
                }
              : prevMed;

            if (bulkDeductMode === 'open_container') {
              const containerCfg = resolveContainerConfig(medWithPack);
              if (
                containerCfg.configured &&
                containerCfg.packSize &&
                containerCfg.packSize > 0 &&
                (medQtyPerStudent > 0 || bulkMarkFinished)
              ) {
                const totalDispense = roundStockQty(medQtyPerStudent * batchCount);
                const dispenseRes = applyOpenContainerDispense({
                  currentStock: medWithPack.current_stock,
                  openRemaining: medWithPack.open_remaining ?? 0,
                  packSize: containerCfg.packSize,
                  dispenseAmount: totalDispense,
                  markFinished: bulkMarkFinished,
                });
                totalMedDeducted = dispenseRes.containersDeducted;
                openContainerSummary = {
                  dispensedAmount: totalDispense,
                  packSize: containerCfg.packSize,
                  packUnit: containerCfg.packUnit,
                  openRemaining: dispenseRes.nextOpenRemaining,
                  containersDeducted: dispenseRes.containersDeducted,
                };
                const updatedMed: MedicineInventoryRecord = {
                  ...medWithPack,
                  pack_size: containerCfg.packSize,
                  pack_unit: containerCfg.packUnit,
                  current_stock: dispenseRes.nextStock,
                  open_remaining: dispenseRes.nextOpenRemaining,
                  updated_at: nowIso,
                };
                serverState.db.medicines = meds.map((m, idx) => (idx === medIdx ? updatedMed : m));
                updatedMedForSheet = updatedMed;

                if (dispenseRes.containersDeducted > 0) {
                  const cWord = getContainerWord(prevMed.unit, dispenseRes.containersDeducted > 1);
                  const pUnitLabel = formatPackUnitLabel(containerCfg.packUnit, totalDispense);
                  const txnId = generatePermanentId('TXN', [
                    ...(serverState.db.stockTransactions || []).map((t) => t.txn_id),
                    ...generatedTxns.map((t) => t.txn_id),
                  ]);
                  generatedTxns.push({
                    txn_id: txnId,
                    target_type: 'medicine',
                    target_id: prevMed.medicine_id,
                    target_name: prevMed.name,
                    change_qty: -dispenseRes.containersDeducted,
                    balance_after: dispenseRes.nextStock,
                    reason: 'visit',
                    reference_id: bulkRef,
                    notes: `Bulk visit (${batchCount} ${batchCount === 1 ? 'student' : 'students'} · ${totalDispense} ${pUnitLabel} total, ${cWord} finished): ${reason}`,
                    recorded_by: recordedBy,
                    created_at: nowIso,
                  });
                }
              } else if (validatedBulkSavePack) {
                const updatedMed: MedicineInventoryRecord = {
                  ...medWithPack,
                  updated_at: nowIso,
                };
                serverState.db.medicines = meds.map((m, idx) => (idx === medIdx ? updatedMed : m));
                updatedMedForSheet = updatedMed;
              }
            } else if (medQtyPerStudent > 0) {
              totalMedDeducted = Number((medQtyPerStudent * batchCount).toFixed(3));
              const nextStock = Math.max(0, Number((medWithPack.current_stock - totalMedDeducted).toFixed(3)));
              const updatedMed: MedicineInventoryRecord = {
                ...medWithPack,
                current_stock: nextStock,
                ...(nextStock <= 0 && medWithPack.open_remaining ? { open_remaining: 0 } : {}),
                updated_at: nowIso,
              };
              serverState.db.medicines = meds.map((m, idx) => (idx === medIdx ? updatedMed : m));
              updatedMedForSheet = updatedMed;
              const txnId = generatePermanentId('TXN', [
                ...(serverState.db.stockTransactions || []).map((t) => t.txn_id),
                ...generatedTxns.map((t) => t.txn_id),
              ]);
              generatedTxns.push({
                txn_id: txnId,
                target_type: 'medicine',
                target_id: prevMed.medicine_id,
                target_name: prevMed.name,
                change_qty: -totalMedDeducted,
                balance_after: nextStock,
                reason: 'visit',
                reference_id: bulkRef,
                notes: `Bulk visit (${batchCount} ${batchCount === 1 ? 'student' : 'students'} · ${medQtyPerStudent}/student): ${reason}`,
                recorded_by: recordedBy,
                created_at: nowIso,
              });
            } else if (validatedBulkSavePack) {
              const updatedMed: MedicineInventoryRecord = {
                ...medWithPack,
                updated_at: nowIso,
              };
              serverState.db.medicines = meds.map((m, idx) => (idx === medIdx ? updatedMed : m));
              updatedMedForSheet = updatedMed;
            }
          }
        }

        // Atomic stock deduction for any extra medicines in bulk visit
        if (sanitizedBulkExtraMeds.length > 0) {
          for (const extraMed of sanitizedBulkExtraMeds) {
            if (!extraMed.medicine_id || !extraMed.medicine_qty || extraMed.medicine_qty <= 0) {
              continue;
            }
            const meds = serverState.db.medicines || [];
            const medIdx = meds.findIndex((m) => m.medicine_id === extraMed.medicine_id);
            if (medIdx === -1) continue;
            const prevMed = meds[medIdx];
            const extraDeductTotal = Number((extraMed.medicine_qty * batchCount).toFixed(3));
            const nextStock = Math.max(0, Number((prevMed.current_stock - extraDeductTotal).toFixed(3)));
            const updatedMed: MedicineInventoryRecord = {
              ...prevMed,
              current_stock: nextStock,
              ...(nextStock <= 0 && prevMed.open_remaining ? { open_remaining: 0 } : {}),
              updated_at: nowIso,
            };
            serverState.db.medicines = meds.map((m, idx) => (idx === medIdx ? updatedMed : m));
            updatedExtraMedsForSheet.push(updatedMed);
            totalMedDeducted = Number((totalMedDeducted + extraDeductTotal).toFixed(3));
            const txnId = generatePermanentId('TXN', [
              ...(serverState.db.stockTransactions || []).map((t) => t.txn_id),
              ...generatedTxns.map((t) => t.txn_id),
            ]);
            generatedTxns.push({
              txn_id: txnId,
              target_type: 'medicine',
              target_id: prevMed.medicine_id,
              target_name: prevMed.name,
              change_qty: -extraDeductTotal,
              balance_after: nextStock,
              reason: 'visit',
              reference_id: bulkRef,
              notes: `Bulk visit (${batchCount} ${batchCount === 1 ? 'student' : 'students'} · ${extraMed.medicine_qty}/student): ${reason}`,
              recorded_by: recordedBy,
              created_at: nowIso,
            });
          }
        }

        // Single atomic infirmary item stock deduction for the entire batch
        if (itemId && itemQtyPerStudent > 0) {
          const items = serverState.db.items || [];
          const itemIdx = items.findIndex((it) => it.item_id === itemId);
          if (itemIdx !== -1) {
            const prevItem = items[itemIdx];
            totalItemDeducted = Number((itemQtyPerStudent * batchCount).toFixed(3));
            const nextStock = Math.max(0, Number((prevItem.current_stock - totalItemDeducted).toFixed(3)));
            const updatedItem: ItemInventoryRecord = {
              ...prevItem,
              current_stock: nextStock,
              updated_at: nowIso,
            };
            serverState.db.items = items.map((it, idx) => (idx === itemIdx ? updatedItem : it));
            updatedItemForSheet = updatedItem;
            const txnId = generatePermanentId('TXN', [
              ...(serverState.db.stockTransactions || []).map((t) => t.txn_id),
              ...generatedTxns.map((t) => t.txn_id),
            ]);
            generatedTxns.push({
              txn_id: txnId,
              target_type: 'item',
              target_id: prevItem.item_id,
              target_name: prevItem.name,
              change_qty: -totalItemDeducted,
              balance_after: nextStock,
              reason: 'visit',
              reference_id: bulkRef,
              notes: `Bulk visit (${batchCount} ${batchCount === 1 ? 'student' : 'students'} · ${itemQtyPerStudent}/student): ${reason}`,
              recorded_by: recordedBy,
              created_at: nowIso,
            });
          }
        }

        if (generatedTxns.length > 0) {
          serverState.db.stockTransactions = [
            ...generatedTxns,
            ...(serverState.db.stockTransactions || []),
          ];
        }

        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);

        const protectSheetText = (val: string | undefined): string => {
          const clean = String(val || '').trim();
          if (!clean) return '';
          if (/[/\-]/.test(clean) || /^0\d+$/.test(clean)) {
            return `'${clean}`;
          }
          return clean;
        };

        const sheetBatch: Array<{ payload: Record<string, unknown>; entityKey?: string }> = [];
        if (isNewDoctorSession && createdOrMatchedDoctorSession) {
          sheetBatch.push({
            payload: {
              action: 'upsertDoctorVisit',
              doctorVisit: createdOrMatchedDoctorSession,
            },
            entityKey: `doctorVisit:${createdOrMatchedDoctorSession.doctor_visit_id}`,
          });
        }
        for (const docCase of createdDoctorCases) {
          sheetBatch.push({
            payload: {
              action: 'upsertDoctorVisitCase',
              doctorVisitCase: docCase,
            },
            entityKey: `doctorVisitCase:${docCase.case_id}`,
          });
        }

        const formattedBulkVisits = createdVisits.map((visit) => ({
          ...visit,
          dosage: protectSheetText(visit.dosage),
          student_name: visit.student_name || '',
          full_name: visit.student_name || '',
          class: visit.section || '',
          section: visit.section || '',
          roll_no: protectSheetText(visit.roll_no),
          roll_number: protectSheetText(visit.roll_number),
        }));
        if (formattedBulkVisits.length === 1) {
          sheetBatch.push({
            payload: {
              action: 'createVisit',
              visit: formattedBulkVisits[0],
            },
            entityKey: `visit:${formattedBulkVisits[0].visit_id}`,
          });
        } else if (formattedBulkVisits.length > 1) {
          sheetBatch.push({
            payload: {
              action: 'syncFullDatabase',
              db: {
                visits: [...formattedBulkVisits].reverse(),
              },
            },
            entityKey: `bulk-visits:${bulkRef}`,
          });
        }
        if (updatedMedForSheet) {
          sheetBatch.push({
            payload: { action: 'upsertMedicine', medicine: updatedMedForSheet },
            entityKey: `medicine:${updatedMedForSheet.medicine_id}`,
          });
        }
        for (const extraUpdatedMed of updatedExtraMedsForSheet) {
          sheetBatch.push({
            payload: { action: 'upsertMedicine', medicine: extraUpdatedMed },
            entityKey: `medicine:${extraUpdatedMed.medicine_id}`,
          });
        }
        if (updatedItemForSheet) {
          sheetBatch.push({
            payload: { action: 'upsertItem', item: updatedItemForSheet },
            entityKey: `item:${updatedItemForSheet.item_id}`,
          });
        }
        for (const txn of generatedTxns) {
          sheetBatch.push({
            payload: { action: 'addStockTransaction', transaction: txn },
            entityKey: `txn:${txn.txn_id}`,
          });
        }
        enqueueSheetWritesBatch(sheetBatch);

        return res.json({
          status: 'ok',
          count: batchCount,
          visits: createdVisits,
          ...(createdOrMatchedDoctorSession
            ? {
                doctorVisit: createdOrMatchedDoctorSession,
                doctorName: createdOrMatchedDoctorSession.doctor_name,
                doctorCasesRecorded: createdDoctorCases.length,
              }
            : {}),
          totalMedDeducted,
          totalItemDeducted,
          ...(openContainerSummary ? { openContainerSummary } : {}),
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'createStudent' && body.student) {
        const rawStudent = body.student as StudentRecord;
        const cleanSection = sanitizeClassSectionName(rawStudent.section) || normalizeSectionName(rawStudent.section);
        const rawRoll = String(rawStudent.roll_number || '').trim();
        const cleanGr = String(rawStudent.gr_number || '').trim().slice(0, 40);
        const student: StudentRecord = {
          ...rawStudent,
          gr_number: cleanGr,
          full_name: formatStudentName(rawStudent.full_name),
          section: cleanSection,
          roll_number: /^\d+$/.test(rawRoll) ? rawRoll.padStart(2, '0') : rawRoll,
          active_status: rawStudent.active_status === 'Inactive' ? 'Inactive' : 'Active',
        };
        const exists = serverState.db.students.some((s) => s.student_id === student.student_id);
        if (!exists) {
          serverState.db.students = [...serverState.db.students, student];
          serverState.db.classes = getAllClassSections(serverState.db.students, [
            ...(serverState.db.classes || []),
            student.section,
          ]);
          serverState.adminStudentOverrides = {
            ...(serverState.adminStudentOverrides || {}),
            [student.student_id]: student,
          };
          saveServerState(serverState, true);
          broadcastStateUpdate(deviceId);
        }
        enqueueSheetWrite({ action: 'createStudent', student }, `student:${student.student_id}`);
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'updateStudent' && body.student && body.student.student_id) {
        const rawStudent = body.student as StudentRecord;
        const cleanSection = sanitizeClassSectionName(rawStudent.section) || normalizeSectionName(rawStudent.section);
        const rawRoll = String(rawStudent.roll_number || '').trim();
        const cleanGr = String(rawStudent.gr_number || '').trim().slice(0, 40);
        const updatedStudent: StudentRecord = {
          ...rawStudent,
          gr_number: cleanGr,
          full_name: formatStudentName(rawStudent.full_name),
          section: cleanSection,
          roll_number: /^\d+$/.test(rawRoll) ? rawRoll.padStart(2, '0') : rawRoll,
          active_status: rawStudent.active_status === 'Inactive' ? 'Inactive' : 'Active',
          updated_at: new Date().toISOString(),
        };
        const exists = serverState.db.students.some((s) => s.student_id === updatedStudent.student_id);
        if (exists) {
          serverState.db.students = serverState.db.students.map((s) =>
            s.student_id === updatedStudent.student_id ? { ...s, ...updatedStudent } : s
          );
        } else {
          serverState.db.students = [...serverState.db.students, updatedStudent];
        }
        serverState.db.visits = serverState.db.visits.map((v) =>
          v.student_id === updatedStudent.student_id
            ? {
                ...v,
                student_name: updatedStudent.full_name,
                section: updatedStudent.section,
                class: updatedStudent.section,
                roll_number: updatedStudent.roll_number,
                roll_no: updatedStudent.roll_number,
              }
            : v
        );
        serverState.db.dispatches = (serverState.db.dispatches || []).map((d) =>
          d.student_id === updatedStudent.student_id
            ? {
                ...d,
                student_name: updatedStudent.full_name,
                section: updatedStudent.section,
                roll_number: updatedStudent.roll_number,
              }
            : d
        );
        serverState.db.doctorVisitCases = (serverState.db.doctorVisitCases || []).map((c) =>
          c.student_id === updatedStudent.student_id
            ? {
                ...c,
                student_name: updatedStudent.full_name,
                section: updatedStudent.section,
                roll_number: updatedStudent.roll_number,
              }
            : c
        );
        serverState.db.opdRecords = (serverState.db.opdRecords || []).map((o) =>
          o.student_id === updatedStudent.student_id
            ? {
                ...o,
                student_name: updatedStudent.full_name,
                section: updatedStudent.section,
                roll_number: updatedStudent.roll_number,
              }
            : o
        );
        serverState.db.campScreenings = (serverState.db.campScreenings || []).map((sc) =>
          sc.student_id === updatedStudent.student_id
            ? {
                ...sc,
                student_name: updatedStudent.full_name,
                section: updatedStudent.section,
                roll_number: updatedStudent.roll_number,
              }
            : sc
        );
        serverState.db.annualCheckups = (serverState.db.annualCheckups || []).map((chk) =>
          chk.student_id === updatedStudent.student_id
            ? {
                ...chk,
                student_name: updatedStudent.full_name,
                section: updatedStudent.section,
                roll_number: updatedStudent.roll_number,
              }
            : chk
        );
        serverState.db.menstrualLogs = (serverState.db.menstrualLogs || []).map((m) =>
          m.student_id === updatedStudent.student_id
            ? {
                ...m,
                student_name: updatedStudent.full_name,
                section: updatedStudent.section,
                roll_number: updatedStudent.roll_number,
              }
            : m
        );
        serverState.db.medicalReports = (serverState.db.medicalReports || []).map((r) =>
          r.student_id === updatedStudent.student_id
            ? {
                ...r,
                student_name: updatedStudent.full_name,
                section: updatedStudent.section,
                roll_number: updatedStudent.roll_number,
              }
            : r
        );
        serverState.db.classes = getAllClassSections(serverState.db.students, [
          ...(serverState.db.classes || []),
          updatedStudent.section,
        ]);
        serverState.adminStudentOverrides = {
          ...(serverState.adminStudentOverrides || {}),
          [updatedStudent.student_id]: updatedStudent,
        };
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          {
            action: 'updateStudent',
            student: updatedStudent,
          },
          `student:${updatedStudent.student_id}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'bulkImportStudents' && Array.isArray(body.students)) {
        const nowIso = new Date().toISOString();
        const replaceAll = Boolean(body.replaceAll);
        const usedIds = new Set<string>(
          replaceAll ? [] : serverState.db.students.map((s) => s.student_id)
        );
        const incoming: StudentRecord[] = [];
        for (const rawStu of body.students as Array<Partial<StudentRecord>>) {
          const formattedName = formatStudentName(String(rawStu?.full_name || '').trim()).slice(0, 120);
          if (!formattedName) continue;
          const rawRoll = String(rawStu?.roll_number || '').trim().slice(0, 20);
          const normalizedRoll = /^\d+$/.test(rawRoll) ? rawRoll.padStart(2, '0') : rawRoll;
          const rawGr = String(rawStu?.gr_number || '').trim().slice(0, 32);
          const requestedId = String(rawStu?.student_id || '').trim();
          const studentId =
            requestedId && !usedIds.has(requestedId)
              ? requestedId
              : generatePermanentId('STU', Array.from(usedIds));
          usedIds.add(studentId);
          incoming.push({
            student_id: studentId,
            full_name: formattedName,
            section: normalizeSectionName(String(rawStu?.section || '')),
            roll_number: normalizedRoll,
            ...(rawGr ? { gr_number: rawGr } : {}),
            active_status: rawStu?.active_status === 'Inactive' ? 'Inactive' : 'Active',
            created_at: rawStu?.created_at || nowIso,
            updated_at: nowIso,
          });
        }
        if (incoming.length === 0) {
          return res.status(400).json({
            status: 'error',
            message: 'No valid student records found to import.',
          });
        }
        let newlyAdded: StudentRecord[] = [];
        if (replaceAll) {
          newlyAdded = incoming;
          serverState.adminStudentOverrides = {};
          serverState.db.students = incoming;
        } else {
          const existingIds = new Set(serverState.db.students.map((s) => s.student_id));
          newlyAdded = incoming.filter((s) => !existingIds.has(s.student_id));
          serverState.db.students = [...serverState.db.students, ...newlyAdded];
        }
        serverState.db.classes = getAllClassSections(serverState.db.students, serverState.db.classes);
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        if (newlyAdded.length > 0) {
          const BATCH_SIZE = 150;
          const batchEntries: Array<{ payload: Record<string, unknown>; entityKey?: string }> = [];
          for (let i = 0; i < newlyAdded.length; i += BATCH_SIZE) {
            batchEntries.push({
              payload: {
                action: 'syncStudentsBatch',
                students: newlyAdded.slice(i, i + BATCH_SIZE),
              },
            });
          }
          enqueueSheetWritesBatch(batchEntries);
        }
        return res.json({
          status: 'ok',
          importedCount: newlyAdded.length,
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: newlyAdded.length > 0,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'addMeasurement' && body.measurement) {
        const rawMeas = body.measurement as MeasurementRecord;
        const studentId = String(rawMeas.student_id || '').trim();
        if (!studentId) {
          return res.status(400).json({
            status: 'error',
            message: 'Please select a student before saving vitals.',
          });
        }
        const rawHeight = rawMeas.height_cm === undefined || rawMeas.height_cm === null || String(rawMeas.height_cm).trim() === ''
          ? 0
          : Number(rawMeas.height_cm);
        const rawWeight = rawMeas.weight_kg === undefined || rawMeas.weight_kg === null || String(rawMeas.weight_kg).trim() === ''
          ? 0
          : Number(rawMeas.weight_kg);
        if (!Number.isFinite(rawHeight) || (rawHeight !== 0 && (rawHeight < 30 || rawHeight > 250))) {
          return res.status(400).json({
            status: 'error',
            message: 'Height must be between 30 cm and 250 cm.',
          });
        }
        if (!Number.isFinite(rawWeight) || (rawWeight !== 0 && (rawWeight < 5 || rawWeight > 200))) {
          return res.status(400).json({
            status: 'error',
            message: 'Weight must be between 5 kg and 200 kg.',
          });
        }
        const hbNum = Number(rawMeas.hb_g_dl);
        const validHb =
          rawMeas.hb_g_dl !== undefined &&
          String(rawMeas.hb_g_dl).trim() !== '' &&
          Number.isFinite(hbNum) &&
          hbNum >= 1 &&
          hbNum <= 30
            ? Math.round(hbNum * 10) / 10
            : undefined;
        const temperature =
          typeof rawMeas.temperature === 'string' && rawMeas.temperature.trim()
            ? rawMeas.temperature.trim().slice(0, 24)
            : undefined;
        const skinProblem =
          typeof rawMeas.skin_problem === 'string' && rawMeas.skin_problem.trim()
            ? rawMeas.skin_problem.trim().slice(0, 250)
            : undefined;
        const notes = String(rawMeas.notes || '').trim().slice(0, 500);
        if (rawHeight <= 0 && rawWeight <= 0 && validHb === undefined && !temperature && !skinProblem && !notes) {
          return res.status(400).json({
            status: 'error',
            message: 'Please enter at least one measurement or vital value.',
          });
        }
        const measurementId =
          String(rawMeas.measurement_id || '').trim() ||
          generatePermanentId(
            'MSR',
            serverState.db.measurements.map((m) => m.measurement_id)
          );
        const measurement: MeasurementRecord = {
          ...rawMeas,
          measurement_id: measurementId,
          student_id: studentId,
          height_cm: rawHeight > 0 ? Math.round(rawHeight * 10) / 10 : 0,
          weight_kg: rawWeight > 0 ? Math.round(rawWeight * 10) / 10 : 0,
          ...(validHb !== undefined ? { hb_g_dl: validHb } : { hb_g_dl: undefined }),
          ...(temperature ? { temperature } : { temperature: undefined }),
          ...(skinProblem ? { skin_problem: skinProblem } : { skin_problem: undefined }),
          notes,
          measurement_date: normalizeDateOnlyString(rawMeas.measurement_date),
          updated_at: rawMeas.updated_at || new Date().toISOString(),
        };
        const exists = serverState.db.measurements.some(
          (m) => m.measurement_id === measurement.measurement_id
        );
        if (!exists) {
          serverState.db.measurements = [measurement, ...serverState.db.measurements];
          saveServerState(serverState, true);
          broadcastStateUpdate(deviceId);
        }
        enqueueSheetWrite(
          {
            action: 'addMeasurement',
            measurement,
          },
          `measurement:${measurement.measurement_id}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'addHealthProfile' && body.healthProfile) {
        const rawProfile = body.healthProfile as HealthProfileRecord;
        const studentId = String(rawProfile.student_id || '').trim();
        const conditionOrNote = String(rawProfile.condition_or_note || '').trim().slice(0, 400);
        if (!studentId || !conditionOrNote) {
          return res.status(400).json({
            status: 'error',
            message: 'Student and medical condition or note are required.',
          });
        }
        const status: 'Active' | 'Monitoring' | 'Resolved' =
          rawProfile.status === 'Monitoring' || rawProfile.status === 'Resolved'
            ? rawProfile.status
            : 'Active';
        const healthRecordId =
          String(rawProfile.health_record_id || '').trim() ||
          generatePermanentId(
            'HPR',
            serverState.db.healthProfiles.map((h) => h.health_record_id)
          );
        const healthProfile: HealthProfileRecord = {
          ...rawProfile,
          health_record_id: healthRecordId,
          student_id: studentId,
          condition_or_note: conditionOrNote,
          status,
          date_recorded: normalizeDateOnlyString(rawProfile.date_recorded),
          last_reviewed: normalizeDateOnlyString(rawProfile.last_reviewed),
        };
        const exists = serverState.db.healthProfiles.some(
          (h) => h.health_record_id === healthProfile.health_record_id
        );
        if (!exists) {
          serverState.db.healthProfiles = [healthProfile, ...serverState.db.healthProfiles];
          saveServerState(serverState, true);
          broadcastStateUpdate(deviceId);
        }
        enqueueSheetWrite(
          {
            action: 'addHealthProfile',
            healthProfile,
          },
          `healthProfile:${healthProfile.health_record_id}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'bulkUpdateStudentSheet' && Array.isArray(body.rows)) {
        const rawRows = body.rows as Array<Record<string, unknown>>;
        if (rawRows.length === 0) {
          return res.status(400).json({
            status: 'error',
            message: 'No student changes were submitted.',
          });
        }
        if (rawRows.length > 350) {
          return res.status(400).json({
            status: 'error',
            message: 'You can save at most 350 student rows per batch.',
          });
        }

        const todayFallback = new Date().toISOString().slice(0, 10);
        const batchDate = normalizeDateOnlyString(
          typeof body.measurementDate === 'string' && body.measurementDate.trim()
            ? body.measurementDate.trim()
            : todayFallback
        );
        if (!/^\d{4}-\d{2}-\d{2}$/.test(batchDate)) {
          return res.status(400).json({
            status: 'error',
            message: 'Measurement date must be a valid YYYY-MM-DD date.',
          });
        }

        const studentById = new Map<string, StudentRecord>(
          serverState.db.students.map((s) => [s.student_id, s])
        );
        const healthById = new Map<string, HealthProfileRecord>(
          serverState.db.healthProfiles.map((h) => [h.health_record_id, h])
        );
        const seenStudentIds = new Set<string>();

        interface ValidatedSheetRow {
          student: StudentRecord;
          grNumber?: string;
          measurement?: {
            height_cm: number;
            weight_kg: number;
            hb_g_dl?: number;
            temperature?: string;
            skin_problem?: string;
            notes: string;
            measurement_date: string;
          };
          healthProfile?: {
            health_record_id?: string;
            condition_or_note: string;
            status: 'Active' | 'Monitoring' | 'Resolved';
          };
        }

        const validatedRows: ValidatedSheetRow[] = [];

        for (let idx = 0; idx < rawRows.length; idx++) {
          const item = rawRows[idx];
          if (!item || typeof item !== 'object') {
            return res.status(400).json({
              status: 'error',
              message: `Invalid data in row ${idx + 1}.`,
            });
          }
          const studentId = typeof item.student_id === 'string' ? item.student_id.trim() : '';
          const student = studentById.get(studentId);
          if (!student) {
            return res.status(400).json({
              status: 'error',
              message: `Student record not found for row ${idx + 1}.`,
            });
          }
          if (seenStudentIds.has(studentId)) {
            return res.status(400).json({
              status: 'error',
              message: `Duplicate student entry for ${student.full_name}.`,
            });
          }
          seenStudentIds.add(studentId);

          const validated: ValidatedSheetRow = { student };

          if (item.gr_number !== undefined) {
            if (typeof item.gr_number !== 'string') {
              return res.status(400).json({
                status: 'error',
                message: `Invalid GR number for ${student.full_name}.`,
              });
            }
            const cleanGr = item.gr_number.trim();
            if (cleanGr.length > 40) {
              return res.status(400).json({
                status: 'error',
                message: `GR number for ${student.full_name} must be 40 characters or fewer.`,
              });
            }
            validated.grNumber = cleanGr;
          }

          if (item.measurement !== undefined && item.measurement !== null) {
            if (typeof item.measurement !== 'object') {
              return res.status(400).json({
                status: 'error',
                message: `Invalid measurement data for ${student.full_name}.`,
              });
            }
            const m = item.measurement as Record<string, unknown>;
            const rawH = m.height_cm === undefined || m.height_cm === null || m.height_cm === '' ? 0 : Number(m.height_cm);
            const rawW = m.weight_kg === undefined || m.weight_kg === null || m.weight_kg === '' ? 0 : Number(m.weight_kg);
            const hasH = Number.isFinite(rawH) && rawH > 0;
            const hasW = Number.isFinite(rawW) && rawW > 0;
            if (hasH !== hasW) {
              return res.status(400).json({
                status: 'error',
                message: `Enter both height (cm) and weight (kg) for ${student.full_name}.`,
              });
            }
            if (hasH && (rawH < 30 || rawH > 250)) {
              return res.status(400).json({
                status: 'error',
                message: `Height for ${student.full_name} must be between 30 and 250 cm.`,
              });
            }
            if (hasW && (rawW < 5 || rawW > 200)) {
              return res.status(400).json({
                status: 'error',
                message: `Weight for ${student.full_name} must be between 5 and 200 kg.`,
              });
            }

            let hbVal: number | undefined;
            if (m.hb_g_dl !== undefined && m.hb_g_dl !== null && String(m.hb_g_dl).trim() !== '') {
              const parsedHb = Number(m.hb_g_dl);
              if (!Number.isFinite(parsedHb) || parsedHb < 1 || parsedHb > 30) {
                return res.status(400).json({
                  status: 'error',
                  message: `HB (g/dl) for ${student.full_name} must be between 1 and 30 g/dl.`,
                });
              }
              hbVal = Math.round(parsedHb * 10) / 10;
            }
            const tempStr = typeof m.temperature === 'string' ? m.temperature.trim().slice(0, 24) : '';
            const skinStr = typeof m.skin_problem === 'string' ? m.skin_problem.trim().slice(0, 250) : '';
            const notesStr = typeof m.notes === 'string' ? m.notes.trim().slice(0, 300) : '';

            if (!hasH && hbVal === undefined && !tempStr && !skinStr) {
              return res.status(400).json({
                status: 'error',
                message: `Enter height/weight, temperature, HB (g/dl), or skin problem for ${student.full_name}.`,
              });
            }

            const measDate = normalizeDateOnlyString(
              typeof m.measurement_date === 'string' && m.measurement_date.trim()
                ? m.measurement_date.trim()
                : batchDate
            );
            if (!/^\d{4}-\d{2}-\d{2}$/.test(measDate)) {
              return res.status(400).json({
                status: 'error',
                message: `Invalid measurement date for ${student.full_name}.`,
              });
            }
            validated.measurement = {
              height_cm: hasH ? Math.round(rawH * 10) / 10 : 0,
              weight_kg: hasW ? Math.round(rawW * 10) / 10 : 0,
              ...(hbVal !== undefined ? { hb_g_dl: hbVal } : {}),
              ...(tempStr ? { temperature: tempStr } : {}),
              ...(skinStr ? { skin_problem: skinStr } : {}),
              notes: notesStr,
              measurement_date: measDate,
            };
          }

          if (item.healthProfile !== undefined && item.healthProfile !== null) {
            if (typeof item.healthProfile !== 'object') {
              return res.status(400).json({
                status: 'error',
                message: `Invalid medical condition data for ${student.full_name}.`,
              });
            }
            const h = item.healthProfile as Record<string, unknown>;
            const conditionText =
              typeof h.condition_or_note === 'string' ? h.condition_or_note.trim() : '';
            if (conditionText.length > 400) {
              return res.status(400).json({
                status: 'error',
                message: `Medical condition note for ${student.full_name} must be 400 characters or fewer.`,
              });
            }
            const statusVal = h.status;
            if (statusVal !== 'Active' && statusVal !== 'Monitoring' && statusVal !== 'Resolved') {
              return res.status(400).json({
                status: 'error',
                message: `Invalid condition status for ${student.full_name}.`,
              });
            }
            let existingHealthId: string | undefined;
            if (typeof h.health_record_id === 'string' && h.health_record_id.trim()) {
              const candidateId = h.health_record_id.trim();
              const existingRecord = healthById.get(candidateId);
              if (!existingRecord || existingRecord.student_id !== student.student_id) {
                return res.status(400).json({
                  status: 'error',
                  message: `Health record mismatch for ${student.full_name}. Please refresh and try again.`,
                });
              }
              existingHealthId = candidateId;
            }
            if (conditionText || existingHealthId) {
              validated.healthProfile = {
                health_record_id: existingHealthId,
                condition_or_note: conditionText,
                status: statusVal,
              };
            }
          }

          validatedRows.push(validated);
        }

        const nowIso = new Date().toISOString();
        const sheetBatch: Array<{ payload: Record<string, unknown>; entityKey?: string }> = [];
        const allMeasurementIds = [
          ...serverState.db.measurements.map((m) => m.measurement_id),
          ...Array.from(PURGED_TEST_MEASUREMENT_IDS),
        ];
        const allHealthIds = [
          ...serverState.db.healthProfiles.map((h) => h.health_record_id),
          ...Array.from(PURGED_TEST_HEALTH_PROFILE_IDS),
        ];

        const updatedStudentsMap = new Map<string, StudentRecord>();
        let updatedStudentsCount = 0;
        let savedMeasurementsCount = 0;
        let savedHealthProfilesCount = 0;
        const touchedStudentIds = new Set<string>();

        const nextMeasurements = [...serverState.db.measurements];
        const nextHealthProfiles = [...serverState.db.healthProfiles];

        for (const row of validatedRows) {
          const sid = row.student.student_id;

          if (row.grNumber !== undefined) {
            const currentGr = String(row.student.gr_number || '').trim();
            if (row.grNumber !== currentGr) {
              const updatedStudent: StudentRecord = {
                ...row.student,
                gr_number: row.grNumber,
                updated_at: nowIso,
              };
              updatedStudentsMap.set(sid, updatedStudent);
              updatedStudentsCount += 1;
              touchedStudentIds.add(sid);
              sheetBatch.push({
                payload: { action: 'updateStudent', student: updatedStudent },
                entityKey: `student:${sid}`,
              });
            }
          }

          if (row.measurement) {
            const { height_cm, weight_kg, hb_g_dl, temperature, skin_problem, notes, measurement_date } =
              row.measurement;
            const existingIdx = nextMeasurements.findIndex(
              (m) =>
                m.student_id === sid &&
                normalizeDateOnlyString(m.measurement_date) === measurement_date
            );
            let savedMeas: MeasurementRecord;
            if (existingIdx !== -1) {
              savedMeas = {
                ...nextMeasurements[existingIdx],
                measurement_date,
                height_cm,
                weight_kg,
                hb_g_dl,
                temperature,
                skin_problem,
                notes,
                updated_at: nowIso,
              };
              nextMeasurements[existingIdx] = savedMeas;
            } else {
              const newId = generatePermanentId('MSR', allMeasurementIds);
              allMeasurementIds.push(newId);
              savedMeas = {
                measurement_id: newId,
                student_id: sid,
                measurement_date,
                height_cm,
                weight_kg,
                ...(hb_g_dl !== undefined ? { hb_g_dl } : {}),
                ...(temperature ? { temperature } : {}),
                ...(skin_problem ? { skin_problem } : {}),
                notes,
                updated_at: nowIso,
              };
              nextMeasurements.unshift(savedMeas);
            }
            savedMeasurementsCount += 1;
            touchedStudentIds.add(sid);
            sheetBatch.push({
              payload: { action: 'addMeasurement', measurement: savedMeas },
              entityKey: `measurement:${savedMeas.measurement_id}`,
            });
          }

          if (row.healthProfile) {
            const { health_record_id, condition_or_note, status } = row.healthProfile;
            if (!condition_or_note) {
              if (health_record_id) {
                const existingIdx = nextHealthProfiles.findIndex(
                  (h) => h.health_record_id === health_record_id && h.student_id === sid
                );
                if (existingIdx !== -1) {
                  nextHealthProfiles.splice(existingIdx, 1);
                  recordDeletedEntityIds('healthProfiles', [health_record_id]);
                  savedHealthProfilesCount += 1;
                  touchedStudentIds.add(sid);
                  sheetBatch.push({
                    payload: {
                      action: 'deleteHealthProfile',
                      health_record_id,
                    },
                    entityKey: `healthProfile:${health_record_id}`,
                  });
                }
              }
            } else {
              let savedHealth: HealthProfileRecord;
              if (health_record_id) {
                const existingIdx = nextHealthProfiles.findIndex(
                  (h) => h.health_record_id === health_record_id && h.student_id === sid
                );
                if (existingIdx !== -1) {
                  savedHealth = {
                    ...nextHealthProfiles[existingIdx],
                    condition_or_note,
                    status,
                    last_reviewed: batchDate,
                  };
                  nextHealthProfiles[existingIdx] = savedHealth;
                } else {
                  const newId = generatePermanentId('HPR', allHealthIds);
                  allHealthIds.push(newId);
                  savedHealth = {
                    health_record_id: newId,
                    student_id: sid,
                    condition_or_note,
                    status,
                    date_recorded: batchDate,
                    last_reviewed: batchDate,
                  };
                  nextHealthProfiles.unshift(savedHealth);
                }
              } else {
                const newId = generatePermanentId('HPR', allHealthIds);
                allHealthIds.push(newId);
                savedHealth = {
                  health_record_id: newId,
                  student_id: sid,
                  condition_or_note,
                  status,
                  date_recorded: batchDate,
                  last_reviewed: batchDate,
                };
                nextHealthProfiles.unshift(savedHealth);
              }
              savedHealthProfilesCount += 1;
              touchedStudentIds.add(sid);
              sheetBatch.push({
                payload: { action: 'addHealthProfile', healthProfile: savedHealth },
                entityKey: `healthProfile:${savedHealth.health_record_id}`,
              });
            }
          }
        }

        if (updatedStudentsMap.size > 0) {
          serverState.db.students = serverState.db.students.map((s) =>
            updatedStudentsMap.get(s.student_id) || s
          );
          const nextOverrides = { ...(serverState.adminStudentOverrides || {}) };
          for (const [sid, stu] of updatedStudentsMap.entries()) {
            nextOverrides[sid] = stu;
          }
          serverState.adminStudentOverrides = nextOverrides;
        }
        serverState.db.measurements = nextMeasurements;
        serverState.db.healthProfiles = nextHealthProfiles;

        if (sheetBatch.length > 0) {
          saveServerState(serverState, true);
          broadcastStateUpdate(deviceId);
          enqueueSheetWritesBatch(sheetBatch);
        }

        return res.json({
          status: 'ok',
          summary: {
            totalRowsUpdated: touchedStudentIds.size,
            updatedStudentsCount,
            savedMeasurementsCount,
            savedHealthProfilesCount,
          },
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: sheetBatch.length > 0,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'dispatchStudent' && body.dispatch && body.dispatch.dispatch_id) {
        const rawDispatch = body.dispatch as Record<string, unknown>;
        const studentId = String(rawDispatch.student_id || '').trim();
        const reason = String(rawDispatch.reason || '').trim().slice(0, 240);
        if (!studentId || !reason) {
          return res.status(400).json({
            status: 'error',
            message: 'Student and reason for sending to infirmary are required.',
          });
        }
        const matched = serverState.db.students.find((s) => s.student_id === studentId);
        const rawStuName = String(rawDispatch.student_name || matched?.full_name || '').trim();
        const dispatch = {
          ...body.dispatch,
          dispatch_id: String(rawDispatch.dispatch_id).trim(),
          student_id: studentId,
          student_name: formatStudentName(rawStuName) || rawStuName,
          section: normalizeSectionName(String(rawDispatch.section || matched?.section || '')),
          roll_number: String(rawDispatch.roll_number || matched?.roll_number || '').trim(),
          reason,
          notes: String(rawDispatch.notes || '').trim().slice(0, 400),
          status: 'in_transit' as const,
          dispatched_at: String(rawDispatch.dispatched_at || new Date().toISOString()),
          // Server-enforced attribution so staff identity cannot be forged
          dispatched_by: req.authUser!.displayName || String(rawDispatch.dispatched_by || '').trim() || 'Infirmary Staff',
        };
        const current = serverState.db.dispatches || [];
        const exists = current.some((d) => d.dispatch_id === dispatch.dispatch_id);
        if (!exists) {
          markLocalMutation();
          serverState.db.dispatches = [dispatch, ...current];
          saveServerState(serverState, true);
          broadcastStateUpdate(deviceId);
        }
        return res.json({
          status: 'ok',
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'updateDispatchStatus' && body.dispatch_id && body.status) {
        const dispatchId = String(body.dispatch_id).trim();
        const nextStatus = String(body.status).trim();
        if (nextStatus !== 'in_transit' && nextStatus !== 'arrived' && nextStatus !== 'cancelled') {
          return res.status(400).json({
            status: 'error',
            message: 'Invalid dispatch status.',
          });
        }
        const current = serverState.db.dispatches || [];
        if (!current.some((d) => d.dispatch_id === dispatchId)) {
          return res.status(404).json({
            status: 'error',
            message: 'Dispatch pass not found.',
          });
        }
        markLocalMutation();
        serverState.db.dispatches = current.map((d) =>
          d.dispatch_id === dispatchId
            ? {
                ...d,
                status: nextStatus,
                acknowledged_at: body.acknowledged_at || d.acknowledged_at || new Date().toISOString(),
              }
            : d
        );
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        return res.json({
          status: 'ok',
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'createClass' && body.className) {
        const cleanName = sanitizeClassSectionName(String(body.className));
        if (!cleanName) {
          return res.status(400).json({
            status: 'error',
            message: 'Please enter a valid section name without grade numbers.',
          });
        }
        markLocalMutation();
        serverState.db.classes = getAllClassSections(serverState.db.students, [
          ...(serverState.db.classes || []),
          cleanName,
        ]);
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        return res.json({
          status: 'ok',
          className: cleanName,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'renameClass' && body.oldName && body.newName) {
        const oldName = String(body.oldName).trim();
        const newName = sanitizeClassSectionName(String(body.newName));
        if (!newName) {
          return res.status(400).json({
            status: 'error',
            message: 'Please enter a valid section name without grade numbers.',
          });
        }
        const oldLower = oldName.toLowerCase();
        const nowIso = new Date().toISOString();
        const updatedOverrides = { ...(serverState.adminStudentOverrides || {}) };
        serverState.db.students = serverState.db.students.map((s) => {
          if (s.section.toLowerCase() === oldLower) {
            const updated = { ...s, section: newName, updated_at: nowIso };
            updatedOverrides[s.student_id] = updated;
            return updated;
          }
          return s;
        });
        serverState.adminStudentOverrides = updatedOverrides;
        serverState.db.visits = serverState.db.visits.map((v) =>
          (v.section || v.class || '').toLowerCase() === oldLower
            ? { ...v, section: newName, class: newName }
            : v
        );
        serverState.db.dispatches = (serverState.db.dispatches || []).map((d) =>
          d.section.toLowerCase() === oldLower ? { ...d, section: newName } : d
        );
        serverState.db.doctorVisitCases = (serverState.db.doctorVisitCases || []).map((c) =>
          (c.section || '').toLowerCase() === oldLower ? { ...c, section: newName } : c
        );
        serverState.db.opdRecords = (serverState.db.opdRecords || []).map((o) =>
          (o.section || '').toLowerCase() === oldLower ? { ...o, section: newName } : o
        );
        serverState.db.campScreenings = (serverState.db.campScreenings || []).map((sc) =>
          (sc.section || '').toLowerCase() === oldLower ? { ...sc, section: newName } : sc
        );
        serverState.db.annualCheckups = (serverState.db.annualCheckups || []).map((chk) =>
          (chk.section || '').toLowerCase() === oldLower ? { ...chk, section: newName } : chk
        );
        serverState.db.menstrualLogs = (serverState.db.menstrualLogs || []).map((m) =>
          (m.section || '').toLowerCase() === oldLower ? { ...m, section: newName } : m
        );
        serverState.db.medicalReports = (serverState.db.medicalReports || []).map((r) =>
          (r.section || '').toLowerCase() === oldLower ? { ...r, section: newName } : r
        );
        const existingClasses = (serverState.db.classes || []).map((c) =>
          c.toLowerCase() === oldLower ? newName : c
        );
        serverState.db.classes = getAllClassSections(serverState.db.students, [
          ...existingClasses,
          newName,
        ]);
        if (oldLower !== newName.toLowerCase()) {
          serverState.classRenames = {
            ...(serverState.classRenames || {}),
            [oldLower]: newName,
          };
        }
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          { action: 'renameClass', oldName, newName },
          `renameClass:${oldLower}`
        );
        return res.json({
          status: 'ok',
          oldName,
          newName,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'deleteClass' && body.className) {
        const targetLower = String(body.className).trim().toLowerCase();
        const hasStudents = serverState.db.students.some(
          (s) => s.section.toLowerCase() === targetLower
        );
        if (hasStudents) {
          return res.status(400).json({
            status: 'error',
            message: 'Move or reassign students out of this class before deleting it.',
          });
        }
        markLocalMutation();
        serverState.db.classes = (serverState.db.classes || []).filter(
          (c) => c.toLowerCase() !== targetLower
        );
        if (serverState.classRenames) {
          const nextRenames: Record<string, string> = {};
          for (const [k, v] of Object.entries(serverState.classRenames)) {
            if (k.toLowerCase() !== targetLower && v.toLowerCase() !== targetLower) {
              nextRenames[k] = v;
            }
          }
          serverState.classRenames = nextRenames;
        }
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        return res.json({
          status: 'ok',
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'upsertUser' && body.user) {
        const raw = body.user as Partial<AppUserRecord>;
        const username = String(raw.username || '').trim().toLowerCase();
        const rawPassword = String(raw.password || '').trim();
        if (!username || !isValidStaffUsername(username)) {
          return res.status(400).json({
            status: 'error',
            message: 'User ID must be 2–40 characters (letters, numbers, dot, hyphen, underscore).',
          });
        }
        const currentUsers = serverState.db.users || [];
        const existingUser = currentUsers.find((u) => u.username.toLowerCase() === username);

        // Allow Admin to edit role/display name/status without re-typing password; require strong password for new accounts or resets
        let storedPasswordHash = '';
        let passwordChanged = false;
        if (rawPassword) {
          if (rawPassword.length < 6 || rawPassword.length > 128) {
            return res.status(400).json({
              status: 'error',
              message: 'Password must be between 6 and 128 characters.',
            });
          }
          storedPasswordHash = hashPassword(rawPassword);
          passwordChanged = true;
        } else if (existingUser && existingUser.password) {
          storedPasswordHash = isPasswordHash(existingUser.password)
            ? existingUser.password
            : hashPassword(existingUser.password);
        } else {
          return res.status(400).json({
            status: 'error',
            message: 'A password (at least 6 characters) is required for a new user account.',
          });
        }

        const rawRole = String(raw.role || '').trim().toLowerCase();
        if (rawRole !== 'admin' && rawRole !== 'nurse' && rawRole !== 'store') {
          return res.status(400).json({
            status: 'error',
            message: 'Role must be admin, nurse, or store.',
          });
        }
        const targetRole: 'admin' | 'nurse' | 'store' = rawRole;
        const userRecord: AppUserRecord = {
          username,
          password: storedPasswordHash,
          role: targetRole,
          display_name:
            String(raw.display_name || '').trim().slice(0, 80) ||
            (targetRole === 'admin'
              ? 'Infirmary Administrator'
              : targetRole === 'nurse'
                ? 'School Nurse'
                : 'School Storekeeper'),
          badge_title:
            String(raw.badge_title || '').trim().slice(0, 60) ||
            (targetRole === 'admin'
              ? 'System Admin'
              : targetRole === 'nurse'
                ? 'Infirmary Nurse'
                : 'School Store'),
          active_status: raw.active_status === 'Inactive' ? 'Inactive' : 'Active',
          updated_at: new Date().toISOString(),
        };

        // Prevent demoting or deactivating the last remaining active administrator
        if (existingUser && existingUser.role === 'admin' && existingUser.active_status !== 'Inactive') {
          const willRemainActiveAdmin =
            userRecord.role === 'admin' && userRecord.active_status === 'Active';
          if (!willRemainActiveAdmin) {
            const otherActiveAdmins = currentUsers.filter(
              (u) =>
                u.username.toLowerCase() !== username &&
                u.role === 'admin' &&
                u.active_status !== 'Inactive'
            );
            if (otherActiveAdmins.length === 0) {
              return res.status(400).json({
                status: 'error',
                message: 'At least one active Administrator account must remain enabled.',
              });
            }
          }
        }

        serverState.db.users = existingUser
          ? currentUsers.map((u) => (u.username.toLowerCase() === username ? userRecord : u))
          : [...currentUsers, userRecord];
        serverState.deletedUsernames = (serverState.deletedUsernames || []).filter(
          (u) => u.toLowerCase() !== username
        );
        serverState.adminUserOverrides = {
          ...(serverState.adminUserOverrides || {}),
          [username]: userRecord,
        };
        // Revoke active sessions & trusted Auto Login devices if password, role, or account status changed (except self password edit keeps current session only if active admin)
        const roleChanged = Boolean(existingUser && existingUser.role !== targetRole);
        if (
          userRecord.active_status === 'Inactive' ||
          roleChanged ||
          (passwordChanged && username !== req.authUser!.username.toLowerCase())
        ) {
          revokeSessionsForUsername(username);
          revokeTrustedDevicesForUsername(username);
        }
        saveServerState(serverState, true);
        recordSecurityEvent(
          'user_updated',
          req.authUser!.username,
          `${existingUser ? 'Updated' : 'Created'} account "${username}" (${targetRole})${passwordChanged ? ' + hashed password' : ''}`,
          req.ip
        );
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite({ action: 'upsertUser', user: userRecord }, `user:${username}`);
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          user: { ...userRecord, password: '' },
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'deleteUser' && body.username) {
        const target = String(body.username).trim().toLowerCase();
        if (target === req.authUser!.username.toLowerCase()) {
          return res.status(400).json({
            status: 'error',
            message: 'You cannot delete the currently signed-in admin account.',
          });
        }
        serverState.db.users = (serverState.db.users || []).filter(
          (u) => u.username.toLowerCase() !== target
        );
        const nextOverrides = { ...(serverState.adminUserOverrides || {}) };
        delete nextOverrides[target];
        serverState.adminUserOverrides = nextOverrides;
        const deletedSet = new Set((serverState.deletedUsernames || []).map((u) => u.toLowerCase()));
        deletedSet.add(target);
        serverState.deletedUsernames = Array.from(deletedSet);
        revokeSessionsForUsername(target);
        revokeTrustedDevicesForUsername(target);
        recordSecurityEvent('user_deleted', req.authUser!.username, `Deleted account "${target}"`, req.ip);
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite({ action: 'deleteUser', username: target }, `user:${target}`);
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'updateSchoolHours') {
        const start = normalizeHHMM(body.school_hours_start, '');
        const end = normalizeHHMM(body.school_hours_end, '');
        if (!start || !end) {
          return res.status(400).json({
            status: 'error',
            message: 'Please provide valid 24-hour times (HH:MM) for school hours start and end.',
          });
        }
        if (end <= start) {
          return res.status(400).json({
            status: 'error',
            message: 'School hours end time must be later than start time.',
          });
        }
        const nextSettings: InfirmarySettings = {
          ...(serverState.db.settings || DEFAULT_INFIRMARY_SETTINGS),
          school_hours_start: start,
          school_hours_end: end,
          custom_visit_presets: normalizeVisitPresets(serverState.db.settings?.custom_visit_presets),
          updated_at: new Date().toISOString(),
        };
        serverState.db.settings = nextSettings;
        serverState.adminSettingsOverride = nextSettings;
        // Reclassify non-overridden visits using the updated school timing window
        serverState.db.visits = (serverState.db.visits || []).map((v) =>
          v.shift_overridden
            ? v
            : { ...v, shift_period: classifyVisitShift(v.visit_datetime, nextSettings) }
        );
        saveServerState(serverState, true);
        recordSecurityEvent(
          'config_changed',
          req.authUser!.username,
          `Updated School Hours window to ${start}–${end}`,
          req.ip
        );
        broadcastStateUpdate(deviceId);
        // Prefix HH:MM with leading apostrophe so Google Sheets stores literal Plain Text (never 1899 Date objects)
        enqueueSheetWrite(
          {
            action: 'updateSettings',
            settings: {
              ...nextSettings,
              school_hours_start: `'${start}`,
              school_hours_end: `'${end}`,
            },
          },
          'settings:hours'
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          settings: nextSettings,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'saveVisitPresets') {
        const nowIso = new Date().toISOString();
        const normalizedPresets = normalizeVisitPresets(body.presets);
        const currentSettings = serverState.db.settings || DEFAULT_INFIRMARY_SETTINGS;
        const nextSettings: InfirmarySettings = {
          ...currentSettings,
          school_hours_start: normalizeHHMM(
            currentSettings.school_hours_start,
            DEFAULT_INFIRMARY_SETTINGS.school_hours_start
          ),
          school_hours_end: normalizeHHMM(
            currentSettings.school_hours_end,
            DEFAULT_INFIRMARY_SETTINGS.school_hours_end
          ),
          custom_visit_presets: normalizedPresets,
          presets_updated_at: nowIso,
        };
        serverState.db.settings = nextSettings;
        if (serverState.adminSettingsOverride) {
          serverState.adminSettingsOverride = {
            ...serverState.adminSettingsOverride,
            custom_visit_presets: normalizedPresets,
            presets_updated_at: nowIso,
          };
        }
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          {
            action: 'updateSettings',
            settings: {
              visit_presets: JSON.stringify(normalizedPresets),
              presets_updated_at: nowIso,
            },
          },
          'settings:presets'
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          settings: nextSettings,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'saveCustomDropdownOptions') {
        const nowIso = new Date().toISOString();
        const currentSettings = serverState.db.settings || DEFAULT_INFIRMARY_SETTINGS;
        const mergedDropdownOptions = mergeCustomDropdownOptions(
          currentSettings.custom_dropdown_options,
          body.custom_dropdown_options
        );
        const nextSettings: InfirmarySettings = {
          ...currentSettings,
          school_hours_start: normalizeHHMM(
            currentSettings.school_hours_start,
            DEFAULT_INFIRMARY_SETTINGS.school_hours_start
          ),
          school_hours_end: normalizeHHMM(
            currentSettings.school_hours_end,
            DEFAULT_INFIRMARY_SETTINGS.school_hours_end
          ),
          custom_visit_presets: normalizeVisitPresets(currentSettings.custom_visit_presets),
          custom_dropdown_options: mergedDropdownOptions,
          dropdown_options_updated_at: nowIso,
        };
        serverState.db.settings = nextSettings;
        if (serverState.adminSettingsOverride) {
          serverState.adminSettingsOverride = {
            ...serverState.adminSettingsOverride,
            custom_dropdown_options: mergedDropdownOptions,
            dropdown_options_updated_at: nowIso,
          };
        }
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          {
            action: 'updateSettings',
            settings: {
              custom_dropdown_options: JSON.stringify(mergedDropdownOptions),
              dropdown_options_updated_at: nowIso,
            },
          },
          'settings:dropdown_options'
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          settings: nextSettings,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'upsertMedicine' && body.medicine) {
        const raw = body.medicine as Partial<MedicineInventoryRecord>;
        const name = String(raw.name || '').trim().slice(0, 120);
        if (!name) {
          return res.status(400).json({ status: 'error', message: 'Medicine name is required.' });
        }
        const nowIso = new Date().toISOString();
        const existingList = serverState.db.medicines || [];
        const medId =
          String(raw.medicine_id || '').trim() ||
          generatePermanentId('MED', existingList.map((m) => m.medicine_id));
        const existingMed = existingList.find((m) => m.medicine_id === medId);
        const unitStr = String(raw.unit || 'tablets').trim().slice(0, 30) || 'tablets';
        const formStrengthStr = String(raw.form_strength || '').trim().slice(0, 80);
        const categoryStr = String(raw.category || 'General').trim().slice(0, 60) || 'General';
        const currentStockVal = Math.max(0, Number(raw.current_stock) || 0);
        const isContainerUnit =
          classifyMedicineStockKind({
            name,
            form_strength: formStrengthStr,
            unit: unitStr,
            category: categoryStr,
          }) === 'container';

        let resolvedPackSize: number | undefined;
        let resolvedPackUnit: ContainerPackUnit | undefined;
        let resolvedOpenRemaining: number | undefined;

        if (isContainerUnit) {
          if (raw.pack_size !== undefined) {
            const ps = Number(raw.pack_size);
            if (Number.isFinite(ps) && ps > 0 && ps <= 50000) {
              resolvedPackSize = roundStockQty(ps);
            }
          } else if (existingMed?.pack_size && existingMed.pack_size > 0) {
            resolvedPackSize = existingMed.pack_size;
          }

          if (raw.pack_unit !== undefined) {
            const pu = String(raw.pack_unit).trim().toLowerCase();
            if (isValidPackUnit(pu)) {
              resolvedPackUnit = pu;
            }
          } else if (existingMed?.pack_unit && isValidPackUnit(existingMed.pack_unit)) {
            resolvedPackUnit = existingMed.pack_unit;
          }

          if (raw.open_remaining !== undefined) {
            const rem = Number(raw.open_remaining);
            if (Number.isFinite(rem) && rem >= 0 && rem <= 50000) {
              resolvedOpenRemaining = roundStockQty(rem);
            }
          } else if (existingMed?.open_remaining !== undefined && existingMed.open_remaining > 0) {
            resolvedOpenRemaining = existingMed.open_remaining;
          }

          if (currentStockVal <= 0) {
            resolvedOpenRemaining = 0;
          } else if (
            resolvedPackSize !== undefined &&
            resolvedOpenRemaining !== undefined &&
            resolvedOpenRemaining > resolvedPackSize
          ) {
            resolvedOpenRemaining = resolvedPackSize;
          }
        }

        const record: MedicineInventoryRecord = {
          medicine_id: medId,
          name,
          category: categoryStr,
          form_strength: formStrengthStr,
          unit: unitStr,
          batch_number: String(raw.batch_number || '').trim().slice(0, 50),
          expiry_date: raw.expiry_date ? normalizeDateOnlyString(String(raw.expiry_date), '') : '',
          current_stock: currentStockVal,
          min_stock_alert: Math.max(0, Number(raw.min_stock_alert) || 0),
          ...(resolvedPackSize !== undefined ? { pack_size: resolvedPackSize } : {}),
          ...(resolvedPackUnit !== undefined ? { pack_unit: resolvedPackUnit } : {}),
          ...(resolvedOpenRemaining !== undefined ? { open_remaining: resolvedOpenRemaining } : {}),
          notes: String(raw.notes || '').trim().slice(0, 240) || undefined,
          updated_at: nowIso,
        };
        serverState.db.medicines = existingMed
          ? existingList.map((m) => (m.medicine_id === medId ? record : m))
          : [record, ...existingList];

        let stockAuditTxn: StockTransactionRecord | null = null;
        if (!existingMed && record.current_stock > 0) {
          const txnId = generatePermanentId(
            'TXN',
            (serverState.db.stockTransactions || []).map((t) => t.txn_id)
          );
          stockAuditTxn = {
            txn_id: txnId,
            target_type: 'medicine',
            target_id: record.medicine_id,
            target_name: record.name,
            change_qty: record.current_stock,
            balance_after: record.current_stock,
            reason: 'adjustment',
            notes: 'Opening stock',
            recorded_by: req.authUser!.displayName,
            created_at: nowIso,
          };
          serverState.db.stockTransactions = [
            stockAuditTxn,
            ...(serverState.db.stockTransactions || []),
          ];
        } else if (existingMed) {
          const stockDiff = roundStockQty(record.current_stock - Number(existingMed.current_stock || 0));
          if (stockDiff !== 0) {
            const txnId = generatePermanentId(
              'TXN',
              (serverState.db.stockTransactions || []).map((t) => t.txn_id)
            );
            stockAuditTxn = {
              txn_id: txnId,
              target_type: 'medicine',
              target_id: record.medicine_id,
              target_name: record.name,
              change_qty: stockDiff,
              balance_after: record.current_stock,
              reason: 'adjustment',
              notes: 'Direct inventory edit',
              recorded_by: req.authUser!.displayName,
              created_at: nowIso,
            };
            serverState.db.stockTransactions = [
              stockAuditTxn,
              ...(serverState.db.stockTransactions || []),
            ];
          }
        }
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          { action: 'upsertMedicine', medicine: record },
          `medicine:${record.medicine_id}`
        );
        if (stockAuditTxn) {
          enqueueSheetWrite(
            { action: 'addStockTransaction', transaction: stockAuditTxn },
            `txn:${stockAuditTxn.txn_id}`
          );
        }
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          medicine: record,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'deleteMedicine' && body.medicine_id) {
        const medId = String(body.medicine_id).trim();
        serverState.db.medicines = (serverState.db.medicines || []).filter(
          (m) => m.medicine_id !== medId
        );
        recordDeletedEntityIds('medicines', [medId]);
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite({ action: 'deleteMedicine', medicine_id: medId }, `medicine:${medId}`);
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'upsertItem' && body.item) {
        const raw = body.item as Partial<ItemInventoryRecord>;
        const name = String(raw.name || '').trim().slice(0, 120);
        if (!name) {
          return res.status(400).json({ status: 'error', message: 'Item name is required.' });
        }
        const nowIso = new Date().toISOString();
        const existingList = serverState.db.items || [];
        const itemId =
          String(raw.item_id || '').trim() ||
          generatePermanentId('ITM', existingList.map((it) => it.item_id));
        const existingItem = existingList.find((it) => it.item_id === itemId);
        const record: ItemInventoryRecord = {
          item_id: itemId,
          name,
          category: String(raw.category || 'First Aid').trim().slice(0, 60) || 'First Aid',
          unit: String(raw.unit || 'pcs').trim().slice(0, 30) || 'pcs',
          current_stock: roundStockQty(Math.max(0, Number(raw.current_stock) || 0)),
          min_stock_alert: roundStockQty(Math.max(0, Number(raw.min_stock_alert) || 0)),
          notes: String(raw.notes || '').trim().slice(0, 240) || undefined,
          updated_at: nowIso,
        };
        serverState.db.items = existingItem
          ? existingList.map((it) => (it.item_id === itemId ? record : it))
          : [record, ...existingList];

        let itemStockTxn: StockTransactionRecord | null = null;
        if (!existingItem && record.current_stock > 0) {
          const txnId = generatePermanentId(
            'TXN',
            (serverState.db.stockTransactions || []).map((t) => t.txn_id)
          );
          itemStockTxn = {
            txn_id: txnId,
            target_type: 'item',
            target_id: record.item_id,
            target_name: record.name,
            change_qty: record.current_stock,
            balance_after: record.current_stock,
            reason: 'adjustment',
            notes: 'Opening stock',
            recorded_by: req.authUser!.displayName,
            created_at: nowIso,
          };
          serverState.db.stockTransactions = [
            itemStockTxn,
            ...(serverState.db.stockTransactions || []),
          ];
        } else if (existingItem) {
          const stockDiff = roundStockQty(record.current_stock - Number(existingItem.current_stock || 0));
          if (stockDiff !== 0) {
            const txnId = generatePermanentId(
              'TXN',
              (serverState.db.stockTransactions || []).map((t) => t.txn_id)
            );
            itemStockTxn = {
              txn_id: txnId,
              target_type: 'item',
              target_id: record.item_id,
              target_name: record.name,
              change_qty: stockDiff,
              balance_after: record.current_stock,
              reason: 'adjustment',
              notes: 'Direct inventory edit',
              recorded_by: req.authUser!.displayName,
              created_at: nowIso,
            };
            serverState.db.stockTransactions = [
              itemStockTxn,
              ...(serverState.db.stockTransactions || []),
            ];
          }
        }
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite({ action: 'upsertItem', item: record }, `item:${record.item_id}`);
        if (itemStockTxn) {
          enqueueSheetWrite(
            { action: 'addStockTransaction', transaction: itemStockTxn },
            `txn:${itemStockTxn.txn_id}`
          );
        }
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          item: record,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'deleteItem' && body.item_id) {
        const itemId = String(body.item_id).trim();
        serverState.db.items = (serverState.db.items || []).filter((it) => it.item_id !== itemId);
        recordDeletedEntityIds('items', [itemId]);
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite({ action: 'deleteItem', item_id: itemId }, `item:${itemId}`);
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'adjustStock') {
        const targetType = body.target_type === 'item' ? 'item' : 'medicine';
        const targetId = String(body.target_id || '').trim();
        const delta = Number(body.change_qty);
        if (!targetId || Number.isNaN(delta) || delta === 0) {
          return res.status(400).json({
            status: 'error',
            message: 'Select an inventory entry and enter a non-zero quantity adjustment.',
          });
        }
        const nowIso = new Date().toISOString();
        const rawReason = String(body.reason || 'adjustment');
        const reason =
          rawReason === 'bill_restock' || rawReason === 'visit' || rawReason === 'menstrual'
            ? rawReason
            : 'adjustment';
        const notes = String(body.notes || '').trim().slice(0, 240);
        const referenceId = String(body.reference_id || '').trim() || undefined;

        let targetName = '';
        let nextBalance = 0;
        let updatedMed: MedicineInventoryRecord | null = null;
        let updatedItem: ItemInventoryRecord | null = null;

        const resetOpenContainer = Boolean(body.reset_open_container);

        if (targetType === 'medicine') {
          const list = serverState.db.medicines || [];
          const found = list.find((m) => m.medicine_id === targetId);
          if (!found) {
            return res.status(404).json({ status: 'error', message: 'Medicine not found.' });
          }
          targetName = found.name;
          nextBalance = Math.max(0, Number((found.current_stock + delta).toFixed(3)));
          updatedMed = {
            ...found,
            current_stock: nextBalance,
            ...(resetOpenContainer || nextBalance <= 0 ? { open_remaining: 0 } : {}),
            updated_at: nowIso,
          };
          serverState.db.medicines = list.map((m) => (m.medicine_id === targetId ? updatedMed! : m));
        } else {
          const list = serverState.db.items || [];
          const found = list.find((it) => it.item_id === targetId);
          if (!found) {
            return res.status(404).json({ status: 'error', message: 'Item not found.' });
          }
          targetName = found.name;
          nextBalance = Math.max(0, Number((found.current_stock + delta).toFixed(3)));
          updatedItem = { ...found, current_stock: nextBalance, updated_at: nowIso };
          serverState.db.items = list.map((it) => (it.item_id === targetId ? updatedItem! : it));
        }

        const txn: StockTransactionRecord = {
          txn_id: generatePermanentId(
            'TXN',
            (serverState.db.stockTransactions || []).map((t) => t.txn_id)
          ),
          target_type: targetType,
          target_id: targetId,
          target_name: targetName,
          change_qty: delta,
          balance_after: nextBalance,
          reason,
          reference_id: referenceId,
          notes: notes || undefined,
          recorded_by: req.authUser!.displayName,
          created_at: nowIso,
        };
        serverState.db.stockTransactions = [txn, ...(serverState.db.stockTransactions || [])];
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);

        if (updatedMed) {
          enqueueSheetWrite(
            { action: 'upsertMedicine', medicine: updatedMed },
            `medicine:${updatedMed.medicine_id}`
          );
        } else if (updatedItem) {
          enqueueSheetWrite({ action: 'upsertItem', item: updatedItem }, `item:${updatedItem.item_id}`);
        }
        enqueueSheetWrite({ action: 'addStockTransaction', transaction: txn }, `txn:${txn.txn_id}`);

        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          transaction: txn,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'createBill' && body.bill) {
        const raw = body.bill as Partial<BillRecord> & {
          image_base64?: string;
          image_mime?: string;
          image_filename?: string;
        };
        const vendorName = String(raw.vendor_name || '').trim().slice(0, 120);
        if (!vendorName) {
          return res.status(400).json({ status: 'error', message: 'Vendor or pharmacy name is required.' });
        }
        const rawAmount = raw.total_amount;
        const totalAmount =
          rawAmount === undefined || rawAmount === null || String(rawAmount).trim() === ''
            ? 0
            : Number(rawAmount);
        if (Number.isNaN(totalAmount) || totalAmount < 0) {
          return res.status(400).json({ status: 'error', message: 'Enter a valid bill amount (or leave blank).' });
        }
        const nowIso = new Date().toISOString();
        const existingBills = serverState.db.bills || [];
        const billId =
          String(raw.bill_id || '').trim() ||
          generatePermanentId('BIL', existingBills.map((b) => b.bill_id));

        const rawCat = String(raw.category || 'Medicines').trim();
        const category =
          rawCat === 'Items' || rawCat === 'Equipment' || rawCat === 'Camp' || rawCat === 'Other'
            ? rawCat
            : 'Medicines';
        const rawPay = String(raw.payment_status || 'Recorded').trim();
        const paymentStatus =
          rawPay === 'Paid' || rawPay === 'Pending' || rawPay === 'Reimbursed'
            ? rawPay
            : 'Recorded';

        // Validate optional uploaded photo payload (JPEG/PNG/WebP data URL)
        const imageDataUrl =
          typeof raw.image_data_url === 'string' &&
          /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(raw.image_data_url) &&
          raw.image_data_url.length <= 2_500_000
            ? raw.image_data_url
            : undefined;

        let driveFileId = String(raw.drive_file_id || '').trim().slice(0, 128) || undefined;
        const rawImageUrl = String(raw.image_url || '').trim();
        let imageUrl =
          rawImageUrl && /^https:\/\/[^\s]+$/i.test(rawImageUrl)
            ? rawImageUrl.slice(0, 400)
            : undefined;

        // Upload compressed bill photo to Google Drive via Apps Script (if provided)
        if (imageDataUrl && !driveFileId && !imageUrl) {
          const safeVendorSlug = vendorName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 28) || 'Bill';
          const uploaded = await uploadImageDataUrlToDrive({
            action: 'uploadBillImage',
            idField: 'bill_id',
            recordId: billId,
            filenameBase: `${billId}_${safeVendorSlug}`,
            imageDataUrl,
          });
          if (uploaded) {
            driveFileId = uploaded.drive_file_id || driveFileId;
            imageUrl = uploaded.image_url || imageUrl;
          }
        }

        const billRecord: BillRecord = {
          bill_id: billId,
          bill_number: String(raw.bill_number || '').trim().slice(0, 60),
          vendor_name: vendorName,
          bill_date: normalizeDateOnlyString(String(raw.bill_date || ''), nowIso.slice(0, 10)),
          category,
          total_amount: Number(totalAmount.toFixed(2)),
          payment_status: paymentStatus,
          notes: String(raw.notes || '').trim().slice(0, 300) || undefined,
          drive_file_id: driveFileId,
          image_url: imageUrl,
          image_data_url: imageDataUrl,
          recorded_by: req.authUser!.displayName,
          created_at: nowIso,
        };

        serverState.db.bills = [billRecord, ...existingBills.filter((b) => b.bill_id !== billId)];

        // Optional linked stock restock lines (add purchased quantities directly to Medicines/Items)
        const restockLines = Array.isArray(body.restockLines)
          ? (body.restockLines as Array<{ target_type?: string; target_id?: string; qty?: number }>)
          : [];
        const createdTxns: StockTransactionRecord[] = [];
        const touchedMeds: MedicineInventoryRecord[] = [];
        const touchedItems: ItemInventoryRecord[] = [];

        for (const line of restockLines) {
          const qty = Number(line?.qty);
          const tId = String(line?.target_id || '').trim();
          if (!tId || Number.isNaN(qty) || qty <= 0) continue;
          if (line.target_type === 'item') {
            const list = serverState.db.items || [];
            const found = list.find((it) => it.item_id === tId);
            if (!found) continue;
            const nextStock = Number((found.current_stock + qty).toFixed(2));
            const updated: ItemInventoryRecord = { ...found, current_stock: nextStock, updated_at: nowIso };
            serverState.db.items = list.map((it) => (it.item_id === tId ? updated : it));
            touchedItems.push(updated);
            const txnId = generatePermanentId('TXN', [
              ...(serverState.db.stockTransactions || []).map((t) => t.txn_id),
              ...createdTxns.map((t) => t.txn_id),
            ]);
            createdTxns.push({
              txn_id: txnId,
              target_type: 'item',
              target_id: found.item_id,
              target_name: found.name,
              change_qty: qty,
              balance_after: nextStock,
              reason: 'bill_restock',
              reference_id: billId,
              notes: `Restocked via ${vendorName}${billRecord.bill_number ? ` (#${billRecord.bill_number})` : ''}`,
              recorded_by: req.authUser!.displayName,
              created_at: nowIso,
            });
          } else {
            const list = serverState.db.medicines || [];
            const found = list.find((m) => m.medicine_id === tId);
            if (!found) continue;
            const nextStock = Number((found.current_stock + qty).toFixed(2));
            const updated: MedicineInventoryRecord = { ...found, current_stock: nextStock, updated_at: nowIso };
            serverState.db.medicines = list.map((m) => (m.medicine_id === tId ? updated : m));
            touchedMeds.push(updated);
            const txnId = generatePermanentId('TXN', [
              ...(serverState.db.stockTransactions || []).map((t) => t.txn_id),
              ...createdTxns.map((t) => t.txn_id),
            ]);
            createdTxns.push({
              txn_id: txnId,
              target_type: 'medicine',
              target_id: found.medicine_id,
              target_name: found.name,
              change_qty: qty,
              balance_after: nextStock,
              reason: 'bill_restock',
              reference_id: billId,
              notes: `Restocked via ${vendorName}${billRecord.bill_number ? ` (#${billRecord.bill_number})` : ''}`,
              recorded_by: req.authUser!.displayName,
              created_at: nowIso,
            });
          }
        }

        if (createdTxns.length > 0) {
          serverState.db.stockTransactions = [
            ...createdTxns,
            ...(serverState.db.stockTransactions || []),
          ];
        }

        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);

        // Send bill metadata (without large base64 data URL) to Google Sheets
        const { image_data_url: _omitDataUrl, ...billForSheet } = billRecord;
        enqueueSheetWrite({ action: 'upsertBill', bill: billForSheet }, `bill:${billRecord.bill_id}`);
        for (const m of touchedMeds) {
          enqueueSheetWrite({ action: 'upsertMedicine', medicine: m }, `medicine:${m.medicine_id}`);
        }
        for (const it of touchedItems) {
          enqueueSheetWrite({ action: 'upsertItem', item: it }, `item:${it.item_id}`);
        }
        for (const txn of createdTxns) {
          enqueueSheetWrite({ action: 'addStockTransaction', transaction: txn }, `txn:${txn.txn_id}`);
        }

        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          driveUploaded: Boolean(driveFileId || imageUrl),
          bill: billRecord,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'updateBill' && body.bill && body.bill.bill_id) {
        const raw = body.bill as Partial<BillRecord>;
        const billId = String(raw.bill_id).trim();
        const existing = (serverState.db.bills || []).find((b) => b.bill_id === billId);
        if (!existing) {
          return res.status(404).json({ status: 'error', message: 'Bill record not found.' });
        }
        const rawCat = String(raw.category || existing.category).trim();
        const category =
          rawCat === 'Items' || rawCat === 'Equipment' || rawCat === 'Camp' || rawCat === 'Other'
            ? rawCat
            : 'Medicines';
        const rawPay = String(raw.payment_status || existing.payment_status || 'Recorded').trim();
        const paymentStatus =
          rawPay === 'Paid' || rawPay === 'Pending' || rawPay === 'Reimbursed'
            ? rawPay
            : 'Recorded';
        const vendorName = raw.vendor_name
          ? String(raw.vendor_name).trim().slice(0, 120)
          : existing.vendor_name;

        let driveFileId = existing.drive_file_id;
        let imageUrl = existing.image_url;
        let imageDataUrl = existing.image_data_url;

        // Allow attaching or replacing the bill receipt photo while editing
        const incomingImageDataUrl =
          typeof raw.image_data_url === 'string' &&
          /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(raw.image_data_url) &&
          raw.image_data_url.length <= 2_500_000
            ? raw.image_data_url
            : undefined;

        if (incomingImageDataUrl && incomingImageDataUrl !== existing.image_data_url) {
          imageDataUrl = incomingImageDataUrl;
          const safeVendorSlug = vendorName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 28) || 'Bill';
          const uploaded = await uploadImageDataUrlToDrive({
            action: 'uploadBillImage',
            idField: 'bill_id',
            recordId: billId,
            filenameBase: `${billId}_${safeVendorSlug}`,
            imageDataUrl: incomingImageDataUrl,
          });
          if (uploaded) {
            driveFileId = uploaded.drive_file_id || driveFileId;
            imageUrl = uploaded.image_url || imageUrl;
          }
        }

        const parsedAmount =
          raw.total_amount === undefined || raw.total_amount === null || String(raw.total_amount).trim() === ''
            ? existing.total_amount || 0
            : Math.max(0, Number(raw.total_amount) || 0);

        const updated: BillRecord = {
          ...existing,
          bill_number: raw.bill_number !== undefined ? String(raw.bill_number).trim().slice(0, 60) : existing.bill_number,
          vendor_name: vendorName,
          bill_date: raw.bill_date ? normalizeDateOnlyString(String(raw.bill_date), existing.bill_date) : existing.bill_date,
          category,
          total_amount: Number(parsedAmount.toFixed(2)),
          payment_status: paymentStatus,
          drive_file_id: driveFileId,
          image_url: imageUrl,
          image_data_url: imageDataUrl,
          notes: raw.notes !== undefined ? String(raw.notes).trim().slice(0, 300) || undefined : existing.notes,
        };
        serverState.db.bills = (serverState.db.bills || []).map((b) =>
          b.bill_id === billId ? updated : b
        );
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        const { image_data_url: _omitDataUrl, ...billForSheet } = updated;
        enqueueSheetWrite({ action: 'upsertBill', bill: billForSheet }, `bill:${updated.bill_id}`);
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          bill: updated,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'deleteBill' && body.bill_id) {
        const billId = String(body.bill_id).trim();
        serverState.db.bills = (serverState.db.bills || []).filter((b) => b.bill_id !== billId);
        recordDeletedEntityIds('bills', [billId]);
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite({ action: 'deleteBill', bill_id: billId }, `bill:${billId}`);
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      // ---- PHASE 2: WEEKLY DOCTOR VISITS, EXTERNAL OPD & MEDICAL CAMPS (NURSE + ADMIN ONLY) ----
      if (action === 'upsertDoctorVisit' && body.doctorVisit) {
        const raw = body.doctorVisit as Partial<DoctorVisitSession>;
        const doctorName = String(raw.doctor_name || '').trim().slice(0, 120);
        if (!doctorName) {
          return res.status(400).json({ status: 'error', message: 'Doctor name is required.' });
        }
        const nowIso = new Date().toISOString();
        const existingList = serverState.db.doctorVisits || [];
        const incomingId = String(raw.doctor_visit_id || '').trim();
        const existing = incomingId
          ? existingList.find((d) => d.doctor_visit_id === incomingId)
          : undefined;
        const visitId =
          existing?.doctor_visit_id ||
          generatePermanentId(
            'DOC',
            existingList.map((d) => d.doctor_visit_id)
          );
        const sessionRecord: DoctorVisitSession = {
          doctor_visit_id: visitId,
          visit_date: normalizeDateOnlyString(
            String(raw.visit_date || existing?.visit_date || ''),
            nowIso.slice(0, 10)
          ),
          session_time: String(raw.session_time || '').trim().slice(0, 60) || undefined,
          doctor_name: doctorName,
          specialization: String(raw.specialization || '').trim().slice(0, 80) || undefined,
          campus_notes: String(raw.campus_notes || '').trim().slice(0, 500) || undefined,
          recorded_by: existing?.recorded_by || req.authUser!.displayName,
          created_at: existing?.created_at || nowIso,
        };
        serverState.db.doctorVisits = existing
          ? existingList.map((d) => (d.doctor_visit_id === visitId ? sessionRecord : d))
          : [sessionRecord, ...existingList];
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          {
            action: 'upsertDoctorVisit',
            doctorVisit: sessionRecord,
          },
          `doctorVisit:${sessionRecord.doctor_visit_id}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          doctorVisit: sessionRecord,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'deleteDoctorVisit' && body.doctor_visit_id) {
        const visitId = String(body.doctor_visit_id).trim();
        const removedCaseIds = (serverState.db.doctorVisitCases || [])
          .filter((c) => c.doctor_visit_id === visitId)
          .map((c) => c.case_id);
        serverState.db.doctorVisits = (serverState.db.doctorVisits || []).filter(
          (d) => d.doctor_visit_id !== visitId
        );
        serverState.db.doctorVisitCases = (serverState.db.doctorVisitCases || []).filter(
          (c) => c.doctor_visit_id !== visitId
        );
        recordDeletedEntityIds('doctorVisits', [visitId]);
        recordDeletedEntityIds('doctorVisitCases', removedCaseIds);
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          {
            action: 'deleteDoctorVisit',
            doctor_visit_id: visitId,
          },
          `doctorVisit:${visitId}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'upsertDoctorVisitCase' && body.doctorVisitCase) {
        const raw = body.doctorVisitCase as Partial<DoctorVisitCase>;
        const doctorVisitId = String(raw.doctor_visit_id || '').trim();
        const studentId = String(raw.student_id || '').trim();
        const complaint = String(raw.complaint || '').trim().slice(0, 240);
        if (!doctorVisitId || !studentId || !complaint) {
          return res.status(400).json({
            status: 'error',
            message: 'Doctor session, student, and complaint are required.',
          });
        }
        const parentSession = (serverState.db.doctorVisits || []).find(
          (d) => d.doctor_visit_id === doctorVisitId
        );
        if (!parentSession) {
          return res.status(404).json({ status: 'error', message: 'Doctor visit session not found.' });
        }
        const student = serverState.db.students.find((s) => s.student_id === studentId);
        if (!student) {
          return res.status(404).json({ status: 'error', message: 'Selected student not found.' });
        }
        const nowIso = new Date().toISOString();
        const existingList = serverState.db.doctorVisitCases || [];
        const incomingId = String(raw.case_id || '').trim();
        const existing = incomingId ? existingList.find((c) => c.case_id === incomingId) : undefined;
        const caseId =
          existing?.case_id ||
          generatePermanentId(
            'DC',
            existingList.map((c) => c.case_id)
          );
        const caseRecord: DoctorVisitCase = {
          case_id: caseId,
          doctor_visit_id: doctorVisitId,
          student_id: student.student_id,
          student_name: student.full_name,
          section: student.section,
          roll_number: student.roll_number,
          complaint,
          findings: String(raw.findings || '').trim().slice(0, 400) || undefined,
          prescription_or_advice:
            String(raw.prescription_or_advice || '').trim().slice(0, 400) || undefined,
          follow_up_needed: Boolean(raw.follow_up_needed),
          notes: String(raw.notes || '').trim().slice(0, 300) || undefined,
          recorded_by: existing?.recorded_by || req.authUser!.displayName,
          created_at: existing?.created_at || nowIso,
        };
        serverState.db.doctorVisitCases = existing
          ? existingList.map((c) => (c.case_id === caseId ? caseRecord : c))
          : [caseRecord, ...existingList];
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          {
            action: 'upsertDoctorVisitCase',
            doctorVisitCase: caseRecord,
          },
          `doctorVisitCase:${caseRecord.case_id}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          doctorVisitCase: caseRecord,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'deleteDoctorVisitCase' && body.case_id) {
        const caseId = String(body.case_id).trim();
        serverState.db.doctorVisitCases = (serverState.db.doctorVisitCases || []).filter(
          (c) => c.case_id !== caseId
        );
        recordDeletedEntityIds('doctorVisitCases', [caseId]);
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          {
            action: 'deleteDoctorVisitCase',
            case_id: caseId,
          },
          `doctorVisitCase:${caseId}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      const MAX_OPD_IMAGES = 15;
      const isValidOpdDataUrl = (val: unknown): val is string =>
        isValidClinicalAttachmentDataUrl(val, 11_000_000);
      const sanitizeOpdMimeType = (val: unknown): string | undefined => {
        if (typeof val !== 'string') return undefined;
        const lower = val.trim().toLowerCase();
        return ALLOWED_CLINICAL_UPLOAD_MIMES.has(lower) ? lower : undefined;
      };
      const sanitizeOpdFileName = (val: unknown): string | undefined => {
        if (typeof val !== 'string') return undefined;
        const clean = val.trim().replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 110);
        return clean || undefined;
      };
      const sanitizeOpdHttpsUrl = (val: unknown): string | undefined =>
        typeof val === 'string' && /^https:\/\/[^\s]+$/i.test(val.trim())
          ? val.trim().slice(0, 400)
          : undefined;
      const serializeOpdForSheet = (record: OpdRecord) => {
        const imgs = getOpdImages(record);
        const driveIds = imgs.map((i) => i.drive_file_id).filter(Boolean).join('\n');
        const imageUrls = imgs.map((i) => i.image_url).filter(Boolean).join('\n');
        const { image_data_url: _omitImg, images: _omitImages, ...rest } = record;
        return {
          ...rest,
          drive_file_id: driveIds,
          image_url: imageUrls,
        };
      };
      const processIncomingOpdImages = async (
        opdId: string,
        studentName: string,
        raw: Partial<OpdRecord>,
        existing?: OpdRecord
      ): Promise<OpdImageAttachment[]> => {
        const existingImages = getOpdImages(existing);
        let candidateList: OpdImageAttachment[];

        if (Array.isArray(raw.images)) {
          candidateList = raw.images
            .slice(0, MAX_OPD_IMAGES)
            .map((item): OpdImageAttachment | null => {
              if (!item || typeof item !== 'object') return null;
              const rec = item as Partial<OpdImageAttachment>;
              const drive_file_id = String(rec.drive_file_id || '').trim().slice(0, 128) || undefined;
              const image_url = sanitizeOpdHttpsUrl(rec.image_url);
              const image_data_url = isValidOpdDataUrl(rec.image_data_url) ? rec.image_data_url : undefined;
              const label = String(rec.label || '').trim().slice(0, 80) || undefined;
              const mime_type =
                sanitizeOpdMimeType(rec.mime_type) ||
                getAttachmentMimeType({ image_data_url, file_name: rec.file_name, label });
              const file_name = sanitizeOpdFileName(rec.file_name);
              if (!drive_file_id && !image_url && !image_data_url) return null;
              return { drive_file_id, image_url, image_data_url, label, mime_type, file_name };
            })
            .filter((x): x is OpdImageAttachment => x !== null);
        } else if (
          raw.image_data_url !== undefined ||
          raw.image_url !== undefined ||
          raw.drive_file_id !== undefined
        ) {
          const drive_file_id = String(raw.drive_file_id || '').trim().slice(0, 128) || undefined;
          const image_url = sanitizeOpdHttpsUrl(raw.image_url);
          const image_data_url = isValidOpdDataUrl(raw.image_data_url) ? raw.image_data_url : undefined;
          const mime_type = getAttachmentMimeType({ image_data_url });
          candidateList =
            drive_file_id || image_url || image_data_url
              ? [{ drive_file_id, image_url, image_data_url, mime_type }]
              : [];
        } else {
          candidateList = existingImages;
        }

        const safeStuSlug = studentName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 24) || 'Student';
        const resolved: OpdImageAttachment[] = new Array(candidateList.length);

        const processOne = async (i: number): Promise<void> => {
          const item = candidateList[i];
          const matchedExisting = existingImages.find(
            (ex) =>
              (item.drive_file_id && ex.drive_file_id === item.drive_file_id) ||
              (item.image_url && ex.image_url === item.image_url) ||
              (item.image_data_url && ex.image_data_url === item.image_data_url)
          );

          let drive_file_id = item.drive_file_id || matchedExisting?.drive_file_id;
          let image_url = item.image_url || matchedExisting?.image_url;
          const image_data_url = item.image_data_url || matchedExisting?.image_data_url;
          const mime_type =
            item.mime_type ||
            matchedExisting?.mime_type ||
            getAttachmentMimeType({ image_data_url, file_name: item.file_name, label: item.label });
          const file_name = item.file_name || matchedExisting?.file_name;

          if (image_data_url && !drive_file_id && !image_url) {
            const suffix = candidateList.length > 1 ? `_${i + 1}` : '';
            const uploaded = await uploadImageDataUrlToDrive({
              action: 'uploadOpdImage',
              idField: 'opd_id',
              recordId: opdId,
              filenameBase: `${opdId}_${safeStuSlug}${suffix}`,
              imageDataUrl: image_data_url,
              originalFileName: file_name || item.label,
            });
            if (uploaded) {
              drive_file_id = uploaded.drive_file_id || drive_file_id;
              image_url = uploaded.image_url || image_url;
            }
          }

          resolved[i] = {
            drive_file_id,
            image_url,
            image_data_url,
            label: item.label,
            mime_type,
            file_name,
          };
        };

        // Upload new photos in parallel batches of 2 so multi-page OPD slips archive reliably without rate-limit errors
        const CONCURRENCY = 2;
        for (let start = 0; start < candidateList.length; start += CONCURRENCY) {
          const batchIndices: number[] = [];
          for (let j = start; j < Math.min(start + CONCURRENCY, candidateList.length); j++) {
            batchIndices.push(j);
          }
          await Promise.all(batchIndices.map((idx) => processOne(idx)));
        }

        return resolved;
      };

      if (action === 'createOpd' && body.opd) {
        const raw = body.opd as Partial<OpdRecord>;
        const studentId = String(raw.student_id || '').trim();
        const hospital = String(raw.hospital_or_clinic || '').trim().slice(0, 140);
        const reason = String(raw.reason || '').trim().slice(0, 260);
        if (!studentId || !hospital || !reason) {
          return res.status(400).json({
            status: 'error',
            message: 'Student, hospital/clinic, and reason for referral are required.',
          });
        }
        const student = serverState.db.students.find((s) => s.student_id === studentId);
        if (!student) {
          return res.status(404).json({ status: 'error', message: 'Selected student not found.' });
        }
        const nowIso = new Date().toISOString();
        const existingList = serverState.db.opdRecords || [];
        const opdId = generatePermanentId(
          'OPD',
          existingList.map((o) => o.opd_id)
        );
        const rawStatus = String(raw.status || 'Referred').trim();
        const status: OpdStatus =
          rawStatus === 'Returned' || rawStatus === 'Follow-up' ? rawStatus : 'Referred';

        const resolvedImages = await processIncomingOpdImages(opdId, student.full_name, raw);
        const primaryImg = resolvedImages[0];

        const rawFollowUp = String(raw.follow_up_date || '').trim();
        const opdRecord: OpdRecord = {
          opd_id: opdId,
          student_id: student.student_id,
          student_name: student.full_name,
          section: student.section,
          roll_number: student.roll_number,
          referral_datetime: normalizeDatetimeString(
            String(raw.referral_datetime || ''),
            nowIso.slice(0, 16)
          ),
          hospital_or_clinic: hospital,
          doctor_name: String(raw.doctor_name || '').trim().slice(0, 100) || undefined,
          reason,
          escort_or_parent: String(raw.escort_or_parent || '').trim().slice(0, 120) || undefined,
          diagnosis_and_advice:
            String(raw.diagnosis_and_advice || '').trim().slice(0, 500) || undefined,
          follow_up_date: rawFollowUp ? normalizeDateOnlyString(rawFollowUp, '') : undefined,
          status,
          drive_file_id: primaryImg?.drive_file_id,
          image_url: primaryImg?.image_url,
          image_data_url: primaryImg?.image_data_url,
          images: resolvedImages.length > 0 ? resolvedImages : undefined,
          notes: String(raw.notes || '').trim().slice(0, 400) || undefined,
          recorded_by: req.authUser!.displayName,
          created_at: nowIso,
        };

        serverState.db.opdRecords = [opdRecord, ...existingList];
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);

        const opdForSheet = serializeOpdForSheet(opdRecord);
        enqueueSheetWrite(
          {
            action: 'upsertOpd',
            opd: opdForSheet,
          },
          `opd:${opdRecord.opd_id}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          driveUploaded: resolvedImages.some((img) => Boolean(img.drive_file_id || img.image_url)),
          opd: opdRecord,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'updateOpd' && body.opd && body.opd.opd_id) {
        const raw = body.opd as Partial<OpdRecord>;
        const opdId = String(raw.opd_id).trim();
        const existingList = serverState.db.opdRecords || [];
        const existing = existingList.find((o) => o.opd_id === opdId);
        if (!existing) {
          return res.status(404).json({ status: 'error', message: 'OPD record not found.' });
        }
        const studentId = raw.student_id ? String(raw.student_id).trim() : existing.student_id;
        const student = serverState.db.students.find((s) => s.student_id === studentId);
        const hospital = raw.hospital_or_clinic
          ? String(raw.hospital_or_clinic).trim().slice(0, 140)
          : existing.hospital_or_clinic;
        const reason = raw.reason ? String(raw.reason).trim().slice(0, 260) : existing.reason;
        const rawStatus = String(raw.status || existing.status).trim();
        const status: OpdStatus =
          rawStatus === 'Returned' || rawStatus === 'Follow-up' ? rawStatus : 'Referred';

        const resolvedImages = await processIncomingOpdImages(
          opdId,
          student?.full_name || existing.student_name || 'Student',
          raw,
          existing
        );
        const primaryImg = resolvedImages[0];

        const rawFollowUp =
          raw.follow_up_date !== undefined ? String(raw.follow_up_date || '').trim() : undefined;

        const updated: OpdRecord = {
          ...existing,
          student_id: student?.student_id || existing.student_id,
          student_name: student?.full_name || existing.student_name,
          section: student?.section || existing.section,
          roll_number: student?.roll_number || existing.roll_number,
          referral_datetime: raw.referral_datetime
            ? normalizeDatetimeString(String(raw.referral_datetime), existing.referral_datetime)
            : existing.referral_datetime,
          hospital_or_clinic: hospital,
          doctor_name:
            raw.doctor_name !== undefined
              ? String(raw.doctor_name).trim().slice(0, 100) || undefined
              : existing.doctor_name,
          reason,
          escort_or_parent:
            raw.escort_or_parent !== undefined
              ? String(raw.escort_or_parent).trim().slice(0, 120) || undefined
              : existing.escort_or_parent,
          diagnosis_and_advice:
            raw.diagnosis_and_advice !== undefined
              ? String(raw.diagnosis_and_advice).trim().slice(0, 500) || undefined
              : existing.diagnosis_and_advice,
          follow_up_date:
            rawFollowUp !== undefined
              ? rawFollowUp
                ? normalizeDateOnlyString(rawFollowUp, '')
                : undefined
              : existing.follow_up_date,
          status,
          drive_file_id: primaryImg?.drive_file_id,
          image_url: primaryImg?.image_url,
          image_data_url: primaryImg?.image_data_url,
          images: resolvedImages.length > 0 ? resolvedImages : undefined,
          notes:
            raw.notes !== undefined
              ? String(raw.notes).trim().slice(0, 400) || undefined
              : existing.notes,
        };

        serverState.db.opdRecords = existingList.map((o) => (o.opd_id === opdId ? updated : o));
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);

        const opdForSheet = serializeOpdForSheet(updated);
        enqueueSheetWrite({ action: 'upsertOpd', opd: opdForSheet }, `opd:${updated.opd_id}`);
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          driveUploaded: resolvedImages.some((img) => Boolean(img.drive_file_id || img.image_url)),
          opd: updated,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'deleteOpd' && body.opd_id) {
        const opdId = String(body.opd_id).trim();
        serverState.db.opdRecords = (serverState.db.opdRecords || []).filter(
          (o) => o.opd_id !== opdId
        );
        recordDeletedEntityIds('opdRecords', [opdId]);
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite({ action: 'deleteOpd', opd_id: opdId }, `opd:${opdId}`);
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'upsertMedicalCamp' && body.medicalCamp) {
        const raw = body.medicalCamp as Partial<MedicalCampRecord>;
        const campTitle = String(raw.camp_title || '').trim().slice(0, 140);
        if (!campTitle) {
          return res.status(400).json({ status: 'error', message: 'Camp title is required.' });
        }
        const nowIso = new Date().toISOString();
        const existingList = serverState.db.medicalCamps || [];
        const incomingId = String(raw.camp_id || '').trim();
        const existing = incomingId ? existingList.find((c) => c.camp_id === incomingId) : undefined;
        const campId =
          existing?.camp_id ||
          generatePermanentId(
            'CMP',
            existingList.map((c) => c.camp_id)
          );
        const campRecord: MedicalCampRecord = {
          camp_id: campId,
          camp_title: campTitle,
          camp_type: String(raw.camp_type || 'General Health').trim().slice(0, 60) || 'General Health',
          organizer: String(raw.organizer || '').trim().slice(0, 140) || undefined,
          camp_date: normalizeDateOnlyString(
            String(raw.camp_date || existing?.camp_date || ''),
            nowIso.slice(0, 10)
          ),
          target_classes: String(raw.target_classes || '').trim().slice(0, 140) || undefined,
          doctor_team: String(raw.doctor_team || '').trim().slice(0, 180) || undefined,
          summary: String(raw.summary || '').trim().slice(0, 500) || undefined,
          recorded_by: existing?.recorded_by || req.authUser!.displayName,
          created_at: existing?.created_at || nowIso,
        };
        serverState.db.medicalCamps = existing
          ? existingList.map((c) => (c.camp_id === campId ? campRecord : c))
          : [campRecord, ...existingList];
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          {
            action: 'upsertMedicalCamp',
            medicalCamp: campRecord,
          },
          `medicalCamp:${campRecord.camp_id}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          medicalCamp: campRecord,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'deleteMedicalCamp' && body.camp_id) {
        const campId = String(body.camp_id).trim();
        const removedScreeningIds = (serverState.db.campScreenings || [])
          .filter((s) => s.camp_id === campId)
          .map((s) => s.screening_id);
        serverState.db.medicalCamps = (serverState.db.medicalCamps || []).filter(
          (c) => c.camp_id !== campId
        );
        serverState.db.campScreenings = (serverState.db.campScreenings || []).filter(
          (s) => s.camp_id !== campId
        );
        recordDeletedEntityIds('medicalCamps', [campId]);
        recordDeletedEntityIds('campScreenings', removedScreeningIds);
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          {
            action: 'deleteMedicalCamp',
            camp_id: campId,
          },
          `medicalCamp:${campId}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'upsertCampScreening' && body.campScreening) {
        const raw = body.campScreening as Partial<CampScreeningRecord>;
        const campId = String(raw.camp_id || '').trim();
        const studentId = String(raw.student_id || '').trim();
        const findings = String(raw.findings || '').trim().slice(0, 400);
        if (!campId || !studentId || !findings) {
          return res.status(400).json({
            status: 'error',
            message: 'Medical camp, student, and screening findings are required.',
          });
        }
        const parentCamp = (serverState.db.medicalCamps || []).find((c) => c.camp_id === campId);
        if (!parentCamp) {
          return res.status(404).json({ status: 'error', message: 'Medical camp not found.' });
        }
        const student = serverState.db.students.find((s) => s.student_id === studentId);
        if (!student) {
          return res.status(404).json({ status: 'error', message: 'Selected student not found.' });
        }
        const nowIso = new Date().toISOString();
        const existingList = serverState.db.campScreenings || [];
        const incomingId = String(raw.screening_id || '').trim();
        const existing = incomingId
          ? existingList.find((s) => s.screening_id === incomingId)
          : undefined;
        const screeningId =
          existing?.screening_id ||
          generatePermanentId(
            'SCR',
            existingList.map((s) => s.screening_id)
          );
        const screeningRecord: CampScreeningRecord = {
          screening_id: screeningId,
          camp_id: campId,
          student_id: student.student_id,
          student_name: student.full_name,
          section: student.section,
          roll_number: student.roll_number,
          findings,
          referral_needed: Boolean(raw.referral_needed),
          notes: String(raw.notes || '').trim().slice(0, 300) || undefined,
          recorded_by: existing?.recorded_by || req.authUser!.displayName,
          created_at: existing?.created_at || nowIso,
        };
        serverState.db.campScreenings = existing
          ? existingList.map((s) => (s.screening_id === screeningId ? screeningRecord : s))
          : [screeningRecord, ...existingList];
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          {
            action: 'upsertCampScreening',
            campScreening: screeningRecord,
          },
          `campScreening:${screeningRecord.screening_id}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          campScreening: screeningRecord,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'deleteCampScreening' && body.screening_id) {
        const screeningId = String(body.screening_id).trim();
        serverState.db.campScreenings = (serverState.db.campScreenings || []).filter(
          (s) => s.screening_id !== screeningId
        );
        recordDeletedEntityIds('campScreenings', [screeningId]);
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          {
            action: 'deleteCampScreening',
            screening_id: screeningId,
          },
          `campScreening:${screeningId}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      // ---- PHASE 3: ANNUAL HEALTH CHECKUPS & PRIVATE MENSTRUAL LOG ----
      if (action === 'upsertAnnualCheckup' && body.annualCheckup) {
        const raw = body.annualCheckup as Partial<AnnualCheckupRecord>;
        const studentId = String(raw.student_id || '').trim();
        if (!studentId) {
          return res.status(400).json({ status: 'error', message: 'Please select a student.' });
        }
        const student = serverState.db.students.find((s) => s.student_id === studentId);
        if (!student) {
          return res.status(404).json({ status: 'error', message: 'Selected student not found.' });
        }

        const nowIso = new Date().toISOString();
        const checkupDate = normalizeDateOnlyString(
          String(raw.checkup_date || ''),
          nowIso.slice(0, 10)
        );
        const academicYear =
          String(raw.academic_year || '').trim().slice(0, 20) || getCurrentAcademicYear(checkupDate);

        const parsePositiveBounded = (
          val: unknown,
          min: number,
          max: number
        ): number | undefined => {
          if (val === '' || val === null || val === undefined) return undefined;
          const n = Number(val);
          if (!Number.isFinite(n) || n < min || n > max) return undefined;
          return Number(n.toFixed(1));
        };

        const heightCm = parsePositiveBounded(raw.height_cm, 40, 250);
        const weightKg = parsePositiveBounded(raw.weight_kg, 8, 200);
        const bmi = calculateBmi(heightCm, weightKg);

        const rawFitness = String(raw.general_fitness || 'Fit').trim();
        const generalFitness: AnnualCheckupFitness =
          rawFitness === 'Needs Follow-up' || rawFitness === 'Referred' ? rawFitness : 'Fit';

        const existingList = serverState.db.annualCheckups || [];
        const incomingId = String(raw.checkup_id || '').trim();
        const existing =
          (incomingId ? existingList.find((c) => c.checkup_id === incomingId) : undefined) ||
          existingList.find(
            (c) => c.student_id === student.student_id && c.academic_year === academicYear
          );

        const checkupId =
          existing?.checkup_id ||
          generatePermanentId(
            'CHK',
            existingList.map((c) => c.checkup_id)
          );

        const checkupRecord: AnnualCheckupRecord = {
          checkup_id: checkupId,
          academic_year: academicYear,
          student_id: student.student_id,
          student_name: student.full_name,
          section: student.section,
          roll_number: student.roll_number,
          checkup_date: checkupDate,
          height_cm: heightCm,
          weight_kg: weightKg,
          bmi,
          vision_left: normalizeSlashTextString(raw.vision_left).slice(0, 30) || undefined,
          vision_right: normalizeSlashTextString(raw.vision_right).slice(0, 30) || undefined,
          dental_status: String(raw.dental_status || '').trim().slice(0, 120) || undefined,
          ent_notes: String(raw.ent_notes || '').trim().slice(0, 160) || undefined,
          blood_group: String(raw.blood_group || '').trim().slice(0, 16) || undefined,
          hemoglobin: String(raw.hemoglobin || '').trim().slice(0, 24) || undefined,
          general_fitness: generalFitness,
          parent_referral: Boolean(raw.parent_referral),
          doctor_remarks: String(raw.doctor_remarks || '').trim().slice(0, 400) || undefined,
          recorded_by: existing?.recorded_by || req.authUser!.displayName,
          created_at: existing?.created_at || nowIso,
        };

        serverState.db.annualCheckups = existing
          ? existingList.map((c) => (c.checkup_id === checkupId ? checkupRecord : c))
          : [checkupRecord, ...existingList];
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        const sheetSafeSlash = (val: string | undefined): string | undefined => {
          if (!val) return undefined;
          return /[/\-]/.test(val) ? `'${val}` : val;
        };
        enqueueSheetWrite(
          {
            action: 'upsertAnnualCheckup',
            annualCheckup: {
              ...checkupRecord,
              vision_left: sheetSafeSlash(checkupRecord.vision_left),
              vision_right: sheetSafeSlash(checkupRecord.vision_right),
            },
          },
          `annualCheckup:${checkupRecord.checkup_id}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          annualCheckup: checkupRecord,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'deleteAnnualCheckup' && body.checkup_id) {
        const checkupId = String(body.checkup_id).trim();
        serverState.db.annualCheckups = (serverState.db.annualCheckups || []).filter(
          (c) => c.checkup_id !== checkupId
        );
        recordDeletedEntityIds('annualCheckups', [checkupId]);
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          {
            action: 'deleteAnnualCheckup',
            checkup_id: checkupId,
          },
          `annualCheckup:${checkupId}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'upsertMenstrualLog' && body.menstrualLog) {
        const raw = body.menstrualLog as Partial<MenstrualLogRecord>;
        const studentId = String(raw.student_id || '').trim();
        if (!studentId) {
          return res.status(400).json({ status: 'error', message: 'Please select a student.' });
        }
        const student = serverState.db.students.find((s) => s.student_id === studentId);
        if (!student) {
          return res.status(404).json({ status: 'error', message: 'Selected student not found.' });
        }

        const nowIso = new Date().toISOString();
        const existingList = serverState.db.menstrualLogs || [];
        const incomingId = String(raw.menstrual_id || '').trim();
        const existing = incomingId
          ? existingList.find((m) => m.menstrual_id === incomingId)
          : undefined;
        const menstrualId =
          existing?.menstrual_id ||
          generatePermanentId(
            'MNS',
            existingList.map((m) => m.menstrual_id)
          );

        const rawPads = Number(raw.pads_issued);
        const padsIssued =
          Number.isFinite(rawPads) && rawPads > 0 ? Math.min(50, Math.floor(rawPads)) : undefined;

        const requestedItemId = String(raw.item_id || '').trim();
        let linkedItemId = existing?.item_id;
        let linkedItemName = existing?.item_name;
        let updatedItemRecord: ItemInventoryRecord | null = null;
        let stockTxnRecord: StockTransactionRecord | null = null;

        // Atomically deduct sanitary pads from Items inventory ONLY on creation (never double-deduct on edits)
        if (!existing && padsIssued && padsIssued > 0 && requestedItemId) {
          const invItems = serverState.db.items || [];
          const matchedItem = invItems.find((it) => it.item_id === requestedItemId);
          if (!matchedItem) {
            return res.status(404).json({
              status: 'error',
              message: 'Selected sanitary supply item was not found in inventory.',
            });
          }
          if (matchedItem.current_stock < padsIssued) {
            return res.status(400).json({
              status: 'error',
              message: `Insufficient stock for ${matchedItem.name} (available: ${matchedItem.current_stock} ${matchedItem.unit}).`,
            });
          }
          const nextStock = matchedItem.current_stock - padsIssued;
          updatedItemRecord = {
            ...matchedItem,
            current_stock: nextStock,
            updated_at: nowIso,
          };
          serverState.db.items = invItems.map((it) =>
            it.item_id === matchedItem.item_id ? updatedItemRecord! : it
          );
          const txnId = generatePermanentId(
            'TXN',
            (serverState.db.stockTransactions || []).map((t) => t.txn_id)
          );
          // Privacy safeguard: stock audit trail keeps neutral label and never copies student name or private clinical notes
          stockTxnRecord = {
            txn_id: txnId,
            target_type: 'item',
            target_id: matchedItem.item_id,
            target_name: matchedItem.name,
            change_qty: -padsIssued,
            balance_after: nextStock,
            reason: 'menstrual',
            reference_id: menstrualId,
            notes: 'Issued via Menstrual Health Care',
            recorded_by: req.authUser!.displayName,
            created_at: nowIso,
          };
          serverState.db.stockTransactions = [
            stockTxnRecord,
            ...(serverState.db.stockTransactions || []),
          ];
          linkedItemId = matchedItem.item_id;
          linkedItemName = matchedItem.name;
        }

        const rawEnd = String(raw.cycle_end_date || '').trim();
        const menstrualRecord: MenstrualLogRecord = {
          menstrual_id: menstrualId,
          student_id: student.student_id,
          student_name: student.full_name,
          section: student.section,
          roll_number: student.roll_number,
          cycle_start_date: normalizeDateOnlyString(
            String(raw.cycle_start_date || existing?.cycle_start_date || ''),
            nowIso.slice(0, 10)
          ),
          cycle_end_date: rawEnd ? normalizeDateOnlyString(rawEnd, '') : undefined,
          flow_or_pain_notes: String(raw.flow_or_pain_notes || '').trim().slice(0, 240) || undefined,
          pads_issued: padsIssued,
          item_id: linkedItemId,
          item_name: linkedItemName,
          irregular_flag: Boolean(raw.irregular_flag),
          private_notes: String(raw.private_notes || '').trim().slice(0, 400) || undefined,
          recorded_by: existing?.recorded_by || req.authUser!.displayName,
          created_at: existing?.created_at || nowIso,
        };

        serverState.db.menstrualLogs = existing
          ? existingList.map((m) => (m.menstrual_id === menstrualId ? menstrualRecord : m))
          : [menstrualRecord, ...existingList];
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);

        enqueueSheetWrite(
          {
            action: 'upsertMenstrualLog',
            menstrualLog: menstrualRecord,
          },
          `menstrualLog:${menstrualRecord.menstrual_id}`
        );
        if (updatedItemRecord) {
          enqueueSheetWrite(
            { action: 'upsertItem', item: updatedItemRecord },
            `item:${updatedItemRecord.item_id}`
          );
        }
        if (stockTxnRecord) {
          enqueueSheetWrite(
            { action: 'addStockTransaction', transaction: stockTxnRecord },
            `txn:${stockTxnRecord.txn_id}`
          );
        }
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          menstrualLog: menstrualRecord,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'deleteMenstrualLog' && body.menstrual_id) {
        const menstrualId = String(body.menstrual_id).trim();
        serverState.db.menstrualLogs = (serverState.db.menstrualLogs || []).filter(
          (m) => m.menstrual_id !== menstrualId
        );
        recordDeletedEntityIds('menstrualLogs', [menstrualId]);
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          {
            action: 'deleteMenstrualLog',
            menstrual_id: menstrualId,
          },
          `menstrualLog:${menstrualId}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      // ---- STUDENT MEDICAL REPORTS (Multi-Page Photo Uploads + Google Drive Archiving) ----
      const MAX_MEDICAL_REPORT_IMAGES = 10;
      const VALID_REPORT_CATEGORIES = new Set<MedicalReportCategory>([
        'Lab Test',
        'Prescription',
        'Scan / X-Ray',
        'Vaccination',
        'Specialist Note',
        'Discharge Summary',
        'Other',
      ]);
      const isValidReportDataUrl = (val: unknown): val is string =>
        isValidClinicalAttachmentDataUrl(val, 11_000_000);
      const sanitizeReportMimeType = (val: unknown): string | undefined => {
        if (typeof val !== 'string') return undefined;
        const lower = val.trim().toLowerCase();
        return ALLOWED_CLINICAL_UPLOAD_MIMES.has(lower) ? lower : undefined;
      };
      const sanitizeReportFileName = (val: unknown): string | undefined => {
        if (typeof val !== 'string') return undefined;
        const clean = val.trim().replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 110);
        return clean || undefined;
      };
      const sanitizeReportHttpsUrl = (val: unknown): string | undefined =>
        typeof val === 'string' && /^https:\/\/[^\s]+$/i.test(val.trim())
          ? val.trim().slice(0, 400)
          : undefined;
      const serializeReportForSheet = (record: MedicalReportRecord) => {
        const imgs = getMedicalReportImages(record);
        const driveIds = imgs.map((i) => i.drive_file_id).filter(Boolean).join('\n');
        const imageUrls = imgs.map((i) => i.image_url).filter(Boolean).join('\n');
        const { image_data_url: _omitImg, images: _omitImages, ...rest } = record;
        return {
          ...rest,
          drive_file_id: driveIds,
          image_url: imageUrls,
        };
      };
      const processIncomingReportImages = async (
        reportId: string,
        studentName: string,
        raw: Partial<MedicalReportRecord>,
        existing?: MedicalReportRecord
      ): Promise<OpdImageAttachment[]> => {
        const existingImages = getMedicalReportImages(existing);
        let candidateList: OpdImageAttachment[];

        if (Array.isArray(raw.images)) {
          candidateList = raw.images
            .slice(0, MAX_MEDICAL_REPORT_IMAGES)
            .map((item): OpdImageAttachment | null => {
              if (!item || typeof item !== 'object') return null;
              const rec = item as Partial<OpdImageAttachment>;
              const drive_file_id = String(rec.drive_file_id || '').trim().slice(0, 128) || undefined;
              const image_url = sanitizeReportHttpsUrl(rec.image_url);
              const image_data_url = isValidReportDataUrl(rec.image_data_url) ? rec.image_data_url : undefined;
              const label = String(rec.label || '').trim().slice(0, 80) || undefined;
              const mime_type =
                sanitizeReportMimeType(rec.mime_type) ||
                getAttachmentMimeType({ image_data_url, file_name: rec.file_name, label });
              const file_name = sanitizeReportFileName(rec.file_name);
              if (!drive_file_id && !image_url && !image_data_url) return null;
              return { drive_file_id, image_url, image_data_url, label, mime_type, file_name };
            })
            .filter((x): x is OpdImageAttachment => x !== null);
        } else if (
          raw.image_data_url !== undefined ||
          raw.image_url !== undefined ||
          raw.drive_file_id !== undefined
        ) {
          const drive_file_id = String(raw.drive_file_id || '').trim().slice(0, 128) || undefined;
          const image_url = sanitizeReportHttpsUrl(raw.image_url);
          const image_data_url = isValidReportDataUrl(raw.image_data_url) ? raw.image_data_url : undefined;
          const mime_type = getAttachmentMimeType({ image_data_url });
          candidateList =
            drive_file_id || image_url || image_data_url
              ? [{ drive_file_id, image_url, image_data_url, mime_type }]
              : [];
        } else {
          candidateList = existingImages;
        }

        const safeStuSlug = studentName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 24) || 'Student';
        const resolved: OpdImageAttachment[] = new Array(candidateList.length);

        const processOne = async (i: number): Promise<void> => {
          const item = candidateList[i];
          const matchedExisting = existingImages.find(
            (ex) =>
              (item.drive_file_id && ex.drive_file_id === item.drive_file_id) ||
              (item.image_url && ex.image_url === item.image_url) ||
              (item.image_data_url && ex.image_data_url === item.image_data_url)
          );

          let drive_file_id = item.drive_file_id || matchedExisting?.drive_file_id;
          let image_url = item.image_url || matchedExisting?.image_url;
          const image_data_url = item.image_data_url || matchedExisting?.image_data_url;
          const mime_type =
            item.mime_type ||
            matchedExisting?.mime_type ||
            getAttachmentMimeType({ image_data_url, file_name: item.file_name, label: item.label });
          const file_name = item.file_name || matchedExisting?.file_name;

          if (image_data_url && !drive_file_id && !image_url) {
            const suffix = candidateList.length > 1 ? `_p${i + 1}` : '';
            const uploaded = await uploadImageDataUrlToDrive({
              action: 'uploadMedicalReportImage',
              idField: 'report_id',
              recordId: reportId,
              filenameBase: `${reportId}_${safeStuSlug}${suffix}`,
              imageDataUrl: image_data_url,
              originalFileName: file_name || item.label,
            });
            if (uploaded) {
              drive_file_id = uploaded.drive_file_id || drive_file_id;
              image_url = uploaded.image_url || image_url;
            }
          }

          resolved[i] = {
            drive_file_id,
            image_url,
            image_data_url,
            label: item.label,
            mime_type,
            file_name,
          };
        };

        // Upload report pages in parallel batches of 2 for reliable multi-page archiving
        const CONCURRENCY = 2;
        for (let start = 0; start < candidateList.length; start += CONCURRENCY) {
          const batchIndices: number[] = [];
          for (let j = start; j < Math.min(start + CONCURRENCY, candidateList.length); j++) {
            batchIndices.push(j);
          }
          await Promise.all(batchIndices.map((idx) => processOne(idx)));
        }

        return resolved;
      };

      if (action === 'createMedicalReport' && body.medicalReport) {
        const raw = body.medicalReport as Partial<MedicalReportRecord>;
        const studentId = String(raw.student_id || '').trim();
        const reportTitle = String(raw.report_title || '').trim().slice(0, 160);
        if (!studentId || !reportTitle) {
          return res.status(400).json({
            status: 'error',
            message: 'Student and report title are required.',
          });
        }
        const student = serverState.db.students.find((s) => s.student_id === studentId);
        if (!student) {
          return res.status(404).json({ status: 'error', message: 'Selected student not found.' });
        }
        const existingList = serverState.db.medicalReports || [];
        const reportId = generatePermanentId(
          'RPT',
          existingList.map((r) => r.report_id)
        );
        const nowIso = new Date().toISOString();
        const rawCat = String(raw.category || 'Lab Test').trim() as MedicalReportCategory;
        const category: MedicalReportCategory = VALID_REPORT_CATEGORIES.has(rawCat)
          ? rawCat
          : 'Other';
        const resolvedImages = await processIncomingReportImages(reportId, student.full_name, raw);
        if (resolvedImages.length === 0) {
          return res.status(400).json({
            status: 'error',
            message: 'Please attach at least one medical report photo, PDF, or Word document.',
          });
        }
        const primaryImg = resolvedImages[0];
        const reportRecord: MedicalReportRecord = {
          report_id: reportId,
          student_id: student.student_id,
          student_name: student.full_name,
          section: student.section,
          roll_number: student.roll_number,
          report_date: normalizeDateOnlyString(String(raw.report_date || ''), nowIso.slice(0, 10)),
          report_title: reportTitle,
          category,
          hospital_or_lab: String(raw.hospital_or_lab || '').trim().slice(0, 140) || undefined,
          doctor_name: String(raw.doctor_name || '').trim().slice(0, 100) || undefined,
          summary_notes: String(raw.summary_notes || '').trim().slice(0, 600) || undefined,
          drive_file_id: primaryImg?.drive_file_id,
          image_url: primaryImg?.image_url,
          image_data_url: primaryImg?.image_data_url,
          images: resolvedImages,
          recorded_by: req.authUser!.displayName,
          created_at: nowIso,
          updated_at: nowIso,
        };

        serverState.db.medicalReports = [reportRecord, ...existingList];
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);

        enqueueSheetWrite(
          {
            action: 'upsertMedicalReport',
            medicalReport: serializeReportForSheet(reportRecord),
          },
          `medicalReport:${reportRecord.report_id}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          driveUploaded: resolvedImages.some((img) => Boolean(img.drive_file_id || img.image_url)),
          medicalReport: reportRecord,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'updateMedicalReport' && body.medicalReport && body.medicalReport.report_id) {
        const raw = body.medicalReport as Partial<MedicalReportRecord>;
        const reportId = String(raw.report_id).trim();
        const existingList = serverState.db.medicalReports || [];
        const existing = existingList.find((r) => r.report_id === reportId);
        if (!existing) {
          return res.status(404).json({ status: 'error', message: 'Medical report not found.' });
        }
        const studentId = raw.student_id ? String(raw.student_id).trim() : existing.student_id;
        const student = serverState.db.students.find((s) => s.student_id === studentId);
        const reportTitle =
          raw.report_title !== undefined
            ? String(raw.report_title).trim().slice(0, 160) || existing.report_title
            : existing.report_title;
        const rawCat = String(raw.category || existing.category).trim() as MedicalReportCategory;
        const category: MedicalReportCategory = VALID_REPORT_CATEGORIES.has(rawCat)
          ? rawCat
          : 'Other';
        const resolvedImages = await processIncomingReportImages(
          reportId,
          student?.full_name || existing.student_name || 'Student',
          raw,
          existing
        );
        if (resolvedImages.length === 0) {
          return res.status(400).json({
            status: 'error',
            message: 'At least one medical report photo, PDF, or Word document is required.',
          });
        }
        const primaryImg = resolvedImages[0];
        const nowIso = new Date().toISOString();
        const updated: MedicalReportRecord = {
          ...existing,
          student_id: student?.student_id || existing.student_id,
          student_name: student?.full_name || existing.student_name,
          section: student?.section || existing.section,
          roll_number: student?.roll_number || existing.roll_number,
          report_date:
            raw.report_date !== undefined
              ? normalizeDateOnlyString(String(raw.report_date), existing.report_date)
              : existing.report_date,
          report_title: reportTitle,
          category,
          hospital_or_lab:
            raw.hospital_or_lab !== undefined
              ? String(raw.hospital_or_lab).trim().slice(0, 140) || undefined
              : existing.hospital_or_lab,
          doctor_name:
            raw.doctor_name !== undefined
              ? String(raw.doctor_name).trim().slice(0, 100) || undefined
              : existing.doctor_name,
          summary_notes:
            raw.summary_notes !== undefined
              ? String(raw.summary_notes).trim().slice(0, 600) || undefined
              : existing.summary_notes,
          drive_file_id: primaryImg?.drive_file_id,
          image_url: primaryImg?.image_url,
          image_data_url: primaryImg?.image_data_url,
          images: resolvedImages,
          updated_at: nowIso,
        };

        serverState.db.medicalReports = existingList.map((r) =>
          r.report_id === reportId ? updated : r
        );
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);

        enqueueSheetWrite(
          {
            action: 'upsertMedicalReport',
            medicalReport: serializeReportForSheet(updated),
          },
          `medicalReport:${updated.report_id}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          driveUploaded: resolvedImages.some((img) => Boolean(img.drive_file_id || img.image_url)),
          medicalReport: updated,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      if (action === 'deleteMedicalReport' && body.report_id) {
        const reportId = String(body.report_id).trim();
        serverState.db.medicalReports = (serverState.db.medicalReports || []).filter(
          (r) => r.report_id !== reportId
        );
        recordDeletedEntityIds('medicalReports', [reportId]);
        saveServerState(serverState, true);
        broadcastStateUpdate(deviceId);
        enqueueSheetWrite(
          {
            action: 'deleteMedicalReport',
            report_id: reportId,
          },
          `medicalReport:${reportId}`
        );
        return res.json({
          status: 'ok',
          sheetSynced: !isSheetsWriteBlocked(),
          ...(role === 'admin' || role === 'nurse'
            ? { sheetsSyncHealth: getSheetsSyncHealth() }
            : {}),
          sheetQueued: true,
          db: safeDb(),
          updatedAt: serverState.updatedAt,
        });
      }

      return res.status(400).json({ status: 'error', message: `Unsupported action: ${action}` });
    } catch (err) {
      console.error('Mutation error:', err);
      return res.status(500).json({ status: 'error', message: 'Unable to save record right now.' });
    }
  });

  // 4. Shared school configuration (Admin ONLY — update Apps Script Web App URL for backup sheet changes)
  app.post('/api/config', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const body = req.body || {};

    if (body.resetDefaultUrl === true) {
      serverState.appsScriptUrl = DEFAULT_APPS_SCRIPT_URL;
    } else if (typeof body.appsScriptUrl === 'string') {
      const candidate = body.appsScriptUrl.trim();
      if (!candidate) {
        return res.status(400).json({
          status: 'error',
          message: 'Please paste a valid Google Apps Script Web App URL.',
        });
      }
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(candidate);
      } catch {
        return res.status(400).json({
          status: 'error',
          message:
            'URL must be a deployed Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec).',
        });
      }
      const allowedHosts = new Set(['script.google.com', 'script.googleusercontent.com']);
      const isValidGoogleScript =
        parsedUrl.protocol === 'https:' &&
        allowedHosts.has(parsedUrl.hostname.toLowerCase()) &&
        parsedUrl.pathname.startsWith('/macros/') &&
        !parsedUrl.username &&
        !parsedUrl.password;
      if (!isValidGoogleScript) {
        return res.status(400).json({
          status: 'error',
          message:
            'URL must be a deployed Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec).',
        });
      }
      serverState.appsScriptUrl = candidate;
    }

    if (typeof body.autoSyncEnabled === 'boolean') {
      serverState.autoSyncEnabled = body.autoSyncEnabled;
    }

    resetSheetsWriteCircuitBreaker();
    saveServerState(serverState, true);
    recordSecurityEvent('config_changed', req.authUser!.username, 'Updated Google Sheets backup configuration', req.ip);
    broadcastStateUpdate(String(body.deviceId || 'config'));

    const safeState = sanitizeStateForRole(serverState, 'admin', DEFAULT_APPS_SCRIPT_URL);

    if (serverState.appsScriptUrl && body.triggerSync) {
      await flushSheetWriteQueue(15000);
      if (body.pushBackup) {
        await retryPendingAttachmentDriveUploads(12);
        const billsForSheet = (serverState.db.bills || []).map(({ image_data_url: _omit, ...rest }) => rest);
        const opdForSheet = (serverState.db.opdRecords || []).map((o) => {
          const imgs = getOpdImages(o);
          const { image_data_url: _omit, images: _omitImages, ...rest } = o;
          return {
            ...rest,
            drive_file_id: imgs.map((i) => i.drive_file_id).filter(Boolean).join('\n'),
            image_url: imgs.map((i) => i.image_url).filter(Boolean).join('\n'),
          };
        });
        const medicalReportsForSheet = (serverState.db.medicalReports || []).map((r) => {
          const imgs = getMedicalReportImages(r);
          const { image_data_url: _omit, images: _omitImages, ...rest } = r;
          return {
            ...rest,
            drive_file_id: imgs.map((i) => i.drive_file_id).filter(Boolean).join('\n'),
            image_url: imgs.map((i) => i.image_url).filter(Boolean).join('\n'),
          };
        });
        const safeSettingsForSheet = serverState.db.settings
          ? {
              ...serverState.db.settings,
              school_hours_start: `'${normalizeHHMM(serverState.db.settings.school_hours_start, DEFAULT_INFIRMARY_SETTINGS.school_hours_start)}`,
              school_hours_end: `'${normalizeHHMM(serverState.db.settings.school_hours_end, DEFAULT_INFIRMARY_SETTINGS.school_hours_end)}`,
              visit_presets: JSON.stringify(
                normalizeVisitPresets(serverState.db.settings.custom_visit_presets)
              ),
              presets_updated_at: serverState.db.settings.presets_updated_at || '',
              custom_dropdown_options: JSON.stringify(
                normalizeCustomDropdownOptions(serverState.db.settings.custom_dropdown_options)
              ),
              dropdown_options_updated_at:
                serverState.db.settings.dropdown_options_updated_at || '',
            }
          : undefined;
        await forwardToAppsScript({
          action: 'syncFullDatabase',
          db: {
            ...serverState.db,
            bills: billsForSheet,
            opdRecords: opdForSheet,
            medicalReports: medicalReportsForSheet,
            users: ensureUsersHashed(serverState.db.users || []).users,
            settings: safeSettingsForSheet,
          },
          storeDb: serializeStoreDbForSheet(storeDb),
        });
      }
      const syncResult = await pullFromAppsScript(false, true);
      const updatedSafe = sanitizeStateForRole(serverState, 'admin', DEFAULT_APPS_SCRIPT_URL);
      return res.json({
        status: 'ok',
        syncResult,
        message: syncResult.ok
          ? `Backup link updated & synced (${serverState.db.students.length} students, ${serverState.db.visits.length} visits).`
          : `Backup link saved. ${syncResult.message}`,
        ...updatedSafe,
        sheetsSyncHealth: getSheetsSyncHealth(),
      });
    }

    return res.json({
      status: 'ok',
      message: 'Apps Script Web App link saved.',
      ...safeState,
      sheetsSyncHealth: getSheetsSyncHealth(),
    });
  });

  // 5. Pull latest records from Google Sheets & push any missing local records (Admin ONLY)
  app.post('/api/sheets-sync', requireAuth, requireAdmin, async (_req: AuthedRequest, res) => {
    resetSheetsWriteCircuitBreaker();
    const result = await pullFromAppsScript(true, true);
    const safeState = sanitizeStateForRole(serverState, 'admin', DEFAULT_APPS_SCRIPT_URL);
    res.json({
      status: result.ok ? 'ok' : 'error',
      message: result.message,
      ...safeState,
      sheetsSyncHealth: getSheetsSyncHealth(),
    });
  });

  // 6. Push full shared database in plain readable format to Google Sheets (Admin ONLY)
  app.post('/api/sheets-push', requireAuth, requireAdmin, async (_req: AuthedRequest, res) => {
    resetSheetsWriteCircuitBreaker();
    await flushSheetWriteQueue(15000);
    await retryPendingAttachmentDriveUploads(12);
    const billsForSheet = (serverState.db.bills || []).map(({ image_data_url: _omit, ...rest }) => rest);
    const opdForSheet = (serverState.db.opdRecords || []).map((o) => {
      const imgs = getOpdImages(o);
      const { image_data_url: _omit, images: _omitImages, ...rest } = o;
      return {
        ...rest,
        drive_file_id: imgs.map((i) => i.drive_file_id).filter(Boolean).join('\n'),
        image_url: imgs.map((i) => i.image_url).filter(Boolean).join('\n'),
      };
    });
    const medicalReportsForSheet = (serverState.db.medicalReports || []).map((r) => {
      const imgs = getMedicalReportImages(r);
      const { image_data_url: _omit, images: _omitImages, ...rest } = r;
      return {
        ...rest,
        drive_file_id: imgs.map((i) => i.drive_file_id).filter(Boolean).join('\n'),
        image_url: imgs.map((i) => i.image_url).filter(Boolean).join('\n'),
      };
    });
    const safeSettingsForSheet = serverState.db.settings
      ? {
          ...serverState.db.settings,
          school_hours_start: `'${normalizeHHMM(serverState.db.settings.school_hours_start, DEFAULT_INFIRMARY_SETTINGS.school_hours_start)}`,
          school_hours_end: `'${normalizeHHMM(serverState.db.settings.school_hours_end, DEFAULT_INFIRMARY_SETTINGS.school_hours_end)}`,
          visit_presets: JSON.stringify(
            normalizeVisitPresets(serverState.db.settings.custom_visit_presets)
          ),
          presets_updated_at: serverState.db.settings.presets_updated_at || '',
          custom_dropdown_options: JSON.stringify(
            normalizeCustomDropdownOptions(serverState.db.settings.custom_dropdown_options)
          ),
          dropdown_options_updated_at:
            serverState.db.settings.dropdown_options_updated_at || '',
        }
      : undefined;
    const pushStartedAt = new Date().toISOString();
    const pushRes = await forwardToAppsScriptWithData(
      {
        action: 'syncFullDatabase',
        purgedVisitIds: Array.from(PURGED_TEST_VISIT_IDS),
        purgedStockTxnIds: Array.from(PURGED_TEST_STOCK_TXN_IDS),
        db: {
          ...serverState.db,
          bills: billsForSheet,
          opdRecords: opdForSheet,
          medicalReports: medicalReportsForSheet,
          users: ensureUsersHashed(serverState.db.users || []).users,
          settings: safeSettingsForSheet,
        },
        storeDb: serializeStoreDbForSheet(storeDb),
      },
      60000
    );
    if (!pushRes.ok) {
      const errMsg =
        pushRes.errorMessage ||
        'Unable to push backup to Google Sheets. Check spreadsheet write permissions.';
      lastSheetsSyncAt = new Date().toISOString();
      lastSheetsSyncMessage = errMsg;
      return res.status(502).json({
        status: 'error',
        message: errMsg,
        sheetsSyncHealth: getSheetsSyncHealth(),
      });
    }
    // Prune already-pushed items from pendingSheetQueue so they are not replayed redundantly
    if (Array.isArray(serverState.pendingSheetQueue) && serverState.pendingSheetQueue.length > 0) {
      const coveredByFullSync = new Set([
        'createVisit',
        'batchCreateVisits',
        'updateVisit',
        'addMeasurement',
        'addHealthProfile',
        'createStudent',
        'updateStudent',
        'syncStudentsBatch',
        'bulkUpdateStudentSheet',
        'upsertUser',
        'upsertMedicine',
        'upsertItem',
        'addStockTransaction',
        'upsertBill',
        'upsertDoctorVisit',
        'upsertDoctorVisitCase',
        'upsertOpd',
        'upsertMedicalCamp',
        'upsertCampScreening',
        'upsertAnnualCheckup',
        'upsertMenstrualLog',
        'upsertMedicalReport',
        'updateSettings',
        'storeUpsertItem',
        'storeUpsertStaff',
        'storeAddTransactions',
        'storeUpsertBill',
        'storeUpdateSettings',
      ]);
      const beforeLen = serverState.pendingSheetQueue.length;
      serverState.pendingSheetQueue = serverState.pendingSheetQueue.filter(
        (item) =>
          item.id === inFlightQueueItemId ||
          !coveredByFullSync.has(item.action) ||
          item.createdAt > pushStartedAt
      );
      if (serverState.pendingSheetQueue.length !== beforeLen) {
        persistStateMetadataOnly();
      }
    }
    const result = await pullFromAppsScript(false, true);
    const safeState = sanitizeStateForRole(serverState, 'admin', DEFAULT_APPS_SCRIPT_URL);
    return res.json({
      status: 'ok',
      message: result.ok
        ? `Backup pushed to Google Sheets: ${serverState.db.students.length} students, ${serverState.db.visits.length} visits, and ${(serverState.db.users || []).length} staff accounts.`
        : `Backup pushed to Google Sheets. ${result.message}`,
      ...safeState,
      sheetsSyncHealth: getSheetsSyncHealth(),
    });
  });

  // 7. Download AES-256 password-protected, neatly formatted Excel (.xlsx) sheets (Admin & Nurse ONLY — Users sheet permanently excluded)
  app.post('/api/export/excel', requireAuth, async (req: AuthedRequest, res) => {
    const role = req.authUser!.role;
    if (role !== 'admin' && role !== 'nurse') {
      recordSecurityEvent(
        'rbac_blocked',
        req.authUser!.username,
        `Role "${role}" blocked from downloading clinical Excel sheets`,
        req.ip
      );
      return res.status(403).json({
        status: 'error',
        message: 'Only School Nurse and Administrator accounts can download clinical sheets.',
      });
    }

    const tab = String(req.body?.tab || '').trim() as ClinicalExcelTab;
    if (!ALLOWED_EXCEL_TABS.has(tab)) {
      return res.status(400).json({
        status: 'error',
        message:
          'Invalid sheet requested. Allowed sheets: Students, Visits, Measurements, Health Profiles, Medicines, Items, Bills, Stock Ledger, Doctor Visits, External OPD, Medical Camps, Annual Checkups, Medical Reports, Menstrual Log, or All.',
      });
    }

    const rawMonth = req.body?.month != null ? String(req.body.month).trim() : '';
    if (rawMonth && !isValidYearMonth(rawMonth)) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid month format. Expected YYYY-MM (for example, 2026-11).',
      });
    }
    const validMonth = rawMonth || null;

    try {
      const { buffer, filename } = await generateEncryptedExcelWorkbook(serverState.db, tab, {
        month: validMonth,
      });
      const periodNote = validMonth ? ` (${validMonth})` : '';
      recordSecurityEvent(
        'excel_exported',
        req.authUser!.username,
        `Downloaded Excel sheet: ${tab}${periodNote}`,
        req.ip
      );
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(buffer);
    } catch (err) {
      console.error('Excel export error:', err);
      return res.status(500).json({
        status: 'error',
        message: 'Unable to generate Excel file right now.',
      });
    }
  });

  // 8. Download Menstrual Log PDF (Admin & Nurse ONLY)
  app.post('/api/export/menstrual-pdf', requireAuth, async (req: AuthedRequest, res) => {
    const role = req.authUser!.role;
    if (role !== 'admin' && role !== 'nurse') {
      recordSecurityEvent(
        'rbac_blocked',
        req.authUser!.username,
        `Role "${role}" blocked from downloading private Menstrual Log PDF`,
        req.ip
      );
      return res.status(403).json({
        status: 'error',
        message: 'Only School Nurse and Administrator accounts can download the Menstrual Log PDF.',
      });
    }

    const rawMonth = req.body?.month != null ? String(req.body.month).trim() : '';
    if (rawMonth && !isValidYearMonth(rawMonth)) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid month format. Expected YYYY-MM (for example, 2026-11).',
      });
    }
    const validMonth = rawMonth || null;

    try {
      const { buffer, filename } = generateEncryptedMenstrualPdf(serverState.db, {
        month: validMonth,
      });
      const periodNote = validMonth ? ` (${validMonth})` : '';
      recordSecurityEvent(
        'pdf_exported',
        req.authUser!.username,
        `Downloaded PDF register: Menstrual Log${periodNote}`,
        req.ip
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(buffer);
    } catch (err) {
      console.error('Menstrual PDF export error:', err);
      return res.status(500).json({
        status: 'error',
        message: 'Unable to generate Menstrual Log PDF right now.',
      });
    }
  });

  // 8b. Download Excel Import Templates & Preview/Commit Excel Uploads (Admin & Nurse ONLY)
  app.post('/api/import/excel/template', requireAuth, async (req: AuthedRequest, res) => {
    const role = req.authUser!.role;
    if (role !== 'admin' && role !== 'nurse') {
      recordSecurityEvent(
        'rbac_blocked',
        req.authUser!.username,
        `Role "${role}" blocked from downloading Excel import template`,
        req.ip
      );
      return res.status(403).json({
        status: 'error',
        message: 'Only School Nurse and Administrator accounts can download import templates.',
      });
    }

    const kind = String(req.body?.kind || '').trim() as ExcelImportKind;
    if (kind !== 'students' && kind !== 'visits') {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid import kind. Expected "students" or "visits".',
      });
    }

    try {
      const { buffer, filename } = await generateImportTemplateWorkbook(kind);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(buffer);
    } catch (err) {
      console.error('Excel template error:', err);
      return res.status(500).json({
        status: 'error',
        message: 'Unable to generate import template right now.',
      });
    }
  });

  app.post('/api/import/excel/preview', requireAuth, async (req: AuthedRequest, res) => {
    const role = req.authUser!.role;
    if (role !== 'admin' && role !== 'nurse') {
      recordSecurityEvent(
        'rbac_blocked',
        req.authUser!.username,
        `Role "${role}" blocked from previewing Excel import`,
        req.ip
      );
      return res.status(403).json({
        status: 'error',
        message: 'Only School Nurse and Administrator accounts can upload Excel sheets.',
      });
    }

    const kind = String(req.body?.kind || '').trim() as ExcelImportKind;
    if (kind !== 'students' && kind !== 'visits') {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid import type. Expected "students" or "visits".',
      });
    }

    const fileName = String(req.body?.fileName || 'upload.xlsx').trim().slice(0, 200);
    const rawBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64.trim() : '';
    if (!rawBase64) {
      return res.status(400).json({
        status: 'error',
        message: 'Please select an Excel (.xlsx) or CSV (.csv) file to upload.',
      });
    }

    const strippedBase64 = rawBase64.replace(/^data:[^;]+;base64,/i, '');
    if (strippedBase64.length > Math.ceil((MAX_EXCEL_IMPORT_BYTES * 4) / 3) + 1024) {
      return res.status(413).json({
        status: 'error',
        message: 'File exceeds the 8 MB upload limit.',
      });
    }

    let fileBuffer: Buffer;
    try {
      fileBuffer = Buffer.from(strippedBase64, 'base64');
    } catch {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid file encoding.',
      });
    }

    if (fileBuffer.byteLength === 0 || fileBuffer.byteLength > MAX_EXCEL_IMPORT_BYTES) {
      return res.status(400).json({
        status: 'error',
        message: 'File is empty or exceeds the 8 MB upload limit.',
      });
    }

    try {
      const actorName = req.authUser!.displayName || req.authUser!.username || 'School Nurse';
      const parsed = await parseExcelImportBuffer(
        fileBuffer,
        fileName,
        kind,
        serverState.db,
        { defaultRecordedBy: actorName }
      );
      const { parsedStudents: _ps, parsedVisits: _pv, ...publicPreview } = parsed;
      return res.json({
        status: 'ok',
        preview: publicPreview,
      });
    } catch (err) {
      const safeMessage =
        err instanceof Error && err.message
          ? err.message
          : 'Unable to read this file. Please upload a valid .xlsx or .csv file.';
      return res.status(400).json({
        status: 'error',
        message: safeMessage,
      });
    }
  });

  app.post('/api/import/excel/commit', requireAuth, async (req: AuthedRequest, res) => {
    const role = req.authUser!.role;
    if (role !== 'admin' && role !== 'nurse') {
      recordSecurityEvent(
        'rbac_blocked',
        req.authUser!.username,
        `Role "${role}" blocked from committing Excel import`,
        req.ip
      );
      return res.status(403).json({
        status: 'error',
        message: 'Only School Nurse and Administrator accounts can import Excel sheets.',
      });
    }

    const kind = String(req.body?.kind || '').trim() as ExcelImportKind;
    if (kind !== 'students' && kind !== 'visits') {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid import type. Expected "students" or "visits".',
      });
    }

    const fileName = String(req.body?.fileName || 'upload.xlsx').trim().slice(0, 200);
    const rawBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64.trim() : '';
    if (!rawBase64) {
      return res.status(400).json({
        status: 'error',
        message: 'Missing Excel file payload.',
      });
    }

    const strippedBase64 = rawBase64.replace(/^data:[^;]+;base64,/i, '');
    if (strippedBase64.length > Math.ceil((MAX_EXCEL_IMPORT_BYTES * 4) / 3) + 1024) {
      return res.status(413).json({
        status: 'error',
        message: 'File exceeds the 8 MB upload limit.',
      });
    }

    let fileBuffer: Buffer;
    try {
      fileBuffer = Buffer.from(strippedBase64, 'base64');
    } catch {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid file encoding.',
      });
    }

    if (fileBuffer.byteLength === 0 || fileBuffer.byteLength > MAX_EXCEL_IMPORT_BYTES) {
      return res.status(400).json({
        status: 'error',
        message: 'File is empty or exceeds the 8 MB upload limit.',
      });
    }

    try {
      const actorName = req.authUser!.displayName || req.authUser!.username || 'School Nurse';
      const parsed = await parseExcelImportBuffer(
        fileBuffer,
        fileName,
        kind,
        serverState.db,
        { defaultRecordedBy: actorName }
      );

      if (parsed.createCount === 0 && parsed.updateCount === 0) {
        return res.status(400).json({
          status: 'error',
          message:
            parsed.duplicateOrUnchangedCount > 0
              ? 'All rows in this file are already saved in the register (nothing new to import).'
              : 'No valid rows found to import.',
        });
      }

      const nowIso = new Date().toISOString();
      const {
        nextDb,
        createdStudents,
        updatedStudents,
        createdVisits,
        createdClasses,
      } = applyParsedExcelImportToDb(serverState.db, parsed, nowIso);

      serverState.db = normalizeDbSections(nextDb);
      serverState.updatedAt = nowIso;

      if (createdStudents.length > 0 || updatedStudents.length > 0) {
        const nextOverrides = { ...(serverState.adminStudentOverrides || {}) };
        for (const s of [...createdStudents, ...updatedStudents]) {
          nextOverrides[s.student_id] = s;
        }
        serverState.adminStudentOverrides = nextOverrides;
      }

      const batchWrites: Array<{ payload: Record<string, unknown>; entityKey?: string }> = [];
      for (const cls of createdClasses) {
        batchWrites.push({
          payload: { action: 'createClass', className: cls },
          entityKey: `class:${cls.toLowerCase()}`,
        });
      }
      for (const s of createdStudents) {
        batchWrites.push({
          payload: { action: 'createStudent', student: s },
          entityKey: `student:${s.student_id}`,
        });
      }
      for (const s of updatedStudents) {
        batchWrites.push({
          payload: { action: 'updateStudent', student: s },
          entityKey: `student:${s.student_id}`,
        });
      }
      if (createdVisits.length > 1) {
        batchWrites.push({
          payload: { action: 'batchCreateVisits', visits: createdVisits },
          entityKey: `visits:excel:${Date.now()}`,
        });
      } else {
        for (const v of createdVisits) {
          batchWrites.push({
            payload: { action: 'createVisit', visit: v },
            entityKey: `visit:${v.visit_id}`,
          });
        }
      }

      if (batchWrites.length > 0) {
        enqueueSheetWritesBatch(batchWrites);
      } else {
        markLocalMutation();
      }

      saveServerState(serverState, true);
      broadcastStateUpdate();

      const summaryParts: string[] = [];
      if (kind === 'students') {
        if (createdStudents.length > 0) {
          summaryParts.push(
            `${createdStudents.length} new student${createdStudents.length === 1 ? '' : 's'} added`
          );
        }
        if (updatedStudents.length > 0) {
          summaryParts.push(
            `${updatedStudents.length} student${updatedStudents.length === 1 ? '' : 's'} updated`
          );
        }
      } else {
        summaryParts.push(
          `${createdVisits.length} visit${createdVisits.length === 1 ? '' : 's'} imported`
        );
      }
      if (parsed.duplicateOrUnchangedCount > 0) {
        summaryParts.push(
          `${parsed.duplicateOrUnchangedCount} duplicate/unchanged skipped`
        );
      }
      const summaryMessage = `${summaryParts.join(', ')} from ${fileName}.`;

      recordSecurityEvent(
        'excel_imported',
        req.authUser!.username,
        `Imported ${kind} Excel (${summaryMessage})`,
        req.ip
      );

      return res.json({
        status: 'ok',
        message: summaryMessage,
        createdCount: kind === 'students' ? createdStudents.length : createdVisits.length,
        updatedCount: kind === 'students' ? updatedStudents.length : 0,
        skippedCount: parsed.duplicateOrUnchangedCount,
        errorCount: parsed.errorCount,
        db: sanitizeDbForRole(serverState.db, role),
        updatedAt: serverState.updatedAt,
      });
    } catch (err) {
      const safeMessage =
        err instanceof Error && err.message
          ? err.message
          : 'Unable to import this Excel file.';
      return res.status(400).json({
        status: 'error',
        message: safeMessage,
      });
    }
  });

  // 9. Authenticated SSRF-safe proxy for archived Drive clinical images (Bills, OPD Slips & Medical Reports)
  app.get('/api/drive-image/:fileId', requireAuth, async (req: AuthedRequest, res) => {
    const role = req.authUser!.role;
    if (role !== 'admin' && role !== 'nurse') {
      return res.status(403).json({
        status: 'error',
        message: 'Only Nurse and Administrator accounts can access clinical attachments.',
      });
    }
    const fileId = String(req.params.fileId || '').trim();
    if (!/^[a-zA-Z0-9_-]{10,120}$/.test(fileId)) {
      return res.status(400).json({ status: 'error', message: 'Invalid image file reference.' });
    }

    const extractDriveIdFromUrl = (rawUrl: string | undefined): string | null => {
      if (!rawUrl) return null;
      const trimmed = rawUrl.trim();
      const qMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,120})/);
      if (qMatch) return qMatch[1];
      const pMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]{10,120})/);
      if (pMatch) return pMatch[1];
      return null;
    };

    // Verify fileId belongs to a known Bill, OPD record, or Medical Report and capture any cached metadata
    let matchedAttachment: OpdImageAttachment | null = null;
    for (const r of serverState.db.medicalReports || []) {
      const imgs = getMedicalReportImages(r);
      const imgMatch = imgs.find(
        (img) => img.drive_file_id === fileId || extractDriveIdFromUrl(img.image_url) === fileId
      );
      if (imgMatch) {
        matchedAttachment = imgMatch;
        break;
      }
      if (r.drive_file_id === fileId || extractDriveIdFromUrl(r.image_url) === fileId) {
        matchedAttachment = {
          drive_file_id: r.drive_file_id,
          image_url: r.image_url,
          image_data_url: r.image_data_url,
        };
        break;
      }
    }
    if (!matchedAttachment) {
      for (const o of serverState.db.opdRecords || []) {
        const imgs = getOpdImages(o);
        const imgMatch = imgs.find(
          (img) => img.drive_file_id === fileId || extractDriveIdFromUrl(img.image_url) === fileId
        );
        if (imgMatch) {
          matchedAttachment = imgMatch;
          break;
        }
        if (o.drive_file_id === fileId || extractDriveIdFromUrl(o.image_url) === fileId) {
          matchedAttachment = {
            drive_file_id: o.drive_file_id,
            image_url: o.image_url,
            image_data_url: o.image_data_url,
          };
          break;
        }
      }
    }
    if (!matchedAttachment) {
      const billMatch = (serverState.db.bills || []).find(
        (b) => b.drive_file_id === fileId || extractDriveIdFromUrl(b.image_url) === fileId
      );
      if (billMatch) {
        matchedAttachment = {
          drive_file_id: billMatch.drive_file_id,
          image_url: billMatch.image_url,
          image_data_url: billMatch.image_data_url,
        };
      }
    }

    if (!matchedAttachment) {
      return res.status(404).json({ status: 'error', message: 'Attachment not found.' });
    }

    const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'image/gif',
      'image/bmp',
      'image/avif',
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ]);

    const sendAttachmentBytes = (
      buf: Buffer,
      mimeType: string,
      remoteFileName?: string
    ) => {
      const lowerMime = mimeType.toLowerCase();
      const ext = getAttachmentExtension({
        mime_type: lowerMime,
        file_name: remoteFileName || matchedAttachment?.file_name,
        label: matchedAttachment?.label,
      });
      const rawName =
        remoteFileName ||
        matchedAttachment?.file_name ||
        matchedAttachment?.label ||
        `clinical_attachment.${ext}`;
      const asciiSafe = rawName.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 96) || `attachment.${ext}`;
      const finalName = asciiSafe.toLowerCase().endsWith(`.${ext}`)
        ? asciiSafe
        : `${asciiSafe}.${ext}`;
      const isWord =
        lowerMime === 'application/msword' ||
        lowerMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      const dispType = isWord ? 'attachment' : 'inline';

      res.setHeader('Content-Type', lowerMime);
      res.setHeader('Content-Disposition', `${dispType}; filename="${finalName}"`);
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      return res.send(buf);
    };

    const isAllowedDriveHost = (rawUrl: string): boolean => {
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'https:') return false;
        const h = parsed.hostname.toLowerCase();
        return (
          h === 'drive.google.com' ||
          h === 'docs.google.com' ||
          h === 'drive.usercontent.google.com' ||
          h.endsWith('.googleusercontent.com')
        );
      } catch {
        return false;
      }
    };

    const fetchDriveImage = async (startUrl: string): Promise<{ buf: Buffer; contentType: string } | null> => {
      let currentUrl = startUrl;
      for (let hop = 0; hop < 5; hop++) {
        if (!isAllowedDriveHost(currentUrl)) return null;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        try {
          const resp = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
          });
          if (resp.status >= 300 && resp.status < 400) {
            const loc = resp.headers.get('location');
            if (!loc) return null;
            const resolvedUrl = new URL(loc, currentUrl).toString();
            if (!isAllowedDriveHost(resolvedUrl)) return null;
            currentUrl = resolvedUrl;
            continue;
          }
          if (!resp.ok) return null;
          const mimeType = String(resp.headers.get('content-type') || '')
            .split(';')[0]
            .trim()
            .toLowerCase();
          if (!ALLOWED_ATTACHMENT_MIME_TYPES.has(mimeType)) return null;
          const ab = await resp.arrayBuffer();
          if (ab.byteLength === 0 || ab.byteLength > 8 * 1024 * 1024) return null;
          return {
            buf: Buffer.from(ab),
            contentType: mimeType,
          };
        } finally {
          clearTimeout(timer);
        }
      }
      return null;
    };

    try {
      const wantsRaw = req.query.raw === '1' || req.query.raw === 'true';
      const knownMime = getAttachmentMimeType(matchedAttachment);
      const isDocumentMime = Boolean(
        knownMime &&
          (knownMime === 'application/pdf' ||
            knownMime === 'application/msword' ||
            knownMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      );

      // When viewing/downloading raw files or PDF/Word docs, skip Google Drive's image thumbnail endpoint
      // so the actual PDF or Word file bytes are returned rather than a PNG preview thumbnail.
      const candidateUrls =
        wantsRaw || isDocumentMime
          ? [`https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`]
          : [
              `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w1600`,
              `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
            ];
      for (const candidate of candidateUrls) {
        const result = await fetchDriveImage(candidate);
        if (result) {
          return sendAttachmentBytes(result.buf, result.contentType);
        }
      }

      // Workspace-safe fallback: read archived Drive image/PDF/Word file via authenticated Apps Script getDriveImage (Code.gs v3.7.0+)
      if (serverState.appsScriptUrl.trim()) {
        const scriptImg = await forwardToAppsScriptWithData(
          { action: 'getDriveImage', file_id: fileId },
          20000
        );
        if (
          scriptImg.ok &&
          scriptImg.data &&
          typeof scriptImg.data.base64Data === 'string' &&
          scriptImg.data.base64Data.length > 0
        ) {
          const mimeType = String(scriptImg.data.mimeType || 'image/jpeg')
            .split(';')[0]
            .trim()
            .toLowerCase();
          const remoteFileName =
            typeof scriptImg.data.file_name === 'string' ? scriptImg.data.file_name.trim() : undefined;
          if (ALLOWED_ATTACHMENT_MIME_TYPES.has(mimeType)) {
            const buf = Buffer.from(scriptImg.data.base64Data, 'base64');
            if (buf.byteLength > 0 && buf.byteLength <= 8 * 1024 * 1024) {
              return sendAttachmentBytes(buf, mimeType, remoteFileName);
            }
          }
        }
      }

      // Final resilient fallback: serve locally cached compressed image or PDF/Word data URL
      const cachedDataUrl = matchedAttachment.image_data_url;
      if (cachedDataUrl) {
        const match = cachedDataUrl.match(CLINICAL_ATTACHMENT_DATA_URL_REGEX);
        if (match) {
          const mimeType = match[1].toLowerCase();
          const buf = Buffer.from(match[2], 'base64');
          if (ALLOWED_ATTACHMENT_MIME_TYPES.has(mimeType) && buf.byteLength > 0 && buf.byteLength <= 8 * 1024 * 1024) {
            return sendAttachmentBytes(buf, mimeType);
          }
        }
      }

      return res.status(502).json({ status: 'error', message: 'Unable to load attachment from Google Drive.' });
    } catch {
      return res.status(502).json({ status: 'error', message: 'Unable to load attachment right now.' });
    }
  });

  // =========================================================================
  // 10. ISOLATED SCHOOL STORE API (Store & Admin ONLY · Separate DB File)
  // =========================================================================
  app.get('/api/store/drive-image/:fileId', requireAuth, requireStoreOrAdmin, async (req: AuthedRequest, res) => {
    const fileId = String(req.params.fileId || '').trim();
    if (!/^[a-zA-Z0-9_-]{10,120}$/.test(fileId)) {
      return res.status(400).json({ status: 'error', message: 'Invalid Store bill image reference.' });
    }
    const extractDriveIdFromUrl = (rawUrl: string | undefined): string | null => {
      if (!rawUrl) return null;
      const trimmed = rawUrl.trim();
      const qMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,120})/);
      if (qMatch) return qMatch[1];
      const pMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]{10,120})/);
      if (pMatch) return pMatch[1];
      return null;
    };
    const matchedBill = (storeDb.bills || []).find(
      (b) => b.drive_file_id === fileId || extractDriveIdFromUrl(b.image_url) === fileId
    );
    if (!matchedBill) {
      return res.status(404).json({ status: 'error', message: 'Store bill image not found.' });
    }
    if (matchedBill.image_data_url) {
      const m = matchedBill.image_data_url.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
      if (m) {
        const mime = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
        const buf = Buffer.from(m[2], 'base64');
        res.setHeader('Content-Type', mime);
        res.setHeader('Content-Disposition', `inline; filename="${matchedBill.bill_id}.jpg"`);
        res.setHeader('Cache-Control', 'private, max-age=86400');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.send(buf);
      }
    }
    if (serverState.appsScriptUrl.trim()) {
      try {
        const scriptImg = await forwardToAppsScriptWithData(
          { action: 'getDriveImage', file_id: fileId },
          20000
        );
        if (scriptImg.ok && scriptImg.data && typeof scriptImg.data.base64Data === 'string') {
          const mime = String(scriptImg.data.mimeType || 'image/jpeg').split(';')[0].trim().toLowerCase();
          if (mime.startsWith('image/')) {
            const buf = Buffer.from(scriptImg.data.base64Data, 'base64');
            if (buf.byteLength > 0 && buf.byteLength <= 8 * 1024 * 1024) {
              res.setHeader('Content-Type', mime);
              res.setHeader('Content-Disposition', `inline; filename="${matchedBill.bill_id}.jpg"`);
              res.setHeader('Cache-Control', 'private, max-age=86400');
              res.setHeader('X-Content-Type-Options', 'nosniff');
              return res.send(buf);
            }
          }
        }
      } catch {
        // Fall through to 502 error
      }
    }
    return res.status(502).json({ status: 'error', message: 'Unable to load bill image right now.' });
  });

  app.get('/api/store/state', requireAuth, requireStoreOrAdmin, (_req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      status: 'ok',
      storeDb,
      updatedAt: storeDb.updatedAt,
    });
  });

  app.post('/api/store/mutate', requireAuth, requireStoreOrAdmin, async (req: AuthedRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      if (hasForbiddenPrototypeKeys(body) || hasDangerousControlChars(body)) {
        return res.status(400).json({ status: 'error', message: 'Invalid characters in request.' });
      }
      const action = String(body.action || '').trim();
      const deviceId = String(body.deviceId || '').trim();
      if (!action) {
        return res.status(400).json({ status: 'error', message: 'Store action is required.' });
      }
      if (action === 'deleteTransaction' && req.authUser!.role !== 'admin') {
        const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
        recordSecurityEvent(
          'rbac_blocked',
          req.authUser!.username,
          `Role "${req.authUser!.role}" blocked from deleting School Store transaction`,
          clientIp
        );
        return res.status(403).json({
          status: 'error',
          message: 'Administrator access is required to delete stock entries.',
        });
      }

      const result = applyStoreMutation(storeDb, action, body, req.authUser!.username);
      if (!result.ok || !result.db) {
        return res.status(result.statusCode || 400).json({
          status: 'error',
          message: result.message,
        });
      }

      let nextDb = result.db;
      let savedBill = result.bill;

      // Upload attached vendor bill photo to Google Drive ("SVA Infirmary Documents / School Store Bills")
      if (
        savedBill &&
        savedBill.image_data_url &&
        !savedBill.drive_file_id &&
        serverState.appsScriptUrl.trim() &&
        !isSheetsWriteBlocked()
      ) {
        const safeVendorSlug =
          (savedBill.vendor_name || 'StoreBill').replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 28) || 'StoreBill';
        const uploaded = await uploadImageDataUrlToDrive({
          action: 'uploadStoreBillImage',
          idField: 'bill_id',
          recordId: savedBill.bill_id,
          filenameBase: `${savedBill.bill_id}_${safeVendorSlug}`,
          imageDataUrl: savedBill.image_data_url,
        });
        if (uploaded) {
          savedBill = {
            ...savedBill,
            drive_file_id: uploaded.drive_file_id,
            image_url: uploaded.image_url,
          };
          nextDb = {
            ...nextDb,
            bills: nextDb.bills.map((b) => (b.bill_id === savedBill!.bill_id ? savedBill! : b)),
          };
        }
      }

      // Persist atomically to isolated school-store-state.json before updating in-memory state
      saveStoreDatabase(nextDb);
      storeDb = nextDb;
      markLocalMutation();
      broadcastStoreUpdate(deviceId);

      // Enqueue persistent Google Sheets sync for every touched Store tab (server-only, strictly hidden from UI/nurse)
      const sheetBatch: Array<{ payload: Record<string, unknown>; entityKey?: string }> = [];

      if (result.items && result.items.length > 0) {
        clearDeletedEntityIds('storeItems', result.items.map((it) => it.item_id));
        sheetBatch.push({
          payload: { action: 'storeUpsertItem', items: result.items },
          entityKey:
            result.items.length === 1
              ? `storeItem:${result.items[0].item_id}`
              : `storeItems:batch:${result.slipId || Date.now()}`,
        });
      }
      if (action === 'deleteItem' && body.item_id && (!result.items || result.items.length === 0)) {
        const deletedId = String(body.item_id).trim();
        recordDeletedEntityIds('storeItems', [deletedId]);
        sheetBatch.push({
          payload: { action: 'storeDeleteItem', item_id: deletedId },
          entityKey: `storeItem:${deletedId}`,
        });
      }

      if (result.staff) {
        clearDeletedEntityIds('storeStaff', [result.staff.staff_id]);
        sheetBatch.push({
          payload: { action: 'storeUpsertStaff', staff: result.staff },
          entityKey: `storeStaff:${result.staff.staff_id}`,
        });
      }
      if (action === 'deleteStaff' && body.staff_id && !result.staff) {
        const deletedStaffId = String(body.staff_id).trim();
        recordDeletedEntityIds('storeStaff', [deletedStaffId]);
        sheetBatch.push({
          payload: { action: 'storeDeleteStaff', staff_id: deletedStaffId },
          entityKey: `storeStaff:${deletedStaffId}`,
        });
      }

      if (result.transactions && result.transactions.length > 0) {
        sheetBatch.push({
          payload: {
            action: 'storeAddTransactions',
            transactions: result.transactions.map((t) => ({
              ...t,
              is_reversal: t.is_reversal ? 'true' : '',
            })),
          },
          entityKey:
            result.transactions.length === 1
              ? `storeTxn:${result.transactions[0].txn_id}`
              : `storeTxns:${result.slipId || Date.now()}`,
        });
      }
      if (result.deletedTxnIds && result.deletedTxnIds.length > 0) {
        recordDeletedEntityIds('storeTransactions', result.deletedTxnIds);
        for (const deletedTxnId of result.deletedTxnIds) {
          sheetBatch.push({
            payload: { action: 'storeDeleteTransaction', txn_id: deletedTxnId },
            entityKey: `storeTxn:${deletedTxnId}`,
          });
        }
      }

      if (savedBill) {
        clearDeletedEntityIds('storeBills', [savedBill.bill_id]);
        sheetBatch.push({
          payload: { action: 'storeUpsertBill', bill: sanitizeStoreBillForSheet(savedBill) },
          entityKey: `storeBill:${savedBill.bill_id}`,
        });
      }
      if (action === 'deleteBill' && body.bill_id) {
        const deletedBillId = String(body.bill_id).trim();
        recordDeletedEntityIds('storeBills', [deletedBillId]);
        sheetBatch.push({
          payload: { action: 'storeDeleteBill', bill_id: deletedBillId },
          entityKey: `storeBill:${deletedBillId}`,
        });
      }

      if (
        action === 'updateSettings' ||
        action === 'upsertItem' ||
        action === 'upsertStaff' ||
        action === 'deleteStaff' ||
        action === 'recordIssueSlip' ||
        action === 'recordReceiveSlip' ||
        action === 'upsertBill'
      ) {
        sheetBatch.push({
          payload: {
            action: 'storeUpdateSettings',
            settings: storeDb.settings,
            updated_at: storeDb.updatedAt,
          },
          entityKey: 'storeSettings:all',
        });
      }

      if (sheetBatch.length > 0) {
        enqueueSheetWritesBatch(sheetBatch);
      } else {
        persistStateMetadataOnly();
      }

      return res.json({
        status: 'ok',
        message: result.message,
        storeDb,
        slipId: result.slipId,
        item: result.item,
        staff: result.staff,
        bill: savedBill,
        transactions: result.transactions,
        updatedAt: storeDb.updatedAt,
      });
    } catch (err) {
      console.error('School Store mutation error:', err);
      return res.status(500).json({
        status: 'error',
        message: 'Failed to save School Store entry. Please try again.',
      });
    }
  });

  app.get('/api/store/export/inventory', requireAuth, requireStoreOrAdmin, (_req: AuthedRequest, res) => {
    const csv = buildStoreInventoryCsv(storeDb.items);
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="school-store-inventory-${stamp}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(`\uFEFF${csv}`);
  });

  app.get('/api/store/export/ledger', requireAuth, requireStoreOrAdmin, (_req: AuthedRequest, res) => {
    const csv = buildStoreLedgerCsv(storeDb.transactions);
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="school-store-ledger-${stamp}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(`\uFEFF${csv}`);
  });

  app.get('/api/store/export/bills', requireAuth, requireStoreOrAdmin, (_req: AuthedRequest, res) => {
    const csv = buildStoreBillsCsv(storeDb.bills);
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="school-store-bills-${stamp}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(`\uFEFF${csv}`);
  });

  app.post('/api/store/export/excel', requireAuth, requireStoreOrAdmin, async (req: AuthedRequest, res) => {
    const tab = String(req.body?.tab || '').trim() as StoreExcelTab;
    if (!ALLOWED_STORE_EXCEL_TABS.has(tab)) {
      return res.status(400).json({
        status: 'error',
        message:
          'Invalid Store report requested. Allowed sheets: Inventory, Staff, Stock Ledger, Monthly Issuance, Monthly Receiving, Bills, Monthly Summary, or All.',
      });
    }

    const rawMonth = req.body?.month != null ? String(req.body.month).trim() : '';
    if (rawMonth && !isValidStoreYearMonth(rawMonth)) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid month format. Expected YYYY-MM (for example, 2026-11).',
      });
    }
    const validMonth = rawMonth || null;

    try {
      const { buffer, filename } = await generateStoreExcelWorkbook(storeDb, tab, {
        month: validMonth,
      });
      const periodNote = validMonth ? ` (${validMonth})` : '';
      recordSecurityEvent(
        'excel_exported',
        req.authUser!.username,
        `Downloaded School Store Excel report: ${tab}${periodNote}`,
        req.ip
      );
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(buffer);
    } catch (err) {
      console.error('Store Excel export error:', err);
      return res.status(500).json({
        status: 'error',
        message: 'Unable to generate School Store Excel report right now.',
      });
    }
  });

  // Explicit JSON 404 for unknown API routes before Vite / static SPA fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ status: 'error', message: 'API route not found.' });
  });

  // Safe Express error middleware so malformed JSON or unexpected errors never crash or return HTML stack traces
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }
    return res.status(400).json({ status: 'error', message: 'Invalid request.' });
  });

  // Initial sync on server startup: flush any persisted queued writes first, then pull latest from Google Sheets
  void (async () => {
    if (serverState.pendingSheetQueue && serverState.pendingSheetQueue.length > 0) {
      await drainSheetWriteQueue();
    }
    await pullFromAppsScript();
  })();

  // Automated background Google Sheets sync on the server (every 45s to avoid LockService contention with writes;
  // local edits already propagate instantly across connected devices via Server-Sent Events)
  setInterval(() => {
    if (serverState.appsScriptUrl && serverState.autoSyncEnabled) {
      void pullFromAppsScript();
    }
  }, 45000);

  // Never expose encrypted local database directory or chat/workspace upload attachments publicly
  app.use('/.sva-infirmary-data', (_req, res) => {
    res.status(404).end();
  });
  app.use('/assets/aistudio', (_req, res) => {
    res.status(404).end();
  });

  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    // Serve a WebSocket-free /@vite/client shim when HMR is disabled so browsers never hit unexposed port 24678
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.send(
        `export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay extends HTMLElement {}
`
      );
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get(/^\/assets\//, (_req, res) => {
      res.status(404).type('text/plain').send('Asset not found');
    });
    app.get('*', (req, res) => {
      if (/\.(js|mjs|css|map|png|jpg|jpeg|webp|svg|ico|woff2?|webmanifest|json)$/i.test(req.path)) {
        return res.status(404).type('text/plain').send('Not found');
      }
      return res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Saraswati Vidya Academy Infirmary Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

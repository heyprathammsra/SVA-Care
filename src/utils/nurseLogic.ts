import { stripRichFormatting } from './richText.ts';
import { computeSimilarSpellingScore } from './fuzzySearch.ts';

export interface StudentRecord {
  student_id: string;
  gr_number?: string;
  full_name: string;
  section: string;
  roll_number: string;
  active_status: 'Active' | 'Inactive';
  created_at: string;
  updated_at: string;
}

export type MedicineStatus = 'none' | 'given' | 'not_recorded';
export type VisitShiftPeriod = 'school_hours' | 'night';

export interface VisitPresetRecord {
  id: string;
  label: string;
  reason: string;
  observations: string;
  actionTaken: string;
  medicineStatus: 'none' | 'given';
  medicineName: string;
  dosage: string;
  dosageUnit: string;
  route: string;
  isCustom?: boolean;
  updated_at?: string;
}

export interface InfirmarySettings {
  school_hours_start: string; // HH:mm 24-hour (default "07:30")
  school_hours_end: string; // HH:mm 24-hour (default "15:30")
  custom_visit_presets?: VisitPresetRecord[];
  custom_dropdown_options?: Record<string, string[]>;
  updated_at?: string;
  presets_updated_at?: string;
  dropdown_options_updated_at?: string;
}

export const DEFAULT_INFIRMARY_SETTINGS: InfirmarySettings = {
  school_hours_start: '07:30',
  school_hours_end: '15:30',
  custom_visit_presets: [],
  custom_dropdown_options: {},
};

export const DEFAULT_CLINICAL_VISIT_PRESETS: VisitPresetRecord[] = [
  {
    id: 'abrasion',
    label: 'Playground Scrape',
    reason: 'Minor knee/elbow scrape during recess',
    observations: 'Minor skin scrape; cleaned, no active bleeding, vitals normal.',
    actionTaken: 'Cleaned wound with normal saline and antiseptic solution; applied sterile gauze dressing.',
    medicineStatus: 'none',
    medicineName: '',
    dosage: '',
    dosageUnit: 'ml',
    route: 'Topical / Cutaneous',
    isCustom: false,
  },
  {
    id: 'headache-ors',
    label: 'Headache + ORS',
    reason: 'Mild headache and fatigue after class period',
    observations: 'Afebrile (98.4°F), pulse normal. Mild dehydration suspected.',
    actionTaken: 'Provided oral rehydration (ORS 200 ml) and 20 minutes rest in infirmary.',
    medicineStatus: 'given',
    medicineName: 'ORS Electoral Solution',
    dosage: '200',
    dosageUnit: 'ml',
    route: 'Oral',
    isCustom: false,
  },
  {
    id: 'fever-pcm',
    label: 'Fever + Paracetamol',
    reason: 'Low-grade fever and throat irritation',
    observations: 'Oral temperature 100.1°F; mild pharyngeal redness.',
    actionTaken: 'Cold sponging performed; parent informed via school office and paracetamol administered per consent.',
    medicineStatus: 'given',
    medicineName: 'Paracetamol Suspension',
    dosage: '5',
    dosageUnit: 'ml',
    route: 'Oral',
    isCustom: false,
  },
  {
    id: 'stomach-rest',
    label: 'Stomach Ache + Rest',
    reason: 'Mild stomach discomfort after mid-day tiffin',
    observations: 'Abdomen soft, afebrile (98.2°F), no nausea.',
    actionTaken: 'Warm water given and rested in infirmary for 15 minutes.',
    medicineStatus: 'none',
    medicineName: '',
    dosage: '',
    dosageUnit: 'ml',
    route: 'Oral',
    isCustom: false,
  },
  {
    id: 'allergy-cetirizine',
    label: 'Dust Allergy + Cetirizine',
    reason: 'Allergic sneezing and nasal irritation',
    observations: 'Clear chest, SpO2 99%, mild nasal congestion.',
    actionTaken: 'Face washed with cool water; rested in ventilated infirmary.',
    medicineStatus: 'given',
    medicineName: 'Cetirizine Syrup',
    dosage: '2.5',
    dosageUnit: 'ml',
    route: 'Oral',
    isCustom: false,
  },
];

export function normalizeVisitPresets(raw: unknown): VisitPresetRecord[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      list = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  const seenIds = new Set<string>();
  const out: VisitPresetRecord[] = [];
  for (let idx = 0; idx < list.length && out.length < 50; idx++) {
    const item = list[idx] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;
    const label = String(item.label || '').trim().slice(0, 48);
    const reason = String(item.reason || '').trim().slice(0, 240);
    const actionTaken = String(item.actionTaken || item.action_taken || '').trim().slice(0, 300);
    if (!label || !reason || !actionTaken) continue;
    const rawId = String(item.id || '').trim().slice(0, 64);
    const id = rawId && !seenIds.has(rawId) ? rawId : `custom-${idx + 1}-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20)}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const medicineStatus: 'none' | 'given' = item.medicineStatus === 'given' ? 'given' : 'none';
    const medicineName = medicineStatus === 'given' ? String(item.medicineName || '').trim().slice(0, 120) : '';
    if (medicineStatus === 'given' && !medicineName) continue;
    out.push({
      id,
      label,
      reason,
      observations: String(item.observations || '').trim().slice(0, 300),
      actionTaken,
      medicineStatus,
      medicineName,
      dosage: medicineStatus === 'given' ? String(item.dosage || '').trim().slice(0, 40) : '',
      dosageUnit: medicineStatus === 'given' ? String(item.dosageUnit || 'ml').trim().slice(0, 30) || 'ml' : 'ml',
      route: String(item.route || 'Oral').trim().slice(0, 40) || 'Oral',
      isCustom: true,
      ...(item.updated_at ? { updated_at: String(item.updated_at).trim().slice(0, 40) } : {}),
    });
  }
  return out;
}

export function normalizeCustomDropdownOptions(raw: unknown): Record<string, string[]> {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return {};
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const out: Record<string, string[]> = {};
  const entries = Object.entries(obj as Record<string, unknown>);
  for (let i = 0; i < entries.length && i < 120; i++) {
    const [rawKey, rawList] = entries[i];
    const key = String(rawKey || '').trim().toLowerCase().slice(0, 80);
    if (!key || !Array.isArray(rawList)) continue;
    const seen = new Set<string>();
    const list: string[] = [];
    for (let j = 0; j < rawList.length && list.length < 80; j++) {
      const val = String(rawList[j] || '').replace(/\s+/g, ' ').trim().slice(0, 140);
      if (!val) continue;
      const lower = val.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      list.push(val);
    }
    if (list.length > 0) {
      out[key] = list;
    }
  }
  return out;
}

export function mergeCustomDropdownOptions(
  primaryRaw: unknown,
  secondaryRaw: unknown
): Record<string, string[]> {
  const a = normalizeCustomDropdownOptions(primaryRaw);
  const b = normalizeCustomDropdownOptions(secondaryRaw);
  const merged: Record<string, string[]> = {};
  const allKeys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of allKeys) {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const val of [...(a[key] || []), ...(b[key] || [])]) {
      const lower = val.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      list.push(val);
    }
    if (list.length > 0) {
      merged[key] = list;
    }
  }
  return merged;
}

export type ContainerPackUnit = 'ml' | 'uses' | 'g' | 'drops';
export type MedicineDeductMode = 'direct' | 'open_container' | 'whole_container';

export interface MedicineInventoryRecord {
  medicine_id: string;
  name: string;
  category: string;
  form_strength: string;
  unit: string;
  batch_number: string;
  expiry_date: string; // YYYY-MM-DD or ''
  current_stock: number;
  min_stock_alert: number;
  pack_size?: number; // Capacity per container (e.g., 60 ml bottle or 20 uses tube)
  pack_unit?: ContainerPackUnit; // Unit of pack_size & open_remaining
  open_remaining?: number; // Remaining ml/uses/g/drops in currently open container (0 or undefined = none open)
  notes?: string;
  updated_at: string;
}

export interface ItemInventoryRecord {
  item_id: string;
  name: string;
  category: string;
  unit: string;
  current_stock: number;
  min_stock_alert: number;
  notes?: string;
  updated_at: string;
}

export type StockTransactionReason = 'visit' | 'bill_restock' | 'adjustment' | 'menstrual';

export interface StockTransactionRecord {
  txn_id: string;
  target_type: 'medicine' | 'item';
  target_id: string;
  target_name: string;
  change_qty: number; // positive for additions, negative for deductions
  balance_after?: number;
  reason: StockTransactionReason;
  reference_id?: string;
  notes?: string;
  recorded_by: string;
  created_at: string;
}

export type BillCategory = 'Medicines' | 'Items' | 'Equipment' | 'Camp' | 'Other';
export type BillPaymentStatus = 'Recorded' | 'Paid' | 'Pending' | 'Reimbursed';

export interface BillRecord {
  bill_id: string;
  bill_number: string;
  vendor_name: string;
  bill_date: string; // YYYY-MM-DD
  category: BillCategory;
  total_amount: number;
  payment_status?: BillPaymentStatus;
  notes?: string;
  drive_file_id?: string;
  image_url?: string;
  image_data_url?: string; // Compressed local fallback preview if offline or Drive not yet updated
  recorded_by?: string;
  created_at: string;
}

export interface VisitMedicineLine {
  medicine_name: string;
  dosage: string;
  dosage_unit: string;
  route: string;
  medicine_id?: string;
  medicine_qty?: number;
  medicine_deduct_mode?: MedicineDeductMode;
  mark_container_finished?: boolean;
  save_pack_size?: { pack_size: number; pack_unit: ContainerPackUnit };
}

export interface VisitRecord {
  visit_id: string;
  student_id: string;
  student_name?: string;
  section?: string;
  class?: string;
  roll_number?: string;
  roll_no?: string;
  visit_datetime: string; // YYYY-MM-DDTHH:mm
  shift_period?: VisitShiftPeriod;
  shift_overridden?: boolean;
  reason: string;
  observations: string;
  action_taken: string;
  medicine_status: MedicineStatus;
  medicine_name: string; // Stored in Sheets as "None (No medicine given)", "Not recorded", or actual name
  medicine_id?: string;
  medicine_qty?: number;
  medicine_deduct_mode?: MedicineDeductMode;
  extra_medicines?: VisitMedicineLine[];
  item_id?: string;
  item_name?: string;
  item_qty?: number;
  dosage: string;
  dosage_unit: string;
  route: string;
  administration_time: string;
  notes: string;
  recorded_by: string;
  created_at: string;
  updated_at?: string;
}

export interface MeasurementRecord {
  measurement_id: string;
  student_id: string;
  measurement_date: string; // YYYY-MM-DD
  height_cm: number;
  weight_kg: number;
  hb_g_dl?: number;
  temperature?: string;
  skin_problem?: string;
  notes: string;
  updated_at: string;
}

export interface HealthProfileRecord {
  health_record_id: string;
  student_id: string;
  condition_or_note: string;
  status: 'Active' | 'Monitoring' | 'Resolved';
  date_recorded: string; // YYYY-MM-DD
  last_reviewed: string; // YYYY-MM-DD
}

export type DispatchStatus = 'in_transit' | 'arrived' | 'cancelled';

export interface WardenDispatchRecord {
  dispatch_id: string;
  student_id: string;
  student_name: string;
  section: string;
  roll_number: string;
  reason: string;
  notes?: string;
  dispatched_by: string;
  dispatched_at: string; // ISO datetime
  status: DispatchStatus;
  acknowledged_at?: string;
}

export interface AppUserRecord {
  username: string;
  password: string;
  role: 'nurse' | 'admin' | 'store';
  display_name?: string;
  badge_title?: string;
  active_status?: 'Active' | 'Inactive';
  updated_at?: string;
}

export interface DoctorVisitSession {
  doctor_visit_id: string;
  visit_date: string; // YYYY-MM-DD
  session_time?: string; // e.g., "10:00 AM – 12:30 PM"
  doctor_name: string;
  specialization?: string;
  campus_notes?: string;
  recorded_by?: string;
  created_at: string;
}

export interface DoctorVisitCase {
  case_id: string;
  doctor_visit_id: string;
  student_id: string;
  student_name?: string;
  section?: string;
  roll_number?: string;
  complaint: string;
  findings?: string;
  prescription_or_advice?: string;
  follow_up_needed?: boolean;
  notes?: string;
  recorded_by?: string;
  created_at: string;
}

export type OpdStatus = 'Referred' | 'Returned' | 'Follow-up';

export interface OpdImageAttachment {
  drive_file_id?: string;
  image_url?: string;
  image_data_url?: string; // Compressed image or base64 PDF/Word fallback preview
  label?: string;
  mime_type?: string; // e.g. 'image/jpeg', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  file_name?: string; // Original sanitized filename
}

export type AttachmentKind = 'image' | 'pdf' | 'word';

export const CLINICAL_ATTACHMENT_ALLOWED_MIMES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;

export const CLINICAL_ATTACHMENT_DATA_URL_REGEX =
  /^data:(image\/(?:jpeg|jpg|png|webp)|application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document);base64,([A-Za-z0-9+/=]+)$/i;

export function inferMimeTypeFromFileName(name: string | undefined): string | undefined {
  if (!name) return undefined;
  const lower = name.trim().toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return undefined;
}

export function getAttachmentMimeType(
  att: Partial<OpdImageAttachment> | null | undefined
): string | undefined {
  if (!att) return undefined;
  const explicit = typeof att.mime_type === 'string' ? att.mime_type.trim().toLowerCase() : '';
  if (explicit) return explicit;
  const dataUrl = typeof att.image_data_url === 'string' ? att.image_data_url.trim() : '';
  const dataMatch = dataUrl.match(/^data:([^;]+);base64,/i);
  if (dataMatch && dataMatch[1]) {
    return dataMatch[1].trim().toLowerCase();
  }
  return (
    inferMimeTypeFromFileName(att.file_name) ||
    inferMimeTypeFromFileName(att.label) ||
    inferMimeTypeFromFileName(att.image_url)
  );
}

export function getAttachmentKind(
  att: Partial<OpdImageAttachment> | null | undefined
): AttachmentKind {
  const mime = getAttachmentMimeType(att);
  if (mime === 'application/pdf') return 'pdf';
  if (
    mime === 'application/msword' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'word';
  }
  const candidateName = `${att?.file_name || ''} ${att?.label || ''}`.toLowerCase();
  if (/\.pdf\b/.test(candidateName)) return 'pdf';
  if (/\.docx?\b/.test(candidateName)) return 'word';
  return 'image';
}

export function getAttachmentExtension(
  att: Partial<OpdImageAttachment> | null | undefined
): 'pdf' | 'doc' | 'docx' | 'png' | 'webp' | 'jpg' {
  const mime = getAttachmentMimeType(att);
  if (mime === 'application/pdf') return 'pdf';
  if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (mime === 'application/msword') return 'doc';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  const nameLower = `${att?.file_name || ''} ${att?.label || ''}`.toLowerCase();
  if (nameLower.endsWith('.pdf')) return 'pdf';
  if (nameLower.endsWith('.docx')) return 'docx';
  if (nameLower.endsWith('.doc')) return 'doc';
  return 'jpg';
}

export function getAttachmentDisplayName(
  att: Partial<OpdImageAttachment> | null | undefined,
  index?: number
): string {
  const fileName = typeof att?.file_name === 'string' ? att.file_name.trim() : '';
  if (fileName) return fileName;
  const label = typeof att?.label === 'string' ? att.label.trim() : '';
  if (label) return label;
  const kind = getAttachmentKind(att);
  const num = typeof index === 'number' ? ` ${index + 1}` : '';
  if (kind === 'pdf') return `PDF Document${num}`;
  if (kind === 'word') return `Word Document${num}`;
  return `Page${num || ' 1'}`;
}

export function isValidClinicalAttachmentDataUrl(
  val: unknown,
  maxLength = 11_000_000
): val is string {
  if (typeof val !== 'string') return false;
  if (val.length === 0 || val.length > maxLength) return false;
  return CLINICAL_ATTACHMENT_DATA_URL_REGEX.test(val);
}

export interface OpdRecord {
  opd_id: string;
  student_id: string;
  student_name?: string;
  section?: string;
  roll_number?: string;
  referral_datetime: string; // YYYY-MM-DDTHH:mm
  hospital_or_clinic: string;
  doctor_name?: string;
  reason: string;
  escort_or_parent?: string;
  diagnosis_and_advice?: string;
  follow_up_date?: string; // YYYY-MM-DD
  status: OpdStatus;
  drive_file_id?: string;
  image_url?: string;
  image_data_url?: string; // Compressed local fallback preview
  images?: OpdImageAttachment[]; // Multiple OPD slip / prescription / report photos or PDF/Word docs
  notes?: string;
  recorded_by?: string;
  created_at: string;
}

/**
 * Returns the unified list of attachments for an OPD record, seamlessly
 * supporting both multi-file records (`images[]`) and legacy single-file records.
 */
export function getOpdImages(
  opd: Partial<OpdRecord> | null | undefined
): OpdImageAttachment[] {
  if (!opd) return [];
  if (Array.isArray(opd.images) && opd.images.length > 0) {
    return opd.images.filter(
      (img) => Boolean(img && (img.image_data_url || img.image_url || img.drive_file_id))
    );
  }
  if (opd.image_data_url || opd.image_url || opd.drive_file_id) {
    return [
      {
        drive_file_id: opd.drive_file_id,
        image_url: opd.image_url,
        image_data_url: opd.image_data_url,
      },
    ];
  }
  return [];
}

export type MedicalReportCategory =
  | 'Lab Test'
  | 'Prescription'
  | 'Scan / X-Ray'
  | 'Vaccination'
  | 'Specialist Note'
  | 'Discharge Summary'
  | 'Other';

export interface MedicalReportRecord {
  report_id: string;
  student_id: string;
  student_name?: string;
  section?: string;
  roll_number?: string;
  report_date: string; // YYYY-MM-DD
  report_title: string;
  category: MedicalReportCategory;
  hospital_or_lab?: string;
  doctor_name?: string;
  summary_notes?: string;
  drive_file_id?: string;
  image_url?: string;
  image_data_url?: string;
  images?: OpdImageAttachment[];
  recorded_by?: string;
  created_at: string;
  updated_at?: string;
}

export function getMedicalReportImages(
  report: Partial<MedicalReportRecord> | null | undefined
): OpdImageAttachment[] {
  if (!report) return [];
  if (Array.isArray(report.images) && report.images.length > 0) {
    return report.images.filter(
      (img) => Boolean(img && (img.image_data_url || img.image_url || img.drive_file_id))
    );
  }
  const driveIds = String(report.drive_file_id || '')
    .split(/[\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const imageUrls = String(report.image_url || '')
    .split(/[\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const count = Math.max(driveIds.length, imageUrls.length);
  if (count > 1) {
    return Array.from({ length: count }, (_, idx) => ({
      drive_file_id: driveIds[idx] || undefined,
      image_url: imageUrls[idx] || undefined,
      image_data_url: idx === 0 ? report.image_data_url : undefined,
    }));
  }
  if (report.image_data_url || imageUrls[0] || driveIds[0]) {
    return [
      {
        drive_file_id: driveIds[0] || undefined,
        image_url: imageUrls[0] || undefined,
        image_data_url: report.image_data_url,
      },
    ];
  }
  return [];
}

export interface MedicalCampRecord {
  camp_id: string;
  camp_title: string;
  camp_type: string; // e.g. Dental, Eye, General Health, Vaccination, ENT, Skin
  organizer?: string;
  camp_date: string; // YYYY-MM-DD
  target_classes?: string; // e.g. "All Classes" or "Sparkle, Twinkle"
  doctor_team?: string;
  summary?: string;
  recorded_by?: string;
  created_at: string;
}

export interface CampScreeningRecord {
  screening_id: string;
  camp_id: string;
  student_id: string;
  student_name?: string;
  section?: string;
  roll_number?: string;
  findings: string;
  referral_needed?: boolean;
  notes?: string;
  recorded_by?: string;
  created_at: string;
}

export type AnnualCheckupFitness = 'Fit' | 'Needs Follow-up' | 'Referred';

export interface AnnualCheckupRecord {
  checkup_id: string;
  academic_year: string; // e.g. "2026-27"
  student_id: string;
  student_name?: string;
  section?: string;
  roll_number?: string;
  checkup_date: string; // YYYY-MM-DD
  height_cm?: number;
  weight_kg?: number;
  bmi?: number;
  vision_left?: string;
  vision_right?: string;
  dental_status?: string;
  ent_notes?: string;
  blood_group?: string;
  hemoglobin?: string;
  general_fitness?: AnnualCheckupFitness;
  parent_referral?: boolean;
  doctor_remarks?: string;
  recorded_by?: string;
  created_at: string;
}

export interface MenstrualLogRecord {
  menstrual_id: string;
  student_id: string;
  student_name?: string;
  section?: string;
  roll_number?: string;
  cycle_start_date: string; // YYYY-MM-DD
  cycle_end_date?: string; // YYYY-MM-DD
  flow_or_pain_notes?: string;
  pads_issued?: number;
  item_id?: string;
  item_name?: string;
  irregular_flag?: boolean;
  private_notes?: string;
  recorded_by?: string;
  created_at: string;
}

export type HealthInsightsTimeframe = '7d' | '30d' | 'term' | 'all';

export interface FrequentVisitorInsight {
  student: StudentRecord;
  totalVisits: number;
  visitCount: number;
  doctorCaseCount: number;
  opdCount: number;
  lastVisitDate: string;
  topReasons: Array<{ label: string; count: number }>;
  recentReasons: string[];
}

export interface CommonIssueAffectedStudent {
  student: StudentRecord;
  count: number;
  lastDate: string;
  sampleReasons: string[];
}

export interface CommonIssueInsight {
  issueKey: string;
  label: string;
  totalCases: number;
  uniqueStudentCount: number;
  recent7dCount: number;
  classBreakdown: Array<{ section: string; count: number }>;
  affectedStudents: CommonIssueAffectedStudent[];
}

export interface NurseDatabase {
  students: StudentRecord[];
  visits: VisitRecord[];
  measurements: MeasurementRecord[];
  healthProfiles: HealthProfileRecord[];
  dispatches?: WardenDispatchRecord[];
  users?: AppUserRecord[];
  classes?: string[];
  medicines?: MedicineInventoryRecord[];
  items?: ItemInventoryRecord[];
  stockTransactions?: StockTransactionRecord[];
  bills?: BillRecord[];
  doctorVisits?: DoctorVisitSession[];
  doctorVisitCases?: DoctorVisitCase[];
  opdRecords?: OpdRecord[];
  medicalCamps?: MedicalCampRecord[];
  campScreenings?: CampScreeningRecord[];
  annualCheckups?: AnnualCheckupRecord[];
  menstrualLogs?: MenstrualLogRecord[];
  medicalReports?: MedicalReportRecord[];
  settings?: InfirmarySettings;
}

export interface VisitFormInput {
  student_id: string;
  visit_datetime: string;
  shift_period?: VisitShiftPeriod;
  shift_overridden?: boolean;
  reason: string;
  observations: string;
  action_taken: string;
  medicine_status: MedicineStatus;
  medicine_name: string;
  medicine_id?: string;
  medicine_qty?: number;
  medicine_deduct_mode?: MedicineDeductMode;
  mark_container_finished?: boolean;
  save_pack_size?: { pack_size: number; pack_unit: ContainerPackUnit };
  extra_medicines?: VisitMedicineLine[];
  item_id?: string;
  item_name?: string;
  item_qty?: number;
  dosage: string;
  dosage_unit: string;
  route: string;
  administration_time: string;
  notes: string;
  recorded_by: string;
}

export interface DailyLogEntry {
  visitNumber: number;
  visit: VisitRecord;
  student: StudentRecord;
  visitTimeFormatted: string;
  medicineSummary: string;
}

/**
 * Normalizes a 24-hour HH:mm string, including Google Sheets auto-parsed 1899 Date strings
 * (e.g. "Sat Dec 30 1899 08:00:00 GMT+0521 (...)"), leading-apostrophe plain text ("'08:00"),
 * and 12-hour AM/PM times, falling back cleanly if invalid.
 */
export function normalizeHHMM(raw: string | undefined | null, fallback: string): string {
  const clean = String(raw || '')
    .trim()
    .replace(/^'+/, '')
    .trim();
  if (!clean) return fallback;

  // 1. Direct 24-hour HH:mm or HH:mm:ss
  const direct = clean.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (direct) {
    const h = parseInt(direct[1], 10);
    const m = parseInt(direct[2], 10);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
    return fallback;
  }

  // 2. 12-hour format (e.g. "8:00 AM", "03:30 PM")
  const ampm = clean.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  if (ampm) {
    let h = parseInt(ampm[1], 10);
    const m = parseInt(ampm[2], 10);
    const mer = ampm[3].toUpperCase();
    if (h >= 1 && h <= 12 && m >= 0 && m <= 59) {
      if (mer === 'AM' && h === 12) h = 0;
      else if (mer === 'PM' && h < 12) h += 12;
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
    return fallback;
  }

  // 3. Google Sheets Date.toString() (e.g. "Sat Dec 30 1899 08:00:00 GMT+0521 (...)")
  // Extract the wall-clock HH:mm directly so Node/server UTC timezone never shifts school timings.
  const sheetDateClock = clean.match(/\b(\d{1,2}):(\d{2}):\d{2}\s+GMT/i);
  if (sheetDateClock) {
    const h = parseInt(sheetDateClock[1], 10);
    const m = parseInt(sheetDateClock[2], 10);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }

  // 4. Local ISO datetime string without UTC Z (e.g. "1899-12-30T08:00:00")
  const isoLocalClock = clean.match(/^\d{4}-\d{2}-\d{2}T(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (isoLocalClock) {
    const h = parseInt(isoLocalClock[1], 10);
    const m = parseInt(isoLocalClock[2], 10);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }

  return fallback;
}

/**
 * Parses decimal or fractional quantities (e.g. "0.5", "0.05", "1/2", "½", "1/4", "¼", "3/4", "1 1/2")
 * into a rounded non-negative decimal number (up to 3 decimal places), or null if invalid.
 */
export function parseFractionalQuantity(raw: string | number | undefined | null): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return Number(raw.toFixed(3));
  }
  const clean = String(raw || '')
    .trim()
    .replace(/^'+/, '')
    .replace(/¼/g, ' 1/4')
    .replace(/½/g, ' 1/2')
    .replace(/¾/g, ' 3/4')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return null;

  const mixed = clean.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) {
    const whole = parseInt(mixed[1], 10);
    const num = parseInt(mixed[2], 10);
    const den = parseInt(mixed[3], 10);
    if (den > 0) {
      return Number((whole + num / den).toFixed(3));
    }
    return null;
  }

  const frac = clean.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) {
    const num = parseInt(frac[1], 10);
    const den = parseInt(frac[2], 10);
    if (den > 0) {
      return Number((num / den).toFixed(3));
    }
    return null;
  }

  if (/^\d+(?:\.\d+)?$/.test(clean)) {
    const val = Number(clean);
    if (Number.isFinite(val) && val >= 0) {
      return Number(val.toFixed(3));
    }
  }
  return null;
}

export function formatHHMMTo12h(hhmm: string): string {
  const norm = normalizeHHMM(hhmm, '07:30');
  const [hStr, mStr] = norm.split(':');
  const h = parseInt(hStr, 10);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${suffix}`;
}

/**
 * Classifies a visit timestamp into 'school_hours' or 'night' using configurable school timings.
 * Default school hours: 07:30 to 15:30 (inclusive).
 */
export function classifyVisitShift(
  visitDatetime: string | undefined | null,
  settings?: Partial<InfirmarySettings> | null
): VisitShiftPeriod {
  const startStr = normalizeHHMM(settings?.school_hours_start, DEFAULT_INFIRMARY_SETTINGS.school_hours_start);
  const endStr = normalizeHHMM(settings?.school_hours_end, DEFAULT_INFIRMARY_SETTINGS.school_hours_end);
  const dt = String(visitDatetime || '').trim();
  const timeMatch = dt.match(/(?:T|\s)(\d{1,2}):(\d{2})/);
  if (!timeMatch) return 'school_hours';

  const visitMins = parseInt(timeMatch[1], 10) * 60 + parseInt(timeMatch[2], 10);
  const [sh, sm] = startStr.split(':').map(Number);
  const [eh, em] = endStr.split(':').map(Number);
  const startMins = sh * 60 + sm;
  const endMins = eh * 60 + em;

  if (startMins <= endMins) {
    return visitMins >= startMins && visitMins <= endMins ? 'school_hours' : 'night';
  }
  // Overnight range fallback
  return visitMins >= startMins || visitMins <= endMins ? 'school_hours' : 'night';
}

export function resolveVisitShiftPeriod(
  visit: Pick<VisitRecord, 'visit_datetime' | 'shift_period' | 'shift_overridden'>,
  settings?: Partial<InfirmarySettings> | null
): VisitShiftPeriod {
  if (visit.shift_overridden && (visit.shift_period === 'school_hours' || visit.shift_period === 'night')) {
    return visit.shift_period;
  }
  if (visit.shift_period === 'school_hours' || visit.shift_period === 'night') {
    return visit.shift_period;
  }
  return classifyVisitShift(visit.visit_datetime, settings);
}

export function formatShiftPeriodLabel(shift: VisitShiftPeriod, short = false): string {
  return shift === 'night' ? (short ? 'Night' : 'Night / After-Hours') : 'School Hours';
}

export function getStockStatus(currentStock: number, minStockAlert: number): 'out' | 'low' | 'ok' {
  const cur = Number(currentStock) || 0;
  const min = Math.max(0, Number(minStockAlert) || 0);
  if (cur <= 0) return 'out';
  if (min > 0 && cur <= min) return 'low';
  return 'ok';
}

export function getLocalIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getExpiryStatus(
  expiryDate: string | undefined | null,
  referenceDate: string = getLocalIsoDate()
): 'expired' | 'expiring_soon' | 'valid' | 'none' {
  const clean = String(expiryDate || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return 'none';
  const refTime = new Date(`${referenceDate}T00:00:00Z`).getTime();
  const expTime = new Date(`${clean}T00:00:00Z`).getTime();
  if (Number.isNaN(refTime) || Number.isNaN(expTime)) return 'none';
  const diffDays = Math.floor((expTime - refTime) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return 'expired';
  if (diffDays <= 45) return 'expiring_soon';
  return 'valid';
}

export function calculateBmi(
  heightCm?: number | string | null,
  weightKg?: number | string | null
): number | undefined {
  const h = Number(heightCm);
  const w = Number(weightKg);
  if (!Number.isFinite(h) || !Number.isFinite(w) || h <= 0 || w <= 0) return undefined;
  const hMeters = h / 100;
  return Number((w / (hMeters * hMeters)).toFixed(1));
}

export function getCurrentAcademicYear(referenceDate: string = getLocalIsoDate()): string {
  const clean = String(referenceDate || '').slice(0, 10);
  const parts = clean.split('-');
  const year = parseInt(parts[0] || '', 10) || new Date().getFullYear();
  const month = parseInt(parts[1] || '', 10) || new Date().getMonth() + 1;
  // Indian academic session runs April -> March
  const startYear = month >= 4 ? year : year - 1;
  const endTwoDigit = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endTwoDigit}`;
}

/**
 * Formats a student's full name into clean Title Case where the first letter of
 * each word is capitalized and the remaining letters are lowercase
 * (e.g. "KANISHKA VILAS BANSODE" -> "Kanishka Vilas Bansode").
 */
export function formatStudentName(rawName: unknown): string {
  const trimmed = String(rawName ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!trimmed) return '';
  if (/^[=+@-]/.test(trimmed)) return trimmed;
  return trimmed
    .toLowerCase()
    .replace(/(^|[\s.'\-(/])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

/**
 * Generates a permanent internal ID (never using spreadsheet row numbers).
 */
export function generatePermanentId(
  prefix:
    | 'STU'
    | 'VIS'
    | 'MSR'
    | 'HPR'
    | 'DSP'
    | 'MED'
    | 'ITM'
    | 'TXN'
    | 'BIL'
    | 'DOC'
    | 'DC'
    | 'OPD'
    | 'CMP'
    | 'SCR'
    | 'CHK'
    | 'MNS'
    | 'RPT',
  existingIds: string[],
  year: number = 2026
): string {
  const pattern = new RegExp(`^${prefix}-${year}-(\\d+)$`);
  let maxSeq = 0;
  for (const id of existingIds) {
    const match = id.match(pattern);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!Number.isNaN(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }
  const nextSeq = String(maxSeq + 1).padStart(4, '0');
  return `${prefix}-${year}-${nextSeq}`;
}

/**
 * Fast, forgiving student search by full name, section, roll number, or permanent ID.
 */
export function searchStudents(
  students: StudentRecord[],
  query: string,
  sectionFilter: string = 'ALL'
): StudentRecord[] {
  const normalizedFilter = sectionFilter.trim();
  const activePool = students.filter((s) =>
    normalizedFilter === 'ALL' || !normalizedFilter
      ? true
      : s.section.toLowerCase() === normalizedFilter.toLowerCase()
  );

  const SECTION_ORDER: Record<string, number> = {
    sparkle: 1,
    twinkle: 2,
    topaz: 3,
    jade: 4,
    garnet: 5,
    emerald: 6,
    ruby: 7,
    diamond: 8,
  };

  const q = query.trim().toLowerCase();
  if (!q) {
    return [...activePool].sort((a, b) => {
      const orderA = SECTION_ORDER[normalizeSectionName(a.section).toLowerCase()] ?? 99;
      const orderB = SECTION_ORDER[normalizeSectionName(b.section).toLowerCase()] ?? 99;
      if (orderA !== orderB) return orderA - orderB;
      const secCmp = a.section.localeCompare(b.section);
      if (secCmp !== 0) return secCmp;
      const rollA = parseInt(a.roll_number, 10);
      const rollB = parseInt(b.roll_number, 10);
      if (!Number.isNaN(rollA) && !Number.isNaN(rollB) && rollA !== rollB) {
        return rollA - rollB;
      }
      return a.full_name.localeCompare(b.full_name);
    });
  }

  const tokens = q.split(/\s+/).filter(Boolean);

  return activePool
    .map((student) => {
      const nameLower = student.full_name.toLowerCase();
      const sectionLower = student.section.toLowerCase();
      const rollLower = student.roll_number.toLowerCase();
      const rollNumeric = String(parseInt(student.roll_number, 10));
      const idLower = student.student_id.toLowerCase();
      const grLower = (student.gr_number || '').trim().toLowerCase();
      const textCombined = `${nameLower} ${sectionLower} ${rollLower} ${rollNumeric} ${grLower} ${idLower}`;

      let fuzzyTokenBonus = 0;
      const matchesAll = tokens.every((tok) => {
        if (/^\d{1,2}$/.test(tok)) {
          const tokNum = String(parseInt(tok, 10));
          return (
            rollLower === tok ||
            rollNumeric === tokNum ||
            rollLower.includes(tok) ||
            (grLower !== '' && grLower === tok)
          );
        }
        if (textCombined.includes(tok)) return true;
        const sim = Math.max(
          computeSimilarSpellingScore(tok, nameLower),
          computeSimilarSpellingScore(tok, sectionLower)
        );
        if (sim > 0) {
          fuzzyTokenBonus += Math.round(sim * 0.45);
          return true;
        }
        return false;
      });
      if (!matchesAll) return null;

      let score = fuzzyTokenBonus;
      const qNum = /^\d{1,2}$/.test(q) ? String(parseInt(q, 10)) : '';
      if (grLower && grLower === q) score += 220;
      else if (grLower && grLower.startsWith(q)) score += 120;
      if (rollLower === q || (qNum && rollNumeric === qNum)) score += 200;
      else if (rollLower.startsWith(q)) score += 100;
      if (nameLower.startsWith(q)) score += 80;
      if (sectionLower === q) score += 70;
      if (nameLower.includes(q)) score += 40;
      if (sectionLower.includes(q)) score += 30;

      return { student, score };
    })
    .filter((item): item is { student: StudentRecord; score: number } => item !== null)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const rollA = parseInt(a.student.roll_number, 10);
      const rollB = parseInt(b.student.roll_number, 10);
      if (!Number.isNaN(rollA) && !Number.isNaN(rollB) && rollA !== rollB) {
        return rollA - rollB;
      }
      return a.student.full_name.localeCompare(b.student.full_name);
    })
    .map((item) => item.student);
}

/**
 * Formats a single medicine line into a readable string (e.g. "Paracetamol Suspension 5 ml (Oral)").
 */
export function formatSingleMedicineLine(
  line: Pick<VisitMedicineLine, 'medicine_name' | 'dosage' | 'dosage_unit' | 'route'>
): string {
  const baseName = (line.medicine_name || '').trim() || 'Medicine given';
  const cleanDose = normalizeDosageString(line.dosage);
  const dosePart = cleanDose
    ? `${cleanDose}${(line.dosage_unit || '').trim() ? ' ' + line.dosage_unit.trim() : ''}`
    : '';
  const routePart = (line.route || '').trim() ? `(${line.route.trim()})` : '';
  return [baseName, dosePart, routePart].filter(Boolean).join(' ');
}

/**
 * Combines a primary medicine line and optional extra medicines into unified storage fields
 * (`medicine_name`, `dosage`, `dosage_unit`, `route`, `extra_medicines`) so multi-medicine visits
 * display and sync cleanly to Google Sheets, PDFs, and Excel while preserving individual stock deductions.
 */
export function combineMedicineLinesForStorage(
  primary: VisitMedicineLine,
  extraMedicines?: VisitMedicineLine[]
): {
  medicine_name: string;
  dosage: string;
  dosage_unit: string;
  route: string;
  extra_medicines?: VisitMedicineLine[];
} {
  const validExtras = (extraMedicines || []).filter(
    (m) => stripRichFormatting(m.medicine_name || '').trim().length > 0
  );
  if (validExtras.length === 0) {
    return {
      medicine_name: primary.medicine_name.trim(),
      dosage: primary.dosage.trim(),
      dosage_unit: primary.dosage_unit.trim(),
      route: primary.route.trim(),
      extra_medicines: undefined,
    };
  }

  const allLines: VisitMedicineLine[] = [
    {
      ...primary,
      medicine_name: primary.medicine_name.trim(),
      dosage: primary.dosage.trim(),
      dosage_unit: primary.dosage_unit.trim(),
      route: primary.route.trim(),
    },
    ...validExtras.map((m) => ({
      ...m,
      medicine_name: m.medicine_name.trim(),
      dosage: (m.dosage || '').trim(),
      dosage_unit: (m.dosage_unit || '').trim(),
      route: (m.route || '').trim(),
    })),
  ];

  const combinedName = allLines.map((l) => formatSingleMedicineLine(l)).join(' + ');
  const combinedDosage = allLines
    .map((l) => {
      const cleanDose = normalizeDosageString(l.dosage);
      if (!cleanDose) return '';
      return `${cleanDose}${l.dosage_unit ? ' ' + l.dosage_unit : ''}`;
    })
    .filter(Boolean)
    .join(' + ');
  const distinctRoutes = Array.from(
    new Set(allLines.map((l) => l.route).filter(Boolean))
  );

  return {
    medicine_name: combinedName,
    dosage: combinedDosage,
    dosage_unit: '',
    route: distinctRoutes.join(' + '),
    extra_medicines: validExtras,
  };
}

/**
 * Formats medication summary so "No medicine given" and "Not recorded" are explicitly distinguished,
 * and multi-medicine visits render without duplicate dosage/route suffixes.
 */
export function formatMedicineDisplay(
  visit: Pick<
    VisitRecord,
    | 'medicine_status'
    | 'medicine_name'
    | 'dosage'
    | 'dosage_unit'
    | 'route'
    | 'administration_time'
    | 'extra_medicines'
  >
): string {
  const rawName = (visit.medicine_name || '').trim();
  const rawLower = rawName.toLowerCase();

  if (
    visit.medicine_status === 'none' ||
    rawLower === 'none (no medicine given)' ||
    rawLower === 'no medicine given' ||
    rawLower === 'none'
  ) {
    return 'No medicine given';
  }
  if (visit.medicine_status === 'not_recorded' || rawLower === 'not recorded') {
    return 'Not recorded';
  }
  if (!visit.medicine_status && !rawName) {
    return 'No medicine given';
  }

  // If this visit has already-combined multi-medicine summary in medicine_name (e.g. "Med A 5 ml (Oral) + Med B 200 ml (Oral)")
  if (rawName.includes(' + ') && (rawName.includes('(') || (visit.dosage || '').includes(' + '))) {
    return rawName;
  }

  // If extra_medicines array is present on an uncombined record, format each line and join with " + "
  if (Array.isArray(visit.extra_medicines) && visit.extra_medicines.length > 0) {
    const validExtras = visit.extra_medicines.filter((m) => (m.medicine_name || '').trim().length > 0);
    if (validExtras.length > 0) {
      const primaryFormatted = formatSingleMedicineLine({
        medicine_name: rawName,
        dosage: visit.dosage,
        dosage_unit: visit.dosage_unit,
        route: visit.route,
      });
      const extrasFormatted = validExtras.map((m) => formatSingleMedicineLine(m));
      return [primaryFormatted, ...extrasFormatted].join(' + ');
    }
  }

  return formatSingleMedicineLine({
    medicine_name: rawName,
    dosage: visit.dosage,
    dosage_unit: visit.dosage_unit,
    route: visit.route,
  });
}

/**
 * Validates visit form input before saving.
 */
export function validateVisitInput(input: VisitFormInput): {
  valid: boolean;
  errors: Record<string, string>;
} {
  const errors: Record<string, string> = {};

  if (!input.student_id || !input.student_id.trim()) {
    errors.student_id = 'Please select a student.';
  }
  if (!input.visit_datetime || !input.visit_datetime.trim()) {
    errors.visit_datetime = 'Visit date and time are required.';
  }
  if (!input.reason || !stripRichFormatting(input.reason).trim()) {
    errors.reason = 'Reason for visit or health concern is required.';
  }
  if (!input.action_taken || !stripRichFormatting(input.action_taken).trim()) {
    errors.action_taken = 'Care provided or action taken is required.';
  }
  if (input.medicine_status === 'given' && !stripRichFormatting(input.medicine_name).trim()) {
    errors.medicine_name = 'Please enter the medication name, or select "None Given".';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Detects accidental duplicate visit submissions within a short window (default 90 seconds)
 * for the same student, same reason, and same action taken.
 */
export function isDuplicateVisitSubmission(
  existingVisits: VisitRecord[],
  candidate: VisitFormInput,
  nowIso: string = new Date().toISOString(),
  windowSeconds: number = 90
): boolean {
  const nowMs = new Date(nowIso).getTime();
  return existingVisits.some((v) => {
    if (v.student_id !== candidate.student_id) return false;
    if (
      stripRichFormatting(v.reason).trim().toLowerCase() !==
      stripRichFormatting(candidate.reason).trim().toLowerCase()
    )
      return false;
    if (
      stripRichFormatting(v.action_taken).trim().toLowerCase() !==
      stripRichFormatting(candidate.action_taken).trim().toLowerCase()
    )
      return false;
    if (v.visit_datetime === candidate.visit_datetime) {
      const createdMs = new Date(v.created_at).getTime();
      if (!Number.isNaN(nowMs) && !Number.isNaN(createdMs)) {
        return Math.abs(nowMs - createdMs) <= windowSeconds * 1000;
      }
      return true;
    }
    return false;
  });
}

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

/**
 * Normalizes datetime strings, including Google Sheets Date.toString() outputs
 * like "Sun Oct 18 2026 08:45:00 GMT+0530 (...)" into "YYYY-MM-DDTHH:mm".
 */
export function normalizeDatetimeString(raw: string, fallback: string = ''): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return fallback;

  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}T${isoMatch[2]}`;
  }

  const dateOnlyMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (dateOnlyMatch) {
    return `${dateOnlyMatch[1]}T09:00`;
  }

  const gsMatch = trimmed.match(
    /^[A-Za-z]{3}\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})\s+(\d{2}):(\d{2})/
  );
  if (gsMatch) {
    const month = MONTH_MAP[gsMatch[1].toLowerCase()];
    if (month) {
      const day = gsMatch[2].padStart(2, '0');
      const year = gsMatch[3];
      return `${year}-${month}-${day}T${gsMatch[4]}:${gsMatch[5]}`;
    }
  }

  return trimmed;
}

/**
 * Normalizes date-only strings, including Google Sheets Date.toString() outputs
 * like "Mon Oct 05 2026 00:00:00 GMT+0530 (...)" into "YYYY-MM-DD".
 */
export function normalizeDateOnlyString(raw: string, fallback: string = ''): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return fallback;

  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) {
    return isoMatch[1];
  }

  const gsMatch = trimmed.match(/^[A-Za-z]{3}\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})/);
  if (gsMatch) {
    const month = MONTH_MAP[gsMatch[1].toLowerCase()];
    if (month) {
      const day = gsMatch[2].padStart(2, '0');
      const year = gsMatch[3];
      return `${year}-${month}-${day}`;
    }
  }

  return trimmed;
}

/**
 * Normalizes time-only strings, including Google Sheets 1899 epoch Date.toString() outputs
 * like "Sat Dec 30 1899 09:40:00 GMT+0521 (...)" into "09:40 AM".
 */
export function normalizeTimeOnlyString(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';

  const gsMatch = trimmed.match(
    /^[A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{4}\s+(\d{2}):(\d{2})/
  );
  if (gsMatch) {
    const h = parseInt(gsMatch[1], 10);
    const mStr = gsMatch[2];
    if (!Number.isNaN(h)) {
      const period = h >= 12 ? 'PM' : 'AM';
      const h12 = h % 12 === 0 ? 12 : h % 12;
      return `${String(h12).padStart(2, '0')}:${mStr} ${period}`;
    }
  }

  return trimmed;
}

/**
 * Detects undecryptable legacy AES placeholder strings or raw ciphertext prefixes.
 */
export function isUnreadableEncryptedPlaceholder(raw: unknown): boolean {
  const clean = String(raw || '').trim();
  if (!clean) return false;
  return /^(?:\[encrypted\s+(?:record|data)\b|enc:v\d+:)/i.test(clean);
}

/**
 * Detects an orphaned legacy visit whose primary reason was permanently lost due to an old
 * ephemeral container key and carries no readable clinical observations, medicine, or notes.
 */
export function isOrphanedEncryptedVisit(visit: Partial<VisitRecord>): boolean {
  if (!isUnreadableEncryptedPlaceholder(visit.reason)) return false;
  const obs = String(visit.observations || '').trim();
  const notes = String(visit.notes || '').trim();
  const med = String(visit.medicine_name || '').trim().toLowerCase();
  const hasReadableObs = Boolean(obs) && !isUnreadableEncryptedPlaceholder(obs);
  const hasReadableNotes = Boolean(notes) && !isUnreadableEncryptedPlaceholder(notes);
  const hasGivenMed =
    visit.medicine_status === 'given' &&
    Boolean(med) &&
    med !== 'none (no medicine given)' &&
    med !== 'no medicine given' &&
    med !== 'none' &&
    !isUnreadableEncryptedPlaceholder(med);
  return !hasReadableObs && !hasReadableNotes && !hasGivenMed;
}

function extractCorruptedSheetMonthDay(trimmed: string): { month: number; day: number } | null {
  const gsMatch = trimmed.match(
    /^[A-Za-z]{3}\s+([A-Za-z]{3})\s+(\d{1,2})\s+\d{4}\s+00:00:00\s+GMT/i
  );
  if (gsMatch) {
    const mStr = MONTH_MAP[gsMatch[1].toLowerCase()];
    if (mStr) {
      return { month: parseInt(mStr, 10), day: parseInt(gsMatch[2], 10) };
    }
  }
  const isoMatch = trimmed.match(/^\d{4}-(\d{2})-(\d{2})T00:00:00(?:\.000)?Z?$/);
  if (isoMatch) {
    return { month: parseInt(isoMatch[1], 10), day: parseInt(isoMatch[2], 10) };
  }
  return null;
}

/**
 * Recovers dosage strings that Google Sheets accidentally auto-parsed into Date objects
 * (e.g. "1/2" -> "Sun Feb 01 2026 00:00:00 GMT+0530", "1/5" -> "Fri May 01 2026 ...").
 * Also strips leading plain-text escape apostrophes.
 */
export function normalizeDosageString(raw: unknown): string {
  const trimmed = String(raw ?? '').trim().replace(/^'+/, '').trim();
  if (!trimmed) return '';

  const md = extractCorruptedSheetMonthDay(trimmed);
  if (md) {
    const { month, day } = md;
    if ((month === 1 && day === 2) || (month === 2 && day === 1)) return '1/2';
    if ((month === 1 && day === 4) || (month === 4 && day === 1)) return '1/4';
    if ((month === 3 && day === 4) || (month === 4 && day === 3)) return '3/4';
    if ((month === 1 && day === 3) || (month === 3 && day === 1)) return '1/3';
    if ((month === 2 && day === 3) || (month === 3 && day === 2)) return '2/3';
    // Fallback to day/month fraction (e.g. India DD/MM: May 01 -> 1/5)
    return `${day}/${month}`;
  }

  return trimmed;
}

/**
 * Recovers slash-formatted clinical strings like vision ("6/6", "6/9") that Google Sheets
 * may auto-convert into a Date object, and strips any leading plain-text apostrophe.
 */
export function normalizeSlashTextString(raw: unknown): string {
  const trimmed = String(raw ?? '').trim().replace(/^'+/, '').trim();
  if (!trimmed) return '';

  const md = extractCorruptedSheetMonthDay(trimmed);
  if (md) {
    return `${md.month}/${md.day}`;
  }

  return trimmed;
}

/**
 * Extracts YYYY-MM-DD from an ISO, datetime-local, or Google Sheets Date string.
 */
export function extractDatePart(datetimeStr: string): string {
  if (!datetimeStr) return '';
  const normalized = normalizeDatetimeString(datetimeStr);
  return normalized.slice(0, 10);
}

/**
 * Formats HH:mm from YYYY-MM-DDTHH:mm (or Google Sheets Date string) into readable 12-hour time.
 */
export function formatTimeFromDatetime(datetimeStr: string): string {
  if (!datetimeStr) return '';
  const normalized = normalizeDatetimeString(datetimeStr);
  if (normalized.length < 16) return datetimeStr;
  const timePart = normalized.slice(11, 16);
  const [hStr, mStr] = timePart.split(':');
  const h = parseInt(hStr, 10);
  if (Number.isNaN(h)) return timePart;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${mStr} ${period}`;
}

/**
 * Builds the chronological Daily Visit Log for a selected YYYY-MM-DD date.
 */
export function getDailyVisitLog(
  visits: VisitRecord[],
  students: StudentRecord[],
  selectedDate: string
): DailyLogEntry[] {
  const studentMap = new Map<string, StudentRecord>();
  for (const s of students) {
    studentMap.set(s.student_id, s);
  }

  const matching = visits
    .filter((v) => extractDatePart(v.visit_datetime) === selectedDate)
    .sort((a, b) => a.visit_datetime.localeCompare(b.visit_datetime));

  return matching.map((visit, index) => {
    const student: StudentRecord = studentMap.get(visit.student_id) ?? {
      student_id: visit.student_id,
      full_name: formatStudentName(visit.student_name) || 'Student Record Not Found',
      section: visit.section || visit.class || 'Unassigned',
      roll_number: visit.roll_number || visit.roll_no || '-',
      active_status: 'Active',
      created_at: visit.created_at,
      updated_at: visit.created_at,
    };

    return {
      visitNumber: index + 1,
      visit,
      student,
      visitTimeFormatted: formatTimeFromDatetime(visit.visit_datetime),
      medicineSummary: formatMedicineDisplay(visit),
    };
  });
}

/**
 * Retrieves a student's complete visit history, newest first, optionally filtered by date range.
 */
export function getStudentVisitHistory(
  visits: VisitRecord[],
  studentId: string,
  startDateOrRange?: string | { startDate?: string; endDate?: string },
  endDateArg?: string
): VisitRecord[] {
  const startDate =
    typeof startDateOrRange === 'object' && startDateOrRange !== null
      ? startDateOrRange.startDate
      : startDateOrRange;
  const endDate =
    typeof startDateOrRange === 'object' && startDateOrRange !== null
      ? startDateOrRange.endDate
      : endDateArg;

  return visits
    .filter((v) => {
      if (v.student_id !== studentId) return false;
      const d = extractDatePart(v.visit_datetime);
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      return true;
    })
    .sort((a, b) => {
      const dtCmp = b.visit_datetime.localeCompare(a.visit_datetime);
      if (dtCmp !== 0) return dtCmp;
      return b.created_at.localeCompare(a.created_at);
    });
}

/**
 * Retrieves a student's height & weight history sorted newest first without overwriting old measurements.
 */
export function getStudentMeasurements(
  measurements: MeasurementRecord[],
  studentId: string
): MeasurementRecord[] {
  return measurements
    .filter((m) => m.student_id === studentId)
    .sort((a, b) => {
      const dateCmp = b.measurement_date.localeCompare(a.measurement_date);
      if (dateCmp !== 0) return dateCmp;
      return b.updated_at.localeCompare(a.updated_at);
    });
}

/**
 * Parses CSV or TSV student rows pasted from Excel/Google Sheets into normalized database records.
 * Supports both:
 * 1) Class teacher lists ("6 SPARKLE • CLASS TEACHER LIST" + "Roll No.,Student Name")
 * 2) Standard multi-column sheets ("Full Name,Section,Roll Number,Height_cm,Weight_kg,Health_Note")
 */
export function parseStudentImportText(
  rawText: string,
  existingStudents: StudentRecord[],
  existingMeasurements: MeasurementRecord[] = [],
  existingProfiles: HealthProfileRecord[] = [],
  todayDate: string = '2026-10-17',
  defaultSection: string = 'Sparkle'
): {
  newStudents: StudentRecord[];
  newMeasurements: MeasurementRecord[];
  newHealthProfiles: HealthProfileRecord[];
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { newStudents: [], newMeasurements: [], newHealthProfiles: [] };
  }

  const newStudents: StudentRecord[] = [];
  const newMeasurements: MeasurementRecord[] = [];
  const newHealthProfiles: HealthProfileRecord[] = [];

  const allStudentIds = existingStudents.map((s) => s.student_id);
  const allMeasurementIds = [
    ...existingMeasurements.map((m) => m.measurement_id),
    ...Array.from(PURGED_TEST_MEASUREMENT_IDS),
  ];
  const allProfileIds = [
    ...existingProfiles.map((p) => p.health_record_id),
    ...Array.from(PURGED_TEST_HEALTH_PROFILE_IDS),
  ];

  let detectedSection = normalizeSectionName(defaultSection);
  let rollFirstMode = false;

  for (const line of lines) {
    const cleanLine = line.replace(/,+$/g, '').trim();
    if (!cleanLine) continue;

    // Ignore footer notes
    if (cleanLine.toLowerCase().startsWith('note:')) continue;

    // Detect section banner line like "SPARKLE • CLASS TEACHER LIST" or "6 SPARKLE • CLASS TEACHER LIST"
    if (cleanLine.includes('•') || cleanLine.toLowerCase().includes('class teacher list')) {
      const partBeforeBullet = cleanLine.split('•')[0].trim();
      if (partBeforeBullet) {
        detectedSection = normalizeSectionName(partBeforeBullet);
      }
      continue;
    }

    const delimiter = line.includes('\t') ? '\t' : ',';
    const cols = line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ''));

    // Check if header line
    const firstColLower = (cols[0] || '').toLowerCase();
    const secondColLower = (cols[1] || '').toLowerCase();
    if (
      firstColLower.includes('roll') &&
      (secondColLower.includes('name') || secondColLower.includes('student'))
    ) {
      rollFirstMode = true;
      continue;
    }
    if (
      firstColLower.includes('name') ||
      secondColLower.includes('section') ||
      firstColLower === 'student_id' ||
      firstColLower === 'gr_number' ||
      firstColLower === 'gr number' ||
      firstColLower === 'gr no'
    ) {
      rollFirstMode = false;
      continue;
    }

    if (cols.length < 2) continue;

    let fullName = '';
    let section = detectedSection;
    let rollNumber = '';
    let heightCm = NaN;
    let weightKg = NaN;
    let conditionNote = '';

    // Auto-detect if col[0] is a numeric roll number like "01" and col[1] is a name
    const col0IsRoll = /^\d{1,3}$/.test(cols[0]) && /[a-zA-Z]/.test(cols[1]);

    if (rollFirstMode || col0IsRoll) {
      rollNumber = cols[0].padStart(2, '0');
      fullName = cols[1] || '';
      if (cols[2] && /[a-zA-Z]/.test(cols[2])) {
        section = cols[2];
      }
    } else {
      fullName = cols[0] || '';
      section = cols[1] || detectedSection;
      rollNumber = (cols[2] || String(existingStudents.length + newStudents.length + 1)).padStart(
        2,
        '0'
      );
      heightCm = cols[3] ? parseFloat(cols[3]) : NaN;
      weightKg = cols[4] ? parseFloat(cols[4]) : NaN;
      conditionNote = cols[5] || '';
    }

    section = normalizeSectionName(section);
    fullName = formatStudentName(fullName);
    if (!fullName) continue;

    const alreadyExists = [...existingStudents, ...newStudents].some(
      (s) =>
        s.full_name.toLowerCase() === fullName.toLowerCase() &&
        normalizeSectionName(s.section).toLowerCase() === section.toLowerCase() &&
        s.roll_number.toLowerCase() === rollNumber.toLowerCase()
    );
    if (alreadyExists) continue;

    const studentId = generatePermanentId('STU', allStudentIds);
    allStudentIds.push(studentId);

    const nowIso = `${todayDate}T09:00:00.000Z`;
    newStudents.push({
      student_id: studentId,
      full_name: fullName,
      section,
      roll_number: rollNumber,
      active_status: 'Active',
      created_at: nowIso,
      updated_at: nowIso,
    });

    if (!Number.isNaN(heightCm) && !Number.isNaN(weightKg) && heightCm > 0 && weightKg > 0) {
      const mId = generatePermanentId('MSR', allMeasurementIds);
      allMeasurementIds.push(mId);
      newMeasurements.push({
        measurement_id: mId,
        student_id: studentId,
        measurement_date: todayDate,
        height_cm: heightCm,
        weight_kg: weightKg,
        notes: 'Initial health check record',
        updated_at: nowIso,
      });
    }

    if (
      conditionNote &&
      conditionNote.toLowerCase() !== 'none' &&
      conditionNote.toLowerCase() !== 'nil'
    ) {
      const hId = generatePermanentId('HPR', allProfileIds);
      allProfileIds.push(hId);
      newHealthProfiles.push({
        health_record_id: hId,
        student_id: studentId,
        condition_or_note: conditionNote,
        status: 'Active',
        date_recorded: todayDate,
        last_reviewed: todayDate,
      });
    }
  }

  return { newStudents, newMeasurements, newHealthProfiles };
}

export const PURGED_TEST_VISIT_IDS = new Set<string>([
  'VIS-2026-0001',
  'VIS-2026-0002',
  'VIS-2026-0003',
  'VIS-2026-0004',
  'VIS-2026-0005',
  'VIS-2026-0006',
  'VIS-2026-0007',
  'VIS-2026-0008',
  'VIS-2026-0009',
  'VIS-2026-0010',
  'VIS-2026-0011',
  'VIS-2026-0012',
  'VIS-2026-0013',
  'VIS-2026-0014',
  'VIS-2026-0015',
  'VIS-2026-0016',
  'VIS-2026-0017',
  'VIS-2026-0018',
  'VIS-2026-0019',
  // Test & early demo entries permanently removed from official reports
  'VIS-2026-0020',
  'VIS-2026-0021',
  'VIS-2026-0022',
  'VIS-2026-0023',
  'VIS-2026-0024',
  'VIS-2026-0025',
  'VIS-2026-0026',
  'VIS-2026-0027',
  'VIS-2026-0028',
  'VIS-2026-0029',
  'VIS-2026-0030',
  'VIS-2026-0032',
  'VIS-2026-0033',
  'VIS-2026-0035',
  'VIS-2026-0158',
  'VIS-2026-0159',
  'VIS-2026-0160',
  'VIS-2026-0161',
  'VIS-2026-0162',
  'VIS-2026-0163',
  'VIS-2026-0164',
  'VIS-2026-0165',
  'VIS-2026-0166',
  'VIS-2026-0167',
  'VIS-2026-0168',
  'VIS-2026-0169',
  'VIS-2026-0170',
  'VIS-2026-0171',
  'VIS-2026-0172',
  'VIS-2026-0173',
  'VIS-2026-0174',
  'VIS-2026-0196',
  // Incorrect 25 Nov photo-upload batch permanently removed (new corrected uploads get fresh IDs >= VIS-2026-0197)
  'VIS-2026-0087',
  'VIS-2026-0093',
  'VIS-2026-0094',
  'VIS-2026-0095',
  'VIS-2026-0121',
  'VIS-2026-0122',
  'VIS-2026-0123',
  'VIS-2026-0124',
  'VIS-2026-0125',
  'VIS-2026-0126',
  'VIS-2026-0127',
  'VIS-2026-0128',
  'VIS-2026-0129',
  'VIS-2026-0130',
  'VIS-2026-0131',
  'VIS-2026-0132',
  'VIS-2026-0133',
  'VIS-2026-0134',
  'VIS-2026-0135',
  'VIS-2026-0136',
  'VIS-2026-0137',
  'VIS-2026-0138',
  'VIS-2026-0139',
  'VIS-2026-0140',
  'VIS-2026-0141',
  'VIS-2026-0142',
  'VIS-2026-0143',
  'VIS-2026-0144',
  'VIS-2026-0145',
  'VIS-2026-0146',
  'VIS-2026-0147',
  'VIS-2026-0148',
  'VIS-2026-0149',
  'VIS-2026-0150',
  'VIS-2026-0151',
  'VIS-2026-0152',
  'VIS-2026-0153',
  'VIS-2026-0154',
  'VIS-2026-0155',
  'VIS-2026-0156',
  'VIS-2026-0157',
]);

export const PURGED_TEST_STOCK_TXN_IDS = new Set<string>([
  'TXN-2026-0072',
  'TXN-2026-0073',
  'TXN-2026-0074',
  'TXN-2026-0075',
  'TXN-2026-0076',
  'TXN-2026-0077',
  'TXN-2026-0078',
  'TXN-2026-0079',
  'TXN-2026-0080',
  'TXN-2026-0081',
  'TXN-2026-0082',
  'TXN-2026-0083',
  'TXN-2026-0084',
  'TXN-2026-0085',
  'TXN-2026-0086',
  'TXN-2026-0087',
  'TXN-2026-0088',
  'TXN-2026-0089',
  'TXN-2026-0090',
]);

export const PURGED_TEST_MEASUREMENT_IDS = new Set<string>([
  'MSR-2026-0001',
  'MSR-2026-0002',
  'MSR-2026-0003',
  'MSR-2026-0004',
  'MSR-2026-0005',
  'MSR-2026-0006',
]);

export const PURGED_TEST_HEALTH_PROFILE_IDS = new Set<string>([
  'HPR-2026-0001',
  'HPR-2026-0002',
  'HPR-2026-0003',
]);

const KNOWN_SCHOOL_SECTIONS = [
  'sparkle',
  'twinkle',
  'topaz',
  'jade',
  'garnet',
  'emerald',
  'ruby',
  'diamond',
];

/**
 * Normalizes section names (e.g. "sparkle" -> "Sparkle", "6 Sparkle" -> "Sparkle", "6 DIAMOND" -> "Diamond").
 */
export function normalizeSectionName(rawSection: string): string {
  const trimmed = (rawSection || '').trim();
  if (!trimmed) return 'Sparkle';
  // Strip optional leading "class ", "grade ", or "6 " / "6-"
  const stripped = trimmed.replace(/^(?:(?:class|grade|std)\s*)?(?:\d+\s*[-–]?\s*)?/i, '').trim();
  const lower = stripped.toLowerCase();
  if (KNOWN_SCHOOL_SECTIONS.includes(lower)) {
    return `${lower.charAt(0).toUpperCase()}${lower.slice(1)}`;
  }
  return stripped || trimmed;
}

/**
 * Sanitizes an admin-entered class section name so grade numbers/prefixes are never used.
 * Returns empty string if no valid section name remains.
 */
export function sanitizeClassSectionName(rawSection: string): string {
  const trimmed = (rawSection || '').trim();
  if (!trimmed) return '';
  const withoutPrefix = trimmed
    .replace(/^(?:(?:class|grade|std|standard)\s*)?(?:\d+\s*[-–]?\s*)?/i, '')
    .replace(/\b(?:grade|class|std|standard)\s*\d+\b/gi, '')
    .replace(/\d+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!withoutPrefix) return '';
  const lower = withoutPrefix.toLowerCase();
  if (KNOWN_SCHOOL_SECTIONS.includes(lower)) {
    return `${lower.charAt(0).toUpperCase()}${lower.slice(1)}`;
  }
  return withoutPrefix
    .split(' ')
    .map((word) => (word ? `${word.charAt(0).toUpperCase()}${word.slice(1)}` : ''))
    .join(' ');
}

/**
 * Returns deduplicated list of all class section names (no grade numbers), preserving canonical order.
 */
export function getAllClassSections(
  students: StudentRecord[],
  explicitClasses?: string[]
): string[] {
  const seen = new Set<string>();
  const collected: string[] = [];

  const addName = (raw: string) => {
    const clean = normalizeSectionName(raw);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      collected.push(clean);
    }
  };

  if (Array.isArray(explicitClasses)) {
    explicitClasses.forEach(addName);
  }
  students.forEach((s) => {
    if (s.section) addName(s.section);
  });

  if (collected.length === 0) {
    KNOWN_SCHOOL_SECTIONS.forEach((sec) =>
      collected.push(`${sec.charAt(0).toUpperCase()}${sec.slice(1)}`)
    );
  }

  return collected.sort((a, b) => {
    const idxA = KNOWN_SCHOOL_SECTIONS.indexOf(a.toLowerCase());
    const idxB = KNOWN_SCHOOL_SECTIONS.indexOf(b.toLowerCase());
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.localeCompare(b);
  });
}

/**
 * Normalizes and merges raw JSON arrays returned by the Google Apps Script doGet endpoint
 * with the current local database, ensuring:
 * 1) Pasted student names in Google Sheets without student_id get matched or assigned permanent IDs.
 * 2) Raw string visit records derive accurate medicine_status ('none' | 'given' | 'not_recorded').
 * 3) Raw string measurement records convert height_cm and weight_kg to numbers.
 * 4) Any unsynced local records are preserved rather than overwritten, while purged test records are ignored.
 */
export function isPlaceholderSheetPassword(rawPassword: string | undefined | null): boolean {
  const clean = String(rawPassword || '').trim();
  if (!clean) return true;
  if (/^CHANGE_[A-Z0-9_]*PASSWORD$/i.test(clean)) return true;
  if (/^REDACTED$/i.test(clean) || /^\*+$/.test(clean)) return true;
  return false;
}

export function normalizeSheetSyncPayload(
  payload: {
    students?: Array<Partial<StudentRecord> & Record<string, any>>;
    visits?: Array<Partial<VisitRecord> & Record<string, any>>;
    measurements?: Array<Partial<Record<keyof MeasurementRecord, string | number>> & Record<string, any>>;
    healthProfiles?: Array<Partial<HealthProfileRecord> & Record<string, any>>;
    users?: Array<Partial<AppUserRecord> & Record<string, any>>;
    classes?: string[];
    medicines?: Array<Partial<MedicineInventoryRecord> & Record<string, any>>;
    items?: Array<Partial<ItemInventoryRecord> & Record<string, any>>;
    stockTransactions?: Array<Partial<StockTransactionRecord> & Record<string, any>>;
    bills?: Array<Partial<BillRecord> & Record<string, any>>;
    doctorVisits?: Array<Partial<DoctorVisitSession> & Record<string, any>>;
    doctorVisitCases?: Array<Partial<DoctorVisitCase> & Record<string, any>>;
    opdRecords?: Array<Partial<OpdRecord> & Record<string, any>>;
    medicalCamps?: Array<Partial<MedicalCampRecord> & Record<string, any>>;
    campScreenings?: Array<Partial<CampScreeningRecord> & Record<string, any>>;
    annualCheckups?: Array<Partial<AnnualCheckupRecord> & Record<string, any>>;
    menstrualLogs?: Array<Partial<MenstrualLogRecord> & Record<string, any>>;
    medicalReports?: Array<Partial<MedicalReportRecord> & Record<string, any>>;
    settings?: Partial<InfirmarySettings> | Array<{ setting_key?: string; setting_value?: string; key?: string; value?: string }>;
  },
  currentDb: NurseDatabase,
  nowIso: string = new Date().toISOString()
): NurseDatabase {
  // Normalize Settings first so visits can derive shift_period accurately
  const localPresets = normalizeVisitPresets(currentDb.settings?.custom_visit_presets);
  const localPresetsUpdatedAt = String(currentDb.settings?.presets_updated_at || '').trim();
  const localDropdownOptions = normalizeCustomDropdownOptions(
    currentDb.settings?.custom_dropdown_options
  );
  const localDropdownOptionsUpdatedAt = String(
    currentDb.settings?.dropdown_options_updated_at || ''
  ).trim();
  let resolvedSettings: InfirmarySettings = {
    school_hours_start: normalizeHHMM(
      currentDb.settings?.school_hours_start,
      DEFAULT_INFIRMARY_SETTINGS.school_hours_start
    ),
    school_hours_end: normalizeHHMM(
      currentDb.settings?.school_hours_end,
      DEFAULT_INFIRMARY_SETTINGS.school_hours_end
    ),
    custom_visit_presets: localPresets,
    custom_dropdown_options: localDropdownOptions,
    updated_at: currentDb.settings?.updated_at,
    presets_updated_at: localPresetsUpdatedAt || undefined,
    dropdown_options_updated_at: localDropdownOptionsUpdatedAt || undefined,
  };
  let remotePresetsRaw: unknown = undefined;
  let hasRemotePresets = false;
  let remotePresetsUpdatedAt = '';
  let remoteDropdownOptionsRaw: unknown = undefined;
  let hasRemoteDropdownOptions = false;
  let remoteDropdownOptionsUpdatedAt = '';
  if (Array.isArray(payload.settings)) {
    for (const row of payload.settings) {
      const k = String(row?.setting_key || row?.key || '').trim().toLowerCase();
      const v = String(row?.setting_value || row?.value || '').trim();
      if (k === 'school_hours_start' && v) {
        resolvedSettings.school_hours_start = normalizeHHMM(v, resolvedSettings.school_hours_start);
      } else if (k === 'school_hours_end' && v) {
        resolvedSettings.school_hours_end = normalizeHHMM(v, resolvedSettings.school_hours_end);
      } else if (k === 'visit_presets' || k === 'custom_visit_presets') {
        hasRemotePresets = true;
        remotePresetsRaw = v;
      } else if (k === 'presets_updated_at' && v) {
        remotePresetsUpdatedAt = v;
      } else if (k === 'custom_dropdown_options' || k === 'dropdown_options') {
        hasRemoteDropdownOptions = true;
        remoteDropdownOptionsRaw = v;
      } else if (k === 'dropdown_options_updated_at' && v) {
        remoteDropdownOptionsUpdatedAt = v;
      }
    }
  } else if (payload.settings && typeof payload.settings === 'object') {
    const settingsObj = payload.settings as Partial<InfirmarySettings> & {
      has_visit_presets?: boolean;
      visit_presets?: unknown;
      has_dropdown_options?: boolean;
      dropdown_options?: unknown;
    };
    if (settingsObj.school_hours_start) {
      resolvedSettings.school_hours_start = normalizeHHMM(
        settingsObj.school_hours_start,
        resolvedSettings.school_hours_start
      );
    }
    if (settingsObj.school_hours_end) {
      resolvedSettings.school_hours_end = normalizeHHMM(
        settingsObj.school_hours_end,
        resolvedSettings.school_hours_end
      );
    }
    if (
      settingsObj.has_visit_presets === true ||
      settingsObj.custom_visit_presets !== undefined ||
      settingsObj.visit_presets !== undefined
    ) {
      hasRemotePresets = true;
      remotePresetsRaw =
        settingsObj.custom_visit_presets !== undefined
          ? settingsObj.custom_visit_presets
          : settingsObj.visit_presets;
    }
    if (settingsObj.presets_updated_at) {
      remotePresetsUpdatedAt = String(settingsObj.presets_updated_at).trim();
    }
    if (
      settingsObj.has_dropdown_options === true ||
      settingsObj.custom_dropdown_options !== undefined ||
      settingsObj.dropdown_options !== undefined
    ) {
      hasRemoteDropdownOptions = true;
      remoteDropdownOptionsRaw =
        settingsObj.custom_dropdown_options !== undefined
          ? settingsObj.custom_dropdown_options
          : settingsObj.dropdown_options;
    }
    if (settingsObj.dropdown_options_updated_at) {
      remoteDropdownOptionsUpdatedAt = String(settingsObj.dropdown_options_updated_at).trim();
    }
  }
  if (hasRemotePresets) {
    const remotePresets = normalizeVisitPresets(remotePresetsRaw);
    const localNewerThanRemote =
      Boolean(localPresetsUpdatedAt) &&
      (!remotePresetsUpdatedAt || localPresetsUpdatedAt > remotePresetsUpdatedAt);
    if (!localNewerThanRemote && (remotePresets.length > 0 || Boolean(remotePresetsUpdatedAt))) {
      resolvedSettings.custom_visit_presets = remotePresets;
      if (remotePresetsUpdatedAt) {
        resolvedSettings.presets_updated_at = remotePresetsUpdatedAt;
      }
    }
  }
  if (hasRemoteDropdownOptions) {
    resolvedSettings.custom_dropdown_options = mergeCustomDropdownOptions(
      localDropdownOptions,
      remoteDropdownOptionsRaw
    );
    if (
      remoteDropdownOptionsUpdatedAt &&
      (!localDropdownOptionsUpdatedAt ||
        remoteDropdownOptionsUpdatedAt > localDropdownOptionsUpdatedAt)
    ) {
      resolvedSettings.dropdown_options_updated_at = remoteDropdownOptionsUpdatedAt;
    }
  }
  const existingByIdentity = new Map<string, StudentRecord>();
  const existingBySectionRoll = new Map<string, StudentRecord>();
  const existingIds = new Set<string>();

  for (const s of currentDb.students) {
    const rawRoll = String(s.roll_number || '').trim();
    if (/^\d+\.\d+$/.test(rawRoll)) continue;
    const normSec = normalizeSectionName(s.section);
    const normRoll = /^\d+$/.test(rawRoll) ? rawRoll.padStart(2, '0') : rawRoll;
    existingIds.add(s.student_id);
    const idKey = `${s.full_name.trim().toLowerCase()}|${normSec.toLowerCase()}|${normRoll.toLowerCase()}`;
    const slotKey = `${normSec.toLowerCase()}|${normRoll.toLowerCase()}`;
    existingByIdentity.set(idKey, s);
    if (!existingBySectionRoll.has(slotKey)) {
      existingBySectionRoll.set(slotKey, s);
    }
  }

  const rawStudents = Array.isArray(payload.students) ? payload.students : [];
  const normalizedRemoteStudents: StudentRecord[] = [];
  const assignedIds = new Set<string>(existingIds);
  const usedRemoteIds = new Set<string>();
  const seenSectionRolls = new Set<string>();

  rawStudents.forEach((row, idx) => {
    const fullName = formatStudentName(row?.full_name);
    if (!fullName) return;

    const rawRoll = String(row?.roll_number || idx + 1).trim();
    // Ignore accidental spreadsheet autofill decimal roll numbers like "2.8" or "3.02857142857143"
    if (/^\d+\.\d+$/.test(rawRoll)) return;

    const section = normalizeSectionName(String(row?.section || 'Sparkle'));
    const rollNum = /^\d+$/.test(rawRoll) ? rawRoll.padStart(2, '0') : rawRoll;

    const sectionRollKey = `${section.toLowerCase()}|${rollNum.toLowerCase()}`;
    if (seenSectionRolls.has(sectionRollKey)) return;
    seenSectionRolls.add(sectionRollKey);

    const identityKey = `${fullName.toLowerCase()}|${sectionRollKey}`;
    const matchedExact = existingByIdentity.get(identityKey);
    const matchedSlot = existingBySectionRoll.get(sectionRollKey);
    const matchedLocal = matchedExact || matchedSlot;

    let studentId = String(row?.student_id || '').trim();
    if (!studentId || usedRemoteIds.has(studentId)) {
      if (matchedLocal && !usedRemoteIds.has(matchedLocal.student_id)) {
        studentId = matchedLocal.student_id;
      } else {
        studentId = generatePermanentId('STU', Array.from(assignedIds));
      }
    }
    assignedIds.add(studentId);
    usedRemoteIds.add(studentId);

    const remoteGrRaw = row?.gr_number ?? row?.gr_no ?? row?.gr;
    const grNumber =
      remoteGrRaw !== undefined && remoteGrRaw !== null && String(remoteGrRaw).trim() !== ''
        ? String(remoteGrRaw).trim()
        : matchedLocal?.gr_number || '';

    normalizedRemoteStudents.push({
      student_id: studentId,
      ...(grNumber ? { gr_number: grNumber } : {}),
      full_name: fullName,
      section,
      roll_number: rollNum,
      active_status: row?.active_status === 'Inactive' ? 'Inactive' : 'Active',
      created_at: String(row?.created_at || '').trim() || matchedLocal?.created_at || nowIso,
      updated_at: String(row?.updated_at || '').trim() || nowIso,
    });
  });

  // If the Google Sheet has a full roster (>= 20 students), treat the Sheet as the authoritative roster
  // so deleted or undone rows in Google Sheets never stay stuck as ghost duplicates.
  // For smaller partial payloads, preserve local students whose (section, roll_number) slot wasn't replaced.
  let finalStudents = currentDb.students
    .filter((s) => !/^\d+\.\d+$/.test(String(s.roll_number || '').trim()))
    .map((s) => ({
      ...s,
      full_name: formatStudentName(s.full_name) || s.full_name,
    }));
  if (normalizedRemoteStudents.length >= 20) {
    finalStudents = normalizedRemoteStudents;
  } else if (normalizedRemoteStudents.length > 0) {
    const remoteIds = new Set(normalizedRemoteStudents.map((s) => s.student_id));
    const remoteSlots = new Set(
      normalizedRemoteStudents.map(
        (s) => `${s.section.toLowerCase()}|${s.roll_number.toLowerCase()}`
      )
    );
    const localOnly = finalStudents.filter((s) => {
      const slotKey = `${normalizeSectionName(s.section).toLowerCase()}|${s.roll_number.trim().padStart(2, '0').toLowerCase()}`;
      return !remoteIds.has(s.student_id) && !remoteSlots.has(slotKey);
    });
    finalStudents = [...normalizedRemoteStudents, ...localOnly];
  }

  // Normalize & deduplicate Visits (filtering out purged test visit IDs)
  const rawVisits = Array.isArray(payload.visits) ? payload.visits : [];
  const normalizedRemoteVisits: VisitRecord[] = [];
  const seenRemoteVisitIds = new Set<string>();
  rawVisits.forEach((row) => {
    let studentId = String(row?.student_id || '').trim();
    const rawStuName = String(row?.student_name || row?.full_name || row?.name || '').trim();
    const rawSection = normalizeSectionName(String(row?.section || row?.class || ''));
    const rawRoll = String(row?.roll_no || row?.roll_number || '').trim();
    const stuRoll = /^\d+$/.test(rawRoll) ? rawRoll.padStart(2, '0') : rawRoll;

    // If student_id is omitted (e.g. past visits pasted in Google Sheets), look up by section + roll or name
    if (!studentId && (rawSection || rawStuName)) {
      const match = finalStudents.find((s) => {
        if (rawSection && stuRoll) {
          return (
            normalizeSectionName(s.section).toLowerCase() === rawSection.toLowerCase() &&
            s.roll_number.trim().padStart(2, '0') === stuRoll
          );
        }
        if (rawStuName) {
          return s.full_name.trim().toLowerCase() === rawStuName.toLowerCase();
        }
        return false;
      });
      if (match) {
        studentId = match.student_id;
      } else if (rawStuName || rawSection || stuRoll) {
        const legacyKey = `${rawSection || 'GEN'}-${stuRoll || '00'}-${rawStuName || 'STUDENT'}`
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 32);
        studentId = `STU-LEGACY-${legacyKey || 'RECORD'}`;
      }
    }

    let visitId = String(row?.visit_id || '').trim();
    if (!visitId && studentId) {
      visitId = generatePermanentId('VIS', [
        ...seenRemoteVisitIds,
        ...PURGED_TEST_VISIT_IDS,
        ...currentDb.visits.map((v) => v.visit_id),
      ]);
    }

    if (
      !visitId ||
      !studentId ||
      PURGED_TEST_VISIT_IDS.has(visitId) ||
      seenRemoteVisitIds.has(visitId)
    ) {
      return;
    }
    seenRemoteVisitIds.add(visitId);

    const medName = String(row?.medicine_name || '').trim();
    const medNameLower = medName.toLowerCase();
    let medStatus: MedicineStatus = 'none';
    if (
      row?.medicine_status === 'none' ||
      row?.medicine_status === 'given' ||
      row?.medicine_status === 'not_recorded'
    ) {
      medStatus = row.medicine_status;
    } else if (medNameLower === 'not recorded') {
      medStatus = 'not_recorded';
    } else if (
      !medName ||
      medNameLower === 'none (no medicine given)' ||
      medNameLower === 'no medicine given' ||
      medNameLower === 'none'
    ) {
      medStatus = 'none';
    } else {
      medStatus = 'given';
    }

    const matchedStudent = finalStudents.find((s) => s.student_id === studentId);
    const stuName = formatStudentName(
      row?.student_name || row?.full_name || row?.name || matchedStudent?.full_name || ''
    );
    const stuSection = normalizeSectionName(
      String(row?.section || row?.class || matchedStudent?.section || '')
    );
    const resolvedRoll = stuRoll || (matchedStudent?.roll_number ? matchedStudent.roll_number.padStart(2, '0') : '');

    const normalizedVisitDt = normalizeDatetimeString(
      String(row?.visit_datetime || ''),
      nowIso.slice(0, 16)
    );
    const rawShift = String(row?.shift_period || '').trim().toLowerCase();
    const rawShiftOverridden =
      row?.shift_overridden === true ||
      String(row?.shift_overridden || '').trim().toLowerCase() === 'true';
    const shiftPeriod: VisitShiftPeriod =
      rawShift === 'night' || rawShift === 'school_hours'
        ? rawShift
        : classifyVisitShift(normalizedVisitDt, resolvedSettings);

    const medQtyNum = Number(row?.medicine_qty);
    const itemQtyNum = Number(row?.item_qty);

    const cleanReason = String(row?.reason || '').trim();
    const cleanObs = String(row?.observations || '').trim();
    const cleanAction = String(row?.action_taken || '').trim();
    const cleanNotes = String(row?.notes || '').trim();

    if (
      isOrphanedEncryptedVisit({
        reason: cleanReason,
        observations: cleanObs,
        action_taken: cleanAction,
        medicine_status: medStatus,
        medicine_name: medName,
        notes: cleanNotes,
      })
    ) {
      return;
    }

    normalizedRemoteVisits.push({
      visit_id: visitId,
      student_id: studentId,
      student_name: stuName,
      section: stuSection,
      class: stuSection,
      roll_number: resolvedRoll,
      roll_no: resolvedRoll,
      visit_datetime: normalizedVisitDt,
      shift_period: shiftPeriod,
      shift_overridden: rawShiftOverridden,
      reason: isUnreadableEncryptedPlaceholder(cleanReason) ? 'Archived entry' : cleanReason,
      observations: isUnreadableEncryptedPlaceholder(cleanObs) ? '' : cleanObs,
      action_taken: isUnreadableEncryptedPlaceholder(cleanAction) ? '' : cleanAction,
      medicine_status: medStatus,
      medicine_name: isUnreadableEncryptedPlaceholder(medName)
        ? ''
        : medName || (medStatus === 'none' ? 'None (No medicine given)' : ''),
      medicine_id: String(row?.medicine_id || '').trim() || undefined,
      medicine_qty: !Number.isNaN(medQtyNum) && medQtyNum > 0 ? medQtyNum : undefined,
      item_id: String(row?.item_id || '').trim() || undefined,
      item_name: String(row?.item_name || '').trim() || undefined,
      item_qty: !Number.isNaN(itemQtyNum) && itemQtyNum > 0 ? itemQtyNum : undefined,
      dosage: isUnreadableEncryptedPlaceholder(row?.dosage) ? '' : normalizeDosageString(row?.dosage),
      dosage_unit: String(row?.dosage_unit || '').trim(),
      route: String(row?.route || '').trim(),
      administration_time: normalizeTimeOnlyString(String(row?.administration_time || '')),
      notes: isUnreadableEncryptedPlaceholder(cleanNotes) ? '' : cleanNotes,
      recorded_by: String(row?.recorded_by || '').trim() || 'Staff In-Charge',
      created_at: String(row?.created_at || '').trim() || nowIso,
      ...(row?.updated_at ? { updated_at: String(row.updated_at).trim() } : {}),
    });
  });

  const seenLocalVisitIds = new Set<string>();
  let finalVisits: VisitRecord[] = currentDb.visits
    .filter((v) => {
      if (
        !v.visit_id ||
        PURGED_TEST_VISIT_IDS.has(v.visit_id) ||
        seenLocalVisitIds.has(v.visit_id) ||
        isOrphanedEncryptedVisit(v)
      ) {
        return false;
      }
      seenLocalVisitIds.add(v.visit_id);
      return true;
    })
    .map((v) => {
      const matched = finalStudents.find((s) => s.student_id === v.student_id);
      const stuName = formatStudentName(v.student_name || matched?.full_name || '');
      const stuSec = normalizeSectionName(v.section || v.class || matched?.section || '');
      const rawR = String(v.roll_no || v.roll_number || matched?.roll_number || '').trim();
      const stuR = /^\d+$/.test(rawR) ? rawR.padStart(2, '0') : rawR;
      return {
        ...v,
        student_name: stuName,
        section: stuSec,
        class: stuSec,
        roll_number: stuR,
        roll_no: stuR,
        visit_datetime: normalizeDatetimeString(v.visit_datetime, nowIso.slice(0, 16)),
        dosage: isUnreadableEncryptedPlaceholder(v.dosage) ? '' : normalizeDosageString(v.dosage),
        administration_time: normalizeTimeOnlyString(v.administration_time),
      };
    });
  if (normalizedRemoteVisits.length > 0) {
    const localVisitById = new Map(finalVisits.map((v) => [v.visit_id, v]));
    const remoteVisitIds = new Set<string>();
    const mergedRemoteVisits = normalizedRemoteVisits.map((remoteVisit) => {
      remoteVisitIds.add(remoteVisit.visit_id);
      const localVisit = localVisitById.get(remoteVisit.visit_id);
      if (localVisit?.updated_at) {
        const lMs = Date.parse(String(localVisit.updated_at).trim());
        const rMs = Date.parse(String(remoteVisit.updated_at || remoteVisit.created_at || '').trim());
        if (!Number.isNaN(lMs) && (Number.isNaN(rMs) || lMs > rMs)) {
          return localVisit;
        }
      }
      return remoteVisit;
    });
    const localUnsyncedVisits = finalVisits.filter((v) => !remoteVisitIds.has(v.visit_id));
    finalVisits = [...localUnsyncedVisits, ...mergedRemoteVisits];
  }

  // Normalize & deduplicate Measurements (filtering out purged test measurement IDs)
  const rawMeasurements = Array.isArray(payload.measurements) ? payload.measurements : [];
  const normalizedRemoteMeasurements: MeasurementRecord[] = [];
  const seenRemoteMIds = new Set<string>();
  rawMeasurements.forEach((row) => {
    const mId = String(row?.measurement_id || '').trim();
    const stuId = String(row?.student_id || '').trim();
    const hRaw = parseFloat(String(row?.height_cm ?? ''));
    const wRaw = parseFloat(String(row?.weight_kg ?? ''));
    const hasHW = !Number.isNaN(hRaw) && !Number.isNaN(wRaw) && hRaw > 0 && wRaw > 0;
    const hbRaw = parseFloat(String(row?.hb_g_dl ?? ''));
    const hbVal = !Number.isNaN(hbRaw) && hbRaw > 0 ? Math.round(hbRaw * 10) / 10 : undefined;
    const tempVal = String(row?.temperature ?? '').trim();
    const skinVal = String(row?.skin_problem ?? '').trim();
    const hasExtraVitals = hbVal !== undefined || Boolean(tempVal) || Boolean(skinVal);
    if (
      !mId ||
      !stuId ||
      PURGED_TEST_MEASUREMENT_IDS.has(mId) ||
      (!hasHW && !hasExtraVitals && (Number.isNaN(hRaw) || Number.isNaN(wRaw))) ||
      seenRemoteMIds.has(mId)
    ) {
      return;
    }
    seenRemoteMIds.add(mId);

    normalizedRemoteMeasurements.push({
      measurement_id: mId,
      student_id: stuId,
      measurement_date: normalizeDateOnlyString(
        String(row?.measurement_date || ''),
        nowIso.slice(0, 10)
      ),
      height_cm: Number.isFinite(hRaw) && hRaw > 0 ? hRaw : 0,
      weight_kg: Number.isFinite(wRaw) && wRaw > 0 ? wRaw : 0,
      ...(hbVal !== undefined ? { hb_g_dl: hbVal } : {}),
      ...(tempVal ? { temperature: tempVal } : {}),
      ...(skinVal ? { skin_problem: skinVal } : {}),
      notes: String(row?.notes || '').trim(),
      updated_at: String(row?.updated_at || '').trim() || nowIso,
    });
  });

  const seenLocalMIds = new Set<string>();
  let finalMeasurements = currentDb.measurements
    .filter((m) => {
      if (
        !m.measurement_id ||
        PURGED_TEST_MEASUREMENT_IDS.has(m.measurement_id) ||
        seenLocalMIds.has(m.measurement_id)
      ) {
        return false;
      }
      seenLocalMIds.add(m.measurement_id);
      return true;
    })
    .map((m) => ({
      ...m,
      measurement_date: normalizeDateOnlyString(m.measurement_date, nowIso.slice(0, 10)),
    }));
  if (normalizedRemoteMeasurements.length > 0) {
    const remoteMIds = new Set(normalizedRemoteMeasurements.map((m) => m.measurement_id));
    const localOnlyM = finalMeasurements.filter((m) => !remoteMIds.has(m.measurement_id));
    finalMeasurements = [...localOnlyM, ...normalizedRemoteMeasurements];
  }

  // Normalize & deduplicate Health Profiles (filtering out purged test health profile IDs)
  const rawProfiles = Array.isArray(payload.healthProfiles) ? payload.healthProfiles : [];
  const normalizedRemoteProfiles: HealthProfileRecord[] = [];
  const seenRemoteHIds = new Set<string>();
  rawProfiles.forEach((row) => {
    const hId = String(row?.health_record_id || '').trim();
    const stuId = String(row?.student_id || '').trim();
    const note = String(row?.condition_or_note || '').trim();
    if (
      !hId ||
      !stuId ||
      !note ||
      PURGED_TEST_HEALTH_PROFILE_IDS.has(hId) ||
      seenRemoteHIds.has(hId)
    ) {
      return;
    }
    seenRemoteHIds.add(hId);

    const rawStatus = String(row?.status || 'Active').trim();
    const status: 'Active' | 'Monitoring' | 'Resolved' =
      rawStatus === 'Monitoring' || rawStatus === 'Resolved' ? rawStatus : 'Active';

    normalizedRemoteProfiles.push({
      health_record_id: hId,
      student_id: stuId,
      condition_or_note: note,
      status,
      date_recorded: normalizeDateOnlyString(
        String(row?.date_recorded || ''),
        nowIso.slice(0, 10)
      ),
      last_reviewed: normalizeDateOnlyString(
        String(row?.last_reviewed || ''),
        nowIso.slice(0, 10)
      ),
    });
  });

  const seenLocalHIds = new Set<string>();
  let finalProfiles = currentDb.healthProfiles
    .filter((h) => {
      if (
        !h.health_record_id ||
        PURGED_TEST_HEALTH_PROFILE_IDS.has(h.health_record_id) ||
        seenLocalHIds.has(h.health_record_id)
      ) {
        return false;
      }
      seenLocalHIds.add(h.health_record_id);
      return true;
    })
    .map((h) => ({
      ...h,
      date_recorded: normalizeDateOnlyString(h.date_recorded, nowIso.slice(0, 10)),
      last_reviewed: normalizeDateOnlyString(h.last_reviewed, nowIso.slice(0, 10)),
    }));
  if (normalizedRemoteProfiles.length > 0) {
    const remoteHIds = new Set(normalizedRemoteProfiles.map((h) => h.health_record_id));
    const localOnlyH = finalProfiles.filter((h) => !remoteHIds.has(h.health_record_id));
    finalProfiles = [...localOnlyH, ...normalizedRemoteProfiles];
  }

  // Normalize & deduplicate Users from Google Sheets (Users tab)
  const rawUsers = Array.isArray(payload.users) ? payload.users : [];
  const normalizedRemoteUsers: AppUserRecord[] = [];
  const seenUsernames = new Set<string>();

  rawUsers.forEach((rawRow) => {
    const row = (rawRow && typeof rawRow === 'object' ? rawRow : {}) as Record<string, unknown>;
    const rawUsername = String(row.username || '').trim();
    const rawPass = String(row.password || '').trim();
    if (!rawUsername || isPlaceholderSheetPassword(rawPass)) return;
    const lowerUser = rawUsername.toLowerCase();
    if (seenUsernames.has(lowerUser)) return;
    seenUsernames.add(lowerUser);

    const rawRole = String(row?.role || row?.account_type || row?.type || '').trim().toLowerCase();
    // Skip legacy 'warden' accounts and unrecognized roles so removed roles never resurrect from Sheets
    if (rawRole !== 'admin' && rawRole !== 'nurse' && rawRole !== 'store') return;
    const role: 'nurse' | 'admin' | 'store' = rawRole;

    const displayName = String(row?.display_name || row?.full_name || row?.name || '').trim() ||
      (role === 'admin'
        ? 'Infirmary Administrator'
        : role === 'nurse'
          ? 'School Nurse'
          : 'School Storekeeper');

    const badgeTitle = String(row?.badge_title || row?.title || '').trim() ||
      (role === 'admin'
        ? 'System Admin'
        : role === 'nurse'
          ? 'Infirmary Nurse'
          : 'School Store');

    normalizedRemoteUsers.push({
      username: lowerUser,
      password: rawPass,
      role,
      display_name: displayName,
      badge_title: badgeTitle,
      active_status: String(row?.active_status || 'Active').toLowerCase() === 'inactive' ? 'Inactive' : 'Active',
    });
  });

  const existingValidUsers = (currentDb.users || []).filter(
    (u) => !isPlaceholderSheetPassword(u.password)
  );
  // Treat a non-empty remote Users tab from Google Sheets as authoritative so deleted accounts
  // (including deleted default/seed users) never resurrect after server restarts or background syncs.
  // Pending local creations/edits/deletions are preserved on the server via applyAdminOverridesToDb().
  const finalUsers: AppUserRecord[] =
    normalizedRemoteUsers.length > 0 ? normalizedRemoteUsers : existingValidUsers;
  const mergedClasses = getAllClassSections(finalStudents, [
    ...(Array.isArray(currentDb.classes) ? currentDb.classes : []),
    ...(Array.isArray(payload.classes) ? payload.classes : []),
  ]);

  const isLocalTimestampNewer = (localTs?: string, remoteTs?: string): boolean => {
    const lMs = Date.parse(String(localTs || '').trim());
    if (Number.isNaN(lMs)) return false;
    const rMs = Date.parse(String(remoteTs || '').trim());
    if (Number.isNaN(rMs)) return true;
    return lMs > rMs;
  };

  // Normalize & merge Medicines Inventory (NEVER overwrite locally newer stock updates with stale Sheet rows)
  const rawMedicines = Array.isArray(payload.medicines) ? payload.medicines : [];
  const localMedById = new Map((currentDb.medicines || []).map((m) => [m.medicine_id, m]));
  const normalizedRemoteMedicines: MedicineInventoryRecord[] = [];
  const seenRemoteMedIds = new Set<string>();
  rawMedicines.forEach((row) => {
    const id = String(row?.medicine_id || '').trim();
    const name = String(row?.name || '').trim();
    if (!id || !name || seenRemoteMedIds.has(id)) return;
    seenRemoteMedIds.add(id);
    const localMed = localMedById.get(id);
    const rawPackSizeStr = row?.pack_size !== undefined && row?.pack_size !== null ? String(row.pack_size).trim() : '';
    const rawPackSize = rawPackSizeStr !== '' ? Number(rawPackSizeStr) : undefined;
    const validPackSize =
      rawPackSize !== undefined && Number.isFinite(rawPackSize) && rawPackSize > 0 && rawPackSize <= 50000
        ? Number(rawPackSize.toFixed(3))
        : undefined;
    const rawPackUnit = String(row?.pack_unit || '').trim().toLowerCase();
    const validPackUnit: ContainerPackUnit | undefined =
      rawPackUnit === 'ml' || rawPackUnit === 'uses' || rawPackUnit === 'g' || rawPackUnit === 'drops'
        ? rawPackUnit
        : undefined;
    const rawOpenRemStr =
      row?.open_remaining !== undefined && row?.open_remaining !== null
        ? String(row.open_remaining).trim()
        : '';
    const rawOpenRem = rawOpenRemStr !== '' ? Number(rawOpenRemStr) : undefined;
    const validOpenRem =
      rawOpenRem !== undefined && Number.isFinite(rawOpenRem) && rawOpenRem >= 0 && rawOpenRem <= 50000
        ? Number(rawOpenRem.toFixed(3))
        : undefined;
    const remoteHasContainerCols =
      row?.pack_size !== undefined || row?.pack_unit !== undefined || row?.open_remaining !== undefined;

    const remoteMed: MedicineInventoryRecord = {
      medicine_id: id,
      name,
      category: String(row?.category || 'General').trim() || 'General',
      form_strength: String(row?.form_strength || '').trim(),
      unit: String(row?.unit || 'tablets').trim() || 'tablets',
      batch_number: String(row?.batch_number || '').trim(),
      expiry_date: row?.expiry_date ? normalizeDateOnlyString(String(row.expiry_date), '') : '',
      current_stock: Math.max(0, Number(row?.current_stock) || 0),
      min_stock_alert: Math.max(0, Number(row?.min_stock_alert) || 0),
      ...(remoteHasContainerCols
        ? {
            ...(validPackSize !== undefined ? { pack_size: validPackSize } : {}),
            ...(validPackUnit !== undefined ? { pack_unit: validPackUnit } : {}),
            ...(validOpenRem !== undefined ? { open_remaining: validOpenRem } : {}),
          }
        : {
            ...(localMed?.pack_size !== undefined ? { pack_size: localMed.pack_size } : {}),
            ...(localMed?.pack_unit !== undefined ? { pack_unit: localMed.pack_unit } : {}),
            ...(localMed?.open_remaining !== undefined ? { open_remaining: localMed.open_remaining } : {}),
          }),
      notes: String(row?.notes || '').trim() || undefined,
      updated_at: String(row?.updated_at || '').trim() || nowIso,
    };
    if (localMed && isLocalTimestampNewer(localMed.updated_at, remoteMed.updated_at)) {
      normalizedRemoteMedicines.push(localMed);
    } else {
      normalizedRemoteMedicines.push(remoteMed);
    }
  });
  let finalMedicines: MedicineInventoryRecord[] = Array.isArray(currentDb.medicines)
    ? currentDb.medicines
    : [];
  if (normalizedRemoteMedicines.length > 0) {
    const remoteMap = new Map(normalizedRemoteMedicines.map((m) => [m.medicine_id, m]));
    const localOnly = finalMedicines.filter((m) => !remoteMap.has(m.medicine_id));
    finalMedicines = [...normalizedRemoteMedicines, ...localOnly];
  }

  // Normalize & merge Items Inventory (NEVER overwrite locally newer stock updates with stale Sheet rows)
  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const localItemById = new Map((currentDb.items || []).map((it) => [it.item_id, it]));
  const normalizedRemoteItems: ItemInventoryRecord[] = [];
  const seenRemoteItemIds = new Set<string>();
  rawItems.forEach((row) => {
    const id = String(row?.item_id || '').trim();
    const name = String(row?.name || '').trim();
    if (!id || !name || seenRemoteItemIds.has(id)) return;
    seenRemoteItemIds.add(id);
    const remoteItem: ItemInventoryRecord = {
      item_id: id,
      name,
      category: String(row?.category || 'First Aid').trim() || 'First Aid',
      unit: String(row?.unit || 'pcs').trim() || 'pcs',
      current_stock: Math.max(0, Number(row?.current_stock) || 0),
      min_stock_alert: Math.max(0, Number(row?.min_stock_alert) || 0),
      notes: String(row?.notes || '').trim() || undefined,
      updated_at: String(row?.updated_at || '').trim() || nowIso,
    };
    const localItem = localItemById.get(id);
    if (localItem && isLocalTimestampNewer(localItem.updated_at, remoteItem.updated_at)) {
      normalizedRemoteItems.push(localItem);
    } else {
      normalizedRemoteItems.push(remoteItem);
    }
  });
  let finalItems: ItemInventoryRecord[] = Array.isArray(currentDb.items) ? currentDb.items : [];
  if (normalizedRemoteItems.length > 0) {
    const remoteMap = new Map(normalizedRemoteItems.map((it) => [it.item_id, it]));
    const localOnly = finalItems.filter((it) => !remoteMap.has(it.item_id));
    finalItems = [...normalizedRemoteItems, ...localOnly];
  }

  // Normalize & merge Stock Transactions
  const rawTxns = Array.isArray(payload.stockTransactions) ? payload.stockTransactions : [];
  const normalizedRemoteTxns: StockTransactionRecord[] = [];
  const seenRemoteTxnIds = new Set<string>();
  rawTxns.forEach((row) => {
    const id = String(row?.txn_id || '').trim();
    const targetId = String(row?.target_id || '').trim();
    if (!id || !targetId || PURGED_TEST_STOCK_TXN_IDS.has(id) || seenRemoteTxnIds.has(id)) return;
    seenRemoteTxnIds.add(id);
    const rawReason = String(row?.reason || 'adjustment').trim().toLowerCase();
    const reason: StockTransactionReason =
      rawReason === 'visit' || rawReason === 'bill_restock' || rawReason === 'menstrual'
        ? rawReason
        : 'adjustment';
    const balNum = Number(row?.balance_after);
    normalizedRemoteTxns.push({
      txn_id: id,
      target_type: String(row?.target_type || '').toLowerCase() === 'item' ? 'item' : 'medicine',
      target_id: targetId,
      target_name: String(row?.target_name || targetId).trim(),
      change_qty: Number(row?.change_qty) || 0,
      balance_after: !Number.isNaN(balNum) ? balNum : undefined,
      reason,
      reference_id: String(row?.reference_id || '').trim() || undefined,
      notes: String(row?.notes || '').trim() || undefined,
      recorded_by: String(row?.recorded_by || 'Staff').trim(),
      created_at: String(row?.created_at || '').trim() || nowIso,
    });
  });
  let finalTxns: StockTransactionRecord[] = Array.isArray(currentDb.stockTransactions)
    ? currentDb.stockTransactions.filter((t) => !PURGED_TEST_STOCK_TXN_IDS.has(t.txn_id))
    : [];
  if (normalizedRemoteTxns.length > 0) {
    const remoteIds = new Set(normalizedRemoteTxns.map((t) => t.txn_id));
    const localOnly = finalTxns.filter((t) => !remoteIds.has(t.txn_id));
    finalTxns = [...localOnly, ...normalizedRemoteTxns];
  }

  // Self-heal medicine & item balances if newer stockTransactions exist (prevents stale Sheet stock reverts)
  if (finalTxns.length > 0) {
    const latestMedTxn = new Map<string, StockTransactionRecord>();
    const latestItemTxn = new Map<string, StockTransactionRecord>();
    for (const txn of finalTxns) {
      if (txn.balance_after === undefined || !Number.isFinite(txn.balance_after)) continue;
      const map = txn.target_type === 'item' ? latestItemTxn : latestMedTxn;
      const prev = map.get(txn.target_id);
      if (!prev || isLocalTimestampNewer(txn.created_at, prev.created_at)) {
        map.set(txn.target_id, txn);
      }
    }
    finalMedicines = finalMedicines.map((med) => {
      const txn = latestMedTxn.get(med.medicine_id);
      if (
        txn &&
        txn.balance_after !== undefined &&
        isLocalTimestampNewer(txn.created_at, med.updated_at)
      ) {
        return {
          ...med,
          current_stock: Math.max(0, Number(txn.balance_after.toFixed(3))),
          updated_at: txn.created_at,
        };
      }
      return med;
    });
    finalItems = finalItems.map((it) => {
      const txn = latestItemTxn.get(it.item_id);
      if (
        txn &&
        txn.balance_after !== undefined &&
        isLocalTimestampNewer(txn.created_at, it.updated_at)
      ) {
        return {
          ...it,
          current_stock: Math.max(0, Number(txn.balance_after.toFixed(3))),
          updated_at: txn.created_at,
        };
      }
      return it;
    });
  }

  // Normalize & merge Bills (preserving local fallback image_data_url when remote has none)
  const rawBills = Array.isArray(payload.bills) ? payload.bills : [];
  const localBillById = new Map((currentDb.bills || []).map((b) => [b.bill_id, b]));
  const normalizedRemoteBills: BillRecord[] = [];
  const seenRemoteBillIds = new Set<string>();
  rawBills.forEach((row) => {
    const id = String(row?.bill_id || '').trim();
    const vendor = String(row?.vendor_name || '').trim();
    if (!id || !vendor || seenRemoteBillIds.has(id)) return;
    seenRemoteBillIds.add(id);
    const rawCat = String(row?.category || 'Medicines').trim();
    const category: BillCategory =
      rawCat === 'Items' || rawCat === 'Equipment' || rawCat === 'Camp' || rawCat === 'Other'
        ? rawCat
        : 'Medicines';
    const rawPay = String(row?.payment_status || 'Recorded').trim();
    const paymentStatus: BillPaymentStatus =
      rawPay === 'Paid' || rawPay === 'Pending' || rawPay === 'Reimbursed' ? rawPay : 'Recorded';
    const prevLocal = localBillById.get(id);
    normalizedRemoteBills.push({
      bill_id: id,
      bill_number: String(row?.bill_number || '').trim(),
      vendor_name: vendor,
      bill_date: normalizeDateOnlyString(String(row?.bill_date || ''), nowIso.slice(0, 10)),
      category,
      total_amount: Math.max(0, Number(row?.total_amount) || 0),
      payment_status: paymentStatus,
      notes: String(row?.notes || '').trim() || undefined,
      drive_file_id: String(row?.drive_file_id || '').trim() || prevLocal?.drive_file_id || undefined,
      image_url:
        (/^https:\/\/[^\s]+$/i.test(String(row?.image_url || '').trim())
          ? String(row?.image_url || '').trim()
          : undefined) ||
        prevLocal?.image_url ||
        undefined,
      image_data_url: prevLocal?.image_data_url,
      recorded_by: String(row?.recorded_by || '').trim() || undefined,
      created_at: String(row?.created_at || '').trim() || nowIso,
    });
  });
  let finalBills: BillRecord[] = Array.isArray(currentDb.bills) ? currentDb.bills : [];
  if (normalizedRemoteBills.length > 0) {
    const remoteIds = new Set(normalizedRemoteBills.map((b) => b.bill_id));
    const localOnly = finalBills.filter((b) => !remoteIds.has(b.bill_id));
    finalBills = [...localOnly, ...normalizedRemoteBills];
  }

  const studentByIdMap = new Map(finalStudents.map((s) => [s.student_id, s]));
  const parseTruthyFlag = (val: unknown): boolean => {
    if (typeof val === 'boolean') return val;
    const s = String(val ?? '').trim().toLowerCase();
    return s === 'true' || s === 'yes' || s === '1';
  };

  // Normalize & merge Weekly Doctor Visits
  const rawDoctorVisits = Array.isArray(payload.doctorVisits) ? payload.doctorVisits : [];
  const normalizedRemoteDoctorVisits: DoctorVisitSession[] = [];
  const seenRemoteDocVisitIds = new Set<string>();
  rawDoctorVisits.forEach((row) => {
    const id = String(row?.doctor_visit_id || '').trim();
    const docName = String(row?.doctor_name || '').trim();
    if (!id || !docName || seenRemoteDocVisitIds.has(id)) return;
    seenRemoteDocVisitIds.add(id);
    normalizedRemoteDoctorVisits.push({
      doctor_visit_id: id,
      visit_date: normalizeDateOnlyString(String(row?.visit_date || ''), nowIso.slice(0, 10)),
      session_time: String(row?.session_time || '').trim() || undefined,
      doctor_name: docName,
      specialization: String(row?.specialization || '').trim() || undefined,
      campus_notes: String(row?.campus_notes || '').trim() || undefined,
      recorded_by: String(row?.recorded_by || '').trim() || undefined,
      created_at: String(row?.created_at || '').trim() || nowIso,
    });
  });
  let finalDoctorVisits: DoctorVisitSession[] = Array.isArray(currentDb.doctorVisits)
    ? currentDb.doctorVisits
    : [];
  if (normalizedRemoteDoctorVisits.length > 0) {
    const remoteIds = new Set(normalizedRemoteDoctorVisits.map((d) => d.doctor_visit_id));
    const localOnly = finalDoctorVisits.filter((d) => !remoteIds.has(d.doctor_visit_id));
    finalDoctorVisits = [...localOnly, ...normalizedRemoteDoctorVisits];
  }

  // Normalize & merge Doctor Visit Cases
  const rawDoctorVisitCases = Array.isArray(payload.doctorVisitCases) ? payload.doctorVisitCases : [];
  const normalizedRemoteDocCases: DoctorVisitCase[] = [];
  const seenRemoteDocCaseIds = new Set<string>();
  rawDoctorVisitCases.forEach((row) => {
    const id = String(row?.case_id || '').trim();
    const visitId = String(row?.doctor_visit_id || '').trim();
    const stuId = String(row?.student_id || '').trim();
    const complaint = String(row?.complaint || '').trim();
    if (!id || !visitId || !stuId || !complaint || seenRemoteDocCaseIds.has(id)) return;
    seenRemoteDocCaseIds.add(id);
    const stu = studentByIdMap.get(stuId);
    normalizedRemoteDocCases.push({
      case_id: id,
      doctor_visit_id: visitId,
      student_id: stuId,
      student_name: formatStudentName(row?.student_name || stu?.full_name || '') || undefined,
      section: String(row?.section || row?.class || stu?.section || '').trim() || undefined,
      roll_number: String(row?.roll_number || row?.roll_no || stu?.roll_number || '').trim() || undefined,
      complaint,
      findings: String(row?.findings || '').trim() || undefined,
      prescription_or_advice: String(row?.prescription_or_advice || '').trim() || undefined,
      follow_up_needed: parseTruthyFlag(row?.follow_up_needed),
      notes: String(row?.notes || '').trim() || undefined,
      recorded_by: String(row?.recorded_by || '').trim() || undefined,
      created_at: String(row?.created_at || '').trim() || nowIso,
    });
  });
  let finalDoctorVisitCases: DoctorVisitCase[] = Array.isArray(currentDb.doctorVisitCases)
    ? currentDb.doctorVisitCases
    : [];
  if (normalizedRemoteDocCases.length > 0) {
    const remoteIds = new Set(normalizedRemoteDocCases.map((c) => c.case_id));
    const localOnly = finalDoctorVisitCases.filter((c) => !remoteIds.has(c.case_id));
    finalDoctorVisitCases = [...localOnly, ...normalizedRemoteDocCases];
  }

  // Normalize & merge External OPD Records (preserving local image_data_url fallback)
  const rawOpd = Array.isArray(payload.opdRecords) ? payload.opdRecords : [];
  const localOpdById = new Map((currentDb.opdRecords || []).map((o) => [o.opd_id, o]));
  const normalizedRemoteOpd: OpdRecord[] = [];
  const seenRemoteOpdIds = new Set<string>();
  rawOpd.forEach((row) => {
    const id = String(row?.opd_id || '').trim();
    const stuId = String(row?.student_id || '').trim();
    const hospital = String(row?.hospital_or_clinic || '').trim();
    if (!id || !stuId || !hospital || seenRemoteOpdIds.has(id)) return;
    seenRemoteOpdIds.add(id);
    const stu = studentByIdMap.get(stuId);
    const rawStatus = String(row?.status || 'Referred').trim();
    const status: OpdStatus =
      rawStatus === 'Returned' || rawStatus === 'Follow-up' ? rawStatus : 'Referred';
    const prevLocal = localOpdById.get(id);
    const rawFollowUp = String(row?.follow_up_date || '').trim();

    // Parse multi-image URLs/IDs from Google Sheets (newline-separated) or structured `row.images`
    const prevLocalImages = getOpdImages(prevLocal);
    const parsedRemoteImages: OpdImageAttachment[] = [];

    if (Array.isArray(row?.images) && row.images.length > 0) {
      for (const item of row.images) {
        if (!item || typeof item !== 'object') continue;
        const safeUrl = /^https:\/\/[^\s]+$/i.test(String(item.image_url || '').trim())
          ? String(item.image_url).trim()
          : undefined;
        const safeDriveId = String(item.drive_file_id || '').trim() || undefined;
        const safeLabel = String(item.label || '').trim() || undefined;
        const safeMime = String(item.mime_type || '').trim().toLowerCase() || undefined;
        const safeFileName = String(item.file_name || '').trim() || undefined;
        if (safeUrl || safeDriveId) {
          parsedRemoteImages.push({
            drive_file_id: safeDriveId,
            image_url: safeUrl,
            label: safeLabel,
            mime_type: safeMime,
            file_name: safeFileName,
          });
        }
      }
    } else {
      const remoteUrls = String(row?.image_url || '')
        .split(/[\r\n]+/)
        .map((u) => u.trim())
        .filter((u) => /^https:\/\/[^\s]+$/i.test(u));
      const remoteIds = String(row?.drive_file_id || '')
        .split(/[\r\n]+/)
        .map((d) => d.trim())
        .filter(Boolean);
      const count = Math.max(remoteUrls.length, remoteIds.length);
      for (let i = 0; i < count; i++) {
        parsedRemoteImages.push({
          drive_file_id: remoteIds[i] || undefined,
          image_url: remoteUrls[i] || undefined,
        });
      }
    }

    let mergedImages: OpdImageAttachment[] = [];
    if (parsedRemoteImages.length > 0) {
      mergedImages = parsedRemoteImages.map((rem, idx) => {
        const matchedLocal =
          prevLocalImages.find(
            (l) =>
              (rem.drive_file_id && l.drive_file_id === rem.drive_file_id) ||
              (rem.image_url && l.image_url === rem.image_url)
          ) || prevLocalImages[idx];
        return {
          drive_file_id: rem.drive_file_id || matchedLocal?.drive_file_id,
          image_url: rem.image_url || matchedLocal?.image_url,
          image_data_url: matchedLocal?.image_data_url,
          label: rem.label || matchedLocal?.label,
          mime_type: rem.mime_type || matchedLocal?.mime_type,
          file_name: rem.file_name || matchedLocal?.file_name,
        };
      });
      // Preserve any extra local-only attachments not yet uploaded to Drive
      for (const loc of prevLocalImages) {
        if (
          loc.image_data_url &&
          !loc.drive_file_id &&
          !loc.image_url &&
          !mergedImages.some((m) => m.image_data_url === loc.image_data_url)
        ) {
          mergedImages.push(loc);
        }
      }
    } else if (prevLocalImages.length > 0) {
      mergedImages = prevLocalImages;
    }

    const primaryImg = mergedImages[0];
    normalizedRemoteOpd.push({
      opd_id: id,
      student_id: stuId,
      student_name: formatStudentName(row?.student_name || stu?.full_name || '') || undefined,
      section: String(row?.section || row?.class || stu?.section || '').trim() || undefined,
      roll_number: String(row?.roll_number || row?.roll_no || stu?.roll_number || '').trim() || undefined,
      referral_datetime: normalizeDatetimeString(
        String(row?.referral_datetime || ''),
        nowIso.slice(0, 16)
      ),
      hospital_or_clinic: hospital,
      doctor_name: String(row?.doctor_name || '').trim() || undefined,
      reason: String(row?.reason || '').trim() || 'External consultation',
      escort_or_parent: String(row?.escort_or_parent || '').trim() || undefined,
      diagnosis_and_advice: String(row?.diagnosis_and_advice || '').trim() || undefined,
      follow_up_date: rawFollowUp ? normalizeDateOnlyString(rawFollowUp, '') : undefined,
      status,
      drive_file_id: primaryImg?.drive_file_id || undefined,
      image_url: primaryImg?.image_url || undefined,
      image_data_url: primaryImg?.image_data_url || undefined,
      images: mergedImages.length > 0 ? mergedImages : undefined,
      notes: String(row?.notes || '').trim() || undefined,
      recorded_by: String(row?.recorded_by || '').trim() || undefined,
      created_at: String(row?.created_at || '').trim() || nowIso,
    });
  });
  let finalOpdRecords: OpdRecord[] = Array.isArray(currentDb.opdRecords)
    ? currentDb.opdRecords
    : [];
  if (normalizedRemoteOpd.length > 0) {
    const remoteIds = new Set(normalizedRemoteOpd.map((o) => o.opd_id));
    const localOnly = finalOpdRecords.filter((o) => !remoteIds.has(o.opd_id));
    finalOpdRecords = [...localOnly, ...normalizedRemoteOpd];
  }

  // Normalize & merge Medical Camps
  const rawCamps = Array.isArray(payload.medicalCamps) ? payload.medicalCamps : [];
  const normalizedRemoteCamps: MedicalCampRecord[] = [];
  const seenRemoteCampIds = new Set<string>();
  rawCamps.forEach((row) => {
    const id = String(row?.camp_id || '').trim();
    const title = String(row?.camp_title || '').trim();
    if (!id || !title || seenRemoteCampIds.has(id)) return;
    seenRemoteCampIds.add(id);
    normalizedRemoteCamps.push({
      camp_id: id,
      camp_title: title,
      camp_type: String(row?.camp_type || 'General Health').trim(),
      organizer: String(row?.organizer || '').trim() || undefined,
      camp_date: normalizeDateOnlyString(String(row?.camp_date || ''), nowIso.slice(0, 10)),
      target_classes: String(row?.target_classes || '').trim() || undefined,
      doctor_team: String(row?.doctor_team || '').trim() || undefined,
      summary: String(row?.summary || '').trim() || undefined,
      recorded_by: String(row?.recorded_by || '').trim() || undefined,
      created_at: String(row?.created_at || '').trim() || nowIso,
    });
  });
  let finalMedicalCamps: MedicalCampRecord[] = Array.isArray(currentDb.medicalCamps)
    ? currentDb.medicalCamps
    : [];
  if (normalizedRemoteCamps.length > 0) {
    const remoteIds = new Set(normalizedRemoteCamps.map((c) => c.camp_id));
    const localOnly = finalMedicalCamps.filter((c) => !remoteIds.has(c.camp_id));
    finalMedicalCamps = [...localOnly, ...normalizedRemoteCamps];
  }

  // Normalize & merge Camp Screenings
  const rawScreenings = Array.isArray(payload.campScreenings) ? payload.campScreenings : [];
  const normalizedRemoteScreenings: CampScreeningRecord[] = [];
  const seenRemoteScreeningIds = new Set<string>();
  rawScreenings.forEach((row) => {
    const id = String(row?.screening_id || '').trim();
    const campId = String(row?.camp_id || '').trim();
    const stuId = String(row?.student_id || '').trim();
    const findings = String(row?.findings || '').trim();
    if (!id || !campId || !stuId || !findings || seenRemoteScreeningIds.has(id)) return;
    seenRemoteScreeningIds.add(id);
    const stu = studentByIdMap.get(stuId);
    normalizedRemoteScreenings.push({
      screening_id: id,
      camp_id: campId,
      student_id: stuId,
      student_name: formatStudentName(row?.student_name || stu?.full_name || '') || undefined,
      section: String(row?.section || row?.class || stu?.section || '').trim() || undefined,
      roll_number: String(row?.roll_number || row?.roll_no || stu?.roll_number || '').trim() || undefined,
      findings,
      referral_needed: parseTruthyFlag(row?.referral_needed),
      notes: String(row?.notes || '').trim() || undefined,
      recorded_by: String(row?.recorded_by || '').trim() || undefined,
      created_at: String(row?.created_at || '').trim() || nowIso,
    });
  });
  let finalCampScreenings: CampScreeningRecord[] = Array.isArray(currentDb.campScreenings)
    ? currentDb.campScreenings
    : [];
  if (normalizedRemoteScreenings.length > 0) {
    const remoteIds = new Set(normalizedRemoteScreenings.map((s) => s.screening_id));
    const localOnly = finalCampScreenings.filter((s) => !remoteIds.has(s.screening_id));
    finalCampScreenings = [...localOnly, ...normalizedRemoteScreenings];
  }

  // Normalize & merge Annual Health Checkups (Phase 3)
  const rawCheckups = Array.isArray(payload.annualCheckups) ? payload.annualCheckups : [];
  const normalizedRemoteCheckups: AnnualCheckupRecord[] = [];
  const seenRemoteCheckupIds = new Set<string>();
  rawCheckups.forEach((row) => {
    const id = String(row?.checkup_id || '').trim();
    const stuId = String(row?.student_id || '').trim();
    if (!id || !stuId || seenRemoteCheckupIds.has(id)) return;
    seenRemoteCheckupIds.add(id);
    const stu = studentByIdMap.get(stuId);
    const hVal = Number(row?.height_cm);
    const wVal = Number(row?.weight_kg);
    const heightCm = Number.isFinite(hVal) && hVal > 0 ? hVal : undefined;
    const weightKg = Number.isFinite(wVal) && wVal > 0 ? wVal : undefined;
    const rawBmi = Number(row?.bmi);
    const bmi =
      Number.isFinite(rawBmi) && rawBmi > 0
        ? Number(rawBmi.toFixed(1))
        : calculateBmi(heightCm, weightKg);
    const rawFitness = String(row?.general_fitness || 'Fit').trim();
    const generalFitness: AnnualCheckupFitness =
      rawFitness === 'Needs Follow-up' || rawFitness === 'Referred' ? rawFitness : 'Fit';
    const checkupDate = normalizeDateOnlyString(String(row?.checkup_date || ''), nowIso.slice(0, 10));
    normalizedRemoteCheckups.push({
      checkup_id: id,
      academic_year: String(row?.academic_year || '').trim() || getCurrentAcademicYear(checkupDate),
      student_id: stuId,
      student_name: formatStudentName(row?.student_name || stu?.full_name || '') || undefined,
      section: String(row?.section || row?.class || stu?.section || '').trim() || undefined,
      roll_number: String(row?.roll_number || row?.roll_no || stu?.roll_number || '').trim() || undefined,
      checkup_date: checkupDate,
      height_cm: heightCm,
      weight_kg: weightKg,
      bmi,
      vision_left: normalizeSlashTextString(row?.vision_left) || undefined,
      vision_right: normalizeSlashTextString(row?.vision_right) || undefined,
      dental_status: String(row?.dental_status || '').trim() || undefined,
      ent_notes: String(row?.ent_notes || '').trim() || undefined,
      blood_group: String(row?.blood_group || '').trim() || undefined,
      hemoglobin: String(row?.hemoglobin || '').trim() || undefined,
      general_fitness: generalFitness,
      parent_referral: parseTruthyFlag(row?.parent_referral),
      doctor_remarks: String(row?.doctor_remarks || '').trim() || undefined,
      recorded_by: String(row?.recorded_by || '').trim() || undefined,
      created_at: String(row?.created_at || '').trim() || nowIso,
    });
  });
  let finalAnnualCheckups: AnnualCheckupRecord[] = Array.isArray(currentDb.annualCheckups)
    ? currentDb.annualCheckups
    : [];
  if (normalizedRemoteCheckups.length > 0) {
    const remoteIds = new Set(normalizedRemoteCheckups.map((c) => c.checkup_id));
    const localOnly = finalAnnualCheckups.filter((c) => !remoteIds.has(c.checkup_id));
    finalAnnualCheckups = [...localOnly, ...normalizedRemoteCheckups];
  }

  // Normalize & merge Private Menstrual Log (Phase 3 — Nurse & Admin only)
  const rawMenstrual = Array.isArray(payload.menstrualLogs) ? payload.menstrualLogs : [];
  const normalizedRemoteMenstrual: MenstrualLogRecord[] = [];
  const seenRemoteMenstrualIds = new Set<string>();
  rawMenstrual.forEach((row) => {
    const id = String(row?.menstrual_id || '').trim();
    const stuId = String(row?.student_id || '').trim();
    if (!id || !stuId || seenRemoteMenstrualIds.has(id)) return;
    seenRemoteMenstrualIds.add(id);
    const stu = studentByIdMap.get(stuId);
    const rawEnd = String(row?.cycle_end_date || '').trim();
    const padsNum = Number(row?.pads_issued);
    normalizedRemoteMenstrual.push({
      menstrual_id: id,
      student_id: stuId,
      student_name: formatStudentName(row?.student_name || stu?.full_name || '') || undefined,
      section: String(row?.section || row?.class || stu?.section || '').trim() || undefined,
      roll_number: String(row?.roll_number || row?.roll_no || stu?.roll_number || '').trim() || undefined,
      cycle_start_date: normalizeDateOnlyString(
        String(row?.cycle_start_date || ''),
        nowIso.slice(0, 10)
      ),
      cycle_end_date: rawEnd ? normalizeDateOnlyString(rawEnd, '') : undefined,
      flow_or_pain_notes: String(row?.flow_or_pain_notes || '').trim() || undefined,
      pads_issued: Number.isFinite(padsNum) && padsNum > 0 ? Math.floor(padsNum) : undefined,
      item_id: String(row?.item_id || '').trim() || undefined,
      item_name: String(row?.item_name || '').trim() || undefined,
      irregular_flag: parseTruthyFlag(row?.irregular_flag),
      private_notes: String(row?.private_notes || '').trim() || undefined,
      recorded_by: String(row?.recorded_by || '').trim() || undefined,
      created_at: String(row?.created_at || '').trim() || nowIso,
    });
  });
  let finalMenstrualLogs: MenstrualLogRecord[] = Array.isArray(currentDb.menstrualLogs)
    ? currentDb.menstrualLogs
    : [];
  if (normalizedRemoteMenstrual.length > 0) {
    const remoteIds = new Set(normalizedRemoteMenstrual.map((m) => m.menstrual_id));
    const localOnly = finalMenstrualLogs.filter((m) => !remoteIds.has(m.menstrual_id));
    finalMenstrualLogs = [...localOnly, ...normalizedRemoteMenstrual];
  }

  // Normalize & merge Student Medical Reports (preserving local image_data_url fallback & multi-page Drive links)
  const validReportCategories = new Set<MedicalReportCategory>([
    'Lab Test',
    'Prescription',
    'Scan / X-Ray',
    'Vaccination',
    'Specialist Note',
    'Discharge Summary',
    'Other',
  ]);
  const rawReports = Array.isArray(payload.medicalReports) ? payload.medicalReports : [];
  const localReportsById = new Map(
    (currentDb.medicalReports || []).map((r) => [r.report_id, r])
  );
  const normalizedRemoteReports: MedicalReportRecord[] = [];
  const seenRemoteReportIds = new Set<string>();
  rawReports.forEach((row) => {
    const id = String(row?.report_id || '').trim();
    const stuId = String(row?.student_id || '').trim();
    const title = String(row?.report_title || '').trim();
    if (!id || !stuId || !title || seenRemoteReportIds.has(id)) return;
    seenRemoteReportIds.add(id);
    const stu = studentByIdMap.get(stuId);
    const rawCat = String(row?.category || 'Lab Test').trim() as MedicalReportCategory;
    const category: MedicalReportCategory = validReportCategories.has(rawCat)
      ? rawCat
      : 'Other';
    const prevLocal = localReportsById.get(id);
    const prevLocalImages = getMedicalReportImages(prevLocal);
    const parsedRemoteImages: OpdImageAttachment[] = [];

    if (Array.isArray(row?.images) && row.images.length > 0) {
      for (const item of row.images) {
        if (!item || typeof item !== 'object') continue;
        const safeUrl = /^https:\/\/[^\s]+$/i.test(String(item.image_url || '').trim())
          ? String(item.image_url).trim()
          : undefined;
        const safeDriveId = String(item.drive_file_id || '').trim() || undefined;
        const safeLabel = String(item.label || '').trim() || undefined;
        const safeMime = String(item.mime_type || '').trim().toLowerCase() || undefined;
        const safeFileName = String(item.file_name || '').trim() || undefined;
        if (safeUrl || safeDriveId) {
          parsedRemoteImages.push({
            drive_file_id: safeDriveId,
            image_url: safeUrl,
            label: safeLabel,
            mime_type: safeMime,
            file_name: safeFileName,
          });
        }
      }
    } else {
      const remoteUrls = String(row?.image_url || '')
        .split(/[\r\n]+/)
        .map((u) => u.trim())
        .filter((u) => /^https:\/\/[^\s]+$/i.test(u));
      const remoteIds = String(row?.drive_file_id || '')
        .split(/[\r\n]+/)
        .map((d) => d.trim())
        .filter(Boolean);
      const count = Math.max(remoteUrls.length, remoteIds.length);
      for (let i = 0; i < count; i++) {
        parsedRemoteImages.push({
          drive_file_id: remoteIds[i] || undefined,
          image_url: remoteUrls[i] || undefined,
        });
      }
    }

    let mergedImages: OpdImageAttachment[] = [];
    if (parsedRemoteImages.length > 0) {
      mergedImages = parsedRemoteImages.map((rem, idx) => {
        const matchedLocal =
          prevLocalImages.find(
            (l) =>
              (rem.drive_file_id && l.drive_file_id === rem.drive_file_id) ||
              (rem.image_url && l.image_url === rem.image_url)
          ) || prevLocalImages[idx];
        return {
          drive_file_id: rem.drive_file_id || matchedLocal?.drive_file_id,
          image_url: rem.image_url || matchedLocal?.image_url,
          image_data_url: matchedLocal?.image_data_url,
          label: rem.label || matchedLocal?.label,
          mime_type: rem.mime_type || matchedLocal?.mime_type,
          file_name: rem.file_name || matchedLocal?.file_name,
        };
      });
      for (const loc of prevLocalImages) {
        if (
          loc.image_data_url &&
          !loc.drive_file_id &&
          !loc.image_url &&
          !mergedImages.some((m) => m.image_data_url === loc.image_data_url)
        ) {
          mergedImages.push(loc);
        }
      }
    } else if (prevLocalImages.length > 0) {
      mergedImages = prevLocalImages;
    }

    const primaryImg = mergedImages[0];
    normalizedRemoteReports.push({
      report_id: id,
      student_id: stuId,
      student_name: formatStudentName(row?.student_name || stu?.full_name || '') || undefined,
      section: String(row?.section || row?.class || stu?.section || '').trim() || undefined,
      roll_number:
        String(row?.roll_number || row?.roll_no || stu?.roll_number || '').trim() || undefined,
      report_date: normalizeDateOnlyString(String(row?.report_date || ''), nowIso.slice(0, 10)),
      report_title: title,
      category,
      hospital_or_lab: String(row?.hospital_or_lab || '').trim() || undefined,
      doctor_name: String(row?.doctor_name || '').trim() || undefined,
      summary_notes: String(row?.summary_notes || '').trim() || undefined,
      drive_file_id: primaryImg?.drive_file_id || undefined,
      image_url: primaryImg?.image_url || undefined,
      image_data_url: primaryImg?.image_data_url || undefined,
      images: mergedImages.length > 0 ? mergedImages : undefined,
      recorded_by: String(row?.recorded_by || '').trim() || undefined,
      created_at: String(row?.created_at || '').trim() || nowIso,
      updated_at: String(row?.updated_at || '').trim() || undefined,
    });
  });
  let finalMedicalReports: MedicalReportRecord[] = Array.isArray(currentDb.medicalReports)
    ? currentDb.medicalReports
    : [];
  if (normalizedRemoteReports.length > 0) {
    const remoteIds = new Set(normalizedRemoteReports.map((r) => r.report_id));
    const localOnly = finalMedicalReports.filter((r) => !remoteIds.has(r.report_id));
    finalMedicalReports = [...localOnly, ...normalizedRemoteReports];
  }

  return {
    students: finalStudents,
    visits: finalVisits,
    measurements: finalMeasurements,
    healthProfiles: finalProfiles,
    dispatches: currentDb.dispatches,
    users: finalUsers,
    classes: mergedClasses,
    medicines: finalMedicines,
    items: finalItems,
    stockTransactions: finalTxns,
    bills: finalBills,
    doctorVisits: finalDoctorVisits,
    doctorVisitCases: finalDoctorVisitCases,
    opdRecords: finalOpdRecords,
    medicalCamps: finalMedicalCamps,
    campScreenings: finalCampScreenings,
    annualCheckups: finalAnnualCheckups,
    menstrualLogs: finalMenstrualLogs,
    medicalReports: finalMedicalReports,
    settings: resolvedSettings,
  };
}

/**
 * Generates RFC 4180 compliant CSV string with UTF-8 BOM for Excel/Google Sheets compatibility
 */
export function generateVisitsCSV(
  entries: DailyLogEntry[],
  settings?: Partial<InfirmarySettings> | null
): string {
  const headers = [
    'Sr No',
    'Visit ID',
    'Date',
    'Time',
    'Shift',
    'Student Name',
    'Roll No',
    'Class',
    'Reason / Health Concern',
    'Observations',
    'Care Provided',
    'Medicine Status',
    'Medicine Name',
    'Dosage',
    'Route',
    'Administration Time',
    'Item Used',
    'Recorded By',
  ];

  const escapeCSV = (val: string | number | undefined | null) => {
    let s = stripRichFormatting(String(val ?? '')).trim();
    if (/^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
    }
    if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = entries.map((entry, idx) => {
    const v = entry.visit;
    const stu = entry.student;
    const dt = v.visit_datetime || '';
    const datePart = dt.length >= 10 ? dt.slice(0, 10) : '';
    const timePart = formatTimeFromDatetime(dt);
    const shiftLabel = formatShiftPeriodLabel(resolveVisitShiftPeriod(v, settings));
    const itemUsed = v.item_name
      ? `${v.item_name}${v.item_qty ? ` (x${v.item_qty})` : ''}`
      : '';

    return [
      idx + 1,
      v.visit_id,
      datePart,
      timePart,
      shiftLabel,
      stu.full_name,
      stu.roll_number,
      stu.section,
      v.reason,
      v.observations,
      v.action_taken,
      v.medicine_status === 'given'
        ? 'Medicine Given'
        : v.medicine_status === 'none'
          ? 'No Medicine'
          : 'Not Recorded',
      v.medicine_name,
      normalizeDosageString(v.dosage) ? `${normalizeDosageString(v.dosage)} ${v.dosage_unit || ''}`.trim() : '',
      v.route,
      v.administration_time,
      itemUsed,
      v.recorded_by,
    ].map(escapeCSV).join(',');
  });

  // Prepend UTF-8 Byte Order Mark (\uFEFF) so Microsoft Excel opens accented Indian names & punctuation cleanly
  return '\uFEFF' + [headers.map(escapeCSV).join(','), ...rows].join('\r\n');
}

export function downloadCSVFile(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ---- PHASE 3: HEALTH TRENDS & INSIGHTS (FREQUENT VISITORS + COMMON ISSUES/ILLNESSES) ----

const ISSUE_CATEGORY_RULES: Array<{ key: string; label: string; pattern: RegExp }> = [
  { key: 'fever', label: 'Fever / High Temperature', pattern: /\b(fevers?|pyrexia|temp|temperature|chills?|viral)\b/i },
  { key: 'headache', label: 'Headache / Migraine', pattern: /\b(headaches?|head\s*aches?|migraines?|head\s*pain)\b/i },
  { key: 'stomach', label: 'Stomach Ache / Gastric', pattern: /\b(stomach|abdomen|abdominal|tummy|gastric|acidity|indigestion|diarrhea|diarrhoea|loose\s*motions?|constipation|cramps?\s*stomach)\b/i },
  { key: 'cold_cough', label: 'Cold / Cough / Sore Throat', pattern: /\b(colds?|coughs?|coughing|sore\s*throat|throat|flu|runny\s*nose|sneez\w*|nasal|congestion|sinus\w*|tonsillitis)\b/i },
  { key: 'injury', label: 'Injury / Wound / Sprain', pattern: /\b(injur\w*|cuts?|wounds?|bruis\w*|sprain\w*|scrap\w*|abrasions?|bleed\w*|fall\w*|fell|fractur\w*|burns?|burned|blisters?|twist\w*|bandage\w*|dressing|sports?\s*injur\w*)\b/i },
  { key: 'vomiting', label: 'Vomiting / Nausea', pattern: /\b(vomit\w*|nausea\w*|throwing\s*up|motion\s*sickness)\b/i },
  { key: 'dizziness', label: 'Dizziness / Weakness / Fainting', pattern: /\b(dizz\w*|faint\w*|weakness|fatigue|tired\w*|giddiness|dehydrat\w*|heat\s*exhaustion|low\s*bp)\b/i },
  { key: 'skin', label: 'Skin Rash / Allergy / Itching', pattern: /\b(rash\w*|allerg\w*|itch\w*|skin|hives?|insect\s*bites?|mosquito\s*bites?|fungal|boils?|eczema|redness)\b/i },
  { key: 'eye_ear_dental', label: 'Eye / Ear / Toothache', pattern: /\b(eyes?|conjunctivitis|ear\s*aches?|ear\s*pain|earaches?|tooth\w*|teeth|dental|gums?|jaw)\b/i },
  { key: 'body_pain', label: 'Body / Joint / Back Pain', pattern: /\b(body\s*aches?|body\s*pain|back\s*pain|neck\s*pain|leg\s*pain|knee\s*pain|joint\s*pain|muscles?|cramps?)\b/i },
  { key: 'breathing', label: 'Breathing / Asthma / Wheezing', pattern: /\b(asthma\w*|wheez\w*|breath\w*|inhaler|chest\s*tight\w*|shortness\s*of\s*breath)\b/i },
  { key: 'menstrual', label: 'Menstrual Discomfort / Cramps', pattern: /\b(periods?|menstrual|dysmenorrhea|menstruation)\b/i },
];

export function normalizeIssueCategory(rawReason: string): { key: string; label: string } {
  const clean = stripRichFormatting(String(rawReason || '')).trim();
  if (!clean || /^(?:\[encrypted\s+record\b|enc:v\d+:)/i.test(clean)) {
    return { key: 'other', label: 'General / Unspecified' };
  }
  for (const rule of ISSUE_CATEGORY_RULES) {
    if (rule.pattern.test(clean)) {
      return { key: rule.key, label: rule.label };
    }
  }
  const normalizedTitle = clean
    .replace(/\s+/g, ' ')
    .slice(0, 42)
    .replace(/\b\w/g, (c) => c.toUpperCase());
  const slug = normalizedTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return {
    key: slug || 'other',
    label: normalizedTitle,
  };
}

function getTimeframeStartDate(
  timeframe: HealthInsightsTimeframe,
  referenceDate: string
): string | null {
  if (timeframe === 'all') return null;
  const cleanRef = String(referenceDate || getLocalIsoDate()).slice(0, 10);
  const parts = cleanRef.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const refDate = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  if (timeframe === '7d') {
    refDate.setUTCDate(refDate.getUTCDate() - 6);
    return refDate.toISOString().slice(0, 10);
  }
  if (timeframe === '30d') {
    refDate.setUTCDate(refDate.getUTCDate() - 29);
    return refDate.toISOString().slice(0, 10);
  }
  // 'term' -> Last 120 days (approx 1 school term)
  refDate.setUTCDate(refDate.getUTCDate() - 119);
  return refDate.toISOString().slice(0, 10);
}

interface UnifiedClinicalEvent {
  source: 'visit' | 'doctor' | 'opd';
  studentId: string;
  studentName?: string;
  section?: string;
  rollNumber?: string;
  date: string;
  reason: string;
}

function collectUnifiedClinicalEvents(params: {
  visits: VisitRecord[];
  doctorVisits?: DoctorVisitSession[];
  doctorVisitCases?: DoctorVisitCase[];
  opdRecords?: OpdRecord[];
  includePrograms?: boolean;
  timeframe: HealthInsightsTimeframe;
  referenceDate: string;
}): UnifiedClinicalEvent[] {
  const startDate = getTimeframeStartDate(params.timeframe, params.referenceDate);
  const inRange = (dateStr: string) => {
    if (!dateStr) return false;
    if (!startDate) return true;
    return dateStr >= startDate;
  };

  const events: UnifiedClinicalEvent[] = [];
  for (const v of params.visits) {
    const d = extractDatePart(v.visit_datetime);
    if (!inRange(d)) continue;
    events.push({
      source: 'visit',
      studentId: v.student_id,
      studentName: v.student_name,
      section: v.section || v.class,
      rollNumber: v.roll_number || v.roll_no,
      date: d,
      reason: v.reason || '',
    });
  }

  if (params.includePrograms) {
    const sessDateById = new Map(
      (params.doctorVisits || []).map((s) => [s.doctor_visit_id, extractDatePart(s.visit_date)])
    );
    for (const c of params.doctorVisitCases || []) {
      const d = sessDateById.get(c.doctor_visit_id) || extractDatePart(c.created_at);
      if (!inRange(d)) continue;
      events.push({
        source: 'doctor',
        studentId: c.student_id,
        studentName: c.student_name,
        section: c.section,
        rollNumber: c.roll_number,
        date: d,
        reason: c.complaint || '',
      });
    }

    for (const o of params.opdRecords || []) {
      const d = extractDatePart(o.referral_datetime);
      if (!inRange(d)) continue;
      events.push({
        source: 'opd',
        studentId: o.student_id,
        studentName: o.student_name,
        section: o.section,
        rollNumber: o.roll_number,
        date: d,
        reason: o.reason || '',
      });
    }
  }

  return events;
}

export function computeFrequentVisitors(params: {
  students: StudentRecord[];
  visits: VisitRecord[];
  doctorVisits?: DoctorVisitSession[];
  doctorVisitCases?: DoctorVisitCase[];
  opdRecords?: OpdRecord[];
  timeframe?: HealthInsightsTimeframe;
  sectionFilter?: string;
  includePrograms?: boolean;
  minVisits?: number;
  referenceDate?: string;
}): FrequentVisitorInsight[] {
  const timeframe = params.timeframe || '30d';
  const refDate = params.referenceDate || getLocalIsoDate();
  const secFilter = (params.sectionFilter || 'ALL').trim().toLowerCase();
  const minVisits = Math.max(1, params.minVisits ?? 1);

  const studentMap = new Map(params.students.map((s) => [s.student_id, s]));
  const events = collectUnifiedClinicalEvents({
    visits: params.visits,
    doctorVisits: params.doctorVisits,
    doctorVisitCases: params.doctorVisitCases,
    opdRecords: params.opdRecords,
    includePrograms: params.includePrograms ?? true,
    timeframe,
    referenceDate: refDate,
  });

  const buckets = new Map<
    string,
    {
      student: StudentRecord;
      visitCount: number;
      doctorCaseCount: number;
      opdCount: number;
      lastVisitDate: string;
      reasonCounts: Map<string, number>;
      recentReasons: Array<{ date: string; reason: string }>;
    }
  >();

  for (const ev of events) {
    const stu: StudentRecord = studentMap.get(ev.studentId) ?? {
      student_id: ev.studentId,
      full_name: ev.studentName || 'Unknown Student',
      section: normalizeSectionName(ev.section || 'Unassigned'),
      roll_number: ev.rollNumber || '-',
      active_status: 'Active',
      created_at: ev.date,
      updated_at: ev.date,
    };

    if (secFilter !== 'all' && stu.section.toLowerCase() !== secFilter) {
      continue;
    }

    let bucket = buckets.get(stu.student_id);
    if (!bucket) {
      bucket = {
        student: stu,
        visitCount: 0,
        doctorCaseCount: 0,
        opdCount: 0,
        lastVisitDate: ev.date,
        reasonCounts: new Map(),
        recentReasons: [],
      };
      buckets.set(stu.student_id, bucket);
    }

    if (ev.source === 'visit') bucket.visitCount++;
    else if (ev.source === 'doctor') bucket.doctorCaseCount++;
    else if (ev.source === 'opd') bucket.opdCount++;

    if (ev.date > bucket.lastVisitDate) {
      bucket.lastVisitDate = ev.date;
    }
    const cat = normalizeIssueCategory(ev.reason);
    bucket.reasonCounts.set(cat.label, (bucket.reasonCounts.get(cat.label) || 0) + 1);
    const cleanReason = stripRichFormatting(ev.reason).trim();
    if (cleanReason) {
      bucket.recentReasons.push({ date: ev.date, reason: cleanReason });
    }
  }

  return Array.from(buckets.values())
    .map((b) => {
      const totalVisits = b.visitCount + b.doctorCaseCount + b.opdCount;
      const topReasons = Array.from(b.reasonCounts.entries())
        .map(([label, count]) => ({ label, count }))
        .sort((a, c) => c.count - a.count || a.label.localeCompare(c.label))
        .slice(0, 3);
      const recentReasons = b.recentReasons
        .sort((a, c) => c.date.localeCompare(a.date))
        .map((r) => r.reason)
        .filter((r, i, arr) => arr.indexOf(r) === i)
        .slice(0, 4);

      return {
        student: b.student,
        totalVisits,
        visitCount: b.visitCount,
        doctorCaseCount: b.doctorCaseCount,
        opdCount: b.opdCount,
        lastVisitDate: b.lastVisitDate,
        topReasons,
        recentReasons,
      };
    })
    .filter((item) => item.totalVisits >= minVisits)
    .sort((a, b) => {
      if (b.totalVisits !== a.totalVisits) return b.totalVisits - a.totalVisits;
      if (b.lastVisitDate !== a.lastVisitDate) return b.lastVisitDate.localeCompare(a.lastVisitDate);
      return a.student.full_name.localeCompare(b.student.full_name);
    });
}

export function computeCommonIssues(params: {
  students: StudentRecord[];
  visits: VisitRecord[];
  doctorVisits?: DoctorVisitSession[];
  doctorVisitCases?: DoctorVisitCase[];
  opdRecords?: OpdRecord[];
  timeframe?: HealthInsightsTimeframe;
  sectionFilter?: string;
  includePrograms?: boolean;
  referenceDate?: string;
}): CommonIssueInsight[] {
  const timeframe = params.timeframe || '30d';
  const refDate = params.referenceDate || getLocalIsoDate();
  const recent7dCutoff = getTimeframeStartDate('7d', refDate) || '';
  const secFilter = (params.sectionFilter || 'ALL').trim().toLowerCase();

  const studentMap = new Map(params.students.map((s) => [s.student_id, s]));
  const events = collectUnifiedClinicalEvents({
    visits: params.visits,
    doctorVisits: params.doctorVisits,
    doctorVisitCases: params.doctorVisitCases,
    opdRecords: params.opdRecords,
    includePrograms: params.includePrograms ?? true,
    timeframe,
    referenceDate: refDate,
  });

  const issueBuckets = new Map<
    string,
    {
      issueKey: string;
      label: string;
      totalCases: number;
      recent7dCount: number;
      classCounts: Map<string, number>;
      studentsMap: Map<
        string,
        {
          student: StudentRecord;
          count: number;
          lastDate: string;
          sampleReasons: string[];
        }
      >;
    }
  >();

  for (const ev of events) {
    const stu: StudentRecord = studentMap.get(ev.studentId) ?? {
      student_id: ev.studentId,
      full_name: ev.studentName || 'Unknown Student',
      section: normalizeSectionName(ev.section || 'Unassigned'),
      roll_number: ev.rollNumber || '-',
      active_status: 'Active',
      created_at: ev.date,
      updated_at: ev.date,
    };

    if (secFilter !== 'all' && stu.section.toLowerCase() !== secFilter) {
      continue;
    }

    const cat = normalizeIssueCategory(ev.reason);
    let bucket = issueBuckets.get(cat.key);
    if (!bucket) {
      bucket = {
        issueKey: cat.key,
        label: cat.label,
        totalCases: 0,
        recent7dCount: 0,
        classCounts: new Map(),
        studentsMap: new Map(),
      };
      issueBuckets.set(cat.key, bucket);
    }

    bucket.totalCases++;
    if (recent7dCutoff && ev.date >= recent7dCutoff) {
      bucket.recent7dCount++;
    }
    const secName = stu.section || 'Unassigned';
    bucket.classCounts.set(secName, (bucket.classCounts.get(secName) || 0) + 1);

    let stuEntry = bucket.studentsMap.get(stu.student_id);
    if (!stuEntry) {
      stuEntry = {
        student: stu,
        count: 0,
        lastDate: ev.date,
        sampleReasons: [],
      };
      bucket.studentsMap.set(stu.student_id, stuEntry);
    }
    stuEntry.count++;
    if (ev.date > stuEntry.lastDate) stuEntry.lastDate = ev.date;
    const trimmedReason = stripRichFormatting(ev.reason).trim();
    if (trimmedReason && !stuEntry.sampleReasons.includes(trimmedReason) && stuEntry.sampleReasons.length < 3) {
      stuEntry.sampleReasons.push(trimmedReason);
    }
  }

  return Array.from(issueBuckets.values())
    .map((b) => ({
      issueKey: b.issueKey,
      label: b.label,
      totalCases: b.totalCases,
      uniqueStudentCount: b.studentsMap.size,
      recent7dCount: b.recent7dCount,
      classBreakdown: Array.from(b.classCounts.entries())
        .map(([section, count]) => ({ section, count }))
        .sort((a, c) => c.count - a.count || a.section.localeCompare(c.section)),
      affectedStudents: Array.from(b.studentsMap.values()).sort(
        (a, c) =>
          c.count - a.count ||
          c.lastDate.localeCompare(a.lastDate) ||
          a.student.full_name.localeCompare(c.student.full_name)
      ),
    }))
    .sort((a, b) => {
      if (b.totalCases !== a.totalCases) return b.totalCases - a.totalCases;
      if (b.uniqueStudentCount !== a.uniqueStudentCount) return b.uniqueStudentCount - a.uniqueStudentCount;
      return a.label.localeCompare(b.label);
    });
}

/**
 * Merges default stock categories with custom categories already saved on
 * inventory records or cached locally, deduplicating case-insensitively while
 * keeping fallback buckets like "General" / "Other" at the end of the list.
 */
export function mergeUniqueCategories(
  defaults: readonly string[],
  ...sources: Array<ReadonlyArray<string | undefined | null> | undefined>
): string[] {
  const seen = new Set<string>();
  const baseList: string[] = [];
  const trailingBuckets: string[] = [];

  for (const raw of defaults) {
    const clean = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (key === 'general' || key === 'other') {
      trailingBuckets.push(clean);
    } else {
      baseList.push(clean);
    }
  }

  const customList: string[] = [];
  for (const source of sources) {
    if (!source) continue;
    for (const raw of source) {
      const clean = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      customList.push(clean);
    }
  }

  customList.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  return [...baseList, ...customList, ...trailingBuckets];
}

export interface SheetsSyncHealth {
  writeBlocked: boolean;
  unsyncedCount: number;
  unsyncedVisitsCount: number;
  unsyncedStockTxnsCount: number;
  lastError: string | null;
  lastSyncedAt: string | null;
}

export type AppsScriptErrorKind =
  | 'permission'
  | 'lock_timeout'
  | 'duplicate'
  | 'unsupported'
  | 'other';

export interface ClassifiedAppsScriptError {
  kind: AppsScriptErrorKind;
  friendlyMessage: string;
  rawMessage: string;
}

/**
 * Classifies Google Apps Script error messages (including localized Japanese/non-English
 * Google Cloud Run responses) into actionable categories so the server can pause retries
 * cleanly on permission errors instead of flooding logs.
 */
export function classifyAppsScriptError(rawMessage: unknown): ClassifiedAppsScriptError {
  const raw = String(rawMessage ?? '').trim();
  const lower = raw.toLowerCase();

  if (lower.includes('duplicate')) {
    return {
      kind: 'duplicate',
      friendlyMessage: 'Record already exists in Google Sheets.',
      rawMessage: raw,
    };
  }

  const isPermission =
    lower.includes('permission') ||
    lower.includes('access the requested document') ||
    lower.includes('do not have access') ||
    lower.includes('protected sheet') ||
    lower.includes('protected range') ||
    lower.includes('authorization is required') ||
    lower.includes('unauthorized') ||
    raw.includes('権限がありません') ||
    raw.includes('アクセスする権限') ||
    raw.includes('保護された') ||
    lower.includes('autorisation') ||
    lower.includes('permiso') ||
    lower.includes('berechtigung');

  if (isPermission) {
    return {
      kind: 'permission',
      friendlyMessage:
        'Google Sheets write permission denied. Verify that the Google account owning the Apps Script Web App has Editor access to the spreadsheet (and no Protected Sheet rules block it), deployed as "Execute as: Me" with "Who has access: Anyone".',
      rawMessage: raw,
    };
  }

  const isLockTimeout =
    lower.includes('lock timeout') ||
    lower.includes('another process was holding the lock') ||
    lower.includes('could not obtain lock') ||
    raw.includes('ロックのタイムアウト') ||
    raw.includes('ロックを保持');

  if (isLockTimeout) {
    return {
      kind: 'lock_timeout',
      friendlyMessage: 'Google Sheets was busy (lock timeout); the server will retry shortly.',
      rawMessage: raw,
    };
  }

  if (lower.includes('unsupported action')) {
    return {
      kind: 'unsupported',
      friendlyMessage: raw,
      rawMessage: raw,
    };
  }

  return {
    kind: 'other',
    friendlyMessage: raw || 'Google Sheets returned an unexpected error.',
    rawMessage: raw,
  };
}

const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const MONTH_NAMES_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const MONTH_NAMES_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function isValidYearMonth(month?: string | null): month is string {
  return typeof month === 'string' && YEAR_MONTH_RE.test(month.trim());
}

export function getCurrentLocalYearMonth(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatYearMonthLabel(month: string, short = false): string {
  if (!isValidYearMonth(month)) return month;
  const [yStr, mStr] = month.trim().split('-');
  const mIdx = Number(mStr) - 1;
  const names = short ? MONTH_NAMES_SHORT : MONTH_NAMES_FULL;
  return `${names[mIdx] || mStr} ${yStr}`;
}

export function shiftYearMonth(month: string, deltaMonths: number): string {
  if (!isValidYearMonth(month)) return getCurrentLocalYearMonth();
  const [yStr, mStr] = month.trim().split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function extractYearMonthFromDate(value?: string | null): string | null {
  const datePart = extractDatePart(value || '');
  if (datePart.length >= 7) {
    const ym = datePart.slice(0, 7);
    if (YEAR_MONTH_RE.test(ym)) return ym;
  }
  return null;
}

/**
 * Returns sorted descending YYYY-MM options covering every month that has any
 * dated record in the database plus the current local month and recent months.
 */
export function getAvailableMonths(
  db: Partial<NurseDatabase>,
  now: Date = new Date()
): string[] {
  const set = new Set<string>();
  const currentYm = getCurrentLocalYearMonth(now);
  set.add(currentYm);
  for (let i = 1; i <= 5; i++) {
    set.add(shiftYearMonth(currentYm, -i));
  }

  const addDate = (val?: string | null) => {
    const ym = extractYearMonthFromDate(val);
    if (ym) set.add(ym);
  };

  for (const v of db.visits || []) addDate(v.visit_datetime || v.created_at);
  for (const m of db.measurements || []) addDate(m.measurement_date || m.updated_at);
  for (const h of db.healthProfiles || []) addDate(h.date_recorded || h.last_reviewed);
  for (const b of db.bills || []) addDate(b.bill_date || b.created_at);
  for (const t of db.stockTransactions || []) addDate(t.created_at);
  for (const dv of db.doctorVisits || []) addDate(dv.visit_date || dv.created_at);
  for (const dc of db.doctorVisitCases || []) addDate(dc.created_at);
  for (const o of db.opdRecords || []) addDate(o.referral_datetime || o.created_at);
  for (const c of db.medicalCamps || []) addDate(c.camp_date || c.created_at);
  for (const cs of db.campScreenings || []) addDate(cs.created_at);
  for (const ac of db.annualCheckups || []) addDate(ac.checkup_date || ac.created_at);
  for (const ml of db.menstrualLogs || []) addDate(ml.cycle_start_date || ml.created_at);
  for (const mr of db.medicalReports || []) addDate(mr.report_date || mr.created_at);

  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

/**
 * Filters all dated registers in NurseDatabase to a single YYYY-MM calendar month
 * while preserving the master student roster and live inventory items/medicines
 * needed for lookups and current-stock snapshots.
 */
export function filterDatabaseByMonth(
  db: NurseDatabase,
  month?: string | null
): NurseDatabase {
  if (!isValidYearMonth(month)) return db;
  const target = month.trim();
  const inMonth = (val?: string | null): boolean => extractYearMonthFromDate(val) === target;

  const matchedDoctorVisits = (db.doctorVisits || []).filter((dv) =>
    inMonth(dv.visit_date || dv.created_at)
  );
  const matchedDoctorVisitIds = new Set(matchedDoctorVisits.map((dv) => dv.doctor_visit_id));
  const matchedDoctorCases = (db.doctorVisitCases || []).filter(
    (c) => matchedDoctorVisitIds.has(c.doctor_visit_id) || inMonth(c.created_at)
  );

  const matchedCamps = (db.medicalCamps || []).filter((c) =>
    inMonth(c.camp_date || c.created_at)
  );
  const matchedCampIds = new Set(matchedCamps.map((c) => c.camp_id));
  const matchedCampScreenings = (db.campScreenings || []).filter(
    (s) => matchedCampIds.has(s.camp_id) || inMonth(s.created_at)
  );

  return {
    ...db,
    visits: (db.visits || []).filter((v) => inMonth(v.visit_datetime || v.created_at)),
    measurements: (db.measurements || []).filter((m) =>
      inMonth(m.measurement_date || m.updated_at)
    ),
    healthProfiles: (db.healthProfiles || []).filter((h) =>
      inMonth(h.date_recorded || h.last_reviewed)
    ),
    bills: (db.bills || []).filter((b) => inMonth(b.bill_date || b.created_at)),
    stockTransactions: (db.stockTransactions || []).filter((t) => inMonth(t.created_at)),
    doctorVisits: matchedDoctorVisits,
    doctorVisitCases: matchedDoctorCases,
    opdRecords: (db.opdRecords || []).filter((o) =>
      inMonth(o.referral_datetime || o.created_at)
    ),
    medicalCamps: matchedCamps,
    campScreenings: matchedCampScreenings,
    annualCheckups: (db.annualCheckups || []).filter((ac) =>
      inMonth(ac.checkup_date || ac.created_at)
    ),
    menstrualLogs: (db.menstrualLogs || []).filter((ml) =>
      inMonth(ml.cycle_start_date || ml.created_at)
    ),
    medicalReports: (db.medicalReports || []).filter((mr) =>
      inMonth(mr.report_date || mr.created_at)
    ),
  };
}





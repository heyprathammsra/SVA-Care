import React, { useState, useMemo, useRef } from 'react';
import { matchesFuzzySearch } from '../utils/fuzzySearch';
import {
  Stethoscope,
  Building2,
  HeartPulse,
  Plus,
  Search,
  Pencil,
  Trash2,
  ChevronDown,
  ChevronUp,
  Camera,
  ExternalLink,
  Eye,
  X,
  Check,
  AlertCircle,
  CheckCircle2,
  UserPlus,
  Calendar,
  Clock,
  FileText,
  Image as ImageIcon,
  ClipboardCheck,
  Lock,
  TrendingUp,
  ArrowLeft,
  ArrowRight,
  Download,
  Loader2,
} from 'lucide-react';
import {
  formatTimeFromDatetime,
  formatStudentName,
  getCurrentAcademicYear,
  computeFrequentVisitors,
  computeCommonIssues,
  getOpdImages,
  getAttachmentDisplayName,
  getAvailableMonths,
  getCurrentLocalYearMonth,
  formatYearMonthLabel,
  type StudentRecord,
  type VisitRecord,
  type ItemInventoryRecord,
  type DoctorVisitSession,
  type DoctorVisitCase,
  type OpdRecord,
  type OpdImageAttachment,
  type OpdStatus,
  type MedicalCampRecord,
  type CampScreeningRecord,
  type AnnualCheckupRecord,
  type MenstrualLogRecord,
  type MeasurementRecord,
  type NurseDatabase,
} from '../utils/nurseLogic';
import {
  downloadSheetPdf,
  type DownloadableExcelTab,
  type DownloadableSheetTab,
} from '../utils/pdfExport';
import { getTodayLocalDateString, getNowLocalDatetimeString } from '../utils/seedData';
import { CustomSelect } from './CustomSelect';
import { DateTimePicker } from './DateTimePicker';
import { ModalDialog } from './ModalDialog';
import { AnnualCheckupTab } from './AnnualCheckupTab';
import { MenstrualHealthTab } from './MenstrualHealthTab';
import { HealthInsightsTab } from './HealthInsightsTab';
import { ExportPeriodPicker, type ExportPeriodMode } from './ExportPeriodPicker';
import {
  DriveAttachmentImage,
  ClinicalAttachmentViewer,
  CLINICAL_FILE_ACCEPT,
  isSupportedClinicalUploadFile,
  prepareClinicalUploadFile,
  hasRenderableAttachment,
  buildDriveViewLink,
} from './DriveAttachmentImage';
import { SmartAutocompleteInput, SmartAutocompleteTextarea } from './SmartAutocomplete';

export interface ProgramsActionResult {
  ok: boolean;
  message: string;
}

interface ProgramsWorkspaceViewProps {
  students: StudentRecord[];
  classes: string[];
  visits: VisitRecord[];
  items: ItemInventoryRecord[];
  doctorVisits: DoctorVisitSession[];
  doctorVisitCases: DoctorVisitCase[];
  opdRecords: OpdRecord[];
  medicalCamps: MedicalCampRecord[];
  campScreenings: CampScreeningRecord[];
  annualCheckups: AnnualCheckupRecord[];
  menstrualLogs: MenstrualLogRecord[];
  measurements?: MeasurementRecord[];
  authToken?: string | null;
  onUpsertDoctorVisit: (session: Partial<DoctorVisitSession>) => Promise<ProgramsActionResult>;
  onDeleteDoctorVisit: (doctorVisitId: string) => Promise<ProgramsActionResult>;
  onUpsertDoctorVisitCase: (caseItem: Partial<DoctorVisitCase>) => Promise<ProgramsActionResult>;
  onDeleteDoctorVisitCase: (caseId: string) => Promise<ProgramsActionResult>;
  onCreateOpd: (opd: Partial<OpdRecord>) => Promise<ProgramsActionResult>;
  onUpdateOpd: (opd: Partial<OpdRecord>) => Promise<ProgramsActionResult>;
  onDeleteOpd: (opdId: string) => Promise<ProgramsActionResult>;
  onUpsertMedicalCamp: (camp: Partial<MedicalCampRecord>) => Promise<ProgramsActionResult>;
  onDeleteMedicalCamp: (campId: string) => Promise<ProgramsActionResult>;
  onUpsertCampScreening: (screening: Partial<CampScreeningRecord>) => Promise<ProgramsActionResult>;
  onDeleteCampScreening: (screeningId: string) => Promise<ProgramsActionResult>;
  onUpsertAnnualCheckup: (record: Partial<AnnualCheckupRecord>) => Promise<ProgramsActionResult>;
  onDeleteAnnualCheckup: (checkupId: string) => Promise<ProgramsActionResult>;
  onUpsertMenstrualLog: (record: Partial<MenstrualLogRecord>) => Promise<ProgramsActionResult>;
  onDeleteMenstrualLog: (menstrualId: string) => Promise<ProgramsActionResult>;
  onDownloadExcelSheet?: (
    tab: DownloadableExcelTab,
    month?: string | null
  ) => Promise<ProgramsActionResult>;
  onDownloadMenstrualPdf?: (month?: string | null) => Promise<ProgramsActionResult>;
  onOpenPrincipalReport?: (month: string) => void;
  onSelectStudent?: (student: StudentRecord) => void;
  onOpenBulkDoctorVisit?: (doctorVisitId?: string) => void;
  initialTab?: ProgramsTab;
  initialTabNonce?: number;
}

export type ProgramsTab = 'hub' | 'doctor' | 'opd' | 'camps' | 'checkups' | 'menstrual' | 'insights';

const CAMP_TYPES = [
  'General Health',
  'Dental',
  'Eye / Vision',
  'Vaccination',
  'ENT',
  'Skin / Hygiene',
  'Nutrition & Growth',
  'Other',
];

const OPD_STATUSES: OpdStatus[] = ['Referred', 'Returned', 'Follow-up'];

function formatReadableDate(dateStr: string | undefined): string {
  if (!dateStr) return '—';
  const clean = dateStr.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return clean;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

interface StudentPickerFieldProps {
  students: StudentRecord[];
  classes: string[];
  selectedStudentId: string;
  onSelect: (studentId: string) => void;
  disabled?: boolean;
  label?: string;
}

const StudentPickerField: React.FC<StudentPickerFieldProps> = ({
  students,
  classes,
  selectedStudentId,
  onSelect,
  disabled = false,
  label = 'Student *',
}) => {
  const [query, setQuery] = useState('');
  const [classFilter, setClassFilter] = useState('ALL');

  const selectedStudent = useMemo(
    () => students.find((s) => s.student_id === selectedStudentId) || null,
    [students, selectedStudentId]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students
      .filter((s) => s.active_status !== 'Inactive')
      .filter((s) => (classFilter === 'ALL' ? true : s.section === classFilter))
      .filter((s) => {
        if (!q) return true;
        return matchesFuzzySearch(q, [s.full_name, s.section, s.roll_number]);
      })
      .slice(0, 30);
  }, [students, classFilter, query]);

  if (selectedStudent && !disabled) {
    return (
      <div>
        <label className="block text-xs font-medium text-zinc-700 mb-1">
          {label}
        </label>
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-zinc-50 border border-zinc-200/90">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-zinc-900 truncate">
              {formatStudentName(selectedStudent.full_name) || selectedStudent.full_name}
            </div>
            <div className="text-xs text-zinc-500 font-medium tabular-nums">
              {selectedStudent.section} · Roll {selectedStudent.roll_number}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onSelect('');
              setQuery('');
            }}
            className="text-xs font-medium text-zinc-700 hover:text-zinc-950 px-2.5 py-1 rounded-lg bg-white border border-zinc-200/90 hover:bg-zinc-50 shrink-0 cursor-pointer"
          >
            Change
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <label className="block text-xs font-medium text-zinc-700 mb-1">
        {label}
      </label>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-2">
        <div className="relative sm:col-span-2">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            disabled={disabled}
            placeholder="Search student name or roll no..."
            className="w-full h-10 sm:h-9 pl-8 pr-8 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 transition-colors"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear student search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <CustomSelect
          value={classFilter}
          onChange={setClassFilter}
          options={[
            { value: 'ALL', label: 'All Classes' },
            ...classes.map((c) => ({ value: c, label: c })),
          ]}
          size="sm"
        />
      </div>
      <div className="max-h-36 overflow-y-auto rounded-xl border border-zinc-200/90 bg-zinc-50/50 divide-y divide-zinc-100">
        {filtered.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs text-zinc-500">
            No matching students found.
          </div>
        ) : (
          filtered.map((stu) => (
            <button
              key={stu.student_id}
              type="button"
              onClick={() => onSelect(stu.student_id)}
              className="w-full text-left px-3 py-2 hover:bg-zinc-100/80 transition-colors flex items-center justify-between gap-2 cursor-pointer"
            >
              <span className="text-sm font-medium text-zinc-900 truncate">
                {formatStudentName(stu.full_name) || stu.full_name}
              </span>
              <span className="text-xs tabular-nums text-zinc-500 shrink-0">
                {stu.section} · #{stu.roll_number}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
};

export const ProgramsWorkspaceView: React.FC<ProgramsWorkspaceViewProps> = ({
  students,
  classes,
  visits,
  items,
  doctorVisits,
  doctorVisitCases,
  opdRecords,
  medicalCamps,
  campScreenings,
  annualCheckups,
  menstrualLogs,
  measurements = [],
  authToken,
  onUpsertDoctorVisit,
  onDeleteDoctorVisit,
  onUpsertDoctorVisitCase,
  onDeleteDoctorVisitCase,
  onCreateOpd,
  onUpdateOpd,
  onDeleteOpd,
  onUpsertMedicalCamp,
  onDeleteMedicalCamp,
  onUpsertCampScreening,
  onDeleteCampScreening,
  onUpsertAnnualCheckup,
  onDeleteAnnualCheckup,
  onUpsertMenstrualLog,
  onDeleteMenstrualLog,
  onDownloadExcelSheet,
  onDownloadMenstrualPdf,
  onOpenPrincipalReport,
  onSelectStudent,
  onOpenBulkDoctorVisit,
  initialTab = 'hub',
  initialTabNonce = 0,
}) => {
  const [activeTab, setActiveTab] = useState<ProgramsTab>(initialTab);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [exportingProgramKey, setExportingProgramKey] = useState<string | null>(null);
  const [exportPeriodMode, setExportPeriodMode] = useState<ExportPeriodMode>('all');
  const [exportMonth, setExportMonth] = useState<string>(() => getCurrentLocalYearMonth());

  React.useEffect(() => {
    if (initialTabNonce > 0) {
      setActiveTab(initialTab);
    }
  }, [initialTab, initialTabNonce]);

  React.useEffect(() => {
    setBanner(null);
  }, [activeTab]);

  React.useEffect(() => {
    if (!banner || banner.type !== 'success') return;
    const timer = window.setTimeout(() => setBanner(null), 6000);
    return () => window.clearTimeout(timer);
  }, [banner]);

  // ---- Search & Filter State ----
  const [docSearch, setDocSearch] = useState('');
  const [expandedDocIds, setExpandedDocIds] = useState<Record<string, boolean>>({});
  const [opdSearch, setOpdSearch] = useState('');
  const [opdStatusFilter, setOpdStatusFilter] = useState<'ALL' | OpdStatus>('ALL');
  const [campSearch, setCampSearch] = useState('');
  const [expandedCampIds, setExpandedCampIds] = useState<Record<string, boolean>>({});
  const [campReferralOnlyMap, setCampReferralOnlyMap] = useState<Record<string, boolean>>({});

  // ---- Doctor Visit Session Modal State ----
  const [docSessionModalOpen, setDocSessionModalOpen] = useState(false);
  const [editingDocSession, setEditingDocSession] = useState<DoctorVisitSession | null>(null);
  const [docVisitDate, setDocVisitDate] = useState(getTodayLocalDateString());
  const [docSessionTime, setDocSessionTime] = useState('10:00 AM – 12:30 PM');
  const [docName, setDocName] = useState('');
  const [docSpec, setDocSpec] = useState('');
  const [docNotes, setDocNotes] = useState('');

  // ---- Doctor Visit Case Modal State ----
  const [docCaseModalOpen, setDocCaseModalOpen] = useState(false);
  const [docCaseSessionId, setDocCaseSessionId] = useState('');
  const [editingDocCase, setEditingDocCase] = useState<DoctorVisitCase | null>(null);
  const [docCaseStudentId, setDocCaseStudentId] = useState('');
  const [docCaseComplaint, setDocCaseComplaint] = useState('');
  const [docCaseFindings, setDocCaseFindings] = useState('');
  const [docCaseAdvice, setDocCaseAdvice] = useState('');
  const [docCaseFollowUp, setDocCaseFollowUp] = useState(false);
  const [docCaseNotes, setDocCaseNotes] = useState('');

  // ---- External OPD Modal & Lightbox State ----
  const [opdModalOpen, setOpdModalOpen] = useState(false);
  const [editingOpd, setEditingOpd] = useState<OpdRecord | null>(null);
  const [opdStudentId, setOpdStudentId] = useState('');
  const [opdDateTime, setOpdDateTime] = useState(getNowLocalDatetimeString());
  const [opdHospital, setOpdHospital] = useState('');
  const [opdDoctor, setOpdDoctor] = useState('');
  const [opdReason, setOpdReason] = useState('');
  const [opdEscort, setOpdEscort] = useState('');
  const [opdDiagnosis, setOpdDiagnosis] = useState('');
  const [opdFollowUpDate, setOpdFollowUpDate] = useState('');
  const [opdStatus, setOpdStatus] = useState<OpdStatus>('Referred');
  const [opdNotes, setOpdNotes] = useState('');
  const [opdImages, setOpdImages] = useState<Array<OpdImageAttachment & { sizeKb?: number }>>([]);
  const [opdImageCompressing, setOpdImageCompressing] = useState(false);
  const opdFileInputRef = useRef<HTMLInputElement | null>(null);
  const opdCameraInputRef = useRef<HTMLInputElement | null>(null);
  const [lightboxOpd, setLightboxOpd] = useState<OpdRecord | null>(null);
  const [lightboxImageIndex, setLightboxImageIndex] = useState(0);

  // ---- Medical Camp Modal State ----
  const [campModalOpen, setCampModalOpen] = useState(false);
  const [editingCamp, setEditingCamp] = useState<MedicalCampRecord | null>(null);
  const [campTitle, setCampTitle] = useState('');
  const [campType, setCampType] = useState('General Health');
  const [campOrganizer, setCampOrganizer] = useState('');
  const [campDate, setCampDate] = useState(getTodayLocalDateString());
  const [campTargetClasses, setCampTargetClasses] = useState('All Classes');
  const [campDoctorTeam, setCampDoctorTeam] = useState('');
  const [campSummary, setCampSummary] = useState('');

  // ---- Camp Screening Modal State ----
  const [screeningModalOpen, setScreeningModalOpen] = useState(false);
  const [screeningCampId, setScreeningCampId] = useState('');
  const [editingScreening, setEditingScreening] = useState<CampScreeningRecord | null>(null);
  const [screeningStudentId, setScreeningStudentId] = useState('');
  const [screeningFindings, setScreeningFindings] = useState('');
  const [screeningReferral, setScreeningReferral] = useState(false);
  const [screeningNotes, setScreeningNotes] = useState('');
  const [screeningQuickCount, setScreeningQuickCount] = useState(0);

  // ---- Delete Confirmation State ----
  const [confirmDelete, setConfirmDelete] = useState<{
    kind: 'docSession' | 'docCase' | 'opd' | 'camp' | 'screening';
    id: string;
    label: string;
    detail?: string;
  } | null>(null);

  const studentById = useMemo(
    () => new Map(students.map((s) => [s.student_id, s])),
    [students]
  );

  const showToast = (type: 'success' | 'error', text: string) => {
    setBanner({ type, text });
  };

  const buildProgramsExportDb = (): NurseDatabase => ({
    students,
    visits,
    measurements: [],
    healthProfiles: [],
    items,
    doctorVisits,
    doctorVisitCases,
    opdRecords,
    medicalCamps,
    campScreenings,
    annualCheckups,
    menstrualLogs,
  });

  const getProgramExportMeta = (
    tab: Exclude<ProgramsTab, 'hub'>
  ): {
    sheetTab: DownloadableSheetTab | 'Menstrual Log' | null;
    excelTab: DownloadableExcelTab | null;
  } => {
    switch (tab) {
      case 'doctor':
        return { sheetTab: 'Doctor Visits', excelTab: 'Doctor Visits' };
      case 'opd':
        return { sheetTab: 'External OPD', excelTab: 'External OPD' };
      case 'camps':
        return { sheetTab: 'Medical Camps', excelTab: 'Medical Camps' };
      case 'checkups':
        return { sheetTab: 'Annual Checkups', excelTab: 'Annual Checkups' };
      case 'menstrual':
        return {
          sheetTab: onDownloadMenstrualPdf ? 'Menstrual Log' : null,
          excelTab: 'Menstrual Log',
        };
      case 'insights':
        return { sheetTab: 'Health Insights', excelTab: null };
    }
  };

  const availableExportMonths = useMemo(
    () =>
      getAvailableMonths({
        students,
        visits,
        measurements: [],
        healthProfiles: [],
        items,
        doctorVisits,
        doctorVisitCases,
        opdRecords,
        medicalCamps,
        campScreenings,
        annualCheckups,
        menstrualLogs,
      }),
    [
      students,
      visits,
      items,
      doctorVisits,
      doctorVisitCases,
      opdRecords,
      medicalCamps,
      campScreenings,
      annualCheckups,
      menstrualLogs,
    ]
  );

  const activeExportMonth = exportPeriodMode === 'month' ? exportMonth : null;
  const activeExportMonthLabel = activeExportMonth
    ? formatYearMonthLabel(activeExportMonth)
    : null;

  const handleDownloadProgramPdf = async (sheetTab: DownloadableSheetTab | 'Menstrual Log') => {
    if (exportingProgramKey) return;
    if (sheetTab === 'Menstrual Log') {
      if (!onDownloadMenstrualPdf) return;
      setExportingProgramKey('pdf:Menstrual Log');
      try {
        const res = await onDownloadMenstrualPdf(activeExportMonth);
        showToast(res.ok ? 'success' : 'error', res.message);
      } finally {
        setExportingProgramKey(null);
      }
      return;
    }
    setExportingProgramKey(`pdf:${sheetTab}`);
    try {
      const res = await downloadSheetPdf(sheetTab, buildProgramsExportDb(), {
        month: activeExportMonth,
      });
      showToast(res.ok ? 'success' : 'error', res.message);
    } finally {
      setExportingProgramKey(null);
    }
  };

  const handleDownloadProgramExcel = async (excelTab: DownloadableExcelTab) => {
    if (!onDownloadExcelSheet || exportingProgramKey) return;
    setExportingProgramKey(`xlsx:${excelTab}`);
    try {
      const res = await onDownloadExcelSheet(excelTab, activeExportMonth);
      showToast(res.ok ? 'success' : 'error', res.message);
    } finally {
      setExportingProgramKey(null);
    }
  };

  // ---- Derived Data: Weekly Doctor Visits ----
  const sortedDoctorVisits = useMemo(
    () =>
      [...doctorVisits].sort(
        (a, b) =>
          (b.visit_date || '').localeCompare(a.visit_date || '') ||
          (b.created_at || '').localeCompare(a.created_at || '')
      ),
    [doctorVisits]
  );

  const casesBySessionId = useMemo(() => {
    const map = new Map<string, DoctorVisitCase[]>();
    for (const c of doctorVisitCases) {
      const list = map.get(c.doctor_visit_id) || [];
      list.push(c);
      map.set(c.doctor_visit_id, list);
    }
    return map;
  }, [doctorVisitCases]);

  const filteredDoctorVisits = useMemo(() => {
    const q = docSearch.trim();
    if (!q) return sortedDoctorVisits;
    return sortedDoctorVisits.filter((sess) => {
      if (
        matchesFuzzySearch(q, [
          sess.doctor_name,
          sess.specialization,
          sess.campus_notes,
          sess.visit_date,
        ])
      ) {
        return true;
      }
      const sessCases = casesBySessionId.get(sess.doctor_visit_id) || [];
      return sessCases.some((c) => {
        const stu = studentById.get(c.student_id);
        return matchesFuzzySearch(q, [
          c.student_name || stu?.full_name,
          c.complaint,
          c.prescription_or_advice,
        ]);
      });
    });
  }, [sortedDoctorVisits, docSearch, casesBySessionId, studentById]);

  const doctorFollowUpCount = useMemo(
    () => doctorVisitCases.filter((c) => Boolean(c.follow_up_needed)).length,
    [doctorVisitCases]
  );

  // ---- Derived Data: External OPD ----
  const sortedOpdRecords = useMemo(
    () =>
      [...opdRecords].sort((a, b) =>
        (b.referral_datetime || b.created_at || '').localeCompare(
          a.referral_datetime || a.created_at || ''
        )
      ),
    [opdRecords]
  );

  const filteredOpdRecords = useMemo(() => {
    const q = opdSearch.trim().toLowerCase();
    return sortedOpdRecords.filter((o) => {
      if (opdStatusFilter !== 'ALL' && o.status !== opdStatusFilter) return false;
      if (!q) return true;
      const stu = studentById.get(o.student_id);
      return matchesFuzzySearch(q, [
        o.student_name || stu?.full_name,
        o.section || stu?.section,
        o.hospital_or_clinic,
        o.doctor_name,
        o.reason,
        o.diagnosis_and_advice,
      ]);
    });
  }, [sortedOpdRecords, opdSearch, opdStatusFilter, studentById]);

  const activeOpdCount = useMemo(
    () => opdRecords.filter((o) => o.status === 'Referred' || o.status === 'Follow-up').length,
    [opdRecords]
  );
  const opdSlipsCount = useMemo(
    () =>
      opdRecords.filter((o) =>
        getOpdImages(o).some((img) => hasRenderableAttachment(img))
      ).length,
    [opdRecords]
  );

  // ---- Derived Data: Medical Camps ----
  const sortedCamps = useMemo(
    () =>
      [...medicalCamps].sort(
        (a, b) =>
          (b.camp_date || '').localeCompare(a.camp_date || '') ||
          (b.created_at || '').localeCompare(a.created_at || '')
      ),
    [medicalCamps]
  );

  const screeningsByCampId = useMemo(() => {
    const map = new Map<string, CampScreeningRecord[]>();
    for (const s of campScreenings) {
      const list = map.get(s.camp_id) || [];
      list.push(s);
      map.set(s.camp_id, list);
    }
    return map;
  }, [campScreenings]);

  const filteredCamps = useMemo(() => {
    const q = campSearch.trim();
    if (!q) return sortedCamps;
    return sortedCamps.filter((camp) => {
      if (
        matchesFuzzySearch(q, [
          camp.camp_title,
          camp.camp_type,
          camp.organizer,
          camp.doctor_team,
          camp.camp_date,
        ])
      ) {
        return true;
      }
      const list = screeningsByCampId.get(camp.camp_id) || [];
      return list.some((sc) => {
        const stu = studentById.get(sc.student_id);
        return matchesFuzzySearch(q, [sc.student_name || stu?.full_name, sc.findings]);
      });
    });
  }, [sortedCamps, campSearch, screeningsByCampId, studentById]);

  const campReferralsCount = useMemo(
    () => campScreenings.filter((s) => Boolean(s.referral_needed)).length,
    [campScreenings]
  );

  // ---- Modal Openers ----
  const openNewDocSession = () => {
    setEditingDocSession(null);
    setDocVisitDate(getTodayLocalDateString());
    setDocSessionTime('10:00 AM – 12:30 PM');
    setDocName('');
    setDocSpec('');
    setDocNotes('');
    setDocSessionModalOpen(true);
  };

  const openEditDocSession = (sess: DoctorVisitSession) => {
    setEditingDocSession(sess);
    setDocVisitDate(sess.visit_date || getTodayLocalDateString());
    setDocSessionTime(sess.session_time || '');
    setDocName(sess.doctor_name);
    setDocSpec(sess.specialization || '');
    setDocNotes(sess.campus_notes || '');
    setDocSessionModalOpen(true);
  };

  const openNewDocCase = (sessionId: string) => {
    setEditingDocCase(null);
    setDocCaseSessionId(sessionId);
    setDocCaseStudentId('');
    setDocCaseComplaint('');
    setDocCaseFindings('');
    setDocCaseAdvice('');
    setDocCaseFollowUp(false);
    setDocCaseNotes('');
    setDocCaseModalOpen(true);
  };

  const openEditDocCase = (c: DoctorVisitCase) => {
    setEditingDocCase(c);
    setDocCaseSessionId(c.doctor_visit_id);
    setDocCaseStudentId(c.student_id);
    setDocCaseComplaint(c.complaint);
    setDocCaseFindings(c.findings || '');
    setDocCaseAdvice(c.prescription_or_advice || '');
    setDocCaseFollowUp(Boolean(c.follow_up_needed));
    setDocCaseNotes(c.notes || '');
    setDocCaseModalOpen(true);
  };

  const openNewOpd = () => {
    setEditingOpd(null);
    setOpdStudentId('');
    setOpdDateTime(getNowLocalDatetimeString());
    setOpdHospital('');
    setOpdDoctor('');
    setOpdReason('');
    setOpdEscort('');
    setOpdDiagnosis('');
    setOpdFollowUpDate('');
    setOpdStatus('Referred');
    setOpdNotes('');
    setOpdImages([]);
    setOpdModalOpen(true);
  };

  const openEditOpd = (o: OpdRecord) => {
    setEditingOpd(o);
    setOpdStudentId(o.student_id);
    setOpdDateTime((o.referral_datetime || getNowLocalDatetimeString()).slice(0, 16));
    setOpdHospital(o.hospital_or_clinic);
    setOpdDoctor(o.doctor_name || '');
    setOpdReason(o.reason);
    setOpdEscort(o.escort_or_parent || '');
    setOpdDiagnosis(o.diagnosis_and_advice || '');
    setOpdFollowUpDate(o.follow_up_date || '');
    setOpdStatus(o.status || 'Referred');
    setOpdNotes(o.notes || '');
    setOpdImages(getOpdImages(o));
    setOpdModalOpen(true);
  };

  const openNewCamp = () => {
    setEditingCamp(null);
    setCampTitle('');
    setCampType('General Health');
    setCampOrganizer('');
    setCampDate(getTodayLocalDateString());
    setCampTargetClasses('All Classes');
    setCampDoctorTeam('');
    setCampSummary('');
    setCampModalOpen(true);
  };

  const openEditCamp = (camp: MedicalCampRecord) => {
    setEditingCamp(camp);
    setCampTitle(camp.camp_title);
    setCampType(camp.camp_type || 'General Health');
    setCampOrganizer(camp.organizer || '');
    setCampDate(camp.camp_date || getTodayLocalDateString());
    setCampTargetClasses(camp.target_classes || '');
    setCampDoctorTeam(camp.doctor_team || '');
    setCampSummary(camp.summary || '');
    setCampModalOpen(true);
  };

  const openNewScreening = (campId: string) => {
    setEditingScreening(null);
    setScreeningCampId(campId);
    setScreeningStudentId('');
    setScreeningFindings('');
    setScreeningReferral(false);
    setScreeningNotes('');
    setScreeningQuickCount(0);
    setScreeningModalOpen(true);
  };

  const openEditScreening = (sc: CampScreeningRecord) => {
    setEditingScreening(sc);
    setScreeningCampId(sc.camp_id);
    setScreeningStudentId(sc.student_id);
    setScreeningFindings(sc.findings);
    setScreeningReferral(Boolean(sc.referral_needed));
    setScreeningNotes(sc.notes || '');
    setScreeningQuickCount(0);
    setScreeningModalOpen(true);
  };

  // ---- Submit Handlers ----
  const handleSaveDocSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docName.trim()) {
      showToast('error', 'Please enter the visiting doctor name.');
      return;
    }
    setSaving(true);
    try {
      const res = await onUpsertDoctorVisit({
        doctor_visit_id: editingDocSession?.doctor_visit_id,
        visit_date: docVisitDate,
        session_time: docSessionTime.trim() || undefined,
        doctor_name: docName.trim(),
        specialization: docSpec.trim() || undefined,
        campus_notes: docNotes.trim() || undefined,
      });
      if (res.ok) {
        setDocSessionModalOpen(false);
        showToast('success', res.message);
      } else {
        showToast('error', res.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDocCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docCaseStudentId) {
      showToast('error', 'Please select a student.');
      return;
    }
    if (!docCaseComplaint.trim()) {
      showToast('error', 'Please enter the complaint or reason for seeing the doctor.');
      return;
    }
    setSaving(true);
    try {
      const res = await onUpsertDoctorVisitCase({
        case_id: editingDocCase?.case_id,
        doctor_visit_id: docCaseSessionId,
        student_id: docCaseStudentId,
        complaint: docCaseComplaint.trim(),
        findings: docCaseFindings.trim() || undefined,
        prescription_or_advice: docCaseAdvice.trim() || undefined,
        follow_up_needed: docCaseFollowUp,
        notes: docCaseNotes.trim() || undefined,
      });
      if (res.ok) {
        setDocCaseModalOpen(false);
        setExpandedDocIds((prev) => ({ ...prev, [docCaseSessionId]: true }));
        showToast('success', res.message);
      } else {
        showToast('error', res.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const MAX_OPD_PHOTOS = 15;

  const handleOpdPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const remainingSlots = Math.max(0, MAX_OPD_PHOTOS - opdImages.length);
    if (remainingSlots === 0) {
      showToast('error', `You can attach up to ${MAX_OPD_PHOTOS} files per OPD record.`);
      e.target.value = '';
      return;
    }

    const validFiles = files.filter((f) => isSupportedClinicalUploadFile(f));
    if (validFiles.length === 0) {
      showToast(
        'error',
        'Please select supported files (JPG, PNG, WebP, PDF, or Word .doc / .docx).'
      );
      e.target.value = '';
      return;
    }

    const toProcess = validFiles.slice(0, remainingSlots);
    const skippedCount = validFiles.length - toProcess.length;

    setOpdImageCompressing(true);
    try {
      const prepared: Array<OpdImageAttachment & { sizeKb?: number }> = [];
      for (const file of toProcess) {
        const res = await prepareClinicalUploadFile(file, 1200, 0.78);
        prepared.push({
          image_data_url: res.dataUrl,
          mime_type: res.mimeType,
          file_name: res.fileName,
          label: res.label,
          sizeKb: res.sizeKb,
        });
      }
      setOpdImages((prev) => [...prev, ...prepared].slice(0, MAX_OPD_PHOTOS));
      if (skippedCount > 0) {
        showToast(
          'error',
          `Maximum ${MAX_OPD_PHOTOS} files allowed per OPD record (${skippedCount} extra skipped).`
        );
      }
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Unable to process the selected OPD attachment.'
      );
    } finally {
      setOpdImageCompressing(false);
      if (opdFileInputRef.current) opdFileInputRef.current.value = '';
      if (opdCameraInputRef.current) opdCameraInputRef.current.value = '';
    }
  };

  const handleSaveOpd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!opdStudentId) {
      showToast('error', 'Please select a student.');
      return;
    }
    if (!opdHospital.trim() || !opdReason.trim()) {
      showToast('error', 'Hospital/clinic name and reason for referral are required.');
      return;
    }
    setSaving(true);
    try {
      const cleanedImages: OpdImageAttachment[] = opdImages.map(
        ({ drive_file_id, image_url, image_data_url, label, mime_type, file_name }) => ({
          drive_file_id,
          image_url,
          image_data_url,
          label,
          mime_type,
          file_name,
        })
      );
      const firstImg = cleanedImages[0];
      const payload: Partial<OpdRecord> = {
        opd_id: editingOpd?.opd_id,
        student_id: opdStudentId,
        referral_datetime: opdDateTime,
        hospital_or_clinic: opdHospital.trim(),
        doctor_name: editingOpd ? opdDoctor.trim() : opdDoctor.trim() || undefined,
        reason: opdReason.trim(),
        escort_or_parent: editingOpd ? opdEscort.trim() : opdEscort.trim() || undefined,
        diagnosis_and_advice: editingOpd ? opdDiagnosis.trim() : opdDiagnosis.trim() || undefined,
        follow_up_date: editingOpd ? opdFollowUpDate.trim() : opdFollowUpDate || undefined,
        status: opdStatus,
        notes: editingOpd ? opdNotes.trim() : opdNotes.trim() || undefined,
        images: cleanedImages,
        drive_file_id: firstImg?.drive_file_id,
        image_url: firstImg?.image_url,
        image_data_url: firstImg?.image_data_url,
      };
      const res = editingOpd ? await onUpdateOpd(payload) : await onCreateOpd(payload);
      if (res.ok) {
        setOpdModalOpen(false);
        showToast('success', res.message);
      } else {
        showToast('error', res.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCamp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campTitle.trim()) {
      showToast('error', 'Please enter a camp title.');
      return;
    }
    setSaving(true);
    try {
      const res = await onUpsertMedicalCamp({
        camp_id: editingCamp?.camp_id,
        camp_title: campTitle.trim(),
        camp_type: campType,
        organizer: campOrganizer.trim() || undefined,
        camp_date: campDate,
        target_classes: campTargetClasses.trim() || undefined,
        doctor_team: campDoctorTeam.trim() || undefined,
        summary: campSummary.trim() || undefined,
      });
      if (res.ok) {
        setCampModalOpen(false);
        showToast('success', res.message);
      } else {
        showToast('error', res.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const submitScreening = async (keepOpenForNext: boolean) => {
    if (!screeningStudentId) {
      showToast('error', 'Please select a student.');
      return;
    }
    if (!screeningFindings.trim()) {
      showToast('error', 'Please enter the screening findings (e.g. "Normal", "Cavity in molar").');
      return;
    }
    setSaving(true);
    try {
      const res = await onUpsertCampScreening({
        screening_id: editingScreening?.screening_id,
        camp_id: screeningCampId,
        student_id: screeningStudentId,
        findings: screeningFindings.trim(),
        referral_needed: screeningReferral,
        notes: screeningNotes.trim() || undefined,
      });
      if (res.ok) {
        setExpandedCampIds((prev) => ({ ...prev, [screeningCampId]: true }));
        if (keepOpenForNext && !editingScreening) {
          setScreeningStudentId('');
          setScreeningFindings('');
          setScreeningReferral(false);
          setScreeningNotes('');
          setScreeningQuickCount((c) => c + 1);
          showToast('success', 'Saved screening. Ready for next student.');
        } else {
          setScreeningModalOpen(false);
          showToast('success', res.message);
        }
      } else {
        showToast('error', res.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setSaving(true);
    try {
      let res: ProgramsActionResult;
      if (confirmDelete.kind === 'docSession') {
        res = await onDeleteDoctorVisit(confirmDelete.id);
      } else if (confirmDelete.kind === 'docCase') {
        res = await onDeleteDoctorVisitCase(confirmDelete.id);
      } else if (confirmDelete.kind === 'opd') {
        res = await onDeleteOpd(confirmDelete.id);
      } else if (confirmDelete.kind === 'camp') {
        res = await onDeleteMedicalCamp(confirmDelete.id);
      } else {
        res = await onDeleteCampScreening(confirmDelete.id);
      }
      setConfirmDelete(null);
      showToast(res.ok ? 'success' : 'error', res.message);
    } finally {
      setSaving(false);
    }
  };

  const activeStudentCount = useMemo(
    () => students.filter((s) => s.active_status !== 'Inactive').length,
    [students]
  );

  const currentAcademicYear = useMemo(
    () => getCurrentAcademicYear(getTodayLocalDateString()),
    []
  );

  const annualScreenedCount = useMemo(() => {
    const ids = new Set(
      annualCheckups
        .filter((c) => c.academic_year === currentAcademicYear)
        .map((c) => c.student_id)
    );
    return ids.size;
  }, [annualCheckups, currentAcademicYear]);

  const insightsPreview = useMemo(() => {
    const refDate = getTodayLocalDateString();
    const repeatVisitors = computeFrequentVisitors({
      students,
      visits,
      doctorVisits,
      doctorVisitCases,
      opdRecords,
      timeframe: '30d',
      includePrograms: true,
      minVisits: 2,
      referenceDate: refDate,
    });
    const issues = computeCommonIssues({
      students,
      visits,
      doctorVisits,
      doctorVisitCases,
      opdRecords,
      timeframe: '30d',
      includePrograms: true,
      referenceDate: refDate,
    });
    return {
      repeatCount: repeatVisitors.length,
      topIssue: issues[0]?.label.split(' / ')[0] || null,
    };
  }, [students, visits, doctorVisits, doctorVisitCases, opdRecords]);

  const showTopPrimaryAction =
    activeTab === 'doctor' || activeTab === 'opd' || activeTab === 'camps';

  const primaryActionLabel =
    activeTab === 'doctor'
      ? 'Add Session'
      : activeTab === 'opd'
        ? 'Record OPD'
        : 'Add Camp';

  const handlePrimaryAction = () => {
    if (activeTab === 'doctor') openNewDocSession();
    else if (activeTab === 'opd') openNewOpd();
    else if (activeTab === 'camps') openNewCamp();
  };

  const isSessionExpanded = (sessionId: string, idx: number) =>
    expandedDocIds[sessionId] !== undefined ? expandedDocIds[sessionId] : idx === 0;

  const isCampExpanded = (campId: string, idx: number) =>
    expandedCampIds[campId] !== undefined ? expandedCampIds[campId] : idx === 0;

  const MODULE_META: Record<
    Exclude<ProgramsTab, 'hub'>,
    { title: string; subtitle: string }
  > = {
    insights: {
      title: 'Health Insights',
      subtitle: 'Frequent student visitors and common illnesses across campus',
    },
    doctor: {
      title: 'Weekly Doctor Visits',
      subtitle: 'Campus physician sessions and student consultations',
    },
    opd: {
      title: 'External OPD Register',
      subtitle: 'Hospital referrals, prescriptions, and follow-up tracking',
    },
    camps: {
      title: 'Medical Camps',
      subtitle: 'Dental, eye, and periodic campus screening camps',
    },
    checkups: {
      title: 'Annual Health Checkups',
      subtitle: `Academic year ${currentAcademicYear} class-wise physical exam tracker`,
    },
    menstrual: {
      title: 'Menstrual Health Care',
      subtitle: 'Confidential cycle log restricted to Nurse & Admin',
    },
  };

  return (
    <div className="space-y-4 sm:space-y-5 pb-8">
      {/* Unboxed Header + Clean Hairline Tab Bar */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h1 className="text-xl sm:text-2xl font-semibold text-zinc-950 font-display tracking-tight truncate">
              {activeTab === 'hub' ? 'Health Programs' : MODULE_META[activeTab].title}
            </h1>
            <span className="hidden md:inline text-xs text-zinc-500 truncate">
              {activeTab === 'hub'
                ? 'Doctor visits, hospital referrals, camps & yearly checkups'
                : MODULE_META[activeTab].subtitle}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {activeTab !== 'hub' &&
              (() => {
                const meta = getProgramExportMeta(activeTab);
                const isBusyPdf = meta.sheetTab
                  ? exportingProgramKey === `pdf:${meta.sheetTab}`
                  : false;
                const isBusyExcel = meta.excelTab
                  ? exportingProgramKey === `xlsx:${meta.excelTab}`
                  : false;
                return (
                  <>
                    {(meta.sheetTab || (meta.excelTab && onDownloadExcelSheet)) && (
                      <ExportPeriodPicker
                        compact
                        mode={exportPeriodMode}
                        month={exportMonth}
                        availableMonths={availableExportMonths}
                        onModeChange={setExportPeriodMode}
                        onMonthChange={setExportMonth}
                        disabled={exportingProgramKey !== null}
                      />
                    )}
                    {meta.sheetTab && (
                      <button
                        type="button"
                        disabled={exportingProgramKey !== null}
                        onClick={() => void handleDownloadProgramPdf(meta.sheetTab!)}
                        title={`Download ${meta.sheetTab} as PDF${activeExportMonthLabel ? ` (${activeExportMonthLabel})` : ''}`}
                        className="inline-flex items-center gap-1.5 h-9 sm:h-8 px-2.5 rounded-lg bg-white hover:bg-zinc-50 border border-zinc-200/90 text-zinc-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                      >
                        {isBusyPdf ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : (
                          <FileText className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                        )}
                        <span>PDF</span>
                      </button>
                    )}

                    {meta.excelTab && onDownloadExcelSheet && (
                      <button
                        type="button"
                        disabled={exportingProgramKey !== null}
                        onClick={() => void handleDownloadProgramExcel(meta.excelTab!)}
                        title={`Download ${meta.excelTab} Excel (.xlsx)`}
                        className="inline-flex items-center gap-1.5 h-9 sm:h-8 px-2.5 rounded-lg bg-white hover:bg-zinc-50 border border-zinc-200/90 text-zinc-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                      >
                        {isBusyExcel ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : (
                          <Download className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                        )}
                        <span>Excel</span>
                      </button>
                    )}
                  </>
                );
              })()}

            {activeTab !== 'hub' && showTopPrimaryAction && (
              <button
                type="button"
                onClick={handlePrimaryAction}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>{primaryActionLabel}</span>
              </button>
            )}
          </div>
        </div>

        {/* 1-Click Horizontal Program Tab Strip */}
        <div
          role="tablist"
          aria-label="Health programs"
          className="border-b border-zinc-200/80 flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          {(
            [
              { id: 'hub', label: 'Overview', count: null },
              { id: 'insights', label: 'Insights', count: insightsPreview.repeatCount > 0 ? insightsPreview.repeatCount : null },
              { id: 'doctor', label: 'Doctor Visits', count: doctorVisits.length },
              { id: 'opd', label: 'Hospital / OPD', count: opdRecords.length },
              { id: 'camps', label: 'Health Camps', count: medicalCamps.length },
              { id: 'checkups', label: 'Annual Checkups', count: annualScreenedCount },
              { id: 'menstrual', label: 'Menstrual Care', count: menstrualLogs.length },
            ] as const
          ).map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`h-9 px-3 text-xs whitespace-nowrap inline-flex items-center gap-1.5 border-b-2 -mb-px transition-colors duration-150 cursor-pointer shrink-0 ${
                  active
                    ? 'border-zinc-950 text-zinc-950 font-semibold'
                    : 'border-transparent text-zinc-500 hover:text-zinc-900 font-medium'
                }`}
              >
                <span>{t.label}</span>
                {t.count !== null && (
                  <span
                    className={`tabular-nums text-xs ${
                      active ? 'text-zinc-900 font-semibold' : 'text-zinc-500'
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {banner && (
        <div
          role={banner.type === 'error' ? 'alert' : 'status'}
          aria-live={banner.type === 'error' ? 'assertive' : 'polite'}
          className={`banner-enter flex items-start sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2 min-w-0">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5 sm:mt-0" />
            )}
            <span className="leading-snug break-words">{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg hover:bg-black/5 shrink-0 cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div key={activeTab} className="panel-enter">
      {/* ================================================================= */}
      {/* HUB OVERVIEW: 6 CALM, SCANNABLE PROGRAM CARDS                     */}
      {/* ================================================================= */}
      {activeTab === 'hub' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {[
              {
                id: 'insights' as const,
                title: 'Health Insights',
                description: 'Frequent visitors and common illnesses across classes.',
                icon: TrendingUp,
                statPrimary: `${insightsPreview.repeatCount} repeat visitor${insightsPreview.repeatCount === 1 ? '' : 's'} (30d)`,
                statSecondary: insightsPreview.topIssue
                  ? `Top: ${insightsPreview.topIssue}`
                  : 'Live from visits & OPD',
                accent: false,
              },
              {
                id: 'doctor' as const,
                title: 'Weekly Doctor Visits',
                description: 'Visiting doctor sessions, findings, and prescriptions.',
                icon: Stethoscope,
                statPrimary: `${doctorVisits.length} session${doctorVisits.length === 1 ? '' : 's'}`,
                statSecondary: `${doctorVisitCases.length} seen${doctorFollowUpCount > 0 ? ` · ${doctorFollowUpCount} follow-up` : ''}`,
                accent: false,
              },
              {
                id: 'opd' as const,
                title: 'Hospital / OPD Referrals',
                description: 'Outside clinic visits, prescription photos, and follow-ups.',
                icon: Building2,
                statPrimary: `${opdRecords.length} referral${opdRecords.length === 1 ? '' : 's'}`,
                statSecondary: activeOpdCount > 0 ? `${activeOpdCount} open / follow-up` : 'All settled',
                accent: activeOpdCount > 0,
              },
              {
                id: 'camps' as const,
                title: 'Health Camps',
                description: 'Dental, eye, and general camps with student screenings.',
                icon: HeartPulse,
                statPrimary: `${medicalCamps.length} camp${medicalCamps.length === 1 ? '' : 's'}`,
                statSecondary: `${campScreenings.length} screened${campReferralsCount > 0 ? ` · ${campReferralsCount} referred` : ''}`,
                accent: false,
              },
              {
                id: 'checkups' as const,
                title: 'Annual Health Checkups',
                description: 'Yearly physical exams with BMI, vision, dental, and fitness.',
                icon: ClipboardCheck,
                statPrimary: `${annualScreenedCount} / ${activeStudentCount} screened`,
                statSecondary: `Year ${currentAcademicYear}`,
                accent: false,
              },
              {
                id: 'menstrual' as const,
                title: 'Menstrual Care',
                description: 'Private nurse-only cycle care log and pad stock tracking.',
                icon: Lock,
                statPrimary: `${menstrualLogs.length} entr${menstrualLogs.length === 1 ? 'y' : 'ies'}`,
                statSecondary: 'Nurse & Admin only',
                accent: false,
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setActiveTab(card.id)}
                  className="card-interactive group text-left bg-white border border-slate-200/80 hover:border-slate-300/90 hover:shadow-[0_10px_28px_-14px_rgba(15,23,42,0.12)] rounded-[20px] p-5 flex flex-col justify-between gap-4 cursor-pointer"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="w-9 h-9 rounded-xl bg-[#F2F5F7] text-slate-700 group-hover:bg-[#E4F5EC] group-hover:text-[#14593C] flex items-center justify-center transition-colors duration-150">
                        <Icon className="w-4 h-4" />
                      </div>
                      <span
                        aria-hidden="true"
                        className="w-8 h-8 rounded-full bg-[#F4F7F9] border border-slate-200/60 text-slate-500 group-hover:bg-[#E4F5EC] group-hover:border-[#B0DEC5] group-hover:text-[#14593C] flex items-center justify-center transition-all duration-150"
                      >
                        <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform duration-150" />
                      </span>
                    </div>
                    <div>
                      <h2 className="text-[15px] font-semibold text-slate-900 font-display tracking-tight">
                        {card.title}
                      </h2>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        {card.description}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-mono tabular-nums font-medium ${
                        card.accent ? 'text-[#14593C]' : 'text-slate-900'
                      }`}
                    >
                      {card.statPrimary}
                    </span>
                    <span className="text-slate-500 truncate">{card.statSecondary}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Direct Program Registers Download Strip */}
          <section className="bg-white border border-slate-200/80 rounded-[20px] overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03),0_10px_24px_-18px_rgba(15,23,42,0.08)]">
            <div className="px-4 py-3 border-b border-zinc-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h2 className="text-sm font-semibold text-zinc-950 font-display">
                  Program Registers
                </h2>
                {activeExportMonthLabel && (
                  <span className="text-xs text-zinc-500 tabular-nums">
                    · {activeExportMonthLabel}
                  </span>
                )}
              </div>
              <ExportPeriodPicker
                compact
                mode={exportPeriodMode}
                month={exportMonth}
                availableMonths={availableExportMonths}
                onModeChange={setExportPeriodMode}
                onMonthChange={setExportMonth}
                disabled={exportingProgramKey !== null}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:gap-px sm:bg-zinc-100">
              {(
                [
                  { key: 'doctor', label: 'Doctor Visits', sheetTab: 'Doctor Visits' as const, excelTab: 'Doctor Visits' as const },
                  { key: 'opd', label: 'External OPD', sheetTab: 'External OPD' as const, excelTab: 'External OPD' as const },
                  { key: 'camps', label: 'Medical Camps', sheetTab: 'Medical Camps' as const, excelTab: 'Medical Camps' as const },
                  { key: 'checkups', label: 'Annual Checkups', sheetTab: 'Annual Checkups' as const, excelTab: 'Annual Checkups' as const },
                  { key: 'insights', label: 'Health Insights', sheetTab: 'Health Insights' as const, excelTab: null },
                  {
                    key: 'menstrual',
                    label: 'Menstrual Log (Private)',
                    sheetTab: onDownloadMenstrualPdf ? ('Menstrual Log' as const) : null,
                    excelTab: 'Menstrual Log' as const,
                  },
                ]
              ).map((item) => {
                const isBusyPdf = item.sheetTab
                  ? exportingProgramKey === `pdf:${item.sheetTab}`
                  : false;
                const isBusyExcel = item.excelTab
                  ? exportingProgramKey === `xlsx:${item.excelTab}`
                  : false;
                return (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-2 px-4 py-2.5 bg-white hover:bg-zinc-50/70 transition-colors"
                  >
                    <span className="text-xs font-medium text-zinc-700 truncate">
                      {item.label}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.sheetTab && (
                        <button
                          type="button"
                          disabled={exportingProgramKey !== null}
                          onClick={() => void handleDownloadProgramPdf(item.sheetTab!)}
                          title={`Download ${item.label} PDF (.pdf)`}
                          className="h-8 sm:h-7 px-2 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 transition-colors disabled:opacity-60 cursor-pointer"
                        >
                          {isBusyPdf ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <FileText className="w-3 h-3 text-zinc-500" />
                          )}
                          <span>PDF</span>
                        </button>
                      )}
                      {item.excelTab && onDownloadExcelSheet && (
                        <button
                          type="button"
                          disabled={exportingProgramKey !== null}
                          onClick={() => void handleDownloadProgramExcel(item.excelTab!)}
                          title={`Download ${item.label} Excel (.xlsx)`}
                          className="h-8 sm:h-7 px-2 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 transition-colors disabled:opacity-60 cursor-pointer"
                        >
                          {isBusyExcel ? (
                            <Loader2 className="w-3 h-3 animate-spin text-zinc-500" />
                          ) : (
                            <Download className="w-3 h-3 text-zinc-500" />
                          )}
                          <span>Excel</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 1: WEEKLY DOCTOR VISITS                                       */}
      {/* ================================================================= */}
      {activeTab === 'doctor' && (
        <div className="space-y-3">
          {/* Unified Search + Inline Stats Bar */}
          <div className="bg-white rounded-2xl border border-zinc-200/80 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={docSearch}
                onChange={(e) => setDocSearch(e.target.value)}
                placeholder="Search doctor, student, complaint, or advice..."
                className="w-full h-9 sm:h-8 pl-8 pr-8 rounded-lg border border-zinc-200/90 bg-zinc-50/50 focus:bg-white text-xs text-zinc-900 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 transition-colors"
              />
              {docSearch && (
                <button
                  type="button"
                  onClick={() => setDocSearch('')}
                  aria-label="Clear doctor visits search"
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums text-zinc-500">
              <span>
                Sessions: <strong className="font-semibold text-zinc-900">{doctorVisits.length}</strong>
              </span>
              <span className="text-zinc-300">·</span>
              <span>
                Seen: <strong className="font-semibold text-zinc-950">{doctorVisitCases.length}</strong>
              </span>
              {doctorFollowUpCount > 0 && (
                <>
                  <span className="text-zinc-300">·</span>
                  <span className="text-amber-700 font-semibold">
                    {doctorFollowUpCount} follow-up{doctorFollowUpCount === 1 ? '' : 's'}
                  </span>
                </>
              )}
              {onOpenBulkDoctorVisit && (
                <button
                  type="button"
                  data-testid="programs-bulk-doctor-visit-btn"
                  onClick={() => onOpenBulkDoctorVisit()}
                  className="h-8 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Bulk Doctor Visit</span>
                </button>
              )}
            </div>
          </div>

          {/* Session Cards */}
          {filteredDoctorVisits.length === 0 ? (
            <div className="bg-white rounded-2xl border border-zinc-200/80 px-5 py-10 text-center">
              <div className="w-11 h-11 rounded-2xl bg-zinc-100 text-zinc-600 flex items-center justify-center mx-auto mb-3">
                <Stethoscope className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-zinc-950 font-display">
                {docSearch ? 'No matching doctor visits' : 'No weekly doctor visits logged yet'}
              </h3>
              <p className="text-sm text-zinc-500 mt-1 max-w-sm mx-auto">
                Log each visiting physician session and attach every student seen with findings and advice.
              </p>
              {!docSearch && (
                <button
                  type="button"
                  onClick={openNewDocSession}
                  className="mt-4 inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add First Doctor Session
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredDoctorVisits.map((sess, idx) => {
                const cases = casesBySessionId.get(sess.doctor_visit_id) || [];
                const followUps = cases.filter((c) => Boolean(c.follow_up_needed)).length;
                const expanded = isSessionExpanded(sess.doctor_visit_id, idx);

                return (
                  <div
                    key={sess.doctor_visit_id}
                    className="bg-white rounded-2xl border border-zinc-200/80 overflow-hidden"
                  >
                    {/* Session Header */}
                    <div className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedDocIds((prev) => ({
                            ...prev,
                            [sess.doctor_visit_id]: !expanded,
                          }))
                        }
                        className="flex-1 text-left flex items-start gap-3 min-w-0 cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-xl bg-zinc-100 text-zinc-600 flex items-center justify-center shrink-0 mt-0.5">
                          <Stethoscope className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <h3 className="text-base font-semibold text-zinc-950 font-display truncate">
                              {sess.doctor_name}
                            </h3>
                            {sess.specialization && (
                              <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700">
                                {sess.specialization}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 mt-1">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Calendar className="w-3.5 h-3.5 text-zinc-500" />
                              {formatReadableDate(sess.visit_date)}
                            </span>
                            {sess.session_time && (
                              <span className="inline-flex items-center gap-1 tabular-nums">
                                <Clock className="w-3.5 h-3.5 text-zinc-500" />
                                {sess.session_time}
                              </span>
                            )}
                            <span className="font-semibold text-zinc-900 tabular-nums">
                              {cases.length} {cases.length === 1 ? 'student' : 'students'}
                            </span>
                            {followUps > 0 && (
                              <span className="font-semibold text-amber-700 tabular-nums">
                                {followUps} follow-up
                              </span>
                            )}
                          </div>
                          {sess.campus_notes && (
                            <p className="text-xs text-zinc-600 mt-1.5 line-clamp-2">
                              {sess.campus_notes}
                            </p>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center justify-end gap-1.5 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-zinc-100">
                        {onOpenBulkDoctorVisit && (
                          <button
                            type="button"
                            onClick={() => onOpenBulkDoctorVisit(sess.doctor_visit_id)}
                            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-zinc-100 hover:bg-zinc-200/80 text-zinc-900 text-xs font-semibold whitespace-nowrap cursor-pointer"
                            title="Add multiple students to this doctor session at once"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>Bulk Add</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openNewDocCase(sess.doctor_visit_id)}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white hover:bg-zinc-50 border border-zinc-200/90 text-zinc-800 text-xs font-medium whitespace-nowrap cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Add Student</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditDocSession(sess)}
                          className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
                          title="Edit session"
                          aria-label="Edit doctor session"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({
                              kind: 'docSession',
                              id: sess.doctor_visit_id,
                              label: `${sess.doctor_name} (${formatReadableDate(sess.visit_date)})`,
                              detail:
                                cases.length > 0
                                  ? `This will also remove ${cases.length} linked student consultation record(s).`
                                  : undefined,
                            })
                          }
                          className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Delete session"
                          aria-label="Delete doctor session"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedDocIds((prev) => ({
                              ...prev,
                              [sess.doctor_visit_id]: !expanded,
                            }))
                          }
                          className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
                          aria-label={expanded ? 'Collapse session' : 'Expand session'}
                        >
                          {expanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Linked Student Consultations */}
                    {expanded && (
                      <div className="border-t border-zinc-100 bg-zinc-50/60 px-3.5 py-3 sm:px-4">
                        {cases.length === 0 ? (
                          <div className="py-4 text-center text-xs text-zinc-500">
                            No students logged under this session yet. Tap{' '}
                            <button
                              type="button"
                              onClick={() => openNewDocCase(sess.doctor_visit_id)}
                              className="font-semibold text-zinc-900 underline cursor-pointer"
                            >
                              Add Student
                            </button>{' '}
                            to record a consultation.
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {cases.map((c) => {
                              const stu = studentById.get(c.student_id);
                              const rawName = c.student_name || stu?.full_name;
                              const name = rawName ? formatStudentName(rawName) || rawName : c.student_id;
                              const sec = c.section || stu?.section || '—';
                              const roll = c.roll_number || stu?.roll_number || '—';
                              return (
                                <div
                                  key={c.case_id}
                                  className="bg-white rounded-xl border border-zinc-200/80 p-3 flex items-start justify-between gap-2.5"
                                >
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-sm font-semibold text-zinc-950">
                                        {name}
                                      </span>
                                      <span className="text-xs tabular-nums text-zinc-500">
                                        {sec} · #{roll}
                                      </span>
                                      {c.follow_up_needed && (
                                        <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                                          Follow-up Needed
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs text-zinc-800">
                                      <span className="font-semibold text-zinc-600">Complaint: </span>
                                      {c.complaint}
                                    </div>
                                    {c.findings && (
                                      <div className="text-xs text-zinc-700">
                                        <span className="font-semibold text-zinc-600">Findings: </span>
                                        {c.findings}
                                      </div>
                                    )}
                                    {c.prescription_or_advice && (
                                      <div className="text-xs text-zinc-800 bg-zinc-50 border border-zinc-200/70 rounded-lg px-2.5 py-1.5 mt-1">
                                        <span className="font-semibold">Advice / Rx: </span>
                                        {c.prescription_or_advice}
                                      </div>
                                    )}
                                    {c.notes && (
                                      <div className="text-xs text-zinc-500">Note: {c.notes}</div>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => openEditDocCase(c)}
                                      className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
                                      aria-label="Edit consultation"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmDelete({
                                          kind: 'docCase',
                                          id: c.case_id,
                                          label: `${name} — ${c.complaint}`,
                                        })
                                      }
                                      className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                      aria-label="Delete consultation"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: EXTERNAL OPD REGISTER                                      */}
      {/* ================================================================= */}
      {activeTab === 'opd' && (
        <div className="space-y-3">
          {/* Unified Search + Status Filter Toolbar */}
          <div className="bg-white rounded-2xl border border-zinc-200/80 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={opdSearch}
                onChange={(e) => setOpdSearch(e.target.value)}
                placeholder="Search student, hospital, doctor, or diagnosis..."
                className="w-full h-9 sm:h-8 pl-8 pr-8 rounded-lg border border-zinc-200/90 bg-zinc-50/50 focus:bg-white text-xs text-zinc-900 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 transition-colors"
              />
              {opdSearch && (
                <button
                  type="button"
                  onClick={() => setOpdSearch('')}
                  aria-label="Clear OPD search"
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1">
                {(['ALL', 'Referred', 'Returned', 'Follow-up'] as const).map((st) => {
                  const active = opdStatusFilter === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setOpdStatusFilter(st)}
                      className={`h-8 px-2.5 rounded-lg text-xs transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-zinc-900 text-white font-semibold'
                          : 'bg-zinc-100 text-zinc-600 font-medium hover:text-zinc-950'
                      }`}
                    >
                      {st === 'ALL' ? `All (${opdRecords.length})` : st}
                    </button>
                  );
                })}
              </div>
              {opdSlipsCount > 0 && (
                <span className="text-xs text-zinc-700 font-medium tabular-nums hidden md:inline">
                  · {opdSlipsCount} slip{opdSlipsCount === 1 ? '' : 's'}
                </span>
              )}
            </div>
          </div>

          {/* OPD List */}
          {filteredOpdRecords.length === 0 ? (
            <div className="bg-white rounded-2xl border border-zinc-200/80 px-5 py-10 text-center">
              <div className="w-11 h-11 rounded-2xl bg-zinc-100 text-zinc-600 flex items-center justify-center mx-auto mb-3">
                <Building2 className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-zinc-950 font-display">
                {opdSearch || opdStatusFilter !== 'ALL'
                  ? 'No matching OPD referrals'
                  : 'No external OPD referrals logged yet'}
              </h3>
              <p className="text-sm text-zinc-500 mt-1 max-w-sm mx-auto">
                Record outside clinic or hospital visits along with escort details, follow-up date, and OPD slip photo.
              </p>
              {!opdSearch && opdStatusFilter === 'ALL' && (
                <button
                  type="button"
                  onClick={openNewOpd}
                  className="mt-4 inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Record First OPD Referral
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {filteredOpdRecords.map((o) => {
                const stu = studentById.get(o.student_id);
                const rawName = o.student_name || stu?.full_name;
                const name = rawName ? formatStudentName(rawName) || rawName : o.student_id;
                const sec = o.section || stu?.section || '—';
                const roll = o.roll_number || stu?.roll_number || '—';
                const opdPhotos = getOpdImages(o).filter((img) => hasRenderableAttachment(img));
                const photoCount = opdPhotos.length;
                const driveHref =
                  buildDriveViewLink(opdPhotos[0]) || buildDriveViewLink(o);

                const statusStyles =
                  o.status === 'Returned'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : o.status === 'Follow-up'
                      ? 'bg-zinc-100 text-zinc-800 border-zinc-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200';

                return (
                  <div
                    key={o.opd_id}
                    className="bg-white rounded-2xl border border-zinc-200/80 p-3.5 sm:p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      {/* Top Row */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="text-base font-semibold text-zinc-950 font-display truncate">
                              {name}
                            </h3>
                            <span className="text-xs tabular-nums text-zinc-500">
                              {sec} · #{roll}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-zinc-900 mt-0.5">
                            {o.hospital_or_clinic}
                            {o.doctor_name ? ` · ${o.doctor_name}` : ''}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-medium px-2 py-0.5 rounded-md border whitespace-nowrap shrink-0 ${statusStyles}`}
                        >
                          {o.status}
                        </span>
                      </div>

                      {/* Metadata Line */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 tabular-nums">
                        <span>
                          {formatReadableDate(o.referral_datetime)} ·{' '}
                          {formatTimeFromDatetime(o.referral_datetime)}
                        </span>
                        {o.escort_or_parent && (
                          <span className="text-zinc-600">
                            Escort: <strong className="font-medium">{o.escort_or_parent}</strong>
                          </span>
                        )}
                      </div>

                      {/* Clinical Details */}
                      <div className="space-y-1 text-xs pt-1">
                        <div className="text-zinc-800">
                          <span className="font-semibold text-zinc-500">Reason: </span>
                          {o.reason}
                        </div>
                        {o.diagnosis_and_advice && (
                          <div className="text-zinc-700 bg-zinc-50 border border-zinc-100 rounded-lg px-2.5 py-1.5">
                            <span className="font-semibold text-zinc-600">Diagnosis / Advice: </span>
                            {o.diagnosis_and_advice}
                          </div>
                        )}
                        {o.follow_up_date && (
                          <div className="text-xs font-medium text-zinc-700">
                            Follow-up Date:{' '}
                            <span className="tabular-nums">
                              {formatReadableDate(o.follow_up_date)}
                            </span>
                          </div>
                        )}
                        {o.notes && <div className="text-xs text-zinc-500">Note: {o.notes}</div>}
                      </div>
                    </div>

                    {/* Footer: Slip Preview + Actions */}
                    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-zinc-100">
                      <div className="flex items-center gap-2 min-w-0">
                        {photoCount > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setLightboxImageIndex(0);
                              setLightboxOpd(o);
                            }}
                            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-zinc-100 hover:bg-zinc-200/80 text-zinc-800 text-xs font-medium cursor-pointer whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5 text-zinc-600" />
                            <span>
                              {photoCount === 1
                                ? 'View OPD Slip'
                                : `View Files (${photoCount})`}
                            </span>
                          </button>
                        ) : (
                          <span className="text-xs text-zinc-500 inline-flex items-center gap-1">
                            <FileText className="w-3.5 h-3.5" />
                            No files attached
                          </span>
                        )}
                        {driveHref && (
                          <a
                            href={driveHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-950 whitespace-nowrap"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Drive</span>
                          </a>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditOpd(o)}
                          className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
                          title="Edit OPD record"
                          aria-label="Edit OPD record"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({
                              kind: 'opd',
                              id: o.opd_id,
                              label: `${name} — ${o.hospital_or_clinic}`,
                            })
                          }
                          className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Delete OPD record"
                          aria-label="Delete OPD record"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: SCHOOL MEDICAL CAMPS                                       */}
      {/* ================================================================= */}
      {activeTab === 'camps' && (
        <div className="space-y-3">
          {/* Unified Search + Inline Stats Bar */}
          <div className="bg-white rounded-2xl border border-zinc-200/80 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={campSearch}
                onChange={(e) => setCampSearch(e.target.value)}
                placeholder="Search camp title, type, organizer, or student..."
                className="w-full h-9 sm:h-8 pl-8 pr-8 rounded-lg border border-zinc-200/90 bg-zinc-50/50 focus:bg-white text-xs text-zinc-900 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 transition-colors"
              />
              {campSearch && (
                <button
                  type="button"
                  onClick={() => setCampSearch('')}
                  aria-label="Clear camps search"
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums text-zinc-500">
              <span>
                Camps: <strong className="font-semibold text-zinc-900">{medicalCamps.length}</strong>
              </span>
              <span className="text-zinc-300">·</span>
              <span>
                Screened: <strong className="font-semibold text-zinc-950">{campScreenings.length}</strong>
              </span>
              {campReferralsCount > 0 && (
                <>
                  <span className="text-zinc-300">·</span>
                  <span className="text-rose-700 font-semibold">
                    {campReferralsCount} referral{campReferralsCount === 1 ? '' : 's'}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Camp Cards */}
          {filteredCamps.length === 0 ? (
            <div className="bg-white rounded-2xl border border-zinc-200/80 px-5 py-10 text-center">
              <div className="w-11 h-11 rounded-2xl bg-zinc-100 text-zinc-600 flex items-center justify-center mx-auto mb-3">
                <HeartPulse className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-zinc-950 font-display">
                {campSearch ? 'No matching medical camps' : 'No medical camps recorded yet'}
              </h3>
              <p className="text-sm text-zinc-500 mt-1 max-w-sm mx-auto">
                Track dental, eye, vaccination, or annual health camps and rapidly log student screenings and referrals.
              </p>
              {!campSearch && (
                <button
                  type="button"
                  onClick={openNewCamp}
                  className="mt-4 inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add First Medical Camp
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredCamps.map((camp, idx) => {
                const allScreenings = screeningsByCampId.get(camp.camp_id) || [];
                const referralCount = allScreenings.filter((s) => Boolean(s.referral_needed)).length;
                const referralOnly = Boolean(campReferralOnlyMap[camp.camp_id]);
                const visibleScreenings = referralOnly
                  ? allScreenings.filter((s) => Boolean(s.referral_needed))
                  : allScreenings;
                const expanded = isCampExpanded(camp.camp_id, idx);

                return (
                  <div
                    key={camp.camp_id}
                    className="bg-white rounded-2xl border border-zinc-200/80 overflow-hidden"
                  >
                    <div className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedCampIds((prev) => ({ ...prev, [camp.camp_id]: !expanded }))
                        }
                        className="flex-1 text-left flex items-start gap-3 min-w-0 cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-xl bg-zinc-100 text-zinc-600 flex items-center justify-center shrink-0 mt-0.5">
                          <HeartPulse className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-semibold text-zinc-950 font-display truncate">
                              {camp.camp_title}
                            </h3>
                            <span className="text-xs font-medium text-zinc-500">
                              · {camp.camp_type}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 mt-1">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Calendar className="w-3.5 h-3.5 text-zinc-500" />
                              {formatReadableDate(camp.camp_date)}
                            </span>
                            {camp.organizer && <span>{camp.organizer}</span>}
                            {camp.target_classes && (
                              <span className="text-zinc-600">Classes: {camp.target_classes}</span>
                            )}
                            <span className="font-semibold text-zinc-900 tabular-nums">
                              {allScreenings.length} screened
                            </span>
                            {referralCount > 0 && (
                              <span className="font-semibold text-rose-700 tabular-nums">
                                {referralCount} referral{referralCount === 1 ? '' : 's'}
                              </span>
                            )}
                          </div>
                          {camp.doctor_team && (
                            <div className="text-xs text-zinc-600 mt-1">
                              Team: {camp.doctor_team}
                            </div>
                          )}
                          {camp.summary && (
                            <p className="text-xs text-zinc-600 mt-1 line-clamp-2">
                              {camp.summary}
                            </p>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center justify-end gap-1.5 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-zinc-100">
                        <button
                          type="button"
                          onClick={() => openNewScreening(camp.camp_id)}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white hover:bg-zinc-50 border border-zinc-200/90 text-zinc-800 text-xs font-medium whitespace-nowrap cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Screen Student</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditCamp(camp)}
                          className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
                          title="Edit camp"
                          aria-label="Edit medical camp"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({
                              kind: 'camp',
                              id: camp.camp_id,
                              label: camp.camp_title,
                              detail:
                                allScreenings.length > 0
                                  ? `This will also delete ${allScreenings.length} linked student screening record(s).`
                                  : undefined,
                            })
                          }
                          className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Delete camp"
                          aria-label="Delete medical camp"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCampIds((prev) => ({ ...prev, [camp.camp_id]: !expanded }))
                          }
                          className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
                          aria-label={expanded ? 'Collapse camp' : 'Expand camp'}
                        >
                          {expanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="border-t border-zinc-100 bg-zinc-50/60 px-3.5 py-3 sm:px-4 space-y-2.5">
                        {allScreenings.length > 0 && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-zinc-600 tabular-nums">
                              Student Screenings ({visibleScreenings.length})
                            </span>
                            <div className="inline-flex p-1 rounded-xl bg-zinc-200/60 gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setCampReferralOnlyMap((p) => ({ ...p, [camp.camp_id]: false }))
                                }
                                className={`px-2.5 py-1 rounded-lg text-xs cursor-pointer transition-all ${
                                  !referralOnly
                                    ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                                    : 'text-zinc-600 font-medium hover:text-zinc-950'
                                }`}
                              >
                                All ({allScreenings.length})
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setCampReferralOnlyMap((p) => ({ ...p, [camp.camp_id]: true }))
                                }
                                className={`px-2.5 py-1 rounded-lg text-xs cursor-pointer transition-all ${
                                  referralOnly
                                    ? 'bg-white text-rose-700 font-semibold shadow-2xs'
                                    : 'text-zinc-600 font-medium hover:text-zinc-950'
                                }`}
                              >
                                Referrals ({referralCount})
                              </button>
                            </div>
                          </div>
                        )}

                        {visibleScreenings.length === 0 ? (
                          <div className="py-4 text-center text-xs text-zinc-500">
                            {allScreenings.length === 0 ? (
                              <>
                                No student screenings logged for this camp yet. Tap{' '}
                                <button
                                  type="button"
                                  onClick={() => openNewScreening(camp.camp_id)}
                                  className="font-semibold text-zinc-900 underline cursor-pointer"
                                >
                                  Screen Student
                                </button>{' '}
                                to start fast camp entry.
                              </>
                            ) : (
                              'No students flagged for referral in this camp.'
                            )}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {visibleScreenings.map((sc) => {
                              const stu = studentById.get(sc.student_id);
                              const rawName = sc.student_name || stu?.full_name;
                              const name = rawName ? formatStudentName(rawName) || rawName : sc.student_id;
                              const sec = sc.section || stu?.section || '—';
                              const roll = sc.roll_number || stu?.roll_number || '—';
                              return (
                                <div
                                  key={sc.screening_id}
                                  className="bg-white rounded-xl border border-zinc-200/80 p-3 flex items-start justify-between gap-2.5"
                                >
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-sm font-semibold text-zinc-950">
                                        {name}
                                      </span>
                                      <span className="text-xs tabular-nums text-zinc-500">
                                        {sec} · #{roll}
                                      </span>
                                      {sc.referral_needed ? (
                                        <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200">
                                          Referral Needed
                                        </span>
                                      ) : (
                                        <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                                          Cleared
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs text-zinc-800">{sc.findings}</div>
                                    {sc.notes && (
                                      <div className="text-xs text-zinc-500">Note: {sc.notes}</div>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => openEditScreening(sc)}
                                      className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
                                      aria-label="Edit screening"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmDelete({
                                          kind: 'screening',
                                          id: sc.screening_id,
                                          label: `${name} — ${sc.findings}`,
                                        })
                                      }
                                      className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                      aria-label="Delete screening"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: ANNUAL HEALTH CHECKUP TRACKER (PHASE 3)                    */}
      {/* ================================================================= */}
      {activeTab === 'checkups' && (
        <AnnualCheckupTab
          students={students}
          classes={classes}
          annualCheckups={annualCheckups}
          measurements={measurements}
          onUpsertAnnualCheckup={onUpsertAnnualCheckup}
          onDeleteAnnualCheckup={onDeleteAnnualCheckup}
          onSelectStudent={onSelectStudent}
        />
      )}

      {/* ================================================================= */}
      {/* TAB 5: PRIVATE MENSTRUAL HEALTH LOG (PHASE 3 — NURSE & ADMIN)     */}
      {/* ================================================================= */}
      {activeTab === 'menstrual' && (
        <MenstrualHealthTab
          students={students}
          classes={classes}
          menstrualLogs={menstrualLogs}
          items={items}
          onUpsertMenstrualLog={onUpsertMenstrualLog}
          onDeleteMenstrualLog={onDeleteMenstrualLog}
        />
      )}

      {/* ================================================================= */}
      {/* TAB 6: HEALTH TRENDS & INSIGHTS (FREQUENT VISITORS + ISSUES)      */}
      {/* ================================================================= */}
      {activeTab === 'insights' && (
        <HealthInsightsTab
          students={students}
          classes={classes}
          visits={visits}
          doctorVisits={doctorVisits}
          doctorVisitCases={doctorVisitCases}
          opdRecords={opdRecords}
          onSelectStudent={onSelectStudent}
          onOpenPrincipalReport={
            onOpenPrincipalReport ? () => onOpenPrincipalReport(exportMonth) : undefined
          }
        />
      )}
      </div>

      {/* ================================================================= */}
      {/* MODAL 1: ADD / EDIT DOCTOR VISIT SESSION                          */}
      {/* ================================================================= */}
      <ModalDialog
        open={docSessionModalOpen}
        onClose={() => setDocSessionModalOpen(false)}
        title={editingDocSession ? 'Edit Doctor Visit Session' : 'Log Weekly Doctor Visit'}
        subtitle="Add doctor details, visit time, and a brief summary."
      >
        <form onSubmit={handleSaveDocSession} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Visit Date *
              </label>
              <DateTimePicker
                mode="date"
                ariaLabel="Visit Date"
                value={docVisitDate}
                onChange={setDocVisitDate}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Session Time
              </label>
              <input
                type="text"
                value={docSessionTime}
                onChange={(e) => setDocSessionTime(e.target.value)}
                placeholder="e.g. 10:00 AM – 12:30 PM"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Doctor Name *
              </label>
              <SmartAutocompleteInput
                domain="doctor"
                value={docName}
                onValueChange={setDocName}
                required
                placeholder="e.g. Dr. Rajesh Sharma"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Specialization
              </label>
              <SmartAutocompleteInput
                domain="specialization"
                value={docSpec}
                onValueChange={setDocSpec}
                placeholder="e.g. Pediatrician / General Physician"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Campus / Session Notes
            </label>
            <SmartAutocompleteTextarea
              domain="notes"
              rows={2}
              value={docNotes}
              onValueChange={setDocNotes}
              placeholder="Optional summary of the doctor's weekly visit..."
              className="w-full px-3 py-2 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
            <button
              type="button"
              onClick={() => setDocSessionModalOpen(false)}
              className="h-10 px-4 rounded-xl border border-zinc-200/90 text-xs font-medium text-zinc-600 hover:bg-zinc-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {saving ? 'Saving...' : editingDocSession ? 'Update Session' : 'Save Session'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* ================================================================= */}
      {/* MODAL 2: ADD / EDIT DOCTOR CONSULTATION CASE                      */}
      {/* ================================================================= */}
      <ModalDialog
        open={docCaseModalOpen}
        onClose={() => setDocCaseModalOpen(false)}
        title={editingDocCase ? 'Edit Student Consultation' : 'Add Student Seen by Doctor'}
        subtitle="Note the student's symptoms and the doctor's advice."
      >
        <form onSubmit={handleSaveDocCase} className="space-y-3.5">
          <StudentPickerField
            students={students}
            classes={classes}
            selectedStudentId={docCaseStudentId}
            onSelect={setDocCaseStudentId}
          />

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Complaint / Reason *
            </label>
            <SmartAutocompleteInput
              domain="reason"
              value={docCaseComplaint}
              onValueChange={setDocCaseComplaint}
              required
              placeholder="e.g. Persistent dry cough for 4 days"
              className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Doctor Findings
            </label>
            <SmartAutocompleteInput
              domain="observation"
              value={docCaseFindings}
              onValueChange={setDocCaseFindings}
              placeholder="e.g. Clear chest, mild throat congestion, afebrile"
              className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Prescription / Advice
            </label>
            <SmartAutocompleteTextarea
              domain={['action', 'medicine']}
              rows={2}
              value={docCaseAdvice}
              onValueChange={setDocCaseAdvice}
              placeholder="e.g. Warm saline gargles twice daily; syrup 5ml BD for 3 days"
              className="w-full px-3 py-2 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors resize-none"
            />
          </div>

          <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-amber-50/70 border border-amber-200/80 cursor-pointer">
            <input
              type="checkbox"
              checked={docCaseFollowUp}
              onChange={(e) => setDocCaseFollowUp(e.target.checked)}
              className="w-4 h-4 rounded accent-zinc-900"
            />
            <span className="text-xs font-medium text-amber-950">
              Flag for follow-up review during next doctor visit
            </span>
          </label>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Additional Notes
            </label>
            <SmartAutocompleteInput
              domain="notes"
              value={docCaseNotes}
              onValueChange={setDocCaseNotes}
              placeholder="Optional nurse notes..."
              className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
            <button
              type="button"
              onClick={() => setDocCaseModalOpen(false)}
              className="h-10 px-4 rounded-xl border border-zinc-200/90 text-xs font-medium text-zinc-600 hover:bg-zinc-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {saving ? 'Saving...' : editingDocCase ? 'Update Case' : 'Save Case'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* ================================================================= */}
      {/* MODAL 3: RECORD / EDIT EXTERNAL OPD REFERRAL + SLIP PHOTO         */}
      {/* ================================================================= */}
      <ModalDialog
        open={opdModalOpen}
        onClose={() => setOpdModalOpen(false)}
        title={editingOpd ? 'Edit External OPD Record' : 'Record External OPD Referral'}
        subtitle="Add clinic or hospital details and attach the slip photo."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSaveOpd} className="space-y-3.5">
          <StudentPickerField
            students={students}
            classes={classes}
            selectedStudentId={opdStudentId}
            onSelect={setOpdStudentId}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Hospital / Clinic *
              </label>
              <SmartAutocompleteInput
                domain="hospital"
                value={opdHospital}
                onValueChange={setOpdHospital}
                required
                placeholder="e.g. District Civil Hospital"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Referral Date & Time *
              </label>
              <DateTimePicker
                mode="datetime"
                ariaLabel="Referral Date & Time"
                value={opdDateTime}
                onChange={setOpdDateTime}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Reason for Referral *
              </label>
              <SmartAutocompleteInput
                domain="reason"
                value={opdReason}
                onValueChange={setOpdReason}
                required
                placeholder="e.g. Ankle X-ray after sports injury"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                External Doctor
              </label>
              <SmartAutocompleteInput
                domain="doctor"
                value={opdDoctor}
                onValueChange={setOpdDoctor}
                placeholder="e.g. Dr. Mehta (Orthopedics)"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Escort / Parent
              </label>
              <SmartAutocompleteInput
                domain="escort"
                value={opdEscort}
                onValueChange={setOpdEscort}
                placeholder="e.g. Hostel Warden"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Status
              </label>
              <CustomSelect
                value={opdStatus}
                onChange={(val) => setOpdStatus(val as OpdStatus)}
                options={OPD_STATUSES.map((s) => ({ value: s, label: s }))}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Follow-up Date
              </label>
              <DateTimePicker
                mode="date"
                ariaLabel="Follow-up Date"
                value={opdFollowUpDate}
                onChange={setOpdFollowUpDate}
                clearable
                placeholder="Optional"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Diagnosis & Advice
            </label>
            <SmartAutocompleteTextarea
              domain={['action', 'observation', 'medicine']}
              rows={2}
              value={opdDiagnosis}
              onValueChange={setOpdDiagnosis}
              placeholder="Hospital findings, X-ray result, prescribed medicines, or rest days..."
              className="w-full px-3 py-2 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors resize-none"
            />
          </div>

          {/* OPD Slip / Prescription / Report Files (Images, PDF, Word — up to 15) */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="block text-xs font-medium text-zinc-700">
                OPD Slips / Prescriptions / Reports (Images, PDF, Word)
              </label>
              <span className="text-xs font-medium text-zinc-500 tabular-nums">
                {opdImages.length} / {MAX_OPD_PHOTOS}
              </span>
            </div>

            {/* Camera input (single photo capture on mobile) */}
            <input
              ref={opdCameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleOpdPhotoChange}
              className="hidden"
            />
            {/* Multi-file input (Images, PDF, Word) */}
            <input
              ref={opdFileInputRef}
              type="file"
              accept={CLINICAL_FILE_ACCEPT}
              multiple
              onChange={handleOpdPhotoChange}
              className="hidden"
            />

            {opdImages.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-2.5 max-h-64 overflow-y-auto pr-0.5">
                {opdImages.map((img, idx) => {
                  const displayName = getAttachmentDisplayName(img, idx);
                  return (
                    <div
                      key={`${img.drive_file_id || img.image_url || 'local'}-${idx}`}
                      className="relative group rounded-xl border border-zinc-200/90 bg-zinc-50 overflow-hidden"
                    >
                      <div className="w-full h-24 bg-white overflow-hidden">
                        <DriveAttachmentImage
                          attachment={img}
                          authToken={authToken}
                          alt={displayName}
                          className="w-full h-24 object-cover bg-white"
                        />
                      </div>
                      <div className="px-2 py-1 flex items-center justify-between gap-1 bg-white/95 border-t border-zinc-100">
                        <span className="text-xs font-medium text-zinc-700 truncate tabular-nums" title={displayName}>
                          {displayName}
                          {img.sizeKb
                            ? ` · ${img.sizeKb} KB`
                            : buildDriveViewLink(img)
                              ? ' · Drive'
                              : ''}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setOpdImages((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Remove OPD attachment ${idx + 1}`}
                        className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-zinc-900/80 hover:bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {opdImages.length < MAX_OPD_PHOTOS && (
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => opdCameraInputRef.current?.click()}
                    disabled={opdImageCompressing}
                    className="py-2.5 px-3 rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 hover:bg-zinc-100/80 hover:border-zinc-400 transition-colors flex items-center justify-center gap-1.5 text-xs font-semibold text-zinc-700 cursor-pointer disabled:opacity-50"
                  >
                    <Camera className="w-4 h-4 text-zinc-700 shrink-0" />
                    <span>{opdImageCompressing ? 'Processing...' : 'Take Photo'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => opdFileInputRef.current?.click()}
                    disabled={opdImageCompressing}
                    className="py-2.5 px-3 rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 hover:bg-zinc-100/80 hover:border-zinc-400 transition-colors flex items-center justify-center gap-1.5 text-xs font-semibold text-zinc-700 cursor-pointer disabled:opacity-50"
                  >
                    <FileText className="w-4 h-4 text-zinc-700 shrink-0" />
                    <span>
                      {opdImageCompressing
                        ? 'Processing...'
                        : opdImages.length > 0
                          ? 'Add Photos / Docs'
                          : 'Upload Photo / PDF / Word'}
                    </span>
                  </button>
                </div>
                <p className="text-xs text-zinc-500">
                  Accepts JPG, PNG, WebP, PDF, and Word (.doc, .docx) files up to 5.5 MB each — saved to Google Drive.
                </p>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Notes
            </label>
            <input
              type="text"
              value={opdNotes}
              onChange={(e) => setOpdNotes(e.target.value)}
              placeholder="Optional transport or parent communication notes..."
              className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
            />
          </div>

          <div className="sticky -bottom-5 sm:-bottom-6 -mx-5 sm:-mx-6 px-5 sm:px-6 py-3.5 bg-white/95 backdrop-blur-xs flex items-center justify-end gap-2 border-t border-zinc-100">
            <button
              type="button"
              onClick={() => setOpdModalOpen(false)}
              className="h-10 px-4 rounded-xl border border-zinc-200/90 text-xs font-medium text-zinc-600 hover:bg-zinc-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || opdImageCompressing}
              className="h-10 px-5 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {saving ? 'Saving...' : editingOpd ? 'Update OPD' : 'Save OPD Record'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* ================================================================= */}
      {/* MODAL 4: OPD SLIP / REPORT MULTI-FILE LIGHTBOX VIEWER             */}
      {/* ================================================================= */}
      <ModalDialog
        open={Boolean(lightboxOpd)}
        onClose={() => {
          setLightboxOpd(null);
          setLightboxImageIndex(0);
        }}
        title={
          lightboxOpd
            ? `OPD Documents — ${
                lightboxOpd.student_name
                  ? formatStudentName(lightboxOpd.student_name) || lightboxOpd.student_name
                  : studentById.get(lightboxOpd.student_id)?.full_name
                    ? formatStudentName(studentById.get(lightboxOpd.student_id)!.full_name) ||
                      studentById.get(lightboxOpd.student_id)!.full_name
                    : lightboxOpd.student_id
              }`
            : 'OPD Documents'
        }
        subtitle={
          lightboxOpd
            ? `${lightboxOpd.hospital_or_clinic} · ${formatReadableDate(lightboxOpd.referral_datetime)}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {lightboxOpd && (() => {
          const allImgs = getOpdImages(lightboxOpd).filter((img) =>
            hasRenderableAttachment(img)
          );
          const safeIdx = Math.min(lightboxImageIndex, Math.max(0, allImgs.length - 1));
          const activeImg = allImgs[safeIdx];
          const activeDriveLink = buildDriveViewLink(activeImg);

          return (
            <div className="space-y-3">
              {allImgs.length > 1 && (
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-zinc-600 tabular-nums">
                  <span>
                    File {safeIdx + 1} of {allImgs.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxImageIndex((prev) =>
                          prev <= 0 ? allImgs.length - 1 : prev - 1
                        )
                      }
                      className="h-8 px-2.5 rounded-lg border border-zinc-200/90 bg-white hover:bg-zinc-50 text-zinc-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Prev</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxImageIndex((prev) =>
                          prev >= allImgs.length - 1 ? 0 : prev + 1
                        )
                      }
                      className="h-8 px-2.5 rounded-lg border border-zinc-200/90 bg-white hover:bg-zinc-50 text-zinc-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Next</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              <div className="rounded-xl overflow-hidden border border-zinc-200/90 bg-zinc-900/5 flex items-center justify-center min-h-[16rem] max-h-[62vh]">
                <ClinicalAttachmentViewer
                  attachment={activeImg}
                  authToken={authToken}
                  alt={`OPD document ${safeIdx + 1}`}
                  imageClassName="max-h-[56vh] w-auto object-contain"
                />
              </div>

              {allImgs.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {allImgs.map((img, idx) => {
                    const isCurrent = idx === safeIdx;
                    return (
                      <button
                        key={`${img.drive_file_id || img.image_url || 'thumb'}-${idx}`}
                        type="button"
                        onClick={() => setLightboxImageIndex(idx)}
                        className={`relative w-14 h-14 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer transition-all ${
                          isCurrent
                            ? 'border-zinc-900'
                            : 'border-zinc-200 opacity-75 hover:opacity-100'
                        }`}
                      >
                        <DriveAttachmentImage
                          attachment={img}
                          authToken={authToken}
                          alt={`Thumbnail ${idx + 1}`}
                          className="w-full h-full object-cover bg-white"
                        />
                        <span className="absolute bottom-0.5 right-0.5 px-1 text-xs font-semibold tabular-nums bg-zinc-900/75 text-white rounded">
                          {idx + 1}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                {activeDriveLink ? (
                  <a
                    href={activeDriveLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-white border border-zinc-200/90 text-zinc-700 hover:bg-zinc-50 text-xs font-medium"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Open in Google Drive</span>
                  </a>
                ) : (
                  <span className="text-xs text-zinc-500">
                    Saved locally (syncs to Drive when updated Apps Script is deployed)
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setLightboxOpd(null);
                    setLightboxImageIndex(0);
                  }}
                  className="h-9 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          );
        })()}
      </ModalDialog>

      {/* ================================================================= */}
      {/* MODAL 5: ADD / EDIT SCHOOL MEDICAL CAMP                           */}
      {/* ================================================================= */}
      <ModalDialog
        open={campModalOpen}
        onClose={() => setCampModalOpen(false)}
        title={editingCamp ? 'Edit Medical Camp' : 'Add School Medical Camp'}
        subtitle="Log dental, eye, vaccination, or general health camps."
      >
        <form onSubmit={handleSaveCamp} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Camp Title *
            </label>
            <SmartAutocompleteInput
              domain="camp_title"
              value={campTitle}
              onValueChange={setCampTitle}
              required
              placeholder="e.g. Annual Dental & Eye Checkup Camp"
              className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Camp Type
              </label>
              <CustomSelect
                value={campType}
                onChange={setCampType}
                options={CAMP_TYPES.map((t) => ({ value: t, label: t }))}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Camp Date *
              </label>
              <DateTimePicker
                mode="date"
                ariaLabel="Camp Date"
                value={campDate}
                onChange={setCampDate}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Organizer / Hospital Partner
              </label>
              <SmartAutocompleteInput
                domain={['camp_organizer', 'hospital']}
                value={campOrganizer}
                onValueChange={setCampOrganizer}
                placeholder="e.g. Lions Club / Civil Health Team"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Target Classes
              </label>
              <input
                type="text"
                value={campTargetClasses}
                onChange={(e) => setCampTargetClasses(e.target.value)}
                placeholder="e.g. All Classes or Sparkle, Twinkle"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Visiting Doctor Team
            </label>
            <SmartAutocompleteInput
              domain="doctor"
              value={campDoctorTeam}
              onValueChange={setCampDoctorTeam}
              placeholder="e.g. Dr. Patel (Dentist), Dr. Verma (Optometrist)"
              className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Camp Summary
            </label>
            <SmartAutocompleteTextarea
              domain="notes"
              rows={2}
              value={campSummary}
              onValueChange={setCampSummary}
              placeholder="Overview, key observations, or follow-up plan..."
              className="w-full px-3 py-2 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
            <button
              type="button"
              onClick={() => setCampModalOpen(false)}
              className="h-10 px-4 rounded-xl border border-zinc-200/90 text-xs font-medium text-zinc-600 hover:bg-zinc-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {saving ? 'Saving...' : editingCamp ? 'Update Camp' : 'Save Camp'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* ================================================================= */}
      {/* MODAL 6: FAST SCREEN STUDENT ENTRY (WITH SAVE & ADD NEXT)         */}
      {/* ================================================================= */}
      <ModalDialog
        open={screeningModalOpen}
        onClose={() => setScreeningModalOpen(false)}
        title={editingScreening ? 'Edit Camp Screening' : 'Screen Student'}
        subtitle={
          screeningQuickCount > 0
            ? `${screeningQuickCount} student${screeningQuickCount === 1 ? '' : 's'} logged in this batch — select the next student below.`
            : 'Enter screening findings and flag if an external referral is required.'
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitScreening(false);
          }}
          className="space-y-3.5"
        >
          <StudentPickerField
            students={students}
            classes={classes}
            selectedStudentId={screeningStudentId}
            onSelect={setScreeningStudentId}
          />

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Screening Findings *
            </label>
            <SmartAutocompleteTextarea
              domain="observation"
              rows={2}
              value={screeningFindings}
              onValueChange={setScreeningFindings}
              required
              placeholder="e.g. Vision 6/6 normal, or Mild myopia — advise optometrist check"
              className="w-full px-3 py-2 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors resize-none"
            />
          </div>

          <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-rose-50/70 border border-rose-200/80 cursor-pointer">
            <input
              type="checkbox"
              checked={screeningReferral}
              onChange={(e) => setScreeningReferral(e.target.checked)}
              className="w-4 h-4 rounded accent-rose-600"
            />
            <span className="text-xs font-medium text-rose-950">
              Referral needed (flag for parent / outside specialist follow-up)
            </span>
          </label>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Notes
            </label>
            <SmartAutocompleteInput
              domain="notes"
              value={screeningNotes}
              onValueChange={setScreeningNotes}
              placeholder="Optional notes..."
              className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:border-zinc-900 transition-colors"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-zinc-100">
            <button
              type="button"
              onClick={() => setScreeningModalOpen(false)}
              className="h-10 px-3.5 rounded-xl border border-zinc-200/90 text-xs font-medium text-zinc-600 hover:bg-zinc-50 cursor-pointer"
            >
              Close
            </button>
            {!editingScreening && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void submitScreening(true)}
                className="h-10 px-4 rounded-xl bg-white hover:bg-zinc-50 border border-zinc-200/90 text-zinc-800 disabled:opacity-50 text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                {saving ? 'Saving...' : 'Save & Add Next'}
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {saving ? 'Saving...' : editingScreening ? 'Update' : 'Save & Done'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* ================================================================= */}
      {/* MODAL 7: DELETE CONFIRMATION                                      */}
      {/* ================================================================= */}
      <ModalDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        title="Confirm Deletion"
        subtitle="This will permanently remove this entry."
        maxWidthClass="max-w-sm"
      >
        {confirmDelete && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-950">
              <div className="font-semibold text-sm">{confirmDelete.label}</div>
              {confirmDelete.detail && (
                <div className="text-xs text-rose-800 mt-1">{confirmDelete.detail}</div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="h-9 px-4 rounded-xl border border-zinc-200/90 text-xs font-medium text-zinc-600 hover:bg-zinc-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmDelete()}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {saving ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
};

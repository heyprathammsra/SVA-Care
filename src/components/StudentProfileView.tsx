import React, { useState, useMemo, useDeferredValue, useEffect } from 'react';
import {
  Search,
  Printer,
  Plus,
  ArrowLeft,
  Upload,
  Check,
  X,
  HeartPulse,
  Ruler,
  Clock,
  UserCheck,
  Send,
  Pencil,
} from 'lucide-react';
import {
  searchStudents,
  getStudentVisitHistory,
  getStudentMeasurements,
  formatMedicineDisplay,
  extractDatePart,
  formatTimeFromDatetime,
  parseStudentImportText,
  getAllClassSections,
  sanitizeClassSectionName,
  formatStudentName,
  type StudentRecord,
  type VisitRecord,
  type MeasurementRecord,
  type HealthProfileRecord,
  type MedicalReportRecord,
} from '../utils/nurseLogic';
import { getTodayLocalDateString, DEFAULT_STAFF_NAME } from '../utils/seedData';
import { CustomSelect } from './CustomSelect';
import { DateTimePicker } from './DateTimePicker';
import { ModalDialog } from './ModalDialog';
import { DateBadge } from './DateBadge';
import {
  StudentMedicalReportsSection,
  type MedicalReportActionResult,
} from './StudentMedicalReportsSection';
import { SmartAutocompleteInput } from './SmartAutocomplete';
import { FormattedClinicalText } from './FormattedClinicalText';

interface StudentProfileViewProps {
  students: StudentRecord[];
  availableClasses?: string[];
  isAdmin?: boolean;
  visits: VisitRecord[];
  measurements: MeasurementRecord[];
  healthProfiles: HealthProfileRecord[];
  selectedStudentId: string | null;
  onSelectStudentId: (studentId: string | null) => void;
  onStartVisitForStudent: (studentId: string, initialReason?: string) => void;
  onIssuePassForStudent?: (studentId: string) => void;
  onAddMeasurement: (input: {
    student_id: string;
    measurement_date: string;
    height_cm: number;
    weight_kg: number;
    notes: string;
    recorded_by: string;
  }) => Promise<void>;
  onSaveHealthNote: (input: {
    student_id: string;
    condition_or_note: string;
    status: 'Active' | 'Monitoring' | 'Resolved';
  }) => Promise<void>;
  onCreateStudent: (
    fullName: string,
    section: string,
    rollNumber: string,
    activeStatus?: 'Active' | 'Inactive',
    grNumber?: string
  ) => StudentRecord;
  onUpdateStudent?: (student: StudentRecord) => Promise<{ ok: boolean; message: string }>;
  onBulkImportStudents: (
    rows: Array<{ rollNumber: string; fullName: string; section: string }>,
    replaceAll: boolean
  ) => void;
  onPrintSingleVisit: (student: StudentRecord, visit: VisitRecord) => void;
  onPrintStudentHistory: (
    student: StudentRecord,
    visits: VisitRecord[],
    dateRange?: { startDate?: string; endDate?: string }
  ) => void;
  medicalReports?: MedicalReportRecord[];
  canAccessMedicalReports?: boolean;
  authToken?: string | null;
  onCreateMedicalReport?: (
    report: Partial<MedicalReportRecord>
  ) => Promise<MedicalReportActionResult>;
  onUpdateMedicalReport?: (
    report: Partial<MedicalReportRecord>
  ) => Promise<MedicalReportActionResult>;
  onDeleteMedicalReport?: (reportId: string) => Promise<MedicalReportActionResult>;
  onOpenBulkSheet?: (section?: string) => void;
}

type ProfileSectionTab =
  | 'all'
  | 'visit-history'
  | 'medical-conditions'
  | 'height-weight'
  | 'medical-reports';

function formatBmiValue(heightCm?: number | null, weightKg?: number | null): string | null {
  const h = Number(heightCm);
  const w = Number(weightKg);
  if (!Number.isFinite(h) || !Number.isFinite(w) || h <= 30 || w <= 2) return null;
  const bmi = w / Math.pow(h / 100, 2);
  return Number.isFinite(bmi) && bmi > 5 && bmi < 80 ? bmi.toFixed(1) : null;
}

function hasValidHeightWeight(m?: MeasurementRecord | null): boolean {
  return Boolean(m && Number(m.height_cm) > 0 && Number(m.weight_kg) > 0);
}

function formatMeasurementVitalsLine(m?: MeasurementRecord | null): string {
  if (!m) return 'Not recorded';
  const parts: string[] = [];
  if (hasValidHeightWeight(m)) {
    const bmi = formatBmiValue(m.height_cm, m.weight_kg);
    parts.push(`${m.height_cm} cm · ${m.weight_kg} kg${bmi ? ` · BMI ${bmi}` : ''}`);
  }
  if (m.temperature) parts.push(`Temp ${m.temperature}`);
  if (typeof m.hb_g_dl === 'number' && Number.isFinite(m.hb_g_dl) && m.hb_g_dl > 0) {
    parts.push(`HB ${m.hb_g_dl} g/dl`);
  }
  if (m.skin_problem) parts.push(`Skin: ${m.skin_problem}`);
  return parts.length > 0 ? parts.join(' · ') : 'Not recorded';
}

export const StudentProfileView: React.FC<StudentProfileViewProps> = ({
  students,
  availableClasses,
  isAdmin = false,
  visits,
  measurements,
  healthProfiles,
  selectedStudentId,
  onSelectStudentId,
  onStartVisitForStudent,
  onIssuePassForStudent,
  onAddMeasurement,
  onSaveHealthNote,
  onCreateStudent,
  onUpdateStudent,
  onBulkImportStudents,
  onPrintSingleVisit,
  onPrintStudentHistory,
  medicalReports = [],
  canAccessMedicalReports = false,
  authToken,
  onCreateMedicalReport,
  onUpdateMedicalReport,
  onDeleteMedicalReport,
  onOpenBulkSheet,
}) => {
  const [directorySearch, setDirectorySearch] = useState('');
  const [activeTab, setActiveTab] = useState<ProfileSectionTab>('all');

  // Date range filter for Visit History & Printing
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Modal state for inspecting an individual visit
  const [inspectedVisit, setInspectedVisit] = useState<VisitRecord | null>(null);

  // Add Student Modal
  const [showAddStudentForm, setShowAddStudentForm] = useState(false);
  const [newStudentName, setNewStudentName] = useState('');
  const [newStudentSection, setNewStudentSection] = useState('Sparkle');
  const [newStudentRoll, setNewStudentRoll] = useState('');
  const [newStudentGrNumber, setNewStudentGrNumber] = useState('');
  const [newStudentError, setNewStudentError] = useState('');

  // Bulk Paste Class List Modal
  const [showBulkImportModal, setShowBulkImportModal] = useState(false);
  const [bulkSection, setBulkSection] = useState('Sparkle');
  const [bulkRawText, setBulkRawText] = useState('');
  const [replaceExistingRoster, setReplaceExistingRoster] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  // Measurement form state
  const [showMeasForm, setShowMeasForm] = useState(false);
  const [measDate, setMeasDate] = useState(getTodayLocalDateString);
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [measNotes, setMeasNotes] = useState('');
  const [measError, setMeasError] = useState('');
  const [savingMeas, setSavingMeas] = useState(false);

  // Medical Condition form state
  const [showConditionForm, setShowConditionForm] = useState(false);
  const [conditionInput, setConditionInput] = useState('');
  const [conditionStatus, setConditionStatus] = useState<'Active' | 'Monitoring' | 'Resolved'>('Active');
  const [conditionError, setConditionError] = useState('');
  const [savingCondition, setSavingCondition] = useState(false);

  // Admin inline student edit modal state
  const [showEditStudentModal, setShowEditStudentModal] = useState(false);
  const [editStuName, setEditStuName] = useState('');
  const [editStuSection, setEditStuSection] = useState('');
  const [editStuRoll, setEditStuRoll] = useState('');
  const [editStuGrNumber, setEditStuGrNumber] = useState('');
  const [editStuStatus, setEditStuStatus] = useState<'Active' | 'Inactive'>('Active');
  const [editStuSaving, setEditStuSaving] = useState(false);
  const [editStuError, setEditStuError] = useState('');

  const [selectedSectionFilter, setSelectedSectionFilter] = useState<string>('All');
  const [visibleDirectoryCount, setVisibleDirectoryCount] = useState<number>(50);
  const [highlightedDirIdx, setHighlightedDirIdx] = useState<number>(-1);

  const availableSections = useMemo(
    () => getAllClassSections(students, availableClasses),
    [students, availableClasses]
  );

  const deferredDirectorySearch = useDeferredValue(directorySearch);

  useEffect(() => {
    setVisibleDirectoryCount(50);
    setHighlightedDirIdx(-1);
  }, [deferredDirectorySearch, selectedSectionFilter]);

  const filteredDirectory = useMemo(() => {
    let list = searchStudents(students, deferredDirectorySearch);
    if (selectedSectionFilter !== 'All') {
      list = list.filter((s) => s.section.trim().toLowerCase() === selectedSectionFilter.trim().toLowerCase());
    }
    return list;
  }, [students, deferredDirectorySearch, selectedSectionFilter]);

  // Pre-compute visit counts, latest measurements, health conditions, and section counts for O(1) directory rendering
  const visitCountByStudent = useMemo(() => {
    const map = new Map<string, number>();
    visits.forEach((v) => {
      map.set(v.student_id, (map.get(v.student_id) || 0) + 1);
    });
    return map;
  }, [visits]);

  const latestMeasByStudent = useMemo(() => {
    const map = new Map<string, MeasurementRecord>();
    const sorted = [...measurements].sort((a, b) => {
      const dCmp = b.measurement_date.localeCompare(a.measurement_date);
      if (dCmp !== 0) return dCmp;
      return b.updated_at.localeCompare(a.updated_at);
    });
    for (const m of sorted) {
      if (!map.has(m.student_id)) {
        map.set(m.student_id, m);
      }
    }
    return map;
  }, [measurements]);

  const conditionByStudent = useMemo(() => {
    const map = new Map<string, HealthProfileRecord>();
    const rank = (status: HealthProfileRecord['status']) =>
      status === 'Active' ? 2 : status === 'Monitoring' ? 1 : 0;
    for (const h of healthProfiles) {
      if (h.status === 'Resolved') continue;
      const existing = map.get(h.student_id);
      if (!existing || rank(h.status) > rank(existing.status)) {
        map.set(h.student_id, h);
      }
    }
    return map;
  }, [healthProfiles]);

  const countBySection = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of students) {
      const key = s.section.trim().toLowerCase();
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [students]);

  const parsedBulkPreview = useMemo(() => {
    const res = parseStudentImportText(
      bulkRawText,
      students,
      measurements,
      healthProfiles,
      undefined,
      bulkSection
    );
    return res.newStudents.map((s) => ({
      rollNumber: s.roll_number,
      fullName: s.full_name,
      section: s.section,
    }));
  }, [bulkRawText, students, measurements, healthProfiles, bulkSection]);

  const selectedStudent = useMemo(
    () => students.find((s) => s.student_id === selectedStudentId) || null,
    [students, selectedStudentId]
  );

  const studentVisits = useMemo(() => {
    if (!selectedStudent) return [];
    return getStudentVisitHistory(visits, selectedStudent.student_id, {
      startDate: startDate || undefined,
      endDate: endDate || undefined,
    });
  }, [visits, selectedStudent, startDate, endDate]);

  const allStudentVisitsCount = useMemo(() => {
    if (!selectedStudent) return 0;
    return visits.filter((v) => v.student_id === selectedStudent.student_id).length;
  }, [visits, selectedStudent]);

  const studentMeasurements = useMemo(() => {
    if (!selectedStudent) return [];
    return getStudentMeasurements(measurements, selectedStudent.student_id);
  }, [measurements, selectedStudent]);

  const studentConditions = useMemo(() => {
    if (!selectedStudent) return [];
    return healthProfiles.filter((h) => h.student_id === selectedStudent.student_id);
  }, [healthProfiles, selectedStudent]);

  const studentMedicalReportsCount = useMemo(() => {
    if (!selectedStudent || !canAccessMedicalReports) return 0;
    return medicalReports.filter((r) => r.student_id === selectedStudent.student_id).length;
  }, [medicalReports, selectedStudent, canAccessMedicalReports]);

  const handleCreateStudentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSection = sanitizeClassSectionName(newStudentSection) || newStudentSection.trim();
    if (!newStudentName.trim() || !cleanSection || !newStudentRoll.trim()) {
      setNewStudentError('Please enter student full name, class section, and roll number.');
      return;
    }
    setNewStudentError('');
    const created = onCreateStudent(
      newStudentName.trim(),
      cleanSection,
      newStudentRoll.trim().padStart(2, '0'),
      'Active',
      newStudentGrNumber.trim()
    );
    setNewStudentName('');
    setNewStudentRoll('');
    setNewStudentGrNumber('');
    setShowAddStudentForm(false);
    onSelectStudentId(created.student_id);
  };

  const openEditSelectedStudent = (stu: StudentRecord) => {
    setEditStuName(stu.full_name);
    setEditStuSection(stu.section);
    setEditStuRoll(stu.roll_number);
    setEditStuGrNumber(stu.gr_number || '');
    setEditStuStatus(stu.active_status === 'Inactive' ? 'Inactive' : 'Active');
    setEditStuError('');
    setShowEditStudentModal(true);
  };

  const handleSaveEditSelectedStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent || !onUpdateStudent) return;
    const cleanName = editStuName.trim();
    const cleanSection = sanitizeClassSectionName(editStuSection) || editStuSection.trim();
    const cleanRoll = editStuRoll.trim();
    if (!cleanName || !cleanSection || !cleanRoll) {
      setEditStuError('Full name, class section, and roll number are required.');
      return;
    }
    setEditStuError('');
    setEditStuSaving(true);
    try {
      const res = await onUpdateStudent({
        ...selectedStudent,
        gr_number: editStuGrNumber.trim(),
        full_name: cleanName,
        section: cleanSection,
        roll_number: /^\d+$/.test(cleanRoll) ? cleanRoll.padStart(2, '0') : cleanRoll,
        active_status: editStuStatus,
      });
      if (res && !res.ok) {
        setEditStuError(res.message || 'Unable to update student record. Please try again.');
        return;
      }
      setShowEditStudentModal(false);
    } catch (err) {
      setEditStuError(
        err instanceof Error ? err.message : 'Unable to update student record. Please try again.'
      );
    } finally {
      setEditStuSaving(false);
    }
  };

  const handleBulkImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedBulkPreview.length === 0) return;
    onBulkImportStudents(parsedBulkPreview, replaceExistingRoster);
    setImportFeedback(
      `Imported ${parsedBulkPreview.length} student records into ${bulkSection}.`
    );
    setBulkRawText('');
    setShowBulkImportModal(false);
  };

  const handleSaveMeasurement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    const h = parseFloat(heightCm);
    const w = parseFloat(weightKg);
    if (isNaN(h) || h < 30 || h > 250 || isNaN(w) || w < 5 || w > 200) {
      setMeasError('Please enter valid height (30–250 cm) and weight (5–200 kg).');
      return;
    }
    setMeasError('');
    setSavingMeas(true);
    try {
      await onAddMeasurement({
        student_id: selectedStudent.student_id,
        measurement_date: measDate || getTodayLocalDateString(),
        height_cm: Number(h.toFixed(1)),
        weight_kg: Number(w.toFixed(1)),
        notes: measNotes.trim(),
        recorded_by: DEFAULT_STAFF_NAME,
      });
      setHeightCm('');
      setWeightKg('');
      setMeasNotes('');
      setShowMeasForm(false);
    } catch (err) {
      setMeasError(
        err instanceof Error ? err.message : 'Unable to save measurement. Please try again.'
      );
    } finally {
      setSavingMeas(false);
    }
  };

  const handleSaveCondition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    if (!conditionInput.trim()) {
      setConditionError('Please enter a condition, allergy, or care note before saving.');
      return;
    }
    setConditionError('');
    setSavingCondition(true);
    try {
      await onSaveHealthNote({
        student_id: selectedStudent.student_id,
        condition_or_note: conditionInput.trim(),
        status: conditionStatus,
      });
      setConditionInput('');
      setShowConditionForm(false);
    } catch (err) {
      setConditionError(
        err instanceof Error ? err.message : 'Unable to save health note. Please try again.'
      );
    } finally {
      setSavingCondition(false);
    }
  };

  // ============================================================================
  // SELECTED STUDENT DOSSIER (UNIFIED 4-SECTION VIEW + FILTER TABS)
  // ============================================================================
  if (selectedStudent) {
    const latestMeas = studentMeasurements[0] || null;
    const latestBmi = latestMeas ? formatBmiValue(latestMeas.height_cm, latestMeas.weight_kg) : null;
    const activeStudentConditions = studentConditions.filter((c) => c.status !== 'Resolved');
    const medicalReportsEnabled = Boolean(
      canAccessMedicalReports &&
        onCreateMedicalReport &&
        onUpdateMedicalReport &&
        onDeleteMedicalReport
    );
    const showVisitHistory = activeTab === 'all' || activeTab === 'visit-history';
    const showConditions = activeTab === 'all' || activeTab === 'medical-conditions';
    const showMeasurements = activeTab === 'all' || activeTab === 'height-weight';
    const showMedicalReports =
      medicalReportsEnabled && (activeTab === 'all' || activeTab === 'medical-reports');

    return (
      <div className="max-w-5xl mx-auto space-y-4 sm:space-y-6">
        {/* Top Action Bar (Mobile compact bar for Back & Edit) */}
        <div className="flex sm:hidden items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectStudentId(null)}
            className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/85 rounded-xl flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>All Students</span>
          </button>
          {isAdmin && onUpdateStudent && (
            <button
              type="button"
              onClick={() => openEditSelectedStudent(selectedStudent)}
              className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/85 rounded-xl flex items-center gap-1.5 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Edit Student</span>
            </button>
          )}
        </div>

        {/* Top Action Bar (Sticky on desktop/tablet so Back & Log Visit remain accessible while scrolling) */}
        <div className="hidden sm:flex sticky top-16 z-20 bg-[#FAFAFA]/95 backdrop-blur-md border-b border-zinc-200/75 py-2.5 -mx-4 px-4 sm:-mx-6 sm:px-6 flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectStudentId(null)}
            className="h-9 px-3 text-xs font-medium text-zinc-600 hover:text-zinc-950 bg-white border border-zinc-200/80 rounded-xl flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>All Students</span>
          </button>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {isAdmin && onUpdateStudent && (
              <button
                type="button"
                onClick={() => openEditSelectedStudent(selectedStudent)}
                className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit Student</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const allVisits = getStudentVisitHistory(visits, selectedStudent.student_id);
                onPrintStudentHistory(selectedStudent, allVisits);
              }}
              className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Print Complete History</span>
              <span className="lg:hidden">Print History</span>
            </button>
            {onIssuePassForStudent && (
              <button
                type="button"
                onClick={() => onIssuePassForStudent(selectedStudent.student_id)}
                className="h-9 px-3 text-xs font-semibold text-slate-700 bg-white hover:bg-[#F4F7F9] border border-slate-200/90 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                title="Issue infirmary visit pass (Principal / Vice Principal)"
              >
                <Send className="w-3.5 h-3.5 text-[#2E8B63]" />
                <span className="hidden lg:inline">Issue Infirmary Pass</span>
                <span className="lg:hidden">Issue Pass</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onStartVisitForStudent(selectedStudent.student_id)}
              className="h-9 px-3.5 text-xs font-semibold text-[#14593C] bg-[#E4F5EC] border border-[#B0DEC5] rounded-xl hover:bg-[#D2EEDF] hover:text-[#0F462F] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                Log Visit
                <span className="hidden lg:inline">
                  {' '}for {(formatStudentName(selectedStudent.full_name) || selectedStudent.full_name).split(' ')[0]}
                </span>
              </span>
            </button>
          </div>
        </div>

        {/* SECTION 1: STUDENT OVERVIEW BANNER */}
        <div className="bg-white border border-slate-200/80 rounded-[20px] p-4 sm:p-6 space-y-4 shadow-[0_1px_3px_rgba(15,23,42,0.03),0_12px_30px_-22px_rgba(15,23,42,0.09)]">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 sm:gap-6">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-[#F4F7F9] text-slate-800 font-mono tabular-nums text-sm sm:text-base font-semibold flex items-center justify-center shrink-0">
                {selectedStudent.roll_number}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                  <span className="font-medium text-slate-800">{selectedStudent.section}</span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">Roll #{selectedStudent.roll_number}</span>
                  {selectedStudent.gr_number && (
                    <>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        GR #{selectedStudent.gr_number}
                      </span>
                    </>
                  )}
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                    <UserCheck className="w-3 h-3 text-[#2E8B63]" />
                    {selectedStudent.active_status}
                  </span>
                </div>
                <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 font-display tracking-tight mt-0.5 leading-snug">
                  {formatStudentName(selectedStudent.full_name) || selectedStudent.full_name}
                </h1>
                {activeStudentConditions.length > 0 && (
                  <div className="mt-2 inline-flex flex-wrap items-center gap-1.5 px-3 py-1 bg-rose-50/60 border border-rose-200/75 rounded-xl text-xs text-rose-950">
                    <HeartPulse className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                    <span className="font-semibold text-rose-900">Medical Alert:</span>
                    <span>
                      {activeStudentConditions.map((c) => c.condition_or_note).join(' · ')}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Key Vital Summary Strip (flat recessed well) */}
            <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-2 sm:gap-6 text-xs bg-[#F4F7F9] rounded-2xl px-3.5 sm:px-4 py-3">
              <div className="min-w-0">
                <span className="block text-xs text-zinc-500 truncate">
                  {hasValidHeightWeight(latestMeas)
                    ? latestBmi
                      ? 'Height / Weight / BMI'
                      : 'Height / Weight'
                    : 'Latest Vitals'}
                </span>
                <span className="tabular-nums text-xs font-semibold text-zinc-900 mt-0.5 block">
                  {latestMeas ? (
                    hasValidHeightWeight(latestMeas) ? (
                      <>
                        <span className="sm:hidden">
                          {`${latestMeas.height_cm}cm/${latestMeas.weight_kg}kg${latestBmi ? ` (${latestBmi})` : ''}`}
                        </span>
                        <span className="hidden sm:inline">
                          {`${latestMeas.height_cm} cm · ${latestMeas.weight_kg} kg${latestBmi ? ` · BMI ${latestBmi}` : ''}`}
                        </span>
                      </>
                    ) : (
                      <span className="truncate block">
                        {formatMeasurementVitalsLine(latestMeas)}
                      </span>
                    )
                  ) : (
                    'Not recorded'
                  )}
                </span>
              </div>
              <div className="h-7 w-px bg-zinc-200 hidden sm:block" />
              <div className="min-w-0 border-l sm:border-l-0 border-zinc-200/80 pl-2 sm:pl-0">
                <span className="block text-xs text-zinc-500 truncate">Visits</span>
                <span className="tabular-nums text-xs font-semibold text-zinc-900 mt-0.5 block truncate">
                  {allStudentVisitsCount} {allStudentVisitsCount === 1 ? 'visit' : 'visits'}
                </span>
              </div>
              <div className="h-7 w-px bg-zinc-200 hidden sm:block" />
              <div className="min-w-0 border-l sm:border-l-0 border-zinc-200/80 pl-2 sm:pl-0">
                <span className="block text-xs text-zinc-500 truncate">Health Profile</span>
                <span
                  className={`text-xs font-medium mt-0.5 block truncate ${
                    activeStudentConditions.length > 0 ? 'text-rose-700 font-semibold' : 'text-slate-900'
                  }`}
                >
                  {activeStudentConditions.length > 0
                    ? `${activeStudentConditions.length} active note${activeStudentConditions.length === 1 ? '' : 's'}`
                    : studentConditions.length > 0
                      ? `${studentConditions.length} resolved`
                      : 'No allergies'}
                </span>
              </div>
            </div>
          </div>

          {/* Mobile-only Action Buttons */}
          <div className="sm:hidden pt-1 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => onStartVisitForStudent(selectedStudent.student_id)}
              className="w-full h-10 px-3 text-xs font-semibold text-[#14593C] bg-[#E4F5EC] border border-[#B0DEC5] active:bg-[#D2EEDF] rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                Log Visit for {(formatStudentName(selectedStudent.full_name) || selectedStudent.full_name).split(' ')[0]}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                const allVisits = getStudentVisitHistory(visits, selectedStudent.student_id);
                onPrintStudentHistory(selectedStudent, allVisits);
              }}
              className="w-full h-10 px-3 text-xs font-semibold text-slate-700 bg-white border border-slate-200/90 rounded-xl active:bg-[#F4F7F9] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-slate-500" />
              <span>Print Complete History &amp; Slip</span>
            </button>
            {onIssuePassForStudent && (
              <button
                type="button"
                onClick={() => onIssuePassForStudent(selectedStudent.student_id)}
                className="w-full h-10 px-3 text-xs font-semibold text-slate-700 bg-white active:bg-[#F4F7F9] border border-slate-200/90 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5 text-[#2E8B63]" />
                <span>Issue Infirmary Pass</span>
              </button>
            )}
          </div>

          {/* Section Filter Tabs (Clean underline tabs) */}
          <div className="-mx-4 sm:-mx-6 px-4 sm:px-6 pt-2 mt-2 border-t border-zinc-100 overflow-x-auto no-scrollbar">
            <div
              role="tablist"
              aria-label="Student profile sections"
              className="flex items-center gap-1"
            >
              {(
                [
                  { id: 'all', label: 'Complete Profile' },
                  { id: 'visit-history', label: `Visit History (${allStudentVisitsCount})` },
                  { id: 'medical-conditions', label: `Health Notes (${studentConditions.length})` },
                  { id: 'height-weight', label: `Growth & Vitals (${studentMeasurements.length})` },
                  ...(medicalReportsEnabled
                    ? [
                        {
                          id: 'medical-reports' as const,
                          label: `Medical Reports (${studentMedicalReportsCount})`,
                        },
                      ]
                    : []),
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    aria-selected={active}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`h-9 px-3 text-xs border-b-2 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'border-[#2E8B63] text-slate-900 font-semibold'
                        : 'border-transparent font-medium text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* UNIFIED 2-COLUMN WORKSPACE: VISIT HISTORY + HEALTH & GROWTH SIDEBAR */}
        <div
          key={activeTab}
          className="panel-enter grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start"
        >
          {/* LEFT / MAIN COLUMN: VISIT HISTORY */}
          {showVisitHistory && (
            <div
              className={`${
                activeTab === 'all' ? 'lg:col-span-7' : 'lg:col-span-12'
              } bg-white border border-slate-200/80 rounded-[20px] p-4 sm:p-6 space-y-4 sm:space-y-5 shadow-[0_1px_3px_rgba(15,23,42,0.03),0_12px_30px_-22px_rgba(15,23,42,0.09)]`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-zinc-100">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-zinc-700" />
                  <h2 className="text-base font-semibold text-zinc-950 font-display">
                    Visit History ({studentVisits.length})
                  </h2>
                </div>

                {/* Date Range Filter */}
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <DateTimePicker
                    id="history-start-date"
                    mode="date"
                    size="sm"
                    ariaLabel="Filter from date"
                    value={startDate}
                    onChange={setStartDate}
                    clearable
                    placeholder="From"
                    className="flex-1 sm:flex-initial min-w-[148px]"
                  />
                  <span className="text-zinc-500">to</span>
                  <DateTimePicker
                    id="history-end-date"
                    mode="date"
                    size="sm"
                    ariaLabel="Filter to date"
                    value={endDate}
                    onChange={setEndDate}
                    clearable
                    placeholder="To"
                    className="flex-1 sm:flex-initial min-w-[148px]"
                  />
                  {(startDate || endDate) && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setStartDate('');
                          setEndDate('');
                        }}
                        className="h-9 sm:h-8 px-2.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg cursor-pointer"
                      >
                        Clear
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onPrintStudentHistory(selectedStudent, studentVisits, {
                            startDate: startDate || undefined,
                            endDate: endDate || undefined,
                          })
                        }
                        className="h-9 sm:h-8 px-2.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-lg flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Printer className="w-3 h-3" />
                        Print Range
                      </button>
                    </>
                  )}
                </div>
              </div>
              {startDate && endDate && startDate > endDate && (
                <p role="alert" className="text-xs font-medium text-rose-800 bg-rose-50/60 border border-rose-200/75 rounded-xl px-3.5 py-2">
                  Start date is after the end date. Swap the dates to view matching visits.
                </p>
              )}

              {studentVisits.length === 0 ? (
                <div className="py-10 text-center space-y-2.5">
                  <p className="text-xs text-slate-500">
                    No infirmary visits recorded for {formatStudentName(selectedStudent.full_name) || selectedStudent.full_name} in this period.
                  </p>
                  <button
                    type="button"
                    onClick={() => onStartVisitForStudent(selectedStudent.student_id)}
                    className="px-3.5 py-2 text-xs font-semibold text-[#14593C] bg-[#E4F5EC] border border-[#B0DEC5] hover:bg-[#D2EEDF] rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Log First Visit
                  </button>
                </div>
              ) : (
                <div className="relative space-y-0.5">
                  {studentVisits.map((visit, idx) => (
                    <div
                      key={visit.visit_id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setInspectedVisit(visit)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setInspectedVisit(visit);
                        }
                      }}
                      className="group relative flex items-start gap-3.5 py-3 px-2 -mx-2 rounded-2xl hover:bg-[#F8FAFB] active:bg-[#EEF2F5]/60 transition-colors cursor-pointer select-none"
                    >
                      {/* Hairline vertical timeline rail anchored behind DateBadge */}
                      <div className="relative flex flex-col items-center shrink-0 self-stretch">
                        <DateBadge
                          date={visit.visit_datetime}
                          size="sm"
                          tone={idx === 0 ? 'green' : 'default'}
                        />
                        {idx < studentVisits.length - 1 && (
                          <span
                            aria-hidden="true"
                            className="w-px flex-1 bg-slate-200/80 mt-2 -mb-3 min-h-[12px]"
                          />
                        )}
                      </div>

                      <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 pt-0.5">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-500">
                            <span>{formatTimeFromDatetime(visit.visit_datetime)}</span>
                          </div>
                          <p className="text-sm font-semibold text-slate-900 group-hover:text-[#14593C] transition-colors leading-snug">
                            <FormattedClinicalText text={visit.reason} />
                          </p>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            <FormattedClinicalText text={visit.action_taken} />
                          </p>
                          <p className="text-xs text-slate-500">
                            Medicine:{' '}
                            <span className="text-slate-700 font-medium">
                              <FormattedClinicalText text={formatMedicineDisplay(visit)} />
                            </span>
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            data-testid="profile-repeat-visit-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              onStartVisitForStudent(selectedStudent.student_id, visit.reason);
                            }}
                            title="Log a repeat/follow-up visit pre-filled with this symptom"
                            className="px-2.5 py-1.5 text-xs font-medium text-[#14593C] hover:text-[#0F462F] border border-[#B0DEC5]/80 bg-[#ECF8F1] hover:bg-[#E4F5EC] rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            Repeat
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPrintSingleVisit(selectedStudent, visit);
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200/80 bg-white hover:bg-[#F4F7F9] rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3 h-3" />
                            Slip
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* RIGHT SIDEBAR COLUMN: MEDICAL CONDITIONS + HEIGHT & WEIGHT + MEDICAL REPORTS */}
          {(showConditions || showMeasurements || showMedicalReports) && (
            <div
              className={`${
                activeTab === 'all' ? 'lg:col-span-5' : 'lg:col-span-12'
              } space-y-6`}
            >
              {/* SECTION 3: MEDICAL CONDITIONS & ALLERGIES */}
              {showConditions && (
                <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-100">
                    <div className="flex items-center gap-2">
                      <HeartPulse className="w-4 h-4 text-zinc-700" />
                      <h2 className="text-base font-semibold text-zinc-950 font-display">
                        Medical Conditions
                      </h2>
                    </div>
                    {activeTab !== 'medical-conditions' && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowConditionForm((v) => !v);
                          setConditionError('');
                        }}
                        className="h-9 sm:h-8 px-2.5 sm:px-2 -mr-1.5 text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        {showConditionForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                        {showConditionForm ? 'Cancel' : 'Add Note'}
                      </button>
                    )}
                  </div>

                  {studentConditions.length === 0 ? (
                    <p className="text-xs text-zinc-500 italic py-2">
                      No condition / no allergy
                    </p>
                  ) : (
                    <div className="divide-y divide-zinc-100">
                      {studentConditions.map((item) => (
                        <div key={item.health_record_id} className="py-2.5 first:pt-0 last:pb-0 space-y-1 text-xs">
                          <p className="font-medium text-zinc-900">{item.condition_or_note}</p>
                          <p className="text-xs text-zinc-500 tabular-nums">
                            {item.status} · Reviewed {item.last_reviewed}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {(showConditionForm || activeTab === 'medical-conditions') && (
                    <form onSubmit={handleSaveCondition} className="p-3.5 bg-zinc-50 rounded-xl space-y-2.5 border border-zinc-200/70">
                      <label htmlFor="condition-note-input" className="block text-xs font-semibold text-zinc-700">
                        Add Condition, Allergy, or Care Note
                      </label>
                      {conditionError && (
                        <p role="alert" className="text-xs font-medium text-rose-600">{conditionError}</p>
                      )}
                      <SmartAutocompleteInput
                        id="condition-note-input"
                        domain="health_condition"
                        showOnFocus
                        showDropdownChevron
                        multiValueSeparator=", "
                        value={conditionInput}
                        onValueChange={(val) => {
                          setConditionInput(val);
                          if (conditionError) setConditionError('');
                        }}
                        placeholder="No condition / no allergy (or select / type note)"
                        className="w-full h-10 px-3 text-sm bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900"
                      />
                      <div className="flex items-center gap-2">
                        <CustomSelect
                          id="condition-status-select"
                          ariaLabel="Condition status"
                          size="sm"
                          value={conditionStatus}
                          onChange={(val) =>
                            setConditionStatus(val as 'Active' | 'Monitoring' | 'Resolved')
                          }
                          options={[
                            { value: 'Active', label: 'Active' },
                            { value: 'Monitoring', label: 'Monitoring' },
                            { value: 'Resolved', label: 'Resolved' },
                          ]}
                          className="flex-1"
                        />
                        <button
                          type="submit"
                          disabled={savingCondition}
                          className="px-3.5 h-9 text-xs font-semibold text-white bg-zinc-900 rounded-xl hover:bg-zinc-800 whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          {savingCondition ? 'Saving...' : 'Save Note'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* SECTION 4: HEIGHT & WEIGHT LOG */}
              {showMeasurements && (
                <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-100">
                    <div className="flex items-center gap-2">
                      <Ruler className="w-4 h-4 text-zinc-700" />
                      <h2 className="text-base font-semibold text-zinc-950 font-display">
                        Height &amp; Weight
                      </h2>
                    </div>
                    {activeTab !== 'height-weight' && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowMeasForm((v) => !v);
                          setMeasError('');
                        }}
                        className="h-9 sm:h-8 px-2.5 sm:px-2 -mr-1.5 text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        {showMeasForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                        {showMeasForm ? 'Cancel' : 'Add Entry'}
                      </button>
                    )}
                  </div>

                  {studentMeasurements.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-2">
                      No height or weight measurements recorded yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-zinc-100">
                      {studentMeasurements.map((m, idx) => {
                        const rowBmi = formatBmiValue(m.height_cm, m.weight_kg);
                        const hasHw = hasValidHeightWeight(m);
                        const hasVitals =
                          Boolean(m.temperature) ||
                          (typeof m.hb_g_dl === 'number' && m.hb_g_dl > 0) ||
                          Boolean(m.skin_problem);
                        return (
                          <div key={m.measurement_id} className="py-2.5 first:pt-0 last:pb-0 space-y-1 text-xs">
                            <div className="flex items-center justify-between gap-2 tabular-nums">
                              <span className="text-zinc-900 font-semibold">
                                {hasHw ? (
                                  <>
                                    {m.height_cm} cm · {m.weight_kg} kg
                                    {rowBmi && (
                                      <span className="text-zinc-500 font-medium"> · BMI {rowBmi}</span>
                                    )}
                                  </>
                                ) : (
                                  <span>Vitals Checkup</span>
                                )}
                              </span>
                              <span className="text-zinc-500">{m.measurement_date}</span>
                            </div>
                            {hasVitals && (
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-zinc-600 tabular-nums">
                                {m.temperature && <span>Temp: <strong className="font-medium text-zinc-800">{m.temperature}</strong></span>}
                                {typeof m.hb_g_dl === 'number' && m.hb_g_dl > 0 && (
                                  <span>HB: <strong className="font-medium text-zinc-800">{m.hb_g_dl} g/dl</strong></span>
                                )}
                                {m.skin_problem && (
                                  <span>Skin: <strong className="font-medium text-zinc-800">{m.skin_problem}</strong></span>
                                )}
                              </div>
                            )}
                            {(m.notes || idx === 0) && (
                              <p className="text-xs text-zinc-500">
                                {m.notes || 'Latest recorded checkup'}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {(showMeasForm || activeTab === 'height-weight') && (
                    <form onSubmit={handleSaveMeasurement} className="p-3.5 bg-zinc-50 rounded-xl space-y-3 border border-zinc-200/70">
                      <p className="text-xs font-semibold text-zinc-700">
                        Add Dated Measurement
                      </p>
                      {measError && <p className="text-xs text-rose-600">{measError}</p>}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label htmlFor="meas-date" className="block text-xs text-zinc-500 mb-1">
                            Date *
                          </label>
                          <DateTimePicker
                            id="meas-date"
                            mode="date"
                            size="sm"
                            variant="subtle"
                            ariaLabel="Measurement Date"
                            value={measDate}
                            onChange={setMeasDate}
                            required
                          />
                        </div>
                        <div>
                          <label htmlFor="meas-height" className="block text-xs text-zinc-500 mb-1">
                            Height (cm) *
                          </label>
                          <input
                            id="meas-height"
                            type="number"
                            step="0.1"
                            value={heightCm}
                            onChange={(e) => setHeightCm(e.target.value)}
                            placeholder="144.5"
                            className="w-full h-9 px-2.5 text-xs tabular-nums bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900"
                          />
                        </div>
                        <div>
                          <label htmlFor="meas-weight" className="block text-xs text-zinc-500 mb-1">
                            Weight (kg) *
                          </label>
                          <input
                            id="meas-weight"
                            type="number"
                            step="0.1"
                            value={weightKg}
                            onChange={(e) => setWeightKg(e.target.value)}
                            placeholder="36.0"
                            className="w-full h-9 px-2.5 text-xs tabular-nums bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={savingMeas}
                        className="w-full h-10 sm:h-9 px-4 text-xs font-semibold text-white bg-zinc-900 rounded-xl hover:bg-zinc-800 whitespace-nowrap cursor-pointer disabled:opacity-60"
                      >
                        {savingMeas ? 'Saving...' : 'Save Entry'}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* SECTION 5: STUDENT MEDICAL REPORTS (NURSE & ADMIN ONLY) */}
              {showMedicalReports &&
                onCreateMedicalReport &&
                onUpdateMedicalReport &&
                onDeleteMedicalReport && (
                  <StudentMedicalReportsSection
                    student={selectedStudent}
                    reports={medicalReports}
                    expanded={activeTab === 'medical-reports'}
                    authToken={authToken}
                    onCreateMedicalReport={onCreateMedicalReport}
                    onUpdateMedicalReport={onUpdateMedicalReport}
                    onDeleteMedicalReport={onDeleteMedicalReport}
                  />
                )}
            </div>
          )}
        </div>

        {/* Individual Visit Modal */}
        <ModalDialog
          open={Boolean(inspectedVisit)}
          onClose={() => setInspectedVisit(null)}
          title="Visit Details"
          titleId="inspect-visit-title"
          subtitle={
            inspectedVisit
              ? `${extractDatePart(inspectedVisit.visit_datetime)} · ${formatTimeFromDatetime(inspectedVisit.visit_datetime)}`
              : undefined
          }
          icon={<Clock className="w-4 h-4 text-zinc-700" />}
          maxWidthClass="max-w-md"
          footer={
            inspectedVisit ? (
              <>
                <button
                  type="button"
                  onClick={() => setInspectedVisit(null)}
                  className="h-9 px-3.5 text-xs font-medium text-zinc-600 bg-white border border-zinc-200/90 hover:bg-zinc-100 rounded-xl transition-colors cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const v = inspectedVisit;
                    setInspectedVisit(null);
                    onPrintSingleVisit(selectedStudent, v);
                  }}
                  className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 rounded-xl hover:bg-zinc-800 flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Slip
                </button>
              </>
            ) : undefined
          }
        >
          {inspectedVisit && (
            <dl className="divide-y divide-zinc-100 text-xs">
              <div className="pb-3">
                <dt className="text-xs font-medium text-zinc-500">Reason for Visit</dt>
                <dd className="font-semibold text-sm text-zinc-900 mt-1">
                  <FormattedClinicalText text={inspectedVisit.reason} />
                </dd>
              </div>
              <div className="py-3">
                <dt className="text-xs font-medium text-zinc-500">Observations</dt>
                <dd className="text-zinc-800 mt-1 leading-relaxed">
                  {inspectedVisit.observations ? (
                    <FormattedClinicalText text={inspectedVisit.observations} />
                  ) : (
                    'None recorded'
                  )}
                </dd>
              </div>
              <div className="py-3">
                <dt className="text-xs font-medium text-zinc-500">Action Taken</dt>
                <dd className="text-zinc-800 mt-1 leading-relaxed">
                  <FormattedClinicalText text={inspectedVisit.action_taken} />
                </dd>
              </div>
              <div className="py-3">
                <dt className="text-xs font-medium text-zinc-500">Medicine</dt>
                <dd className="font-medium text-zinc-900 mt-1">
                  <FormattedClinicalText text={formatMedicineDisplay(inspectedVisit)} />
                </dd>
              </div>
              {inspectedVisit.notes && (
                <div className="pt-3">
                  <dt className="text-xs font-medium text-zinc-500">Notes</dt>
                  <dd className="text-zinc-800 mt-1 leading-relaxed">
                    <FormattedClinicalText text={inspectedVisit.notes} />
                  </dd>
                </div>
              )}
            </dl>
          )}
        </ModalDialog>

        {/* Admin Edit Student Modal */}
        <ModalDialog
          open={Boolean(isAdmin && onUpdateStudent && showEditStudentModal)}
          onClose={() => setShowEditStudentModal(false)}
          title="Edit Student Information"
          titleId="profile-edit-student-title"
          subtitle={
            selectedStudent.gr_number
              ? `GR Number · ${selectedStudent.gr_number}`
              : 'GR Number · Not uploaded'
          }
          icon={<Pencil className="w-4 h-4 text-zinc-700" />}
          maxWidthClass="max-w-md"
          footer={
            <>
              <button
                type="button"
                onClick={() => setShowEditStudentModal(false)}
                className="h-9 px-3.5 text-xs font-medium text-zinc-600 bg-white border border-zinc-200/90 hover:bg-zinc-100 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="profile-edit-student-form"
                disabled={editStuSaving}
                className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl disabled:opacity-60 transition-colors cursor-pointer"
              >
                {editStuSaving ? 'Saving...' : 'Save Changes'}
              </button>
            </>
          }
        >
          <form
            id="profile-edit-student-form"
            noValidate
            onSubmit={handleSaveEditSelectedStudent}
            className="space-y-3.5"
          >
            {editStuError && (
              <p role="alert" className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                {editStuError}
              </p>
            )}
            <div>
              <label htmlFor="profile-edit-name" className="block text-xs font-semibold text-zinc-700 mb-1.5">
                Full Name *
              </label>
              <input
                id="profile-edit-name"
                type="text"
                value={editStuName}
                onChange={(e) => setEditStuName(e.target.value)}
                className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 transition-colors"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="profile-edit-section" className="block text-xs font-semibold text-zinc-700 mb-1.5">
                  Class (Section Name) *
                </label>
                <CustomSelect
                  id="profile-edit-section"
                  ariaLabel="Class section name"
                  variant="subtle"
                  value={editStuSection}
                  onChange={setEditStuSection}
                  options={[
                    ...(!availableSections.includes(editStuSection) && editStuSection
                      ? [{ value: editStuSection, label: editStuSection }]
                      : []),
                    ...availableSections.map((sec) => ({ value: sec, label: sec })),
                  ]}
                  className="w-full"
                />
              </div>
              <div>
                <label htmlFor="profile-edit-roll" className="block text-xs font-semibold text-zinc-700 mb-1.5">
                  Roll Number *
                </label>
                <input
                  id="profile-edit-roll"
                  type="text"
                  value={editStuRoll}
                  onChange={(e) => setEditStuRoll(e.target.value)}
                  className="w-full h-10 px-3 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 transition-colors"
                />
              </div>
            </div>
            <div>
              <label htmlFor="profile-edit-gr" className="block text-xs font-semibold text-zinc-700 mb-1.5">
                GR Number
              </label>
              <input
                id="profile-edit-gr"
                type="text"
                value={editStuGrNumber}
                onChange={(e) => setEditStuGrNumber(e.target.value)}
                placeholder="Optional — enter or upload later"
                className="w-full h-10 px-3 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 transition-colors"
              />
            </div>
            <div>
              <label htmlFor="profile-edit-status" className="block text-xs font-semibold text-zinc-700 mb-1.5">
                Enrollment Status
              </label>
              <CustomSelect
                id="profile-edit-status"
                ariaLabel="Enrollment status"
                variant="subtle"
                value={editStuStatus}
                onChange={(val) => setEditStuStatus(val as 'Active' | 'Inactive')}
                options={[
                  { value: 'Active', label: 'Active' },
                  { value: 'Inactive', label: 'Inactive' },
                ]}
                className="w-full"
              />
            </div>
          </form>
        </ModalDialog>
      </div>
    );
  }

  // ============================================================================
  // DIRECTORY VIEW (ALL CLASS SECTIONS)
  // ============================================================================
  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-xl sm:text-2xl font-semibold text-zinc-950 font-display tracking-tight">
            Students
          </h1>
          <span className="text-xs text-zinc-500 tabular-nums">
            {students.length} enrolled · {availableSections.length} classes
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenBulkSheet && (
            <button
              type="button"
              onClick={() =>
                onOpenBulkSheet(
                  selectedSectionFilter === 'All' ? undefined : selectedSectionFilter
                )
              }
              className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <HeartPulse className="w-3.5 h-3.5 text-zinc-500" />
              <span>Vitals</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setShowBulkImportModal((v) => !v);
              setShowAddStudentForm(false);
            }}
            className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import List</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAddStudentForm((v) => !v);
              setShowBulkImportModal(false);
            }}
            className="h-9 px-3.5 text-xs font-semibold text-white bg-zinc-900 rounded-xl hover:bg-zinc-800 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Student</span>
          </button>
        </div>
      </div>

      {importFeedback && (
        <div className="px-4 py-3 bg-white border border-zinc-200/90 rounded-xl flex items-center justify-between text-xs text-zinc-800">
          <span className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600" />
            {importFeedback}
          </span>
          <button
            type="button"
            onClick={() => setImportFeedback(null)}
            className="text-zinc-500 hover:text-zinc-900 font-medium cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {showBulkImportModal && (
        <form
          onSubmit={handleBulkImportSubmit}
          className="bg-white border border-zinc-200/80 rounded-2xl p-4 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-zinc-950 font-display">
              Paste Class Teacher Student List
            </h2>
            <button
              type="button"
              onClick={() => setShowBulkImportModal(false)}
              className="h-9 sm:h-8 px-2.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="bulk-section-input" className="block text-xs text-zinc-600 mb-1">
                Class / Section Name
              </label>
              <CustomSelect
                id="bulk-section-input"
                ariaLabel="Class or section name"
                value={bulkSection}
                onChange={(val) => setBulkSection(val)}
                options={Array.from(new Set([...(bulkSection ? [bulkSection] : []), ...availableSections])).map((sec) => ({
                  value: sec,
                  label: sec,
                }))}
                className="w-full h-9 text-xs bg-zinc-50 border-zinc-200 rounded-lg"
              />
            </div>
            <div className="flex items-end pb-1.5">
              <label className="flex items-center gap-2 text-xs text-zinc-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={replaceExistingRoster}
                  onChange={(e) => setReplaceExistingRoster(e.target.checked)}
                />
                Replace current roster with pasted list
              </label>
            </div>
          </div>
          <div>
            <label htmlFor="bulk-raw-textarea" className="block text-xs text-zinc-600 mb-1">
              Paste lines (Roll No + Full Name)
            </label>
            <textarea
              id="bulk-raw-textarea"
              rows={5}
              value={bulkRawText}
              onChange={(e) => setBulkRawText(e.target.value)}
              placeholder={`01 Aarav Sharma\n02 Diya Patel\n03 Rohan Deshmukh`}
              className="w-full p-3 text-xs tabular-nums bg-zinc-50 border border-zinc-200 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">
              Detected {parsedBulkPreview.length} students
            </span>
            <button
              type="submit"
              disabled={parsedBulkPreview.length === 0}
              className="h-10 sm:h-9 px-4 text-xs font-semibold text-white bg-zinc-900 rounded-xl hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
            >
              Import {parsedBulkPreview.length} Students
            </button>
          </div>
        </form>
      )}

      {showAddStudentForm && (
        <form
          onSubmit={handleCreateStudentSubmit}
          className="bg-white border border-zinc-200/80 rounded-2xl p-4 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-zinc-950 font-display">
              Add Student Record
            </h2>
            <button
              type="button"
              onClick={() => {
                setShowAddStudentForm(false);
                setNewStudentError('');
              }}
              className="h-9 sm:h-8 px-2.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
          </div>
          {newStudentError && (
            <p role="alert" className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {newStudentError}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <input
              id="dir-student-name"
              type="text"
              aria-label="Student full name"
              value={newStudentName}
              onChange={(e) => setNewStudentName(e.target.value)}
              placeholder="Student Full Name *"
              className="sm:col-span-2 h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
            <CustomSelect
              id="dir-student-section"
              ariaLabel="Section"
              value={newStudentSection}
              onChange={(val) => setNewStudentSection(val)}
              placeholder="Class (e.g. Sparkle)"
              options={Array.from(new Set([...(newStudentSection ? [newStudentSection] : []), ...availableSections])).map((sec) => ({
                value: sec,
                label: sec,
              }))}
              className="w-full h-10 text-sm bg-zinc-50/70 border-zinc-200/90 rounded-xl"
            />
            <input
              id="dir-student-gr"
              type="text"
              aria-label="GR Number"
              value={newStudentGrNumber}
              onChange={(e) => setNewStudentGrNumber(e.target.value)}
              placeholder="GR No. (optional)"
              className="h-10 px-3 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
            <div className="flex gap-2">
              <input
                id="dir-student-roll"
                type="text"
                aria-label="Roll number"
                value={newStudentRoll}
                onChange={(e) => setNewStudentRoll(e.target.value)}
                placeholder="Roll #"
                className="w-20 h-10 px-2.5 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
              />
              <button
                type="submit"
                className="flex-1 h-10 px-3 text-xs font-semibold text-white bg-zinc-900 rounded-xl hover:bg-zinc-800 whitespace-nowrap"
              >
                Save
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Unified Single-Surface Directory Card: Class Underline Tabs + Search Strip + Roster */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
        {/* Strip 1: Class Filter Underline Tabs */}
        <div className="px-3 sm:px-4 border-b border-zinc-200/80 flex items-center gap-1 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setSelectedSectionFilter('All')}
            className={`h-10 px-3 text-xs border-b-2 whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
              selectedSectionFilter === 'All'
                ? 'border-zinc-950 text-zinc-950 font-semibold'
                : 'border-transparent text-zinc-500 hover:text-zinc-900 font-medium'
            }`}
          >
            <span>All Classes</span>
            <span className="tabular-nums text-xs text-zinc-500">{students.length}</span>
          </button>
          {availableSections.map((cls) => {
            const count = countBySection.get(cls.trim().toLowerCase()) || 0;
            const isSelected = selectedSectionFilter.trim().toLowerCase() === cls.trim().toLowerCase();
            return (
              <button
                key={cls}
                type="button"
                onClick={() => setSelectedSectionFilter(cls)}
                className={`h-10 px-3 text-xs border-b-2 whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                  isSelected
                    ? 'border-zinc-950 text-zinc-950 font-semibold'
                    : 'border-transparent text-zinc-500 hover:text-zinc-900 font-medium'
                }`}
              >
                <span>{cls}</span>
                <span className={`tabular-nums text-xs ${isSelected ? 'text-zinc-900 font-semibold' : 'text-zinc-500'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Strip 2: Compact Search Bar */}
        <div className="px-3.5 sm:px-4 py-2.5 bg-zinc-50/50 border-b border-zinc-200/80 flex items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search students by name, section, or roll number"
              value={directorySearch}
              onChange={(e) => setDirectorySearch(e.target.value)}
              onKeyDown={(e) => {
                const maxIdx = Math.min(filteredDirectory.length, visibleDirectoryCount) - 1;
                if (e.key === 'ArrowDown' && maxIdx >= 0) {
                  e.preventDefault();
                  setHighlightedDirIdx((prev) => (prev < maxIdx ? prev + 1 : 0));
                } else if (e.key === 'ArrowUp' && maxIdx >= 0) {
                  e.preventDefault();
                  setHighlightedDirIdx((prev) => (prev > 0 ? prev - 1 : maxIdx));
                } else if (e.key === 'Escape' && directorySearch) {
                  e.preventDefault();
                  setDirectorySearch('');
                  setHighlightedDirIdx(-1);
                } else if (e.key === 'Enter' && filteredDirectory.length > 0) {
                  e.preventDefault();
                  const target =
                    highlightedDirIdx >= 0 && highlightedDirIdx <= maxIdx
                      ? filteredDirectory[highlightedDirIdx]
                      : filteredDirectory[0];
                  onSelectStudentId(target.student_id);
                }
              }}
              placeholder="Search name, roll number, or class..."
              className={`w-full h-10 sm:h-8 pl-8 ${directorySearch ? 'pr-9 sm:pr-7' : 'pr-3'} text-xs bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900 transition-colors`}
            />
            {directorySearch && (
              <button
                type="button"
                onClick={() => {
                  setDirectorySearch('');
                  setHighlightedDirIdx(-1);
                }}
                aria-label="Clear student search"
                className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 sm:w-6 sm:h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <span className="text-xs text-zinc-500 tabular-nums shrink-0">
            {filteredDirectory.length} {filteredDirectory.length === 1 ? 'student' : 'students'}
          </span>
        </div>

        <div className="divide-y divide-zinc-100">
          {filteredDirectory.length === 0 ? (
            <div className="py-12 px-6 text-center text-xs text-zinc-500">
              No students match your current search or section filter.{' '}
              <button
                type="button"
                onClick={() => {
                  setDirectorySearch('');
                  setSelectedSectionFilter('All');
                }}
                className="text-zinc-900 font-semibold underline underline-offset-2 ml-1"
              >
                Reset filter
              </button>
            </div>
          ) : (
            filteredDirectory.slice(0, visibleDirectoryCount).map((stu, idx) => {
              const visitCount = visitCountByStudent.get(stu.student_id) || 0;
              const latestMeas = latestMeasByStudent.get(stu.student_id);
              const condition = conditionByStudent.get(stu.student_id);
              const displayName = formatStudentName(stu.full_name) || stu.full_name;
              const isHighlighted = idx === highlightedDirIdx;

              return (
                <div
                  key={stu.student_id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Open health profile for ${displayName}, Roll ${stu.roll_number}`}
                  onClick={() => onSelectStudentId(stu.student_id)}
                  onMouseEnter={() => setHighlightedDirIdx(idx)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectStudentId(stu.student_id);
                    }
                  }}
                  className={`list-row-opt group px-3.5 sm:px-5 py-3 flex items-center justify-between gap-3 transition-colors duration-75 cursor-pointer select-none focus:outline-none focus-visible:bg-zinc-50 ${
                    isHighlighted ? 'bg-zinc-100/80' : 'hover:bg-zinc-50 active:bg-zinc-100/70'
                  }`}
                >
                  <div className="flex items-center gap-3 sm:gap-3.5 min-w-0 flex-1 overflow-hidden">
                    <span className="w-8 h-8 rounded-lg bg-zinc-100 text-zinc-600 group-hover:bg-zinc-200/80 group-hover:text-zinc-900 tabular-nums text-xs font-medium flex items-center justify-center shrink-0 transition-colors duration-75">
                      {stu.roll_number}
                    </span>
                    <div className="min-w-0 flex-1">
                      <span className="text-sm font-medium text-zinc-950 truncate block text-left">
                        {displayName}
                      </span>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 mt-0.5">
                        <span className="text-zinc-500">{stu.section}</span>
                        {visitCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums text-zinc-500">
                              {visitCount} {visitCount === 1 ? 'visit' : 'visits'}
                            </span>
                          </>
                        )}
                        {latestMeas && (hasValidHeightWeight(latestMeas) || latestMeas.temperature || (typeof latestMeas.hb_g_dl === 'number' && latestMeas.hb_g_dl > 0)) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums text-zinc-500">
                              {hasValidHeightWeight(latestMeas)
                                ? `${latestMeas.height_cm} cm / ${latestMeas.weight_kg} kg`
                                : [
                                    latestMeas.temperature ? `Temp ${latestMeas.temperature}` : '',
                                    typeof latestMeas.hb_g_dl === 'number' && latestMeas.hb_g_dl > 0
                                      ? `HB ${latestMeas.hb_g_dl} g/dl`
                                      : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </span>
                          </>
                        )}
                        {condition && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 font-medium truncate max-w-[220px] sm:max-w-[320px]">
                              {condition.condition_or_note}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onStartVisitForStudent(stu.student_id);
                      }}
                      aria-label={`Record visit for ${displayName}`}
                      className="h-9 sm:h-8 px-3 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-[#E4F5EC] hover:text-[#14593C] rounded-lg transition-colors duration-75 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Visit
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {filteredDirectory.length > visibleDirectoryCount && (
          <div className="px-4 sm:px-5 py-3 border-t border-zinc-100 bg-zinc-50/70 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-zinc-500 tabular-nums">
              Showing {visibleDirectoryCount} of {filteredDirectory.length} students
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setVisibleDirectoryCount((c) => c + 60)}
                className="h-9 sm:h-8 px-3 text-xs font-medium text-zinc-800 bg-white border border-zinc-200 hover:bg-zinc-100 rounded-lg transition-colors duration-75 cursor-pointer"
              >
                Load more
              </button>
              <button
                type="button"
                onClick={() => setVisibleDirectoryCount(filteredDirectory.length)}
                className="h-9 sm:h-8 px-2.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg transition-colors duration-75 cursor-pointer"
              >
                Show all
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { matchesFuzzySearch } from '../utils/fuzzySearch';
import {
  ClipboardCheck,
  Search,
  Plus,
  Pencil,
  Trash2,
  AlertCircle,
  CheckCircle2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  calculateBmi,
  getCurrentAcademicYear,
  getStudentMeasurements,
  formatStudentName,
  type StudentRecord,
  type MeasurementRecord,
  type AnnualCheckupRecord,
  type AnnualCheckupFitness,
} from '../utils/nurseLogic';
import { getTodayLocalDateString } from '../utils/seedData';
import { CustomSelect } from './CustomSelect';
import { DateTimePicker } from './DateTimePicker';
import { ModalDialog } from './ModalDialog';
import type { ProgramsActionResult } from './ProgramsWorkspaceView';
import { SmartAutocompleteInput, SmartAutocompleteTextarea } from './SmartAutocomplete';

interface AnnualCheckupTabProps {
  students: StudentRecord[];
  classes: string[];
  measurements?: MeasurementRecord[];
  annualCheckups: AnnualCheckupRecord[];
  onUpsertAnnualCheckup: (record: Partial<AnnualCheckupRecord>) => Promise<ProgramsActionResult>;
  onDeleteAnnualCheckup: (checkupId: string) => Promise<ProgramsActionResult>;
  onSelectStudent?: (student: StudentRecord) => void;
}

const BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const FITNESS_OPTIONS: AnnualCheckupFitness[] = ['Fit', 'Needs Follow-up', 'Referred'];
const DENTAL_PRESETS = ['Healthy', 'Routine Cleaning Advised', 'Caries Noted', 'Orthodontic Review', 'Dental Referral'];

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return '—';
  const clean = dateStr.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return clean;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export const AnnualCheckupTab: React.FC<AnnualCheckupTabProps> = ({
  students,
  classes,
  measurements = [],
  annualCheckups,
  onUpsertAnnualCheckup,
  onDeleteAnnualCheckup,
  onSelectStudent,
}) => {
  const defaultYear = useMemo(() => getCurrentAcademicYear(getTodayLocalDateString()), []);
  const academicYearOptions = useMemo(() => {
    const baseYears = new Set<string>(['2025-26', '2026-27', '2027-28', defaultYear]);
    annualCheckups.forEach((c) => {
      if (c.academic_year) baseYears.add(c.academic_year);
    });
    return Array.from(baseYears).sort((a, b) => b.localeCompare(a));
  }, [annualCheckups, defaultYear]);

  const [selectedYear, setSelectedYear] = useState<string>(defaultYear);
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | 'screened' | 'pending' | 'referral'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCheckup, setEditingCheckup] = useState<AnnualCheckupRecord | null>(null);
  const [targetStudent, setTargetStudent] = useState<StudentRecord | null>(null);
  const [pickerStudentId, setPickerStudentId] = useState('');
  const [pickerQuery, setPickerQuery] = useState('');

  // Form fields
  const [checkupDate, setCheckupDate] = useState(getTodayLocalDateString());
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [visionLeft, setVisionLeft] = useState('6/6');
  const [visionRight, setVisionRight] = useState('6/6');
  const [dentalStatus, setDentalStatus] = useState('Healthy');
  const [entNotes, setEntNotes] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [hemoglobin, setHemoglobin] = useState('');
  const [generalFitness, setGeneralFitness] = useState<AnnualCheckupFitness>('Fit');
  const [parentReferral, setParentReferral] = useState(false);
  const [doctorRemarks, setDoctorRemarks] = useState('');
  const [prefilledFromVitalsDate, setPrefilledFromVitalsDate] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<AnnualCheckupRecord | null>(null);

  const activeStudents = useMemo(
    () =>
      students
        .filter((s) => s.active_status !== 'Inactive')
        .sort((a, b) => {
          const sec = a.section.localeCompare(b.section);
          if (sec !== 0) return sec;
          return a.roll_number.localeCompare(b.roll_number, undefined, { numeric: true });
        }),
    [students]
  );

  const checkupsForYear = useMemo(
    () => annualCheckups.filter((c) => c.academic_year === selectedYear),
    [annualCheckups, selectedYear]
  );

  const checkupByStudentId = useMemo(() => {
    const map = new Map<string, AnnualCheckupRecord>();
    for (const c of checkupsForYear) {
      map.set(c.student_id, c);
    }
    return map;
  }, [checkupsForYear]);

  const classScopedStudents = useMemo(
    () =>
      selectedClass === 'ALL'
        ? activeStudents
        : activeStudents.filter((s) => s.section === selectedClass),
    [activeStudents, selectedClass]
  );

  const metrics = useMemo(() => {
    const total = classScopedStudents.length;
    let screened = 0;
    let referrals = 0;
    for (const stu of classScopedStudents) {
      const rec = checkupByStudentId.get(stu.student_id);
      if (rec) {
        screened++;
        if (rec.parent_referral || rec.general_fitness === 'Referred') {
          referrals++;
        }
      }
    }
    const pending = Math.max(0, total - screened);
    const pct = total > 0 ? Math.round((screened / total) * 100) : 0;
    return { total, screened, pending, referrals, pct };
  }, [classScopedStudents, checkupByStudentId]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classScopedStudents
      .map((student) => ({
        student,
        checkup: checkupByStudentId.get(student.student_id) || null,
      }))
      .filter(({ student, checkup }) => {
        if (statusFilter === 'screened' && !checkup) return false;
        if (statusFilter === 'pending' && checkup) return false;
        if (
          statusFilter === 'referral' &&
          !(checkup && (checkup.parent_referral || checkup.general_fitness !== 'Fit'))
        ) {
          return false;
        }
        if (!q) return true;
        return matchesFuzzySearch(q, [
          student.full_name,
          student.section,
          student.roll_number,
          checkup?.doctor_remarks,
          checkup?.dental_status,
          checkup?.blood_group,
        ]);
      });
  }, [classScopedStudents, checkupByStudentId, statusFilter, searchQuery]);

  const liveBmi = useMemo(() => calculateBmi(heightCm, weightKg), [heightCm, weightKg]);

  const openModalForStudent = (student: StudentRecord | null, existing?: AnnualCheckupRecord | null) => {
    setFeedback(null);
    setTargetStudent(student);
    setPickerStudentId(student?.student_id || '');
    setPickerQuery('');
    setEditingCheckup(existing || null);
    setCheckupDate(existing?.checkup_date || getTodayLocalDateString());

    const latestMeas =
      !existing && student ? getStudentMeasurements(measurements, student.student_id)[0] || null : null;

    if (existing) {
      setHeightCm(existing.height_cm !== undefined ? String(existing.height_cm) : '');
      setWeightKg(existing.weight_kg !== undefined ? String(existing.weight_kg) : '');
      setHemoglobin(existing.hemoglobin || '');
      setPrefilledFromVitalsDate(null);
    } else if (latestMeas) {
      const hasH = typeof latestMeas.height_cm === 'number' && latestMeas.height_cm > 0;
      const hasW = typeof latestMeas.weight_kg === 'number' && latestMeas.weight_kg > 0;
      const hasHb = typeof latestMeas.hb_g_dl === 'number' && latestMeas.hb_g_dl > 0;
      setHeightCm(hasH ? String(latestMeas.height_cm) : '');
      setWeightKg(hasW ? String(latestMeas.weight_kg) : '');
      setHemoglobin(hasHb ? String(latestMeas.hb_g_dl) : '');
      setPrefilledFromVitalsDate(
        hasH || hasW || hasHb ? latestMeas.measurement_date || 'Vitals Sheet' : null
      );
    } else {
      setHeightCm('');
      setWeightKg('');
      setHemoglobin('');
      setPrefilledFromVitalsDate(null);
    }

    setVisionLeft(existing?.vision_left || '6/6');
    setVisionRight(existing?.vision_right || '6/6');
    setDentalStatus(existing?.dental_status || 'Healthy');
    setEntNotes(existing?.ent_notes || '');
    setBloodGroup(existing?.blood_group || '');
    setGeneralFitness(existing?.general_fitness || 'Fit');
    setParentReferral(Boolean(existing?.parent_referral));
    setDoctorRemarks(existing?.doctor_remarks || '');
    setModalOpen(true);
  };

  const submitCheckupForm = async (saveAndNextPending: boolean) => {
    const stuId = targetStudent?.student_id || pickerStudentId;
    if (!stuId) {
      setFeedback({ type: 'error', text: 'Please select a student first.' });
      return;
    }
    if (heightCm.trim()) {
      const h = Number(heightCm);
      if (!Number.isFinite(h) || h < 30 || h > 250) {
        setFeedback({ type: 'error', text: 'Height must be between 30 and 250 cm.' });
        return;
      }
    }
    if (weightKg.trim()) {
      const w = Number(weightKg);
      if (!Number.isFinite(w) || w < 5 || w > 200) {
        setFeedback({ type: 'error', text: 'Weight must be between 5 and 200 kg.' });
        return;
      }
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onUpsertAnnualCheckup({
        checkup_id: editingCheckup?.checkup_id,
        academic_year: selectedYear,
        student_id: stuId,
        checkup_date: checkupDate,
        height_cm: heightCm.trim() ? Number(heightCm) : undefined,
        weight_kg: weightKg.trim() ? Number(weightKg) : undefined,
        vision_left: visionLeft.trim(),
        vision_right: visionRight.trim(),
        dental_status: dentalStatus.trim(),
        ent_notes: entNotes.trim(),
        blood_group: bloodGroup.trim(),
        hemoglobin: hemoglobin.trim(),
        general_fitness: generalFitness,
        parent_referral: parentReferral,
        doctor_remarks: doctorRemarks.trim(),
      });
      setFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
      if (res.ok) {
        if (saveAndNextPending) {
          const currentIdx = classScopedStudents.findIndex((s) => s.student_id === stuId);
          const orderedCandidates =
            currentIdx >= 0
              ? [
                  ...classScopedStudents.slice(currentIdx + 1),
                  ...classScopedStudents.slice(0, currentIdx),
                ]
              : classScopedStudents;
          const nextPending = orderedCandidates.find(
            (s) => s.student_id !== stuId && !checkupByStudentId.has(s.student_id)
          );
          if (nextPending) {
            openModalForStudent(nextPending, null);
            setFeedback({
              type: 'success',
              text: `Saved checkup. Loaded next pending student: ${formatStudentName(nextPending.full_name) || nextPending.full_name}.`,
            });
            return;
          }
        }
        setModalOpen(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitCheckupForm(false);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const res = await onDeleteAnnualCheckup(deleteTarget.checkup_id);
      setFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
      if (res.ok) setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const pickerFilteredStudents = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return activeStudents
      .filter((s) => {
        if (!q) return true;
        return matchesFuzzySearch(q, [s.full_name, s.section, s.roll_number]);
      })
      .slice(0, 25);
  }, [activeStudents, pickerQuery]);

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
              : 'bg-rose-50/90 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
            )}
            <span className="leading-snug">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="h-8 px-2 text-xs font-medium text-current opacity-80 hover:opacity-100 rounded-lg cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Unified 3-Column Metric Strip + Completion Progress */}
      <div className="bg-white rounded-2xl border border-zinc-200/80 overflow-hidden">
        <div className="grid grid-cols-3 divide-x divide-zinc-100">
          <div className="px-4 py-3.5 sm:px-5 sm:py-4">
            <div className="text-xs font-medium text-zinc-500 whitespace-nowrap truncate">
              Screened ({selectedYear})
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl sm:text-2xl font-semibold tracking-tight text-zinc-950 font-display tabular-nums leading-none">
                {metrics.screened}
              </span>
              <span className="text-xs text-zinc-500 tabular-nums">
                / {metrics.total}
              </span>
            </div>
          </div>
          <div className="px-4 py-3.5 sm:px-5 sm:py-4">
            <div className="text-xs font-medium text-zinc-500 whitespace-nowrap truncate">
              Pending
            </div>
            <div className="mt-1 text-xl sm:text-2xl font-semibold tracking-tight text-zinc-950 font-display tabular-nums leading-none">
              {metrics.pending}
            </div>
          </div>
          <div className="px-4 py-3.5 sm:px-5 sm:py-4">
            <div className="text-xs font-medium text-zinc-500 whitespace-nowrap truncate">
              Parent Referrals
            </div>
            <div className="mt-1 text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 font-display tabular-nums leading-none">
              {metrics.referrals}
            </div>
          </div>
        </div>
        <div className="px-4 sm:px-5 py-2.5 bg-zinc-50/70 border-t border-zinc-100 flex items-center gap-3">
          <div className="flex-1 h-1.5 rounded-full bg-zinc-200/80 overflow-hidden">
            <div
              className="h-full bg-zinc-900 rounded-full transition-all duration-300"
              style={{ width: `${metrics.pct}%` }}
            />
          </div>
          <span className="text-xs tabular-nums font-medium text-zinc-600 whitespace-nowrap">
            {metrics.pct}% complete
          </span>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search annual checkup students"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search student, roll no, blood group, remarks..."
              className={`w-full h-10 pl-9 ${searchQuery ? 'pr-9' : 'pr-3'} rounded-xl border border-zinc-200/90 bg-white text-sm text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear checkup search"
                className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="w-32 shrink-0">
            <CustomSelect
              value={selectedYear}
              onChange={setSelectedYear}
              options={academicYearOptions.map((y) => ({ value: y, label: y }))}
              size="md"
              allowCustom={false}
            />
          </div>
          <div className="w-36 shrink-0">
            <CustomSelect
              value={selectedClass}
              onChange={setSelectedClass}
              options={[
                { value: 'ALL', label: 'All Classes' },
                ...classes.map((c) => ({ value: c, label: c })),
              ]}
              size="md"
              allowCustom={false}
            />
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2">
          <div className="inline-flex items-center p-1 bg-zinc-200/60 rounded-xl">
            {(
              [
                ['all', 'All'],
                ['pending', 'Pending'],
                ['screened', 'Screened'],
                ['referral', 'Follow-up'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors duration-100 whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === val
                    ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => openModalForStudent(null, null)}
            className="h-10 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Record Checkup</span>
          </button>
        </div>
      </div>

      {/* Student Screening Roster */}
      <div className="bg-white rounded-2xl border border-zinc-200/80 overflow-hidden">
        {filteredRows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <ClipboardCheck className="w-8 h-8 text-zinc-300 mx-auto mb-2.5" />
            <p className="text-sm font-medium text-zinc-800">
              No students match the current annual checkup filters.
            </p>
            <p className="text-xs text-zinc-500 mt-1">
              Switch the academic year, class, or status filter, or record a new annual physical exam.
            </p>
            <button
              type="button"
              onClick={() => openModalForStudent(null, null)}
              className="mt-4 h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Record Checkup</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-zinc-100">
            {filteredRows.map(({ student, checkup }) => {
              const bmiVal = checkup ? checkup.bmi ?? calculateBmi(checkup.height_cm, checkup.weight_kg) : undefined;
              const displayName = formatStudentName(student.full_name) || student.full_name;
              return (
                <div
                  key={student.student_id}
                  className="px-4 sm:px-5 py-3.5 hover:bg-zinc-50/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      {onSelectStudent ? (
                        <button
                          type="button"
                          onClick={() => onSelectStudent(student)}
                          className="text-sm font-semibold text-zinc-950 hover:text-zinc-700 hover:underline text-left cursor-pointer"
                        >
                          {displayName}
                        </button>
                      ) : (
                        <span className="text-sm font-semibold text-zinc-950">
                          {displayName}
                        </span>
                      )}
                      <span className="text-xs text-zinc-500 tabular-nums">
                        {student.section} · Roll {student.roll_number}
                      </span>
                      {checkup ? (
                        <span
                          className={`text-xs font-medium ${
                            checkup.general_fitness === 'Referred' || checkup.parent_referral
                              ? 'text-amber-700'
                              : checkup.general_fitness === 'Needs Follow-up'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          · {checkup.general_fitness || 'Fit'}
                          {checkup.parent_referral ? ' (Parent Referral)' : ''}
                        </span>
                      ) : (
                        <span className="text-xs text-zinc-500">· Not screened yet</span>
                      )}
                    </div>

                    {checkup ? (
                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-600">
                        <span className="tabular-nums">
                          {formatShortDate(checkup.checkup_date)}
                        </span>
                        {(checkup.height_cm || checkup.weight_kg) && (
                          <>
                            <span aria-hidden="true" className="text-zinc-300">·</span>
                            <span className="tabular-nums">
                              {checkup.height_cm ? `${checkup.height_cm} cm` : '—'} /{' '}
                              {checkup.weight_kg ? `${checkup.weight_kg} kg` : '—'}
                              {bmiVal !== undefined ? ` (BMI ${bmiVal})` : ''}
                            </span>
                          </>
                        )}
                        {(checkup.vision_left || checkup.vision_right) && (
                          <>
                            <span aria-hidden="true" className="text-zinc-300">·</span>
                            <span className="tabular-nums">
                              Vision {checkup.vision_left || '—'} / {checkup.vision_right || '—'}
                            </span>
                          </>
                        )}
                        {checkup.dental_status && (
                          <>
                            <span aria-hidden="true" className="text-zinc-300">·</span>
                            <span>Dental: {checkup.dental_status}</span>
                          </>
                        )}
                        {checkup.blood_group && (
                          <>
                            <span aria-hidden="true" className="text-zinc-300">·</span>
                            <span>Blood: {checkup.blood_group}</span>
                          </>
                        )}
                        {checkup.hemoglobin && (
                          <>
                            <span aria-hidden="true" className="text-zinc-300">·</span>
                            <span className="tabular-nums">Hb: {checkup.hemoglobin}</span>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="mt-1 text-xs text-zinc-500">
                        Pending {selectedYear} annual physical examination
                      </div>
                    )}

                    {checkup && (checkup.ent_notes || checkup.doctor_remarks) && (
                      <div className="mt-1 text-xs text-zinc-500 line-clamp-2">
                        {[
                          checkup.ent_notes ? `ENT: ${checkup.ent_notes}` : '',
                          checkup.doctor_remarks ? `Remarks: ${checkup.doctor_remarks}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                    {checkup ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openModalForStudent(student, checkup)}
                          className="h-9 sm:h-8 px-3 text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(checkup)}
                          aria-label={`Delete checkup for ${displayName}`}
                          className="h-9 w-9 sm:h-8 sm:w-8 text-zinc-500 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 rounded-lg inline-flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openModalForStudent(student, null)}
                        className="h-9 sm:h-8 px-3 text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Screen Student</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Annual Checkup Modal */}
      <ModalDialog
        open={modalOpen}
        onClose={() => !busy && setModalOpen(false)}
        title={
          editingCheckup
            ? `Edit Annual Checkup (${selectedYear})`
            : `Record Annual Checkup (${selectedYear})`
        }
        subtitle="Add yearly checkup details including height, weight, vision, dental, and ENT."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {targetStudent ? (
            <div className="px-3.5 py-2.5 rounded-xl bg-zinc-50 border border-zinc-200/90 flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-zinc-950">
                  {formatStudentName(targetStudent.full_name) || targetStudent.full_name}
                </div>
                <div className="text-xs text-zinc-500 tabular-nums">
                  {targetStudent.section} · Roll {targetStudent.roll_number}
                </div>
              </div>
              {!editingCheckup && (
                <button
                  type="button"
                  onClick={() => {
                    setTargetStudent(null);
                    setPickerStudentId('');
                  }}
                  className="text-xs font-medium text-zinc-700 hover:text-zinc-950 px-2.5 py-1 rounded-lg bg-white border border-zinc-200/90 hover:bg-zinc-50 cursor-pointer"
                >
                  Change
                </button>
              )}
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Select Student *
              </label>
              <div className="relative mb-2">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Type student name, class, or roll number..."
                  className="w-full h-9 pl-8.5 pr-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 text-xs text-zinc-950 focus:bg-white focus:outline-none focus:border-zinc-900"
                />
              </div>
              <div className="max-h-36 overflow-y-auto rounded-xl border border-zinc-200/90 divide-y divide-zinc-100">
                {pickerFilteredStudents.map((stu) => {
                  const alreadyScreened = checkupByStudentId.has(stu.student_id);
                  return (
                    <button
                      key={stu.student_id}
                      type="button"
                      onClick={() => {
                        const existing = checkupByStudentId.get(stu.student_id) || null;
                        openModalForStudent(stu, existing);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-zinc-50 flex items-center justify-between text-xs cursor-pointer"
                    >
                      <span className="font-medium text-zinc-950">
                        {formatStudentName(stu.full_name) || stu.full_name}{' '}
                        <span className="text-zinc-500 font-normal tabular-nums">
                          · {stu.section} Roll {stu.roll_number}
                        </span>
                      </span>
                      <span className={alreadyScreened ? 'text-emerald-700 font-medium' : 'text-zinc-500'}>
                        {alreadyScreened ? 'Screened' : 'Pending'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {prefilledFromVitalsDate && (
            <div
              data-testid="checkup-vitals-prefilled-badge"
              className="px-3 py-2 rounded-xl bg-zinc-100/80 border border-zinc-200 text-xs text-zinc-800 flex items-center justify-between gap-2"
            >
              <span>
                <strong className="font-semibold">Pre-filled from Vitals:</strong> Latest Height, Weight, or HB from{' '}
                <span className="tabular-nums font-medium">{prefilledFromVitalsDate}</span> loaded automatically.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Checkup Date *
              </label>
              <DateTimePicker
                mode="date"
                ariaLabel="Checkup Date"
                value={checkupDate}
                onChange={setCheckupDate}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Height (cm)
              </label>
              <input
                type="number"
                step="0.1"
                min="40"
                max="250"
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value)}
                placeholder="e.g. 148.5"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 text-sm tabular-nums text-zinc-950 focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Weight (kg){liveBmi !== undefined ? ` · BMI ${liveBmi}` : ''}
              </label>
              <input
                type="number"
                step="0.1"
                min="8"
                max="200"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                placeholder="e.g. 41.2"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 text-sm tabular-nums text-zinc-950 focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Vision (Left)
              </label>
              <input
                type="text"
                value={visionLeft}
                onChange={(e) => setVisionLeft(e.target.value)}
                placeholder="6/6"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 text-sm tabular-nums text-zinc-950 focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Vision (Right)
              </label>
              <input
                type="text"
                value={visionRight}
                onChange={(e) => setVisionRight(e.target.value)}
                placeholder="6/6"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 text-sm tabular-nums text-zinc-950 focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Blood Group
              </label>
              <CustomSelect
                value={bloodGroup}
                onChange={setBloodGroup}
                variant="subtle"
                options={BLOOD_GROUPS.map((bg) => ({ value: bg, label: bg || 'Not Recorded' }))}
                size="md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Hemoglobin (g/dL)
              </label>
              <input
                type="text"
                value={hemoglobin}
                onChange={(e) => setHemoglobin(e.target.value)}
                placeholder="e.g. 12.6 g/dL"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 text-sm tabular-nums text-zinc-950 focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Dental Status
              </label>
              <SmartAutocompleteInput
                domain={['observation', 'notes']}
                localSuggestions={DENTAL_PRESETS}
                showOnFocus
                showDropdownChevron
                multiValueSeparator=", "
                value={dentalStatus}
                onValueChange={setDentalStatus}
                placeholder="Select or type dental status..."
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 text-sm text-zinc-950 focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                ENT Notes
              </label>
              <SmartAutocompleteInput
                domain={['observation', 'notes']}
                localSuggestions={['Normal', 'Ear wax', 'Tonsils enlarged', 'Throat congestion']}
                showOnFocus
                showDropdownChevron
                multiValueSeparator=", "
                value={entNotes}
                onValueChange={setEntNotes}
                placeholder="Select or type ENT notes..."
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 text-sm text-zinc-950 focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                General Fitness
              </label>
              <CustomSelect
                value={generalFitness}
                onChange={(val) => setGeneralFitness(val as AnnualCheckupFitness)}
                variant="subtle"
                options={FITNESS_OPTIONS.map((f) => ({ value: f, label: f }))}
                size="md"
              />
            </div>
            <label className="flex items-center gap-2.5 pt-4 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={parentReferral}
                onChange={(e) => setParentReferral(e.target.checked)}
                className="w-4 h-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
              />
              <span className="text-sm text-zinc-800 font-medium">
                Notify parents / specialist follow-up advised
              </span>
            </label>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1.5">
              Doctor Remarks &amp; Advice
            </label>
            <SmartAutocompleteTextarea
              domain={['action', 'observation', 'notes']}
              rows={2}
              value={doctorRemarks}
              onValueChange={setDoctorRemarks}
              placeholder="Overall notes, glasses advice, or dietary tips..."
              className="w-full px-3 py-2.5 rounded-xl border border-zinc-200/90 bg-zinc-50/70 text-sm text-zinc-950 focus:bg-white focus:outline-none focus:border-zinc-900 resize-none"
            />
          </div>

          <div className="sticky -bottom-5 sm:-bottom-6 -mx-5 sm:-mx-6 px-5 sm:px-6 py-3.5 bg-white/95 backdrop-blur-xs flex flex-wrap items-center justify-end gap-2 border-t border-zinc-100">
            <button
              type="button"
              disabled={busy}
              onClick={() => setModalOpen(false)}
              className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            {!editingCheckup && metrics.pending > 1 && (
              <button
                type="button"
                data-testid="checkup-save-and-next-btn"
                disabled={busy || (!targetStudent && !pickerStudentId)}
                onClick={() => void submitCheckupForm(true)}
                className="h-9 px-3.5 text-xs font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200/80 border border-zinc-200/90 rounded-xl disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                Save &amp; Next Pending
              </button>
            )}
            <button
              type="submit"
              disabled={busy || (!targetStudent && !pickerStudentId)}
              className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {busy ? 'Saving...' : editingCheckup ? 'Save Changes' : 'Save Annual Checkup'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Delete Confirmation Modal */}
      <ModalDialog
        open={Boolean(deleteTarget)}
        onClose={() => !busy && setDeleteTarget(null)}
        title="Delete Annual Checkup Record"
        subtitle="This will remove this checkup record."
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-zinc-700">
            Remove the <span className="font-semibold">{deleteTarget?.academic_year}</span> annual checkup
            for <span className="font-semibold">{formatStudentName(deleteTarget?.student_name) || deleteTarget?.student_name || 'this student'}</span>?
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setDeleteTarget(null)}
              className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmDelete}
              className="h-9 px-4 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl disabled:opacity-60 cursor-pointer"
            >
              {busy ? 'Deleting...' : 'Delete Record'}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
};

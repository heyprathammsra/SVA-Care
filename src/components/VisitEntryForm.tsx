import React, { useState, useMemo, useDeferredValue, useEffect } from 'react';
import {
  Search,
  Check,
  AlertCircle,
  UserPlus,
  Printer,
  ArrowRight,
  ArrowLeft,
  RotateCcw,
  HeartPulse,
  Ruler,
  Clock,
  X,
  Info,
  Package,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  searchStudents,
  validateVisitInput,
  isDuplicateVisitSubmission,
  formatMedicineDisplay,
  getStudentVisitHistory,
  getStudentMeasurements,
  extractDatePart,
  formatTimeFromDatetime,
  getAllClassSections,
  classifyVisitShift,
  resolveVisitShiftPeriod,
  formatShiftPeriodLabel,
  formatHHMMTo12h,
  parseFractionalQuantity,
  formatStudentName,
  getStockStatus,
  getExpiryStatus,
  DEFAULT_INFIRMARY_SETTINGS,
  type StudentRecord,
  type VisitRecord,
  type MeasurementRecord,
  type HealthProfileRecord,
  type VisitFormInput,
  type MedicineStatus,
  type VisitShiftPeriod,
  type MedicineInventoryRecord,
  type ItemInventoryRecord,
  type InfirmarySettings,
  type VisitPresetRecord,
} from '../utils/nurseLogic';
import {
  getNowLocalDatetimeString,
  DEFAULT_STAFF_NAME,
} from '../utils/seedData';
import { CustomSelect } from './CustomSelect';
import { QuickVisitPresetsBar } from './QuickVisitPresetsBar';
import { SmartAutocompleteInput } from './SmartAutocomplete';
import { FormattedClinicalText } from './FormattedClinicalText';
import { stripRichFormatting } from '../utils/richText';
import { computeStudentBmiSummary, computeVisitFormProgress } from '../utils/uiHelpers';
import {
  computeSmartStockDeduction,
  inferDosageUnitFromInventory,
  roundStockQty,
} from '../utils/medicineStockMath';

interface VisitEntryFormProps {
  students: StudentRecord[];
  availableClasses?: string[];
  visits: VisitRecord[];
  measurements?: MeasurementRecord[];
  healthProfiles: HealthProfileRecord[];
  medicines?: MedicineInventoryRecord[];
  items?: ItemInventoryRecord[];
  settings?: InfirmarySettings;
  customVisitPresets?: VisitPresetRecord[];
  initialStudentId?: string;
  initialReason?: string;
  initialNotes?: string;
  activeNurseName?: string;
  onChangeActiveNurse?: (name: string) => void;
  onSaveVisit: (input: VisitFormInput) => Promise<VisitRecord>;
  onSaveVisitPresets?: (presets: VisitPresetRecord[]) => Promise<void>;
  onQuickCreateStudent: (fullName: string, section: string, rollNumber: string) => StudentRecord;
  onOpenStudentProfile: (studentId: string) => void;
  onPrintSingleVisit: (student: StudentRecord, visit: VisitRecord) => void;
  onDirtyChange?: (isDirty: boolean) => void;
  onCancel?: () => void;
}

const QUICK_REASONS = [
  'Headache / Fatigue',
  'Playground Scrape',
  'Stomach Ache',
  'Fever / Sore Throat',
  'Allergic Sneezing',
  'Swelling',
  'Cold',
  'Cough',
  'Skin problem',
  'Eye problem',
  'Ear problem',
];

const QUICK_ACTIONS = [
  'Cleaned wound with saline & applied sterile dressing',
  'Oral hydration (ORS 200 ml) & 20 mins rest',
  'Temperature checked; cold sponging & observation',
  'Parent informed via school office',
  'Cold ice pack compression',
  'Steam inhalation',
  'NA',
  'Skin inspection done',
  'Eye inspection done',
  'Ear inspection done',
];

const QUICK_OUTCOMES = [
  'Returned to class',
  'Resting in infirmary bed',
  'Sent to hostel room',
  'Parent informed',
  'Referred to Doctor / OPD',
];

function getRecommendedActionsForReason(reasonText: string): Set<string> {
  const r = reasonText.trim().toLowerCase();
  const matched = new Set<string>();
  if (!r) return matched;
  if (/scrape|wound|cut|bleed|fall|injury|bruise|burn/.test(r)) {
    matched.add('Cleaned wound with saline & applied sterile dressing');
  }
  if (/headache|fatigue|stomach|dizzy|dehydrat|nausea|vomit|weak|cramps/.test(r)) {
    matched.add('Oral hydration (ORS 200 ml) & 20 mins rest');
  }
  if (/fever|throat|chills|temp/.test(r)) {
    matched.add('Temperature checked; cold sponging & observation');
    matched.add('Parent informed via school office');
  }
  if (/swell|sprain|bump|twist|ankle|wrist/.test(r)) {
    matched.add('Cold ice pack compression');
  }
  if (/cold|cough|allerg|sneez|nose|congest|wheez/.test(r)) {
    matched.add('Steam inhalation');
  }
  if (/skin|rash|itch|bite|fungal|eczema/.test(r)) {
    matched.add('Skin inspection done');
  }
  if (/eye|vision|conjunctiv/.test(r)) {
    matched.add('Eye inspection done');
  }
  if (/ear|hearing|earache/.test(r)) {
    matched.add('Ear inspection done');
  }
  return matched;
}

function inferRouteFromInventory(med: Pick<MedicineInventoryRecord, 'name' | 'form_strength' | 'unit' | 'category'>): string {
  const text = `${med.name || ''} ${med.form_strength || ''} ${med.unit || ''} ${med.category || ''}`.toLowerCase();
  if (/eye\s*drop|ophthalmic/.test(text)) return 'Ophthalmic (Eye Drops)';
  if (/inhal|steam|nebul|respule|rotacap/.test(text)) return 'Inhalation';
  if (
    (/oint|cream|lotion|topical|antiseptic|povidone|betadine|soframycin|calamine|burnol|bandage|gauze/.test(text) ||
      /tube|apply/.test(String(med.unit || '').toLowerCase())) &&
    !/antacid|digene|syrup|tablet|oral/.test(text)
  ) {
    return 'Topical / Cutaneous';
  }
  return 'Oral';
}



const MEDICINE_PRESETS = [
  { label: 'ORS 200 ml', name: 'ORS Electoral Solution', dosage: '200', unit: 'ml', route: 'Oral' },
  { label: 'Paracetamol 5 ml', name: 'Paracetamol Suspension', dosage: '5', unit: 'ml', route: 'Oral' },
  { label: 'Cetirizine 2.5 ml', name: 'Cetirizine Syrup', dosage: '2.5', unit: 'ml', route: 'Oral' },
  { label: 'Antacid 5 ml', name: 'Digene Antacid Gel', dosage: '5', unit: 'ml', route: 'Oral' },
  { label: 'Povidone Ointment', name: 'Povidone-Iodine Ointment', dosage: '1', unit: 'application', route: 'Topical / Cutaneous' },
];

export const VisitEntryForm: React.FC<VisitEntryFormProps> = ({
  students,
  availableClasses,
  visits,
  measurements = [],
  healthProfiles,
  medicines = [],
  items = [],
  settings = DEFAULT_INFIRMARY_SETTINGS,
  customVisitPresets,
  initialStudentId = '',
  initialReason = '',
  initialNotes = '',
  activeNurseName,
  onChangeActiveNurse,
  onSaveVisit,
  onSaveVisitPresets,
  onQuickCreateStudent,
  onOpenStudentProfile,
  onPrintSingleVisit,
  onDirtyChange,
  onCancel,
}) => {
  const [studentSearch, setStudentSearch] = useState('');
  const [pickerSectionFilter, setPickerSectionFilter] = useState('ALL');
  const [selectedStudentId, setSelectedStudentId] = useState(initialStudentId);
  const [showQuickAddStudent, setShowQuickAddStudent] = useState(false);
  const [newStudentName, setNewStudentName] = useState('');
  const [newStudentSection, setNewStudentSection] = useState('Sparkle');
  const [newStudentRoll, setNewStudentRoll] = useState('');

  const [visitDatetime, setVisitDatetime] = useState(getNowLocalDatetimeString);
  const [shiftMode, setShiftMode] = useState<'auto' | VisitShiftPeriod>('auto');
  const [reason, setReason] = useState(initialReason);
  const [observations, setObservations] = useState('');
  const [actionTaken, setActionTaken] = useState('');
  const [medicineStatus, setMedicineStatus] = useState<MedicineStatus>('none');
  const [medicineName, setMedicineName] = useState('');
  const [selectedMedicineId, setSelectedMedicineId] = useState('');
  const [medicineQty, setMedicineQty] = useState('1');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [itemQty, setItemQty] = useState('1');
  const [dosage, setDosage] = useState('');
  const [dosageUnit, setDosageUnit] = useState('ml');
  const [route, setRoute] = useState('Oral');
  const [adminTime, setAdminTime] = useState('');
  const [notes, setNotes] = useState(initialNotes);
  const [recordedBy, setRecordedBy] = useState(activeNurseName || DEFAULT_STAFF_NAME);
  const [showMoreDetails, setShowMoreDetails] = useState(Boolean(initialNotes));
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);

  useEffect(() => {
    if (activeNurseName && (!recordedBy || recordedBy === DEFAULT_STAFF_NAME || recordedBy === 'School Nurse')) {
      setRecordedBy(activeNurseName);
    }
  }, [activeNurseName]);

  const resolvedCustomPresets = useMemo(
    () => customVisitPresets ?? settings.custom_visit_presets ?? [],
    [customVisitPresets, settings.custom_visit_presets]
  );

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [savedVisit, setSavedVisit] = useState<VisitRecord | null>(null);
  const [lastQuickSaved, setLastQuickSaved] = useState<{
    student: StudentRecord;
    visit: VisitRecord;
  } | null>(null);

  const isFormDirty = Boolean(
    !savedVisit &&
      selectedStudentId &&
      (stripRichFormatting(reason).trim() ||
        stripRichFormatting(observations).trim() ||
        stripRichFormatting(actionTaken).trim() ||
        stripRichFormatting(medicineName).trim() ||
        stripRichFormatting(notes).trim())
  );

  const formProgress = useMemo(
    () =>
      computeVisitFormProgress({
        hasStudent: Boolean(selectedStudentId),
        hasReason: Boolean(stripRichFormatting(reason).trim()),
        hasAction: Boolean(stripRichFormatting(actionTaken).trim()),
        medicineStatus,
        hasMedicineName: Boolean(stripRichFormatting(medicineName).trim()),
      }),
    [selectedStudentId, reason, actionTaken, medicineStatus, medicineName]
  );

  useEffect(() => {
    onDirtyChange?.(isFormDirty);
  }, [isFormDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  const autoShiftPeriod = useMemo(
    () => classifyVisitShift(visitDatetime, settings),
    [visitDatetime, settings]
  );
  const effectiveShiftPeriod: VisitShiftPeriod =
    shiftMode === 'auto' ? autoShiftPeriod : shiftMode;

  const selectedMedicineRecord = useMemo(
    () => (selectedMedicineId ? medicines.find((m) => m.medicine_id === selectedMedicineId) || null : null),
    [medicines, selectedMedicineId]
  );

  const smartStockMeta = useMemo(() => {
    if (!selectedMedicineRecord) return null;
    return computeSmartStockDeduction({
      medicine: selectedMedicineRecord,
      dosage,
      dosageUnit,
    });
  }, [selectedMedicineRecord, dosage, dosageUnit]);

  const selectedItemRecord = useMemo(
    () => (selectedItemId ? items.find((it) => it.item_id === selectedItemId) || null : null),
    [items, selectedItemId]
  );

  const studentById = useMemo(() => {
    const map = new Map<string, StudentRecord>();
    for (const s of students) {
      map.set(s.student_id, s);
    }
    return map;
  }, [students]);

  const allergyStudentIds = useMemo(() => {
    const set = new Set<string>();
    for (const h of healthProfiles) {
      if (h.status !== 'Resolved') {
        set.add(h.student_id);
      }
    }
    return set;
  }, [healthProfiles]);

  const availableSections = useMemo(
    () => getAllClassSections(students, availableClasses),
    [students, availableClasses]
  );

  useEffect(() => {
    if (availableSections.length > 0 && !availableSections.includes(newStudentSection)) {
      setNewStudentSection(availableSections[0]);
    }
  }, [availableSections, newStudentSection]);

  const selectedStudent = useMemo(
    () => (selectedStudentId ? studentById.get(selectedStudentId) || null : null),
    [studentById, selectedStudentId]
  );

  const selectedStudentConditions = useMemo(
    () => healthProfiles.filter((h) => h.student_id === selectedStudentId),
    [healthProfiles, selectedStudentId]
  );

  const selectedStudentActiveConditions = useMemo(
    () => selectedStudentConditions.filter((h) => h.status !== 'Resolved'),
    [selectedStudentConditions]
  );

  const selectedStudentVisits = useMemo(
    () => (selectedStudentId ? getStudentVisitHistory(visits, selectedStudentId) : []),
    [visits, selectedStudentId]
  );

  const selectedStudentLatestMeas = useMemo(
    () => (selectedStudentId ? getStudentMeasurements(measurements, selectedStudentId)[0] || null : null),
    [measurements, selectedStudentId]
  );

  const deferredStudentSearch = useDeferredValue(studentSearch);

  const filteredStudents = useMemo(
    () => searchStudents(students, deferredStudentSearch, pickerSectionFilter),
    [students, deferredStudentSearch, pickerSectionFilter]
  );

  // Genuine clinical priority list: students who actually have a recorded health note OR recent visit
  const clinicalPriorityStudents = useMemo(() => {
    const items: Array<{
      student: StudentRecord;
      badge: string;
      detail: string;
      isAlert: boolean;
    }> = [];

    const seenIds = new Set<string>();

    // 1. Students with recorded medical conditions / allergies first
    healthProfiles.forEach((hp) => {
      const stu = studentById.get(hp.student_id);
      if (stu && !seenIds.has(stu.student_id)) {
        seenIds.add(stu.student_id);
        items.push({
          student: stu,
          badge: hp.status,
          detail: hp.condition_or_note,
          isAlert: true,
        });
      }
    });

    // 2. Students with recent visits
    const sortedVisits = [...visits].sort((a, b) =>
      b.visit_datetime.localeCompare(a.visit_datetime)
    );
    sortedVisits.forEach((v) => {
      const stu = studentById.get(v.student_id);
      if (stu && !seenIds.has(stu.student_id)) {
        seenIds.add(stu.student_id);
        items.push({
          student: stu,
          badge: extractDatePart(v.visit_datetime),
          detail: `Last visit: ${stripRichFormatting(v.reason)}`,
          isAlert: false,
        });
      }
    });

    return items;
  }, [studentById, healthProfiles, visits]);

  const handleSelectStudent = (student: StudentRecord) => {
    setSelectedStudentId(student.student_id);
    setStudentSearch('');
    setErrors((prev) => {
      const next = { ...prev };
      delete next.student_id;
      return next;
    });
  };

  const applyClinicalTemplate = (tpl: VisitPresetRecord) => {
    setActiveTemplateId(tpl.id);
    setReason(tpl.reason);
    setObservations(tpl.observations);
    setActionTaken(tpl.actionTaken);
    setMedicineStatus(tpl.medicineStatus);
    setSelectedMedicineId('');
    if (tpl.medicineStatus === 'given') {
      setMedicineName(tpl.medicineName);
      setDosage(tpl.dosage);
      setDosageUnit(tpl.dosageUnit);
      setRoute(tpl.route);
      if (!adminTime && visitDatetime.length >= 16) {
        setAdminTime(visitDatetime.slice(11, 16));
      }
    } else {
      setMedicineName('');
      setDosage('');
    }
    setErrors({});
  };

  const handleRepeatPastVisit = (pastVisit: VisitRecord) => {
    setActiveTemplateId(null);
    setReason(pastVisit.reason || '');
    setActionTaken(pastVisit.action_taken || '');
    setObservations(pastVisit.observations || '');
    const status: MedicineStatus = pastVisit.medicine_status || 'none';
    setMedicineStatus(status);
    // Always default to manual entry (no stock deduction) when repeating a past visit
    setSelectedMedicineId('');
    setMedicineQty('1');
    if (status === 'given') {
      setMedicineName(pastVisit.medicine_name || '');
      setDosage(pastVisit.dosage || '');
      setDosageUnit(pastVisit.dosage_unit || 'ml');
      setRoute(pastVisit.route || 'Oral');
      if (visitDatetime.length >= 16) {
        setAdminTime(visitDatetime.slice(11, 16));
      }
    } else {
      setMedicineName('');
      setDosage('');
    }
    setErrors({});
  };

  const handleSaveCustomPresetsList = async (nextPresets: VisitPresetRecord[]) => {
    if (!onSaveVisitPresets) {
      throw new Error('Preset saving is unavailable right now.');
    }
    await onSaveVisitPresets(nextPresets);
  };

  const handleQuickAddStudentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStudentName.trim() || !newStudentSection.trim() || !newStudentRoll.trim()) return;
    const created = onQuickCreateStudent(
      newStudentName.trim(),
      newStudentSection.trim(),
      newStudentRoll.trim().padStart(2, '0')
    );
    setSelectedStudentId(created.student_id);
    setShowQuickAddStudent(false);
    setNewStudentName('');
    setNewStudentRoll('');
  };

  const resetFormForNextVisit = () => {
    setSelectedStudentId('');
    setStudentSearch('');
    setVisitDatetime(getNowLocalDatetimeString());
    setShiftMode('auto');
    setReason('');
    setObservations('');
    setActionTaken('');
    setMedicineStatus('none');
    setMedicineName('');
    setSelectedMedicineId('');
    setMedicineQty('1');
    setSelectedItemId('');
    setItemQty('1');
    setDosage('');
    setDosageUnit('ml');
    setRoute('Oral');
    setAdminTime('');
    setNotes('');
    setRecordedBy(activeNurseName || DEFAULT_STAFF_NAME);
    setShowMoreDetails(false);
    setActiveTemplateId(null);
    setErrors({});
    setSavedVisit(null);
  };

  const submitVisitForm = async (saveAndNext: boolean) => {
    if (isSubmitting) return;

    const parsedMedQty = Math.max(0, parseFractionalQuantity(medicineQty) ?? 0);
    const parsedItemQty = Math.max(0, parseFractionalQuantity(itemQty) ?? 0);

    const formInput: VisitFormInput = {
      student_id: selectedStudentId,
      visit_datetime: visitDatetime,
      shift_period: effectiveShiftPeriod,
      shift_overridden: shiftMode !== 'auto',
      reason,
      observations,
      action_taken: actionTaken,
      medicine_status: medicineStatus,
      medicine_name: medicineStatus === 'given' ? medicineName : '',
      medicine_id:
        medicineStatus === 'given' && selectedMedicineId ? selectedMedicineId : undefined,
      medicine_qty:
        medicineStatus === 'given' && selectedMedicineId && parsedMedQty > 0
          ? parsedMedQty
          : undefined,
      item_id: selectedItemRecord ? selectedItemRecord.item_id : undefined,
      item_name: selectedItemRecord ? selectedItemRecord.name : undefined,
      item_qty: selectedItemRecord && parsedItemQty > 0 ? parsedItemQty : undefined,
      dosage: medicineStatus === 'given' ? dosage : '',
      dosage_unit: medicineStatus === 'given' ? dosageUnit : '',
      route: medicineStatus === 'given' ? route : '',
      administration_time: medicineStatus === 'given' ? adminTime : '',
      notes,
      recorded_by: recordedBy.trim() || DEFAULT_STAFF_NAME,
    };

    const validation = validateVisitInput(formInput);
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    if (isDuplicateVisitSubmission(visits, formInput)) {
      setErrors({
        submit: 'This visit was already recorded moments ago.',
      });
      return;
    }

    setIsSubmitting(true);
    setErrors({});
    try {
      const currentStu = selectedStudent;
      const created = await onSaveVisit(formInput);
      if (saveAndNext && currentStu) {
        setLastQuickSaved({ student: currentStu, visit: created });
        resetFormForNextVisit();
        if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      } else {
        setLastQuickSaved(null);
        setSavedVisit(created);
      }
    } catch (err) {
      setErrors({
        submit:
          err instanceof Error
            ? err.message
            : 'Unable to save visit. Entered details have been preserved—please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitVisitForm(false);
  };

  // Post-save confirmation screen
  if (savedVisit && selectedStudent) {
    return (
      <div
        data-testid="visit-save-confirmation"
        className="max-w-xl mx-auto bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-8"
      >
        <div className="flex items-center gap-3 mb-6">
          <div className="w-9 h-9 rounded-full bg-zinc-100 text-zinc-900 flex items-center justify-center shrink-0">
            <Check className="w-4 h-4 stroke-[2.5]" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-semibold text-zinc-950 font-display">
              Visit Recorded
            </h2>
            <p className="text-xs text-zinc-500 tabular-nums">
              {formatStudentName(selectedStudent.full_name) || selectedStudent.full_name} · {selectedStudent.section} · Roll {selectedStudent.roll_number}
            </p>
          </div>
        </div>

        <dl className="space-y-3.5 py-5 border-y border-zinc-100 text-xs sm:text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-400 shrink-0">Time &amp; Shift</dt>
            <dd className="tabular-nums text-xs text-zinc-800 text-right">
              {savedVisit.visit_datetime.replace('T', ' ')} ·{' '}
              <span
                className={
                  resolveVisitShiftPeriod(savedVisit, settings) === 'night'
                    ? 'text-indigo-700 font-semibold'
                    : 'text-teal-700 font-semibold'
                }
              >
                {formatShiftPeriodLabel(resolveVisitShiftPeriod(savedVisit, settings))}
              </span>
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-400 shrink-0">Reason</dt>
            <dd className="text-zinc-950 font-medium text-right">
              <FormattedClinicalText text={savedVisit.reason} />
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-400 shrink-0">Care Provided</dt>
            <dd className="text-zinc-800 text-right">
              <FormattedClinicalText text={savedVisit.action_taken} />
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-400 shrink-0">Medicine</dt>
            <dd className="text-zinc-800 text-right">
              <FormattedClinicalText text={formatMedicineDisplay(savedVisit)} />
            </dd>
          </div>
          {savedVisit.item_name && (
            <div className="flex justify-between gap-4">
              <dt className="text-zinc-400 shrink-0">Item Used</dt>
              <dd className="text-zinc-800 text-right tabular-nums">
                {savedVisit.item_name}
                {savedVisit.item_qty ? ` × ${savedVisit.item_qty}` : ''}
              </dd>
            </div>
          )}
        </dl>

        <div className="pt-6 flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={resetFormForNextVisit}
            className="h-10 px-4 text-xs font-semibold text-white bg-zinc-900 rounded-xl hover:bg-zinc-800 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Record Another Visit
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onPrintSingleVisit(selectedStudent, savedVisit)}
              className="h-10 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Slip
            </button>
            <button
              type="button"
              onClick={() => onOpenStudentProfile(selectedStudent.student_id)}
              className="h-10 px-3.5 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200/70 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Student History
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-3.5 sm:space-y-6">
      {/* Desktop Header */}
      <div className="hidden sm:flex items-center justify-between gap-3">
        <h1 className="text-xl sm:text-2xl font-semibold text-zinc-950 font-display tracking-tight">
          Log a Visit
        </h1>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="h-8 px-3 text-xs font-medium text-zinc-700 hover:text-zinc-950 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Desk</span>
          </button>
        )}
      </div>

      {lastQuickSaved && (
        <div
          role="status"
          data-testid="quick-saved-visit-banner"
          className="px-4 py-3 bg-emerald-50/85 border border-emerald-200/90 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-950"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-6 h-6 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
            </div>
            <div className="min-w-0 truncate">
              <span className="font-semibold">
                Visit saved for {formatStudentName(lastQuickSaved.student.full_name) || lastQuickSaved.student.full_name}
              </span>
              <span aria-hidden="true" className="mx-1.5 text-emerald-400">·</span>
              <span className="text-emerald-900/90">
                <FormattedClinicalText text={lastQuickSaved.visit.reason} />
              </span>
              <span aria-hidden="true" className="mx-1.5 text-emerald-400">·</span>
              <span className="text-emerald-800 font-medium">Ready for next student</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="quick-saved-print-slip-btn"
              onClick={() => onPrintSingleVisit(lastQuickSaved.student, lastQuickSaved.visit)}
              className="h-7 px-2.5 rounded-lg text-xs font-semibold text-emerald-950 bg-white border border-emerald-300 hover:bg-emerald-100/70 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3 h-3" />
              <span>Print Slip</span>
            </button>
            <button
              type="button"
              onClick={() => setLastQuickSaved(null)}
              aria-label="Dismiss saved visit notice"
              className="p-1 text-emerald-700 hover:text-emerald-950 rounded-md cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {errors.submit && (
        <div
          role="alert"
          className="p-3.5 bg-red-50/80 border border-red-200 rounded-xl flex items-start gap-2.5 text-xs text-red-800"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span>{errors.submit}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
        {/* LEFT COLUMN (7 COLS): STREAMLINED CLINICAL ENTRY FORM */}
        <form
          onSubmit={handleSubmit}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !isSubmitting) {
              e.preventDefault();
              void submitVisitForm(false);
            }
          }}
          noValidate
          className="lg:col-span-7 bg-white border border-zinc-200/80 rounded-2xl p-4 sm:p-7 space-y-5 pb-24 sm:pb-7"
        >
          {/* ENTERPRISE 3-STEP CLINICAL READINESS STRIP */}
          <div
            data-testid="visit-readiness-strip"
            className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-zinc-100 text-xs"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span
                className={`inline-flex items-center gap-1.5 font-medium ${
                  formProgress.studentDone ? 'text-teal-700' : 'text-zinc-500'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[10px] font-semibold tabular-nums flex items-center justify-center ${
                    formProgress.studentDone
                      ? 'bg-teal-600 text-white'
                      : 'bg-zinc-100 text-zinc-500'
                  }`}
                >
                  {formProgress.studentDone ? <Check className="w-2.5 h-2.5 stroke-[3]" /> : '1'}
                </span>
                <span>Student</span>
              </span>
              <span aria-hidden="true" className="text-zinc-200">/</span>
              <span
                className={`inline-flex items-center gap-1.5 font-medium ${
                  formProgress.clinicalDone ? 'text-teal-700' : 'text-zinc-500'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[10px] font-semibold tabular-nums flex items-center justify-center ${
                    formProgress.clinicalDone
                      ? 'bg-teal-600 text-white'
                      : 'bg-zinc-100 text-zinc-500'
                  }`}
                >
                  {formProgress.clinicalDone ? <Check className="w-2.5 h-2.5 stroke-[3]" /> : '2'}
                </span>
                <span>Reason &amp; Care</span>
              </span>
              <span aria-hidden="true" className="text-zinc-200">/</span>
              <span
                className={`inline-flex items-center gap-1.5 font-medium ${
                  formProgress.readyToSave ? 'text-teal-700' : 'text-zinc-500'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[10px] font-semibold tabular-nums flex items-center justify-center ${
                    formProgress.readyToSave
                      ? 'bg-teal-600 text-white'
                      : 'bg-zinc-100 text-zinc-500'
                  }`}
                >
                  {formProgress.readyToSave ? <Check className="w-2.5 h-2.5 stroke-[3]" /> : '3'}
                </span>
                <span>{medicineStatus === 'given' ? 'Medicine' : 'Ready'}</span>
              </span>
            </div>

            <span
              className={`tabular-nums font-medium ${
                formProgress.readyToSave ? 'text-teal-700' : 'text-zinc-400'
              }`}
            >
              {formProgress.readyToSave
                ? 'Ready to save'
                : !formProgress.studentDone
                  ? 'Select student'
                  : !formProgress.clinicalDone
                    ? 'Enter reason & care'
                    : 'Enter medicine name'}
            </span>
          </div>

          {/* STEP 1: STUDENT SELECTOR OR SELECTED STUDENT HEADER */}
          <div>
            {selectedStudent ? (
              <div className="pb-4 sm:pb-5 border-b border-zinc-100 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="w-10 h-10 rounded-xl bg-zinc-100 text-zinc-800 tabular-nums text-sm font-semibold flex items-center justify-center shrink-0">
                      {selectedStudent.roll_number}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="text-base sm:text-xl font-semibold text-zinc-950 font-display leading-snug">
                        {formatStudentName(selectedStudent.full_name) || selectedStudent.full_name}
                      </h2>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 mt-0.5 tabular-nums">
                        <span className="font-semibold text-teal-700">
                          Roll {selectedStudent.roll_number}
                        </span>
                        <span className="text-zinc-300" aria-hidden="true">·</span>
                        <span>{selectedStudent.section}</span>
                        {selectedStudentLatestMeas && (
                          <span className="text-zinc-500">
                            · {selectedStudentLatestMeas.height_cm} cm / {selectedStudentLatestMeas.weight_kg} kg
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedStudentId('')}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 bg-zinc-100 hover:bg-zinc-200/70 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Change
                  </button>
                </div>

                {/* Clinical Safety Alert: Always visible on desktop & mobile when student has active/monitoring health notes */}
                {selectedStudentActiveConditions.length > 0 ? (
                  <div
                    role="status"
                    data-testid="visit-active-health-alert"
                    className="px-3.5 py-2.5 bg-amber-50/90 border border-amber-200/90 rounded-xl text-xs text-amber-950 flex items-start gap-2.5"
                  >
                    <HeartPulse className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="font-semibold text-amber-900">
                        Medical / Allergy Alert{selectedStudentActiveConditions.length > 1 ? `s (${selectedStudentActiveConditions.length})` : ''}
                      </div>
                      <p className="text-amber-950 leading-relaxed">
                        {selectedStudentActiveConditions
                          .map((c) =>
                            c.status === 'Monitoring'
                              ? `${c.condition_or_note} (Monitoring)`
                              : c.condition_or_note
                          )
                          .join(' · ')}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="lg:hidden px-3 py-2 bg-zinc-50 border border-zinc-200/70 rounded-xl text-xs text-zinc-600 flex items-center justify-between gap-2">
                    <span className="tabular-nums">
                      No known allergies · {selectedStudentVisits.length} past{' '}
                      {selectedStudentVisits.length === 1 ? 'visit' : 'visits'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenStudentProfile(selectedStudent.student_id)}
                      className="text-teal-700 font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Profile →
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div
                data-testid="visit-student-picker"
                className="space-y-3 pb-5 border-b border-zinc-100"
              >
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="visit-student-search"
                    className="text-xs font-semibold text-zinc-800"
                  >
                    Student *
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowQuickAddStudent((v) => !v)}
                    className="text-xs font-medium text-teal-700 hover:text-teal-800 flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {showQuickAddStudent ? 'Cancel' : 'New student'}
                  </button>
                </div>

                {showQuickAddStudent && (
                  <div className="p-3.5 bg-zinc-50 rounded-xl space-y-3 border border-zinc-200/80">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                      <input
                        id="quick-student-name"
                        type="text"
                        aria-label="New student full name"
                        value={newStudentName}
                        onChange={(e) => setNewStudentName(e.target.value)}
                        placeholder="Full name"
                        className="sm:col-span-2 h-9 px-3 text-xs bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                      />
                      <CustomSelect
                        id="quick-student-section"
                        ariaLabel="New student section"
                        size="sm"
                        value={newStudentSection}
                        onChange={setNewStudentSection}
                        options={availableSections.map((sec) => ({
                          value: sec,
                          label: sec,
                        }))}
                        className="w-full"
                      />
                      <div className="flex gap-2">
                        <input
                          id="quick-student-roll"
                          type="text"
                          aria-label="New student roll number"
                          value={newStudentRoll}
                          onChange={(e) => setNewStudentRoll(e.target.value)}
                          placeholder="Roll #"
                          className="w-20 h-9 px-2.5 text-xs tabular-nums bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                        />
                        <button
                          type="button"
                          onClick={handleQuickAddStudentSubmit}
                          className="flex-1 h-9 px-3 text-xs font-semibold text-white bg-zinc-900 rounded-lg hover:bg-zinc-800 whitespace-nowrap cursor-pointer"
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="relative">
                    <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3 pointer-events-none" />
                    <input
                      id="visit-student-search"
                      type="text"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && filteredStudents.length > 0) {
                          e.preventDefault();
                          handleSelectStudent(filteredStudents[0]);
                        }
                      }}
                      placeholder="Search name, roll number, or class..."
                      className="w-full h-10 pl-10 pr-8 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 transition-colors"
                    />
                    {studentSearch && (
                      <button
                        type="button"
                        onClick={() => setStudentSearch('')}
                        aria-label="Clear student search"
                        className="absolute right-3 top-3 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* 1-Tap Class Filter Strip for Mobile & Desktop */}
                  <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
                    <button
                      type="button"
                      onClick={() => setPickerSectionFilter('ALL')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                        pickerSectionFilter === 'ALL'
                          ? 'bg-zinc-900 text-white font-semibold'
                          : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70'
                      }`}
                    >
                      All ({students.length})
                    </button>
                    {availableSections.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setPickerSectionFilter(sec)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          pickerSectionFilter.toLowerCase() === sec.toLowerCase()
                            ? 'bg-zinc-900 text-white font-semibold'
                            : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70'
                        }`}
                      >
                        {sec}
                      </button>
                    ))}
                  </div>
                </div>
                {errors.student_id && (
                  <p className="text-xs text-red-600">{errors.student_id}</p>
                )}

                <div className="max-h-56 overflow-y-auto smooth-scroll-list divide-y divide-zinc-100 border border-zinc-200/80 rounded-xl bg-white">
                  {filteredStudents.length === 0 ? (
                    <div className="py-6 px-4 text-center text-xs text-zinc-500">
                      No matching student found.
                    </div>
                  ) : (
                    filteredStudents.map((stu) => {
                      const hasAllergy = allergyStudentIds.has(stu.student_id);
                      return (
                        <button
                          key={stu.student_id}
                          type="button"
                          onClick={() => handleSelectStudent(stu)}
                          className="list-row-opt w-full px-3.5 py-2.5 text-left hover:bg-zinc-50 active:bg-zinc-100 transition-colors flex items-center justify-between gap-3 text-xs cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-6 h-6 rounded-md bg-zinc-100 text-zinc-700 tabular-nums text-xs font-medium flex items-center justify-center shrink-0">
                              {stu.roll_number}
                            </span>
                            <span className="font-medium text-zinc-950 truncate">
                              {formatStudentName(stu.full_name) || stu.full_name}
                            </span>
                          </div>
                          <span className="text-xs text-zinc-500 shrink-0">
                            {hasAllergy ? (
                              <span className="text-amber-700 font-medium">{stu.section} · Health Note</span>
                            ) : (
                              stu.section
                            )}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* COMMON VISIT PRESETS */}
          <QuickVisitPresetsBar
            idPrefix="single-visit-preset"
            customPresets={resolvedCustomPresets}
            activeTemplateId={activeTemplateId}
            currentDraft={{
              reason,
              actionTaken,
              observations,
              medicineStatus,
              medicineName,
              dosage,
              dosageUnit,
              route,
            }}
            onApplyPreset={applyClinicalTemplate}
            onSaveCustomPresets={handleSaveCustomPresetsList}
            onClearActivePreset={() => setActiveTemplateId(null)}
          />

          {/* STEP 2: REASON & CARE */}
          <div className="space-y-4 pt-1">
            <div>
              <label htmlFor="visit-reason" className="block text-xs font-semibold text-zinc-800 mb-1.5">
                Reason for Visit *
              </label>
              <SmartAutocompleteInput
                id="visit-reason"
                domain="reason"
                enableRichFormatting
                localSuggestions={QUICK_REASONS}
                value={reason}
                onValueChange={(val) => {
                  setReason(val);
                  if (errors.reason) setErrors((prev) => ({ ...prev, reason: '' }));
                }}
                placeholder="e.g. Headache and fatigue after recess"
                className="w-full h-10 px-3.5 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 transition-colors"
              />
              {errors.reason && <p className="text-xs text-red-600 mt-1">{errors.reason}</p>}
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {QUICK_REASONS.map((preset) => {
                  const isIncluded = reason
                    .split(',')
                    .map((p) => stripRichFormatting(p).trim().toLowerCase())
                    .includes(preset.toLowerCase());
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        const trimmed = reason.trim();
                        if (!trimmed) {
                          setReason(preset);
                        } else if (!isIncluded) {
                          setReason(`${trimmed}, ${preset}`);
                        }
                        if (errors.reason) setErrors((prev) => ({ ...prev, reason: '' }));
                      }}
                      className={`px-2 py-0.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isIncluded
                          ? 'bg-zinc-900 text-white border border-zinc-900 font-medium'
                          : 'text-zinc-600 hover:text-zinc-950 bg-zinc-100/80 hover:bg-zinc-200/70 border border-transparent'
                      }`}
                    >
                      {isIncluded ? `✓ ${preset}` : `+ ${preset}`}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="visit-action" className="block text-xs font-semibold text-zinc-800 mb-1.5">
                Care Provided *
              </label>
              <SmartAutocompleteInput
                id="visit-action"
                domain="action"
                enableRichFormatting
                localSuggestions={QUICK_ACTIONS}
                value={actionTaken}
                onValueChange={(val) => {
                  setActionTaken(val);
                  if (errors.action_taken) setErrors((prev) => ({ ...prev, action_taken: '' }));
                }}
                placeholder="e.g. Oral ORS 200 ml and 20 mins rest"
                className="w-full h-10 px-3.5 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 transition-colors"
              />
              {errors.action_taken && (
                <p className="text-xs text-red-600 mt-1">{errors.action_taken}</p>
              )}
              {(() => {
                const recommendedSet = getRecommendedActionsForReason(stripRichFormatting(reason));
                const orderedActions = [...QUICK_ACTIONS].sort((a, b) => {
                  const aRec = recommendedSet.has(a) ? 0 : 1;
                  const bRec = recommendedSet.has(b) ? 0 : 1;
                  return aRec - bRec;
                });
                return (
                  <div
                    data-testid="care-provided-chips-bar"
                    className="mt-1.5 flex flex-wrap items-center gap-1.5"
                  >
                    {orderedActions.map((preset) => {
                      const isIncluded = actionTaken
                        .split(',')
                        .map((p) => stripRichFormatting(p).trim().toLowerCase())
                        .includes(preset.toLowerCase());
                      const isRecommended = recommendedSet.has(preset);
                      return (
                        <button
                          key={preset}
                          type="button"
                          data-recommended={isRecommended ? 'true' : undefined}
                          onClick={() => {
                            const trimmed = actionTaken.trim();
                            if (preset === 'NA') {
                              setActionTaken('NA');
                            } else if (!trimmed || trimmed.toUpperCase() === 'NA') {
                              setActionTaken(preset);
                            } else if (!isIncluded) {
                              setActionTaken(`${trimmed}, ${preset}`);
                            }
                            if (errors.action_taken) setErrors((prev) => ({ ...prev, action_taken: '' }));
                          }}
                          className={`px-2 py-0.5 text-xs rounded-md transition-colors text-left cursor-pointer ${
                            isIncluded
                              ? 'bg-zinc-900 text-white border border-zinc-900 font-medium'
                              : isRecommended
                                ? 'bg-teal-50/90 text-teal-950 hover:bg-teal-100/80 border border-teal-300 font-medium'
                                : 'text-zinc-600 hover:text-zinc-950 bg-zinc-100/80 hover:bg-zinc-200/70 border border-transparent'
                          }`}
                        >
                          {isIncluded
                            ? `✓ ${preset}`
                            : isRecommended
                              ? `★ ${preset}`
                              : `+ ${preset}`}
                        </button>
                      );
                    })}
                  </div>
                );
              })()}

              {/* 1-Tap Outcome / Disposition Pass Stamps */}
              <div
                data-testid="visit-outcome-chips-bar"
                className="mt-2.5 pt-2 border-t border-zinc-100 flex flex-wrap items-center gap-1.5"
              >
                <span className="text-xs font-medium text-zinc-500 mr-0.5">
                  Outcome:
                </span>
                {QUICK_OUTCOMES.map((outcome) => {
                  const isIncluded = notes
                    .split('·')
                    .map((p) => stripRichFormatting(p).trim().toLowerCase())
                    .includes(outcome.toLowerCase());
                  return (
                    <button
                      key={outcome}
                      type="button"
                      data-testid={`outcome-chip-${outcome.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`}
                      onClick={() => {
                        const parts = notes
                          .split('·')
                          .map((p) => p.trim())
                          .filter(Boolean);
                        if (isIncluded) {
                          setNotes(
                            parts
                              .filter(
                                (p) => stripRichFormatting(p).trim().toLowerCase() !== outcome.toLowerCase()
                              )
                              .join(' · ')
                          );
                        } else {
                          // Replace other exclusive outcome chips if switching disposition
                          const exclusiveSet = new Set(QUICK_OUTCOMES.map((o) => o.toLowerCase()));
                          const remaining = parts.filter(
                            (p) => !exclusiveSet.has(stripRichFormatting(p).trim().toLowerCase())
                          );
                          setNotes([...remaining, outcome].join(' · '));
                        }
                      }}
                      className={`px-2 py-0.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isIncluded
                          ? outcome === 'Resting in infirmary bed'
                            ? 'bg-amber-700 text-white border border-amber-700 font-medium'
                            : 'bg-teal-800 text-white border border-teal-800 font-medium'
                          : 'text-zinc-600 hover:text-zinc-950 bg-zinc-100/80 hover:bg-zinc-200/70 border border-transparent'
                      }`}
                    >
                      {isIncluded ? `✓ ${outcome}` : `+ ${outcome}`}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* MEDICATION TOGGLE (CONSISTENT TOP-ALIGNED LABEL) */}
            <div>
              <span className="block text-xs font-semibold text-zinc-800 mb-1.5">
                Medicine Given
              </span>
              <div
                role="radiogroup"
                aria-label="Medication status"
                className="grid grid-cols-3 gap-1 p-1 bg-zinc-200/60 rounded-xl"
              >
                <button
                  type="button"
                  onClick={() => setMedicineStatus('none')}
                  className={`px-2 sm:px-3 py-2 text-xs font-medium rounded-lg transition-colors text-center cursor-pointer ${
                    medicineStatus === 'none'
                      ? 'bg-white text-zinc-950 shadow-2xs font-semibold'
                      : 'text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  None Given
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMedicineStatus('given');
                    if (!adminTime && visitDatetime.length >= 16) {
                      setAdminTime(visitDatetime.slice(11, 16));
                    }
                  }}
                  className={`px-2 sm:px-3 py-2 text-xs font-medium rounded-lg transition-colors text-center cursor-pointer ${
                    medicineStatus === 'given'
                      ? 'bg-white text-zinc-950 shadow-2xs font-semibold'
                      : 'text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  Medicine Given
                </button>
                <button
                  type="button"
                  onClick={() => setMedicineStatus('not_recorded')}
                  className={`px-2 sm:px-3 py-2 text-xs font-medium rounded-lg transition-colors text-center cursor-pointer ${
                    medicineStatus === 'not_recorded'
                      ? 'bg-white text-zinc-950 shadow-2xs font-semibold'
                      : 'text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  Not Recorded
                </button>
              </div>

              {/* 1-Tap Always-Ready Quick Medicine Chips (works directly even from None Given) */}
              <div
                data-testid="quick-medicine-chips-bar"
                className="mt-2 flex flex-wrap items-center gap-1.5"
              >
                {MEDICINE_PRESETS.map((med) => {
                  const isSelected =
                    medicineStatus === 'given' &&
                    stripRichFormatting(medicineName).trim().toLowerCase() === med.name.toLowerCase();
                  return (
                    <button
                      key={med.label}
                      type="button"
                      data-testid={`quick-med-chip-${med.label.replace(/\s+/g, '-').toLowerCase()}`}
                      onClick={() => {
                        setMedicineStatus('given');
                        setMedicineName(med.name);
                        setDosage(med.dosage);
                        setDosageUnit(med.unit);
                        setRoute(med.route);
                        setSelectedMedicineId('');
                        if (!adminTime && visitDatetime.length >= 16) {
                          setAdminTime(visitDatetime.slice(11, 16));
                        }
                        if (errors.medicine_name) {
                          setErrors((prev) => ({ ...prev, medicine_name: '' }));
                        }
                      }}
                      className={`px-2 py-0.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isSelected
                          ? 'bg-zinc-900 text-white border border-zinc-900 font-medium'
                          : 'text-zinc-600 hover:text-zinc-950 bg-zinc-100/80 hover:bg-zinc-200/70 border border-transparent'
                      }`}
                    >
                      {isSelected ? `✓ ${med.label}` : `+ ${med.label}`}
                    </button>
                  );
                })}
              </div>

              {medicineStatus === 'given' && (
                <div className="mt-3 p-3.5 sm:p-4 bg-zinc-50/70 border border-zinc-200/80 rounded-xl space-y-3">
                  {/* Inline Allergy Reminder right where medicine is selected */}
                  {selectedStudent && selectedStudentActiveConditions.length > 0 && (
                    <div className="px-3 py-2 bg-amber-50/90 border border-amber-200/90 rounded-lg text-xs text-amber-950 flex items-center gap-2">
                      <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <strong className="font-semibold text-amber-900">
                          Check Allergy / Health Note:
                        </strong>{' '}
                        {selectedStudentActiveConditions.map((c) => c.condition_or_note).join(' · ')}
                      </span>
                    </div>
                  )}

                  {/* Highlighted Stock Deduction Mode (Manual entry by default; opt-in stock link) */}
                  {medicines.length > 0 && (
                    <div
                      data-testid="stock-deduction-box"
                      data-mode={selectedMedicineId ? 'stock' : 'manual'}
                      className={`p-3 rounded-xl border transition-colors duration-200 ${
                        selectedMedicineId
                          ? 'bg-teal-50/50 border-teal-200/90'
                          : 'bg-amber-50/55 border-amber-300/90'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <div className="flex items-center gap-1.5 min-w-0 text-xs">
                          <label
                            htmlFor="medicine-inventory-link"
                            className="font-semibold text-zinc-900 whitespace-nowrap"
                          >
                            Stock Deduction
                          </label>
                          <span aria-hidden="true" className="text-zinc-400">·</span>
                          {selectedMedicineId ? (
                            <span className="inline-flex items-center gap-1 font-medium text-teal-800 truncate">
                              <Package className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                              <span className="truncate">Auto-deducts from stock</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-900 truncate">
                              <Info className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                              <span className="truncate">No stock deducted</span>
                            </span>
                          )}
                        </div>
                        {selectedMedicineId && (
                          <button
                            type="button"
                            data-testid="reset-stock-manual-btn"
                            onClick={() => setSelectedMedicineId('')}
                            className="text-xs font-medium text-teal-800 hover:text-zinc-950 underline underline-offset-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Switch to manual
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-12 sm:grid-cols-6 gap-2.5 items-start">
                        <div className="col-span-8 sm:col-span-4">
                          <CustomSelect
                            id="medicine-inventory-link"
                            ariaLabel="Stock deduction mode or pick from medicines inventory"
                            size="sm"
                            value={selectedMedicineId}
                            triggerClassName={
                              selectedMedicineId
                                ? 'bg-white hover:bg-teal-50/40 border-teal-300/90'
                                : 'bg-white hover:bg-amber-50/40 border-amber-300'
                            }
                            onChange={(medId) => {
                              setSelectedMedicineId(medId);
                              const found = medicines.find((m) => m.medicine_id === medId);
                              if (found) {
                                setMedicineName(
                                  found.form_strength
                                    ? `${found.name} (${found.form_strength})`
                                    : found.name
                                );
                                const inferredUnit = inferDosageUnitFromInventory(
                                  found.unit,
                                  `${found.name} ${found.form_strength || ''}`
                                );
                                const nextUnit = inferredUnit || dosageUnit;
                                if (inferredUnit) {
                                  setDosageUnit(inferredUnit);
                                }
                                setRoute(inferRouteFromInventory(found));
                                const smart = computeSmartStockDeduction({
                                  medicine: found,
                                  dosage,
                                  dosageUnit: nextUnit,
                                });
                                setMedicineQty(smart.qtyString);
                                if (!dosage.trim()) {
                                  setDosage(smart.recommendedDosage);
                                  if (!inferredUnit) {
                                    setDosageUnit(smart.recommendedDosageUnit);
                                  }
                                }
                                if (!adminTime && visitDatetime.length >= 16) {
                                  setAdminTime(visitDatetime.slice(11, 16));
                                }
                                if (errors.medicine_name) {
                                  setErrors((prev) => ({ ...prev, medicine_name: '' }));
                                }
                              }
                            }}
                            options={[
                              { value: '', label: 'Manual entry (no stock deduction)' },
                              ...medicines.map((m) => {
                                const st = getStockStatus(m.current_stock, m.min_stock_alert);
                                const ex = getExpiryStatus(m.expiry_date);
                                const tags: string[] = [];
                                if (ex === 'expired') tags.push('EXPIRED');
                                else if (ex === 'expiring_soon') tags.push('EXP SOON');
                                if (st === 'out') tags.push('OUT OF STOCK');
                                else if (st === 'low') tags.push('LOW');
                                const tagSuffix = tags.length > 0 ? ` [${tags.join(' · ')}]` : '';
                                return {
                                  value: m.medicine_id,
                                  label: `${m.name}${m.form_strength ? ` ${m.form_strength}` : ''} · ${m.current_stock} ${m.unit}${tagSuffix}`,
                                };
                              }),
                            ]}
                            className="w-full"
                          />
                          {selectedMedicineRecord && (() => {
                            const ex = getExpiryStatus(selectedMedicineRecord.expiry_date);
                            const st = getStockStatus(
                              selectedMedicineRecord.current_stock,
                              selectedMedicineRecord.min_stock_alert
                            );
                            if (ex === 'expired') {
                              return (
                                <p className="mt-1.5 text-xs font-medium text-rose-700">
                                  Warning: This batch expired on {selectedMedicineRecord.expiry_date}.
                                </p>
                              );
                            }
                            if (ex === 'expiring_soon') {
                              return (
                                <p className="mt-1.5 text-xs font-medium text-amber-800">
                                  Note: Expiring soon ({selectedMedicineRecord.expiry_date}).
                                </p>
                              );
                            }
                            if (st === 'out') {
                              return (
                                <p className="mt-1.5 text-xs font-medium text-rose-700">
                                  Note: Inventory shows 0 {selectedMedicineRecord.unit} in stock.
                                </p>
                              );
                            }
                            return null;
                          })()}
                          {smartStockMeta?.explanation && (
                            <p
                              data-testid="smart-stock-explanation"
                              className="mt-1.5 text-xs text-teal-900/90 leading-snug"
                            >
                              {smartStockMeta.explanation}
                            </p>
                          )}
                        </div>
                        <div className="col-span-4 sm:col-span-2">
                          <label htmlFor="medicine-deduct-qty" className="sr-only">
                            Qty Used
                          </label>
                          <input
                            id="medicine-deduct-qty"
                            type="text"
                            inputMode="decimal"
                            disabled={!selectedMedicineId}
                            value={selectedMedicineId ? medicineQty : ''}
                            onChange={(e) => setMedicineQty(e.target.value)}
                            placeholder={selectedMedicineId ? 'Qty (0.05 or 1)' : 'Qty (off)'}
                            aria-label="Quantity to deduct from stock"
                            className="w-full h-9 px-2.5 text-xs tabular-nums bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 disabled:bg-white/60 disabled:border-amber-200/80 disabled:text-zinc-400 disabled:cursor-not-allowed"
                          />
                          {selectedMedicineRecord && smartStockMeta && (() => {
                            const parsedDeduct = parseFractionalQuantity(medicineQty) ?? 0;
                            const stockAfter = Math.max(
                              0,
                              roundStockQty(selectedMedicineRecord.current_stock - parsedDeduct)
                            );
                            return (
                              <div className="mt-1.5 space-y-1">
                                <div className="flex flex-wrap items-center gap-1">
                                  {smartStockMeta.quickChips.map((q) => {
                                    const isActive = parsedDeduct === Number(q.qty);
                                    return (
                                      <button
                                        key={q.label}
                                        type="button"
                                        onClick={() => {
                                          setMedicineQty(q.qty);
                                          if (q.dose !== undefined) {
                                            setDosage(q.dose);
                                          }
                                          if (q.unit !== undefined) {
                                            setDosageUnit(q.unit);
                                          }
                                        }}
                                        className={`px-1.5 py-0.5 text-[11px] tabular-nums rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                                          isActive
                                            ? 'bg-zinc-900 border-zinc-900 text-white font-semibold'
                                            : 'bg-white border-zinc-200/90 text-zinc-600 hover:bg-zinc-100'
                                        }`}
                                        title={q.title}
                                      >
                                        {q.label}
                                      </button>
                                    );
                                  })}
                                </div>
                                <p
                                  data-testid="stock-after-preview"
                                  className="text-xs tabular-nums font-medium text-teal-800 truncate"
                                >
                                  {parsedDeduct > 0
                                    ? `Stock: ${selectedMedicineRecord.current_stock} → ${stockAfter} ${selectedMedicineRecord.unit}`
                                    : `No deduction · ${selectedMedicineRecord.current_stock} ${selectedMedicineRecord.unit}`}
                                </p>
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      {!selectedMedicineId && (
                        <p className="mt-2 text-xs text-amber-900/90 leading-snug">
                          Stock will not be deducted automatically. Select an inventory item above only if you want to deduct stock.
                        </p>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 sm:gap-3">
                    <div className="col-span-2 sm:col-span-3">
                      <label htmlFor="medicine-name" className="block text-xs text-zinc-600 mb-1">
                        Medicine Name *
                      </label>
                      <SmartAutocompleteInput
                        id="medicine-name"
                        domain="medicine"
                        enableRichFormatting
                        value={medicineName}
                        onValueChange={(val) => {
                          setMedicineName(val);
                          if (errors.medicine_name) {
                            setErrors((prev) => ({ ...prev, medicine_name: '' }));
                          }
                        }}
                        placeholder="e.g. Paracetamol, ORS"
                        className="w-full h-9 px-3 text-xs bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                      />
                      {errors.medicine_name && (
                        <p className="text-xs text-red-600 mt-1">{errors.medicine_name}</p>
                      )}
                    </div>
                    <div className="col-span-1 sm:col-span-1">
                      <label htmlFor="medicine-dosage" className="block text-xs text-zinc-600 mb-1">
                        Dose
                      </label>
                      <input
                        id="medicine-dosage"
                        type="text"
                        value={dosage}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDosage(val);
                          if (selectedMedicineRecord) {
                            const smart = computeSmartStockDeduction({
                              medicine: selectedMedicineRecord,
                              dosage: val,
                              dosageUnit,
                            });
                            setMedicineQty(smart.qtyString);
                          }
                        }}
                        placeholder="1/2 or 5"
                        className="w-full h-9 px-2.5 text-xs tabular-nums bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                    <div className="col-span-1 sm:col-span-2">
                      <label htmlFor="medicine-unit" className="block text-xs text-zinc-600 mb-1">
                        Unit
                      </label>
                      <CustomSelect
                        id="medicine-unit"
                        ariaLabel="Medicine dosage unit"
                        size="sm"
                        value={dosageUnit}
                        onChange={(unitVal) => {
                          setDosageUnit(unitVal);
                          if (selectedMedicineRecord) {
                            const smart = computeSmartStockDeduction({
                              medicine: selectedMedicineRecord,
                              dosage,
                              dosageUnit: unitVal,
                            });
                            setMedicineQty(smart.qtyString);
                          }
                        }}
                        options={[
                          { value: 'ml', label: 'ml' },
                          { value: 'mg', label: 'mg' },
                          { value: 'g', label: 'g' },
                          { value: 'tablet', label: 'tablet(s)' },
                          { value: 'sachet', label: 'sachet(s)' },
                          { value: 'drops', label: 'drops' },
                          { value: 'application', label: 'topical' },
                        ]}
                        className="w-full"
                      />
                    </div>
                    <div className="col-span-1 sm:col-span-3">
                      <label htmlFor="medicine-route" className="block text-xs text-zinc-600 mb-1">
                        Route
                      </label>
                      <CustomSelect
                        id="medicine-route"
                        ariaLabel="Medicine administration route"
                        size="sm"
                        value={route}
                        onChange={setRoute}
                        options={[
                          { value: 'Oral', label: 'Oral' },
                          { value: 'Topical / Cutaneous', label: 'Topical / Cutaneous' },
                          { value: 'Inhalation', label: 'Inhalation' },
                          { value: 'Ophthalmic (Eye Drops)', label: 'Eye Drops' },
                        ]}
                        className="w-full"
                      />
                    </div>
                    <div className="col-span-1 sm:col-span-3">
                      <label htmlFor="medicine-time" className="block text-xs text-zinc-600 mb-1">
                        Time Given
                      </label>
                      <input
                        id="medicine-time"
                        type="text"
                        value={adminTime}
                        onChange={(e) => setAdminTime(e.target.value)}
                        placeholder="10:15 AM"
                        className="w-full h-9 px-3 text-xs tabular-nums bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* OPTIONAL INFIRMARY ITEM USED (BANDAGE, GAUZE, ICE PACK, ETC.) */}
            {items.length > 0 && (
              <div className="pt-3 border-t border-zinc-100 grid grid-cols-12 sm:grid-cols-6 gap-2.5 sm:gap-3">
                <div className="col-span-8 sm:col-span-4">
                  <label htmlFor="visit-item-used" className="block text-xs text-zinc-500 mb-1 truncate">
                    Supplies Used (auto-deducts)
                  </label>
                  <CustomSelect
                    id="visit-item-used"
                    ariaLabel="Infirmary item used"
                    size="sm"
                    value={selectedItemId}
                    onChange={setSelectedItemId}
                    options={[
                      { value: '', label: 'None used' },
                      ...items.map((it) => ({
                        value: it.item_id,
                        label: `${it.name} · ${it.current_stock} ${it.unit}`,
                      })),
                    ]}
                    className="w-full"
                  />
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <label htmlFor="visit-item-qty" className="block text-xs text-zinc-500 mb-1 truncate">
                    Qty
                  </label>
                  <input
                    id="visit-item-qty"
                    type="number"
                    min="0"
                    step="any"
                    disabled={!selectedItemId}
                    value={itemQty}
                    onChange={(e) => setItemQty(e.target.value)}
                    className="w-full h-9 px-2.5 text-xs tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-lg focus:bg-white focus:outline-none focus:border-zinc-900 disabled:opacity-50"
                  />
                  {selectedItemRecord && (
                    <p className="text-xs tabular-nums text-teal-700 mt-1 truncate">
                      In stock: {selectedItemRecord.current_stock} {selectedItemRecord.unit}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* COLLAPSIBLE SUPPORTING FIELDS: OBSERVATIONS, TIME + SHIFT, RECORDED BY & NOTES */}
            <div className="pt-3 border-t border-zinc-100">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-zinc-50/80 border border-zinc-200/80">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs min-w-0">
                  <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <span className="tabular-nums font-medium text-zinc-800">
                    {extractDatePart(visitDatetime)} · {formatTimeFromDatetime(visitDatetime)}
                  </span>
                  <span aria-hidden="true" className="text-zinc-300">·</span>
                  <span
                    className={`font-semibold ${
                      effectiveShiftPeriod === 'night' ? 'text-indigo-700' : 'text-teal-700'
                    }`}
                  >
                    {formatShiftPeriodLabel(effectiveShiftPeriod, true)}
                  </span>
                  <span aria-hidden="true" className="text-zinc-300">·</span>
                  <span className="text-zinc-600 truncate max-w-[180px]">
                    {stripRichFormatting(recordedBy).trim() || activeNurseName || DEFAULT_STAFF_NAME}
                  </span>
                  {(stripRichFormatting(observations).trim() || stripRichFormatting(notes).trim()) && !showMoreDetails && (
                    <>
                      <span aria-hidden="true" className="text-zinc-300">·</span>
                      <span className="text-teal-700 font-medium truncate max-w-[200px]">
                        {[
                          stripRichFormatting(observations).trim()
                            ? `Obs: ${stripRichFormatting(observations).trim()}`
                            : '',
                          stripRichFormatting(notes).trim()
                            ? `Note: ${stripRichFormatting(notes).trim()}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  data-testid="toggle-visit-more-details"
                  aria-expanded={showMoreDetails}
                  onClick={() => setShowMoreDetails((v) => !v)}
                  className="text-xs font-semibold text-zinc-700 hover:text-zinc-950 bg-white border border-zinc-200/90 hover:bg-zinc-100 px-2.5 py-1 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>{showMoreDetails ? 'Hide details' : '+ Observations, Time & Notes'}</span>
                  {showMoreDetails ? (
                    <ChevronUp className="w-3.5 h-3.5 text-zinc-500" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-500" />
                  )}
                </button>
              </div>

              {showMoreDetails && (
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3.5 p-3.5 rounded-xl bg-zinc-50/40 border border-zinc-200/70">
                  <div>
                    <label htmlFor="visit-observations" className="block text-xs text-zinc-600 mb-1">
                      Observations
                    </label>
                    <SmartAutocompleteInput
                      id="visit-observations"
                      domain="observation"
                      enableRichFormatting
                      value={observations}
                      onValueChange={setObservations}
                      placeholder="Temperature, pulse, or physical findings..."
                      className="w-full h-9 px-3 text-xs bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                    />
                  </div>

                  <div>
                    <label htmlFor="visit-datetime" className="block text-xs text-zinc-600 mb-1">
                      Visit Date &amp; Time *
                    </label>
                    <input
                      id="visit-datetime"
                      type="datetime-local"
                      value={visitDatetime}
                      onChange={(e) => setVisitDatetime(e.target.value)}
                      className="w-full h-9 px-3 text-xs tabular-nums bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                    />
                  </div>

                  <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-zinc-200/80">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-medium text-zinc-600">Shift:</span>
                      <span
                        className={`font-semibold ${
                          effectiveShiftPeriod === 'night' ? 'text-indigo-700' : 'text-teal-700'
                        }`}
                      >
                        {formatShiftPeriodLabel(effectiveShiftPeriod, true)}
                      </span>
                      <span className="text-zinc-400 tabular-nums hidden sm:inline">
                        ({formatHHMMTo12h(settings.school_hours_start)} – {formatHHMMTo12h(settings.school_hours_end)})
                      </span>
                    </div>
                    <div
                      role="group"
                      aria-label="Visit shift period"
                      className="inline-flex items-center gap-1 p-0.5 bg-zinc-200/60 rounded-lg shrink-0"
                    >
                      {(
                        [
                          { key: 'auto', mobileLabel: 'Auto', label: 'Auto' },
                          { key: 'school_hours', mobileLabel: 'School', label: 'School Hours' },
                          { key: 'night', mobileLabel: 'Night', label: 'Night' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setShiftMode(opt.key)}
                          className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap text-center cursor-pointer ${
                            shiftMode === opt.key
                              ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                              : 'text-zinc-600 hover:text-zinc-950'
                          }`}
                        >
                          <span className="sm:hidden">{opt.mobileLabel}</span>
                          <span className="hidden sm:inline">{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="visit-notes" className="block text-xs text-zinc-600 mb-1">
                      Note for Teacher / Parent
                    </label>
                    <SmartAutocompleteInput
                      id="visit-notes"
                      domain="notes"
                      enableRichFormatting
                      value={notes}
                      onValueChange={setNotes}
                      placeholder="Optional note..."
                      className="w-full h-9 px-3 text-xs bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                    />
                  </div>

                  <div>
                    <label htmlFor="visit-recorded-by" className="block text-xs text-zinc-600 mb-1">
                      Recorded By
                    </label>
                    <SmartAutocompleteInput
                      id="visit-recorded-by"
                      domain="staff"
                      enableRichFormatting
                      value={recordedBy}
                      onValueChange={setRecordedBy}
                      placeholder="Nurse or staff name..."
                      className="w-full h-9 px-3 text-xs bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* SUBMIT BAR (DESKTOP ONLY) */}
          <div className="hidden sm:flex pt-2 items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={resetFormForNextVisit}
              className="h-11 px-3.5 text-xs font-medium text-zinc-500 hover:text-zinc-950 bg-transparent rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              Clear
            </button>
            <button
              type="button"
              data-testid="save-and-next-visit-btn"
              disabled={isSubmitting}
              onClick={() => void submitVisitForm(true)}
              className="h-11 px-4 text-xs font-semibold text-zinc-800 hover:text-zinc-950 bg-zinc-100 hover:bg-zinc-200/80 border border-zinc-200/90 rounded-xl disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Save &amp; Next Student
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="h-11 px-5 text-xs font-semibold text-white bg-zinc-900 rounded-xl hover:bg-zinc-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-2"
            >
              <span>{isSubmitting ? 'Saving...' : 'Save Visit'}</span>
              {!isSubmitting && (
                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-medium text-zinc-300 bg-zinc-800 border border-zinc-700 rounded-md">
                  Ctrl ↵
                </kbd>
              )}
            </button>
          </div>

          {/* MOBILE STICKY SAVE BAR (MOBILE ONLY - DOCKED AT BOTTOM) */}
          <div className="sm:hidden fixed bottom-0 left-0 right-0 z-40 chrome-sticky bg-white/98 border-t border-zinc-200/90 px-3.5 py-3 shadow-[0_-4px_20px_rgba(0,0,0,0.08)] flex items-center gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
            <button
              type="button"
              onClick={resetFormForNextVisit}
              className="h-10 px-3 text-xs font-semibold text-zinc-600 bg-zinc-100 rounded-xl active:bg-zinc-200 shrink-0"
            >
              Clear
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => void submitVisitForm(true)}
              className="h-10 px-3 text-xs font-semibold text-zinc-800 bg-zinc-100 border border-zinc-200/90 rounded-xl active:bg-zinc-200 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Save &amp; Next
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 h-10 px-3.5 text-xs font-semibold text-white bg-zinc-900 rounded-xl active:bg-zinc-800 disabled:opacity-50 flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Check className="w-4 h-4 stroke-[2.5]" />
              <span>{isSubmitting ? 'Saving...' : 'Save Visit'}</span>
            </button>
          </div>
        </form>

        {/* RIGHT COLUMN (5 COLS): STICKY STUDENT HEALTH CONTEXT SIDEBAR */}
        <aside className="lg:col-span-5 lg:sticky lg:top-20 lg:self-start space-y-5">
          {selectedStudent ? (
            <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-zinc-100">
                <div>
                  <h3 className="text-base font-semibold text-zinc-950 font-display">
                    {formatStudentName(selectedStudent.full_name) || selectedStudent.full_name}
                  </h3>
                  <p className="text-xs text-zinc-500 mt-0.5 tabular-nums">
                    {selectedStudent.section} · Roll {selectedStudent.roll_number}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenStudentProfile(selectedStudent.student_id)}
                  className="px-2.5 py-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 bg-zinc-100/80 hover:bg-zinc-200/70 rounded-lg transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Full Profile
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {/* 1. Allergies & Medical Conditions */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-zinc-950">
                  Medical Conditions &amp; Allergies
                </div>
                {selectedStudentConditions.length === 0 ? (
                  <p className="text-xs text-zinc-500">
                    No pre-existing conditions or medication allergies on file.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedStudentConditions.map((cond) => (
                      <div
                        key={cond.health_record_id}
                        className="p-3 bg-amber-50/70 border border-amber-200/70 rounded-xl text-xs text-amber-950 space-y-0.5"
                      >
                        <p className="font-medium">{cond.condition_or_note}</p>
                        <p className="text-xs text-amber-700 tabular-nums">
                          Status: {cond.status} · Reviewed {cond.last_reviewed}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 2. Latest Height, Weight & BMI */}
              <div className="space-y-1.5 pt-3.5 border-t border-zinc-100">
                <div className="text-xs font-semibold text-zinc-950">
                  Height, Weight &amp; BMI
                </div>
                {selectedStudentLatestMeas ? (() => {
                  const bmi = computeStudentBmiSummary(
                    selectedStudentLatestMeas.height_cm,
                    selectedStudentLatestMeas.weight_kg
                  );
                  return (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="font-semibold text-zinc-950">
                          {selectedStudentLatestMeas.height_cm} cm · {selectedStudentLatestMeas.weight_kg} kg
                          {bmi ? ` · BMI ${bmi.bmi}` : ''}
                        </span>
                        <span className="text-xs text-zinc-400">
                          {selectedStudentLatestMeas.measurement_date}
                        </span>
                      </div>
                      {bmi && (
                        <div
                          className={`text-xs ${
                            bmi.tone === 'teal' ? 'text-teal-700' : 'text-amber-700'
                          }`}
                        >
                          {bmi.note}
                        </div>
                      )}
                    </div>
                  );
                })() : (
                  <p className="text-xs text-zinc-500">
                    Height and weight not recorded yet.
                  </p>
                )}
              </div>

              {/* 3. Past Infirmary Visits for This Student */}
              <div className="space-y-2.5 pt-3.5 border-t border-zinc-100">
                <div className="text-xs font-semibold text-zinc-950 tabular-nums">
                  Previous Visits ({selectedStudentVisits.length})
                </div>

                {selectedStudentVisits.length === 0 ? (
                  <p className="text-xs text-zinc-500">
                    First infirmary visit for {formatStudentName(selectedStudent.full_name) || selectedStudent.full_name}.
                  </p>
                ) : (
                  <div className="divide-y divide-zinc-100 border border-zinc-200/80 rounded-xl overflow-hidden">
                    {selectedStudentVisits.slice(0, 4).map((v) => (
                      <div key={v.visit_id} className="p-3 bg-white space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="tabular-nums text-xs text-zinc-400">
                            <span>{extractDatePart(v.visit_datetime)}</span>
                            <span aria-hidden="true" className="mx-1">·</span>
                            <span>{formatTimeFromDatetime(v.visit_datetime)}</span>
                          </div>
                          <button
                            type="button"
                            data-testid="repeat-past-visit-btn"
                            onClick={() => handleRepeatPastVisit(v)}
                            className="h-6 px-2 rounded-md text-xs font-medium text-zinc-700 hover:text-zinc-950 bg-zinc-100 hover:bg-zinc-200/80 transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                            title="Copy reason, care, and medicine from this past visit"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Repeat</span>
                          </button>
                        </div>
                        <p className="font-medium text-zinc-950">
                          <FormattedClinicalText text={v.reason} />
                        </p>
                        <p className="text-zinc-500">
                          <FormattedClinicalText text={formatMedicineDisplay(v)} />
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="hidden lg:block bg-white border border-zinc-200/80 rounded-2xl p-6 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-950 font-display">
                  Quick Select Students
                </h3>
                <p className="text-xs text-zinc-500 mt-1">
                  Students with active health notes or recent infirmary visits.
                </p>
              </div>

              <div className="divide-y divide-zinc-100 border border-zinc-200/80 rounded-xl overflow-hidden">
                {clinicalPriorityStudents.map(({ student: stu, badge, detail, isAlert }) => (
                  <button
                    key={stu.student_id}
                    type="button"
                    onClick={() => handleSelectStudent(stu)}
                    className="w-full p-3.5 text-left hover:bg-zinc-50 transition-colors flex items-start justify-between gap-3 text-xs cursor-pointer"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <span className="w-7 h-7 rounded-lg bg-zinc-100 text-zinc-600 tabular-nums text-xs font-medium flex items-center justify-center shrink-0">
                        {stu.roll_number}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-zinc-950 truncate">
                            {formatStudentName(stu.full_name) || stu.full_name}
                          </span>
                          <span
                            className={`text-xs shrink-0 ${
                              isAlert
                                ? 'text-amber-700 font-medium'
                                : 'text-zinc-400'
                            }`}
                          >
                            · {badge}
                          </span>
                        </div>
                        <p className="text-xs text-zinc-500 truncate mt-0.5">
                          {detail}
                        </p>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};

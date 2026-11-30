import React, { useState, useMemo, useDeferredValue, useEffect } from 'react';
import {
  Search,
  Check,
  CheckSquare,
  Square,
  AlertCircle,
  Clock,
  X,
  Users,
  Pill,
  Package,
  RotateCcw,
  ClipboardList,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Info,
} from 'lucide-react';
import {
  searchStudents,
  classifyVisitShift,
  formatShiftPeriodLabel,
  formatHHMMTo12h,
  parseFractionalQuantity,
  formatStudentName,
  getStockStatus,
  getExpiryStatus,
  DEFAULT_INFIRMARY_SETTINGS,
  type StudentRecord,
  type HealthProfileRecord,
  type MedicineStatus,
  type VisitShiftPeriod,
  type MedicineInventoryRecord,
  type ItemInventoryRecord,
  type InfirmarySettings,
  type VisitPresetRecord,
} from '../utils/nurseLogic';
import { getNowLocalDatetimeString, DEFAULT_STAFF_NAME } from '../utils/seedData';
import { CustomSelect } from './CustomSelect';
import { QuickVisitPresetsBar } from './QuickVisitPresetsBar';
import { SmartAutocompleteInput } from './SmartAutocomplete';
import { FormattedClinicalText } from './FormattedClinicalText';
import { stripRichFormatting } from '../utils/richText';
import {
  computeSmartStockDeduction,
  inferDosageUnitFromInventory,
  roundStockQty,
} from '../utils/medicineStockMath';

export interface BulkVisitPayload {
  studentIds: string[];
  template: {
    visit_datetime: string;
    shift_period: VisitShiftPeriod;
    shift_overridden: boolean;
    reason: string;
    observations: string;
    action_taken: string;
    medicine_status: MedicineStatus;
    medicine_name: string;
    medicine_id?: string;
    medicine_qty?: number;
    item_id?: string;
    item_name?: string;
    item_qty?: number;
    dosage: string;
    dosage_unit: string;
    route: string;
    administration_time: string;
    notes: string;
    recorded_by: string;
  };
}

export interface BulkVisitResult {
  count: number;
  totalMedDeducted: number;
  totalItemDeducted: number;
}

interface BulkVisitPanelProps {
  students: StudentRecord[];
  availableClasses: string[];
  visitedTodayStudentIds: Set<string>;
  healthProfiles?: HealthProfileRecord[];
  medicines: MedicineInventoryRecord[];
  items: ItemInventoryRecord[];
  settings?: InfirmarySettings;
  customVisitPresets?: VisitPresetRecord[];
  activeNurseName: string;
  onSaveBulkVisits: (payload: BulkVisitPayload) => Promise<BulkVisitResult>;
  onSaveVisitPresets?: (presets: VisitPresetRecord[]) => Promise<void>;
  onViewTodaysVisits: () => void;
  onClose?: () => void;
}

const BULK_QUICK_REASONS = [
  'Cold',
  'Cough',
  'Fever / Sore Throat',
  'Headache / Fatigue',
  'Stomach Ache',
  'Swelling',
  'Allergic Sneezing',
  'Playground Scrape',
  'Skin problem',
  'Eye problem',
  'Ear problem',
];

const BULK_QUICK_ACTIONS = [
  'Steam inhalation',
  'Cold ice pack compression',
  'Oral hydration (ORS 200 ml) & 20 mins rest',
  'Temperature checked; cold sponging & observation',
  'Cleaned wound with saline & applied sterile dressing',
  'Skin inspection done',
  'Eye inspection done',
  'Ear inspection done',
  'Parent informed via school office',
  'NA',
];

function inferRouteFromInventory(med: Pick<MedicineInventoryRecord, 'name' | 'form_strength' | 'unit' | 'category'>): string {
  const text = `${med.name || ''} ${med.form_strength || ''} ${med.unit || ''} ${med.category || ''}`.toLowerCase();
  if (/ear\s*drop|otic/.test(text)) return 'Otic (Ear)';
  if (/eye\s*drop|ophthalmic/.test(text)) return 'Ophthalmic (Eye)';
  if (/inhal|steam|nebul|respule|rotacap/.test(text)) return 'Inhalation / Steam';
  if (
    (/oint|cream|lotion|topical|antiseptic|povidone|betadine|soframycin|calamine|burnol|bandage|gauze/.test(text) ||
      /tube|apply/.test(String(med.unit || '').toLowerCase())) &&
    !/antacid|digene|syrup|tablet|oral/.test(text)
  ) {
    return 'Topical / Cutaneous';
  }
  return 'Oral';
}

export const BulkVisitPanel: React.FC<BulkVisitPanelProps> = ({
  students,
  availableClasses,
  visitedTodayStudentIds,
  healthProfiles = [],
  medicines,
  items,
  settings = DEFAULT_INFIRMARY_SETTINGS,
  customVisitPresets,
  activeNurseName,
  onSaveBulkVisits,
  onSaveVisitPresets,
  onViewTodaysVisits,
  onClose,
}) => {
  // Step 1: Shared Problem & Care
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [actionTaken, setActionTaken] = useState('');
  const [showOptionalDetails, setShowOptionalDetails] = useState(false);
  const [visitDatetime, setVisitDatetime] = useState(getNowLocalDatetimeString);
  const [shiftMode, setShiftMode] = useState<'auto' | VisitShiftPeriod>('auto');
  const [observations, setObservations] = useState('');
  const [notes, setNotes] = useState('');
  const [recordedBy, setRecordedBy] = useState(activeNurseName || DEFAULT_STAFF_NAME);

  useEffect(() => {
    if (activeNurseName) {
      setRecordedBy((prev) => (!prev || prev === DEFAULT_STAFF_NAME ? activeNurseName : prev));
    }
  }, [activeNurseName]);

  const resolvedCustomPresets = useMemo(
    () => customVisitPresets ?? settings.custom_visit_presets ?? [],
    [customVisitPresets, settings.custom_visit_presets]
  );

  // Step 2: Multi-Student Selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [studentSearch, setStudentSearch] = useState('');
  const deferredSearch = useDeferredValue(studentSearch);
  const [sectionFilter, setSectionFilter] = useState('ALL');
  const [showSelectedPreview, setShowSelectedPreview] = useState(false);

  // Step 3: Shared Medicine & Infirmary Item
  const [medicineStatus, setMedicineStatus] = useState<MedicineStatus>('none');
  const [selectedMedicineId, setSelectedMedicineId] = useState('');
  const [medicineName, setMedicineName] = useState('');
  const [medicineQty, setMedicineQty] = useState('1');
  const [dosage, setDosage] = useState('');
  const [dosageUnit, setDosageUnit] = useState('tablet');
  const [route, setRoute] = useState('Oral');
  const [adminTime, setAdminTime] = useState('');

  const [selectedItemId, setSelectedItemId] = useState('');
  const [itemQty, setItemQty] = useState('1');

  // Submission & Feedback
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [savedSummary, setSavedSummary] = useState<{
    count: number;
    reason: string;
    medicineLabel: string;
    totalMedDeducted: number;
    medUnit: string;
    totalItemDeducted: number;
    itemName: string;
    itemUnit: string;
  } | null>(null);

  const autoShiftPeriod = useMemo(
    () => classifyVisitShift(visitDatetime, settings),
    [visitDatetime, settings]
  );
  const effectiveShiftPeriod: VisitShiftPeriod =
    shiftMode === 'auto' ? autoShiftPeriod : shiftMode;

  const filteredStudents = useMemo(
    () => searchStudents(students, deferredSearch, sectionFilter),
    [students, deferredSearch, sectionFilter]
  );

  const studentById = useMemo(
    () => new Map(students.map((s) => [s.student_id, s])),
    [students]
  );

  const activeConditionsByStudentId = useMemo(() => {
    const map = new Map<string, HealthProfileRecord[]>();
    for (const h of healthProfiles) {
      if (h.status === 'Resolved') continue;
      const list = map.get(h.student_id) || [];
      list.push(h);
      map.set(h.student_id, list);
    }
    return map;
  }, [healthProfiles]);

  const selectedStudentsList = useMemo(() => {
    const arr: StudentRecord[] = [];
    for (const id of selectedIds) {
      const stu = studentById.get(id);
      if (stu) arr.push(stu);
    }
    return arr;
  }, [selectedIds, studentById]);

  const selectedStudentsWithHealthAlerts = useMemo(() => {
    const alerts: Array<{ student: StudentRecord; notes: string }> = [];
    for (const stu of selectedStudentsList) {
      const conds = activeConditionsByStudentId.get(stu.student_id);
      if (conds && conds.length > 0) {
        alerts.push({
          student: stu,
          notes: conds.map((c) => c.condition_or_note).join(', '),
        });
      }
    }
    return alerts;
  }, [selectedStudentsList, activeConditionsByStudentId]);

  const allShownSelected = useMemo(() => {
    if (filteredStudents.length === 0) return false;
    return filteredStudents.every((s) => selectedIds.has(s.student_id));
  }, [filteredStudents, selectedIds]);

  const shownSelectedCount = useMemo(
    () => filteredStudents.filter((s) => selectedIds.has(s.student_id)).length,
    [filteredStudents, selectedIds]
  );

  const selectedMedicineRecord = useMemo(
    () => medicines.find((m) => m.medicine_id === selectedMedicineId) || null,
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
    () => items.find((it) => it.item_id === selectedItemId) || null,
    [items, selectedItemId]
  );

  const parsedMedQtyPerStudent = parseFractionalQuantity(medicineQty) ?? 0;
  const parsedItemQtyPerStudent = parseFractionalQuantity(itemQty) ?? 0;

  const totalMedToDeduct =
    medicineStatus === 'given' && selectedMedicineRecord && parsedMedQtyPerStudent > 0
      ? roundStockQty(parsedMedQtyPerStudent * selectedIds.size)
      : 0;

  const totalItemToDeduct =
    selectedItemRecord && parsedItemQtyPerStudent > 0
      ? roundStockQty(parsedItemQtyPerStudent * selectedIds.size)
      : 0;

  const toggleStudent = (studentId: string) => {
    setErrorMessage(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) {
        next.delete(studentId);
      } else {
        next.add(studentId);
      }
      return next;
    });
  };

  const toggleSelectAllShown = () => {
    setErrorMessage(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allShownSelected) {
        for (const stu of filteredStudents) {
          next.delete(stu.student_id);
        }
      } else {
        for (const stu of filteredStudents) {
          next.add(stu.student_id);
        }
      }
      return next;
    });
  };

  const clearAllSelected = () => {
    setSelectedIds(new Set());
    setShowSelectedPreview(false);
  };

  const mapPresetRouteToBulkOption = (r: string): string => {
    const clean = String(r || '').trim();
    if (/otic|ear/i.test(clean)) return 'Otic (Ear)';
    if (/ophthalmic|eye/i.test(clean)) return 'Ophthalmic (Eye)';
    if (/inhal|steam/i.test(clean)) return 'Inhalation / Steam';
    if (/topical|cutaneous/i.test(clean)) return 'Topical / Cutaneous';
    return 'Oral';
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
      setRoute(mapPresetRouteToBulkOption(tpl.route));
      if (!adminTime && visitDatetime.length >= 16) {
        setAdminTime(visitDatetime.slice(11, 16));
      }
    } else {
      setMedicineName('');
      setDosage('');
    }
    setErrorMessage(null);
  };

  const handleSaveCustomPresetsList = async (nextPresets: VisitPresetRecord[]) => {
    if (!onSaveVisitPresets) {
      throw new Error('Preset saving is unavailable right now.');
    }
    await onSaveVisitPresets(nextPresets);
  };

  const handleResetBatch = () => {
    setSavedSummary(null);
    setActiveTemplateId(null);
    setSelectedIds(new Set());
    setReason('');
    setActionTaken('');
    setObservations('');
    setNotes('');
    setMedicineStatus('none');
    setSelectedMedicineId('');
    setMedicineName('');
    setMedicineQty('1');
    setDosage('');
    setDosageUnit('tablet');
    setRoute('Oral');
    setAdminTime('');
    setSelectedItemId('');
    setItemQty('1');
    setVisitDatetime(getNowLocalDatetimeString());
    setShiftMode('auto');
    setErrorMessage(null);
  };

  const submitBulkVisit = async () => {
    if (isSubmitting) return;
    setErrorMessage(null);

    if (!stripRichFormatting(reason).trim()) {
      setErrorMessage('Please select or type the problem / reason for visit.');
      return;
    }
    if (!stripRichFormatting(actionTaken).trim()) {
      setErrorMessage('Please select or type the care provided (or tap NA).');
      return;
    }
    if (selectedIds.size === 0) {
      setErrorMessage('Please select at least one student.');
      return;
    }
    if (medicineStatus === 'given' && !stripRichFormatting(medicineName).trim()) {
      setErrorMessage('Please choose or enter a medicine name when Medicine Given is selected.');
      return;
    }
    if (medicineStatus === 'given' && selectedMedicineRecord) {
      const parsed = parseFractionalQuantity(medicineQty);
      if (parsed === null || parsed < 0) {
        setErrorMessage('Enter a valid medicine quantity per student (e.g. 0, 0.05, 0.5, or 1).');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const parsedMed =
        medicineStatus === 'given' && selectedMedicineRecord
          ? parseFractionalQuantity(medicineQty)
          : null;
      const medQtyNum =
        parsedMed !== null && parsedMed > 0 ? parsedMed : undefined;
      const parsedItem = selectedItemRecord ? parseFractionalQuantity(itemQty) : null;
      const itemQtyNum =
        parsedItem !== null && parsedItem > 0 ? parsedItem : undefined;

      const result = await onSaveBulkVisits({
        studentIds: Array.from(selectedIds),
        template: {
          visit_datetime: visitDatetime,
          shift_period: effectiveShiftPeriod,
          shift_overridden: shiftMode !== 'auto',
          reason: reason.trim(),
          observations: observations.trim(),
          action_taken: actionTaken.trim(),
          medicine_status: medicineStatus,
          medicine_name:
            medicineStatus === 'given' ? medicineName.trim() : '',
          medicine_id:
            medicineStatus === 'given' && selectedMedicineRecord
              ? selectedMedicineRecord.medicine_id
              : undefined,
          medicine_qty: medQtyNum,
          item_id: selectedItemRecord ? selectedItemRecord.item_id : undefined,
          item_name: selectedItemRecord ? selectedItemRecord.name : undefined,
          item_qty: itemQtyNum,
          dosage: medicineStatus === 'given' ? dosage.trim() : '',
          dosage_unit: medicineStatus === 'given' ? dosageUnit.trim() : '',
          route: medicineStatus === 'given' ? route.trim() : '',
          administration_time: medicineStatus === 'given' ? adminTime.trim() : '',
          notes: notes.trim(),
          recorded_by:
            (stripRichFormatting(recordedBy).trim() ? recordedBy.trim() : '') ||
            activeNurseName ||
            DEFAULT_STAFF_NAME,
        },
      });

      setSavedSummary({
        count: result.count,
        reason: reason.trim(),
        medicineLabel:
          medicineStatus === 'given'
            ? `${medicineName.trim()}${dosage ? ` (${dosage} ${dosageUnit})` : ''}`
            : medicineStatus === 'not_recorded'
              ? 'Not recorded'
              : 'No medicine given',
        totalMedDeducted: result.totalMedDeducted,
        medUnit: selectedMedicineRecord?.unit || '',
        totalItemDeducted: result.totalItemDeducted,
        itemName: selectedItemRecord?.name || '',
        itemUnit: selectedItemRecord?.unit || '',
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : 'Could not save bulk visits. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitBulkVisit();
  };

  if (savedSummary) {
    return (
      <div
        data-testid="bulk-visit-save-confirmation"
        className="bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-8 text-center space-y-4"
      >
        <div className="w-12 h-12 rounded-2xl bg-zinc-100 text-zinc-900 flex items-center justify-center mx-auto">
          <Check className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h3 className="text-lg sm:text-xl font-semibold text-zinc-950 font-display">
            {savedSummary.count} {savedSummary.count === 1 ? 'visit' : 'visits'} recorded!
          </h3>
          <p className="text-xs sm:text-sm text-zinc-600">
            <span className="font-semibold text-zinc-800">
              <FormattedClinicalText text={savedSummary.reason} />
            </span>{' '}
            ·{' '}
            <span>
              <FormattedClinicalText text={savedSummary.medicineLabel} />
            </span>
          </p>
        </div>

        {(savedSummary.totalMedDeducted > 0 || savedSummary.totalItemDeducted > 0) && (
          <div className="inline-flex flex-wrap items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-zinc-50 border border-zinc-200/80 text-xs text-zinc-700">
            {savedSummary.totalMedDeducted > 0 && (
              <span>
                Stock deducted:{' '}
                <strong className="tabular-nums text-zinc-900">
                  -{savedSummary.totalMedDeducted} {savedSummary.medUnit}
                </strong>
              </span>
            )}
            {savedSummary.totalItemDeducted > 0 && (
              <span>
                Item used:{' '}
                <strong className="tabular-nums text-zinc-900">
                  -{savedSummary.totalItemDeducted} {savedSummary.itemUnit} ({savedSummary.itemName})
                </strong>
              </span>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={onViewTodaysVisits}
            className="w-full sm:w-auto h-10 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>View Today&apos;s Visits</span>
          </button>
          <button
            type="button"
            onClick={handleResetBatch}
            className="w-full sm:w-auto h-10 px-4 text-xs font-semibold text-zinc-700 bg-white border border-zinc-200 hover:bg-zinc-50 rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Record Another Batch</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !isSubmitting) {
          e.preventDefault();
          void submitBulkVisit();
        }
      }}
      data-testid="bulk-visit-panel"
      className="space-y-4"
    >
      {/* Header Banner */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-zinc-950 font-display">
              Group Visit
            </h2>
            {selectedIds.size > 0 && (
              <span className="text-xs font-semibold text-zinc-900 tabular-nums">
                · {selectedIds.size} selected
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-500 mt-0.5">
            Pick the issue, choose the students, and save everyone together.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="hidden sm:inline-flex h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Desk</span>
          </button>
        )}
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-medium flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMessage}</span>
          </span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-rose-700 hover:text-rose-900 p-0.5 cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* STEP 1: PROBLEM & CARE PROVIDED */}
        <section className="order-1 lg:order-none lg:col-span-7 lg:col-start-1 bg-white border border-zinc-200/80 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-zinc-950 font-display">
                1. Problem &amp; Care Provided
              </h3>
              <span className="text-xs font-medium text-zinc-500">
                Applied to all selected students
              </span>
            </div>

            {/* 1-Tap Quick Visit Presets (Shared with Single Visit) */}
            <QuickVisitPresetsBar
              idPrefix="bulk-visit-preset"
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

            {/* Reason for Visit */}
            <div className="space-y-2">
              <label htmlFor="bulk-reason" className="block text-xs font-medium text-zinc-700">
                Reason for Visit *
              </label>
              <div className="flex flex-wrap gap-1.5">
                {BULK_QUICK_REASONS.map((preset) => {
                  const isActive =
                    stripRichFormatting(reason).trim().toLowerCase() === preset.toLowerCase();
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setReason(preset);
                        setErrorMessage(null);
                      }}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-zinc-900 text-white border-zinc-900'
                          : 'bg-zinc-50 text-zinc-700 border-zinc-200/90 hover:bg-zinc-100 hover:text-zinc-950'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
              <SmartAutocompleteInput
                id="bulk-reason"
                domain="reason"
                enableRichFormatting
                localSuggestions={BULK_QUICK_REASONS}
                value={reason}
                onValueChange={(val) => {
                  setReason(val);
                  setErrorMessage(null);
                }}
                placeholder="Or type custom problem (e.g. Seasonal cold, Routine eye check...)"
                className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>

            {/* Care Provided */}
            <div className="space-y-2">
              <label htmlFor="bulk-action" className="block text-xs font-medium text-zinc-700">
                Care Provided *
              </label>
              <div className="flex flex-wrap gap-1.5">
                {BULK_QUICK_ACTIONS.map((preset) => {
                  const isActive =
                    stripRichFormatting(actionTaken).trim().toLowerCase() === preset.toLowerCase();
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setActionTaken(preset);
                        setErrorMessage(null);
                      }}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors text-left cursor-pointer ${
                        isActive
                          ? 'bg-zinc-900 text-white border-zinc-900'
                          : 'bg-zinc-50 text-zinc-700 border-zinc-200/90 hover:bg-zinc-100 hover:text-zinc-950'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
              <SmartAutocompleteInput
                id="bulk-action"
                domain="action"
                enableRichFormatting
                localSuggestions={BULK_QUICK_ACTIONS}
                value={actionTaken}
                onValueChange={(val) => {
                  setActionTaken(val);
                  setErrorMessage(null);
                }}
                placeholder="Or type care provided..."
                className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>

            {/* Optional Date/Time, Shift & Notes (Collapsed by default for speed) */}
            <div className="pt-1 border-t border-zinc-100">
              <button
                type="button"
                onClick={() => setShowOptionalDetails((v) => !v)}
                className="w-full flex items-center justify-between py-1 text-xs font-medium text-zinc-600 hover:text-zinc-950 cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-zinc-400" />
                  <span className="tabular-nums">
                    Time &amp; Notes ({formatShiftPeriodLabel(effectiveShiftPeriod, true)} ·{' '}
                    {visitDatetime.replace('T', ' ')}
                    {stripRichFormatting(observations).trim() ? ' · Obs filled' : ''})
                  </span>
                </span>
                {showOptionalDetails ? (
                  <ChevronUp className="w-4 h-4 text-zinc-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-zinc-400" />
                )}
              </button>

              {showOptionalDetails && (
                <div className="mt-3 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="bulk-dt" className="block text-xs font-medium text-zinc-700 mb-1">
                        Visit Date &amp; Time
                      </label>
                      <input
                        id="bulk-dt"
                        type="datetime-local"
                        value={visitDatetime}
                        onChange={(e) => setVisitDatetime(e.target.value)}
                        className="w-full h-10 px-3 text-xs tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1">
                        Shift Period (School: {formatHHMMTo12h(settings.school_hours_start)} –{' '}
                        {formatHHMMTo12h(settings.school_hours_end)})
                      </label>
                      <div className="grid grid-cols-3 gap-1 p-1 bg-zinc-200/60 rounded-xl text-xs font-medium">
                        {(
                          [
                            { id: 'auto', label: 'Auto' },
                            { id: 'school_hours', label: 'School' },
                            { id: 'night', label: 'Night' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setShiftMode(opt.id)}
                            className={`h-8 rounded-lg transition-colors cursor-pointer ${
                              shiftMode === opt.id
                                ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                                : 'text-zinc-600 hover:text-zinc-950'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="bulk-obs" className="block text-xs font-medium text-zinc-700 mb-1">
                        Observations (Optional)
                      </label>
                      <SmartAutocompleteInput
                        id="bulk-obs"
                        domain="observation"
                        enableRichFormatting
                        value={observations}
                        onValueChange={setObservations}
                        placeholder="e.g. Afebrile, mild nasal congestion"
                        className="w-full h-10 px-3 text-xs bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="bulk-notes" className="block text-xs font-medium text-zinc-700 mb-1">
                        Additional Notes (Optional)
                      </label>
                      <SmartAutocompleteInput
                        id="bulk-notes"
                        domain="notes"
                        enableRichFormatting
                        value={notes}
                        onValueChange={setNotes}
                        placeholder="Optional batch note"
                        className="w-full h-10 px-3 text-xs bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="bulk-nurse" className="block text-xs font-medium text-zinc-700 mb-1">
                      Recorded By
                    </label>
                    <SmartAutocompleteInput
                      id="bulk-nurse"
                      domain="staff"
                      enableRichFormatting
                      value={recordedBy}
                      onValueChange={setRecordedBy}
                      className="w-full h-10 px-3 text-xs bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                    />
                  </div>
                </div>
              )}
            </div>
          </section>

        {/* STEP 3: MEDICINE & ITEM GIVEN */}
        <section className="order-3 lg:order-none lg:col-span-7 lg:col-start-1 bg-white border border-zinc-200/80 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-zinc-950 font-display flex items-center gap-1.5">
                <Pill className="w-4 h-4 text-teal-700" />
                <span>3. Medicine &amp; Stock Used (Optional)</span>
              </h3>
            </div>

            {/* 3-Way Medicine Status */}
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-zinc-200/60 rounded-xl text-xs font-medium">
              {(
                [
                  { id: 'none', label: 'No Medicine' },
                  { id: 'given', label: 'Medicine Given' },
                  { id: 'not_recorded', label: 'Not Recorded' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setMedicineStatus(opt.id);
                    setErrorMessage(null);
                  }}
                  className={`py-2 px-2 rounded-lg transition-all cursor-pointer ${
                    medicineStatus === opt.id
                      ? 'bg-white text-zinc-950 shadow-2xs font-semibold'
                      : 'text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {medicineStatus === 'given' && (
              <div className="space-y-3 pt-1">
                {selectedStudentsWithHealthAlerts.length > 0 && (
                  <div
                    role="status"
                    className="px-3 py-2 bg-amber-50/90 border border-amber-200/90 rounded-xl text-xs text-amber-950 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <span className="font-semibold text-amber-900">
                        Allergy / Medical Alert on Selected Student{selectedStudentsWithHealthAlerts.length > 1 ? 's' : ''}:
                      </span>{' '}
                      <span>
                        {selectedStudentsWithHealthAlerts
                          .map(
                            (a) =>
                              `${formatStudentName(a.student.full_name) || a.student.full_name} (${a.notes})`
                          )
                          .join(' · ')}
                      </span>
                    </div>
                  </div>
                )}

                {medicines.length > 0 && (
                  <div
                    data-testid="bulk-stock-deduction-box"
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
                          htmlFor="bulk-med-stock"
                          className="font-semibold text-zinc-900 whitespace-nowrap"
                        >
                          Stock Deduction
                        </label>
                        <span aria-hidden="true" className="text-zinc-400">·</span>
                        {selectedMedicineId ? (
                          <span className="inline-flex items-center gap-1 font-medium text-teal-800 truncate">
                            <Package className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                            <span className="truncate">Auto-deducts for all selected students</span>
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
                          data-testid="bulk-reset-stock-manual-btn"
                          onClick={() => setSelectedMedicineId('')}
                          className="text-xs font-medium text-teal-800 hover:text-zinc-950 underline underline-offset-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Switch to manual
                        </button>
                      )}
                    </div>

                    <CustomSelect
                      id="bulk-med-stock"
                      ariaLabel="Stock deduction mode or select medicine from stock"
                      size="sm"
                      className="w-full"
                      value={selectedMedicineId}
                      triggerClassName={
                        selectedMedicineId
                          ? 'bg-white hover:bg-teal-50/40 border-teal-300/90'
                          : 'bg-white hover:bg-amber-50/40 border-amber-300'
                      }
                      onChange={(val) => {
                        setSelectedMedicineId(val);
                        const chosen = medicines.find((m) => m.medicine_id === val);
                        if (chosen) {
                          setMedicineName(
                            chosen.form_strength
                              ? `${chosen.name} (${chosen.form_strength})`
                              : chosen.name
                          );
                          const inferred = inferDosageUnitFromInventory(
                            chosen.unit,
                            `${chosen.name} ${chosen.form_strength || ''}`
                          );
                          const nextUnit = inferred || dosageUnit;
                          if (inferred) setDosageUnit(inferred);
                          setRoute(inferRouteFromInventory(chosen));
                          const smart = computeSmartStockDeduction({
                            medicine: chosen,
                            dosage,
                            dosageUnit: nextUnit,
                          });
                          setMedicineQty(smart.qtyString);
                          if (!dosage.trim()) {
                            setDosage(smart.recommendedDosage);
                            if (!inferred) {
                              setDosageUnit(smart.recommendedDosageUnit);
                            }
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
                            label: `${m.name}${m.form_strength ? ` (${m.form_strength})` : ''} · Stock: ${m.current_stock} ${m.unit}${tagSuffix}`,
                          };
                        }),
                      ]}
                    />

                    {!selectedMedicineId && (
                      <p className="mt-2 text-xs text-amber-900/90 leading-snug">
                        Stock will not be deducted automatically. Select an inventory item above only if you want to deduct stock for this batch.
                      </p>
                    )}

                    {selectedMedicineRecord && (() => {
                      const ex = getExpiryStatus(selectedMedicineRecord.expiry_date);
                      if (ex === 'expired') {
                        return (
                          <p className="mt-1.5 text-xs font-medium text-rose-700">
                            Warning: This medicine batch expired on {selectedMedicineRecord.expiry_date}.
                          </p>
                        );
                      }
                      if (ex === 'expiring_soon') {
                        return (
                          <p className="mt-1.5 text-xs font-medium text-amber-800">
                            Note: This batch is expiring soon ({selectedMedicineRecord.expiry_date}).
                          </p>
                        );
                      }
                      return null;
                    })()}
                  </div>
                )}

                <div>
                  <label htmlFor="bulk-med-name" className="block text-xs font-medium text-zinc-700 mb-1">
                    Medicine Name *
                  </label>
                  <SmartAutocompleteInput
                    id="bulk-med-name"
                    domain="medicine"
                    enableRichFormatting
                    value={medicineName}
                    onValueChange={setMedicineName}
                    placeholder="e.g. Paracetamol 500mg, Cetirizine, ORS"
                    className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                  />
                </div>

                {/* Qty per student + Smart Fractional Presets */}
                {selectedMedicineRecord && smartStockMeta && (
                  <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200/90 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="bulk-med-qty" className="text-xs font-medium text-zinc-800">
                        Stock qty per student ({selectedMedicineRecord.unit})
                      </label>
                      <div className="flex flex-wrap items-center gap-1">
                        {smartStockMeta.quickChips.map((p) => {
                          const active = parsedMedQtyPerStudent === Number(p.qty);
                          return (
                            <button
                              key={p.label}
                              type="button"
                              onClick={() => {
                                setMedicineQty(p.qty);
                                if (p.dose !== undefined) {
                                  setDosage(p.dose);
                                }
                                if (p.unit !== undefined) {
                                  setDosageUnit(p.unit);
                                }
                              }}
                              title={p.title}
                              className={`h-7 px-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-zinc-900 text-white border-zinc-900'
                                  : 'bg-white text-zinc-700 border-zinc-200/90 hover:bg-zinc-100'
                              }`}
                            >
                              {p.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        id="bulk-med-qty"
                        type="text"
                        inputMode="decimal"
                        value={medicineQty}
                        onChange={(e) => setMedicineQty(e.target.value)}
                        placeholder="e.g. 0.05, 0.5, 1"
                        className="w-28 h-9 px-3 text-sm tabular-nums bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                      />
                      <span className="text-xs text-zinc-700">
                        {selectedIds.size > 0 ? (
                          <>
                            Total:{' '}
                            <strong className="tabular-nums text-zinc-950">
                              {totalMedToDeduct} {selectedMedicineRecord.unit}
                            </strong>{' '}
                            <span className="text-zinc-500 tabular-nums">
                              (Stock: {selectedMedicineRecord.current_stock} →{' '}
                              {Math.max(
                                0,
                                roundStockQty(selectedMedicineRecord.current_stock - totalMedToDeduct)
                              )}
                              )
                            </span>
                          </>
                        ) : (
                          <span className="text-zinc-500 tabular-nums">
                            Available: {selectedMedicineRecord.current_stock} {selectedMedicineRecord.unit}
                          </span>
                        )}
                      </span>
                    </div>

                    {smartStockMeta.explanation && (
                      <p
                        data-testid="bulk-smart-stock-explanation"
                        className="text-xs text-teal-900/90 leading-snug"
                      >
                        {smartStockMeta.explanation}
                      </p>
                    )}

                    {selectedIds.size > 0 && totalMedToDeduct > selectedMedicineRecord.current_stock && (
                      <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                        Note: Total needed ({totalMedToDeduct} {selectedMedicineRecord.unit}) exceeds current stock ({selectedMedicineRecord.current_stock}). Stock will go down to 0.
                      </p>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="bulk-dosage" className="block text-xs font-medium text-zinc-700 mb-1">
                      Dosage
                    </label>
                    <input
                      id="bulk-dosage"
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
                      placeholder="e.g. 1/2, 5"
                      className="w-full h-9 px-2.5 text-xs bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="bulk-dosage-unit" className="block text-xs font-medium text-zinc-700 mb-1">
                      Unit
                    </label>
                    <CustomSelect
                      id="bulk-dosage-unit"
                      ariaLabel="Dosage unit"
                      size="sm"
                      variant="subtle"
                      className="w-full"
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
                        { value: 'tablet', label: 'tablet' },
                        { value: 'ml', label: 'ml' },
                        { value: 'mg', label: 'mg' },
                        { value: 'g', label: 'g' },
                        { value: 'drops', label: 'drops' },
                        { value: 'application', label: 'application' },
                        { value: 'sachet', label: 'sachet' },
                      ]}
                    />
                  </div>
                  <div>
                    <label htmlFor="bulk-route" className="block text-xs font-medium text-zinc-700 mb-1">
                      Route
                    </label>
                    <CustomSelect
                      id="bulk-route"
                      ariaLabel="Route"
                      size="sm"
                      variant="subtle"
                      className="w-full"
                      value={route}
                      onChange={setRoute}
                      options={[
                        { value: 'Oral', label: 'Oral' },
                        { value: 'Topical / Cutaneous', label: 'Topical' },
                        { value: 'Inhalation / Steam', label: 'Inhalation' },
                        { value: 'Ophthalmic (Eye)', label: 'Eye Drops' },
                        { value: 'Otic (Ear)', label: 'Ear Drops' },
                      ]}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Optional Infirmary Item Used */}
            {items.length > 0 && (
              <div className="pt-3 border-t border-zinc-100 space-y-2">
                <label htmlFor="bulk-item-stock" className="text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Infirmary Item Used per Student (Optional)</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-2">
                    <CustomSelect
                      id="bulk-item-stock"
                      ariaLabel="Select infirmary item"
                      variant="subtle"
                      className="w-full"
                      value={selectedItemId}
                      onChange={setSelectedItemId}
                      options={[
                        { value: '', label: '— None —' },
                        ...items.map((it) => ({
                          value: it.item_id,
                          label: `${it.name} · Stock: ${it.current_stock} ${it.unit}`,
                        })),
                      ]}
                    />
                  </div>
                  {selectedItemRecord && (
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label="Item quantity per student"
                      value={itemQty}
                      onChange={(e) => setItemQty(e.target.value)}
                      placeholder="Qty / student"
                      className="h-10 px-3 text-xs tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                    />
                  )}
                </div>
                {selectedItemRecord && selectedIds.size > 0 && totalItemToDeduct > 0 && (
                  <p className="text-xs text-zinc-600 tabular-nums">
                    Total item deduction:{' '}
                    <strong className="tabular-nums text-zinc-950">
                      -{totalItemToDeduct} {selectedItemRecord.unit}
                    </strong>{' '}
                    ({selectedItemRecord.current_stock} →{' '}
                    {Math.max(0, roundStockQty(selectedItemRecord.current_stock - totalItemToDeduct))})
                  </p>
                )}
              </div>
            )}
        </section>

        {/* STEP 2: MULTI-STUDENT SELECTOR (SECOND ON MOBILE, RIGHT COLUMN ON DESKTOP) */}
        <section className="order-2 lg:order-none lg:col-span-5 lg:col-start-8 lg:row-start-1 lg:row-span-2 bg-white border border-zinc-200/80 rounded-2xl overflow-hidden flex flex-col lg:h-[640px]">
          <div className="px-4 py-3.5 border-b border-zinc-100 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Users className="w-4 h-4 text-teal-700 shrink-0" />
              <h3 className="text-sm font-semibold text-zinc-950 font-display truncate">
                2. Select Students
              </h3>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSelectedPreview((v) => !v)}
                  className="text-xs font-semibold text-zinc-800 bg-zinc-100 border border-zinc-200/80 px-2 py-0.5 rounded-lg cursor-pointer tabular-nums"
                >
                  {selectedIds.size} selected
                </button>
              )}
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={clearAllSelected}
                  className="text-xs font-medium text-zinc-500 hover:text-rose-700 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Expandable Selected Students Chips */}
          {showSelectedPreview && selectedStudentsList.length > 0 && (
            <div className="px-3.5 py-2.5 bg-zinc-50 border-b border-zinc-100 max-h-32 overflow-y-auto shrink-0">
              <div className="flex flex-wrap gap-1.5">
                {selectedStudentsList.map((stu) => {
                  const formattedName = formatStudentName(stu.full_name) || stu.full_name;
                  return (
                    <span
                      key={stu.student_id}
                      className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 text-xs font-medium bg-white border border-zinc-200/90 text-zinc-800 rounded-md"
                    >
                      <span className="truncate max-w-[140px]">{formattedName}</span>
                      <button
                        type="button"
                        onClick={() => toggleStudent(stu.student_id)}
                        aria-label={`Remove ${formattedName}`}
                        className="text-zinc-500 hover:text-rose-700 p-0.5 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Search bar */}
          <div className="relative border-b border-zinc-100 shrink-0">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5 pointer-events-none" />
            <input
              type="text"
              aria-label="Search students for bulk visit"
              value={studentSearch}
              onChange={(e) => setStudentSearch(e.target.value)}
              placeholder="Search name, roll number, or class..."
              className="w-full h-11 pl-10 pr-9 text-sm text-zinc-950 bg-transparent placeholder:text-zinc-400 focus:outline-none"
            />
            {studentSearch && (
              <button
                type="button"
                onClick={() => setStudentSearch('')}
                aria-label="Clear search"
                className="absolute right-3 top-3 p-0.5 text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Class Filter + Select All Shown Bar */}
          <div className="px-3 py-2 bg-zinc-50/70 border-b border-zinc-100 flex items-center justify-between gap-2 shrink-0">
            <CustomSelect
              ariaLabel="Filter students by class"
              size="sm"
              menuMinWidth={160}
              value={sectionFilter}
              onChange={setSectionFilter}
              options={[
                { value: 'ALL', label: `All Classes (${students.length})` },
                ...availableClasses.map((sec) => ({
                  value: sec,
                  label: sec,
                })),
              ]}
            />

            <button
              type="button"
              onClick={toggleSelectAllShown}
              disabled={filteredStudents.length === 0}
              className={`h-8 px-2.5 text-xs font-semibold rounded-lg border inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shrink-0 ${
                allShownSelected
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-white text-zinc-700 border-zinc-200/90 hover:bg-zinc-100'
              }`}
            >
              {allShownSelected ? (
                <CheckSquare className="w-3.5 h-3.5" />
              ) : (
                <Square className="w-3.5 h-3.5" />
              )}
              <span>
                {allShownSelected
                  ? `Deselect (${filteredStudents.length})`
                  : `Select All (${filteredStudents.length})`}
              </span>
            </button>
          </div>

          {/* Student Multi-Select List */}
          <div className="flex-1 max-h-[380px] lg:max-h-none overflow-y-auto divide-y divide-zinc-100">
            {filteredStudents.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500">
                No students match your filter.
              </div>
            ) : (
              filteredStudents.map((stu) => {
                const isSelected = selectedIds.has(stu.student_id);
                const seenToday = visitedTodayStudentIds.has(stu.student_id);
                const activeConds = activeConditionsByStudentId.get(stu.student_id);
                const hasHealthAlert = Boolean(activeConds && activeConds.length > 0);
                const formattedName = formatStudentName(stu.full_name) || stu.full_name;
                return (
                  <button
                    key={stu.student_id}
                    type="button"
                    onClick={() => toggleStudent(stu.student_id)}
                    aria-pressed={isSelected}
                    className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer select-none ${
                      isSelected
                        ? 'bg-zinc-100/80 hover:bg-zinc-100'
                        : 'hover:bg-zinc-50/80 active:bg-zinc-100/60'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? 'bg-zinc-900 border-zinc-900 text-white'
                            : 'bg-white border-zinc-300 text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </span>
                      <span className="w-7 h-7 rounded-lg bg-zinc-100 text-zinc-600 text-xs tabular-nums font-medium flex items-center justify-center shrink-0">
                        {stu.roll_number}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-zinc-950 truncate">
                          {formattedName}
                        </p>
                        <p className="text-xs text-zinc-500 truncate">
                          {stu.section}
                          {seenToday && (
                            <span className="text-teal-700 font-medium"> · Seen today</span>
                          )}
                          {hasHealthAlert && (
                            <span className="text-amber-700 font-medium"> · Health Note</span>
                          )}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="px-3.5 py-2 bg-zinc-50/70 border-t border-zinc-100 flex items-center justify-between text-xs text-zinc-500 shrink-0 tabular-nums">
            <span>
              Shown: <strong className="text-zinc-800">{shownSelectedCount}</strong> /{' '}
              {filteredStudents.length}
            </span>
            <span>
              Total selected: <strong className="text-teal-800">{selectedIds.size}</strong>
            </span>
          </div>
        </section>
      </div>

      {/* Prominent Bottom Action Bar */}
      <div className="sticky bottom-16 sm:bottom-4 z-20 bg-white border border-zinc-200/90 rounded-2xl p-3 sm:px-5 shadow-md flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        <div className="text-xs text-zinc-600 min-w-0">
          {selectedIds.size === 0 ? (
            <span>Select students and enter problem &amp; care to save in one tap.</span>
          ) : (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <strong className="text-zinc-950 tabular-nums">
                {selectedIds.size} {selectedIds.size === 1 ? 'student' : 'students'}
              </strong>
              {stripRichFormatting(reason).trim() && (
                <>
                  <span className="text-zinc-300">·</span>
                  <span className="text-zinc-800 font-medium truncate max-w-[200px]">
                    <FormattedClinicalText text={reason.trim()} />
                  </span>
                </>
              )}
              {totalMedToDeduct > 0 && selectedMedicineRecord && (
                <>
                  <span className="text-zinc-300">·</span>
                  <span className="text-teal-800 font-medium tabular-nums">
                    -{totalMedToDeduct} {selectedMedicineRecord.unit} stock
                  </span>
                </>
              )}
            </span>
          )}
        </div>

        <button
          type="submit"
          data-testid="bulk-visit-submit-btn"
          disabled={isSubmitting || selectedIds.size === 0}
          className="h-11 sm:h-10 px-5 text-xs sm:text-sm font-semibold text-white bg-zinc-900 hover:bg-zinc-800 active:bg-zinc-950 rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
        >
          <Check className="w-4 h-4" />
          <span>
            {isSubmitting
              ? `Saving ${selectedIds.size} Visits...`
              : selectedIds.size > 0
                ? `Save ${selectedIds.size} ${selectedIds.size === 1 ? 'Visit' : 'Visits'}`
                : 'Save Bulk Visits'}
          </span>
          {!isSubmitting && (
            <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono font-medium text-zinc-300 bg-zinc-800 border border-zinc-700 rounded-md">
              Ctrl ↵
            </kbd>
          )}
        </button>
      </div>
    </form>
  );
};

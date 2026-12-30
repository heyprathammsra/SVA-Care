import React, { useState, useMemo, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { matchesFuzzySearch } from '../utils/fuzzySearch';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Search,
  X,
  Save,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Calendar,
  ClipboardPaste,
  Table2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Check,
  Copy,
  Keyboard,
  Plus,
} from 'lucide-react';
import {
  calculateBmi,
  getStudentMeasurements,
  getAllClassSections,
  normalizeDateOnlyString,
  type StudentRecord,
  type MeasurementRecord,
  type HealthProfileRecord,
} from '../utils/nurseLogic';
import { getTodayLocalDateString } from '../utils/seedData';
import { CustomSelect } from './CustomSelect';
import { DateTimePicker } from './DateTimePicker';
import { SmartAutocompleteInput } from './SmartAutocomplete';
import { computeSimilarSpellingScore } from '../utils/smartAutocomplete';
import {
  addCustomDropdownOption,
  mergeStringDropdownOptions,
  useCustomDropdownOptions,
} from '../utils/customDropdownStore';

export interface BulkStudentSheetRowPayload {
  student_id: string;
  gr_number?: string;
  measurement?: {
    height_cm: number;
    weight_kg: number;
    hb_g_dl?: number;
    temperature?: string;
    skin_problem?: string;
    notes?: string;
    measurement_date?: string;
  };
  healthProfile?: {
    health_record_id?: string;
    condition_or_note: string;
    status: 'Active' | 'Monitoring' | 'Resolved';
  };
}

export interface BulkStudentSheetResult {
  ok: boolean;
  message: string;
  summary?: {
    totalRowsUpdated: number;
    updatedStudentsCount: number;
    savedMeasurementsCount: number;
    savedHealthProfilesCount: number;
  };
}

interface StudentSheetEntryViewProps {
  students: StudentRecord[];
  availableClasses?: string[];
  measurements: MeasurementRecord[];
  healthProfiles: HealthProfileRecord[];
  initialSection?: string;
  onSaveBulkSheet: (
    rows: BulkStudentSheetRowPayload[],
    measurementDate: string
  ) => Promise<BulkStudentSheetResult>;
  onOpenStudentProfile: (studentId: string) => void;
  onDirtyChange?: (isDirty: boolean) => void;
  onBack: () => void;
}

type SheetFilterMode = 'all' | 'missing' | 'has-condition' | 'modified';
type SheetColumnMode = 'all' | 'gr' | 'measurements' | 'medical';
type EditableColumnKey =
  | 'gr_number'
  | 'height_cm'
  | 'weight_kg'
  | 'temperature'
  | 'hb_g_dl'
  | 'skin_problem'
  | 'condition_or_note'
  | 'condition_status'
  | 'measurement_notes';

const PASTEABLE_COLUMNS: EditableColumnKey[] = [
  'gr_number',
  'height_cm',
  'weight_kg',
  'temperature',
  'hb_g_dl',
  'skin_problem',
  'condition_or_note',
  'measurement_notes',
];

const COMMON_CONDITION_SUGGESTIONS = [
  'Asthma',
  'Dust Allergy',
  'Spectacles / Low Vision',
  'Peanut / Nut Allergy',
  'Lactose Intolerance',
  'Migraine / Frequent Headache',
  'Anemia / Iron Deficiency',
  'Skin Allergy / Eczema',
  'Diabetes (Type 1)',
  'Epilepsy / Seizure History',
  'Heart Murmur / Cardiac Monitoring',
];

const COMMON_SKIN_SUGGESTIONS = [
  'Normal / Clear',
  'Eczema',
  'Rashes / Allergy',
  'Fungal Infection',
  'Ringworm',
  'Scabies',
  'Acne',
  'Dry Skin / Dermatitis',
];

interface SheetRowBaseline {
  student: StudentRecord;
  gr_number: string;
  height_cm: string;
  weight_kg: string;
  temperature: string;
  hb_g_dl: string;
  skin_problem: string;
  measurement_notes: string;
  lastMeasurementDate: string;
  primaryHealthId?: string;
  condition_or_note: string;
  condition_status: 'Active' | 'Monitoring' | 'Resolved';
  extraConditionsCount: number;
}

interface SheetRowDraft {
  gr_number: string;
  height_cm: string;
  weight_kg: string;
  temperature: string;
  hb_g_dl: string;
  skin_problem: string;
  measurement_notes: string;
  condition_or_note: string;
  condition_status: 'Active' | 'Monitoring' | 'Resolved';
}

function compareRollNumbers(a: StudentRecord, b: StudentRecord): number {
  const numA = parseInt(String(a.roll_number || '').replace(/\D+/g, ''), 10);
  const numB = parseInt(String(b.roll_number || '').replace(/\D+/g, ''), 10);
  if (!Number.isNaN(numA) && !Number.isNaN(numB) && numA !== numB) {
    return numA - numB;
  }
  const rollCmp = String(a.roll_number || '').localeCompare(String(b.roll_number || ''), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
  if (rollCmp !== 0) return rollCmp;
  return a.full_name.localeCompare(b.full_name);
}

function formatNumberForInput(val: number | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return '';
  return String(Math.round(val * 10) / 10);
}

function pickPrimaryHealthRecord(records: HealthProfileRecord[]): {
  primary?: HealthProfileRecord;
  extraCount: number;
} {
  if (records.length === 0) return { primary: undefined, extraCount: 0 };
  const sorted = [...records].sort((a, b) => {
    const priority = (status: HealthProfileRecord['status']) =>
      status === 'Active' ? 0 : status === 'Monitoring' ? 1 : 2;
    const pDiff = priority(a.status) - priority(b.status);
    if (pDiff !== 0) return pDiff;
    const dateA = a.last_reviewed || a.date_recorded || '';
    const dateB = b.last_reviewed || b.date_recorded || '';
    return dateB.localeCompare(dateA);
  });
  return {
    primary: sorted[0],
    extraCount: Math.max(0, sorted.length - 1),
  };
}

function evaluateRowDiffAndValidation(
  baseline: SheetRowBaseline,
  draft: SheetRowDraft | undefined
): {
  grChanged: boolean;
  measurementChanged: boolean;
  healthChanged: boolean;
  isDirty: boolean;
  error: string | null;
  heightError: boolean;
  weightError: boolean;
  tempError: boolean;
  hbError: boolean;
  skinError: boolean;
  grError: boolean;
  conditionError: boolean;
} {
  if (!draft) {
    return {
      grChanged: false,
      measurementChanged: false,
      healthChanged: false,
      isDirty: false,
      error: null,
      heightError: false,
      weightError: false,
      tempError: false,
      hbError: false,
      skinError: false,
      grError: false,
      conditionError: false,
    };
  }

  const cleanGr = draft.gr_number.trim();
  const baseGr = baseline.gr_number.trim();
  const grChanged = cleanGr !== baseGr;

  const cleanHeight = draft.height_cm.trim();
  const cleanWeight = draft.weight_kg.trim();
  const cleanTemp = draft.temperature.trim();
  const cleanHb = draft.hb_g_dl.trim();
  const cleanSkin = draft.skin_problem.trim();
  const cleanNotes = draft.measurement_notes.trim();

  const baseHeight = baseline.height_cm.trim();
  const baseWeight = baseline.weight_kg.trim();
  const baseTemp = baseline.temperature.trim();
  const baseHb = baseline.hb_g_dl.trim();
  const baseSkin = baseline.skin_problem.trim();
  const baseNotes = baseline.measurement_notes.trim();

  const measurementFieldsChanged =
    cleanHeight !== baseHeight ||
    cleanWeight !== baseWeight ||
    cleanTemp !== baseTemp ||
    cleanHb !== baseHb ||
    cleanSkin !== baseSkin ||
    cleanNotes !== baseNotes;

  const cleanCondition = draft.condition_or_note.trim();
  const baseCondition = baseline.condition_or_note.trim();
  const conditionStatusChanged =
    Boolean(cleanCondition || baseCondition) &&
    draft.condition_status !== baseline.condition_status;
  const healthChanged = cleanCondition !== baseCondition || conditionStatusChanged;

  const isDirty = grChanged || measurementFieldsChanged || healthChanged;
  if (!isDirty) {
    return {
      grChanged: false,
      measurementChanged: false,
      healthChanged: false,
      isDirty: false,
      error: null,
      heightError: false,
      weightError: false,
      tempError: false,
      hbError: false,
      skinError: false,
      grError: false,
      conditionError: false,
    };
  }

  let grError = false;
  let heightError = false;
  let weightError = false;
  let tempError = false;
  let hbError = false;
  let skinError = false;
  let conditionError = false;
  let error: string | null = null;

  if (grChanged && cleanGr.length > 40) {
    grError = true;
    error = 'GR number must be 40 characters or fewer.';
  }

  const hasHeight = cleanHeight.length > 0;
  const hasWeight = cleanWeight.length > 0;
  const hasTemp = cleanTemp.length > 0;
  const hasHb = cleanHb.length > 0;
  const hasSkin = cleanSkin.length > 0;
  const hasAnyVitalsOrSkin = hasTemp || hasHb || hasSkin;

  if (measurementFieldsChanged) {
    if (hasHeight !== hasWeight) {
      heightError = !hasHeight;
      weightError = !hasWeight;
      error = error || 'Enter both height (cm) and weight (kg).';
    } else if (hasHeight && hasWeight) {
      const hNum = Number(cleanHeight);
      const wNum = Number(cleanWeight);
      if (!Number.isFinite(hNum) || hNum < 30 || hNum > 250) {
        heightError = true;
        error = error || 'Height must be between 30 and 250 cm.';
      }
      if (!Number.isFinite(wNum) || wNum < 5 || wNum > 200) {
        weightError = true;
        error = error || 'Weight must be between 5 and 200 kg.';
      }
    } else if (!hasAnyVitalsOrSkin) {
      if (cleanNotes.length > 0) {
        error = error || 'Enter height/weight, temperature, HB (g/dl), or skin problem along with notes.';
      } else if (
        baseHeight.length > 0 ||
        baseWeight.length > 0 ||
        baseTemp.length > 0 ||
        baseHb.length > 0 ||
        baseSkin.length > 0
      ) {
        error = error || 'Enter updated vitals or revert row to keep the prior checkup.';
      }
    }

    if (hasHb) {
      const hbNum = Number(cleanHb);
      if (!Number.isFinite(hbNum) || hbNum < 1 || hbNum > 30) {
        hbError = true;
        error = error || 'HB must be between 1 and 30 g/dl.';
      }
    }
    if (cleanTemp.length > 24) {
      tempError = true;
      error = error || 'Temperature must be 24 characters or fewer.';
    }
    if (cleanSkin.length > 250) {
      skinError = true;
      error = error || 'Skin problem must be 250 characters or fewer.';
    }
  }

  if (healthChanged) {
    if (cleanCondition.length > 400) {
      conditionError = true;
      error = error || 'Medical condition note must be 400 characters or fewer.';
    }
  }

  return {
    grChanged,
    measurementChanged:
      measurementFieldsChanged &&
      (hasHeight || hasWeight || hasTemp || hasHb || hasSkin || cleanNotes.length > 0),
    healthChanged,
    isDirty,
    error,
    heightError,
    weightError,
    tempError,
    hbError,
    skinError,
    grError,
    conditionError,
  };
}

export const StudentSheetEntryView: React.FC<StudentSheetEntryViewProps> = ({
  students,
  availableClasses,
  measurements,
  healthProfiles,
  initialSection,
  onSaveBulkSheet,
  onOpenStudentProfile,
  onDirtyChange,
  onBack,
}) => {
  const sections = useMemo(
    () => getAllClassSections(students, availableClasses),
    [students, availableClasses]
  );

  const [selectedSection, setSelectedSection] = useState<string>(() => {
    if (initialSection && initialSection !== 'ALL' && sections.includes(initialSection)) {
      return initialSection;
    }
    return sections[0] || 'ALL';
  });

  useEffect(() => {
    if (selectedSection !== 'ALL' && !sections.includes(selectedSection)) {
      setSelectedSection(sections[0] || 'ALL');
    }
  }, [sections, selectedSection]);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<SheetFilterMode>('all');
  const [columnMode, setColumnMode] = useState<SheetColumnMode>('all');
  const [measurementDate, setMeasurementDate] = useState<string>(getTodayLocalDateString());
  const [drafts, setDrafts] = useState<Record<string, SheetRowDraft>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [showUnsavedGuard, setShowUnsavedGuard] = useState(false);
  const [activeCell, setActiveCell] = useState<{
    rowIdx: number;
    colKey: EditableColumnKey;
  } | null>(null);
  const [editingCellKey, setEditingCellKey] = useState<string | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);

  // Shared portal combobox state for Skin and Condition / Allergy cells (zero per-row overhead)
  const [suggestionMenu, setSuggestionMenu] = useState<{
    studentId: string;
    colKey: 'skin_problem' | 'condition_or_note';
    rowIdx?: number;
    anchorEl: HTMLElement;
    showAll: boolean;
  } | null>(null);
  const [suggestionHighlightIdx, setSuggestionHighlightIdx] = useState<number>(-1);
  const [suggestionCoords, setSuggestionCoords] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  const tableContainerRef = useRef<HTMLDivElement>(null);
  const shortcutsRef = useRef<HTMLDivElement>(null);
  const suggestionMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!feedback || feedback.type === 'error') return;
    const timer = window.setTimeout(() => {
      setFeedback(null);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  useEffect(() => {
    if (!showShortcuts) return;
    const handleOutside = (e: PointerEvent) => {
      if (shortcutsRef.current && !shortcutsRef.current.contains(e.target as Node)) {
        setShowShortcuts(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowShortcuts(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showShortcuts]);

  useEffect(() => {
    setActiveCell(null);
    setEditingCellKey(null);
    setSuggestionMenu(null);
  }, [selectedSection, filterMode, columnMode, searchQuery]);

  const baselinesById = useMemo(() => {
    const healthByStudent = new Map<string, HealthProfileRecord[]>();
    for (const hp of healthProfiles) {
      const list = healthByStudent.get(hp.student_id) || [];
      list.push(hp);
      healthByStudent.set(hp.student_id, list);
    }

    const map = new Map<string, SheetRowBaseline>();
    for (const stu of students) {
      const stuMeas = getStudentMeasurements(measurements, stu.student_id);
      const latestMeas = stuMeas[0];
      const { primary, extraCount } = pickPrimaryHealthRecord(
        healthByStudent.get(stu.student_id) || []
      );
      map.set(stu.student_id, {
        student: stu,
        gr_number: String(stu.gr_number || '').trim(),
        height_cm: latestMeas ? formatNumberForInput(latestMeas.height_cm) : '',
        weight_kg: latestMeas ? formatNumberForInput(latestMeas.weight_kg) : '',
        temperature: latestMeas?.temperature || '',
        hb_g_dl: latestMeas ? formatNumberForInput(latestMeas.hb_g_dl) : '',
        skin_problem: latestMeas?.skin_problem || '',
        measurement_notes: latestMeas?.notes || '',
        lastMeasurementDate: latestMeas?.measurement_date
          ? normalizeDateOnlyString(latestMeas.measurement_date)
          : '',
        primaryHealthId: primary?.health_record_id,
        condition_or_note: primary?.condition_or_note || '',
        condition_status: primary?.status || 'Active',
        extraConditionsCount: extraCount,
      });
    }
    return map;
  }, [students, measurements, healthProfiles]);

  const dirtySummary = useMemo(() => {
    const dirtyIds: string[] = [];
    const invalidIds: string[] = [];
    const dirtyBySection = new Map<string, number>();
    let grCount = 0;
    let measCount = 0;
    let healthCount = 0;
    let firstErrorText: string | null = null;

    for (const [studentId, draft] of Object.entries(drafts)) {
      const baseline = baselinesById.get(studentId);
      if (!baseline) continue;
      const evalRes = evaluateRowDiffAndValidation(baseline, draft);
      if (!evalRes.isDirty) continue;
      dirtyIds.push(studentId);
      const sec = baseline.student.section;
      dirtyBySection.set(sec, (dirtyBySection.get(sec) || 0) + 1);
      if (evalRes.grChanged) grCount += 1;
      if (evalRes.measurementChanged) measCount += 1;
      if (evalRes.healthChanged) healthCount += 1;
      if (evalRes.error) {
        invalidIds.push(studentId);
        if (!firstErrorText) {
          firstErrorText = `${baseline.student.full_name}: ${evalRes.error}`;
        }
      }
    }

    return {
      dirtyIds,
      dirtySet: new Set(dirtyIds),
      dirtyBySection,
      invalidIds,
      dirtyCount: dirtyIds.length,
      invalidCount: invalidIds.length,
      grCount,
      measCount,
      healthCount,
      firstErrorText,
    };
  }, [drafts, baselinesById]);

  useEffect(() => {
    onDirtyChange?.(dirtySummary.dirtyCount > 0);
  }, [dirtySummary.dirtyCount, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  const classStudentCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of students) {
      counts.set(s.section, (counts.get(s.section) || 0) + 1);
    }
    return counts;
  }, [students]);

  const scopedStudents = useMemo(() => {
    const base =
      filterMode === 'modified' || selectedSection === 'ALL'
        ? students
        : students.filter((s) => s.section === selectedSection);

    return [...base].sort((a, b) => {
      if (selectedSection === 'ALL' || filterMode === 'modified') {
        const secCmp = a.section.localeCompare(b.section, undefined, { numeric: true });
        if (secCmp !== 0) return secCmp;
      }
      return compareRollNumbers(a, b);
    });
  }, [students, selectedSection, filterMode]);

  const classStats = useMemo(() => {
    const classList =
      selectedSection === 'ALL'
        ? students
        : students.filter((s) => s.section === selectedSection);
    let withGr = 0;
    let withHw = 0;
    let withCondition = 0;
    let missingCount = 0;

    for (const s of classList) {
      const base = baselinesById.get(s.student_id);
      if (!base) continue;
      const d = drafts[s.student_id];
      const gr = (d ? d.gr_number : base.gr_number).trim();
      const h = (d ? d.height_cm : base.height_cm).trim();
      const w = (d ? d.weight_kg : base.weight_kg).trim();
      const cond = (d ? d.condition_or_note : base.condition_or_note).trim();

      const hasGr = gr.length > 0;
      const hasHw = h.length > 0 && w.length > 0;
      if (hasGr) withGr += 1;
      if (hasHw) withHw += 1;
      if (cond.length > 0) withCondition += 1;
      if (!hasGr || !hasHw) missingCount += 1;
    }

    return {
      total: classList.length,
      withGr,
      withHw,
      withCondition,
      missingCount,
    };
  }, [students, selectedSection, baselinesById, drafts]);

  const visibleStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedStudents.filter((s) => {
      const base = baselinesById.get(s.student_id);
      if (!base) return false;
      const d = drafts[s.student_id];
      const gr = (d ? d.gr_number : base.gr_number).trim();
      const h = (d ? d.height_cm : base.height_cm).trim();
      const w = (d ? d.weight_kg : base.weight_kg).trim();
      const cond = (d ? d.condition_or_note : base.condition_or_note).trim();

      const temp = (d ? d.temperature : base.temperature).trim();
      const hb = (d ? d.hb_g_dl : base.hb_g_dl).trim();
      const skin = (d ? d.skin_problem : base.skin_problem).trim();

      if (filterMode === 'modified' && !dirtySummary.dirtySet.has(s.student_id)) {
        return false;
      }
      if (filterMode === 'missing' && gr.length > 0 && h.length > 0 && w.length > 0) {
        return false;
      }
      if (filterMode === 'has-condition' && cond.length === 0) {
        return false;
      }

      if (!q) return true;
      return matchesFuzzySearch(q, [
        s.full_name,
        s.roll_number,
        gr,
        s.section,
        cond,
        skin,
        temp,
        hb,
      ]);
    });
  }, [scopedStudents, baselinesById, drafts, filterMode, dirtySummary.dirtySet, searchQuery]);

  // Visible editable columns in current Focus Mode (used for seamless ArrowLeft / ArrowRight / Tab wrapping)
  const visibleEditableColumns = useMemo<EditableColumnKey[]>(() => {
    if (columnMode === 'gr') return ['gr_number'];
    if (columnMode === 'measurements') {
      return [
        'height_cm',
        'weight_kg',
        'temperature',
        'hb_g_dl',
        'skin_problem',
        'measurement_notes',
      ];
    }
    if (columnMode === 'medical') return ['condition_or_note', 'condition_status'];
    return [
      'gr_number',
      'height_cm',
      'weight_kg',
      'temperature',
      'hb_g_dl',
      'skin_problem',
      'condition_or_note',
      'condition_status',
      'measurement_notes',
    ];
  }, [columnMode]);

  const updateCell = useCallback(
    (studentId: string, field: EditableColumnKey, value: string) => {
      const base = baselinesById.get(studentId);
      if (!base) return;

      setDrafts((prev) => {
        const current: SheetRowDraft = prev[studentId] || {
          gr_number: base.gr_number,
          height_cm: base.height_cm,
          weight_kg: base.weight_kg,
          temperature: base.temperature,
          hb_g_dl: base.hb_g_dl,
          skin_problem: base.skin_problem,
          measurement_notes: base.measurement_notes,
          condition_or_note: base.condition_or_note,
          condition_status: base.condition_status,
        };

        const next: SheetRowDraft = {
          ...current,
          [field]: value,
        };

        if (
          field === 'condition_or_note' &&
          !current.condition_or_note.trim() &&
          value.trim() &&
          !base.primaryHealthId
        ) {
          next.condition_status = 'Active';
        }

        const evalRes = evaluateRowDiffAndValidation(base, next);
        if (!evalRes.isDirty) {
          if (!(studentId in prev)) return prev;
          const copy = { ...prev };
          delete copy[studentId];
          return copy;
        }

        return {
          ...prev,
          [studentId]: next,
        };
      });

      setShowUnsavedGuard(false);
    },
    [baselinesById]
  );

  const customSkinOptions = useCustomDropdownOptions('sheet_skin_problem');
  const customConditionOptions = useCustomDropdownOptions('sheet_health_condition');

  const suggestionCurrentValue = useMemo(() => {
    if (!suggestionMenu) return '';
    const draft = drafts[suggestionMenu.studentId];
    if (draft) return draft[suggestionMenu.colKey] || '';
    const base = baselinesById.get(suggestionMenu.studentId);
    return base ? base[suggestionMenu.colKey] || '' : '';
  }, [suggestionMenu, drafts, baselinesById]);

  const visibleSuggestionOptions = useMemo(() => {
    if (!suggestionMenu) return [];
    const historicalValues =
      suggestionMenu.colKey === 'skin_problem'
        ? measurements.map((m) => m.skin_problem || '').filter(Boolean)
        : healthProfiles.map((h) => h.condition_or_note || '').filter(Boolean);
    const source =
      suggestionMenu.colKey === 'skin_problem'
        ? mergeStringDropdownOptions(
            'sheet_skin_problem',
            [...COMMON_SKIN_SUGGESTIONS, ...historicalValues]
          )
        : mergeStringDropdownOptions(
            'sheet_health_condition',
            [...COMMON_CONDITION_SUGGESTIONS, ...historicalValues]
          );
    const trimmed = suggestionCurrentValue.trim();
    if (suggestionMenu.showAll || !trimmed) return source;
    const exactMatch = source.some((item) => item.toLowerCase() === trimmed.toLowerCase());
    if (exactMatch) return source;
    return source
      .map((item) => ({ item, score: computeSimilarSpellingScore(trimmed, item) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.item);
  }, [
    suggestionMenu,
    suggestionCurrentValue,
    measurements,
    healthProfiles,
    customSkinOptions,
    customConditionOptions,
  ]);

  const canCreateCustomSuggestion = useMemo(() => {
    if (!suggestionMenu) return false;
    const trimmed = suggestionCurrentValue.trim();
    if (!trimmed) return false;
    const source =
      suggestionMenu.colKey === 'skin_problem'
        ? mergeStringDropdownOptions('sheet_skin_problem', COMMON_SKIN_SUGGESTIONS)
        : mergeStringDropdownOptions('sheet_health_condition', COMMON_CONDITION_SUGGESTIONS);
    return !source.some((opt) => opt.toLowerCase() === trimmed.toLowerCase());
  }, [suggestionMenu, suggestionCurrentValue, customSkinOptions, customConditionOptions]);

  const updateSuggestionPosition = useCallback(() => {
    if (!suggestionMenu) return;
    const anchor = suggestionMenu.anchorEl;
    if (!anchor || !anchor.isConnected) {
      setSuggestionMenu(null);
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (rect.bottom < 0 || rect.top > vh || rect.width === 0) {
      setSuggestionMenu(null);
      return;
    }
    const gutter = 8;
    const minW = suggestionMenu.colKey === 'condition_or_note' ? 230 : 204;
    const width = Math.min(Math.max(rect.width, minW), vw - gutter * 2);
    const left = Math.max(gutter, Math.min(rect.left, vw - width - gutter));
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openBelow = spaceBelow >= 190 || spaceBelow >= spaceAbove;
    if (openBelow) {
      setSuggestionCoords({
        top: rect.bottom + 4,
        left,
        width,
        maxHeight: Math.max(120, Math.min(300, spaceBelow)),
      });
    } else {
      setSuggestionCoords({
        bottom: vh - rect.top + 4,
        left,
        width,
        maxHeight: Math.max(120, Math.min(300, spaceAbove)),
      });
    }
  }, [suggestionMenu]);

  useLayoutEffect(() => {
    if (!suggestionMenu) {
      setSuggestionCoords(null);
      return;
    }
    updateSuggestionPosition();
  }, [suggestionMenu, updateSuggestionPosition]);

  useEffect(() => {
    if (!suggestionMenu) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (suggestionMenuRef.current?.contains(target)) return;
      if (suggestionMenu.anchorEl.contains(target)) return;
      setSuggestionMenu(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSuggestionMenu(null);
      }
    };
    const handleScrollOrResize = (e: Event) => {
      if (e.target && suggestionMenuRef.current?.contains(e.target as Node)) return;
      updateSuggestionPosition();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize, { passive: true });
    window.addEventListener('scroll', handleScrollOrResize, { passive: true, capture: true });
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, { capture: true });
    };
  }, [suggestionMenu, updateSuggestionPosition]);

  useEffect(() => {
    if (suggestionMenu && suggestionMenuRef.current && suggestionHighlightIdx >= 0) {
      const itemEl = suggestionMenuRef.current.children[suggestionHighlightIdx] as HTMLElement | undefined;
      if (itemEl && typeof itemEl.scrollIntoView === 'function') {
        itemEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [suggestionMenu, suggestionHighlightIdx]);

  const openSuggestionMenu = useCallback(
    (
      studentId: string,
      colKey: 'skin_problem' | 'condition_or_note',
      anchorEl: HTMLElement,
      options?: { rowIdx?: number; showAll?: boolean }
    ) => {
      setSuggestionMenu({
        studentId,
        colKey,
        rowIdx: options?.rowIdx,
        anchorEl,
        showAll: options?.showAll ?? true,
      });
      setSuggestionHighlightIdx(-1);
    },
    []
  );

  const selectSuggestionOption = useCallback(
    (value: string) => {
      if (!suggestionMenu) return;
      const { studentId, colKey, rowIdx, anchorEl } = suggestionMenu;
      const cleanVal = value.trim();
      if (cleanVal) {
        addCustomDropdownOption(
          colKey === 'skin_problem' ? 'sheet_skin_problem' : 'sheet_health_condition',
          cleanVal
        );
      }
      updateCell(studentId, colKey, cleanVal);
      setSuggestionMenu(null);
      setSuggestionHighlightIdx(-1);
      if (typeof rowIdx === 'number') {
        const inputEl = anchorEl.querySelector<HTMLInputElement>('input');
        if (inputEl) {
          inputEl.focus({ preventScroll: true });
          const len = cleanVal.length;
          requestAnimationFrame(() => {
            if (document.activeElement === inputEl) {
              inputEl.setSelectionRange(len, len);
            }
          });
        }
      }
    },
    [suggestionMenu, updateCell]
  );

  const undoRow = useCallback((studentId: string) => {
    setDrafts((prev) => {
      if (!(studentId in prev)) return prev;
      const copy = { ...prev };
      delete copy[studentId];
      return copy;
    });
  }, []);

  const discardAllChanges = useCallback(() => {
    setDrafts({});
    setShowUnsavedGuard(false);
    setFeedback({ type: 'info', text: 'Unsaved changes cleared.' });
  }, []);

  const getCellKey = useCallback(
    (rowIdx: number, colKey: EditableColumnKey) => `${rowIdx}:${colKey}`,
    []
  );

  const ensureCellVisible = useCallback((el: HTMLElement) => {
    const container = tableContainerRef.current;
    if (!container) return;
    const thead = container.querySelector('thead');
    const stickyTop = thead ? thead.getBoundingClientRect().height : 40;
    // Sticky Roll (46px) + Student (215px) columns occupy 261px on sm+
    const stickyLeft = window.innerWidth >= 640 ? 261 : 0;

    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();

    if (eRect.top < cRect.top + stickyTop) {
      container.scrollTop -= cRect.top + stickyTop - eRect.top + 4;
    } else if (eRect.bottom > cRect.bottom) {
      container.scrollTop += eRect.bottom - cRect.bottom + 4;
    }

    const colKey = el.getAttribute('data-sheet-col');
    if (colKey) {
      if (eRect.left < cRect.left + stickyLeft) {
        container.scrollLeft -= cRect.left + stickyLeft - eRect.left + 8;
      } else if (eRect.right > cRect.right) {
        container.scrollLeft += eRect.right - cRect.right + 8;
      }
    }
  }, []);

  const focusCell = useCallback(
    (
      rowIdx: number,
      colKey: EditableColumnKey,
      options?: { editText?: boolean; preserveCaret?: boolean }
    ) => {
      const container = tableContainerRef.current;
      if (!container) return false;
      const selector = `[data-sheet-row="${rowIdx}"][data-sheet-col="${colKey}"]`;
      const el = container.querySelector<HTMLInputElement | HTMLSelectElement>(selector);
      if (!el) return false;
      if (el instanceof HTMLSelectElement && el.disabled) return false;

      const key = getCellKey(rowIdx, colKey);
      el.focus({ preventScroll: true });
      ensureCellVisible(el);
      setActiveCell({ rowIdx, colKey });

      if (options?.editText) {
        setEditingCellKey(key);
        if (el instanceof HTMLInputElement && !options.preserveCaret) {
          const len = el.value.length;
          el.setSelectionRange(len, len);
        }
      } else {
        setEditingCellKey(null);
        if (el instanceof HTMLInputElement && !options?.preserveCaret) {
          el.select();
        }
      }
      return true;
    },
    [ensureCellVisible, getCellKey]
  );

  const findNextFocusableCell = useCallback(
    (rowIdx: number, colKey: EditableColumnKey, direction: 1 | -1) => {
      const container = tableContainerRef.current;
      if (!container) return;
      let r = rowIdx;
      let cIdx = visibleEditableColumns.indexOf(colKey) + direction;

      while (r >= 0 && r < visibleStudents.length) {
        while (cIdx >= 0 && cIdx < visibleEditableColumns.length) {
          const candidateCol = visibleEditableColumns[cIdx];
          if (focusCell(r, candidateCol)) {
            return;
          }
          cIdx += direction;
        }
        r += direction;
        cIdx = direction === 1 ? 0 : visibleEditableColumns.length - 1;
      }
    },
    [visibleEditableColumns, visibleStudents.length, focusCell]
  );

  const moveVerticalCell = useCallback(
    (rowIdx: number, colKey: EditableColumnKey, delta: 1 | -1) => {
      let r = rowIdx + delta;
      while (r >= 0 && r < visibleStudents.length) {
        if (focusCell(r, colKey)) {
          return;
        }
        // If disabled Status cell on next row, try fallback to Medical Condition on immediate neighbor row
        if (r === rowIdx + delta && colKey === 'condition_status') {
          if (focusCell(r, 'condition_or_note')) {
            return;
          }
        }
        r += delta;
      }
    },
    [visibleStudents.length, focusCell]
  );

  const copyFromRowAbove = useCallback(
    (rowIdx: number, colKey: EditableColumnKey) => {
      if (rowIdx <= 0) return;
      const prevStu = visibleStudents[rowIdx - 1];
      const currStu = visibleStudents[rowIdx];
      if (!prevStu || !currStu) return;
      const prevBase = baselinesById.get(prevStu.student_id);
      if (!prevBase) return;
      const prevDraft = drafts[prevStu.student_id];
      const valToCopy = String(prevDraft ? prevDraft[colKey] : prevBase[colKey] || '');
      if (colKey === 'condition_status') {
        const currBase = baselinesById.get(currStu.student_id);
        const currDraft = drafts[currStu.student_id];
        const currCond = (currDraft ? currDraft.condition_or_note : currBase?.condition_or_note || '').trim();
        if (!currCond && !currBase?.primaryHealthId) return;
      }
      updateCell(currStu.student_id, colKey, valToCopy);
    },
    [visibleStudents, baselinesById, drafts, updateCell]
  );

  const handleCellKeyDown = useCallback(
    (
      e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
      rowIdx: number,
      colKey: EditableColumnKey
    ) => {
      const isSelect = e.currentTarget.tagName === 'SELECT';
      const key = getCellKey(rowIdx, colKey);
      const isTextEditing = editingCellKey === key;
      const isSuggestionCol = colKey === 'skin_problem' || colKey === 'condition_or_note';
      const isSuggestionOpenHere =
        isSuggestionCol &&
        suggestionMenu?.rowIdx === rowIdx &&
        suggestionMenu?.colKey === colKey;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setSuggestionMenu(null);
        copyFromRowAbove(rowIdx, colKey);
        return;
      }

      if (isSuggestionCol && ((e.altKey && e.key === 'ArrowDown') || e.key === 'F4')) {
        e.preventDefault();
        const stu = visibleStudents[rowIdx];
        const anchor = e.currentTarget.parentElement;
        if (stu && anchor) {
          if (isSuggestionOpenHere) {
            setSuggestionMenu(null);
          } else {
            openSuggestionMenu(stu.student_id, colKey, anchor, { rowIdx, showAll: true });
          }
        }
        return;
      }

      if (e.key === 'F2') {
        e.preventDefault();
        if (isSelect) {
          setEditingCellKey(isTextEditing ? null : key);
        } else {
          const input = e.currentTarget as HTMLInputElement;
          if (isTextEditing) {
            setEditingCellKey(null);
            input.select();
          } else {
            setEditingCellKey(key);
            const len = input.value.length;
            input.setSelectionRange(len, len);
          }
        }
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        if (
          isSuggestionOpenHere &&
          suggestionHighlightIdx >= 0 &&
          suggestionHighlightIdx < visibleSuggestionOptions.length
        ) {
          selectSuggestionOption(visibleSuggestionOptions[suggestionHighlightIdx]);
          return;
        }
        if (isSuggestionOpenHere) {
          setSuggestionMenu(null);
        }
        const delta: 1 | -1 = e.shiftKey ? -1 : 1;
        moveVerticalCell(rowIdx, colKey, delta);
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        if (isSuggestionOpenHere) {
          setSuggestionMenu(null);
        }
        findNextFocusableCell(rowIdx, colKey, e.shiftKey ? -1 : 1);
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        if (isSuggestionOpenHere) {
          setSuggestionMenu(null);
          setSuggestionHighlightIdx(-1);
          return;
        }
        if (isTextEditing) {
          setEditingCellKey(null);
          if (e.currentTarget instanceof HTMLInputElement) {
            e.currentTarget.select();
          }
        } else {
          e.currentTarget.blur();
          setActiveCell(null);
        }
        return;
      }

      if (isSelect) {
        if (!isTextEditing) {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            moveVerticalCell(rowIdx, colKey, 1);
            return;
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            moveVerticalCell(rowIdx, colKey, -1);
            return;
          }
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            findNextFocusableCell(rowIdx, colKey, 1);
            return;
          }
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            findNextFocusableCell(rowIdx, colKey, -1);
            return;
          }
          if (e.key === ' ' || (e.altKey && e.key === 'ArrowDown')) {
            setEditingCellKey(key);
            return;
          }
          const lower = e.key.toLowerCase();
          const stu = visibleStudents[rowIdx];
          if (stu) {
            if (lower === 'a' || e.key === '1') {
              e.preventDefault();
              updateCell(stu.student_id, 'condition_status', 'Active');
              return;
            }
            if (lower === 'm' || e.key === '2') {
              e.preventDefault();
              updateCell(stu.student_id, 'condition_status', 'Monitoring');
              return;
            }
            if (lower === 'r' || e.key === '3') {
              e.preventDefault();
              updateCell(stu.student_id, 'condition_status', 'Resolved');
              return;
            }
          }
        }
        return;
      }

      // Input elements
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (isSuggestionOpenHere && visibleSuggestionOptions.length > 0) {
          setSuggestionHighlightIdx((prev) =>
            prev < 0 ? 0 : (prev + 1) % visibleSuggestionOptions.length
          );
          return;
        }
        moveVerticalCell(rowIdx, colKey, 1);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (isSuggestionOpenHere && visibleSuggestionOptions.length > 0) {
          setSuggestionHighlightIdx((prev) =>
            prev <= 0 ? visibleSuggestionOptions.length - 1 : prev - 1
          );
          return;
        }
        moveVerticalCell(rowIdx, colKey, -1);
        return;
      }
      if (e.key === 'ArrowRight' && !isTextEditing) {
        e.preventDefault();
        if (isSuggestionOpenHere) setSuggestionMenu(null);
        findNextFocusableCell(rowIdx, colKey, 1);
        return;
      }
      if (e.key === 'ArrowLeft' && !isTextEditing) {
        e.preventDefault();
        if (isSuggestionOpenHere) setSuggestionMenu(null);
        findNextFocusableCell(rowIdx, colKey, -1);
        return;
      }
      if (e.key === 'Delete' && !isTextEditing) {
        const stu = visibleStudents[rowIdx];
        if (stu) {
          e.preventDefault();
          updateCell(stu.student_id, colKey, '');
        }
      }
    },
    [
      getCellKey,
      editingCellKey,
      suggestionMenu,
      suggestionHighlightIdx,
      visibleSuggestionOptions,
      openSuggestionMenu,
      selectSuggestionOption,
      copyFromRowAbove,
      moveVerticalCell,
      findNextFocusableCell,
      visibleStudents,
      updateCell,
    ]
  );

  const handleCellPaste = useCallback(
    (
      e: React.ClipboardEvent<HTMLInputElement>,
      startRowIdx: number,
      startColKey: EditableColumnKey
    ) => {
      const rawText = e.clipboardData.getData('text/plain');
      if (!rawText || (!rawText.includes('\n') && !rawText.includes('\t'))) {
        return;
      }
      e.preventDefault();

      const activePasteCols = PASTEABLE_COLUMNS.filter((c) =>
        visibleEditableColumns.includes(c)
      );
      const startColIdx = activePasteCols.indexOf(startColKey);
      if (startColIdx === -1) return;

      const lines = rawText
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .split('\n');
      if (lines.length > 1 && lines[lines.length - 1] === '') {
        lines.pop();
      }

      let pastedCells = 0;
      const updates: Array<{
        studentId: string;
        field: EditableColumnKey;
        val: string;
      }> = [];

      lines.forEach((line, rOffset) => {
        const targetStudent = visibleStudents[startRowIdx + rOffset];
        if (!targetStudent) return;
        const cells = line.split('\t');
        cells.forEach((cellVal, cOffset) => {
          const targetCol = activePasteCols[startColIdx + cOffset];
          if (!targetCol) return;
          let cleaned = cellVal.trim();
          if (targetCol === 'height_cm') {
            cleaned = cleaned.replace(/\s*cm\s*$/i, '').trim();
          } else if (targetCol === 'weight_kg') {
            cleaned = cleaned.replace(/\s*kgs?\s*$/i, '').trim();
          } else if (targetCol === 'hb_g_dl') {
            cleaned = cleaned.replace(/\s*g\s*\/?\s*dl\s*$/i, '').trim();
          }
          updates.push({
            studentId: targetStudent.student_id,
            field: targetCol,
            val: cleaned,
          });
          pastedCells += 1;
        });
      });

      if (updates.length === 0) return;

      setDrafts((prev) => {
        const next = { ...prev };
        for (const u of updates) {
          const base = baselinesById.get(u.studentId);
          if (!base) continue;
          const current: SheetRowDraft = next[u.studentId] || {
            gr_number: base.gr_number,
            height_cm: base.height_cm,
            weight_kg: base.weight_kg,
            temperature: base.temperature,
            hb_g_dl: base.hb_g_dl,
            skin_problem: base.skin_problem,
            measurement_notes: base.measurement_notes,
            condition_or_note: base.condition_or_note,
            condition_status: base.condition_status,
          };
          const updatedDraft: SheetRowDraft = {
            ...current,
            [u.field]: u.val,
          };
          if (
            u.field === 'condition_or_note' &&
            !current.condition_or_note.trim() &&
            u.val.trim() &&
            !base.primaryHealthId
          ) {
            updatedDraft.condition_status = 'Active';
          }
          const evalRes = evaluateRowDiffAndValidation(base, updatedDraft);
          if (!evalRes.isDirty) {
            delete next[u.studentId];
          } else {
            next[u.studentId] = updatedDraft;
          }
        }
        return next;
      });

      const colLabelMap: Record<EditableColumnKey, string> = {
        gr_number: 'GR Number',
        height_cm: 'Height (cm)',
        weight_kg: 'Weight (kg)',
        temperature: 'Temperature',
        hb_g_dl: 'HB (g/dl)',
        skin_problem: 'Skin Problem',
        condition_or_note: 'Medical Condition',
        condition_status: 'Status',
        measurement_notes: 'Checkup Notes',
      };
      setFeedback({
        type: 'info',
        text: `Pasted ${pastedCells} cell${pastedCells === 1 ? '' : 's'} starting at ${colLabelMap[startColKey]}. Click Save Changes when ready.`,
      });
    },
    [visibleEditableColumns, visibleStudents, baselinesById]
  );

  const handleSave = useCallback(
    async (leaveAfterSave: boolean = false) => {
      if (dirtySummary.dirtyCount === 0 || isSaving) return;

      if (dirtySummary.invalidCount > 0) {
        setFilterMode('modified');
        setFeedback({
          type: 'error',
          text:
            dirtySummary.firstErrorText ||
            `Please fix ${dirtySummary.invalidCount} highlighted row(s) before saving.`,
        });
        return;
      }

      const payloadRows: BulkStudentSheetRowPayload[] = [];
      for (const studentId of dirtySummary.dirtyIds) {
        const base = baselinesById.get(studentId);
        const draft = drafts[studentId];
        if (!base || !draft) continue;

        const evalRes = evaluateRowDiffAndValidation(base, draft);
        if (!evalRes.isDirty) continue;

        const rowPayload: BulkStudentSheetRowPayload = { student_id: studentId };

        if (evalRes.grChanged) {
          rowPayload.gr_number = draft.gr_number.trim();
        }
        if (evalRes.measurementChanged) {
          const cleanH = draft.height_cm.trim();
          const cleanW = draft.weight_kg.trim();
          const cleanHb = draft.hb_g_dl.trim();
          const cleanTemp = draft.temperature.trim();
          const cleanSkin = draft.skin_problem.trim();
          rowPayload.measurement = {
            height_cm: cleanH ? Math.round(Number(cleanH) * 10) / 10 : 0,
            weight_kg: cleanW ? Math.round(Number(cleanW) * 10) / 10 : 0,
            ...(cleanHb ? { hb_g_dl: Math.round(Number(cleanHb) * 10) / 10 } : {}),
            ...(cleanTemp ? { temperature: cleanTemp } : {}),
            ...(cleanSkin ? { skin_problem: cleanSkin } : {}),
            notes: draft.measurement_notes.trim(),
            measurement_date: measurementDate,
          };
        }
        if (evalRes.healthChanged && (draft.condition_or_note.trim() || base.primaryHealthId)) {
          rowPayload.healthProfile = {
            ...(base.primaryHealthId ? { health_record_id: base.primaryHealthId } : {}),
            condition_or_note: draft.condition_or_note.trim(),
            status: draft.condition_status,
          };
        }

        if (
          rowPayload.gr_number !== undefined ||
          rowPayload.measurement !== undefined ||
          rowPayload.healthProfile !== undefined
        ) {
          payloadRows.push(rowPayload);
        }
      }

      if (payloadRows.length === 0) return;

      setIsSaving(true);
      setFeedback(null);
      setShowUnsavedGuard(false);

      try {
        const result = await onSaveBulkSheet(payloadRows, measurementDate);
        if (result.ok) {
          setDrafts({});
          if (filterMode === 'modified') {
            setFilterMode('all');
          }
          if (leaveAfterSave) {
            onBack();
            return;
          }
          const s = result.summary;
          const details: string[] = [];
          if (s?.updatedStudentsCount) details.push(`${s.updatedStudentsCount} GR`);
          if (s?.savedMeasurementsCount) details.push(`${s.savedMeasurementsCount} Vitals & Growth`);
          if (s?.savedHealthProfilesCount) details.push(`${s.savedHealthProfilesCount} Medical`);
          setFeedback({
            type: 'success',
            text:
              details.length > 0
                ? `Saved ${s?.totalRowsUpdated || payloadRows.length} student row(s): ${details.join(' · ')}.`
                : result.message || 'Changes saved successfully.',
          });
        } else {
          setFeedback({
            type: 'error',
            text: result.message || 'Could not save sheet changes. Please try again.',
          });
        }
      } finally {
        setIsSaving(false);
      }
    },
    [dirtySummary, isSaving, baselinesById, drafts, measurementDate, onSaveBulkSheet, filterMode, onBack]
  );

  // Ctrl+S / Cmd+S shortcut to save directly from the sheet
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (dirtySummary.dirtyCount > 0 && !isSaving) {
          void handleSave(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dirtySummary.dirtyCount, isSaving, handleSave]);

  const handleBackClick = () => {
    if (dirtySummary.dirtyCount > 0) {
      setShowUnsavedGuard(true);
      return;
    }
    onBack();
  };

  const stepClass = (delta: -1 | 1) => {
    if (sections.length === 0) return;
    if (selectedSection === 'ALL') {
      setSelectedSection(sections[0]);
      return;
    }
    const idx = sections.indexOf(selectedSection);
    const nextIdx = (idx + delta + sections.length) % sections.length;
    setSelectedSection(sections[nextIdx]);
    if (filterMode === 'modified') setFilterMode('all');
  };

  const showClassColumn = selectedSection === 'ALL' || filterMode === 'modified';
  const showGrCol = columnMode === 'all' || columnMode === 'gr';
  const showMeasCols = columnMode === 'all' || columnMode === 'measurements';
  const showMedicalCols = columnMode === 'all' || columnMode === 'medical';
  const lastVisibleCol: EditableColumnKey = showMeasCols
    ? 'measurement_notes'
    : showMedicalCols
      ? 'condition_status'
      : 'gr_number';

  return (
    <div className="max-w-[1440px] mx-auto space-y-2.5 pb-2">

      {/* SLIM SINGLE-ROW HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleBackClick}
            aria-label="Back to desk"
            title="Back"
            className="hidden sm:inline-flex h-8 w-8 text-zinc-500 bg-white border border-zinc-200/90 rounded-lg hover:bg-zinc-50 hover:text-zinc-950 transition-colors items-center justify-center cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <h1 className="text-lg sm:text-xl font-semibold text-zinc-950 font-display tracking-tight truncate">
            Vitals
          </h1>
          <span className="hidden sm:inline text-xs text-zinc-500 tabular-nums whitespace-nowrap">
            {selectedSection === 'ALL' ? 'All classes' : selectedSection} · {classStats.total} students
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Checkup Date (Desktop inline custom picker) */}
          <div
            title="Checkup date for new measurements"
            className="hidden md:flex items-center gap-1.5 bg-white border border-zinc-200/90 rounded-lg px-2.5 h-8 shrink-0"
          >
            <span className="text-xs font-medium text-zinc-500 whitespace-nowrap">Date</span>
            <DateTimePicker
              id="sheet-measurement-date"
              mode="date"
              size="xs"
              variant="inline"
              ariaLabel="Checkup date"
              value={measurementDate}
              onChange={(val) => {
                if (val) setMeasurementDate(val);
              }}
              required
            />
          </div>

          {dirtySummary.dirtyCount > 0 && (
            <button
              type="button"
              onClick={discardAllChanges}
              disabled={isSaving}
              className="h-8 px-2.5 text-xs font-medium text-zinc-600 bg-white border border-zinc-200/90 rounded-lg hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5 text-zinc-500" />
              <span>Undo all</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSave(false)}
            disabled={dirtySummary.dirtyCount === 0 || isSaving}
            className={`h-8 px-3.5 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              dirtySummary.dirtyCount === 0 || isSaving
                ? 'bg-zinc-100 text-zinc-400 border border-zinc-200/80 cursor-default'
                : 'text-white bg-zinc-900 hover:bg-zinc-800 cursor-pointer'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>
              {isSaving
                ? 'Saving...'
                : dirtySummary.dirtyCount > 0
                  ? `Save (${dirtySummary.dirtyCount})`
                  : 'Saved'}
            </span>
          </button>
        </div>
      </div>

      {/* UNSAVED CHANGES INLINE GUARD */}
      {showUnsavedGuard && dirtySummary.dirtyCount > 0 && (
        <div
          role="alert"
          className="bg-amber-50 border border-amber-200/90 rounded-xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2 text-xs text-amber-950">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              You have <strong className="font-semibold">{dirtySummary.dirtyCount}</strong> unsaved
              {dirtySummary.dirtyCount === 1 ? ' change' : ' changes'}. Save before leaving?
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowUnsavedGuard(false)}
              className="h-8 px-3 text-xs font-medium text-amber-900 bg-white border border-amber-200 rounded-lg hover:bg-amber-100/50 cursor-pointer"
            >
              Stay
            </button>
            <button
              type="button"
              onClick={() => {
                setDrafts({});
                setShowUnsavedGuard(false);
                onBack();
              }}
              className="h-8 px-3 text-xs font-medium text-rose-700 bg-white border border-rose-200 rounded-lg hover:bg-rose-50 cursor-pointer"
            >
              Leave without saving
            </button>
            <button
              type="button"
              onClick={() => void handleSave(true)}
              disabled={isSaving}
              className="h-8 px-3 text-xs font-semibold text-white bg-zinc-900 rounded-lg hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
            >
              Save &amp; leave
            </button>
          </div>
        </div>
      )}

      {/* FEEDBACK BANNER */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`banner-enter rounded-xl px-3.5 py-2 border flex items-center justify-between gap-3 text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
              : feedback.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : 'bg-zinc-100/90 border-zinc-200 text-zinc-800'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : feedback.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            ) : (
              <ClipboardPaste className="w-4 h-4 text-zinc-500 shrink-0 mt-0.5" />
            )}
            <span className="font-medium leading-snug">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Close message"
            className="w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-black/5 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* VALIDATION CALLOUT */}
      {dirtySummary.invalidCount > 0 && dirtySummary.firstErrorText && (
        <div
          role="alert"
          className="banner-enter bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900"
        >
          <span className="flex items-start gap-2 font-medium min-w-0 flex-1">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="leading-snug">{dirtySummary.firstErrorText}</span>
          </span>
          <button
            type="button"
            onClick={() => setFilterMode('modified')}
            className="h-8 sm:h-auto px-2 sm:px-0 text-xs font-semibold text-rose-800 hover:text-rose-950 underline underline-offset-2 shrink-0 cursor-pointer"
          >
            Review ({dirtySummary.invalidCount})
          </button>
        </div>
      )}

      {/* UNIFIED SINGLE-SURFACE WORKSHEET */}
      <section className="bg-white border border-zinc-200/90 rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
        {/* STRIP 1: CLASS TABS */}
        <div className="px-3 bg-zinc-50/70 border-b border-zinc-200/80">
          {sections.length <= 10 ? (
            <div
              role="tablist"
              aria-label="Choose class"
              className="flex items-center gap-0.5 overflow-x-auto -mb-px"
            >
              {sections.map((sec) => {
                const isActive = selectedSection === sec;
                const dirtyInSec = dirtySummary.dirtyBySection.get(sec) || 0;
                return (
                  <button
                    key={sec}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setSelectedSection(sec);
                      if (filterMode === 'modified') setFilterMode('all');
                    }}
                    className={`relative h-9 px-3 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums inline-flex items-center gap-1.5 border-b-2 ${
                      isActive
                        ? 'border-zinc-950 text-zinc-950 font-semibold bg-white/80'
                        : 'border-transparent text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100/60 font-medium'
                    }`}
                  >
                    <span>{sec}</span>
                    <span className="text-xs text-zinc-500">
                      {classStudentCounts.get(sec) || 0}
                    </span>
                    {dirtyInSec > 0 && (
                      <span
                        title={`${dirtyInSec} unsaved`}
                        className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                      />
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                role="tab"
                aria-selected={selectedSection === 'ALL'}
                onClick={() => {
                  setSelectedSection('ALL');
                  if (filterMode === 'modified') setFilterMode('all');
                }}
                className={`relative h-9 px-3 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums inline-flex items-center gap-1.5 border-b-2 ${
                  selectedSection === 'ALL'
                    ? 'border-zinc-950 text-zinc-950 font-semibold bg-white/80'
                    : 'border-transparent text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100/60 font-medium'
                }`}
              >
                <span>All</span>
                <span className="text-xs text-zinc-500">
                  {students.length}
                </span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 py-1.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => stepClass(-1)}
                aria-label="Previous class"
                className="h-8 w-8 rounded-lg border border-zinc-200/90 bg-white flex items-center justify-center text-zinc-600 hover:bg-zinc-50 cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="min-w-[190px]">
                <CustomSelect
                  id="sheet-class-select"
                  ariaLabel="Choose class"
                  size="sm"
                  value={selectedSection}
                  onChange={(val) => {
                    setSelectedSection(val);
                    if (filterMode === 'modified') setFilterMode('all');
                  }}
                  menuMinWidth={210}
                  options={[
                    ...sections.map((sec) => ({
                      value: sec,
                      label: `${sec} (${classStudentCounts.get(sec) || 0})`,
                    })),
                    { value: 'ALL', label: `All classes (${students.length})` },
                  ]}
                  className="w-full"
                />
              </div>
              <button
                type="button"
                onClick={() => stepClass(1)}
                aria-label="Next class"
                className="h-8 w-8 rounded-lg border border-zinc-200/90 bg-white flex items-center justify-center text-zinc-600 hover:bg-zinc-50 cursor-pointer shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* STRIP 2: CLEAN COMPACT TOOLBAR */}
        <div className="px-3 py-1.5 bg-white border-b border-zinc-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 min-w-0">
            {/* Search */}
            <div className="relative sm:w-52 md:w-60 shrink-0">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                aria-label="Find student by name, roll number, or GR number"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search student or roll..."
                className="w-full h-10 sm:h-8 pl-8 pr-9 sm:pr-7 text-xs text-zinc-950 bg-zinc-50/70 border border-zinc-200/80 rounded-lg placeholder:text-zinc-400 focus:bg-white focus:outline-none focus:border-zinc-900 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 sm:w-6 sm:h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Mobile Checkup Date */}
            <div className="flex md:hidden items-center gap-2 bg-zinc-50/70 border border-zinc-200/80 rounded-lg px-2.5 h-10 sm:h-8">
              <span className="text-xs font-medium text-zinc-500 whitespace-nowrap">Date</span>
              <DateTimePicker
                mode="date"
                size="xs"
                variant="inline"
                ariaLabel="Checkup date"
                value={measurementDate}
                onChange={(val) => {
                  if (val) setMeasurementDate(val);
                }}
                required
                className="flex-1 min-w-0"
              />
            </div>

            {filterMode === 'modified' && (
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className="h-7 px-2.5 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100/80 border border-amber-200/80 rounded-md transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1"
              >
                <span>Showing edited ({dirtySummary.dirtyCount})</span>
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Right Controls: Compact Columns Dropdown + Keyboard Shortcuts Popover */}
          <div className="hidden sm:flex items-center gap-1.5 shrink-0">
            <div className="w-[144px]">
              <CustomSelect
                ariaLabel="Choose columns"
                size="xs"
                value={columnMode}
                onChange={(val) => setColumnMode(val as SheetColumnMode)}
                menuMinWidth={168}
                options={[
                  { value: 'all', label: 'All columns' },
                  { value: 'gr', label: 'GR numbers only' },
                  { value: 'measurements', label: 'Vitals & growth' },
                  { value: 'medical', label: 'Medical notes' },
                ]}
              />
            </div>

            <div ref={shortcutsRef} className="relative">
              <button
                type="button"
                onClick={() => setShowShortcuts((prev) => !prev)}
                aria-label="Keyboard shortcuts"
                aria-expanded={showShortcuts}
                title="Keyboard shortcuts"
                className={`h-8 w-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                  showShortcuts
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-white text-zinc-500 border-zinc-200/90 hover:text-zinc-900 hover:bg-zinc-50'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5" />
              </button>

              {showShortcuts && (
                <div
                  role="dialog"
                  aria-label="Keyboard shortcuts"
                  className="dropdown-enter-down absolute right-0 mt-1.5 w-64 bg-white border border-zinc-200/90 rounded-xl shadow-lg p-3 z-50 text-xs space-y-2"
                >
                  <p className="font-semibold text-zinc-900">Keyboard shortcuts</p>
                  <div className="space-y-1.5 text-xs text-zinc-600">
                    {[
                      ['↑ ↓ ← →', 'Move between cells'],
                      ['Enter / Tab', 'Next row / next cell'],
                      ['F2 / Dbl-click', 'Edit inside cell'],
                      ['Ctrl + D', 'Copy cell above'],
                      ['Delete', 'Clear cell'],
                      ['Ctrl + V', 'Paste from Excel'],
                      ['Ctrl + S', 'Save changes'],
                    ].map(([keys, desc]) => (
                      <div key={keys} className="flex items-center justify-between gap-2">
                        <span className="text-zinc-500">{desc}</span>
                        <kbd className="px-1.5 py-0.5 text-[11px] font-medium text-zinc-700 bg-zinc-100 border border-zinc-200/80 rounded font-sans whitespace-nowrap">
                          {keys}
                        </kbd>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* EMPTY STATE OR DESKTOP SPREADSHEET GRID */}
        {visibleStudents.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-1.5 bg-white">
            <Table2 className="w-6 h-6 text-zinc-300 mx-auto" />
            <p className="text-sm font-medium text-zinc-700">
              {filterMode === 'modified' ? 'No unsaved changes yet' : 'No matching students'}
            </p>
            <p className="text-xs text-zinc-500">
              {filterMode === 'modified'
                ? 'Any edits you make in the sheet will appear here.'
                : 'Try another class or clear your search.'}
            </p>
          </div>
        ) : (
          <div className="hidden sm:block">
            {/* DATA GRID (FITS FULL FRAME + SMART FOOTER CLEANLY ABOVE THE FOLD) */}
            <div
              ref={tableContainerRef}
              className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-258px)] min-h-[340px]"
            >
              <table className="w-full border-collapse text-center">
                <thead className="sticky top-0 z-20 bg-zinc-50 border-b border-zinc-200">
                  <tr className="text-xs font-medium text-zinc-500">
                    <th
                      scope="col"
                      className="sticky top-0 left-0 z-30 w-[46px] min-w-[46px] px-2 py-2 text-center align-middle border-r border-zinc-200/80 bg-zinc-50"
                    >
                      Roll
                    </th>
                    <th
                      scope="col"
                      className="sticky top-0 left-[46px] z-30 w-[215px] min-w-[215px] max-w-[215px] px-3 py-2 text-left align-middle border-r border-zinc-200 bg-zinc-50"
                    >
                      Student
                    </th>
                    {showClassColumn && (
                      <th
                        scope="col"
                        className="w-[78px] px-2.5 py-2 text-center align-middle border-r border-zinc-200/80 whitespace-nowrap bg-zinc-50"
                      >
                        Class
                      </th>
                    )}
                    {showGrCol && (
                      <th
                        scope="col"
                        className={`w-[92px] px-2.5 py-2 text-center align-middle whitespace-nowrap ${
                          lastVisibleCol === 'gr_number' ? 'border-r-0' : 'border-r border-zinc-200/80'
                        } ${
                          activeCell?.colKey === 'gr_number'
                            ? 'bg-zinc-100/90 text-zinc-950 font-semibold shadow-[inset_0_-2px_0_0_#18181b]'
                            : 'bg-zinc-50'
                        }`}
                      >
                        GR No.
                      </th>
                    )}
                    {showMeasCols && (
                      <>
                        <th
                          scope="col"
                          className={`w-[78px] px-2 py-2 text-center align-middle border-r border-zinc-200/80 whitespace-nowrap ${
                            activeCell?.colKey === 'height_cm'
                              ? 'bg-zinc-100/90 text-zinc-950 font-semibold shadow-[inset_0_-2px_0_0_#18181b]'
                              : 'bg-zinc-50'
                          }`}
                        >
                          Height (cm)
                        </th>
                        <th
                          scope="col"
                          className={`w-[78px] px-2 py-2 text-center align-middle border-r border-zinc-200/80 whitespace-nowrap ${
                            activeCell?.colKey === 'weight_kg'
                              ? 'bg-zinc-100/90 text-zinc-950 font-semibold shadow-[inset_0_-2px_0_0_#18181b]'
                              : 'bg-zinc-50'
                          }`}
                        >
                          Weight (kg)
                        </th>
                        <th
                          scope="col"
                          className="w-[52px] px-2 py-2 text-center align-middle border-r border-zinc-200/80 whitespace-nowrap bg-zinc-50"
                        >
                          BMI
                        </th>
                        <th
                          scope="col"
                          className={`w-[80px] px-2 py-2 text-center align-middle border-r border-zinc-200/80 whitespace-nowrap ${
                            activeCell?.colKey === 'temperature'
                              ? 'bg-zinc-100/90 text-zinc-950 font-semibold shadow-[inset_0_-2px_0_0_#18181b]'
                              : 'bg-zinc-50'
                          }`}
                        >
                          Temp
                        </th>
                        <th
                          scope="col"
                          className={`w-[78px] px-2 py-2 text-center align-middle border-r border-zinc-200/80 whitespace-nowrap ${
                            activeCell?.colKey === 'hb_g_dl'
                              ? 'bg-zinc-100/90 text-zinc-950 font-semibold shadow-[inset_0_-2px_0_0_#18181b]'
                              : 'bg-zinc-50'
                          }`}
                        >
                          HB (g/dl)
                        </th>
                        <th
                          scope="col"
                          className={`w-[156px] min-w-[148px] px-2.5 py-2 text-center align-middle border-r border-zinc-200/80 whitespace-nowrap ${
                            activeCell?.colKey === 'skin_problem'
                              ? 'bg-zinc-100/90 text-zinc-950 font-semibold shadow-[inset_0_-2px_0_0_#18181b]'
                              : 'bg-zinc-50'
                          }`}
                        >
                          Skin
                        </th>
                      </>
                    )}
                    {showMedicalCols && (
                      <>
                        <th
                          scope="col"
                          className={`min-w-[180px] px-2.5 py-2 text-center align-middle border-r border-zinc-200/80 whitespace-nowrap ${
                            activeCell?.colKey === 'condition_or_note'
                              ? 'bg-zinc-100/90 text-zinc-950 font-semibold shadow-[inset_0_-2px_0_0_#18181b]'
                              : 'bg-zinc-50'
                          }`}
                        >
                          Condition / Allergy
                        </th>
                        <th
                          scope="col"
                          className={`w-[104px] min-w-[104px] px-2 py-2 text-center align-middle whitespace-nowrap ${
                            lastVisibleCol === 'condition_status'
                              ? 'border-r-0'
                              : 'border-r border-zinc-200/80'
                          } ${
                            activeCell?.colKey === 'condition_status'
                              ? 'bg-zinc-100/90 text-zinc-950 font-semibold shadow-[inset_0_-2px_0_0_#18181b]'
                              : 'bg-zinc-50'
                          }`}
                        >
                          Status
                        </th>
                      </>
                    )}
                    {showMeasCols && (
                      <th
                        scope="col"
                        className={`min-w-[130px] px-2.5 py-2 text-center align-middle border-r-0 whitespace-nowrap ${
                          activeCell?.colKey === 'measurement_notes'
                            ? 'bg-zinc-100/90 text-zinc-950 font-semibold shadow-[inset_0_-2px_0_0_#18181b]'
                            : 'bg-zinc-50'
                        }`}
                      >
                        Notes
                      </th>
                    )}
                  </tr>
                </thead>

                <tbody className="divide-y divide-zinc-200/70 text-[13px]">
                  {visibleStudents.map((stu, rowIdx) => {
                    const base = baselinesById.get(stu.student_id)!;
                    const draft = drafts[stu.student_id];
                    const grVal = draft ? draft.gr_number : base.gr_number;
                    const heightVal = draft ? draft.height_cm : base.height_cm;
                    const weightVal = draft ? draft.weight_kg : base.weight_kg;
                    const tempVal = draft ? draft.temperature : base.temperature;
                    const hbVal = draft ? draft.hb_g_dl : base.hb_g_dl;
                    const skinVal = draft ? draft.skin_problem : base.skin_problem;
                    const condVal = draft ? draft.condition_or_note : base.condition_or_note;
                    const statusVal = draft ? draft.condition_status : base.condition_status;
                    const notesVal = draft ? draft.measurement_notes : base.measurement_notes;

                    const evalRes = evaluateRowDiffAndValidation(base, draft);
                    const hNum = Number(heightVal.trim());
                    const wNum = Number(weightVal.trim());
                    const liveBmi: number | null =
                      !evalRes.heightError &&
                      !evalRes.weightError &&
                      heightVal.trim() &&
                      weightVal.trim() &&
                      Number.isFinite(hNum) &&
                      Number.isFinite(wNum)
                        ? (calculateBmi(hNum, wNum) ?? null)
                        : null;

                    const isRowActive = activeCell?.rowIdx === rowIdx;

                    // Solid opaque backgrounds for sticky left columns so scrolling cells never bleed through
                    const stickyCellBg = evalRes.error
                      ? 'bg-[#fff1f2]'
                      : evalRes.isDirty
                        ? 'bg-[#fffbeb]'
                        : isRowActive
                          ? 'bg-zinc-100'
                          : rowIdx % 2 === 1
                            ? 'bg-[#fafafa] group-hover:bg-zinc-100'
                            : 'bg-white group-hover:bg-zinc-50';

                    const rowBg = evalRes.error
                      ? 'bg-rose-50/60'
                      : evalRes.isDirty
                        ? 'bg-amber-50/55'
                        : isRowActive
                          ? 'bg-zinc-100/55'
                          : rowIdx % 2 === 1
                            ? 'bg-zinc-50/35 hover:bg-zinc-100/45'
                            : 'bg-white hover:bg-zinc-50/75';

                    const hasConditionText = condVal.trim().length > 0;

                    const getCellFocusProps = (colKey: EditableColumnKey) => {
                      const key = getCellKey(rowIdx, colKey);
                      const isEditing = editingCellKey === key;
                      return {
                        onFocus: (e: React.FocusEvent<HTMLInputElement>) => {
                          setActiveCell({ rowIdx, colKey });
                          ensureCellVisible(e.currentTarget);
                          setSuggestionMenu((prev) =>
                            prev && (prev.rowIdx !== rowIdx || prev.colKey !== colKey)
                              ? null
                              : prev
                          );
                        },
                        onMouseDown: () => {
                          const alreadyActive =
                            activeCell?.rowIdx === rowIdx && activeCell?.colKey === colKey;
                          if (alreadyActive && editingCellKey !== key) {
                            setEditingCellKey(key);
                          } else if (!alreadyActive) {
                            setEditingCellKey(null);
                          }
                        },
                        onDoubleClick: () => {
                          setEditingCellKey(key);
                        },
                        focusRingClass: isEditing
                          ? 'focus:ring-zinc-900'
                          : 'focus:ring-zinc-900',
                      };
                    };

                    return (
                      <tr key={stu.student_id} className={`group transition-colors ${rowBg}`}>
                        {/* Roll (Sticky Left) */}
                        <td
                          className={`sticky left-0 z-10 w-[46px] min-w-[46px] px-2 h-9 text-center align-middle text-xs font-medium tabular-nums border-r border-zinc-200/70 transition-colors ${
                            isRowActive
                              ? 'bg-zinc-900 text-white font-semibold'
                              : `${stickyCellBg} ${
                                  evalRes.error
                                    ? 'text-rose-700'
                                    : evalRes.isDirty
                                      ? 'text-amber-800'
                                      : 'text-zinc-400'
                                }`
                          }`}
                        >
                          {stu.roll_number || '—'}
                        </td>

                        {/* Student Name (Sticky Left, clean left-aligned text) */}
                        <td
                          className={`sticky left-[46px] z-10 w-[215px] min-w-[215px] max-w-[215px] px-3 h-9 text-left align-middle border-r border-zinc-200 transition-colors ${stickyCellBg}`}
                          title={
                            evalRes.error
                              ? evalRes.error
                              : base.lastMeasurementDate
                                ? `Last checkup: ${base.lastMeasurementDate}`
                                : stu.full_name
                          }
                        >
                          <div className="flex items-center justify-start min-w-0">
                            <span className="font-medium text-zinc-900 truncate">
                              {stu.full_name}
                            </span>
                          </div>
                        </td>

                        {/* Class */}
                        {showClassColumn && (
                          <td className="px-2.5 h-9 text-center align-middle text-xs text-zinc-500 whitespace-nowrap border-r border-zinc-200/70">
                            {stu.section}
                          </td>
                        )}

                        {/* GR Number */}
                        {showGrCol && (() => {
                          const cellProps = getCellFocusProps('gr_number');
                          return (
                            <td
                              className={`p-0 h-9 text-center align-middle ${
                                lastVisibleCol === 'gr_number'
                                  ? 'border-r-0'
                                  : 'border-r border-zinc-200/70'
                              }`}
                            >
                              <input
                                type="text"
                                data-sheet-row={rowIdx}
                                data-sheet-col="gr_number"
                                aria-label={`${stu.full_name} GR Number`}
                                value={grVal}
                                maxLength={40}
                                placeholder="GR #"
                                onFocus={cellProps.onFocus}
                                onMouseDown={cellProps.onMouseDown}
                                onDoubleClick={cellProps.onDoubleClick}
                                onChange={(e) => updateCell(stu.student_id, 'gr_number', e.target.value)}
                                onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'gr_number')}
                                onPaste={(e) => handleCellPaste(e, rowIdx, 'gr_number')}
                                className={`w-full h-9 px-2 text-[13px] text-center tabular-nums bg-transparent text-zinc-900 placeholder:opacity-0 focus:placeholder:opacity-100 placeholder:text-zinc-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-inset ${cellProps.focusRingClass} ${
                                  evalRes.grError ? 'ring-2 ring-inset ring-rose-500 bg-rose-50/40' : ''
                                }`}
                              />
                            </td>
                          );
                        })()}

                        {/* Height, Weight, BMI, Temp, HB (g/dl), Skin */}
                        {showMeasCols && (
                          <>
                            {(() => {
                              const cellProps = getCellFocusProps('height_cm');
                              return (
                                <td className="p-0 h-9 text-center align-middle border-r border-zinc-200/70">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    data-sheet-row={rowIdx}
                                    data-sheet-col="height_cm"
                                    aria-label={`${stu.full_name} Height in cm`}
                                    value={heightVal}
                                    placeholder="cm"
                                    onFocus={cellProps.onFocus}
                                    onMouseDown={cellProps.onMouseDown}
                                    onDoubleClick={cellProps.onDoubleClick}
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      if (/^\d{0,3}(\.\d{0,2})?$/.test(v)) {
                                        updateCell(stu.student_id, 'height_cm', v);
                                      }
                                    }}
                                    onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'height_cm')}
                                    onPaste={(e) => handleCellPaste(e, rowIdx, 'height_cm')}
                                    className={`w-full h-9 px-2 text-[13px] text-center tabular-nums bg-transparent text-zinc-900 placeholder:opacity-0 focus:placeholder:opacity-100 placeholder:text-zinc-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-inset ${cellProps.focusRingClass} ${
                                      evalRes.heightError ? 'ring-2 ring-inset ring-rose-500 bg-rose-50/40' : ''
                                    }`}
                                  />
                                </td>
                              );
                            })()}

                            {(() => {
                              const cellProps = getCellFocusProps('weight_kg');
                              return (
                                <td className="p-0 h-9 text-center align-middle border-r border-zinc-200/70">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    data-sheet-row={rowIdx}
                                    data-sheet-col="weight_kg"
                                    aria-label={`${stu.full_name} Weight in kg`}
                                    value={weightVal}
                                    placeholder="kg"
                                    onFocus={cellProps.onFocus}
                                    onMouseDown={cellProps.onMouseDown}
                                    onDoubleClick={cellProps.onDoubleClick}
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      if (/^\d{0,3}(\.\d{0,2})?$/.test(v)) {
                                        updateCell(stu.student_id, 'weight_kg', v);
                                      }
                                    }}
                                    onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'weight_kg')}
                                    onPaste={(e) => handleCellPaste(e, rowIdx, 'weight_kg')}
                                    className={`w-full h-9 px-2 text-[13px] text-center tabular-nums bg-transparent text-zinc-900 placeholder:opacity-0 focus:placeholder:opacity-100 placeholder:text-zinc-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-inset ${cellProps.focusRingClass} ${
                                      evalRes.weightError ? 'ring-2 ring-inset ring-rose-500 bg-rose-50/40' : ''
                                    }`}
                                  />
                                </td>
                              );
                            })()}

                            <td className="px-2 h-9 text-center align-middle tabular-nums text-xs border-r border-zinc-200/70 bg-zinc-50/35">
                              {liveBmi !== null ? (
                                <span className="font-medium text-zinc-700">{liveBmi.toFixed(1)}</span>
                              ) : (
                                <span className="text-zinc-300">—</span>
                              )}
                            </td>

                            {(() => {
                              const cellProps = getCellFocusProps('temperature');
                              return (
                                <td className="p-0 h-9 text-center align-middle border-r border-zinc-200/70">
                                  <input
                                    type="text"
                                    data-sheet-row={rowIdx}
                                    data-sheet-col="temperature"
                                    aria-label={`${stu.full_name} Temperature`}
                                    value={tempVal}
                                    maxLength={24}
                                    placeholder="98.6°F"
                                    onFocus={cellProps.onFocus}
                                    onMouseDown={cellProps.onMouseDown}
                                    onDoubleClick={cellProps.onDoubleClick}
                                    onChange={(e) => updateCell(stu.student_id, 'temperature', e.target.value)}
                                    onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'temperature')}
                                    onPaste={(e) => handleCellPaste(e, rowIdx, 'temperature')}
                                    className={`w-full h-9 px-2 text-[13px] text-center tabular-nums bg-transparent text-zinc-900 placeholder:opacity-0 focus:placeholder:opacity-100 placeholder:text-zinc-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-inset ${cellProps.focusRingClass} ${
                                      evalRes.tempError ? 'ring-2 ring-inset ring-rose-500 bg-rose-50/40' : ''
                                    }`}
                                  />
                                </td>
                              );
                            })()}

                            {(() => {
                              const cellProps = getCellFocusProps('hb_g_dl');
                              return (
                                <td className="p-0 h-9 text-center align-middle border-r border-zinc-200/70">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    data-sheet-row={rowIdx}
                                    data-sheet-col="hb_g_dl"
                                    aria-label={`${stu.full_name} HB in g/dl`}
                                    value={hbVal}
                                    placeholder="g/dl"
                                    onFocus={cellProps.onFocus}
                                    onMouseDown={cellProps.onMouseDown}
                                    onDoubleClick={cellProps.onDoubleClick}
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      if (/^\d{0,2}(\.\d{0,1})?$/.test(v)) {
                                        updateCell(stu.student_id, 'hb_g_dl', v);
                                      }
                                    }}
                                    onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'hb_g_dl')}
                                    onPaste={(e) => handleCellPaste(e, rowIdx, 'hb_g_dl')}
                                    className={`w-full h-9 px-2 text-[13px] text-center tabular-nums bg-transparent text-zinc-900 placeholder:opacity-0 focus:placeholder:opacity-100 placeholder:text-zinc-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-inset ${cellProps.focusRingClass} ${
                                      evalRes.hbError ? 'ring-2 ring-inset ring-rose-500 bg-rose-50/40' : ''
                                    }`}
                                  />
                                </td>
                              );
                            })()}

                            {(() => {
                              const cellProps = getCellFocusProps('skin_problem');
                              const isSkinFocused =
                                activeCell?.rowIdx === rowIdx &&
                                activeCell?.colKey === 'skin_problem';
                              const isSkinMenuOpen =
                                suggestionMenu?.rowIdx === rowIdx &&
                                suggestionMenu?.colKey === 'skin_problem';
                              return (
                                <td className="p-0 h-9 text-center align-middle border-r border-zinc-200/70">
                                  <div className="group/cell relative flex items-center w-full h-9">
                                    <input
                                      type="text"
                                      autoComplete="off"
                                      role="combobox"
                                      aria-autocomplete="list"
                                      aria-expanded={isSkinMenuOpen}
                                      data-sheet-row={rowIdx}
                                      data-sheet-col="skin_problem"
                                      aria-label={`${stu.full_name} Skin Problem`}
                                      value={skinVal}
                                      maxLength={250}
                                      placeholder="Select or type"
                                      onFocus={cellProps.onFocus}
                                      onMouseDown={cellProps.onMouseDown}
                                      onClick={(e) => {
                                        const wrapper = e.currentTarget.parentElement;
                                        if (wrapper) {
                                          openSuggestionMenu(stu.student_id, 'skin_problem', wrapper, {
                                            rowIdx,
                                            showAll: true,
                                          });
                                        }
                                      }}
                                      onDoubleClick={cellProps.onDoubleClick}
                                      onChange={(e) => {
                                        updateCell(stu.student_id, 'skin_problem', e.target.value);
                                        const wrapper = e.currentTarget.parentElement;
                                        if (wrapper) {
                                          openSuggestionMenu(stu.student_id, 'skin_problem', wrapper, {
                                            rowIdx,
                                            showAll: false,
                                          });
                                        }
                                      }}
                                      onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'skin_problem')}
                                      onPaste={(e) => handleCellPaste(e, rowIdx, 'skin_problem')}
                                      className={`w-full h-9 pl-6 pr-6 text-[13px] text-center bg-transparent text-zinc-900 placeholder:opacity-0 focus:placeholder:opacity-100 placeholder:text-zinc-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-inset ${cellProps.focusRingClass} ${
                                        evalRes.skinError ? 'ring-2 ring-inset ring-rose-500 bg-rose-50/40' : ''
                                      }`}
                                    />
                                    <button
                                      type="button"
                                      tabIndex={-1}
                                      aria-label={`Choose skin preset for ${stu.full_name}`}
                                      onMouseDown={(e) => e.preventDefault()}
                                      onClick={(e) => {
                                        const wrapper = e.currentTarget.parentElement;
                                        if (!wrapper) return;
                                        if (isSkinMenuOpen) {
                                          setSuggestionMenu(null);
                                        } else {
                                          const inputEl = wrapper.querySelector<HTMLInputElement>('input');
                                          inputEl?.focus({ preventScroll: true });
                                          setActiveCell({ rowIdx, colKey: 'skin_problem' });
                                          openSuggestionMenu(stu.student_id, 'skin_problem', wrapper, {
                                            rowIdx,
                                            showAll: true,
                                          });
                                        }
                                      }}
                                      className={`no-press absolute right-1 top-1/2 -translate-y-1/2 w-5 h-5 rounded flex items-center justify-center transition-all duration-150 cursor-pointer ${
                                        isSkinMenuOpen
                                          ? 'opacity-100 text-zinc-900 hover:bg-zinc-100'
                                          : isSkinFocused
                                            ? 'opacity-100 text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100'
                                            : 'opacity-0 group-hover/cell:opacity-100 text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100/80'
                                      }`}
                                    >
                                      <ChevronDown
                                        className={`w-3.5 h-3.5 transition-transform duration-150 ease-out ${
                                          isSkinMenuOpen ? 'rotate-180' : ''
                                        }`}
                                      />
                                    </button>
                                  </div>
                                </td>
                              );
                            })()}
                          </>
                        )}

                        {/* Condition & Status */}
                        {showMedicalCols && (
                          <>
                            {(() => {
                              const cellProps = getCellFocusProps('condition_or_note');
                              const isCondFocused =
                                activeCell?.rowIdx === rowIdx &&
                                activeCell?.colKey === 'condition_or_note';
                              const isCondMenuOpen =
                                suggestionMenu?.rowIdx === rowIdx &&
                                suggestionMenu?.colKey === 'condition_or_note';
                              return (
                                <td className="p-0 h-9 text-center align-middle border-r border-zinc-200/70">
                                  <div className="group/cell relative flex items-center justify-center w-full h-9">
                                    <input
                                      type="text"
                                      autoComplete="off"
                                      role="combobox"
                                      aria-autocomplete="list"
                                      aria-expanded={isCondMenuOpen}
                                      data-sheet-row={rowIdx}
                                      data-sheet-col="condition_or_note"
                                      aria-label={`${stu.full_name} Medical Condition or Allergy`}
                                      value={condVal}
                                      maxLength={400}
                                      placeholder="No condition / no allergy"
                                      onFocus={cellProps.onFocus}
                                      onMouseDown={cellProps.onMouseDown}
                                      onClick={(e) => {
                                        const wrapper = e.currentTarget.parentElement;
                                        if (wrapper) {
                                          openSuggestionMenu(
                                            stu.student_id,
                                            'condition_or_note',
                                            wrapper,
                                            { rowIdx, showAll: true }
                                          );
                                        }
                                      }}
                                      onDoubleClick={cellProps.onDoubleClick}
                                      onChange={(e) => {
                                        updateCell(stu.student_id, 'condition_or_note', e.target.value);
                                        const wrapper = e.currentTarget.parentElement;
                                        if (wrapper) {
                                          openSuggestionMenu(
                                            stu.student_id,
                                            'condition_or_note',
                                            wrapper,
                                            { rowIdx, showAll: false }
                                          );
                                        }
                                      }}
                                      onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'condition_or_note')}
                                      onPaste={(e) => handleCellPaste(e, rowIdx, 'condition_or_note')}
                                      className={`w-full h-9 ${
                                        base.extraConditionsCount > 0 ? 'pl-3 pr-14' : 'pl-6 pr-6'
                                      } text-[13px] text-center bg-transparent text-zinc-900 placeholder:italic placeholder:text-zinc-400/80 focus:placeholder:text-zinc-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-inset ${cellProps.focusRingClass} ${
                                        evalRes.conditionError
                                          ? 'ring-2 ring-inset ring-rose-500 bg-rose-50/40'
                                          : ''
                                      }`}
                                    />
                                    <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                                      {base.extraConditionsCount > 0 && (
                                        <button
                                          type="button"
                                          tabIndex={-1}
                                          onClick={() => onOpenStudentProfile(stu.student_id)}
                                          title={`+${base.extraConditionsCount} more note(s) on profile`}
                                          className="px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-zinc-600 bg-zinc-100 hover:bg-zinc-200 rounded cursor-pointer"
                                        >
                                          +{base.extraConditionsCount}
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        tabIndex={-1}
                                        aria-label={`Choose condition preset for ${stu.full_name}`}
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={(e) => {
                                          const wrapper = e.currentTarget.closest('.group\\/cell') as HTMLElement | null;
                                          if (!wrapper) return;
                                          if (isCondMenuOpen) {
                                            setSuggestionMenu(null);
                                          } else {
                                            const inputEl = wrapper.querySelector<HTMLInputElement>('input');
                                            inputEl?.focus({ preventScroll: true });
                                            setActiveCell({ rowIdx, colKey: 'condition_or_note' });
                                            openSuggestionMenu(
                                              stu.student_id,
                                              'condition_or_note',
                                              wrapper,
                                              { rowIdx, showAll: true }
                                            );
                                          }
                                        }}
                                        className={`no-press w-5 h-5 rounded flex items-center justify-center transition-all duration-150 cursor-pointer ${
                                          isCondMenuOpen
                                            ? 'opacity-100 text-zinc-900 hover:bg-zinc-100'
                                            : isCondFocused
                                              ? 'opacity-100 text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100'
                                              : 'opacity-0 group-hover/cell:opacity-100 text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100/80'
                                        }`}
                                      >
                                        <ChevronDown
                                          className={`w-3.5 h-3.5 transition-transform duration-150 ease-out ${
                                            isCondMenuOpen ? 'rotate-180' : ''
                                          }`}
                                        />
                                      </button>
                                    </div>
                                  </div>
                                </td>
                              );
                            })()}

                            <td
                              className={`p-0 h-9 text-center align-middle ${
                                lastVisibleCol === 'condition_status'
                                  ? 'border-r-0'
                                  : 'border-r border-zinc-200/70'
                              }`}
                            >
                              {(() => {
                                const statusDisabled = !hasConditionText && !base.primaryHealthId;
                                const key = getCellKey(rowIdx, 'condition_status');
                                if (statusDisabled) {
                                  return (
                                    <span
                                      className="flex items-center justify-center w-full h-9 text-zinc-300 select-none text-xs"
                                      aria-label={`${stu.full_name} status not set`}
                                    >
                                      —
                                    </span>
                                  );
                                }
                                return (
                                  <div className="relative flex items-center w-full h-9">
                                    <select
                                      data-sheet-row={rowIdx}
                                      data-sheet-col="condition_status"
                                      aria-label={`${stu.full_name} Condition Status`}
                                      value={statusVal}
                                      onFocus={(e) => {
                                        setActiveCell({ rowIdx, colKey: 'condition_status' });
                                        ensureCellVisible(e.currentTarget);
                                        setSuggestionMenu(null);
                                      }}
                                      onMouseDown={() => setEditingCellKey(key)}
                                      onBlur={() => {
                                        if (editingCellKey === key) setEditingCellKey(null);
                                      }}
                                      onChange={(e) => {
                                        setEditingCellKey(null);
                                        if (!e.target.value) return;
                                        updateCell(
                                          stu.student_id,
                                          'condition_status',
                                          e.target.value as 'Active' | 'Monitoring' | 'Resolved'
                                        );
                                      }}
                                      onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'condition_status')}
                                      className={`appearance-none w-full h-9 pl-4 pr-6 text-xs text-center [text-align-last:center] bg-transparent focus:bg-white focus:outline-none focus:ring-2 focus:ring-inset focus:ring-zinc-900 cursor-pointer ${
                                        !hasConditionText
                                          ? 'text-zinc-300'
                                          : statusVal === 'Active'
                                            ? 'text-rose-700 font-semibold'
                                            : statusVal === 'Monitoring'
                                              ? 'text-amber-700 font-medium'
                                              : 'text-zinc-500 font-medium'
                                      }`}
                                    >
                                      <option value="Active">Active</option>
                                      <option value="Monitoring">Monitoring</option>
                                      <option value="Resolved">Resolved</option>
                                    </select>
                                    <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2" />
                                  </div>
                                );
                              })()}
                            </td>
                          </>
                        )}

                        {/* Notes */}
                        {showMeasCols && (() => {
                          const cellProps = getCellFocusProps('measurement_notes');
                          return (
                            <td className="p-0 h-9 text-center align-middle border-r-0">
                              <SmartAutocompleteInput
                                domain="notes"
                                data-sheet-row={rowIdx}
                                data-sheet-col="measurement_notes"
                                aria-label={`${stu.full_name} Notes`}
                                value={notesVal}
                                maxLength={300}
                                placeholder="Note..."
                                onFocus={cellProps.onFocus}
                                onMouseDown={cellProps.onMouseDown}
                                onDoubleClick={cellProps.onDoubleClick}
                                onValueChange={(val) =>
                                  updateCell(stu.student_id, 'measurement_notes', val)
                                }
                                onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'measurement_notes')}
                                onPaste={(e) => handleCellPaste(e, rowIdx, 'measurement_notes')}
                                className={`w-full h-9 px-2 text-[13px] text-center focus:text-left bg-transparent text-zinc-800 placeholder:opacity-0 focus:placeholder:opacity-100 placeholder:text-zinc-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-inset ${cellProps.focusRingClass}`}
                              />
                            </td>
                          );
                        })()}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* SMART CONTEXTUAL FOOTER (CALM STATS WHEN IDLE · QUICK ACTIONS WHEN FOCUSED) */}
            {(() => {
              const activeStudent =
                activeCell && activeCell.rowIdx >= 0 && activeCell.rowIdx < visibleStudents.length
                  ? visibleStudents[activeCell.rowIdx]
                  : null;
              const activeBase = activeStudent ? baselinesById.get(activeStudent.student_id) : null;
              const activeDraft = activeStudent ? drafts[activeStudent.student_id] : undefined;
              const activeEval =
                activeBase && activeDraft
                  ? evaluateRowDiffAndValidation(activeBase, activeDraft)
                  : null;
              const activeKey =
                activeCell && activeStudent
                  ? getCellKey(activeCell.rowIdx, activeCell.colKey)
                  : null;
              const isEditingText = Boolean(activeKey && editingCellKey === activeKey);

              return (
                <div className="px-3.5 py-1.5 min-h-[38px] bg-zinc-50/75 border-t border-zinc-200/80 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs">
                  {activeStudent && activeCell && activeBase ? (
                    <>
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-zinc-900 truncate tabular-nums">
                          #{activeStudent.roll_number || '—'} {activeStudent.full_name}
                        </span>
                        {activeBase.lastMeasurementDate && (
                          <span className="hidden lg:inline text-xs text-zinc-500 tabular-nums whitespace-nowrap">
                            · Checked {activeBase.lastMeasurementDate}
                          </span>
                        )}
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => onOpenStudentProfile(activeStudent.student_id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-950 cursor-pointer shrink-0"
                        >
                          <span>Profile</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {activeCell.colKey === 'skin_problem' &&
                          ['Normal / Clear', 'Dry Skin', 'Rashes / Allergy'].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              tabIndex={-1}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                updateCell(activeStudent.student_id, 'skin_problem', preset);
                                focusCell(activeCell.rowIdx, activeCell.colKey);
                              }}
                              className="h-7 sm:h-6 px-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-md hover:bg-zinc-100 cursor-pointer whitespace-nowrap"
                            >
                              {preset}
                            </button>
                          ))}

                        {activeCell.colKey === 'temperature' && (
                          <button
                            type="button"
                            tabIndex={-1}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              updateCell(activeStudent.student_id, 'temperature', '98.6°F');
                              focusCell(activeCell.rowIdx, activeCell.colKey);
                            }}
                            className="h-7 sm:h-6 px-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-md hover:bg-zinc-100 cursor-pointer whitespace-nowrap tabular-nums"
                          >
                            98.6°F
                          </button>
                        )}

                        {activeCell.colKey === 'condition_or_note' &&
                          ['Spectacles / Low Vision', 'Asthma', 'Dust Allergy'].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              tabIndex={-1}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                updateCell(activeStudent.student_id, 'condition_or_note', preset);
                                focusCell(activeCell.rowIdx, activeCell.colKey);
                              }}
                              className="h-7 sm:h-6 px-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-md hover:bg-zinc-100 cursor-pointer whitespace-nowrap"
                            >
                              {preset}
                            </button>
                          ))}

                        {activeEval?.isDirty && (
                          <button
                            type="button"
                            tabIndex={-1}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => undoRow(activeStudent.student_id)}
                            className="h-7 sm:h-6 px-2 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200/90 rounded-md hover:bg-amber-100 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Undo row</span>
                          </button>
                        )}

                        {activeCell.rowIdx > 0 && (
                          <button
                            type="button"
                            tabIndex={-1}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              copyFromRowAbove(activeCell.rowIdx, activeCell.colKey);
                              focusCell(activeCell.rowIdx, activeCell.colKey);
                            }}
                            title="Copy value from row above (Ctrl+D)"
                            className="h-7 sm:h-6 px-2 text-xs font-medium text-zinc-600 bg-white border border-zinc-200/90 rounded-md hover:bg-zinc-100 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <Copy className="w-3 h-3 text-zinc-500" />
                            <span>Copy above</span>
                          </button>
                        )}

                        {activeCell.colKey !== 'condition_status' && isEditingText && (
                          <button
                            type="button"
                            tabIndex={-1}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              focusCell(activeCell.rowIdx, activeCell.colKey, { editText: false })
                            }
                            className="h-7 sm:h-6 px-2 text-xs font-medium text-zinc-800 bg-zinc-100 border border-zinc-200 rounded-md cursor-pointer whitespace-nowrap"
                          >
                            Editing (Esc)
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-zinc-500 tabular-nums">
                        <span>
                          <strong className="font-semibold text-zinc-800">{visibleStudents.length}</strong>{' '}
                          {visibleStudents.length === 1 ? 'student' : 'students'}
                        </span>
                        <span className="text-zinc-300" aria-hidden="true">·</span>
                        <span>GR {classStats.withGr}/{classStats.total}</span>
                        <span className="text-zinc-300" aria-hidden="true">·</span>
                        <span>Height &amp; Weight {classStats.withHw}/{classStats.total}</span>
                        <span className="text-zinc-300" aria-hidden="true">·</span>
                        <span>
                          {classStats.withCondition}{' '}
                          {classStats.withCondition === 1 ? 'medical note' : 'medical notes'}
                        </span>
                      </div>

                      {dirtySummary.dirtyCount > 0 ? (
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-medium text-amber-800 tabular-nums">
                            {dirtySummary.dirtyCount} unsaved
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleSave(false)}
                            disabled={isSaving}
                            className="h-7 sm:h-6 px-2.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-md cursor-pointer"
                          >
                            {isSaving ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                      ) : (
                        <span className="hidden md:inline text-xs text-zinc-500">
                          Paste rows from Excel anytime
                        </span>
                      )}
                    </>
                  )}
                </div>
              );
            })()}
          </div>
        )}
      </section>

      {/* MOBILE: CLEAN CARD-BASED BULK ENTRY (NO CRAMPED HORIZONTAL SCROLLING) */}
      {visibleStudents.length > 0 && (
        <div className={`sm:hidden space-y-2.5 ${dirtySummary.dirtyCount > 0 ? 'pb-4' : ''}`}>
            {visibleStudents.map((stu) => {
              const base = baselinesById.get(stu.student_id)!;
              const draft = drafts[stu.student_id];
              const grVal = draft ? draft.gr_number : base.gr_number;
              const heightVal = draft ? draft.height_cm : base.height_cm;
              const weightVal = draft ? draft.weight_kg : base.weight_kg;
              const tempVal = draft ? draft.temperature : base.temperature;
              const hbVal = draft ? draft.hb_g_dl : base.hb_g_dl;
              const skinVal = draft ? draft.skin_problem : base.skin_problem;
              const condVal = draft ? draft.condition_or_note : base.condition_or_note;
              const statusVal = draft ? draft.condition_status : base.condition_status;
              const notesVal = draft ? draft.measurement_notes : base.measurement_notes;

              const evalRes = evaluateRowDiffAndValidation(base, draft);
              const hNum = Number(heightVal.trim());
              const wNum = Number(weightVal.trim());
              const liveBmi: number | null =
                !evalRes.heightError &&
                !evalRes.weightError &&
                heightVal.trim() &&
                weightVal.trim() &&
                Number.isFinite(hNum) &&
                Number.isFinite(wNum)
                  ? (calculateBmi(hNum, wNum) ?? null)
                  : null;
              const hasConditionText = condVal.trim().length > 0;
              const idPrefix = `mob-sheet-${stu.student_id}`;

              return (
                <div
                  key={stu.student_id}
                  className={`bg-white border rounded-2xl p-3.5 space-y-2.5 ${
                    evalRes.error
                      ? 'border-rose-300 bg-rose-50/30'
                      : evalRes.isDirty
                        ? 'border-amber-300 bg-amber-50/20'
                        : 'border-zinc-200/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="text-xs font-semibold tabular-nums text-zinc-500">
                        {stu.roll_number || '—'}
                      </span>
                      <span className="text-sm font-semibold text-zinc-950 truncate">
                        {stu.full_name}
                      </span>
                      {showClassColumn && (
                        <span className="text-xs text-zinc-500 shrink-0">{stu.section}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {liveBmi !== null && (
                        <span className="text-xs font-semibold tabular-nums text-zinc-600 mr-0.5">
                          BMI {liveBmi.toFixed(1)}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenStudentProfile(stu.student_id)}
                        aria-label={`Open profile for ${stu.full_name}`}
                        className="h-8 px-2 text-xs font-medium text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                      {evalRes.isDirty && (
                        <button
                          type="button"
                          onClick={() => undoRow(stu.student_id)}
                          aria-label={`Revert ${stu.full_name}`}
                          className="w-8 h-8 flex items-center justify-center text-amber-700 hover:bg-amber-100 rounded-lg cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {evalRes.error && (
                    <p role="alert" className="text-xs font-medium text-rose-600">{evalRes.error}</p>
                  )}

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div>
                      <label htmlFor={`${idPrefix}-gr`} className="block text-xs font-medium text-zinc-500 mb-1">
                        GR No.
                      </label>
                      <input
                        id={`${idPrefix}-gr`}
                        type="text"
                        value={grVal}
                        maxLength={40}
                        placeholder="—"
                        onChange={(e) => updateCell(stu.student_id, 'gr_number', e.target.value)}
                        className="w-full h-9 px-2.5 text-xs text-center tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-lg focus:bg-white focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                    <div>
                      <label htmlFor={`${idPrefix}-ht`} className="block text-xs font-medium text-zinc-500 mb-1">
                        Height (cm)
                      </label>
                      <input
                        id={`${idPrefix}-ht`}
                        type="text"
                        inputMode="decimal"
                        value={heightVal}
                        placeholder="cm"
                        onChange={(e) => {
                          const v = e.target.value;
                          if (/^\d{0,3}(\.\d{0,2})?$/.test(v)) {
                            updateCell(stu.student_id, 'height_cm', v);
                          }
                        }}
                        className="w-full h-9 px-2.5 text-xs text-center tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-lg focus:bg-white focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                    <div>
                      <label htmlFor={`${idPrefix}-wt`} className="block text-xs font-medium text-zinc-500 mb-1">
                        Weight (kg)
                      </label>
                      <input
                        id={`${idPrefix}-wt`}
                        type="text"
                        inputMode="decimal"
                        value={weightVal}
                        placeholder="kg"
                        onChange={(e) => {
                          const v = e.target.value;
                          if (/^\d{0,3}(\.\d{0,2})?$/.test(v)) {
                            updateCell(stu.student_id, 'weight_kg', v);
                          }
                        }}
                        className="w-full h-9 px-2.5 text-xs text-center tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-lg focus:bg-white focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-12 gap-2 text-center">
                    <div className="col-span-4">
                      <label htmlFor={`${idPrefix}-temp`} className="block text-xs font-medium text-zinc-500 mb-1">
                        Temp
                      </label>
                      <input
                        id={`${idPrefix}-temp`}
                        type="text"
                        value={tempVal}
                        maxLength={24}
                        placeholder="98.6°F"
                        onChange={(e) => updateCell(stu.student_id, 'temperature', e.target.value)}
                        className="w-full h-9 px-2.5 text-xs text-center tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-lg focus:bg-white focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                    <div className="col-span-4">
                      <label htmlFor={`${idPrefix}-hb`} className="block text-xs font-medium text-zinc-500 mb-1">
                        HB (g/dl)
                      </label>
                      <input
                        id={`${idPrefix}-hb`}
                        type="text"
                        inputMode="decimal"
                        value={hbVal}
                        placeholder="g/dl"
                        onChange={(e) => {
                          const v = e.target.value;
                          if (/^\d{0,2}(\.\d{0,1})?$/.test(v)) {
                            updateCell(stu.student_id, 'hb_g_dl', v);
                          }
                        }}
                        className="w-full h-9 px-2.5 text-xs text-center tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-lg focus:bg-white focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                    <div className="col-span-4">
                      <label htmlFor={`${idPrefix}-skin`} className="block text-xs font-medium text-zinc-500 mb-1">
                        Skin
                      </label>
                      <div className="relative flex items-center">
                        <input
                          id={`${idPrefix}-skin`}
                          type="text"
                          autoComplete="off"
                          value={skinVal}
                          maxLength={250}
                          placeholder="Select"
                          onClick={(e) => {
                            const wrapper = e.currentTarget.parentElement;
                            if (wrapper) {
                              openSuggestionMenu(stu.student_id, 'skin_problem', wrapper, {
                                showAll: true,
                              });
                            }
                          }}
                          onChange={(e) => {
                            updateCell(stu.student_id, 'skin_problem', e.target.value);
                            const wrapper = e.currentTarget.parentElement;
                            if (wrapper) {
                              openSuggestionMenu(stu.student_id, 'skin_problem', wrapper, {
                                showAll: false,
                              });
                            }
                          }}
                          className="w-full h-9 pl-2 pr-8 text-xs text-center bg-zinc-50/70 border border-zinc-200/90 rounded-lg focus:bg-white focus:outline-none focus:border-zinc-900"
                        />
                        <button
                          type="button"
                          aria-label={`Choose skin preset for ${stu.full_name}`}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            const wrapper = e.currentTarget.parentElement;
                            if (!wrapper) return;
                            const isOpenHere =
                              suggestionMenu?.studentId === stu.student_id &&
                              suggestionMenu?.colKey === 'skin_problem' &&
                              suggestionMenu?.rowIdx === undefined;
                            if (isOpenHere) {
                              setSuggestionMenu(null);
                            } else {
                              openSuggestionMenu(stu.student_id, 'skin_problem', wrapper, {
                                showAll: true,
                              });
                            }
                          }}
                          className="no-press absolute right-0.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md flex items-center justify-center text-zinc-500 hover:text-zinc-900"
                        >
                          <ChevronDown
                            className={`w-3.5 h-3.5 transition-transform duration-150 ease-out ${
                              suggestionMenu?.studentId === stu.student_id &&
                              suggestionMenu?.colKey === 'skin_problem' &&
                              suggestionMenu?.rowIdx === undefined
                                ? 'rotate-180 text-zinc-900'
                                : ''
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-12 gap-2 text-center">
                    <div className="col-span-8">
                      <div className="flex items-center justify-center gap-1.5 mb-1">
                        <label htmlFor={`${idPrefix}-cond`} className="block text-xs font-medium text-zinc-500">
                          Condition / Allergy
                        </label>
                        {base.extraConditionsCount > 0 && (
                          <button
                            type="button"
                            onClick={() => onOpenStudentProfile(stu.student_id)}
                            className="px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-zinc-600 bg-zinc-100 hover:bg-zinc-200 rounded cursor-pointer leading-none"
                          >
                            +{base.extraConditionsCount}
                          </button>
                        )}
                      </div>
                      <div className="relative flex items-center">
                        <input
                          id={`${idPrefix}-cond`}
                          type="text"
                          autoComplete="off"
                          value={condVal}
                          maxLength={400}
                          placeholder="No condition / no allergy"
                          onClick={(e) => {
                            const wrapper = e.currentTarget.parentElement;
                            if (wrapper) {
                              openSuggestionMenu(stu.student_id, 'condition_or_note', wrapper, {
                                showAll: true,
                              });
                            }
                          }}
                          onChange={(e) => {
                            updateCell(stu.student_id, 'condition_or_note', e.target.value);
                            const wrapper = e.currentTarget.parentElement;
                            if (wrapper) {
                              openSuggestionMenu(stu.student_id, 'condition_or_note', wrapper, {
                                showAll: false,
                              });
                            }
                          }}
                          className="w-full h-9 pl-2.5 pr-8 text-xs text-center bg-zinc-50/70 border border-zinc-200/90 rounded-lg placeholder:italic placeholder:text-zinc-400 focus:bg-white focus:outline-none focus:border-zinc-900"
                        />
                        <button
                          type="button"
                          aria-label={`Choose condition preset for ${stu.full_name}`}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            const wrapper = e.currentTarget.parentElement;
                            if (!wrapper) return;
                            const isOpenHere =
                              suggestionMenu?.studentId === stu.student_id &&
                              suggestionMenu?.colKey === 'condition_or_note' &&
                              suggestionMenu?.rowIdx === undefined;
                            if (isOpenHere) {
                              setSuggestionMenu(null);
                            } else {
                              openSuggestionMenu(stu.student_id, 'condition_or_note', wrapper, {
                                showAll: true,
                              });
                            }
                          }}
                          className="no-press absolute right-0.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md flex items-center justify-center text-zinc-500 hover:text-zinc-900"
                        >
                          <ChevronDown
                            className={`w-3.5 h-3.5 transition-transform duration-150 ease-out ${
                              suggestionMenu?.studentId === stu.student_id &&
                              suggestionMenu?.colKey === 'condition_or_note' &&
                              suggestionMenu?.rowIdx === undefined
                                ? 'rotate-180 text-zinc-900'
                                : ''
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                    <div className="col-span-4">
                      <label htmlFor={`${idPrefix}-status`} className="block text-xs font-medium text-zinc-500 mb-1">
                        Status
                      </label>
                      {(() => {
                        const statusDisabled = !hasConditionText && !base.primaryHealthId;
                        return (
                          <div className="relative flex items-center">
                            <select
                              id={`${idPrefix}-status`}
                              disabled={statusDisabled}
                              value={statusDisabled ? '' : statusVal}
                              onChange={(e) => {
                                if (!e.target.value) return;
                                updateCell(
                                  stu.student_id,
                                  'condition_status',
                                  e.target.value as 'Active' | 'Monitoring' | 'Resolved'
                                );
                              }}
                              className="appearance-none w-full h-9 pl-2.5 pr-6 text-xs text-center [text-align-last:center] bg-zinc-50/70 border border-zinc-200/90 rounded-lg focus:bg-white focus:outline-none focus:border-zinc-900 disabled:text-zinc-300"
                            >
                              {statusDisabled && <option value="">—</option>}
                              <option value="Active">Active</option>
                              <option value="Monitoring">Monitoring</option>
                              <option value="Resolved">Resolved</option>
                            </select>
                            {!statusDisabled && (
                              <ChevronDown className="w-3.5 h-3.5 text-zinc-500 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  <div>
                    <label htmlFor={`${idPrefix}-notes`} className="sr-only">
                      Checkup note for {stu.full_name}
                    </label>
                    <SmartAutocompleteInput
                      id={`${idPrefix}-notes`}
                      domain="notes"
                      value={notesVal}
                      maxLength={300}
                      placeholder="Optional checkup note..."
                      onValueChange={(val) =>
                        updateCell(stu.student_id, 'measurement_notes', val)
                      }
                      className="w-full h-9 px-2.5 text-xs text-center focus:text-left bg-zinc-50/50 border border-zinc-200/80 rounded-lg placeholder:text-zinc-400 focus:bg-white focus:outline-none focus:border-zinc-900"
                    />
                  </div>
                </div>
              );
            })}

            {dirtySummary.dirtyCount > 0 && (
              <div className="sticky bottom-2 z-20 bg-white/95 backdrop-blur-md border border-zinc-200/90 shadow-[0_8px_24px_-8px_rgba(15,23,42,0.22)] rounded-2xl p-3 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-amber-800 tabular-nums">
                  {dirtySummary.dirtyCount} {dirtySummary.dirtyCount === 1 ? 'student' : 'students'} edited
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={discardAllChanges}
                    disabled={isSaving}
                    className="h-10 px-3.5 text-xs font-medium text-zinc-700 bg-zinc-50 border border-zinc-200 rounded-xl cursor-pointer"
                  >
                    Undo
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSave(false)}
                    disabled={isSaving}
                    className="h-10 px-4 text-xs font-semibold text-white bg-zinc-900 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSaving ? 'Saving...' : `Save (${dirtySummary.dirtyCount})`}</span>
                  </button>
                </div>
              </div>
            )}
        </div>
      )}
      {/* SHARED PORTAL SUGGESTION DROPDOWN (SKIN & MEDICAL CONDITION CELLS) */}
      {suggestionMenu &&
        suggestionCoords &&
        (visibleSuggestionOptions.length > 0 || canCreateCustomSuggestion) &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={suggestionMenuRef}
            role="listbox"
            aria-label={
              suggestionMenu.colKey === 'skin_problem'
                ? 'Skin finding presets'
                : 'Medical condition presets'
            }
            style={{
              position: 'fixed',
              top: suggestionCoords.top !== undefined ? `${suggestionCoords.top}px` : undefined,
              bottom:
                suggestionCoords.bottom !== undefined ? `${suggestionCoords.bottom}px` : undefined,
              left: `${suggestionCoords.left}px`,
              width: `${suggestionCoords.width}px`,
              maxHeight: `${suggestionCoords.maxHeight}px`,
            }}
            className={`z-[120] overflow-y-auto no-scrollbar overscroll-contain bg-white border border-zinc-200 rounded-xl shadow-[0_12px_32px_-8px_rgba(15,23,42,0.16)] p-1 ${
              suggestionCoords.top !== undefined ? 'dropdown-enter-down' : 'dropdown-enter-up'
            }`}
          >
            {visibleSuggestionOptions.map((opt, idx) => {
              const isSelected =
                suggestionCurrentValue.trim().toLowerCase() === opt.toLowerCase();
              const isHighlighted = idx === suggestionHighlightIdx;
              return (
                <button
                  key={opt}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setSuggestionHighlightIdx(idx)}
                  onClick={() => selectSuggestionOption(opt)}
                  className={`w-full px-2.5 py-2.5 sm:py-2 rounded-lg text-left text-xs flex items-center justify-between gap-2 transition-colors duration-150 cursor-pointer ${
                    isSelected
                      ? 'bg-zinc-100 text-zinc-950 font-semibold'
                      : isHighlighted
                        ? 'bg-zinc-50 text-zinc-900 font-medium'
                        : 'text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  <span className="truncate">{opt}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-zinc-900 shrink-0" />}
                </button>
              );
            })}
            {canCreateCustomSuggestion && (
              <button
                type="button"
                role="option"
                aria-selected={false}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => selectSuggestionOption(suggestionCurrentValue.trim())}
                className="w-full mt-0.5 px-2.5 py-2.5 sm:py-2 rounded-lg text-left text-xs font-medium text-zinc-800 bg-zinc-100/80 hover:bg-zinc-200/70 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-zinc-700 shrink-0" />
                <span className="truncate">
                  Add &amp; use &ldquo;{suggestionCurrentValue.trim()}&rdquo;
                </span>
              </button>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};

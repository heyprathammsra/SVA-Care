export interface HighlightSegment {
  text: string;
  match: boolean;
}

/**
 * Splits `text` into safe React-renderable segments highlighting case-insensitive
 * occurrences of `query` (zero HTML injection / regex-safe).
 */
export function getHighlightSegments(text: string, query: string): HighlightSegment[] {
  const source = String(text ?? '');
  const trimmed = String(query ?? '').trim();
  if (!source || !trimmed) {
    return source ? [{ text: source, match: false }] : [];
  }

  const lowerSource = source.toLowerCase();
  const lowerQuery = trimmed.toLowerCase();
  const segments: HighlightSegment[] = [];
  let cursor = 0;
  let matchIndex = lowerSource.indexOf(lowerQuery, cursor);

  while (matchIndex !== -1) {
    if (matchIndex > cursor) {
      segments.push({ text: source.slice(cursor, matchIndex), match: false });
    }
    const matchEnd = matchIndex + trimmed.length;
    segments.push({ text: source.slice(matchIndex, matchEnd), match: true });
    cursor = matchEnd;
    matchIndex = lowerSource.indexOf(lowerQuery, cursor);
  }

  if (cursor < source.length) {
    segments.push({ text: source.slice(cursor), match: false });
  }

  return segments;
}

export interface StudentBmiSummary {
  bmi: string;
  numericBmi: number;
  note: string;
  tone: 'neutral' | 'teal' | 'amber';
}

/**
 * Computes BMI with a calm clinical reference cue suitable for quick school-infirmary screening.
 */
export function computeStudentBmiSummary(
  heightCm?: number | null,
  weightKg?: number | null
): StudentBmiSummary | null {
  const h = Number(heightCm);
  const w = Number(weightKg);
  if (!Number.isFinite(h) || !Number.isFinite(w) || h <= 40 || h > 240 || w <= 5 || w > 220) {
    return null;
  }
  const raw = w / Math.pow(h / 100, 2);
  if (!Number.isFinite(raw) || raw < 8 || raw > 70) {
    return null;
  }
  const rounded = Number(raw.toFixed(1));
  if (rounded < 15.0) {
    return { bmi: rounded.toFixed(1), numericBmi: rounded, note: 'Low BMI', tone: 'amber' };
  }
  if (rounded <= 24.9) {
    return { bmi: rounded.toFixed(1), numericBmi: rounded, note: 'Normal range', tone: 'teal' };
  }
  return { bmi: rounded.toFixed(1), numericBmi: rounded, note: 'Elevated BMI', tone: 'amber' };
}

export interface VisitFormProgressInput {
  hasStudent: boolean;
  hasReason: boolean;
  hasAction: boolean;
  medicineStatus: 'none' | 'given' | 'not_recorded';
  hasMedicineName: boolean;
}

export interface VisitFormProgressState {
  studentDone: boolean;
  clinicalDone: boolean;
  medicineDone: boolean;
  readyToSave: boolean;
  completedSteps: number;
}

/**
 * Evaluates live 3-step readiness for VisitEntryForm so nurses have instant visual feedback.
 */
export function computeVisitFormProgress(input: VisitFormProgressInput): VisitFormProgressState {
  const studentDone = Boolean(input.hasStudent);
  const clinicalDone = Boolean(input.hasReason && input.hasAction);
  const medicineDone =
    input.medicineStatus !== 'given' ? clinicalDone : Boolean(input.hasMedicineName);
  const readyToSave =
    studentDone &&
    clinicalDone &&
    (input.medicineStatus !== 'given' || Boolean(input.hasMedicineName));

  const completedSteps =
    (studentDone ? 1 : 0) + (clinicalDone ? 1 : 0) + (readyToSave && medicineDone ? 1 : 0);

  return {
    studentDone,
    clinicalDone,
    medicineDone,
    readyToSave,
    completedSteps,
  };
}

export type WorkspaceScreenId =
  | 'home'
  | 'new-visit'
  | 'students'
  | 'student-sheet'
  | 'daily-log'
  | 'operations'
  | 'programs'
  | 'sheets-setup'
  | 'admin-panel';

export interface BreadcrumbItem {
  id: string;
  label: string;
  targetScreen?: WorkspaceScreenId;
  clearSelectedStudent?: boolean;
  isCurrent: boolean;
}

export function buildWorkspaceBreadcrumbs(
  screen: WorkspaceScreenId,
  context?: {
    selectedStudentName?: string | null;
    adminSubtabLabel?: string | null;
    programsSubtabLabel?: string | null;
  }
): BreadcrumbItem[] {
  if (screen === 'home') return [];

  const root: BreadcrumbItem = {
    id: 'root-home',
    label: 'Infirmary Desk',
    targetScreen: 'home',
    clearSelectedStudent: true,
    isCurrent: false,
  };

  switch (screen) {
    case 'new-visit': {
      const items: BreadcrumbItem[] = [
        root,
        {
          id: 'new-visit',
          label: 'Record Visit',
          isCurrent: !context?.selectedStudentName,
        },
      ];
      if (context?.selectedStudentName) {
        items.push({
          id: 'new-visit-student',
          label: context.selectedStudentName,
          isCurrent: true,
        });
      }
      return items;
    }
    case 'students': {
      if (context?.selectedStudentName) {
        return [
          root,
          {
            id: 'students-dir',
            label: 'Student Directory',
            targetScreen: 'students',
            clearSelectedStudent: true,
            isCurrent: false,
          },
          {
            id: 'student-detail',
            label: context.selectedStudentName,
            isCurrent: true,
          },
        ];
      }
      return [root, { id: 'students-dir', label: 'Student Directory', isCurrent: true }];
    }
    case 'student-sheet':
      return [root, { id: 'student-sheet', label: 'Bulk Vitals Sheet', isCurrent: true }];
    case 'daily-log':
      return [root, { id: 'daily-log', label: 'Daily Visit Log', isCurrent: true }];
    case 'operations':
      return [root, { id: 'operations', label: 'Stock & Bills', isCurrent: true }];
    case 'programs': {
      const items: BreadcrumbItem[] = [
        root,
        {
          id: 'programs',
          label: 'Health Programs',
          isCurrent: !context?.programsSubtabLabel,
        },
      ];
      if (context?.programsSubtabLabel) {
        items.push({
          id: 'programs-sub',
          label: context.programsSubtabLabel,
          isCurrent: true,
        });
      }
      return items;
    }
    case 'sheets-setup':
      return [root, { id: 'sheets-setup', label: 'Exports & Backup', isCurrent: true }];
    case 'admin-panel': {
      const items: BreadcrumbItem[] = [
        root,
        {
          id: 'admin-panel',
          label: 'Admin Console',
          isCurrent: !context?.adminSubtabLabel,
        },
      ];
      if (context?.adminSubtabLabel) {
        items.push({
          id: 'admin-sub',
          label: context.adminSubtabLabel,
          isCurrent: true,
        });
      }
      return items;
    }
    default:
      return [root];
  }
}

/**
 * Deterministic keyboard index stepping for roster quick-navigation (`ArrowDown`, `ArrowUp`, `Home`, `End`).
 */
export function stepRosterHighlightIndex(
  currentIndex: number,
  key: 'ArrowDown' | 'ArrowUp' | 'Home' | 'End',
  totalCount: number
): number {
  if (totalCount <= 0) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return totalCount - 1;
  if (key === 'ArrowDown') {
    if (currentIndex < 0) return 0;
    return Math.min(totalCount - 1, currentIndex + 1);
  }
  if (currentIndex <= 0) return 0;
  return Math.max(0, currentIndex - 1);
}

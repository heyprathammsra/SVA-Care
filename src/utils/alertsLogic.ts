import {
  formatStudentName,
  type DoctorVisitCase,
  type HealthProfileRecord,
  type MenstrualLogRecord,
  type OpdRecord,
  type StudentRecord,
  type VisitRecord,
  type WardenDispatchRecord,
} from './nurseLogic';

export type AlertCategory = 'ongoing' | 'menstrual';

export type AlertKind =
  | 'resting'
  | 'pass'
  | 'opd_followup'
  | 'doctor_followup'
  | 'health_concern'
  | 'menstrual_irregular'
  | 'menstrual_ongoing'
  | 'menstrual_overdue'
  | 'menstrual_upcoming';

export type AlertSeverity = 'high' | 'medium' | 'low';

export interface InfirmaryAlertItem {
  id: string;
  category: AlertCategory;
  kind: AlertKind;
  severity: AlertSeverity;
  studentId: string;
  studentName: string;
  section: string;
  rollNumber: string;
  title: string;
  detail: string;
  dateLabel?: string;
  /** Live bed rest and waiting visit passes remain visible until resolved. */
  canAcknowledge: boolean;
  /** Optional references for one-click actions. */
  visitId?: string;
  dispatchId?: string;
  opdId?: string;
  doctorCaseId?: string;
  menstrualId?: string;
}

export interface InfirmaryAlertsSummary {
  items: InfirmaryAlertItem[];
  ongoingCount: number;
  menstrualCount: number;
  highSeverityCount: number;
  totalCount: number;
}

export interface BuildAlertsInput {
  students: StudentRecord[];
  visits: VisitRecord[];
  healthProfiles: HealthProfileRecord[];
  dispatches?: WardenDispatchRecord[];
  opdRecords?: OpdRecord[];
  doctorVisitCases?: DoctorVisitCase[];
  menstrualLogs?: MenstrualLogRecord[];
  todayDate: string; // YYYY-MM-DD
  isVisitCurrentlyResting: (visit: VisitRecord) => boolean;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const SEVERITY_RANK: Record<AlertSeverity, number> = { high: 0, medium: 1, low: 2 };
const KIND_RANK: Record<AlertKind, number> = {
  pass: 0,
  resting: 1,
  opd_followup: 2,
  menstrual_irregular: 3,
  menstrual_overdue: 4,
  menstrual_ongoing: 5,
  doctor_followup: 6,
  menstrual_upcoming: 7,
  health_concern: 8,
};

function parseLocalDate(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const clean = String(dateStr).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return null;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  const dt = new Date(y, m - 1, d);
  if (Number.isNaN(dt.getTime())) return null;
  dt.setHours(0, 0, 0, 0);
  return dt;
}

function diffDays(fromDate: Date, toDate: Date): number {
  return Math.round((toDate.getTime() - fromDate.getTime()) / MS_PER_DAY);
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

export function formatAlertShortDate(dateStr?: string): string {
  const dt = parseLocalDate(dateStr);
  if (!dt) return dateStr ? String(dateStr).slice(0, 10) : '';
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

export function maskAlertStudentName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts
    .map((p) => (p.length <= 1 ? p : `${p[0]}${'•'.repeat(Math.min(5, p.length - 1))}`))
    .join(' ');
}

function estimateCycleLengthDays(sortedStartsAsc: Date[]): { lengthDays: number; isPersonalized: boolean } {
  const gaps: number[] = [];
  for (let i = 1; i < sortedStartsAsc.length; i++) {
    const gap = diffDays(sortedStartsAsc[i - 1], sortedStartsAsc[i]);
    if (gap >= 20 && gap <= 45) {
      gaps.push(gap);
    }
  }
  if (gaps.length === 0) {
    return { lengthDays: 28, isPersonalized: false };
  }
  const recentGaps = gaps.slice(-4);
  const avg = Math.round(recentGaps.reduce((s, g) => s + g, 0) / recentGaps.length);
  return { lengthDays: Math.max(21, Math.min(40, avg)), isPersonalized: true };
}

/**
 * Computes actionable Infirmary alerts across two areas:
 * 1. Live Problems & Ongoing Concerns (bed rest, waiting passes, OPD/doctor follow-ups, active/monitoring health profiles)
 * 2. Menstrual Cycle Alerts (flagged irregular/severe entries, ongoing unclosed cycles, upcoming/past estimated cycle reminders)
 */
export function buildInfirmaryAlerts({
  students,
  visits,
  healthProfiles,
  dispatches = [],
  opdRecords = [],
  doctorVisitCases = [],
  menstrualLogs = [],
  todayDate,
  isVisitCurrentlyResting,
}: BuildAlertsInput): InfirmaryAlertsSummary {
  const today = parseLocalDate(todayDate) || new Date();
  today.setHours(0, 0, 0, 0);

  const studentById = new Map(students.map((s) => [s.student_id, s]));
  const alerts: InfirmaryAlertItem[] = [];

  const resolveStudentMeta = (
    studentId: string,
    fallbackName?: string,
    fallbackSection?: string,
    fallbackRoll?: string
  ) => {
    const stu = studentById.get(studentId);
    const rawName = stu?.full_name || fallbackName || studentId;
    return {
      isInactive: stu?.active_status === 'Inactive',
      studentName: formatStudentName(rawName) || rawName,
      section: stu?.section || fallbackSection || '—',
      rollNumber: stu?.roll_number || fallbackRoll || '—',
    };
  };

  // 1. Waiting visit passes (if issued by Principal/VP or historical)
  for (const d of dispatches) {
    if (d.status !== 'in_transit') continue;
    const meta = resolveStudentMeta(d.student_id, d.student_name, d.section, d.roll_number);
    const timeLabel = d.dispatched_at
      ? new Date(d.dispatched_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : '';
    alerts.push({
      id: `pass:${d.dispatch_id}`,
      category: 'ongoing',
      kind: 'pass',
      severity: 'high',
      studentId: d.student_id,
      studentName: meta.studentName,
      section: meta.section,
      rollNumber: meta.rollNumber,
      title: 'Waiting visit pass',
      detail: d.notes ? `${d.reason} · ${d.notes}` : d.reason,
      dateLabel: timeLabel ? `Sent ${timeLabel}` : undefined,
      canAcknowledge: false,
      dispatchId: d.dispatch_id,
    });
  }

  // 2. Currently resting in infirmary bed (live today)
  for (const v of visits) {
    if (String(v.visit_datetime || '').slice(0, 10) !== todayDate) continue;
    if (!isVisitCurrentlyResting(v)) continue;
    const meta = resolveStudentMeta(v.student_id, v.student_name, v.section || v.class, v.roll_number || v.roll_no);
    const timePart = String(v.visit_datetime || '').slice(11, 16);
    alerts.push({
      id: `resting:${v.visit_id}`,
      category: 'ongoing',
      kind: 'resting',
      severity: 'high',
      studentId: v.student_id,
      studentName: meta.studentName,
      section: meta.section,
      rollNumber: meta.rollNumber,
      title: 'Resting in infirmary',
      detail: v.reason || v.observations || 'Under bed rest observation',
      dateLabel: timePart ? `Since ${timePart}` : 'Today',
      canAcknowledge: false,
      visitId: v.visit_id,
    });
  }

  // 3. OPD referrals & follow-ups due/overdue/open
  for (const opd of opdRecords) {
    const followDate = parseLocalDate(opd.follow_up_date);
    const daysUntilFollowUp = followDate ? diffDays(today, followDate) : null;
    const isOpenStatus = opd.status === 'Referred' || opd.status === 'Follow-up';
    const isFollowUpWindow = daysUntilFollowUp !== null && daysUntilFollowUp <= 7;

    if (!isOpenStatus && !isFollowUpWindow) continue;
    const meta = resolveStudentMeta(opd.student_id, opd.student_name, opd.section, opd.roll_number);
    if (meta.isInactive) continue;

    let severity: AlertSeverity = 'medium';
    let title = `OPD ${opd.status}`;
    let dateLabel = opd.follow_up_date
      ? `Follow-up ${formatAlertShortDate(opd.follow_up_date)}`
      : opd.referral_datetime
        ? formatAlertShortDate(opd.referral_datetime)
        : undefined;

    if (daysUntilFollowUp !== null) {
      if (daysUntilFollowUp < 0) {
        severity = 'high';
        title = 'OPD follow-up overdue';
        const overdueDays = Math.abs(daysUntilFollowUp);
        dateLabel = `${overdueDays}d overdue`;
      } else if (daysUntilFollowUp === 0) {
        severity = 'high';
        title = 'OPD follow-up due today';
        dateLabel = 'Due today';
      } else if (daysUntilFollowUp <= 3) {
        severity = 'medium';
        title = 'OPD follow-up soon';
        dateLabel = `In ${daysUntilFollowUp}d`;
      }
    }

    alerts.push({
      id: `opd:${opd.opd_id}`,
      category: 'ongoing',
      kind: 'opd_followup',
      severity,
      studentId: opd.student_id,
      studentName: meta.studentName,
      section: meta.section,
      rollNumber: meta.rollNumber,
      title,
      detail: `${opd.reason}${opd.hospital_or_clinic ? ` · ${opd.hospital_or_clinic}` : ''}`,
      dateLabel,
      canAcknowledge: true,
      opdId: opd.opd_id,
    });
  }

  // Doctor visit cases with follow_up_needed are intentionally excluded from bell notifications.

  // 5. Active & Monitoring student health concerns
  const seenProfileKeys = new Set<string>();
  for (const hp of healthProfiles) {
    if (hp.status !== 'Active' && hp.status !== 'Monitoring') continue;
    const meta = resolveStudentMeta(hp.student_id);
    if (meta.isInactive) continue;
    const dedupeKey = `${hp.student_id}::${hp.condition_or_note.trim().toLowerCase()}`;
    if (seenProfileKeys.has(dedupeKey)) continue;
    seenProfileKeys.add(dedupeKey);

    alerts.push({
      id: `hp:${hp.health_record_id}`,
      category: 'ongoing',
      kind: 'health_concern',
      severity: hp.status === 'Active' ? 'medium' : 'low',
      studentId: hp.student_id,
      studentName: meta.studentName,
      section: meta.section,
      rollNumber: meta.rollNumber,
      title: hp.status === 'Active' ? 'Active health concern' : 'Monitoring concern',
      detail: hp.condition_or_note,
      dateLabel: hp.last_reviewed ? `Reviewed ${formatAlertShortDate(hp.last_reviewed)}` : undefined,
      canAcknowledge: true,
    });
  }

  // 6. Menstrual cycle alerts (Nurse & Admin only — caller passes menstrualLogs only for nurse/admin)
  const logsByStudent = new Map<string, MenstrualLogRecord[]>();
  for (const log of menstrualLogs) {
    if (!log.student_id || !log.cycle_start_date) continue;
    const existing = logsByStudent.get(log.student_id) || [];
    existing.push(log);
    logsByStudent.set(log.student_id, existing);
  }

  for (const [stuId, stuLogs] of logsByStudent.entries()) {
    const meta = resolveStudentMeta(
      stuId,
      stuLogs[0]?.student_name,
      stuLogs[0]?.section,
      stuLogs[0]?.roll_number
    );
    if (meta.isInactive) continue;

    const sortedDesc = [...stuLogs].sort((a, b) =>
      (b.cycle_start_date || '').localeCompare(a.cycle_start_date || '')
    );
    const latest = sortedDesc[0];
    const latestStart = parseLocalDate(latest.cycle_start_date);
    if (!latestStart) continue;

    // 6a. Flagged irregular / severe pain (most recent flagged entry within 90 days)
    const latestFlagged = sortedDesc.find((m) => Boolean(m.irregular_flag));
    if (latestFlagged) {
      const flaggedDate = parseLocalDate(latestFlagged.cycle_start_date);
      const flaggedAge = flaggedDate ? diffDays(flaggedDate, today) : 999;
      if (flaggedAge <= 90) {
        alerts.push({
          id: `mns_flag:${latestFlagged.menstrual_id}`,
          category: 'menstrual',
          kind: 'menstrual_irregular',
          severity: 'high',
          studentId: stuId,
          studentName: meta.studentName,
          section: meta.section,
          rollNumber: meta.rollNumber,
          title: 'Irregular cycle / follow-up flagged',
          detail:
            latestFlagged.flow_or_pain_notes ||
            'Marked for nurse follow-up in confidential menstrual log',
          dateLabel: formatAlertShortDate(latestFlagged.cycle_start_date),
          canAcknowledge: true,
          menstrualId: latestFlagged.menstrual_id,
        });
      }
    }

    // 6b. Ongoing open cycle (no end date recorded, started within last 10 days)
    const daysSinceLatestStart = diffDays(latestStart, today);
    if (!latest.cycle_end_date && daysSinceLatestStart >= 0 && daysSinceLatestStart <= 10) {
      const prolonged = daysSinceLatestStart >= 7;
      alerts.push({
        id: `mns_open:${latest.menstrual_id}`,
        category: 'menstrual',
        kind: 'menstrual_ongoing',
        severity: prolonged ? 'medium' : 'low',
        studentId: stuId,
        studentName: meta.studentName,
        section: meta.section,
        rollNumber: meta.rollNumber,
        title: prolonged ? 'Cycle ongoing (7+ days)' : 'Cycle currently ongoing',
        detail: prolonged
          ? 'No end date recorded yet — check in with student'
          : `Started ${formatAlertShortDate(latest.cycle_start_date)} · end date not yet logged`,
        dateLabel: `Day ${daysSinceLatestStart + 1}`,
        canAcknowledge: true,
        menstrualId: latest.menstrual_id,
      });
      continue;
    }

    // 6c. Estimated next cycle due soon (0..3 days ahead) or past expected date (1..14 days overdue)
    const uniqueStartDatesAsc: Date[] = [];
    const seenDates = new Set<string>();
    for (const entry of [...sortedDesc].reverse()) {
      const key = String(entry.cycle_start_date || '').slice(0, 10);
      if (!key || seenDates.has(key)) continue;
      const dt = parseLocalDate(key);
      if (!dt) continue;
      seenDates.add(key);
      uniqueStartDatesAsc.push(dt);
    }

    const { lengthDays, isPersonalized } = estimateCycleLengthDays(uniqueStartDatesAsc);
    const nextExpected = addDays(latestStart, lengthDays);
    const daysUntilExpected = diffDays(today, nextExpected);
    const cycleBasis = isPersonalized ? `avg ${lengthDays}d cycle` : 'est. 28d cycle';

    if (daysUntilExpected >= 0 && daysUntilExpected <= 3) {
      alerts.push({
        id: `mns_due:${stuId}:${nextExpected.toISOString().slice(0, 10)}`,
        category: 'menstrual',
        kind: 'menstrual_upcoming',
        severity: 'low',
        studentId: stuId,
        studentName: meta.studentName,
        section: meta.section,
        rollNumber: meta.rollNumber,
        title: daysUntilExpected === 0 ? 'Estimated cycle due today' : 'Estimated cycle due soon',
        detail: `Last start ${formatAlertShortDate(latest.cycle_start_date)} (${cycleBasis})`,
        dateLabel:
          daysUntilExpected === 0 ? 'Due today' : `In ${daysUntilExpected}d`,
        canAcknowledge: true,
        menstrualId: latest.menstrual_id,
      });
    } else if (daysUntilExpected < 0 && daysUntilExpected >= -14) {
      const overdueDays = Math.abs(daysUntilExpected);
      alerts.push({
        id: `mns_late:${stuId}:${nextExpected.toISOString().slice(0, 10)}`,
        category: 'menstrual',
        kind: 'menstrual_overdue',
        severity: 'medium',
        studentId: stuId,
        studentName: meta.studentName,
        section: meta.section,
        rollNumber: meta.rollNumber,
        title: 'Past estimated cycle date',
        detail: `Last start ${formatAlertShortDate(latest.cycle_start_date)} (${cycleBasis}) — optional check-in`,
        dateLabel: `${overdueDays}d past est.`,
        canAcknowledge: true,
        menstrualId: latest.menstrual_id,
      });
    }
  }

  alerts.sort((a, b) => {
    const sDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (sDiff !== 0) return sDiff;
    const kDiff = KIND_RANK[a.kind] - KIND_RANK[b.kind];
    if (kDiff !== 0) return kDiff;
    return a.studentName.localeCompare(b.studentName);
  });

  const ongoingCount = alerts.filter((a) => a.category === 'ongoing').length;
  const menstrualCount = alerts.filter((a) => a.category === 'menstrual').length;
  const highSeverityCount = alerts.filter((a) => a.severity === 'high').length;

  return {
    items: alerts,
    ongoingCount,
    menstrualCount,
    highSeverityCount,
    totalCount: alerts.length,
  };
}

const ACK_STORAGE_KEY = 'sva_acknowledged_alerts_v1';

interface AckStoragePayload {
  date: string;
  ids: string[];
}

export function loadAcknowledgedAlertIds(todayDate: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(ACK_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as Partial<AckStoragePayload>;
    if (!parsed || parsed.date !== todayDate || !Array.isArray(parsed.ids)) {
      return new Set();
    }
    return new Set(parsed.ids.map((id) => String(id)));
  } catch {
    return new Set();
  }
}

export function saveAcknowledgedAlertIds(todayDate: string, ids: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: AckStoragePayload = { date: todayDate, ids: Array.from(ids) };
    window.localStorage.setItem(ACK_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Non-fatal: storage full or unavailable
  }
}

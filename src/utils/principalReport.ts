import {
  extractDatePart,
  formatYearMonthLabel,
  getCurrentLocalYearMonth,
  isValidYearMonth,
  shiftYearMonth,
  type NurseDatabase,
  type OpdRecord,
  type VisitRecord,
} from './nurseLogic.ts';
import { stripRichFormatting } from './richText.ts';

export interface PrincipalReportCaseItem {
  label: string;
  count: number;
}

export interface PrincipalReportRow {
  key: 'opd_consultations' | 'overnight_admissions' | 'external_hospital';
  parameter: string;
  subtitle: string;
  currentCount: number;
  previousCount: number;
  deltaCount: number;
  deltaPercent: number | null; // null when previousCount is 0
  cases: PrincipalReportCaseItem[];
  otherCasesCount: number;
  referralCount: number;
  actionSummary: string[];
  emptyCasesLabel: string;
}

export interface PrincipalDoctorVisitSummaryRow {
  doctor_visit_id: string;
  date: string; // YYYY-MM-DD or ''
  formattedDate: string; // e.g. "12 Nov 2026" or "—"
  doctor_name: string;
  specialization: string;
  cases_count: number;
  cases: PrincipalReportCaseItem[];
  otherCasesCount: number;
  follow_up_count: number;
}

export interface MonthlyPrincipalReportData {
  month: string; // YYYY-MM
  previousMonth: string; // YYYY-MM
  monthName: string; // e.g. "November"
  previousMonthName: string; // e.g. "October"
  monthLabel: string; // e.g. "November 2026"
  previousMonthLabel: string; // e.g. "October 2026"
  rows: PrincipalReportRow[];
  doctorVisitsSection: {
    currentSessionsCount: number;
    previousSessionsCount: number;
    currentCasesCount: number;
    previousCasesCount: number;
    sessions: PrincipalDoctorVisitSummaryRow[];
    cases: PrincipalReportCaseItem[];
    otherCasesCount: number;
  };
  totals: {
    opdConsultations: number;
    previousOpdConsultations: number;
    overnightAdmissions: number;
    previousOvernightAdmissions: number;
    externalHospitalVisits: number;
    previousExternalHospitalVisits: number;
    totalReferrals: number;
    uniqueStudentsSeen: number;
    medicineGivenVisits: number;
    doctorSessions: number;
    doctorCases: number;
  };
  peakDay: { date: string; count: number } | null;
  topCaseLabel: string | null;
  summaryObservations: string[];
}

const MAX_DISPLAYED_CASES = 18;

const ENCRYPTED_PLACEHOLDER_RE = /^(?:\[encrypted\s+record\b|enc:v\d+:)/i;

// Matches explicit overnight stays / infirmary admissions while excluding negations like "not admitted"
const OVERNIGHT_RE =
  /\b(?:overnight(?:\s+(?:stay|admi\w*|observ\w*|rest|care|infirmary))?|admitted(?:\s+(?:overnight|in\s+infirmary|to\s+infirmary|for\s+observation|for\s+night))?|night\s+(?:stay|admi\w*|observ\w*)|kept\s+overnight|stayed\s+overnight)\b/i;
const OVERNIGHT_NEGATION_RE =
  /\b(?:not\s+admitted|no\s+(?:overnight|admission)|denied\s+admission|discharged\s+home)\b/i;

// Matches hospital referral mentions inside visit action/notes/observations
const REFERRAL_RE =
  /\b(?:referr(?:ed|al|als)?\s+(?:to\s+)?(?:hospital|clinic|doctor|opd|specialist|ent|dental|ortho|pediatric\w*|external|casualty|er)?|sent\s+to\s+(?:hospital|clinic|opd|er|casualty)|hospital\s+referral|external\s+hospital|shifted\s+to\s+hospital|taken\s+to\s+hospital)\b/i;
const REFERRAL_NEGATION_RE =
  /\b(?:no\s+referral|not\s+referred|no\s+hospital)\b/i;

// Matches emergency external hospital visits logged only in Visits (no matching OPD record)
const EMERGENCY_HOSPITAL_VISIT_RE =
  /\b(?:emergency\s+(?:hospital|opd|visit|er|casualty|external)|(?:sent|shifted|taken|rushed)\s+to\s+(?:hospital|er|casualty|external\s+hospital)|ambulance)\b/i;

const ACTION_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'Medicine given', pattern: /\b(medicine|tablet|syrup|paracetamol|cetirizine|ors|ointment|drops|given)\b/i },
  { label: 'First aid / dressing', pattern: /\b(first\s*aid|dress\w*|bandag\w*|clean\w*|antiseptic|saline|gauze|ice\s*pack)\b/i },
  { label: 'Rest & observation', pattern: /\b(rest\w*|observ\w*|monitor\w*|sleep|nap|kept\s+in\s+infirmary|lying\s+down)\b/i },
  { label: 'Parent informed', pattern: /\b(parent\w*\s+(?:informed|called|notified|picked|contacted)|informed\s+parent|called\s+home)\b/i },
  { label: 'Warm water / sponging', pattern: /\b(spong\w*|warm\s*water|gargl\w*|steam|hydrat\w*|glucose|electral)\b/i },
];

const KEEP_UPPER_TOKENS = new Set(['ORS', 'BP', 'UTI', 'ENT', 'URI', 'ER', 'OPD', 'IV', 'HB', 'TB']);

function extractYearMonthFromDate(raw?: string | null): string {
  const d = extractDatePart(String(raw ?? ''));
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.slice(0, 7) : '';
}

function cleanPlainText(raw?: string | null): string {
  const s = stripRichFormatting(String(raw ?? '')).replace(/\s+/g, ' ').trim();
  if (!s || ENCRYPTED_PLACEHOLDER_RE.test(s)) return '';
  return s;
}

function getMonthOnlyName(yearMonth: string): string {
  const full = formatYearMonthLabel(yearMonth);
  const spaceIdx = full.indexOf(' ');
  return spaceIdx > 0 ? full.slice(0, spaceIdx) : full;
}

function formatCaseDisplayLabel(raw: string): string {
  const cleaned = cleanPlainText(raw)
    .replace(/[.;:,]+$/g, '')
    .trim();
  if (!cleaned) return '';

  // Keep concise case labels while trimming overly long trailing descriptors only if needed
  const compact = cleaned.length > 52 ? `${cleaned.slice(0, 49).trim()}…` : cleaned;

  const words = compact.split(' ');
  return words
    .map((word, idx) => {
      const upper = word.replace(/[^a-zA-Z]/g, '').toUpperCase();
      if (KEEP_UPPER_TOKENS.has(upper)) {
        return word.toUpperCase();
      }
      if (idx === 0) {
        return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
      }
      // Preserve capitalized proper nouns if short, otherwise sentence case to match nurse's format ("Leg pain", "Skin infection")
      return word.toLowerCase();
    })
    .join(' ');
}

function groupCasesByLabel(
  rawLabels: Array<string | undefined | null>,
  maxItems = MAX_DISPLAYED_CASES
): { cases: PrincipalReportCaseItem[]; otherCasesCount: number } {
  const buckets = new Map<string, { label: string; count: number }>();

  for (const raw of rawLabels) {
    const cleaned = cleanPlainText(raw).replace(/[.;:,]+$/g, '').trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      buckets.set(key, {
        label: formatCaseDisplayLabel(cleaned),
        count: 1,
      });
    }
  }

  const sorted = Array.from(buckets.values()).sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label)
  );

  if (sorted.length <= maxItems) {
    return { cases: sorted, otherCasesCount: 0 };
  }

  const top = sorted.slice(0, maxItems);
  const otherCasesCount = sorted.slice(maxItems).reduce((sum, item) => sum + item.count, 0);
  return { cases: top, otherCasesCount };
}

export function isOvernightAdmissionVisit(visit: VisitRecord): boolean {
  const combined = [
    visit.reason,
    visit.observations,
    visit.action_taken,
    visit.notes,
  ]
    .map((s) => cleanPlainText(s))
    .filter(Boolean)
    .join(' ');
  if (!combined) return false;
  if (OVERNIGHT_NEGATION_RE.test(combined)) return false;
  return OVERNIGHT_RE.test(combined);
}

export function isVisitReferredToHospital(visit: VisitRecord): boolean {
  const combined = [
    visit.action_taken,
    visit.notes,
    visit.observations,
  ]
    .map((s) => cleanPlainText(s))
    .filter(Boolean)
    .join(' ');
  if (!combined) return false;
  if (REFERRAL_NEGATION_RE.test(combined)) return false;
  return REFERRAL_RE.test(combined);
}

function isVisitEmergencyHospitalOnly(
  visit: VisitRecord,
  opdStudentDateKeys: Set<string>
): boolean {
  const datePart = extractDatePart(visit.visit_datetime || visit.created_at);
  const studentKey = `${visit.student_id}|${datePart}`;
  if (opdStudentDateKeys.has(studentKey)) return false;
  const combined = [visit.action_taken, visit.notes, visit.observations, visit.reason]
    .map((s) => cleanPlainText(s))
    .filter(Boolean)
    .join(' ');
  if (!combined) return false;
  if (REFERRAL_NEGATION_RE.test(combined)) return false;
  return EMERGENCY_HOSPITAL_VISIT_RE.test(combined);
}

function computeDeltaPercent(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

function summarizeVisitActions(visits: VisitRecord[], referralCount: number): string[] {
  const lines: string[] = [];
  if (visits.length === 0 && referralCount === 0) {
    return ['No referrals or cases'];
  }

  lines.push(
    referralCount > 0
      ? `${referralCount} hospital ${referralCount === 1 ? 'referral' : 'referrals'}`
      : '0 hospital referrals'
  );

  if (visits.length === 0) return lines;

  const medicineVisits = visits.filter((v) => v.medicine_status === 'given').length;
  const actionCounts = new Map<string, number>();

  for (const v of visits) {
    const text = [cleanPlainText(v.action_taken), cleanPlainText(v.notes)].filter(Boolean).join(' ');
    for (const rule of ACTION_PATTERNS) {
      if (rule.label === 'Medicine given') continue; // counted accurately via medicine_status
      if (rule.pattern.test(text)) {
        actionCounts.set(rule.label, (actionCounts.get(rule.label) || 0) + 1);
      }
    }
  }

  if (medicineVisits > 0) {
    actionCounts.set('Medicine given', medicineVisits);
  }

  const topActions = Array.from(actionCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([label, count]) => `${label}: ${count}`);

  return [...lines, ...topActions];
}

function summarizeExternalOpdActions(
  opdRecords: OpdRecord[],
  extraEmergencyVisits: VisitRecord[]
): string[] {
  const total = opdRecords.length + extraEmergencyVisits.length;
  if (total === 0) {
    return ['No external hospital visits'];
  }

  const lines: string[] = [];
  const statusCounts: Record<string, number> = {};
  const hospitals = new Map<string, number>();

  for (const o of opdRecords) {
    const st = cleanPlainText(o.status) || 'Referred';
    statusCounts[st] = (statusCounts[st] || 0) + 1;
    const h = cleanPlainText(o.hospital_or_clinic);
    if (h) hospitals.set(h, (hospitals.get(h) || 0) + 1);
  }

  const referredCount = (statusCounts['Referred'] || 0) + extraEmergencyVisits.length;
  const returnedCount = statusCounts['Returned'] || 0;
  const followUpCount = statusCounts['Follow-up'] || 0;

  if (referredCount > 0) {
    lines.push(`${referredCount} ${referredCount === 1 ? 'case' : 'cases'} referred`);
  }
  if (returnedCount > 0) {
    lines.push(`${returnedCount} returned to school`);
  }
  if (followUpCount > 0) {
    lines.push(`${followUpCount} on follow-up`);
  }

  const topHospitals = Array.from(hospitals.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 2)
    .map(([name, count]) => (count > 1 ? `${name} (${count})` : name));

  if (topHospitals.length > 0) {
    lines.push(`Hospital: ${topHospitals.join(', ')}`);
  }

  return lines.length > 0 ? lines : [`${total} external ${total === 1 ? 'visit' : 'visits'}`];
}

function formatShortDate(ymd: string): string {
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return ymd;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function buildMonthlyPrincipalReportData(
  db: NurseDatabase,
  monthArg?: string | null
): MonthlyPrincipalReportData {
  const month = isValidYearMonth(monthArg) ? monthArg.trim() : getCurrentLocalYearMonth();
  const previousMonth = shiftYearMonth(month, -1);

  const monthName = getMonthOnlyName(month);
  const previousMonthName = getMonthOnlyName(previousMonth);
  const monthLabel = formatYearMonthLabel(month);
  const previousMonthLabel = formatYearMonthLabel(previousMonth);

  const allVisits = Array.isArray(db.visits) ? db.visits : [];
  const allOpd = Array.isArray(db.opdRecords) ? db.opdRecords : [];
  const allDoctorVisits = Array.isArray(db.doctorVisits) ? db.doctorVisits : [];
  const allDoctorCases = Array.isArray(db.doctorVisitCases) ? db.doctorVisitCases : [];

  const curVisits = allVisits.filter(
    (v) => extractYearMonthFromDate(v.visit_datetime || v.created_at) === month
  );
  const prevVisits = allVisits.filter(
    (v) => extractYearMonthFromDate(v.visit_datetime || v.created_at) === previousMonth
  );

  const curOpd = allOpd.filter(
    (o) => extractYearMonthFromDate(o.referral_datetime || o.created_at) === month
  );
  const prevOpd = allOpd.filter(
    (o) => extractYearMonthFromDate(o.referral_datetime || o.created_at) === previousMonth
  );

  const curOpdKeys = new Set(
    curOpd.map((o) => `${o.student_id}|${extractDatePart(o.referral_datetime || o.created_at)}`)
  );
  const prevOpdKeys = new Set(
    prevOpd.map((o) => `${o.student_id}|${extractDatePart(o.referral_datetime || o.created_at)}`)
  );

  // Row 1: Infirmary OPD Consultations
  const curOpdReferrals = curVisits.filter(isVisitReferredToHospital).length;
  const curOpdCasesGrouped = groupCasesByLabel(curVisits.map((v) => v.reason));
  // Unique referrals across Visit notes + OPD records (avoiding double counting same student/date)
  const visitReferralKeys = new Set(
    curVisits
      .filter(isVisitReferredToHospital)
      .map((v) => `${v.student_id}|${extractDatePart(v.visit_datetime || v.created_at)}`)
  );
  const opdTotalReferrals = new Set([...visitReferralKeys, ...curOpdKeys]).size;

  const rowOpd: PrincipalReportRow = {
    key: 'opd_consultations',
    parameter: 'Infirmary OPD Consultations',
    subtitle: 'Routine student infirmary visits & first-aid consultations',
    currentCount: curVisits.length,
    previousCount: prevVisits.length,
    deltaCount: curVisits.length - prevVisits.length,
    deltaPercent: computeDeltaPercent(curVisits.length, prevVisits.length),
    cases: curOpdCasesGrouped.cases,
    otherCasesCount: curOpdCasesGrouped.otherCasesCount,
    referralCount: curOpdReferrals,
    actionSummary: summarizeVisitActions(curVisits, curOpdReferrals),
    emptyCasesLabel: 'No consultations recorded',
  };

  // Row 2: Overnight Infirmary Admissions
  const curOvernight = curVisits.filter(isOvernightAdmissionVisit);
  const prevOvernight = prevVisits.filter(isOvernightAdmissionVisit);
  const curOvernightReferrals = curOvernight.filter(isVisitReferredToHospital).length;
  const curOvernightGrouped = groupCasesByLabel(curOvernight.map((v) => v.reason));

  const rowOvernight: PrincipalReportRow = {
    key: 'overnight_admissions',
    parameter: 'Overnight Infirmary Admissions',
    subtitle: 'Students kept overnight for rest or observation',
    currentCount: curOvernight.length,
    previousCount: prevOvernight.length,
    deltaCount: curOvernight.length - prevOvernight.length,
    deltaPercent: computeDeltaPercent(curOvernight.length, prevOvernight.length),
    cases: curOvernightGrouped.cases,
    otherCasesCount: curOvernightGrouped.otherCasesCount,
    referralCount: curOvernightReferrals,
    actionSummary:
      curOvernight.length === 0
        ? ['No overnight admissions']
        : summarizeVisitActions(curOvernight, curOvernightReferrals),
    emptyCasesLabel: 'No overnight cases',
  };

  // Row 3: Emergency External Hospital Visits (OPD records + emergency-hospital visits not in OPD)
  const curExtraEmergency = curVisits.filter((v) => isVisitEmergencyHospitalOnly(v, curOpdKeys));
  const prevExtraEmergency = prevVisits.filter((v) => isVisitEmergencyHospitalOnly(v, prevOpdKeys));
  const curExternalCount = curOpd.length + curExtraEmergency.length;
  const prevExternalCount = prevOpd.length + prevExtraEmergency.length;
  const curExternalGrouped = groupCasesByLabel([
    ...curOpd.map((o) => o.reason || o.diagnosis_and_advice),
    ...curExtraEmergency.map((v) => v.reason),
  ]);

  const rowExternal: PrincipalReportRow = {
    key: 'external_hospital',
    parameter: 'Emergency External Hospital Visits',
    subtitle: 'External clinic / hospital referrals & emergency transfers',
    currentCount: curExternalCount,
    previousCount: prevExternalCount,
    deltaCount: curExternalCount - prevExternalCount,
    deltaPercent: computeDeltaPercent(curExternalCount, prevExternalCount),
    cases: curExternalGrouped.cases,
    otherCasesCount: curExternalGrouped.otherCasesCount,
    referralCount: curExternalCount,
    actionSummary: summarizeExternalOpdActions(curOpd, curExtraEmergency),
    emptyCasesLabel: 'No external hospital visits',
  };

  // Additional real-data metrics for executive summary strip
  const uniqueStudents = new Set<string>();
  for (const v of curVisits) {
    if (v.student_id) uniqueStudents.add(v.student_id);
  }
  for (const o of curOpd) {
    if (o.student_id) uniqueStudents.add(o.student_id);
  }

  const medicineGivenVisits = curVisits.filter((v) => v.medicine_status === 'given').length;

  const curDoctorSessions = allDoctorVisits
    .filter((s) => extractYearMonthFromDate(s.visit_date || s.created_at) === month)
    .sort((a, b) =>
      extractDatePart(a.visit_date || a.created_at).localeCompare(
        extractDatePart(b.visit_date || b.created_at)
      )
    );
  const prevDoctorSessions = allDoctorVisits.filter(
    (s) => extractYearMonthFromDate(s.visit_date || s.created_at) === previousMonth
  );
  const curDoctorSessionIds = new Set(curDoctorSessions.map((s) => s.doctor_visit_id));
  const prevDoctorSessionIds = new Set(prevDoctorSessions.map((s) => s.doctor_visit_id));

  const curDoctorCases = allDoctorCases.filter(
    (c) =>
      curDoctorSessionIds.has(c.doctor_visit_id) ||
      extractYearMonthFromDate(c.created_at) === month
  );
  const prevDoctorCases = allDoctorCases.filter(
    (c) =>
      prevDoctorSessionIds.has(c.doctor_visit_id) ||
      extractYearMonthFromDate(c.created_at) === previousMonth
  );

  const doctorSessionRows: PrincipalDoctorVisitSummaryRow[] = curDoctorSessions.map((s) => {
    const rawDate = extractDatePart(s.visit_date || s.created_at);
    const sessionCases = curDoctorCases.filter((c) => c.doctor_visit_id === s.doctor_visit_id);
    const grouped = groupCasesByLabel(sessionCases.map((c) => c.complaint));
    return {
      doctor_visit_id: s.doctor_visit_id,
      date: rawDate,
      formattedDate: /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? formatShortDate(rawDate) : '—',
      doctor_name: cleanPlainText(s.doctor_name) || 'Visiting Doctor',
      specialization: cleanPlainText(s.specialization),
      cases_count: sessionCases.length,
      cases: grouped.cases,
      otherCasesCount: grouped.otherCasesCount,
      follow_up_count: sessionCases.filter((c) => Boolean(c.follow_up_needed)).length,
    };
  });

  // Preserve any doctor cases recorded in the selected month whose session record isn't present
  const orphanDoctorCases = curDoctorCases.filter(
    (c) => !curDoctorSessionIds.has(c.doctor_visit_id)
  );
  if (orphanDoctorCases.length > 0) {
    const groupedOrphans = groupCasesByLabel(orphanDoctorCases.map((c) => c.complaint));
    doctorSessionRows.push({
      doctor_visit_id: 'unlinked-doctor-cases',
      date: '',
      formattedDate: '—',
      doctor_name: 'Visiting Doctor',
      specialization: '',
      cases_count: orphanDoctorCases.length,
      cases: groupedOrphans.cases,
      otherCasesCount: groupedOrphans.otherCasesCount,
      follow_up_count: orphanDoctorCases.filter((c) => Boolean(c.follow_up_needed)).length,
    });
  }

  const allCurDoctorGrouped = groupCasesByLabel(curDoctorCases.map((c) => c.complaint));

  // Peak day from actual visits
  const byDay = new Map<string, number>();
  for (const v of curVisits) {
    const d = extractDatePart(v.visit_datetime || v.created_at);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
      byDay.set(d, (byDay.get(d) || 0) + 1);
    }
  }
  let peakDay: { date: string; count: number } | null = null;
  for (const [date, count] of byDay.entries()) {
    if (!peakDay || count > peakDay.count || (count === peakDay.count && date < peakDay.date)) {
      peakDay = { date, count };
    }
  }

  const topCaseLabel = curOpdCasesGrouped.cases[0]?.label || null;

  // Crisp factual summary observations derived strictly from live records
  const summaryObservations: string[] = [];
  if (curVisits.length === 0 && curExternalCount === 0 && curDoctorCases.length === 0) {
    summaryObservations.push(`No infirmary visits or hospital referrals were recorded in ${monthLabel}.`);
  } else {
    if (prevVisits.length > 0 && rowOpd.deltaPercent !== null) {
      const dir =
        rowOpd.deltaCount === 0
          ? 'unchanged from'
          : rowOpd.deltaCount > 0
            ? `up ${Math.abs(rowOpd.deltaPercent)}% (+${rowOpd.deltaCount}) from`
            : `down ${Math.abs(rowOpd.deltaPercent)}% (${rowOpd.deltaCount}) from`;
      summaryObservations.push(
        `Infirmary OPD consultations (${curVisits.length}) were ${dir} ${previousMonthName} (${prevVisits.length}).`
      );
    } else if (curVisits.length > 0) {
      summaryObservations.push(
        `${curVisits.length} infirmary ${curVisits.length === 1 ? 'consultation' : 'consultations'} recorded across ${uniqueStudents.size} unique ${uniqueStudents.size === 1 ? 'student' : 'students'} in ${monthLabel}.`
      );
    }

    if (topCaseLabel) {
      const topCount = curOpdCasesGrouped.cases[0].count;
      summaryObservations.push(
        `Most frequent complaint: ${topCaseLabel} (${topCount} ${topCount === 1 ? 'case' : 'cases'}).`
      );
    }

    if (peakDay) {
      summaryObservations.push(
        `Busiest day: ${formatShortDate(peakDay.date)} with ${peakDay.count} ${peakDay.count === 1 ? 'visit' : 'visits'}.`
      );
    }

    if (curDoctorSessions.length > 0 || curDoctorCases.length > 0) {
      summaryObservations.push(
        `Weekly visiting doctor: ${curDoctorSessions.length} ${curDoctorSessions.length === 1 ? 'session' : 'sessions'}, ${curDoctorCases.length} student ${curDoctorCases.length === 1 ? 'case' : 'cases'} reviewed.`
      );
    }
  }

  return {
    month,
    previousMonth,
    monthName,
    previousMonthName,
    monthLabel,
    previousMonthLabel,
    rows: [rowOpd, rowOvernight, rowExternal],
    doctorVisitsSection: {
      currentSessionsCount: curDoctorSessions.length,
      previousSessionsCount: prevDoctorSessions.length,
      currentCasesCount: curDoctorCases.length,
      previousCasesCount: prevDoctorCases.length,
      sessions: doctorSessionRows,
      cases: allCurDoctorGrouped.cases,
      otherCasesCount: allCurDoctorGrouped.otherCasesCount,
    },
    totals: {
      opdConsultations: curVisits.length,
      previousOpdConsultations: prevVisits.length,
      overnightAdmissions: curOvernight.length,
      previousOvernightAdmissions: prevOvernight.length,
      externalHospitalVisits: curExternalCount,
      previousExternalHospitalVisits: prevExternalCount,
      totalReferrals: opdTotalReferrals,
      uniqueStudentsSeen: uniqueStudents.size,
      medicineGivenVisits,
      doctorSessions: curDoctorSessions.length,
      doctorCases: curDoctorCases.length,
    },
    peakDay,
    topCaseLabel,
    summaryObservations,
  };
}

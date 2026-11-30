import {
  formatStudentName,
  searchStudents,
  type MedicineInventoryRecord,
  type StudentRecord,
} from './nurseLogic';

export type CommandPaletteCategory =
  | 'Quick Actions'
  | 'Navigate'
  | 'Recent Students'
  | 'Students'
  | 'Medicines';

export type CommandPaletteItemAction =
  | { kind: 'screen'; screen: 'home' | 'student-sheet' | 'daily-log' | 'operations' | 'programs' | 'sheets-setup' | 'admin-panel'; programsTab?: 'hub' | 'insights' | 'doctor' | 'opd' | 'camps' | 'checkups' | 'menstrual' }
  | { kind: 'new-visit'; studentId?: string }
  | { kind: 'student-profile'; studentId: string }
  | { kind: 'group-visit' }
  | { kind: 'print-today' }
  | { kind: 'shortcuts' }
  | { kind: 'lock' }
  | { kind: 'medicine'; medicineId: string };

export interface CommandPaletteItem {
  id: string;
  category: CommandPaletteCategory;
  title: string;
  subtitle?: string;
  shortcut?: string;
  keywords?: string;
  studentId?: string;
  action: CommandPaletteItemAction;
}

export interface BuildCommandPaletteParams {
  query: string;
  isAdmin: boolean;
  students: StudentRecord[];
  medicines: MedicineInventoryRecord[];
  recentStudentIds: string[];
  todayVisitCount: number;
}

export function buildCommandPaletteItems({
  query,
  isAdmin,
  students,
  medicines,
  recentStudentIds,
  todayVisitCount,
}: BuildCommandPaletteParams): CommandPaletteItem[] {
  const q = query.trim().toLowerCase();

  const quickActions: CommandPaletteItem[] = [
    {
      id: 'action-new-visit',
      category: 'Quick Actions',
      title: 'Record New Visit',
      subtitle: 'Log a student infirmary visit with smart presets',
      shortcut: 'N',
      keywords: 'visit log record new treatment consultation',
      action: { kind: 'new-visit' },
    },
    {
      id: 'action-group-visit',
      category: 'Quick Actions',
      title: 'Start Group / Bulk Visit',
      subtitle: 'Log vaccinations, deworming, or class screenings together',
      shortcut: 'B',
      keywords: 'bulk group batch vaccination deworming class',
      action: { kind: 'group-visit' },
    },
    {
      id: 'action-print-today',
      category: 'Quick Actions',
      title: `Print Today's Visit Log`,
      subtitle: `${todayVisitCount} ${todayVisitCount === 1 ? 'visit' : 'visits'} recorded today`,
      keywords: 'print pdf daily register report slip',
      action: { kind: 'print-today' },
    },
    {
      id: 'action-shortcuts',
      category: 'Quick Actions',
      title: 'View Keyboard Shortcuts',
      subtitle: 'Open full keyboard reference overlay',
      shortcut: '?',
      keywords: 'keyboard shortcut keys help guide',
      action: { kind: 'shortcuts' },
    },
    {
      id: 'action-lock',
      category: 'Quick Actions',
      title: 'Lock Infirmary Terminal',
      subtitle: 'Sign out and protect student health records',
      keywords: 'lock logout sign out exit switch account',
      action: { kind: 'lock' },
    },
  ];

  const navItems: CommandPaletteItem[] = [
    {
      id: 'nav-home',
      category: 'Navigate',
      title: 'Infirmary Desk',
      subtitle: 'Live roster, resting bed tracker & recent visits',
      keywords: 'home desk dashboard roster beds',
      action: { kind: 'screen', screen: 'home' },
    },
    {
      id: 'nav-vitals',
      category: 'Navigate',
      title: 'Vitals & Bulk Sheet',
      subtitle: 'Class-wise height, weight, hemoglobin & skin sheet',
      keywords: 'vitals sheet measurements height weight bmi hb skin',
      action: { kind: 'screen', screen: 'student-sheet' },
    },
    {
      id: 'nav-daily-log',
      category: 'Navigate',
      title: 'Daily Visit Log',
      subtitle: 'Date-wise register, shift filters & follow-ups',
      keywords: 'daily log history register shifts',
      action: { kind: 'screen', screen: 'daily-log' },
    },
    {
      id: 'nav-operations',
      category: 'Navigate',
      title: 'Stock & Bills',
      subtitle: 'Medicines inventory, supplies, expiry & bills',
      keywords: 'stock inventory medicine supplies bills pharmacy',
      action: { kind: 'screen', screen: 'operations' },
    },
    {
      id: 'nav-checkups',
      category: 'Navigate',
      title: 'Annual Health Checkups',
      subtitle: 'Yearly student physical exams with Vitals auto-fill',
      keywords: 'annual checkup physical exam dental vision screening',
      action: { kind: 'screen', screen: 'programs', programsTab: 'checkups' },
    },
    {
      id: 'nav-menstrual',
      category: 'Navigate',
      title: 'Menstrual Care Log',
      subtitle: 'Private confidential care log (Nurse & Admin)',
      keywords: 'menstrual private girl pad cycle confidential',
      action: { kind: 'screen', screen: 'programs', programsTab: 'menstrual' },
    },
    {
      id: 'nav-opd',
      category: 'Navigate',
      title: 'Hospital / External OPD',
      subtitle: 'External clinic referrals & prescription photos',
      keywords: 'opd hospital clinic referral doctor slip',
      action: { kind: 'screen', screen: 'programs', programsTab: 'opd' },
    },
    {
      id: 'nav-exports',
      category: 'Navigate',
      title: 'Exports & Google Sheets',
      subtitle: 'Download monthly/all-time PDF & password-protected Excel',
      keywords: 'export excel pdf backup sheets download',
      action: { kind: 'screen', screen: 'sheets-setup' },
    },
  ];

  if (isAdmin) {
    navItems.push({
      id: 'nav-admin',
      category: 'Navigate',
      title: 'Admin Settings & Security Audit',
      subtitle: 'Manage staff accounts, classes, hours & audit log',
      keywords: 'admin settings users staff audit security log hours',
      action: { kind: 'screen', screen: 'admin-panel' },
    });
  }

  const matchesText = (item: CommandPaletteItem): boolean => {
    if (!q) return true;
    const haystack = `${item.title} ${item.subtitle || ''} ${item.keywords || ''}`.toLowerCase();
    return haystack.includes(q);
  };

  const result: CommandPaletteItem[] = [];

  if (!q) {
    // Empty query: surface Recent Students first (if any), then Quick Actions, then Navigate
    const studentMap = new Map(students.map((s) => [s.student_id, s]));
    const recentItems: CommandPaletteItem[] = [];
    for (const stuId of recentStudentIds.slice(0, 3)) {
      const stu = studentMap.get(stuId);
      if (!stu || stu.active_status === 'Inactive') continue;
      const displayName = formatStudentName(stu.full_name) || stu.full_name;
      recentItems.push({
        id: `recent-${stu.student_id}`,
        category: 'Recent Students',
        title: displayName,
        subtitle: `${stu.section} · Roll #${stu.roll_number}${stu.gr_number ? ` · GR ${stu.gr_number}` : ''}`,
        studentId: stu.student_id,
        action: { kind: 'new-visit', studentId: stu.student_id },
      });
    }
    result.push(...recentItems);
    result.push(...quickActions.slice(0, 4));
    result.push(...navItems.slice(0, 6));
    return result;
  }

  // With a search query: Students first (highest nurse utility), then Quick Actions, Navigate, Medicines
  const matchingStudents = searchStudents(students, q, 'ALL').slice(0, 6);
  for (const stu of matchingStudents) {
    const displayName = formatStudentName(stu.full_name) || stu.full_name;
    result.push({
      id: `student-${stu.student_id}`,
      category: 'Students',
      title: displayName,
      subtitle: `${stu.section} · Roll #${stu.roll_number}${stu.gr_number ? ` · GR ${stu.gr_number}` : ''}`,
      studentId: stu.student_id,
      action: { kind: 'new-visit', studentId: stu.student_id },
    });
  }

  result.push(...quickActions.filter(matchesText));
  result.push(...navItems.filter(matchesText));

  const matchingMedicines = medicines
    .filter((m) =>
      `${m.name} ${m.category || ''} ${m.form_strength || ''}`.toLowerCase().includes(q)
    )
    .slice(0, 4);
  for (const med of matchingMedicines) {
    result.push({
      id: `med-${med.medicine_id}`,
      category: 'Medicines',
      title: med.name,
      subtitle: `${med.current_stock} ${med.unit} in stock${med.category ? ` · ${med.category}` : ''}`,
      action: { kind: 'medicine', medicineId: med.medicine_id },
    });
  }

  return result;
}

export type AuditEventCategory = 'all' | 'access' | 'exports' | 'admin' | 'alerts';

export interface SecurityAuditEventItem {
  id: string;
  timestamp: string;
  type: string;
  actor: string;
  detail: string;
  ipMasked: string;
}

export interface AuditEventDisplayMeta {
  label: string;
  category: Exclude<AuditEventCategory, 'all'>;
  tone: 'neutral' | 'teal' | 'amber' | 'rose';
}

export function formatAuditEventMeta(type: string): AuditEventDisplayMeta {
  switch (type) {
    case 'login_success':
      return { label: 'Sign In', category: 'access', tone: 'teal' };
    case 'logout':
      return { label: 'Sign Out', category: 'access', tone: 'neutral' };
    case 'login_failed':
      return { label: 'Failed Sign In', category: 'alerts', tone: 'amber' };
    case 'login_lockout':
      return { label: 'Login Lockout', category: 'alerts', tone: 'rose' };
    case 'rbac_blocked':
      return { label: 'Access Blocked', category: 'alerts', tone: 'rose' };
    case 'session_hijack_blocked':
      return { label: 'Session Mismatch Blocked', category: 'alerts', tone: 'rose' };
    case 'rate_limited':
      return { label: 'Rate Limit Triggered', category: 'alerts', tone: 'amber' };
    case 'excel_exported':
      return { label: 'Excel Exported', category: 'exports', tone: 'teal' };
    case 'pdf_exported':
      return { label: 'PDF Exported', category: 'exports', tone: 'teal' };
    case 'user_updated':
      return { label: 'Staff Account Updated', category: 'admin', tone: 'neutral' };
    case 'user_deleted':
      return { label: 'Staff Account Removed', category: 'admin', tone: 'amber' };
    case 'config_changed':
      return { label: 'Configuration Updated', category: 'admin', tone: 'neutral' };
    case 'password_rehashed':
      return { label: 'Password Upgraded', category: 'admin', tone: 'teal' };
    default:
      return { label: type.replace(/_/g, ' '), category: 'access', tone: 'neutral' };
  }
}

export function filterAuditEvents(
  events: SecurityAuditEventItem[],
  category: AuditEventCategory,
  query: string
): SecurityAuditEventItem[] {
  const q = query.trim().toLowerCase();
  return events.filter((ev) => {
    const meta = formatAuditEventMeta(ev.type);
    if (category !== 'all' && meta.category !== category) {
      return false;
    }
    if (!q) return true;
    const hay = `${meta.label} ${ev.actor} ${ev.detail} ${ev.ipMasked}`.toLowerCase();
    return hay.includes(q);
  });
}

export function formatCountdown(ms: number): string {
  const safeSeconds = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function getUserInitials(displayName?: string | null, username?: string | null): string {
  const source = String(displayName || username || 'S').trim();
  if (!source) return 'S';
  const words = source.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

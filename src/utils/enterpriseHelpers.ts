import {
  formatStudentName,
  searchStudents,
  type ItemInventoryRecord,
  type MedicineInventoryRecord,
  type StudentRecord,
} from './nurseLogic';
import { matchesFuzzySearch } from './fuzzySearch.ts';

export type CommandPaletteCategory =
  | 'Recent Students'
  | 'Students'
  | 'Quick Actions'
  | 'Pages & Features'
  | 'Medicines'
  | 'Items & Supplies';

export type OperationsTabTarget = 'medicines' | 'items' | 'bills' | 'ledger';
export type ProgramsTabTarget = 'hub' | 'insights' | 'doctor' | 'opd' | 'camps' | 'checkups' | 'menstrual';
export type AdminTabTarget = 'users' | 'audit';

export type CommandPaletteItemAction =
  | {
      kind: 'screen';
      screen: 'home' | 'student-sheet' | 'daily-log' | 'operations' | 'programs' | 'sheets-setup' | 'admin-panel';
      programsTab?: ProgramsTabTarget;
      operationsTab?: OperationsTabTarget;
      adminTab?: AdminTabTarget;
      homeTab?: 'roster' | 'bulk';
    }
  | { kind: 'new-visit'; studentId?: string }
  | { kind: 'student-profile'; studentId: string }
  | { kind: 'group-visit' }
  | { kind: 'hostel-passes' }
  | { kind: 'print-today' }
  | { kind: 'shortcuts' }
  | { kind: 'lock' }
  | { kind: 'medicine'; medicineId: string }
  | { kind: 'item'; itemId: string };

export interface CommandPalettePreviewDetail {
  label: string;
  value: string;
  tone?: 'neutral' | 'teal' | 'amber' | 'rose';
}

export interface CommandPaletteItem {
  id: string;
  category: CommandPaletteCategory;
  title: string;
  subtitle?: string;
  description?: string;
  shortcut?: string;
  keywords?: string;
  studentId?: string;
  studentInitials?: string;
  iconKey?:
    | 'student'
    | 'visit'
    | 'group'
    | 'passes'
    | 'print'
    | 'shortcuts'
    | 'lock'
    | 'desk'
    | 'vitals'
    | 'daily-log'
    | 'medicines'
    | 'items'
    | 'bills'
    | 'ledger'
    | 'programs'
    | 'insights'
    | 'doctor'
    | 'opd'
    | 'camps'
    | 'checkups'
    | 'menstrual'
    | 'exports'
    | 'admin'
    | 'audit';
  previewDetails?: CommandPalettePreviewDetail[];
  action: CommandPaletteItemAction;
}

export interface BuildCommandPaletteParams {
  query: string;
  isAdmin: boolean;
  students: StudentRecord[];
  medicines: MedicineInventoryRecord[];
  items?: ItemInventoryRecord[];
  recentStudentIds: string[];
  todayVisitCount: number;
  activeDispatchCount?: number;
}

function tokenizeQuery(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

function scoreTextMatch(item: CommandPaletteItem, tokens: string[], rawQuery: string): number {
  if (tokens.length === 0) return 1;
  const titleLower = item.title.toLowerCase();
  const subtitleLower = (item.subtitle || '').toLowerCase();
  const keywordsLower = (item.keywords || '').toLowerCase();
  const haystack = `${titleLower} ${subtitleLower} ${keywordsLower}`;
  if (!tokens.every((t) => haystack.includes(t))) return 0;

  let score = 10;
  if (titleLower === rawQuery) score += 100;
  else if (titleLower.startsWith(rawQuery)) score += 60;
  else if (tokens.every((t) => titleLower.includes(t))) score += 35;
  else if (tokens.some((t) => titleLower.startsWith(t))) score += 20;
  return score;
}

export function buildCommandPaletteItems({
  query,
  isAdmin,
  students,
  medicines,
  items = [],
  recentStudentIds,
  todayVisitCount,
  activeDispatchCount = 0,
}: BuildCommandPaletteParams): CommandPaletteItem[] {
  const q = query.trim().toLowerCase();
  const tokens = tokenizeQuery(q);

  const quickActions: CommandPaletteItem[] = [
    {
      id: 'action-new-visit',
      category: 'Quick Actions',
      title: 'Record New Visit',
      subtitle: 'Log a student infirmary visit with smart presets',
      description: 'Open the clinical visit entry form with smart presets, open-container medicine deduction, and bed tracking.',
      shortcut: 'Ctrl+Shift+V',
      iconKey: 'visit',
      keywords: 'visit log record new treatment consultation patient medicine',
      previewDetails: [
        { label: 'Today', value: `${todayVisitCount} ${todayVisitCount === 1 ? 'visit' : 'visits'}` },
        { label: 'Shortcut', value: 'Ctrl+Shift+V' },
      ],
      action: { kind: 'new-visit' },
    },
    {
      id: 'action-group-visit',
      category: 'Quick Actions',
      title: 'Start Group / Bulk Visit',
      subtitle: 'Log vaccinations, deworming, or class screenings together',
      description: 'Select multiple students from a class and record a shared visit or medicine administration in one step.',
      shortcut: 'Ctrl+Shift+B',
      iconKey: 'group',
      keywords: 'bulk group batch vaccination deworming class screening multiple students',
      previewDetails: [
        { label: 'Mode', value: 'Multi-student batch' },
        { label: 'Shortcut', value: 'Ctrl+Shift+B' },
      ],
      action: { kind: 'group-visit' },
    },
    {
      id: 'action-alerts-center',
      category: 'Quick Actions',
      title: 'Alerts & Reminders',
      subtitle:
        activeDispatchCount > 0
          ? `${activeDispatchCount} active alert${activeDispatchCount === 1 ? '' : 's'} (ongoing concerns & cycle reminders)`
          : 'Check live concerns, follow-ups & menstrual reminders',
      description: 'Review students resting in bed, active health concerns, OPD/doctor follow-ups, and confidential menstrual cycle reminders.',
      iconKey: 'passes',
      keywords: 'alerts reminders notifications bell ongoing concerns menstrual cycle follow up bed rest pass',
      previewDetails: [
        {
          label: 'Active',
          value: activeDispatchCount > 0 ? `${activeDispatchCount} active` : 'All clear',
          tone: activeDispatchCount > 0 ? 'amber' : 'neutral',
        },
      ],
      action: { kind: 'hostel-passes' },
    },
    {
      id: 'action-print-today',
      category: 'Quick Actions',
      title: `Print Today's Visit Log`,
      subtitle: `${todayVisitCount} ${todayVisitCount === 1 ? 'visit' : 'visits'} recorded today`,
      description: 'Open the A4 formatted print preview for today’s infirmary register.',
      iconKey: 'print',
      keywords: 'print pdf daily register report slip today',
      previewDetails: [
        { label: 'Entries', value: `${todayVisitCount} today` },
        { label: 'Format', value: 'A4 Clinical Print' },
      ],
      action: { kind: 'print-today' },
    },
    {
      id: 'action-shortcuts',
      category: 'Quick Actions',
      title: 'Keyboard Shortcuts',
      subtitle: 'View all infirmary keyboard shortcuts (Ctrl+Shift+V, Ctrl+Shift+B, Ctrl+Shift+S)',
      description: 'Inspect quick keys for search, new visits, bulk logging, and roster navigation.',
      shortcut: '?',
      iconKey: 'shortcuts',
      keywords: 'keyboard shortcut keys help guide cheatsheet',
      previewDetails: [
        { label: 'Search', value: 'Ctrl+Shift+S / Ctrl+K' },
        { label: 'Reference', value: 'Press ?' },
      ],
      action: { kind: 'shortcuts' },
    },
    {
      id: 'action-lock',
      category: 'Quick Actions',
      title: 'Lock Infirmary Terminal',
      subtitle: 'Sign out and protect student health records',
      description: 'Immediately end your session and return to the secure sign-in screen.',
      iconKey: 'lock',
      keywords: 'lock logout sign out exit switch account security',
      action: { kind: 'lock' },
    },
  ];

  const navItems: CommandPaletteItem[] = [
    {
      id: 'nav-home',
      category: 'Pages & Features',
      title: 'Infirmary Desk',
      subtitle: 'Live roster, resting bed tracker & recent visits',
      description: 'Your primary shift dashboard with instant student roster search, active resting beds, and quick visit entry.',
      iconKey: 'desk',
      keywords: 'home desk dashboard roster beds resting students overview',
      previewDetails: [
        { label: 'Students', value: `${students.filter((s) => s.active_status !== 'Inactive').length} active` },
        { label: 'Today', value: `${todayVisitCount} visits` },
      ],
      action: { kind: 'screen', screen: 'home', homeTab: 'roster' },
    },
    {
      id: 'nav-vitals',
      category: 'Pages & Features',
      title: 'Vitals & Bulk Sheet',
      subtitle: 'Class-wise height, weight, hemoglobin & skin sheet',
      description: 'Spreadsheet-style class entry for Height, Weight, BMI, Temperature, HB (g/dl), and Skin Problems.',
      iconKey: 'vitals',
      keywords: 'vitals sheet measurements height weight bmi hb hemoglobin skin temperature class',
      action: { kind: 'screen', screen: 'student-sheet' },
    },
    {
      id: 'nav-daily-log',
      category: 'Pages & Features',
      title: 'Daily Visit Log',
      subtitle: 'Date-wise register, shift filters & follow-ups',
      description: 'Browse, filter, edit, and print infirmary visits by date, shift, complaint category, or follow-up status.',
      iconKey: 'daily-log',
      keywords: 'daily log history register shifts follow up visits archive',
      action: { kind: 'screen', screen: 'daily-log' },
    },
    {
      id: 'nav-operations',
      category: 'Pages & Features',
      title: 'Medicines Inventory',
      subtitle: 'Stock counts, open bottles/tubes & expiry alerts',
      description: 'Manage medicines, track open bottle ml or cream uses, check low-stock alerts, and log stock changes.',
      iconKey: 'medicines',
      keywords: 'stock inventory medicine medicines pharmacy syrup tablets expiry bottles tubes open',
      previewDetails: [
        { label: 'Catalog', value: `${medicines.length} medicines` },
      ],
      action: { kind: 'screen', screen: 'operations', operationsTab: 'medicines' },
    },
    {
      id: 'nav-items',
      category: 'Pages & Features',
      title: 'Items & Supplies',
      subtitle: 'Bandages, gauze, cotton, ice packs & equipment',
      description: 'Track non-medicine infirmary supplies, first-aid consumables, and diagnostic equipment.',
      iconKey: 'items',
      keywords: 'items supplies bandages cotton gauze first aid equipment consumables stock',
      previewDetails: [
        { label: 'Supplies', value: `${items.length} items` },
      ],
      action: { kind: 'screen', screen: 'operations', operationsTab: 'items' },
    },
    {
      id: 'nav-bills',
      category: 'Pages & Features',
      title: 'Bills & Pharmacy Receipts',
      subtitle: 'Restock invoices, vendor expenses & bill photos',
      description: 'Record pharmacy and supply bills, attach receipt images, and auto-restock linked medicines or items.',
      iconKey: 'bills',
      keywords: 'bills invoices receipts pharmacy expenses vendor restock budget',
      action: { kind: 'screen', screen: 'operations', operationsTab: 'bills' },
    },
    {
      id: 'nav-ledger',
      category: 'Pages & Features',
      title: 'Stock Ledger & History',
      subtitle: 'Full audit trail of deductions, restocks & adjustments',
      description: 'Inspect every stock addition, visit deduction, finished bottle, and manual adjustment chronologically.',
      iconKey: 'ledger',
      keywords: 'ledger stock history transactions audit trail deductions movements',
      action: { kind: 'screen', screen: 'operations', operationsTab: 'ledger' },
    },
    {
      id: 'nav-programs-hub',
      category: 'Pages & Features',
      title: 'Clinical Programs Hub',
      subtitle: 'Doctor visits, OPD, camps, checkups & insights',
      description: 'Central overview of all school health programs, external referrals, and clinical analytics.',
      iconKey: 'programs',
      keywords: 'programs hub clinical care modules overview',
      action: { kind: 'screen', screen: 'programs', programsTab: 'hub' },
    },
    {
      id: 'nav-insights',
      category: 'Pages & Features',
      title: 'Health Insights & Analytics',
      subtitle: 'Trends, complaint patterns & frequent visitors',
      description: 'Review clinical trends, top complaints, medicine usage patterns, and student health alerts.',
      iconKey: 'insights',
      keywords: 'insights analytics trends charts reports statistics dashboard frequent visitors',
      action: { kind: 'screen', screen: 'programs', programsTab: 'insights' },
    },
    {
      id: 'nav-doctor',
      category: 'Pages & Features',
      title: 'Doctor Visits',
      subtitle: 'On-campus visiting doctor sessions & student cases',
      description: 'Log visiting physician sessions, student consultations, diagnoses, and follow-up orders.',
      iconKey: 'doctor',
      keywords: 'doctor visit physician consultation campus sessions cases',
      action: { kind: 'screen', screen: 'programs', programsTab: 'doctor' },
    },
    {
      id: 'nav-opd',
      category: 'Pages & Features',
      title: 'Hospital / External OPD',
      subtitle: 'External clinic referrals & prescription uploads',
      description: 'Track off-campus hospital visits, specialist referrals, and attach prescription photos or PDFs.',
      iconKey: 'opd',
      keywords: 'opd hospital clinic referral external specialist prescription slip',
      action: { kind: 'screen', screen: 'programs', programsTab: 'opd' },
    },
    {
      id: 'nav-camps',
      category: 'Pages & Features',
      title: 'Medical Camps & Screenings',
      subtitle: 'Dental, eye, ENT & school-wide screening camps',
      description: 'Organize school health camps and record individual student screening outcomes.',
      iconKey: 'camps',
      keywords: 'camp camps medical screening dental eye ent drive',
      action: { kind: 'screen', screen: 'programs', programsTab: 'camps' },
    },
    {
      id: 'nav-checkups',
      category: 'Pages & Features',
      title: 'Annual Health Checkups',
      subtitle: 'Yearly student physical exams with Vitals auto-fill',
      description: 'Conduct structured annual physical examinations with automatic vitals and BMI pre-fill.',
      iconKey: 'checkups',
      keywords: 'annual checkup physical exam dental vision screening yearly',
      action: { kind: 'screen', screen: 'programs', programsTab: 'checkups' },
    },
    {
      id: 'nav-menstrual',
      category: 'Pages & Features',
      title: 'Menstrual Care Log',
      subtitle: 'Private confidential care log (Nurse & Admin)',
      description: 'Confidential menstrual support and pad distribution log strictly restricted to Nurse and Admin roles.',
      iconKey: 'menstrual',
      keywords: 'menstrual private girl pad cycle confidential care',
      action: { kind: 'screen', screen: 'programs', programsTab: 'menstrual' },
    },
    {
      id: 'nav-exports',
      category: 'Pages & Features',
      title: 'Exports & Google Sheets',
      subtitle: 'Download monthly/all-time PDF & Excel sheets',
      description: 'Export registers as PDF or Excel workbooks and manage live Google Sheets sync.',
      iconKey: 'exports',
      keywords: 'export exports excel pdf backup google sheets download sync',
      action: { kind: 'screen', screen: 'sheets-setup' },
    },
  ];

  if (isAdmin) {
    navItems.push(
      {
        id: 'nav-admin',
        category: 'Pages & Features',
        title: 'Admin Console & Staff',
        subtitle: 'Manage staff accounts, classes, hours & presets',
        description: 'Configure infirmary staff accounts, school hours, custom classes, and quick-visit presets.',
        iconKey: 'admin',
        keywords: 'admin settings users staff accounts classes hours presets console',
        action: { kind: 'screen', screen: 'admin-panel', adminTab: 'users' },
      },
      {
        id: 'nav-admin-audit',
        category: 'Pages & Features',
        title: 'Security Audit Log',
        subtitle: 'Review sign-ins, exports & access security events',
        description: 'Inspect chronological security events, Excel/PDF exports, and access protection alerts.',
        iconKey: 'audit',
        keywords: 'security audit log sign in access events admin compliance',
        action: { kind: 'screen', screen: 'admin-panel', adminTab: 'audit' },
      }
    );
  }

  const buildStudentItem = (
    stu: StudentRecord,
    category: 'Recent Students' | 'Students',
    idPrefix: string
  ): CommandPaletteItem => {
    const displayName = formatStudentName(stu.full_name) || stu.full_name;
    const details: CommandPalettePreviewDetail[] = [
      { label: 'Class', value: stu.section || 'Unassigned' },
      { label: 'Roll No', value: `#${stu.roll_number}` },
    ];
    if (stu.gr_number) {
      details.push({ label: 'GR No', value: stu.gr_number });
    }
    details.push({
      label: 'Status',
      value: stu.active_status === 'Inactive' ? 'Inactive' : 'Active',
      tone: stu.active_status === 'Inactive' ? 'amber' : 'teal',
    });

    return {
      id: `${idPrefix}-${stu.student_id}`,
      category,
      title: displayName,
      subtitle: `${stu.section} · Roll #${stu.roll_number}${stu.gr_number ? ` · GR ${stu.gr_number}` : ''}`,
      description: `Student health record for ${displayName}. Press Enter to record a visit or open full profile.`,
      studentId: stu.student_id,
      studentInitials: getUserInitials(displayName, stu.roll_number),
      iconKey: 'student',
      previewDetails: details,
      action: { kind: 'new-visit', studentId: stu.student_id },
    };
  };

  const result: CommandPaletteItem[] = [];

  if (!q) {
    // Empty query: surface Recent Students first (if any), then Quick Actions, then key Pages & Features
    const studentMap = new Map(students.map((s) => [s.student_id, s]));
    const recentItems: CommandPaletteItem[] = [];
    for (const stuId of recentStudentIds.slice(0, 3)) {
      const stu = studentMap.get(stuId);
      if (!stu || stu.active_status === 'Inactive') continue;
      recentItems.push(buildStudentItem(stu, 'Recent Students', 'recent'));
    }
    result.push(...recentItems);
    result.push(...quickActions.slice(0, 4));
    result.push(...navItems);
    return result;
  }

  // With a search query: Students first (highest nurse utility), then Pages & Features, Quick Actions, Medicines, Items
  const matchingStudents = searchStudents(students, q, 'ALL').slice(0, 8);
  for (const stu of matchingStudents) {
    result.push(buildStudentItem(stu, 'Students', 'student'));
  }

  const scoredActions = quickActions
    .map((item) => ({ item, score: scoreTextMatch(item, tokens, q) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
  result.push(...scoredActions);

  const scoredNav = navItems
    .map((item) => ({ item, score: scoreTextMatch(item, tokens, q) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
  result.push(...scoredNav);

  const matchingMedicines = medicines
    .filter((m) => {
      const hay = `${m.name} ${m.category || ''} ${m.form_strength || ''} ${m.unit || ''}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    })
    .slice(0, 6);
  for (const med of matchingMedicines) {
    const isOut = med.current_stock <= 0;
    const isLow = !isOut && med.current_stock <= med.min_stock_alert;
    const details: CommandPalettePreviewDetail[] = [
      {
        label: 'In Stock',
        value: `${med.current_stock} ${med.unit}`,
        tone: isOut ? 'rose' : isLow ? 'amber' : 'teal',
      },
    ];
    if (med.form_strength) {
      details.push({ label: 'Form', value: med.form_strength });
    }
    if (typeof med.open_remaining === 'number' && med.open_remaining > 0) {
      details.push({
        label: 'Open Level',
        value: med.pack_size
          ? `${med.open_remaining} / ${med.pack_size} ${med.pack_unit || 'ml'}`
          : `${med.open_remaining} ${med.pack_unit || 'ml'}`,
        tone: 'teal',
      });
    }
    if (med.expiry_date) {
      details.push({ label: 'Expiry', value: med.expiry_date });
    }
    result.push({
      id: `med-${med.medicine_id}`,
      category: 'Medicines',
      title: med.name,
      subtitle: `${med.current_stock} ${med.unit} in stock${med.category ? ` · ${med.category}` : ''}`,
      description: med.notes || `View and manage ${med.name} in Medicines Inventory.`,
      iconKey: 'medicines',
      previewDetails: details,
      action: { kind: 'medicine', medicineId: med.medicine_id },
    });
  }

  const matchingItems = items
    .filter((it) => {
      const hay = `${it.name} ${it.category || ''} ${it.unit || ''}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    })
    .slice(0, 5);
  for (const it of matchingItems) {
    const isOut = it.current_stock <= 0;
    const isLow = !isOut && it.current_stock <= it.min_stock_alert;
    result.push({
      id: `item-${it.item_id}`,
      category: 'Items & Supplies',
      title: it.name,
      subtitle: `${it.current_stock} ${it.unit} in stock${it.category ? ` · ${it.category}` : ''}`,
      description: it.notes || `View and manage ${it.name} in Items & Supplies.`,
      iconKey: 'items',
      previewDetails: [
        {
          label: 'In Stock',
          value: `${it.current_stock} ${it.unit}`,
          tone: isOut ? 'rose' : isLow ? 'amber' : 'teal',
        },
        { label: 'Category', value: it.category || 'Supplies' },
      ],
      action: { kind: 'item', itemId: it.item_id },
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
    return matchesFuzzySearch(q, [meta.label, ev.actor, ev.detail, ev.ipMasked]);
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

import React, { useState, useEffect, useMemo, useRef, useCallback, useDeferredValue } from 'react';
import {
  Search,
  Plus,
  Printer,
  ArrowRight,
  ArrowLeft,
  X,
  Clock,
  Home,
  Users,
  ClipboardList,
  HeartPulse,
  LogOut,
  Bell,
  Send,
  Check,
  Download,
  ShieldCheck,
  FileSpreadsheet,
  AlertCircle,
  Package,
  Stethoscope,
  ListChecks,
  TrendingUp,
  RefreshCw,
  Table2,
  WifiOff,
  AlertTriangle,
} from 'lucide-react';
import {
  generatePermanentId,
  searchStudents,
  formatMedicineDisplay,
  combineMedicineLinesForStorage,
  formatStudentName,
  formatTimeFromDatetime,
  extractDatePart,
  getDailyVisitLog,
  getStudentMeasurements,
  normalizeSectionName,
  sanitizeClassSectionName,
  getAllClassSections,
  normalizeDatetimeString,
  normalizeDateOnlyString,
  normalizeTimeOnlyString,
  resolveVisitShiftPeriod,
  formatShiftPeriodLabel,
  getStockStatus,
  getExpiryStatus,
  computeCommonIssues,
  normalizeVisitPresets,
  normalizeCustomDropdownOptions,
  DEFAULT_INFIRMARY_SETTINGS,
  PURGED_TEST_VISIT_IDS,
  PURGED_TEST_MEASUREMENT_IDS,
  PURGED_TEST_HEALTH_PROFILE_IDS,
  type NurseDatabase,
  type StudentRecord,
  type VisitRecord,
  type MeasurementRecord,
  type HealthProfileRecord,
  type WardenDispatchRecord,
  type AppUserRecord,
  type VisitFormInput,
  type DailyLogEntry,
  type MedicineInventoryRecord,
  type ItemInventoryRecord,
  type BillRecord,
  type DoctorVisitSession,
  type DoctorVisitCase,
  type OpdRecord,
  type MedicalCampRecord,
  type CampScreeningRecord,
  type AnnualCheckupRecord,
  type MenstrualLogRecord,
  type MedicalReportRecord,
  type SheetsSyncHealth,
  type VisitPresetRecord,
} from './utils/nurseLogic';
import {
  getTodayLocalDateString,
  SCHOOL_NAME,
  SCHOOL_LOGO_URL,
  SCHOOL_LOGO_FALLBACK_URL,
  DEFAULT_STAFF_NAME,
} from './utils/seedData';
import {
  hydrateCustomDropdownStoreFromServer,
  registerCustomDropdownServerSync,
} from './utils/customDropdownStore';
import { VisitEntryForm } from './components/VisitEntryForm';
import {
  BulkVisitPanel,
  type BulkVisitPayload,
  type BulkVisitResult,
} from './components/BulkVisitPanel';
import { StudentProfileView } from './components/StudentProfileView';
import { DailyLogView } from './components/DailyLogView';
import { DateBadge } from './components/DateBadge';
import {
  SheetsSetupView,
  type SheetsActionResult,
  type DownloadableExcelTab,
  type ExcelImportKind,
  type ExcelImportPreviewActionResult,
  type ExcelImportPreviewSummary,
} from './components/SheetsSetupView';
import {
  AdminPanelView,
  type AdminActionResult,
  type AdminTab,
  type SecurityAuditPayload,
} from './components/AdminPanelView';
import {
  OperationsWorkspaceView,
  type OperationsActionResult,
  type BillRestockLine,
} from './components/OperationsWorkspaceView';
import {
  ProgramsWorkspaceView,
  type ProgramsActionResult,
  type ProgramsTab,
} from './components/ProgramsWorkspaceView';
import { PrintableReport, type PrintReportConfig } from './components/PrintableReport';
import { buildMonthlyPrincipalReportData } from './utils/principalReport';
import { buildBursarMonthlyStockReport } from './utils/bursarStockReport';
import { AuthScreen, type LoginSuccessPayload } from './components/AuthScreen';
import { AlertsCenterModal } from './components/AlertsCenterModal';
import {
  buildInfirmaryAlerts,
  loadAcknowledgedAlertIds,
  saveAcknowledgedAlertIds,
} from './utils/alertsLogic';
import { StorePortalView } from './components/StorePortalView';
import { CustomSelect } from './components/CustomSelect';
import { ModalDialog } from './components/ModalDialog';
import { SmartAutocompleteProvider } from './components/SmartAutocomplete';
import { ToastProvider, useToast } from './components/ToastCenter';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { StaffAccountMenu } from './components/StaffAccountMenu';
import { PortalBootSkeleton } from './components/PortalBootSkeleton';
import { StudentQuickDrawer } from './components/StudentQuickDrawer';
import { HighlightedText } from './components/HighlightedText';
import { FormattedClinicalText } from './components/FormattedClinicalText';
import { stripRichFormatting } from './utils/richText';
import {
  StudentSheetEntryView,
  type BulkStudentSheetRowPayload,
  type BulkStudentSheetResult,
} from './components/StudentSheetEntryView';
import { type AuthUser } from './utils/auth';
import {
  clearAutoLoginHint,
  consumeBootAutoLoginResume,
  getAutoLoginHintPortal,
  getPortalForUserRole,
  requestAutoLoginResume,
  setAutoLoginHintPortal,
  type AutoLoginPortalHint,
} from './utils/autoLoginClient';
import {
  formatCountdown,
  type CommandPaletteItem,
  type SecurityAuditEventItem,
} from './utils/enterpriseHelpers';
import { stepRosterHighlightIndex } from './utils/uiHelpers';
import { preloadSchoolLogoForPdf } from './utils/pdfExport';

type ActiveScreen =
  | 'home'
  | 'new-visit'
  | 'students'
  | 'student-sheet'
  | 'daily-log'
  | 'operations'
  | 'programs'
  | 'sheets-setup'
  | 'admin-panel';
type RosterFilterMode = 'all' | 'visited-today' | 'health-notes';

const EMPTY_DB: NurseDatabase = {
  students: [],
  classes: [],
  visits: [],
  measurements: [],
  healthProfiles: [],
  dispatches: [],
  users: [],
  medicines: [],
  items: [],
  stockTransactions: [],
  bills: [],
  doctorVisits: [],
  doctorVisitCases: [],
  opdRecords: [],
  medicalCamps: [],
  campScreenings: [],
  annualCheckups: [],
  menstrualLogs: [],
  medicalReports: [],
  settings: DEFAULT_INFIRMARY_SETTINGS,
};

const LEGACY_STORAGE_KEYS = [
  'sva_infirmary_db_v7',
  'sva_infirmary_db_v6',
  'sva_infirmary_db_v5',
  'sva_nurse_room_db_v5',
  'sva_nurse_room_db_v4',
  'sva_infirmary_apps_script_url_v1',
];

function scrubLegacyLocalStorage(): void {
  try {
    for (const key of LEGACY_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
}

function normalizeDatabaseSections(inputDb: NurseDatabase): NurseDatabase {
  const seenStudentSlots = new Set<string>();
  const seenStudentIds = new Set<string>();
  const students: StudentRecord[] = [];
  for (const s of inputDb.students || []) {
    const rawRoll = String(s.roll_number || '').trim();
    if (/^\d+\.\d+$/.test(rawRoll)) continue;
    const section = normalizeSectionName(s.section);
    const roll_number = /^\d+$/.test(rawRoll) ? rawRoll.padStart(2, '0') : rawRoll;
    const slotKey = `${section.toLowerCase()}|${roll_number.toLowerCase()}`;
    if (seenStudentSlots.has(slotKey) || seenStudentIds.has(s.student_id)) continue;
    seenStudentSlots.add(slotKey);
    seenStudentIds.add(s.student_id);
    students.push({
      ...s,
      full_name: formatStudentName(s.full_name) || s.full_name,
      section,
      roll_number,
    });
  }

  const seenVisitIds = new Set<string>();
  const visits: VisitRecord[] = [];
  for (const v of inputDb.visits || []) {
    if (!v.visit_id || PURGED_TEST_VISIT_IDS.has(v.visit_id) || seenVisitIds.has(v.visit_id)) {
      continue;
    }
    seenVisitIds.add(v.visit_id);
    visits.push({
      ...v,
      ...(v.student_name ? { student_name: formatStudentName(v.student_name) } : {}),
      visit_datetime: normalizeDatetimeString(v.visit_datetime),
      administration_time: normalizeTimeOnlyString(v.administration_time),
    });
  }

  const seenMeasIds = new Set<string>();
  const measurements: MeasurementRecord[] = [];
  for (const m of inputDb.measurements || []) {
    if (
      !m.measurement_id ||
      PURGED_TEST_MEASUREMENT_IDS.has(m.measurement_id) ||
      seenMeasIds.has(m.measurement_id)
    ) {
      continue;
    }
    seenMeasIds.add(m.measurement_id);
    measurements.push({
      ...m,
      measurement_date: normalizeDateOnlyString(m.measurement_date),
    });
  }

  const seenProfileIds = new Set<string>();
  const healthProfiles: HealthProfileRecord[] = [];
  for (const h of inputDb.healthProfiles || []) {
    if (
      !h.health_record_id ||
      PURGED_TEST_HEALTH_PROFILE_IDS.has(h.health_record_id) ||
      seenProfileIds.has(h.health_record_id)
    ) {
      continue;
    }
    seenProfileIds.add(h.health_record_id);
    healthProfiles.push({
      ...h,
      date_recorded: normalizeDateOnlyString(h.date_recorded),
      last_reviewed: normalizeDateOnlyString(h.last_reviewed),
    });
  }

  const dispatches = Array.isArray(inputDb.dispatches)
    ? inputDb.dispatches.map((d) => ({
        ...d,
        student_name: formatStudentName(d.student_name) || d.student_name,
      }))
    : [];
  const users = Array.isArray(inputDb.users) ? inputDb.users : [];
  const medicines = Array.isArray(inputDb.medicines) ? inputDb.medicines : [];
  const items = Array.isArray(inputDb.items) ? inputDb.items : [];
  const stockTransactions = Array.isArray(inputDb.stockTransactions)
    ? inputDb.stockTransactions
    : [];
  const bills = Array.isArray(inputDb.bills) ? inputDb.bills : [];
  const doctorVisits = Array.isArray(inputDb.doctorVisits) ? inputDb.doctorVisits : [];
  const doctorVisitCases = Array.isArray(inputDb.doctorVisitCases)
    ? inputDb.doctorVisitCases.map((c) => ({
        ...c,
        ...(c.student_name ? { student_name: formatStudentName(c.student_name) } : {}),
      }))
    : [];
  const opdRecords = Array.isArray(inputDb.opdRecords)
    ? inputDb.opdRecords.map((o) => ({
        ...o,
        ...(o.student_name ? { student_name: formatStudentName(o.student_name) } : {}),
      }))
    : [];
  const medicalCamps = Array.isArray(inputDb.medicalCamps) ? inputDb.medicalCamps : [];
  const campScreenings = Array.isArray(inputDb.campScreenings)
    ? inputDb.campScreenings.map((sc) => ({
        ...sc,
        ...(sc.student_name ? { student_name: formatStudentName(sc.student_name) } : {}),
      }))
    : [];
  const annualCheckups = Array.isArray(inputDb.annualCheckups)
    ? inputDb.annualCheckups.map((c) => ({
        ...c,
        ...(c.student_name ? { student_name: formatStudentName(c.student_name) } : {}),
      }))
    : [];
  const menstrualLogs = Array.isArray(inputDb.menstrualLogs)
    ? inputDb.menstrualLogs.map((m) => ({
        ...m,
        ...(m.student_name ? { student_name: formatStudentName(m.student_name) } : {}),
      }))
    : [];
  const medicalReports = Array.isArray(inputDb.medicalReports)
    ? inputDb.medicalReports.map((r) => ({
        ...r,
        ...(r.student_name ? { student_name: formatStudentName(r.student_name) } : {}),
      }))
    : [];
  const settings = inputDb.settings
    ? {
        school_hours_start:
          inputDb.settings.school_hours_start || DEFAULT_INFIRMARY_SETTINGS.school_hours_start,
        school_hours_end:
          inputDb.settings.school_hours_end || DEFAULT_INFIRMARY_SETTINGS.school_hours_end,
        custom_visit_presets: normalizeVisitPresets(inputDb.settings.custom_visit_presets),
        custom_dropdown_options: normalizeCustomDropdownOptions(
          inputDb.settings.custom_dropdown_options
        ),
        updated_at: inputDb.settings.updated_at,
        presets_updated_at: inputDb.settings.presets_updated_at,
        dropdown_options_updated_at: inputDb.settings.dropdown_options_updated_at,
      }
    : DEFAULT_INFIRMARY_SETTINGS;
  const classes = getAllClassSections(students, inputDb.classes);

  return {
    students,
    classes,
    visits,
    measurements,
    healthProfiles,
    dispatches,
    users,
    medicines,
    items,
    stockTransactions,
    bills,
    doctorVisits,
    doctorVisitCases,
    opdRecords,
    medicalCamps,
    campScreenings,
    annualCheckups,
    menstrualLogs,
    medicalReports,
    settings,
  };
}

const IDLE_WARNING_MS = 55 * 60 * 1000;
const IDLE_LOGOUT_MS = 60 * 60 * 1000;

function AppContent() {
  const { pushToast } = useToast();
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const authTokenRef = useRef<string | null>(null);
  const [autoLoginEnabled, setAutoLoginEnabled] = useState<boolean>(false);
  const autoLoginEnabledRef = useRef<boolean>(false);
  const [autoLoginBusy, setAutoLoginBusy] = useState<boolean>(false);
  const [bootHintPortal, setBootHintPortal] = useState<AutoLoginPortalHint | null>(() =>
    getAutoLoginHintPortal()
  );
  const [bootResumeStatus, setBootResumeStatus] = useState<'resuming' | 'done'>(() =>
    getAutoLoginHintPortal() ? 'resuming' : 'done'
  );
  const lastServerUpdatedAtRef = useRef<string>('');
  const lastSheetsSyncRef = useRef<{ at: string; formatted: string } | null>(null);
  const activeScreenRef = useRef<ActiveScreen>('home');
  const [deviceId] = useState<string>(() => `dev-${Math.random().toString(36).slice(2, 10)}`);

  // Memory-only database populated strictly AFTER server authentication (zero PHI/passwords in localStorage)
  const [db, setDb] = useState<NurseDatabase>(EMPTY_DB);

  const [appsScriptUrl, setAppsScriptUrl] = useState<string>('');
  const [isCustomAppsScriptUrl, setIsCustomAppsScriptUrl] = useState<boolean>(false);

  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(true);

  // Always land on the Home page when the website loads
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>('home');
  const [programsTargetTab, setProgramsTargetTab] = useState<ProgramsTab>('hub');
  const [programsTargetNonce, setProgramsTargetNonce] = useState<number>(0);
  const [adminTargetTab, setAdminTargetTab] = useState<AdminTab>('users');
  const [adminTargetNonce, setAdminTargetNonce] = useState<number>(0);
  const [showStorePortal, setShowStorePortal] = useState<boolean>(false);

  const openProgramsTab = useCallback((tab: ProgramsTab = 'hub') => {
    setProgramsTargetTab(tab);
    setProgramsTargetNonce((n) => n + 1);
    setActiveScreen('programs');
  }, []);

  const openAdminTab = useCallback((tab: AdminTab = 'users') => {
    setAdminTargetTab(tab);
    setAdminTargetNonce((n) => n + 1);
    setActiveScreen('admin-panel');
  }, []);

  const [syncStatusMessage, setSyncStatusMessage] = useState<string | null>(null);
  const [sheetsSyncHealth, setSheetsSyncHealth] = useState<SheetsSyncHealth | null>(null);
  const [isRetryingSheetsSync, setIsRetryingSheetsSync] = useState<boolean>(false);
  const [saveErrorBanner, setSaveErrorBanner] = useState<string | null>(null);
  const [preselectedStudentIdForVisit, setPreselectedStudentIdForVisit] = useState<string>('');
  const [preselectedReasonForVisit, setPreselectedReasonForVisit] = useState<string>('');
  const [preselectedNotesForVisit, setPreselectedNotesForVisit] = useState<string>('');
  const [selectedProfileStudentId, setSelectedProfileStudentId] = useState<string | null>(null);
  const [sheetInitialSection, setSheetInitialSection] = useState<string | undefined>(undefined);
  const [printReportConfig, setPrintReportConfig] = useState<PrintReportConfig | null>(null);
  const [showIncomingDispatches, setShowIncomingDispatches] = useState(false);
  const [showQuickJumpModal, setShowQuickJumpModal] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);

  const [recentStudentIds, setRecentStudentIds] = useState<string[]>([]);
  const recordRecentStudent = useCallback((studentId: string) => {
    if (!studentId) return;
    setRecentStudentIds((prev) => [studentId, ...prev.filter((id) => id !== studentId)].slice(0, 3));
  }, []);

  // Clinical Slide-Over Quick-View Drawer & Keyboard Roster Cursor
  const [quickDrawerStudentId, setQuickDrawerStudentId] = useState<string | null>(null);
  const [homeHighlightIndex, setHomeHighlightIndex] = useState<number>(-1);
  const openStudentQuickDrawer = useCallback(
    (studentId: string) => {
      if (!studentId) return;
      recordRecentStudent(studentId);
      setQuickDrawerStudentId(studentId);
    },
    [recordRecentStudent]
  );

  // Unsaved Changes Navigation Guard
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [pendingNavAction, setPendingNavAction] = useState<(() => void) | null>(null);

  const requestGuardedNavigation = useCallback(
    (action: () => void) => {
      if (hasUnsavedChanges) {
        setPendingNavAction(() => action);
        return;
      }
      action();
    },
    [hasUnsavedChanges]
  );

  const confirmDiscardAndNavigate = useCallback(() => {
    const nextAction = pendingNavAction;
    setPendingNavAction(null);
    setHasUnsavedChanges(false);
    nextAction?.();
  }, [pendingNavAction]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.__svaHasUnsavedChanges = hasUnsavedChanges;
      if (!hasUnsavedChanges) {
        window.dispatchEvent(new CustomEvent('sva:unsaved-clean'));
      }
    }
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  // Offline & Network Resilience state
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  // Idle Session Timeout Warning state
  const lastActivityAtRef = useRef<number>(Date.now());
  const [sessionWarningRemainingMs, setSessionWarningRemainingMs] = useState<number | null>(null);
  const [isExtendingSession, setIsExtendingSession] = useState(false);

  // Sync hash changes with activeScreen for browser navigation
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.replace('#', '');
      if (hash === 'students') setActiveScreen('students');
      else if (hash === 'sheet' || hash === 'student-sheet') setActiveScreen('student-sheet');
      else if (hash === 'daily-log') setActiveScreen('daily-log');
      else if (hash === 'operations' || hash === 'inventory' || hash === 'bills') {
        setActiveScreen('operations');
      } else if (hash === 'programs') {
        openProgramsTab('hub');
      } else if (hash === 'insights' || hash === 'checkups' || hash === 'menstrual') {
        openProgramsTab(hash);
      } else if (hash === 'downloads' || hash === 'sheets-setup') setActiveScreen('sheets-setup');
      else if (hash === 'admin' || hash === 'admin-panel') setActiveScreen('admin-panel');
      else if (hash === 'new-visit' || hash === 'record') setActiveScreen('new-visit');
      else if (hash === 'home' || !hash) setActiveScreen('home');
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [openProgramsTab]);

  const [homeSearchQuery, setHomeSearchQuery] = useState('');
  const deferredHomeSearchQuery = useDeferredValue(homeSearchQuery);
  const [homeSectionFilter, setHomeSectionFilter] = useState<string>('ALL');
  const [rosterFilter, setRosterFilter] = useState<RosterFilterMode>('all');
  const [mobileHomeTab, setMobileHomeTab] = useState<'roster' | 'visits' | 'bulk'>('roster');
  const [bulkInitialMode, setBulkInitialMode] = useState<'infirmary' | 'doctor'>('infirmary');
  const [bulkInitialDoctorVisitId, setBulkInitialDoctorVisitId] = useState<string>('');
  const [bulkInitialNonce, setBulkInitialNonce] = useState<number>(0);
  const [homeVisibleCount, setHomeVisibleCount] = useState<number>(40);

  const openBulkDoctorVisit = useCallback((doctorVisitId?: string) => {
    setBulkInitialMode('doctor');
    setBulkInitialDoctorVisitId(doctorVisitId || '');
    setBulkInitialNonce((n) => n + 1);
    setMobileHomeTab('bulk');
    setActiveScreen('home');
  }, []);

  // Reset visible roster slice and keyboard highlight whenever search or filter changes
  useEffect(() => {
    setHomeVisibleCount(40);
    setHomeHighlightIndex(-1);
  }, [deferredHomeSearchQuery, homeSectionFilter, rosterFilter]);

  // Scrub legacy caches, reset any stale URL hash to Home on initial load, and warm the crest logo for PDFs
  useEffect(() => {
    scrubLegacyLocalStorage();
    preloadSchoolLogoForPdf();
    if (typeof window !== 'undefined' && window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  // Scroll instantly to top when changing top-level screen & show latest automated sync timestamp on Sheets screen
  useEffect(() => {
    activeScreenRef.current = activeScreen;
    if (activeScreen === 'sheets-setup' && lastSheetsSyncRef.current) {
      setSyncStatusMessage(lastSheetsSyncRef.current.formatted);
    }
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
  }, [activeScreen]);

  const handleLogout = useCallback(() => {
    const token = authTokenRef.current;
    authTokenRef.current = null;
    autoLoginEnabledRef.current = false;
    lastServerUpdatedAtRef.current = '';
    lastSheetsSyncRef.current = null;
    setAuthToken(null);
    setCurrentUser(null);
    setAutoLoginEnabled(false);
    setAutoLoginBusy(false);
    setBootHintPortal(null);
    setBootResumeStatus('done');
    setDb(EMPTY_DB);
    setAppsScriptUrl('');
    setIsCustomAppsScriptUrl(false);
    setSyncStatusMessage(null);
    setSheetsSyncHealth(null);
    setSaveErrorBanner(null);
    setShowIncomingDispatches(false);
    setShowQuickJumpModal(false);
    setShowShortcutsModal(false);
    setQuickDrawerStudentId(null);
    setRecentStudentIds([]);
    setHasUnsavedChanges(false);
    setPendingNavAction(null);
    setSessionWarningRemainingMs(null);
    setPrintReportConfig(null);
    setSelectedProfileStudentId(null);
    setShowStorePortal(false);
    setActiveScreen('home');
    clearAutoLoginHint();
    scrubLegacyLocalStorage();
    fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'X-Requested-With': 'fetch',
      },
    }).catch(() => {});
  }, []);

  const authFetch = useCallback(
    async (url: string, options: RequestInit = {}): Promise<Response> => {
      const token = authTokenRef.current;
      const headers = new Headers(options.headers || {});
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      const res = await fetch(url, { ...options, headers, credentials: 'same-origin' });
      if (res.status === 401 && authTokenRef.current) {
        if (autoLoginEnabledRef.current) {
          const recovered = await requestAutoLoginResume();
          if (recovered.ok) {
            authTokenRef.current = recovered.payload.token;
            setAuthToken(recovered.payload.token);
            setCurrentUser(recovered.payload.user);
            const retryHeaders = new Headers(options.headers || {});
            retryHeaders.set('Authorization', `Bearer ${recovered.payload.token}`);
            return fetch(url, { ...options, headers: retryHeaders, credentials: 'same-origin' });
          }
        }
        handleLogout();
      }
      return res;
    },
    [handleLogout]
  );

  const handleRefreshTrustedSession = useCallback(async (): Promise<string | null> => {
    if (!autoLoginEnabledRef.current) return null;
    const recovered = await requestAutoLoginResume();
    if (!recovered.ok) return null;
    authTokenRef.current = recovered.payload.token;
    setAuthToken(recovered.payload.token);
    setCurrentUser(recovered.payload.user);
    return recovered.payload.token;
  }, []);

  const handleRefreshTrustedSession = useCallback(async (): Promise<string | null> => {
    if (!autoLoginEnabledRef.current) return null;
    const recovered = await requestAutoLoginResume();
    if (!recovered.ok) return null;
    authTokenRef.current = recovered.payload.token;
    setAuthToken(recovered.payload.token);
    setCurrentUser(recovered.payload.user);
    return recovered.payload.token;
  }, []);

  const handleToggleAutoLogin = useCallback(async () => {
    if (autoLoginBusy || !currentUser || !authTokenRef.current) return;
    const nextEnabled = !autoLoginEnabledRef.current;
    setAutoLoginBusy(true);
    try {
      const res = await authFetch('/api/auth/auto-login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const ct = res.headers.get('content-type') || '';
      const data = ct.includes('application/json')
        ? ((await res.json()) as Record<string, unknown>)
        : null;
      if (!res.ok || !data || data.status !== 'ok') {
        pushToast({
          variant: 'error',
          title: 'Could not update Auto Login',
          description:
            (data && typeof data.message === 'string' && data.message) ||
            'Please try again in a moment.',
        });
        return;
      }
      const confirmedEnabled =
        typeof data.autoLoginEnabled === 'boolean' ? data.autoLoginEnabled : nextEnabled;
      autoLoginEnabledRef.current = confirmedEnabled;
      setAutoLoginEnabled(confirmedEnabled);
      if (confirmedEnabled) {
        const portal = getPortalForUserRole(currentUser.role, showStorePortal);
        setAutoLoginHintPortal(portal);
        setBootHintPortal(portal);
        pushToast({
          variant: 'success',
          title: 'Auto Login turned on',
          description: 'This computer will stay signed in automatically until you sign out.',
        });
      } else {
        clearAutoLoginHint();
        setBootHintPortal(null);
        pushToast({
          variant: 'info',
          title: 'Auto Login turned off',
          description: 'Your next visit will ask you to sign in manually.',
        });
      }
    } catch {
      pushToast({
        variant: 'error',
        title: 'Could not update Auto Login',
        description: 'Network error while saving trusted device preference.',
      });
    } finally {
      setAutoLoginBusy(false);
    }
  }, [autoLoginBusy, currentUser, showStorePortal, authFetch, pushToast]);

  const persistMutationToServer = useCallback(
    async (payload: Record<string, unknown>, contextLabel: string): Promise<boolean> => {
      const rollbackFromServer = async () => {
        try {
          const stateRes = await authFetch('/api/state');
          if (!stateRes.ok) return;
          const ct = stateRes.headers.get('content-type') || '';
          if (!ct.includes('application/json')) return;
          const fresh = (await stateRes.json()) as Record<string, unknown>;
          if (typeof fresh.updatedAt === 'string' && fresh.updatedAt) {
            lastServerUpdatedAtRef.current = fresh.updatedAt;
          }
          if (fresh.db) {
            setDb(normalizeDatabaseSections(fresh.db as NurseDatabase));
          }
        } catch {
          // Keep existing state if server is unreachable
        }
      };

      try {
        const res = await authFetch('/api/mutate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, deviceId }),
        });
        if (!res.ok) {
          const ct = res.headers.get('content-type') || '';
          const errData = ct.includes('application/json')
            ? ((await res.json()) as Record<string, unknown>)
            : null;
          const errMsg =
            (errData && typeof errData.message === 'string' && errData.message) ||
            `Could not sync ${contextLabel} to the school server (HTTP ${res.status}).`;
          setSaveErrorBanner(errMsg);
          void rollbackFromServer();
          return false;
        }
        setSaveErrorBanner(null);
        const okCt = res.headers.get('content-type') || '';
        if (okCt.includes('application/json')) {
          const okData = (await res.json()) as Record<string, unknown>;
          if (okData?.sheetsSyncHealth && typeof okData.sheetsSyncHealth === 'object') {
            setSheetsSyncHealth(okData.sheetsSyncHealth as SheetsSyncHealth);
          }
          if (typeof okData?.updatedAt === 'string' && okData.updatedAt) {
            lastServerUpdatedAtRef.current = okData.updatedAt;
          }
          if (okData?.db) {
            setDb(normalizeDatabaseSections(okData.db as NurseDatabase));
          }
        }
        return true;
      } catch {
        setSaveErrorBanner(
          `Network error while saving ${contextLabel}. Please verify your connection before closing.`
        );
        void rollbackFromServer();
        return false;
      }
    },
    [authFetch, deviceId]
  );

  const safeFetchJson = useCallback(
    async (url: string, options?: RequestInit): Promise<Record<string, unknown> | null> => {
      try {
        const res = await authFetch(url, options);
        if (!res.ok) return null;
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) return null;
        const parsed = await res.json();
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    },
    [authFetch]
  );

  const applyServerStateIfChanged = useCallback(
    (data: Record<string, unknown>, forceUpdate: boolean = false) => {
      const incomingUpdatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : '';
      if (typeof data.appsScriptUrl === 'string') {
        setAppsScriptUrl(data.appsScriptUrl);
      }
      if (typeof data.isCustomAppsScriptUrl === 'boolean') {
        setIsCustomAppsScriptUrl(data.isCustomAppsScriptUrl);
      }
      if (typeof data.autoSyncEnabled === 'boolean') {
        setAutoSyncEnabled(data.autoSyncEnabled);
      }
      if (data.sheetsSyncHealth && typeof data.sheetsSyncHealth === 'object') {
        setSheetsSyncHealth(data.sheetsSyncHealth as SheetsSyncHealth);
      }
      if (
        typeof data.lastSheetsSyncAt === 'string' &&
        typeof data.lastSheetsSyncMessage === 'string' &&
        data.lastSheetsSyncAt !== lastSheetsSyncRef.current?.at
      ) {
        const syncedDate = new Date(data.lastSheetsSyncAt);
        const timeStr = Number.isNaN(syncedDate.getTime())
          ? ''
          : syncedDate.toLocaleTimeString([], {
              hour: 'numeric',
              minute: '2-digit',
              second: '2-digit',
            });
        const formatted = timeStr
          ? `${data.lastSheetsSyncMessage} (${timeStr})`
          : data.lastSheetsSyncMessage;
        lastSheetsSyncRef.current = { at: data.lastSheetsSyncAt, formatted };
        if (activeScreenRef.current === 'sheets-setup') {
          setSyncStatusMessage(formatted);
        }
      }
      if (
        !forceUpdate &&
        incomingUpdatedAt &&
        incomingUpdatedAt === lastServerUpdatedAtRef.current
      ) {
        // Nothing changed on server — skip React re-render to keep scrolling completely smooth
        return;
      }
      if (incomingUpdatedAt) {
        lastServerUpdatedAtRef.current = incomingUpdatedAt;
      }
      if (data.db) {
        setDb(normalizeDatabaseSections(data.db as NurseDatabase));
      }
    },
    []
  );

  // Connect to authenticated real-time SSE stream via single-use ticket (session token never in URL)
  useEffect(() => {
    if (!currentUser || !authToken) return;
    let isMounted = true;
    let es: EventSource | null = null;

    const openSecureStream = async () => {
      const ticketData = await safeFetchJson('/api/auth/stream-ticket', { method: 'POST' });
      if (!isMounted || !ticketData || typeof ticketData.ticket !== 'string') return;
      try {
        es = new EventSource(`/api/stream?ticket=${encodeURIComponent(ticketData.ticket)}`);
        es.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data) as Record<string, unknown>;
            if (msg && msg.type === 'state-update' && msg.sourceDeviceId !== deviceId && msg.db) {
              applyServerStateIfChanged(msg, true);
            }
          } catch {
            // Ignore malformed event
          }
        };
        es.onerror = () => {
          // Close cleanly on proxy disconnect; periodic /api/state polling keeps data fresh without error spam
          es?.close();
          es = null;
        };
      } catch {
        // Fallback if EventSource unavailable
      }
    };

    void openSecureStream();

    return () => {
      isMounted = false;
      es?.close();
    };
  }, [deviceId, currentUser, authToken, safeFetchJson, applyServerStateIfChanged]);

  const handleManualSheetsSync = async (): Promise<void> => {
    setIsRetryingSheetsSync(true);
    try {
      const sData = await safeFetchJson('/api/sheets-sync', { method: 'POST' });
      const timeStr = new Date().toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
      });
      if (sData && sData.db) {
        applyServerStateIfChanged(sData, true);
        const msg =
          typeof sData.message === 'string' && sData.message
            ? sData.message
            : 'Synced with Google Sheets.';
        setSyncStatusMessage(`${msg} (${timeStr})`);
      } else {
        setSyncStatusMessage(
          `Unable to reach Google Sheets right now. Local school records are active. (${timeStr})`
        );
      }
    } finally {
      setIsRetryingSheetsSync(false);
    }
  };

  const handleUpdateAppsScriptUrl = async (
    newUrl: string,
    options?: { resetDefault?: boolean; pushBackup?: boolean }
  ): Promise<SheetsActionResult> => {
    const timeStr = new Date().toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
    });
    try {
      const res = await authFetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appsScriptUrl: options?.resetDefault ? undefined : newUrl,
          resetDefaultUrl: Boolean(options?.resetDefault),
          pushBackup: Boolean(options?.pushBackup),
          triggerSync: true,
          deviceId,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json')
        ? ((await res.json()) as Record<string, unknown>)
        : null;

      if (!res.ok || !data || data.status !== 'ok') {
        const errMsg =
          (data && typeof data.message === 'string' && data.message) ||
          'Unable to save Apps Script link. Please verify the URL and try again.';
        return { ok: false, message: errMsg };
      }

      applyServerStateIfChanged(data, true);
      const msg =
        typeof data.message === 'string' && data.message
          ? data.message
          : 'Apps Script Web App link updated and synced.';
      setSyncStatusMessage(`${msg} (${timeStr})`);
      return { ok: true, message: msg };
    } catch {
      return {
        ok: false,
        message: 'Could not reach the server to update the Apps Script link. Please try again.',
      };
    }
  };

  const handlePushFullBackup = async (): Promise<SheetsActionResult> => {
    const timeStr = new Date().toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
    });
    try {
      const res = await authFetch('/api/sheets-push', { method: 'POST' });
      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json')
        ? ((await res.json()) as Record<string, unknown>)
        : null;

      if (data?.sheetsSyncHealth && typeof data.sheetsSyncHealth === 'object') {
        setSheetsSyncHealth(data.sheetsSyncHealth as SheetsSyncHealth);
      }
      if (!res.ok || !data) {
        const errMsg =
          (data && typeof data.message === 'string' && data.message) ||
          'Unable to push backup to Google Sheets right now.';
        setSyncStatusMessage(`${errMsg} (${timeStr})`);
        return { ok: false, message: errMsg };
      }

      applyServerStateIfChanged(data, true);
      const msg =
        typeof data.message === 'string' && data.message
          ? data.message
          : 'Full school backup pushed to Google Sheets.';
      setSyncStatusMessage(`${msg} (${timeStr})`);
      return { ok: data.status === 'ok', message: msg };
    } catch {
      const errMsg = 'Could not reach the server to push the backup.';
      setSyncStatusMessage(`${errMsg} (${timeStr})`);
      return { ok: false, message: errMsg };
    }
  };

  const handleDownloadExcelSheet = async (
    tab: DownloadableExcelTab,
    month?: string | null
  ): Promise<SheetsActionResult> => {
    try {
      const payload: Record<string, string> = { tab };
      if (month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        payload.month = month;
      }
      const res = await authFetch('/api/export/excel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const ct = res.headers.get('content-type') || '';
        const errData = ct.includes('application/json')
          ? ((await res.json()) as Record<string, unknown>)
          : null;
        return {
          ok: false,
          message:
            (errData && typeof errData.message === 'string' && errData.message) ||
            'Unable to generate the Excel workbook right now.',
        };
      }

      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/i);
      const stamp = payload.month || getTodayLocalDateString();
      const filename =
        match?.[1] ||
        (tab === 'All'
          ? `SVA_Infirmary_All_Sheets_${stamp}.xlsx`
          : `SVA_${tab.replace(/\s+/g, '_')}_${stamp}.xlsx`);

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      const successMsg = `Downloaded Excel workbook: ${filename}`;
      pushToast({
        variant: 'success',
        title: 'Excel export ready',
        description: filename,
      });
      return {
        ok: true,
        message: successMsg,
      };
    } catch {
      pushToast({
        variant: 'error',
        title: 'Export failed',
        description: 'Network error while downloading the Excel workbook.',
      });
      return {
        ok: false,
        message: 'Network error while downloading the Excel file. Please try again.',
      };
    }
  };

  const handleDownloadMenstrualPdf = async (
    month?: string | null
  ): Promise<{ ok: boolean; message: string }> => {
    try {
      const payload: Record<string, string> = {};
      if (month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        payload.month = month;
      }
      const res = await authFetch('/api/export/menstrual-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const ct = res.headers.get('content-type') || '';
        const errData = ct.includes('application/json')
          ? ((await res.json()) as Record<string, unknown>)
          : null;
        return {
          ok: false,
          message:
            (errData && typeof errData.message === 'string' && errData.message) ||
            'Unable to generate the Menstrual Log PDF right now.',
        };
      }

      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/i);
      const stamp = payload.month || getTodayLocalDateString();
      const filename = match?.[1] || `SVA_Menstrual_Log_${stamp}.pdf`;

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      pushToast({
        variant: 'success',
        title: 'Menstrual Log PDF ready',
        description: filename,
      });
      return {
        ok: true,
        message: `Downloaded PDF register: ${filename}`,
      };
    } catch {
      pushToast({
        variant: 'error',
        title: 'PDF export failed',
        description: 'Network error while downloading the Menstrual Log PDF.',
      });
      return {
        ok: false,
        message: 'Network error while downloading the Menstrual Log PDF. Please try again.',
      };
    }
  };

  const handleDownloadImportTemplate = async (
    kind: ExcelImportKind
  ): Promise<SheetsActionResult> => {
    try {
      const res = await authFetch('/api/import/excel/template', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind }),
      });

      if (!res.ok) {
        return {
          ok: false,
          message: 'Unable to download import template right now.',
        };
      }

      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/i);
      const filename =
        match?.[1] ||
        (kind === 'students'
          ? 'SVA_Students_Import_Template.xlsx'
          : 'SVA_Visits_Import_Template.xlsx');

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      return {
        ok: true,
        message: `Downloaded ${filename}`,
      };
    } catch {
      return {
        ok: false,
        message: 'Network error while downloading template.',
      };
    }
  };

  const handlePreviewExcelImport = async (payload: {
    kind: ExcelImportKind;
    fileName: string;
    fileBase64: string;
  }): Promise<ExcelImportPreviewActionResult> => {
    try {
      const res = await authFetch('/api/import/excel/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        status?: string;
        message?: string;
        preview?: ExcelImportPreviewSummary;
      };
      if (!res.ok || data.status !== 'ok' || !data.preview) {
        return {
          ok: false,
          message: data.message || 'Unable to parse the selected Excel sheet.',
        };
      }
      return {
        ok: true,
        preview: data.preview,
      };
    } catch {
      return {
        ok: false,
        message: 'Network error while verifying Excel sheet.',
      };
    }
  };

  const handleCommitExcelImport = async (payload: {
    kind: ExcelImportKind;
    fileName: string;
    fileBase64: string;
  }): Promise<SheetsActionResult> => {
    try {
      const res = await authFetch('/api/import/excel/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        status?: string;
        message?: string;
        db?: NurseDatabase;
      };
      if (!res.ok || data.status !== 'ok') {
        return {
          ok: false,
          message: data.message || 'Unable to import records from this Excel sheet.',
        };
      }
      if (data.db) {
        setDb(data.db);
      }
      const msg = data.message || 'Excel records imported.';
      pushToast({
        variant: 'success',
        title: 'Excel import complete',
        description: msg,
      });
      return {
        ok: true,
        message: msg,
      };
    } catch {
      return {
        ok: false,
        message: 'Network error while saving imported records.',
      };
    }
  };

  // Offline / Online network resilience detection
  useEffect(() => {
    const handleOffline = () => {
      setIsOffline(true);
    };
    const handleOnline = () => {
      setIsOffline(false);
      pushToast({
        variant: 'info',
        title: 'Back online',
        description: 'Connection restored. Live sync has resumed.',
      });
      if (authTokenRef.current) {
        void safeFetchJson('/api/state').then((d) => {
          if (d && d.status === 'ok') {
            applyServerStateIfChanged(d, false);
          }
        });
      }
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [pushToast, safeFetchJson, applyServerStateIfChanged]);

  // Idle Session Timeout Warning (warns at 55 min idle, auto-locks at 60 min)
  const handleKeepSessionAlive = useCallback(async () => {
    setIsExtendingSession(true);
    try {
      const res = await authFetch('/api/auth/keepalive', { method: 'POST' });
      if (res.ok) {
        lastActivityAtRef.current = Date.now();
        setSessionWarningRemainingMs(null);
        pushToast({
          variant: 'success',
          title: 'Session extended',
          description: 'Your infirmary terminal session will stay active.',
        });
      }
    } finally {
      setIsExtendingSession(false);
    }
  }, [authFetch, pushToast]);

  useEffect(() => {
    if (!currentUser || !authToken) return;
    lastActivityAtRef.current = Date.now();

    // When Auto Login is active ("stay signed in forever until sign out"), keep session alive
    // quietly in the background and never auto-lock or show idle timeout warnings.
    if (autoLoginEnabled) {
      setSessionWarningRemainingMs(null);
      const sendQuietKeepalive = () => {
        if (typeof navigator !== 'undefined' && !navigator.onLine) return;
        void authFetch('/api/auth/keepalive', { method: 'POST' }).catch(() => {});
      };
      const keepaliveTimer = window.setInterval(sendQuietKeepalive, 15 * 60 * 1000);
      const onVisibility = () => {
        if (document.visibilityState === 'visible') {
          sendQuietKeepalive();
        }
      };
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        window.clearInterval(keepaliveTimer);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    }

    const bumpActivity = () => {
      if (sessionWarningRemainingMs === null) {
        lastActivityAtRef.current = Date.now();
      }
    };

    window.addEventListener('pointerdown', bumpActivity, { passive: true });
    window.addEventListener('keydown', bumpActivity);
    window.addEventListener('touchstart', bumpActivity, { passive: true });

    const tickMs = sessionWarningRemainingMs !== null ? 1000 : 15000;
    const timer = window.setInterval(() => {
      const idleMs = Date.now() - lastActivityAtRef.current;
      if (idleMs >= IDLE_LOGOUT_MS) {
        setSessionWarningRemainingMs(null);
        handleLogout();
      } else if (idleMs >= IDLE_WARNING_MS) {
        setSessionWarningRemainingMs(IDLE_LOGOUT_MS - idleMs);
      } else if (sessionWarningRemainingMs !== null) {
        setSessionWarningRemainingMs(null);
      }
    }, tickMs);

    return () => {
      window.removeEventListener('pointerdown', bumpActivity);
      window.removeEventListener('keydown', bumpActivity);
      window.removeEventListener('touchstart', bumpActivity);
      window.clearInterval(timer);
    };
  }, [currentUser, authToken, autoLoginEnabled, sessionWarningRemainingMs, handleLogout, authFetch]);

  // Admin-only Security & Activity Audit Log fetch
  const handleFetchSecurityAudit = useCallback(async (): Promise<SecurityAuditPayload> => {
    try {
      const res = await authFetch('/api/security/status');
      const ct = res.headers.get('content-type') || '';
      const data = ct.includes('application/json')
        ? ((await res.json()) as Record<string, unknown>)
        : null;
      if (!res.ok || !data || data.status !== 'ok') {
        return {
          ok: false,
          message:
            (data && typeof data.message === 'string' && data.message) ||
            'Unable to load security activity log.',
        };
      }
      return {
        ok: true,
        activeSessions: Number(data.activeSessions) || 0,
        hashedUsersCount: Number(data.hashedUsersCount) || 0,
        totalUsersCount: Number(data.totalUsersCount) || 0,
        recentEvents: Array.isArray(data.recentEvents)
          ? (data.recentEvents as SecurityAuditEventItem[])
          : [],
      };
    } catch {
      return {
        ok: false,
        message: 'Network error while fetching security activity log.',
      };
    }
  }, [authFetch]);

  // Automated 10-second background sync when visible & online (skips full list re-renders when server data is unchanged)
  useEffect(() => {
    if (!currentUser || !authToken || !autoSyncEnabled || isOffline) return;

    const refreshIfChanged = () => {
      if (document.visibilityState !== 'visible') return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      void safeFetchJson('/api/state').then((d) => {
        if (d && d.status === 'ok') {
          applyServerStateIfChanged(d, false);
        }
      });
    };

    const intervalId = window.setInterval(refreshIfChanged, 10000);
    document.addEventListener('visibilitychange', refreshIfChanged);
    return () => {
      document.removeEventListener('visibilitychange', refreshIfChanged);
      window.clearInterval(intervalId);
    };
  }, [autoSyncEnabled, currentUser, authToken, isOffline, safeFetchJson, applyServerStateIfChanged]);

  const handleSaveVisit = async (input: VisitFormInput): Promise<VisitRecord> => {
    const visitId = generatePermanentId('VIS', [
      ...db.visits.map((v) => v.visit_id),
      ...Array.from(PURGED_TEST_VISIT_IDS),
    ]);
    const nowIso = new Date().toISOString();
    const student = db.students.find((s) => s.student_id === input.student_id);
    const stuName = student?.full_name || '';
    const stuSec = student?.section || '';
    const stuRoll = student?.roll_number || '';

    const combinedMed =
      input.medicine_status === 'given'
        ? combineMedicineLinesForStorage(
            {
              medicine_name: input.medicine_name,
              dosage: input.dosage,
              dosage_unit: input.dosage_unit,
              route: input.route,
              medicine_id: input.medicine_id,
              medicine_qty: input.medicine_qty,
              medicine_deduct_mode: input.medicine_deduct_mode,
            },
            input.extra_medicines
          )
        : null;

    const newVisit: VisitRecord = {
      visit_id: visitId,
      student_id: input.student_id,
      student_name: stuName,
      section: stuSec,
      class: stuSec,
      roll_number: stuRoll,
      roll_no: stuRoll,
      visit_datetime: normalizeDatetimeString(input.visit_datetime),
      shift_period: input.shift_period,
      shift_overridden: input.shift_overridden,
      reason: input.reason.trim(),
      observations: input.observations.trim(),
      action_taken: input.action_taken.trim(),
      medicine_status: input.medicine_status,
      medicine_name:
        input.medicine_status === 'none'
          ? 'None (No medicine given)'
          : input.medicine_status === 'not_recorded'
            ? 'Not recorded'
            : combinedMed?.medicine_name || input.medicine_name.trim(),
      medicine_id: input.medicine_status === 'given' ? input.medicine_id : undefined,
      medicine_qty: input.medicine_status === 'given' ? input.medicine_qty : undefined,
      extra_medicines:
        input.medicine_status === 'given' ? combinedMed?.extra_medicines : undefined,
      item_id: input.item_id,
      item_name: input.item_name,
      item_qty: input.item_qty,
      dosage:
        input.medicine_status === 'given'
          ? combinedMed
            ? combinedMed.dosage
            : input.dosage.trim()
          : '',
      dosage_unit:
        input.medicine_status === 'given'
          ? combinedMed
            ? combinedMed.dosage_unit
            : input.dosage_unit.trim()
          : '',
      route:
        input.medicine_status === 'given'
          ? combinedMed
            ? combinedMed.route
            : input.route.trim()
          : '',
      administration_time:
        input.medicine_status === 'given'
          ? normalizeTimeOnlyString(input.administration_time.trim())
          : '',
      notes: input.notes.trim(),
      recorded_by: input.recorded_by.trim() || currentUser?.displayName || DEFAULT_STAFF_NAME,
      created_at: nowIso,
    };

    setDb((prev) => ({
      ...prev,
      visits: [newVisit, ...prev.visits],
    }));

    // Sync to shared school server and await confirmation so stock/validation errors roll back cleanly
    try {
      const res = await authFetch('/api/mutate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'recordVisit', visit: newVisit, deviceId }),
      });
      const ct = res.headers.get('content-type') || '';
      const data = ct.includes('application/json')
        ? ((await res.json()) as Record<string, unknown>)
        : null;

      if (!res.ok) {
        setDb((prev) => ({
          ...prev,
          visits: prev.visits.filter((v) => v.visit_id !== newVisit.visit_id),
        }));
        const errMsg =
          (data && typeof data.message === 'string' && data.message) ||
          `Could not save visit record (HTTP ${res.status}).`;
        setSaveErrorBanner(errMsg);
        throw new Error(errMsg);
      }

      setSaveErrorBanner(null);
      if (data?.sheetsSyncHealth && typeof data.sheetsSyncHealth === 'object') {
        setSheetsSyncHealth(data.sheetsSyncHealth as SheetsSyncHealth);
      }
      if (data?.db) {
        if (typeof data.updatedAt === 'string') {
          lastServerUpdatedAtRef.current = data.updatedAt;
        }
        setDb(normalizeDatabaseSections(data.db as NurseDatabase));
      }
      const savedRecord = (data?.visit as VisitRecord) || newVisit;
      const formattedStuName = formatStudentName(stuName) || stuName;
      pushToast({
        variant: 'success',
        title: 'Visit recorded',
        description: formattedStuName
          ? `${formattedStuName} · ${savedRecord.reason}`
          : savedRecord.reason,
        actionLabel: student ? 'Print Slip' : undefined,
        onAction: student
          ? () =>
              setPrintReportConfig({
                type: 'single-visit',
                student,
                visit: savedRecord,
              })
          : undefined,
      });
      return savedRecord;
    } catch (err) {
      setDb((prev) => ({
        ...prev,
        visits: prev.visits.filter((v) => v.visit_id !== newVisit.visit_id),
      }));
      if (err instanceof Error && err.message) {
        setSaveErrorBanner(err.message);
        throw err;
      }
      const netMsg =
        'Network error while saving visit record. Please verify your connection before closing.';
      setSaveErrorBanner(netMsg);
      throw new Error(netMsg);
    }
  };

  const handleSaveBulkVisits = async (
    payload: BulkVisitPayload
  ): Promise<BulkVisitResult> => {
    try {
      const res = await authFetch('/api/mutate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'recordBulkVisits',
          studentIds: payload.studentIds,
          template: payload.template,
          ...(payload.doctor_visit ? { doctor_visit: payload.doctor_visit } : {}),
          deviceId,
        }),
      });
      const ct = res.headers.get('content-type') || '';
      const data = ct.includes('application/json')
        ? ((await res.json()) as Record<string, unknown>)
        : null;

      if (!res.ok) {
        const errMsg =
          (data && typeof data.message === 'string' && data.message) ||
          `Could not save bulk visits (HTTP ${res.status}).`;
        setSaveErrorBanner(errMsg);
        throw new Error(errMsg);
      }

      setSaveErrorBanner(null);
      if (data?.sheetsSyncHealth && typeof data.sheetsSyncHealth === 'object') {
        setSheetsSyncHealth(data.sheetsSyncHealth as SheetsSyncHealth);
      }
      if (data?.db) {
        if (typeof data.updatedAt === 'string') {
          lastServerUpdatedAtRef.current = data.updatedAt;
        }
        setDb(normalizeDatabaseSections(data.db as NurseDatabase));
      }
      const savedCount = Number(data?.count) || payload.studentIds.length;
      const doctorCasesRecorded = Number(data?.doctorCasesRecorded) || undefined;
      const doctorName =
        typeof data?.doctorName === 'string'
          ? data.doctorName
          : payload.doctor_visit?.doctor_name;
      pushToast({
        variant: 'success',
        title: payload.doctor_visit ? 'Doctor consultations recorded' : 'Group visits recorded',
        description: payload.doctor_visit
          ? `${doctorCasesRecorded || savedCount} ${
              (doctorCasesRecorded || savedCount) === 1 ? 'student consultation' : 'student consultations'
            } saved${doctorName ? ` under ${doctorName}` : ''}.`
          : `${savedCount} ${savedCount === 1 ? 'student visit' : 'student visits'} saved.`,
      });
      return {
        count: savedCount,
        totalMedDeducted: Number(data?.totalMedDeducted) || 0,
        totalItemDeducted: Number(data?.totalItemDeducted) || 0,
        doctorCasesRecorded,
        doctorName,
        openContainerSummary: data?.openContainerSummary
          ? (data.openContainerSummary as BulkVisitResult['openContainerSummary'])
          : undefined,
      };
    } catch (err) {
      if (err instanceof Error && err.message) {
        setSaveErrorBanner(err.message);
        throw err;
      }
      const netMsg =
        'Network error while saving bulk visits. Please verify your connection and try again.';
      setSaveErrorBanner(netMsg);
      throw new Error(netMsg);
    }
  };

  const handleSaveVisitPresets = async (presets: VisitPresetRecord[]): Promise<void> => {
    const res = await authFetch('/api/mutate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'saveVisitPresets',
        presets,
        deviceId,
      }),
    });
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json')
      ? ((await res.json()) as Record<string, unknown>)
      : null;

    if (!res.ok) {
      const errMsg =
        (data && typeof data.message === 'string' && data.message) ||
        `Could not save visit presets (HTTP ${res.status}).`;
      setSaveErrorBanner(errMsg);
      throw new Error(errMsg);
    }

    setSaveErrorBanner(null);
    if (data?.sheetsSyncHealth && typeof data.sheetsSyncHealth === 'object') {
      setSheetsSyncHealth(data.sheetsSyncHealth as SheetsSyncHealth);
    }
    if (data?.db) {
      if (typeof data.updatedAt === 'string') {
        lastServerUpdatedAtRef.current = data.updatedAt;
      }
      setDb(normalizeDatabaseSections(data.db as NurseDatabase));
    }
  };

  const handleSaveCustomDropdownOptions = useCallback(
    async (customDropdownOptions: Record<string, string[]>) => {
      if (!authToken) return;
      try {
        const res = await authFetch('/api/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'saveCustomDropdownOptions',
            custom_dropdown_options: customDropdownOptions,
            deviceId,
          }),
        });
        if (!res.ok) return;
        const ct = res.headers.get('content-type') || '';
        const data = ct.includes('application/json')
          ? ((await res.json()) as Record<string, unknown>)
          : null;
        if (data?.db) {
          if (typeof data.updatedAt === 'string') {
            lastServerUpdatedAtRef.current = data.updatedAt;
          }
          setDb(normalizeDatabaseSections(data.db as NurseDatabase));
        }
      } catch {
        // Non-fatal: remains cached locally and will merge on next update
      }
    },
    [authToken, authFetch, deviceId]
  );

  // Sync shared custom dropdown options between local store and server database / Google Sheets
  useEffect(() => {
    const { merged, hasLocalAdditions } = hydrateCustomDropdownStoreFromServer(
      db.settings?.custom_dropdown_options
    );
    if (
      hasLocalAdditions &&
      currentUser &&
      authToken &&
      lastServerUpdatedAtRef.current
    ) {
      void handleSaveCustomDropdownOptions(merged);
    }
  }, [db.settings?.custom_dropdown_options, currentUser, authToken, handleSaveCustomDropdownOptions]);

  useEffect(() => {
    if (!currentUser || !authToken) return;
    return registerCustomDropdownServerSync((nextMap) => {
      void handleSaveCustomDropdownOptions(nextMap);
    });
  }, [currentUser, authToken, handleSaveCustomDropdownOptions]);

  // Rescue any legacy browser-only custom presets into server database once after login
  const legacyPresetsMigratedRef = useRef(false);
  useEffect(() => {
    if (legacyPresetsMigratedRef.current) return;
    if (!currentUser || !authToken || currentUser.role === 'store') return;
    if (!lastServerUpdatedAtRef.current) return;
    legacyPresetsMigratedRef.current = true;
    try {
      const rawLegacy = window.localStorage.getItem('sva_custom_visit_presets_v1');
      if (!rawLegacy) return;
      const legacyPresets = normalizeVisitPresets(rawLegacy);
      window.localStorage.removeItem('sva_custom_visit_presets_v1');
      if (legacyPresets.length === 0) return;
      const existing = normalizeVisitPresets(db.settings?.custom_visit_presets);
      const existingIds = new Set(existing.map((p) => p.id));
      const existingLabels = new Set(existing.map((p) => p.label.toLowerCase()));
      const additions = legacyPresets.filter(
        (p) => !existingIds.has(p.id) && !existingLabels.has(p.label.toLowerCase())
      );
      if (additions.length > 0) {
        void handleSaveVisitPresets([...existing, ...additions]).catch(() => {
          // Non-fatal: user can recreate if offline
        });
      }
    } catch {
      // Ignore storage access errors
    }
  }, [currentUser, authToken, db.settings?.custom_visit_presets]);

  const handleCreateStudent = (
    fullName: string,
    section: string,
    rollNumber: string,
    activeStatus: 'Active' | 'Inactive' = 'Active',
    grNumber: string = ''
  ): StudentRecord => {
    const studentId = generatePermanentId(
      'STU',
      db.students.map((s) => s.student_id)
    );
    const nowIso = new Date().toISOString();
    const cleanSection = sanitizeClassSectionName(section) || normalizeSectionName(section);
    const rawRoll = String(rollNumber || '').trim();
    const cleanGr = String(grNumber || '').trim();
    const newStudent: StudentRecord = {
      student_id: studentId,
      ...(cleanGr ? { gr_number: cleanGr } : {}),
      full_name: formatStudentName(fullName),
      section: cleanSection,
      roll_number: /^\d+$/.test(rawRoll) ? rawRoll.padStart(2, '0') : rawRoll,
      active_status: activeStatus,
      created_at: nowIso,
      updated_at: nowIso,
    };

    setDb((prev) => ({
      ...prev,
      students: [...prev.students, newStudent],
      classes: getAllClassSections([...prev.students, newStudent], [
        ...(prev.classes || []),
        cleanSection,
      ]),
    }));

    void persistMutationToServer({ action: 'createStudent', student: newStudent }, 'student record');

    return newStudent;
  };

  const postAdminMutation = async (
    payload: Record<string, unknown>,
    successMessage: string
  ): Promise<AdminActionResult> => {
    try {
      const res = await authFetch('/api/mutate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, deviceId }),
      });
      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json')
        ? ((await res.json()) as Record<string, unknown>)
        : null;
      if (!res.ok || !data || data.status !== 'ok') {
        return {
          ok: false,
          message:
            (data && typeof data.message === 'string' && data.message) ||
            'Unable to save changes to the school server.',
        };
      }
      if (data.sheetsSyncHealth && typeof data.sheetsSyncHealth === 'object') {
        setSheetsSyncHealth(data.sheetsSyncHealth as SheetsSyncHealth);
      }
      if (data.db) {
        if (typeof data.updatedAt === 'string') {
          lastServerUpdatedAtRef.current = data.updatedAt;
        }
        setDb(normalizeDatabaseSections(data.db as NurseDatabase));
      }
      return { ok: true, message: successMessage };
    } catch {
      return { ok: false, message: 'Network error while saving changes.' };
    }
  };

  const handleAdminCreateStudent = async (
    fullName: string,
    section: string,
    rollNumber: string,
    activeStatus: 'Active' | 'Inactive' = 'Active',
    grNumber: string = ''
  ): Promise<AdminActionResult> => {
    const cleanSection = sanitizeClassSectionName(section) || normalizeSectionName(section);
    if (!cleanSection) {
      return { ok: false, message: 'Please choose a valid class section name.' };
    }
    const studentId = generatePermanentId(
      'STU',
      db.students.map((s) => s.student_id)
    );
    const nowIso = new Date().toISOString();
    const rawRoll = String(rollNumber || '').trim();
    const cleanGr = String(grNumber || '').trim();
    const newStudent: StudentRecord = {
      student_id: studentId,
      ...(cleanGr ? { gr_number: cleanGr } : {}),
      full_name: formatStudentName(fullName),
      section: cleanSection,
      roll_number: /^\d+$/.test(rawRoll) ? rawRoll.padStart(2, '0') : rawRoll,
      active_status: activeStatus,
      created_at: nowIso,
      updated_at: nowIso,
    };
    return postAdminMutation(
      { action: 'createStudent', student: newStudent },
      `Added student ${newStudent.full_name} (${newStudent.section} · Roll ${newStudent.roll_number}).`
    );
  };

  const handleUpdateStudent = async (student: StudentRecord): Promise<AdminActionResult> => {
    const cleanSection =
      sanitizeClassSectionName(student.section) || normalizeSectionName(student.section);
    const updated: StudentRecord = {
      ...student,
      full_name: formatStudentName(student.full_name),
      section: cleanSection,
      updated_at: new Date().toISOString(),
    };
    return postAdminMutation(
      { action: 'updateStudent', student: updated },
      `Updated student ${updated.full_name} (${updated.section} · Roll ${updated.roll_number}).`
    );
  };

  const handleUpdateVisit = async (
    visitId: string,
    updates: Partial<VisitRecord>
  ): Promise<void> => {
    const result = await postAdminMutation(
      { action: 'updateVisit', visit_id: visitId, updates },
      'Updated visit record.'
    );
    if (!result.ok) {
      throw new Error(result.message);
    }
  };

  const handleUpdateVisitBedStatus = async (
    visit: VisitRecord,
    targetStatus: 'bed_rest' | 'returned'
  ): Promise<void> => {
    const currentNotes = (visit.notes || '').trim();
    let nextNotes = currentNotes;
    if (targetStatus === 'bed_rest') {
      nextNotes = currentNotes
        .replace(/;?\s*returned to class/gi, '')
        .replace(/^returned to class;?\s*/gi, '')
        .trim();
      if (!/resting in infirmary bed/i.test(nextNotes)) {
        nextNotes = nextNotes
          ? `${nextNotes}; Resting in infirmary bed`
          : 'Resting in infirmary bed';
      }
    } else {
      if (/resting in infirmary bed/i.test(currentNotes)) {
        nextNotes = currentNotes.replace(
          /resting in infirmary bed/gi,
          'Rested in infirmary · Returned to class'
        );
      } else if (!/returned to class/i.test(currentNotes)) {
        nextNotes = currentNotes
          ? `${currentNotes}; Returned to class`
          : 'Returned to class';
      }
    }

    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      visits: prev.visits.map((v) =>
        v.visit_id === visit.visit_id ? { ...v, notes: nextNotes, updated_at: nowIso } : v
      ),
    }));

    const res = await postAdminMutation(
      {
        action: 'updateVisitOutcome',
        visit_id: visit.visit_id,
        updates: { notes: nextNotes },
      },
      targetStatus === 'bed_rest'
        ? 'Marked student as resting in infirmary bed.'
        : 'Marked student as returned to class.'
    );
    if (res.ok) {
      const stuName =
        formatStudentName(
          visit.student_name ||
            db.students.find((s) => s.student_id === visit.student_id)?.full_name
        ) || '';
      pushToast({
        variant: 'success',
        title:
          targetStatus === 'bed_rest'
            ? 'Resting in infirmary'
            : 'Returned to class',
        description: stuName || undefined,
      });
    }
  };

  const handleCreateClass = async (className: string): Promise<AdminActionResult> => {
    const clean = sanitizeClassSectionName(className);
    if (!clean) {
      return { ok: false, message: 'Please enter a valid section name (no grade numbers).' };
    }
    return postAdminMutation(
      { action: 'createClass', className: clean },
      `Created class section "${clean}".`
    );
  };

  const handleRenameClass = async (
    oldName: string,
    newName: string
  ): Promise<AdminActionResult> => {
    const clean = sanitizeClassSectionName(newName);
    if (!clean) {
      return { ok: false, message: 'Please enter a valid section name (no grade numbers).' };
    }
    return postAdminMutation(
      { action: 'renameClass', oldName, newName: clean },
      `Updated class "${oldName}" to "${clean}".`
    );
  };

  const handleDeleteClass = async (className: string): Promise<AdminActionResult> => {
    return postAdminMutation(
      { action: 'deleteClass', className },
      `Removed empty class "${className}".`
    );
  };

  const handleUpsertUser = async (user: AppUserRecord): Promise<AdminActionResult> => {
    return postAdminMutation(
      { action: 'upsertUser', user },
      `Saved staff account "${user.username}" (${user.role}).`
    );
  };

  const handleDeleteUser = async (username: string): Promise<AdminActionResult> => {
    return postAdminMutation(
      { action: 'deleteUser', username },
      `Deleted staff account "${username}".`
    );
  };

  const handleUpdateSchoolHours = async (
    schoolHoursStart: string,
    schoolHoursEnd: string
  ): Promise<AdminActionResult> => {
    return postAdminMutation(
      {
        action: 'updateSchoolHours',
        school_hours_start: schoolHoursStart,
        school_hours_end: schoolHoursEnd,
      },
      `Updated School Hours window to ${schoolHoursStart} – ${schoolHoursEnd}.`
    );
  };

  const handleUpsertMedicine = async (
    medicine: Partial<MedicineInventoryRecord>
  ): Promise<OperationsActionResult> => {
    return postAdminMutation(
      { action: 'upsertMedicine', medicine },
      medicine.medicine_id
        ? `Updated medicine "${medicine.name}".`
        : `Added medicine "${medicine.name}" to inventory.`
    );
  };

  const handleDeleteMedicine = async (medicineId: string): Promise<OperationsActionResult> => {
    return postAdminMutation(
      { action: 'deleteMedicine', medicine_id: medicineId },
      'Removed medicine from inventory.'
    );
  };

  const handleUpsertItem = async (
    item: Partial<ItemInventoryRecord>
  ): Promise<OperationsActionResult> => {
    return postAdminMutation(
      { action: 'upsertItem', item },
      item.item_id
        ? `Updated item "${item.name}".`
        : `Added item "${item.name}" to inventory.`
    );
  };

  const handleDeleteItem = async (itemId: string): Promise<OperationsActionResult> => {
    return postAdminMutation(
      { action: 'deleteItem', item_id: itemId },
      'Removed item from inventory.'
    );
  };

  const handleAdjustStock = async (payload: {
    target_type: 'medicine' | 'item';
    target_id: string;
    change_qty: number;
    reason?: 'adjustment' | 'bill_restock';
    notes?: string;
  }): Promise<OperationsActionResult> => {
    const res = await postAdminMutation(
      { action: 'adjustStock', ...payload },
      `Stock ${payload.change_qty > 0 ? 'increased' : 'deducted'} by ${Math.abs(payload.change_qty)}.`
    );
    if (res.ok) {
      pushToast({
        variant: 'success',
        title: 'Stock updated',
        description: res.message,
      });
    }
    return res;
  };

  const handleCreateBill = async (
    bill: Partial<BillRecord>,
    restockLines?: BillRestockLine[]
  ): Promise<OperationsActionResult> => {
    return postAdminMutation(
      { action: 'createBill', bill, restockLines: restockLines || [] },
      restockLines && restockLines.length > 0
        ? `Uploaded bill copy from ${bill.vendor_name} and restocked ${restockLines.length} supply item(s).`
        : `Uploaded bill copy from ${bill.vendor_name}.`
    );
  };

  const handleUpdateBill = async (bill: Partial<BillRecord>): Promise<OperationsActionResult> => {
    return postAdminMutation(
      { action: 'updateBill', bill },
      `Updated bill record from ${bill.vendor_name}.`
    );
  };

  const handleDeleteBill = async (billId: string): Promise<OperationsActionResult> => {
    return postAdminMutation(
      { action: 'deleteBill', bill_id: billId },
      'Deleted bill record.'
    );
  };

  // ---- PHASE 2: WEEKLY DOCTOR VISITS, EXTERNAL OPD & MEDICAL CAMPS HANDLERS ----
  const handleUpsertDoctorVisit = async (
    doctorVisit: Partial<DoctorVisitSession>
  ): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'upsertDoctorVisit', doctorVisit },
      doctorVisit.doctor_visit_id
        ? `Updated doctor visit session (${doctorVisit.doctor_name}).`
        : `Logged doctor visit session (${doctorVisit.doctor_name}).`
    );
  };

  const handleDeleteDoctorVisit = async (
    doctorVisitId: string
  ): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'deleteDoctorVisit', doctor_visit_id: doctorVisitId },
      'Deleted doctor visit session.'
    );
  };

  const handleUpsertDoctorVisitCase = async (
    doctorVisitCase: Partial<DoctorVisitCase>
  ): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'upsertDoctorVisitCase', doctorVisitCase },
      doctorVisitCase.case_id
        ? 'Updated student doctor consultation.'
        : 'Added student consultation to doctor visit.'
    );
  };

  const handleDeleteDoctorVisitCase = async (
    caseId: string
  ): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'deleteDoctorVisitCase', case_id: caseId },
      'Deleted student consultation record.'
    );
  };

  const handleCreateOpd = async (opd: Partial<OpdRecord>): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'createOpd', opd },
      `Recorded external OPD referral (${opd.hospital_or_clinic || 'Hospital'}).`
    );
  };

  const handleUpdateOpd = async (opd: Partial<OpdRecord>): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'updateOpd', opd },
      `Updated external OPD record (${opd.hospital_or_clinic || 'Hospital'}).`
    );
  };

  const handleDeleteOpd = async (opdId: string): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'deleteOpd', opd_id: opdId },
      'Deleted external OPD record.'
    );
  };

  const handleUpsertMedicalCamp = async (
    medicalCamp: Partial<MedicalCampRecord>
  ): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'upsertMedicalCamp', medicalCamp },
      medicalCamp.camp_id
        ? `Updated medical camp (${medicalCamp.camp_title}).`
        : `Created medical camp (${medicalCamp.camp_title}).`
    );
  };

  const handleDeleteMedicalCamp = async (campId: string): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'deleteMedicalCamp', camp_id: campId },
      'Deleted medical camp.'
    );
  };

  const handleUpsertCampScreening = async (
    campScreening: Partial<CampScreeningRecord>
  ): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'upsertCampScreening', campScreening },
      campScreening.screening_id
        ? 'Updated student camp screening.'
        : 'Saved student camp screening.'
    );
  };

  const handleDeleteCampScreening = async (
    screeningId: string
  ): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'deleteCampScreening', screening_id: screeningId },
      'Deleted camp screening record.'
    );
  };

  // ---- PHASE 3: ANNUAL HEALTH CHECKUPS & PRIVATE MENSTRUAL LOG HANDLERS ----
  const handleUpsertAnnualCheckup = async (
    annualCheckup: Partial<AnnualCheckupRecord>
  ): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'upsertAnnualCheckup', annualCheckup },
      annualCheckup.checkup_id
        ? 'Updated annual health checkup record.'
        : 'Saved annual health checkup record.'
    );
  };

  const handleDeleteAnnualCheckup = async (
    checkupId: string
  ): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'deleteAnnualCheckup', checkup_id: checkupId },
      'Deleted annual health checkup record.'
    );
  };

  const handleUpsertMenstrualLog = async (
    menstrualLog: Partial<MenstrualLogRecord>
  ): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'upsertMenstrualLog', menstrualLog },
      menstrualLog.menstrual_id
        ? 'Updated menstrual care entry.'
        : 'Saved confidential menstrual care entry.'
    );
  };

  const handleDeleteMenstrualLog = async (
    menstrualId: string
  ): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'deleteMenstrualLog', menstrual_id: menstrualId },
      'Deleted menstrual care entry.'
    );
  };

  // ---- STUDENT MEDICAL REPORTS (NURSE & ADMIN ONLY) ----
  const handleCreateMedicalReport = async (
    medicalReport: Partial<MedicalReportRecord>
  ): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'createMedicalReport', medicalReport },
      `Uploaded medical report (${medicalReport.report_title || 'Report'}).`
    );
  };

  const handleUpdateMedicalReport = async (
    medicalReport: Partial<MedicalReportRecord>
  ): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'updateMedicalReport', medicalReport },
      `Updated medical report (${medicalReport.report_title || 'Report'}).`
    );
  };

  const handleDeleteMedicalReport = async (
    reportId: string
  ): Promise<ProgramsActionResult> => {
    return postAdminMutation(
      { action: 'deleteMedicalReport', report_id: reportId },
      'Deleted medical report.'
    );
  };

  const handleAddMeasurement = (
    studentId: string,
    date: string,
    heightCm: number,
    weightKg: number,
    notes: string
  ) => {
    const measurementId = generatePermanentId('MSR', [
      ...db.measurements.map((m) => m.measurement_id),
      ...Array.from(PURGED_TEST_MEASUREMENT_IDS),
    ]);
    const nowIso = new Date().toISOString();
    const newMeas: MeasurementRecord = {
      measurement_id: measurementId,
      student_id: studentId,
      measurement_date: normalizeDateOnlyString(date),
      height_cm: heightCm,
      weight_kg: weightKg,
      notes,
      updated_at: nowIso,
    };

    setDb((prev) => ({
      ...prev,
      measurements: [newMeas, ...prev.measurements],
    }));

    void persistMutationToServer(
      { action: 'addMeasurement', measurement: newMeas },
      'height & weight measurement'
    );
  };

  const handleAddHealthProfile = (
    studentId: string,
    conditionOrNote: string,
    status: 'Active' | 'Monitoring' | 'Resolved'
  ) => {
    const recordId = generatePermanentId('HPR', [
      ...db.healthProfiles.map((h) => h.health_record_id),
      ...Array.from(PURGED_TEST_HEALTH_PROFILE_IDS),
    ]);
    const today = getTodayLocalDateString();
    const newProfile: HealthProfileRecord = {
      health_record_id: recordId,
      student_id: studentId,
      condition_or_note: conditionOrNote,
      status,
      date_recorded: today,
      last_reviewed: today,
    };

    setDb((prev) => ({
      ...prev,
      healthProfiles: [newProfile, ...prev.healthProfiles],
    }));

    void persistMutationToServer(
      { action: 'addHealthProfile', healthProfile: newProfile },
      'health note'
    );
  };

  const handleBulkUpdateStudentSheet = async (
    rows: BulkStudentSheetRowPayload[],
    measurementDate: string
  ): Promise<BulkStudentSheetResult> => {
    try {
      const res = await authFetch('/api/mutate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulkUpdateStudentSheet',
          measurementDate,
          rows,
          deviceId,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json')
        ? ((await res.json()) as Record<string, unknown>)
        : null;
      if (!res.ok || !data || data.status !== 'ok') {
        return {
          ok: false,
          message:
            (data && typeof data.message === 'string' && data.message) ||
            'Unable to save sheet updates to the school server.',
        };
      }
      if (data.sheetsSyncHealth && typeof data.sheetsSyncHealth === 'object') {
        setSheetsSyncHealth(data.sheetsSyncHealth as SheetsSyncHealth);
      }
      if (data.db) {
        if (typeof data.updatedAt === 'string') {
          lastServerUpdatedAtRef.current = data.updatedAt;
        }
        setDb(normalizeDatabaseSections(data.db as NurseDatabase));
      }
      const summary =
        data.summary && typeof data.summary === 'object'
          ? (data.summary as BulkStudentSheetResult['summary'])
          : undefined;
      return {
        ok: true,
        message: 'Student records sheet saved successfully.',
        summary,
      };
    } catch {
      return { ok: false, message: 'Network error while saving sheet changes.' };
    }
  };

  const openStudentSheet = (section?: string) => {
    setSheetInitialSection(section && section !== 'ALL' ? section : undefined);
    setActiveScreen('student-sheet');
  };

  const startNewVisitForStudent = (
    studentId: string = '',
    initialReason: string = '',
    initialNotes: string = ''
  ) => {
    if (studentId) {
      recordRecentStudent(studentId);
    }
    setPreselectedStudentIdForVisit(studentId);
    setPreselectedReasonForVisit(initialReason);
    setPreselectedNotesForVisit(initialNotes);
    setActiveScreen('new-visit');
  };

  const handleDispatchStudent = async (
    student: StudentRecord,
    reason: string,
    notes: string
  ): Promise<void> => {
    const dispatchId = generatePermanentId(
      'DSP',
      (db.dispatches || []).map((d) => d.dispatch_id)
    );
    const newDispatch: WardenDispatchRecord = {
      dispatch_id: dispatchId,
      student_id: student.student_id,
      student_name: student.full_name,
      section: student.section,
      roll_number: student.roll_number,
      reason,
      notes: notes || undefined,
      dispatched_by: currentUser?.displayName || 'Infirmary Staff',
      dispatched_at: new Date().toISOString(),
      status: 'in_transit',
    };

    setDb((prev) => ({
      ...prev,
      dispatches: [newDispatch, ...(prev.dispatches || [])],
    }));

    await persistMutationToServer(
      { action: 'dispatchStudent', dispatch: newDispatch },
      'infirmary pass'
    );
  };

  const handleCancelDispatch = async (dispatchId: string): Promise<void> => {
    setDb((prev) => ({
      ...prev,
      dispatches: (prev.dispatches || []).map((d) =>
        d.dispatch_id === dispatchId ? { ...d, status: 'cancelled' as const } : d
      ),
    }));

    await persistMutationToServer(
      {
        action: 'updateDispatchStatus',
        dispatch_id: dispatchId,
        status: 'cancelled',
      },
      'pass cancellation'
    );
  };

  const handleAdmitDispatchedStudent = async (dispatch: WardenDispatchRecord): Promise<void> => {
    // Mark dispatch as arrived
    setDb((prev) => ({
      ...prev,
      dispatches: (prev.dispatches || []).map((d) =>
        d.dispatch_id === dispatch.dispatch_id
          ? {
              ...d,
              status: 'arrived' as const,
              acknowledged_at: new Date().toISOString(),
            }
          : d
      ),
    }));

    void persistMutationToServer(
      {
        action: 'updateDispatchStatus',
        dispatch_id: dispatch.dispatch_id,
        status: 'arrived',
        acknowledged_at: new Date().toISOString(),
      },
      'pass arrival update'
    );

    // Open visit entry form pre-filled with student and pass reason/notes
    setShowIncomingDispatches(false);
    startNewVisitForStudent(
      dispatch.student_id,
      dispatch.reason,
      dispatch.notes ? `Pass Note: ${dispatch.notes}` : ''
    );
  };

  const openStudentProfile = (studentId: string) => {
    recordRecentStudent(studentId);
    setSelectedProfileStudentId(studentId);
    setActiveScreen('students');
  };

  const todayDate = getTodayLocalDateString();
  const todayEntries = useMemo(
    () => getDailyVisitLog(db.visits, db.students, todayDate),
    [db.visits, db.students, todayDate]
  );

  const isVisitCurrentlyResting = useCallback((visit: VisitRecord): boolean => {
    const combined = `${stripRichFormatting(visit.notes || '')} ${stripRichFormatting(visit.action_taken || '')}`.toLowerCase();
    const hasBedRest =
      combined.includes('resting in infirmary') ||
      combined.includes('infirmary bed');
    const hasReturned = combined.includes('returned to class');
    return hasBedRest && !hasReturned;
  }, []);

  const restingTodayEntries = useMemo(
    () => todayEntries.filter((entry) => isVisitCurrentlyResting(entry.visit)),
    [todayEntries, isVisitCurrentlyResting]
  );

  const visitedTodayStudentIds = useMemo(() => {
    const set = new Set<string>();
    todayEntries.forEach((e) => set.add(e.student.student_id));
    return set;
  }, [todayEntries]);

  const healthNoteByStudentId = useMemo(() => {
    const map = new Map<string, HealthProfileRecord>();
    db.healthProfiles.forEach((h) => {
      if (h.status === 'Resolved') return;
      const existing = map.get(h.student_id);
      if (!existing || (existing.status !== 'Active' && h.status === 'Active')) {
        map.set(h.student_id, h);
      }
    });
    return map;
  }, [db.healthProfiles]);

  const activeDispatches = useMemo(() => {
    return (db.dispatches || []).filter((d) => d.status === 'in_transit');
  }, [db.dispatches]);

  // Daily-local acknowledgment state for Alerts & Reminders bell
  const [acknowledgedAlertIds, setAcknowledgedAlertIds] = useState<Set<string>>(() =>
    loadAcknowledgedAlertIds(todayDate)
  );
  useEffect(() => {
    setAcknowledgedAlertIds(loadAcknowledgedAlertIds(todayDate));
  }, [todayDate]);

  const handleToggleAcknowledgeAlert = useCallback(
    (alertId: string) => {
      setAcknowledgedAlertIds((prev) => {
        const next = new Set(prev);
        if (next.has(alertId)) next.delete(alertId);
        else next.add(alertId);
        saveAcknowledgedAlertIds(todayDate, next);
        return next;
      });
    },
    [todayDate]
  );

  const handleClearAcknowledgedAlerts = useCallback(() => {
    const empty = new Set<string>();
    setAcknowledgedAlertIds(empty);
    saveAcknowledgedAlertIds(todayDate, empty);
  }, [todayDate]);

  const alertsSummary = useMemo(
    () =>
      buildInfirmaryAlerts({
        students: db.students,
        visits: db.visits,
        healthProfiles: db.healthProfiles,
        dispatches: db.dispatches,
        opdRecords: db.opdRecords,
        doctorVisitCases: db.doctorVisitCases,
        // Confidential menstrual cycle alerts are computed strictly for Nurse & Admin
        menstrualLogs:
          currentUser?.role === 'nurse' || currentUser?.role === 'admin'
            ? db.menstrualLogs
            : [],
        todayDate,
        isVisitCurrentlyResting,
      }),
    [
      db.students,
      db.visits,
      db.healthProfiles,
      db.dispatches,
      db.opdRecords,
      db.doctorVisitCases,
      db.menstrualLogs,
      currentUser?.role,
      todayDate,
      isVisitCurrentlyResting,
    ]
  );

  const activeAlerts = useMemo(
    () => alertsSummary.items.filter((a) => !a.canAcknowledge || !acknowledgedAlertIds.has(a.id)),
    [alertsSummary.items, acknowledgedAlertIds]
  );
  const activeAlertCount = activeAlerts.length;
  const activeOngoingAlertCount = useMemo(
    () => activeAlerts.filter((a) => a.category === 'ongoing').length,
    [activeAlerts]
  );
  const activeMenstrualAlertCount = useMemo(
    () => activeAlerts.filter((a) => a.category === 'menstrual').length,
    [activeAlerts]
  );
  const bellTooltipText = useMemo(() => {
    if (activeAlertCount === 0) return 'Alerts & reminders (all clear)';
    const parts: string[] = [];
    if (activeOngoingAlertCount > 0) parts.push(`${activeOngoingAlertCount} ongoing`);
    if (activeMenstrualAlertCount > 0) parts.push(`${activeMenstrualAlertCount} menstrual`);
    return `Alerts: ${parts.join(' · ')}`;
  }, [activeAlertCount, activeOngoingAlertCount, activeMenstrualAlertCount]);

  const homeQuickSummary = useMemo(() => {
    let schoolToday = 0;
    let nightToday = 0;
    for (const entry of todayEntries) {
      const p = resolveVisitShiftPeriod(entry.visit, db.settings);
      if (p === 'night') nightToday++;
      else schoolToday++;
    }

    let lowStockCount = 0;
    let expiringMedCount = 0;
    for (const m of db.medicines || []) {
      if (getStockStatus(m.current_stock, m.min_stock_alert) !== 'ok') lowStockCount++;
      const exp = getExpiryStatus(m.expiry_date);
      if (exp === 'expired' || exp === 'expiring_soon') expiringMedCount++;
    }
    for (const it of db.items || []) {
      if (getStockStatus(it.current_stock, it.min_stock_alert) !== 'ok') lowStockCount++;
    }

    const common30d = computeCommonIssues({
      students: db.students,
      visits: db.visits,
      doctorVisits: db.doctorVisits,
      doctorVisitCases: db.doctorVisitCases,
      opdRecords: db.opdRecords,
      timeframe: '30d',
      includePrograms: true,
      referenceDate: todayDate,
    });
    const topIssue = common30d[0] || null;

    return {
      schoolToday,
      nightToday,
      lowStockCount,
      expiringMedCount,
      totalStockAlerts: lowStockCount + expiringMedCount,
      topIssueLabel: topIssue ? topIssue.label.split(' / ')[0] : null,
      topIssueCases: topIssue ? topIssue.totalCases : 0,
    };
  }, [
    todayEntries,
    db.settings,
    db.medicines,
    db.items,
    db.students,
    db.visits,
    db.doctorVisits,
    db.doctorVisitCases,
    db.opdRecords,
    todayDate,
  ]);

  const latestMeasByStudentId = useMemo(() => {
    const map = new Map<string, MeasurementRecord>();
    const sorted = [...db.measurements].sort((a, b) => {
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
  }, [db.measurements]);

  const homeAvailableSections = useMemo(
    () => getAllClassSections(db.students, db.classes),
    [db.students, db.classes]
  );

  const homeFilteredStudents = useMemo(() => {
    const matches = searchStudents(db.students, deferredHomeSearchQuery, homeSectionFilter);
    if (rosterFilter === 'visited-today') {
      return matches.filter((s) => visitedTodayStudentIds.has(s.student_id));
    }
    if (rosterFilter === 'health-notes') {
      return matches.filter((s) => healthNoteByStudentId.has(s.student_id));
    }
    return matches;
  }, [db.students, deferredHomeSearchQuery, homeSectionFilter, rosterFilter, visitedTodayStudentIds, healthNoteByStudentId]);

  const recentVisits = useMemo(() => {
    const studentMap = new Map<string, StudentRecord>();
    db.students.forEach((s) => studentMap.set(s.student_id, s));

    return [...db.visits]
      .sort((a, b) => {
        const dtCmp = b.visit_datetime.localeCompare(a.visit_datetime);
        if (dtCmp !== 0) return dtCmp;
        return b.created_at.localeCompare(a.created_at);
      })
      .slice(0, 15)
      .map((visit) => {
        const matched = studentMap.get(visit.student_id);
        return {
          visit,
          student: matched
            ? { ...matched, full_name: formatStudentName(matched.full_name) || matched.full_name }
            : {
                student_id: visit.student_id,
                full_name: formatStudentName(visit.student_name) || 'Unknown Student',
                section: visit.section || visit.class || '-',
                roll_number: visit.roll_number || visit.roll_no || '-',
                active_status: 'Active' as const,
                created_at: visit.created_at,
                updated_at: visit.created_at,
              },
        };
      });
  }, [db.visits, db.students]);

  const handleLoginSuccess = useCallback((payload: LoginSuccessPayload) => {
    const nextAutoLogin = Boolean(payload.autoLoginEnabled);
    authTokenRef.current = payload.token;
    autoLoginEnabledRef.current = nextAutoLogin;
    setAuthToken(payload.token);
    setCurrentUser(payload.user);
    setAutoLoginEnabled(nextAutoLogin);
    setBootResumeStatus('done');
    if (nextAutoLogin) {
      const portal = getPortalForUserRole(payload.user.role, false);
      setAutoLoginHintPortal(portal);
      setBootHintPortal(portal);
    } else {
      clearAutoLoginHint();
      setBootHintPortal(null);
    }
    if (payload.updatedAt) {
      lastServerUpdatedAtRef.current = payload.updatedAt;
    }
    if (payload.db) {
      setDb(normalizeDatabaseSections(payload.db as NurseDatabase));
    }
    setAppsScriptUrl(payload.appsScriptUrl || '');
    setIsCustomAppsScriptUrl(Boolean(payload.isCustomAppsScriptUrl));
    if (typeof payload.autoSyncEnabled === 'boolean') {
      setAutoSyncEnabled(payload.autoSyncEnabled);
    }
    if (payload.lastSheetsSyncAt && payload.lastSheetsSyncMessage) {
      const syncedDate = new Date(payload.lastSheetsSyncAt);
      const timeStr = Number.isNaN(syncedDate.getTime())
        ? ''
        : syncedDate.toLocaleTimeString([], {
            hour: 'numeric',
            minute: '2-digit',
            second: '2-digit',
          });
      const formatted = timeStr
        ? `${payload.lastSheetsSyncMessage} (${timeStr})`
        : payload.lastSheetsSyncMessage;
      lastSheetsSyncRef.current = { at: payload.lastSheetsSyncAt, formatted };
      setSyncStatusMessage(formatted);
    }
    if (payload.sheetsSyncHealth) {
      setSheetsSyncHealth(payload.sheetsSyncHealth);
    } else {
      setSheetsSyncHealth(null);
    }
    setSelectedProfileStudentId(null);
    setShowStorePortal(false);
    setActiveScreen('home');
    if (typeof window !== 'undefined' && window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  // Parallel boot resume: consume early pre-fetch from module load when Auto Login hint exists
  useEffect(() => {
    if (bootResumeStatus !== 'resuming') return;
    let cancelled = false;
    void (async () => {
      const result = await consumeBootAutoLoginResume();
      if (cancelled) return;
      if (result.ok) {
        handleLoginSuccess(result.payload);
      } else {
        clearAutoLoginHint();
        autoLoginEnabledRef.current = false;
        setAutoLoginEnabled(false);
        setBootHintPortal(null);
        setBootResumeStatus('done');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bootResumeStatus, handleLoginSuccess]);

  // Keep UI startup skeleton hint aligned with whichever portal (Infirmary vs Store) is open
  useEffect(() => {
    if (!currentUser || !autoLoginEnabled) return;
    const portal = getPortalForUserRole(currentUser.role, showStorePortal);
    setAutoLoginHintPortal(portal);
    setBootHintPortal(portal);
  }, [currentUser, autoLoginEnabled, showStorePortal]);

  // Desktop keyboard shortcuts: 'Ctrl+K'/'Ctrl+/'/'Ctrl+Shift+S' opens Command Palette, '?' toggles Shortcuts, '/' focuses student search, 'n' opens Record Visit, 'b' opens Group/Bulk Visit
  useEffect(() => {
    if (!currentUser || !authToken || currentUser.role === 'store' || showStorePortal) return;
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        (e.key.toLowerCase() === 'k' ||
          e.key === '/' ||
          (e.shiftKey && e.key.toLowerCase() === 's'))
      ) {
        e.preventDefault();
        setShowShortcutsModal(false);
        setShowQuickJumpModal((prev) => !prev);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const inEditable =
        tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable;
      if (inEditable) return;

      if (e.key === '?' && !showQuickJumpModal && !showIncomingDispatches && !printReportConfig) {
        e.preventDefault();
        setShowShortcutsModal((prev) => !prev);
        return;
      }

      if (
        showQuickJumpModal ||
        showShortcutsModal ||
        showIncomingDispatches ||
        printReportConfig ||
        document.querySelector('[role="dialog"]')
      ) {
        return;
      }

      if (e.key === '/') {
        e.preventDefault();
        requestGuardedNavigation(() => {
          if (activeScreen !== 'home') {
            setActiveScreen('home');
          }
          requestAnimationFrame(() => {
            const el = document.getElementById('home-student-search') as HTMLInputElement | null;
            el?.focus();
            el?.select();
          });
        });
      } else if (e.key === 'n' || e.key === 'N') {
        if (activeScreen !== 'new-visit') {
          e.preventDefault();
          requestGuardedNavigation(() => {
            startNewVisitForStudent(
              activeScreen === 'students' && selectedProfileStudentId ? selectedProfileStudentId : ''
            );
          });
        }
      } else if (e.key === 'b' || e.key === 'B') {
        if (!(activeScreen === 'home' && mobileHomeTab === 'bulk')) {
          e.preventDefault();
          requestGuardedNavigation(() => {
            setSelectedProfileStudentId(null);
            setActiveScreen('home');
            setMobileHomeTab('bulk');
          });
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [
    currentUser,
    authToken,
    activeScreen,
    mobileHomeTab,
    selectedProfileStudentId,
    showQuickJumpModal,
    showShortcutsModal,
    showIncomingDispatches,
    showStorePortal,
    printReportConfig,
    requestGuardedNavigation,
  ]);

  const pageTransitionKey =
    activeScreen === 'students'
      ? selectedProfileStudentId
        ? `students-profile-${selectedProfileStudentId}`
        : 'students-directory'
      : activeScreen;

  const prevPageKeyRef = useRef(pageTransitionKey);
  useEffect(() => {
    if (!currentUser || !authToken) return;
    if (prevPageKeyRef.current !== pageTransitionKey) {
      prevPageKeyRef.current = pageTransitionKey;
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [currentUser, authToken, pageTransitionKey]);

  // Authentication gate: render portal-matched skeleton immediately while Auto Login resumes in parallel,
  // or present clean Sign In screen if no trusted session is active.
  if (!currentUser || !authToken) {
    if (bootResumeStatus === 'resuming') {
      return <PortalBootSkeleton portal={bootHintPortal || 'infirmary'} />;
    }
    return <AuthScreen onLoginSuccess={handleLoginSuccess} />;
  }

  const isAdmin = currentUser.role === 'admin';
  const effectiveScreen: ActiveScreen =
    activeScreen === 'admin-panel' && !isAdmin ? 'home' : activeScreen;
  const effectivePageKey =
    effectiveScreen === 'students'
      ? selectedProfileStudentId
        ? `students-profile-${selectedProfileStudentId}`
        : 'students-directory'
      : effectiveScreen;

  // School Store portal view (strictly isolated UI & DB for storekeeper, plus quick switcher for Admin)
  if (currentUser.role === 'store' || (currentUser.role === 'admin' && showStorePortal)) {
    return (
      <StorePortalView
        currentUser={currentUser}
        authToken={authToken || ''}
        autoLoginEnabled={autoLoginEnabled}
        autoLoginBusy={autoLoginBusy}
        onToggleAutoLogin={handleToggleAutoLogin}
        onRefreshSession={handleRefreshTrustedSession}
        onLogout={handleLogout}
        onBackToInfirmary={
          currentUser.role === 'admin' ? () => setShowStorePortal(false) : undefined
        }
      />
    );
  }

  if (printReportConfig) {
    return (
      <PrintableReport
        config={printReportConfig}
        onClose={() => setPrintReportConfig(null)}
      />
    );
  }

  const handleExecuteCommandItem = (item: CommandPaletteItem) => {
    setShowQuickJumpModal(false);
    const act = item.action;
    switch (act.kind) {
      case 'shortcuts':
        setShowShortcutsModal(true);
        return;
      case 'print-today':
        setPrintReportConfig({
          type: 'daily-log',
          date: todayDate,
          entries: todayEntries,
        });
        return;
      case 'lock':
        requestGuardedNavigation(handleLogout);
        return;
      case 'new-visit':
        requestGuardedNavigation(() => startNewVisitForStudent(act.studentId || ''));
        return;
      case 'student-profile':
        requestGuardedNavigation(() => openStudentProfile(act.studentId));
        return;
      case 'group-visit':
        requestGuardedNavigation(() => {
          setSelectedProfileStudentId(null);
          setMobileHomeTab('bulk');
          setActiveScreen('home');
        });
        return;
      case 'hostel-passes':
        setShowIncomingDispatches(true);
        return;
      case 'medicine':
      case 'item':
        requestGuardedNavigation(() => setActiveScreen('operations'));
        return;
      case 'screen':
        requestGuardedNavigation(() => {
          if (act.screen === 'home') {
            setSelectedProfileStudentId(null);
            setMobileHomeTab('roster');
            setActiveScreen('home');
          } else if (act.screen === 'student-sheet') {
            openStudentSheet(homeSectionFilter);
          } else if (act.screen === 'programs') {
            openProgramsTab(act.programsTab || 'hub');
          } else if (act.screen === 'admin-panel') {
            if (isAdmin) openAdminTab('users');
          } else {
            setActiveScreen(act.screen);
          }
        });
        return;
    }
  };

  return (
    <SmartAutocompleteProvider db={db}>
    <div className="min-h-screen flex flex-col bg-[#F4F6F7] text-slate-900 selection:bg-[#D4F0E1] selection:text-[#14593C]">
      {/* DESKTOP HEADER */}
      <header className="no-print hidden sm:flex sticky top-0 z-40 chrome-sticky bg-white/90 backdrop-blur-md border-b border-slate-200/70 px-4 lg:px-8 h-16 items-center justify-between gap-2.5 lg:gap-6">
        {/* Zone 1: Official Crest + School Name */}
        <a
          href="#home"
          onClick={(e) => {
            e.preventDefault();
            requestGuardedNavigation(() => {
              setSelectedProfileStudentId(null);
              setMobileHomeTab('roster');
              setActiveScreen('home');
            });
          }}
          className="flex items-center gap-2 lg:gap-2.5 text-[15px] font-semibold tracking-tight text-zinc-950 whitespace-nowrap shrink-0 font-display min-w-0 hover:opacity-85 transition-opacity"
        >
          <img
            src={SCHOOL_LOGO_URL}
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = SCHOOL_LOGO_FALLBACK_URL;
            }}
            alt={`${SCHOOL_NAME} logo`}
            className="h-9 w-auto object-contain shrink-0 sva-logo-crisp"
          />
          <span className="hidden lg:inline truncate">{SCHOOL_NAME}</span>
          <span className="lg:hidden truncate text-sm">Infirmary</span>
        </a>

        {/* Zone 2: Calm 5-Link Clinical Navigation Bar */}
        <nav
          aria-label="Primary navigation"
          className="flex items-center justify-center gap-0.5 lg:gap-1.5 text-xs lg:text-sm font-medium text-zinc-500 h-16 min-w-0"
        >
          <a
            href="#home"
            onClick={(e) => {
              e.preventDefault();
              requestGuardedNavigation(() => {
                setSelectedProfileStudentId(null);
                setMobileHomeTab('roster');
                setActiveScreen('home');
              });
            }}
            className={`relative py-1.5 px-2 lg:px-3 flex items-center transition-colors duration-150 whitespace-nowrap shrink-0 ${
              effectiveScreen === 'home' || effectiveScreen === 'students'
                ? 'text-slate-900 font-semibold after:content-[""] after:absolute after:bottom-0 after:left-2 lg:after:left-2.5 after:right-2 lg:after:right-2.5 after:h-[2px] after:rounded-full after:bg-[#2E8B63]'
                : 'hover:text-slate-900'
            }`}
          >
            Infirmary
          </a>
          <a
            href="#sheet"
            onClick={(e) => {
              e.preventDefault();
              requestGuardedNavigation(() => openStudentSheet(homeSectionFilter));
            }}
            className={`relative py-1.5 px-2 lg:px-3 flex items-center transition-colors duration-150 whitespace-nowrap shrink-0 ${
              effectiveScreen === 'student-sheet'
                ? 'text-slate-900 font-semibold after:content-[""] after:absolute after:bottom-0 after:left-2 lg:after:left-2.5 after:right-2 lg:after:right-2.5 after:h-[2px] after:rounded-full after:bg-[#2E8B63]'
                : 'hover:text-slate-900'
            }`}
          >
            Vitals
          </a>
          <a
            href="#daily-log"
            onClick={(e) => {
              e.preventDefault();
              requestGuardedNavigation(() => setActiveScreen('daily-log'));
            }}
            className={`relative py-1.5 px-2 lg:px-3 flex items-center transition-colors duration-150 whitespace-nowrap shrink-0 ${
              effectiveScreen === 'daily-log'
                ? 'text-slate-900 font-semibold after:content-[""] after:absolute after:bottom-0 after:left-2 lg:after:left-2.5 after:right-2 lg:after:right-2.5 after:h-[2px] after:rounded-full after:bg-[#2E8B63]'
                : 'hover:text-slate-900'
            }`}
          >
            Daily Log
          </a>
          <a
            href="#operations"
            onClick={(e) => {
              e.preventDefault();
              requestGuardedNavigation(() => setActiveScreen('operations'));
            }}
            className={`relative py-1.5 px-2 lg:px-3 flex items-center transition-colors duration-150 whitespace-nowrap shrink-0 ${
              effectiveScreen === 'operations'
                ? 'text-slate-900 font-semibold after:content-[""] after:absolute after:bottom-0 after:left-2 lg:after:left-2.5 after:right-2 lg:after:right-2.5 after:h-[2px] after:rounded-full after:bg-[#2E8B63]'
                : 'hover:text-slate-900'
            }`}
          >
            <span className="lg:hidden">Stock</span>
            <span className="hidden lg:inline">Stock &amp; Bills</span>
          </a>
          <a
            href="#programs"
            onClick={(e) => {
              e.preventDefault();
              requestGuardedNavigation(() => openProgramsTab('hub'));
            }}
            className={`relative py-1.5 px-2 lg:px-3 flex items-center transition-colors duration-150 whitespace-nowrap shrink-0 ${
              effectiveScreen === 'programs'
                ? 'text-slate-900 font-semibold after:content-[""] after:absolute after:bottom-0 after:left-2 lg:after:left-2.5 after:right-2 lg:after:right-2.5 after:h-[2px] after:rounded-full after:bg-[#2E8B63]'
                : 'hover:text-slate-900'
            }`}
          >
            Programs
          </a>
        </nav>

        {/* Zone 3: Quick Search + Alerts + Primary Action + Staff Menu */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowQuickJumpModal(true)}
            aria-label="Quick search students, medicines, and pages"
            title="Quick Search"
            className="h-9 w-9 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 border border-slate-200/70 bg-white transition-colors flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Search className="w-4 h-4 shrink-0" />
          </button>

          <button
            type="button"
            data-testid="desktop-alerts-bell-btn"
            onClick={() => setShowIncomingDispatches(true)}
            aria-label={bellTooltipText}
            title={bellTooltipText}
            className={`h-9 ${
              activeAlertCount > 0 ? 'px-2.5 gap-1.5' : 'w-9 justify-center'
            } text-xs font-semibold rounded-xl transition-colors duration-150 flex items-center whitespace-nowrap shrink-0 cursor-pointer ${
              activeAlertCount > 0
                ? 'bg-white text-slate-700 border border-slate-200/80 hover:bg-slate-50'
                : 'bg-white text-slate-500 border border-slate-200/70 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Bell
              className={`w-4 h-4 ${
                activeAlertCount > 0 ? 'text-slate-700' : ''
              }`}
            />
            {activeAlertCount > 0 && (
              <span className="tabular-nums text-xs font-semibold text-slate-800">
                {activeAlertCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              requestGuardedNavigation(() =>
                startNewVisitForStudent(
                  activeScreen === 'students' && selectedProfileStudentId
                    ? selectedProfileStudentId
                    : ''
                )
              )
            }
            aria-label="Record New Visit"
            title="Record New Visit (Shortcut: N)"
            className="h-9 w-9 rounded-xl transition-colors flex items-center justify-center shrink-0 bg-[#E4F5EC] text-[#14593C] border border-[#B0DEC5] hover:bg-[#D2EEDF] hover:text-[#0F462F] shadow-[0_1px_2px_rgba(46,139,99,0.08)] cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.25]" />
          </button>

          <StaffAccountMenu
            currentUser={currentUser}
            onOpenQuickSearch={() => setShowQuickJumpModal(true)}
            onOpenExports={() => requestGuardedNavigation(() => setActiveScreen('sheets-setup'))}
            onOpenAdmin={
              isAdmin ? () => requestGuardedNavigation(() => openAdminTab('users')) : undefined
            }
            onOpenShortcuts={() => setShowShortcutsModal(true)}
            onOpenAdminAudit={
              isAdmin ? () => requestGuardedNavigation(() => openAdminTab('audit')) : undefined
            }
            autoLoginEnabled={autoLoginEnabled}
            autoLoginBusy={autoLoginBusy}
            onToggleAutoLogin={handleToggleAutoLogin}
            onLogout={() => requestGuardedNavigation(handleLogout)}
          />
        </div>
      </header>

      {/* MOBILE HEADER */}
      <header className="no-print sm:hidden sticky top-0 z-40 chrome-sticky bg-white/90 backdrop-blur-md border-b border-zinc-200/80 px-3.5 h-15 flex items-center justify-between gap-2">
        {activeScreen === 'new-visit' ? (
          <div className="flex items-center justify-between w-full gap-2">
            <button
              type="button"
              onClick={() => requestGuardedNavigation(() => setActiveScreen('home'))}
              className="h-10 px-3 text-xs font-medium text-zinc-700 bg-zinc-100/80 rounded-xl flex items-center gap-1.5 active:bg-zinc-200 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
            <span className="text-xs font-semibold text-zinc-950 font-display truncate">
              Record Infirmary Visit
            </span>
            <span className="w-10 shrink-0" />
          </div>
        ) : effectiveScreen === 'student-sheet' ? (
          <div className="flex items-center justify-between w-full gap-2">
            <button
              type="button"
              onClick={() => requestGuardedNavigation(() => setActiveScreen('home'))}
              className="h-10 px-3 text-xs font-medium text-zinc-700 bg-zinc-100/80 rounded-xl flex items-center gap-1.5 active:bg-zinc-200 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Infirmary</span>
            </button>
            <span className="text-xs font-semibold text-zinc-950 font-display truncate">
              Vitals
            </span>
            <span className="w-10 shrink-0" />
          </div>
        ) : effectiveScreen === 'sheets-setup' ? (
          <div className="flex items-center justify-between w-full gap-2">
            <button
              type="button"
              onClick={() => requestGuardedNavigation(() => setActiveScreen('home'))}
              className="h-10 px-3 text-xs font-medium text-zinc-700 bg-zinc-100/80 rounded-xl flex items-center gap-1.5 active:bg-zinc-200 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Infirmary</span>
            </button>
            <span className="text-xs font-semibold text-zinc-950 font-display truncate">
              {isAdmin ? 'Sheets, PDF & Excel' : 'PDF & Excel Sheets'}
            </span>
            <span className="w-10 shrink-0" />
          </div>
        ) : effectiveScreen === 'admin-panel' ? (
          <div className="flex items-center justify-between w-full gap-2">
            <button
              type="button"
              onClick={() => requestGuardedNavigation(() => setActiveScreen('home'))}
              className="h-10 px-3 text-xs font-medium text-zinc-700 bg-zinc-100/80 rounded-xl flex items-center gap-1.5 active:bg-zinc-200 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Infirmary</span>
            </button>
            <span className="text-xs font-semibold text-zinc-950 font-display truncate">
              Admin Console
            </span>
            <button
              type="button"
              onClick={() => requestGuardedNavigation(() => setActiveScreen('sheets-setup'))}
              aria-label="Open Google Sheets"
              title="Google Sheets"
              className="h-10 w-10 text-xs font-medium text-zinc-700 bg-zinc-100/80 rounded-xl flex items-center justify-center shrink-0"
            >
              <FileSpreadsheet className="w-4 h-4" />
            </button>
          </div>
        ) : activeScreen === 'students' && selectedProfileStudentId ? (
          <div className="flex items-center justify-between w-full gap-2">
            <button
              type="button"
              onClick={() => requestGuardedNavigation(() => setSelectedProfileStudentId(null))}
              className="h-10 px-3 text-xs font-medium text-zinc-700 bg-zinc-100/80 rounded-xl flex items-center gap-1.5 active:bg-zinc-200 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Roster</span>
            </button>
            <span className="text-xs font-semibold text-zinc-950 font-display truncate max-w-[160px]">
              {formatStudentName(db.students.find((s) => s.student_id === selectedProfileStudentId)?.full_name) || 'Profile'}
            </span>
            <button
              type="button"
              onClick={() =>
                requestGuardedNavigation(() => startNewVisitForStudent(selectedProfileStudentId))
              }
              className="h-10 px-3 text-xs font-semibold text-white bg-zinc-900 rounded-xl active:bg-zinc-800 flex items-center gap-1 shrink-0"
            >
              <Plus className="w-4 h-4 stroke-[2.25]" />
              <span>Visit</span>
            </button>
          </div>
        ) : (
          <>
            <a
              href="#home"
              onClick={(e) => {
                e.preventDefault();
                requestGuardedNavigation(() => {
                  setSelectedProfileStudentId(null);
                  setMobileHomeTab('roster');
                  setActiveScreen('home');
                });
              }}
              className="flex items-center gap-2.5 flex-1 min-w-0 pr-1"
            >
              <img
                src={SCHOOL_LOGO_URL}
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = SCHOOL_LOGO_FALLBACK_URL;
                }}
                alt={`${SCHOOL_NAME} crest`}
                className="h-8 w-auto object-contain shrink-0 sva-logo-crisp"
              />
              <span className="text-sm font-semibold text-zinc-950 font-display tracking-tight truncate">
                {SCHOOL_NAME}
              </span>
            </a>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowQuickJumpModal(true)}
                aria-label="Quick search"
                title="Quick search"
                className="h-10 w-10 rounded-xl bg-white border border-zinc-200/80 flex items-center justify-center text-zinc-600 active:bg-zinc-100 transition-colors"
              >
                <Search className="w-4 h-4" />
              </button>
              <button
                type="button"
                data-testid="mobile-alerts-bell-btn"
                onClick={() => setShowIncomingDispatches(true)}
                aria-label={bellTooltipText}
                title={bellTooltipText}
                className={`relative h-10 min-w-[40px] px-2.5 rounded-xl border flex items-center justify-center gap-1 text-xs font-medium transition-colors ${
                  activeAlertCount > 0
                    ? 'bg-zinc-100 text-zinc-950 border-zinc-200'
                    : 'bg-white text-zinc-500 border-zinc-200/80'
                }`}
              >
                <Bell
                  className={`w-4 h-4 ${
                    activeAlertCount > 0 ? 'text-zinc-900' : 'text-zinc-500'
                  }`}
                />
                {activeAlertCount > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#E4F5EC] text-[#14593C] border border-[#B0DEC5] text-[11px] font-bold flex items-center justify-center tabular-nums">
                    {activeAlertCount}
                  </span>
                )}
              </button>
              <StaffAccountMenu
                currentUser={currentUser}
                triggerSize="mobile"
                onOpenQuickSearch={() => setShowQuickJumpModal(true)}
                onOpenExports={() =>
                  requestGuardedNavigation(() => setActiveScreen('sheets-setup'))
                }
                onOpenAdmin={
                  isAdmin ? () => requestGuardedNavigation(() => openAdminTab('users')) : undefined
                }
                onOpenShortcuts={() => setShowShortcutsModal(true)}
                onOpenAdminAudit={
                  isAdmin ? () => requestGuardedNavigation(() => openAdminTab('audit')) : undefined
                }
                autoLoginEnabled={autoLoginEnabled}
                autoLoginBusy={autoLoginBusy}
                onToggleAutoLogin={handleToggleAutoLogin}
                onLogout={() => requestGuardedNavigation(handleLogout)}
              />
            </div>
          </>
        )}
      </header>

      {/* OFFLINE & NETWORK RESILIENCE BAR (INVISIBLE WHEN ONLINE) */}
      {isOffline && (
        <div
          role="status"
          data-testid="offline-resilience-banner"
          className="no-print banner-enter bg-zinc-100 border-b border-zinc-200/90 text-zinc-900 px-4 sm:px-8 py-2"
        >
          <div className="max-w-6xl mx-auto flex items-center justify-center gap-2 text-xs font-medium">
            <WifiOff className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
            <span>
              You appear to be offline. Background sync is paused — reconnect before saving new records.
            </span>
          </div>
        </div>
      )}

      {/* MAIN CONTENT VIEWPORT */}
      <main
        className={`flex-1 w-full mx-auto ${
          effectiveScreen === 'student-sheet'
            ? 'max-w-[1440px] px-3 sm:px-6 py-3 sm:py-4 pb-24 sm:pb-5'
            : 'max-w-6xl px-4 sm:px-8 py-4 sm:py-8 pb-28 sm:pb-10'
        }`}
      >
        {sheetsSyncHealth?.writeBlocked && effectiveScreen !== 'sheets-setup' && (
          <div
            role="alert"
            data-testid="sheets-sync-warning-banner"
            className="banner-enter mb-4 px-4 py-3 rounded-xl bg-white border border-zinc-200 text-zinc-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertCircle className="w-4 h-4 text-zinc-600 shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-0.5">
                <p className="font-semibold text-zinc-950">
                  Google Sheets backup is paused (write permission required)
                </p>
                <p className="text-zinc-600 leading-relaxed">
                  Entries are saved safely in this app
                  {sheetsSyncHealth.unsyncedVisitsCount > 0 || sheetsSyncHealth.unsyncedStockTxnsCount > 0 ? (
                    <>
                      {' '}
                      (
                      {[
                        sheetsSyncHealth.unsyncedVisitsCount > 0
                          ? `${sheetsSyncHealth.unsyncedVisitsCount} visit${sheetsSyncHealth.unsyncedVisitsCount === 1 ? '' : 's'}`
                          : '',
                        sheetsSyncHealth.unsyncedStockTxnsCount > 0
                          ? `${sheetsSyncHealth.unsyncedStockTxnsCount} stock update${sheetsSyncHealth.unsyncedStockTxnsCount === 1 ? '' : 's'}`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' and ')}{' '}
                      waiting to upload)
                    </>
                  ) : null}
                  , but Google Sheets is rejecting writes.
                  {isAdmin
                    ? ' Restore Editor access on the spreadsheet and redeploy Apps Script to upload automatically.'
                    : ' Please inform the school Admin and download an Excel/PDF backup at the end of your shift.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
              {isAdmin ? (
                <>
                  <button
                    type="button"
                    disabled={isRetryingSheetsSync}
                    onClick={() => void handleManualSheetsSync()}
                    className="h-8 px-3 rounded-lg text-xs font-medium bg-white text-zinc-900 border border-zinc-200 hover:bg-zinc-50 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-zinc-600 ${isRetryingSheetsSync ? 'animate-spin' : ''}`}
                    />
                    <span>{isRetryingSheetsSync ? 'Checking...' : 'Retry Sync'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveScreen('sheets-setup')}
                    className="h-8 px-3 rounded-lg text-xs font-semibold bg-zinc-900 text-white hover:bg-zinc-800 whitespace-nowrap transition-colors cursor-pointer"
                  >
                    Fix Sheets Setup
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveScreen('sheets-setup')}
                  className="h-8 px-3 rounded-lg text-xs font-semibold bg-zinc-900 text-white hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Backup</span>
                </button>
              )}
            </div>
          </div>
        )}
        {saveErrorBanner && (
          <div
            role="alert"
            className="banner-enter mb-4 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-medium flex items-center justify-between gap-3"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{saveErrorBanner}</span>
            </span>
            <button
              type="button"
              onClick={() => setSaveErrorBanner(null)}
              aria-label="Dismiss save warning"
              className="text-rose-700 hover:text-rose-900 p-0.5 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        <div key={effectivePageKey} className="page-enter">
        {/* SCREEN 1: INFIRMARY WORKSPACE */}
        {effectiveScreen === 'home' && (
          <div className="space-y-4">
            {/* Desktop Workspace Header */}
            <div className="hidden sm:flex items-center justify-between gap-4">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 min-w-0">
                <h1 className="text-xl sm:text-2xl font-semibold text-zinc-950 font-display tracking-tight">
                  Infirmary
                </h1>
                <div className="flex items-center gap-2 text-xs text-zinc-500 tabular-nums">
                  <span>
                    {db.students.length} students · {todayEntries.length}{' '}
                    {todayEntries.length === 1 ? 'visit' : 'visits'} today
                  </span>
                  {homeQuickSummary.totalStockAlerts > 0 && (
                    <>
                      <span aria-hidden="true" className="text-zinc-300">·</span>
                      <button
                        type="button"
                        onClick={() => setActiveScreen('operations')}
                        className="text-zinc-700 hover:text-zinc-950 font-medium hover:underline underline-offset-2 cursor-pointer"
                      >
                        {homeQuickSummary.totalStockAlerts} stock{' '}
                        {homeQuickSummary.totalStockAlerts === 1 ? 'alert' : 'alerts'}
                      </button>
                    </>
                  )}
                  {activeDispatches.length > 0 && (
                    <>
                      <span aria-hidden="true" className="text-zinc-300">·</span>
                      <button
                        type="button"
                        onClick={() => setShowIncomingDispatches(true)}
                        className="text-zinc-700 hover:text-zinc-950 font-medium hover:underline underline-offset-2 cursor-pointer"
                      >
                        {activeDispatches.length}{' '}
                        {activeDispatches.length === 1 ? 'pass' : 'passes'} waiting
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setMobileHomeTab((prev) => (prev === 'bulk' ? 'roster' : 'bulk'))
                  }
                  title={
                    mobileHomeTab === 'bulk'
                      ? 'Back to Desk'
                      : 'Start Group / Bulk Visit (Shortcut: B)'
                  }
                  className={`h-8 px-2.5 text-xs font-medium rounded-lg transition-colors duration-150 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    mobileHomeTab === 'bulk'
                      ? 'bg-zinc-900 text-white hover:bg-zinc-800 font-semibold'
                      : 'text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200/60'
                  }`}
                >
                  <ListChecks className={`w-3.5 h-3.5 ${mobileHomeTab === 'bulk' ? 'text-white' : 'text-zinc-500'}`} />
                  <span>{mobileHomeTab === 'bulk' ? 'Back to Desk' : 'Group Visit'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedProfileStudentId(null);
                    setActiveScreen('students');
                  }}
                  className="h-8 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200/60 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5 text-zinc-500" />
                  <span>Directory</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPrintReportConfig({
                      type: 'daily-log',
                      date: todayDate,
                      entries: todayEntries,
                    })
                  }
                  className="h-8 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200/60 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-zinc-500" />
                  <span>Print Today ({todayEntries.length})</span>
                </button>
              </div>
            </div>

            {/* Inline 1-Click Incoming Hostel Pass Check-In Banner (when a pass is waiting) */}
            {activeDispatches.length > 0 && (() => {
              const latestPass = activeDispatches[0];
              const passName = formatStudentName(latestPass.student_name) || latestPass.student_name;
              return (
                <div
                  data-testid="desk-incoming-pass-banner"
                  className="px-4 py-3 rounded-2xl bg-white border border-zinc-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-zinc-100 text-zinc-700 flex items-center justify-center shrink-0">
                      <Bell className="w-4 h-4 text-zinc-700" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-semibold text-zinc-950">
                          Waiting Visit Pass
                        </span>
                        <span aria-hidden="true" className="text-zinc-300">·</span>
                        <span className="font-semibold text-zinc-950">
                          {passName}
                        </span>
                        <span className="tabular-nums text-zinc-500">
                          ({latestPass.section} · #{latestPass.roll_number})
                        </span>
                        {activeDispatches.length > 1 && (
                          <span className="font-medium text-zinc-600">
                            · +{activeDispatches.length - 1} more waiting
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-600 leading-snug mt-0.5">
                        Reason: <strong className="font-medium text-zinc-900">{latestPass.reason}</strong>
                        {latestPass.notes ? ` · ${latestPass.notes}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    {activeDispatches.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setShowIncomingDispatches(true)}
                        className="h-9 sm:h-8 px-3 rounded-xl text-xs font-medium text-zinc-800 bg-white border border-zinc-200 hover:bg-zinc-50 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        View All ({activeDispatches.length})
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="desk-checkin-pass-btn"
                      onClick={() => handleAdmitDispatchedStudent(latestPass)}
                      className="h-9 sm:h-8 px-3.5 rounded-xl text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[2.25]" />
                      <span>Check In &amp; Log Visit</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Sculpted Quick-Action Tiles (calm minimal focal point) */}
            {mobileHomeTab !== 'bulk' && (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <button
                  type="button"
                  onClick={() => startNewVisitForStudent('')}
                  className="action-tile action-tile-accent group"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[15px] font-semibold font-display tracking-tight">
                      Record Visit
                    </span>
                    <Plus className="w-4 h-4 text-[#2E8B63] shrink-0" />
                  </div>
                  <div className="flex items-end justify-between gap-2 mt-4">
                    <span className="action-tile-arrow" aria-hidden="true">
                      <ArrowRight className="w-4 h-4" />
                    </span>
                    <span className="text-xs font-medium text-[#14593C]/80 hidden sm:inline">
                      New entry
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setMobileHomeTab('bulk')}
                  className="action-tile group"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[15px] font-semibold font-display tracking-tight text-slate-900">
                      Group Visit
                    </span>
                    <ListChecks className="w-4 h-4 text-slate-500 shrink-0" />
                  </div>
                  <div className="flex items-end justify-between gap-2 mt-4">
                    <span className="action-tile-arrow" aria-hidden="true">
                      <ArrowRight className="w-4 h-4" />
                    </span>
                    <span className="text-xs font-medium text-slate-500 hidden sm:inline">
                      Multiple students
                    </span>
                  </div>
                </button>

                <div className="hidden lg:flex flex-col justify-between rounded-[20px] bg-white border border-slate-200/70 px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.02)]">
                  <span className="text-xs font-medium text-slate-500">Seen today</span>
                  <div className="flex items-baseline justify-between gap-2 mt-2">
                    <span className="font-mono text-2xl font-medium text-slate-900 tabular-nums tracking-tight">
                      {todayEntries.length}
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {restingTodayEntries.length > 0
                        ? `${restingTodayEntries.length} resting`
                        : 'All clear'}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveScreen('daily-log')}
                  className="hidden lg:flex flex-col justify-between text-left rounded-[20px] bg-white border border-slate-200/70 hover:border-slate-300/80 px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.02)] hover:shadow-[0_6px_18px_-12px_rgba(15,23,42,0.14)] transition-all duration-150 cursor-pointer"
                >
                  <span className="text-xs font-medium text-slate-500">Active roster</span>
                  <div className="flex items-baseline justify-between gap-2 mt-2 w-full">
                    <span className="font-mono text-2xl font-medium text-slate-900 tabular-nums tracking-tight">
                      {db.students.length}
                    </span>
                    <span className="text-xs font-medium text-slate-500 inline-flex items-center gap-1">
                      Daily Log
                      <ArrowRight className="w-3 h-3" />
                    </span>
                  </div>
                </button>
              </div>
            )}

            {/* Live "Currently Resting in Infirmary" Bed Tracker Strip */}
            {restingTodayEntries.length > 0 && (
              <div
                data-testid="desk-resting-bed-banner"
                className="px-4 py-3.5 rounded-[20px] bg-white border border-slate-200/75 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                    <Clock className="w-3.5 h-3.5 text-[#2E8B63]" />
                    <span>
                      Resting in Infirmary ({restingTodayEntries.length}{' '}
                      {restingTodayEntries.length === 1 ? 'student' : 'students'})
                    </span>
                  </div>
                  <span className="text-xs text-slate-500 hidden sm:inline">
                    Mark &ldquo;Returned to Class&rdquo; when discharged from bed rest
                  </span>
                </div>
                <div className="divide-y divide-slate-100">
                  {restingTodayEntries.map(({ visit, student }) => {
                    const stuName = formatStudentName(student.full_name) || student.full_name;
                    return (
                      <div
                        key={visit.visit_id}
                        className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 flex items-center gap-3 text-xs">
                          <DateBadge date={visit.visit_datetime} tone="green" size="sm" />
                          <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <button
                              type="button"
                              onClick={() => openStudentProfile(student.student_id)}
                              className="font-semibold text-slate-900 hover:underline underline-offset-2 cursor-pointer"
                            >
                              {stuName}
                            </button>
                            <span className="tabular-nums text-slate-500">
                              {student.section} · #{student.roll_number}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="font-medium text-slate-800">
                              <FormattedClinicalText text={visit.reason} />
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="tabular-nums text-slate-500">
                              Since {formatTimeFromDatetime(visit.visit_datetime)}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                          <button
                            type="button"
                            data-testid="desk-return-to-class-btn"
                            onClick={() => void handleUpdateVisitBedStatus(visit, 'returned')}
                            className="h-9 sm:h-7 px-3 rounded-lg text-xs font-semibold text-[#14593C] bg-[#E4F5EC] border border-[#B0DEC5] hover:bg-[#D2EEDF] hover:text-[#0F462F] transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Returned to Class</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Mobile-only Unboxed Header + Sleek Segmented Switcher */}
            <div className="sm:hidden space-y-2.5">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-zinc-950 font-display tracking-tight truncate">
                    {todayEntries.length === 0
                      ? 'Infirmary'
                      : `${todayEntries.length} visit${todayEntries.length === 1 ? '' : 's'} today`}
                  </h2>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProfileStudentId(null);
                      setActiveScreen('students');
                    }}
                    className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/80 rounded-lg flex items-center gap-1.5 shrink-0 active:bg-zinc-100 whitespace-nowrap"
                  >
                    <Users className="w-3.5 h-3.5 text-zinc-500" />
                    <span>Directory</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPrintReportConfig({
                        type: 'daily-log',
                        date: todayDate,
                        entries: todayEntries,
                      })
                    }
                    className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/80 rounded-lg flex items-center gap-1.5 shrink-0 active:bg-zinc-100 whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5 text-zinc-500" />
                    <span>Print</span>
                  </button>
                </div>
              </div>

              {/* Segmented Switcher: Roster | Visits | Group Visit */}
              <div
                role="tablist"
                aria-label="Mobile workspace view"
                className="grid grid-cols-3 gap-1 p-1 bg-zinc-200/60 rounded-xl text-xs font-medium"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileHomeTab === 'roster'}
                  onClick={() => setMobileHomeTab('roster')}
                  className={`py-1.5 px-2 rounded-lg transition-all duration-150 text-center flex items-center justify-center gap-1.5 whitespace-nowrap ${
                    mobileHomeTab === 'roster'
                      ? 'bg-white text-zinc-950 shadow-2xs font-semibold'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  <span>Students ({db.students.length})</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileHomeTab === 'visits'}
                  onClick={() => setMobileHomeTab('visits')}
                  className={`py-1.5 px-2 rounded-lg transition-all duration-150 text-center flex items-center justify-center gap-1.5 whitespace-nowrap ${
                    mobileHomeTab === 'visits'
                      ? 'bg-white text-zinc-950 shadow-2xs font-semibold'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  <span>Today ({todayEntries.length})</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileHomeTab === 'bulk'}
                  onClick={() => setMobileHomeTab('bulk')}
                  className={`py-1.5 px-2 rounded-lg transition-all duration-150 text-center flex items-center justify-center gap-1.5 whitespace-nowrap ${
                    mobileHomeTab === 'bulk'
                      ? 'bg-white text-zinc-950 shadow-2xs font-semibold'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  <span>Group Visit</span>
                </button>
              </div>
            </div>

            {mobileHomeTab === 'bulk' ? (
              <div key="home-tab-bulk" className="panel-enter">
                <BulkVisitPanel
                  students={db.students}
                  availableClasses={homeAvailableSections}
                  visitedTodayStudentIds={visitedTodayStudentIds}
                  healthProfiles={db.healthProfiles}
                  medicines={db.medicines || []}
                  items={db.items || []}
                  doctorVisits={db.doctorVisits || []}
                  settings={db.settings || DEFAULT_INFIRMARY_SETTINGS}
                  customVisitPresets={db.settings?.custom_visit_presets || []}
                  activeNurseName={
                    currentUser?.displayName ||
                    (currentUser as unknown as { display_name?: string })?.display_name ||
                    currentUser?.username ||
                    'School Nurse'
                  }
                  initialBulkMode={bulkInitialMode}
                  initialDoctorVisitId={bulkInitialDoctorVisitId}
                  initialModeNonce={bulkInitialNonce}
                  onSaveBulkVisits={handleSaveBulkVisits}
                  onSaveVisitPresets={handleSaveVisitPresets}
                  onViewTodaysVisits={() => setMobileHomeTab('visits')}
                  onOpenDoctorVisitsProgram={() => openProgramsTab('doctor')}
                />
              </div>
            ) : (
            /* 2-Column Split on Desktop | Instant Tab View on Mobile */
            <div
              key={`home-tab-${mobileHomeTab}`}
              className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
            >
              {/* LEFT COLUMN (7 COLS): CLASS ROSTER WITH UNIFIED SEARCH & FILTER TOOLBAR */}
              <section
                className={`${
                  mobileHomeTab === 'roster' ? 'flex flex-col' : 'hidden sm:flex sm:flex-col'
                } lg:col-span-7 sm:max-h-[600px] lg:max-h-[780px] lg:h-[calc(100vh-12.5rem)] lg:min-h-[560px] bg-white border border-zinc-200/80 rounded-2xl overflow-hidden`}
              >
                {/* Unified Roster Header: Search + Class & Quick Filters */}
                <div className="px-4 py-3 border-b border-zinc-100 bg-white space-y-2.5 shrink-0">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="home-student-search"
                      type="text"
                      aria-label="Search student by roll number, name, or section"
                      value={homeSearchQuery}
                      onChange={(e) => setHomeSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        const visibleList = homeFilteredStudents.slice(0, homeVisibleCount);
                        if (
                          e.key === 'ArrowDown' ||
                          e.key === 'ArrowUp' ||
                          e.key === 'Home' ||
                          e.key === 'End'
                        ) {
                          if (visibleList.length > 0) {
                            e.preventDefault();
                            const nextIdx = stepRosterHighlightIndex(
                              homeHighlightIndex,
                              e.key,
                              visibleList.length
                            );
                            setHomeHighlightIndex(nextIdx);
                            const rowEl = document.querySelector(
                              `[data-roster-idx="${nextIdx}"]`
                            );
                            rowEl?.scrollIntoView({ block: 'nearest' });
                          }
                        } else if (e.key === 'Enter' && visibleList.length > 0) {
                          e.preventDefault();
                          const targetStu =
                            visibleList[homeHighlightIndex >= 0 ? homeHighlightIndex : 0] ||
                            visibleList[0];
                          if (e.shiftKey) {
                            startNewVisitForStudent(targetStu.student_id);
                          } else {
                            openStudentQuickDrawer(targetStu.student_id);
                          }
                        } else if (e.key === 'Escape') {
                          if (homeSearchQuery) {
                            setHomeSearchQuery('');
                          } else {
                            setHomeHighlightIndex(-1);
                            (e.currentTarget as HTMLInputElement).blur();
                          }
                        }
                      }}
                      placeholder="Find student by name, roll no, or class..."
                      title="Type to filter, use Up/Down arrows to highlight, Enter to quick-view, or Shift+Enter to record a visit"
                      className="w-full h-9 pl-8.5 pr-9 text-xs text-zinc-950 bg-white border border-zinc-200/90 rounded-lg placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 transition-colors"
                    />
                    {homeSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setHomeSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Quick Recent Students Inline Strip (In-memory shift history, zero PHI persisted) */}
                  {!homeSearchQuery && recentStudentIds.length > 0 && (() => {
                    const recentStudents = recentStudentIds
                      .map((id) => db.students.find((s) => s.student_id === id))
                      .filter((s): s is StudentRecord => Boolean(s));
                    if (recentStudents.length === 0) return null;
                    return (
                      <div
                        data-testid="home-recent-students-strip"
                        className="flex items-center gap-1.5 text-xs overflow-x-auto no-scrollbar pb-0.5"
                      >
                        <span className="text-xs font-medium text-zinc-500 shrink-0">Recent:</span>
                        {recentStudents.map((stu, rIdx) => {
                          const name = formatStudentName(stu.full_name) || stu.full_name;
                          return (
                            <React.Fragment key={stu.student_id}>
                              {rIdx > 0 && (
                                <span aria-hidden="true" className="text-zinc-300">·</span>
                              )}
                              <button
                                type="button"
                                onClick={() => openStudentQuickDrawer(stu.student_id)}
                                className="text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                {name}
                              </button>
                            </React.Fragment>
                          );
                        })}
                      </div>
                    );
                  })()}

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0">
                      <CustomSelect
                        ariaLabel="Filter by class section"
                        size="xs"
                        menuMinWidth={175}
                        value={homeSectionFilter}
                        onChange={setHomeSectionFilter}
                        options={[
                          { value: 'ALL', label: `All Classes (${db.students.length})` },
                          ...homeAvailableSections.map((sec) => ({
                            value: sec,
                            label: sec,
                          })),
                        ]}
                        className="shrink-0 min-w-[116px] sm:min-w-[132px]"
                      />
                      <div
                        role="group"
                        aria-label="Filter roster students"
                        className="inline-flex items-center gap-0.5 p-0.5 bg-zinc-200/60 rounded-lg shrink-0"
                      >
                        <button
                          type="button"
                          onClick={() => setRosterFilter('all')}
                          className={`h-8 sm:h-7 px-2.5 text-xs font-medium rounded-md transition-colors duration-100 whitespace-nowrap shrink-0 cursor-pointer ${
                            rosterFilter === 'all'
                              ? 'bg-white text-zinc-950 shadow-2xs font-semibold'
                              : 'text-zinc-600 hover:text-zinc-900'
                          }`}
                        >
                          All
                        </button>
                        <button
                          type="button"
                          onClick={() => setRosterFilter('visited-today')}
                          className={`h-8 sm:h-7 px-2.5 text-xs font-medium rounded-md transition-colors duration-100 whitespace-nowrap shrink-0 cursor-pointer ${
                            rosterFilter === 'visited-today'
                              ? 'bg-white text-zinc-950 shadow-2xs font-semibold'
                              : 'text-zinc-600 hover:text-zinc-900'
                          }`}
                        >
                          <span className="sm:hidden">Seen ({visitedTodayStudentIds.size})</span>
                          <span className="hidden sm:inline">Seen Today ({visitedTodayStudentIds.size})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setRosterFilter('health-notes')}
                          className={`h-8 sm:h-7 px-2.5 text-xs font-medium rounded-md transition-colors duration-100 whitespace-nowrap shrink-0 cursor-pointer ${
                            rosterFilter === 'health-notes'
                              ? 'bg-white text-zinc-950 shadow-2xs font-semibold'
                              : 'text-zinc-600 hover:text-zinc-900'
                          }`}
                        >
                          Notes ({healthNoteByStudentId.size})
                        </button>
                      </div>
                    </div>

                    <span className="hidden sm:inline text-xs font-medium text-zinc-500 tabular-nums shrink-0">
                      {homeFilteredStudents.length} shown
                    </span>
                  </div>
                </div>

                {/* Student Rows */}
                <div
                  data-testid="home-search-results"
                  className="divide-y divide-zinc-100 lg:flex-1 lg:overflow-y-auto enterprise-scroll overscroll-contain"
                >
                  {homeFilteredStudents.length === 0 ? (
                    <div className="py-14 px-6 text-center text-xs text-zinc-500">
                      No students match this filter.{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setHomeSearchQuery('');
                          setRosterFilter('all');
                        }}
                        className="text-zinc-900 font-semibold hover:underline ml-1 cursor-pointer"
                      >
                        Clear filter
                      </button>
                    </div>
                  ) : (
                    homeFilteredStudents.slice(0, homeVisibleCount).map((stu, idx) => {
                      const healthNote = healthNoteByStudentId.get(stu.student_id);
                      const latestMeas = latestMeasByStudentId.get(stu.student_id);
                      const seenToday = visitedTodayStudentIds.has(stu.student_id);
                      const displayName = formatStudentName(stu.full_name) || stu.full_name;
                      const isKeyHighlighted = idx === homeHighlightIndex;

                      return (
                        <div
                          key={stu.student_id}
                          data-roster-idx={idx}
                          className={`list-row-opt group px-4 py-3 flex items-center justify-between gap-3 transition-colors duration-150 select-none ${
                            isKeyHighlighted
                              ? 'bg-zinc-100'
                              : 'hover:bg-zinc-50/80 active:bg-zinc-100/70'
                          }`}
                        >
                          <button
                            type="button"
                            aria-label={`Quick view health summary for ${displayName}, Roll ${stu.roll_number}`}
                            onClick={() => openStudentQuickDrawer(stu.student_id)}
                            className="no-press flex items-center gap-3 min-w-0 flex-1 overflow-hidden text-left cursor-pointer rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/30"
                          >
                            <span
                              className={`w-7 h-7 rounded-lg tabular-nums text-xs font-medium flex items-center justify-center shrink-0 transition-colors duration-150 ${
                                isKeyHighlighted
                                  ? 'bg-[#E4F5EC] text-[#14593C] border border-[#B0DEC5]'
                                  : 'bg-slate-100/90 text-slate-600 group-hover:bg-[#ECF8F1] group-hover:text-[#14593C]'
                              }`}
                            >
                              <HighlightedText text={stu.roll_number} query={homeSearchQuery} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <span className="text-sm font-medium text-zinc-950 truncate block text-left">
                                <HighlightedText text={displayName} query={homeSearchQuery} />
                              </span>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 mt-0.5">
                                <span className="text-zinc-500">
                                  <HighlightedText text={stu.section} query={homeSearchQuery} />
                                </span>
                                {latestMeas && (
                                  (latestMeas.height_cm > 0 && latestMeas.weight_kg > 0) ||
                                  latestMeas.temperature ||
                                  (typeof latestMeas.hb_g_dl === 'number' && latestMeas.hb_g_dl > 0)
                                ) && (
                                  <>
                                    <span aria-hidden="true" className="text-zinc-300">·</span>
                                    <span className="tabular-nums text-zinc-500">
                                      {latestMeas.height_cm > 0 && latestMeas.weight_kg > 0
                                        ? `${latestMeas.height_cm}cm / ${latestMeas.weight_kg}kg`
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
                                {seenToday && (
                                  <>
                                    <span aria-hidden="true" className="text-zinc-300">·</span>
                                    <span className="text-zinc-800 font-medium">
                                      Seen today
                                    </span>
                                  </>
                                )}
                                {healthNote && (
                                  <>
                                    <span aria-hidden="true" className="text-zinc-300">·</span>
                                    <span
                                      title={healthNote.condition_or_note}
                                      className="text-zinc-700 font-medium truncate max-w-[200px] sm:max-w-[260px]"
                                    >
                                      {healthNote.condition_or_note}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </button>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => openStudentProfile(stu.student_id)}
                              aria-label={`Open full profile for ${displayName}`}
                              title="Open full student profile"
                              className="hidden xl:inline-flex h-8 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 items-center cursor-pointer"
                            >
                              Profile
                            </button>
                            <button
                              type="button"
                              onClick={() => startNewVisitForStudent(stu.student_id)}
                              aria-label={`Record visit for ${displayName}`}
                              className="h-9 sm:h-8 px-3 sm:px-2.5 text-xs font-medium text-slate-700 bg-slate-100/80 hover:bg-[#E4F5EC] hover:text-[#14593C] active:bg-[#D2EEDF] rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Visit</span>
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Clean Roster Card Footer */}
                {homeFilteredStudents.length > 0 && (
                  <div className="px-4 py-2.5 border-t border-zinc-100 bg-white flex items-center justify-between gap-3 shrink-0 text-xs">
                    <span className="text-zinc-500 tabular-nums">
                      Showing {Math.min(homeVisibleCount, homeFilteredStudents.length)} of {homeFilteredStudents.length}
                    </span>
                    {homeVisibleCount < homeFilteredStudents.length ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setHomeVisibleCount((c) => c + 60)}
                          className="px-2.5 py-1 text-xs font-medium text-zinc-800 bg-white border border-zinc-200 hover:bg-zinc-100 rounded-lg transition-colors duration-75 cursor-pointer"
                        >
                          Load more
                        </button>
                        <button
                          type="button"
                          onClick={() => setHomeVisibleCount(homeFilteredStudents.length)}
                          className="text-xs font-medium text-zinc-500 hover:text-zinc-900 transition-colors duration-75 cursor-pointer"
                        >
                          Show all
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedProfileStudentId(null);
                          setActiveScreen('students');
                        }}
                        className="text-xs font-medium text-zinc-600 hover:text-zinc-950 transition-colors duration-75 inline-flex items-center gap-1 cursor-pointer"
                      >
                        Directory
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}
              </section>

              {/* RIGHT COLUMN (5 COLS): RECENT & TODAY'S INFIRMARY VISITS */}
              <section
                className={`${
                  mobileHomeTab === 'visits' ? 'flex flex-col' : 'hidden sm:flex sm:flex-col'
                } lg:col-span-5 sm:max-h-[540px] lg:max-h-[780px] lg:h-[calc(100vh-12.5rem)] lg:min-h-[560px] bg-white border border-zinc-200/80 rounded-2xl overflow-hidden`}
              >
                <div className="px-4 py-3 border-b border-zinc-100 bg-white flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <h2 className="text-sm font-semibold text-zinc-950 font-display">
                      Recent Visits
                    </h2>
                    <span className="text-xs font-medium text-zinc-500 tabular-nums">
                      · {todayEntries.length} today
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveScreen('daily-log')}
                    className="h-8 sm:h-7 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 bg-white border border-zinc-200/80 hover:bg-zinc-100 rounded-lg flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors duration-75 cursor-pointer"
                  >
                    Daily Log
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>

                <div className="divide-y divide-zinc-100 sm:flex-1 sm:overflow-y-auto enterprise-scroll overscroll-contain">
                  {recentVisits.length === 0 ? (
                    <div className="py-16 px-6 text-center max-w-xs mx-auto space-y-3">
                      <div className="w-10 h-10 rounded-xl bg-zinc-100 text-zinc-500 flex items-center justify-center mx-auto">
                        <ClipboardList className="w-5 h-5" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-zinc-900 font-display">
                          No visits logged yet
                        </p>
                        <p className="text-xs text-zinc-500 leading-relaxed">
                          Select any student on the left to quick-view their chart, or start a new visit now.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => startNewVisitForStudent('')}
                        className="h-8 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Record First Visit</span>
                      </button>
                    </div>
                  ) : (
                    recentVisits.map(({ visit, student }) => {
                      const displayName = formatStudentName(student.full_name) || student.full_name;
                      return (
                        <div
                          key={visit.visit_id}
                          className="group px-4 py-3.5 space-y-2 hover:bg-zinc-50/80 active:bg-zinc-100/70 transition-colors duration-75 select-none"
                        >
                          <div className="flex items-start gap-3">
                            <DateBadge date={visit.visit_datetime} size="sm" className="mt-0.5" />
                            <button
                              type="button"
                              onClick={() => openStudentQuickDrawer(student.student_id)}
                              aria-label={`Quick view health summary for ${displayName}`}
                              className="space-y-1 min-w-0 flex-1 text-left cursor-pointer rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2E8B63]/30"
                            >
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
                                <span className="text-sm font-medium text-slate-900 text-left">
                                  {displayName}
                                </span>
                                <span className="text-slate-300" aria-hidden="true">·</span>
                                <span className="tabular-nums text-slate-500">
                                  {student.section} · #{student.roll_number}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums text-xs text-slate-500">
                                <span>
                                  {formatTimeFromDatetime(visit.visit_datetime)}
                                </span>
                                <span className="text-slate-300" aria-hidden="true">·</span>
                                <span className="font-medium text-slate-500">
                                  {formatShiftPeriodLabel(resolveVisitShiftPeriod(visit, db.settings), true)}
                                </span>
                              </div>

                              <p className="text-xs font-medium text-slate-800 pt-0.5">
                                <FormattedClinicalText text={visit.reason} />
                              </p>
                              <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                                <FormattedClinicalText text={visit.action_taken} /> ·{' '}
                                <span className="text-slate-700 font-medium">
                                  <FormattedClinicalText text={formatMedicineDisplay(visit)} />
                                </span>
                              </p>
                            </button>
                          </div>

                          <div className="flex items-center justify-end gap-1 pt-0.5">
                            {extractDatePart(visit.visit_datetime) === todayDate && (
                              <button
                                type="button"
                                data-testid="recent-visit-bed-rest-btn"
                                onClick={() =>
                                  void handleUpdateVisitBedStatus(
                                    visit,
                                    isVisitCurrentlyResting(visit) ? 'returned' : 'bed_rest'
                                  )
                                }
                                title={
                                  isVisitCurrentlyResting(visit)
                                    ? 'Student is resting in infirmary bed — click to mark Returned to Class'
                                    : 'Mark student as resting in infirmary bed'
                                }
                                className={`h-9 sm:h-7 px-2.5 sm:px-2 text-xs font-medium rounded-lg inline-flex items-center gap-1 shrink-0 transition-colors duration-75 cursor-pointer ${
                                  isVisitCurrentlyResting(visit)
                                    ? 'bg-zinc-900 text-white hover:bg-zinc-800 font-semibold'
                                    : 'text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100'
                                }`}
                              >
                                <Clock className="w-3 h-3" />
                                <span>{isVisitCurrentlyResting(visit) ? 'In Bed · Return ✓' : 'Bed Rest'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => startNewVisitForStudent(student.student_id, visit.reason)}
                              aria-label={`Log follow-up visit for ${displayName}`}
                              title="Log follow-up visit for this student"
                              className="h-9 sm:h-7 px-2.5 sm:px-2 text-xs font-medium text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 shrink-0 transition-colors duration-75 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              Visit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPrintReportConfig({
                                  type: 'single-visit',
                                  student,
                                  visit,
                                });
                              }}
                              aria-label={`Print visit slip for ${displayName}`}
                              className="h-9 sm:h-7 px-2.5 sm:px-2 text-xs font-medium text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 shrink-0 transition-colors duration-75 cursor-pointer"
                            >
                              <Printer className="w-3 h-3" />
                              Slip
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            </div>
            )}
          </div>
        )}

        {/* SCREEN 2: VISIT ENTRY FORM */}
        {effectiveScreen === 'new-visit' && (
          <VisitEntryForm
            students={db.students}
            availableClasses={homeAvailableSections}
            visits={db.visits}
            measurements={db.measurements}
            healthProfiles={db.healthProfiles}
            medicines={db.medicines || []}
            items={db.items || []}
            settings={db.settings || DEFAULT_INFIRMARY_SETTINGS}
            customVisitPresets={db.settings?.custom_visit_presets || []}
            initialStudentId={preselectedStudentIdForVisit}
            initialReason={preselectedReasonForVisit}
            initialNotes={preselectedNotesForVisit}
            activeNurseName={
              currentUser?.displayName ||
              (currentUser as unknown as { display_name?: string })?.display_name ||
              currentUser?.username ||
              'School Nurse'
            }
            onSaveVisit={handleSaveVisit}
            onSaveVisitPresets={handleSaveVisitPresets}
            onQuickCreateStudent={handleCreateStudent}
            onOpenStudentProfile={(stuId) =>
              requestGuardedNavigation(() => openStudentProfile(stuId))
            }
            onDirtyChange={setHasUnsavedChanges}
            onCancel={() =>
              requestGuardedNavigation(() => {
                setPreselectedReasonForVisit('');
                setPreselectedNotesForVisit('');
                setActiveScreen('home');
              })
            }
            onPrintSingleVisit={(student, visit) =>
              setPrintReportConfig({
                type: 'single-visit',
                student,
                visit,
              })
            }
          />
        )}

        {/* SCREEN 3: STUDENT DIRECTORY & 4-SECTION STUDENT PROFILE */}
        {effectiveScreen === 'students' && (
          <StudentProfileView
            students={db.students}
            availableClasses={homeAvailableSections}
            isAdmin={isAdmin}
            visits={db.visits}
            measurements={db.measurements}
            healthProfiles={db.healthProfiles}
            medicalReports={db.medicalReports || []}
            canAccessMedicalReports={
              currentUser?.role === 'admin' || currentUser?.role === 'nurse'
            }
            authToken={authToken}
            onCreateMedicalReport={handleCreateMedicalReport}
            onUpdateMedicalReport={handleUpdateMedicalReport}
            onDeleteMedicalReport={handleDeleteMedicalReport}
            selectedStudentId={selectedProfileStudentId}
            onSelectStudentId={setSelectedProfileStudentId}
            onStartVisitForStudent={(stuId, initialReason) =>
              startNewVisitForStudent(stuId, initialReason || '')
            }
            onAddMeasurement={async (input) => {
              handleAddMeasurement(
                input.student_id,
                input.measurement_date,
                input.height_cm,
                input.weight_kg,
                input.notes
              );
            }}
            onSaveHealthNote={async (input) => {
              handleAddHealthProfile(
                input.student_id,
                input.condition_or_note,
                input.status
              );
            }}
            onCreateStudent={handleCreateStudent}
            onUpdateStudent={isAdmin ? handleUpdateStudent : undefined}
            onBulkImportStudents={(rows, replaceAll) => {
              const nowIso = new Date().toISOString();
              const useReplaceAll = Boolean(isAdmin && replaceAll);
              const baseStudents = useReplaceAll ? [] : [...db.students];
              const existingIds = baseStudents.map((s) => s.student_id);
              const createdStudents: StudentRecord[] = [];
              rows.forEach((r) => {
                const id = generatePermanentId('STU', [
                  ...existingIds,
                  ...createdStudents.map((c) => c.student_id),
                ]);
                const cleanSec =
                  sanitizeClassSectionName(r.section) || normalizeSectionName(r.section);
                const rawRoll = String(r.rollNumber || '').trim();
                createdStudents.push({
                  student_id: id,
                  full_name: formatStudentName(r.fullName),
                  section: cleanSec,
                  roll_number: /^\d+$/.test(rawRoll) ? rawRoll.padStart(2, '0') : rawRoll,
                  active_status: 'Active',
                  created_at: nowIso,
                  updated_at: nowIso,
                });
              });
              if (createdStudents.length === 0) return;
              const nextStudents = [...baseStudents, ...createdStudents];
              setDb((prev) => ({
                ...prev,
                students: nextStudents,
                classes: getAllClassSections(nextStudents, prev.classes),
              }));
              void persistMutationToServer(
                {
                  action: 'bulkImportStudents',
                  students: createdStudents,
                  replaceAll: useReplaceAll,
                },
                'bulk student import'
              );
            }}
            onPrintStudentHistory={(student, visitsList, dateRange) =>
              setPrintReportConfig({
                type: 'student-history',
                student,
                visits: visitsList,
                healthProfiles: db.healthProfiles.filter(
                  (h) => h.student_id === student.student_id
                ),
                latestMeasurement: getStudentMeasurements(
                  db.measurements,
                  student.student_id
                )[0],
                startDate: dateRange?.startDate,
                endDate: dateRange?.endDate,
              })
            }
            onOpenBulkSheet={(sec) => openStudentSheet(sec)}
            onPrintSingleVisit={(student, visit) =>
              setPrintReportConfig({
                type: 'single-visit',
                student,
                visit,
              })
            }
          />
        )}

        {/* SCREEN 3B: EXCEL-STYLE BULK STUDENT RECORDS SHEET */}
        {effectiveScreen === 'student-sheet' && (
          <StudentSheetEntryView
            students={db.students}
            availableClasses={homeAvailableSections}
            measurements={db.measurements}
            healthProfiles={db.healthProfiles}
            initialSection={sheetInitialSection}
            onSaveBulkSheet={handleBulkUpdateStudentSheet}
            onOpenStudentProfile={(stuId) =>
              requestGuardedNavigation(() => openStudentProfile(stuId))
            }
            onDirtyChange={setHasUnsavedChanges}
            onBack={() => requestGuardedNavigation(() => setActiveScreen('home'))}
          />
        )}

        {/* SCREEN 4: DAILY STUDENT VISIT LOG */}
        {effectiveScreen === 'daily-log' && (
          <DailyLogView
            students={db.students}
            visits={db.visits}
            settings={db.settings || DEFAULT_INFIRMARY_SETTINGS}
            isAdmin={isAdmin}
            onOpenPrintPreview={(date: string, entries: DailyLogEntry[]) =>
              setPrintReportConfig({
                type: 'daily-log',
                date,
                entries,
              })
            }
            onPrintSingleVisit={(entry: DailyLogEntry) =>
              setPrintReportConfig({
                type: 'single-visit',
                student: entry.student,
                visit: entry.visit,
              })
            }
            onUpdateVisit={handleUpdateVisit}
            onOpenStudentProfile={openStudentProfile}
            onStartNewVisit={() => startNewVisitForStudent('')}
            onFollowUpVisit={(entry: DailyLogEntry) =>
              startNewVisitForStudent(entry.student.student_id, entry.visit.reason)
            }
          />
        )}

        {/* SCREEN 4B: OPERATIONS WORKSPACE (MEDICINES, ITEMS, BILLS & STOCK LEDGER) */}
        {effectiveScreen === 'operations' && (
          <OperationsWorkspaceView
            medicines={db.medicines || []}
            items={db.items || []}
            stockTransactions={db.stockTransactions || []}
            bills={db.bills || []}
            authToken={authToken}
            onUpsertMedicine={handleUpsertMedicine}
            onDeleteMedicine={handleDeleteMedicine}
            onUpsertItem={handleUpsertItem}
            onDeleteItem={handleDeleteItem}
            onAdjustStock={handleAdjustStock}
            onCreateBill={handleCreateBill}
            onUpdateBill={handleUpdateBill}
            onDeleteBill={handleDeleteBill}
            onDownloadExcelSheet={handleDownloadExcelSheet}
          />
        )}

        {/* SCREEN 4C: CLINICAL PROGRAMS (DOCTOR, OPD, CAMPS, ANNUAL CHECKUPS, MENSTRUAL, INSIGHTS) */}
        {effectiveScreen === 'programs' && (
          <ProgramsWorkspaceView
            students={db.students}
            classes={homeAvailableSections}
            visits={db.visits}
            items={db.items || []}
            doctorVisits={db.doctorVisits || []}
            doctorVisitCases={db.doctorVisitCases || []}
            opdRecords={db.opdRecords || []}
            medicalCamps={db.medicalCamps || []}
            campScreenings={db.campScreenings || []}
            annualCheckups={db.annualCheckups || []}
            menstrualLogs={db.menstrualLogs || []}
            measurements={db.measurements}
            authToken={authToken}
            onUpsertDoctorVisit={handleUpsertDoctorVisit}
            onDeleteDoctorVisit={handleDeleteDoctorVisit}
            onUpsertDoctorVisitCase={handleUpsertDoctorVisitCase}
            onDeleteDoctorVisitCase={handleDeleteDoctorVisitCase}
            onCreateOpd={handleCreateOpd}
            onUpdateOpd={handleUpdateOpd}
            onDeleteOpd={handleDeleteOpd}
            onUpsertMedicalCamp={handleUpsertMedicalCamp}
            onDeleteMedicalCamp={handleDeleteMedicalCamp}
            onUpsertCampScreening={handleUpsertCampScreening}
            onDeleteCampScreening={handleDeleteCampScreening}
            onUpsertAnnualCheckup={handleUpsertAnnualCheckup}
            onDeleteAnnualCheckup={handleDeleteAnnualCheckup}
            onUpsertMenstrualLog={handleUpsertMenstrualLog}
            onDeleteMenstrualLog={handleDeleteMenstrualLog}
            onDownloadExcelSheet={handleDownloadExcelSheet}
            onDownloadMenstrualPdf={handleDownloadMenstrualPdf}
            onOpenPrincipalReport={(month: string) =>
              setPrintReportConfig({
                type: 'monthly-principal-report',
                report: buildMonthlyPrincipalReportData(db, month),
                staffName:
                  currentUser?.displayName ||
                  (currentUser as unknown as { display_name?: string })?.display_name ||
                  currentUser?.username ||
                  undefined,
              })
            }
            onSelectStudent={(student) => openStudentProfile(student.student_id)}
            onOpenBulkDoctorVisit={openBulkDoctorVisit}
            initialTab={programsTargetTab}
            initialTabNonce={programsTargetNonce}
          />
        )}

        {/* SCREEN 5: GOOGLE SHEETS (ADMIN) OR PROTECTED EXCEL DOWNLOADS (NURSE) */}
        {effectiveScreen === 'sheets-setup' && (
          <SheetsSetupView
            db={db}
            isAdmin={isAdmin}
            appsScriptUrl={appsScriptUrl}
            isCustomAppsScriptUrl={isCustomAppsScriptUrl}
            onSyncFromSheets={isAdmin ? handleManualSheetsSync : undefined}
            onUpdateAppsScriptUrl={isAdmin ? handleUpdateAppsScriptUrl : undefined}
            onPushFullBackup={isAdmin ? handlePushFullBackup : undefined}
            onDownloadExcelSheet={handleDownloadExcelSheet}
            onDownloadMenstrualPdf={handleDownloadMenstrualPdf}
            onOpenPrincipalReport={(month: string) =>
              setPrintReportConfig({
                type: 'monthly-principal-report',
                report: buildMonthlyPrincipalReportData(db, month),
                staffName:
                  currentUser?.displayName ||
                  (currentUser as unknown as { display_name?: string })?.display_name ||
                  currentUser?.username ||
                  undefined,
              })
            }
            onOpenBursarReport={(month: string) =>
              setPrintReportConfig({
                type: 'monthly-bursar-stock-report',
                report: buildBursarMonthlyStockReport(db, month),
                staffName:
                  currentUser?.displayName ||
                  (currentUser as unknown as { display_name?: string })?.display_name ||
                  currentUser?.username ||
                  undefined,
              })
            }
            onDownloadImportTemplate={handleDownloadImportTemplate}
            onPreviewExcelImport={handlePreviewExcelImport}
            onCommitExcelImport={handleCommitExcelImport}
            syncStatusMessage={syncStatusMessage}
            sheetsSyncHealth={sheetsSyncHealth}
            onBackToHome={() => setActiveScreen('home')}
          />
        )}

        {/* SCREEN 6: ADMIN PORTAL (USERS, CLASSES, STUDENTS, INFIRMARY HOURS) */}
        {effectiveScreen === 'admin-panel' && isAdmin && (
          <AdminPanelView
            currentUser={currentUser}
            students={db.students}
            classes={homeAvailableSections}
            users={db.users || []}
            settings={db.settings || DEFAULT_INFIRMARY_SETTINGS}
            onCreateStudent={handleAdminCreateStudent}
            onUpdateStudent={handleUpdateStudent}
            onCreateClass={handleCreateClass}
            onRenameClass={handleRenameClass}
            onDeleteClass={handleDeleteClass}
            onUpsertUser={handleUpsertUser}
            onDeleteUser={handleDeleteUser}
            onUpdateSchoolHours={handleUpdateSchoolHours}
            onFetchSecurityAudit={handleFetchSecurityAudit}
            initialTab={adminTargetTab}
            initialTabNonce={adminTargetNonce}
            onOpenStudentProfile={openStudentProfile}
            onOpenSheetsSetup={() => setActiveScreen('sheets-setup')}
            onOpenSchoolStore={() => setShowStorePortal(true)}
            onBackToHome={() => setActiveScreen('home')}
          />
        )}
        </div>
      </main>

      {/* FOOTER: QUIET DESKTOP FOOTER */}
      <footer className="no-print hidden sm:block border-t border-zinc-200/80 px-4 sm:px-8 py-4 mt-6 sm:mt-10 bg-white/60">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500">
          <span>{SCHOOL_NAME} · School Infirmary</span>
          <div className="flex items-center gap-5">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setActiveScreen('admin-panel')}
                className={`inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  effectiveScreen === 'admin-panel'
                    ? 'text-zinc-900 font-semibold'
                    : 'text-zinc-500 hover:text-zinc-950'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Admin Console
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveScreen('sheets-setup')}
              className={`inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                effectiveScreen === 'sheets-setup'
                  ? 'text-zinc-900 font-semibold'
                  : 'text-zinc-500 hover:text-zinc-950'
              }`}
            >
              {isAdmin ? (
                <>
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Google Sheets, PDF &amp; Excel
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  Download Sheets (PDF &amp; Excel)
                </>
              )}
            </button>
          </div>
        </div>
      </footer>

      {/* MOBILE FLOATING FROSTED GLASS 5-ITEM NAVIGATION PILL */}
      {activeScreen !== 'new-visit' && (
        <nav
          aria-label="Mobile Bottom Navigation"
          className="no-print sm:hidden fixed inset-x-3 bottom-[max(0.65rem,env(safe-area-inset-bottom,0px))] z-40 chrome-sticky mobile-nav-pill rounded-[26px] px-1.5 py-1.5"
        >
          <div className="grid grid-cols-5 items-center">
            <button
              type="button"
              onClick={() =>
                requestGuardedNavigation(() => {
                  setSelectedProfileStudentId(null);
                  setMobileHomeTab('roster');
                  setActiveScreen('home');
                })
              }
              className={`flex flex-col items-center justify-center py-1 px-0.5 rounded-xl transition-colors duration-150 ${
                activeScreen === 'home' || activeScreen === 'students'
                  ? 'text-zinc-900 font-semibold'
                  : 'text-zinc-500 hover:text-zinc-800'
              }`}
            >
              <div
                className={`px-2.5 py-1 rounded-lg transition-colors duration-150 ${
                  activeScreen === 'home' || activeScreen === 'students'
                    ? 'bg-[#ECF8F1] text-[#14593C]'
                    : ''
                }`}
              >
                <Home className="w-5 h-5" />
              </div>
              <span className="text-xs leading-tight mt-0.5 whitespace-nowrap">Infirmary</span>
            </button>

            <button
              type="button"
              onClick={() => requestGuardedNavigation(() => setActiveScreen('daily-log'))}
              className={`flex flex-col items-center justify-center py-1 px-0.5 rounded-xl transition-colors duration-150 relative ${
                activeScreen === 'daily-log'
                  ? 'text-[#14593C] font-semibold'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <div
                className={`px-2.5 py-1 rounded-lg relative transition-colors duration-150 ${
                  activeScreen === 'daily-log' ? 'bg-[#ECF8F1] text-[#14593C]' : ''
                }`}
              >
                <ClipboardList className="w-5 h-5" />
                {todayEntries.length > 0 && (
                  <span className="absolute -top-0.5 right-0.5 px-1.5 min-w-[18px] h-[18px] bg-[#E4F5EC] text-[#14593C] border border-[#B0DEC5] text-[11px] font-semibold rounded-full flex items-center justify-center ring-2 ring-white tabular-nums">
                    {todayEntries.length}
                  </span>
                )}
              </div>
              <span className="text-xs leading-tight mt-0.5 whitespace-nowrap">Daily Log</span>
            </button>

            {/* Central Record Visit Action Button */}
            <div className="flex flex-col items-center justify-center py-0.5 px-0.5">
              <button
                type="button"
                onClick={() =>
                  requestGuardedNavigation(() =>
                    startNewVisitForStudent(
                      activeScreen === 'students' && selectedProfileStudentId
                        ? selectedProfileStudentId
                        : ''
                    )
                  )
                }
                aria-label="Record visit"
                className="w-11 h-11 rounded-full bg-[#E4F5EC] text-[#14593C] border border-[#B0DEC5] shadow-[0_2px_8px_rgba(46,139,99,0.12)] flex items-center justify-center transition-all duration-150 hover:bg-[#D2EEDF] hover:text-[#0F462F] active:scale-95"
              >
                <Plus className="w-5 h-5 stroke-[2.25]" />
              </button>
              <span className="text-xs font-medium text-slate-700 leading-tight mt-0.5 whitespace-nowrap">
                Record
              </span>
            </div>

            <button
              type="button"
              onClick={() => requestGuardedNavigation(() => openProgramsTab('hub'))}
              className={`flex flex-col items-center justify-center py-1 px-0.5 rounded-xl transition-colors duration-150 relative ${
                effectiveScreen === 'programs'
                  ? 'text-[#14593C] font-semibold'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <div
                className={`px-2.5 py-1 rounded-lg relative transition-colors duration-150 ${
                  effectiveScreen === 'programs' ? 'bg-[#ECF8F1] text-[#14593C]' : ''
                }`}
              >
                <Stethoscope className="w-5 h-5" />
              </div>
              <span className="text-xs leading-tight mt-0.5 whitespace-nowrap">Programs</span>
            </button>

            <button
              type="button"
              onClick={() => requestGuardedNavigation(() => setActiveScreen('operations'))}
              className={`flex flex-col items-center justify-center py-1 px-0.5 rounded-xl transition-colors duration-150 relative ${
                effectiveScreen === 'operations'
                  ? 'text-[#14593C] font-semibold'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <div
                className={`px-2.5 py-1 rounded-lg relative transition-colors duration-150 ${
                  effectiveScreen === 'operations' ? 'bg-[#ECF8F1] text-[#14593C]' : ''
                }`}
              >
                <Package className="w-5 h-5" />
              </div>
              <span className="text-xs leading-tight mt-0.5 whitespace-nowrap">Stock</span>
            </button>
          </div>
        </nav>
      )}

      {/* ALERTS & REMINDERS CENTER (ONGOING CONCERNS + MENSTRUAL ALERTS) */}
      <AlertsCenterModal
        open={showIncomingDispatches}
        onClose={() => setShowIncomingDispatches(false)}
        alerts={alertsSummary.items}
        acknowledgedIds={acknowledgedAlertIds}
        onToggleAcknowledge={handleToggleAcknowledgeAlert}
        onClearAcknowledged={handleClearAcknowledgedAlerts}
        onOpenStudentProfile={(studentId) => {
          requestGuardedNavigation(() => openStudentProfile(studentId));
        }}
        onMarkBedRestReturned={(visitId) => {
          const target = db.visits.find((v) => v.visit_id === visitId);
          if (target) {
            void handleUpdateVisitBedStatus(target, 'returned');
          }
        }}
        onAdmitDispatch={handleAdmitDispatchedStudent}
        onCancelDispatch={handleCancelDispatch}
        dispatches={db.dispatches || []}
        onOpenOpdTab={() => openProgramsTab('opd')}
        onOpenDoctorTab={() => openProgramsTab('doctor')}
        onOpenMenstrualTab={() => openProgramsTab('menstrual')}
      />

      {/* UNIVERSAL CTRL+K / CTRL+/ COMMAND PALETTE */}
      <CommandPaletteModal
        open={showQuickJumpModal}
        onClose={() => setShowQuickJumpModal(false)}
        isAdmin={isAdmin}
        students={db.students}
        medicines={db.medicines || []}
        items={db.items || []}
        recentStudentIds={recentStudentIds}
        todayVisitCount={todayEntries.length}
        activeDispatchCount={activeAlertCount}
        onExecuteItem={handleExecuteCommandItem}
        onOpenStudentProfile={(studentId) => {
          setShowQuickJumpModal(false);
          requestGuardedNavigation(() => openStudentProfile(studentId));
        }}
      />

      {/* KEYBOARD SHORTCUTS CHEAT SHEET (?) */}
      <KeyboardShortcutsModal
        open={showShortcutsModal}
        onClose={() => setShowShortcutsModal(false)}
      />

      {/* UNSAVED CHANGES NAVIGATION GUARD MODAL */}
      <ModalDialog
        open={Boolean(pendingNavAction)}
        onClose={() => setPendingNavAction(null)}
        title="Discard unsaved changes?"
        titleId="unsaved-changes-guard-title"
        subtitle="You have unsaved clinical notes or vitals on this screen."
        icon={<AlertTriangle className="w-4 h-4 text-zinc-700" />}
        maxWidthClass="max-w-md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              data-testid="unsaved-stay-btn"
              onClick={() => setPendingNavAction(null)}
              className="h-9 px-3.5 text-xs font-semibold text-zinc-900 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl transition-colors cursor-pointer"
            >
              Stay &amp; Keep Editing
            </button>
            <button
              type="button"
              data-testid="unsaved-discard-btn"
              onClick={confirmDiscardAndNavigate}
              className="h-9 px-4 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-xl transition-colors cursor-pointer"
            >
              Discard &amp; Leave
            </button>
          </div>
        }
      >
        <div data-testid="unsaved-changes-modal" className="text-xs text-zinc-600 leading-relaxed">
          If you leave now without saving, your entered information will be cleared. Choose{' '}
          <strong className="font-semibold text-zinc-900">Stay &amp; Keep Editing</strong> to finish
          and save first.
        </div>
      </ModalDialog>

      {/* IDLE SESSION TIMEOUT WARNING MODAL */}
      <ModalDialog
        open={sessionWarningRemainingMs !== null}
        onClose={() => void handleKeepSessionAlive()}
        title="Session locking soon"
        titleId="idle-session-warning-title"
        subtitle="Protecting student health records on shared infirmary terminals"
        icon={<Clock className="w-4 h-4 text-zinc-700" />}
        maxWidthClass="max-w-md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleLogout}
              className="h-9 px-3.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl transition-colors cursor-pointer"
            >
              Lock Now
            </button>
            <button
              type="button"
              data-testid="idle-stay-signed-in-btn"
              disabled={isExtendingSession}
              onClick={() => void handleKeepSessionAlive()}
              className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl disabled:opacity-60 transition-colors cursor-pointer"
            >
              {isExtendingSession ? 'Extending...' : 'Stay Signed In'}
            </button>
          </div>
        }
      >
        <div data-testid="idle-session-modal" className="space-y-3 text-xs text-zinc-600 leading-relaxed">
          <p>
            No activity has been detected recently. To keep student health records private, this
            terminal will lock automatically in:
          </p>
          <div className="px-4 py-3 rounded-xl bg-zinc-50 border border-zinc-200 text-center">
            <span className="text-2xl font-semibold text-zinc-950 font-display tabular-nums">
              {formatCountdown(sessionWarningRemainingMs ?? 0)}
            </span>
          </div>
        </div>
      </ModalDialog>

      {/* CLINICAL SLIDE-OVER STUDENT QUICK-VIEW DRAWER */}
      <StudentQuickDrawer
        student={
          quickDrawerStudentId
            ? db.students.find((s) => s.student_id === quickDrawerStudentId) || null
            : null
        }
        visits={db.visits}
        measurements={db.measurements}
        healthProfiles={db.healthProfiles}
        seenToday={Boolean(
          quickDrawerStudentId && visitedTodayStudentIds.has(quickDrawerStudentId)
        )}
        onClose={() => setQuickDrawerStudentId(null)}
        onStartVisit={(studentId, initialReason) =>
          startNewVisitForStudent(studentId, initialReason)
        }
        onOpenFullProfile={(studentId) => openStudentProfile(studentId)}
        onPrintSingleVisit={(student, visit) =>
          setPrintReportConfig({
            type: 'single-visit',
            student,
            visit,
          })
        }
        onPrintStudentHistory={(student, studentVisits) =>
          setPrintReportConfig({
            type: 'student-history',
            student,
            visits: studentVisits,
            healthProfiles: db.healthProfiles.filter(
              (h) => h.student_id === student.student_id
            ),
            latestMeasurement: latestMeasByStudentId.get(student.student_id),
          })
        }
      />
    </div>
    </SmartAutocompleteProvider>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppContent />
    </ToastProvider>
  );
}

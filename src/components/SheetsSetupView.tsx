import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Download,
  ArrowLeft,
  Users,
  ClipboardList,
  Ruler,
  HeartPulse,
  Lock,
  RefreshCw,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Link2,
  UploadCloud,
  RotateCcw,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Pill,
  Package,
  Receipt,
  Stethoscope,
  Building2,
  ClipboardCheck,
  FileText,
  History,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  GOOGLE_APPS_SCRIPT_CODE,
  APPS_SCRIPT_VERSION,
  APPS_SCRIPT_UPDATED_DATE,
} from '../utils/appsScriptTemplate';
import {
  getAvailableMonths,
  getCurrentLocalYearMonth,
  filterDatabaseByMonth,
  formatYearMonthLabel,
  type NurseDatabase,
  type SheetsSyncHealth,
} from '../utils/nurseLogic';
import {
  downloadSheetPdf,
  type DownloadableExcelTab,
  type DownloadableSheetTab,
} from '../utils/pdfExport';
import { ExportPeriodPicker, type ExportPeriodMode } from './ExportPeriodPicker';

export type { DownloadableExcelTab, DownloadableSheetTab };

export interface SheetsActionResult {
  ok: boolean;
  message: string;
}

interface SheetsSetupViewProps {
  db: NurseDatabase;
  isAdmin?: boolean;
  appsScriptUrl?: string;
  isCustomAppsScriptUrl?: boolean;
  onSyncFromSheets?: () => Promise<void>;
  onUpdateAppsScriptUrl?: (
    newUrl: string,
    options?: { resetDefault?: boolean; pushBackup?: boolean }
  ) => Promise<SheetsActionResult>;
  onPushFullBackup?: () => Promise<SheetsActionResult>;
  onDownloadExcelSheet?: (
    tab: DownloadableExcelTab,
    month?: string | null
  ) => Promise<SheetsActionResult>;
  onDownloadMenstrualPdf?: (month?: string | null) => Promise<SheetsActionResult>;
  syncStatusMessage?: string | null;
  sheetsSyncHealth?: SheetsSyncHealth | null;
  onBackToHome?: () => void;
}

export const SheetsSetupView: React.FC<SheetsSetupViewProps> = ({
  db,
  isAdmin = false,
  appsScriptUrl = '',
  isCustomAppsScriptUrl = false,
  onSyncFromSheets,
  onUpdateAppsScriptUrl,
  onPushFullBackup,
  onDownloadExcelSheet,
  onDownloadMenstrualPdf,
  syncStatusMessage,
  sheetsSyncHealth,
  onBackToHome,
}) => {
  const [isSyncing, setIsSyncing] = useState(false);
  const [isPushing, setIsPushing] = useState(false);
  const [isSavingUrl, setIsSavingUrl] = useState(false);
  const [downloadingExcelTab, setDownloadingExcelTab] = useState<DownloadableExcelTab | null>(null);
  const [downloadingPdfTab, setDownloadingPdfTab] = useState<
    DownloadableSheetTab | 'Menstrual Log' | null
  >(null);
  const [downloadFeedback, setDownloadFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [urlInput, setUrlInput] = useState(appsScriptUrl);
  const [pushOnSwitch, setPushOnSwitch] = useState(true);
  const [urlFeedback, setUrlFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [exportPeriodMode, setExportPeriodMode] = useState<ExportPeriodMode>('all');
  const [exportMonth, setExportMonth] = useState<string>(() => getCurrentLocalYearMonth());

  const availableMonths = useMemo(() => getAvailableMonths(db), [db]);
  const activeMonth = exportPeriodMode === 'month' ? exportMonth : null;
  const activeMonthLabel = activeMonth ? formatYearMonthLabel(activeMonth) : null;
  const activeMonthShortLabel = activeMonth ? formatYearMonthLabel(activeMonth, true) : null;
  const previewDb = useMemo(
    () => (activeMonth ? filterDatabaseByMonth(db, activeMonth) : db),
    [db, activeMonth]
  );

  useEffect(() => {
    setUrlInput(appsScriptUrl);
  }, [appsScriptUrl]);

  useEffect(() => {
    if (!downloadFeedback || downloadFeedback.type !== 'success') return;
    const timer = window.setTimeout(() => {
      setDownloadFeedback(null);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [downloadFeedback]);

  useEffect(() => {
    if (!urlFeedback || urlFeedback.type !== 'success') return;
    const timer = window.setTimeout(() => {
      setUrlFeedback(null);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [urlFeedback]);

  const isCustomUrl = Boolean(isCustomAppsScriptUrl);
  const isAnyDownloadBusy = downloadingExcelTab !== null || downloadingPdfTab !== null;

  const handleDownloadTabExcel = async (tab: DownloadableExcelTab) => {
    if (!onDownloadExcelSheet || isAnyDownloadBusy) return;
    setDownloadingExcelTab(tab);
    setDownloadFeedback(null);
    try {
      const res = await onDownloadExcelSheet(tab, activeMonth);
      setDownloadFeedback({
        type: res.ok ? 'success' : 'error',
        text: res.message,
      });
    } finally {
      setDownloadingExcelTab(null);
    }
  };

  const handleDownloadTabPdf = async (tab: DownloadableSheetTab | 'Menstrual Log') => {
    if (isAnyDownloadBusy) return;
    if (tab === 'Menstrual Log') {
      if (!onDownloadMenstrualPdf) return;
      setDownloadingPdfTab('Menstrual Log');
      setDownloadFeedback(null);
      try {
        const res = await onDownloadMenstrualPdf(activeMonth);
        setDownloadFeedback({
          type: res.ok ? 'success' : 'error',
          text: res.message,
        });
      } finally {
        setDownloadingPdfTab(null);
      }
      return;
    }
    setDownloadingPdfTab(tab);
    setDownloadFeedback(null);
    try {
      const res = await downloadSheetPdf(tab, db, { month: activeMonth });
      setDownloadFeedback({
        type: res.ok ? 'success' : 'error',
        text: res.message,
      });
    } finally {
      setDownloadingPdfTab(null);
    }
  };

  const handleCheckConnection = async () => {
    if (!onSyncFromSheets || isSyncing) return;
    setIsSyncing(true);
    try {
      await onSyncFromSheets();
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSaveAppsScriptUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateAppsScriptUrl || isSavingUrl) return;
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setUrlFeedback({
        type: 'error',
        text: 'Please paste a deployed Google Apps Script Web App URL.',
      });
      return;
    }
    setIsSavingUrl(true);
    setUrlFeedback(null);
    try {
      const res = await onUpdateAppsScriptUrl(trimmed, {
        pushBackup: pushOnSwitch,
      });
      setUrlFeedback({
        type: res.ok ? 'success' : 'error',
        text: res.message,
      });
    } finally {
      setIsSavingUrl(false);
    }
  };

  const handleResetDefaultUrl = async () => {
    if (!onUpdateAppsScriptUrl || isSavingUrl) return;
    setIsSavingUrl(true);
    setUrlFeedback(null);
    try {
      const res = await onUpdateAppsScriptUrl('', {
        resetDefault: true,
        pushBackup: false,
      });
      setUrlFeedback({
        type: res.ok ? 'success' : 'error',
        text: res.message,
      });
    } finally {
      setIsSavingUrl(false);
    }
  };

  const handlePushBackupNow = async () => {
    if (!onPushFullBackup || isPushing) return;
    setIsPushing(true);
    setUrlFeedback(null);
    try {
      const res = await onPushFullBackup();
      setUrlFeedback({
        type: res.ok ? 'success' : 'error',
        text: res.message,
      });
    } finally {
      setIsPushing(false);
    }
  };

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_CODE);
      setCopiedCode(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedCode(false);
      }, 2500);
    } catch {
      // Fallback ignored if clipboard blocked in iframe
    }
  };

  const sheets: Array<{
    tab: Exclude<DownloadableSheetTab, 'All'> | 'Menstrual Log';
    title: string;
    description: string;
    countLabel: string;
    supportsPdf?: boolean;
    supportsExcel: boolean;
    icon: React.ReactNode;
  }> = [
    {
      tab: 'Students',
      title: 'Students Roster',
      description: 'Formatted student roster organized by class section, roll number, GR number, and status.',
      countLabel: `${previewDb.students.length} ${previewDb.students.length === 1 ? 'student' : 'students'}${activeMonth ? ' (current roster)' : ''}`,
      supportsExcel: true,
      icon: <Users className="w-4 h-4 text-teal-700" />,
    },
    {
      tab: 'Visits',
      title: 'Infirmary Visits Register',
      description: 'Complete infirmary visit register with dates, symptoms, observations, care given, and medicines.',
      countLabel: `${previewDb.visits.length} ${previewDb.visits.length === 1 ? 'visit' : 'visits'}`,
      supportsExcel: true,
      icon: <ClipboardList className="w-4 h-4 text-teal-700" />,
    },
    {
      tab: 'Measurements',
      title: 'Height, Weight & BMI',
      description: 'Student height, weight, and auto-calculated BMI growth history across all classes.',
      countLabel: `${previewDb.measurements.length} ${previewDb.measurements.length === 1 ? 'record' : 'records'}`,
      supportsExcel: true,
      icon: <Ruler className="w-4 h-4 text-teal-700" />,
    },
    {
      tab: 'Health Profiles',
      title: 'Allergies & Health Profiles',
      description: 'Active and resolved allergies, chronic conditions, and medical notes linked to each student.',
      countLabel: `${previewDb.healthProfiles.length} ${previewDb.healthProfiles.length === 1 ? 'entry' : 'entries'}`,
      supportsExcel: true,
      icon: <HeartPulse className="w-4 h-4 text-teal-700" />,
    },
    {
      tab: 'Medicines',
      title: 'Medicines Stock',
      description: 'Current infirmary medicines stock, form & strength, expiry dates, and low-stock status.',
      countLabel: `${(previewDb.medicines || []).length} ${(previewDb.medicines || []).length === 1 ? 'medicine' : 'medicines'}${activeMonth ? ' (live stock)' : ''}`,
      supportsExcel: true,
      icon: <Pill className="w-4 h-4 text-teal-700" />,
    },
    {
      tab: 'Items',
      title: 'Supplies & Items Stock',
      description: 'Bandages, sterile gauze, cotton, hygiene supplies, and infirmary consumables stock.',
      countLabel: `${(previewDb.items || []).length} ${(previewDb.items || []).length === 1 ? 'item' : 'items'}${activeMonth ? ' (live stock)' : ''}`,
      supportsExcel: true,
      icon: <Package className="w-4 h-4 text-teal-700" />,
    },
    {
      tab: 'Bills',
      title: 'Bills & Pharmacy Receipts',
      description: 'Infirmary purchase bills, pharmacy invoice numbers, amounts, notes, and Drive receipt links.',
      countLabel: `${(previewDb.bills || []).length} ${(previewDb.bills || []).length === 1 ? 'bill' : 'bills'}`,
      supportsExcel: true,
      icon: <Receipt className="w-4 h-4 text-teal-700" />,
    },
    {
      tab: 'Stock Ledger',
      title: 'Stock History',
      description: 'History of medicines used, bills restocked, and manual stock updates.',
      countLabel: `${(previewDb.stockTransactions || []).length} ${(previewDb.stockTransactions || []).length === 1 ? 'movement' : 'movements'}`,
      supportsExcel: true,
      icon: <History className="w-4 h-4 text-teal-700" />,
    },
    {
      tab: 'Doctor Visits',
      title: 'Weekly Doctor Visits',
      description: 'Weekly doctor rounds with student complaints and prescriptions.',
      countLabel:
        (previewDb.doctorVisitCases || []).length > 0
          ? `${(previewDb.doctorVisitCases || []).length} ${(previewDb.doctorVisitCases || []).length === 1 ? 'consultation' : 'consultations'}`
          : `${(previewDb.doctorVisits || []).length} ${(previewDb.doctorVisits || []).length === 1 ? 'session' : 'sessions'}`,
      supportsExcel: true,
      icon: <Stethoscope className="w-4 h-4 text-teal-700" />,
    },
    {
      tab: 'External OPD',
      title: 'External OPD Referrals',
      description: 'Hospital and clinic visits, escort details, follow-up dates, and OPD slip links.',
      countLabel: `${(previewDb.opdRecords || []).length} ${(previewDb.opdRecords || []).length === 1 ? 'referral' : 'referrals'}`,
      supportsExcel: true,
      icon: <Building2 className="w-4 h-4 text-teal-700" />,
    },
    {
      tab: 'Medical Camps',
      title: 'Medical Camps & Screenings',
      description: 'School dental, eye, vaccination, and general health camps with screening notes.',
      countLabel:
        (previewDb.campScreenings || []).length > 0
          ? `${(previewDb.campScreenings || []).length} ${(previewDb.campScreenings || []).length === 1 ? 'screening' : 'screenings'}`
          : `${(previewDb.medicalCamps || []).length} ${(previewDb.medicalCamps || []).length === 1 ? 'camp' : 'camps'}`,
      supportsExcel: true,
      icon: <HeartPulse className="w-4 h-4 text-teal-700" />,
    },
    {
      tab: 'Annual Checkups',
      title: 'Annual Health Checkups',
      description: 'Yearly checkup records including height, weight, BMI, vision, dental, and ENT.',
      countLabel: `${(previewDb.annualCheckups || []).length} ${(previewDb.annualCheckups || []).length === 1 ? 'checkup' : 'checkups'}`,
      supportsExcel: true,
      icon: <ClipboardCheck className="w-4 h-4 text-teal-700" />,
    },
    {
      tab: 'Medical Reports',
      title: 'Student Medical Reports',
      description: 'Lab reports, prescriptions, X-rays, and certificates saved to student profiles.',
      countLabel: `${(previewDb.medicalReports || []).length} ${(previewDb.medicalReports || []).length === 1 ? 'report' : 'reports'}`,
      supportsExcel: true,
      icon: <FileText className="w-4 h-4 text-teal-700" />,
    },
    {
      tab: 'Health Insights',
      title: activeMonthLabel
        ? `Health Insights (${activeMonthLabel})`
        : 'Health Insights (30-Day Summary)',
      description: activeMonthLabel
        ? `Monthly summary of frequent visits and common issues for ${activeMonthLabel}.`
        : 'Summary of frequent visits and common issues across classes.',
      countLabel: activeMonthLabel ? `${previewDb.visits.length} visits` : 'Summary PDF',
      supportsExcel: false,
      icon: <TrendingUp className="w-4 h-4 text-teal-700" />,
    },
    {
      tab: 'Menstrual Log',
      title: 'Menstrual Log (Private)',
      description: 'Private Nurse & Admin download only — password-protected and not included in Download All.',
      countLabel: `${(previewDb.menstrualLogs || []).length} ${(previewDb.menstrualLogs || []).length === 1 ? 'entry' : 'entries'}`,
      supportsPdf: Boolean(onDownloadMenstrualPdf),
      supportsExcel: true,
      icon: <Lock className="w-4 h-4 text-amber-700" />,
    },
  ];

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-zinc-950 font-display tracking-tight">
            {isAdmin ? 'Sheets & Downloads' : 'Download Registers'}
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            {isAdmin
              ? 'Google Sheets backup and printable PDF / Excel registers.'
              : 'Monthly or all-time PDF and Excel sheets for every school register.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
          <button
            type="button"
            disabled={isAnyDownloadBusy}
            onClick={() => handleDownloadTabPdf('All')}
            className="h-9 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 active:scale-[0.99] rounded-xl transition-all inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60 cursor-pointer"
          >
            {downloadingPdfTab === 'All' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileText className="w-3.5 h-3.5" />
            )}
            <span>
              {downloadingPdfTab === 'All'
                ? 'Building PDF...'
                : activeMonthShortLabel
                  ? `Download All PDF (${activeMonthShortLabel})`
                  : 'Download All PDF'}
            </span>
          </button>

          {onDownloadExcelSheet && (
            <button
              type="button"
              disabled={isAnyDownloadBusy}
              onClick={() => void handleDownloadTabExcel('All')}
              className="h-9 px-3.5 text-xs font-medium text-zinc-800 bg-white hover:bg-zinc-50 border border-zinc-200/90 active:scale-[0.99] rounded-xl transition-all inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60 cursor-pointer"
            >
              {downloadingExcelTab === 'All' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5 text-zinc-500" />
              )}
              <span>
                {downloadingExcelTab === 'All'
                  ? 'Building Excel...'
                  : activeMonthShortLabel
                    ? `Download All Excel (${activeMonthShortLabel})`
                    : 'Download All Excel'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* WRITE-PERMISSION ALERT CARD (Shown to both Admin & Nurse when Google Sheets rejects writes) */}
      {sheetsSyncHealth?.writeBlocked && (
        <section
          role="alert"
          data-testid="sheets-setup-permission-alert"
          className="bg-amber-50/90 border border-amber-300/90 rounded-2xl p-5 sm:p-6 space-y-3 text-amber-950"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1.5 min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-amber-950 font-display">
                Google Sheets is currently rejecting writes
              </h2>
              <p className="text-xs text-amber-900 leading-relaxed">
                All school records are safely saved in this app
                {sheetsSyncHealth.unsyncedVisitsCount > 0 || sheetsSyncHealth.unsyncedStockTxnsCount > 0 ? (
                  <>
                    {' '}
                    (
                    <strong>
                      {[
                        sheetsSyncHealth.unsyncedVisitsCount > 0
                          ? `${sheetsSyncHealth.unsyncedVisitsCount} visit${sheetsSyncHealth.unsyncedVisitsCount === 1 ? '' : 's'}`
                          : '',
                        sheetsSyncHealth.unsyncedStockTxnsCount > 0
                          ? `${sheetsSyncHealth.unsyncedStockTxnsCount} stock update${sheetsSyncHealth.unsyncedStockTxnsCount === 1 ? '' : 's'}`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' and ')}
                    </strong>{' '}
                    waiting to upload)
                  </>
                ) : null}
                . Google Apps Script returned a document access permission error when trying to write rows.
              </p>
              {isAdmin ? (
                <ol className="list-decimal list-inside space-y-1 text-xs text-amber-950/90 pt-1 leading-relaxed">
                  <li>
                    Open your school Google Sheet and confirm the Google account that owns the Apps Script has{' '}
                    <strong>Editor</strong> access (and remove any Protected Sheet/Range locks on the{' '}
                    <code className="font-mono text-[11px]">Visits</code>,{' '}
                    <code className="font-mono text-[11px]">Medicines</code>,{' '}
                    <code className="font-mono text-[11px]">Items</code>, and{' '}
                    <code className="font-mono text-[11px]">Stock Transactions</code> tabs).
                  </li>
                  <li>
                    In Google Sheets go to <strong>Extensions &rarr; Apps Script</strong>, paste the updated{' '}
                    <code className="font-mono text-[11px]">Code.gs</code> below, and click{' '}
                    <strong>Deploy &rarr; Manage deployments &rarr; Edit &rarr; New version</strong> with{' '}
                    <strong>Execute as: Me</strong> and <strong>Who has access: Anyone</strong>.
                  </li>
                  <li>
                    Click <strong>Push Full Backup</strong> below &mdash; every waiting visit and stock update will upload automatically.
                  </li>
                </ol>
              ) : (
                <p className="text-xs text-amber-900 leading-relaxed pt-0.5">
                  Please use <strong>Download All PDF</strong> or <strong>Download All Excel</strong> above to keep an offline copy at the end of your shift until the school Admin restores Google Sheet write access.
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* ADMIN-ONLY: School Google Sheet Connection Status */}
      {isAdmin && (
        <section className="bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-zinc-950 font-display">
                School Google Sheet Connection
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                Automated two-way sync with your school Google Sheet backup.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {onPushFullBackup && (
                <button
                  type="button"
                  onClick={handlePushBackupNow}
                  disabled={isPushing}
                  className="h-9 px-3.5 text-xs font-medium text-zinc-800 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-all disabled:opacity-60 cursor-pointer"
                >
                  <UploadCloud className="w-3.5 h-3.5 text-zinc-500" />
                  <span>{isPushing ? 'Backing Up...' : 'Push Full Backup'}</span>
                </button>
              )}
              {onSyncFromSheets && (
                <button
                  type="button"
                  onClick={handleCheckConnection}
                  disabled={isSyncing}
                  className="h-9 px-3.5 text-xs font-medium text-zinc-800 bg-zinc-100/80 hover:bg-zinc-200/70 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-all disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 text-zinc-600 ${isSyncing ? 'animate-spin' : ''}`}
                  />
                  <span>{isSyncing ? 'Checking...' : 'Check Connection'}</span>
                </button>
              )}
            </div>
          </div>

          <div
            className={`px-4 py-3 rounded-xl border text-xs break-words ${
              sheetsSyncHealth?.writeBlocked
                ? 'bg-amber-50/70 border-amber-200 text-amber-950'
                : 'bg-zinc-50 border-zinc-200/70 text-zinc-700'
            }`}
          >
            {syncStatusMessage ||
              `Connected to Google Sheet backend (${db.students.length} students, ${db.visits.length} visits).`}
          </div>
        </section>
      )}

      {/* Downloadable PDF & Protected Excel Sheets List */}
      <section className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
        {/* Export Period Bar (All Time vs Monthly) */}
        <div className="px-4 sm:px-6 py-3.5 bg-zinc-50/70 border-b border-zinc-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-zinc-900 uppercase tracking-wider">
              {activeMonthLabel ? `Monthly Registers · ${activeMonthLabel}` : 'Downloadable Registers · All Time'}
            </h2>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              {activeMonthLabel
                ? `Exports include records dated in ${activeMonthLabel} (Students & Stock show current snapshots).`
                : 'Switch to Monthly to download any register or combined report for a specific calendar month.'}
            </p>
          </div>
          <ExportPeriodPicker
            mode={exportPeriodMode}
            month={exportMonth}
            availableMonths={availableMonths}
            onModeChange={(nextMode) => {
              setDownloadFeedback(null);
              setExportPeriodMode(nextMode);
            }}
            onMonthChange={(nextMonth) => {
              setDownloadFeedback(null);
              setExportMonth(nextMonth);
            }}
            disabled={isAnyDownloadBusy}
          />
        </div>

        {downloadFeedback && (
          <div
            className={`banner-enter px-5 py-2.5 text-xs border-b flex items-center justify-between gap-2 ${
              downloadFeedback.type === 'success'
                ? 'bg-emerald-50/70 border-emerald-200/70 text-emerald-900'
                : 'bg-rose-50/80 border-rose-200/70 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {downloadFeedback.type === 'success' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 text-rose-700 shrink-0" />
              )}
              <span className="truncate">{downloadFeedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setDownloadFeedback(null)}
              aria-label="Dismiss notification"
              className="p-1 rounded-lg text-current opacity-60 hover:opacity-100 hover:bg-black/5 transition-opacity shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="divide-y divide-zinc-100">
          {sheets.map((sheet) => {
            const isBusyPdf = downloadingPdfTab === sheet.tab;
            const isBusyExcel = downloadingExcelTab === sheet.tab;
            return (
              <div
                key={sheet.tab}
                className="p-4 sm:px-6 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-50/70 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm font-medium text-zinc-950">
                      {sheet.title}
                    </h2>
                    <span className="text-xs text-zinc-300" aria-hidden="true">·</span>
                    <span className="text-xs tabular-nums text-zinc-500">
                      {sheet.countLabel}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                    {sheet.description}
                  </p>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
                  {sheet.supportsPdf !== false && (
                    <button
                      type="button"
                      disabled={isAnyDownloadBusy}
                      onClick={() => void handleDownloadTabPdf(sheet.tab)}
                      title={
                        sheet.tab === 'Menstrual Log'
                          ? 'Download password-protected Menstrual Log PDF (.pdf)'
                          : `Download ${sheet.title} PDF (.pdf)`
                      }
                      className="h-8 px-3 text-xs font-medium text-zinc-800 bg-white hover:bg-zinc-50 active:scale-[0.99] border border-zinc-200/90 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all disabled:opacity-60 cursor-pointer"
                    >
                      {isBusyPdf ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-zinc-400" />
                      )}
                      <span>{isBusyPdf ? 'Building...' : 'PDF'}</span>
                    </button>
                  )}

                  {sheet.supportsExcel && onDownloadExcelSheet && (
                    <button
                      type="button"
                      disabled={isAnyDownloadBusy}
                      onClick={() => void handleDownloadTabExcel(sheet.tab as DownloadableExcelTab)}
                      title={
                        sheet.tab === 'Menstrual Log'
                          ? 'Download password-protected Menstrual Log Excel (.xlsx)'
                          : `Download ${sheet.title} Excel (.xlsx)`
                      }
                      className="h-8 px-3 text-xs font-medium text-zinc-700 bg-zinc-100/80 hover:bg-zinc-200/70 active:scale-[0.99] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all disabled:opacity-60 cursor-pointer"
                    >
                      {isBusyExcel ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3 h-3 text-zinc-500" />
                      )}
                      <span>{isBusyExcel ? 'Building...' : 'Excel'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ADMIN-ONLY: Apps Script Backend (Code.gs) & Editable Web App Link */}
      {isAdmin && (
        <section className="bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-6 space-y-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-zinc-950 font-display">
                Apps Script Backend (Code.gs)
              </h2>
              <span
                data-testid="code-gs-version-label"
                className="text-xs font-mono text-zinc-500 tabular-nums"
              >
                v{APPS_SCRIPT_VERSION} · Updated {APPS_SCRIPT_UPDATED_DATE}
              </span>
            </div>
            <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
              Updated with all 18 tabs (Students, Visits, Measurements, Health Profiles, Users, Medicines, Items, Stock Transactions, Bills, Settings, Doctor Visits, Doctor Visit Cases, OPD, Medical Camps, Camp Screenings, Annual Checkups, Medical Reports, and private Menstrual Log) plus automatic Google Drive photo archiving in &ldquo;SVA Infirmary Documents&rdquo; (including &ldquo;Student Medical Reports&rdquo;). Paste this updated Code.gs into Apps Script, run <code className="font-mono text-zinc-700">setupSpreadsheet</code> once (existing tabs stay untouched), and redeploy a new Web App version.
            </p>
          </div>

          {/* Update Apps Script Web App Link Form */}
          {onUpdateAppsScriptUrl && (
            <form
              onSubmit={handleSaveAppsScriptUrl}
              className="pt-4 border-t border-zinc-100 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label
                  htmlFor="apps-script-url-input"
                  className="text-xs font-medium text-zinc-700 flex items-center gap-1.5"
                >
                  <Link2 className="w-3.5 h-3.5 text-zinc-500" />
                  Apps Script Web App Link (Backup Sheet Endpoint)
                </label>
                {isCustomUrl && (
                  <button
                    type="button"
                    disabled={isSavingUrl}
                    onClick={handleResetDefaultUrl}
                    className="text-xs font-medium text-zinc-500 hover:text-zinc-900 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset to Default School Link
                  </button>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="apps-script-url-input"
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="flex-1 h-10 px-3.5 text-xs font-mono text-zinc-800 bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 transition-colors"
                />
                <button
                  type="submit"
                  disabled={isSavingUrl}
                  className="h-10 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 active:scale-[0.99] rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isSavingUrl ? 'Updating...' : 'Update Link & Sync'}</span>
                </button>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-zinc-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={pushOnSwitch}
                  onChange={(e) => setPushOnSwitch(e.target.checked)}
                  className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                />
                <span>
                  Push all current students, visits, measurements, health profiles &amp; staff accounts to this sheet on save
                </span>
              </label>

              {urlFeedback && (
                <div
                  role={urlFeedback.type === 'error' ? 'alert' : 'status'}
                  className={`banner-enter p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
                    urlFeedback.type === 'success'
                      ? 'bg-emerald-50/90 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50/90 border-rose-200 text-rose-900'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {urlFeedback.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    )}
                    <span>{urlFeedback.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUrlFeedback(null)}
                    aria-label="Dismiss notification"
                    className="p-1 rounded-lg text-current opacity-60 hover:opacity-100 hover:bg-black/5 transition-opacity shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </form>
          )}

          {/* View & Copy Code.gs Controls */}
          <div className="pt-4 border-t border-zinc-100 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCode((v) => !v)}
                className="h-9 px-3.5 text-xs font-medium text-zinc-800 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {showCode ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <span>{showCode ? 'Hide Code.gs' : 'View Code.gs'}</span>
              </button>

              <button
                type="button"
                onClick={handleCopyCode}
                className="h-9 px-3.5 text-xs font-medium text-zinc-800 bg-zinc-100/80 hover:bg-zinc-200/70 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    <span className="text-emerald-800">Copied Code.gs</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-zinc-600" />
                    <span>Copy Code.gs</span>
                  </>
                )}
              </button>
            </div>

            {showCode && (
              <pre className="p-4 rounded-xl bg-zinc-950 text-zinc-100 text-xs font-mono overflow-x-auto max-h-96 overflow-y-auto leading-relaxed">
                <code>{GOOGLE_APPS_SCRIPT_CODE}</code>
              </pre>
            )}
          </div>
        </section>
      )}
    </div>
  );
};

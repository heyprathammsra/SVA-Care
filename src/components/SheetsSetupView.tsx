import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Download,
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
  FileSpreadsheet,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Printer,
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
  shiftYearMonth,
  type NurseDatabase,
  type SheetsSyncHealth,
} from '../utils/nurseLogic';
import {
  downloadPrintReportPdf,
  downloadSheetPdf,
  type DownloadableExcelTab,
  type DownloadableSheetTab,
} from '../utils/pdfExport';
import { buildMonthlyPrincipalReportData } from '../utils/principalReport';
import { downloadPrincipalReportDocx } from '../utils/principalReportDocx';
import { buildBursarMonthlyStockReport } from '../utils/bursarStockReport';
import { downloadBursarStockReportExcel } from '../utils/bursarStockReportExcel';
import { CustomSelect } from './CustomSelect';
import { ExportPeriodPicker, type ExportPeriodMode } from './ExportPeriodPicker';

export type { DownloadableExcelTab, DownloadableSheetTab };

export type ExcelImportKind = 'students' | 'visits';

export interface ExcelImportRowError {
  rowNumber: number;
  message: string;
}

export interface ExcelImportPreviewSummary {
  kind: ExcelImportKind;
  sheetName: string;
  totalRows: number;
  validRows: number;
  createCount: number;
  updateCount: number;
  duplicateOrUnchangedCount: number;
  errorCount: number;
  newClasses: string[];
  errors: ExcelImportRowError[];
  previewRows: Array<Record<string, string>>;
}

export interface SheetsActionResult {
  ok: boolean;
  message: string;
}

export interface ExcelImportPreviewActionResult {
  ok: boolean;
  message?: string;
  preview?: ExcelImportPreviewSummary;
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
  onOpenPrincipalReport?: (month: string) => void;
  onOpenBursarReport?: (month: string) => void;
  onDownloadImportTemplate?: (kind: ExcelImportKind) => Promise<SheetsActionResult>;
  onPreviewExcelImport?: (payload: {
    kind: ExcelImportKind;
    fileName: string;
    fileBase64: string;
  }) => Promise<ExcelImportPreviewActionResult>;
  onCommitExcelImport?: (payload: {
    kind: ExcelImportKind;
    fileName: string;
    fileBase64: string;
  }) => Promise<SheetsActionResult>;
  syncStatusMessage?: string | null;
  sheetsSyncHealth?: SheetsSyncHealth | null;
  onBackToHome?: () => void;
}

const MAX_CLIENT_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] || '' : result;
      if (!base64) {
        reject(new Error('Could not read file content.'));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.readAsDataURL(file);
  });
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
  onOpenPrincipalReport,
  onOpenBursarReport,
  onDownloadImportTemplate,
  onPreviewExcelImport,
  onCommitExcelImport,
  syncStatusMessage,
  sheetsSyncHealth,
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

  // Excel Upload state
  const [importKind, setImportKind] = useState<ExcelImportKind>('visits');
  const [selectedImportFile, setSelectedImportFile] = useState<{
    name: string;
    base64: string;
  } | null>(null);
  const [importPreview, setImportPreview] = useState<ExcelImportPreviewSummary | null>(null);
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);
  const [isPreviewingImport, setIsPreviewingImport] = useState(false);
  const [isCommittingImport, setIsCommittingImport] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [exportPeriodMode, setExportPeriodMode] = useState<ExportPeriodMode>('all');
  const [exportMonth, setExportMonth] = useState<string>(() => getCurrentLocalYearMonth());
  const [principalMonth, setPrincipalMonth] = useState<string>(() => getCurrentLocalYearMonth());
  const [isDownloadingPrincipalPdf, setIsDownloadingPrincipalPdf] = useState(false);
  const [isDownloadingPrincipalWord, setIsDownloadingPrincipalWord] = useState(false);
  const [bursarMonth, setBursarMonth] = useState<string>(() => getCurrentLocalYearMonth());
  const [isDownloadingBursarPdf, setIsDownloadingBursarPdf] = useState(false);
  const [isDownloadingBursarExcel, setIsDownloadingBursarExcel] = useState(false);

  const currentYearMonth = getCurrentLocalYearMonth();
  const availableMonths = useMemo(() => getAvailableMonths(db), [db]);
  const principalMonthOptions = useMemo(() => {
    const list = availableMonths.includes(principalMonth)
      ? availableMonths
      : [principalMonth, ...availableMonths].sort((a, b) => b.localeCompare(a));
    return list.map((ym) => ({
      value: ym,
      label: formatYearMonthLabel(ym),
    }));
  }, [availableMonths, principalMonth]);
  const principalReportPreview = useMemo(
    () => buildMonthlyPrincipalReportData(db, principalMonth),
    [db, principalMonth]
  );
  const canStepPrincipalForward = shiftYearMonth(principalMonth, 1) <= currentYearMonth;

  const bursarMonthOptions = useMemo(() => {
    const list = availableMonths.includes(bursarMonth)
      ? availableMonths
      : [bursarMonth, ...availableMonths].sort((a, b) => b.localeCompare(a));
    return list.map((ym) => ({
      value: ym,
      label: formatYearMonthLabel(ym),
    }));
  }, [availableMonths, bursarMonth]);
  const bursarReportPreview = useMemo(
    () => buildBursarMonthlyStockReport(db, bursarMonth),
    [db, bursarMonth]
  );
  const canStepBursarForward = shiftYearMonth(bursarMonth, 1) <= currentYearMonth;

  const handleDownloadPrincipalPdf = async () => {
    if (isDownloadingPrincipalPdf) return;
    setIsDownloadingPrincipalPdf(true);
    try {
      const filename = await downloadPrintReportPdf({
        type: 'monthly-principal-report',
        report: principalReportPreview,
      });
      setDownloadFeedback({
        type: 'success',
        text: `Downloaded ${principalReportPreview.monthLabel} report: ${filename}`,
      });
    } catch (err) {
      setDownloadFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not download report PDF.',
      });
    } finally {
      setIsDownloadingPrincipalPdf(false);
    }
  };

  const handleDownloadPrincipalWord = async () => {
    if (isDownloadingPrincipalWord) return;
    setIsDownloadingPrincipalWord(true);
    try {
      const filename = await downloadPrincipalReportDocx(principalReportPreview);
      setDownloadFeedback({
        type: 'success',
        text: `Downloaded ${principalReportPreview.monthLabel} Word report: ${filename}`,
      });
    } catch (err) {
      setDownloadFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not download Word report.',
      });
    } finally {
      setIsDownloadingPrincipalWord(false);
    }
  };

  const handleDownloadBursarPdf = async () => {
    if (isDownloadingBursarPdf) return;
    setIsDownloadingBursarPdf(true);
    try {
      const filename = await downloadPrintReportPdf({
        type: 'monthly-bursar-stock-report',
        report: bursarReportPreview,
      });
      setDownloadFeedback({
        type: 'success',
        text: `Downloaded ${bursarReportPreview.monthLabel} stock report: ${filename}`,
      });
    } catch (err) {
      setDownloadFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not download stock report PDF.',
      });
    } finally {
      setIsDownloadingBursarPdf(false);
    }
  };

  const handleDownloadBursarExcel = async () => {
    if (isDownloadingBursarExcel) return;
    setIsDownloadingBursarExcel(true);
    try {
      const filename = await downloadBursarStockReportExcel(bursarReportPreview);
      setDownloadFeedback({
        type: 'success',
        text: `Downloaded ${bursarReportPreview.monthLabel} Excel report: ${filename}`,
      });
    } catch (err) {
      setDownloadFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not download Excel stock report.',
      });
    } finally {
      setIsDownloadingBursarExcel(false);
    }
  };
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

  const handleClearImportSelection = () => {
    setSelectedImportFile(null);
    setImportPreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSwitchImportKind = (nextKind: ExcelImportKind) => {
    if (nextKind === importKind) return;
    setImportKind(nextKind);
    setImportFeedback(null);
    handleClearImportSelection();
  };

  const handleDownloadTemplate = async () => {
    if (!onDownloadImportTemplate || isDownloadingTemplate) return;
    setIsDownloadingTemplate(true);
    setImportFeedback(null);
    try {
      const res = await onDownloadImportTemplate(importKind);
      if (!res.ok) {
        setImportFeedback({ type: 'error', text: res.message });
      }
    } finally {
      setIsDownloadingTemplate(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onPreviewExcelImport) return;
    setImportFeedback(null);
    setImportPreview(null);

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.csv')) {
      setImportFeedback({
        type: 'error',
        text: 'Please choose an Excel (.xlsx) or CSV (.csv) file.',
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size === 0 || file.size > MAX_CLIENT_UPLOAD_BYTES) {
      setImportFeedback({
        type: 'error',
        text: 'File is empty or exceeds the 8 MB upload limit.',
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setIsPreviewingImport(true);
    try {
      const base64 = await readFileAsBase64(file);
      setSelectedImportFile({ name: file.name, base64 });
      const res = await onPreviewExcelImport({
        kind: importKind,
        fileName: file.name,
        fileBase64: base64,
      });
      if (!res.ok || !res.preview) {
        setImportFeedback({
          type: 'error',
          text: res.message || 'Unable to parse this file.',
        });
        setSelectedImportFile(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
      setImportPreview(res.preview);
    } catch (err) {
      setImportFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to read the selected file.',
      });
      setSelectedImportFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } finally {
      setIsPreviewingImport(false);
    }
  };

  const handleCommitImport = async () => {
    if (!onCommitExcelImport || !selectedImportFile || !importPreview || isCommittingImport) return;
    setIsCommittingImport(true);
    setImportFeedback(null);
    try {
      const res = await onCommitExcelImport({
        kind: importKind,
        fileName: selectedImportFile.name,
        fileBase64: selectedImportFile.base64,
      });
      setImportFeedback({
        type: res.ok ? 'success' : 'error',
        text: res.message,
      });
      if (res.ok) {
        handleClearImportSelection();
      }
    } finally {
      setIsCommittingImport(false);
    }
  };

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
      icon: <Users className="w-4 h-4 text-zinc-500" />,
    },
    {
      tab: 'Visits',
      title: 'Infirmary Visits Register',
      description: 'Complete infirmary visit register with dates, symptoms, observations, care given, and medicines.',
      countLabel: `${previewDb.visits.length} ${previewDb.visits.length === 1 ? 'visit' : 'visits'}`,
      supportsExcel: true,
      icon: <ClipboardList className="w-4 h-4 text-zinc-500" />,
    },
    {
      tab: 'Measurements',
      title: 'Height, Weight & BMI',
      description: 'Student height, weight, and auto-calculated BMI growth history across all classes.',
      countLabel: `${previewDb.measurements.length} ${previewDb.measurements.length === 1 ? 'record' : 'records'}`,
      supportsExcel: true,
      icon: <Ruler className="w-4 h-4 text-zinc-500" />,
    },
    {
      tab: 'Health Profiles',
      title: 'Allergies & Health Profiles',
      description: 'Active and resolved allergies, chronic conditions, and medical notes linked to each student.',
      countLabel: `${previewDb.healthProfiles.length} ${previewDb.healthProfiles.length === 1 ? 'entry' : 'entries'}`,
      supportsExcel: true,
      icon: <HeartPulse className="w-4 h-4 text-zinc-500" />,
    },
    {
      tab: 'Medicines',
      title: 'Medicines Stock',
      description: 'Current infirmary medicines stock, form & strength, expiry dates, and low-stock status.',
      countLabel: `${(previewDb.medicines || []).length} ${(previewDb.medicines || []).length === 1 ? 'medicine' : 'medicines'}${activeMonth ? ' (live stock)' : ''}`,
      supportsExcel: true,
      icon: <Pill className="w-4 h-4 text-zinc-500" />,
    },
    {
      tab: 'Items',
      title: 'Supplies & Items Stock',
      description: 'Bandages, sterile gauze, cotton, hygiene supplies, and infirmary consumables stock.',
      countLabel: `${(previewDb.items || []).length} ${(previewDb.items || []).length === 1 ? 'item' : 'items'}${activeMonth ? ' (live stock)' : ''}`,
      supportsExcel: true,
      icon: <Package className="w-4 h-4 text-zinc-500" />,
    },
    {
      tab: 'Bills',
      title: 'Bills & Pharmacy Receipts',
      description: 'Infirmary purchase bills, pharmacy invoice numbers, amounts, notes, and Drive receipt links.',
      countLabel: `${(previewDb.bills || []).length} ${(previewDb.bills || []).length === 1 ? 'bill' : 'bills'}`,
      supportsExcel: true,
      icon: <Receipt className="w-4 h-4 text-zinc-500" />,
    },
    {
      tab: 'Stock Ledger',
      title: 'Stock History',
      description: 'History of medicines used, bills restocked, and manual stock updates.',
      countLabel: `${(previewDb.stockTransactions || []).length} ${(previewDb.stockTransactions || []).length === 1 ? 'movement' : 'movements'}`,
      supportsExcel: true,
      icon: <History className="w-4 h-4 text-zinc-500" />,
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
      icon: <Stethoscope className="w-4 h-4 text-zinc-500" />,
    },
    {
      tab: 'External OPD',
      title: 'External OPD Referrals',
      description: 'Hospital and clinic visits, escort details, follow-up dates, and OPD slip links.',
      countLabel: `${(previewDb.opdRecords || []).length} ${(previewDb.opdRecords || []).length === 1 ? 'referral' : 'referrals'}`,
      supportsExcel: true,
      icon: <Building2 className="w-4 h-4 text-zinc-500" />,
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
      icon: <HeartPulse className="w-4 h-4 text-zinc-500" />,
    },
    {
      tab: 'Annual Checkups',
      title: 'Annual Health Checkups',
      description: 'Yearly checkup records including height, weight, BMI, vision, dental, and ENT.',
      countLabel: `${(previewDb.annualCheckups || []).length} ${(previewDb.annualCheckups || []).length === 1 ? 'checkup' : 'checkups'}`,
      supportsExcel: true,
      icon: <ClipboardCheck className="w-4 h-4 text-zinc-500" />,
    },
    {
      tab: 'Medical Reports',
      title: 'Student Medical Reports',
      description: 'Lab reports, prescriptions, X-rays, and certificates saved to student profiles.',
      countLabel: `${(previewDb.medicalReports || []).length} ${(previewDb.medicalReports || []).length === 1 ? 'report' : 'reports'}`,
      supportsExcel: true,
      icon: <FileText className="w-4 h-4 text-zinc-500" />,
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
      icon: <TrendingUp className="w-4 h-4 text-zinc-500" />,
    },
    {
      tab: 'Menstrual Log',
      title: 'Menstrual Log (Private)',
      description: 'Private Nurse & Admin download only — excluded from Download All.',
      countLabel: `${(previewDb.menstrualLogs || []).length} ${(previewDb.menstrualLogs || []).length === 1 ? 'entry' : 'entries'}`,
      supportsPdf: Boolean(onDownloadMenstrualPdf),
      supportsExcel: true,
      icon: <Lock className="w-4 h-4 text-zinc-500" />,
    },
  ];

  const importReadyCount = importPreview
    ? importPreview.createCount + importPreview.updateCount
    : 0;

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-zinc-950 font-display tracking-tight">
            {isAdmin ? 'Sheets & Downloads' : 'Registers & Excel'}
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            {isAdmin
              ? 'Upload Excel sheets, manage Google Sheets backup, and download printable PDF or Excel registers.'
              : 'Upload students or visits via Excel and download monthly or all-time registers.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
          <button
            type="button"
            disabled={isAnyDownloadBusy}
            onClick={() => handleDownloadTabPdf('All')}
            className="h-9 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 active:scale-[0.99] rounded-xl transition-all inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60 cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.18)]"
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

      {/* PRINCIPAL MONTHLY REPORT: HEALTH AND INFIRMARY LOG */}
      <section
        data-testid="principal-report-card"
        className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.025)]"
      >
        <div className="min-w-0 space-y-1.5">
          <h2 className="text-base font-semibold text-slate-900 font-display">
            Health and Infirmary Log (Principal Report)
          </h2>
          <p className="text-xs text-slate-500 leading-relaxed max-w-2xl">
            Monthly summary comparing OPD consultations, overnight admissions, and external hospital visits with the previous month.
          </p>
          <p className="text-xs text-slate-600 pt-0.5 tabular-nums">
            <span className="font-semibold text-slate-900">{principalReportPreview.monthLabel}:</span>{' '}
            {principalReportPreview.totals.opdConsultations} OPD ·{' '}
            {principalReportPreview.totals.overnightAdmissions} overnight ·{' '}
            {principalReportPreview.totals.externalHospitalVisits} external hospital ·{' '}
            {principalReportPreview.totals.totalReferrals}{' '}
            {principalReportPreview.totals.totalReferrals === 1 ? 'referral' : 'referrals'}
          </p>
        </div>

        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPrincipalMonth((m) => shiftYearMonth(m, -1))}
                aria-label="Previous month"
                title="Previous month"
                className="w-9 h-9 flex items-center justify-center rounded-xl bg-white hover:bg-zinc-50 border border-zinc-200/90 text-zinc-500 hover:text-zinc-950 transition-colors cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <div className="w-[168px]">
                <CustomSelect
                  ariaLabel="Select report month"
                  value={principalMonth}
                  onChange={setPrincipalMonth}
                  options={principalMonthOptions}
                  size="sm"
                  leadingIcon={<Calendar className="w-3.5 h-3.5 text-zinc-400" />}
                  menuMinWidth={176}
                />
              </div>
              <button
                type="button"
                disabled={!canStepPrincipalForward}
                onClick={() => {
                  if (canStepPrincipalForward) {
                    setPrincipalMonth((m) => shiftYearMonth(m, 1));
                  }
                }}
                aria-label="Next month"
                title="Next month"
                className="w-9 h-9 flex items-center justify-center rounded-xl bg-white hover:bg-zinc-50 border border-zinc-200/90 text-zinc-500 hover:text-zinc-950 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed shrink-0"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenPrincipalReport && (
              <button
                type="button"
                onClick={() => onOpenPrincipalReport(principalMonth)}
                className="h-9 px-3.5 text-xs font-medium text-zinc-800 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-zinc-500" />
                <span>Preview &amp; Print</span>
              </button>
            )}

            <button
              type="button"
              disabled={isDownloadingPrincipalWord}
              onClick={() => void handleDownloadPrincipalWord()}
              className="h-9 px-3.5 text-xs font-medium text-zinc-800 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-60 cursor-pointer"
            >
              {isDownloadingPrincipalWord ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-500" />
              ) : (
                <FileText className="w-3.5 h-3.5 text-zinc-500" />
              )}
              <span>{isDownloadingPrincipalWord ? 'Building Word...' : 'Download Word'}</span>
            </button>

            <button
              type="button"
              disabled={isDownloadingPrincipalPdf}
              onClick={() => void handleDownloadPrincipalPdf()}
              className="h-9 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-60 cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.18)]"
            >
              {isDownloadingPrincipalPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileText className="w-3.5 h-3.5" />
              )}
              <span>{isDownloadingPrincipalPdf ? 'Building PDF...' : 'Download PDF'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* BURSAR MONTHLY REPORT: MONTHLY STOCK REPORT */}
      <section
        data-testid="bursar-report-card"
        className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.025)]"
      >
        <div className="min-w-0 space-y-1.5">
          <h2 className="text-base font-semibold text-slate-900 font-display">
            Monthly Stock Report (Bursar Report)
          </h2>
          <p className="text-xs text-slate-500 leading-relaxed max-w-2xl">
            Monthly medicine stock balance sheet with opening stock, received quantities, issued counts, closing balances, and student medicines.
          </p>
          <p className="text-xs text-slate-600 pt-0.5 tabular-nums">
            <span className="font-semibold text-slate-900">{bursarReportPreview.monthLabel}:</span>{' '}
            {bursarReportPreview.totals.totalItems}{' '}
            {bursarReportPreview.totals.totalItems === 1 ? 'item' : 'items'} ·{' '}
            {bursarReportPreview.totals.totalReceived} received ·{' '}
            {bursarReportPreview.totals.totalIssued} issued ·{' '}
            {bursarReportPreview.totals.totalBalance} balance
            {bursarReportPreview.totals.studentMedicineCount > 0 && (
              <>
                {' '}· {bursarReportPreview.totals.studentMedicineCount} student{' '}
                {bursarReportPreview.totals.studentMedicineCount === 1 ? 'medicine' : 'medicines'}
              </>
            )}
          </p>
        </div>

        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setBursarMonth((m) => shiftYearMonth(m, -1))}
                aria-label="Previous month"
                title="Previous month"
                className="w-9 h-9 flex items-center justify-center rounded-xl bg-white hover:bg-zinc-50 border border-zinc-200/90 text-zinc-500 hover:text-zinc-950 transition-colors cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <div className="w-[168px]">
                <CustomSelect
                  ariaLabel="Select stock report month"
                  value={bursarMonth}
                  onChange={setBursarMonth}
                  options={bursarMonthOptions}
                  size="sm"
                  leadingIcon={<Calendar className="w-3.5 h-3.5 text-zinc-400" />}
                  menuMinWidth={176}
                />
              </div>
              <button
                type="button"
                disabled={!canStepBursarForward}
                onClick={() => {
                  if (canStepBursarForward) {
                    setBursarMonth((m) => shiftYearMonth(m, 1));
                  }
                }}
                aria-label="Next month"
                title="Next month"
                className="w-9 h-9 flex items-center justify-center rounded-xl bg-white hover:bg-zinc-50 border border-zinc-200/90 text-zinc-500 hover:text-zinc-950 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed shrink-0"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenBursarReport && (
              <button
                type="button"
                onClick={() => onOpenBursarReport(bursarMonth)}
                className="h-9 px-3.5 text-xs font-medium text-zinc-800 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-zinc-500" />
                <span>Preview &amp; Print</span>
              </button>
            )}

            <button
              type="button"
              disabled={isDownloadingBursarExcel}
              onClick={() => void handleDownloadBursarExcel()}
              className="h-9 px-3.5 text-xs font-medium text-zinc-800 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-60 cursor-pointer"
            >
              {isDownloadingBursarExcel ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-500" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5 text-zinc-500" />
              )}
              <span>{isDownloadingBursarExcel ? 'Building Excel...' : 'Download Excel'}</span>
            </button>

            <button
              type="button"
              disabled={isDownloadingBursarPdf}
              onClick={() => void handleDownloadBursarPdf()}
              className="h-9 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-60 cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.18)]"
            >
              {isDownloadingBursarPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileText className="w-3.5 h-3.5" />
              )}
              <span>{isDownloadingBursarPdf ? 'Building PDF...' : 'Download PDF'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* UPLOAD FROM EXCEL (.XLSX / .CSV) */}
      {onPreviewExcelImport && onCommitExcelImport && (
        <section
          data-testid="excel-import-section"
          className="bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-zinc-950 font-display">
                Upload from Excel
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                {importKind === 'visits'
                  ? 'Upload infirmary visit entries from an Excel (.xlsx) or CSV (.csv) sheet. Rows are previewed and checked against your student roster before saving.'
                  : 'Upload or update the student roster from an Excel (.xlsx) or CSV (.csv) sheet. Existing students are matched by GR number or Class + Roll No.'}
              </p>
            </div>

            {/* Segmented Toggle: Infirmary Visits | Students Roster */}
            <div className="inline-flex items-center p-1 bg-zinc-100/90 rounded-xl self-start sm:self-center shrink-0">
              <button
                type="button"
                data-testid="excel-import-tab-visits"
                onClick={() => handleSwitchImportKind('visits')}
                className={`h-7 px-3 text-xs font-medium rounded-lg transition-all cursor-pointer ${
                  importKind === 'visits'
                    ? 'bg-white text-zinc-950 shadow-2xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Infirmary Visits
              </button>
              <button
                type="button"
                data-testid="excel-import-tab-students"
                onClick={() => handleSwitchImportKind('students')}
                className={`h-7 px-3 text-xs font-medium rounded-lg transition-all cursor-pointer ${
                  importKind === 'students'
                    ? 'bg-white text-zinc-950 shadow-2xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Students Roster
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="text-xs text-zinc-500">
              {importKind === 'visits' ? (
                <span>
                  Columns:{' '}
                  <span className="text-zinc-700 font-medium">
                    Date, Time, Student Name, Class / Section, Roll No, Reason, Observations, Care Provided, Medicine, Dosage
                  </span>
                </span>
              ) : (
                <span>
                  Columns:{' '}
                  <span className="text-zinc-700 font-medium">
                    Full Name, Class / Section, Roll No, GR No (optional), Status
                  </span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onDownloadImportTemplate && (
                <button
                  type="button"
                  data-testid="excel-import-download-template"
                  disabled={isDownloadingTemplate || isPreviewingImport || isCommittingImport}
                  onClick={() => void handleDownloadTemplate()}
                  className="h-9 px-3.5 text-xs font-medium text-zinc-800 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {isDownloadingTemplate ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5 text-zinc-500" />
                  )}
                  <span>
                    {importKind === 'visits'
                      ? 'Visits Template (.xlsx)'
                      : 'Students Template (.xlsx)'}
                  </span>
                </button>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.csv"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
                data-testid="excel-import-file-input"
              />

              <button
                type="button"
                data-testid="excel-import-choose-file"
                disabled={isPreviewingImport || isCommittingImport}
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 active:scale-[0.99] rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-all disabled:opacity-60 cursor-pointer"
              >
                {isPreviewingImport ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                )}
                <span>
                  {isPreviewingImport
                    ? 'Reading Sheet...'
                    : selectedImportFile
                      ? 'Choose Another Sheet'
                      : 'Select Excel / CSV File'}
                </span>
              </button>
            </div>
          </div>

          {importFeedback && (
            <div
              role={importFeedback.type === 'error' ? 'alert' : 'status'}
              data-testid="excel-import-feedback"
              className={`banner-enter px-4 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                importFeedback.type === 'success'
                  ? 'bg-emerald-50/70 border-emerald-200/80 text-emerald-900'
                  : 'bg-rose-50/80 border-rose-200/80 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {importFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 text-rose-700 shrink-0" />
                )}
                <span>{importFeedback.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setImportFeedback(null)}
                aria-label="Dismiss notification"
                className="p-1 rounded-lg text-current opacity-60 hover:opacity-100 hover:bg-black/5 transition-opacity shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {importPreview && selectedImportFile && (
            <div
              data-testid="excel-import-preview-card"
              className="border border-zinc-200/90 rounded-xl overflow-hidden bg-zinc-50/40"
            >
              <div className="px-4 py-3 bg-zinc-50 border-b border-zinc-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-zinc-900 truncate">
                      {selectedImportFile.name}
                    </span>
                    <span className="text-xs text-zinc-400">·</span>
                    <span className="text-xs text-zinc-600 tabular-nums">
                      {importPreview.totalRows} {importPreview.totalRows === 1 ? 'row' : 'rows'} read
                    </span>
                  </div>
                  <p className="text-xs text-zinc-600 tabular-nums">
                    {importPreview.kind === 'students' ? (
                      <>
                        <span className="font-medium text-zinc-900">
                          {importPreview.createCount} new
                        </span>
                        {' · '}
                        <span className="font-medium text-zinc-900">
                          {importPreview.updateCount} updated
                        </span>
                        {' · '}
                        <span>{importPreview.duplicateOrUnchangedCount} unchanged</span>
                        {importPreview.errorCount > 0 && (
                          <>
                            {' · '}
                            <span className="text-rose-700 font-medium">
                              {importPreview.errorCount}{' '}
                              {importPreview.errorCount === 1 ? 'issue' : 'issues'}
                            </span>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="font-medium text-zinc-900">
                          {importPreview.createCount} ready to import
                        </span>
                        {' · '}
                        <span>{importPreview.duplicateOrUnchangedCount} duplicates skipped</span>
                        {importPreview.errorCount > 0 && (
                          <>
                            {' · '}
                            <span className="text-rose-700 font-medium">
                              {importPreview.errorCount}{' '}
                              {importPreview.errorCount === 1 ? 'issue' : 'issues'}
                            </span>
                          </>
                        )}
                      </>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isCommittingImport}
                    onClick={handleClearImportSelection}
                    className="h-8 px-3 text-xs font-medium text-zinc-600 hover:text-zinc-900 bg-white border border-zinc-200/90 rounded-lg transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="excel-import-commit-button"
                    disabled={isCommittingImport || importReadyCount === 0}
                    onClick={() => void handleCommitImport()}
                    className="h-8 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {isCommittingImport ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isCommittingImport
                        ? 'Importing...'
                        : importPreview.kind === 'students'
                          ? `Save ${importReadyCount} ${importReadyCount === 1 ? 'Student' : 'Students'}`
                          : `Import ${importReadyCount} ${importReadyCount === 1 ? 'Visit' : 'Visits'}`}
                    </span>
                  </button>
                </div>
              </div>

              {importPreview.previewRows.length > 0 && (
                <div className="overflow-x-auto">
                  {importPreview.kind === 'visits' ? (
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-zinc-200/80 text-zinc-500 bg-white">
                          <th className="py-2 px-3 font-medium">Row</th>
                          <th className="py-2 px-3 font-medium">Date</th>
                          <th className="py-2 px-3 font-medium">Student</th>
                          <th className="py-2 px-3 font-medium">Reason</th>
                          <th className="py-2 px-3 font-medium">Medicine</th>
                          <th className="py-2 px-3 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 bg-white">
                        {importPreview.previewRows.map((row) => (
                          <tr key={row.Row} className="text-zinc-800">
                            <td className="py-2 px-3 text-zinc-500 tabular-nums">#{row.Row}</td>
                            <td className="py-2 px-3 tabular-nums whitespace-nowrap">
                              {row.Date}
                            </td>
                            <td className="py-2 px-3 font-medium text-zinc-950">
                              {row.Student}
                            </td>
                            <td className="py-2 px-3 text-zinc-700 max-w-xs truncate">
                              {row.Reason}
                            </td>
                            <td className="py-2 px-3 text-zinc-600">{row.Medicine}</td>
                            <td className="py-2 px-3 text-zinc-600 whitespace-nowrap">
                              {row.Status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-zinc-200/80 text-zinc-500 bg-white">
                          <th className="py-2 px-3 font-medium">Row</th>
                          <th className="py-2 px-3 font-medium">Student Name</th>
                          <th className="py-2 px-3 font-medium">Class</th>
                          <th className="py-2 px-3 font-medium">Roll No</th>
                          <th className="py-2 px-3 font-medium">GR No</th>
                          <th className="py-2 px-3 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 bg-white">
                        {importPreview.previewRows.map((row) => (
                          <tr key={row.Row} className="text-zinc-800">
                            <td className="py-2 px-3 text-zinc-500 tabular-nums">#{row.Row}</td>
                            <td className="py-2 px-3 font-medium text-zinc-950">
                              {row['Student Name']}
                            </td>
                            <td className="py-2 px-3 text-zinc-600">{row.Class}</td>
                            <td className="py-2 px-3 text-zinc-600 tabular-nums">
                              #{row['Roll No']}
                            </td>
                            <td className="py-2 px-3 text-zinc-500 tabular-nums">
                              {row['GR No']}
                            </td>
                            <td className="py-2 px-3 text-zinc-600 whitespace-nowrap">
                              {row.Status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {importPreview.errors.length > 0 && (
                <div className="px-4 py-3 bg-rose-50/60 border-t border-rose-200/70 space-y-1">
                  <p className="text-xs font-medium text-rose-900">
                    Rows skipped due to missing or unmatched details:
                  </p>
                  <ul className="text-xs text-rose-800 space-y-0.5 max-h-36 overflow-y-auto">
                    {importPreview.errors.slice(0, 12).map((err, idx) => (
                      <li key={`${err.rowNumber}-${idx}`} className="tabular-nums">
                        {err.rowNumber > 0 ? `Row ${err.rowNumber}: ` : ''}
                        {err.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      )}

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
                    <code className="font-mono text-xs">Visits</code>,{' '}
                    <code className="font-mono text-xs">Medicines</code>,{' '}
                    <code className="font-mono text-xs">Items</code>, and{' '}
                    <code className="font-mono text-xs">Stock Transactions</code> tabs).
                  </li>
                  <li>
                    In Google Sheets go to <strong>Extensions &rarr; Apps Script</strong>, paste the updated{' '}
                    <code className="font-mono text-xs">Code.gs</code> below, and click{' '}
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
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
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
        <div className="px-4 sm:px-6 py-4 bg-slate-50/60 border-b border-slate-200/75 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-zinc-950">
              {activeMonthLabel ? `Monthly Registers · ${activeMonthLabel}` : 'Downloadable Registers · All Time'}
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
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
            role={downloadFeedback.type === 'error' ? 'alert' : 'status'}
            aria-live={downloadFeedback.type === 'error' ? 'assertive' : 'polite'}
            className={`banner-enter px-4 sm:px-5 py-2.5 text-xs border-b flex items-start sm:items-center justify-between gap-2 ${
              downloadFeedback.type === 'success'
                ? 'bg-emerald-50/70 border-emerald-200/70 text-emerald-900'
                : 'bg-rose-50/80 border-rose-200/70 text-rose-900'
            }`}
          >
            <div className="flex items-start sm:items-center gap-2 min-w-0">
              {downloadFeedback.type === 'success' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5 sm:mt-0" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 text-rose-700 shrink-0 mt-0.5 sm:mt-0" />
              )}
              <span className="leading-snug break-words">{downloadFeedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setDownloadFeedback(null)}
              aria-label="Dismiss notification"
              className="w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg text-current opacity-70 hover:opacity-100 hover:bg-black/5 transition-opacity shrink-0 cursor-pointer"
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
                      title={`Download ${sheet.title} PDF (.pdf)`}
                      className="h-8 px-3 text-xs font-medium text-zinc-800 bg-white hover:bg-zinc-50 active:scale-[0.99] border border-zinc-200/90 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all disabled:opacity-60 cursor-pointer"
                    >
                      {isBusyPdf ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-zinc-500" />
                      )}
                      <span>{isBusyPdf ? 'Building...' : 'PDF'}</span>
                    </button>
                  )}

                  {sheet.supportsExcel && onDownloadExcelSheet && (
                    <button
                      type="button"
                      disabled={isAnyDownloadBusy}
                      onClick={() => void handleDownloadTabExcel(sheet.tab as DownloadableExcelTab)}
                      title={`Download ${sheet.title} Excel (.xlsx)`}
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
              Updated with all 23 tabs (18 Infirmary tabs plus 5 School Store tabs: Store Items, Store Staff, Store Transactions, Store Bills, and Store Settings) plus automatic Google Drive photo archiving in &ldquo;SVA Infirmary Documents&rdquo; and &ldquo;School Store Bills&rdquo;. Paste this updated Code.gs into Apps Script, run <code className="font-mono text-zinc-700">setupSpreadsheet</code> once (existing tabs stay untouched), and redeploy a new Web App version.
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

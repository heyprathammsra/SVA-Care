import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import {
  Printer,
  X,
  Download,
  Copy,
  Check,
  ZoomIn,
  ZoomOut,
  Maximize2,
  AlertCircle,
} from 'lucide-react';
import {
  formatMedicineDisplay,
  formatStudentName,
  formatTimeFromDatetime,
  extractDatePart,
  type VisitRecord,
  type DailyLogEntry,
} from '../utils/nurseLogic';
import {
  SCHOOL_NAME,
  SCHOOL_LOGO_URL,
  SCHOOL_LOGO_FALLBACK_URL,
  DEFAULT_STAFF_NAME,
  getTodayLocalDateString,
} from '../utils/seedData';

import {
  downloadPrintReportPdf,
  type PrintReportConfig,
} from '../utils/pdfExport';
import { downloadPrincipalReportDocx } from '../utils/principalReportDocx';
import { downloadBursarStockReportExcel } from '../utils/bursarStockReportExcel';
import { formatBursarQty, paginateBursarReportSheets } from '../utils/bursarStockReport';
import { FormattedClinicalText } from './FormattedClinicalText';
import { stripRichFormatting } from '../utils/richText';

export type { PrintReportConfig };

interface PrintableReportProps {
  config: PrintReportConfig;
  onClose: () => void;
}

// Standard A4 Portrait at 96 DPI: 794px × 1123px
// Screen padding (38px top/bottom, 42px left/right) matches @page margin (10mm 11mm) 1:1
const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;
const SHEET_PAD_Y_PX = 38;
const SHEET_PAD_X_PX = 42;
const INNER_WIDTH_PX = A4_WIDTH_PX - SHEET_PAD_X_PX * 2; // 710px
const INNER_HEIGHT_PX = A4_HEIGHT_PX - SHEET_PAD_Y_PX * 2; // 1047px
const PAGE_BOTTOM_CUSHION_PX = 24;

interface PaginatedPage<T> {
  items: T[];
  showSignatures: boolean;
}

interface MeasuredMetrics {
  firstPageBudgetPx: number;
  nextPageBudgetPx: number;
  signatureReservePx: number;
  rowHeights: number[];
}

function estimateWordWrappedLines(text: string | undefined | null, charsPerLine: number): number {
  const clean = stripRichFormatting(text).trim();
  if (!clean) return 0;
  let total = 0;
  for (const para of clean.split(/\r?\n/)) {
    const trimmed = para.trim();
    if (!trimmed) {
      total += 1;
      continue;
    }
    const words = trimmed.split(/\s+/);
    let currentLen = 0;
    let lines = 1;
    for (const word of words) {
      if (word.length > charsPerLine) {
        if (currentLen > 0) {
          lines += 1;
          currentLen = 0;
        }
        lines += Math.ceil(word.length / charsPerLine) - 1;
        currentLen = word.length % charsPerLine || charsPerLine;
      } else if (currentLen === 0) {
        currentLen = word.length;
      } else if (currentLen + 1 + word.length <= charsPerLine) {
        currentLen += 1 + word.length;
      } else {
        lines += 1;
        currentLen = word.length;
      }
    }
    total += lines;
  }
  return total;
}

function estimateDailyLogRowHeight(entry: DailyLogEntry): number {
  const nameLines = Math.max(
    1,
    estimateWordWrappedLines(formatStudentName(entry.student.full_name) || entry.student.full_name, 17)
  );
  const classLines = Math.max(
    1,
    estimateWordWrappedLines(`${entry.student.section} · #${entry.student.roll_number}`, 12)
  );
  const reasonLines = Math.max(1, estimateWordWrappedLines(entry.visit.reason || '—', 18));
  const obsLines = entry.visit.observations?.trim()
    ? estimateWordWrappedLines(`Obs: ${entry.visit.observations}`, 19)
    : 0;
  const hasAction = Boolean(entry.visit.action_taken?.trim());
  const actionLines = hasAction ? estimateWordWrappedLines(entry.visit.action_taken, 16) : 0;
  const noteLines = entry.visit.notes?.trim()
    ? estimateWordWrappedLines(hasAction ? `Note: ${entry.visit.notes}` : entry.visit.notes, 16)
    : 0;
  const medLines = Math.max(1, estimateWordWrappedLines(entry.medicineSummary, 16));

  const maxLines = Math.max(
    nameLines,
    classLines,
    reasonLines + obsLines,
    Math.max(1, actionLines + noteLines),
    medLines,
    1
  );
  return Math.max(32, 16 + maxLines * 15.5);
}

function estimateStudentHistoryRowHeight(v: VisitRecord): number {
  const dateLines = 2;
  const reasonLines = Math.max(1, estimateWordWrappedLines(v.reason, 28));
  const obsLines = v.observations?.trim() ? estimateWordWrappedLines(`Obs: ${v.observations}`, 30) : 0;
  const hasAction = Boolean(v.action_taken?.trim());
  const actionLines = hasAction ? estimateWordWrappedLines(v.action_taken, 26) : 0;
  const noteLines = v.notes?.trim()
    ? estimateWordWrappedLines(hasAction ? `Note: ${v.notes}` : v.notes, 28)
    : 0;
  const medLines = Math.max(1, estimateWordWrappedLines(formatMedicineDisplay(v), 20));

  const maxLines = Math.max(
    dateLines,
    reasonLines + obsLines,
    Math.max(1, actionLines + noteLines),
    medLines
  );
  return Math.max(36, 16 + maxLines * 15.5);
}

function paginateRowsByHeights<T>(
  items: T[],
  rowHeights: number[],
  firstPageBudgetPx: number,
  nextPageBudgetPx: number,
  signatureReservePx: number
): PaginatedPage<T>[] {
  if (items.length === 0) {
    return [{ items: [], showSignatures: true }];
  }

  const pages: Array<{ items: T[]; heights: number[]; usedHeight: number }> = [];
  let currentItems: T[] = [];
  let currentHeights: number[] = [];
  let usedHeight = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const rowHeight = Math.max(24, rowHeights[i] ?? 36);
    const budget = pages.length === 0 ? firstPageBudgetPx : nextPageBudgetPx;

    if (currentItems.length > 0 && usedHeight + rowHeight > budget) {
      pages.push({ items: currentItems, heights: currentHeights, usedHeight });
      currentItems = [item];
      currentHeights = [rowHeight];
      usedHeight = rowHeight;
    } else {
      currentItems.push(item);
      currentHeights.push(rowHeight);
      usedHeight += rowHeight;
    }
  }

  if (currentItems.length > 0) {
    pages.push({ items: currentItems, heights: currentHeights, usedHeight });
  }

  // Ensure signatures fit cleanly above the footer on the final page without overflowing A4 height
  const lastIdx = pages.length - 1;
  const lastBudget = lastIdx === 0 ? firstPageBudgetPx : nextPageBudgetPx;
  const lastPage = pages[lastIdx];

  if (lastPage.usedHeight + signatureReservePx <= lastBudget) {
    return pages.map((p, idx) => ({
      items: p.items,
      showSignatures: idx === lastIdx,
    }));
  }

  // Try carrying 1–2 trailing rows with the signature block onto a clean continuation page
  // so signatures never sit alone if rows fit comfortably alongside them
  let movedCount = 0;
  if (lastPage.items.length > 2) {
    const lastTwoH =
      lastPage.heights[lastPage.heights.length - 1] +
      lastPage.heights[lastPage.heights.length - 2];
    const lastOneH = lastPage.heights[lastPage.heights.length - 1];
    if (lastTwoH + signatureReservePx <= nextPageBudgetPx) {
      movedCount = 2;
    } else if (lastOneH + signatureReservePx <= nextPageBudgetPx) {
      movedCount = 1;
    }
  }

  if (movedCount > 0) {
    const movedItems = lastPage.items.splice(lastPage.items.length - movedCount, movedCount);
    const movedHeights = lastPage.heights.splice(lastPage.heights.length - movedCount, movedCount);
    pages.push({
      items: movedItems,
      heights: movedHeights,
      usedHeight: movedHeights.reduce((a, b) => a + b, 0),
    });
  } else {
    pages.push({ items: [], heights: [], usedHeight: 0 });
  }

  return pages.map((p, idx) => ({
    items: p.items,
    showSignatures: idx === pages.length - 1,
  }));
}

function formatMeasurementWithBmi(
  m: {
    height_cm?: number | null;
    weight_kg?: number | null;
    hb_g_dl?: number | null;
    temperature?: string | null;
    skin_problem?: string | null;
  } | null | undefined
): string {
  if (!m) return 'Not recorded';
  const h = Number(m.height_cm);
  const w = Number(m.weight_kg);
  const parts: string[] = [];
  if (Number.isFinite(h) && Number.isFinite(w) && h > 0 && w > 0) {
    if (h > 30 && w > 2) {
      const bmi = w / Math.pow(h / 100, 2);
      if (Number.isFinite(bmi) && bmi > 5 && bmi < 80) {
        parts.push(`${m.height_cm} cm / ${m.weight_kg} kg (BMI ${bmi.toFixed(1)})`);
      } else {
        parts.push(`${m.height_cm} cm / ${m.weight_kg} kg`);
      }
    } else {
      parts.push(`${m.height_cm} cm / ${m.weight_kg} kg`);
    }
  }
  if (m.temperature) parts.push(`Temp ${m.temperature}`);
  if (typeof m.hb_g_dl === 'number' && m.hb_g_dl > 0) parts.push(`HB ${m.hb_g_dl} g/dl`);
  if (m.skin_problem) parts.push(`Skin: ${m.skin_problem}`);
  return parts.length > 0 ? parts.join(' · ') : 'Not recorded';
}

export const PrintableReport: React.FC<PrintableReportProps> = ({ config, onClose }) => {
  const staffName = config.staffName || config.nurseName || DEFAULT_STAFF_NAME;
  const todayIso = getTodayLocalDateString();

  const [scale, setScale] = useState<number>(1);
  const [fitScale, setFitScale] = useState<number>(1);
  const [isAutoFit, setIsAutoFit] = useState<boolean>(true);
  const [notification, setNotification] = useState<{
    message: string;
    type: 'info' | 'success' | 'warn';
  } | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const [measuredMetrics, setMeasuredMetrics] = useState<MeasuredMetrics | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const measurePage1HeaderRef = useRef<HTMLDivElement>(null);
  const measureNextHeaderRef = useRef<HTMLDivElement>(null);
  const measureTheadRef = useRef<HTMLTableSectionElement>(null);
  const measureTbodyRef = useRef<HTMLTableSectionElement>(null);
  const measureSignaturesRef = useRef<HTMLDivElement>(null);
  const measureFooterRef = useRef<HTMLDivElement>(null);

  // Measure actual rendered DOM heights at exact A4 inner width (710px) so pagination never clips rows or footers
  useLayoutEffect(() => {
    if (config.type !== 'daily-log' && config.type !== 'student-history') {
      setMeasuredMetrics(null);
      return;
    }

    const runMeasurement = () => {
      const tbodyEl = measureTbodyRef.current;
      if (!tbodyEl) return;

      const p1HeaderH = Math.ceil(
        measurePage1HeaderRef.current?.getBoundingClientRect().height ?? 148
      );
      const nextHeaderH = Math.ceil(
        measureNextHeaderRef.current?.getBoundingClientRect().height ?? 38
      );
      const theadH = Math.ceil(measureTheadRef.current?.getBoundingClientRect().height ?? 34);
      const footerH = Math.ceil(measureFooterRef.current?.getBoundingClientRect().height ?? 34);
      const sigH = Math.ceil(measureSignaturesRef.current?.getBoundingClientRect().height ?? 116);

      const rowHeights = Array.from(tbodyEl.children).map((tr) =>
        Math.ceil(tr.getBoundingClientRect().height)
      );

      const usableHeight = INNER_HEIGHT_PX - PAGE_BOTTOM_CUSHION_PX;
      const firstPageBudgetPx = Math.max(220, usableHeight - p1HeaderH - theadH - footerH);
      const nextPageBudgetPx = Math.max(300, usableHeight - nextHeaderH - theadH - footerH);
      const signatureReservePx = sigH + 14;

      setMeasuredMetrics((prev) => {
        if (
          prev &&
          prev.firstPageBudgetPx === firstPageBudgetPx &&
          prev.nextPageBudgetPx === nextPageBudgetPx &&
          prev.signatureReservePx === signatureReservePx &&
          prev.rowHeights.length === rowHeights.length &&
          prev.rowHeights.every((h, idx) => h === rowHeights[idx])
        ) {
          return prev;
        }
        return {
          firstPageBudgetPx,
          nextPageBudgetPx,
          signatureReservePx,
          rowHeights,
        };
      });
    };

    runMeasurement();

    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) runMeasurement();
      });
    }

    return () => {
      cancelled = true;
    };
  }, [config]);

  // Paginate using exact DOM-measured heights (with conservative word-wrap fallback for first paint)
  const dailyLogPages = useMemo(() => {
    if (config.type !== 'daily-log') return [];
    if (measuredMetrics && measuredMetrics.rowHeights.length === config.entries.length) {
      return paginateRowsByHeights(
        config.entries,
        measuredMetrics.rowHeights,
        measuredMetrics.firstPageBudgetPx,
        measuredMetrics.nextPageBudgetPx,
        measuredMetrics.signatureReservePx
      );
    }
    const fallbackHeights = config.entries.map(estimateDailyLogRowHeight);
    return paginateRowsByHeights(config.entries, fallbackHeights, 730, 845, 130);
  }, [config, measuredMetrics]);

  const studentHistoryPages = useMemo(() => {
    if (config.type !== 'student-history') return [];
    if (measuredMetrics && measuredMetrics.rowHeights.length === config.visits.length) {
      return paginateRowsByHeights(
        config.visits,
        measuredMetrics.rowHeights,
        measuredMetrics.firstPageBudgetPx,
        measuredMetrics.nextPageBudgetPx,
        measuredMetrics.signatureReservePx
      );
    }
    const fallbackHeights = config.visits.map(estimateStudentHistoryRowHeight);
    const hasHealthProfile = config.healthProfiles.length > 0;
    return paginateRowsByHeights(
      config.visits,
      fallbackHeights,
      hasHealthProfile ? 650 : 690,
      845,
      130
    );
  }, [config, measuredMetrics]);

  const totalPages = useMemo(() => {
    if (config.type === 'daily-log') return Math.max(1, dailyLogPages.length);
    if (config.type === 'student-history') return Math.max(1, studentHistoryPages.length);
    return 1;
  }, [config.type, dailyLogPages.length, studentHistoryPages.length]);

  const docTitle = useMemo(() => {
    if (config.type === 'daily-log') {
      return `Daily Visit Log — ${config.date}`;
    }
    if (config.type === 'student-history') {
      return `Health Record — ${formatStudentName(config.student.full_name) || config.student.full_name}`;
    }
    if (config.type === 'monthly-principal-report') {
      return `Health and Infirmary Log — ${config.report.monthLabel}`;
    }
    if (config.type === 'monthly-bursar-stock-report') {
      return `Monthly Stock Report — ${config.report.monthLabel}`;
    }
    return `Visit Slip — ${formatStudentName(config.student.full_name) || config.student.full_name}`;
  }, [config]);

  // Responsive A4 Fit Calculation
  useEffect(() => {
    const handleResize = () => {
      if (!containerRef.current) return;
      const availableWidth = containerRef.current.clientWidth - 24;
      if (availableWidth <= 0) return;

      const calculatedFit = Math.min(1, Math.max(0.35, availableWidth / A4_WIDTH_PX));
      setFitScale(calculatedFit);

      if (isAutoFit) {
        setScale(calculatedFit);
      }
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isAutoFit]);

  // Allow closing Print Preview with Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const handleZoomIn = () => {
    setIsAutoFit(false);
    setScale((prev) => Math.min(1.5, Math.round((prev + 0.15) * 100) / 100));
  };

  const handleZoomOut = () => {
    setIsAutoFit(false);
    setScale((prev) => Math.max(0.35, Math.round((prev - 0.15) * 100) / 100));
  };

  const handleFitPage = () => {
    setIsAutoFit(true);
    setScale(fitScale);
  };

  const handleZoom100 = () => {
    setIsAutoFit(false);
    setScale(1);
  };

  const handlePrint = () => {
    setIsPrinting(true);
    setNotification({
      message: 'Opening print dialog... If blocked by your browser, use Download PDF.',
      type: 'info',
    });

    try {
      window.print();
      setTimeout(() => {
        setIsPrinting(false);
      }, 1200);
    } catch (err) {
      console.warn('System window.print failed:', err);
      setIsPrinting(false);
      setNotification({
        message: 'Direct print is unavailable in this preview. Use Download PDF to save or print.',
        type: 'warn',
      });
    }
  };

  const [isDownloadingWord, setIsDownloadingWord] = useState(false);
  const [isDownloadingExcel, setIsDownloadingExcel] = useState(false);

  const handleDownloadPdf = async () => {
    try {
      await downloadPrintReportPdf(config, staffName);
    } catch (err) {
      console.error('PDF Download error:', err);
      setNotification({
        message: 'Could not generate PDF. Please try Print or Copy.',
        type: 'warn',
      });
    }
  };

  const handleDownloadWord = async () => {
    if (config.type !== 'monthly-principal-report' || isDownloadingWord) return;
    setIsDownloadingWord(true);
    try {
      await downloadPrincipalReportDocx(config.report, todayIso);
    } catch (err) {
      console.error('Word Download error:', err);
      setNotification({
        message: 'Could not generate Word file. Please try Download PDF.',
        type: 'warn',
      });
    } finally {
      setIsDownloadingWord(false);
    }
  };

  const handleDownloadExcel = async () => {
    if (config.type !== 'monthly-bursar-stock-report' || isDownloadingExcel) return;
    setIsDownloadingExcel(true);
    try {
      await downloadBursarStockReportExcel(config.report);
    } catch (err) {
      console.error('Excel Download error:', err);
      setNotification({
        message: 'Could not generate Excel file. Please try Download PDF.',
        type: 'warn',
      });
    } finally {
      setIsDownloadingExcel(false);
    }
  };

  const handleCopySummary = () => {
    const text = generateTextSummary(config, staffName, todayIso);
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true);
        setNotification({
          message: 'Summary copied to clipboard.',
          type: 'success',
        });
        setTimeout(() => {
          setCopied(false);
          setNotification(null);
        }, 3500);
      })
      .catch(() => {
        setNotification({
          message: 'Clipboard access is restricted here. Use Download PDF instead.',
          type: 'warn',
        });
      });
  };

  // Shared Full School Letterhead (Page 1)
  const renderFullLetterhead = () => (
    <div className="border-b-2 border-zinc-900 pb-3 mb-3 flex items-center justify-between gap-4 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <img
          src={SCHOOL_LOGO_URL}
          onError={(e) => {
            const target = e.currentTarget;
            if (target.src !== SCHOOL_LOGO_FALLBACK_URL) {
              target.src = SCHOOL_LOGO_FALLBACK_URL;
            }
          }}
          alt={`${SCHOOL_NAME} logo`}
          className="h-12 w-auto object-contain shrink-0 sva-logo-crisp"
        />
        <div className="min-w-0">
          <h1 className="text-[17px] font-bold tracking-tight text-zinc-950 font-display leading-tight">
            {SCHOOL_NAME}
          </h1>
          <p className="text-[12px] text-zinc-600 mt-0.5 font-medium">
            School Infirmary &amp; Student Health
          </p>
        </div>
      </div>
      <div className="text-right text-[12px] font-mono tabular-nums text-zinc-600 shrink-0">
        <div className="font-semibold text-zinc-950">Official Health Record</div>
        <div>Generated: {todayIso}</div>
      </div>
    </div>
  );

  // Compact Running Header (Page 2+)
  const renderRunningHeader = (subtitle: string) => (
    <div className="border-b border-zinc-300 pb-2 mb-3 flex items-center justify-between gap-4 text-[12px] shrink-0">
      <div className="font-bold text-zinc-950 font-display truncate">
        {SCHOOL_NAME} <span className="font-normal text-zinc-500">· {subtitle}</span>
      </div>
      <div className="font-mono tabular-nums text-zinc-500 shrink-0">Generated: {todayIso}</div>
    </div>
  );

  // Daily Log Summary Strip (Page 1)
  const renderDailyLogSummaryStrip = (date: string, totalCount: number) => (
    <div className="mb-3 bg-[#FAFAFB] border-y border-zinc-200 px-3 py-2 flex items-baseline justify-between gap-4 shrink-0">
      <div className="min-w-0">
        <h2 className="text-[13px] font-semibold text-zinc-950 font-display tracking-tight">
          Daily Student Infirmary Log
        </h2>
        <p className="text-[12px] text-zinc-500">
          Chronological infirmary attendance register
        </p>
      </div>
      <div className="flex items-center gap-4 text-[12px] font-mono tabular-nums shrink-0">
        <div>
          <span className="text-zinc-500">Date: </span>
          <strong className="text-zinc-950">{date}</strong>
        </div>
        <div>
          <span className="text-zinc-500">Total Visits: </span>
          <strong className="text-zinc-950">{totalCount}</strong>
        </div>
      </div>
    </div>
  );

  // Daily Log Table Column Group (percentage widths sum to 100% across screen & browser print)
  const renderDailyLogColGroup = () => (
    <colgroup>
      <col style={{ width: '4%' }} />
      <col style={{ width: '10%' }} />
      <col style={{ width: '21%' }} />
      <col style={{ width: '12.5%' }} />
      <col style={{ width: '15.5%' }} />
      <col style={{ width: '18.5%' }} />
      <col style={{ width: '18.5%' }} />
    </colgroup>
  );

  const renderDailyLogTableHead = () => (
    <tr className="bg-[#F5F5F6] border-t border-zinc-300 border-b-[1.5px] border-b-zinc-900 text-zinc-950 text-[12px] tracking-[0.01em]">
      <th className="py-2 px-1.5 font-semibold text-center whitespace-nowrap">#</th>
      <th className="py-2 px-1.5 font-semibold text-left whitespace-nowrap">Time</th>
      <th className="py-2 px-2 font-semibold text-left">Student Name</th>
      <th className="py-2 px-1.5 font-semibold text-left whitespace-nowrap">Class / Roll</th>
      <th className="py-2 px-2 font-semibold text-left">Reason &amp; Obs.</th>
      <th className="py-2 px-2 font-semibold text-left">Action Taken</th>
      <th className="py-2 px-2 font-semibold text-left">Medicine Given</th>
    </tr>
  );

  const renderDailyLogRow = (entry: DailyLogEntry, rowIdx: number) => {
    const actionText = (entry.visit.action_taken || '').trim();
    const noteText = (entry.visit.notes || '').trim();
    const obsText = (entry.visit.observations || '').trim();
    const displayName = formatStudentName(entry.student.full_name) || entry.student.full_name;
    return (
      <tr
        key={entry.visit.visit_id}
        className={`border-b border-zinc-200/90 align-top ${
          rowIdx % 2 === 1 ? 'bg-[#FAFAFB]' : 'bg-white'
        }`}
      >
        <td className="py-2 px-1.5 font-mono tabular-nums text-center text-zinc-500">
          {entry.visitNumber}
        </td>
        <td className="py-2 px-1.5 font-mono tabular-nums whitespace-nowrap text-zinc-700">
          {entry.visitTimeFormatted}
        </td>
        <td className="py-2 px-2 font-semibold text-zinc-950 break-words">
          {displayName}
        </td>
        <td className="py-2 px-1.5 font-mono tabular-nums text-zinc-700 break-words">
          {entry.student.section} · #{entry.student.roll_number}
        </td>
        <td className="py-2 px-2 break-words">
          <div className="font-medium text-zinc-950">
            <FormattedClinicalText text={entry.visit.reason || '—'} />
          </div>
          {obsText && (
            <div className="text-[12px] text-zinc-500 mt-0.5 leading-[1.35]">
              Obs: <FormattedClinicalText text={obsText} />
            </div>
          )}
        </td>
        <td className="py-2 px-2 text-zinc-800 break-words">
          {actionText ? (
            <>
              <div>
                <FormattedClinicalText text={actionText} />
              </div>
              {noteText && (
                <div className="text-[12px] text-zinc-500 mt-0.5 leading-[1.35]">
                  Note: <FormattedClinicalText text={noteText} />
                </div>
              )}
            </>
          ) : noteText ? (
            <div className="text-[12px] text-zinc-600">
              <FormattedClinicalText text={noteText} />
            </div>
          ) : (
            <span className="text-zinc-400">—</span>
          )}
        </td>
        <td className="py-2 px-2 text-zinc-900 font-medium break-words">
          <FormattedClinicalText text={entry.medicineSummary || '—'} />
        </td>
      </tr>
    );
  };

  // Student History Table Column Group & Rows
  const renderStudentHistoryColGroup = () => (
    <colgroup>
      <col style={{ width: '16%' }} />
      <col style={{ width: '30%' }} />
      <col style={{ width: '30%' }} />
      <col style={{ width: '24%' }} />
    </colgroup>
  );

  const renderStudentHistoryTableHead = () => (
    <tr className="bg-[#F5F5F6] border-t border-zinc-300 border-b-[1.5px] border-b-zinc-900 text-zinc-950 text-[12px] tracking-[0.01em]">
      <th className="py-2 px-2 font-semibold text-left whitespace-nowrap">Date &amp; Time</th>
      <th className="py-2 px-2 font-semibold text-left">Reason &amp; Observations</th>
      <th className="py-2 px-2 font-semibold text-left">Action Taken / Resolution</th>
      <th className="py-2 px-2 font-semibold text-left">Medicine Given</th>
    </tr>
  );

  const renderStudentHistoryRow = (v: VisitRecord, rowIdx: number) => {
    const actionText = (v.action_taken || '').trim();
    const noteText = (v.notes || '').trim();
    const obsText = (v.observations || '').trim();
    return (
      <tr
        key={v.visit_id}
        className={`border-b border-zinc-200/90 align-top ${
          rowIdx % 2 === 1 ? 'bg-[#FAFAFB]' : 'bg-white'
        }`}
      >
        <td className="py-2 px-2 font-mono tabular-nums whitespace-nowrap text-zinc-600">
          <div className="font-semibold text-zinc-950">{extractDatePart(v.visit_datetime)}</div>
          <div className="text-zinc-500">{formatTimeFromDatetime(v.visit_datetime)}</div>
        </td>
        <td className="py-2 px-2 break-words">
          <div className="font-medium text-zinc-950">
            <FormattedClinicalText text={v.reason || '—'} />
          </div>
          {obsText && (
            <div className="text-[12px] text-zinc-500 mt-0.5 leading-[1.35]">
              Obs: <FormattedClinicalText text={obsText} />
            </div>
          )}
        </td>
        <td className="py-2 px-2 text-zinc-800 break-words">
          {actionText ? (
            <>
              <div>
                <FormattedClinicalText text={actionText} />
              </div>
              {noteText && (
                <div className="text-[12px] text-zinc-500 mt-0.5 leading-[1.35]">
                  Note: <FormattedClinicalText text={noteText} />
                </div>
              )}
            </>
          ) : noteText ? (
            <div className="text-[12px] text-zinc-600">
              <FormattedClinicalText text={noteText} />
            </div>
          ) : (
            <span className="text-zinc-400">—</span>
          )}
        </td>
        <td className="py-2 px-2 font-medium text-zinc-900 break-words">
          <FormattedClinicalText text={formatMedicineDisplay(v)} />
        </td>
      </tr>
    );
  };

  // Official Sign-off Block (Last Page Only)
  const renderSignatures = (includeBursar = true) => (
    <div
      className={`mt-6 pt-10 grid ${
        includeBursar ? 'grid-cols-3 gap-8' : 'grid-cols-2 gap-24'
      } text-xs shrink-0`}
    >
      <div>
        <div className="border-b border-zinc-400 w-full mb-1.5"></div>
        <p className="font-semibold text-zinc-900">Nurse</p>
        {staffName && <p className="text-zinc-500 text-[12px] mt-0.5">{staffName}</p>}
      </div>
      {includeBursar && (
        <div>
          <div className="border-b border-zinc-400 w-full mb-1.5"></div>
          <p className="font-semibold text-zinc-900">Bursar</p>
        </div>
      )}
      <div>
        <div className="border-b border-zinc-400 w-full mb-1.5"></div>
        <p className="font-semibold text-zinc-900">Principal</p>
      </div>
    </div>
  );

  // Page Footer
  const renderPageFooter = (pageNum: number, pageCount: number) => (
    <div className="mt-auto pt-2.5 border-t border-zinc-200 flex items-center justify-between text-[12px] font-mono tabular-nums text-zinc-500 shrink-0">
      <span>{SCHOOL_NAME} · Confidential Student Health Record</span>
      <span>
        Page {pageNum} of {pageCount} · Official Infirmary Record
      </span>
    </div>
  );

  // Wrapper for one authentic A4 Page
  const renderA4Sheet = (
    pageIndex: number,
    pageCount: number,
    content: React.ReactNode
  ) => {
    const pageNum = pageIndex + 1;
    const isLastPage = pageNum === pageCount;

    return (
      <div
        key={`a4-page-${pageNum}`}
        className={!isLastPage ? 'print-page-break' : ''}
      >
        <div
          style={{
            width: `${Math.round(A4_WIDTH_PX * scale)}px`,
            height: `${Math.round(A4_HEIGHT_PX * scale)}px`,
            position: 'relative',
            overflow: 'hidden',
            margin: '0 auto',
          }}
          className="print-scaled-container"
        >
          <div
            data-testid={pageNum === 1 ? 'printable-a4-sheet' : `printable-a4-sheet-${pageNum}`}
            style={{
              width: `${A4_WIDTH_PX}px`,
              height: `${A4_HEIGHT_PX}px`,
              padding: `${SHEET_PAD_Y_PX}px ${SHEET_PAD_X_PX}px`,
              boxSizing: 'border-box',
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
              position: 'absolute',
              top: 0,
              left: 0,
            }}
            className="print-sheet bg-white rounded-none sm:rounded-md text-zinc-950 flex flex-col justify-between"
          >
            <div className="flex flex-col flex-1 min-h-0">{content}</div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      className="print-report-root modal-backdrop-enter min-h-screen bg-[#F4F5F7] py-4 sm:py-6 px-3 sm:px-5 text-zinc-900"
    >
      {/* OFFSCREEN MEASUREMENT SANDBOX (EXACT 710px A4 CONTENT WIDTH — NEVER PRINTED) */}
      {(config.type === 'daily-log' || config.type === 'student-history') && (
        <div
          aria-hidden="true"
          className="no-print"
          style={{
            position: 'fixed',
            top: 0,
            left: '-10000px',
            width: `${INNER_WIDTH_PX}px`,
            visibility: 'hidden',
            pointerEvents: 'none',
            zIndex: -1,
          }}
        >
          <div ref={measurePage1HeaderRef}>
            {renderFullLetterhead()}
            {config.type === 'daily-log' ? (
              renderDailyLogSummaryStrip(config.date, config.entries.length)
            ) : (
              <div className="mb-3.5 bg-[#FAFAFB] border-y border-zinc-200 px-3.5 py-2.5 shrink-0">
                <div className="flex items-baseline justify-between border-b border-zinc-200 pb-2 mb-2">
                  <h2 className="text-[13px] font-semibold text-zinc-950 font-display tracking-tight">
                    {config.startDate || config.endDate
                      ? `Student Health History (${config.startDate || 'Start'} to ${config.endDate || 'Present'})`
                      : 'Student Health & Infirmary History'}
                  </h2>
                  <span className="text-[12px] font-mono tabular-nums text-zinc-600">
                    Total Visits: <strong className="text-zinc-950">{config.visits.length}</strong>
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <span className="text-zinc-500 block text-[12px]">Student Name</span>
                    <span className="font-bold text-zinc-900">
                      {formatStudentName(config.student.full_name) || config.student.full_name}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-500 block text-[12px]">Class &amp; Roll Number</span>
                    <span className="font-mono tabular-nums font-medium text-zinc-800">
                      {config.student.section} · Roll #{config.student.roll_number}
                      {config.student.gr_number ? ` · GR ${config.student.gr_number}` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-500 block text-[12px]">Latest Height / Weight</span>
                    <span className="font-mono tabular-nums font-medium text-zinc-800">
                      {formatMeasurementWithBmi(config.latestMeasurement)}
                    </span>
                  </div>
                </div>
                {config.healthProfiles.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-zinc-200 text-xs">
                    <span className="text-zinc-500 font-medium">Medical Profile / Care Notes: </span>
                    <span className="text-zinc-800 font-semibold">
                      {config.healthProfiles
                        .map((h) => `${h.condition_or_note} (${h.status})`)
                        .join('; ')}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div ref={measureNextHeaderRef}>
            {config.type === 'daily-log'
              ? renderRunningHeader(`Daily Student Infirmary Log (${config.date}) — Cont.`)
              : renderRunningHeader(
                  `${formatStudentName(config.student.full_name) || config.student.full_name} (${config.student.section} · #${config.student.roll_number}) — Health History Cont.`
                )}
          </div>

          <table className="w-full table-fixed text-left border-collapse text-[12px] leading-[1.4]">
            {config.type === 'daily-log'
              ? renderDailyLogColGroup()
              : renderStudentHistoryColGroup()}
            <thead ref={measureTheadRef}>
              {config.type === 'daily-log'
                ? renderDailyLogTableHead()
                : renderStudentHistoryTableHead()}
            </thead>
            <tbody ref={measureTbodyRef}>
              {config.type === 'daily-log'
                ? config.entries.map((entry, idx) => renderDailyLogRow(entry, idx))
                : config.visits.map((v, idx) => renderStudentHistoryRow(v, idx))}
            </tbody>
          </table>

          <div ref={measureSignaturesRef}>{renderSignatures()}</div>
          <div ref={measureFooterRef}>{renderPageFooter(1, 1)}</div>
        </div>
      )}

      {/* SCREEN-ONLY UNIFIED TOOLBAR */}
      <div className="no-print max-w-4xl mx-auto mb-5 space-y-2.5">
        <div className="bg-white border border-zinc-200/80 rounded-2xl px-4 py-3 sm:px-5 sm:py-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            {/* Document Title + Page Meta */}
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-semibold text-zinc-950 font-display tracking-tight truncate">
                {docTitle}
              </h1>
              <p className="text-xs text-zinc-500 mt-0.5 tabular-nums">
                A4 Portrait · {totalPages} {totalPages === 1 ? 'page' : 'pages'}
              </p>
            </div>

            {/* Zoom + Primary Actions */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="inline-flex items-center gap-1 pr-2 mr-0.5 border-r border-zinc-200/80">
                <button
                  type="button"
                  onClick={handleZoomOut}
                  aria-label="Zoom out"
                  className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-zinc-100 text-zinc-600 transition-colors cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleFitPage}
                  title="Fit full page to screen"
                  className={`px-2.5 h-8 rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1 cursor-pointer ${
                    isAutoFit
                      ? 'bg-zinc-100 text-zinc-950 font-semibold'
                      : 'text-zinc-600 hover:bg-zinc-100'
                  }`}
                >
                  <Maximize2 className="w-3 h-3" />
                  <span>Fit</span>
                </button>
                <button
                  type="button"
                  onClick={handleZoom100}
                  title="View actual 100% size"
                  className={`px-2 h-8 rounded-lg text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                    !isAutoFit && scale === 1
                      ? 'bg-zinc-100 text-zinc-950 font-semibold'
                      : 'text-zinc-600 hover:bg-zinc-100'
                  }`}
                >
                  {isAutoFit ? '100%' : `${Math.round(scale * 100)}%`}
                </button>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  aria-label="Zoom in"
                  className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-zinc-100 text-zinc-600 transition-colors cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleCopySummary}
                title="Copy text summary"
                className="h-8 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-zinc-500" />
                )}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>

              {config.type === 'monthly-principal-report' && (
                <button
                  type="button"
                  disabled={isDownloadingWord}
                  onClick={() => void handleDownloadWord()}
                  className="h-8 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5 text-zinc-500" />
                  <span>{isDownloadingWord ? 'Building Word...' : 'Download Word'}</span>
                </button>
              )}

              {config.type === 'monthly-bursar-stock-report' && (
                <button
                  type="button"
                  disabled={isDownloadingExcel}
                  onClick={() => void handleDownloadExcel()}
                  className="h-8 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5 text-zinc-500" />
                  <span>{isDownloadingExcel ? 'Building Excel...' : 'Download Excel'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleDownloadPdf}
                className="h-8 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-zinc-500" />
                <span>Download PDF</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                disabled={isPrinting}
                className="h-8 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close print preview"
                className="h-8 w-8 text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 rounded-xl transition-colors inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Dynamic Notification */}
        {notification && (
          <div
            className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2.5 transition-all ${
              notification.type === 'success'
                ? 'bg-emerald-50/90 border-emerald-200/80 text-emerald-900'
                : notification.type === 'warn'
                  ? 'bg-amber-50/90 border-amber-200/80 text-amber-900'
                  : 'bg-white border-zinc-200/90 text-zinc-700'
            }`}
          >
            <div className="flex items-center gap-2 font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{notification.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotification(null)}
              className="text-current opacity-60 hover:opacity-100 p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* SCROLLABLE PAGINATED A4 SHEETS */}
      <div className="print-sheets-stack w-full flex flex-col items-center gap-5 overflow-x-auto pb-12 sm:pb-8">
        {/* REPORT TYPE 1: DAILY STUDENT VISIT LOG */}
        {config.type === 'daily-log' &&
          dailyLogPages.map((page, pageIdx) =>
            renderA4Sheet(
              pageIdx,
              dailyLogPages.length,
              <>
                {pageIdx === 0 ? (
                  <>
                    {renderFullLetterhead()}
                    {renderDailyLogSummaryStrip(config.date, config.entries.length)}
                  </>
                ) : (
                  renderRunningHeader(`Daily Student Infirmary Log (${config.date}) — Cont.`)
                )}

                {config.entries.length === 0 ? (
                  <div className="border-y border-zinc-200 py-12 text-center text-sm text-zinc-500">
                    No student visits recorded for {config.date}.
                  </div>
                ) : page.items.length > 0 ? (
                  <table className="w-full table-fixed text-left border-collapse text-[12px] leading-[1.4]">
                    {renderDailyLogColGroup()}
                    <thead>{renderDailyLogTableHead()}</thead>
                    <tbody>
                      {page.items.map((entry, rowIdx) => renderDailyLogRow(entry, rowIdx))}
                    </tbody>
                  </table>
                ) : null}

                {page.showSignatures && renderSignatures()}
                {renderPageFooter(pageIdx + 1, dailyLogPages.length)}
              </>
            )
          )}

        {/* REPORT TYPE 2: STUDENT HEALTH & VISIT HISTORY */}
        {config.type === 'student-history' &&
          studentHistoryPages.map((page, pageIdx) =>
            renderA4Sheet(
              pageIdx,
              studentHistoryPages.length,
              <>
                {pageIdx === 0 ? (
                  <>
                    {renderFullLetterhead()}
                    <div className="mb-3.5 bg-[#FAFAFB] border-y border-zinc-200 px-3.5 py-2.5 shrink-0">
                      <div className="flex items-baseline justify-between border-b border-zinc-200 pb-2 mb-2">
                        <h2 className="text-[13px] font-semibold text-zinc-950 font-display tracking-tight">
                          {config.startDate || config.endDate
                            ? `Student Health History (${config.startDate || 'Start'} to ${config.endDate || 'Present'})`
                            : 'Student Health & Infirmary History'}
                        </h2>
                        <span className="text-[12px] font-mono tabular-nums text-zinc-600">
                          Total Visits: <strong className="text-zinc-950">{config.visits.length}</strong>
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-3 text-xs">
                        <div>
                          <span className="text-zinc-500 block text-[12px]">Student Name</span>
                          <span className="font-bold text-zinc-900">
                            {formatStudentName(config.student.full_name) || config.student.full_name}
                          </span>
                        </div>
                        <div>
                          <span className="text-zinc-500 block text-[12px]">
                            Class &amp; Roll Number
                          </span>
                          <span className="font-mono tabular-nums font-medium text-zinc-800">
                            {config.student.section} · Roll #{config.student.roll_number}
                            {config.student.gr_number ? ` · GR ${config.student.gr_number}` : ''}
                          </span>
                        </div>
                        <div>
                          <span className="text-zinc-500 block text-[12px]">
                            Latest Height / Weight
                          </span>
                          <span className="font-mono tabular-nums font-medium text-zinc-800">
                            {formatMeasurementWithBmi(config.latestMeasurement)}
                          </span>
                        </div>
                      </div>

                      {config.healthProfiles.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-zinc-200 text-xs">
                          <span className="text-zinc-500 font-medium">
                            Medical Profile / Care Notes:{' '}
                          </span>
                          <span className="text-zinc-800 font-semibold">
                            {config.healthProfiles
                              .map((h) => `${h.condition_or_note} (${h.status})`)
                              .join('; ')}
                          </span>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  renderRunningHeader(
                    `${formatStudentName(config.student.full_name) || config.student.full_name} (${config.student.section} · #${config.student.roll_number}) — Health History Cont.`
                  )
                )}

                {config.visits.length === 0 ? (
                  <div className="border-y border-zinc-200 py-10 text-center text-xs text-zinc-500">
                    No visits recorded for this student in the selected period.
                  </div>
                ) : page.items.length > 0 ? (
                  <table className="w-full table-fixed text-left border-collapse text-[12px] leading-[1.4]">
                    {renderStudentHistoryColGroup()}
                    <thead>{renderStudentHistoryTableHead()}</thead>
                    <tbody>
                      {page.items.map((v, rowIdx) => renderStudentHistoryRow(v, rowIdx))}
                    </tbody>
                  </table>
                ) : null}

                {page.showSignatures && renderSignatures()}
                {renderPageFooter(pageIdx + 1, studentHistoryPages.length)}
              </>
            )
          )}

        {/* REPORT TYPE 3: MONTHLY PRINCIPAL REPORT — HEALTH AND INFIRMARY LOG */}
        {config.type === 'monthly-principal-report' &&
          (() => {
            const r = config.report;
            return renderA4Sheet(
              0,
              1,
              <>
                {renderFullLetterhead()}

                {/* Minimal Title */}
                <div className="mt-7 mb-8 pb-3 border-b border-zinc-300 flex items-baseline justify-between gap-4 shrink-0">
                  <h2 className="text-[19px] font-semibold text-zinc-900 font-display tracking-[-0.015em] leading-none">
                    Health and Infirmary Log
                  </h2>
                  <span className="text-[12px] font-normal text-zinc-500 tabular-nums leading-none shrink-0">
                    {r.monthLabel}
                  </span>
                </div>

                {/* Part 1: Minimal Summary Table (Hairline Horizontal Rules Only) */}
                <div className="mb-10 shrink-0">
                  <table className="w-full table-fixed border-collapse bg-white">
                    <colgroup>
                      <col style={{ width: '46%' }} />
                      <col style={{ width: '18%' }} />
                      <col style={{ width: '18%' }} />
                      <col style={{ width: '18%' }} />
                    </colgroup>
                    <thead>
                      <tr className="border-b border-zinc-300 text-zinc-600 text-[12px]">
                        <th className="py-2.5 pr-4 font-medium text-left align-bottom">
                          Medical Parameter
                        </th>
                        <th className="py-2.5 px-2 font-medium text-right align-bottom">
                          <span className="block leading-snug text-zinc-500 font-normal">
                            Current Month Count
                          </span>
                          <span className="block text-zinc-900 font-medium mt-0.5">
                            {r.monthName}
                          </span>
                        </th>
                        <th className="py-2.5 px-2 font-medium text-right align-bottom">
                          <span className="block leading-snug text-zinc-500 font-normal">
                            Previous Month Count
                          </span>
                          <span className="block text-zinc-900 font-medium mt-0.5">
                            {r.previousMonthName}
                          </span>
                        </th>
                        <th className="py-2.5 pl-2 font-medium text-right align-bottom">
                          <span className="block leading-snug text-zinc-500 font-normal">
                            Action Taken /
                          </span>
                          <span className="block text-zinc-900 font-medium mt-0.5">
                            Hospital Referrals
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.rows.map((row) => (
                        <tr
                          key={row.key}
                          className="border-b border-zinc-200 text-zinc-900"
                        >
                          <td className="py-3.5 pr-4 font-medium text-[13px] text-zinc-800">
                            {row.parameter}
                          </td>
                          <td className="py-3.5 px-2 text-right text-[14px] font-semibold text-zinc-950 tabular-nums">
                            {row.currentCount}
                          </td>
                          <td className="py-3.5 px-2 text-right text-[14px] font-normal text-zinc-500 tabular-nums">
                            {row.previousCount}
                          </td>
                          <td
                            className={`py-3.5 pl-2 text-right text-[14px] tabular-nums ${
                              row.referralCount > 0
                                ? 'font-medium text-zinc-900'
                                : 'font-normal text-zinc-500'
                            }`}
                          >
                            {row.referralCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Part 2: Minimal Common Illnesses / Cases Reported */}
                <div className="mb-6 shrink-0">
                  <div className="pb-2 mb-5 border-b border-zinc-300 flex items-baseline justify-between gap-4">
                    <h3 className="text-[13px] font-semibold text-zinc-900">
                      Common Illnesses / Cases Reported
                    </h3>
                    <span className="text-[12px] font-normal text-zinc-500">
                      {r.monthName}
                    </span>
                  </div>

                  <div className="space-y-6">
                    {r.rows.map((row) => (
                      <div key={`cases-${row.key}`}>
                        <div className="flex items-baseline justify-between gap-3 pb-1.5 mb-1 border-b border-zinc-200">
                          <span className="text-[12px] font-medium text-zinc-800">
                            {row.parameter}
                          </span>
                          {row.cases.length === 0 && (
                            <span className="text-[12px] font-normal text-zinc-500 tabular-nums">
                              0
                            </span>
                          )}
                        </div>

                        {row.cases.length > 0 && (
                          <div className="grid grid-cols-2 gap-x-12">
                            {row.cases.map((c) => (
                              <div
                                key={c.label}
                                className="flex items-baseline justify-between gap-3 py-1.5 border-b border-zinc-100 text-[12px]"
                              >
                                <span className="text-zinc-700 break-words">{c.label}</span>
                                <span className="font-medium text-zinc-900 tabular-nums shrink-0">
                                  {c.count}
                                </span>
                              </div>
                            ))}
                            {row.otherCasesCount > 0 && (
                              <div className="flex items-baseline justify-between gap-3 py-1.5 border-b border-zinc-100 text-[12px] text-zinc-500">
                                <span>Other</span>
                                <span className="font-medium text-zinc-700 tabular-nums shrink-0">
                                  {row.otherCasesCount}
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {renderPageFooter(1, 1)}
              </>
            );
          })()}

        {/* REPORT TYPE 3B: MONTHLY BURSAR STOCK REPORT */}
        {config.type === 'monthly-bursar-stock-report' &&
          (() => {
            const r = config.report;
            const comicFont = {
              fontFamily: '"Comic Sans MS", "Comic Neue", "Chalkboard SE", cursive, sans-serif',
            };
            const sheets = paginateBursarReportSheets(r);

            return sheets.map((sheet, sheetIdx) =>
              renderA4Sheet(
                sheetIdx,
                sheets.length,
                <div className="flex flex-col flex-1 min-h-0 [print-color-adjust:exact]" style={comicFont}>
                  {/* Gold Title Banner */}
                  {sheet.showBanner ? (
                    <div className="bg-[#FFC000] px-4 py-2.5 text-center shrink-0">
                      <h2 className="text-[18px] font-bold text-[#16365D] tracking-[0.01em] leading-tight">
                        MONTHLY STOCK REPORT – {r.monthLabelUpper}
                      </h2>
                      <p className="text-[12px] text-[#16365D] mt-0.5 leading-tight">
                        {SCHOOL_NAME} | School Infirmary &amp; Student Health
                      </p>
                    </div>
                  ) : (
                    <div className="border-b border-[#AAB6C3] pb-1.5 mb-2 flex items-baseline justify-between gap-4 shrink-0">
                      <span className="text-[12px] font-bold text-[#16365D]">
                        MONTHLY STOCK REPORT – {r.monthLabelUpper} (Continued)
                      </span>
                      <span className="text-[12px] text-[#16365D]">
                        Page {sheetIdx + 1} of {sheets.length}
                      </span>
                    </div>
                  )}

                  {/* Main 7-Column Navy-Header Stock Table */}
                  {(sheet.rows.length > 0 || sheet.showEmptyState) && (
                    <div className={sheet.showBanner ? 'mt-4 shrink-0' : 'mt-2 shrink-0'}>
                      <table className="w-full table-fixed border-collapse border border-[#AAB6C3] bg-white">
                        <colgroup>
                          <col style={{ width: '7%' }} />
                          <col style={{ width: '23%' }} />
                          <col style={{ width: '20%' }} />
                          <col style={{ width: '17%' }} />
                          <col style={{ width: '11%' }} />
                          <col style={{ width: '8%' }} />
                          <col style={{ width: '14%' }} />
                        </colgroup>
                        <thead>
                          <tr className="bg-[#002060] text-white text-[12px] leading-[1.25]">
                            <th className="py-2 px-1 border border-[#AAB6C3] font-bold text-center align-middle">
                              S. No.
                            </th>
                            <th className="py-2 px-2 border border-[#AAB6C3] font-bold text-left align-middle">
                              Medicine Name
                            </th>
                            <th className="py-2 px-1 border border-[#AAB6C3] font-bold text-center align-middle">
                              Balance Stock of {r.previousMonthName}
                            </th>
                            <th className="py-2 px-1 border border-[#AAB6C3] font-bold text-center align-middle">
                              Received in {r.monthName}
                            </th>
                            <th className="py-2 px-1 border border-[#AAB6C3] font-bold text-center align-middle">
                              Total Stock
                            </th>
                            <th className="py-2 px-1 border border-[#AAB6C3] font-bold text-center align-middle">
                              Issued
                            </th>
                            <th className="py-2 px-1.5 border border-[#AAB6C3] font-bold text-center align-middle">
                              Balance
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {sheet.showEmptyState ? (
                            <tr>
                              <td
                                colSpan={7}
                                className="py-6 px-3 border border-[#AAB6C3] text-center text-[12px] italic text-zinc-500"
                              >
                                No medicine stock records available for this month.
                              </td>
                            </tr>
                          ) : (
                            sheet.rows.map((row, idx) => (
                              <tr
                                key={row.medicineId}
                                className={`${idx % 2 === 1 ? 'bg-[#F6F8FA]' : 'bg-white'} text-zinc-900 text-[12px] leading-[1.25]`}
                              >
                                <td className="py-1.5 px-1 border border-[#AAB6C3] text-center tabular-nums">
                                  {row.serialNo}
                                </td>
                                <td className="py-1.5 px-2 border border-[#AAB6C3] text-left break-words">
                                  {row.medicineName}
                                </td>
                                <td className="py-1.5 px-1 border border-[#AAB6C3] text-center tabular-nums">
                                  {formatBursarQty(row.openingBalance)}
                                </td>
                                <td className="py-1.5 px-1 border border-[#AAB6C3] text-center tabular-nums">
                                  {formatBursarQty(row.receivedInMonth)}
                                </td>
                                <td className="py-1.5 px-1 border border-[#AAB6C3] text-center tabular-nums">
                                  {formatBursarQty(row.totalStock)}
                                </td>
                                <td className="py-1.5 px-1 border border-[#AAB6C3] text-center tabular-nums">
                                  {formatBursarQty(row.issuedInMonth, true)}
                                </td>
                                <td className="py-1.5 px-1.5 border border-[#AAB6C3] text-right tabular-nums whitespace-nowrap">
                                  {row.balanceDisplay}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Sign-Off Row: Nurse | Bursar | Principal */}
                  {sheet.showSignOff && (
                    <div className="mt-8 grid grid-cols-3 gap-14 shrink-0">
                      <div>
                        <div className="border-t border-[#16365D] pt-1">
                          <span className="text-[12px] font-bold text-[#16365D]">Nurse</span>
                        </div>
                      </div>
                      <div>
                        <div className="border-t border-[#16365D] pt-1">
                          <span className="text-[12px] font-bold text-[#16365D]">Bursar</span>
                        </div>
                      </div>
                      <div>
                        <div className="border-t border-[#16365D] pt-1">
                          <span className="text-[12px] font-bold text-[#16365D]">Principal</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Bottom Student-Specific / Personal Medicines Sub-Table */}
                  {sheet.studentMedicines.length > 0 && (
                    <div className={sheet.showSignOff ? 'mt-5 shrink-0' : 'mt-2 shrink-0'}>
                      <table className="w-[92%] table-fixed border-collapse border border-[#AAB6C3] bg-white">
                        <colgroup>
                          <col style={{ width: '32%' }} />
                          <col style={{ width: '22%' }} />
                          <col style={{ width: '20%' }} />
                          <col style={{ width: '13%' }} />
                          <col style={{ width: '13%' }} />
                        </colgroup>
                        {sheet.showStudentHeader && (
                          <thead>
                            <tr className="bg-[#002060] text-white text-[12px] leading-[1.25]">
                              <th className="py-1.5 px-2 border border-[#AAB6C3] font-bold text-left">
                                Medicine Name
                              </th>
                              <th className="py-1.5 px-2 border border-[#AAB6C3] font-bold text-left">
                                Student Name
                              </th>
                              <th className="py-1.5 px-1 border border-[#AAB6C3] font-bold text-center">
                                Received in {r.monthName}
                              </th>
                              <th className="py-1.5 px-1 border border-[#AAB6C3] font-bold text-center">
                                Issued
                              </th>
                              <th className="py-1.5 px-1 border border-[#AAB6C3] font-bold text-center">
                                Balance
                              </th>
                            </tr>
                          </thead>
                        )}
                        <tbody>
                          {sheet.studentMedicines.map((sm, idx) => (
                            <tr
                              key={sm.medicineId}
                              className={`${idx % 2 === 1 ? 'bg-[#F6F8FA]' : 'bg-white'} text-zinc-900 text-[12px] leading-[1.25]`}
                            >
                              <td className="py-1.5 px-2 border border-[#AAB6C3] text-left break-words">
                                {sm.medicineName}
                              </td>
                              <td className="py-1.5 px-2 border border-[#AAB6C3] text-left break-words">
                                {sm.studentName}
                              </td>
                              <td className="py-1.5 px-1 border border-[#AAB6C3] text-center tabular-nums">
                                {formatBursarQty(sm.receivedInMonth)}
                              </td>
                              <td className="py-1.5 px-1 border border-[#AAB6C3] text-center tabular-nums">
                                {formatBursarQty(sm.issuedInMonth)}
                              </td>
                              <td className="py-1.5 px-1 border border-[#AAB6C3] text-center tabular-nums">
                                {formatBursarQty(sm.balance)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )
            );
          })()}

        {/* REPORT TYPE 4: SINGLE VISIT SLIP */}
        {config.type === 'single-visit' &&
          renderA4Sheet(
            0,
            1,
            <>
              {renderFullLetterhead()}
              <div>
                <div className="mb-4 bg-[#FAFAFB] border-y border-zinc-200 px-3.5 py-2.5 flex items-baseline justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-950 font-display tracking-tight">
                      Individual Student Infirmary Visit Slip
                    </h2>
                    <p className="text-xs text-zinc-500">
                      Visit ID:{' '}
                      <span className="font-mono font-medium text-zinc-700">{config.visit.visit_id}</span>
                    </p>
                  </div>
                  <div className="text-xs font-mono tabular-nums text-zinc-700">
                    Date: <strong className="text-zinc-950">{extractDatePart(config.visit.visit_datetime)}</strong> · Time:{' '}
                    <strong className="text-zinc-950">{formatTimeFromDatetime(config.visit.visit_datetime)}</strong>
                  </div>
                </div>

                <div className="border-y border-zinc-200 divide-y divide-zinc-200 text-xs">
                  <div className="grid grid-cols-2 divide-x divide-zinc-200">
                    <div className="p-3">
                      <span className="text-zinc-500 block text-[12px]">Student Full Name</span>
                      <span className="font-bold text-sm text-zinc-900">
                        {formatStudentName(config.student.full_name) || config.student.full_name}
                      </span>
                    </div>
                    <div className="p-3">
                      <span className="text-zinc-500 block text-[12px]">
                        Class &amp; Roll Number
                      </span>
                      <span className="font-mono font-bold text-sm text-zinc-900">
                        {config.student.section} · Roll #{config.student.roll_number}
                      </span>
                    </div>
                  </div>

                  <div className="p-3">
                    <span className="text-zinc-500 block text-[12px] mb-0.5">
                      Reason for Visit / Health Concern
                    </span>
                    <p className="font-bold text-zinc-900 text-sm">
                      <FormattedClinicalText text={config.visit.reason} />
                    </p>
                  </div>

                  <div className="p-3">
                    <span className="text-zinc-500 block text-[12px] mb-0.5">
                      Clinical Observations
                    </span>
                    <p className="text-zinc-800">
                      {config.visit.observations ? (
                        <FormattedClinicalText text={config.visit.observations} />
                      ) : (
                        'None recorded'
                      )}
                    </p>
                  </div>

                  <div className="p-3">
                    <span className="text-zinc-500 block text-[12px] mb-0.5">
                      Care Provided / Action Taken
                    </span>
                    <p className="text-zinc-900 font-semibold">
                      <FormattedClinicalText text={config.visit.action_taken} />
                    </p>
                  </div>

                  <div className="p-3">
                    <span className="text-zinc-500 block text-[12px] mb-0.5">
                      Medication Administered
                    </span>
                    <p className="font-bold text-zinc-900">
                      <FormattedClinicalText text={formatMedicineDisplay(config.visit)} />
                    </p>
                  </div>

                  {config.visit.notes && (
                    <div className="p-3">
                      <span className="text-zinc-500 block text-[12px] mb-0.5">
                        Additional Clinical Notes
                      </span>
                      <p className="text-zinc-700">
                        <FormattedClinicalText text={config.visit.notes} />
                      </p>
                    </div>
                  )}
                </div>
              </div>
              {renderSignatures()}
              {renderPageFooter(1, 1)}
            </>
          )}
      </div>
    </div>
  );
};

// Format Plain Text Summary for Quick Copy (No Student ID)
function generateTextSummary(
  config: PrintReportConfig,
  staffName: string,
  todayIso: string
): string {
  const header = `========================================================\n${SCHOOL_NAME}\nSCHOOL INFIRMARY & STUDENT HEALTH RECORD\nDate: ${todayIso}\n========================================================\n\n`;

  if (config.type === 'daily-log') {
    const list = config.entries
      .map(
        (e) =>
          `[#${e.visitNumber}] ${e.visitTimeFormatted} | ${formatStudentName(e.student.full_name) || e.student.full_name} (${e.student.section} #${e.student.roll_number})\n` +
          `  Reason: ${stripRichFormatting(e.visit.reason)}${e.visit.observations ? ` (Obs: ${stripRichFormatting(e.visit.observations)})` : ''}\n` +
          `  Action: ${stripRichFormatting(e.visit.action_taken)}\n` +
          `  Medicine: ${stripRichFormatting(e.medicineSummary)}\n`
      )
      .join('\n');
    return `${header}DAILY STUDENT VISIT LOG\nLog Date: ${config.date}\nTotal Visits: ${config.entries.length}\nRecorded by: ${staffName}\n\n${list || 'No visits recorded.'}\n`;
  }

  if (config.type === 'student-history') {
    const grPart = config.student.gr_number ? ` · GR No: ${config.student.gr_number}` : '';
    const measLine = `Latest Height / Weight: ${formatMeasurementWithBmi(config.latestMeasurement)}${
      config.latestMeasurement?.measurement_date ? ` (${config.latestMeasurement.measurement_date})` : ''
    }`;
    const healthLine =
      config.healthProfiles.length > 0
        ? `Medical Conditions / Allergies: ${config.healthProfiles
            .map((h) => `${h.condition_or_note} (${h.status})`)
            .join('; ')}`
        : 'Medical Conditions / Allergies: None recorded';
    const list = config.visits
      .map(
        (v) =>
          `• ${extractDatePart(v.visit_datetime)} ${formatTimeFromDatetime(v.visit_datetime)}:\n` +
          `  Reason: ${stripRichFormatting(v.reason)}${v.observations ? ` (Obs: ${stripRichFormatting(v.observations)})` : ''}\n` +
          `  Care Provided: ${stripRichFormatting(v.action_taken)}\n` +
          `  Medicine: ${stripRichFormatting(formatMedicineDisplay(v))}\n`
      )
      .join('\n');
    return (
      `${header}STUDENT HEALTH RECORD: ${formatStudentName(config.student.full_name) || config.student.full_name}\n` +
      `Section: ${config.student.section} · Roll #${config.student.roll_number}${grPart}\n` +
      `${measLine}\n` +
      `${healthLine}\n` +
      `Total Visits: ${config.visits.length}\n\n` +
      `${list || 'No visits recorded.'}\n`
    );
  }

  if (config.type === 'monthly-principal-report') {
    const r = config.report;
    const rowsText = r.rows
      .map((row) => {
        const casesLines = row.cases.map((c) => `    ${c.label}: ${c.count}`);
        if (row.otherCasesCount > 0) {
          casesLines.push(`    Other: ${row.otherCasesCount}`);
        }
        const casesBlock = casesLines.length > 0 ? casesLines.join('\n') : '    0';
        return (
          `${row.parameter}\n` +
          `  Current Month Count (${r.monthName}): ${row.currentCount}\n` +
          `  Previous Month Count (${r.previousMonthName}): ${row.previousCount}\n` +
          `  Common Illnesses / Cases Reported:\n${casesBlock}\n` +
          `  Action Taken / Hospital Referrals: ${row.referralCount}`
        );
      })
      .join('\n\n');
    return `${header}HEALTH AND INFIRMARY LOG\nMonth: ${r.monthLabel}\n\n${rowsText}\n`;
  }

  if (config.type === 'monthly-bursar-stock-report') {
    const r = config.report;
    const rowsText = r.rows
      .map(
        (row) =>
          `${row.serialNo}. ${row.medicineName} | Open: ${formatBursarQty(row.openingBalance)} | Recv: ${formatBursarQty(row.receivedInMonth)} | Total: ${formatBursarQty(row.totalStock)} | Issued: ${formatBursarQty(row.issuedInMonth, true)} | Balance: ${row.balanceDisplay}`
      )
      .join('\n');
    const studentBlock =
      r.studentMedicines.length > 0
        ? `\nStudent Medicines:\n` +
          r.studentMedicines
            .map(
              (sm) =>
                `  ${sm.medicineName} (${sm.studentName}) | Recv: ${formatBursarQty(sm.receivedInMonth)} | Issued: ${formatBursarQty(sm.issuedInMonth)} | Balance: ${formatBursarQty(sm.balance)}`
            )
            .join('\n')
        : '';
    return `${header}MONTHLY STOCK REPORT – ${r.monthLabelUpper}\n\n${rowsText || 'No medicine stock records available.'}\n${studentBlock}\n`;
  }

  // Single visit
  const grPart = config.student.gr_number ? ` · GR No: ${config.student.gr_number}` : '';
  return (
    `${header}INDIVIDUAL VISIT SLIP\n` +
    `Student: ${formatStudentName(config.student.full_name) || config.student.full_name} (${config.student.section} · Roll #${config.student.roll_number}${grPart})\n` +
    `Visit ID: ${config.visit.visit_id}\n` +
    `Date & Time: ${extractDatePart(config.visit.visit_datetime)} at ${formatTimeFromDatetime(config.visit.visit_datetime)}\n` +
    `Reason for Visit: ${stripRichFormatting(config.visit.reason)}\n` +
    `Clinical Observations: ${stripRichFormatting(config.visit.observations) || 'None recorded'}\n` +
    `Care Provided: ${stripRichFormatting(config.visit.action_taken)}\n` +
    `Medicine Administered: ${stripRichFormatting(formatMedicineDisplay(config.visit))}\n` +
    (config.visit.notes ? `Additional Notes: ${stripRichFormatting(config.visit.notes)}\n` : '') +
    `Recorded by: ${stripRichFormatting(staffName)}\n`
  );
}

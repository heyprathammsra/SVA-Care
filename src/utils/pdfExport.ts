import { jsPDF } from 'jspdf';
import autoTable, { type RowInput } from 'jspdf-autotable';
import {
  calculateBmi,
  computeCommonIssues,
  computeFrequentVisitors,
  extractDatePart,
  filterDatabaseByMonth,
  formatMedicineDisplay,
  formatShiftPeriodLabel,
  formatStudentName,
  formatTimeFromDatetime,
  formatYearMonthLabel,
  getMedicalReportImages,
  getStockStatus,
  isValidYearMonth,
  resolveVisitShiftPeriod,
  type DailyLogEntry,
  type HealthProfileRecord,
  type MeasurementRecord,
  type NurseDatabase,
  type StudentRecord,
  type VisitRecord,
} from './nurseLogic.ts';
import {
  DEFAULT_STAFF_NAME,
  SCHOOL_LOGO_FALLBACK_URL,
  SCHOOL_LOGO_URL,
  SCHOOL_NAME,
  getTodayLocalDateString,
} from './seedData.ts';
import { stripRichFormatting } from './richText.ts';

export type PrintReportConfig =
  | {
      type: 'daily-log';
      date: string;
      entries: DailyLogEntry[];
      staffName?: string;
      nurseName?: string;
    }
  | {
      type: 'student-history';
      student: StudentRecord;
      visits: VisitRecord[];
      healthProfiles: HealthProfileRecord[];
      latestMeasurement?: MeasurementRecord;
      startDate?: string;
      endDate?: string;
      staffName?: string;
      nurseName?: string;
    }
  | {
      type: 'single-visit';
      student: StudentRecord;
      visit: VisitRecord;
      staffName?: string;
      nurseName?: string;
    };

export type DownloadableSheetTab =
  | 'Students'
  | 'Visits'
  | 'Measurements'
  | 'Health Profiles'
  | 'Medicines'
  | 'Items'
  | 'Bills'
  | 'Stock Ledger'
  | 'Doctor Visits'
  | 'External OPD'
  | 'Medical Camps'
  | 'Annual Checkups'
  | 'Medical Reports'
  | 'Health Insights'
  | 'All';

export type DownloadableExcelTab =
  | Exclude<DownloadableSheetTab, 'Health Insights'>
  | 'Menstrual Log';

type JsPdfWithAutoTable = jsPDF & {
  lastAutoTable?: {
    finalY?: number;
  };
};

// Standard PDF WinAnsi fonts (helvetica) do not support U+20B9 (₹) or some arrows/bullets cleanly
function pdfSafeText(value: unknown): string {
  return stripRichFormatting(String(value ?? ''))
    .replace(/₹/g, 'Rs. ')
    .replace(/•/g, '-')
    .replace(/—/g, '-')
    .replace(/–/g, '-')
    .replace(/·/g, '|')
    .replace(/\u00a0/g, ' ')
    .trim();
}

function pdfSafeOrDash(value: unknown): string {
  const s = pdfSafeText(value);
  return s || '-';
}

function formatInrPdf(amount: number): string {
  const num = Number(amount) || 0;
  return `Rs. ${num.toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function getPrintReportPdfFilename(config: PrintReportConfig): string {
  if (config.type === 'daily-log') {
    return `Infirmary-Daily-Log-${config.date}.pdf`;
  }
  if (config.type === 'student-history') {
    const sanitizedName = config.student.full_name.replace(/[^a-zA-Z0-9]/g, '_');
    return `Health-History-${sanitizedName}-${config.student.roll_number}.pdf`;
  }
  const sanitizedName = config.student.full_name.replace(/[^a-zA-Z0-9]/g, '_');
  return `Visit-Slip-${sanitizedName}-${config.visit.visit_id}.pdf`;
}

export function getSheetPdfFilename(
  tab: DownloadableSheetTab,
  todayIso?: string,
  month?: string | null
): string {
  const stamp = isValidYearMonth(month)
    ? month.trim()
    : todayIso || getTodayLocalDateString();
  return tab === 'All'
    ? `SVA_Infirmary_All_Sheets_${stamp}.pdf`
    : `SVA_${tab.replace(/\s+/g, '_')}_${stamp}.pdf`;
}

// Cached PNG data URL of the official school crest for crisp embedding in every downloaded PDF
let cachedSchoolLogoDataUrl: string | null | undefined = undefined;
let inflightSchoolLogoPromise: Promise<string | null> | null = null;
const SCHOOL_LOGO_ASPECT_RATIO = 611 / 766;

async function fetchImageAsDataUrl(url: string): Promise<string | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;
  try {
    const res = await fetch(url, { cache: 'force-cache' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function loadSchoolLogoDataUrl(): Promise<string | null> {
  if (cachedSchoolLogoDataUrl !== undefined) {
    return cachedSchoolLogoDataUrl;
  }
  if (inflightSchoolLogoPromise) {
    return inflightSchoolLogoPromise;
  }
  inflightSchoolLogoPromise = (async () => {
    const primary = await fetchImageAsDataUrl(SCHOOL_LOGO_URL);
    if (primary) {
      cachedSchoolLogoDataUrl = primary;
      return primary;
    }
    const fallback = await fetchImageAsDataUrl(SCHOOL_LOGO_FALLBACK_URL);
    cachedSchoolLogoDataUrl = fallback;
    return fallback;
  })();
  try {
    return await inflightSchoolLogoPromise;
  } finally {
    inflightSchoolLogoPromise = null;
  }
}

export function preloadSchoolLogoForPdf(): void {
  if (typeof window !== 'undefined' && cachedSchoolLogoDataUrl === undefined) {
    void loadSchoolLogoDataUrl();
  }
}

const PORTRAIT_MARGIN = 28;
const LANDSCAPE_MARGIN = 28;

function drawPortraitLetterhead(
  doc: jsPDF,
  todayIso: string,
  subtitle?: string,
  logoDataUrl?: string | null
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = PORTRAIT_MARGIN;
  const resolvedLogo = logoDataUrl !== undefined ? logoDataUrl : cachedSchoolLogoDataUrl;

  let textX = margin;
  if (resolvedLogo) {
    const logoH = 44;
    const logoW = Number((logoH * SCHOOL_LOGO_ASPECT_RATIO).toFixed(2));
    try {
      doc.addImage(resolvedLogo, 'PNG', margin, 22, logoW, logoH, 'sva-crest', 'FAST');
      textX = margin + logoW + 10;
    } catch {
      // Fallback cleanly to text-only letterhead if image bytes are invalid
      textX = margin;
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(24, 24, 27);
  doc.text(pdfSafeText(SCHOOL_NAME), textX, 41);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(82, 82, 91);
  doc.text('School Infirmary & Student Health', textX, 55);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(24, 24, 27);
  doc.text('Official Health Record', pageWidth - margin, 41, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(82, 82, 91);
  doc.text(`Generated: ${todayIso}`, pageWidth - margin, 54, { align: 'right' });

  doc.setDrawColor(24, 24, 27);
  doc.setLineWidth(1.2);
  doc.line(margin, 72, pageWidth - margin, 72);

  if (subtitle) {
    doc.setFontSize(8.5);
    doc.setTextColor(113, 113, 122);
    doc.text(pdfSafeText(subtitle), margin, 84);
    return 94;
  }

  return 84;
}

function drawPortraitRunningHeader(doc: jsPDF, subtitle: string, todayIso: string): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = PORTRAIT_MARGIN;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(24, 24, 27);
  doc.text(`${pdfSafeText(SCHOOL_NAME)} | ${pdfSafeText(subtitle)}`, margin, 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(113, 113, 122);
  doc.text(`Generated: ${todayIso}`, pageWidth - margin, 26, { align: 'right' });

  doc.setDrawColor(212, 212, 216);
  doc.setLineWidth(0.5);
  doc.line(margin, 34, pageWidth - margin, 34);
}

function drawPortraitSignatures(
  doc: JsPdfWithAutoTable,
  startY: number,
  staffName: string,
  runningHeaderSubtitle?: string,
  todayIso?: string
): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = PORTRAIT_MARGIN;
  const neededHeight = 68;

  let y = startY + 14;
  if (y + neededHeight > pageHeight - 44) {
    doc.addPage();
    if (runningHeaderSubtitle && todayIso) {
      drawPortraitRunningHeader(doc, runningHeaderSubtitle, todayIso);
    }
    y = 56;
  }

  const usableW = pageWidth - margin * 2;
  const boxWidth = 154;
  const gap = (usableW - boxWidth * 3) / 2;
  const cols = [
    { label: 'Nurse', sub: staffName ? pdfSafeText(staffName) : '', x: margin },
    { label: 'Bursar', sub: '', x: margin + boxWidth + gap },
    { label: 'Principal', sub: '', x: margin + (boxWidth + gap) * 2 },
  ];

  cols.forEach((col) => {
    // Open signing space above the line (y to y + 36)
    doc.setDrawColor(161, 161, 170);
    doc.setLineWidth(0.75);
    doc.line(col.x, y + 36, col.x + boxWidth, y + 36);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(24, 24, 27);
    doc.text(col.label, col.x, y + 49);

    if (col.sub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(113, 113, 122);
      doc.text(col.sub, col.x, y + 60, { maxWidth: boxWidth });
    }
  });
}

function stampPortraitFooters(doc: jsPDF): void {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = PORTRAIT_MARGIN;

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.5);
    doc.line(margin, pageHeight - 36, pageWidth - margin, pageHeight - 36);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(161, 161, 170);
    doc.text(
      `${pdfSafeText(SCHOOL_NAME)} | Confidential Student Health Record`,
      margin,
      pageHeight - 23
    );
    doc.text(
      `Page ${i} of ${pageCount} | Official Health Record`,
      pageWidth - margin,
      pageHeight - 23,
      { align: 'right' }
    );
  }
}

export function buildPrintReportPdfDoc(
  config: PrintReportConfig,
  staffNameArg?: string,
  todayIsoArg?: string,
  logoDataUrl?: string | null
): { doc: jsPDF; filename: string } {
  const staffName = staffNameArg || config.staffName || config.nurseName || DEFAULT_STAFF_NAME;
  const todayIso = todayIsoArg || getTodayLocalDateString();
  const filename = getPrintReportPdfFilename(config);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
    compress: true,
  }) as JsPdfWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = PORTRAIT_MARGIN;
  const contentWidth = pageWidth - margin * 2;

  let y = drawPortraitLetterhead(doc, todayIso, undefined, logoDataUrl);

  if (config.type === 'daily-log') {
    // Minimalist Monochrome Summary Strip (hairline top/bottom, zero heavy box clutter)
    doc.setFillColor(250, 250, 251);
    doc.rect(margin, y, contentWidth, 36, 'F');
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.6);
    doc.line(margin, y, pageWidth - margin, y);
    doc.line(margin, y + 36, pageWidth - margin, y + 36);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(17, 17, 17);
    doc.text('Daily Student Infirmary Log', margin + 10, y + 15);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(113, 113, 122);
    doc.text('Chronological infirmary attendance register', margin + 10, y + 27.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    doc.setTextColor(17, 17, 17);
    doc.text(
      `Date: ${config.date}  |  Total Visits: ${config.entries.length}`,
      pageWidth - margin - 10,
      y + 21.5,
      { align: 'right' }
    );

    y += 48;

    if (config.entries.length === 0) {
      doc.setDrawColor(228, 228, 231);
      doc.rect(margin, y, contentWidth, 48, 'S');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(113, 113, 122);
      doc.text(`No student visits recorded for ${config.date}.`, pageWidth / 2, y + 28, {
        align: 'center',
      });
      y += 56;
    } else {
      const body: RowInput[] = config.entries.map((entry) => {
        const cleanReason = pdfSafeText(entry.visit.reason);
        const cleanObs = pdfSafeText(entry.visit.observations);
        const reasonText = [cleanReason, cleanObs ? `Obs: ${cleanObs}` : '']
          .filter(Boolean)
          .join('\n') || '-';
        const cleanAction = pdfSafeText(entry.visit.action_taken);
        const cleanNotes = pdfSafeText(entry.visit.notes);
        const actionText = cleanAction && cleanNotes
          ? `${cleanAction}\nNote: ${cleanNotes}`
          : cleanAction || cleanNotes || '-';
        return [
          String(entry.visitNumber),
          pdfSafeText(entry.visitTimeFormatted),
          pdfSafeText(formatStudentName(entry.student.full_name)),
          pdfSafeText(`${entry.student.section} | #${entry.student.roll_number}`),
          reasonText,
          actionText,
          pdfSafeOrDash(entry.medicineSummary),
        ];
      });

      // Total contentWidth = 539.28pt (24+52+110+66+82+102 = 436pt; auto Medicine = 103.28pt)
      const dailyColumnStyles = {
        0: { cellWidth: 24, halign: 'center' as const, cellPadding: { top: 6.5, right: 4, bottom: 6.5, left: 4 }, textColor: [113, 113, 122] as [number, number, number] },
        1: { cellWidth: 52, halign: 'left' as const, textColor: [82, 82, 91] as [number, number, number] },
        2: { cellWidth: 110, halign: 'left' as const, fontStyle: 'bold' as const },
        3: { cellWidth: 66, halign: 'left' as const, textColor: [82, 82, 91] as [number, number, number] },
        4: { cellWidth: 82, halign: 'left' as const },
        5: { cellWidth: 102, halign: 'left' as const },
        6: { cellWidth: 'auto' as const, halign: 'left' as const },
      };

      autoTable(doc, {
        startY: y,
        margin: { top: 48, left: margin, right: margin, bottom: 52 },
        head: [['#', 'Time', 'Student Name', 'Class / Roll', 'Reason & Obs.', 'Action Taken', 'Medicine Given']],
        body,
        theme: 'plain',
        showHead: 'everyPage',
        rowPageBreak: 'avoid',
        styles: {
          font: 'helvetica',
          fontSize: 7.8,
          cellPadding: { top: 6.5, right: 8, bottom: 6.5, left: 6 },
          textColor: [24, 24, 27],
          lineColor: [228, 228, 231],
          lineWidth: { bottom: 0.4 },
          valign: 'top',
          overflow: 'linebreak',
        },
        headStyles: {
          fillColor: [245, 245, 246],
          textColor: [17, 17, 17],
          fontStyle: 'bold',
          fontSize: 7.8,
          cellPadding: { top: 7, right: 8, bottom: 7, left: 6 },
          lineColor: [24, 24, 27],
          lineWidth: { top: 0.4, bottom: 1 },
        },
        alternateRowStyles: {
          fillColor: [250, 250, 251],
        },
        columnStyles: dailyColumnStyles,
        didParseCell: (data) => {
          if (data.section === 'head') {
            const colStyle = dailyColumnStyles[data.column.index as keyof typeof dailyColumnStyles];
            if (colStyle?.halign) {
              data.cell.styles.halign = colStyle.halign;
            }
          }
        },
        didDrawPage: (data) => {
          if (data.pageNumber > 1) {
            drawPortraitRunningHeader(
              doc,
              `Daily Student Infirmary Log (${config.date}) - Cont.`,
              todayIso
            );
          }
        },
      });
      y = doc.lastAutoTable?.finalY ?? y + 60;
    }

    drawPortraitSignatures(
      doc,
      y,
      staffName,
      `Daily Student Infirmary Log (${config.date}) - Cont.`,
      todayIso
    );
    stampPortraitFooters(doc);
    return { doc, filename };
  }

  if (config.type === 'student-history') {
    const titleText =
      config.startDate || config.endDate
        ? `Student Health History (${config.startDate || 'Start'} to ${config.endDate || 'Present'})`
        : 'Student Health & Infirmary History';

    const profileText =
      config.healthProfiles.length > 0
        ? `Medical Profile / Care Notes: ${config.healthProfiles
            .map((h) => `${h.condition_or_note} (${h.status})`)
            .join('; ')}`
        : '';

    const boxHeight = profileText ? 84 : 64;
    doc.setFillColor(250, 250, 251);
    doc.rect(margin, y, contentWidth, boxHeight, 'F');
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.6);
    doc.line(margin, y, pageWidth - margin, y);
    doc.line(margin, y + boxHeight, pageWidth - margin, y + boxHeight);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(17, 17, 17);
    doc.text(pdfSafeText(titleText), margin + 10, y + 15.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(82, 82, 91);
    doc.text(`Total Visits: ${config.visits.length}`, pageWidth - margin - 10, y + 15.5, {
      align: 'right',
    });

    doc.setDrawColor(228, 228, 231);
    doc.line(margin + 10, y + 22, pageWidth - margin - 10, y + 22);

    const colW = (contentWidth - 20) / 3;
    const labelY = y + 33;
    const valY = y + 45;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(113, 113, 122);
    doc.text('Student Name', margin + 10, labelY);
    doc.text('Class & Roll Number', margin + 10 + colW, labelY);
    doc.text('Latest Height / Weight', margin + 10 + colW * 2, labelY);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(24, 24, 27);
    doc.text(pdfSafeText(formatStudentName(config.student.full_name)), margin + 10, valY, { maxWidth: colW - 8 });
    doc.setFont('helvetica', 'normal');
    const grSuffix = config.student.gr_number ? ` (GR ${config.student.gr_number})` : '';
    doc.text(
      pdfSafeText(`${config.student.section} | Roll #${config.student.roll_number}${grSuffix}`),
      margin + 10 + colW,
      valY,
      { maxWidth: colW - 8 }
    );
    const measLabel = (() => {
      const m = config.latestMeasurement;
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
    })();
    doc.text(measLabel, margin + 10 + colW * 2, valY);

    if (profileText) {
      doc.setDrawColor(228, 228, 231);
      doc.line(margin + 10, y + 54, pageWidth - margin - 10, y + 54);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(39, 39, 42);
      doc.text(pdfSafeText(profileText), margin + 10, y + 66, {
        maxWidth: contentWidth - 20,
      });
    }

    y += boxHeight + 12;

    if (config.visits.length === 0) {
      doc.setDrawColor(212, 212, 216);
      doc.rect(margin, y, contentWidth, 48, 'S');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(113, 113, 122);
      doc.text(
        'No visits recorded for this student in the selected period.',
        pageWidth / 2,
        y + 28,
        { align: 'center' }
      );
      y += 56;
    } else {
      const body: RowInput[] = config.visits.map((v) => {
        const cleanReason = pdfSafeText(v.reason);
        const cleanObs = pdfSafeText(v.observations);
        const reasonText = [cleanReason, cleanObs ? `Obs: ${cleanObs}` : '']
          .filter(Boolean)
          .join('\n') || '-';
        const cleanAction = pdfSafeText(v.action_taken);
        const cleanNotes = pdfSafeText(v.notes);
        const actionText = cleanAction && cleanNotes
          ? `${cleanAction}\nNote: ${cleanNotes}`
          : cleanAction || cleanNotes || '-';
        return [
          `${extractDatePart(v.visit_datetime)}\n${formatTimeFromDatetime(v.visit_datetime)}`,
          reasonText,
          actionText,
          pdfSafeOrDash(formatMedicineDisplay(v)),
        ];
      });

      autoTable(doc, {
        startY: y,
        margin: { top: 48, left: margin, right: margin, bottom: 52 },
        head: [['Date & Time', 'Reason & Observations', 'Action Taken / Resolution', 'Medicine Given']],
        body,
        theme: 'plain',
        showHead: 'everyPage',
        rowPageBreak: 'avoid',
        styles: {
          font: 'helvetica',
          fontSize: 8.3,
          cellPadding: { top: 6, right: 6, bottom: 6, left: 6 },
          textColor: [24, 24, 27],
          lineColor: [228, 228, 231],
          lineWidth: { bottom: 0.4 },
          valign: 'top',
          overflow: 'linebreak',
        },
        headStyles: {
          fillColor: [245, 245, 246],
          textColor: [17, 17, 17],
          fontStyle: 'bold',
          fontSize: 8.2,
          cellPadding: { top: 6.5, right: 6, bottom: 6.5, left: 6 },
          lineColor: [24, 24, 27],
          lineWidth: { top: 0.4, bottom: 1 },
        },
        alternateRowStyles: {
          fillColor: [250, 250, 251],
        },
        columnStyles: {
          0: { cellWidth: 78, textColor: [82, 82, 91] },
          1: { cellWidth: 168 },
          2: { cellWidth: 162 },
          3: { cellWidth: 'auto' },
        },
        didDrawPage: (data) => {
          if (data.pageNumber > 1) {
            drawPortraitRunningHeader(
              doc,
              `${formatStudentName(config.student.full_name)} (${config.student.section} | #${config.student.roll_number}) - Health History Cont.`,
              todayIso
            );
          }
        },
      });
      y = doc.lastAutoTable?.finalY ?? y + 60;
    }

    drawPortraitSignatures(
      doc,
      y,
      staffName,
      `${formatStudentName(config.student.full_name)} (${config.student.section} | #${config.student.roll_number}) - Health History Cont.`,
      todayIso
    );
    stampPortraitFooters(doc);
    return { doc, filename };
  }

  // REPORT TYPE 3: SINGLE VISIT SLIP
  doc.setFillColor(250, 250, 251);
  doc.rect(margin, y, contentWidth, 38, 'F');
  doc.setDrawColor(228, 228, 231);
  doc.setLineWidth(0.6);
  doc.line(margin, y, pageWidth - margin, y);
  doc.line(margin, y + 38, pageWidth - margin, y + 38);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(17, 17, 17);
  doc.text('Individual Student Infirmary Visit Slip', margin + 10, y + 15.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(113, 113, 122);
  doc.text(`Visit ID: ${pdfSafeText(config.visit.visit_id)}`, margin + 10, y + 28.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(17, 17, 17);
  doc.text(
    `Date: ${extractDatePart(config.visit.visit_datetime)}   |   Time: ${formatTimeFromDatetime(config.visit.visit_datetime)}`,
    pageWidth - margin - 10,
    y + 22,
    { align: 'right' }
  );

  y += 48;

  const slipRows: RowInput[] = [
    ['Student Full Name', pdfSafeText(formatStudentName(config.student.full_name))],
    [
      'Class & Roll Number',
      pdfSafeText(
        `${config.student.section} | Roll #${config.student.roll_number}${
          config.student.gr_number ? ` | GR ${config.student.gr_number}` : ''
        }`
      ),
    ],
    ['Reason for Visit / Health Concern', pdfSafeText(config.visit.reason)],
    ['Clinical Observations', pdfSafeText(config.visit.observations || 'None recorded')],
    ['Care Provided / Action Taken', pdfSafeOrDash(config.visit.action_taken)],
    ['Medication Administered', pdfSafeOrDash(formatMedicineDisplay(config.visit))],
  ];

  if (config.visit.notes) {
    slipRows.push(['Additional Clinical Notes', pdfSafeText(config.visit.notes)]);
  }

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin, bottom: 48 },
    body: slipRows,
    theme: 'plain',
    styles: {
      font: 'helvetica',
      fontSize: 9.2,
      cellPadding: { top: 8, right: 8, bottom: 8, left: 8 },
      textColor: [24, 24, 27],
      lineColor: [228, 228, 231],
      lineWidth: { bottom: 0.5 },
      valign: 'top',
    },
    columnStyles: {
      0: { cellWidth: 168, fillColor: [250, 250, 251], fontStyle: 'bold', textColor: [82, 82, 91] },
      1: { cellWidth: 'auto', fontStyle: 'normal' },
    },
  });

  y = doc.lastAutoTable?.finalY ?? y + 180;
  drawPortraitSignatures(doc, y, staffName);
  stampPortraitFooters(doc);
  return { doc, filename };
}

export async function downloadPrintReportPdf(
  config: PrintReportConfig,
  staffName?: string
): Promise<string> {
  const logoDataUrl = await loadSchoolLogoDataUrl();
  const { doc, filename } = buildPrintReportPdfDoc(config, staffName, undefined, logoDataUrl);
  if (typeof window !== 'undefined') {
    doc.save(filename);
  }
  return filename;
}

function drawLandscapeSheetHeader(
  doc: jsPDF,
  title: string,
  recordCount: number,
  generatedStr: string,
  confidentialNote?: string,
  logoDataUrl?: string | null
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = LANDSCAPE_MARGIN;
  const resolvedLogo = logoDataUrl !== undefined ? logoDataUrl : cachedSchoolLogoDataUrl;

  let titleX = margin;
  if (resolvedLogo) {
    const logoH = 38;
    const logoW = Number((logoH * SCHOOL_LOGO_ASPECT_RATIO).toFixed(2));
    try {
      doc.addImage(resolvedLogo, 'PNG', margin, 22, logoW, logoH, 'sva-crest', 'FAST');
      titleX = margin + logoW + 10;
    } catch {
      titleX = margin;
    }
  }

  // Minimalist Monochrome Editorial Letterhead (crisp ink black on pure white)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(17, 17, 17);
  doc.text(pdfSafeText(SCHOOL_NAME), titleX, 37);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(113, 113, 122);
  doc.text('School Infirmary & Student Health', titleX, 50);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(17, 17, 17);
  doc.text(pdfSafeText(title), pageWidth - margin, 37, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(113, 113, 122);
  const note = confidentialNote || 'Confidential School Medical Register';
  doc.text(
    pdfSafeText(
      `${note}  |  ${recordCount} ${recordCount === 1 ? 'record' : 'records'}  |  ${generatedStr}`
    ),
    pageWidth - margin,
    50,
    { align: 'right' }
  );

  doc.setDrawColor(24, 24, 27);
  doc.setLineWidth(1.1);
  doc.line(margin, 67, pageWidth - margin, 67);

  return 78;
}

function renderLandscapeSectionTable(
  doc: JsPdfWithAutoTable,
  options: {
    title: string;
    recordCount: number;
    generatedStr: string;
    head: string[];
    body: RowInput[];
    columnStyles?: Record<number, { cellWidth?: number | 'auto' | 'wrap'; halign?: 'left' | 'center' | 'right' }>;
    emptyMessage: string;
    confidentialNote?: string;
    startOnNewPage?: boolean;
    logoDataUrl?: string | null;
  }
): void {
  if (options.startOnNewPage) {
    doc.addPage();
  }
  const margin = LANDSCAPE_MARGIN;
  const startY = drawLandscapeSheetHeader(
    doc,
    options.title,
    options.recordCount,
    options.generatedStr,
    options.confidentialNote,
    options.logoDataUrl
  );

  const safeBody: RowInput[] =
    options.body.length > 0
      ? options.body
      : [
          [
            {
              content: options.emptyMessage,
              colSpan: options.head.length,
              styles: { halign: 'center', textColor: [113, 113, 122], fontStyle: 'italic' },
            },
          ],
        ];

  autoTable(doc, {
    startY,
    margin: { top: 46, left: margin, right: margin, bottom: 42 },
    head: [options.head],
    body: safeBody,
    theme: 'plain',
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    styles: {
      font: 'helvetica',
      fontSize: 7.8,
      cellPadding: { top: 6, right: 8, bottom: 6, left: 6 },
      textColor: [24, 24, 27],
      lineColor: [228, 228, 231],
      lineWidth: { bottom: 0.4 },
      valign: 'top',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [245, 245, 246],
      textColor: [17, 17, 17],
      fontStyle: 'bold',
      fontSize: 7.8,
      cellPadding: { top: 6.5, right: 8, bottom: 6.5, left: 6 },
      lineColor: [24, 24, 27],
      lineWidth: { top: 0.4, bottom: 1 },
    },
    alternateRowStyles: {
      fillColor: [250, 250, 251],
    },
    columnStyles: options.columnStyles,
    didParseCell: (data) => {
      if (data.section === 'head' && options.columnStyles) {
        const colStyle = options.columnStyles[data.column.index];
        if (colStyle?.halign) {
          data.cell.styles.halign = colStyle.halign;
        }
      }
    },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) {
        const pageWidth = doc.internal.pageSize.getWidth();
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(17, 17, 17);
        doc.text(
          `${pdfSafeText(SCHOOL_NAME)}  |  ${pdfSafeText(options.title)} (Cont.)`,
          margin,
          28
        );
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(113, 113, 122);
        doc.text(pdfSafeText(options.generatedStr), pageWidth - margin, 28, { align: 'right' });
        doc.setDrawColor(228, 228, 231);
        doc.setLineWidth(0.5);
        doc.line(margin, 35, pageWidth - margin, 35);
      }
    },
  });

  drawLandscapeSignatures(
    doc,
    doc.lastAutoTable?.finalY ?? startY + 40,
    options.title,
    options.generatedStr
  );
}

function drawLandscapeSignatures(
  doc: JsPdfWithAutoTable,
  startY: number,
  title: string,
  generatedStr: string
): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = LANDSCAPE_MARGIN;
  const neededHeight = 56;

  let y = startY + 10;
  if (y + neededHeight > pageHeight - 34) {
    doc.addPage();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(17, 17, 17);
    doc.text(`${pdfSafeText(SCHOOL_NAME)}  |  ${pdfSafeText(title)} (Cont.)`, margin, 28);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(113, 113, 122);
    doc.text(pdfSafeText(generatedStr), pageWidth - margin, 28, { align: 'right' });
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.5);
    doc.line(margin, 35, pageWidth - margin, 35);
    y = 52;
  }

  const boxWidth = 190;
  const gap = (pageWidth - margin * 2 - boxWidth * 3) / 2;
  const cols = [
    { label: 'Nurse', x: margin },
    { label: 'Bursar', x: margin + boxWidth + gap },
    { label: 'Principal', x: margin + (boxWidth + gap) * 2 },
  ];

  cols.forEach((col) => {
    // Generous open space above (y to y + 36) for physical signature, then line, then label below
    doc.setDrawColor(161, 161, 170);
    doc.setLineWidth(0.75);
    doc.line(col.x, y + 36, col.x + boxWidth, y + 36);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(24, 24, 27);
    doc.text(col.label, col.x, y + 49);
  });
}

function stampLandscapeFooters(doc: jsPDF): void {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = LANDSCAPE_MARGIN;

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.5);
    doc.line(margin, pageHeight - 30, pageWidth - margin, pageHeight - 30);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(113, 113, 122);
    doc.text(
      `${pdfSafeText(SCHOOL_NAME)}  |  Confidential School Medical Register`,
      margin,
      pageHeight - 17
    );
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - margin, pageHeight - 17, {
      align: 'right',
    });
  }
}

export function buildSheetPdfDoc(
  tab: DownloadableSheetTab,
  rawDb: NurseDatabase,
  options?: { todayIso?: string; logoDataUrl?: string | null; month?: string | null }
): { doc: jsPDF; filename: string } {
  const validMonth = isValidYearMonth(options?.month) ? options.month.trim() : null;
  const periodLabel = validMonth ? formatYearMonthLabel(validMonth) : null;
  const db = validMonth ? filterDatabaseByMonth(rawDb, validMonth) : rawDb;

  const todayIso = options?.todayIso || getTodayLocalDateString();
  const logoDataUrl = options?.logoDataUrl;
  const filename = getSheetPdfFilename(tab, todayIso, validMonth);
  const generatedStr = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'pt',
    format: 'a4',
    compress: true,
  }) as JsPdfWithAutoTable;

  const students = db.students || [];
  const studentMap = new Map<string, StudentRecord>(students.map((s) => [s.student_id, s]));
  let hasDrawnAnySection = false;

  const nextNewPage = (): boolean => {
    const startNew = hasDrawnAnySection;
    hasDrawnAnySection = true;
    return startNew;
  };

  const renderSectionTable = (
    targetDoc: JsPdfWithAutoTable,
    sectionOpts: Parameters<typeof renderLandscapeSectionTable>[1]
  ): void => {
    const baseNote = sectionOpts.confidentialNote || 'Confidential School Medical Register';
    const noteWithPeriod = periodLabel ? `Period: ${periodLabel}  |  ${baseNote}` : baseNote;
    renderLandscapeSectionTable(targetDoc, {
      ...sectionOpts,
      confidentialNote: noteWithPeriod,
    });
  };

  if (tab === 'Students' || tab === 'All') {
    const sorted = [...students].sort((a, b) => {
      const secCmp = a.section.localeCompare(b.section);
      if (secCmp !== 0) return secCmp;
      return a.roll_number.localeCompare(b.roll_number, undefined, { numeric: true });
    });
    renderSectionTable(doc, {
      logoDataUrl,
      title: 'Student Roster',
      recordCount: sorted.length,
      generatedStr,
      head: ['Sr', 'GR Number', 'Student Full Name', 'Class Section', 'Roll No', 'Status', 'Last Updated'],
      body: sorted.map((s, idx) => [
        String(idx + 1),
        pdfSafeOrDash(s.gr_number),
        pdfSafeText(formatStudentName(s.full_name)),
        pdfSafeText(s.section),
        pdfSafeText(s.roll_number),
        pdfSafeText(s.active_status || 'Active'),
        extractDatePart(s.updated_at || s.created_at),
      ]),
      columnStyles: {
        0: { cellWidth: 32, halign: 'center' },
        1: { cellWidth: 96, halign: 'left' },
        2: { cellWidth: 'auto', halign: 'left' },
        3: { cellWidth: 112, halign: 'left' },
        4: { cellWidth: 72, halign: 'center' },
        5: { cellWidth: 92, halign: 'center' },
        6: { cellWidth: 105, halign: 'left' },
      },
      emptyMessage: 'No student records available.',
      startOnNewPage: nextNewPage(),
    });
  }

  if (tab === 'Visits' || tab === 'All') {
    const sorted = [...(db.visits || [])].sort((a, b) => {
      const cmp = (b.visit_datetime || '').localeCompare(a.visit_datetime || '');
      if (cmp !== 0) return cmp;
      return (b.created_at || '').localeCompare(a.created_at || '');
    });
    renderSectionTable(doc, {
      logoDataUrl,
      title: 'Infirmary Visit Log',
      recordCount: sorted.length,
      generatedStr,
      head: [
        'Sr',
        'Date',
        'Time',
        'Shift',
        'Student Name',
        'Class / Roll',
        'Reason & Observations',
        'Care / Action Taken',
        'Medicine & Item Used',
        'Recorded By',
      ],
      body: sorted.map((v, idx) => {
        const stu = studentMap.get(v.student_id);
        const sec = v.class || v.section || stu?.section || '-';
        const roll = v.roll_no || v.roll_number || stu?.roll_number || '-';
        const shiftLabel = formatShiftPeriodLabel(resolveVisitShiftPeriod(v, db.settings), true);
        const itemUsed = v.item_name
          ? `\nItem: ${v.item_name}${v.item_qty ? ` (x${v.item_qty})` : ''}`
          : '';
        return [
          String(idx + 1),
          extractDatePart(v.visit_datetime),
          formatTimeFromDatetime(v.visit_datetime),
          pdfSafeText(shiftLabel),
          pdfSafeText(formatStudentName(v.student_name || stu?.full_name) || 'Unknown'),
          pdfSafeText(`${sec} | #${roll}`),
          pdfSafeText(v.observations ? `${v.reason}\nObs: ${v.observations}` : v.reason),
          pdfSafeText(v.notes ? `${v.action_taken}\nNote: ${v.notes}` : v.action_taken),
          pdfSafeText(`${formatMedicineDisplay(v)}${itemUsed}`),
          pdfSafeOrDash(v.recorded_by || 'Staff on Duty'),
        ];
      }),
      columnStyles: {
        0: { cellWidth: 26, halign: 'center' },
        1: { cellWidth: 58, halign: 'left' },
        2: { cellWidth: 50, halign: 'left' },
        3: { cellWidth: 62, halign: 'left' },
        4: { cellWidth: 120, halign: 'left' },
        5: { cellWidth: 64, halign: 'left' },
        6: { cellWidth: 104, halign: 'left' },
        7: { cellWidth: 118, halign: 'left' },
        8: { cellWidth: 'auto', halign: 'left' },
        9: { cellWidth: 64, halign: 'left' },
      },
      emptyMessage: 'No infirmary visits recorded.',
      startOnNewPage: nextNewPage(),
    });
  }

  if (tab === 'Measurements' || tab === 'All') {
    const sorted = [...(db.measurements || [])].sort((a, b) =>
      (b.measurement_date || '').localeCompare(a.measurement_date || '')
    );
    renderSectionTable(doc, {
      logoDataUrl,
      title: 'Growth & Health Checkup Measurements',
      recordCount: sorted.length,
      generatedStr,
      head: [
        'Sr',
        'Date',
        'Student Name',
        'Class',
        'Roll No',
        'Ht (cm)',
        'Wt (kg)',
        'BMI',
        'Temp',
        'HB (g/dl)',
        'Skin Problem',
        'Notes',
      ],
      body: sorted.map((m, idx) => {
        const stu = studentMap.get(m.student_id);
        const hVal = Number(m.height_cm);
        const wVal = Number(m.weight_kg);
        const bmi = hVal > 0 && wVal > 0 ? calculateBmi(hVal, wVal) : undefined;
        return [
          String(idx + 1),
          extractDatePart(m.measurement_date),
          pdfSafeText(formatStudentName(stu?.full_name) || m.student_id),
          pdfSafeOrDash(stu?.section),
          pdfSafeOrDash(stu?.roll_number),
          hVal > 0 ? String(hVal) : '-',
          wVal > 0 ? String(wVal) : '-',
          bmi !== undefined ? String(bmi) : '-',
          pdfSafeOrDash(m.temperature),
          typeof m.hb_g_dl === 'number' && m.hb_g_dl > 0 ? String(m.hb_g_dl) : '-',
          pdfSafeOrDash(m.skin_problem),
          pdfSafeOrDash(m.notes),
        ];
      }),
      columnStyles: {
        0: { cellWidth: 24, halign: 'center' },
        1: { cellWidth: 56, halign: 'left' },
        2: { cellWidth: 116, halign: 'left' },
        3: { cellWidth: 60, halign: 'left' },
        4: { cellWidth: 42, halign: 'center' },
        5: { cellWidth: 46, halign: 'right' },
        6: { cellWidth: 46, halign: 'right' },
        7: { cellWidth: 38, halign: 'right' },
        8: { cellWidth: 52, halign: 'center' },
        9: { cellWidth: 52, halign: 'right' },
        10: { cellWidth: 115, halign: 'left' },
        11: { cellWidth: 'auto', halign: 'left' },
      },
      emptyMessage: 'No anthropometric measurements recorded.',
      startOnNewPage: nextNewPage(),
    });
  }

  if (tab === 'Health Profiles' || tab === 'All') {
    const sorted = [...(db.healthProfiles || [])].sort((a, b) => {
      if (a.status === 'Active' && b.status !== 'Active') return -1;
      if (a.status !== 'Active' && b.status === 'Active') return 1;
      return (b.date_recorded || '').localeCompare(a.date_recorded || '');
    });
    renderSectionTable(doc, {
      logoDataUrl,
      title: 'Student Allergies & Health Profiles',
      recordCount: sorted.length,
      generatedStr,
      head: ['Sr', 'Student Name', 'Class', 'Roll No', 'Condition / Allergy / Medical Note', 'Status', 'Date Recorded', 'Last Reviewed'],
      body: sorted.map((h, idx) => {
        const stu = studentMap.get(h.student_id);
        return [
          String(idx + 1),
          pdfSafeText(formatStudentName(stu?.full_name) || h.student_id),
          pdfSafeOrDash(stu?.section),
          pdfSafeOrDash(stu?.roll_number),
          pdfSafeText(h.condition_or_note),
          pdfSafeText(h.status || 'Active'),
          extractDatePart(h.date_recorded),
          extractDatePart(h.last_reviewed || h.date_recorded),
        ];
      }),
      columnStyles: {
        0: { cellWidth: 28, halign: 'center' },
        1: { cellWidth: 148, halign: 'left' },
        2: { cellWidth: 78, halign: 'left' },
        3: { cellWidth: 54, halign: 'center' },
        4: { cellWidth: 'auto', halign: 'left' },
        5: { cellWidth: 70, halign: 'center' },
        6: { cellWidth: 78, halign: 'left' },
        7: { cellWidth: 80, halign: 'left' },
      },
      emptyMessage: 'No student health profile records available.',
      startOnNewPage: nextNewPage(),
    });
  }

  if (tab === 'Medicines' || tab === 'All') {
    const sorted = [...(db.medicines || [])].sort((a, b) => a.name.localeCompare(b.name));
    renderSectionTable(doc, {
      logoDataUrl,
      title: 'Medicines Inventory',
      recordCount: sorted.length,
      generatedStr,
      head: [
        'Sr',
        'Medicine Name',
        'Category',
        'Form & Strength',
        'Expiry Date',
        'Stock',
        'Unit',
        'Min Alert',
        'Status',
      ],
      body: sorted.map((m, idx) => {
        const st = getStockStatus(m.current_stock, m.min_stock_alert);
        const statusLabel = st === 'out' ? 'Out of Stock' : st === 'low' ? 'Low Stock' : 'In Stock';
        return [
          String(idx + 1),
          pdfSafeText(m.name),
          pdfSafeOrDash(m.category || 'General'),
          pdfSafeOrDash(m.form_strength),
          m.expiry_date ? extractDatePart(m.expiry_date) : '-',
          String(Number(m.current_stock) || 0),
          pdfSafeOrDash(m.unit || 'tablets'),
          String(Number(m.min_stock_alert) || 0),
          statusLabel,
        ];
      }),
      columnStyles: {
        0: { cellWidth: 28, halign: 'center' },
        1: { cellWidth: 185, halign: 'left' },
        2: { cellWidth: 112, halign: 'left' },
        3: { cellWidth: 'auto', halign: 'left' },
        4: { cellWidth: 74, halign: 'left' },
        5: { cellWidth: 56, halign: 'right' },
        6: { cellWidth: 62, halign: 'left' },
        7: { cellWidth: 58, halign: 'right' },
        8: { cellWidth: 76, halign: 'center' },
      },
      emptyMessage: 'No medicines in stock.',
      startOnNewPage: nextNewPage(),
    });
  }

  if (tab === 'Items' || tab === 'All') {
    const sorted = [...(db.items || [])].sort((a, b) => a.name.localeCompare(b.name));
    renderSectionTable(doc, {
      logoDataUrl,
      title: 'Infirmary Supplies & Items Inventory',
      recordCount: sorted.length,
      generatedStr,
      head: ['Sr', 'Item ID', 'Item Name', 'Category', 'Current Stock', 'Unit', 'Min Alert', 'Status', 'Notes'],
      body: sorted.map((it, idx) => {
        const st = getStockStatus(it.current_stock, it.min_stock_alert);
        const statusLabel = st === 'out' ? 'Out of Stock' : st === 'low' ? 'Low Stock' : 'In Stock';
        return [
          String(idx + 1),
          pdfSafeText(it.item_id),
          pdfSafeText(it.name),
          pdfSafeOrDash(it.category || 'First Aid'),
          String(Number(it.current_stock) || 0),
          pdfSafeOrDash(it.unit || 'pcs'),
          String(Number(it.min_stock_alert) || 0),
          statusLabel,
          pdfSafeOrDash(it.notes),
        ];
      }),
      columnStyles: {
        0: { cellWidth: 28, halign: 'center' },
        1: { cellWidth: 78, halign: 'left' },
        2: { cellWidth: 148, halign: 'left' },
        3: { cellWidth: 104, halign: 'left' },
        4: { cellWidth: 72, halign: 'right' },
        5: { cellWidth: 58, halign: 'left' },
        6: { cellWidth: 60, halign: 'right' },
        7: { cellWidth: 72, halign: 'center' },
        8: { cellWidth: 'auto', halign: 'left' },
      },
      emptyMessage: 'No infirmary items tracked yet.',
      startOnNewPage: nextNewPage(),
    });
  }

  if (tab === 'Bills' || tab === 'All') {
    const sorted = [...(db.bills || [])].sort((a, b) =>
      (b.bill_date || '').localeCompare(a.bill_date || '')
    );
    renderSectionTable(doc, {
      logoDataUrl,
      title: 'Infirmary Bills & Pharmacy Receipts',
      recordCount: sorted.length,
      generatedStr,
      head: ['Sr', 'Bill ID', 'Bill Date', 'Invoice / Bill No.', 'Vendor / Pharmacy', 'Category', 'Amount', 'Receipt Photo', 'Notes'],
      body: sorted.map((b, idx) => [
        String(idx + 1),
        pdfSafeText(b.bill_id),
        extractDatePart(b.bill_date),
        pdfSafeOrDash(b.bill_number),
        pdfSafeText(b.vendor_name),
        pdfSafeText(b.category),
        formatInrPdf(b.total_amount),
        b.image_url ? 'Drive Link Attached' : b.image_data_url ? 'Attached in App' : '-',
        pdfSafeOrDash(b.notes),
      ]),
      columnStyles: {
        0: { cellWidth: 26, halign: 'center' },
        1: { cellWidth: 74, halign: 'left' },
        2: { cellWidth: 64, halign: 'left' },
        3: { cellWidth: 86, halign: 'left' },
        4: { cellWidth: 132, halign: 'left' },
        5: { cellWidth: 68, halign: 'center' },
        6: { cellWidth: 74, halign: 'right' },
        7: { cellWidth: 88, halign: 'center' },
        8: { cellWidth: 'auto', halign: 'left' },
      },
      emptyMessage: 'No bills recorded yet.',
      startOnNewPage: nextNewPage(),
    });
  }

  if (tab === 'Stock Ledger' || tab === 'All') {
    const sorted = [...(db.stockTransactions || [])].sort((a, b) =>
      (b.created_at || '').localeCompare(a.created_at || '')
    );
    renderSectionTable(doc, {
      logoDataUrl,
      title: 'Inventory Stock Movement & Audit Ledger',
      recordCount: sorted.length,
      generatedStr,
      head: ['Sr', 'Date & Time', 'Type', 'Medicine / Item', 'Change', 'Balance After', 'Reason', 'Reference ID', 'Recorded By', 'Notes'],
      body: sorted.map((t, idx) => {
        const qty = Number(t.change_qty) || 0;
        const reasonLabel =
          t.reason === 'visit'
            ? 'Student Visit'
            : t.reason === 'bill_restock'
              ? 'Bill Restock'
              : t.reason === 'menstrual'
                ? 'Hygiene Support'
                : 'Manual Adjustment';
        return [
          String(idx + 1),
          pdfSafeText((t.created_at || '').slice(0, 16).replace('T', ' ')),
          t.target_type === 'medicine' ? 'Medicine' : 'Item',
          pdfSafeText(t.target_name || t.target_id),
          qty > 0 ? `+${qty}` : `${qty}`,
          t.balance_after !== undefined ? String(Number(t.balance_after)) : '-',
          reasonLabel,
          pdfSafeOrDash(t.reference_id),
          pdfSafeOrDash(t.recorded_by || 'Staff on Duty'),
          pdfSafeOrDash(t.notes),
        ];
      }),
      columnStyles: {
        0: { cellWidth: 26, halign: 'center' },
        1: { cellWidth: 82, halign: 'left' },
        2: { cellWidth: 54, halign: 'center' },
        3: { cellWidth: 126, halign: 'left' },
        4: { cellWidth: 50, halign: 'right' },
        5: { cellWidth: 62, halign: 'right' },
        6: { cellWidth: 84, halign: 'left' },
        7: { cellWidth: 78, halign: 'left' },
        8: { cellWidth: 70, halign: 'left' },
        9: { cellWidth: 'auto', halign: 'left' },
      },
      emptyMessage: 'No stock movements recorded yet.',
      startOnNewPage: nextNewPage(),
    });
  }

  if (tab === 'Doctor Visits' || tab === 'All') {
    const sessions = db.doctorVisits || [];
    const cases = db.doctorVisitCases || [];
    const sessionById = new Map(sessions.map((s) => [s.doctor_visit_id, s]));
    const sortedCases = [...cases].sort((a, b) => {
      const dA = sessionById.get(a.doctor_visit_id)?.visit_date || a.created_at || '';
      const dB = sessionById.get(b.doctor_visit_id)?.visit_date || b.created_at || '';
      return dB.localeCompare(dA);
    });
    const sessionsWithCases = new Set(sortedCases.map((c) => c.doctor_visit_id));
    const emptySessions = [...sessions]
      .filter((s) => !sessionsWithCases.has(s.doctor_visit_id))
      .sort((a, b) => (b.visit_date || '').localeCompare(a.visit_date || ''));

    const rows: RowInput[] = [];
    let sr = 1;
    sortedCases.forEach((c) => {
      const sess = sessionById.get(c.doctor_visit_id);
      const stu = studentMap.get(c.student_id);
      rows.push([
        String(sr++),
        extractDatePart(sess?.visit_date || c.created_at),
        pdfSafeText(
          sess?.specialization ? `${sess.doctor_name} (${sess.specialization})` : sess?.doctor_name || '-'
        ),
        pdfSafeText(formatStudentName(c.student_name || stu?.full_name) || c.student_id),
        pdfSafeText(`${c.section || stu?.section || '-'} | #${c.roll_number || stu?.roll_number || '-'}`),
        pdfSafeText(c.complaint),
        pdfSafeOrDash(c.findings),
        pdfSafeOrDash(c.prescription_or_advice),
        c.follow_up_needed ? 'Yes' : 'No',
        pdfSafeOrDash(c.notes || sess?.campus_notes),
      ]);
    });
    emptySessions.forEach((sess) => {
      rows.push([
        String(sr++),
        extractDatePart(sess.visit_date),
        pdfSafeText(
          sess.specialization ? `${sess.doctor_name} (${sess.specialization})` : sess.doctor_name
        ),
        '- No cases logged yet -',
        '-',
        '-',
        '-',
        '-',
        'No',
        pdfSafeOrDash(sess.campus_notes),
      ]);
    });

    renderSectionTable(doc, {
      logoDataUrl,
      title: 'Weekly Visiting Doctor Consultations',
      recordCount: rows.length,
      generatedStr,
      head: [
        'Sr',
        'Visit Date',
        'Visiting Doctor',
        'Student Name',
        'Class / Roll',
        'Complaint / Reason',
        'Clinical Findings',
        'Prescription / Advice',
        'Follow-up',
        'Notes',
      ],
      body: rows,
      columnStyles: {
        0: { cellWidth: 24, halign: 'center' },
        1: { cellWidth: 60, halign: 'left' },
        2: { cellWidth: 96, halign: 'left' },
        3: { cellWidth: 98, halign: 'left' },
        4: { cellWidth: 64, halign: 'left' },
        5: { cellWidth: 94, halign: 'left' },
        6: { cellWidth: 96, halign: 'left' },
        7: { cellWidth: 'auto', halign: 'left' },
        8: { cellWidth: 48, halign: 'center' },
        9: { cellWidth: 82, halign: 'left' },
      },
      emptyMessage: 'No weekly doctor visits logged yet.',
      startOnNewPage: nextNewPage(),
    });
  }

  if (tab === 'External OPD' || tab === 'All') {
    const sorted = [...(db.opdRecords || [])].sort((a, b) =>
      (b.referral_datetime || '').localeCompare(a.referral_datetime || '')
    );
    renderSectionTable(doc, {
      logoDataUrl,
      title: 'External OPD & Hospital Referral Register',
      recordCount: sorted.length,
      generatedStr,
      head: [
        'Sr',
        'Date & Time',
        'Student Name',
        'Class / Roll',
        'Hospital / Clinic & Doctor',
        'Reason for Referral',
        'Escort / Parent',
        'Diagnosis & Advice',
        'Follow-up',
        'Status',
      ],
      body: sorted.map((o, idx) => {
        const stu = studentMap.get(o.student_id);
        return [
          String(idx + 1),
          `${extractDatePart(o.referral_datetime)}\n${formatTimeFromDatetime(o.referral_datetime)}`,
          pdfSafeText(formatStudentName(o.student_name || stu?.full_name) || o.student_id),
          pdfSafeText(`${o.section || stu?.section || '-'} | #${o.roll_number || stu?.roll_number || '-'}`),
          pdfSafeText(o.doctor_name ? `${o.hospital_or_clinic}\n${o.doctor_name}` : o.hospital_or_clinic),
          pdfSafeText(o.reason),
          pdfSafeOrDash(o.escort_or_parent),
          pdfSafeOrDash(o.diagnosis_and_advice),
          o.follow_up_date ? extractDatePart(o.follow_up_date) : '-',
          pdfSafeText(o.status || 'Referred'),
        ];
      }),
      columnStyles: {
        0: { cellWidth: 24, halign: 'center' },
        1: { cellWidth: 64, halign: 'left' },
        2: { cellWidth: 98, halign: 'left' },
        3: { cellWidth: 64, halign: 'left' },
        4: { cellWidth: 112, halign: 'left' },
        5: { cellWidth: 98, halign: 'left' },
        6: { cellWidth: 80, halign: 'left' },
        7: { cellWidth: 'auto', halign: 'left' },
        8: { cellWidth: 60, halign: 'left' },
        9: { cellWidth: 57, halign: 'center' },
      },
      emptyMessage: 'No external OPD referrals logged yet.',
      startOnNewPage: nextNewPage(),
    });
  }

  if (tab === 'Medical Camps' || tab === 'All') {
    const camps = db.medicalCamps || [];
    const screenings = db.campScreenings || [];
    const campById = new Map(camps.map((c) => [c.camp_id, c]));
    const sortedScreenings = [...screenings].sort((a, b) => {
      const dA = campById.get(a.camp_id)?.camp_date || a.created_at || '';
      const dB = campById.get(b.camp_id)?.camp_date || b.created_at || '';
      return dB.localeCompare(dA);
    });
    const campsWithScreenings = new Set(sortedScreenings.map((s) => s.camp_id));
    const emptyCamps = [...camps]
      .filter((c) => !campsWithScreenings.has(c.camp_id))
      .sort((a, b) => (b.camp_date || '').localeCompare(a.camp_date || ''));

    const rows: RowInput[] = [];
    let sr = 1;
    sortedScreenings.forEach((sc) => {
      const camp = campById.get(sc.camp_id);
      const stu = studentMap.get(sc.student_id);
      const orgLabel = [camp?.organizer, camp?.doctor_team].filter(Boolean).join(' | ');
      rows.push([
        String(sr++),
        extractDatePart(camp?.camp_date || sc.created_at),
        pdfSafeText(camp?.camp_title || sc.camp_id),
        pdfSafeText(camp?.camp_type || 'General Health'),
        pdfSafeOrDash(orgLabel),
        pdfSafeText(formatStudentName(sc.student_name || stu?.full_name) || sc.student_id),
        pdfSafeText(`${sc.section || stu?.section || '-'} | #${sc.roll_number || stu?.roll_number || '-'}`),
        pdfSafeText(sc.findings),
        sc.referral_needed ? 'Yes' : 'No',
        pdfSafeOrDash(sc.notes),
      ]);
    });
    emptyCamps.forEach((camp) => {
      const orgLabel = [camp.organizer, camp.doctor_team].filter(Boolean).join(' | ');
      rows.push([
        String(sr++),
        extractDatePart(camp.camp_date),
        pdfSafeText(camp.camp_title),
        pdfSafeText(camp.camp_type || 'General Health'),
        pdfSafeOrDash(orgLabel),
        '- No screenings logged yet -',
        pdfSafeOrDash(camp.target_classes),
        pdfSafeOrDash(camp.summary),
        'No',
        '-',
      ]);
    });

    renderSectionTable(doc, {
      logoDataUrl,
      title: 'School Medical Camps & Student Screenings',
      recordCount: rows.length,
      generatedStr,
      head: [
        'Sr',
        'Camp Date',
        'Camp Title',
        'Camp Type',
        'Organizer / Team',
        'Student Name',
        'Class / Roll',
        'Screening Findings',
        'Referral',
        'Notes',
      ],
      body: rows,
      columnStyles: {
        0: { cellWidth: 24, halign: 'center' },
        1: { cellWidth: 60, halign: 'left' },
        2: { cellWidth: 104, halign: 'left' },
        3: { cellWidth: 74, halign: 'left' },
        4: { cellWidth: 92, halign: 'left' },
        5: { cellWidth: 98, halign: 'left' },
        6: { cellWidth: 64, halign: 'left' },
        7: { cellWidth: 'auto', halign: 'left' },
        8: { cellWidth: 48, halign: 'center' },
        9: { cellWidth: 83, halign: 'left' },
      },
      emptyMessage: 'No medical camps recorded yet.',
      startOnNewPage: nextNewPage(),
    });
  }

  if (tab === 'Annual Checkups' || tab === 'All') {
    const sorted = [...(db.annualCheckups || [])].sort((a, b) => {
      const yrCmp = (b.academic_year || '').localeCompare(a.academic_year || '');
      if (yrCmp !== 0) return yrCmp;
      return (b.checkup_date || '').localeCompare(a.checkup_date || '');
    });
    renderSectionTable(doc, {
      logoDataUrl,
      title: 'Annual Student Physical Health Checkups',
      recordCount: sorted.length,
      generatedStr,
      head: [
        'Sr',
        'Year',
        'Date',
        'Student Name',
        'Class / Roll',
        'Ht/Wt (BMI)',
        'Vision L/R',
        'Dental',
        'ENT',
        'Blood / Hb',
        'Fitness',
        'Referral',
        'Remarks',
      ],
      body: sorted.map((c, idx) => {
        const stu = studentMap.get(c.student_id);
        const bmi = c.bmi ?? calculateBmi(c.height_cm, c.weight_kg);
        const hwBmi =
          c.height_cm || c.weight_kg
            ? `${c.height_cm ?? '-'}cm / ${c.weight_kg ?? '-'}kg${bmi !== undefined ? ` (${bmi})` : ''}`
            : '-';
        const vision =
          c.vision_left || c.vision_right ? `${c.vision_left || '-'} / ${c.vision_right || '-'}` : '-';
        const bloodHb = [c.blood_group, c.hemoglobin ? `Hb ${c.hemoglobin}` : '']
          .filter(Boolean)
          .join(' | ');
        return [
          String(idx + 1),
          pdfSafeText(c.academic_year),
          extractDatePart(c.checkup_date),
          pdfSafeText(formatStudentName(c.student_name || stu?.full_name) || c.student_id),
          pdfSafeText(`${c.section || stu?.section || '-'} | #${c.roll_number || stu?.roll_number || '-'}`),
          hwBmi,
          vision,
          pdfSafeOrDash(c.dental_status),
          pdfSafeOrDash(c.ent_notes),
          pdfSafeOrDash(bloodHb),
          pdfSafeText(c.general_fitness || 'Fit'),
          c.parent_referral ? 'Yes' : 'No',
          pdfSafeOrDash(c.doctor_remarks),
        ];
      }),
      columnStyles: {
        0: { cellWidth: 22, halign: 'center' },
        1: { cellWidth: 44, halign: 'left' },
        2: { cellWidth: 56, halign: 'left' },
        3: { cellWidth: 90, halign: 'left' },
        4: { cellWidth: 62, halign: 'left' },
        5: { cellWidth: 76, halign: 'left' },
        6: { cellWidth: 52, halign: 'center' },
        7: { cellWidth: 56, halign: 'left' },
        8: { cellWidth: 56, halign: 'left' },
        9: { cellWidth: 58, halign: 'left' },
        10: { cellWidth: 54, halign: 'center' },
        11: { cellWidth: 44, halign: 'center' },
        12: { cellWidth: 'auto', halign: 'left' },
      },
      emptyMessage: periodLabel
        ? `No annual health checkups recorded for ${periodLabel}.`
        : 'No annual health checkups recorded yet.',
      startOnNewPage: nextNewPage(),
    });
  }

  if (tab === 'Medical Reports' || tab === 'All') {
    const sorted = [...(db.medicalReports || [])].sort((a, b) =>
      (b.report_date || b.created_at || '').localeCompare(a.report_date || a.created_at || '')
    );
    renderSectionTable(doc, {
      logoDataUrl,
      title: 'Student Medical Reports & Diagnostic Attachments',
      recordCount: sorted.length,
      generatedStr,
      head: [
        'Sr',
        'Date',
        'Student Name',
        'Class / Roll',
        'Report Title',
        'Category',
        'Lab / Hospital',
        'Doctor',
        'Pages',
        'Summary Notes',
        'Recorded By',
      ],
      body: sorted.map((r, idx) => {
        const stu = studentMap.get(r.student_id);
        const imgs = getMedicalReportImages(r);
        return [
          String(idx + 1),
          extractDatePart(r.report_date || r.created_at),
          pdfSafeText(formatStudentName(r.student_name || stu?.full_name) || r.student_id),
          pdfSafeText(
            `${r.section || stu?.section || '-'} | #${r.roll_number || stu?.roll_number || '-'}`
          ),
          pdfSafeText(r.report_title),
          pdfSafeText(r.category || 'Lab Test'),
          pdfSafeOrDash(r.hospital_or_lab),
          pdfSafeOrDash(r.doctor_name),
          String(imgs.length || 0),
          pdfSafeOrDash(r.summary_notes),
          pdfSafeText(r.recorded_by || 'School Nurse'),
        ];
      }),
      columnStyles: {
        0: { cellWidth: 24, halign: 'center' },
        1: { cellWidth: 62, halign: 'center' },
        2: { cellWidth: 102, halign: 'left' },
        3: { cellWidth: 68, halign: 'left' },
        4: { cellWidth: 112, halign: 'left' },
        5: { cellWidth: 72, halign: 'center' },
        6: { cellWidth: 84, halign: 'left' },
        7: { cellWidth: 70, halign: 'left' },
        8: { cellWidth: 36, halign: 'right' },
        9: { cellWidth: 'auto', halign: 'left' },
        10: { cellWidth: 62, halign: 'left' },
      },
      emptyMessage: periodLabel
        ? `No student medical reports uploaded in ${periodLabel}.`
        : 'No student medical reports uploaded yet.',
      startOnNewPage: nextNewPage(),
    });
  }

  if (tab === 'Health Insights' || tab === 'All') {
    const refDate = todayIso;
    const insightsTimeframe = validMonth ? 'all' : '30d';
    const insightsPeriodCaption = periodLabel || 'Last 30 Days';
    const commonIssues = computeCommonIssues({
      students,
      visits: db.visits || [],
      doctorVisits: db.doctorVisits || [],
      doctorVisitCases: db.doctorVisitCases || [],
      opdRecords: db.opdRecords || [],
      timeframe: insightsTimeframe,
      includePrograms: true,
      referenceDate: refDate,
    });
    const frequentVisitors = computeFrequentVisitors({
      students,
      visits: db.visits || [],
      doctorVisits: db.doctorVisits || [],
      doctorVisitCases: db.doctorVisitCases || [],
      opdRecords: db.opdRecords || [],
      timeframe: insightsTimeframe,
      includePrograms: true,
      minVisits: 2,
      referenceDate: refDate,
    });

    renderSectionTable(doc, {
      logoDataUrl,
      title: `Health Insights - Common Issues (${insightsPeriodCaption})`,
      recordCount: commonIssues.length,
      generatedStr,
      head: ['Sr', 'Health Issue / Symptom Category', 'Total Cases', 'Unique Students', 'Last 7 Days', 'Class Spread', 'Top Affected Students'],
      body: commonIssues.map((issue, idx) => [
        String(idx + 1),
        pdfSafeText(issue.label),
        String(issue.totalCases),
        String(issue.uniqueStudentCount),
        String(issue.recent7dCount),
        pdfSafeOrDash(issue.classBreakdown.map((c) => `${c.section} (${c.count})`).join(' | ')),
        pdfSafeOrDash(
          issue.affectedStudents
            .slice(0, 5)
            .map((a) => `${formatStudentName(a.student.full_name)} (${a.student.section}, ${a.count}x)`)
            .join('; ')
        ),
      ]),
      columnStyles: {
        0: { cellWidth: 26, halign: 'center' },
        1: { cellWidth: 148, halign: 'left' },
        2: { cellWidth: 58, halign: 'right' },
        3: { cellWidth: 68, halign: 'right' },
        4: { cellWidth: 60, halign: 'right' },
        5: { cellWidth: 158, halign: 'left' },
        6: { cellWidth: 'auto', halign: 'left' },
      },
      emptyMessage: periodLabel
        ? `No common illness clusters recorded in ${periodLabel}.`
        : 'No common illness clusters in the last 30 days.',
      startOnNewPage: nextNewPage(),
    });

    renderSectionTable(doc, {
      logoDataUrl,
      title: `Health Insights - Frequent Visitors (2+ Visits, ${insightsPeriodCaption})`,
      recordCount: frequentVisitors.length,
      generatedStr,
      head: ['Sr', 'Student Name', 'Class / Roll', 'Total Visits', 'Breakdown', 'Last Visit', 'Recurring Reasons'],
      body: frequentVisitors.map((v, idx) => [
        String(idx + 1),
        pdfSafeText(formatStudentName(v.student.full_name)),
        pdfSafeText(`${v.student.section} | #${v.student.roll_number}`),
        String(v.totalVisits),
        pdfSafeText(
          [
            v.visitCount > 0 ? `${v.visitCount} infirmary` : '',
            v.doctorCaseCount > 0 ? `${v.doctorCaseCount} doctor` : '',
            v.opdCount > 0 ? `${v.opdCount} OPD` : '',
          ]
            .filter(Boolean)
            .join(', ')
        ),
        extractDatePart(v.lastVisitDate),
        pdfSafeOrDash(
          v.topReasons.map((r) => `${r.label.split(' / ')[0]} (${r.count})`).join(' | ')
        ),
      ]),
      columnStyles: {
        0: { cellWidth: 26, halign: 'center' },
        1: { cellWidth: 134, halign: 'left' },
        2: { cellWidth: 78, halign: 'left' },
        3: { cellWidth: 62, halign: 'right' },
        4: { cellWidth: 132, halign: 'left' },
        5: { cellWidth: 70, halign: 'left' },
        6: { cellWidth: 'auto', halign: 'left' },
      },
      emptyMessage: periodLabel
        ? `No repeat visitors (2+ visits) recorded in ${periodLabel}.`
        : 'No repeat visitors (2+ visits) in the last 30 days.',
      startOnNewPage: true,
    });
  }

  // Privacy Safeguard: Menstrual Log is strictly excluded from client-side PDFs & Download All (encrypted server-side only)
  stampLandscapeFooters(doc);
  return { doc, filename };
}

export async function downloadSheetPdf(
  tab: DownloadableSheetTab,
  db: NurseDatabase,
  options?: { month?: string | null }
): Promise<{ ok: boolean; filename: string; message: string }> {
  try {
    const validMonth = isValidYearMonth(options?.month) ? options.month.trim() : null;
    const logoDataUrl = await loadSchoolLogoDataUrl();
    const { doc, filename } = buildSheetPdfDoc(tab, db, { logoDataUrl, month: validMonth });
    if (typeof window !== 'undefined') {
      doc.save(filename);
    }
    return {
      ok: true,
      filename,
      message: validMonth
        ? `Downloaded ${formatYearMonthLabel(validMonth)} PDF register: ${filename}`
        : `Downloaded PDF register: ${filename}`,
    };
  } catch (err) {
    return {
      ok: false,
      filename: '',
      message:
        err instanceof Error
          ? `Unable to generate PDF: ${err.message}`
          : 'Unable to generate PDF right now.',
    };
  }
}

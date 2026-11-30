import fs from 'fs';
import path from 'path';
import { jsPDF } from 'jspdf';
import autoTable, { type RowInput } from 'jspdf-autotable';
import {
  extractDatePart,
  filterDatabaseByMonth,
  formatStudentName,
  formatYearMonthLabel,
  isValidYearMonth,
  type NurseDatabase,
  type StudentRecord,
} from './src/utils/nurseLogic.ts';
import { SCHOOL_NAME } from './src/utils/seedData.ts';
import { getExcelExportPassword } from './serverExcel.ts';

const SCHOOL_LOGO_ASPECT_RATIO = 611 / 766;
let cachedLogoDataUrl: string | null | undefined = undefined;

function loadServerSchoolLogoDataUrl(): string | null {
  if (cachedLogoDataUrl !== undefined) {
    return cachedLogoDataUrl;
  }
  const candidates = [
    path.resolve(process.cwd(), 'public', 'sva-logo.png'),
    path.resolve(process.cwd(), 'dist', 'sva-logo.png'),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath);
        if (raw.length > 0) {
          cachedLogoDataUrl = `data:image/png;base64,${raw.toString('base64')}`;
          return cachedLogoDataUrl;
        }
      }
    } catch {
      // Ignore logo read errors and continue with text-only banner
    }
  }
  cachedLogoDataUrl = null;
  return null;
}

function pdfSafeText(value: unknown): string {
  return String(value ?? '')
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

/**
 * Generates an encrypted, password-protected landscape A4 PDF for the private
 * Menstrual Log register on the server so the encryption password never leaves
 * the backend. Uses the same server password as the Menstrual Log Excel export.
 */
export function generateEncryptedMenstrualPdf(
  db: NurseDatabase,
  options?: { passwordOverride?: string; todayIso?: string; month?: string | null }
): { buffer: Buffer; filename: string } {
  const validMonth = isValidYearMonth(options?.month) ? options.month.trim() : null;
  const effectiveDb = validMonth ? filterDatabaseByMonth(db, validMonth) : db;
  const todayIso = options?.todayIso || new Date().toISOString().slice(0, 10);
  const stamp = validMonth || todayIso;
  const filename = `SVA_Menstrual_Log_${stamp}.pdf`;
  const password = (options?.passwordOverride || '').trim() || getExcelExportPassword();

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
    encryption: {
      userPassword: password,
      ownerPassword: password,
      userPermissions: ['print', 'copy'],
    },
  });

  const students = effectiveDb.students || [];
  const studentMap = new Map<string, StudentRecord>(students.map((s) => [s.student_id, s]));
  const sorted = [...(effectiveDb.menstrualLogs || [])].sort(
    (a, b) =>
      (b.cycle_start_date || '').localeCompare(a.cycle_start_date || '') ||
      (b.created_at || '').localeCompare(a.created_at || '')
  );

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 28;
  const logoDataUrl = loadServerSchoolLogoDataUrl();

  let titleX = margin;
  if (logoDataUrl) {
    const logoH = 38;
    const logoW = Number((logoH * SCHOOL_LOGO_ASPECT_RATIO).toFixed(2));
    try {
      doc.addImage(logoDataUrl, 'PNG', margin, 22, logoW, logoH, 'sva-crest', 'FAST');
      titleX = margin + logoW + 10;
    } catch {
      titleX = margin;
    }
  }

  const periodSuffix = validMonth ? ` (${formatYearMonthLabel(validMonth)})` : '';
  const title = `Private Menstrual Health Register${periodSuffix}`;

  // Minimalist Monochrome Editorial Letterhead (pure white, ink black, fine rule)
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
  const periodMeta = validMonth ? `Period: ${formatYearMonthLabel(validMonth)}  |  ` : '';
  doc.text(
    pdfSafeText(
      `${periodMeta}Confidential (Nurse & Admin Only)  |  ${sorted.length} ${sorted.length === 1 ? 'record' : 'records'}  |  ${generatedStr}`
    ),
    pageWidth - margin,
    50,
    { align: 'right' }
  );

  doc.setDrawColor(24, 24, 27);
  doc.setLineWidth(1.1);
  doc.line(margin, 67, pageWidth - margin, 67);

  const head = [
    'Sr',
    'Cycle Start',
    'Cycle End',
    'Student Name',
    'Class / Roll',
    'Flow / Pain Notes',
    'Pads Issued',
    'Irregular',
    'Private Clinical Notes',
    'Recorded By',
  ];

  const body: RowInput[] =
    sorted.length > 0
      ? sorted.map((m, idx) => {
          const stu = studentMap.get(m.student_id);
          return [
            String(idx + 1),
            extractDatePart(m.cycle_start_date),
            m.cycle_end_date ? extractDatePart(m.cycle_end_date) : '-',
            pdfSafeText(formatStudentName(m.student_name || stu?.full_name) || 'Unknown'),
            pdfSafeText(`${m.section || stu?.section || '-'} | #${m.roll_number || stu?.roll_number || '-'}`),
            pdfSafeOrDash(m.flow_or_pain_notes),
            String(Number(m.pads_issued) || 0),
            m.irregular_flag ? 'Yes' : 'No',
            pdfSafeOrDash(m.private_notes),
            pdfSafeOrDash(m.recorded_by || 'School Nurse'),
          ];
        })
      : [
          [
            {
              content: 'No menstrual health logs recorded yet.',
              colSpan: head.length,
              styles: { halign: 'center', textColor: [113, 113, 122], fontStyle: 'italic' },
            },
          ],
        ];

  const menstrualColumnStyles = {
    0: { cellWidth: 26, halign: 'center' as const, textColor: [113, 113, 122] as [number, number, number] },
    1: { cellWidth: 66, halign: 'left' as const },
    2: { cellWidth: 66, halign: 'left' as const },
    3: { cellWidth: 116, halign: 'left' as const, fontStyle: 'bold' as const },
    4: { cellWidth: 76, halign: 'left' as const },
    5: { cellWidth: 118, halign: 'left' as const },
    6: { cellWidth: 64, halign: 'right' as const },
    7: { cellWidth: 54, halign: 'center' as const },
    8: { cellWidth: 'auto' as const, halign: 'left' as const },
    9: { cellWidth: 76, halign: 'left' as const, textColor: [82, 82, 91] as [number, number, number] },
  };

  autoTable(doc, {
    startY: 78,
    margin: { top: 48, left: margin, right: margin, bottom: 38 },
    head: [head],
    body,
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
    columnStyles: menstrualColumnStyles,
    didParseCell: (data) => {
      if (data.section === 'head') {
        const colStyle =
          menstrualColumnStyles[data.column.index as keyof typeof menstrualColumnStyles];
        if (colStyle?.halign) {
          data.cell.styles.halign = colStyle.halign;
        }
      }
    },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) {
        const w = doc.internal.pageSize.getWidth();
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(17, 17, 17);
        doc.text(`${pdfSafeText(SCHOOL_NAME)}  |  ${pdfSafeText(title)} (Cont.)`, margin, 28);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(113, 113, 122);
        doc.text(pdfSafeText(generatedStr), w - margin, 28, { align: 'right' });
        doc.setDrawColor(228, 228, 231);
        doc.setLineWidth(0.5);
        doc.line(margin, 35, w - margin, 35);
      }
    },
  });

  // Official sign-off columns: Nurse, Bursar, Principal
  const finalY = (doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 120;
  const pageHeight = doc.internal.pageSize.getHeight();
  const neededHeight = 56;
  let sigY = finalY + 10;
  if (sigY + neededHeight > pageHeight - 34) {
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
    sigY = 52;
  }

  const boxWidth = 190;
  const gap = (pageWidth - margin * 2 - boxWidth * 3) / 2;
  const cols = [
    { label: 'Nurse', x: margin },
    { label: 'Bursar', x: margin + boxWidth + gap },
    { label: 'Principal', x: margin + (boxWidth + gap) * 2 },
  ];
  cols.forEach((col) => {
    doc.setDrawColor(161, 161, 170);
    doc.setLineWidth(0.75);
    doc.line(col.x, sigY + 36, col.x + boxWidth, sigY + 36);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(24, 24, 27);
    doc.text(col.label, col.x, sigY + 49);
  });

  // Stamp quiet monochrome footers across all pages
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.5);
    doc.line(margin, pageHeight - 28, pageWidth - margin, pageHeight - 28);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(113, 113, 122);
    doc.text(
      `${pdfSafeText(SCHOOL_NAME)}  |  Confidential Menstrual Health Register (Password Protected)`,
      margin,
      pageHeight - 16
    );
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - margin, pageHeight - 16, {
      align: 'right',
    });
  }

  const buffer = Buffer.from(doc.output('arraybuffer'));
  return { buffer, filename };
}

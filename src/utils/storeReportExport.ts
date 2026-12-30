import { jsPDF } from 'jspdf';
import autoTable, { type RowInput } from 'jspdf-autotable';
import {
  computeStoreMonthlySummaryReport,
  filterStoreTransactionsByDate,
  filterStoreTransactionsByType,
  formatStoreDateOnly,
  formatStoreDateTime,
  formatStoreNumber,
  formatStoreYearMonthLabel,
  getStoreTxnLabel,
  isStoreItemLowStock,
  isValidStoreYearMonth,
  type StoreBillRecord,
  type StoreDatabase,
  type StoreItemRecord,
  type StoreTransactionRecord,
} from './storeLogic';
import {
  SCHOOL_LOGO_FALLBACK_URL,
  SCHOOL_LOGO_URL,
  SCHOOL_NAME,
  getTodayLocalDateString,
} from './seedData';

type JsPdfWithAutoTable = jsPDF & {
  lastAutoTable?: {
    finalY?: number;
  };
};

let cachedStoreLogoDataUrl: string | null | undefined = undefined;
const SCHOOL_LOGO_ASPECT_RATIO = 611 / 766;

async function getStoreLogoDataUrl(): Promise<string | null> {
  if (cachedStoreLogoDataUrl !== undefined) return cachedStoreLogoDataUrl;
  for (const url of [SCHOOL_LOGO_URL, SCHOOL_LOGO_FALLBACK_URL]) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const blob = await res.blob();
      const dataUrl = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () =>
          resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
      if (dataUrl) {
        cachedStoreLogoDataUrl = dataUrl;
        return dataUrl;
      }
    } catch {
      // Continue to fallback crest URL
    }
  }
  cachedStoreLogoDataUrl = null;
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

function pdfOptionalText(value: unknown): string {
  return pdfSafeText(value);
}

function formatSourceParty(t: StoreTransactionRecord): string {
  if (t.staff_name) return pdfSafeText(t.staff_name);
  if (t.vendor_name) return pdfSafeText(t.vendor_name);
  if (t.slip_id && t.slip_id.startsWith('STR-OPN')) return 'Opening Stock';
  if (t.type === 'adjustment') return 'Stock Adjustment';
  return '';
}

function formatTypeWithReversal(t: StoreTransactionRecord): string {
  if (t.is_reversal) return 'Reversal';
  const base = t.slip_id && t.slip_id.startsWith('STR-OPN') ? 'Opening' : getStoreTxnLabel(t.type);
  return t.reversed_by_txn_id ? `${base} (Reversed)` : base;
}

function formatNoteWithReversal(t: StoreTransactionRecord): string {
  const note = pdfSafeText(t.reference_note);
  if (t.is_reversal) return note ? `[Reversal] ${note}` : '[Reversal]';
  if (t.reversed_by_txn_id) return note ? `[Reversed] ${note}` : '[Reversed]';
  return note;
}

function stampStoreHeader(
  doc: jsPDF,
  logoDataUrl: string | null,
  title: string,
  subtitle: string
): { margin: number; startY: number } {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 28;
  let titleX = margin;
  if (logoDataUrl) {
    const logoH = 38;
    const logoW = Number((logoH * SCHOOL_LOGO_ASPECT_RATIO).toFixed(2));
    try {
      doc.addImage(logoDataUrl, 'PNG', margin, 22, logoW, logoH, 'sva-store-crest', 'FAST');
      titleX = margin + logoW + 10;
    } catch {
      titleX = margin;
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(17, 17, 17);
  doc.text(pdfSafeText(SCHOOL_NAME), titleX, 36);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(113, 113, 122);
  doc.text('School Store Register', titleX, 50);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(17, 17, 17);
  doc.text(pdfSafeText(title), pageWidth - margin, 36, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(113, 113, 122);
  doc.text(pdfSafeText(subtitle), pageWidth - margin, 50, { align: 'right' });

  doc.setDrawColor(24, 24, 27);
  doc.setLineWidth(1.1);
  doc.line(margin, 67, pageWidth - margin, 67);

  return { margin, startY: 78 };
}

function drawKpiCards(
  doc: jsPDF,
  margin: number,
  startY: number,
  cards: Array<{ label: string; value: string; accent?: 'green' | 'red' | 'default' }>
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const gap = 10;
  const cardW = (pageWidth - margin * 2 - gap * (cards.length - 1)) / cards.length;
  const cardH = 44;

  cards.forEach((c, idx) => {
    const x = margin + idx * (cardW + gap);
    doc.setDrawColor(228, 228, 231);
    doc.setFillColor(250, 250, 251);
    doc.roundedRect(x, startY, cardW, cardH, 4, 4, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(113, 113, 122);
    doc.text(c.label, x + 10, startY + 16);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    if (c.accent === 'green') doc.setTextColor(20, 89, 60);
    else if (c.accent === 'red') doc.setTextColor(153, 27, 27);
    else doc.setTextColor(17, 17, 17);
    doc.text(pdfSafeText(c.value), x + 10, startY + 34);
  });

  return startY + cardH + 14;
}

function drawContinuationHeader(
  doc: jsPDF,
  title: string,
  generatedStr: string,
  margin: number
): void {
  const w = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(17, 17, 17);
  doc.text(`${pdfSafeText(SCHOOL_NAME)}  |  ${pdfSafeText(title)} (Cont.)`, margin, 28);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(113, 113, 122);
  doc.text(pdfSafeText(generatedStr), w - margin, 28, { align: 'right' });
  doc.setDrawColor(228, 228, 231);
  doc.setLineWidth(0.5);
  doc.line(margin, 36, w - margin, 36);
}

function appendStoreSignOffAndFooters(
  doc: jsPDF,
  title: string,
  generatedStr: string,
  margin: number
): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const finalY = (doc as JsPdfWithAutoTable).lastAutoTable?.finalY ?? 120;

  let sigY = finalY + 16;
  if (sigY + 58 > pageHeight - 36) {
    doc.addPage();
    drawContinuationHeader(doc, title, generatedStr, margin);
    sigY = 52;
  }

  const boxWidth = 190;
  const gap = (pageWidth - margin * 2 - boxWidth * 3) / 2;
  [
    { label: 'Storekeeper', x: margin },
    { label: 'Bursar', x: margin + boxWidth + gap },
    { label: 'Principal', x: margin + (boxWidth + gap) * 2 },
  ].forEach((col) => {
    doc.setDrawColor(161, 161, 170);
    doc.setLineWidth(0.75);
    doc.line(col.x, sigY + 34, col.x + boxWidth, sigY + 34);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(24, 24, 27);
    doc.text(col.label, col.x, sigY + 48);
  });

  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.5);
    doc.line(margin, pageHeight - 30, pageWidth - margin, pageHeight - 30);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(113, 113, 122);
    doc.text(`${pdfSafeText(SCHOOL_NAME)}  |  School Store Official Register`, margin, pageHeight - 16);
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - margin, pageHeight - 16, {
      align: 'right',
    });
  }
}

function nowGeneratedString(): string {
  return new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function baseTableConfig(margin: number) {
  return {
    margin: { top: 48, left: margin, right: margin, bottom: 40 },
    theme: 'plain' as const,
    showHead: 'everyPage' as const,
    rowPageBreak: 'avoid' as const,
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: { top: 5.5, right: 5, bottom: 5.5, left: 5 },
      textColor: [24, 24, 27] as [number, number, number],
      lineColor: [228, 228, 231] as [number, number, number],
      lineWidth: { bottom: 0.4 },
      valign: 'top' as const,
      overflow: 'linebreak' as const,
    },
    headStyles: {
      fillColor: [245, 245, 246] as [number, number, number],
      textColor: [17, 17, 17] as [number, number, number],
      fontStyle: 'bold' as const,
      fontSize: 9,
      cellPadding: { top: 6, right: 5, bottom: 6, left: 5 },
      lineColor: [24, 24, 27] as [number, number, number],
      lineWidth: { top: 0.4, bottom: 1 },
    },
    alternateRowStyles: { fillColor: [250, 250, 251] as [number, number, number] },
  };
}

export async function exportStoreInventoryPdf(
  db: StoreDatabase,
  itemsOverride?: StoreItemRecord[]
): Promise<string> {
  const logoDataUrl = await getStoreLogoDataUrl();
  const generatedStr = nowGeneratedString();
  const items = itemsOverride ?? db.items;
  const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name));
  const outCount = sorted.filter((i) => i.active_status !== 'Archived' && i.current_stock <= 0).length;
  const lowCount = sorted.filter((i) => isStoreItemLowStock(i)).length;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4', compress: true });
  const title = 'Store Inventory Register';
  const subtitle = `${sorted.length} ${sorted.length === 1 ? 'item' : 'items'}  |  ${generatedStr}`;
  const { margin, startY } = stampStoreHeader(doc, logoDataUrl, title, subtitle);

  const tableStartY = drawKpiCards(doc, margin, startY, [
    { label: 'Total Items', value: String(sorted.length) },
    { label: 'Low Stock', value: String(lowCount), accent: lowCount > 0 ? 'red' : 'default' },
    { label: 'Out of Stock', value: String(outCount), accent: outCount > 0 ? 'red' : 'default' },
    { label: 'In Stock', value: String(Math.max(0, sorted.filter((i) => i.active_status !== 'Archived').length - lowCount)), accent: 'green' },
  ]);

  const head = ['Sr', 'Item Name', 'Category', 'Balance', 'Unit', 'Min Alert', 'Status', 'Rack / Location'];

  const body: RowInput[] =
    sorted.length > 0
      ? sorted.map((it, idx) => {
          const status =
            it.active_status === 'Archived'
              ? 'Archived'
              : it.current_stock <= 0
                ? 'Out of Stock'
                : isStoreItemLowStock(it)
                  ? 'Low Stock'
                  : 'In Stock';
          return [
            String(idx + 1),
            pdfSafeText(it.sku ? `${it.name} [${it.sku}]` : it.name),
            pdfOptionalText(it.category),
            formatStoreNumber(it.current_stock),
            pdfOptionalText(it.unit),
            formatStoreNumber(it.min_stock_alert),
            status,
            pdfOptionalText(it.location),
          ];
        })
      : [
          [
            {
              content: 'No inventory items match the selected filter.',
              colSpan: head.length,
              styles: { halign: 'center', textColor: [113, 113, 122], fontStyle: 'italic' },
            },
          ],
        ];

  const colStyles = {
    0: { cellWidth: 32, halign: 'center' as const },
    1: { cellWidth: 'auto' as const, halign: 'left' as const, fontStyle: 'bold' as const },
    2: { cellWidth: 120, halign: 'left' as const },
    3: { cellWidth: 68, halign: 'right' as const, fontStyle: 'bold' as const },
    4: { cellWidth: 58, halign: 'center' as const },
    5: { cellWidth: 68, halign: 'right' as const },
    6: { cellWidth: 84, halign: 'center' as const },
    7: { cellWidth: 118, halign: 'left' as const },
  };

  autoTable(doc, {
    ...baseTableConfig(margin),
    startY: tableStartY,
    head: [head],
    body,
    columnStyles: colStyles,
    didParseCell: (data) => {
      if (data.section === 'head' && colStyles[data.column.index as keyof typeof colStyles]?.halign) {
        data.cell.styles.halign = colStyles[data.column.index as keyof typeof colStyles].halign;
      }
      if (data.section === 'body' && data.column.index === 6) {
        const text = String(data.cell.raw || '');
        if (text === 'Out of Stock' || text === 'Low Stock') {
          data.cell.styles.textColor = [153, 27, 27];
          data.cell.styles.fontStyle = 'bold';
        } else if (text === 'In Stock') {
          data.cell.styles.textColor = [20, 89, 60];
          data.cell.styles.fontStyle = 'bold';
        }
      }
    },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) drawContinuationHeader(doc, title, generatedStr, margin);
    },
  });

  appendStoreSignOffAndFooters(doc, title, generatedStr, margin);
  const filename = `SVA_Store_Inventory_${getTodayLocalDateString()}.pdf`;
  doc.save(filename);
  return filename;
}

export async function exportStoreLedgerPdf(
  db: StoreDatabase,
  transactionsOverride?: StoreTransactionRecord[],
  options?: { month?: string | null }
): Promise<string> {
  const logoDataUrl = await getStoreLogoDataUrl();
  const generatedStr = nowGeneratedString();
  const validMonth = isValidStoreYearMonth(options?.month) ? options.month.trim() : null;
  const txns = transactionsOverride ?? db.transactions;
  const sorted = [...txns].sort((a, b) =>
    (b.txn_datetime || b.created_at || '').localeCompare(a.txn_datetime || a.created_at || '')
  );

  const periodSuffix = validMonth ? ` (${formatStoreYearMonthLabel(validMonth)})` : '';
  const title = `Store Stock Ledger${periodSuffix}`;
  const subtitle = `${sorted.length} ${sorted.length === 1 ? 'movement' : 'movements'}  |  ${generatedStr}`;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4', compress: true });
  const { margin, startY } = stampStoreHeader(doc, logoDataUrl, title, subtitle);

  const issuedUnits = sorted
    .filter((t) => t.type === 'issue_staff')
    .reduce((sum, t) => sum + (t.is_reversal ? -Math.abs(t.change_qty) : Math.abs(t.change_qty)), 0);
  const receivedUnits = sorted
    .filter((t) => t.type === 'receive_goods')
    .reduce((sum, t) => sum + (t.is_reversal ? -Math.abs(t.change_qty) : Math.abs(t.change_qty)), 0);
  const slipsCount = new Set(sorted.map((t) => t.slip_id)).size;

  const tableStartY = drawKpiCards(doc, margin, startY, [
    { label: 'Total Slips', value: String(slipsCount) },
    { label: 'Units Received', value: `+${formatStoreNumber(receivedUnits)}`, accent: 'green' },
    { label: 'Units Issued', value: formatStoreNumber(issuedUnits) },
    { label: 'Movements', value: String(sorted.length) },
  ]);

  const head = [
    'Sr',
    'Date & Time',
    'Slip No.',
    'Type',
    'Item Name',
    'Qty Change',
    'Balance',
    'Staff / Vendor',
    'Dept / Challan',
    'Remarks',
  ];

  const body: RowInput[] =
    sorted.length > 0
      ? sorted.map((t, idx) => {
          const sign = t.change_qty > 0 ? '+' : '';
          const deptOrBill = [t.department, t.bill_number ? `Challan ${t.bill_number}` : '']
            .filter(Boolean)
            .join(' | ');
          return [
            String(idx + 1),
            pdfSafeText(formatStoreDateTime(t.txn_datetime || t.created_at)),
            pdfOptionalText(t.slip_id),
            formatTypeWithReversal(t),
            pdfSafeText(t.item_name),
            `${sign}${formatStoreNumber(t.change_qty)} ${pdfSafeText(t.item_unit)}`,
            formatStoreNumber(t.balance_after),
            formatSourceParty(t),
            pdfOptionalText(deptOrBill),
            formatNoteWithReversal(t),
          ];
        })
      : [
          [
            {
              content: 'No stock movements recorded for the selected period.',
              colSpan: head.length,
              styles: { halign: 'center', textColor: [113, 113, 122], fontStyle: 'italic' },
            },
          ],
        ];

  const colStyles = {
    0: { cellWidth: 26, halign: 'center' as const },
    1: { cellWidth: 96, halign: 'left' as const },
    2: { cellWidth: 78, halign: 'left' as const },
    3: { cellWidth: 64, halign: 'center' as const },
    4: { cellWidth: 122, halign: 'left' as const, fontStyle: 'bold' as const },
    5: { cellWidth: 66, halign: 'right' as const },
    6: { cellWidth: 50, halign: 'right' as const },
    7: { cellWidth: 98, halign: 'left' as const },
    8: { cellWidth: 86, halign: 'left' as const },
    9: { cellWidth: 'auto' as const, halign: 'left' as const },
  };

  autoTable(doc, {
    ...baseTableConfig(margin),
    startY: tableStartY,
    head: [head],
    body,
    columnStyles: colStyles,
    didParseCell: (data) => {
      if (data.section === 'head' && colStyles[data.column.index as keyof typeof colStyles]?.halign) {
        data.cell.styles.halign = colStyles[data.column.index as keyof typeof colStyles].halign;
      }
    },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) drawContinuationHeader(doc, title, generatedStr, margin);
    },
  });

  appendStoreSignOffAndFooters(doc, title, generatedStr, margin);
  const stamp = validMonth || getTodayLocalDateString();
  const filename = `SVA_Store_Stock_Ledger_${stamp}.pdf`;
  doc.save(filename);
  return filename;
}

export async function exportStoreBillsPdf(
  db: StoreDatabase,
  billsOverride?: StoreBillRecord[],
  options?: { month?: string | null }
): Promise<string> {
  const logoDataUrl = await getStoreLogoDataUrl();
  const generatedStr = nowGeneratedString();
  const validMonth = isValidStoreYearMonth(options?.month) ? options.month.trim() : null;
  const bills = billsOverride ?? db.bills;
  const sorted = [...bills].sort((a, b) =>
    (b.bill_date || b.created_at || '').localeCompare(a.bill_date || a.created_at || '')
  );

  const periodSuffix = validMonth ? ` (${formatStoreYearMonthLabel(validMonth)})` : '';
  const title = `Store Receipts & Challans${periodSuffix}`;
  const subtitle = `${sorted.length} ${sorted.length === 1 ? 'receipt' : 'receipts'}  |  ${generatedStr}`;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4', compress: true });
  const { margin, startY } = stampStoreHeader(doc, logoDataUrl, title, subtitle);

  const head = ['Sr', 'Date', 'Challan / Receipt No.', 'Vendor / Supplier', 'Category', 'Slip No.', 'Notes'];

  const body: RowInput[] =
    sorted.length > 0
      ? sorted.map((b, idx) => [
          String(idx + 1),
          pdfSafeText(formatStoreDateOnly(b.bill_date)),
          pdfOptionalText(b.bill_number),
          pdfOptionalText(b.vendor_name),
          pdfOptionalText(b.category),
          pdfOptionalText(b.slip_id),
          pdfOptionalText(b.notes),
        ])
      : [
          [
            {
              content: 'No delivery receipts or challans recorded for the selected period.',
              colSpan: head.length,
              styles: { halign: 'center', textColor: [113, 113, 122], fontStyle: 'italic' },
            },
          ],
        ];

  const colStyles = {
    0: { cellWidth: 32, halign: 'center' as const },
    1: { cellWidth: 84, halign: 'left' as const },
    2: { cellWidth: 118, halign: 'left' as const, fontStyle: 'bold' as const },
    3: { cellWidth: 162, halign: 'left' as const },
    4: { cellWidth: 114, halign: 'left' as const },
    5: { cellWidth: 94, halign: 'left' as const },
    6: { cellWidth: 'auto' as const, halign: 'left' as const },
  };

  autoTable(doc, {
    ...baseTableConfig(margin),
    startY,
    head: [head],
    body,
    columnStyles: colStyles,
    didParseCell: (data) => {
      if (data.section === 'head' && colStyles[data.column.index as keyof typeof colStyles]?.halign) {
        data.cell.styles.halign = colStyles[data.column.index as keyof typeof colStyles].halign;
      }
    },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) drawContinuationHeader(doc, title, generatedStr, margin);
    },
  });

  appendStoreSignOffAndFooters(doc, title, generatedStr, margin);
  const stamp = validMonth || getTodayLocalDateString();
  const filename = `SVA_Store_Bills_${stamp}.pdf`;
  doc.save(filename);
  return filename;
}

export async function exportStoreMonthlySummaryPdf(
  db: StoreDatabase,
  month?: string | null
): Promise<string> {
  const logoDataUrl = await getStoreLogoDataUrl();
  const generatedStr = nowGeneratedString();
  const report = computeStoreMonthlySummaryReport(db, month);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4', compress: true });
  const title = `Monthly Stock Summary (${report.periodLabel})`;
  const subtitle = `${report.issueSlipsCount} issue slips  |  ${report.receiveSlipsCount} receipt slips  |  ${generatedStr}`;
  const { margin, startY } = stampStoreHeader(doc, logoDataUrl, title, subtitle);

  const tableStartY = drawKpiCards(doc, margin, startY, [
    { label: 'Active Items', value: String(report.totalActiveItems) },
    { label: 'Total Received', value: `+${formatStoreNumber(report.totalReceivedQty)}`, accent: 'green' },
    { label: 'Total Issued', value: formatStoreNumber(report.totalIssuedQty) },
    {
      label: 'Low / Out of Stock',
      value: String(report.lowStockItemsCount),
      accent: report.lowStockItemsCount > 0 ? 'red' : 'default',
    },
  ]);

  const head = [
    'Sr',
    'Item Name',
    'Category',
    'Unit',
    'Opening',
    'Received',
    'Issued',
    'Adj.',
    'Closing',
    'Min',
    'Status',
  ];

  const totalOpening = report.rows.reduce((sum, r) => sum + r.opening_stock, 0);
  const totalClosing = report.rows.reduce((sum, r) => sum + r.closing_stock, 0);

  const body: RowInput[] =
    report.rows.length > 0
      ? [
          ...report.rows.map((r, idx) => [
            String(idx + 1),
            pdfSafeText(r.name),
            pdfOptionalText(r.category),
            pdfOptionalText(r.unit),
            formatStoreNumber(r.opening_stock),
            formatStoreNumber(r.received_qty),
            formatStoreNumber(r.issued_qty),
            formatStoreNumber(r.adjustment_qty),
            formatStoreNumber(r.closing_stock),
            formatStoreNumber(r.min_stock_alert),
            r.closing_stock <= 0 ? 'Out' : r.low_stock ? 'Low' : 'OK',
          ]),
          [
            { content: '', styles: { fillColor: [244, 244, 245] } },
            { content: 'TOTAL (All Units Combined)', colSpan: 3, styles: { fontStyle: 'bold', fillColor: [244, 244, 245] } },
            { content: formatStoreNumber(totalOpening), styles: { halign: 'right', fontStyle: 'bold', fillColor: [244, 244, 245] } },
            { content: formatStoreNumber(report.totalReceivedQty), styles: { halign: 'right', fontStyle: 'bold', fillColor: [244, 244, 245] } },
            { content: formatStoreNumber(report.totalIssuedQty), styles: { halign: 'right', fontStyle: 'bold', fillColor: [244, 244, 245] } },
            { content: formatStoreNumber(report.totalAdjustmentNet), styles: { halign: 'right', fontStyle: 'bold', fillColor: [244, 244, 245] } },
            { content: formatStoreNumber(totalClosing), styles: { halign: 'right', fontStyle: 'bold', fillColor: [244, 244, 245] } },
            { content: '', colSpan: 2, styles: { fillColor: [244, 244, 245] } },
          ],
        ]
      : [
          [
            {
              content: 'No active inventory items found.',
              colSpan: head.length,
              styles: { halign: 'center', textColor: [113, 113, 122], fontStyle: 'italic' },
            },
          ],
        ];

  const colStyles = {
    0: { cellWidth: 30, halign: 'center' as const },
    1: { cellWidth: 'auto' as const, halign: 'left' as const, fontStyle: 'bold' as const },
    2: { cellWidth: 112, halign: 'left' as const },
    3: { cellWidth: 52, halign: 'center' as const },
    4: { cellWidth: 60, halign: 'right' as const },
    5: { cellWidth: 62, halign: 'right' as const },
    6: { cellWidth: 56, halign: 'right' as const },
    7: { cellWidth: 48, halign: 'right' as const },
    8: { cellWidth: 60, halign: 'right' as const, fontStyle: 'bold' as const },
    9: { cellWidth: 44, halign: 'right' as const },
    10: { cellWidth: 52, halign: 'center' as const },
  };

  autoTable(doc, {
    ...baseTableConfig(margin),
    startY: tableStartY,
    head: [head],
    body,
    columnStyles: colStyles,
    didParseCell: (data) => {
      if (data.section === 'head' && colStyles[data.column.index as keyof typeof colStyles]?.halign) {
        data.cell.styles.halign = colStyles[data.column.index as keyof typeof colStyles].halign;
      }
      if (data.section === 'body' && data.column.index === 10) {
        const text = String(data.cell.raw || '');
        if (text === 'Out' || text === 'Low') {
          data.cell.styles.textColor = [153, 27, 27];
          data.cell.styles.fontStyle = 'bold';
        } else if (text === 'OK') {
          data.cell.styles.textColor = [20, 89, 60];
        }
      }
    },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) drawContinuationHeader(doc, title, generatedStr, margin);
    },
  });

  if (report.departmentBreakdown.length > 0) {
    const pageHeight = doc.internal.pageSize.getHeight();
    let deptHeadingY = ((doc as JsPdfWithAutoTable).lastAutoTable?.finalY ?? 180) + 22;
    if (deptHeadingY + 90 > pageHeight - 40) {
      doc.addPage();
      drawContinuationHeader(doc, title, generatedStr, margin);
      deptHeadingY = 58;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(17, 17, 17);
    doc.text('Department-wise Issue Breakdown', margin, deptHeadingY);

    const totalSlips = report.departmentBreakdown.reduce((s, d) => s + d.slips_count, 0);
    const totalLines = report.departmentBreakdown.reduce((s, d) => s + d.lines_count, 0);
    const totalUnits = report.departmentBreakdown.reduce((s, d) => s + d.units_issued, 0);

    const deptColStyles = {
      0: { cellWidth: 'auto' as const, halign: 'left' as const, fontStyle: 'bold' as const },
      1: { cellWidth: 100, halign: 'right' as const },
      2: { cellWidth: 100, halign: 'right' as const },
      3: { cellWidth: 124, halign: 'right' as const },
    };

    autoTable(doc, {
      ...baseTableConfig(margin),
      startY: deptHeadingY + 8,
      head: [['Department / Section', 'Issue Slips', 'Item Lines', 'Units Issued']],
      body: [
        ...report.departmentBreakdown.map((d) => [
          pdfSafeText(d.department),
          String(d.slips_count),
          String(d.lines_count),
          formatStoreNumber(d.units_issued),
        ]),
        [
          { content: 'TOTAL', styles: { fontStyle: 'bold', fillColor: [244, 244, 245] } },
          { content: String(totalSlips), styles: { halign: 'right', fontStyle: 'bold', fillColor: [244, 244, 245] } },
          { content: String(totalLines), styles: { halign: 'right', fontStyle: 'bold', fillColor: [244, 244, 245] } },
          { content: formatStoreNumber(totalUnits), styles: { halign: 'right', fontStyle: 'bold', fillColor: [244, 244, 245] } },
        ],
      ],
      columnStyles: deptColStyles,
      didParseCell: (data) => {
        if (data.section === 'head' && deptColStyles[data.column.index as keyof typeof deptColStyles]?.halign) {
          data.cell.styles.halign = deptColStyles[data.column.index as keyof typeof deptColStyles].halign;
        }
      },
      didDrawPage: (data) => {
        if (data.pageNumber > 1) drawContinuationHeader(doc, title, generatedStr, margin);
      },
    });
  }

  appendStoreSignOffAndFooters(doc, title, generatedStr, margin);
  const stamp = report.month || getTodayLocalDateString();
  const filename = `SVA_Store_Monthly_Summary_${stamp}.pdf`;
  doc.save(filename);
  return filename;
}

export async function exportStoreIssuancePdf(
  db: StoreDatabase,
  transactionsOverride?: StoreTransactionRecord[],
  options?: { month?: string | null }
): Promise<string> {
  const logoDataUrl = await getStoreLogoDataUrl();
  const generatedStr = nowGeneratedString();
  const validMonth = isValidStoreYearMonth(options?.month) ? options.month.trim() : null;
  const sourceTxns = transactionsOverride ?? db.transactions;
  const issued = filterStoreTransactionsByType(sourceTxns, 'issue_staff').sort((a, b) =>
    (b.txn_datetime || b.created_at || '').localeCompare(a.txn_datetime || a.created_at || '')
  );

  const slipsSet = new Set(issued.filter((t) => !t.is_reversal).map((t) => t.slip_id));
  const deptsSet = new Set(issued.filter((t) => !t.is_reversal && t.department).map((t) => t.department!));
  const netIssuedQty = issued.reduce(
    (sum, t) => sum + (t.is_reversal ? -Math.abs(t.change_qty) : Math.abs(t.change_qty)),
    0
  );

  const periodSuffix = validMonth ? ` (${formatStoreYearMonthLabel(validMonth)})` : '';
  const title = `Monthly Issuance Register${periodSuffix}`;
  const subtitle = `${slipsSet.size} slip${slipsSet.size === 1 ? '' : 's'}  |  ${generatedStr}`;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4', compress: true });
  const { margin, startY } = stampStoreHeader(doc, logoDataUrl, title, subtitle);

  const tableStartY = drawKpiCards(doc, margin, startY, [
    { label: 'Issue Slips', value: String(slipsSet.size) },
    { label: 'Item Lines', value: String(issued.filter((t) => !t.is_reversal).length) },
    { label: 'Units Issued', value: formatStoreNumber(netIssuedQty) },
    { label: 'Departments', value: String(deptsSet.size) },
  ]);

  const head = [
    'Sr',
    'Date & Time',
    'Slip No.',
    'Item Name',
    'Qty Issued',
    'Balance',
    'Issued To (Staff)',
    'Department',
    'Purpose / Note',
  ];

  const body: RowInput[] =
    issued.length > 0
      ? issued.map((t, idx) => [
          String(idx + 1),
          pdfSafeText(formatStoreDateTime(t.txn_datetime || t.created_at)),
          pdfOptionalText(t.slip_id),
          pdfSafeText(t.item_name),
          `${t.is_reversal ? '-' : ''}${formatStoreNumber(Math.abs(t.change_qty))} ${pdfSafeText(t.item_unit)}`,
          formatStoreNumber(t.balance_after),
          pdfOptionalText(t.staff_name),
          pdfOptionalText(t.department),
          formatNoteWithReversal(t),
        ])
      : [
          [
            {
              content: 'No stock issuance entries recorded for the selected period.',
              colSpan: head.length,
              styles: { halign: 'center', textColor: [113, 113, 122], fontStyle: 'italic' },
            },
          ],
        ];

  const colStyles = {
    0: { cellWidth: 28, halign: 'center' as const },
    1: { cellWidth: 98, halign: 'left' as const },
    2: { cellWidth: 80, halign: 'left' as const },
    3: { cellWidth: 132, halign: 'left' as const, fontStyle: 'bold' as const },
    4: { cellWidth: 68, halign: 'right' as const },
    5: { cellWidth: 52, halign: 'right' as const },
    6: { cellWidth: 112, halign: 'left' as const },
    7: { cellWidth: 92, halign: 'left' as const },
    8: { cellWidth: 'auto' as const, halign: 'left' as const },
  };

  autoTable(doc, {
    ...baseTableConfig(margin),
    startY: tableStartY,
    head: [head],
    body,
    columnStyles: colStyles,
    didParseCell: (data) => {
      if (data.section === 'head' && colStyles[data.column.index as keyof typeof colStyles]?.halign) {
        data.cell.styles.halign = colStyles[data.column.index as keyof typeof colStyles].halign;
      }
    },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) drawContinuationHeader(doc, title, generatedStr, margin);
    },
  });

  appendStoreSignOffAndFooters(doc, title, generatedStr, margin);
  const stamp = validMonth || getTodayLocalDateString();
  const filename = `SVA_Store_Monthly_Issuance_${stamp}.pdf`;
  doc.save(filename);
  return filename;
}

export async function exportStoreReceivingPdf(
  db: StoreDatabase,
  transactionsOverride?: StoreTransactionRecord[],
  options?: { month?: string | null }
): Promise<string> {
  const logoDataUrl = await getStoreLogoDataUrl();
  const generatedStr = nowGeneratedString();
  const validMonth = isValidStoreYearMonth(options?.month) ? options.month.trim() : null;
  const sourceTxns = transactionsOverride ?? db.transactions;
  const received = filterStoreTransactionsByType(sourceTxns, 'receive_goods').sort((a, b) =>
    (b.txn_datetime || b.created_at || '').localeCompare(a.txn_datetime || a.created_at || '')
  );

  const slipsSet = new Set(received.filter((t) => !t.is_reversal).map((t) => t.slip_id));
  const vendorsSet = new Set(received.filter((t) => !t.is_reversal && t.vendor_name).map((t) => t.vendor_name!));
  const netReceivedQty = received.reduce(
    (sum, t) => sum + (t.is_reversal ? -Math.abs(t.change_qty) : Math.abs(t.change_qty)),
    0
  );

  const periodSuffix = validMonth ? ` (${formatStoreYearMonthLabel(validMonth)})` : '';
  const title = `Monthly Receiving Register${periodSuffix}`;
  const subtitle = `${slipsSet.size} slip${slipsSet.size === 1 ? '' : 's'}  |  ${generatedStr}`;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4', compress: true });
  const { margin, startY } = stampStoreHeader(doc, logoDataUrl, title, subtitle);

  const tableStartY = drawKpiCards(doc, margin, startY, [
    { label: 'Receipt Slips', value: String(slipsSet.size) },
    { label: 'Item Lines', value: String(received.filter((t) => !t.is_reversal).length) },
    { label: 'Units Received', value: `+${formatStoreNumber(netReceivedQty)}`, accent: 'green' },
    { label: 'Vendors', value: String(vendorsSet.size) },
  ]);

  const head = [
    'Sr',
    'Date & Time',
    'Slip No.',
    'Item Name',
    'Qty Received',
    'Balance',
    'Vendor / Source',
    'Challan No.',
    'Remarks',
  ];

  const body: RowInput[] =
    received.length > 0
      ? received.map((t, idx) => [
          String(idx + 1),
          pdfSafeText(formatStoreDateTime(t.txn_datetime || t.created_at)),
          pdfOptionalText(t.slip_id),
          pdfSafeText(t.item_name),
          `${t.is_reversal ? '-' : '+'}${formatStoreNumber(Math.abs(t.change_qty))} ${pdfSafeText(t.item_unit)}`,
          formatStoreNumber(t.balance_after),
          formatSourceParty(t),
          pdfOptionalText(t.bill_number),
          formatNoteWithReversal(t),
        ])
      : [
          [
            {
              content: 'No stock receiving entries recorded for the selected period.',
              colSpan: head.length,
              styles: { halign: 'center', textColor: [113, 113, 122], fontStyle: 'italic' },
            },
          ],
        ];

  const colStyles = {
    0: { cellWidth: 28, halign: 'center' as const },
    1: { cellWidth: 98, halign: 'left' as const },
    2: { cellWidth: 80, halign: 'left' as const },
    3: { cellWidth: 132, halign: 'left' as const, fontStyle: 'bold' as const },
    4: { cellWidth: 74, halign: 'right' as const },
    5: { cellWidth: 52, halign: 'right' as const },
    6: { cellWidth: 118, halign: 'left' as const },
    7: { cellWidth: 86, halign: 'left' as const },
    8: { cellWidth: 'auto' as const, halign: 'left' as const },
  };

  autoTable(doc, {
    ...baseTableConfig(margin),
    startY: tableStartY,
    head: [head],
    body,
    columnStyles: colStyles,
    didParseCell: (data) => {
      if (data.section === 'head' && colStyles[data.column.index as keyof typeof colStyles]?.halign) {
        data.cell.styles.halign = colStyles[data.column.index as keyof typeof colStyles].halign;
      }
    },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) drawContinuationHeader(doc, title, generatedStr, margin);
    },
  });

  appendStoreSignOffAndFooters(doc, title, generatedStr, margin);
  const stamp = validMonth || getTodayLocalDateString();
  const filename = `SVA_Store_Monthly_Receiving_${stamp}.pdf`;
  doc.save(filename);
  return filename;
}

export async function exportStoreDailyLogPdf(
  db: StoreDatabase,
  date: string,
  transactionsOverride?: StoreTransactionRecord[]
): Promise<string> {
  const logoDataUrl = await getStoreLogoDataUrl();
  const generatedStr = nowGeneratedString();
  const dayTxns = transactionsOverride ?? filterStoreTransactionsByDate(db.transactions, date);
  const slipsCount = new Set(dayTxns.map((t) => t.slip_id)).size;
  const issuedCount = dayTxns.filter((t) => !t.is_reversal && t.type === 'issue_staff').length;
  const receivedCount = dayTxns.filter((t) => !t.is_reversal && t.type === 'receive_goods').length;
  const adjustedCount = dayTxns.filter((t) => !t.is_reversal && t.type === 'adjustment').length;

  const title = `Store Daily Log (${formatStoreDateOnly(date)})`;
  const subtitle = `${slipsCount} slip${slipsCount === 1 ? '' : 's'}  |  ${generatedStr}`;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4', compress: true });
  const { margin, startY } = stampStoreHeader(doc, logoDataUrl, title, subtitle);

  const tableStartY = drawKpiCards(doc, margin, startY, [
    { label: 'Total Slips', value: String(slipsCount) },
    { label: 'Issued Lines', value: String(issuedCount) },
    { label: 'Received Lines', value: String(receivedCount), accent: 'green' },
    { label: 'Adjusted', value: String(adjustedCount) },
  ]);

  const head = [
    'Sr',
    'Time',
    'Slip No.',
    'Type',
    'Item Name',
    'Qty Change',
    'Balance',
    'Staff / Vendor',
    'Dept / Challan',
    'Remarks',
  ];

  const body: RowInput[] =
    dayTxns.length > 0
      ? dayTxns.map((t, idx) => {
          const sign = t.change_qty > 0 ? '+' : '';
          const deptOrChallan = [t.department, t.bill_number ? `Challan ${t.bill_number}` : '']
            .filter(Boolean)
            .join(' | ');
          const timeStr =
            formatStoreDateTime(t.txn_datetime || t.created_at).split(',').slice(-1)[0]?.trim() || '';
          return [
            String(idx + 1),
            pdfSafeText(timeStr),
            pdfOptionalText(t.slip_id),
            formatTypeWithReversal(t),
            pdfSafeText(t.item_name),
            `${sign}${formatStoreNumber(t.change_qty)} ${pdfSafeText(t.item_unit)}`,
            formatStoreNumber(t.balance_after),
            formatSourceParty(t),
            pdfOptionalText(deptOrChallan),
            formatNoteWithReversal(t),
          ];
        })
      : [
          [
            {
              content: 'No stock movements recorded on this date.',
              colSpan: head.length,
              styles: { halign: 'center', textColor: [113, 113, 122], fontStyle: 'italic' },
            },
          ],
        ];

  const colStyles = {
    0: { cellWidth: 28, halign: 'center' as const },
    1: { cellWidth: 64, halign: 'left' as const },
    2: { cellWidth: 78, halign: 'left' as const },
    3: { cellWidth: 64, halign: 'center' as const },
    4: { cellWidth: 132, halign: 'left' as const, fontStyle: 'bold' as const },
    5: { cellWidth: 68, halign: 'right' as const },
    6: { cellWidth: 50, halign: 'right' as const },
    7: { cellWidth: 104, halign: 'left' as const },
    8: { cellWidth: 88, halign: 'left' as const },
    9: { cellWidth: 'auto' as const, halign: 'left' as const },
  };

  autoTable(doc, {
    ...baseTableConfig(margin),
    startY: tableStartY,
    head: [head],
    body,
    columnStyles: colStyles,
    didParseCell: (data) => {
      if (data.section === 'head' && colStyles[data.column.index as keyof typeof colStyles]?.halign) {
        data.cell.styles.halign = colStyles[data.column.index as keyof typeof colStyles].halign;
      }
    },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) drawContinuationHeader(doc, title, generatedStr, margin);
    },
  });

  appendStoreSignOffAndFooters(doc, title, generatedStr, margin);
  const filename = `SVA_Store_Daily_Log_${date}.pdf`;
  doc.save(filename);
  return filename;
}

export async function downloadStoreExcelReport(
  authToken: string,
  tab:
    | 'Inventory'
    | 'Staff'
    | 'Stock Ledger'
    | 'Monthly Issuance'
    | 'Monthly Receiving'
    | 'Bills'
    | 'Monthly Summary'
    | 'All',
  month?: string | null
): Promise<{ ok: boolean; filename?: string; message: string }> {
  try {
    const payload: Record<string, string> = { tab };
    if (isValidStoreYearMonth(month)) {
      payload.month = month.trim();
    }
    const res = await fetch('/api/store/export/excel', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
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
          'Unable to generate Store Excel report right now.',
      };
    }

    const blob = await res.blob();
    const disposition = res.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/i);
    const stamp = payload.month || getTodayLocalDateString();
    const filename =
      match?.[1] ||
      (tab === 'All'
        ? `SVA_School_Store_All_Sheets_${stamp}.xlsx`
        : `SVA_Store_${tab.replace(/\s+/g, '_')}_${stamp}.xlsx`);

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    return { ok: true, filename, message: `Downloaded ${filename}` };
  } catch {
    return {
      ok: false,
      message: 'Network error while downloading the Store Excel workbook.',
    };
  }
}

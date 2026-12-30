import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import {
  SCHOOL_LOGO_FALLBACK_URL,
  SCHOOL_LOGO_URL,
  SCHOOL_NAME,
  getTodayLocalDateString,
} from './seedData.ts';
import type { MonthlyPrincipalReportData } from './principalReport.ts';

const FONT_FAMILY = 'Calibri';

// A4 dimensions in twips (1 inch = 1440 twips)
const A4_WIDTH = 11906;
const A4_HEIGHT = 16838;
const PAGE_MARGIN = 640; // ~11.3 mm
const CONTENT_WIDTH = A4_WIDTH - PAGE_MARGIN * 2; // 10626 twips

// Minimal neutral palette (matches preview & PDF exactly)
const COLOR_INK = '18181B';
const COLOR_BODY = '3F3F46';
const COLOR_SUB = '52525B';
const COLOR_MUTED = '71717A';
const COLOR_ZERO = 'A1A1AA';
const COLOR_RULE = 'D4D4D8';
const COLOR_SOFT_RULE = 'E4E4E7';
const COLOR_HAIRLINE = 'F4F4F5';

const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' } as const;
const NO_BORDERS = {
  top: NO_BORDER,
  bottom: NO_BORDER,
  left: NO_BORDER,
  right: NO_BORDER,
} as const;

const SCHOOL_LOGO_ASPECT_RATIO = 1.0;

async function fetchSchoolLogoBytes(): Promise<Uint8Array | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  for (const url of [SCHOOL_LOGO_URL, SCHOOL_LOGO_FALLBACK_URL]) {
    if (!url) continue;
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const buf = await res.arrayBuffer();
      if (buf.byteLength > 0) {
        return new Uint8Array(buf);
      }
    } catch {
      // Skip logo silently if offline or blocked
    }
  }
  return null;
}

export function getPrincipalReportDocxFilename(report: MonthlyPrincipalReportData): string {
  return `Health-and-Infirmary-Log-${report.month}.docx`;
}

function buildLetterheadTable(todayIso: string, logoBytes?: Uint8Array | null): Table {
  const leftRuns: Array<Paragraph> = [];
  const rightCellW = 3400;
  const leftCellW = CONTENT_WIDTH - rightCellW;

  const schoolNamePara = new Paragraph({
    spacing: { before: 0, after: 40 },
    children: [
      new TextRun({
        text: SCHOOL_NAME,
        font: FONT_FAMILY,
        size: 28, // 14pt
        bold: true,
        color: COLOR_INK,
      }),
    ],
  });
  const subPara = new Paragraph({
    spacing: { before: 0, after: 0 },
    children: [
      new TextRun({
        text: 'School Infirmary & Student Health',
        font: FONT_FAMILY,
        size: 18, // 9pt
        color: COLOR_SUB,
      }),
    ],
  });

  if (logoBytes && logoBytes.byteLength > 0) {
    const logoH = 40;
    const logoW = Math.round(logoH * SCHOOL_LOGO_ASPECT_RATIO);
    leftRuns.push(
      new Paragraph({
        spacing: { before: 0, after: 0 },
        children: [
          new ImageRun({
            data: logoBytes,
            type: 'png',
            transformation: { width: logoW, height: logoH },
          }),
        ],
      })
    );
  }

  const leftInnerTable =
    logoBytes && logoBytes.byteLength > 0
      ? new Table({
          width: { size: leftCellW, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          columnWidths: [760, leftCellW - 760],
          borders: { ...NO_BORDERS, insideHorizontal: NO_BORDER, insideVertical: NO_BORDER },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  width: { size: 760, type: WidthType.DXA },
                  borders: NO_BORDERS,
                  verticalAlign: VerticalAlign.CENTER,
                  margins: { top: 0, bottom: 0, left: 0, right: 80 },
                  children: leftRuns,
                }),
                new TableCell({
                  width: { size: leftCellW - 760, type: WidthType.DXA },
                  borders: NO_BORDERS,
                  verticalAlign: VerticalAlign.CENTER,
                  margins: { top: 0, bottom: 0, left: 0, right: 0 },
                  children: [schoolNamePara, subPara],
                }),
              ],
            }),
          ],
        })
      : null;

  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [leftCellW, rightCellW],
    borders: {
      top: NO_BORDER,
      left: NO_BORDER,
      right: NO_BORDER,
      bottom: { style: BorderStyle.SINGLE, size: 12, color: COLOR_INK },
      insideHorizontal: NO_BORDER,
      insideVertical: NO_BORDER,
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: leftCellW, type: WidthType.DXA },
            borders: NO_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 0, bottom: 160, left: 0, right: 120 },
            children: leftInnerTable ? [leftInnerTable] : [schoolNamePara, subPara],
          }),
          new TableCell({
            width: { size: rightCellW, type: WidthType.DXA },
            borders: NO_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 0, bottom: 160, left: 120, right: 0 },
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 40 },
                children: [
                  new TextRun({
                    text: 'Official Health Record',
                    font: FONT_FAMILY,
                    size: 19, // 9.5pt
                    bold: true,
                    color: COLOR_INK,
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 0 },
                children: [
                  new TextRun({
                    text: `Generated: ${todayIso}`,
                    font: FONT_FAMILY,
                    size: 18, // 9pt (12px)
                    color: COLOR_SUB,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function buildTitleRow(report: MonthlyPrincipalReportData): Table {
  const rightW = 2800;
  const leftW = CONTENT_WIDTH - rightW;
  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [leftW, rightW],
    borders: {
      top: NO_BORDER,
      left: NO_BORDER,
      right: NO_BORDER,
      bottom: { style: BorderStyle.SINGLE, size: 6, color: COLOR_RULE },
      insideHorizontal: NO_BORDER,
      insideVertical: NO_BORDER,
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: leftW, type: WidthType.DXA },
            borders: NO_BORDERS,
            verticalAlign: VerticalAlign.BOTTOM,
            margins: { top: 0, bottom: 140, left: 0, right: 100 },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 0 },
                children: [
                  new TextRun({
                    text: 'Health and Infirmary Log',
                    font: FONT_FAMILY,
                    size: 29, // 14.5pt
                    bold: true,
                    color: COLOR_INK,
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: rightW, type: WidthType.DXA },
            borders: NO_BORDERS,
            verticalAlign: VerticalAlign.BOTTOM,
            margins: { top: 0, bottom: 140, left: 100, right: 0 },
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 0 },
                children: [
                  new TextRun({
                    text: report.monthLabel,
                    font: FONT_FAMILY,
                    size: 19, // 9.5pt
                    color: COLOR_MUTED,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function buildSummaryTable(report: MonthlyPrincipalReportData): Table {
  const w0 = Math.round(CONTENT_WIDTH * 0.46);
  const w1 = Math.round(CONTENT_WIDTH * 0.18);
  const w2 = Math.round(CONTENT_WIDTH * 0.18);
  const w3 = CONTENT_WIDTH - w0 - w1 - w2;

  const headerBorderBottom = { style: BorderStyle.SINGLE, size: 6, color: COLOR_RULE } as const;
  const rowBorderBottom = { style: BorderStyle.SINGLE, size: 4, color: COLOR_SOFT_RULE } as const;

  const makeHeaderCell = (
    width: number,
    lines: Array<{ text: string; color: string; bold?: boolean }>,
    align: (typeof AlignmentType)[keyof typeof AlignmentType],
    padLeft: number,
    padRight: number
  ) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      borders: { top: NO_BORDER, left: NO_BORDER, right: NO_BORDER, bottom: headerBorderBottom },
      verticalAlign: VerticalAlign.BOTTOM,
      margins: { top: 100, bottom: 120, left: padLeft, right: padRight },
      children: lines.map(
        (ln, i) =>
          new Paragraph({
            alignment: align,
            spacing: { before: 0, after: i < lines.length - 1 ? 25 : 0 },
            children: [
              new TextRun({
                text: ln.text,
                font: FONT_FAMILY,
                size: 18, // 9pt (12px)
                bold: Boolean(ln.bold),
                color: ln.color,
              }),
            ],
          })
      ),
    });

  const dataRows = report.rows.map(
    (row) =>
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: w0, type: WidthType.DXA },
            borders: { top: NO_BORDER, left: NO_BORDER, right: NO_BORDER, bottom: rowBorderBottom },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 165, bottom: 165, left: 0, right: 160 },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 0 },
                children: [
                  new TextRun({
                    text: row.parameter,
                    font: FONT_FAMILY,
                    size: 19, // 9.5pt
                    color: COLOR_BODY,
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: w1, type: WidthType.DXA },
            borders: { top: NO_BORDER, left: NO_BORDER, right: NO_BORDER, bottom: rowBorderBottom },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 165, bottom: 165, left: 80, right: 80 },
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 0 },
                children: [
                  new TextRun({
                    text: String(row.currentCount),
                    font: FONT_FAMILY,
                    size: 21, // 10.5pt
                    bold: true,
                    color: COLOR_INK,
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: w2, type: WidthType.DXA },
            borders: { top: NO_BORDER, left: NO_BORDER, right: NO_BORDER, bottom: rowBorderBottom },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 165, bottom: 165, left: 80, right: 80 },
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 0 },
                children: [
                  new TextRun({
                    text: String(row.previousCount),
                    font: FONT_FAMILY,
                    size: 21, // 10.5pt
                    color: COLOR_MUTED,
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: w3, type: WidthType.DXA },
            borders: { top: NO_BORDER, left: NO_BORDER, right: NO_BORDER, bottom: rowBorderBottom },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 165, bottom: 165, left: 80, right: 0 },
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 0 },
                children: [
                  new TextRun({
                    text: String(row.referralCount),
                    font: FONT_FAMILY,
                    size: 21, // 10.5pt
                    color: row.referralCount > 0 ? COLOR_INK : COLOR_ZERO,
                  }),
                ],
              }),
            ],
          }),
        ],
      })
  );

  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [w0, w1, w2, w3],
    borders: { ...NO_BORDERS, insideHorizontal: NO_BORDER, insideVertical: NO_BORDER },
    rows: [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [
          makeHeaderCell(w0, [{ text: 'Medical Parameter', color: COLOR_SUB }], AlignmentType.LEFT, 0, 160),
          makeHeaderCell(
            w1,
            [
              { text: 'Current Month Count', color: COLOR_MUTED },
              { text: report.monthName, color: COLOR_INK, bold: true },
            ],
            AlignmentType.RIGHT,
            80,
            80
          ),
          makeHeaderCell(
            w2,
            [
              { text: 'Previous Month Count', color: COLOR_MUTED },
              { text: report.previousMonthName, color: COLOR_INK, bold: true },
            ],
            AlignmentType.RIGHT,
            80,
            80
          ),
          makeHeaderCell(
            w3,
            [
              { text: 'Action Taken /', color: COLOR_MUTED },
              { text: 'Hospital Referrals', color: COLOR_INK, bold: true },
            ],
            AlignmentType.RIGHT,
            80,
            0
          ),
        ],
      }),
      ...dataRows,
    ],
  });
}

function buildIllnessSectionElements(report: MonthlyPrincipalReportData): Array<Paragraph | Table> {
  const elements: Array<Paragraph | Table> = [];
  const headerBottom = { style: BorderStyle.SINGLE, size: 6, color: COLOR_RULE } as const;
  const subBottom = { style: BorderStyle.SINGLE, size: 4, color: COLOR_SOFT_RULE } as const;
  const itemBottom = { style: BorderStyle.SINGLE, size: 4, color: COLOR_HAIRLINE } as const;

  const rightW = 2400;
  const leftW = CONTENT_WIDTH - rightW;

  // Section header
  elements.push(
    new Table({
      width: { size: CONTENT_WIDTH, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [leftW, rightW],
      borders: {
        top: NO_BORDER,
        left: NO_BORDER,
        right: NO_BORDER,
        bottom: headerBottom,
        insideHorizontal: NO_BORDER,
        insideVertical: NO_BORDER,
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: leftW, type: WidthType.DXA },
              borders: NO_BORDERS,
              margins: { top: 0, bottom: 90, left: 0, right: 80 },
              children: [
                new Paragraph({
                  spacing: { before: 0, after: 0 },
                  children: [
                    new TextRun({
                      text: 'Common Illnesses / Cases Reported',
                      font: FONT_FAMILY,
                      size: 19, // 9.5pt
                      bold: true,
                      color: COLOR_INK,
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: rightW, type: WidthType.DXA },
              borders: NO_BORDERS,
              margins: { top: 0, bottom: 90, left: 80, right: 0 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { before: 0, after: 0 },
                  children: [
                    new TextRun({
                      text: report.monthName,
                      font: FONT_FAMILY,
                      size: 18, // 9pt (12px)
                      color: COLOR_MUTED,
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    })
  );

  elements.push(new Paragraph({ spacing: { before: 0, after: 180 }, children: [] }));

  const gapW = 540;
  const pairW = Math.floor((CONTENT_WIDTH - gapW) / 2);
  const countColW = 820;
  const labelColW = pairW - countColW;
  const rightPairLabelW = CONTENT_WIDTH - gapW - pairW - countColW;

  report.rows.forEach((row, rowIdx) => {
    const items = row.cases.map((c) => ({
      label: c.label,
      count: c.count,
      isOther: false,
    }));
    if (row.otherCasesCount > 0) {
      items.push({ label: 'Other', count: row.otherCasesCount, isOther: true });
    }

    // Parameter subheading
    elements.push(
      new Table({
        width: { size: CONTENT_WIDTH, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: [CONTENT_WIDTH - 1200, 1200],
        borders: {
          top: NO_BORDER,
          left: NO_BORDER,
          right: NO_BORDER,
          bottom: subBottom,
          insideHorizontal: NO_BORDER,
          insideVertical: NO_BORDER,
        },
        rows: [
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                width: { size: CONTENT_WIDTH - 1200, type: WidthType.DXA },
                borders: NO_BORDERS,
                margins: { top: 0, bottom: 75, left: 0, right: 80 },
                children: [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [
                      new TextRun({
                        text: row.parameter,
                        font: FONT_FAMILY,
                        size: 18, // 9pt
                        bold: true,
                        color: COLOR_BODY,
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 1200, type: WidthType.DXA },
                borders: NO_BORDERS,
                margins: { top: 0, bottom: 75, left: 80, right: 0 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    spacing: { before: 0, after: 0 },
                    children: [
                      new TextRun({
                        text: items.length === 0 ? '0' : '',
                        font: FONT_FAMILY,
                        size: 18, // 9pt
                        color: COLOR_ZERO,
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      })
    );

    if (items.length > 0) {
      const pairRowCount = Math.ceil(items.length / 2);
      const tableRows: TableRow[] = [];

      for (let i = 0; i < pairRowCount; i++) {
        const left = items[i * 2];
        const right = items[i * 2 + 1];

        tableRows.push(
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                width: { size: labelColW, type: WidthType.DXA },
                borders: { top: NO_BORDER, left: NO_BORDER, right: NO_BORDER, bottom: itemBottom },
                margins: { top: 75, bottom: 75, left: 0, right: 60 },
                children: [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [
                      new TextRun({
                        text: left ? left.label : '',
                        font: FONT_FAMILY,
                        size: 18, // 9pt
                        color: left?.isOther ? COLOR_MUTED : COLOR_BODY,
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: countColW, type: WidthType.DXA },
                borders: { top: NO_BORDER, left: NO_BORDER, right: NO_BORDER, bottom: itemBottom },
                margins: { top: 75, bottom: 75, left: 40, right: 0 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    spacing: { before: 0, after: 0 },
                    children: [
                      new TextRun({
                        text: left ? String(left.count) : '',
                        font: FONT_FAMILY,
                        size: 18, // 9pt
                        color: left?.isOther ? COLOR_SUB : COLOR_INK,
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: gapW, type: WidthType.DXA },
                borders: NO_BORDERS,
                children: [new Paragraph({ spacing: { before: 0, after: 0 }, children: [] })],
              }),
              new TableCell({
                width: { size: rightPairLabelW, type: WidthType.DXA },
                borders: right
                  ? { top: NO_BORDER, left: NO_BORDER, right: NO_BORDER, bottom: itemBottom }
                  : NO_BORDERS,
                margins: { top: 75, bottom: 75, left: 0, right: 60 },
                children: [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [
                      new TextRun({
                        text: right ? right.label : '',
                        font: FONT_FAMILY,
                        size: 18, // 9pt
                        color: right?.isOther ? COLOR_MUTED : COLOR_BODY,
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: countColW, type: WidthType.DXA },
                borders: right
                  ? { top: NO_BORDER, left: NO_BORDER, right: NO_BORDER, bottom: itemBottom }
                  : NO_BORDERS,
                margins: { top: 75, bottom: 75, left: 40, right: 0 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    spacing: { before: 0, after: 0 },
                    children: [
                      new TextRun({
                        text: right ? String(right.count) : '',
                        font: FONT_FAMILY,
                        size: 18, // 9pt
                        color: right?.isOther ? COLOR_SUB : COLOR_INK,
                      }),
                    ],
                  }),
                ],
              }),
            ],
          })
        );
      }

      elements.push(
        new Table({
          width: { size: CONTENT_WIDTH, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          columnWidths: [labelColW, countColW, gapW, rightPairLabelW, countColW],
          borders: { ...NO_BORDERS, insideHorizontal: NO_BORDER, insideVertical: NO_BORDER },
          rows: tableRows,
        })
      );
    }

    if (rowIdx < report.rows.length - 1) {
      elements.push(new Paragraph({ spacing: { before: 0, after: 220 }, children: [] }));
    }
  });

  return elements;
}

export function buildPrincipalReportDocxDocument(
  report: MonthlyPrincipalReportData,
  todayIso = getTodayLocalDateString(),
  logoBytes?: Uint8Array | null
): Document {
  const footerLeftW = Math.round(CONTENT_WIDTH * 0.65);
  const footerRightW = CONTENT_WIDTH - footerLeftW;

  return new Document({
    title: `Health and Infirmary Log - ${report.monthLabel}`,
    subject: 'Monthly Infirmary Log',
    creator: SCHOOL_NAME,
    sections: [
      {
        properties: {
          page: {
            size: { width: A4_WIDTH, height: A4_HEIGHT },
            margin: {
              top: PAGE_MARGIN,
              bottom: PAGE_MARGIN,
              left: PAGE_MARGIN,
              right: PAGE_MARGIN,
              footer: 320,
            },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Table({
                width: { size: CONTENT_WIDTH, type: WidthType.DXA },
                layout: TableLayoutType.FIXED,
                columnWidths: [footerLeftW, footerRightW],
                borders: {
                  top: { style: BorderStyle.SINGLE, size: 4, color: COLOR_SOFT_RULE },
                  bottom: NO_BORDER,
                  left: NO_BORDER,
                  right: NO_BORDER,
                  insideHorizontal: NO_BORDER,
                  insideVertical: NO_BORDER,
                },
                rows: [
                  new TableRow({
                    children: [
                      new TableCell({
                        width: { size: footerLeftW, type: WidthType.DXA },
                        borders: NO_BORDERS,
                        margins: { top: 80, bottom: 0, left: 0, right: 80 },
                        children: [
                          new Paragraph({
                            spacing: { before: 0, after: 0 },
                            children: [
                              new TextRun({
                                text: `${SCHOOL_NAME} · Confidential Student Health Record`,
                                font: FONT_FAMILY,
                                size: 18, // 9pt (12px)
                                color: COLOR_MUTED,
                              }),
                            ],
                          }),
                        ],
                      }),
                      new TableCell({
                        width: { size: footerRightW, type: WidthType.DXA },
                        borders: NO_BORDERS,
                        margins: { top: 80, bottom: 0, left: 80, right: 0 },
                        children: [
                          new Paragraph({
                            alignment: AlignmentType.RIGHT,
                            spacing: { before: 0, after: 0 },
                            children: [
                              new TextRun({
                                text: 'Official Infirmary Record',
                                font: FONT_FAMILY,
                                size: 18, // 9pt (12px)
                                color: COLOR_MUTED,
                              }),
                            ],
                          }),
                        ],
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        },
        children: [
          buildLetterheadTable(todayIso, logoBytes),
          new Paragraph({ spacing: { before: 0, after: 320 }, children: [] }),
          buildTitleRow(report),
          new Paragraph({ spacing: { before: 0, after: 320 }, children: [] }),
          buildSummaryTable(report),
          new Paragraph({ spacing: { before: 0, after: 400 }, children: [] }),
          ...buildIllnessSectionElements(report),
        ],
      },
    ],
  });
}

export async function downloadPrincipalReportDocx(
  report: MonthlyPrincipalReportData,
  todayIso = getTodayLocalDateString()
): Promise<string> {
  const logoBytes = await fetchSchoolLogoBytes();
  const doc = buildPrincipalReportDocxDocument(report, todayIso, logoBytes);
  const blob = await Packer.toBlob(doc);
  const filename = getPrincipalReportDocxFilename(report);

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return filename;
}

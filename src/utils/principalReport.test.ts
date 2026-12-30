import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { Packer } from 'docx';
import type { NurseDatabase, OpdRecord, VisitRecord } from './nurseLogic.ts';
import {
  buildMonthlyPrincipalReportData,
  isOvernightAdmissionVisit,
  isVisitReferredToHospital,
} from './principalReport.ts';
import { buildPrintReportPdfDoc, getPrintReportPdfFilename } from './pdfExport.ts';
import {
  buildPrincipalReportDocxDocument,
  getPrincipalReportDocxFilename,
} from './principalReportDocx.ts';

function extractDocxXmlText(zipBuf: Buffer): string {
  // Parse ZIP local file headers to inflate word/document.xml
  let offset = 0;
  const xmlParts: string[] = [];
  while (offset + 30 <= zipBuf.length) {
    const sig = zipBuf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const method = zipBuf.readUInt16LE(offset + 8);
    const compSize = zipBuf.readUInt32LE(offset + 18);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);
    const name = zipBuf.subarray(offset + 30, offset + 30 + nameLen).toString('utf8');
    const dataStart = offset + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compSize;
    if (compSize > 0 && name.endsWith('.xml')) {
      const raw = zipBuf.subarray(dataStart, dataEnd);
      try {
        const inflated = method === 8 ? zlib.inflateRawSync(raw) : raw;
        xmlParts.push(inflated.toString('utf8'));
      } catch {
        // Skip entries using data descriptors
      }
    }
    if (compSize === 0) break;
    offset = dataEnd;
  }
  return xmlParts.join('\n');
}

function extractPdfText(buffer: ArrayBuffer): string {
  const bytes = Buffer.from(buffer);
  const latin = bytes.toString('latin1');
  const chunks: string[] = [latin];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m: RegExpExecArray | null;
  while ((m = streamRe.exec(latin)) !== null) {
    try {
      const inflated = zlib.inflateSync(Buffer.from(m[1], 'latin1'));
      chunks.push(inflated.toString('latin1'));
    } catch {
      // ignore non-deflate streams
    }
  }
  return chunks.join('\n');
}

function makeVisit(overrides: Partial<VisitRecord> & Pick<VisitRecord, 'visit_id' | 'visit_datetime' | 'reason'>): VisitRecord {
  return {
    student_id: 'stu-1',
    observations: '',
    action_taken: 'Rest and warm water given',
    medicine_status: 'none',
    medicine_name: 'None (No medicine given)',
    dosage: '',
    dosage_unit: '',
    route: '',
    administration_time: '',
    notes: '',
    recorded_by: 'Sister Meera',
    created_at: overrides.visit_datetime,
    ...overrides,
  };
}

function makeOpd(overrides: Partial<OpdRecord> & Pick<OpdRecord, 'opd_id' | 'referral_datetime' | 'hospital_or_clinic' | 'reason'>): OpdRecord {
  return {
    student_id: 'stu-1',
    status: 'Referred',
    created_at: overrides.referral_datetime,
    ...overrides,
  };
}

test('buildMonthlyPrincipalReportData calculates 3 exact rows, case breakdown, deltas, and referrals without double counting', () => {
  const db: NurseDatabase = {
    students: [],
    measurements: [],
    healthProfiles: [],
    visits: [
      // Current month: November 2026 (5 visits)
      makeVisit({ visit_id: 'v1', student_id: 's1', visit_datetime: '2026-11-02T09:30', reason: 'cold', medicine_status: 'given', medicine_name: 'Cetirizine' }),
      makeVisit({ visit_id: 'v2', student_id: 's2', visit_datetime: '2026-11-02T11:00', reason: 'Cold.', action_taken: 'Gave ORS and warm water' }),
      makeVisit({ visit_id: 'v3', student_id: 's3', visit_datetime: '2026-11-05T21:15', reason: 'High fever', action_taken: 'Kept overnight for observation in infirmary', medicine_status: 'given', medicine_name: 'Paracetamol' }),
      makeVisit({ visit_id: 'v4', student_id: 's4', visit_datetime: '2026-11-10T10:10', reason: 'Skin infection', action_taken: 'Referred to City Hospital OPD', notes: 'Parent informed' }),
      makeVisit({ visit_id: 'v5', student_id: 's5', visit_datetime: '2026-11-12T12:00', reason: 'Playground scrape', action_taken: 'Cleaned wound; dressing done. Not admitted.' }),

      // Previous month: October 2026 (2 visits, 1 overnight)
      makeVisit({ visit_id: 'p1', student_id: 's1', visit_datetime: '2026-10-08T10:00', reason: 'Cough' }),
      makeVisit({ visit_id: 'p2', student_id: 's2', visit_datetime: '2026-10-14T22:00', reason: 'Abdominal pain', action_taken: 'Overnight stay in infirmary' }),
    ],
    opdRecords: [
      // Matches s4 on 2026-11-10 -> should NOT double-count totalReferrals
      makeOpd({ opd_id: 'o1', student_id: 's4', referral_datetime: '2026-11-10T11:00', hospital_or_clinic: 'City Hospital', reason: 'Skin infection', status: 'Referred' }),
      // Separate external hospital visit in November
      makeOpd({ opd_id: 'o2', student_id: 's6', referral_datetime: '2026-11-18T14:20', hospital_or_clinic: 'District Hospital', reason: 'Ankle sprain', status: 'Returned' }),
      // Previous month external hospital visit
      makeOpd({ opd_id: 'op1', student_id: 's3', referral_datetime: '2026-10-05T13:00', hospital_or_clinic: 'City Hospital', reason: 'Fever', status: 'Returned' }),
    ],
  };

  const report = buildMonthlyPrincipalReportData(db, '2026-11');

  assert.equal(report.month, '2026-11');
  assert.equal(report.previousMonth, '2026-10');
  assert.equal(report.monthName, 'November');
  assert.equal(report.previousMonthName, 'October');
  assert.equal(report.rows.length, 3);

  // Row 1: Infirmary OPD Consultations
  const opdRow = report.rows[0];
  assert.equal(opdRow.parameter, 'Infirmary OPD Consultations');
  assert.equal(opdRow.currentCount, 5);
  assert.equal(opdRow.previousCount, 2);
  assert.equal(opdRow.deltaCount, 3);
  assert.equal(opdRow.deltaPercent, 150);
  assert.deepEqual(opdRow.cases[0], { label: 'Cold', count: 2 });
  assert.equal(opdRow.referralCount, 1);

  // Row 2: Overnight Infirmary Admissions (excludes "Not admitted.")
  const overnightRow = report.rows[1];
  assert.equal(overnightRow.parameter, 'Overnight Infirmary Admissions');
  assert.equal(overnightRow.currentCount, 1);
  assert.equal(overnightRow.previousCount, 1);
  assert.equal(overnightRow.deltaCount, 0);
  assert.deepEqual(overnightRow.cases, [{ label: 'High fever', count: 1 }]);

  // Row 3: Emergency External Hospital Visits
  const extRow = report.rows[2];
  assert.equal(extRow.parameter, 'Emergency External Hospital Visits');
  assert.equal(extRow.currentCount, 2);
  assert.equal(extRow.previousCount, 1);
  assert.ok(extRow.actionSummary.some((s) => s.includes('City Hospital')));
  assert.ok(extRow.actionSummary.some((s) => s.includes('District Hospital')));

  // Unique referrals: s4|2026-11-10 (deduped) + s6|2026-11-18 = 2
  assert.equal(report.totals.totalReferrals, 2);
  assert.equal(report.totals.medicineGivenVisits, 2);
  assert.equal(report.totals.uniqueStudentsSeen, 6);
  assert.equal(report.peakDay?.date, '2026-11-02');
  assert.equal(report.peakDay?.count, 2);
});

test('buildMonthlyPrincipalReportData wraps January to previous year December and handles empty months cleanly', () => {
  const emptyDb: NurseDatabase = {
    students: [],
    visits: [],
    measurements: [],
    healthProfiles: [],
  };

  const report = buildMonthlyPrincipalReportData(emptyDb, '2026-01');
  assert.equal(report.previousMonth, '2025-12');
  assert.equal(report.previousMonthName, 'December');
  assert.equal(report.previousMonthLabel, 'December 2025');
  assert.equal(report.totals.opdConsultations, 0);
  assert.equal(report.rows[0].deltaPercent, null);
  assert.equal(report.rows[0].cases.length, 0);
  assert.equal(report.peakDay, null);
  assert.ok(report.summaryObservations[0].includes('No infirmary visits'));
});

test('overnight and referral classifiers respect negations', () => {
  const notAdmitted = makeVisit({
    visit_id: 'n1',
    visit_datetime: '2026-11-01T10:00',
    reason: 'Fever',
    action_taken: 'Paracetamol given; not admitted, sent back to class. No referral needed.',
  });
  assert.equal(isOvernightAdmissionVisit(notAdmitted), false);
  assert.equal(isVisitReferredToHospital(notAdmitted), false);

  const admitted = makeVisit({
    visit_id: 'n2',
    visit_datetime: '2026-11-01T21:00',
    reason: 'Asthma attack',
    action_taken: 'Admitted overnight in infirmary; referred to hospital if wheezing persists.',
  });
  assert.equal(isOvernightAdmissionVisit(admitted), true);
  assert.equal(isVisitReferredToHospital(admitted), true);
});

test('buildPrintReportPdfDoc generates Health and Infirmary Log PDF with no sign-offs and no word signature', () => {
  const db: NurseDatabase = {
    students: [],
    measurements: [],
    healthProfiles: [],
    visits: [
      makeVisit({ visit_id: 'v1', student_id: 's1', visit_datetime: '2026-11-03T10:00', reason: 'Cold' }),
      makeVisit({ visit_id: 'v2', student_id: 's2', visit_datetime: '2026-11-04T10:00', reason: 'Cough' }),
    ],
    opdRecords: [],
  };
  const report = buildMonthlyPrincipalReportData(db, '2026-11');
  const config = {
    type: 'monthly-principal-report' as const,
    report,
    staffName: 'Sister Kavita Nair, RN',
  };

  assert.equal(getPrintReportPdfFilename(config), 'Health-and-Infirmary-Log-2026-11.pdf');

  const { doc } = buildPrintReportPdfDoc(config, 'Sister Kavita Nair, RN', '2026-11-30');
  const text = extractPdfText(doc.output('arraybuffer'));
  assert.ok(text.includes('Health and Infirmary Log'));
  assert.ok(text.includes('Infirmary OPD'));
  assert.ok(text.includes('Consultations'));
  assert.ok(text.includes('Overnight Infirmary'));
  assert.ok(text.includes('Admissions'));
  assert.ok(text.includes('Emergency External'));
  assert.ok(text.includes('Hospital Visits'));
  assert.equal(text.includes('Nurse'), false);
  assert.equal(text.includes('Bursar'), false);
  assert.equal(text.includes('Principal'), false);
  assert.equal(/signature/i.test(text), false);
});

test('buildPrincipalReportDocxDocument generates a valid .docx Word file with no sign-offs and no word signature', async () => {
  const db: NurseDatabase = {
    students: [],
    measurements: [],
    healthProfiles: [],
    visits: [
      makeVisit({ visit_id: 'v1', student_id: 's1', visit_datetime: '2026-11-03T10:00', reason: 'Cold' }),
      makeVisit({ visit_id: 'v2', student_id: 's2', visit_datetime: '2026-11-04T10:00', reason: 'Cough' }),
      makeVisit({ visit_id: 'v3', student_id: 's3', visit_datetime: '2026-11-06T21:00', reason: 'Fever', action_taken: 'Kept overnight in infirmary' }),
    ],
    opdRecords: [],
  };
  const report = buildMonthlyPrincipalReportData(db, '2026-11');
  assert.equal(getPrincipalReportDocxFilename(report), 'Health-and-Infirmary-Log-2026-11.docx');

  const doc = buildPrincipalReportDocxDocument(report, '2026-11-30', null);
  const buf = await Packer.toBuffer(doc);
  assert.ok(buf.byteLength > 1000);
  // ZIP magic bytes "PK"
  assert.equal(buf[0], 0x50);
  assert.equal(buf[1], 0x4b);

  const xml = extractDocxXmlText(buf);
  assert.ok(xml.includes('Health and Infirmary Log'));
  assert.ok(xml.includes('November 2026'));
  assert.ok(xml.includes('Infirmary OPD Consultations'));
  assert.ok(xml.includes('Overnight Infirmary Admissions'));
  assert.ok(xml.includes('Emergency External Hospital Visits'));
  assert.ok(xml.includes('Common Illnesses / Cases Reported'));
  assert.ok(xml.includes('Cold'));
  assert.ok(xml.includes('Cough'));
  assert.equal(xml.includes('Nurse'), false);
  assert.equal(xml.includes('Bursar'), false);
  assert.equal(xml.includes('Principal'), false);
  assert.equal(/signature/i.test(xml), false);
});

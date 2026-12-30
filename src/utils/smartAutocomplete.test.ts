import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSmartAutocompleteIndex,
  computeSimilarSpellingScore,
  querySmartSuggestions,
} from './smartAutocomplete';
import { DEFAULT_INFIRMARY_SETTINGS, type NurseDatabase } from './nurseLogic';

function createSampleDb(): NurseDatabase {
  return {
    students: [],
    classes: ['Sparkle'],
    users: [
      {
        username: 'secret_admin_login',
        password: 'SuperSecretPassword999!',
        role: 'admin',
        display_name: 'Secret Login Account',
      },
      {
        username: 'nurse_private_user',
        password: 'AnotherPassword123',
        role: 'nurse',
      },
    ],
    medicines: [
      {
        medicine_id: 'MED-001',
        name: 'Calamine Lotion',
        category: 'Antiseptic / Topical',
        form_strength: '100ml Bottle',
        unit: 'bottles',
        batch_number: 'B12',
        expiry_date: '2027-06-01',
        current_stock: 12,
        min_stock_alert: 3,
        notes: 'Shelf A2 top rack',
        updated_at: '2026-11-28T10:00:00Z',
      },
      {
        medicine_id: 'MED-002',
        name: 'Paracetamol Syrup',
        category: 'Analgesic / Antipyretic',
        form_strength: '60ml',
        unit: 'bottles',
        batch_number: 'P88',
        expiry_date: '2027-08-01',
        current_stock: 8,
        min_stock_alert: 2,
        updated_at: '2026-11-27T10:00:00Z',
      },
    ],
    items: [
      {
        item_id: 'ITM-001',
        name: 'Sterile Gauze Roll',
        category: 'First Aid & Dressings',
        unit: 'rolls',
        current_stock: 20,
        min_stock_alert: 5,
        notes: 'Cabinet B',
        updated_at: '2026-11-28T09:00:00Z',
      },
    ],
    visits: [
      {
        visit_id: 'VIS-001',
        student_id: 'STU-001',
        visit_datetime: '2026-11-28T11:30',
        reason: 'Mild itchiness on forearm',
        observations: 'Afebrile, mild red rash',
        action_taken: 'Applied soothing lotion and advised rest',
        medicine_status: 'given',
        medicine_name: 'calamine lotion',
        dosage: '1',
        dosage_unit: 'application',
        route: 'Topical / Cutaneous',
        administration_time: '11:35',
        notes: 'Monitor after lunch',
        recorded_by: 'Sister Kavita',
        created_at: '2026-11-28T11:35:00Z',
      },
      {
        visit_id: 'VIS-002',
        student_id: 'STU-002',
        visit_datetime: '2026-11-28T12:00',
        reason: 'Playground bump',
        observations: 'No swelling',
        action_taken: 'Ice pack',
        medicine_status: 'none',
        medicine_name: 'None (No medicine given)',
        dosage: '',
        dosage_unit: '',
        route: '',
        administration_time: '',
        notes: 'NA',
        recorded_by: 'Sister Kavita',
        created_at: '2026-11-28T12:00:00Z',
      },
    ],
    measurements: [
      {
        measurement_id: 'M-001',
        student_id: 'STU-001',
        measurement_date: '2026-11-20',
        height_cm: 145,
        weight_kg: 38,
        skin_problem: 'Dry patches on elbow',
        notes: 'Healthy appetite',
        updated_at: '2026-11-20T09:00:00Z',
      },
    ],
    healthProfiles: [
      {
        health_record_id: 'H-001',
        student_id: 'STU-001',
        condition_or_note: 'Peanut allergy (carry EpiPen)',
        status: 'Active',
        date_recorded: '2026-06-01',
        last_reviewed: '2026-11-01',
      },
    ],
    doctorVisits: [
      {
        doctor_visit_id: 'DOC-001',
        visit_date: '2026-11-25',
        doctor_name: 'Dr. Ananya Kulkarni',
        specialization: 'Pediatrician',
        campus_notes: 'Reviewed winter cold cases',
        created_at: '2026-11-25T10:00:00Z',
      },
    ],
    doctorVisitCases: [],
    opdRecords: [
      {
        opd_id: 'OPD-001',
        student_id: 'STU-001',
        referral_datetime: '2026-11-26T14:00',
        hospital_or_clinic: 'Sahyadri Multi-Specialty Hospital',
        doctor_name: 'Dr. Mehta',
        reason: 'Wrist X-ray check',
        escort_or_parent: 'Hostel Warden Mr. Patil',
        status: 'Returned',
        created_at: '2026-11-26T14:00:00Z',
      },
    ],
    medicalCamps: [],
    campScreenings: [],
    annualCheckups: [],
    menstrualLogs: [],
    medicalReports: [],
    bills: [
      {
        bill_id: 'BILL-001',
        bill_number: 'INV-101',
        vendor_name: 'Apollo Pharmacy Camp Road',
        bill_date: '2026-11-21',
        category: 'Medicines',
        total_amount: 1450,
        notes: 'Monthly infirmary medicine refill',
        created_at: '2026-11-21T16:00:00Z',
      },
    ],
    stockTransactions: [],
    settings: DEFAULT_INFIRMARY_SETTINGS,
  };
}

test('smartAutocomplete strictly excludes user accounts, usernames, and passwords', () => {
  const db = createSampleDb();
  const index = buildSmartAutocompleteIndex(db);

  const allTexts = index.map((e) => e.text.toLowerCase());
  assert.equal(allTexts.some((t) => t.includes('secret_admin_login')), false);
  assert.equal(allTexts.some((t) => t.includes('supersecretpassword')), false);
  assert.equal(allTexts.some((t) => t.includes('nurse_private_user')), false);
  assert.equal(allTexts.some((t) => t.includes('anotherpassword')), false);

  const res = querySmartSuggestions(index, 'secret', 'any');
  assert.equal(res.suggestions.length, 0);
  assert.equal(res.ghostCompletion, null);
});

test('smartAutocomplete produces inline ghost suffix and ranks inventory/visit medicines first', () => {
  const db = createSampleDb();
  const index = buildSmartAutocompleteIndex(db);

  const res = querySmartSuggestions(index, 'cal', 'medicine');
  assert.ok(res.suggestions.length > 0);
  assert.equal(res.suggestions[0].text, 'Calamine Lotion');
  assert.equal(res.suggestions[0].source, 'Stock');
  assert.equal(res.ghostCompletion, 'Calamine Lotion');
  assert.equal(res.ghostSuffix, 'amine Lotion');
});

test('smartAutocomplete deduplicates case-insensitively and preserves clean capitalization', () => {
  const db = createSampleDb();
  const index = buildSmartAutocompleteIndex(db);

  const matches = index.filter((e) => e.normalized === 'calamine lotion');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].text, 'Calamine Lotion');
  assert.ok(matches[0].count >= 2);
});

test('smartAutocomplete filters out placeholder strings like None (No medicine given) and NA', () => {
  const db = createSampleDb();
  const index = buildSmartAutocompleteIndex(db);

  assert.equal(index.some((e) => e.normalized === 'none (no medicine given)'), false);
  assert.equal(index.some((e) => e.normalized === 'na'), false);
});

test('smartAutocomplete supports cross-app suggestions from doctors, hospitals, vendors, and supplies', () => {
  const db = createSampleDb();
  const index = buildSmartAutocompleteIndex(db);

  const docRes = querySmartSuggestions(index, 'Dr. An', 'doctor');
  assert.equal(docRes.ghostCompletion, 'Dr. Ananya Kulkarni');
  assert.equal(docRes.ghostSuffix, 'anya Kulkarni');

  const vendorRes = querySmartSuggestions(index, 'apol', 'vendor');
  assert.equal(vendorRes.ghostCompletion, 'Apollo Pharmacy Camp Road');

  const hospRes = querySmartSuggestions(index, 'sahya', 'hospital');
  assert.equal(hospRes.ghostCompletion, 'Sahyadri Multi-Specialty Hospital');

  // Cross-app fallback when typing >= 2 chars in a different domain
  const crossRes = querySmartSuggestions(index, 'sahya', 'notes');
  assert.equal(
    crossRes.suggestions.some((s) => s.text === 'Sahyadri Multi-Specialty Hospital'),
    true
  );
});

test('smartAutocomplete hides ghost text once typed value already matches full entry', () => {
  const db = createSampleDb();
  const index = buildSmartAutocompleteIndex(db);

  const exact = querySmartSuggestions(index, 'Calamine Lotion', 'medicine');
  assert.equal(exact.suggestions.some((s) => s.text === 'Calamine Lotion'), false);
});

test('computeSimilarSpellingScore matches typos and compound words while rejecting unrelated short words', () => {
  assert.ok(computeSimilarSpellingScore('chiken', 'Chickenpox') > 0);
  assert.ok(computeSimilarSpellingScore('parcetamol', 'Paracetamol Syrup') > 0);
  assert.ok(computeSimilarSpellingScore('stomachache', 'Stomach Ache') > 0);
  assert.ok(computeSimilarSpellingScore('tset', 'test') > 0);
  assert.ok(computeSimilarSpellingScore('etst', 'test') > 0);
  assert.ok(computeSimilarSpellingScore('dmeo', 'demo') > 0);
  assert.ok(computeSimilarSpellingScore('pne', 'Pen') > 0);
  assert.ok(computeSimilarSpellingScore('mrker', 'Marker') > 0);
  assert.ok(computeSimilarSpellingScore('statnery', 'Stationery') > 0);
  assert.equal(computeSimilarSpellingScore('secret', 'sachets'), 0);
  assert.equal(computeSimilarSpellingScore('cat', 'dog'), 0);

  const db = createSampleDb();
  const index = buildSmartAutocompleteIndex(db);

  const typoMed = querySmartSuggestions(index, 'parcetamol', 'medicine');
  assert.equal(
    typoMed.suggestions.some((s) => s.text.includes('Paracetamol')),
    true
  );

  const typoReason = querySmartSuggestions(index, 'chiken', 'reason');
  assert.equal(
    typoReason.suggestions.some((s) => s.text === 'Chickenpox'),
    true
  );

  const emptyFocus = querySmartSuggestions(index, '', 'reason', {
    showOnEmpty: true,
    localSuggestions: ['Cold', 'Cough'],
  });
  assert.ok(emptyFocus.suggestions.length >= 2);
  assert.equal(emptyFocus.suggestions.some((s) => s.text === 'Cold'), true);
});


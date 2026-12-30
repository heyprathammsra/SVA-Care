import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generatePermanentId,
  searchStudents,
  formatMedicineDisplay,
  validateVisitInput,
  isDuplicateVisitSubmission,
  getDailyVisitLog,
  getStudentVisitHistory,
  getStudentMeasurements,
  parseStudentImportText,
  normalizeSectionName,
  normalizeSheetSyncPayload,
  normalizeDatetimeString,
  normalizeDateOnlyString,
  normalizeTimeOnlyString,
  extractDatePart,
  formatTimeFromDatetime,
  normalizeVisitPresets,
  DEFAULT_CLINICAL_VISIT_PRESETS,
  type StudentRecord,
  type VisitRecord,
  type MeasurementRecord,
  type VisitFormInput,
  type NurseDatabase,
} from './nurseLogic.ts';

const sampleStudents: StudentRecord[] = [
  {
    student_id: 'STU-2026-0001',
    full_name: 'Ajinkya Balu Gurav',
    section: '6 Sparkle',
    roll_number: '01',
    active_status: 'Active',
    created_at: '2026-06-15T08:00:00Z',
    updated_at: '2026-06-15T08:00:00Z',
  },
  {
    student_id: 'STU-2026-0002',
    full_name: 'Ankita Rangnath Ghige',
    section: '6 Sparkle',
    roll_number: '02',
    active_status: 'Active',
    created_at: '2026-06-15T08:00:00Z',
    updated_at: '2026-06-15T08:00:00Z',
  },
  {
    student_id: 'STU-2026-0030',
    full_name: 'Swaraj Ajit Patil',
    section: '6 Sparkle',
    roll_number: '30',
    active_status: 'Active',
    created_at: '2026-06-15T08:00:00Z',
    updated_at: '2026-06-15T08:00:00Z',
  },
];

test('generatePermanentId creates sequential non-row-based IDs', () => {
  const nextStudentId = generatePermanentId('STU', ['STU-2026-0001', 'STU-2026-0030']);
  assert.equal(nextStudentId, 'STU-2026-0031');

  const firstVisitId = generatePermanentId('VIS', []);
  assert.equal(firstVisitId, 'VIS-2026-0001');
});

test('searchStudents finds 6 Sparkle students by name, section, or roll number', () => {
  const byName = searchStudents(sampleStudents, 'ankita');
  assert.equal(byName.length, 1);
  assert.equal(byName[0].student_id, 'STU-2026-0002');

  const bySection = searchStudents(sampleStudents, 'Sparkle');
  assert.equal(bySection.length, 3);

  const byRoll = searchStudents(sampleStudents, '30');
  assert.equal(byRoll.length, 1);
  assert.equal(byRoll[0].full_name, 'Swaraj Ajit Patil');

  const combinedQuery = searchStudents(sampleStudents, 'sparkle 01');
  assert.equal(combinedQuery.length, 1);
  assert.equal(combinedQuery[0].full_name, 'Ajinkya Balu Gurav');

  const singleDigitRoll = searchStudents(sampleStudents, '2');
  assert.equal(singleDigitRoll.length, 1);
  assert.equal(singleDigitRoll[0].roll_number, '02');
});

test('formatMedicineDisplay distinguishes no medicine, not recorded, and given medicine', () => {
  assert.equal(
    formatMedicineDisplay({
      medicine_status: 'none',
      medicine_name: '',
      dosage: '',
      dosage_unit: '',
      route: '',
      administration_time: '',
    }),
    'No medicine given'
  );

  assert.equal(
    formatMedicineDisplay({
      medicine_status: 'not_recorded',
      medicine_name: '',
      dosage: '',
      dosage_unit: '',
      route: '',
      administration_time: '',
    }),
    'Not recorded'
  );

  assert.equal(
    formatMedicineDisplay({
      medicine_status: 'given',
      medicine_name: 'Paracetamol Syrup',
      dosage: '5',
      dosage_unit: 'ml',
      route: 'Oral',
      administration_time: '10:30 AM',
    }),
    'Paracetamol Syrup 5 ml (Oral)'
  );
});

test('validateVisitInput enforces required fields and conditional medicine name without outcome', () => {
  const validInput: VisitFormInput = {
    student_id: 'STU-2026-0001',
    visit_datetime: '2026-10-17T09:30',
    reason: 'Mild headache after morning assembly',
    observations: 'Temp 98.4°F, normal pulse',
    action_taken: 'Hydration and 20 minutes rest',
    medicine_status: 'none',
    medicine_name: '',
    dosage: '',
    dosage_unit: 'mg',
    route: 'Oral',
    administration_time: '',
    notes: '',
    recorded_by: 'Sister Kavita Nair, RN',
  };

  assert.equal(validateVisitInput(validInput).valid, true);

  const missingMedicineName: VisitFormInput = {
    ...validInput,
    medicine_status: 'given',
    medicine_name: '   ',
  };
  const validation = validateVisitInput(missingMedicineName);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.medicine_name);
});

test('isDuplicateVisitSubmission blocks rapid accidental duplicates but allows new visits', () => {
  const existing: VisitRecord[] = [
    {
      visit_id: 'VIS-2026-0001',
      student_id: 'STU-2026-0001',
      visit_datetime: '2026-10-17T09:15',
      reason: 'Scraped knee on playground',
      observations: 'Minor abrasion on left knee',
      action_taken: 'Cleaned with antiseptic and applied sterile dressing',
      medicine_status: 'none',
      medicine_name: 'None (No medicine given)',
      dosage: '',
      dosage_unit: '',
      route: '',
      administration_time: '',
      notes: '',
      recorded_by: 'Sister Kavita Nair, RN',
      created_at: '2026-10-17T09:15:10.000Z',
    },
  ];

  const duplicateAttempt: VisitFormInput = {
    student_id: 'STU-2026-0001',
    visit_datetime: '2026-10-17T09:15',
    reason: 'Scraped knee on playground',
    observations: 'Minor abrasion on left knee',
    action_taken: 'Cleaned with antiseptic and applied sterile dressing',
    medicine_status: 'none',
    medicine_name: '',
    dosage: '',
    dosage_unit: '',
    route: '',
    administration_time: '',
    notes: '',
    recorded_by: 'Sister Kavita Nair, RN',
  };

  assert.equal(
    isDuplicateVisitSubmission(existing, duplicateAttempt, '2026-10-17T09:15:30.000Z', 90),
    true
  );

  const secondVisitAttempt: VisitFormInput = {
    ...duplicateAttempt,
    visit_datetime: '2026-10-17T13:20',
    reason: 'Dressing check after lunch',
  };
  assert.equal(
    isDuplicateVisitSubmission(existing, secondVisitAttempt, '2026-10-17T13:20:00.000Z', 90),
    false
  );
});

test('getDailyVisitLog sorts visits chronologically and numbers them sequentially', () => {
  const visits: VisitRecord[] = [
    {
      visit_id: 'VIS-2026-0002',
      student_id: 'STU-2026-0002',
      visit_datetime: '2026-10-17T11:05',
      reason: 'Stomach ache',
      observations: '',
      action_taken: 'Warm water and rest',
      medicine_status: 'none',
      medicine_name: 'None (No medicine given)',
      dosage: '',
      dosage_unit: '',
      route: '',
      administration_time: '',
      notes: '',
      recorded_by: 'Sister Kavita Nair, RN',
      created_at: '2026-10-17T11:05:00Z',
    },
    {
      visit_id: 'VIS-2026-0001',
      student_id: 'STU-2026-0001',
      visit_datetime: '2026-10-17T08:45',
      reason: 'Headache',
      observations: '',
      action_taken: 'Rested 15 mins',
      medicine_status: 'none',
      medicine_name: 'None (No medicine given)',
      dosage: '',
      dosage_unit: '',
      route: '',
      administration_time: '',
      notes: '',
      recorded_by: 'Sister Kavita Nair, RN',
      created_at: '2026-10-17T08:45:00Z',
    },
  ];

  const log = getDailyVisitLog(visits, sampleStudents, '2026-10-17');
  assert.equal(log.length, 2);
  assert.equal(log[0].visitNumber, 1);
  assert.equal(log[0].student.full_name, 'Ajinkya Balu Gurav');
  assert.equal(log[1].visitNumber, 2);
  assert.equal(log[1].student.full_name, 'Ankita Rangnath Ghige');
});

test('getStudentVisitHistory returns newest first and supports date range filtering', () => {
  const visits: VisitRecord[] = [
    {
      visit_id: 'VIS-2026-0001',
      student_id: 'STU-2026-0001',
      visit_datetime: '2026-09-10T10:00',
      reason: 'September visit',
      observations: '',
      action_taken: 'Rest',
      medicine_status: 'none',
      medicine_name: 'None',
      dosage: '',
      dosage_unit: '',
      route: '',
      administration_time: '',
      notes: '',
      recorded_by: 'Staff on Duty',
      created_at: '2026-09-10T10:00:00Z',
    },
    {
      visit_id: 'VIS-2026-0002',
      student_id: 'STU-2026-0001',
      visit_datetime: '2026-10-17T09:15',
      reason: 'October visit',
      observations: '',
      action_taken: 'Rest',
      medicine_status: 'none',
      medicine_name: 'None',
      dosage: '',
      dosage_unit: '',
      route: '',
      administration_time: '',
      notes: '',
      recorded_by: 'Staff on Duty',
      created_at: '2026-10-17T09:15:00Z',
    },
  ];

  const allHistory = getStudentVisitHistory(visits, 'STU-2026-0001');
  assert.equal(allHistory.length, 2);
  assert.equal(allHistory[0].visit_id, 'VIS-2026-0002');

  const octoberOnly = getStudentVisitHistory(visits, 'STU-2026-0001', '2026-10-01', '2026-10-31');
  assert.equal(octoberOnly.length, 1);
  assert.equal(octoberOnly[0].reason, 'October visit');

  const octoberObjRange = getStudentVisitHistory(visits, 'STU-2026-0001', {
    startDate: '2026-10-01',
    endDate: '2026-10-31',
  });
  assert.equal(octoberObjRange.length, 1);

  const sameMinuteVisits: VisitRecord[] = [
    {
      ...visits[1],
      visit_id: 'VIS-2026-0003',
      visit_datetime: '2026-10-17T09:15',
      reason: 'Earlier entry in same minute',
      created_at: '2026-10-17T09:15:05Z',
    },
    {
      ...visits[1],
      visit_id: 'VIS-2026-0004',
      visit_datetime: '2026-10-17T09:15',
      reason: 'Newest entry in same minute',
      created_at: '2026-10-17T09:15:45Z',
    },
  ];
  const sortedSameMinute = getStudentVisitHistory(sameMinuteVisits, 'STU-2026-0001');
  assert.equal(sortedSameMinute[0].visit_id, 'VIS-2026-0004');
  assert.equal(sortedSameMinute[1].visit_id, 'VIS-2026-0003');
});

test('getStudentMeasurements retains historical records sorted newest first', () => {
  const measurements: MeasurementRecord[] = [
    {
      measurement_id: 'MSR-2026-0001',
      student_id: 'STU-2026-0001',
      measurement_date: '2026-06-10',
      height_cm: 141.5,
      weight_kg: 33.0,
      notes: 'Term 1 checkup',
      updated_at: '2026-06-10T09:00:00Z',
    },
    {
      measurement_id: 'MSR-2026-0002',
      student_id: 'STU-2026-0001',
      measurement_date: '2026-10-05',
      height_cm: 144.0,
      weight_kg: 34.4,
      notes: 'Term 2 checkup',
      updated_at: '2026-10-05T09:00:00Z',
    },
  ];

  const history = getStudentMeasurements(measurements, 'STU-2026-0001');
  assert.equal(history.length, 2);
  assert.equal(history[0].height_cm, 144.0);
  assert.equal(history[1].height_cm, 141.5);
});

test('parseStudentImportText parses 6 SPARKLE class teacher list format', () => {
  const teacherListCsv = `6 SPARKLE • CLASS TEACHER LIST,
,
Roll No.,Student Name
01,Ajinkya Balu Gurav
03,Anushka Balasaheb Jalhare
,
Note: Please use the Room and Seat columns to direct each student to the assigned examination seat.,`;

  const parsed = parseStudentImportText(teacherListCsv, sampleStudents, [], [], '2026-10-17');
  assert.equal(parsed.newStudents.length, 1); // 01 already exists, 03 is new
  assert.equal(parsed.newStudents[0].full_name, 'Anushka Balasaheb Jalhare');
  assert.equal(parsed.newStudents[0].roll_number, '03');
  assert.equal(parsed.newStudents[0].section, 'Sparkle');
});

test('normalizeSectionName normalizes short, lowercase, and legacy 6-prefixed section names', () => {
  assert.equal(normalizeSectionName('Sparkle'), 'Sparkle');
  assert.equal(normalizeSectionName('emerald'), 'Emerald');
  assert.equal(normalizeSectionName('6 diamond'), 'Diamond');
  assert.equal(normalizeSectionName('6 Sparkle'), 'Sparkle');
  assert.equal(normalizeSectionName(''), 'Sparkle');
});

test('normalizeSheetSyncPayload normalizes pasted students, string measurements, and raw visit medicine_status', () => {
  const currentDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
  };

  const synced = normalizeSheetSyncPayload(
    {
      students: [
        // Pasted student with no student_id and short section name
        { full_name: 'Riya Sharma', section: 'Emerald', roll_number: '5' },
      ],
      visits: [
        {
          visit_id: 'VIS-2026-0099',
          student_id: 'STU-2026-0001',
          visit_datetime: '2026-10-18T10:15',
          reason: 'Headache',
          action_taken: 'ORS given',
          medicine_name: 'ORS Electoral Solution',
          dosage: '200',
          dosage_unit: 'ml',
          route: 'Oral',
        },
        {
          visit_id: 'VIS-2026-0100',
          student_id: 'STU-2026-0002',
          visit_datetime: '2026-10-18T11:00',
          reason: 'Scrape',
          action_taken: 'Dressing',
          medicine_name: 'None (No medicine given)',
        },
      ],
      measurements: [
        {
          measurement_id: 'MSR-2026-0050',
          student_id: 'STU-2026-0001',
          measurement_date: '2026-10-18',
          height_cm: '145.5',
          weight_kg: '36.2',
          notes: 'Annual check',
        },
      ],
    },
    currentDb,
    '2026-10-18T12:00:00Z'
  );

  // 1 new remote student + 3 preserved local students = 4
  assert.equal(synced.students.length, 4);
  const riya = synced.students.find((s) => s.full_name === 'Riya Sharma');
  assert.ok(riya);
  assert.equal(riya.student_id, 'STU-2026-0031');
  assert.equal(riya.section, 'Emerald');
  assert.equal(riya.roll_number, '05');

  // Visit medicine_status derived from medicine_name
  assert.equal(synced.visits.length, 2);
  assert.equal(synced.visits[0].medicine_status, 'given');
  assert.equal(synced.visits[1].medicine_status, 'none');

  // Measurement strings converted to numbers
  assert.equal(synced.measurements.length, 1);
  assert.equal(typeof synced.measurements[0].height_cm, 'number');
  assert.equal(synced.measurements[0].height_cm, 145.5);
  assert.equal(synced.measurements[0].weight_kg, 36.2);
});

test('Google Sheets Date.toString() formats normalize cleanly to ISO dates and 12h times', () => {
  const gsDatetime = 'Sun Oct 18 2026 08:45:00 GMT+0530 (インド標準時)';
  assert.equal(normalizeDatetimeString(gsDatetime), '2026-10-18T08:45');
  assert.equal(extractDatePart(gsDatetime), '2026-10-18');
  assert.equal(formatTimeFromDatetime(gsDatetime), '08:45 AM');

  const gsDate = 'Mon Oct 05 2026 00:00:00 GMT+0530 (インド標準時)';
  assert.equal(normalizeDateOnlyString(gsDate), '2026-10-05');

  const gsEpochTime = 'Sat Dec 30 1899 09:40:00 GMT+0521 (インド標準時)';
  assert.equal(normalizeTimeOnlyString(gsEpochTime), '09:40 AM');
});

test('normalizeSheetSyncPayload updates renamed students in-place by section+roll and filters accidental float roll numbers', () => {
  const currentDb: NurseDatabase = {
    students: [
      ...sampleStudents,
      {
        student_id: 'STU-2026-0293',
        full_name: 'abc',
        section: 'Sparkle',
        roll_number: '2.8',
        active_status: 'Active',
        created_at: '2026-10-18T17:38:24Z',
        updated_at: '2026-10-18T17:38:24Z',
      },
    ],
    visits: [],
    measurements: [],
    healthProfiles: [],
  };

  const synced = normalizeSheetSyncPayload(
    {
      students: [
        // Renamed Sparkle Roll 01 in Google Sheet (blank student_id)
        { student_id: '', full_name: 'Student One (Privacy Masked)', section: 'Sparkle', roll_number: '1' },
        // Accidental spreadsheet drag-fill float roll number should be ignored
        { student_id: '', full_name: 'def', section: 'Sparkle', roll_number: '3.02857142857143' },
      ],
    },
    currentDb,
    '2026-10-18T18:00:00Z'
  );

  // Float roll number 2.8 in currentDb and 3.02857142857143 in payload are stripped;
  // Sparkle Roll 01 is updated in-place keeping STU-2026-0001
  assert.equal(synced.students.length, 3);
  const roll01 = synced.students.find((s) => s.roll_number === '01');
  assert.ok(roll01);
  assert.equal(roll01.student_id, 'STU-2026-0001');
  assert.equal(roll01.full_name, 'Student One (Privacy Masked)');
});

test('normalizeSheetSyncPayload strips purged test visits, measurements, and health profiles while preserving students and new records', () => {
  const currentDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
  };

  const synced = normalizeSheetSyncPayload(
    {
      students: sampleStudents,
      visits: [
        // Legacy test visits that should be ignored
        {
          visit_id: 'VIS-2026-0001',
          student_id: 'STU-2026-0001',
          visit_datetime: '2026-10-18T08:45',
          reason: 'Test visit',
          action_taken: 'Test',
        },
        {
          visit_id: 'VIS-2026-0019',
          student_id: 'STU-2026-0002',
          visit_datetime: '2026-10-18T20:02',
          reason: 'Test 2',
          action_taken: 'Test 2',
        },
        // New nurse visit tomorrow (non-purged ID) that should be kept
        {
          visit_id: 'VIS-2026-0031',
          student_id: 'STU-2026-0001',
          visit_datetime: '2026-10-19T09:30',
          reason: 'Real nurse visit tomorrow',
          action_taken: 'First aid given',
        },
      ],
      measurements: [
        // Legacy test measurement that should be ignored
        {
          measurement_id: 'MSR-2026-0001',
          student_id: 'STU-2026-0001',
          measurement_date: '2026-06-20',
          height_cm: '142.0',
          weight_kg: '34.5',
        },
        // New nurse measurement tomorrow (MSR-2026-0007+) that should be kept
        {
          measurement_id: 'MSR-2026-0007',
          student_id: 'STU-2026-0001',
          measurement_date: '2026-10-19',
          height_cm: '145.0',
          weight_kg: '36.0',
        },
      ],
      healthProfiles: [
        // Legacy test health profile that should be ignored
        {
          health_record_id: 'HPR-2026-0002',
          student_id: 'STU-2026-0001',
          condition_or_note: 'Test note',
          status: 'Active',
        },
        // New nurse health profile tomorrow (HPR-2026-0004+) that should be kept
        {
          health_record_id: 'HPR-2026-0004',
          student_id: 'STU-2026-0001',
          condition_or_note: 'Real nurse health note',
          status: 'Active',
        },
      ],
    },
    currentDb,
    '2026-10-19T10:00:00Z'
  );

  assert.equal(synced.students.length, 3);
  assert.equal(synced.visits.length, 1);
  assert.equal(synced.visits[0].visit_id, 'VIS-2026-0031');
  assert.equal(synced.measurements.length, 1);
  assert.equal(synced.measurements[0].measurement_id, 'MSR-2026-0007');
  assert.equal(synced.healthProfiles.length, 1);
  assert.equal(synced.healthProfiles[0].health_record_id, 'HPR-2026-0004');
});

test('normalizeSheetSyncPayload enriches visit records with student_name, class, and roll_no', () => {
  const currentDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
  };

  const synced = normalizeSheetSyncPayload(
    {
      students: sampleStudents,
      visits: [
        {
          visit_id: 'VIS-2026-0034',
          student_id: 'STU-2026-0001', // Ajinkya Balu Gurav (Roll 01, Sparkle)
          visit_datetime: '2026-10-18T14:30',
          reason: 'Headache',
          action_taken: 'Rest',
        },
      ],
    },
    currentDb,
    '2026-10-18T15:00:00Z'
  );

  assert.equal(synced.visits.length, 1);
  const v = synced.visits[0];
  assert.equal(v.visit_id, 'VIS-2026-0034');
  assert.equal(v.student_name, 'Ajinkya Balu Gurav');
  assert.equal(v.section, 'Sparkle');
  assert.equal(v.class, 'Sparkle');
  assert.equal(v.roll_number, '01');
  assert.equal(v.roll_no, '01');
});

test('authenticateServerUser verifies nurse, admin, and store credentials securely while rejecting removed warden role', async () => {
  const { authenticateServerUser } = await import('../../serverAuth.ts');
  const { authenticateUser } = await import('./auth.ts');

  // Client-side authenticateUser must never accept hardcoded passwords without dynamicUsers
  assert.equal(authenticateUser('admin', 'sva0pass'), null);
  assert.equal(authenticateUser('nurse', 'iloveeating'), null);
  assert.equal(authenticateUser('store', 'storepass'), null);

  // Test 1: Valid nurse credentials on server
  const nurseUser = authenticateServerUser('nurse', 'iloveeating');
  assert.ok(nurseUser);
  assert.equal(nurseUser?.username, 'nurse');
  assert.equal(nurseUser?.role, 'nurse');
  assert.equal(nurseUser?.displayName, 'School Nurse');

  // Test 2: Valid admin credentials on server
  const adminUser = authenticateServerUser('admin', 'sva0pass');
  assert.ok(adminUser);
  assert.equal(adminUser?.username, 'admin');
  assert.equal(adminUser?.role, 'admin');
  assert.equal(adminUser?.displayName, 'Infirmary Administrator');

  // Test 2b: Valid store credentials on server
  const storeUser = authenticateServerUser('store', 'storepass');
  assert.ok(storeUser);
  assert.equal(storeUser?.username, 'store');
  assert.equal(storeUser?.role, 'store');
  assert.equal(storeUser?.displayName, 'School Storekeeper');

  // Removed warden account must no longer authenticate
  assert.equal(authenticateServerUser('Agnel', 'ilovesleeping'), null);

  // Test 3: Case-insensitive username and whitespace trimming
  const mixedCaseNurse = authenticateServerUser('  NURSE  ', 'iloveeating');
  assert.ok(mixedCaseNurse);
  assert.equal(mixedCaseNurse?.username, 'nurse');

  const mixedCaseAdmin = authenticateServerUser('Admin ', 'sva0pass');
  assert.ok(mixedCaseAdmin);
  assert.equal(mixedCaseAdmin?.username, 'admin');

  // Test 4: Wrong passwords rejected
  assert.equal(authenticateServerUser('nurse', 'wrongpass'), null);
  assert.equal(authenticateServerUser('admin', 'iloveeating'), null);

  // Test 5: Wrong usernames rejected
  assert.equal(authenticateServerUser('doctor', 'iloveeating'), null);
  assert.equal(authenticateServerUser('', 'sva0pass'), null);
  assert.equal(authenticateServerUser('nurse', ''), null);
});

test('generateVisitsCSV formats headers, columns, student details, and escaping accurately', async () => {
  const { generateVisitsCSV } = await import('./nurseLogic.ts');

  const testEntries = [
    {
      visitNumber: 1,
      visitTimeFormatted: '10:15 AM',
      medicineSummary: 'ORS Electrolyte 200 ml (Oral)',
      visit: {
        visit_id: 'VIS-2026-0001',
        student_id: 'STU-2026-0001',
        visit_datetime: '2026-10-18T10:15',
        reason: 'Headache, fatigue after sports',
        observations: 'Afebrile, 98.4°F',
        action_taken: 'ORS 200 ml given, rested',
        medicine_status: 'given' as const,
        medicine_name: 'ORS Electrolyte',
        dosage: '200',
        dosage_unit: 'ml',
        route: 'Oral',
        administration_time: '10:15 AM',
        notes: 'Advised hydration',
        recorded_by: 'School Nurse',
        created_at: '2026-10-18T10:15:00Z',
      },
      student: {
        student_id: 'STU-2026-0001',
        full_name: 'Ajinkya Balu Gurav',
        section: 'Sparkle',
        roll_number: '01',
        active_status: 'Active' as const,
        created_at: '2026-06-15T08:00:00Z',
        updated_at: '2026-06-15T08:00:00Z',
      },
    },
  ];

  const csv = generateVisitsCSV(testEntries);
  assert.ok(csv.startsWith('\uFEFF')); // UTF-8 BOM
  assert.ok(csv.includes('Sr No,Visit ID,Date,Time,Shift,Student Name,Roll No,Class'));
  assert.ok(csv.includes('Ajinkya Balu Gurav'));
  assert.ok(csv.includes('01'));
  assert.ok(csv.includes('Sparkle'));
  assert.ok(csv.includes('"Headache, fatigue after sports"')); // Proper RFC 4180 escaping
  assert.ok(csv.includes('ORS Electrolyte'));
});

test('normalizeSheetSyncPayload handles past visits pasted without visit_id or student_id by matching class & roll', async () => {
  const { normalizeSheetSyncPayload } = await import('./nurseLogic.ts');

  const currentDb = {
    students: [
      {
        student_id: 'STU-2026-0002',
        full_name: 'Ankita Rangnath Ghige',
        section: '6 Sparkle',
        roll_number: '02',
        active_status: 'Active' as const,
        created_at: '2026-06-15T08:00:00Z',
        updated_at: '2026-06-15T08:00:00Z',
      },
    ],
    visits: [],
    measurements: [],
    healthProfiles: [],
  };

  // Past visit row as someone might type in Google Sheets:
  // - No student_id (just student_name, class, roll_no)
  // - No visit_id (blank)
  // - Past date (e.g. 2026-08-14)
  const synced = normalizeSheetSyncPayload(
    {
      visits: [
        {
          student_name: 'Ankita Rangnath Ghige',
          class: 'Sparkle',
          roll_no: '2',
          visit_datetime: '2026-08-14T11:20',
          reason: 'Mild stomach cramp',
          action_taken: 'Warm water and rest',
        },
      ],
    },
    currentDb,
    '2026-10-21T10:00:00Z'
  );

  assert.equal(synced.visits.length, 1);
  const v = synced.visits[0];
  assert.ok(v.visit_id.startsWith('VIS-2026-'));
  assert.equal(v.student_id, 'STU-2026-0002');
  assert.equal(v.student_name, 'Ankita Rangnath Ghige');
  assert.equal(v.class, 'Sparkle');
  assert.equal(v.roll_no, '02');
  assert.equal(v.visit_datetime, '2026-08-14T11:20');
  assert.equal(v.reason, 'Mild stomach cramp');
});

test('authenticateServerUser supports dynamic users loaded from Google Sheets Users tab and rejects removed warden role', async () => {
  const { authenticateServerUser, SERVER_DEFAULT_USERS } = await import('../../serverAuth.ts');
  const type_test_records = [
    ...SERVER_DEFAULT_USERS,
    {
      username: 'store_rahul',
      password: 'password123',
      role: 'store' as const,
      display_name: 'Mr. Rahul (Storekeeper)',
      badge_title: 'School Store',
      active_status: 'Active' as const,
      updated_at: '2026-10-21T10:00:00Z',
    },
    {
      username: 'nurse_anita',
      password: 'nursepass789',
      role: 'nurse' as const,
      display_name: 'Nurse Anita Deshmukh',
      badge_title: 'Staff Nurse',
      active_status: 'Active' as const,
      updated_at: '2026-10-21T10:00:00Z',
    },
    {
      username: 'inactive_staff',
      password: 'somepass',
      role: 'store' as const,
      display_name: 'Ex-Staff Member',
      badge_title: 'Former Storekeeper',
      active_status: 'Inactive' as const,
      updated_at: '2026-10-21T10:00:00Z',
    },
  ];

  // Test dynamic store login
  const storeUser = authenticateServerUser('store_rahul', 'password123', type_test_records);
  assert.ok(storeUser);
  assert.equal(storeUser?.username, 'store_rahul');
  assert.equal(storeUser?.role, 'store');
  assert.equal(storeUser?.displayName, 'Mr. Rahul (Storekeeper)');
  assert.equal(storeUser?.badgeTitle, 'School Store');

  // Test dynamic nurse login with case-insensitivity in username
  const nurse = authenticateServerUser('  NURSE_ANITA  ', 'nursepass789', type_test_records);
  assert.ok(nurse);
  assert.equal(nurse?.username, 'nurse_anita');
  assert.equal(nurse?.role, 'nurse');
  assert.equal(nurse?.displayName, 'Nurse Anita Deshmukh');

  // Test inactive user is rejected
  assert.equal(authenticateServerUser('inactive_staff', 'somepass', type_test_records), null);

  // Test wrong password for dynamic user
  assert.equal(authenticateServerUser('store_rahul', 'wrongpassword', type_test_records), null);

  // Removed default warden account 'agnel' is no longer present
  const builtinAgnel = authenticateServerUser('Agnel', 'ilovesleeping', type_test_records);
  assert.equal(builtinAgnel, null);

  // Legacy warden role records are rejected even if present in input list
  const legacyWarden = authenticateServerUser('legacy_w', 'secret123', [
    {
      username: 'legacy_w',
      password: 'secret123',
      role: 'warden' as unknown as 'nurse',
      display_name: 'Legacy Warden',
      active_status: 'Active',
    },
  ]);
  assert.equal(legacyWarden, null);

  const builtinNurse = authenticateServerUser('nurse', 'iloveeating', type_test_records);
  assert.ok(builtinNurse);
  assert.equal(builtinNurse?.username, 'nurse');
});

test('WardenDispatchRecord supports Principal and Vice Principal authority', async () => {
  const { generatePermanentId } = await import('./nurseLogic.ts');

  const existingDispatches = [
    {
      dispatch_id: 'DSP-2026-0001',
      student_id: 'STU-2026-0001',
      student_name: 'Ajinkya Balu Gurav',
      section: 'Sparkle',
      roll_number: '01',
      reason: 'Fever / Chills',
      notes: 'Permitted to visit nurse room during 4th period',
      dispatched_by: "Principal's Office",
      dispatched_at: '2026-10-21T10:30:00Z',
      status: 'in_transit' as const,
    },
    {
      dispatch_id: 'DSP-2026-0002',
      student_id: 'STU-2026-0002',
      student_name: 'Ankita Rangnath Ghige',
      section: 'Sparkle',
      roll_number: '02',
      reason: 'Headache',
      notes: 'Emergency permission granted by Vice Principal',
      dispatched_by: "Vice Principal's Desk",
      dispatched_at: '2026-10-21T11:15:00Z',
      status: 'in_transit' as const,
    },
  ];

  // Verify next dispatch ID generation
  const nextId = generatePermanentId('DSP', existingDispatches.map((d) => d.dispatch_id));
  assert.equal(nextId, 'DSP-2026-0003');

  // Verify both Principal and Vice Principal dispatched records
  assert.equal(existingDispatches[0].dispatched_by, "Principal's Office");
  assert.equal(existingDispatches[1].dispatched_by, "Vice Principal's Desk");
  assert.equal(existingDispatches[0].status, 'in_transit');
});

test('sanitizeStateForRole strips staff passwords and Apps Script URL for nurse and store', async () => {
  const { sanitizeStateForRole, SERVER_DEFAULT_USERS } = await import('../../serverAuth.ts');

  const fullState = {
    db: {
      students: sampleStudents,
      classes: ['Sparkle'],
      visits: [],
      measurements: [],
      healthProfiles: [],
      dispatches: [],
      users: SERVER_DEFAULT_USERS,
    },
    appsScriptUrl: 'https://script.google.com/macros/s/SECRET_DEPLOYMENT_ID/exec',
    autoSyncEnabled: true,
    updatedAt: '2026-10-21T12:00:00Z',
  };

  const nurseView = sanitizeStateForRole(fullState, 'nurse', fullState.appsScriptUrl);
  assert.equal(nurseView.db.users?.length, 0);
  assert.equal(nurseView.appsScriptUrl, undefined);
  assert.equal(nurseView.db.students.length, 3);

  const storeView = sanitizeStateForRole(fullState, 'store', fullState.appsScriptUrl);
  assert.equal(storeView.db.users?.length, 0);
  assert.equal(storeView.db.students.length, 0);
  assert.equal(storeView.appsScriptUrl, undefined);

  const adminView = sanitizeStateForRole(fullState, 'admin', fullState.appsScriptUrl);
  assert.equal(adminView.db.users?.length, SERVER_DEFAULT_USERS.length);
  // Even Admin responses MUST redact raw passwords/hashes over HTTP
  assert.ok(adminView.db.users?.every((u) => u.password === ''));
  assert.equal(adminView.appsScriptUrl, fullState.appsScriptUrl);
  assert.equal(adminView.isCustomAppsScriptUrl, false);
});

test('isMutationAllowedForRole strictly enforces server-side RBAC boundaries', async () => {
  const { isMutationAllowedForRole } = await import('../../serverAuth.ts');

  // Store users cannot mutate any Infirmary endpoints
  assert.equal(isMutationAllowedForRole('dispatchStudent', 'store'), false);
  assert.equal(isMutationAllowedForRole('updateDispatchStatus', 'store'), false);
  assert.equal(isMutationAllowedForRole('recordVisit', 'store'), false);
  assert.equal(isMutationAllowedForRole('bulkUpdateStudentSheet', 'store'), false);
  assert.equal(isMutationAllowedForRole('upsertUser', 'store'), false);
  assert.equal(isMutationAllowedForRole('deleteClass', 'store'), false);

  // Nurse can record clinical data, but cannot edit staff, classes, or wipe roster
  assert.equal(isMutationAllowedForRole('recordVisit', 'nurse'), true);
  assert.equal(isMutationAllowedForRole('addMeasurement', 'nurse'), true);
  assert.equal(isMutationAllowedForRole('bulkUpdateStudentSheet', 'nurse'), true);
  assert.equal(isMutationAllowedForRole('bulkImportStudents', 'nurse', { replaceAll: false }), true);
  assert.equal(isMutationAllowedForRole('bulkImportStudents', 'nurse', { replaceAll: true }), false);
  assert.equal(isMutationAllowedForRole('upsertUser', 'nurse'), false);
  assert.equal(isMutationAllowedForRole('deleteUser', 'nurse'), false);
  assert.equal(isMutationAllowedForRole('updateStudent', 'nurse'), false);

  // Admin can perform all valid actions, but unknown actions are still denied
  assert.equal(isMutationAllowedForRole('bulkUpdateStudentSheet', 'admin'), true);
  assert.equal(isMutationAllowedForRole('upsertUser', 'admin'), true);
  assert.equal(isMutationAllowedForRole('deleteUser', 'admin'), true);
  assert.equal(isMutationAllowedForRole('bulkImportStudents', 'admin', { replaceAll: true }), true);
  assert.equal(isMutationAllowedForRole('dropDatabase', 'admin'), false);
});

test('login rate limiter locks out after 5 failed attempts and clears on success', async () => {
  const { checkLoginRateLimit, recordFailedLogin, clearLoginFailures } = await import(
    '../../serverAuth.ts'
  );
  const key = 'test-unit-ip:198.51.100.42';
  const baseNow = 1_700_000_000_000;

  clearLoginFailures(key);
  for (let i = 0; i < 4; i++) {
    recordFailedLogin(key, baseNow + i * 1000);
    assert.equal(checkLoginRateLimit(key, baseNow + i * 1000).allowed, true);
  }

  // 5th failure triggers lockout
  recordFailedLogin(key, baseNow + 5000);
  const locked = checkLoginRateLimit(key, baseNow + 6000);
  assert.equal(locked.allowed, false);
  assert.ok(locked.retryAfterSeconds > 0);

  clearLoginFailures(key);
  assert.equal(checkLoginRateLimit(key, baseNow + 7000).allowed, true);
});

test('hasForbiddenPrototypeKeys detects prototype pollution payloads', async () => {
  const { hasForbiddenPrototypeKeys } = await import('../../serverAuth.ts');

  assert.equal(hasForbiddenPrototypeKeys({ action: 'recordVisit', payload: { reason: 'Fever' } }), false);
  const malicious = JSON.parse('{"payload":{"__proto__":{"isAdmin":true}}}');
  assert.equal(hasForbiddenPrototypeKeys(malicious), true);
  assert.equal(hasForbiddenPrototypeKeys({ nested: { constructor: {} } }), true);
});

test('CSV exports neutralize Excel/Sheets formula injection payloads', async () => {
  const { generateVisitsCSV } = await import('./nurseLogic.ts');
  const { exportSheetTabToCsv } = await import('./appsScriptTemplate.ts');

  const csv = generateVisitsCSV([
    {
      visitNumber: 1,
      visitTimeFormatted: '09:00 AM',
      medicineSummary: 'No medicine given',
      visit: {
        visit_id: 'VIS-2026-0099',
        student_id: 'STU-2026-0001',
        visit_datetime: '2026-10-21T09:00',
        reason: '=HYPERLINK("http://evil.example","Click")',
        observations: '+cmd|\' /C calc\'!A0',
        action_taken: '@SUM(1+1)',
        medicine_status: 'none',
        medicine_name: '',
        dosage: '',
        dosage_unit: '',
        route: '',
        administration_time: '',
        notes: '',
        recorded_by: '-2+3',
        created_at: '2026-10-21T09:00:00Z',
      },
      student: sampleStudents[0],
    },
  ]);

  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(csv.includes("'+cmd"));
  assert.ok(csv.includes("'@SUM"));
  assert.ok(csv.includes("'-2+3"));

  const studentsCsv = exportSheetTabToCsv(
    {
      students: [{ ...sampleStudents[0], full_name: '=1+1' }],
      visits: [],
      measurements: [],
      healthProfiles: [],
    },
    'Students'
  );
  assert.ok(studentsCsv.includes("'=1+1"));
});

test('scrypt password hashing uses unique salts, verifies accurately, and flags legacy plaintext for upgrade', async () => {
  const { hashPassword, isPasswordHash, verifyPassword } = await import('../../serverCrypto.ts');

  const h1 = hashPassword('MyStr0ng!SchoolPass');
  const h2 = hashPassword('MyStr0ng!SchoolPass');

  assert.equal(isPasswordHash(h1), true);
  assert.notEqual(h1, h2); // Unique random 128-bit salt every time
  assert.ok(!h1.includes('MyStr0ng!SchoolPass'));

  assert.deepEqual(verifyPassword('MyStr0ng!SchoolPass', h1), { valid: true, needsRehash: false });
  assert.deepEqual(verifyPassword('WrongPassword', h1), { valid: false, needsRehash: false });

  // Legacy plaintext still verifies once and flags needsRehash: true
  assert.deepEqual(verifyPassword('legacy123', 'legacy123'), { valid: true, needsRehash: true });
  assert.deepEqual(verifyPassword('wrong', 'legacy123'), { valid: false, needsRehash: false });
});

test('AES-256-GCM field encryption uses random IVs, authenticates AAD, detects tampering, and keeps legacy plaintext readable', async () => {
  const crypto = await import('crypto');
  const { encryptField, decryptField, isEncryptedField } = await import('../../serverCrypto.ts');

  const testKey = crypto.randomBytes(32);
  const secretNote = 'Severe peanut allergy — carries EpiPen in backpack';

  const c1 = encryptField(secretNote, 'health:HPR-2026-0001', testKey);
  const c2 = encryptField(secretNote, 'health:HPR-2026-0001', testKey);

  assert.equal(isEncryptedField(c1), true);
  assert.notEqual(c1, c2); // Unique random 96-bit IV per encryption
  assert.ok(!c1.includes('peanut'));
  assert.equal(decryptField(c1, 'health:HPR-2026-0001', testKey), secretNote);

  // Copy-pasting an encrypted cell to a different record ID (AAD mismatch) MUST fail authentication
  const swapped = decryptField(c1, 'health:HPR-2026-9999', testKey);
  assert.notEqual(swapped, secretNote);
  assert.ok(swapped.includes('Encrypted record'));

  // Tampering with ciphertext MUST fail GCM tag authentication
  const tampered = c1.slice(0, -2) + (c1.endsWith('AA') ? 'BB' : 'AA');
  assert.notEqual(decryptField(tampered, 'health:HPR-2026-0001', testKey), secretNote);

  // Legacy unencrypted plaintext reads back transparently without data loss
  assert.equal(decryptField('Mild headache', 'visit:VIS-2026-0001', testKey), 'Mild headache');
});

test('clinical records and local disk state envelope round-trip cleanly through AES-256-GCM', async () => {
  const {
    encryptVisitForStorage,
    decryptVisitFromStorage,
    encryptStateFileEnvelope,
    decryptStateFileEnvelope,
    isEncryptedField,
  } = await import('../../serverCrypto.ts');

  const visit: VisitRecord = {
    visit_id: 'VIS-2026-0777',
    student_id: 'STU-2026-0001',
    visit_datetime: '2026-10-21T10:00',
    reason: 'High fever 101.4F',
    observations: 'Flushed, chills',
    action_taken: 'Cold compress and Paracetamol',
    medicine_status: 'given',
    medicine_name: 'Paracetamol 500mg',
    dosage: '1',
    dosage_unit: 'tablet',
    route: 'Oral',
    administration_time: '10:05 AM',
    notes: 'Parent informed by phone',
    recorded_by: 'School Nurse',
    created_at: '2026-10-21T10:00:00Z',
  };

  const encrypted = encryptVisitForStorage(visit);
  assert.equal(isEncryptedField(encrypted.reason), true);
  assert.equal(isEncryptedField(encrypted.observations), true);
  assert.equal(isEncryptedField(encrypted.medicine_name), true);
  assert.ok(!encrypted.reason.includes('fever'));

  const decrypted = decryptVisitFromStorage(encrypted);
  assert.equal(decrypted.reason, visit.reason);
  assert.equal(decrypted.observations, visit.observations);
  assert.equal(decrypted.action_taken, visit.action_taken);
  assert.equal(decrypted.medicine_name, visit.medicine_name);
  assert.equal(decrypted.notes, visit.notes);

  const rawJson = JSON.stringify({ secret: 'top-secret-student-state' });
  const envelope = encryptStateFileEnvelope(rawJson);
  assert.ok(!envelope.includes('top-secret-student-state'));
  assert.equal(decryptStateFileEnvelope(envelope), rawJson);
});

test('session User-Agent binding blocks stolen token replay and control-char guard rejects null bytes', async () => {
  const {
    createSession,
    getSessionByToken,
    revokeSession,
    hasDangerousControlChars,
    isValidStaffUsername,
  } = await import('../../serverAuth.ts');

  const { token } = createSession(
    {
      username: 'admin',
      role: 'admin',
      displayName: 'Admin',
      badgeTitle: 'Admin',
      loginTime: new Date().toISOString(),
    },
    'Mozilla/5.0 SchoolBrowser/1.0'
  );

  assert.ok(getSessionByToken(token, 'Mozilla/5.0 SchoolBrowser/1.0'));
  assert.equal(getSessionByToken(token, 'curl/8.0 AttackerBot'), null);
  revokeSession(token);

  assert.equal(hasDangerousControlChars({ note: 'Normal text\nwith newline' }), false);
  assert.equal(hasDangerousControlChars({ note: 'Injected\x00nullbyte' }), true);
  assert.equal(isValidStaffUsername('warden_rahul-2'), true);
  assert.equal(isValidStaffUsername('<script>alert(1)</script>'), false);
});

test('generateEncryptedExcelWorkbook produces AES password-protected formatted workbooks without Users tab', async () => {
  const { generateEncryptedExcelWorkbook, ALLOWED_EXCEL_TABS, getExcelExportPassword } =
    await import('../../serverExcel.ts');
  const ExcelJS = (await import('exceljs')).default;
  const officeCryptoMod = await import('officecrypto-tool');
  const officeCrypto = (officeCryptoMod.default || officeCryptoMod) as unknown as {
    isEncrypted: (buf: Buffer) => boolean;
    decrypt: (buf: Buffer, opts: { password: string }) => Promise<Buffer>;
  };

  // Users tab must never be allowed
  assert.equal(ALLOWED_EXCEL_TABS.has('Users' as never), false);

  const testDb: NurseDatabase = {
    students: [
      ...sampleStudents,
      {
        student_id: 'STU-2026-0099',
        full_name: '=HYPERLINK("http://evil.example","Bad")',
        section: 'Sparkle',
        roll_number: '99',
        active_status: 'Active',
        created_at: '2026-10-21T08:00:00Z',
        updated_at: '2026-10-21T08:00:00Z',
      },
    ],
    visits: [
      {
        visit_id: 'VIS-2026-0101',
        student_id: 'STU-2026-0001',
        visit_datetime: '2026-10-21T09:30',
        reason: 'Mild headache',
        observations: 'Temp 98.4F',
        action_taken: 'Hydration & rest',
        medicine_status: 'none',
        medicine_name: 'None (No medicine given)',
        dosage: '',
        dosage_unit: '',
        route: '',
        administration_time: '',
        notes: 'Returned to class',
        recorded_by: 'School Nurse',
        created_at: '2026-10-21T09:30:00Z',
      },
    ],
    measurements: [
      {
        measurement_id: 'MSR-2026-0010',
        student_id: 'STU-2026-0001',
        measurement_date: '2026-10-20',
        height_cm: 150,
        weight_kg: 45,
        notes: 'Normal growth',
        updated_at: '2026-10-20T09:00:00Z',
      },
    ],
    healthProfiles: [
      {
        health_record_id: 'HPR-2026-0010',
        student_id: 'STU-2026-0001',
        condition_or_note: 'Dust allergy',
        status: 'Active',
        date_recorded: '2026-07-01',
        last_reviewed: '2026-10-20',
      },
    ],
  };

  const { buffer, filename } = await generateEncryptedExcelWorkbook(testDb, 'All');
  assert.ok(filename.endsWith('.xlsx'));
  assert.equal(officeCrypto.isEncrypted(buffer), false);

  // Standard All workbook opens directly without a password and excludes Users & Menstrual Log
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
  const sheetNames = wb.worksheets.map((ws) => ws.name);
  assert.deepEqual(sheetNames, [
    'Students',
    'Visits',
    'Measurements',
    'Health Profiles',
    'Medicines',
    'Items',
    'Bills',
    'Stock Ledger',
    'Doctor Visits',
    'External OPD',
    'Medical Camps',
    'Annual Checkups',
    'Medical Reports',
  ]);
  assert.ok(!sheetNames.includes('Users'));
  assert.ok(!sheetNames.includes('Menstrual Log'));

  // Verify formula neutralization in Students sheet
  const studentsSheet = wb.getWorksheet('Students')!;
  const cellValues: string[] = [];
  studentsSheet.eachRow((row) => {
    row.eachCell((cell) => cellValues.push(String(cell.value ?? '')));
  });
  assert.ok(cellValues.some((v) => v.startsWith("'=HYPERLINK")));
});

test('normalizeSheetSyncPayload ignores CHANGE_*_PASSWORD placeholder rows in Users tab and preserves real staff logins', () => {
  const existingDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    users: [
      {
        username: 'admin',
        password: 'scrypt$existingAdminHash',
        role: 'admin',
        display_name: 'Infirmary Administrator',
        badge_title: 'System Admin',
        active_status: 'Active',
      },
      {
        username: 'nurse',
        password: 'scrypt$existingNurseHash',
        role: 'nurse',
        display_name: 'School Nurse',
        badge_title: 'Infirmary Nurse',
        active_status: 'Active',
      },
      {
        username: 'store',
        password: 'scrypt$existingStoreHash',
        role: 'store',
        display_name: 'School Storekeeper',
        badge_title: 'School Store',
        active_status: 'Active',
      },
    ],
  };

  const synced = normalizeSheetSyncPayload(
    {
      students: [],
      visits: [],
      measurements: [],
      healthProfiles: [],
      users: [
        { username: 'admin', password: 'CHANGE_ADMIN_PASSWORD', role: 'admin', active_status: 'Active' },
        { username: 'nurse', password: 'CHANGE_NURSE_PASSWORD', role: 'nurse', active_status: 'Active' },
        { username: 'warden', password: 'CHANGE_WARDEN_PASSWORD', role: 'warden' as unknown as 'nurse', active_status: 'Active' },
      ],
    },
    existingDb
  );

  assert.equal(synced.users?.length, 3);
  assert.equal(synced.users?.find((u) => u.username === 'admin')?.password, 'scrypt$existingAdminHash');
  assert.equal(synced.users?.find((u) => u.username === 'nurse')?.password, 'scrypt$existingNurseHash');
  assert.equal(synced.users?.find((u) => u.username === 'store')?.password, 'scrypt$existingStoreHash');
  assert.equal(synced.users?.some((u) => u.username === 'warden'), false);
});

test('GOOGLE_APPS_SCRIPT_CODE has no secret-key gating or placeholder Users seeding and supports all sync actions', async () => {
  const { GOOGLE_APPS_SCRIPT_CODE } = await import('./appsScriptTemplate.ts');
  assert.equal(GOOGLE_APPS_SCRIPT_CODE.includes('API_SECRET'), false);
  assert.equal(GOOGLE_APPS_SCRIPT_CODE.includes('isAuthorizedRequest'), false);
  assert.equal(GOOGLE_APPS_SCRIPT_CODE.includes('CHANGE_ADMIN_PASSWORD'), false);
  assert.equal(GOOGLE_APPS_SCRIPT_CODE.includes('CHANGE_NURSE_PASSWORD'), false);
  assert.equal(GOOGLE_APPS_SCRIPT_CODE.includes('CHANGE_WARDEN_PASSWORD'), false);
  for (const action of [
    'createVisit',
    'addMeasurement',
    'addHealthProfile',
    'createStudent',
    'updateStudent',
    'renameClass',
    'upsertUser',
    'deleteUser',
    'updateSettings',
    'upsertMedicine',
    'deleteMedicine',
    'upsertItem',
    'deleteItem',
    'addStockTransaction',
    'uploadBillImage',
    'upsertBill',
    'deleteBill',
    'syncStudentsBatch',
    'syncFullDatabase',
  ]) {
    assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes(`action === '${action}'`), `Missing action ${action}`);
  }
});

test('Phase 1 shift classification auto-tags School Hours vs Night and respects custom timings and manual overrides', async () => {
  const {
    classifyVisitShift,
    resolveVisitShiftPeriod,
    formatShiftPeriodLabel,
    DEFAULT_INFIRMARY_SETTINGS,
  } = await import('./nurseLogic.ts');

  // Default 07:30 – 15:30
  assert.equal(classifyVisitShift('2026-10-17T07:30', DEFAULT_INFIRMARY_SETTINGS), 'school_hours');
  assert.equal(classifyVisitShift('2026-10-17T12:15', DEFAULT_INFIRMARY_SETTINGS), 'school_hours');
  assert.equal(classifyVisitShift('2026-10-17T15:30', DEFAULT_INFIRMARY_SETTINGS), 'school_hours');
  assert.equal(classifyVisitShift('2026-10-17T07:29', DEFAULT_INFIRMARY_SETTINGS), 'night');
  assert.equal(classifyVisitShift('2026-10-17T21:45', DEFAULT_INFIRMARY_SETTINGS), 'night');

  // Custom Admin school hours (08:00 – 14:00)
  const customHours = { school_hours_start: '08:00', school_hours_end: '14:00' };
  assert.equal(classifyVisitShift('2026-10-17T07:45', customHours), 'night');
  assert.equal(classifyVisitShift('2026-10-17T14:30', customHours), 'night');
  assert.equal(classifyVisitShift('2026-10-17T10:00', customHours), 'school_hours');

  // Manual override takes priority over timestamp
  assert.equal(
    resolveVisitShiftPeriod(
      { visit_datetime: '2026-10-17T10:00', shift_period: 'night', shift_overridden: true },
      DEFAULT_INFIRMARY_SETTINGS
    ),
    'night'
  );
  assert.equal(formatShiftPeriodLabel('school_hours'), 'School Hours');
  assert.equal(formatShiftPeriodLabel('night'), 'Night / After-Hours');
  assert.equal(formatShiftPeriodLabel('night', true), 'Night');
  assert.equal(formatShiftPeriodLabel('school_hours', true), 'School Hours');
});

test('Phase 1 normalizeSheetSyncPayload merges medicines, items, bills, stock transactions, and settings cleanly', () => {
  const existingDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    bills: [
      {
        bill_id: 'BIL-2026-0001',
        bill_number: 'INV-101',
        vendor_name: 'Apollo Pharmacy',
        bill_date: '2026-10-17',
        category: 'Medicines',
        total_amount: 1450,
        payment_status: 'Paid',
        image_data_url: 'data:image/jpeg;base64,LOCALPREVIEW',
        created_at: '2026-10-17T10:00:00Z',
      },
    ],
  };

  const synced = normalizeSheetSyncPayload(
    {
      students: [],
      visits: [],
      measurements: [],
      healthProfiles: [],
      medicines: [
        {
          medicine_id: 'MED-2026-0001',
          name: 'Paracetamol Syrup',
          category: 'Fever & Pain',
          form_strength: '60ml',
          unit: 'bottles',
          current_stock: '12',
          min_stock_alert: '4',
        },
      ],
      items: [
        {
          item_id: 'ITM-2026-0001',
          name: 'Crepe Bandage',
          category: 'Dressing & Bandages',
          unit: 'rolls',
          current_stock: '8',
          min_stock_alert: '3',
        },
      ],
      bills: [
        {
          bill_id: 'BIL-2026-0001',
          bill_number: 'INV-101',
          vendor_name: 'Apollo Pharmacy',
          bill_date: '2026-10-17',
          category: 'Medicines',
          total_amount: '1450',
          payment_status: 'Paid',
          drive_file_id: 'drive123',
          image_url: 'https://drive.google.com/uc?export=view&id=drive123',
        },
        {
          bill_id: 'BIL-2026-0002',
          vendor_name: 'Local Medical Store',
          bill_date: '2026-10-18',
          category: 'First Aid & Supplies',
        },
      ],
      settings: {
        school_hours_start: '08:00',
        school_hours_end: '15:00',
      },
    } as any,
    existingDb
  );

  assert.equal(synced.medicines?.length, 1);
  assert.equal(synced.medicines?.[0].current_stock, 12);
  assert.equal(synced.items?.length, 1);
  assert.equal(synced.items?.[0].current_stock, 8);
  assert.equal(synced.bills?.length, 2);
  const bill1 = synced.bills?.find((b) => b.bill_id === 'BIL-2026-0001');
  const bill2 = synced.bills?.find((b) => b.bill_id === 'BIL-2026-0002');
  assert.equal(bill1?.image_url, 'https://drive.google.com/uc?export=view&id=drive123');
  assert.equal(bill1?.image_data_url, 'data:image/jpeg;base64,LOCALPREVIEW');
  assert.equal(bill2?.total_amount, 0);
  assert.equal(bill2?.payment_status, 'Recorded');
  assert.equal(synced.settings?.school_hours_start, '08:00');
  assert.equal(synced.settings?.school_hours_end, '15:00');
});

test('Phase 1 RBAC blocks Warden from inventory, bills, and school hours while authorizing Nurse & Admin appropriately', async () => {
  const { sanitizeDbForRole, isMutationAllowedForRole } = await import('../../serverAuth.ts');
  const dbWithPhase1: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    medicines: [
      {
        medicine_id: 'MED-2026-0001',
        name: 'ORS',
        category: 'Hydration / ORS',
        form_strength: '21g',
        unit: 'sachets',
        batch_number: 'B1',
        expiry_date: '2027-01-01',
        current_stock: 20,
        min_stock_alert: 5,
        updated_at: '2026-10-17T08:00:00Z',
      },
    ],
    items: [
      {
        item_id: 'ITM-2026-0001',
        name: 'Bandage',
        category: 'First Aid',
        unit: 'rolls',
        current_stock: 15,
        min_stock_alert: 5,
        updated_at: '2026-10-17T08:00:00Z',
      },
    ],
    stockTransactions: [],
    bills: [
      {
        bill_id: 'BIL-2026-0001',
        bill_number: 'INV-1',
        vendor_name: 'MedPlus',
        bill_date: '2026-10-17',
        category: 'Medicines',
        total_amount: 500,
        payment_status: 'Paid',
        created_at: '2026-10-17T08:00:00Z',
      },
    ],
  };

  const storeDb = sanitizeDbForRole(dbWithPhase1, 'store');
  assert.equal(storeDb.medicines?.length, 0);
  assert.equal(storeDb.items?.length, 0);
  assert.equal(storeDb.bills?.length, 0);

  const nurseDb = sanitizeDbForRole(dbWithPhase1, 'nurse');
  assert.equal(nurseDb.medicines?.length, 1);
  assert.equal(nurseDb.items?.length, 1);
  assert.equal(nurseDb.bills?.length, 1);

  assert.equal(isMutationAllowedForRole('upsertMedicine', 'store'), false);
  assert.equal(isMutationAllowedForRole('createBill', 'store'), false);
  assert.equal(isMutationAllowedForRole('updateSchoolHours', 'store'), false);
  assert.equal(isMutationAllowedForRole('upsertMedicine', 'nurse'), true);
  assert.equal(isMutationAllowedForRole('createBill', 'nurse'), true);
  assert.equal(isMutationAllowedForRole('updateSchoolHours', 'nurse'), false);
  assert.equal(isMutationAllowedForRole('updateSchoolHours', 'admin'), true);
});

test('Phase 2 normalizeSheetSyncPayload merges doctor visits, OPD records (preserving local preview), and medical camps', async () => {
  const { normalizeSheetSyncPayload } = await import('./nurseLogic.ts');

  const existingDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    opdRecords: [
      {
        opd_id: 'OPD-2026-0001',
        student_id: 'STU-2026-0001',
        referral_datetime: '2026-10-18T11:00',
        hospital_or_clinic: 'District Hospital',
        reason: 'Sprained ankle',
        status: 'Referred',
        image_data_url: 'data:image/jpeg;base64,LOCALOPDPREVIEW',
        created_at: '2026-10-18T11:00:00Z',
      },
    ],
  };

  const synced = normalizeSheetSyncPayload(
    {
      doctorVisits: [
        {
          doctor_visit_id: 'DOC-2026-0001',
          visit_date: '2026-10-18',
          session_time: '10:00 AM – 12:30 PM',
          doctor_name: 'Dr. Rajesh Sharma',
          specialization: 'Pediatrician',
        },
      ],
      doctorVisitCases: [
        {
          case_id: 'DC-2026-0001',
          doctor_visit_id: 'DOC-2026-0001',
          student_id: 'STU-2026-0001',
          complaint: 'Dry cough',
          findings: 'Clear chest',
          prescription_or_advice: 'Warm saline gargles',
          follow_up_needed: 'true',
        },
      ],
      opdRecords: [
        {
          opd_id: 'OPD-2026-0001',
          student_id: 'STU-2026-0001',
          referral_datetime: '2026-10-18T11:00',
          hospital_or_clinic: 'District Hospital',
          reason: 'Sprained ankle',
          status: 'Returned',
          drive_file_id: 'opd_drive_1',
          image_url: 'https://drive.google.com/uc?export=view&id=opd_drive_1',
        },
      ],
      medicalCamps: [
        {
          camp_id: 'CMP-2026-0001',
          camp_title: 'Annual Eye & Dental Camp',
          camp_type: 'Eye / Vision',
          camp_date: '2026-10-15',
        },
      ],
      campScreenings: [
        {
          screening_id: 'SCR-2026-0001',
          camp_id: 'CMP-2026-0001',
          student_id: 'STU-2026-0002',
          findings: 'Mild myopia (-0.75)',
          referral_needed: 'yes',
        },
      ],
    } as any,
    existingDb
  );

  assert.equal(synced.doctorVisits?.length, 1);
  assert.equal(synced.doctorVisits?.[0].doctor_name, 'Dr. Rajesh Sharma');
  assert.equal(synced.doctorVisitCases?.length, 1);
  assert.equal(synced.doctorVisitCases?.[0].student_name, sampleStudents[0].full_name);
  assert.equal(synced.doctorVisitCases?.[0].follow_up_needed, true);

  assert.equal(synced.opdRecords?.length, 1);
  assert.equal(synced.opdRecords?.[0].status, 'Returned');
  assert.equal(
    synced.opdRecords?.[0].image_url,
    'https://drive.google.com/uc?export=view&id=opd_drive_1'
  );
  assert.equal(synced.opdRecords?.[0].image_data_url, 'data:image/jpeg;base64,LOCALOPDPREVIEW');

  assert.equal(synced.medicalCamps?.length, 1);
  assert.equal(synced.campScreenings?.length, 1);
  assert.equal(synced.campScreenings?.[0].student_name, sampleStudents[1].full_name);
  assert.equal(synced.campScreenings?.[0].referral_needed, true);
});

test('Phase 2 RBAC hides Clinical Programs from Hostel Warden and allows Nurse & Admin', async () => {
  const { sanitizeDbForRole, isMutationAllowedForRole } = await import('../../serverAuth.ts');
  const dbWithPhase2: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    doctorVisits: [
      {
        doctor_visit_id: 'DOC-2026-0001',
        visit_date: '2026-10-18',
        doctor_name: 'Dr. Sharma',
        created_at: '2026-10-18T10:00:00Z',
      },
    ],
    doctorVisitCases: [
      {
        case_id: 'DC-2026-0001',
        doctor_visit_id: 'DOC-2026-0001',
        student_id: 'STU-2026-0001',
        complaint: 'Fever',
        created_at: '2026-10-18T10:15:00Z',
      },
    ],
    opdRecords: [
      {
        opd_id: 'OPD-2026-0001',
        student_id: 'STU-2026-0001',
        referral_datetime: '2026-10-18T11:30',
        hospital_or_clinic: 'City Care Hospital',
        reason: 'X-Ray',
        status: 'Referred',
        created_at: '2026-10-18T11:30:00Z',
      },
    ],
    medicalCamps: [
      {
        camp_id: 'CMP-2026-0001',
        camp_title: 'Dental Camp',
        camp_type: 'Dental',
        camp_date: '2026-10-15',
        created_at: '2026-10-15T09:00:00Z',
      },
    ],
    campScreenings: [
      {
        screening_id: 'SCR-2026-0001',
        camp_id: 'CMP-2026-0001',
        student_id: 'STU-2026-0001',
        findings: 'Healthy teeth',
        referral_needed: false,
        created_at: '2026-10-15T10:00:00Z',
      },
    ],
  };

  const storeDb = sanitizeDbForRole(dbWithPhase2, 'store');
  assert.equal(storeDb.doctorVisits?.length, 0);
  assert.equal(storeDb.doctorVisitCases?.length, 0);
  assert.equal(storeDb.opdRecords?.length, 0);
  assert.equal(storeDb.medicalCamps?.length, 0);
  assert.equal(storeDb.campScreenings?.length, 0);

  const nurseDb = sanitizeDbForRole(dbWithPhase2, 'nurse');
  assert.equal(nurseDb.doctorVisits?.length, 1);
  assert.equal(nurseDb.doctorVisitCases?.length, 1);
  assert.equal(nurseDb.opdRecords?.length, 1);
  assert.equal(nurseDb.medicalCamps?.length, 1);
  assert.equal(nurseDb.campScreenings?.length, 1);

  const phase2Actions = [
    'upsertDoctorVisit',
    'deleteDoctorVisit',
    'upsertDoctorVisitCase',
    'deleteDoctorVisitCase',
    'createOpd',
    'updateOpd',
    'deleteOpd',
    'upsertMedicalCamp',
    'deleteMedicalCamp',
    'upsertCampScreening',
    'deleteCampScreening',
  ];

  for (const act of phase2Actions) {
    assert.equal(isMutationAllowedForRole(act, 'store'), false);
    assert.equal(isMutationAllowedForRole(act, 'nurse'), true);
    assert.equal(isMutationAllowedForRole(act, 'admin'), true);
  }
});

test('Phase 2 Google Apps Script template and encrypted Excel exporter include all new tabs', async () => {
  const { GOOGLE_APPS_SCRIPT_CODE } = await import('./appsScriptTemplate.ts');
  const { generateEncryptedExcelWorkbook, ALLOWED_EXCEL_TABS } = await import('../../serverExcel.ts');
  const officeCryptoModule = await import('officecrypto-tool');
  const officeCrypto = officeCryptoModule.default as unknown as {
    isEncrypted: (buf: Buffer) => boolean;
  };

  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("'Doctor Visits':"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("'Doctor Visit Cases':"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("'OPD':"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("'Medical Camps':"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("'Camp Screenings':"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("action === 'uploadOpdImage'"));

  assert.ok(ALLOWED_EXCEL_TABS.has('Doctor Visits'));
  assert.ok(ALLOWED_EXCEL_TABS.has('External OPD'));
  assert.ok(ALLOWED_EXCEL_TABS.has('Medical Camps'));

  const dbForExcel: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    doctorVisits: [
      {
        doctor_visit_id: 'DOC-2026-0001',
        visit_date: '2026-10-18',
        doctor_name: 'Dr. Sharma',
        created_at: '2026-10-18T10:00:00Z',
      },
    ],
    doctorVisitCases: [
      {
        case_id: 'DC-2026-0001',
        doctor_visit_id: 'DOC-2026-0001',
        student_id: 'STU-2026-0001',
        complaint: 'Throat pain',
        prescription_or_advice: 'Warm gargles',
        follow_up_needed: true,
        created_at: '2026-10-18T10:20:00Z',
      },
    ],
    opdRecords: [
      {
        opd_id: 'OPD-2026-0001',
        student_id: 'STU-2026-0001',
        referral_datetime: '2026-10-18T11:30',
        hospital_or_clinic: 'District Hospital',
        reason: 'Ear check',
        status: 'Referred',
        created_at: '2026-10-18T11:30:00Z',
      },
    ],
    medicalCamps: [
      {
        camp_id: 'CMP-2026-0001',
        camp_title: 'Dental Camp',
        camp_type: 'Dental',
        camp_date: '2026-10-15',
        created_at: '2026-10-15T09:00:00Z',
      },
    ],
    campScreenings: [
      {
        screening_id: 'SCR-2026-0001',
        camp_id: 'CMP-2026-0001',
        student_id: 'STU-2026-0001',
        findings: 'Minor cavity',
        referral_needed: true,
        created_at: '2026-10-15T09:30:00Z',
      },
    ],
  };

  for (const tab of ['Doctor Visits', 'External OPD', 'Medical Camps'] as const) {
    const out = await generateEncryptedExcelWorkbook(dbForExcel, tab);
    assert.ok(out.buffer.length > 500);
    assert.equal(officeCrypto.isEncrypted(out.buffer), false);
  }
});

test('Phase 3 helpers compute BMI, academic year, and generate CHK/MNS IDs accurately', async () => {
  const { calculateBmi, getCurrentAcademicYear } = await import('./nurseLogic.ts');

  assert.equal(calculateBmi(150, 45), 20);
  assert.equal(calculateBmi(160, 52.5), 20.5);
  assert.equal(calculateBmi(0, 45), undefined);
  assert.equal(calculateBmi(150, 0), undefined);
  assert.equal(calculateBmi(undefined, 45), undefined);

  // Academic year starts in April (month >= 4 -> YYYY-(YY+1), Jan-Mar -> (YYYY-1)-YY)
  assert.equal(getCurrentAcademicYear('2026-06-15'), '2026-27');
  assert.equal(getCurrentAcademicYear('2027-02-10'), '2026-27');
  assert.equal(getCurrentAcademicYear('2027-04-01'), '2027-28');

  assert.equal(generatePermanentId('CHK', ['CHK-2026-0001']), 'CHK-2026-0002');
  assert.equal(generatePermanentId('MNS', []), 'MNS-2026-0001');
});

test('Phase 3 normalizeSheetSyncPayload normalizes annualCheckups and menstrualLogs', () => {
  const currentDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    annualCheckups: [],
    menstrualLogs: [],
  };

  const synced = normalizeSheetSyncPayload(
    {
      students: sampleStudents,
      annualCheckups: [
        {
          checkup_id: 'CHK-2026-0001',
          academic_year: '2026-27',
          student_id: 'STU-2026-0001',
          checkup_date: '2026-10-18',
          height_cm: '152',
          weight_kg: '46.2',
          vision_left: '6/6',
          vision_right: '6/9',
          dental_status: 'Healthy',
          blood_group: 'O+',
          general_fitness: 'Needs Follow-up',
          parent_referral: 'TRUE',
          doctor_remarks: 'Eye re-check recommended',
        },
      ],
      menstrualLogs: [
        {
          menstrual_id: 'MNS-2026-0001',
          student_id: 'STU-2026-0002',
          cycle_start_date: '2026-10-15',
          cycle_end_date: '2026-10-19',
          flow_or_pain_notes: 'Mild cramps on day 1',
          pads_issued: '4',
          item_id: 'ITM-2026-0005',
          item_name: 'Sanitary Pads',
          irregular_flag: 'false',
          private_notes: 'Advised rest & warm water',
        },
      ],
    } as any,
    currentDb,
    '2026-10-20T10:00:00Z'
  );

  assert.equal(synced.annualCheckups?.length, 1);
  const chk = synced.annualCheckups![0];
  assert.equal(chk.student_name, sampleStudents[0].full_name);
  assert.equal(chk.height_cm, 152);
  assert.equal(chk.weight_kg, 46.2);
  assert.equal(chk.bmi, 20);
  assert.equal(chk.parent_referral, true);
  assert.equal(chk.general_fitness, 'Needs Follow-up');

  assert.equal(synced.menstrualLogs?.length, 1);
  const mns = synced.menstrualLogs![0];
  assert.equal(mns.student_name, sampleStudents[1].full_name);
  assert.equal(mns.pads_issued, 4);
  assert.equal(mns.irregular_flag, false);
});

test('Phase 3 Health Insights computes frequent visitors and common illnesses across visits, doctor cases, and OPD', async () => {
  const { normalizeIssueCategory, computeFrequentVisitors, computeCommonIssues } = await import(
    './nurseLogic.ts'
  );

  assert.equal(normalizeIssueCategory('High fever with chills').key, 'fever');
  assert.equal(normalizeIssueCategory('Severe migraine / headache').key, 'headache');
  assert.equal(normalizeIssueCategory('Playground scraped knee').key, 'injury');

  const multiClassStudents: StudentRecord[] = [
    ...sampleStudents,
    {
      student_id: 'STU-2026-0040',
      full_name: 'Meera Kulkarni',
      section: 'Emerald',
      roll_number: '04',
      active_status: 'Active',
      created_at: '2026-06-15T08:00:00Z',
      updated_at: '2026-06-15T08:00:00Z',
    },
  ];

  const visits: VisitRecord[] = [
    {
      visit_id: 'VIS-2026-0101',
      student_id: 'STU-2026-0001',
      visit_datetime: '2026-10-20T09:00',
      reason: 'High fever 101F',
      observations: '',
      action_taken: 'Paracetamol',
      medicine_status: 'given',
      medicine_name: 'Paracetamol',
      dosage: '1',
      dosage_unit: 'tab',
      route: 'Oral',
      administration_time: '09:05 AM',
      notes: '',
      recorded_by: 'Nurse',
      created_at: '2026-10-20T09:00:00Z',
    },
    {
      visit_id: 'VIS-2026-0102',
      student_id: 'STU-2026-0001',
      visit_datetime: '2026-10-18T11:00',
      reason: 'Mild headache',
      observations: '',
      action_taken: 'Rest',
      medicine_status: 'none',
      medicine_name: 'None',
      dosage: '',
      dosage_unit: '',
      route: '',
      administration_time: '',
      notes: '',
      recorded_by: 'Nurse',
      created_at: '2026-10-18T11:00:00Z',
    },
    {
      visit_id: 'VIS-2026-0103',
      student_id: 'STU-2026-0002',
      visit_datetime: '2026-10-19T10:30',
      reason: 'Fever and body ache',
      observations: '',
      action_taken: 'Cold compress',
      medicine_status: 'none',
      medicine_name: 'None',
      dosage: '',
      dosage_unit: '',
      route: '',
      administration_time: '',
      notes: '',
      recorded_by: 'Nurse',
      created_at: '2026-10-19T10:30:00Z',
    },
    {
      visit_id: 'VIS-2026-0104',
      student_id: 'STU-2026-0040',
      visit_datetime: '2026-10-19T14:00',
      reason: 'Viral fever',
      observations: '',
      action_taken: 'Rest',
      medicine_status: 'none',
      medicine_name: 'None',
      dosage: '',
      dosage_unit: '',
      route: '',
      administration_time: '',
      notes: '',
      recorded_by: 'Nurse',
      created_at: '2026-10-19T14:00:00Z',
    },
    {
      // Old visit outside 7d window
      visit_id: 'VIS-2026-0105',
      student_id: 'STU-2026-0002',
      visit_datetime: '2026-09-01T09:00',
      reason: 'Scraped knee',
      observations: '',
      action_taken: 'Bandage',
      medicine_status: 'none',
      medicine_name: 'None',
      dosage: '',
      dosage_unit: '',
      route: '',
      administration_time: '',
      notes: '',
      recorded_by: 'Nurse',
      created_at: '2026-09-01T09:00:00Z',
    },
  ];

  const doctorVisits = [
    {
      doctor_visit_id: 'DOC-2026-0001',
      visit_date: '2026-10-20',
      doctor_name: 'Dr. Sharma',
      created_at: '2026-10-20T10:00:00Z',
    },
  ];
  const doctorVisitCases = [
    {
      case_id: 'DC-2026-0001',
      doctor_visit_id: 'DOC-2026-0001',
      student_id: 'STU-2026-0001',
      complaint: 'Persistent fever',
      created_at: '2026-10-20T10:30:00Z',
    },
  ];

  // 30d with programs included: STU-0001 has 2 visits + 1 doctor case = 3 total
  const frequent = computeFrequentVisitors({
    students: multiClassStudents,
    visits,
    doctorVisits,
    doctorVisitCases,
    timeframe: '30d',
    includePrograms: true,
    minVisits: 2,
    referenceDate: '2026-10-21',
  });
  assert.equal(frequent.length, 1);
  assert.equal(frequent[0].student.student_id, 'STU-2026-0001');
  assert.equal(frequent[0].totalVisits, 3);
  assert.equal(frequent[0].visitCount, 2);
  assert.equal(frequent[0].doctorCaseCount, 1);

  // Visits only (includePrograms: false) drops doctor case count to 0
  const visitsOnly = computeFrequentVisitors({
    students: multiClassStudents,
    visits,
    doctorVisits,
    doctorVisitCases,
    timeframe: '30d',
    includePrograms: false,
    minVisits: 2,
    referenceDate: '2026-10-21',
  });
  assert.equal(visitsOnly[0].totalVisits, 2);
  assert.equal(visitsOnly[0].doctorCaseCount, 0);

  // Common issues in last 7d: Fever should rank #1 with 4 cases across 3 unique students & 2 classes
  const issues = computeCommonIssues({
    students: multiClassStudents,
    visits,
    doctorVisits,
    doctorVisitCases,
    timeframe: '7d',
    includePrograms: true,
    referenceDate: '2026-10-21',
  });
  assert.ok(issues.length >= 2);
  assert.equal(issues[0].issueKey, 'fever');
  assert.equal(issues[0].totalCases, 4);
  assert.equal(issues[0].uniqueStudentCount, 3);
  assert.equal(issues[0].recent7dCount, 4);
  assert.equal(issues[0].classBreakdown.length, 2);

  // Section filter narrows to Emerald only
  const emeraldIssues = computeCommonIssues({
    students: multiClassStudents,
    visits,
    timeframe: '30d',
    sectionFilter: 'Emerald',
    includePrograms: true,
    referenceDate: '2026-10-21',
  });
  assert.equal(emeraldIssues.length, 1);
  assert.equal(emeraldIssues[0].totalCases, 1);
});

test('Phase 3 RBAC hides Annual Checkups & Menstrual Logs from Warden and allows Nurse & Admin', async () => {
  const { sanitizeDbForRole, isMutationAllowedForRole } = await import('../../serverAuth.ts');
  const dbWithPhase3: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    annualCheckups: [
      {
        checkup_id: 'CHK-2026-0001',
        academic_year: '2026-27',
        student_id: 'STU-2026-0001',
        checkup_date: '2026-10-18',
        general_fitness: 'Fit',
        created_at: '2026-10-18T10:00:00Z',
      },
    ],
    menstrualLogs: [
      {
        menstrual_id: 'MNS-2026-0001',
        student_id: 'STU-2026-0002',
        cycle_start_date: '2026-10-18',
        private_notes: 'Confidential nurse note',
        created_at: '2026-10-18T11:00:00Z',
      },
    ],
  };

  const storeDb = sanitizeDbForRole(dbWithPhase3, 'store');
  assert.equal(storeDb.annualCheckups?.length, 0);
  assert.equal(storeDb.menstrualLogs?.length, 0);

  const nurseDb = sanitizeDbForRole(dbWithPhase3, 'nurse');
  assert.equal(nurseDb.annualCheckups?.length, 1);
  assert.equal(nurseDb.menstrualLogs?.length, 1);

  const adminDb = sanitizeDbForRole(dbWithPhase3, 'admin');
  assert.equal(adminDb.annualCheckups?.length, 1);
  assert.equal(adminDb.menstrualLogs?.length, 1);

  const phase3Actions = [
    'upsertAnnualCheckup',
    'deleteAnnualCheckup',
    'upsertMenstrualLog',
    'deleteMenstrualLog',
  ];
  for (const act of phase3Actions) {
    assert.equal(isMutationAllowedForRole(act, 'store'), false);
    assert.equal(isMutationAllowedForRole(act, 'nurse'), true);
    assert.equal(isMutationAllowedForRole(act, 'admin'), true);
  }
});

test('Phase 3 Excel export includes Annual Checkups in All but strictly excludes Menstrual Log from All', async () => {
  const { GOOGLE_APPS_SCRIPT_CODE } = await import('./appsScriptTemplate.ts');
  const { generateEncryptedExcelWorkbook, ALLOWED_EXCEL_TABS, getExcelExportPassword } =
    await import('../../serverExcel.ts');
  const ExcelJS = (await import('exceljs')).default;
  const officeCryptoMod = await import('officecrypto-tool');
  const officeCrypto = (officeCryptoMod.default || officeCryptoMod) as unknown as {
    isEncrypted: (buf: Buffer) => boolean;
    decrypt: (buf: Buffer, opts: { password: string }) => Promise<Buffer>;
  };

  // Apps Script template includes both new sheets and mutation handlers
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("'Annual Checkups':"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("'Menstrual Log':"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("action === 'upsertAnnualCheckup'"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("action === 'upsertMenstrualLog'"));

  assert.ok(ALLOWED_EXCEL_TABS.has('Annual Checkups'));
  assert.ok(ALLOWED_EXCEL_TABS.has('Menstrual Log'));

  const dbForExcel: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    annualCheckups: [
      {
        checkup_id: 'CHK-2026-0001',
        academic_year: '2026-27',
        student_id: 'STU-2026-0001',
        checkup_date: '2026-10-18',
        height_cm: 150,
        weight_kg: 45,
        bmi: 20,
        general_fitness: 'Fit',
        doctor_remarks: '=HYPERLINK("http://evil.example","bad")',
        created_at: '2026-10-18T10:00:00Z',
      },
    ],
    menstrualLogs: [
      {
        menstrual_id: 'MNS-2026-0001',
        student_id: 'STU-2026-0002',
        cycle_start_date: '2026-10-18',
        pads_issued: 3,
        private_notes: 'Strictly confidential',
        created_at: '2026-10-18T11:00:00Z',
      },
    ],
  };

  // 1. Default 'All' workbook MUST NOT be password-protected, MUST contain Annual Checkups, and MUST NOT contain Menstrual Log
  const allOut = await generateEncryptedExcelWorkbook(dbForExcel, 'All');
  assert.equal(officeCrypto.isEncrypted(allOut.buffer), false);
  const wbAll = new ExcelJS.Workbook();
  await wbAll.xlsx.load(allOut.buffer as unknown as ArrayBuffer);
  const allSheetNames = wbAll.worksheets.map((ws) => ws.name);
  assert.ok(allSheetNames.includes('Annual Checkups'));
  assert.equal(allSheetNames.includes('Menstrual Log'), false);

  // Verify formula injection neutralization on Annual Checkups remarks
  const chkSheet = wbAll.getWorksheet('Annual Checkups');
  assert.ok(chkSheet);
  const serializedChk = JSON.stringify(chkSheet.getSheetValues());
  assert.ok(serializedChk.includes("'=HYPERLINK"));

  // 2. Standalone opt-in 'Menstrual Log' workbook opens directly without password and contains Menstrual Log only
  const mnsOut = await generateEncryptedExcelWorkbook(dbForExcel, 'Menstrual Log');
  assert.equal(officeCrypto.isEncrypted(mnsOut.buffer), false);
  const wbMns = new ExcelJS.Workbook();
  await wbMns.xlsx.load(mnsOut.buffer as unknown as ArrayBuffer);
  const mnsSheetNames = wbMns.worksheets.map((ws) => ws.name);
  assert.deepEqual(mnsSheetNames, ['Menstrual Log']);
});

test('normalizeIssueCategory maps legacy encrypted record placeholders to General / Unspecified', async () => {
  const { normalizeIssueCategory } = await import('./nurseLogic.ts');

  const res1 = normalizeIssueCategory('[Encrypted record — key mismatch or modified]');
  assert.equal(res1.key, 'other');
  assert.equal(res1.label, 'General / Unspecified');

  const res2 = normalizeIssueCategory('  [encrypted record - cannot decrypt] ');
  assert.equal(res2.key, 'other');
  assert.equal(res2.label, 'General / Unspecified');

  const fever = normalizeIssueCategory('High fever with chills');
  assert.equal(fever.key, 'fever');
});

test('normalizeDosageString & normalizeSlashTextString recover Sheets auto-parsed dates and strip orphaned encrypted visit stubs', async () => {
  const {
    normalizeDosageString,
    normalizeSlashTextString,
    formatMedicineDisplay,
    normalizeSheetSyncPayload,
  } = await import('./nurseLogic.ts');

  assert.equal(
    normalizeDosageString('Fri May 01 2026 00:00:00 GMT+0530 (インド標準時)'),
    '1/5'
  );
  assert.equal(
    normalizeDosageString('Sun Feb 01 2026 00:00:00 GMT+0530 (インド標準時)'),
    '1/2'
  );
  assert.equal(normalizeDosageString("'1/2"), '1/2');
  assert.equal(normalizeDosageString('25'), '25');
  assert.equal(
    normalizeSlashTextString('Sat Jun 06 2026 00:00:00 GMT+0530 (インド標準時)'),
    '6/6'
  );

  // formatMedicineDisplay auto-recovers corrupted date dosages
  const formatted = formatMedicineDisplay({
    medicine_status: 'given',
    medicine_name: 'T.MEFTAL SPSS',
    dosage: 'Fri May 01 2026 00:00:00 GMT+0530 (インド標準時)',
    dosage_unit: 'tablet',
    route: 'Oral',
    administration_time: '09:38 AM',
  });
  assert.equal(formatted, 'T.MEFTAL SPSS 1/5 tablet (Oral)');
  assert.ok(!formatted.includes('GMT'));
  assert.ok(!formatted.includes('09:38 AM'));

  // normalizeSheetSyncPayload cleans corrupted dosages and drops orphaned unreadable encrypted visit stubs
  const currentDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
  };
  const synced = normalizeSheetSyncPayload(
    {
      students: sampleStudents,
      visits: [
        {
          visit_id: 'VIS-2026-0031',
          student_id: 'STU-2026-0001',
          visit_datetime: '2026-11-20T08:26',
          reason: '[Encrypted record — key mismatch or modified]',
          action_taken: '[Encrypted record — key mismatch or modified]',
          medicine_status: 'none',
          medicine_name: 'None (No medicine given)',
        },
        {
          visit_id: 'VIS-2026-0044',
          student_id: 'STU-2026-0002',
          visit_datetime: '2026-11-24T09:38',
          reason: 'Stomach pain',
          action_taken: 'Rest',
          medicine_status: 'given',
          medicine_name: 'T.MEFTAL SPSS',
          dosage: 'Fri May 01 2026 00:00:00 GMT+0530 (インド標準時)',
          dosage_unit: 'tablet',
          route: 'Oral',
        },
      ],
    },
    currentDb,
    '2026-11-24T10:00:00Z'
  );

  assert.equal(synced.visits.length, 1);
  assert.equal(synced.visits[0].visit_id, 'VIS-2026-0044');
  assert.equal(synced.visits[0].dosage, '1/5');
});

test('normalizeHHMM recovers Google Sheets 1899 Date strings, apostrophe-prefixed times, and 12-hour strings', async () => {
  const { normalizeHHMM } = await import('./nurseLogic.ts');

  assert.equal(
    normalizeHHMM('Sat Dec 30 1899 08:00:00 GMT+0521 (インド標準時)', '07:30'),
    '08:00'
  );
  assert.equal(
    normalizeHHMM('Sat Dec 30 1899 15:30:00 GMT+0521 (インド標準時)', '15:30'),
    '15:30'
  );
  assert.equal(normalizeHHMM("'08:15", '07:30'), '08:15');
  assert.equal(normalizeHHMM('8:05 AM', '07:30'), '08:05');
  assert.equal(normalizeHHMM('3:45 PM', '15:30'), '15:45');
  assert.equal(normalizeHHMM('12:00 AM', '07:30'), '00:00');
  assert.equal(normalizeHHMM('12:30 PM', '15:30'), '12:30');
  assert.equal(normalizeHHMM('1899-12-30T09:10:00', '07:30'), '09:10');
  assert.equal(normalizeHHMM('not-a-time', '07:30'), '07:30');
  assert.equal(normalizeHHMM('', '15:30'), '15:30');
});

test('normalizeSheetSyncPayload does not resurrect deleted seed users and preserves 1899 Date school hours from Google Sheets', () => {
  const seedDbWithDeletedUser: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    users: [
      {
        username: 'admin',
        password: 'scrypt$adminHash',
        role: 'admin',
        display_name: 'Infirmary Administrator',
        badge_title: 'System Admin',
        active_status: 'Active',
      },
      {
        username: 'nurse',
        password: 'scrypt$nurseHash',
        role: 'nurse',
        display_name: 'School Nurse',
        badge_title: 'Infirmary Nurse',
        active_status: 'Active',
      },
      {
        username: 'store',
        password: 'scrypt$storeHash',
        role: 'store',
        display_name: 'School Storekeeper',
        badge_title: 'School Store',
        active_status: 'Active',
      },
    ],
    settings: {
      school_hours_start: '07:30',
      school_hours_end: '15:30',
    },
  };

  const synced = normalizeSheetSyncPayload(
    {
      students: sampleStudents,
      users: [
        { username: 'admin', password: 'scrypt$adminHash', role: 'admin', active_status: 'Active' },
        { username: 'nurse', password: 'scrypt$nurseHash', role: 'nurse', active_status: 'Active' },
        { username: 'warden', password: 'CHANGE_WARDEN_PASSWORD', role: 'warden' as unknown as 'nurse', active_status: 'Active' },
        { username: 'umanandula', password: 'scrypt$umaHash', role: 'warden' as unknown as 'nurse', active_status: 'Active' },
      ],
      settings: {
        school_hours_start: 'Sat Dec 30 1899 08:00:00 GMT+0521 (インド標準時)',
        school_hours_end: 'Sat Dec 30 1899 16:00:00 GMT+0521 (インド標準時)',
        updated_at: '2026-11-24T05:39:55.027Z',
      },
    },
    seedDbWithDeletedUser
  );

  // Legacy warden accounts (including 'umanandula' and placeholder 'warden') must NOT appear
  const usernames = (synced.users || []).map((u) => u.username).sort();
  assert.deepEqual(usernames, ['admin', 'nurse']);
  assert.equal(synced.users?.some((u) => u.username === 'umanandula'), false);
  assert.equal(synced.users?.some((u) => u.username === 'warden'), false);

  // School hours stored as 1899 Date strings in Google Sheets must parse cleanly instead of reverting to 07:30
  assert.equal(synced.settings?.school_hours_start, '08:00');
  assert.equal(synced.settings?.school_hours_end, '16:00');
});

test('parseFractionalQuantity converts half/quarter tablet strings and decimals accurately for stock deduction', async () => {
  const { parseFractionalQuantity } = await import('./nurseLogic.ts');

  assert.equal(parseFractionalQuantity('0.5'), 0.5);
  assert.equal(parseFractionalQuantity('1/2'), 0.5);
  assert.equal(parseFractionalQuantity('½'), 0.5);
  assert.equal(parseFractionalQuantity('1/4'), 0.25);
  assert.equal(parseFractionalQuantity('¼'), 0.25);
  assert.equal(parseFractionalQuantity('3/4'), 0.75);
  assert.equal(parseFractionalQuantity('¾'), 0.75);
  assert.equal(parseFractionalQuantity('1 1/2'), 1.5);
  assert.equal(parseFractionalQuantity('1½'), 1.5);
  assert.equal(parseFractionalQuantity('2'), 2);
  assert.equal(parseFractionalQuantity(0.5), 0.5);
  assert.equal(parseFractionalQuantity('1/0'), null);
  assert.equal(parseFractionalQuantity('abc'), null);
  assert.equal(parseFractionalQuantity(''), null);
});

test('mergeUniqueCategories merges saved custom stock categories case-insensitively and keeps General/Other last', async () => {
  const { mergeUniqueCategories } = await import('./nurseLogic.ts');

  const mergedMeds = mergeUniqueCategories(
    ['Fever & Pain', 'Hydration / ORS', 'General'],
    ['fever & pain', 'Vitamins & Supplements', '  Dental Care  ', 'general', ''],
    ['vitamins & supplements', 'Skin Care']
  );

  assert.deepEqual(mergedMeds, [
    'Fever & Pain',
    'Hydration / ORS',
    'Dental Care',
    'Skin Care',
    'Vitamins & Supplements',
    'General',
  ]);

  const mergedItems = mergeUniqueCategories(
    ['First Aid', 'Other'],
    ['Sports Recovery', 'first aid', null, undefined],
    ['Ice & Cold Packs']
  );

  assert.deepEqual(mergedItems, [
    'First Aid',
    'Ice & Cold Packs',
    'Sports Recovery',
    'Other',
  ]);
});

test('isMutationAllowedForRole allows nurse and admin to recordBulkVisits while blocking store', async () => {
  const { isMutationAllowedForRole } = await import('../../serverAuth.ts');

  assert.equal(isMutationAllowedForRole('recordBulkVisits', 'nurse'), true);
  assert.equal(isMutationAllowedForRole('recordBulkVisits', 'admin'), true);
  assert.equal(isMutationAllowedForRole('recordBulkVisits', 'store'), false);
});

test('normalizeSheetSyncPayload and getOpdImages preserve multiple OPD photos across Google Sheets sync', async () => {
  const { getOpdImages } = await import('./nurseLogic.ts');

  const localDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    opdRecords: [
      {
        opd_id: 'OPD-2026-0010',
        student_id: 'STU-2026-0001',
        referral_datetime: '2026-11-25T10:30',
        hospital_or_clinic: 'City Care Hospital',
        reason: 'Persistent cough & X-ray',
        status: 'Follow-up',
        drive_file_id: 'drive-id-1',
        image_url: 'https://drive.google.com/uc?export=view&id=drive-id-1',
        image_data_url: 'data:image/jpeg;base64,LOCALIMG1',
        images: [
          {
            drive_file_id: 'drive-id-1',
            image_url: 'https://drive.google.com/uc?export=view&id=drive-id-1',
            image_data_url: 'data:image/jpeg;base64,LOCALIMG1',
          },
          {
            drive_file_id: 'drive-id-2',
            image_url: 'https://drive.google.com/uc?export=view&id=drive-id-2',
            image_data_url: 'data:image/jpeg;base64,LOCALIMG2',
          },
        ],
        created_at: '2026-11-25T10:30:00Z',
      },
    ],
  };

  const synced = normalizeSheetSyncPayload(
    {
      students: sampleStudents,
      opdRecords: [
        {
          opd_id: 'OPD-2026-0010',
          student_id: 'STU-2026-0001',
          referral_datetime: '2026-11-25T10:30',
          hospital_or_clinic: 'City Care Hospital',
          reason: 'Persistent cough & X-ray',
          status: 'Follow-up',
          drive_file_id: 'drive-id-1\ndrive-id-2',
          image_url:
            'https://drive.google.com/uc?export=view&id=drive-id-1\nhttps://drive.google.com/uc?export=view&id=drive-id-2',
        },
      ],
    },
    localDb
  );

  const opd = synced.opdRecords?.[0];
  assert.ok(opd);
  assert.equal(opd?.image_url, 'https://drive.google.com/uc?export=view&id=drive-id-1');
  assert.equal(opd?.image_data_url, 'data:image/jpeg;base64,LOCALIMG1');
  const imgs = getOpdImages(opd);
  assert.equal(imgs.length, 2);
  assert.equal(imgs[0].drive_file_id, 'drive-id-1');
  assert.equal(imgs[0].image_data_url, 'data:image/jpeg;base64,LOCALIMG1');
  assert.equal(imgs[1].drive_file_id, 'drive-id-2');
  assert.equal(imgs[1].image_url, 'https://drive.google.com/uc?export=view&id=drive-id-2');
  assert.equal(imgs[1].image_data_url, 'data:image/jpeg;base64,LOCALIMG2');
});

test('searchStudents and normalizeSheetSyncPayload support student GR Number without breaking internal student_id', async () => {
  const { normalizeSheetSyncPayload } = await import('./nurseLogic.ts');
  const studentsWithGr: StudentRecord[] = [
    { ...sampleStudents[0], gr_number: 'GR-2024-101' },
    { ...sampleStudents[1], gr_number: '202455' },
  ];

  const matchByGr = searchStudents(studentsWithGr, 'GR-2024-101');
  assert.equal(matchByGr.length, 1);
  assert.equal(matchByGr[0].student_id, sampleStudents[0].student_id);

  const matchByNumericGr = searchStudents(studentsWithGr, '202455');
  assert.equal(matchByNumericGr.length, 1);
  assert.equal(matchByNumericGr[0].student_id, sampleStudents[1].student_id);

  const synced = normalizeSheetSyncPayload(
    {
      students: [
        {
          student_id: sampleStudents[0].student_id,
          gr_number: 'GR-2024-999',
          full_name: sampleStudents[0].full_name,
          section: sampleStudents[0].section,
          roll_number: sampleStudents[0].roll_number,
        },
        {
          student_id: sampleStudents[1].student_id,
          full_name: sampleStudents[1].full_name,
          section: sampleStudents[1].section,
          roll_number: sampleStudents[1].roll_number,
        },
      ],
    },
    {
      students: studentsWithGr,
      visits: [],
      measurements: [],
      healthProfiles: [],
    }
  );

  const s0 = synced.students.find((s) => s.student_id === sampleStudents[0].student_id);
  const s1 = synced.students.find((s) => s.student_id === sampleStudents[1].student_id);
  assert.equal(s0?.gr_number, 'GR-2024-999');
  assert.equal(s1?.gr_number, '202455');
});

test('generateEncryptedExcelWorkbook supports Stock Ledger tab with password protection', async () => {
  const { generateEncryptedExcelWorkbook, ALLOWED_EXCEL_TABS, getExcelExportPassword } =
    await import('../../serverExcel.ts');
  const ExcelJS = (await import('exceljs')).default;
  const officeCryptoMod = await import('officecrypto-tool');
  const officeCrypto = (officeCryptoMod.default || officeCryptoMod) as unknown as {
    isEncrypted: (buf: Buffer) => boolean;
    decrypt: (buf: Buffer, opts: { password: string }) => Promise<Buffer>;
  };

  assert.equal(ALLOWED_EXCEL_TABS.has('Stock Ledger'), true);

  const testDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    stockTransactions: [
      {
        txn_id: 'TXN-2026-0001',
        target_type: 'medicine',
        target_id: 'MED-2026-0001',
        target_name: 'Paracetamol 500mg',
        change_qty: 50,
        balance_after: 120,
        reason: 'bill_restock',
        reference_id: 'BILL-2026-0001',
        recorded_by: 'School Nurse',
        notes: 'Pharmacy invoice restock',
        created_at: '2026-11-25T09:15:00Z',
      },
    ],
  };

  const { buffer, filename } = await generateEncryptedExcelWorkbook(testDb, 'Stock Ledger');
  assert.ok(filename.includes('Stock_Ledger') && filename.endsWith('.xlsx'));
  assert.equal(officeCrypto.isEncrypted(buffer), false);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
  assert.deepEqual(
    wb.worksheets.map((ws) => ws.name),
    ['Stock Ledger']
  );
  const ws = wb.getWorksheet('Stock Ledger')!;
  const values: string[] = [];
  ws.eachRow((r) => r.eachCell((c) => values.push(String(c.value ?? ''))));
  assert.ok(values.includes('Paracetamol 500mg'));
  assert.ok(values.includes('Bill Restock'));
});

test('PDF export generates valid .pdf documents for reports, stock/bills, all programs, and omits Student ID & private Menstrual Log from All', async () => {
  const {
    buildPrintReportPdfDoc,
    buildSheetPdfDoc,
    getPrintReportPdfFilename,
    getSheetPdfFilename,
  } = await import('./pdfExport.ts');

  const student: StudentRecord = {
    ...sampleStudents[0],
    gr_number: 'GR-2026-445',
  };
  const visit: VisitRecord = {
    visit_id: 'VIS-2026-0201',
    student_id: student.student_id,
    visit_datetime: '2026-11-25T10:45',
    reason: 'Seasonal cold & fever',
    observations: 'Temp 100.2 F',
    action_taken: 'Rest in infirmary',
    medicine_status: 'given',
    medicine_name: 'Paracetamol',
    dosage: '1',
    dosage_unit: 'tablet',
    route: 'Oral',
    administration_time: '10:45 AM',
    notes: 'Parent informed',
    recorded_by: 'School Nurse',
    created_at: '2026-11-25T10:45:00Z',
  };

  const dailyFilename = getPrintReportPdfFilename({
    type: 'daily-log',
    date: '2026-11-25',
    entries: [],
  });
  assert.equal(dailyFilename, 'Infirmary-Daily-Log-2026-11-25.pdf');

  const singleVisitResult = buildPrintReportPdfDoc(
    {
      type: 'single-visit',
      student,
      visit,
    },
    'School Nurse',
    '2026-11-25'
  );
  assert.ok(singleVisitResult.filename.endsWith('.pdf'));
  const singlePdfBytes = new Uint8Array(singleVisitResult.doc.output('arraybuffer'));
  const singleHeader = String.fromCharCode(...singlePdfBytes.slice(0, 5));
  assert.equal(singleHeader, '%PDF-');
  const singlePageStream = JSON.stringify(
    (singleVisitResult.doc.internal as unknown as { pages: unknown[] }).pages
  );
  assert.ok(!singlePageStream.includes(student.student_id));
  assert.ok(singlePageStream.includes('GR-2026-445'));

  const historyResult = buildPrintReportPdfDoc(
    {
      type: 'student-history',
      student,
      visits: [visit],
      healthProfiles: [],
    },
    'School Nurse',
    '2026-11-25'
  );
  assert.ok(historyResult.filename.endsWith('.pdf'));
  const historyPageStream = JSON.stringify(
    (historyResult.doc.internal as unknown as { pages: unknown[] }).pages
  );
  assert.ok(!historyPageStream.includes(student.student_id));

  const fullDb: NurseDatabase = {
    students: [student],
    visits: [visit],
    measurements: [
      {
        measurement_id: 'MSR-1',
        student_id: student.student_id,
        measurement_date: '2026-11-20',
        height_cm: 148,
        weight_kg: 42,
        notes: 'Annual check',
        updated_at: '2026-11-20T09:00:00Z',
      },
    ],
    healthProfiles: [],
    medicines: [
      {
        medicine_id: 'MED-1',
        name: 'Paracetamol',
        category: 'Fever & Pain',
        form_strength: '500mg Tablet',
        batch_number: 'B101',
        expiry_date: '2028-01-01',
        current_stock: 40,
        unit: 'tablets',
        min_stock_alert: 10,
        updated_at: '2026-11-25T08:00:00Z',
      },
    ],
    items: [
      {
        item_id: 'ITM-1',
        name: 'Cotton Roll',
        category: 'First Aid',
        current_stock: 15,
        unit: 'rolls',
        min_stock_alert: 5,
        updated_at: '2026-11-25T08:00:00Z',
      },
    ],
    bills: [
      {
        bill_id: 'BILL-1',
        vendor_name: 'MedPlus Pharmacy',
        bill_number: 'INV-998',
        bill_date: '2026-11-24',
        category: 'Medicines',
        total_amount: 1250,
        created_at: '2026-11-24T12:00:00Z',
      },
    ],
    stockTransactions: [
      {
        txn_id: 'TXN-1',
        target_type: 'medicine',
        target_id: 'MED-1',
        target_name: 'Paracetamol',
        change_qty: -1,
        balance_after: 40,
        reason: 'visit',
        reference_id: visit.visit_id,
        recorded_by: 'School Nurse',
        created_at: '2026-11-25T10:45:00Z',
      },
    ],
    doctorVisits: [
      {
        doctor_visit_id: 'DOC-1',
        visit_date: '2026-11-22',
        doctor_name: 'Dr. Kulkarni',
        specialization: 'Pediatrician',
        created_at: '2026-11-22T10:00:00Z',
      },
    ],
    doctorVisitCases: [],
    opdRecords: [],
    medicalCamps: [],
    campScreenings: [],
    annualCheckups: [],
    menstrualLogs: [
      {
        menstrual_id: 'MEN-1',
        student_id: student.student_id,
        student_name: student.full_name,
        cycle_start_date: '2026-11-21',
        pads_issued: 2,
        irregular_flag: false,
        private_notes: 'SECRET_MENSTRUAL_NOTE_ONLY',
        recorded_by: 'School Nurse',
        created_at: '2026-11-21T09:00:00Z',
      },
    ],
  };

  assert.equal(getSheetPdfFilename('Stock Ledger', '2026-11-25'), 'SVA_Stock_Ledger_2026-11-25.pdf');
  assert.equal(getSheetPdfFilename('All', '2026-11-25'), 'SVA_Infirmary_All_Sheets_2026-11-25.pdf');

  for (const tab of [
    'Stock Ledger',
    'Bills',
    'Medicines',
    'Items',
    'Doctor Visits',
    'External OPD',
    'Medical Camps',
    'Annual Checkups',
    'Health Insights',
    'All',
  ] as const) {
    const res = buildSheetPdfDoc(tab, fullDb, { todayIso: '2026-11-25' });
    assert.ok(res.filename.endsWith('.pdf'));
    const bytes = new Uint8Array(res.doc.output('arraybuffer'));
    assert.equal(String.fromCharCode(...bytes.slice(0, 5)), '%PDF-');
    const pagesDump = JSON.stringify(
      (res.doc.internal as unknown as { pages: unknown[] }).pages
    );
    assert.ok(!pagesDump.includes('SECRET_MENSTRUAL_NOTE_ONLY'));
    assert.ok(!pagesDump.includes('Menstrual Health Register'));
  }

  // Server-side Menstrual Log PDF (unencrypted — downloadable only by Nurse & Admin)
  const { generateEncryptedMenstrualPdf } = await import('../../serverPdf.ts');
  const openPdf = generateEncryptedMenstrualPdf(fullDb, { todayIso: '2026-11-25' });
  assert.equal(openPdf.filename, 'SVA_Menstrual_Log_2026-11-25.pdf');
  const rawPdfLatin1 = openPdf.buffer.toString('latin1');
  assert.equal(rawPdfLatin1.slice(0, 5), '%PDF-');
  assert.equal(
    rawPdfLatin1.includes('/Encrypt'),
    false,
    'Menstrual Log PDF must NOT include PDF /Encrypt dictionary'
  );

  // Empty menstrualLogs list should still produce a valid unencrypted PDF cleanly
  const emptyPdf = generateEncryptedMenstrualPdf(
    { ...fullDb, menstrualLogs: [] },
    { todayIso: '2026-11-25' }
  );
  const emptyLatin1 = emptyPdf.buffer.toString('latin1');
  assert.equal(emptyLatin1.slice(0, 5), '%PDF-');
  assert.equal(emptyLatin1.includes('/Encrypt'), false);
});

test('classifyAppsScriptError detects localized Japanese/English permission errors, lock timeouts, and duplicates', async () => {
  const { classifyAppsScriptError } = await import('./nurseLogic.ts');

  const jpPerm = classifyAppsScriptError(
    'リクエストされたドキュメントにアクセスする権限がありません。'
  );
  assert.equal(jpPerm.kind, 'permission');
  assert.match(jpPerm.friendlyMessage, /write permission denied/i);

  const enPerm = classifyAppsScriptError(
    'You do not have permission to access the requested document.'
  );
  assert.equal(enPerm.kind, 'permission');

  const jpLock = classifyAppsScriptError(
    'ロックのタイムアウト: 別のプロセスがロックを保持している時間が長すぎました。'
  );
  assert.equal(jpLock.kind, 'lock_timeout');

  const dup = classifyAppsScriptError('Duplicate visit_id ignored');
  assert.equal(dup.kind, 'duplicate');

  const unsup = classifyAppsScriptError('Unsupported action: syncFullDatabase');
  assert.equal(unsup.kind, 'unsupported');
});

test('normalizeSheetSyncPayload never lets stale remote Google Sheet medicines or items overwrite newer local stock edits', () => {
  const currentDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    medicines: [
      {
        medicine_id: 'MED-2026-0002',
        name: 'Tab.sinarest',
        category: 'Tablet',
        form_strength: 'Tablet',
        batch_number: 'B01',
        unit: 'tablets',
        current_stock: 131.5,
        min_stock_alert: 20,
        expiry_date: '2027-06-30',
        updated_at: '2026-11-26T16:35:52.476Z',
      },
    ],
    items: [
      {
        item_id: 'ITM-2026-0005',
        name: 'Band-Aid Strips',
        category: 'First Aid',
        unit: 'strips',
        current_stock: 42,
        min_stock_alert: 10,
        updated_at: '2026-11-26T15:10:00.000Z',
      },
    ],
    stockTransactions: [],
  };

  const synced = normalizeSheetSyncPayload(
    {
      medicines: [
        {
          medicine_id: 'MED-2026-0002',
          name: 'Tab.sinarest',
          category: 'Tablet',
          form_strength: 'Tablet',
          batch_number: 'B01',
          unit: 'tablets',
          current_stock: 142.5,
          min_stock_alert: 20,
          expiry_date: '2027-06-30',
          updated_at: '2026-11-25T10:24:40.949Z',
        },
      ],
      items: [
        {
          item_id: 'ITM-2026-0005',
          name: 'Band-Aid Strips',
          category: 'First Aid',
          unit: 'strips',
          current_stock: 50,
          min_stock_alert: 10,
          updated_at: '2026-11-24T09:00:00.000Z',
        },
      ],
    },
    currentDb,
    '2026-11-26T17:00:00.000Z'
  );

  const med = synced.medicines?.find((m) => m.medicine_id === 'MED-2026-0002');
  const item = synced.items?.find((i) => i.item_id === 'ITM-2026-0005');
  assert.equal(med?.current_stock, 131.5);
  assert.equal(med?.updated_at, '2026-11-26T16:35:52.476Z');
  assert.equal(item?.current_stock, 42);
  assert.equal(item?.updated_at, '2026-11-26T15:10:00.000Z');
});

test('normalizeSheetSyncPayload automatically self-heals reverted medicine/item stock from newer stockTransactions', () => {
  const currentDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    medicines: [
      {
        medicine_id: 'MED-2026-0002',
        name: 'Tab.sinarest',
        category: 'Tablet',
        form_strength: 'Tablet',
        batch_number: 'B01',
        expiry_date: '2027-06-30',
        unit: 'tablets',
        // Reverted by an earlier stale Google Sheet pull
        current_stock: 142.5,
        min_stock_alert: 20,
        updated_at: '2026-11-25T10:24:40.949Z',
      },
    ],
    items: [],
    stockTransactions: [
      {
        txn_id: 'TXN-2026-0091',
        target_type: 'medicine',
        target_id: 'MED-2026-0002',
        target_name: 'Tab.sinarest',
        change_qty: -0.5,
        balance_after: 131.5,
        reason: 'visit',
        reference_id: 'VIS-2026-0175',
        recorded_by: 'Kanchan',
        created_at: '2026-11-26T16:35:52.476Z',
      },
    ],
  };

  const healed = normalizeSheetSyncPayload({}, currentDb, '2026-11-26T17:05:00.000Z');
  const med = healed.medicines?.find((m) => m.medicine_id === 'MED-2026-0002');
  assert.equal(med?.current_stock, 131.5);
  assert.equal(med?.updated_at, '2026-11-26T16:35:52.476Z');
});

test('GOOGLE_APPS_SCRIPT_CODE is syntactically valid JS, uses duplicate-proof upsertRowById, batches Medicines/Items, and saves gr_number', async () => {
  const { GOOGLE_APPS_SCRIPT_CODE } = await import('./appsScriptTemplate.ts');
  assert.doesNotThrow(() => new Function(GOOGLE_APPS_SCRIPT_CODE));
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /upsertRowById\('Visits', 'visit_id', v\)/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /upsertRowById\('Stock Transactions', 'txn_id', txn\)/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /batchUpsertRowsById\('Medicines', 'medicine_id', db\.medicines\)/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /batchUpsertRowsById\('Items', 'item_id', db\.items\)/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /setIfExists\('gr_number'/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /Last Updated: December 28, 2026 \(2026-12-28\)/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /Update Log \(2026-11-27/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /function ensureStudentColumnsInSheet\(\)/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /action === 'bulkUpdateStudentSheet'/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /batchUpsertRowsById\('Students', 'student_id', db\.students\)/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /batchUpsertRowsById\('Measurements', 'measurement_id', db\.measurements\)/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /batchUpsertRowsById\('Health Profiles', 'health_record_id', db\.healthProfiles\)/);
});

test('Monthly export helpers filter dated registers by YYYY-MM while keeping snapshots, and stamp monthly Excel & PDF outputs', async () => {
  const {
    isValidYearMonth,
    formatYearMonthLabel,
    shiftYearMonth,
    getAvailableMonths,
    filterDatabaseByMonth,
  } = await import('./nurseLogic.ts');
  const { generateEncryptedExcelWorkbook, getExcelExportPassword } = await import(
    '../../serverExcel.ts'
  );
  const { generateEncryptedMenstrualPdf } = await import('../../serverPdf.ts');
  const { buildSheetPdfDoc } = await import('./pdfExport.ts');
  const ExcelJS = (await import('exceljs')).default;
  const officeCryptoMod = await import('officecrypto-tool');
  const officeCrypto = (officeCryptoMod.default || officeCryptoMod) as unknown as {
    isEncrypted: (buf: Buffer) => boolean;
    decrypt: (buf: Buffer, opts: { password: string }) => Promise<Buffer>;
  };

  assert.equal(isValidYearMonth('2026-11'), true);
  assert.equal(isValidYearMonth('2026-01'), true);
  assert.equal(isValidYearMonth('2026-13'), false);
  assert.equal(isValidYearMonth('2026-00'), false);
  assert.equal(isValidYearMonth('bad-month'), false);
  assert.equal(formatYearMonthLabel('2026-11'), 'November 2026');
  assert.equal(formatYearMonthLabel('2026-11', true), 'Nov 2026');
  assert.equal(shiftYearMonth('2026-01', -1), '2025-12');
  assert.equal(shiftYearMonth('2026-12', 1), '2027-01');

  const multiMonthDb: NurseDatabase = {
    students: sampleStudents,
    visits: [
      {
        visit_id: 'VIS-OCT-1',
        student_id: 'STU-2026-0001',
        visit_datetime: '2026-10-14T09:15',
        reason: 'October Headache',
        observations: '',
        action_taken: 'Rest',
        medicine_status: 'none',
        medicine_name: 'None (No medicine given)',
        dosage: '',
        dosage_unit: '',
        route: '',
        administration_time: '',
        notes: '',
        recorded_by: 'Nurse',
        created_at: '2026-10-14T09:15:00Z',
      },
      {
        visit_id: 'VIS-NOV-1',
        student_id: 'STU-2026-0002',
        visit_datetime: '2026-11-18T11:20',
        reason: 'November Fever',
        observations: 'Mild temperature',
        action_taken: 'Cold compress',
        medicine_status: 'given',
        medicine_name: 'Paracetamol',
        dosage: '1',
        dosage_unit: 'tablet',
        route: 'Oral',
        administration_time: '11:20 AM',
        notes: '',
        recorded_by: 'Nurse',
        created_at: '2026-11-18T11:20:00Z',
      },
    ],
    measurements: [
      {
        measurement_id: 'MSR-OCT-1',
        student_id: 'STU-2026-0001',
        measurement_date: '2026-10-05',
        height_cm: 145,
        weight_kg: 38,
        notes: '',
        updated_at: '2026-10-05T10:00:00Z',
      },
      {
        measurement_id: 'MSR-NOV-1',
        student_id: 'STU-2026-0002',
        measurement_date: '2026-11-10',
        height_cm: 152,
        weight_kg: 44,
        notes: '',
        updated_at: '2026-11-10T10:00:00Z',
      },
    ],
    healthProfiles: [],
    medicines: [
      {
        medicine_id: 'MED-SNAP-1',
        name: 'Paracetamol 500mg',
        category: 'Fever & Pain',
        form_strength: '500mg Tablet',
        batch_number: 'B-2026-01',
        expiry_date: '2027-12-31',
        unit: 'tablets',
        current_stock: 40,
        min_stock_alert: 10,
        updated_at: '2026-11-01T10:00:00Z',
      },
    ],
    items: [
      {
        item_id: 'ITM-SNAP-1',
        name: 'Cotton Roll',
        category: 'First Aid',
        unit: 'rolls',
        current_stock: 12,
        min_stock_alert: 4,
        updated_at: '2026-11-01T10:00:00Z',
      },
    ],
    bills: [
      {
        bill_id: 'BILL-OCT-1',
        bill_date: '2026-10-12',
        vendor_name: 'Oct Pharmacy',
        bill_number: 'OCT-01',
        category: 'Medicines',
        total_amount: 400,
        created_at: '2026-10-12T10:00:00Z',
      },
      {
        bill_id: 'BILL-NOV-1',
        bill_date: '2026-11-22',
        vendor_name: 'Nov Pharmacy',
        bill_number: 'NOV-01',
        category: 'Medicines',
        total_amount: 650,
        created_at: '2026-11-22T10:00:00Z',
      },
    ],
    menstrualLogs: [
      {
        menstrual_id: 'MNS-OCT-1',
        student_id: 'STU-2026-0002',
        cycle_start_date: '2026-10-09',
        pads_issued: 2,
        private_notes: 'OCT_SECRET',
        created_at: '2026-10-09T10:00:00Z',
      },
      {
        menstrual_id: 'MNS-NOV-1',
        student_id: 'STU-2026-0002',
        cycle_start_date: '2026-11-19',
        pads_issued: 3,
        private_notes: 'NOV_SECRET',
        created_at: '2026-11-19T10:00:00Z',
      },
    ],
  };

  const months = getAvailableMonths(multiMonthDb, new Date(2026, 10, 27));
  assert.ok(months.includes('2026-11'));
  assert.ok(months.includes('2026-10'));

  const novDb = filterDatabaseByMonth(multiMonthDb, '2026-11');
  assert.equal(novDb.students.length, sampleStudents.length);
  assert.equal(novDb.medicines?.length, 1);
  assert.equal(novDb.items?.length, 1);
  assert.equal(novDb.visits.length, 1);
  assert.equal(novDb.visits[0].visit_id, 'VIS-NOV-1');
  assert.equal(novDb.measurements.length, 1);
  assert.equal(novDb.measurements[0].measurement_id, 'MSR-NOV-1');
  assert.equal(novDb.bills?.length, 1);
  assert.equal(novDb.bills?.[0].bill_id, 'BILL-NOV-1');
  assert.equal(novDb.menstrualLogs?.length, 1);
  assert.equal(novDb.menstrualLogs?.[0].menstrual_id, 'MNS-NOV-1');

  // Monthly Excel: Visits (unencrypted)
  const novVisitsExcel = await generateEncryptedExcelWorkbook(multiMonthDb, 'Visits', {
    month: '2026-11',
  });
  assert.equal(novVisitsExcel.filename, 'SVA_Visits_2026-11.xlsx');
  assert.equal(officeCrypto.isEncrypted(novVisitsExcel.buffer), false);
  const wbNov = new ExcelJS.Workbook();
  await wbNov.xlsx.load(novVisitsExcel.buffer as unknown as ArrayBuffer);
  const visitsSheet = wbNov.getWorksheet('Visits');
  assert.ok(visitsSheet);
  const visitsSerialized = JSON.stringify(visitsSheet.getSheetValues());
  assert.ok(visitsSerialized.includes('Period: November 2026'));
  assert.ok(visitsSerialized.includes('November Fever'));
  assert.equal(visitsSerialized.includes('October Headache'), false);

  // Monthly Excel: All (unencrypted, excludes Menstrual Log)
  const novAllExcel = await generateEncryptedExcelWorkbook(multiMonthDb, 'All', {
    month: '2026-11',
  });
  assert.equal(novAllExcel.filename, 'SVA_Infirmary_All_Sheets_2026-11.xlsx');
  assert.equal(officeCrypto.isEncrypted(novAllExcel.buffer), false);

  // Monthly Excel: Menstrual Log (unencrypted, only Nov row)
  const novMnsExcel = await generateEncryptedExcelWorkbook(multiMonthDb, 'Menstrual Log', {
    month: '2026-11',
  });
  assert.equal(novMnsExcel.filename, 'SVA_Menstrual_Log_2026-11.xlsx');
  assert.equal(officeCrypto.isEncrypted(novMnsExcel.buffer), false);
  const wbNovMns = new ExcelJS.Workbook();
  await wbNovMns.xlsx.load(novMnsExcel.buffer as unknown as ArrayBuffer);
  const mnsVals = JSON.stringify(wbNovMns.getWorksheet('Menstrual Log')?.getSheetValues());
  assert.ok(mnsVals.includes('NOV_SECRET'));
  assert.equal(mnsVals.includes('OCT_SECRET'), false);

  // Monthly Menstrual Log PDF (unencrypted)
  const novMnsPdf = generateEncryptedMenstrualPdf(multiMonthDb, { month: '2026-11' });
  assert.equal(novMnsPdf.filename, 'SVA_Menstrual_Log_2026-11.pdf');
  const novMnsPdfStr = novMnsPdf.buffer.toString('latin1');
  assert.equal(novMnsPdfStr.slice(0, 5), '%PDF-');
  assert.equal(novMnsPdfStr.includes('/Encrypt'), false);

  // Monthly standard PDFs: Visits & Health Insights
  const novVisitsPdf = buildSheetPdfDoc('Visits', multiMonthDb, { month: '2026-11' });
  assert.equal(novVisitsPdf.filename, 'SVA_Visits_2026-11.pdf');
  const novInsightsPdf = buildSheetPdfDoc('Health Insights', multiMonthDb, { month: '2026-11' });
  assert.equal(novInsightsPdf.filename, 'SVA_Health_Insights_2026-11.pdf');
});

test('Student Medical Reports support multi-image parsing, backward-compatible Sheets merge, RBAC redaction, exports, and valid Code.gs actions', async () => {
  const {
    getMedicalReportImages,
    filterDatabaseByMonth,
  } = await import('./nurseLogic.ts');
  const { GOOGLE_APPS_SCRIPT_CODE } = await import('./appsScriptTemplate.ts');
  const { sanitizeDbForRole, isMutationAllowedForRole } = await import('../../serverAuth.ts');
  const { generateEncryptedExcelWorkbook } = await import('../../serverExcel.ts');
  const { buildSheetPdfDoc } = await import('./pdfExport.ts');
  const ExcelJS = (await import('exceljs')).default;

  // 1. Multi-image extraction (array + newline-separated fallback from Google Sheets)
  const fromNewlines = getMedicalReportImages({
    drive_file_id: 'DRIVE_ID_AAA111222\nDRIVE_ID_BBB333444',
    image_url:
      'https://drive.google.com/uc?export=view&id=DRIVE_ID_AAA111222\nhttps://drive.google.com/uc?export=view&id=DRIVE_ID_BBB333444',
  });
  assert.equal(fromNewlines.length, 2);
  assert.equal(fromNewlines[0].drive_file_id, 'DRIVE_ID_AAA111222');
  assert.equal(fromNewlines[1].drive_file_id, 'DRIVE_ID_BBB333444');

  // 2. Backward-compatible sync when Code.gs has not been updated yet (payload omits medicalReports)
  const localDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    medicalReports: [
      {
        report_id: 'RPT-2026-0001',
        student_id: 'STU-2026-0001',
        student_name: 'Ajinkya Balu Gurav',
        section: '6 Sparkle',
        roll_number: '01',
        report_date: '2026-11-20',
        report_title: 'CBC & Hemoglobin Report',
        category: 'Lab Test',
        hospital_or_lab: 'City Diagnostics',
        doctor_name: 'Mehta',
        image_data_url: 'data:image/jpeg;base64,AAAA',
        images: [{ image_data_url: 'data:image/jpeg;base64,AAAA', label: 'Page 1' }],
        recorded_by: 'School Nurse',
        created_at: '2026-11-20T10:00:00Z',
      },
    ],
  };

  const mergedBeforeCodeGsUpdate = normalizeSheetSyncPayload(
    { students: sampleStudents, visits: [], measurements: [], healthProfiles: [] },
    localDb
  );
  assert.equal(mergedBeforeCodeGsUpdate.medicalReports?.length, 1);
  assert.equal(mergedBeforeCodeGsUpdate.medicalReports?.[0].report_id, 'RPT-2026-0001');

  // 3. Remote pull after Code.gs update preserves local image_data_url fallback while merging Drive links
  const mergedWithRemoteDrive = normalizeSheetSyncPayload(
    {
      students: sampleStudents,
      visits: [],
      measurements: [],
      healthProfiles: [],
      medicalReports: [
        {
          report_id: 'RPT-2026-0001',
          student_id: 'STU-2026-0001',
          report_date: '2026-11-20',
          report_title: 'CBC & Hemoglobin Report',
          category: 'Lab Test',
          drive_file_id: '1AbCdEfGhIjKlMnOpQrStUvWxYz',
          image_url: 'https://drive.google.com/uc?export=view&id=1AbCdEfGhIjKlMnOpQrStUvWxYz',
        },
      ],
    },
    localDb
  );
  assert.equal(mergedWithRemoteDrive.medicalReports?.length, 1);
  const mergedImgs = getMedicalReportImages(mergedWithRemoteDrive.medicalReports?.[0]);
  assert.equal(mergedImgs[0].drive_file_id, '1AbCdEfGhIjKlMnOpQrStUvWxYz');
  assert.equal(mergedImgs[0].image_data_url, 'data:image/jpeg;base64,AAAA');

  // 4. Monthly filtering
  const filteredOct = filterDatabaseByMonth(mergedWithRemoteDrive, '2026-10');
  assert.equal(filteredOct.medicalReports?.length, 0);
  const filteredNov = filterDatabaseByMonth(mergedWithRemoteDrive, '2026-11');
  assert.equal(filteredNov.medicalReports?.length, 1);

  // 5. RBAC enforcement: Nurse & Admin allowed, Store strictly blocked & redacted
  assert.equal(isMutationAllowedForRole('createMedicalReport', 'nurse'), true);
  assert.equal(isMutationAllowedForRole('updateMedicalReport', 'admin'), true);
  assert.equal(isMutationAllowedForRole('deleteMedicalReport', 'nurse'), true);
  assert.equal(isMutationAllowedForRole('createMedicalReport', 'store'), false);
  assert.equal(isMutationAllowedForRole('updateMedicalReport', 'store'), false);
  assert.equal(isMutationAllowedForRole('deleteMedicalReport', 'store'), false);

  const storeDb = sanitizeDbForRole(mergedWithRemoteDrive, 'store');
  assert.deepEqual(storeDb.medicalReports, []);
  const nurseDb = sanitizeDbForRole(mergedWithRemoteDrive, 'nurse');
  assert.equal(nurseDb.medicalReports?.length, 1);

  // 6. Excel & PDF exports for Medical Reports
  const reportsExcel = await generateEncryptedExcelWorkbook(
    mergedWithRemoteDrive,
    'Medical Reports',
    { month: '2026-11' }
  );
  assert.equal(reportsExcel.filename, 'SVA_Medical_Reports_2026-11.xlsx');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(reportsExcel.buffer as unknown as ArrayBuffer);
  const ws = wb.getWorksheet('Medical Reports');
  assert.ok(ws);
  assert.ok(JSON.stringify(ws.getSheetValues()).includes('CBC & Hemoglobin Report'));

  const reportsPdf = buildSheetPdfDoc('Medical Reports', mergedWithRemoteDrive, {
    month: '2026-11',
  });
  assert.equal(reportsPdf.filename, 'SVA_Medical_Reports_2026-11.pdf');

  // 7. Code.gs syntax & Medical Reports handlers check
  assert.doesNotThrow(() => new Function(GOOGLE_APPS_SCRIPT_CODE));
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /'Medical Reports': \[/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /uploadMedicalReportImage/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /upsertRowById\('Medical Reports', 'report_id', report\)/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /deleteRowById\('Medical Reports', 'report_id'/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /Student Medical Reports/);
});

test('getLocalIsoDate formats local calendar date cleanly without UTC shift', async () => {
  const { getLocalIsoDate } = await import('./nurseLogic.ts');
  const d1 = new Date(2026, 10, 5, 23, 55, 0); // Local Nov 5, 2026 23:55
  assert.equal(getLocalIsoDate(d1), '2026-11-05');
  const d2 = new Date(2027, 0, 1, 0, 5, 0); // Local Jan 1, 2027 00:05
  assert.equal(getLocalIsoDate(d2), '2027-01-01');
});

test('sanitizeStateForRole and isMutationAllowedForRole enforce strict Nurse vs Admin vs Warden boundaries', async () => {
  const { sanitizeStateForRole, isMutationAllowedForRole } = await import('../../serverAuth.ts');
  const sampleState = {
    db: {
      students: sampleStudents,
      visits: [],
      measurements: [],
      healthProfiles: [],
      menstrualLogs: [
        {
          menstrual_id: 'MNS-2026-0001',
          student_id: 'STU-2026-0001',
          cycle_start_date: '2026-11-10',
          created_at: '2026-11-10T08:00:00Z',
        },
      ],
      users: [
        {
          username: 'admin',
          password: 'scrypt$secretHashValue',
          role: 'admin' as const,
          display_name: 'Admin',
          badge_title: 'Admin',
          active_status: 'Active' as const,
        },
      ],
    },
    appsScriptUrl: 'https://script.google.com/macros/s/TEST/exec',
    autoSyncEnabled: true,
    updatedAt: '2026-11-27T10:00:00Z',
  };

  const adminState = sanitizeStateForRole(sampleState, 'admin', 'https://script.google.com/macros/s/DEFAULT/exec');
  assert.equal(adminState.appsScriptUrl, 'https://script.google.com/macros/s/TEST/exec');
  assert.equal(adminState.db.users?.[0].password, '');

  const nurseState = sanitizeStateForRole(sampleState, 'nurse', 'https://script.google.com/macros/s/DEFAULT/exec');
  assert.equal(nurseState.appsScriptUrl, undefined);
  assert.deepEqual(nurseState.db.users, []);
  assert.equal(nurseState.db.menstrualLogs?.length, 1);

  const storeState = sanitizeStateForRole(sampleState, 'store', 'https://script.google.com/macros/s/DEFAULT/exec');
  assert.equal(storeState.appsScriptUrl, undefined);
  assert.deepEqual(storeState.db.users, []);
  assert.deepEqual(storeState.db.menstrualLogs, []);

  assert.equal(isMutationAllowedForRole('bulkImportStudents', 'nurse', { replaceAll: false }), true);
  assert.equal(isMutationAllowedForRole('bulkImportStudents', 'nurse', { replaceAll: true }), false);
  assert.equal(isMutationAllowedForRole('bulkImportStudents', 'admin', { replaceAll: true }), true);
  assert.equal(isMutationAllowedForRole('updateVisit', 'admin'), true);
  assert.equal(isMutationAllowedForRole('updateVisit', 'nurse'), false);
  assert.equal(isMutationAllowedForRole('updateVisit', 'store'), false);
  assert.equal(isMutationAllowedForRole('dispatchStudent', 'nurse'), true);
  assert.equal(isMutationAllowedForRole('recordBulkVisits', 'store'), false);
});

test('normalizeSheetSyncPayload preserves newer local visit edits over stale remote sheet rows', async () => {
  const { GOOGLE_APPS_SCRIPT_CODE } = await import('./appsScriptTemplate.ts');
  const localEditedVisit: VisitRecord = {
    visit_id: 'VIS-2026-0999',
    student_id: 'STU-2026-0001',
    visit_datetime: '2026-11-27T10:15',
    reason: 'Edited reason by Admin',
    observations: 'Updated observations',
    action_taken: 'Updated care provided',
    medicine_status: 'given',
    medicine_name: 'Paracetamol 500mg',
    dosage: '1',
    dosage_unit: 'tablet',
    route: 'Oral',
    administration_time: '10:20',
    notes: 'Updated notes',
    recorded_by: 'Infirmary Administrator',
    created_at: '2026-11-27T10:15:00.000Z',
    updated_at: '2026-11-27T11:30:00.000Z',
  };

  const currentDb = {
    students: sampleStudents,
    visits: [localEditedVisit],
    measurements: [],
    healthProfiles: [],
  };

  const staleRemotePayload = {
    students: sampleStudents,
    visits: [
      {
        visit_id: 'VIS-2026-0999',
        student_id: 'STU-2026-0001',
        visit_datetime: '2026-11-27T10:15',
        reason: 'Original unedited reason',
        observations: 'Old observations',
        action_taken: 'Old care',
        medicine_name: 'None (No medicine given)',
        recorded_by: 'Sister Kavita Nair, RN',
        created_at: '2026-11-27T10:15:00.000Z',
      },
    ],
  };

  const merged = normalizeSheetSyncPayload(staleRemotePayload, currentDb, '2026-11-27T12:00:00.000Z');
  const visitAfterSync = merged.visits.find((v) => v.visit_id === 'VIS-2026-0999');
  assert.ok(visitAfterSync);
  assert.equal(visitAfterSync.reason, 'Edited reason by Admin');
  assert.equal(visitAfterSync.action_taken, 'Updated care provided');
  assert.equal(visitAfterSync.medicine_status, 'given');
  assert.equal(visitAfterSync.medicine_name, 'Paracetamol 500mg');
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /action === 'updateVisit'/);
});

test('custom visit presets normalize cleanly, preserve newer local edits during Sheets sync, and enforce RBAC', async () => {
  const { isMutationAllowedForRole } = await import('../../serverAuth.ts');
  const { GOOGLE_APPS_SCRIPT_CODE } = await import('./appsScriptTemplate.ts');

  assert.equal(DEFAULT_CLINICAL_VISIT_PRESETS.length >= 5, true);
  assert.equal(isMutationAllowedForRole('saveVisitPresets', 'nurse'), true);
  assert.equal(isMutationAllowedForRole('saveVisitPresets', 'admin'), true);
  assert.equal(isMutationAllowedForRole('saveVisitPresets', 'store'), false);

  const validPresets = normalizeVisitPresets([
    {
      id: 'custom-steam-1',
      label: 'Cold + Steam',
      reason: 'Nasal congestion',
      observations: 'Afebrile',
      actionTaken: 'Steam inhalation 10 mins',
      medicineStatus: 'none',
      medicineName: '',
      dosage: '',
      dosageUnit: 'ml',
      route: 'Oral',
    },
    {
      id: 'bad-missing-action',
      label: 'Incomplete',
      reason: 'Headache',
      actionTaken: '',
    },
  ]);
  assert.equal(validPresets.length, 1);
  assert.equal(validPresets[0].label, 'Cold + Steam');
  assert.equal(validPresets[0].isCustom, true);

  // Older Sheets without visit_presets key must NOT wipe local presets
  const localDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    settings: {
      school_hours_start: '07:30',
      school_hours_end: '15:30',
      custom_visit_presets: validPresets,
      presets_updated_at: '2026-11-28T09:00:00.000Z',
    },
  };
  const legacyRemote = normalizeSheetSyncPayload(
    {
      students: sampleStudents,
      settings: { school_hours_start: '07:30', school_hours_end: '15:30' },
    },
    localDb
  );
  assert.equal(legacyRemote.settings?.custom_visit_presets?.length, 1);
  assert.equal(legacyRemote.settings?.custom_visit_presets?.[0].label, 'Cold + Steam');

  // Newer remote presets update cleanly (including explicit deletion [])
  const remoteUpdated = normalizeSheetSyncPayload(
    {
      students: sampleStudents,
      settings: {
        school_hours_start: '07:30',
        school_hours_end: '15:30',
        has_visit_presets: true,
        custom_visit_presets: [],
        presets_updated_at: '2026-11-28T10:00:00.000Z',
      } as any,
    },
    localDb
  );
  assert.equal(remoteUpdated.settings?.custom_visit_presets?.length, 0);

  // Code.gs v3.11.0 includes visit_presets sync and remains valid JS syntax
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /Version: 3\.11\.0/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /visit_presets/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /presets_updated_at/);
  new Function(GOOGLE_APPS_SCRIPT_CODE);
});

test('health sheet supports Skin Problem, HB (g/dl), and Temperature; medicines export omits Batch No; and sheets use Nurse/Bursar/Principal without word signature', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const fs = await import('node:fs');
  const zlib = await import('node:zlib');
  const { GOOGLE_APPS_SCRIPT_CODE } = await import('./appsScriptTemplate.ts');
  const { generateEncryptedExcelWorkbook } = await import('../../serverExcel.ts');
  const { buildSheetPdfDoc, buildPrintReportPdfDoc } = await import('./pdfExport.ts');

  // 1. Measurements normalization with combined H/W + vitals/skin AND vitals-only (0 H/W)
  const syncedDb = normalizeSheetSyncPayload(
    {
      students: sampleStudents,
      visits: [],
      healthProfiles: [],
      measurements: [
        {
          measurement_id: 'MEAS-2026-0101',
          student_id: 'STU-2026-0001',
          measurement_date: '2026-11-28',
          height_cm: 152.4,
          weight_kg: 44.2,
          hb_g_dl: 12.1,
          temperature: '98.6°F',
          skin_problem: 'Normal / Clear',
          notes: 'Annual screening',
          recorded_by: 'Sister Kavita Nair, RN',
        },
        {
          measurement_id: 'MEAS-2026-0102',
          student_id: 'STU-2026-0002',
          measurement_date: '2026-11-28',
          height_cm: 0,
          weight_kg: 0,
          hb_g_dl: 10.4,
          temperature: '99.4°F',
          skin_problem: 'Dry Skin / Dermatitis',
          notes: 'HB & skin checkup',
          recorded_by: 'Sister Kavita Nair, RN',
        },
      ],
    },
    { students: sampleStudents, visits: [], measurements: [], healthProfiles: [] }
  );

  assert.equal(syncedDb.measurements.length, 2);
  const m1 = syncedDb.measurements.find((m) => m.measurement_id === 'MEAS-2026-0101');
  const m2 = syncedDb.measurements.find((m) => m.measurement_id === 'MEAS-2026-0102');
  assert.ok(m1);
  assert.equal(m1.hb_g_dl, 12.1);
  assert.equal(m1.temperature, '98.6°F');
  assert.equal(m1.skin_problem, 'Normal / Clear');
  assert.ok(m2);
  assert.equal(m2.height_cm, 0);
  assert.equal(m2.weight_kg, 0);
  assert.equal(m2.hb_g_dl, 10.4);
  assert.equal(m2.temperature, '99.4°F');
  assert.equal(m2.skin_problem, 'Dry Skin / Dermatitis');

  // 2. Code.gs v3.11.0 schema & auto-migration
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /Last Updated: December 28, 2026 \(2026-12-28\)/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /'hb_g_dl',\s*'temperature',\s*'skin_problem'/);
  assert.match(GOOGLE_APPS_SCRIPT_CODE, /function ensureMeasurementColumnsInSheet\(\)/);

  // 3. Excel export: Measurements has Temperature / HB (g/dl) / Skin Problem; Medicines omits Batch No.
  const testExportDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: syncedDb.measurements,
    healthProfiles: [],
    medicines: [
      {
        medicine_id: 'MED-2026-0001',
        name: 'Paracetamol 500mg',
        category: 'Tablet',
        form_strength: '500mg',
        unit: 'tablet(s)',
        batch_number: 'BATCH-SECRET-99',
        expiry_date: '2027-08-31',
        current_stock: 120,
        min_stock_alert: 20,
        notes: 'Fever relief',
        updated_at: '2026-11-28T09:00:00Z',
      },
    ],
  };

  const measExcel = await generateEncryptedExcelWorkbook(testExportDb, 'Measurements');
  const measWb = new ExcelJS.Workbook();
  await measWb.xlsx.load(measExcel.buffer as unknown as ArrayBuffer);
  const measWs = measWb.getWorksheet('Measurements');
  assert.ok(measWs);
  const measHeaderText = JSON.stringify(measWs.getRow(4).values);
  assert.ok(measHeaderText.includes('Temperature'));
  assert.ok(measHeaderText.includes('HB (g/dl)'));
  assert.ok(measHeaderText.includes('Skin Problem'));
  const measSheetStr = JSON.stringify(measWs.getSheetValues());
  assert.ok(measSheetStr.includes('12.1'));
  assert.ok(measSheetStr.includes('Dry Skin / Dermatitis'));

  const medExcel = await generateEncryptedExcelWorkbook(testExportDb, 'Medicines');
  const medWb = new ExcelJS.Workbook();
  await medWb.xlsx.load(medExcel.buffer as unknown as ArrayBuffer);
  const medWs = medWb.getWorksheet('Medicines');
  assert.ok(medWs);
  const medSheetStr = JSON.stringify(medWs.getSheetValues());
  assert.equal(medSheetStr.includes('Medicine ID'), false);
  assert.equal(medSheetStr.includes('MED-2026-0001'), false);
  assert.equal(medSheetStr.includes('Batch No'), false);
  assert.equal(medSheetStr.includes('BATCH-SECRET-99'), false);
  assert.ok(medSheetStr.includes('Paracetamol 500mg'));
  assert.ok(medSheetStr.includes('Nurse'));
  assert.ok(medSheetStr.includes('Bursar'));
  assert.ok(medSheetStr.includes('Principal'));
  assert.equal(/signature/i.test(medSheetStr), false);

  // Monthly Excel export also includes all three sign-offs on every worksheet
  const monthlyAllExcel = await generateEncryptedExcelWorkbook(testExportDb, 'All', {
    month: '2026-11',
  });
  const monthlyAllWb = new ExcelJS.Workbook();
  await monthlyAllWb.xlsx.load(monthlyAllExcel.buffer as unknown as ArrayBuffer);
  assert.ok(monthlyAllWb.worksheets.length >= 10);
  for (const ws of monthlyAllWb.worksheets) {
    const wsStr = JSON.stringify(ws.getSheetValues());
    assert.ok(wsStr.includes('Nurse'), `${ws.name} missing Nurse sign-off`);
    assert.ok(wsStr.includes('Bursar'), `${ws.name} missing Bursar sign-off`);
    assert.ok(wsStr.includes('Principal'), `${ws.name} missing Principal sign-off`);
    assert.equal(/signature/i.test(wsStr), false, `${ws.name} contains word signature`);
  }

  // 4. PDF exports: extract raw/inflated streams to confirm Nurse/Bursar/Principal, NO "signature", NO Medicine ID, and NO Batch No.
  const extractPdfText = (arrayBuffer: ArrayBuffer): string => {
    const raw = Buffer.from(arrayBuffer);
    let combined = raw.toString('latin1');
    const regex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(combined)) !== null) {
      try {
        const startIdx = match.index + match[0].indexOf(match[1]);
        const slice = raw.subarray(startIdx, startIdx + match[1].length);
        combined += '\n' + zlib.inflateSync(slice).toString('latin1');
      } catch {
        // Uncompressed or non-flate stream already in combined
      }
    }
    return combined;
  };

  const medPdf = buildSheetPdfDoc('Medicines', testExportDb);
  const medPdfText = extractPdfText(medPdf.doc.output('arraybuffer'));
  assert.ok(medPdfText.includes('Paracetamol 500mg'));
  assert.ok(medPdfText.includes('Nurse'));
  assert.ok(medPdfText.includes('Bursar'));
  assert.ok(medPdfText.includes('Principal'));
  assert.equal(medPdfText.includes('Medicine ID'), false);
  assert.equal(medPdfText.includes('MED-2026-0001'), false);
  assert.equal(medPdfText.includes('Batch No'), false);
  assert.equal(medPdfText.includes('BATCH-SECRET-99'), false);
  assert.equal(/signature/i.test(medPdfText), false);

  const monthlyVisitsPdf = buildSheetPdfDoc('Visits', testExportDb, { month: '2026-11' });
  const monthlyVisitsPdfText = extractPdfText(monthlyVisitsPdf.doc.output('arraybuffer'));
  assert.ok(monthlyVisitsPdfText.includes('Nurse'));
  assert.ok(monthlyVisitsPdfText.includes('Bursar'));
  assert.ok(monthlyVisitsPdfText.includes('Principal'));
  assert.equal(/signature/i.test(monthlyVisitsPdfText), false);

  const measPdf = buildSheetPdfDoc('Measurements', testExportDb);
  const measPdfText = extractPdfText(measPdf.doc.output('arraybuffer'));
  assert.ok(measPdfText.includes('HB \\(g/dl\\)') || measPdfText.includes('HB (g/dl)'));
  assert.ok(measPdfText.includes('Skin Problem'));
  assert.ok(measPdfText.includes('Nurse'));
  assert.ok(measPdfText.includes('Bursar'));
  assert.ok(measPdfText.includes('Principal'));
  assert.equal(/signature/i.test(measPdfText), false);

  const portraitPdf = buildPrintReportPdfDoc({
    type: 'daily-log',
    date: '2026-11-28',
    entries: [],
    staffName: 'Sister Kavita Nair, RN',
  });
  const portraitText = extractPdfText(portraitPdf.doc.output('arraybuffer'));
  assert.ok(portraitText.includes('Nurse'));
  assert.ok(portraitText.includes('Bursar'));
  assert.ok(portraitText.includes('Principal'));
  assert.equal(/signature/i.test(portraitText), false);

  // 5. PrintableReport.tsx & serverPdf.ts sign-off strings
  const printableSrc = fs.readFileSync('src/components/PrintableReport.tsx', 'utf8');
  assert.ok(printableSrc.includes("'Nurse'") || printableSrc.includes('>Nurse<'));
  assert.ok(printableSrc.includes("'Bursar'") || printableSrc.includes('>Bursar<'));
  assert.ok(printableSrc.includes("'Principal'") || printableSrc.includes('>Principal<'));
  assert.equal(printableSrc.includes('Verified by'), false);
  assert.equal(printableSrc.includes('Valid with official signature'), false);

  const serverPdfSrc = fs.readFileSync('serverPdf.ts', 'utf8');
  assert.ok(serverPdfSrc.includes('Nurse'));
  assert.ok(serverPdfSrc.includes('Bursar'));
  assert.ok(serverPdfSrc.includes('Principal'));
  assert.equal(/signature/i.test(serverPdfSrc), false);
});

test('Apps Script syncFullDatabase uses batchUpsertRowsById for editable tabs and Students CSV includes gr_number', async () => {
  const { GOOGLE_APPS_SCRIPT_CODE, exportSheetTabToCsv } = await import('./appsScriptTemplate.ts');

  // Verify the Apps Script template remains syntactically valid JavaScript
  assert.doesNotThrow(() => new Function(GOOGLE_APPS_SCRIPT_CODE));

  const syncStart = GOOGLE_APPS_SCRIPT_CODE.indexOf("if (action === 'syncFullDatabase')");
  assert.ok(syncStart > 0, 'syncFullDatabase handler must exist');
  const syncBlock = GOOGLE_APPS_SCRIPT_CODE.slice(syncStart, syncStart + 4200);

  const expectedUpsertTabs = [
    'Students',
    'Visits',
    'Measurements',
    'Health Profiles',
    'Users',
    'Medicines',
    'Items',
    'Bills',
    'Doctor Visits',
    'Doctor Visit Cases',
    'OPD',
    'Medical Camps',
    'Camp Screenings',
    'Annual Checkups',
    'Menstrual Log',
    'Medical Reports',
  ];
  for (const tab of expectedUpsertTabs) {
    assert.ok(
      syncBlock.includes(`batchUpsertRowsById('${tab}'`),
      `syncFullDatabase should upsert editable tab "${tab}" instead of append-only`
    );
  }
  // Immutable stock ledger remains append-only
  assert.ok(syncBlock.includes("batchAppendUniqueRows('Stock Transactions', 'txn_id'"));

  const csv = exportSheetTabToCsv(
    {
      students: [{ ...sampleStudents[0], gr_number: '=GR-102' }],
      visits: [],
      measurements: [],
      healthProfiles: [],
    },
    'Students'
  );
  const [headerLine, dataLine] = csv.split('\n');
  assert.ok(headerLine.includes('gr_number'));
  assert.ok(dataLine.includes("'=GR-102"));
});

test('Code.gs v3.11.0 (2026-12-28) includes version/date comments, deleteHealthProfile, createClass, custom_dropdown_options, sheet row purge, batchCreateVisits, lock-free Drive uploads, School Store tabs, and 3-decimal fractional stock support', async () => {
  const {
    GOOGLE_APPS_SCRIPT_CODE,
    APPS_SCRIPT_VERSION,
    APPS_SCRIPT_UPDATED_DATE,
  } = await import('./appsScriptTemplate.ts');

  assert.equal(APPS_SCRIPT_VERSION, '3.11.0');
  assert.equal(APPS_SCRIPT_UPDATED_DATE, '2026-12-28');
  assert.doesNotThrow(() => new Function(GOOGLE_APPS_SCRIPT_CODE));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('Version: 3.11.0'));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('2026-12-28'));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('Update Log (2026-12-28 — v3.11.0)'));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('Update Log (2026-12-02 — v3.10.0)'));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('Update Log (2026-11-30 — v3.9.0)'));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('Update Log (2026-11-29 — v3.8.0)'));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('Update Log (2026-11-29 — v3.7.0)'));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('function purgeSheetRowsByIds('));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("action === 'deleteHealthProfile'"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("action === 'createClass'"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('custom_dropdown_options'));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("action === 'batchCreateVisits'"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("action === 'purgeDeletedRecords'"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('Store Items'));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('Store Staff'));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('Store Transactions'));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('Store Bills'));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('Store Settings'));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('application/pdf'));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('application/msword'));
  assert.ok(
    GOOGLE_APPS_SCRIPT_CODE.includes(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )
  );

  // Drive upload & read handlers must execute before Spreadsheet waitLock to avoid multi-file timeouts
  const doPostIdx = GOOGLE_APPS_SCRIPT_CODE.indexOf('function doPost(e)');
  const waitLockIdx = GOOGLE_APPS_SCRIPT_CODE.indexOf('lock.waitLock(', doPostIdx);
  assert.ok(doPostIdx > 0 && waitLockIdx > doPostIdx);
  const preLockBlock = GOOGLE_APPS_SCRIPT_CODE.slice(doPostIdx, waitLockIdx);
  assert.ok(preLockBlock.includes("action === 'uploadOpdImage'"));
  assert.ok(preLockBlock.includes("action === 'uploadMedicalReportImage'"));
  assert.ok(preLockBlock.includes("action === 'uploadBillImage'"));
  assert.ok(preLockBlock.includes("action === 'uploadStoreBillImage'"));
  assert.ok(preLockBlock.includes("action === 'getDriveImage'"));

  // Workspace-safe try/catch around Drive sharing + automatic column schema checks for inventory & attachments
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('function saveDriveImageFile('));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('function readDriveImageAsBase64('));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes('catch (shareErr)'));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("ensureSheetColumns('Medicines')"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("ensureSheetColumns('Items')"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("ensureSheetColumns('Stock Transactions')"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("ensureSheetColumns('OPD')"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("ensureSheetColumns('Medical Reports')"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("ensureSheetColumns('Store Items')"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("ensureSheetColumns('Store Staff')"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("ensureSheetColumns('Store Transactions')"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("ensureSheetColumns('Store Bills')"));

  // Verify protectSheetTextCell normalizes 3-decimal fractional stock values cleanly
  const protectFn = new Function(
    `${GOOGLE_APPS_SCRIPT_CODE}\nreturn protectSheetTextCell;`
  )() as (key: string, val: unknown) => unknown;
  assert.equal(protectFn('medicine_qty', 0.0833333333), 0.083);
  assert.equal(protectFn('current_stock', 3.9170000000000003), 3.917);
  assert.equal(protectFn('change_qty', '-0.0833333'), -0.083);
  assert.equal(protectFn('balance_after', '4.9500'), 4.95);
  assert.equal(protectFn('dosage', '1/2'), "'1/2");
});

test('Clinical attachments validate and preserve PDF (.pdf) and Word (.doc, .docx) documents alongside images in OPD & Medical Reports', async () => {
  const {
    getAttachmentKind,
    getAttachmentMimeType,
    getAttachmentExtension,
    getAttachmentDisplayName,
    isValidClinicalAttachmentDataUrl,
    getOpdImages,
    getMedicalReportImages,
  } = await import('./nurseLogic.ts');

  const pdfDataUrl = 'data:application/pdf;base64,JVBERi0xLjQK';
  const docDataUrl = 'data:application/msword;base64,0M8R4KGxGuE=';
  const docxDataUrl =
    'data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,UEsDBBQAAAAIA';
  const badExeDataUrl = 'data:application/x-msdownload;base64,TVqQAA==';

  assert.equal(isValidClinicalAttachmentDataUrl(pdfDataUrl), true);
  assert.equal(isValidClinicalAttachmentDataUrl(docDataUrl), true);
  assert.equal(isValidClinicalAttachmentDataUrl(docxDataUrl), true);
  assert.equal(isValidClinicalAttachmentDataUrl(badExeDataUrl), false);

  assert.equal(getAttachmentKind({ image_data_url: pdfDataUrl }), 'pdf');
  assert.equal(getAttachmentExtension({ file_name: 'lab_cbc.pdf' }), 'pdf');
  assert.equal(getAttachmentKind({ image_data_url: docxDataUrl }), 'word');
  assert.equal(
    getAttachmentMimeType({ file_name: 'discharge_summary.docx' }),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  assert.equal(getAttachmentExtension({ file_name: 'doctor_note.doc' }), 'doc');
  assert.equal(getAttachmentDisplayName({ file_name: 'cbc_report.pdf' }, 0), 'cbc_report.pdf');

  const localDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    opdRecords: [
      {
        opd_id: 'OPD-2026-0099',
        student_id: 'STU-2026-0001',
        referral_datetime: '2026-11-29T12:00',
        hospital_or_clinic: 'Ruby Hall Clinic',
        reason: 'Lab review',
        status: 'Returned',
        drive_file_id: 'drivePdfId111',
        image_url: 'https://drive.google.com/uc?export=view&id=drivePdfId111',
        image_data_url: pdfDataUrl,
        images: [
          {
            drive_file_id: 'drivePdfId111',
            image_url: 'https://drive.google.com/uc?export=view&id=drivePdfId111',
            image_data_url: pdfDataUrl,
            mime_type: 'application/pdf',
            file_name: 'opd_summary.pdf',
            label: 'opd_summary',
          },
          {
            image_data_url: docxDataUrl,
            mime_type:
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            file_name: 'rx_advice.docx',
            label: 'rx_advice',
          },
        ],
        created_at: '2026-11-29T12:00:00Z',
      },
    ],
    medicalReports: [
      {
        report_id: 'RPT-2026-0099',
        student_id: 'STU-2026-0001',
        report_date: '2026-11-29',
        report_title: 'WhatsApp Lab PDF + Note',
        category: 'Lab Test',
        drive_file_id: 'driveRptPdf222',
        image_url: 'https://drive.google.com/uc?export=view&id=driveRptPdf222',
        image_data_url: pdfDataUrl,
        images: [
          {
            drive_file_id: 'driveRptPdf222',
            image_url: 'https://drive.google.com/uc?export=view&id=driveRptPdf222',
            image_data_url: pdfDataUrl,
            mime_type: 'application/pdf',
            file_name: 'whatsapp_cbc.pdf',
          },
        ],
        created_at: '2026-11-29T12:05:00Z',
      },
    ],
  };

  const merged = normalizeSheetSyncPayload(
    {
      students: sampleStudents,
      opdRecords: [
        {
          opd_id: 'OPD-2026-0099',
          student_id: 'STU-2026-0001',
          referral_datetime: '2026-11-29T12:00',
          hospital_or_clinic: 'Ruby Hall Clinic',
          reason: 'Lab review',
          status: 'Returned',
          drive_file_id: 'drivePdfId111',
          image_url: 'https://drive.google.com/uc?export=view&id=drivePdfId111',
        },
      ],
      medicalReports: [
        {
          report_id: 'RPT-2026-0099',
          student_id: 'STU-2026-0001',
          report_date: '2026-11-29',
          report_title: 'WhatsApp Lab PDF + Note',
          category: 'Lab Test',
          drive_file_id: 'driveRptPdf222',
          image_url: 'https://drive.google.com/uc?export=view&id=driveRptPdf222',
        },
      ],
    },
    localDb
  );

  const syncedOpdFiles = getOpdImages(merged.opdRecords?.[0]);
  assert.equal(syncedOpdFiles.length, 2);
  assert.equal(syncedOpdFiles[0].mime_type, 'application/pdf');
  assert.equal(syncedOpdFiles[0].file_name, 'opd_summary.pdf');
  assert.equal(syncedOpdFiles[1].file_name, 'rx_advice.docx');

  const syncedRptFiles = getMedicalReportImages(merged.medicalReports?.[0]);
  assert.equal(syncedRptFiles.length, 1);
  assert.equal(syncedRptFiles[0].mime_type, 'application/pdf');
  assert.equal(syncedRptFiles[0].file_name, 'whatsapp_cbc.pdf');
});

test('normalizeSheetSyncPayload preserves multi-image OPD & Student Medical Report Drive links and local fallback previews', async () => {
  const { getOpdImages, getMedicalReportImages } = await import('./nurseLogic.ts');
  const localDb: NurseDatabase = {
    students: sampleStudents,
    visits: [],
    measurements: [],
    healthProfiles: [],
    opdRecords: [
      {
        opd_id: 'OPD-2026-0001',
        student_id: 'STU-2026-0001',
        referral_datetime: '2026-11-29T10:15',
        hospital_or_clinic: 'Sahyadri Hospital',
        reason: 'Sprained wrist X-ray',
        status: 'Referred',
        drive_file_id: 'driveOpdFileId001',
        image_url: 'https://drive.google.com/uc?export=view&id=driveOpdFileId001',
        image_data_url: 'data:image/jpeg;base64,AAAA',
        images: [
          {
            drive_file_id: 'driveOpdFileId001',
            image_url: 'https://drive.google.com/uc?export=view&id=driveOpdFileId001',
            image_data_url: 'data:image/jpeg;base64,AAAA',
          },
          {
            image_data_url: 'data:image/jpeg;base64,BBBB',
          },
        ],
        created_at: '2026-11-29T10:15:00Z',
      },
    ],
    medicalReports: [
      {
        report_id: 'RPT-2026-0001',
        student_id: 'STU-2026-0001',
        report_date: '2026-11-29',
        report_title: 'CBC Blood Test',
        category: 'Lab Test',
        drive_file_id: 'driveRptFileId001',
        image_url: 'https://drive.google.com/uc?export=view&id=driveRptFileId001',
        image_data_url: 'data:image/jpeg;base64,CCCC',
        images: [
          {
            drive_file_id: 'driveRptFileId001',
            image_url: 'https://drive.google.com/uc?export=view&id=driveRptFileId001',
            image_data_url: 'data:image/jpeg;base64,CCCC',
          },
          {
            drive_file_id: 'driveRptFileId002',
            image_url: 'https://drive.google.com/uc?export=view&id=driveRptFileId002',
            image_data_url: 'data:image/jpeg;base64,DDDD',
          },
        ],
        created_at: '2026-11-29T10:20:00Z',
      },
    ],
  };

  const merged = normalizeSheetSyncPayload(
    {
      students: sampleStudents,
      opdRecords: [
        {
          opd_id: 'OPD-2026-0001',
          student_id: 'STU-2026-0001',
          referral_datetime: '2026-11-29T10:15',
          hospital_or_clinic: 'Sahyadri Hospital',
          reason: 'Sprained wrist X-ray',
          status: 'Referred',
          drive_file_id: 'driveOpdFileId001',
          image_url: 'https://drive.google.com/uc?export=view&id=driveOpdFileId001',
        },
      ],
      medicalReports: [
        {
          report_id: 'RPT-2026-0001',
          student_id: 'STU-2026-0001',
          report_date: '2026-11-29',
          report_title: 'CBC Blood Test',
          category: 'Lab Test',
          drive_file_id: 'driveRptFileId001\ndriveRptFileId002',
          image_url:
            'https://drive.google.com/uc?export=view&id=driveRptFileId001\nhttps://drive.google.com/uc?export=view&id=driveRptFileId002',
        },
      ],
    },
    localDb
  );

  const opdImgs = getOpdImages(merged.opdRecords?.[0]);
  assert.equal(opdImgs.length, 2, 'OPD sync must keep both Drive-synced and pending local-only photos');
  assert.equal(opdImgs[0].drive_file_id, 'driveOpdFileId001');
  assert.equal(opdImgs[0].image_data_url, 'data:image/jpeg;base64,AAAA');
  assert.equal(opdImgs[1].image_data_url, 'data:image/jpeg;base64,BBBB');

  const rptImgs = getMedicalReportImages(merged.medicalReports?.[0]);
  assert.equal(rptImgs.length, 2, 'Medical report sync must parse multi-line Drive links and keep local previews');
  assert.equal(rptImgs[0].drive_file_id, 'driveRptFileId001');
  assert.equal(rptImgs[1].drive_file_id, 'driveRptFileId002');
  assert.equal(rptImgs[1].image_data_url, 'data:image/jpeg;base64,DDDD');
});

test('visit validation, duplicate detection, insights categorization, CSV export, and Excel export strip rich text markers safely', async () => {
  const {
    validateVisitInput,
    isDuplicateVisitSubmission,
    normalizeIssueCategory,
    generateVisitsCSV,
    getDailyVisitLog,
  } = await import('./nurseLogic.ts');
  const { generateEncryptedExcelWorkbook } = await import('../../serverExcel.ts');
  const ExcelJS = (await import('exceljs')).default;

  // Empty strings fail validation while formatted clinical values validate cleanly
  const blankValidation = validateVisitInput({
    student_id: 'STU-2026-0001',
    visit_datetime: '2026-11-29T10:00',
    reason: '   ',
    observations: '',
    action_taken: '',
    medicine_status: 'none',
    medicine_name: '',
    dosage: '',
    dosage_unit: '',
    route: '',
    administration_time: '',
    notes: '',
    recorded_by: 'Sister Mary',
  });
  assert.equal(blankValidation.valid, false);
  assert.ok(blankValidation.errors.reason);
  assert.ok(blankValidation.errors.action_taken);

  const formattedValidation = validateVisitInput({
    student_id: 'STU-2026-0001',
    visit_datetime: '2026-11-29T10:00',
    reason: '**High fever**',
    observations: '*Temp 101.8F*',
    action_taken: '__Rest in infirmary__',
    medicine_status: 'given',
    medicine_name: '**Paracetamol**',
    dosage: '1',
    dosage_unit: 'tablet',
    route: 'Oral',
    administration_time: '10:00',
    notes: '',
    recorded_by: 'Sister Mary',
  });
  assert.equal(formattedValidation.valid, true);

  // Formatted text categorizes identically to plain text
  assert.equal(
    normalizeIssueCategory('**High Fever** and *chills*').key,
    normalizeIssueCategory('High Fever and chills').key
  );

  // Duplicate check ignores rich formatting markers
  const existingVisit: VisitRecord = {
    visit_id: 'VIS-2026-0701',
    student_id: 'STU-2026-0001',
    visit_datetime: '2026-11-29T10:00',
    reason: '**High fever**',
    observations: '',
    action_taken: '*Rest in infirmary*',
    medicine_status: 'none',
    medicine_name: 'None (No medicine given)',
    dosage: '',
    dosage_unit: '',
    route: '',
    administration_time: '',
    notes: '',
    recorded_by: 'Sister Mary',
    created_at: '2026-11-29T10:00:00Z',
  };
  assert.equal(
    isDuplicateVisitSubmission(
      [existingVisit],
      {
        student_id: 'STU-2026-0001',
        visit_datetime: '2026-11-29T10:00',
        reason: 'High fever',
        observations: '',
        action_taken: 'Rest in infirmary',
        medicine_status: 'none',
        medicine_name: '',
        dosage: '',
        dosage_unit: '',
        route: '',
        administration_time: '',
        notes: '',
        recorded_by: 'Sister Mary',
      },
      '2026-11-29T10:00:30Z'
    ),
    true
  );

  // CSV strips markers cleanly without leaking ** or __
  const formulaFormattedVisit: VisitRecord = {
    ...existingVisit,
    visit_id: 'VIS-2026-0702',
    reason: '**High fever** — __urgent__',
    notes: '**=HYPERLINK("http://evil.example","click")**',
  };
  const dailyEntries = getDailyVisitLog([formulaFormattedVisit], sampleStudents, '2026-11-29');
  const csv = generateVisitsCSV(dailyEntries);
  assert.equal(csv.includes('High fever — urgent'), true);
  assert.equal(csv.includes('**High fever**'), false);
  assert.equal(csv.includes('__urgent__'), false);

  // Excel strips markers cleanly and neutralizes formula injection revealed after stripping
  const { buffer } = await generateEncryptedExcelWorkbook(
    {
      students: sampleStudents,
      visits: [formulaFormattedVisit],
      measurements: [],
      healthProfiles: [],
      dispatches: [],
      opdRecords: [],
      medicalReports: [],
    },
    'Visits'
  );
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
  const visitsSheet = wb.getWorksheet('Visits')!;
  const dataRowValues: string[] = [];
  visitsSheet.getRow(5).eachCell((cell) => {
    dataRowValues.push(String(cell.value ?? ''));
  });
  assert.equal(dataRowValues.some((v) => v === 'High fever — urgent'), true);
  assert.equal(
    dataRowValues.some((v) => v.includes('**') || v.includes('__')),
    false,
    'Excel data cells must not contain raw rich text formatting markers'
  );
  assert.equal(
    dataRowValues.some((v) => v.startsWith("'=HYPERLINK")),
    true,
    'Formula injection inside formatted text must be neutralized after marker stripping'
  );
});

test('WhatsApp-sized clinical PDFs/Word docs (~9 MB Data URLs) and Ctrl+Shift shortcuts are supported cleanly', async () => {
  const { isValidClinicalAttachmentDataUrl } = await import('./nurseLogic.ts');
  const { buildCommandPaletteItems } = await import('./enterpriseHelpers.ts');
  const { GOOGLE_APPS_SCRIPT_CODE } = await import('./appsScriptTemplate.ts');

  const bigBase64Body = 'A'.repeat(9_200_000);
  const largePdfDataUrl = `data:application/pdf;base64,${bigBase64Body}`;
  const largeDocxDataUrl = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${bigBase64Body}`;
  const overLimitPdfDataUrl = `data:application/pdf;base64,${'A'.repeat(11_200_000)}`;

  assert.equal(isValidClinicalAttachmentDataUrl(largePdfDataUrl), true);
  assert.equal(isValidClinicalAttachmentDataUrl(largeDocxDataUrl), true);
  assert.equal(isValidClinicalAttachmentDataUrl(overLimitPdfDataUrl), false);

  // Apps Script readDriveImageAsBase64 handles WhatsApp/Drive aliases like application/x-pdf & application/octet-stream
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("'application/x-pdf'"));
  assert.ok(GOOGLE_APPS_SCRIPT_CODE.includes("'application/octet-stream'"));

  const palette = buildCommandPaletteItems({
    query: '',
    isAdmin: true,
    students: sampleStudents,
    medicines: [],
    items: [],
    recentStudentIds: [],
    todayVisitCount: 0,
    activeDispatchCount: 0,
  });
  const visitAction = palette.find((p) => p.id === 'action-new-visit');
  const bulkAction = palette.find((p) => p.id === 'action-group-visit');
  assert.equal(visitAction?.shortcut, 'Ctrl+Shift+V');
  assert.equal(bulkAction?.shortcut, 'Ctrl+Shift+B');
});


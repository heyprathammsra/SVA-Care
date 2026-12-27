import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInfirmaryAlerts, maskAlertStudentName } from './alertsLogic';
import type { StudentRecord, VisitRecord } from './nurseLogic';

const students: StudentRecord[] = [
  {
    student_id: 'STU-1',
    full_name: 'Ananya Sharma',
    section: 'Lotus',
    roll_number: '04',
    active_status: 'Active',
    created_at: '2026-06-01T00:00:00Z',
    updated_at: '2026-06-01T00:00:00Z',
  },
  {
    student_id: 'STU-2',
    full_name: 'Priya Verma',
    section: 'Lotus',
    roll_number: '12',
    active_status: 'Active',
    created_at: '2026-06-01T00:00:00Z',
    updated_at: '2026-06-01T00:00:00Z',
  },
  {
    student_id: 'STU-3',
    full_name: 'Kavya Nair',
    section: 'Rose',
    roll_number: '08',
    active_status: 'Active',
    created_at: '2026-06-01T00:00:00Z',
    updated_at: '2026-06-01T00:00:00Z',
  },
  {
    student_id: 'STU-4',
    full_name: 'Riya Inactive',
    section: 'Rose',
    roll_number: '99',
    active_status: 'Inactive',
    created_at: '2025-06-01T00:00:00Z',
    updated_at: '2025-06-01T00:00:00Z',
  },
];

const restingVisit: VisitRecord = {
  visit_id: 'VIS-1',
  student_id: 'STU-1',
  visit_datetime: '2026-12-25T10:15',
  reason: 'Dizziness',
  observations: 'Low BP check',
  action_taken: 'Resting in infirmary bed',
  medicine_status: 'none',
  medicine_name: 'None (No medicine given)',
  dosage: '',
  dosage_unit: '',
  route: '',
  administration_time: '',
  notes: '',
  recorded_by: 'School Nurse',
  created_at: '2026-12-25T10:15:00Z',
};

test('buildInfirmaryAlerts surfaces live ongoing concerns and confidential menstrual alerts', () => {
  const summary = buildInfirmaryAlerts({
    students,
    visits: [restingVisit],
    healthProfiles: [
      {
        health_record_id: 'HP-1',
        student_id: 'STU-2',
        condition_or_note: 'Mild asthma — carries inhaler',
        status: 'Active',
        date_recorded: '2026-09-01',
        last_reviewed: '2026-12-01',
      },
      {
        health_record_id: 'HP-2',
        student_id: 'STU-4',
        condition_or_note: 'Old resolved check',
        status: 'Active',
        date_recorded: '2025-09-01',
        last_reviewed: '2025-12-01',
      },
    ],
    opdRecords: [
      {
        opd_id: 'OPD-1',
        student_id: 'STU-1',
        referral_datetime: '2026-12-20T10:00',
        hospital_or_clinic: 'City Hospital',
        reason: 'ENT check',
        follow_up_date: '2026-12-23', // 2 days overdue
        status: 'Follow-up',
        created_at: '2026-12-20T10:00:00Z',
      },
    ],
    doctorVisitCases: [
      {
        case_id: 'DC-1',
        doctor_visit_id: 'DOC-1',
        student_id: 'STU-2',
        complaint: 'Recurring cough',
        prescription_or_advice: 'Review after 1 week',
        follow_up_needed: true,
        created_at: '2026-12-18T10:00:00Z',
      },
    ],
    menstrualLogs: [
      // STU-1: flagged irregular entry + ongoing unclosed cycle (day 8)
      {
        menstrual_id: 'MNS-1',
        student_id: 'STU-1',
        cycle_start_date: '2026-12-18',
        flow_or_pain_notes: 'Severe cramps, rested 45 min',
        irregular_flag: true,
        created_at: '2026-12-18T09:00:00Z',
      },
      // STU-2: 2 previous cycles 30 days apart -> last start 2026-11-27 -> next est 2026-12-27 (in 2 days)
      {
        menstrual_id: 'MNS-2A',
        student_id: 'STU-2',
        cycle_start_date: '2026-10-28',
        cycle_end_date: '2026-11-01',
        created_at: '2026-10-28T09:00:00Z',
      },
      {
        menstrual_id: 'MNS-2B',
        student_id: 'STU-2',
        cycle_start_date: '2026-11-27',
        cycle_end_date: '2026-12-01',
        created_at: '2026-11-27T09:00:00Z',
      },
      // STU-3: default 28d cycle -> last start 2026-11-24 -> est 2026-12-22 (3d past est.)
      {
        menstrual_id: 'MNS-3',
        student_id: 'STU-3',
        cycle_start_date: '2026-11-24',
        cycle_end_date: '2026-11-28',
        created_at: '2026-11-24T09:00:00Z',
      },
      // STU-4: inactive student -> must be excluded
      {
        menstrual_id: 'MNS-4',
        student_id: 'STU-4',
        cycle_start_date: '2026-12-20',
        irregular_flag: true,
        created_at: '2026-12-20T09:00:00Z',
      },
    ],
    todayDate: '2026-12-25',
    isVisitCurrentlyResting: (v) => v.action_taken.toLowerCase().includes('resting in infirmary'),
  });

  // Ongoing alerts: resting STU-1, overdue OPD STU-1, active concern STU-2 (doctor follow-up needed and inactive STU-4 excluded)
  const ongoing = summary.items.filter((i) => i.category === 'ongoing');
  assert.equal(ongoing.length, 3);
  assert.equal(ongoing[0].kind, 'resting');
  assert.equal(ongoing[0].canAcknowledge, false);
  assert.ok(ongoing.some((i) => i.kind === 'opd_followup' && i.dateLabel === '2d overdue'));
  assert.equal(ongoing.some((i) => i.kind === 'doctor_followup'), false);
  assert.ok(ongoing.some((i) => i.kind === 'health_concern' && i.studentId === 'STU-2'));

  // Menstrual alerts: STU-1 irregular + prolonged ongoing, STU-2 upcoming (in 2d from 30d avg), STU-3 past est. (3d)
  const menstrual = summary.items.filter((i) => i.category === 'menstrual');
  assert.equal(menstrual.length, 4);
  assert.ok(menstrual.some((i) => i.kind === 'menstrual_irregular' && i.studentId === 'STU-1'));
  assert.ok(menstrual.some((i) => i.kind === 'menstrual_ongoing' && i.dateLabel === 'Day 8'));
  assert.ok(menstrual.some((i) => i.kind === 'menstrual_upcoming' && i.dateLabel === 'In 2d'));
  assert.ok(menstrual.some((i) => i.kind === 'menstrual_overdue' && i.dateLabel === '3d past est.'));
  assert.equal(summary.items.some((i) => i.studentId === 'STU-4'), false);
});

test('maskAlertStudentName masks student names discreetly', () => {
  assert.equal(maskAlertStudentName('Ananya Sharma'), 'A••••• S•••••');
});

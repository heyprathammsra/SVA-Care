import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCommandPaletteItems,
  formatAuditEventMeta,
  filterAuditEvents,
  formatCountdown,
  getUserInitials,
  type SecurityAuditEventItem,
} from './enterpriseHelpers';
import type { MedicineInventoryRecord, StudentRecord } from './nurseLogic';

const sampleStudents: StudentRecord[] = [
  {
    student_id: 'STU-2026-0001',
    gr_number: 'GR-101',
    full_name: 'Aarav Sharma',
    section: 'Sparkle',
    roll_number: '01',
    active_status: 'Active',
    created_at: '2026-06-01T00:00:00Z',
    updated_at: '2026-06-01T00:00:00Z',
  },
  {
    student_id: 'STU-2026-0002',
    gr_number: 'GR-102',
    full_name: 'Meera Deshmukh',
    section: 'Diamond',
    roll_number: '08',
    active_status: 'Active',
    created_at: '2026-06-01T00:00:00Z',
    updated_at: '2026-06-01T00:00:00Z',
  },
  {
    student_id: 'STU-2026-0003',
    full_name: 'Inactive Student',
    section: 'Ruby',
    roll_number: '99',
    active_status: 'Inactive',
    created_at: '2026-06-01T00:00:00Z',
    updated_at: '2026-06-01T00:00:00Z',
  },
];

const sampleMedicines: MedicineInventoryRecord[] = [
  {
    medicine_id: 'MED-001',
    name: 'Paracetamol 500mg',
    category: 'Antipyretic',
    form_strength: '500mg Tablet',
    unit: 'tablets',
    batch_number: 'B-101',
    expiry_date: '2028-01-01',
    current_stock: 42,
    min_stock_alert: 10,
    updated_at: '2026-10-01T00:00:00Z',
  },
  {
    medicine_id: 'MED-002',
    name: 'ORS Electral Sachet',
    category: 'Hydration',
    form_strength: '21.8g Powder',
    unit: 'sachets',
    batch_number: 'B-102',
    expiry_date: '2028-06-01',
    current_stock: 18,
    min_stock_alert: 5,
    updated_at: '2026-10-01T00:00:00Z',
  },
];

test('buildCommandPaletteItems shows Recent Students, Quick Actions, and Navigation on empty query and hides Admin for nurses', () => {
  const nurseItems = buildCommandPaletteItems({
    query: '',
    isAdmin: false,
    students: sampleStudents,
    medicines: sampleMedicines,
    recentStudentIds: ['STU-2026-0002', 'STU-2026-0003'],
    todayVisitCount: 5,
  });

  assert.equal(nurseItems[0].category, 'Recent Students');
  assert.equal(nurseItems[0].title, 'Meera Deshmukh');
  assert.equal(
    nurseItems.some((item) => item.id === 'recent-STU-2026-0003'),
    false,
    'Inactive students should be excluded from Recent Students'
  );
  assert.equal(
    nurseItems.some((item) => item.id === 'nav-admin'),
    false,
    'Non-admin users must not see Admin Settings in command palette'
  );
  const groupVisitAction = nurseItems.find((item) => item.id === 'action-group-visit');
  assert.ok(groupVisitAction, 'Group / Bulk Visit quick action should be present');
  assert.equal(groupVisitAction.shortcut, 'Ctrl+Shift+B');
});

test('buildCommandPaletteItems searches across Students, Medicines, Actions, and Admin screen for admins', () => {
  const medSearch = buildCommandPaletteItems({
    query: 'paracetamol',
    isAdmin: false,
    students: sampleStudents,
    medicines: sampleMedicines,
    recentStudentIds: [],
    todayVisitCount: 0,
  });
  assert.equal(medSearch.length, 1);
  assert.equal(medSearch[0].category, 'Medicines');
  assert.match(medSearch[0].subtitle || '', /42 tablets in stock/);

  const stuSearch = buildCommandPaletteItems({
    query: 'GR-101',
    isAdmin: false,
    students: sampleStudents,
    medicines: sampleMedicines,
    recentStudentIds: [],
    todayVisitCount: 0,
  });
  assert.equal(stuSearch[0].category, 'Students');
  assert.equal(stuSearch[0].title, 'Aarav Sharma');

  const adminSearch = buildCommandPaletteItems({
    query: 'audit',
    isAdmin: true,
    students: sampleStudents,
    medicines: sampleMedicines,
    recentStudentIds: [],
    todayVisitCount: 0,
  });
  assert.equal(adminSearch.some((i) => i.id === 'nav-admin-audit'), true);

  // Full feature & page coverage: Camps, Bills, Ledger, Hostel Passes, Items & Supplies
  const campsSearch = buildCommandPaletteItems({
    query: 'medical camp',
    isAdmin: false,
    students: sampleStudents,
    medicines: sampleMedicines,
    recentStudentIds: [],
    todayVisitCount: 0,
  });
  assert.equal(campsSearch[0].id, 'nav-camps');
  assert.equal(campsSearch[0].category, 'Pages & Features');

  const billsSearch = buildCommandPaletteItems({
    query: 'bills',
    isAdmin: false,
    students: sampleStudents,
    medicines: sampleMedicines,
    recentStudentIds: [],
    todayVisitCount: 0,
  });
  assert.equal(billsSearch.some((i) => i.id === 'nav-bills'), true);

  const itemSearch = buildCommandPaletteItems({
    query: 'bandage',
    isAdmin: false,
    students: sampleStudents,
    medicines: sampleMedicines,
    items: [
      {
        item_id: 'ITM-1',
        name: 'Crepe Bandage 4 inch',
        category: 'Dressing & Bandages',
        unit: 'rolls',
        current_stock: 12,
        min_stock_alert: 4,
        updated_at: '2026-11-30T10:00:00Z',
      },
    ],
    recentStudentIds: [],
    todayVisitCount: 0,
    activeDispatchCount: 2,
  });
  assert.equal(itemSearch.some((i) => i.category === 'Items & Supplies' && i.title.includes('Crepe Bandage')), true);

  const alertsSearch = buildCommandPaletteItems({
    query: 'alerts menstrual',
    isAdmin: false,
    students: sampleStudents,
    medicines: sampleMedicines,
    recentStudentIds: [],
    todayVisitCount: 0,
    activeDispatchCount: 3,
  });
  assert.equal(alertsSearch[0].id, 'action-alerts-center');
  assert.match(alertsSearch[0].subtitle || '', /3 active alerts/);
});

test('formatAuditEventMeta and filterAuditEvents categorize and filter security events accurately', () => {
  const events: SecurityAuditEventItem[] = [
    {
      id: '1',
      timestamp: '2026-11-29T10:00:00Z',
      type: 'login_success',
      actor: 'nurse',
      detail: 'Signed in as School Nurse',
      ipMasked: '192.168.*.*',
    },
    {
      id: '2',
      timestamp: '2026-11-29T10:05:00Z',
      type: 'excel_exported',
      actor: 'admin',
      detail: 'Exported Menstrual Log (.xlsx)',
      ipMasked: '192.168.*.*',
    },
    {
      id: '3',
      timestamp: '2026-11-29T10:08:00Z',
      type: 'rbac_blocked',
      actor: 'warden',
      detail: 'Non-admin attempted GET /api/security/status',
      ipMasked: '10.0.*.*',
    },
  ];

  assert.equal(formatAuditEventMeta('login_success').category, 'access');
  assert.equal(formatAuditEventMeta('excel_exported').category, 'exports');
  assert.equal(formatAuditEventMeta('rbac_blocked').tone, 'rose');

  assert.equal(filterAuditEvents(events, 'all', '').length, 3);
  assert.equal(filterAuditEvents(events, 'exports', '').length, 1);
  assert.equal(filterAuditEvents(events, 'alerts', 'warden').length, 1);
  assert.equal(filterAuditEvents(events, 'admin', '').length, 0);
});

test('formatCountdown and getUserInitials handle edge values cleanly', () => {
  assert.equal(formatCountdown(300000), '5:00');
  assert.equal(formatCountdown(65100), '1:06');
  assert.equal(formatCountdown(-500), '0:00');

  assert.equal(getUserInitials('Sister Mary', 'nurse'), 'SM');
  assert.equal(getUserInitials('Admin', 'admin'), 'AD');
  assert.equal(getUserInitials('', 'nurse'), 'NU');
});

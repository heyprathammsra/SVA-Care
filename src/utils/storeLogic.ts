export type StoreTransactionType = 'issue_staff' | 'receive_goods' | 'adjustment';

export type StoreBillCategory =
  | 'Stationery'
  | 'Cleaning & Housekeeping'
  | 'Sports & PE'
  | 'Lab & Science'
  | 'Uniforms & Books'
  | 'Maintenance & Electrical'
  | 'Hostel Supplies'
  | 'General Supplies'
  | 'Other';

export type StoreBillPaymentStatus = 'Recorded' | 'Paid' | 'Pending' | 'Reimbursed';

export interface StoreItemRecord {
  item_id: string;
  name: string;
  sku?: string;
  category: string;
  unit: string;
  current_stock: number;
  min_stock_alert: number;
  location?: string;
  default_unit_cost?: number;
  notes?: string;
  active_status: 'Active' | 'Archived';
  updated_at: string;
}

export interface StoreStaffRecord {
  staff_id: string;
  staff_code?: string;
  full_name: string;
  department: string;
  designation?: string;
  notes?: string;
  active_status: 'Active' | 'Archived';
  created_at: string;
  updated_at: string;
}

export interface StoreTransactionRecord {
  txn_id: string;
  slip_id: string;
  type: StoreTransactionType;
  item_id: string;
  item_name: string;
  item_unit: string;
  change_qty: number; // Negative for stock out, positive for stock in
  balance_after: number;
  unit_cost?: number;
  line_total?: number;
  staff_id?: string;
  staff_name?: string;
  department?: string;
  vendor_name?: string;
  bill_number?: string;
  bill_id?: string;
  reference_note?: string;
  txn_datetime: string; // YYYY-MM-DDTHH:mm
  recorded_by: string;
  reversed_by_txn_id?: string;
  is_reversal?: boolean;
  reverses_txn_id?: string;
  created_at: string;
}

export interface StoreBillRecord {
  bill_id: string;
  bill_number: string;
  vendor_name: string;
  bill_date: string; // YYYY-MM-DD
  category: string;
  total_amount: number;
  payment_status: StoreBillPaymentStatus;
  slip_id?: string;
  drive_file_id?: string;
  image_url?: string;
  notes?: string;
  image_data_url?: string;
  recorded_by: string;
  created_at: string;
}

export interface StoreSettings {
  categories: string[];
  units: string[];
  departments: string[];
  locations: string[];
  staff_names: string[];
  vendor_names: string[];
  currency_symbol: string;
}

export interface StoreDatabase {
  items: StoreItemRecord[];
  staff: StoreStaffRecord[];
  transactions: StoreTransactionRecord[];
  bills: StoreBillRecord[];
  settings: StoreSettings;
  revision: number;
  updatedAt: string;
}

export interface StoreIssueLineInput {
  item_id: string;
  qty: number;
  note?: string;
}

export interface StoreReceiveLineInput {
  item_id?: string;
  new_item?: {
    name: string;
    category: string;
    unit: string;
    sku?: string;
    min_stock_alert?: number;
    location?: string;
  };
  qty: number;
  unit_cost?: number;
  note?: string;
}

export const DEFAULT_STORE_CATEGORIES: string[] = [
  'Stationery',
  'Cleaning & Housekeeping',
  'Sports & PE',
  'Lab & Science',
  'Uniforms & Books',
  'Maintenance & Electrical',
  'Hostel Supplies',
  'General Supplies',
];

export const DEFAULT_STORE_UNITS: string[] = [
  'pcs',
  'box',
  'pack',
  'ream',
  'bottle',
  'roll',
  'set',
  'pair',
  'kg',
  'litre',
  'dozen',
  'bag',
];

export const DEFAULT_STORE_DEPARTMENTS: string[] = [
  'Primary Section',
  'Middle Section',
  'Secondary Section',
  'Senior Secondary',
  'Admin Office',
  'Science Lab',
  'Computer Lab',
  'Library',
  'Sports & PE',
  'Hostel',
  'Infirmary',
  'Housekeeping',
  'Maintenance',
  'Transport',
  'Kitchen & Dining',
];

export const DEFAULT_STORE_LOCATIONS: string[] = [
  'Rack A',
  'Rack B',
  'Rack C',
  'Cupboard 1',
  'Cupboard 2',
  'Top Shelf',
  'Ground Pallet',
  'Locked Cabinet',
];

export const STORE_BILL_STATUS_OPTIONS: StoreBillPaymentStatus[] = [
  'Recorded',
  'Paid',
  'Pending',
  'Reimbursed',
];

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  categories: [...DEFAULT_STORE_CATEGORIES],
  units: [...DEFAULT_STORE_UNITS],
  departments: [...DEFAULT_STORE_DEPARTMENTS],
  locations: [...DEFAULT_STORE_LOCATIONS],
  staff_names: [],
  vendor_names: [],
  currency_symbol: '₹',
};

export function createEmptyStoreDatabase(): StoreDatabase {
  return {
    items: [],
    staff: [],
    transactions: [],
    bills: [],
    settings: {
      categories: [...DEFAULT_STORE_CATEGORIES],
      units: [...DEFAULT_STORE_UNITS],
      departments: [...DEFAULT_STORE_DEPARTMENTS],
      locations: [...DEFAULT_STORE_LOCATIONS],
      staff_names: [],
      vendor_names: [],
      currency_symbol: '₹',
    },
    revision: 0,
    updatedAt: new Date().toISOString(),
  };
}

export function generateNextStoreId(
  prefix: string,
  existingIds: Iterable<string>,
  padLength: number = 4
): string {
  const cleanPrefix = prefix.trim().toUpperCase().replace(/-+$/, '');
  const escaped = cleanPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matcher = new RegExp(`^${escaped}-(\\d+)$`, 'i');
  const used = new Set<string>();
  let maxSeq = 0;

  for (const rawId of existingIds) {
    const id = String(rawId || '').trim();
    if (!id) continue;
    used.add(id.toUpperCase());
    const match = matcher.exec(id);
    if (match) {
      const seq = Number.parseInt(match[1], 10);
      if (Number.isFinite(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }

  let next = maxSeq + 1;
  while (true) {
    const candidate = `${cleanPrefix}-${String(next).padStart(padLength, '0')}`;
    if (!used.has(candidate.toUpperCase())) {
      return candidate;
    }
    next += 1;
  }
}

export function normalizeStoreStringList(list: unknown, fallback: string[] = []): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const source = Array.isArray(list) ? list : fallback;
  for (const raw of source) {
    const clean = String(raw ?? '').trim().slice(0, 80);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

export function appendUniqueStoreOption(existing: string[], value?: string): string[] {
  const clean = String(value ?? '').trim().slice(0, 80);
  if (!clean) return existing;
  if (existing.some((item) => item.toLowerCase() === clean.toLowerCase())) {
    return existing;
  }
  return [...existing, clean].sort((a, b) => a.localeCompare(b));
}

export function normalizeStoreSettings(input?: Partial<StoreSettings> | null): StoreSettings {
  const base = input || {};
  return {
    categories: normalizeStoreStringList(
      base.categories && base.categories.length > 0 ? base.categories : DEFAULT_STORE_CATEGORIES,
      DEFAULT_STORE_CATEGORIES
    ),
    units: normalizeStoreStringList(
      base.units && base.units.length > 0 ? base.units : DEFAULT_STORE_UNITS,
      DEFAULT_STORE_UNITS
    ),
    departments: normalizeStoreStringList(
      base.departments && base.departments.length > 0 ? base.departments : DEFAULT_STORE_DEPARTMENTS,
      DEFAULT_STORE_DEPARTMENTS
    ),
    locations: normalizeStoreStringList(
      base.locations && base.locations.length > 0 ? base.locations : DEFAULT_STORE_LOCATIONS,
      DEFAULT_STORE_LOCATIONS
    ),
    staff_names: normalizeStoreStringList(base.staff_names, []),
    vendor_names: normalizeStoreStringList(base.vendor_names, []),
    currency_symbol:
      typeof base.currency_symbol === 'string' && base.currency_symbol.trim()
        ? base.currency_symbol.trim().slice(0, 4)
        : '₹',
  };
}

export function normalizeStoreDatabase(raw?: Partial<StoreDatabase> | null): StoreDatabase {
  const base = raw || {};
  const nowIso = typeof base.updatedAt === 'string' && base.updatedAt ? base.updatedAt : new Date().toISOString();
  const settings = normalizeStoreSettings(base.settings);

  const rawItems = Array.isArray(base.items) ? base.items : [];
  const items: StoreItemRecord[] = rawItems
    .filter((it): it is StoreItemRecord => Boolean(it && typeof it === 'object' && String(it.name || '').trim()))
    .map((it) => ({
      ...it,
      item_id: String(it.item_id || '').trim(),
      name: String(it.name || '').trim(),
      sku: it.sku ? String(it.sku).trim() : undefined,
      category: String(it.category || 'General Supplies').trim() || 'General Supplies',
      unit: String(it.unit || 'pcs').trim() || 'pcs',
      current_stock: Number.isFinite(Number(it.current_stock)) ? Math.max(0, roundStoreQty(Number(it.current_stock))) : 0,
      min_stock_alert: Number.isFinite(Number(it.min_stock_alert)) ? Math.max(0, roundStoreQty(Number(it.min_stock_alert))) : 0,
      location: it.location ? String(it.location).trim() : undefined,
      default_unit_cost:
        it.default_unit_cost !== undefined && it.default_unit_cost !== null && String(it.default_unit_cost).trim() !== ''
          ? roundStoreMoney(Number(it.default_unit_cost))
          : undefined,
      notes: it.notes ? String(it.notes).trim() : undefined,
      active_status: it.active_status === 'Archived' ? 'Archived' : 'Active',
      updated_at: typeof it.updated_at === 'string' && it.updated_at ? it.updated_at : nowIso,
    }));

  const rawStaff = Array.isArray(base.staff) ? base.staff : [];
  const staff: StoreStaffRecord[] = [];
  const staffIdsSeen = new Set<string>();
  const staffByNameLower = new Map<string, StoreStaffRecord>();

  for (const s of rawStaff) {
    if (!s || typeof s !== 'object') continue;
    const fullName = String(s.full_name || '').trim();
    if (!fullName) continue;
    let staffId = String(s.staff_id || '').trim();
    if (!staffId || staffIdsSeen.has(staffId.toUpperCase())) {
      staffId = generateNextStoreId('STR-STF', staffIdsSeen);
    }
    staffIdsSeen.add(staffId.toUpperCase());
    const rec: StoreStaffRecord = {
      staff_id: staffId,
      staff_code: s.staff_code ? String(s.staff_code).trim() : undefined,
      full_name: fullName,
      department: String(s.department || '').trim(),
      designation: s.designation ? String(s.designation).trim() : undefined,
      notes: s.notes ? String(s.notes).trim() : undefined,
      active_status: s.active_status === 'Archived' ? 'Archived' : 'Active',
      created_at: typeof s.created_at === 'string' && s.created_at ? s.created_at : nowIso,
      updated_at: typeof s.updated_at === 'string' && s.updated_at ? s.updated_at : nowIso,
    };
    staff.push(rec);
    if (!staffByNameLower.has(fullName.toLowerCase())) {
      staffByNameLower.set(fullName.toLowerCase(), rec);
    }
  }

  const rawTransactions = Array.isArray(base.transactions) ? base.transactions : [];

  // Auto-backfill StoreStaffRecord entries from legacy settings.staff_names and historical transactions
  const backfillDeptByNameLower = new Map<string, string>();
  for (const t of rawTransactions) {
    if (!t || typeof t !== 'object') continue;
    const sName = String(t.staff_name || '').trim();
    const sDept = String(t.department || '').trim();
    if (sName && sDept && !backfillDeptByNameLower.has(sName.toLowerCase())) {
      backfillDeptByNameLower.set(sName.toLowerCase(), sDept);
    }
  }

  const candidateStaffNames = [
    ...settings.staff_names,
    ...rawTransactions
      .map((t) => (t && typeof t === 'object' ? String(t.staff_name || '').trim() : ''))
      .filter(Boolean),
  ];

  for (const candidateName of candidateStaffNames) {
    const key = candidateName.toLowerCase();
    if (staffByNameLower.has(key)) continue;
    const newId = generateNextStoreId('STR-STF', staffIdsSeen);
    staffIdsSeen.add(newId.toUpperCase());
    const rec: StoreStaffRecord = {
      staff_id: newId,
      full_name: candidateName,
      department: backfillDeptByNameLower.get(key) || '',
      active_status: 'Active',
      created_at: nowIso,
      updated_at: nowIso,
    };
    staff.push(rec);
    staffByNameLower.set(key, rec);
  }

  const transactions: StoreTransactionRecord[] = rawTransactions
    .filter((t): t is StoreTransactionRecord => Boolean(t && typeof t === 'object' && String(t.txn_id || '').trim()))
    .map((t) => {
      const staffNameClean = t.staff_name ? String(t.staff_name).trim() : undefined;
      let resolvedStaffId = t.staff_id ? String(t.staff_id).trim() : undefined;
      if (!resolvedStaffId && staffNameClean) {
        resolvedStaffId = staffByNameLower.get(staffNameClean.toLowerCase())?.staff_id;
      }
      return {
        ...t,
        txn_id: String(t.txn_id).trim(),
        slip_id: String(t.slip_id || '').trim(),
        item_id: String(t.item_id || '').trim(),
        item_name: String(t.item_name || '').trim(),
        item_unit: String(t.item_unit || 'pcs').trim(),
        change_qty: Number.isFinite(Number(t.change_qty)) ? roundStoreQty(Number(t.change_qty)) : 0,
        balance_after: Number.isFinite(Number(t.balance_after)) ? roundStoreQty(Number(t.balance_after)) : 0,
        staff_id: resolvedStaffId,
        staff_name: staffNameClean,
        department: t.department ? String(t.department).trim() : undefined,
        vendor_name: t.vendor_name ? String(t.vendor_name).trim() : undefined,
        bill_number: t.bill_number ? String(t.bill_number).trim() : undefined,
        bill_id: t.bill_id ? String(t.bill_id).trim() : undefined,
        reference_note: t.reference_note ? String(t.reference_note).trim() : undefined,
        is_reversal: t.is_reversal === true || String(t.is_reversal).toLowerCase() === 'true' ? true : undefined,
        reversed_by_txn_id: t.reversed_by_txn_id ? String(t.reversed_by_txn_id).trim() : undefined,
        reverses_txn_id: t.reverses_txn_id ? String(t.reverses_txn_id).trim() : undefined,
      };
    });

  const bills: StoreBillRecord[] = (Array.isArray(base.bills) ? base.bills : [])
    .filter((b): b is StoreBillRecord => Boolean(b && typeof b === 'object' && String(b.bill_id || '').trim()))
    .map((b) => ({
      ...b,
      bill_id: String(b.bill_id).trim(),
      bill_number: String(b.bill_number || '').trim(),
      vendor_name: String(b.vendor_name || '').trim(),
      bill_date: String(b.bill_date || '').trim(),
      category: String(b.category || 'General Supplies').trim() || 'General Supplies',
      total_amount: Number.isFinite(Number(b.total_amount)) ? Math.max(0, roundStoreMoney(Number(b.total_amount))) : 0,
      slip_id: b.slip_id ? String(b.slip_id).trim() : undefined,
      drive_file_id: b.drive_file_id ? String(b.drive_file_id).trim() : undefined,
      image_url: b.image_url ? String(b.image_url).trim() : undefined,
      notes: b.notes ? String(b.notes).trim() : undefined,
      image_data_url: b.image_data_url ? String(b.image_data_url) : undefined,
    }));

  const activeStaffNames = normalizeStoreStringList(
    staff.filter((s) => s.active_status !== 'Archived').map((s) => s.full_name),
    []
  ).sort((a, b) => a.localeCompare(b));

  const syncedSettings: StoreSettings = {
    ...settings,
    staff_names: activeStaffNames,
  };

  return {
    items,
    staff,
    transactions,
    bills,
    settings: syncedSettings,
    revision: Number.isFinite(Number(base.revision)) ? Number(base.revision) : 0,
    updatedAt: nowIso,
  };
}

export function roundStoreQty(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function roundStoreMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function isStoreItemLowStock(item: Pick<StoreItemRecord, 'current_stock' | 'min_stock_alert' | 'active_status'>): boolean {
  if (item.active_status === 'Archived') return false;
  return Number(item.current_stock || 0) <= Number(item.min_stock_alert || 0);
}

export function formatStoreNumber(value: number | undefined | null): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num)
    ? String(num)
    : num.toLocaleString('en-IN', { maximumFractionDigits: 3 });
}

export function formatStoreCurrency(
  amount: number | undefined | null,
  symbol: string = '₹'
): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return `${symbol}0`;
  return `${symbol}${num.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function getStoreTodayDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getStoreNowDatetimeLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

const MONTH_ABBR_INDEX: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

/**
 * Extracts a YYYY-MM-DD key from ISO strings, YYYY-MM-DDTHH:mm local strings,
 * or Google Sheets coerced Date strings (e.g. "Tue Dec 29 2026 08:55:00 GMT+0530 (...)").
 */
export function extractStoreDateKey(raw?: string | null): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }
  const sheetMatch = /^[A-Za-z]{3}\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})/.exec(s);
  if (sheetMatch) {
    const mon = MONTH_ABBR_INDEX[sheetMatch[1].toLowerCase()];
    if (mon) {
      return `${sheetMatch[3]}-${String(mon).padStart(2, '0')}-${String(Number(sheetMatch[2])).padStart(2, '0')}`;
    }
  }
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(s);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${dmyMatch[3]}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return '';
}

export function extractStoreYearMonthKey(raw?: string | null): string {
  const dateKey = extractStoreDateKey(raw);
  return dateKey ? dateKey.slice(0, 7) : '';
}

export function formatStoreDateTime(isoOrLocal?: string): string {
  if (!isoOrLocal) return '—';
  const raw = String(isoOrLocal).trim();
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatStoreDateOnly(isoOrLocal?: string): string {
  if (!isoOrLocal) return '—';
  const raw = String(isoOrLocal).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return raw;
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function getStoreTxnLabel(type: StoreTransactionType): string {
  switch (type) {
    case 'issue_staff':
      return 'Issued';
    case 'receive_goods':
      return 'Received';
    case 'adjustment':
      return 'Adjusted';
  }
}

export interface StoreDashboardStats {
  totalActiveItems: number;
  lowStockCount: number;
  outOfStockCount: number;
  issuedTodayLines: number;
  issuedTodaySlips: number;
  receivedTodayLines: number;
  receivedTodaySlips: number;
  totalBillsCount: number;
  pendingBillsCount: number;
}

export function computeStoreDashboardStats(
  db: StoreDatabase,
  todayDate: string = getStoreTodayDate()
): StoreDashboardStats {
  const activeItems = db.items.filter((item) => item.active_status !== 'Archived');
  const lowStockCount = activeItems.filter((item) => isStoreItemLowStock(item)).length;
  const outOfStockCount = activeItems.filter((item) => item.current_stock <= 0).length;

  const issuedSlips = new Set<string>();
  const receivedSlips = new Set<string>();
  let issuedTodayLines = 0;
  let receivedTodayLines = 0;

  for (const txn of db.transactions) {
    if (txn.is_reversal) continue;
    const txnDate =
      extractStoreDateKey(txn.txn_datetime) || extractStoreDateKey(txn.created_at);
    if (txnDate !== todayDate) continue;
    if (txn.type === 'issue_staff') {
      issuedTodayLines += 1;
      issuedSlips.add(txn.slip_id);
    } else if (txn.type === 'receive_goods') {
      receivedTodayLines += 1;
      receivedSlips.add(txn.slip_id);
    }
  }

  return {
    totalActiveItems: activeItems.length,
    lowStockCount,
    outOfStockCount,
    issuedTodayLines,
    issuedTodaySlips: issuedSlips.size,
    receivedTodayLines,
    receivedTodaySlips: receivedSlips.size,
    totalBillsCount: db.bills.length,
    pendingBillsCount: db.bills.filter((b) => b.payment_status === 'Pending').length,
  };
}

export function validateIssueSlipLines(
  items: StoreItemRecord[],
  lines: StoreIssueLineInput[]
): { ok: true } | { ok: false; message: string } {
  if (!Array.isArray(lines) || lines.length === 0) {
    return { ok: false, message: 'Add at least one item to issue.' };
  }
  const byId = new Map(items.map((item) => [item.item_id, item]));
  const requestedByItem = new Map<string, number>();

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const itemId = String(line?.item_id || '').trim();
    const qty = Number(line?.qty);
    if (!itemId) {
      return { ok: false, message: `Row ${i + 1}: Please select an item.` };
    }
    const item = byId.get(itemId);
    if (!item || item.active_status === 'Archived') {
      return { ok: false, message: `Row ${i + 1}: Selected item is unavailable or archived.` };
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      return { ok: false, message: `${item.name}: Enter a quantity greater than 0.` };
    }
    const prev = requestedByItem.get(itemId) || 0;
    const totalReq = roundStoreQty(prev + qty);
    if (totalReq > roundStoreQty(item.current_stock)) {
      return {
        ok: false,
        message: `${item.name}: Cannot issue ${formatStoreNumber(totalReq)} ${item.unit} — only ${formatStoreNumber(item.current_stock)} ${item.unit} available.`,
      };
    }
    requestedByItem.set(itemId, totalReq);
  }

  return { ok: true };
}

export function validateReceiveSlipLines(
  items: StoreItemRecord[],
  lines: StoreReceiveLineInput[]
): { ok: true } | { ok: false; message: string } {
  if (!Array.isArray(lines) || lines.length === 0) {
    return { ok: false, message: 'Add at least one item to receive.' };
  }
  const byId = new Map(items.map((item) => [item.item_id, item]));

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const qty = Number(line?.qty);
    if (!Number.isFinite(qty) || qty <= 0) {
      return { ok: false, message: `Row ${i + 1}: Enter a quantity received greater than 0.` };
    }
    if (line?.unit_cost !== undefined && line.unit_cost !== null && String(line.unit_cost) !== '') {
      const cost = Number(line.unit_cost);
      if (!Number.isFinite(cost) || cost < 0) {
        return { ok: false, message: `Row ${i + 1}: Unit cost cannot be negative.` };
      }
    }
    const itemId = String(line?.item_id || '').trim();
    if (itemId) {
      const item = byId.get(itemId);
      if (!item) {
        return { ok: false, message: `Row ${i + 1}: Selected item was not found.` };
      }
    } else if (line?.new_item) {
      const name = String(line.new_item.name || '').trim();
      const unit = String(line.new_item.unit || '').trim();
      if (!name) {
        return { ok: false, message: `Row ${i + 1}: Enter a name for the new item.` };
      }
      if (!unit) {
        return { ok: false, message: `Row ${i + 1}: Choose a unit for "${name}".` };
      }
    } else {
      return { ok: false, message: `Row ${i + 1}: Select an existing item or add a new item.` };
    }
  }

  return { ok: true };
}

function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildStoreInventoryCsv(items: StoreItemRecord[]): string {
  const headers = [
    'Item Name',
    'SKU',
    'Category',
    'Current Stock',
    'Unit',
    'Min Alert',
    'Status',
    'Location / Rack',
    'Notes',
  ];
  const rows = items.map((item) => [
    item.name,
    item.sku || '',
    item.category,
    item.current_stock,
    item.unit,
    item.min_stock_alert,
    item.active_status === 'Archived'
      ? 'Archived'
      : item.current_stock <= 0
        ? 'Out of Stock'
        : isStoreItemLowStock(item)
          ? 'Low Stock'
          : 'In Stock',
    item.location || '',
    item.notes || '',
  ]);
  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function buildStoreLedgerCsv(transactions: StoreTransactionRecord[]): string {
  const headers = [
    'Date & Time',
    'Slip No.',
    'Type',
    'Item Name',
    'Qty Change',
    'Unit',
    'Balance After',
    'Staff / Vendor',
    'Department',
    'Challan No.',
    'Remarks',
    'Recorded By',
  ];
  const rows = transactions.map((t) => [
    t.txn_datetime || t.created_at,
    t.slip_id,
    t.is_reversal ? 'Reversal' : t.slip_id?.startsWith('STR-OPN') ? 'Opening' : getStoreTxnLabel(t.type),
    t.item_name,
    t.change_qty,
    t.item_unit,
    t.balance_after,
    t.staff_name || t.vendor_name || (t.slip_id?.startsWith('STR-OPN') ? 'Opening Stock' : ''),
    t.department || '',
    t.bill_number || '',
    t.is_reversal
      ? t.reference_note
        ? `[Reversal] ${t.reference_note}`
        : '[Reversal]'
      : t.reversed_by_txn_id
        ? t.reference_note
          ? `[Reversed] ${t.reference_note}`
          : '[Reversed]'
        : t.reference_note || '',
    t.recorded_by,
  ]);
  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function buildStoreBillsCsv(bills: StoreBillRecord[]): string {
  const headers = [
    'Date',
    'Challan / Receipt No.',
    'Vendor / Supplier',
    'Category',
    'Slip No.',
    'Notes',
    'Recorded By',
  ];
  const rows = bills.map((bill) => [
    bill.bill_date,
    bill.bill_number,
    bill.vendor_name,
    bill.category,
    bill.slip_id || '',
    bill.notes || '',
    bill.recorded_by,
  ]);
  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function isValidStoreYearMonth(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value.trim());
}

export function formatStoreYearMonthLabel(ym: string): string {
  if (!isValidStoreYearMonth(ym)) return String(ym || 'All Time');
  const [year, month] = ym.trim().split('-').map(Number);
  const dt = new Date(year, month - 1, 1);
  return dt.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export function getStoreAvailableMonths(db: StoreDatabase): string[] {
  const set = new Set<string>();
  const nowMonth = getStoreTodayDate().slice(0, 7);
  if (isValidStoreYearMonth(nowMonth)) set.add(nowMonth);
  for (const t of db.transactions || []) {
    const ym =
      extractStoreYearMonthKey(t.txn_datetime) || extractStoreYearMonthKey(t.created_at);
    if (isValidStoreYearMonth(ym)) set.add(ym);
  }
  for (const b of db.bills || []) {
    const ym =
      extractStoreYearMonthKey(b.bill_date) || extractStoreYearMonthKey(b.created_at);
    if (isValidStoreYearMonth(ym)) set.add(ym);
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export function filterStoreTransactionsByMonth(
  transactions: StoreTransactionRecord[],
  month?: string | null
): StoreTransactionRecord[] {
  if (!isValidStoreYearMonth(month)) return transactions;
  const ym = month.trim();
  return transactions.filter((t) => {
    const txnYm =
      extractStoreYearMonthKey(t.txn_datetime) || extractStoreYearMonthKey(t.created_at);
    return txnYm === ym;
  });
}

export function filterStoreBillsByMonth(
  bills: StoreBillRecord[],
  month?: string | null
): StoreBillRecord[] {
  if (!isValidStoreYearMonth(month)) return bills;
  const ym = month.trim();
  return bills.filter((b) => {
    const billYm =
      extractStoreYearMonthKey(b.bill_date) || extractStoreYearMonthKey(b.created_at);
    return billYm === ym;
  });
}

export function isValidStoreDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value.trim());
}

export function filterStoreTransactionsByDate(
  transactions: StoreTransactionRecord[],
  date: string
): StoreTransactionRecord[] {
  const clean = String(date || '').trim();
  if (!isValidStoreDate(clean)) return [];
  return transactions
    .filter((t) => {
      const txnDate =
        extractStoreDateKey(t.txn_datetime) || extractStoreDateKey(t.created_at);
      return txnDate === clean;
    })
    .sort((a, b) => {
      const ta =
        parseTimestampMs(a.txn_datetime) || parseTimestampMs(a.created_at);
      const tb =
        parseTimestampMs(b.txn_datetime) || parseTimestampMs(b.created_at);
      if (ta !== tb) return tb - ta;
      return String(b.txn_id || '').localeCompare(String(a.txn_id || ''));
    });
}

export function filterStoreTransactionsByType(
  transactions: StoreTransactionRecord[],
  type: StoreTransactionType
): StoreTransactionRecord[] {
  return transactions.filter((t) => t.type === type);
}

export function getStoreLatestActiveDate(
  transactions: StoreTransactionRecord[]
): { date: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const t of transactions) {
    const ymd =
      extractStoreDateKey(t.txn_datetime) || extractStoreDateKey(t.created_at);
    if (isValidStoreDate(ymd)) {
      counts.set(ymd, (counts.get(ymd) || 0) + 1);
    }
  }
  let latest = '';
  for (const ymd of counts.keys()) {
    if (ymd > latest) latest = ymd;
  }
  if (!latest) return null;
  return { date: latest, count: counts.get(latest) || 0 };
}

export interface StoreDailyLogSlipSummary {
  slip_id: string;
  type: StoreTransactionType;
  datetime: string;
  party: string;
  submeta: string;
  recorded_by: string;
  allReversed: boolean;
  txns: StoreTransactionRecord[];
}

export interface StoreDailyLogSummary {
  date: string;
  totalLines: number;
  issuedLines: number;
  issuedSlips: number;
  receivedLines: number;
  receivedSlips: number;
  adjustedLines: number;
  slips: StoreDailyLogSlipSummary[];
}

export function getStoreDailyLogSummary(
  transactions: StoreTransactionRecord[],
  date: string
): StoreDailyLogSummary {
  const dayTxns = filterStoreTransactionsByDate(transactions, date);
  const slipMap = new Map<string, StoreTransactionRecord[]>();
  const issuedSlipSet = new Set<string>();
  const receivedSlipSet = new Set<string>();
  let issuedLines = 0;
  let receivedLines = 0;
  let adjustedLines = 0;

  for (const txn of dayTxns) {
    const list = slipMap.get(txn.slip_id);
    if (list) list.push(txn);
    else slipMap.set(txn.slip_id, [txn]);

    if (!txn.is_reversal) {
      if (txn.type === 'issue_staff') {
        issuedLines += 1;
        issuedSlipSet.add(txn.slip_id);
      } else if (txn.type === 'receive_goods') {
        receivedLines += 1;
        receivedSlipSet.add(txn.slip_id);
      } else if (txn.type === 'adjustment') {
        adjustedLines += 1;
      }
    }
  }

  const slips: StoreDailyLogSlipSummary[] = Array.from(slipMap.entries()).map(([slip_id, txns]) => {
    const primary = txns.find((t) => !t.is_reversal) || txns[0];
    const party =
      primary.staff_name ||
      primary.vendor_name ||
      (primary.type === 'adjustment' ? 'Stock Adjustment' : 'Direct Stock Entry');
    const parts: string[] = [];
    if (primary.staff_id) parts.push(primary.staff_id);
    if (primary.department) parts.push(primary.department);
    if (primary.bill_number) parts.push(`Challan ${primary.bill_number}`);
    const nonReversal = txns.filter((t) => !t.is_reversal);
    const allReversed =
      nonReversal.length > 0 && nonReversal.every((t) => Boolean(t.reversed_by_txn_id));
    return {
      slip_id,
      type: primary.type,
      datetime: primary.txn_datetime || primary.created_at,
      party,
      submeta: parts.join(' · '),
      recorded_by: primary.recorded_by,
      allReversed,
      txns,
    };
  });

  return {
    date,
    totalLines: dayTxns.length,
    issuedLines,
    issuedSlips: issuedSlipSet.size,
    receivedLines,
    receivedSlips: receivedSlipSet.size,
    adjustedLines,
    slips,
  };
}

export function buildStoreIssuanceCsv(transactions: StoreTransactionRecord[]): string {
  const issued = filterStoreTransactionsByType(transactions, 'issue_staff');
  const headers = [
    'Date & Time',
    'Slip No.',
    'Item Name',
    'Qty Issued',
    'Unit',
    'Balance After',
    'Issued To (Staff)',
    'Department',
    'Purpose / Note',
    'Recorded By',
  ];
  const rows = issued.map((t) => [
    t.txn_datetime || t.created_at,
    t.slip_id,
    t.item_name,
    t.is_reversal ? -Math.abs(t.change_qty) : Math.abs(t.change_qty),
    t.item_unit,
    t.balance_after,
    t.staff_name || '',
    t.department || '',
    t.is_reversal
      ? t.reference_note
        ? `[Reversal] ${t.reference_note}`
        : '[Reversal]'
      : t.reversed_by_txn_id
        ? t.reference_note
          ? `[Reversed] ${t.reference_note}`
          : '[Reversed]'
        : t.reference_note || '',
    t.recorded_by,
  ]);
  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function buildStoreReceivingCsv(transactions: StoreTransactionRecord[]): string {
  const received = filterStoreTransactionsByType(transactions, 'receive_goods');
  const headers = [
    'Date & Time',
    'Slip No.',
    'Item Name',
    'Qty Received',
    'Unit',
    'Balance After',
    'Vendor / Source',
    'Challan No.',
    'Remarks',
    'Recorded By',
  ];
  const rows = received.map((t) => [
    t.txn_datetime || t.created_at,
    t.slip_id,
    t.item_name,
    t.is_reversal ? -Math.abs(t.change_qty) : Math.abs(t.change_qty),
    t.item_unit,
    t.balance_after,
    t.vendor_name || (t.slip_id?.startsWith('STR-OPN') ? 'Opening Stock' : ''),
    t.bill_number || '',
    t.is_reversal
      ? t.reference_note
        ? `[Reversal] ${t.reference_note}`
        : '[Reversal]'
      : t.reversed_by_txn_id
        ? t.reference_note
          ? `[Reversed] ${t.reference_note}`
          : '[Reversed]'
        : t.reference_note || '',
    t.recorded_by,
  ]);
  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export interface StoreMonthlySummaryRow {
  item_id: string;
  name: string;
  sku?: string;
  category: string;
  unit: string;
  location?: string;
  opening_stock: number;
  received_qty: number;
  issued_qty: number;
  adjustment_qty: number;
  closing_stock: number;
  min_stock_alert: number;
  unit_cost?: number;
  closing_value: number;
  low_stock: boolean;
}

export interface StoreMonthlyDepartmentSummary {
  department: string;
  slips_count: number;
  lines_count: number;
  units_issued: number;
}

export interface StoreMonthlyReportData {
  month: string | null;
  periodLabel: string;
  totalActiveItems: number;
  lowStockItemsCount: number;
  outOfStockItemsCount: number;
  totalReceivedQty: number;
  totalIssuedQty: number;
  totalAdjustmentNet: number;
  totalClosingValue: number;
  totalBillsCount: number;
  totalBilledAmount: number;
  pendingBilledAmount: number;
  issueSlipsCount: number;
  receiveSlipsCount: number;
  rows: StoreMonthlySummaryRow[];
  departmentBreakdown: StoreMonthlyDepartmentSummary[];
}

export function computeStoreMonthlySummaryReport(
  db: StoreDatabase,
  month?: string | null
): StoreMonthlyReportData {
  const validMonth = isValidStoreYearMonth(month) ? month.trim() : null;
  const periodLabel = validMonth ? formatStoreYearMonthLabel(validMonth) : 'All Time';

  const activeItems = (db.items || [])
    .filter((i) => i.active_status !== 'Archived')
    .sort((a, b) => a.name.localeCompare(b.name));
  const activeItemIds = new Set(activeItems.map((i) => i.item_id));

  // Pre-index transactions per item_id (also retain snapshots for deleted/archived items so past reports stay intact)
  const periodReceivedByItem = new Map<string, number>();
  const periodIssuedByItem = new Map<string, number>();
  const periodAdjByItem = new Map<string, number>();
  const postPeriodDeltaByItem = new Map<string, number>();
  const removedItemMeta = new Map<
    string,
    { name: string; unit: string; latestBalance: number; latestTs: number }
  >();

  const issueSlips = new Set<string>();
  const receiveSlips = new Set<string>();

  const deptAcc = new Map<
    string,
    { slips: Set<string>; lines: number; units: number }
  >();

  for (const txn of db.transactions || []) {
    const txnYm =
      extractStoreYearMonthKey(txn.txn_datetime) || extractStoreYearMonthKey(txn.created_at);
    const delta = Number(txn.change_qty) || 0;

    if (validMonth && isValidStoreYearMonth(txnYm) && txnYm > validMonth) {
      postPeriodDeltaByItem.set(
        txn.item_id,
        roundStoreQty((postPeriodDeltaByItem.get(txn.item_id) || 0) + delta)
      );
      continue;
    }

    if (validMonth && txnYm !== validMonth) {
      continue;
    }

    if (!activeItemIds.has(txn.item_id)) {
      const ts =
        Date.parse(txn.created_at || '') || Date.parse(txn.txn_datetime || '') || 0;
      const prev = removedItemMeta.get(txn.item_id);
      if (!prev || ts >= prev.latestTs) {
        removedItemMeta.set(txn.item_id, {
          name: txn.item_name || prev?.name || 'Removed Item',
          unit: txn.item_unit || prev?.unit || 'pcs',
          latestBalance: Number(txn.balance_after) || 0,
          latestTs: ts,
        });
      }
    }

    if (txn.type === 'receive_goods') {
      periodReceivedByItem.set(
        txn.item_id,
        roundStoreQty((periodReceivedByItem.get(txn.item_id) || 0) + delta)
      );
      if (!txn.is_reversal && txn.slip_id) receiveSlips.add(txn.slip_id);
    } else if (txn.type === 'issue_staff') {
      // change_qty is negative when issued, positive when reversed
      periodIssuedByItem.set(
        txn.item_id,
        roundStoreQty((periodIssuedByItem.get(txn.item_id) || 0) - delta)
      );
      if (!txn.is_reversal && txn.slip_id) issueSlips.add(txn.slip_id);

      const deptName = (txn.department || 'General / Unassigned').trim() || 'General / Unassigned';
      const entry = deptAcc.get(deptName) || {
        slips: new Set<string>(),
        lines: 0,
        units: 0,
      };
      if (!txn.is_reversal) {
        if (txn.slip_id) entry.slips.add(txn.slip_id);
        entry.lines += 1;
      }
      entry.units = roundStoreQty(entry.units - delta);
      deptAcc.set(deptName, entry);
    } else if (txn.type === 'adjustment') {
      periodAdjByItem.set(
        txn.item_id,
        roundStoreQty((periodAdjByItem.get(txn.item_id) || 0) + delta)
      );
    }
  }

  let totalReceivedQty = 0;
  let totalIssuedQty = 0;
  let totalAdjustmentNet = 0;
  let totalClosingValue = 0;
  let lowStockItemsCount = 0;
  let outOfStockItemsCount = 0;

  const rows: StoreMonthlySummaryRow[] = activeItems.map((item) => {
    const received_qty = roundStoreQty(periodReceivedByItem.get(item.item_id) || 0);
    const issued_qty = roundStoreQty(periodIssuedByItem.get(item.item_id) || 0);
    const adjustment_qty = roundStoreQty(periodAdjByItem.get(item.item_id) || 0);
    const postDelta = roundStoreQty(postPeriodDeltaByItem.get(item.item_id) || 0);

    const closing_stock = roundStoreQty(Math.max(0, Number(item.current_stock || 0) - postDelta));
    const netInPeriod = roundStoreQty(received_qty - issued_qty + adjustment_qty);
    const opening_stock = roundStoreQty(Math.max(0, closing_stock - netInPeriod));
    const unit_cost = item.default_unit_cost;
    const closing_value =
      unit_cost !== undefined && closing_stock > 0
        ? roundStoreMoney(closing_stock * unit_cost)
        : 0;
    const low_stock = closing_stock <= Number(item.min_stock_alert || 0);

    if (low_stock) lowStockItemsCount += 1;
    if (closing_stock <= 0) outOfStockItemsCount += 1;

    totalReceivedQty = roundStoreQty(totalReceivedQty + received_qty);
    totalIssuedQty = roundStoreQty(totalIssuedQty + issued_qty);
    totalAdjustmentNet = roundStoreQty(totalAdjustmentNet + adjustment_qty);
    totalClosingValue = roundStoreMoney(totalClosingValue + closing_value);

    return {
      item_id: item.item_id,
      name: item.name,
      sku: item.sku,
      category: item.category,
      unit: item.unit,
      location: item.location,
      opening_stock,
      received_qty,
      issued_qty,
      adjustment_qty,
      closing_stock,
      min_stock_alert: item.min_stock_alert,
      unit_cost,
      closing_value,
      low_stock,
    };
  });

  // Preserve historical report rows for deleted/removed items that had transactions in this period
  const removedRows: StoreMonthlySummaryRow[] = Array.from(removedItemMeta.entries())
    .map(([itemId, meta]) => {
      const received_qty = roundStoreQty(periodReceivedByItem.get(itemId) || 0);
      const issued_qty = roundStoreQty(periodIssuedByItem.get(itemId) || 0);
      const adjustment_qty = roundStoreQty(periodAdjByItem.get(itemId) || 0);
      if (received_qty === 0 && issued_qty === 0 && adjustment_qty === 0) return null;
      const closing_stock = roundStoreQty(Math.max(0, meta.latestBalance));
      const netInPeriod = roundStoreQty(received_qty - issued_qty + adjustment_qty);
      const opening_stock = roundStoreQty(Math.max(0, closing_stock - netInPeriod));

      totalReceivedQty = roundStoreQty(totalReceivedQty + received_qty);
      totalIssuedQty = roundStoreQty(totalIssuedQty + issued_qty);
      totalAdjustmentNet = roundStoreQty(totalAdjustmentNet + adjustment_qty);

      return {
        item_id: itemId,
        name: `${meta.name} (Removed)`,
        category: 'Removed Item',
        unit: meta.unit,
        opening_stock,
        received_qty,
        issued_qty,
        adjustment_qty,
        closing_stock,
        min_stock_alert: 0,
        closing_value: 0,
        low_stock: false,
      } as StoreMonthlySummaryRow;
    })
    .filter((r): r is StoreMonthlySummaryRow => r !== null)
    .sort((a, b) => a.name.localeCompare(b.name));

  rows.push(...removedRows);

  const departmentBreakdown: StoreMonthlyDepartmentSummary[] = Array.from(deptAcc.entries())
    .map(([department, info]) => ({
      department,
      slips_count: info.slips.size,
      lines_count: info.lines,
      units_issued: roundStoreQty(info.units),
    }))
    .filter((d) => d.lines_count > 0 || d.units_issued !== 0)
    .sort((a, b) => b.units_issued - a.units_issued || a.department.localeCompare(b.department));

  const periodBills = filterStoreBillsByMonth(db.bills || [], validMonth);
  const totalBilledAmount = roundStoreMoney(
    periodBills.reduce((sum, b) => sum + Number(b.total_amount || 0), 0)
  );
  const pendingBilledAmount = roundStoreMoney(
    periodBills
      .filter((b) => b.payment_status === 'Pending')
      .reduce((sum, b) => sum + Number(b.total_amount || 0), 0)
  );

  return {
    month: validMonth,
    periodLabel,
    totalActiveItems: activeItems.length,
    lowStockItemsCount,
    outOfStockItemsCount,
    totalReceivedQty,
    totalIssuedQty,
    totalAdjustmentNet,
    totalClosingValue,
    totalBillsCount: periodBills.length,
    totalBilledAmount,
    pendingBilledAmount,
    issueSlipsCount: issueSlips.size,
    receiveSlipsCount: receiveSlips.size,
    rows,
    departmentBreakdown,
  };
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface RemoteStorePayload {
  items?: StoreItemRecord[];
  staff?: StoreStaffRecord[];
  transactions?: StoreTransactionRecord[];
  bills?: StoreBillRecord[];
  settings?: Partial<StoreSettings> | null;
}

export interface StoreTombstoneIds {
  items?: Iterable<string>;
  staff?: Iterable<string>;
  bills?: Iterable<string>;
  transactions?: Iterable<string>;
}

function parseTimestampMs(val?: string): number {
  if (!val) return 0;
  const ms = Date.parse(val);
  return Number.isFinite(ms) ? ms : 0;
}

export function mergeStoreDatabasesFromRemote(
  localDb: StoreDatabase,
  remote: RemoteStorePayload,
  deleted?: StoreTombstoneIds
): { db: StoreDatabase; changed: boolean } {
  const deletedItems = new Set(Array.from(deleted?.items || []).map((id) => String(id).trim()));
  const deletedStaff = new Set(Array.from(deleted?.staff || []).map((id) => String(id).trim()));
  const deletedBills = new Set(Array.from(deleted?.bills || []).map((id) => String(id).trim()));
  const deletedTxns = new Set(Array.from(deleted?.transactions || []).map((id) => String(id).trim()));

  let changed = false;

  // 1. Items: newer updated_at wins; tombstoned IDs ignored
  const itemMap = new Map<string, StoreItemRecord>();
  for (const it of localDb.items) {
    if (!it.item_id || deletedItems.has(it.item_id)) continue;
    itemMap.set(it.item_id, it);
  }
  for (const remoteItem of Array.isArray(remote.items) ? remote.items : []) {
    const id = String(remoteItem?.item_id || '').trim();
    if (!id || deletedItems.has(id) || !String(remoteItem?.name || '').trim()) continue;
    const localItem = itemMap.get(id);
    if (!localItem) {
      itemMap.set(id, remoteItem);
      changed = true;
    } else if (parseTimestampMs(remoteItem.updated_at) > parseTimestampMs(localItem.updated_at)) {
      itemMap.set(id, remoteItem);
      changed = true;
    }
  }

  // 2. Staff: match by staff_id, newer updated_at wins
  const staffMap = new Map<string, StoreStaffRecord>();
  for (const st of localDb.staff) {
    if (!st.staff_id || deletedStaff.has(st.staff_id)) continue;
    staffMap.set(st.staff_id, st);
  }
  for (const remoteStaff of Array.isArray(remote.staff) ? remote.staff : []) {
    const id = String(remoteStaff?.staff_id || '').trim();
    if (!id || deletedStaff.has(id) || !String(remoteStaff?.full_name || '').trim()) continue;
    const localStaff = staffMap.get(id);
    if (!localStaff) {
      staffMap.set(id, remoteStaff);
      changed = true;
    } else if (parseTimestampMs(remoteStaff.updated_at) > parseTimestampMs(localStaff.updated_at)) {
      staffMap.set(id, remoteStaff);
      changed = true;
    }
  }

  // 3. Transactions: respect tombstones; merge reversal markers cleanly
  const txnMap = new Map<string, StoreTransactionRecord>();
  for (const t of localDb.transactions) {
    if (!t.txn_id || deletedTxns.has(t.txn_id)) continue;
    txnMap.set(t.txn_id, t);
  }
  for (const rt of Array.isArray(remote.transactions) ? remote.transactions : []) {
    const id = String(rt?.txn_id || '').trim();
    if (!id || deletedTxns.has(id)) continue;
    const lt = txnMap.get(id);
    if (!lt) {
      const cleanedRemote =
        rt.reversed_by_txn_id && deletedTxns.has(rt.reversed_by_txn_id)
          ? { ...rt, reversed_by_txn_id: undefined }
          : rt;
      txnMap.set(id, cleanedRemote);
      changed = true;
    } else if (
      rt.reversed_by_txn_id &&
      !deletedTxns.has(rt.reversed_by_txn_id) &&
      !lt.reversed_by_txn_id
    ) {
      txnMap.set(id, { ...lt, reversed_by_txn_id: rt.reversed_by_txn_id });
      changed = true;
    }
  }
  const mergedTxns = Array.from(txnMap.values()).sort((a, b) => {
    const ta = parseTimestampMs(a.created_at) || parseTimestampMs(a.txn_datetime);
    const tb = parseTimestampMs(b.created_at) || parseTimestampMs(b.txn_datetime);
    return tb - ta;
  });

  // 4. Bills: keep local image_data_url fallback while adopting Drive metadata from remote
  const billMap = new Map<string, StoreBillRecord>();
  for (const b of localDb.bills) {
    if (!b.bill_id || deletedBills.has(b.bill_id)) continue;
    billMap.set(b.bill_id, b);
  }
  for (const rb of Array.isArray(remote.bills) ? remote.bills : []) {
    const id = String(rb?.bill_id || '').trim();
    if (!id || deletedBills.has(id)) continue;
    const lb = billMap.get(id);
    if (!lb) {
      billMap.set(id, rb);
      changed = true;
    } else {
      const nextDriveId = rb.drive_file_id || lb.drive_file_id;
      const nextImageUrl = rb.image_url || lb.image_url;
      if (nextDriveId !== lb.drive_file_id || nextImageUrl !== lb.image_url) {
        billMap.set(id, {
          ...lb,
          drive_file_id: nextDriveId,
          image_url: nextImageUrl,
        });
        changed = true;
      }
    }
  }
  const mergedBills = Array.from(billMap.values()).sort(
    (a, b) => parseTimestampMs(b.created_at) - parseTimestampMs(a.created_at)
  );

  // 5. Settings: union lists
  const remoteSettings = remote.settings || {};
  const mergedSettings: StoreSettings = normalizeStoreSettings({
    categories: [
      ...localDb.settings.categories,
      ...(Array.isArray(remoteSettings.categories) ? remoteSettings.categories : []),
    ],
    units: [
      ...localDb.settings.units,
      ...(Array.isArray(remoteSettings.units) ? remoteSettings.units : []),
    ],
    departments: [
      ...localDb.settings.departments,
      ...(Array.isArray(remoteSettings.departments) ? remoteSettings.departments : []),
    ],
    locations: [
      ...localDb.settings.locations,
      ...(Array.isArray(remoteSettings.locations) ? remoteSettings.locations : []),
    ],
    staff_names: [
      ...localDb.settings.staff_names,
      ...(Array.isArray(remoteSettings.staff_names) ? remoteSettings.staff_names : []),
    ],
    vendor_names: [
      ...localDb.settings.vendor_names,
      ...(Array.isArray(remoteSettings.vendor_names) ? remoteSettings.vendor_names : []),
    ],
    currency_symbol:
      localDb.settings.currency_symbol ||
      (typeof remoteSettings.currency_symbol === 'string' ? remoteSettings.currency_symbol : '₹'),
  });

  if (!changed) {
    const settingsListsChanged =
      mergedSettings.categories.length !== localDb.settings.categories.length ||
      mergedSettings.units.length !== localDb.settings.units.length ||
      mergedSettings.departments.length !== localDb.settings.departments.length ||
      mergedSettings.locations.length !== localDb.settings.locations.length ||
      mergedSettings.vendor_names.length !== localDb.settings.vendor_names.length;
    changed = settingsListsChanged;
  }

  const normalized = normalizeStoreDatabase({
    items: Array.from(itemMap.values()),
    staff: Array.from(staffMap.values()),
    transactions: mergedTxns,
    bills: mergedBills,
    settings: mergedSettings,
    revision: changed ? (localDb.revision || 0) + 1 : localDb.revision || 0,
    updatedAt: changed ? new Date().toISOString() : localDb.updatedAt,
  });

  return { db: normalized, changed };
}

/**
 * Computes a practical suggested restock quantity to bring an item cleanly back
 * up to 2x its minimum alert level (at least 1 unit).
 */
export function computeSuggestedRestockQty(
  item: Pick<StoreItemRecord, 'current_stock' | 'min_stock_alert'>
): number {
  const minAlert = Number.isFinite(item.min_stock_alert) && item.min_stock_alert > 0
    ? item.min_stock_alert
    : 0;
  const current = Number.isFinite(item.current_stock) ? Math.max(0, item.current_stock) : 0;
  const target = minAlert > 0 ? Math.max(1, minAlert * 2) : 1;
  return Math.max(1, roundStoreQty(target - current));
}

/**
 * Updates Department safely when Staff changes: fills when empty or when the
 * current value was auto-filled for a previous staff selection, never
 * overwriting a value manually chosen by the user.
 */
export function resolveStaffDepartmentAutofill(args: {
  currentDepartment: string;
  lastAutoDepartment: string;
  nextInferredDepartment: string;
}): { department: string; lastAutoDepartment: string } {
  const current = args.currentDepartment.trim();
  const lastAuto = args.lastAutoDepartment.trim();
  const inferred = args.nextInferredDepartment.trim();

  if (!inferred) {
    return { department: args.currentDepartment, lastAutoDepartment: args.lastAutoDepartment };
  }

  const canReplace =
    !current || (lastAuto.length > 0 && current.toLowerCase() === lastAuto.toLowerCase());

  if (canReplace) {
    return { department: inferred, lastAutoDepartment: inferred };
  }

  return { department: args.currentDepartment, lastAutoDepartment: args.lastAutoDepartment };
}


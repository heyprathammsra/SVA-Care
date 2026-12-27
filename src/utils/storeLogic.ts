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
  return {
    items: Array.isArray(base.items) ? base.items : [],
    transactions: Array.isArray(base.transactions) ? base.transactions : [],
    bills: Array.isArray(base.bills) ? base.bills : [],
    settings: normalizeStoreSettings(base.settings),
    revision: Number.isFinite(Number(base.revision)) ? Number(base.revision) : 0,
    updatedAt: typeof base.updatedAt === 'string' && base.updatedAt ? base.updatedAt : new Date().toISOString(),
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
    const txnDate = String(txn.txn_datetime || txn.created_at || '').slice(0, 10);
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
    'Item ID',
    'Item Name',
    'Code / SKU',
    'Category',
    'Unit',
    'Current Stock',
    'Min Stock Alert',
    'Status',
    'Location / Rack',
    'Default Unit Cost',
    'Notes',
    'Last Updated',
  ];
  const rows = items.map((item) => [
    item.item_id,
    item.name,
    item.sku || '',
    item.category,
    item.unit,
    item.current_stock,
    item.min_stock_alert,
    item.active_status === 'Archived'
      ? 'Archived'
      : isStoreItemLowStock(item)
        ? 'Low Stock'
        : 'In Stock',
    item.location || '',
    item.default_unit_cost ?? '',
    item.notes || '',
    item.updated_at,
  ]);
  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function buildStoreLedgerCsv(transactions: StoreTransactionRecord[]): string {
  const headers = [
    'Date & Time',
    'Slip ID',
    'Transaction ID',
    'Type',
    'Item Name',
    'Unit',
    'Qty Change',
    'Balance After',
    'Unit Cost',
    'Line Total',
    'Staff Name',
    'Department',
    'Vendor / Supplier',
    'Bill / Challan No.',
    'Note / Purpose',
    'Recorded By',
  ];
  const rows = transactions.map((t) => [
    t.txn_datetime || t.created_at,
    t.slip_id,
    t.txn_id,
    getStoreTxnLabel(t.type),
    t.item_name,
    t.item_unit,
    t.change_qty,
    t.balance_after,
    t.unit_cost ?? '',
    t.line_total ?? '',
    t.staff_name || '',
    t.department || '',
    t.vendor_name || '',
    t.bill_number || '',
    t.reference_note || '',
    t.recorded_by,
  ]);
  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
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

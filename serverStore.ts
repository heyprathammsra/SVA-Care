import fs from 'fs';
import path from 'path';
import {
  RUNTIME_DATA_DIR,
  encryptStateFileEnvelope,
  decryptStateFileEnvelope,
} from './serverCrypto.ts';
import {
  appendUniqueStoreOption,
  createEmptyStoreDatabase,
  generateNextStoreId,
  getStoreNowDatetimeLocal,
  getStoreTodayDate,
  normalizeStoreDatabase,
  normalizeStoreSettings,
  roundStoreMoney,
  roundStoreQty,
  validateIssueSlipLines,
  validateReceiveSlipLines,
  type StoreBillPaymentStatus,
  type StoreBillRecord,
  type StoreDatabase,
  type StoreIssueLineInput,
  type StoreItemRecord,
  type StoreReceiveLineInput,
  type StoreSettings,
  type StoreStaffRecord,
  type StoreTransactionRecord,
} from './src/utils/storeLogic.ts';

export const STORE_STATE_FILE = path.join(RUNTIME_DATA_DIR, 'school-store-state.json');

const ALLOWED_BILL_IMAGE_PREFIXES = [
  'data:image/jpeg;base64,',
  'data:image/jpg;base64,',
  'data:image/png;base64,',
  'data:image/webp;base64,',
];
const MAX_BILL_IMAGE_DATA_URL_LEN = 3_500_000;

function cleanText(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function cleanBillImage(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > MAX_BILL_IMAGE_DATA_URL_LEN) return undefined;
  if (!ALLOWED_BILL_IMAGE_PREFIXES.some((prefix) => trimmed.toLowerCase().startsWith(prefix))) {
    return undefined;
  }
  return trimmed;
}

function nextSlipId(prefix: string, transactions: StoreTransactionRecord[], bills: StoreBillRecord[] = []): string {
  return generateNextStoreId(
    prefix,
    [
      ...transactions.map((t) => t.slip_id),
      ...bills.map((b) => b.slip_id || ''),
    ],
    4
  );
}

export interface StoreMutationResult {
  ok: boolean;
  statusCode: number;
  message: string;
  db?: StoreDatabase;
  slipId?: string;
  item?: StoreItemRecord;
  items?: StoreItemRecord[];
  staff?: StoreStaffRecord;
  bill?: StoreBillRecord;
  transactions?: StoreTransactionRecord[];
  deletedTxnIds?: string[];
}

export function loadStoreDatabase(): StoreDatabase {
  try {
    if (!fs.existsSync(RUNTIME_DATA_DIR)) {
      fs.mkdirSync(RUNTIME_DATA_DIR, { recursive: true, mode: 0o700 });
    }
    if (fs.existsSync(STORE_STATE_FILE)) {
      const rawFile = fs.readFileSync(STORE_STATE_FILE, 'utf-8');
      const decrypted = decryptStateFileEnvelope(rawFile);
      const parsed = JSON.parse(decrypted) as Partial<StoreDatabase>;
      if (parsed && typeof parsed === 'object') {
        return normalizeStoreDatabase(parsed);
      }
    }
  } catch (err) {
    console.error('Failed to load school-store-state.json, initializing clean store database:', err);
  }
  const initial = createEmptyStoreDatabase();
  saveStoreDatabase(initial);
  return initial;
}

export function saveStoreDatabase(db: StoreDatabase): void {
  if (!fs.existsSync(RUNTIME_DATA_DIR)) {
    fs.mkdirSync(RUNTIME_DATA_DIR, { recursive: true, mode: 0o700 });
  }
  const encrypted = encryptStateFileEnvelope(JSON.stringify(db));
  const tmpFile = `${STORE_STATE_FILE}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpFile, encrypted, { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(tmpFile, STORE_STATE_FILE);
  try {
    fs.chmodSync(STORE_STATE_FILE, 0o600);
  } catch {
    // Best-effort permissions on non-POSIX filesystems
  }
}

function touchStoreDb(db: StoreDatabase): StoreDatabase {
  return {
    ...db,
    revision: (db.revision || 0) + 1,
    updatedAt: new Date().toISOString(),
  };
}

export function applyStoreMutation(
  currentDb: StoreDatabase,
  action: string,
  body: Record<string, unknown>,
  actorUsername: string
): StoreMutationResult {
  const actor = cleanText(actorUsername || 'store', 48) || 'store';
  const nowIso = new Date().toISOString();

  if (action === 'upsertItem') {
    const raw = (body.item || {}) as Record<string, unknown>;
    const name = cleanText(raw.name, 120);
    const category = cleanText(raw.category, 80) || 'General Supplies';
    const unit = cleanText(raw.unit, 30) || 'pcs';
    const sku = cleanText(raw.sku, 40);
    const location = cleanText(raw.location, 60);
    const notes = cleanText(raw.notes, 400);
    const minStockAlert = Number(raw.min_stock_alert ?? 0);
    const rawDefaultCost =
      raw.default_unit_cost !== undefined &&
      raw.default_unit_cost !== null &&
      String(raw.default_unit_cost).trim() !== ''
        ? Number(raw.default_unit_cost)
        : undefined;
    const activeStatus: 'Active' | 'Archived' =
      raw.active_status === 'Archived' ? 'Archived' : 'Active';

    if (!name) {
      return { ok: false, statusCode: 400, message: 'Item name is required.' };
    }
    if (!Number.isFinite(minStockAlert) || minStockAlert < 0) {
      return { ok: false, statusCode: 400, message: 'Minimum stock alert must be 0 or greater.' };
    }
    if (rawDefaultCost !== undefined && (!Number.isFinite(rawDefaultCost) || rawDefaultCost < 0)) {
      return { ok: false, statusCode: 400, message: 'Default unit cost cannot be negative.' };
    }

    const existingId = cleanText(raw.item_id, 64);
    const existing = existingId
      ? currentDb.items.find((it) => it.item_id === existingId)
      : undefined;

    // Duplicate name check (case-insensitive among active items)
    const duplicateName = currentDb.items.find(
      (it) =>
        it.item_id !== existing?.item_id &&
        it.active_status !== 'Archived' &&
        it.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (duplicateName && activeStatus !== 'Archived') {
      return {
        ok: false,
        statusCode: 409,
        message: `An item named "${duplicateName.name}" already exists in the store inventory.`,
      };
    }

    // Duplicate Code / SKU check (case-insensitive among active items)
    if (sku && activeStatus !== 'Archived') {
      const duplicateSku = currentDb.items.find(
        (it) =>
          it.item_id !== existing?.item_id &&
          it.active_status !== 'Archived' &&
          Boolean(it.sku) &&
          it.sku!.trim().toLowerCase() === sku.toLowerCase()
      );
      if (duplicateSku) {
        return {
          ok: false,
          statusCode: 409,
          message: `Code / SKU "${sku}" is already assigned to "${duplicateSku.name}" (${duplicateSku.item_id}).`,
        };
      }
    }

    let nextItems: StoreItemRecord[];
    let nextTransactions = currentDb.transactions;
    let savedItem: StoreItemRecord;
    let generatedTxn: StoreTransactionRecord | undefined;

    if (existing) {
      const requestedStock =
        raw.current_stock !== undefined && raw.current_stock !== null && String(raw.current_stock).trim() !== ''
          ? Number(raw.current_stock)
          : existing.current_stock;
      if (!Number.isFinite(requestedStock) || requestedStock < 0) {
        return { ok: false, statusCode: 400, message: 'Stock quantity cannot be negative.' };
      }
      const stockDiff = roundStoreQty(requestedStock - existing.current_stock);
      savedItem = {
        ...existing,
        name,
        sku: sku || undefined,
        category,
        unit,
        current_stock: roundStoreQty(requestedStock),
        min_stock_alert: roundStoreQty(minStockAlert),
        location: location || undefined,
        default_unit_cost: rawDefaultCost !== undefined ? roundStoreMoney(rawDefaultCost) : undefined,
        notes: notes || undefined,
        active_status: activeStatus,
        updated_at: nowIso,
      };
      nextItems = currentDb.items.map((it) => (it.item_id === existing.item_id ? savedItem : it));
      if (stockDiff !== 0) {
        generatedTxn = {
          txn_id: generateNextStoreId('STR-TXN', currentDb.transactions.map((t) => t.txn_id), 5),
          slip_id: nextSlipId('STR-ADJ', currentDb.transactions, currentDb.bills),
          type: 'adjustment',
          item_id: savedItem.item_id,
          item_name: savedItem.name,
          item_unit: savedItem.unit,
          change_qty: stockDiff,
          balance_after: savedItem.current_stock,
          reference_note: notes || 'Updated directly in inventory editor',
          txn_datetime: getStoreNowDatetimeLocal(),
          recorded_by: actor,
          created_at: nowIso,
        };
        nextTransactions = [generatedTxn, ...nextTransactions];
      }
    } else {
      const openingStock = Number(raw.current_stock ?? 0);
      if (!Number.isFinite(openingStock) || openingStock < 0) {
        return { ok: false, statusCode: 400, message: 'Opening stock must be 0 or greater.' };
      }
      savedItem = {
        item_id: generateNextStoreId('STR-ITM', currentDb.items.map((it) => it.item_id), 4),
        name,
        sku: sku || undefined,
        category,
        unit,
        current_stock: roundStoreQty(openingStock),
        min_stock_alert: roundStoreQty(minStockAlert),
        location: location || undefined,
        default_unit_cost: rawDefaultCost !== undefined ? roundStoreMoney(rawDefaultCost) : undefined,
        notes: notes || undefined,
        active_status: activeStatus,
        updated_at: nowIso,
      };
      nextItems = [...currentDb.items, savedItem];
      if (savedItem.current_stock > 0) {
        generatedTxn = {
          txn_id: generateNextStoreId('STR-TXN', currentDb.transactions.map((t) => t.txn_id), 5),
          slip_id: nextSlipId('STR-OPN', currentDb.transactions, currentDb.bills),
          type: 'receive_goods',
          item_id: savedItem.item_id,
          item_name: savedItem.name,
          item_unit: savedItem.unit,
          change_qty: savedItem.current_stock,
          balance_after: savedItem.current_stock,
          unit_cost: savedItem.default_unit_cost,
          line_total:
            savedItem.default_unit_cost !== undefined
              ? roundStoreMoney(savedItem.current_stock * savedItem.default_unit_cost)
              : undefined,
          reference_note: 'Opening stock balance',
          txn_datetime: getStoreNowDatetimeLocal(),
          recorded_by: actor,
          created_at: nowIso,
        };
        nextTransactions = [generatedTxn, ...nextTransactions];
      }
    }

    const nextSettings: StoreSettings = {
      ...currentDb.settings,
      categories: appendUniqueStoreOption(currentDb.settings.categories, category),
      units: appendUniqueStoreOption(currentDb.settings.units, unit),
      locations: location
        ? appendUniqueStoreOption(currentDb.settings.locations, location)
        : currentDb.settings.locations,
    };

    const nextDb = touchStoreDb({
      ...currentDb,
      items: nextItems,
      transactions: nextTransactions,
      settings: nextSettings,
    });
    return {
      ok: true,
      statusCode: 200,
      message: existing
        ? `Updated "${savedItem.name}" (${savedItem.item_id}).`
        : `Added "${savedItem.name}" (${savedItem.item_id}) to store inventory.`,
      db: nextDb,
      item: savedItem,
      items: [savedItem],
      transactions: generatedTxn ? [generatedTxn] : undefined,
    };
  }

  if (action === 'deleteItem') {
    const itemId = cleanText(body.item_id, 64);
    const existing = currentDb.items.find((it) => it.item_id === itemId);
    if (!existing) {
      return { ok: false, statusCode: 404, message: 'Item not found.' };
    }
    const hasHistory = currentDb.transactions.some((t) => t.item_id === itemId);
    const nextDb = touchStoreDb({
      ...currentDb,
      items: currentDb.items.filter((it) => it.item_id !== itemId),
    });
    return {
      ok: true,
      statusCode: 200,
      message: hasHistory
        ? `Deleted "${existing.name}" from Inventory. Past history and reports remain intact.`
        : `Deleted "${existing.name}".`,
      db: nextDb,
    };
  }

  if (action === 'upsertStaff') {
    const raw = (body.staff || {}) as Record<string, unknown>;
    const fullName = cleanText(raw.full_name, 100);
    const department = cleanText(raw.department, 80);
    const staffCode = cleanText(raw.staff_code, 40);
    const designation = cleanText(raw.designation, 80);
    const notes = cleanText(raw.notes, 300);
    const activeStatus: 'Active' | 'Archived' =
      raw.active_status === 'Archived' ? 'Archived' : 'Active';

    if (!fullName) {
      return { ok: false, statusCode: 400, message: 'Teacher / staff name is required.' };
    }

    const existingId = cleanText(raw.staff_id, 64);
    const existing = existingId
      ? currentDb.staff.find((st) => st.staff_id === existingId)
      : undefined;

    const duplicateName = currentDb.staff.find(
      (st) =>
        st.staff_id !== existing?.staff_id &&
        st.active_status !== 'Archived' &&
        st.full_name.trim().toLowerCase() === fullName.toLowerCase()
    );
    if (duplicateName && activeStatus !== 'Archived') {
      return {
        ok: false,
        statusCode: 409,
        message: `A staff member named "${duplicateName.full_name}" (${duplicateName.staff_id}) already exists.`,
      };
    }

    if (staffCode && activeStatus !== 'Archived') {
      const duplicateCode = currentDb.staff.find(
        (st) =>
          st.staff_id !== existing?.staff_id &&
          st.active_status !== 'Archived' &&
          Boolean(st.staff_code) &&
          st.staff_code!.trim().toLowerCase() === staffCode.toLowerCase()
      );
      if (duplicateCode) {
        return {
          ok: false,
          statusCode: 409,
          message: `Staff Code "${staffCode}" is already assigned to "${duplicateCode.full_name}" (${duplicateCode.staff_id}).`,
        };
      }
    }

    const savedStaff: StoreStaffRecord = existing
      ? {
          ...existing,
          staff_code: staffCode || undefined,
          full_name: fullName,
          department,
          designation: designation || undefined,
          notes: notes || undefined,
          active_status: activeStatus,
          updated_at: nowIso,
        }
      : {
          staff_id: generateNextStoreId('STR-STF', currentDb.staff.map((st) => st.staff_id), 4),
          staff_code: staffCode || undefined,
          full_name: fullName,
          department,
          designation: designation || undefined,
          notes: notes || undefined,
          active_status: activeStatus,
          created_at: nowIso,
          updated_at: nowIso,
        };

    const nextStaff = existing
      ? currentDb.staff.map((st) => (st.staff_id === existing.staff_id ? savedStaff : st))
      : [...currentDb.staff, savedStaff];

    const activeNames = nextStaff
      .filter((s) => s.active_status !== 'Archived')
      .map((s) => s.full_name)
      .sort((a, b) => a.localeCompare(b));

    const nextSettings: StoreSettings = {
      ...currentDb.settings,
      staff_names: activeNames,
      departments: department
        ? appendUniqueStoreOption(currentDb.settings.departments, department)
        : currentDb.settings.departments,
    };

    const nextDb = touchStoreDb({
      ...currentDb,
      staff: nextStaff,
      settings: nextSettings,
    });

    return {
      ok: true,
      statusCode: 200,
      message: existing
        ? `Updated ${savedStaff.full_name} (${savedStaff.staff_id}).`
        : `Registered ${savedStaff.full_name} (${savedStaff.staff_id}).`,
      db: nextDb,
      staff: savedStaff,
    };
  }

  if (action === 'deleteStaff') {
    const staffId = cleanText(body.staff_id, 64);
    const forceDelete = Boolean(body.forceDelete);
    const existing = currentDb.staff.find((st) => st.staff_id === staffId);
    if (!existing) {
      return { ok: false, statusCode: 404, message: 'Teacher / staff record not found.' };
    }
    const hasHistory = currentDb.transactions.some(
      (t) =>
        t.staff_id === staffId ||
        (t.staff_name && t.staff_name.trim().toLowerCase() === existing.full_name.trim().toLowerCase())
    );
    if (hasHistory && !forceDelete) {
      const archived: StoreStaffRecord = {
        ...existing,
        active_status: 'Archived',
        updated_at: nowIso,
      };
      const nextStaff = currentDb.staff.map((st) => (st.staff_id === staffId ? archived : st));
      const nextDb = touchStoreDb({
        ...currentDb,
        staff: nextStaff,
        settings: {
          ...currentDb.settings,
          staff_names: nextStaff
            .filter((s) => s.active_status !== 'Archived')
            .map((s) => s.full_name)
            .sort((a, b) => a.localeCompare(b)),
        },
      });
      return {
        ok: true,
        statusCode: 200,
        message: `"${existing.full_name}" (${existing.staff_id}) was archived so issue history stays intact.`,
        db: nextDb,
        staff: archived,
      };
    }
    const nextStaff = currentDb.staff.filter((st) => st.staff_id !== staffId);
    const nextDb = touchStoreDb({
      ...currentDb,
      staff: nextStaff,
      settings: {
        ...currentDb.settings,
        staff_names: nextStaff
          .filter((s) => s.active_status !== 'Archived')
          .map((s) => s.full_name)
          .sort((a, b) => a.localeCompare(b)),
      },
    });
    return {
      ok: true,
      statusCode: 200,
      message: `Removed "${existing.full_name}" (${existing.staff_id}).`,
      db: nextDb,
    };
  }

  if (action === 'recordIssueSlip') {
    const requestedStaffId = cleanText(body.staff_id, 64);
    const rawStaffName = cleanText(body.staff_name, 100);
    const requestedDept = cleanText(body.department, 80);
    const referenceNote = cleanText(body.reference_note, 300);
    const txnDatetime = cleanText(body.txn_datetime, 32) || getStoreNowDatetimeLocal();
    const rawLines = Array.isArray(body.lines) ? (body.lines as StoreIssueLineInput[]) : [];

    // Resolve staff record by ID first, fallback exact case-insensitive full_name
    let resolvedStaff = requestedStaffId
      ? currentDb.staff.find((s) => s.staff_id === requestedStaffId)
      : undefined;
    if (!resolvedStaff && rawStaffName) {
      resolvedStaff = currentDb.staff.find(
        (s) => s.full_name.trim().toLowerCase() === rawStaffName.toLowerCase()
      );
    }

    const staffName = resolvedStaff?.full_name || rawStaffName;
    if (!staffName) {
      return { ok: false, statusCode: 400, message: 'Teacher / staff name is required to issue goods.' };
    }
    const department = requestedDept || resolvedStaff?.department || '';

    const validation = validateIssueSlipLines(currentDb.items, rawLines);
    if (!validation.ok) {
      return { ok: false, statusCode: 409, message: validation.message };
    }

    let nextStaff = [...currentDb.staff];
    let touchedStaff: StoreStaffRecord | undefined;
    if (!resolvedStaff) {
      resolvedStaff = {
        staff_id: generateNextStoreId('STR-STF', currentDb.staff.map((s) => s.staff_id), 4),
        full_name: staffName,
        department,
        active_status: 'Active',
        created_at: nowIso,
        updated_at: nowIso,
      };
      nextStaff = [...nextStaff, resolvedStaff];
      touchedStaff = resolvedStaff;
    } else if (
      resolvedStaff.active_status === 'Archived' ||
      (department && resolvedStaff.department !== department)
    ) {
      resolvedStaff = {
        ...resolvedStaff,
        department: department || resolvedStaff.department,
        active_status: 'Active',
        updated_at: nowIso,
      };
      nextStaff = nextStaff.map((s) => (s.staff_id === resolvedStaff!.staff_id ? resolvedStaff! : s));
      touchedStaff = resolvedStaff;
    }

    const slipId = nextSlipId('STR-ISS', currentDb.transactions, currentDb.bills);
    const itemsMap = new Map(currentDb.items.map((it) => [it.item_id, { ...it }]));
    const touchedItemsMap = new Map<string, StoreItemRecord>();
    const usedTxnIds = currentDb.transactions.map((t) => t.txn_id);
    const newTxns: StoreTransactionRecord[] = [];

    for (const line of rawLines) {
      const item = itemsMap.get(String(line.item_id).trim())!;
      const qty = roundStoreQty(Number(line.qty));
      const newStock = roundStoreQty(item.current_stock - qty);
      item.current_stock = newStock;
      item.updated_at = nowIso;
      itemsMap.set(item.item_id, item);
      touchedItemsMap.set(item.item_id, item);

      const txnId = generateNextStoreId('STR-TXN', usedTxnIds, 5);
      usedTxnIds.push(txnId);

      const lineNote = cleanText(line.note, 200) || referenceNote || undefined;
      newTxns.push({
        txn_id: txnId,
        slip_id: slipId,
        type: 'issue_staff',
        item_id: item.item_id,
        item_name: item.name,
        item_unit: item.unit,
        change_qty: -qty,
        balance_after: newStock,
        staff_id: resolvedStaff.staff_id,
        staff_name: resolvedStaff.full_name,
        department: department || undefined,
        reference_note: lineNote,
        txn_datetime: txnDatetime,
        recorded_by: actor,
        created_at: nowIso,
      });
    }

    const nextSettings: StoreSettings = {
      ...currentDb.settings,
      staff_names: nextStaff
        .filter((s) => s.active_status !== 'Archived')
        .map((s) => s.full_name)
        .sort((a, b) => a.localeCompare(b)),
      departments: department
        ? appendUniqueStoreOption(currentDb.settings.departments, department)
        : currentDb.settings.departments,
    };

    const nextDb = touchStoreDb({
      ...currentDb,
      items: Array.from(itemsMap.values()),
      staff: nextStaff,
      transactions: [...newTxns.reverse(), ...currentDb.transactions],
      settings: nextSettings,
    });

    return {
      ok: true,
      statusCode: 200,
      message: `Issued ${newTxns.length} item${newTxns.length === 1 ? '' : 's'} to ${resolvedStaff.full_name} (${resolvedStaff.staff_id}).`,
      db: nextDb,
      slipId,
      items: Array.from(touchedItemsMap.values()),
      staff: touchedStaff,
      transactions: newTxns,
    };
  }

  if (action === 'recordReceiveSlip') {
    const vendorName = cleanText(body.vendor_name, 120);
    const billNumber = cleanText(body.bill_number, 60);
    const billCategory = cleanText(body.bill_category, 80) || 'General Supplies';
    const paymentStatusRaw = cleanText(body.payment_status, 24) as StoreBillPaymentStatus;
    const paymentStatus: StoreBillPaymentStatus =
      paymentStatusRaw === 'Paid' ||
      paymentStatusRaw === 'Pending' ||
      paymentStatusRaw === 'Reimbursed'
        ? paymentStatusRaw
        : 'Recorded';
    const referenceNote = cleanText(body.reference_note, 300);
    const txnDatetime = cleanText(body.txn_datetime, 32) || getStoreNowDatetimeLocal();
    const imageDataUrl = cleanBillImage(body.image_data_url);
    const rawLines = Array.isArray(body.lines) ? (body.lines as StoreReceiveLineInput[]) : [];

    const validation = validateReceiveSlipLines(currentDb.items, rawLines);
    if (!validation.ok) {
      return { ok: false, statusCode: 400, message: validation.message };
    }

    const slipId = nextSlipId('STR-RCV', currentDb.transactions, currentDb.bills);
    const itemsMap = new Map(currentDb.items.map((it) => [it.item_id, { ...it }]));
    const touchedItemsMap = new Map<string, StoreItemRecord>();
    const usedItemIds = currentDb.items.map((it) => it.item_id);
    const usedTxnIds = currentDb.transactions.map((t) => t.txn_id);
    const newTxns: StoreTransactionRecord[] = [];
    let nextCategories = currentDb.settings.categories;
    let nextUnits = currentDb.settings.units;
    let nextLocations = currentDb.settings.locations;
    let computedTotal = 0;

    for (const line of rawLines) {
      const qty = roundStoreQty(Number(line.qty));
      const unitCost =
        line.unit_cost !== undefined && line.unit_cost !== null && String(line.unit_cost).trim() !== ''
          ? roundStoreMoney(Number(line.unit_cost))
          : undefined;
      const lineTotal = unitCost !== undefined ? roundStoreMoney(qty * unitCost) : undefined;
      if (lineTotal !== undefined) {
        computedTotal = roundStoreMoney(computedTotal + lineTotal);
      }

      let item: StoreItemRecord;
      if (line.item_id && itemsMap.has(String(line.item_id).trim())) {
        const existing = itemsMap.get(String(line.item_id).trim())!;
        item = {
          ...existing,
          current_stock: roundStoreQty(existing.current_stock + qty),
          default_unit_cost: unitCost !== undefined ? unitCost : existing.default_unit_cost,
          active_status: 'Active',
          updated_at: nowIso,
        };
      } else if (line.new_item) {
        const ni = line.new_item;
        const niName = cleanText(ni.name, 120);
        const niCat = cleanText(ni.category, 80) || 'General Supplies';
        const niUnit = cleanText(ni.unit, 30) || 'pcs';
        const niSku = cleanText(ni.sku, 40);
        const niLoc = cleanText(ni.location, 60);
        const niMin = Number.isFinite(Number(ni.min_stock_alert))
          ? Math.max(0, roundStoreQty(Number(ni.min_stock_alert)))
          : 5;

        // Reuse if same item name or SKU already exists
        const existingMatch = Array.from(itemsMap.values()).find(
          (it) =>
            it.name.trim().toLowerCase() === niName.toLowerCase() ||
            (Boolean(niSku) && Boolean(it.sku) && it.sku!.trim().toLowerCase() === niSku.toLowerCase())
        );
        if (existingMatch) {
          item = {
            ...existingMatch,
            current_stock: roundStoreQty(existingMatch.current_stock + qty),
            default_unit_cost: unitCost !== undefined ? unitCost : existingMatch.default_unit_cost,
            active_status: 'Active',
            updated_at: nowIso,
          };
        } else {
          const newItemId = generateNextStoreId('STR-ITM', usedItemIds, 4);
          usedItemIds.push(newItemId);
          item = {
            item_id: newItemId,
            name: niName,
            sku: niSku || undefined,
            category: niCat,
            unit: niUnit,
            current_stock: qty,
            min_stock_alert: niMin,
            location: niLoc || undefined,
            default_unit_cost: unitCost,
            active_status: 'Active',
            updated_at: nowIso,
          };
        }
        nextCategories = appendUniqueStoreOption(nextCategories, niCat);
        nextUnits = appendUniqueStoreOption(nextUnits, niUnit);
        if (niLoc) nextLocations = appendUniqueStoreOption(nextLocations, niLoc);
      } else {
        return { ok: false, statusCode: 400, message: 'Invalid line item in receipt.' };
      }

      itemsMap.set(item.item_id, item);
      touchedItemsMap.set(item.item_id, item);

      const txnId = generateNextStoreId('STR-TXN', usedTxnIds, 5);
      usedTxnIds.push(txnId);

      const lineNote = cleanText(line.note, 200) || referenceNote || undefined;
      newTxns.push({
        txn_id: txnId,
        slip_id: slipId,
        type: 'receive_goods',
        item_id: item.item_id,
        item_name: item.name,
        item_unit: item.unit,
        change_qty: qty,
        balance_after: item.current_stock,
        unit_cost: unitCost,
        line_total: lineTotal,
        vendor_name: vendorName || undefined,
        bill_number: billNumber || undefined,
        reference_note: lineNote,
        txn_datetime: txnDatetime,
        recorded_by: actor,
        created_at: nowIso,
      });
    }

    // Automatically create a linked Bill record when bill details, amount, or photo were supplied
    let nextBills = currentDb.bills;
    let createdBill: StoreBillRecord | undefined;
    const explicitBillTotal =
      body.bill_total !== undefined && body.bill_total !== null && String(body.bill_total).trim() !== ''
        ? roundStoreMoney(Number(body.bill_total))
        : computedTotal;
    const hasBillInfo = Boolean(billNumber || imageDataUrl || explicitBillTotal > 0);
    if (hasBillInfo) {
      createdBill = {
        bill_id: generateNextStoreId('STR-BILL', currentDb.bills.map((b) => b.bill_id), 4),
        bill_number: billNumber || slipId,
        vendor_name: vendorName || 'Direct Supplier',
        bill_date: txnDatetime.slice(0, 10) || getStoreTodayDate(),
        category: billCategory,
        total_amount: Number.isFinite(explicitBillTotal) && explicitBillTotal >= 0 ? explicitBillTotal : 0,
        payment_status: paymentStatus,
        slip_id: slipId,
        notes: referenceNote || undefined,
        image_data_url: imageDataUrl,
        recorded_by: actor,
        created_at: nowIso,
      };
      nextBills = [createdBill, ...nextBills];
      for (const txn of newTxns) {
        txn.bill_id = createdBill.bill_id;
      }
    }

    const nextSettings: StoreSettings = {
      ...currentDb.settings,
      categories: nextCategories,
      units: nextUnits,
      locations: nextLocations,
      vendor_names: vendorName
        ? appendUniqueStoreOption(currentDb.settings.vendor_names, vendorName)
        : currentDb.settings.vendor_names,
    };

    const nextDb = touchStoreDb({
      ...currentDb,
      items: Array.from(itemsMap.values()),
      transactions: [...newTxns.reverse(), ...currentDb.transactions],
      bills: nextBills,
      settings: nextSettings,
    });

    return {
      ok: true,
      statusCode: 200,
      message: `Received ${newTxns.length} item${newTxns.length === 1 ? '' : 's'} into store stock.`,
      db: nextDb,
      slipId,
      items: Array.from(touchedItemsMap.values()),
      bill: createdBill,
      transactions: newTxns,
    };
  }

  if (action === 'adjustStock') {
    const itemId = cleanText(body.item_id, 64);
    const changeQty = Number(body.change_qty);
    const reason = cleanText(body.reference_note, 300);
    const existing = currentDb.items.find((it) => it.item_id === itemId);
    if (!existing) {
      return { ok: false, statusCode: 404, message: 'Item not found.' };
    }
    if (!Number.isFinite(changeQty) || changeQty === 0) {
      return { ok: false, statusCode: 400, message: 'Enter a non-zero quantity adjustment.' };
    }
    if (!reason) {
      return { ok: false, statusCode: 400, message: 'Please provide a brief reason for the stock adjustment.' };
    }
    const nextStock = roundStoreQty(existing.current_stock + changeQty);
    if (nextStock < 0) {
      return {
        ok: false,
        statusCode: 409,
        message: `${existing.name}: Adjustment would make stock negative (current: ${existing.current_stock} ${existing.unit}).`,
      };
    }

    const updatedItem: StoreItemRecord = {
      ...existing,
      current_stock: nextStock,
      updated_at: nowIso,
    };
    const txn: StoreTransactionRecord = {
      txn_id: generateNextStoreId('STR-TXN', currentDb.transactions.map((t) => t.txn_id), 5),
      slip_id: nextSlipId('STR-ADJ', currentDb.transactions, currentDb.bills),
      type: 'adjustment',
      item_id: existing.item_id,
      item_name: existing.name,
      item_unit: existing.unit,
      change_qty: roundStoreQty(changeQty),
      balance_after: nextStock,
      reference_note: reason,
      txn_datetime: cleanText(body.txn_datetime, 32) || getStoreNowDatetimeLocal(),
      recorded_by: actor,
      created_at: nowIso,
    };
    const nextDb = touchStoreDb({
      ...currentDb,
      items: currentDb.items.map((it) => (it.item_id === itemId ? updatedItem : it)),
      transactions: [txn, ...currentDb.transactions],
    });
    return {
      ok: true,
      statusCode: 200,
      message: `Adjusted "${existing.name}" stock to ${nextStock} ${existing.unit}.`,
      db: nextDb,
      item: updatedItem,
      items: [updatedItem],
      transactions: [txn],
    };
  }

  if (action === 'reverseTransaction') {
    const txnId = cleanText(body.txn_id, 64);
    const reason = cleanText(body.reason, 200) || 'Reversed entry';
    const original = currentDb.transactions.find((t) => t.txn_id === txnId);
    if (!original) {
      return { ok: false, statusCode: 404, message: 'Transaction not found.' };
    }
    if (original.is_reversal) {
      return { ok: false, statusCode: 400, message: 'A reversal entry cannot be reversed again.' };
    }
    if (original.reversed_by_txn_id) {
      return { ok: false, statusCode: 409, message: 'This entry has already been reversed.' };
    }
    const item = currentDb.items.find((it) => it.item_id === original.item_id);
    if (!item) {
      return { ok: false, statusCode: 404, message: 'Related item no longer exists in inventory.' };
    }
    const reversalQty = roundStoreQty(-original.change_qty);
    const nextStock = roundStoreQty(item.current_stock + reversalQty);
    if (nextStock < 0) {
      return {
        ok: false,
        statusCode: 409,
        message: `Cannot reverse "${original.item_name}" because current stock (${item.current_stock} ${item.unit}) is too low.`,
      };
    }

    const revTxnId = generateNextStoreId('STR-TXN', currentDb.transactions.map((t) => t.txn_id), 5);
    const revTxn: StoreTransactionRecord = {
      txn_id: revTxnId,
      slip_id: original.slip_id,
      type: 'adjustment',
      item_id: item.item_id,
      item_name: item.name,
      item_unit: item.unit,
      change_qty: reversalQty,
      balance_after: nextStock,
      staff_id: original.staff_id,
      staff_name: original.staff_name,
      department: original.department,
      vendor_name: original.vendor_name,
      bill_number: original.bill_number,
      bill_id: original.bill_id,
      reference_note: `Reversal of ${original.txn_id}: ${reason}`,
      txn_datetime: getStoreNowDatetimeLocal(),
      recorded_by: actor,
      is_reversal: true,
      reverses_txn_id: original.txn_id,
      created_at: nowIso,
    };
    const updatedOriginalTxn: StoreTransactionRecord = {
      ...original,
      reversed_by_txn_id: revTxnId,
    };
    const updatedItem: StoreItemRecord = {
      ...item,
      current_stock: nextStock,
      updated_at: nowIso,
    };

    const nextDb = touchStoreDb({
      ...currentDb,
      items: currentDb.items.map((it) => (it.item_id === item.item_id ? updatedItem : it)),
      transactions: [
        revTxn,
        ...currentDb.transactions.map((t) =>
          t.txn_id === original.txn_id ? updatedOriginalTxn : t
        ),
      ],
    });

    return {
      ok: true,
      statusCode: 200,
      message: `Reversed entry for "${item.name}". Updated balance: ${nextStock} ${item.unit}.`,
      db: nextDb,
      item: updatedItem,
      items: [updatedItem],
      transactions: [revTxn, updatedOriginalTxn],
    };
  }

  if (action === 'deleteTransaction') {
    const txnId = cleanText(body.txn_id, 64);
    const target = currentDb.transactions.find((t) => t.txn_id === txnId);
    if (!target) {
      return { ok: false, statusCode: 404, message: 'Transaction not found.' };
    }

    const idsToDelete = new Set<string>([target.txn_id]);
    let pairedOriginalIdToClear: string | null = null;
    let netRemovedQty = target.change_qty;

    if (target.is_reversal && target.reverses_txn_id) {
      // Deleting a reversal entry re-activates its original entry and restores the reversal's stock delta
      pairedOriginalIdToClear = target.reverses_txn_id;
    } else if (!target.is_reversal && target.reversed_by_txn_id) {
      // Deleting an already-reversed entry removes both original and paired reversal with net 0 stock change
      const pairedReversal = currentDb.transactions.find(
        (t) => t.txn_id === target.reversed_by_txn_id
      );
      if (pairedReversal) {
        idsToDelete.add(pairedReversal.txn_id);
        netRemovedQty = roundStoreQty(target.change_qty + pairedReversal.change_qty);
      }
    }

    const item = currentDb.items.find((it) => it.item_id === target.item_id);
    let updatedItem: StoreItemRecord | undefined;
    let nextStock = item ? item.current_stock : 0;

    if (item && netRemovedQty !== 0) {
      nextStock = roundStoreQty(item.current_stock - netRemovedQty);
      if (nextStock < 0) {
        return {
          ok: false,
          statusCode: 409,
          message: `Cannot delete "${target.item_name}" entry because current stock (${item.current_stock} ${item.unit}) would become negative.`,
        };
      }
      updatedItem = {
        ...item,
        current_stock: nextStock,
        updated_at: nowIso,
      };
    }

    const remainingTxns: StoreTransactionRecord[] = [];
    const modifiedTxnsById = new Map<string, StoreTransactionRecord>();
    for (const t of currentDb.transactions) {
      if (idsToDelete.has(t.txn_id)) continue;
      if (pairedOriginalIdToClear && t.txn_id === pairedOriginalIdToClear && t.reversed_by_txn_id) {
        const cleared: StoreTransactionRecord = { ...t, reversed_by_txn_id: undefined };
        remainingTxns.push(cleared);
        modifiedTxnsById.set(cleared.txn_id, cleared);
      } else {
        remainingTxns.push(t);
      }
    }

    // Recalculate running balance_after for remaining entries of the affected item so history balances stay exact
    if (item) {
      const affectedIndices = remainingTxns
        .map((t, idx) => ({ t, idx }))
        .filter(({ t }) => t.item_id === item.item_id)
        .sort((a, b) => {
          const ta = Date.parse(a.t.created_at || '') || Date.parse(a.t.txn_datetime || '') || 0;
          const tb = Date.parse(b.t.created_at || '') || Date.parse(b.t.txn_datetime || '') || 0;
          if (tb !== ta) return tb - ta;
          return String(b.t.txn_id).localeCompare(String(a.t.txn_id));
        });

      let running = updatedItem ? updatedItem.current_stock : item.current_stock;
      for (const { idx } of affectedIndices) {
        const cur = remainingTxns[idx];
        if (cur.balance_after !== running) {
          const recalc: StoreTransactionRecord = { ...cur, balance_after: running };
          remainingTxns[idx] = recalc;
          modifiedTxnsById.set(recalc.txn_id, recalc);
        }
        running = roundStoreQty(running - cur.change_qty);
      }
    }

    const nextDb = touchStoreDb({
      ...currentDb,
      items: updatedItem
        ? currentDb.items.map((it) => (it.item_id === updatedItem!.item_id ? updatedItem! : it))
        : currentDb.items,
      transactions: remainingTxns,
    });

    const deletedTxnIds = Array.from(idsToDelete);
    const modifiedTxns = Array.from(modifiedTxnsById.values());
    const balanceNote = updatedItem
      ? ` Updated balance: ${updatedItem.current_stock} ${updatedItem.unit}.`
      : '';

    return {
      ok: true,
      statusCode: 200,
      message:
        deletedTxnIds.length > 1
          ? `Deleted entry and its reversal for "${target.item_name}".${balanceNote}`
          : `Deleted entry for "${target.item_name}".${balanceNote}`,
      db: nextDb,
      item: updatedItem,
      items: updatedItem ? [updatedItem] : undefined,
      transactions: modifiedTxns.length > 0 ? modifiedTxns : undefined,
      deletedTxnIds,
    };
  }

  if (action === 'upsertBill') {
    const raw = (body.bill || {}) as Record<string, unknown>;
    const billNumber = cleanText(raw.bill_number, 60);
    const vendorName = cleanText(raw.vendor_name, 120);
    const billDate = cleanText(raw.bill_date, 20) || getStoreTodayDate();
    const category = cleanText(raw.category, 80) || 'General Supplies';
    const totalAmount = Number(raw.total_amount ?? 0);
    const notes = cleanText(raw.notes, 400);
    const paymentStatusRaw = cleanText(raw.payment_status, 24) as StoreBillPaymentStatus;
    const paymentStatus: StoreBillPaymentStatus =
      paymentStatusRaw === 'Paid' ||
      paymentStatusRaw === 'Pending' ||
      paymentStatusRaw === 'Reimbursed'
        ? paymentStatusRaw
        : 'Recorded';
    const imageDataUrl = cleanBillImage(raw.image_data_url);

    if (!billNumber && !vendorName) {
      return { ok: false, statusCode: 400, message: 'Enter at least a bill number or vendor name.' };
    }
    if (!Number.isFinite(totalAmount) || totalAmount < 0) {
      return { ok: false, statusCode: 400, message: 'Total amount cannot be negative.' };
    }

    const existingId = cleanText(raw.bill_id, 64);
    const existing = existingId
      ? currentDb.bills.find((b) => b.bill_id === existingId)
      : undefined;

    const clearImage = raw.clear_image === true;
    const nextImageDataUrl = clearImage ? undefined : imageDataUrl ?? existing?.image_data_url;
    const hasNewImageUpload = Boolean(imageDataUrl);
    const savedBill: StoreBillRecord = existing
      ? {
          ...existing,
          bill_number: billNumber || existing.bill_number,
          vendor_name: vendorName || existing.vendor_name,
          bill_date: billDate,
          category,
          total_amount: roundStoreMoney(totalAmount),
          payment_status: paymentStatus,
          notes: notes || undefined,
          image_data_url: nextImageDataUrl,
          drive_file_id: clearImage || hasNewImageUpload ? undefined : existing.drive_file_id,
          image_url: clearImage || hasNewImageUpload ? undefined : existing.image_url,
        }
      : {
          bill_id: generateNextStoreId('STR-BILL', currentDb.bills.map((b) => b.bill_id), 4),
          bill_number:
            billNumber ||
            generateNextStoreId(
              'CH',
              currentDb.bills.map((b) => b.bill_number),
              4
            ),
          vendor_name: vendorName || 'Direct Supplier',
          bill_date: billDate,
          category,
          total_amount: roundStoreMoney(totalAmount),
          payment_status: paymentStatus,
          notes: notes || undefined,
          image_data_url: imageDataUrl,
          recorded_by: actor,
          created_at: nowIso,
        };

    const nextBills = existing
      ? currentDb.bills.map((b) => (b.bill_id === existing.bill_id ? savedBill : b))
      : [savedBill, ...currentDb.bills];

    const nextSettings: StoreSettings = {
      ...currentDb.settings,
      vendor_names: vendorName
        ? appendUniqueStoreOption(currentDb.settings.vendor_names, vendorName)
        : currentDb.settings.vendor_names,
      categories: appendUniqueStoreOption(currentDb.settings.categories, category),
    };

    const nextDb = touchStoreDb({
      ...currentDb,
      bills: nextBills,
      settings: nextSettings,
    });
    return {
      ok: true,
      statusCode: 200,
      message: existing ? `Updated bill ${savedBill.bill_number}.` : `Saved bill ${savedBill.bill_number}.`,
      db: nextDb,
      bill: savedBill,
    };
  }

  if (action === 'deleteBill') {
    const billId = cleanText(body.bill_id, 64);
    const existing = currentDb.bills.find((b) => b.bill_id === billId);
    if (!existing) {
      return { ok: false, statusCode: 404, message: 'Bill not found.' };
    }
    const nextDb = touchStoreDb({
      ...currentDb,
      bills: currentDb.bills.filter((b) => b.bill_id !== billId),
    });
    return {
      ok: true,
      statusCode: 200,
      message: `Deleted bill ${existing.bill_number}.`,
      db: nextDb,
    };
  }

  if (action === 'updateSettings') {
    const incoming = (body.settings || {}) as Partial<StoreSettings>;
    const merged = normalizeStoreSettings({
      ...currentDb.settings,
      ...incoming,
    });
    // Sync any newly added staff_names into db.staff via normalizeStoreDatabase
    const syncedDb = normalizeStoreDatabase({
      ...currentDb,
      settings: merged,
    });
    const nextDb = touchStoreDb(syncedDb);
    return {
      ok: true,
      statusCode: 200,
      message: 'Store lists and preferences updated.',
      db: nextDb,
    };
  }

  return { ok: false, statusCode: 400, message: `Unsupported store action: ${action}` };
}

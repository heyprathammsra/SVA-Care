import crypto from 'crypto';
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

function generateStoreId(prefix: string): string {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${stamp}-${rand}`;
}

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

export interface StoreMutationResult {
  ok: boolean;
  statusCode: number;
  message: string;
  db?: StoreDatabase;
  slipId?: string;
  item?: StoreItemRecord;
  bill?: StoreBillRecord;
  transactions?: StoreTransactionRecord[];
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
    const duplicate = currentDb.items.find(
      (it) =>
        it.item_id !== existing?.item_id &&
        it.active_status !== 'Archived' &&
        it.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (duplicate && activeStatus !== 'Archived') {
      return {
        ok: false,
        statusCode: 409,
        message: `An item named "${duplicate.name}" already exists in the store inventory.`,
      };
    }

    let nextItems: StoreItemRecord[];
    let nextTransactions = currentDb.transactions;
    let savedItem: StoreItemRecord;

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
        const adjTxn: StoreTransactionRecord = {
          txn_id: generateStoreId('STR-TXN'),
          slip_id: generateStoreId('STR-ADJ'),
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
        nextTransactions = [adjTxn, ...nextTransactions];
      }
    } else {
      const openingStock = Number(raw.current_stock ?? 0);
      if (!Number.isFinite(openingStock) || openingStock < 0) {
        return { ok: false, statusCode: 400, message: 'Opening stock must be 0 or greater.' };
      }
      savedItem = {
        item_id: generateStoreId('STR-ITEM'),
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
        const openingTxn: StoreTransactionRecord = {
          txn_id: generateStoreId('STR-TXN'),
          slip_id: generateStoreId('STR-OPN'),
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
        nextTransactions = [openingTxn, ...nextTransactions];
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
      message: existing ? `Updated "${savedItem.name}".` : `Added "${savedItem.name}" to store inventory.`,
      db: nextDb,
      item: savedItem,
    };
  }

  if (action === 'deleteItem') {
    const itemId = cleanText(body.item_id, 64);
    const forceDelete = Boolean(body.forceDelete);
    const existing = currentDb.items.find((it) => it.item_id === itemId);
    if (!existing) {
      return { ok: false, statusCode: 404, message: 'Item not found.' };
    }
    const hasHistory = currentDb.transactions.some((t) => t.item_id === itemId);
    if (hasHistory && !forceDelete) {
      // Soft-archive so stock ledger history remains auditable
      const archived: StoreItemRecord = {
        ...existing,
        active_status: 'Archived',
        updated_at: nowIso,
      };
      const nextDb = touchStoreDb({
        ...currentDb,
        items: currentDb.items.map((it) => (it.item_id === itemId ? archived : it)),
      });
      return {
        ok: true,
        statusCode: 200,
        message: `"${existing.name}" was archived so its stock history stays intact.`,
        db: nextDb,
        item: archived,
      };
    }
    const nextDb = touchStoreDb({
      ...currentDb,
      items: currentDb.items.filter((it) => it.item_id !== itemId),
    });
    return {
      ok: true,
      statusCode: 200,
      message: `Deleted "${existing.name}".`,
      db: nextDb,
    };
  }

  if (action === 'recordIssueSlip') {
    const staffName = cleanText(body.staff_name, 100);
    const department = cleanText(body.department, 80);
    const referenceNote = cleanText(body.reference_note, 300);
    const txnDatetime = cleanText(body.txn_datetime, 32) || getStoreNowDatetimeLocal();
    const rawLines = Array.isArray(body.lines) ? (body.lines as StoreIssueLineInput[]) : [];

    if (!staffName) {
      return { ok: false, statusCode: 400, message: 'Staff name is required to issue goods.' };
    }
    const validation = validateIssueSlipLines(currentDb.items, rawLines);
    if (!validation.ok) {
      return { ok: false, statusCode: 409, message: validation.message };
    }

    const slipId = generateStoreId('STR-ISS');
    const itemsMap = new Map(currentDb.items.map((it) => [it.item_id, { ...it }]));
    const newTxns: StoreTransactionRecord[] = [];

    for (const line of rawLines) {
      const item = itemsMap.get(String(line.item_id).trim())!;
      const qty = roundStoreQty(Number(line.qty));
      const newStock = roundStoreQty(item.current_stock - qty);
      item.current_stock = newStock;
      item.updated_at = nowIso;
      itemsMap.set(item.item_id, item);

      const lineNote = cleanText(line.note, 200) || referenceNote || undefined;
      newTxns.push({
        txn_id: generateStoreId('STR-TXN'),
        slip_id: slipId,
        type: 'issue_staff',
        item_id: item.item_id,
        item_name: item.name,
        item_unit: item.unit,
        change_qty: -qty,
        balance_after: newStock,
        staff_name: staffName,
        department: department || undefined,
        reference_note: lineNote,
        txn_datetime: txnDatetime,
        recorded_by: actor,
        created_at: nowIso,
      });
    }

    const nextSettings: StoreSettings = {
      ...currentDb.settings,
      staff_names: appendUniqueStoreOption(currentDb.settings.staff_names, staffName),
      departments: department
        ? appendUniqueStoreOption(currentDb.settings.departments, department)
        : currentDb.settings.departments,
    };

    const nextDb = touchStoreDb({
      ...currentDb,
      items: Array.from(itemsMap.values()),
      transactions: [...newTxns.reverse(), ...currentDb.transactions],
      settings: nextSettings,
    });

    return {
      ok: true,
      statusCode: 200,
      message: `Issued ${newTxns.length} item${newTxns.length === 1 ? '' : 's'} to ${staffName}.`,
      db: nextDb,
      slipId,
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

    const slipId = generateStoreId('STR-RCV');
    const itemsMap = new Map(currentDb.items.map((it) => [it.item_id, { ...it }]));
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

        // Reuse if same active item name already exists
        const existingByName = Array.from(itemsMap.values()).find(
          (it) => it.name.trim().toLowerCase() === niName.toLowerCase()
        );
        if (existingByName) {
          item = {
            ...existingByName,
            current_stock: roundStoreQty(existingByName.current_stock + qty),
            default_unit_cost: unitCost !== undefined ? unitCost : existingByName.default_unit_cost,
            active_status: 'Active',
            updated_at: nowIso,
          };
        } else {
          item = {
            item_id: generateStoreId('STR-ITEM'),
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
      const lineNote = cleanText(line.note, 200) || referenceNote || undefined;
      newTxns.push({
        txn_id: generateStoreId('STR-TXN'),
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
        bill_id: generateStoreId('STR-BILL'),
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
      txn_id: generateStoreId('STR-TXN'),
      slip_id: generateStoreId('STR-ADJ'),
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

    const revTxnId = generateStoreId('STR-TXN');
    const revTxn: StoreTransactionRecord = {
      txn_id: revTxnId,
      slip_id: original.slip_id,
      type: 'adjustment',
      item_id: item.item_id,
      item_name: item.name,
      item_unit: item.unit,
      change_qty: reversalQty,
      balance_after: nextStock,
      staff_name: original.staff_name,
      department: original.department,
      vendor_name: original.vendor_name,
      bill_number: original.bill_number,
      reference_note: `Reversal of ${original.txn_id}: ${reason}`,
      txn_datetime: getStoreNowDatetimeLocal(),
      recorded_by: actor,
      is_reversal: true,
      reverses_txn_id: original.txn_id,
      created_at: nowIso,
    };

    const nextDb = touchStoreDb({
      ...currentDb,
      items: currentDb.items.map((it) =>
        it.item_id === item.item_id ? { ...it, current_stock: nextStock, updated_at: nowIso } : it
      ),
      transactions: [
        revTxn,
        ...currentDb.transactions.map((t) =>
          t.txn_id === original.txn_id ? { ...t, reversed_by_txn_id: revTxnId } : t
        ),
      ],
    });

    return {
      ok: true,
      statusCode: 200,
      message: `Reversed entry for "${item.name}". Updated balance: ${nextStock} ${item.unit}.`,
      db: nextDb,
      transactions: [revTxn],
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
          image_data_url:
            raw.clear_image === true ? undefined : imageDataUrl ?? existing.image_data_url,
        }
      : {
          bill_id: generateStoreId('STR-BILL'),
          bill_number: billNumber || generateStoreId('CH'),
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
    const nextDb = touchStoreDb({
      ...currentDb,
      settings: merged,
    });
    return {
      ok: true,
      statusCode: 200,
      message: 'Store lists and preferences updated.',
      db: nextDb,
    };
  }

  return { ok: false, statusCode: 400, message: `Unsupported store action: ${action}` };
}

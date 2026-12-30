import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStoreBillsCsv,
  buildStoreInventoryCsv,
  buildStoreIssuanceCsv,
  buildStoreLedgerCsv,
  buildStoreReceivingCsv,
  computeStoreDashboardStats,
  computeStoreMonthlySummaryReport,
  computeSuggestedRestockQty,
  createEmptyStoreDatabase,
  extractStoreDateKey,
  extractStoreYearMonthKey,
  filterStoreTransactionsByDate,
  filterStoreTransactionsByMonth,
  generateNextStoreId,
  getStoreAvailableMonths,
  getStoreDailyLogSummary,
  getStoreLatestActiveDate,
  getStoreTodayDate,
  isStoreItemLowStock,
  mergeStoreDatabasesFromRemote,
  normalizeStoreDatabase,
  resolveStaffDepartmentAutofill,
} from './storeLogic.ts';
import { applyStoreMutation } from '../../serverStore.ts';
import {
  isMutationAllowedForRole,
  sanitizeDbForRole,
  SERVER_DEFAULT_USERS,
} from '../../serverAuth.ts';
import { createInitialSeedDatabase } from './seedData.ts';

describe('School Store isolated database & RBAC', () => {
  it('includes default store user account', () => {
    const storeUser = SERVER_DEFAULT_USERS.find((u) => u.role === 'store');
    assert.ok(storeUser, 'Expected default store account in SERVER_DEFAULT_USERS');
    assert.equal(storeUser.username, 'store');
  });

  it('strictly strips all Infirmary clinical data for store role', () => {
    const seed = createInitialSeedDatabase();
    const sanitized = sanitizeDbForRole(seed, 'store');
    assert.equal(sanitized.students.length, 0);
    assert.equal(sanitized.visits.length, 0);
    assert.equal(sanitized.medicines?.length ?? 0, 0);
    assert.equal(sanitized.items?.length ?? 0, 0);
    assert.equal(sanitized.bills?.length ?? 0, 0);
    assert.equal(sanitized.users?.length ?? 0, 0);
    assert.equal(sanitized.dispatches?.length ?? 0, 0);
  });

  it('blocks store role from all Infirmary mutations', () => {
    assert.equal(isMutationAllowedForRole('recordVisit', 'store'), false);
    assert.equal(isMutationAllowedForRole('upsertItem', 'store'), false);
    assert.equal(isMutationAllowedForRole('upsertUser', 'store'), false);
    assert.equal(isMutationAllowedForRole('dispatchStudent', 'store'), false);
    assert.equal(isMutationAllowedForRole('saveCustomDropdownOptions', 'store'), false);
  });

  it('supports adding items, receiving goods with inline new item & bill, and multi-line issuing', () => {
    let db = createEmptyStoreDatabase();

    // 1. Add an existing item with opening stock
    const addRes = applyStoreMutation(
      db,
      'upsertItem',
      {
        item: {
          name: 'Whiteboard Marker',
          category: 'Stationery',
          unit: 'pcs',
          current_stock: 20,
          min_stock_alert: 5,
          location: 'Rack A',
        },
      },
      'store'
    );
    assert.equal(addRes.ok, true);
    db = addRes.db!;
    const marker = addRes.item!;
    assert.equal(marker.current_stock, 20);
    assert.equal(db.transactions.length, 1);

    // 2. Receive goods with both existing item AND brand-new item + bill details
    const rcvRes = applyStoreMutation(
      db,
      'recordReceiveSlip',
      {
        vendor_name: 'Campus Stationery Hub',
        bill_number: 'INV-101',
        payment_status: 'Paid',
        lines: [
          { item_id: marker.item_id, qty: 10, unit_cost: 25 },
          {
            new_item: {
              name: 'A4 Copier Paper',
              category: 'Stationery',
              unit: 'ream',
              min_stock_alert: 4,
            },
            qty: 8,
            unit_cost: 250,
          },
        ],
      },
      'store'
    );
    assert.equal(rcvRes.ok, true);
    db = rcvRes.db!;
    assert.equal(db.items.length, 2);
    const updatedMarker = db.items.find((i) => i.item_id === marker.item_id)!;
    const paper = db.items.find((i) => i.name === 'A4 Copier Paper')!;
    assert.equal(updatedMarker.current_stock, 30);
    assert.equal(paper.current_stock, 8);
    assert.equal(db.bills.length, 1);
    assert.equal(db.bills[0].total_amount, 10 * 25 + 8 * 250);
    assert.ok(db.settings.vendor_names.includes('Campus Stationery Hub'));

    // 3. Reject multi-line issue atomically if ANY line exceeds available stock
    const badIssue = applyStoreMutation(
      db,
      'recordIssueSlip',
      {
        staff_name: 'Mr. Sharma',
        department: 'Science Lab',
        lines: [
          { item_id: marker.item_id, qty: 5 },
          { item_id: paper.item_id, qty: 99 }, // exceeds 8!
        ],
      },
      'store'
    );
    assert.equal(badIssue.ok, false);
    assert.equal(badIssue.statusCode, 409);
    // Marker balance must remain untouched (atomic rollback)
    assert.equal(db.items.find((i) => i.item_id === marker.item_id)!.current_stock, 30);

    // 4. Valid multi-line issue to staff succeeds and remembers staff name
    const goodIssue = applyStoreMutation(
      db,
      'recordIssueSlip',
      {
        staff_name: 'Mr. Sharma',
        department: 'Science Lab',
        reference_note: 'Lab board & exam prints',
        lines: [
          { item_id: marker.item_id, qty: 6 },
          { item_id: paper.item_id, qty: 5 },
        ],
      },
      'store'
    );
    assert.equal(goodIssue.ok, true);
    db = goodIssue.db!;
    assert.equal(db.items.find((i) => i.item_id === marker.item_id)!.current_stock, 24);
    assert.equal(db.items.find((i) => i.item_id === paper.item_id)!.current_stock, 3);
    assert.ok(db.settings.staff_names.includes('Mr. Sharma'));
    // A4 paper is now at 3 <= min_stock_alert 4
    assert.equal(isStoreItemLowStock(db.items.find((i) => i.item_id === paper.item_id)!), true);

    // 5. Dashboard stats reflect today's slips & low stock count
    const stats = computeStoreDashboardStats(db, getStoreTodayDate());
    assert.equal(stats.totalActiveItems, 2);
    assert.equal(stats.lowStockCount, 1);
    assert.equal(stats.issuedTodaySlips, 1);
    assert.equal(stats.issuedTodayLines, 2);

    // 6. Reversing an issue restores stock and creates an audit reversal row
    const issueTxn = db.transactions.find(
      (t) => t.type === 'issue_staff' && t.item_id === paper.item_id
    )!;
    const revRes = applyStoreMutation(
      db,
      'reverseTransaction',
      { txn_id: issueTxn.txn_id, reason: 'Returned unused reams' },
      'store'
    );
    assert.equal(revRes.ok, true);
    db = revRes.db!;
    assert.equal(db.items.find((i) => i.item_id === paper.item_id)!.current_stock, 8);
    assert.ok(db.transactions.some((t) => t.is_reversal && t.reverses_txn_id === issueTxn.txn_id));

    // 7. CSV exports escape cells safely
    const invCsv = buildStoreInventoryCsv(db.items);
    const ledgerCsv = buildStoreLedgerCsv(db.transactions);
    assert.match(invCsv, /Whiteboard Marker/);
    assert.match(ledgerCsv, /Mr\. Sharma/);
  });

  it('deletes items directly from inventory while keeping history and monthly reports intact', () => {
    let db = createEmptyStoreDatabase();
    const added = applyStoreMutation(
      db,
      'upsertItem',
      { item: { name: 'Chalk Box', category: 'Stationery', unit: 'box', current_stock: 4 } },
      'store'
    );
    db = added.db!;
    const itemId = added.item!.item_id;
    const txMonth = extractStoreYearMonthKey(db.transactions[0].txn_datetime);

    const delRes = applyStoreMutation(
      db,
      'deleteItem',
      { item_id: itemId },
      'store'
    );
    assert.equal(delRes.ok, true);
    assert.equal(delRes.db!.items.length, 0);
    assert.equal(delRes.db!.transactions.length, 1);
    assert.equal(delRes.db!.transactions[0].item_name, 'Chalk Box');

    const report = computeStoreMonthlySummaryReport(delRes.db!, txMonth);
    assert.equal(report.totalActiveItems, 0);
    assert.equal(report.lowStockItemsCount, 0);
    assert.equal(report.outOfStockItemsCount, 0);
    const removedRow = report.rows.find((r) => r.item_id === itemId);
    assert.ok(removedRow, 'Expected removed item to stay in monthly summary report');
    assert.equal(removedRow.name, 'Chalk Box (Removed)');
    assert.equal(removedRow.category, 'Removed Item');
    assert.equal(removedRow.low_stock, false);
    assert.equal(removedRow.received_qty, 4);
  });

  it('generates sequential Store IDs and backfills Teacher Staff IDs from legacy data', () => {
    assert.equal(
      generateNextStoreId('STR-ITM', ['STR-ITEM-170000-ABCD', 'STR-ITM-0002'], 4),
      'STR-ITM-0003'
    );
    assert.equal(generateNextStoreId('STR-STF', [], 4), 'STR-STF-0001');

    const normalized = normalizeStoreDatabase({
      items: [
        {
          item_id: 'STR-ITEM-LEGACY-1',
          name: 'Chalk Box',
          category: 'Stationery',
          unit: 'box',
          current_stock: 10,
          min_stock_alert: 2,
          active_status: 'Active',
          updated_at: '2026-10-01T10:00:00Z',
        },
      ],
      staff: [],
      transactions: [
        {
          txn_id: 'STR-TXN-00001',
          slip_id: 'STR-ISS-0001',
          type: 'issue_staff',
          item_id: 'STR-ITEM-LEGACY-1',
          item_name: 'Chalk Box',
          item_unit: 'box',
          change_qty: -2,
          balance_after: 10,
          staff_name: 'Ms. Anita Verma',
          department: 'Primary Wing',
          recorded_by: 'store',
          txn_datetime: '2026-10-02T09:00',
          created_at: '2026-10-02T09:00:00Z',
        },
      ],
      bills: [],
      settings: {
        ...createEmptyStoreDatabase().settings,
        staff_names: ['Ms. Anita Verma', 'Mr. Vikram Rao'],
      },
    });

    assert.equal(normalized.items[0].item_id, 'STR-ITEM-LEGACY-1');
    assert.equal(normalized.staff.length, 2);
    const anita = normalized.staff.find((s) => s.full_name === 'Ms. Anita Verma');
    assert.ok(anita);
    assert.match(anita.staff_id, /^STR-STF-\d{4}$/);
    assert.equal(anita.department, 'Primary Wing');
    assert.equal(normalized.transactions[0].staff_id, anita.staff_id);
  });

  it('enforces unique item SKUs, assigns sequential DB IDs, manages Teachers Directory, and blocks unsafe reversals', () => {
    let db = createEmptyStoreDatabase();

    // Create item 1 with SKU
    const item1 = applyStoreMutation(
      db,
      'upsertItem',
      {
        item: {
          name: 'Notebook A5',
          sku: 'STN-001',
          category: 'Stationery',
          unit: 'pcs',
          current_stock: 10,
        },
      },
      'store'
    );
    assert.equal(item1.ok, true);
    assert.equal(item1.item?.item_id, 'STR-ITM-0001');
    db = item1.db!;

    // Duplicate SKU on active item rejected cleanly
    const dupSku = applyStoreMutation(
      db,
      'upsertItem',
      {
        item: {
          name: 'Another Notebook',
          sku: 'stn-001',
          category: 'Stationery',
          unit: 'pcs',
          current_stock: 5,
        },
      },
      'store'
    );
    assert.equal(dupSku.ok, false);
    assert.equal(dupSku.statusCode, 409);

    // Add Teacher to staff directory -> receives STR-STF-0001
    const st1 = applyStoreMutation(
      db,
      'upsertStaff',
      {
        staff: {
          full_name: 'Ms. Priya Sharma',
          staff_code: 'EMP-12',
          department: 'Mathematics',
          designation: 'HOD',
        },
      },
      'store'
    );
    assert.equal(st1.ok, true);
    assert.equal(st1.staff?.staff_id, 'STR-STF-0001');
    db = st1.db!;
    assert.ok(db.settings.staff_names.includes('Ms. Priya Sharma'));

    // Issue goods referencing staff -> auto-links staff_id and decrements balance
    const issueRes = applyStoreMutation(
      db,
      'recordIssueSlip',
      {
        staff_name: 'Ms. Priya Sharma',
        department: 'Mathematics',
        lines: [{ item_id: 'STR-ITM-0001', qty: 4 }],
      },
      'store'
    );
    assert.equal(issueRes.ok, true);
    db = issueRes.db!;
    assert.equal(db.items[0].current_stock, 6);
    assert.equal(issueRes.transactions?.[0].staff_id, 'STR-STF-0001');

    // Deleting staff with issue history soft-archives instead of destroying audit trail
    const delStaff = applyStoreMutation(db, 'deleteStaff', { staff_id: 'STR-STF-0001' }, 'store');
    assert.equal(delStaff.ok, true);
    db = delStaff.db!;
    assert.equal(db.staff[0].active_status, 'Archived');
    assert.equal(db.settings.staff_names.includes('Ms. Priya Sharma'), false);

    // Receive stock (+5 -> 11) with vendor/bill
    const rcvRes = applyStoreMutation(
      db,
      'recordReceiveSlip',
      {
        vendor_name: 'National Paper Co',
        bill_number: 'NP-55',
        lines: [{ item_id: 'STR-ITM-0001', qty: 5, unit_cost: 40 }],
      },
      'store'
    );
    assert.equal(rcvRes.ok, true);
    db = rcvRes.db!;
    assert.equal(db.items[0].current_stock, 11);
    assert.equal(db.bills[0].bill_id, 'STR-BILL-0001');

    // Issue 9 more (remaining stock 2), then trying to reverse receipt (+5) would cause negative stock (-3) -> rejected
    const issue2 = applyStoreMutation(
      db,
      'recordIssueSlip',
      {
        staff_name: 'Mr. Vikram Rao',
        department: 'Administration',
        lines: [{ item_id: 'STR-ITM-0001', qty: 9 }],
      },
      'store'
    );
    assert.equal(issue2.ok, true);
    db = issue2.db!;
    assert.equal(db.items[0].current_stock, 2);

    const rcvTxn = db.transactions.find((t) => t.type === 'receive_goods')!;
    const badRev = applyStoreMutation(
      db,
      'reverseTransaction',
      { txn_id: rcvTxn.txn_id, reason: 'Oops' },
      'store'
    );
    assert.equal(badRev.ok, false);
    assert.equal(badRev.statusCode, 409);

    // Stock adjustment decrements & logs balance accurately
    const adj = applyStoreMutation(
      db,
      'adjustStock',
      { item_id: 'STR-ITM-0001', change_qty: 3, reference_note: 'Found pack' },
      'store'
    );
    assert.equal(adj.ok, true);
    db = adj.db!;
    assert.equal(db.items[0].current_stock, 5);
  });

  it('merges Google Sheets remote Store data cleanly while respecting tombstones and Drive photo fallbacks', () => {
    let localDb = createEmptyStoreDatabase();
    localDb = applyStoreMutation(
      localDb,
      'upsertItem',
      { item: { name: 'Glue Stick', category: 'Stationery', unit: 'pcs', current_stock: 12 } },
      'store'
    ).db!;
    localDb = applyStoreMutation(
      localDb,
      'upsertBill',
      {
        bill: {
          bill_number: 'INV-77',
          vendor_name: 'Paper Craft',
          total_amount: 320,
          image_data_url: 'data:image/jpeg;base64,LOCALPHOTO',
        },
      },
      'store'
    ).db!;

    const { db: merged, changed } = mergeStoreDatabasesFromRemote(
      localDb,
      {
        items: [
          {
            item_id: 'STR-ITM-0002',
            name: 'Sketch Pens',
            category: 'Stationery',
            unit: 'pack',
            current_stock: 15,
            min_stock_alert: 3,
            active_status: 'Active',
            updated_at: '2026-12-28T10:00:00Z',
          },
        ],
        staff: [
          {
            staff_id: 'STR-STF-0001',
            full_name: 'Mrs. Kavita Joshi',
            department: 'Art Room',
            active_status: 'Active',
            created_at: '2026-12-28T10:00:00Z',
            updated_at: '2026-12-28T10:00:00Z',
          },
        ],
        transactions: [],
        bills: [
          {
            bill_id: 'STR-BILL-0001',
            bill_number: 'INV-77',
            vendor_name: 'Paper Craft',
            bill_date: '2026-12-28',
            category: 'General Supplies',
            total_amount: 320,
            payment_status: 'Recorded',
            drive_file_id: 'DRIVE_STORE_BILL_12345',
            image_url: 'https://drive.google.com/uc?export=view&id=DRIVE_STORE_BILL_12345',
            recorded_by: 'store',
            created_at: '2026-12-28T09:00:00Z',
          },
        ],
        settings: {
          categories: ['Stationery', 'Sportswear'],
          currency_symbol: '₹',
        },
      },
      {}
    );

    assert.equal(changed, true);
    assert.equal(merged.items.length, 2);
    assert.equal(merged.staff.length, 1);
    assert.equal(merged.bills.length, 1);
    assert.equal(merged.bills[0].drive_file_id, 'DRIVE_STORE_BILL_12345');
    assert.equal(merged.bills[0].image_data_url, 'data:image/jpeg;base64,LOCALPHOTO');
    assert.ok(merged.settings.categories.includes('Sportswear'));

    // Deleted tombstone prevents resurrection from remote
    const { db: tombstoned } = mergeStoreDatabasesFromRemote(
      { ...localDb, items: [] },
      {
        items: [
          {
            item_id: 'STR-ITM-0001',
            name: 'Glue Stick',
            category: 'Stationery',
            unit: 'pcs',
            current_stock: 12,
            min_stock_alert: 5,
            active_status: 'Active',
            updated_at: '2026-12-28T09:00:00Z',
          },
        ],
      },
      { items: ['STR-ITM-0001'] }
    );
    assert.equal(tombstoned.items.some((i) => i.item_id === 'STR-ITM-0001'), false);
  });

  it('builds formula-safe Bills CSV, accurate Monthly Stock & Issue Summary, and unencrypted Store Excel workbooks', async () => {
    const { generateStoreExcelWorkbook, ALLOWED_STORE_EXCEL_TABS } = await import(
      '../../serverStoreExcel.ts'
    );
    const ExcelJS = (await import('exceljs')).default;
    const officeCryptoMod = await import('officecrypto-tool');
    const officeCrypto = (officeCryptoMod.default || officeCryptoMod) as unknown as {
      isEncrypted: (buf: Buffer) => boolean;
    };

    assert.equal(ALLOWED_STORE_EXCEL_TABS.has('All'), true);
    assert.equal(ALLOWED_STORE_EXCEL_TABS.has('Monthly Summary'), true);

    let db = createEmptyStoreDatabase();
    // October receipt: 20 boxes @ Rs 50
    const rOct = applyStoreMutation(
      db,
      'recordReceiveSlip',
      {
        vendor_name: 'Acme Paper Mart',
        bill_number: 'BILL-OCT-1',
        txn_datetime: '2026-10-05T10:00',
        record_bill: true,
        payment_status: 'Paid',
        lines: [
          {
            new_item: { name: 'A4 Paper Ream', category: 'Stationery', unit: 'ream', sku: 'PPR-01' },
            qty: 20,
            unit_cost: 250,
          },
        ],
      },
      'store'
    );
    assert.equal(rOct.ok, true);
    db = rOct.db!;

    // November receipt (+10) & November issue (-6) & December issue (-3)
    const rNov = applyStoreMutation(
      db,
      'recordReceiveSlip',
      {
        vendor_name: 'Acme Paper Mart',
        bill_number: 'BILL-NOV-2',
        txn_datetime: '2026-11-04T11:00',
        record_bill: true,
        payment_status: 'Pending',
        lines: [{ item_id: 'STR-ITM-0001', qty: 10, unit_cost: 250 }],
      },
      'store'
    );
    assert.equal(rNov.ok, true);
    db = rNov.db!;

    const iNov = applyStoreMutation(
      db,
      'recordIssueSlip',
      {
        staff_name: 'Ms. Sunita Rao',
        department: 'Primary Section',
        txn_datetime: '2026-11-12T09:30',
        reference_note: '=CMD("calc")',
        lines: [{ item_id: 'STR-ITM-0001', qty: 6 }],
      },
      'store'
    );
    assert.equal(iNov.ok, true);
    db = iNov.db!;

    const iDec = applyStoreMutation(
      db,
      'recordIssueSlip',
      {
        staff_name: 'Mr. Vivek Joshi',
        department: 'Admin Office',
        txn_datetime: '2026-12-03T12:00',
        lines: [{ item_id: 'STR-ITM-0001', qty: 3 }],
      },
      'store'
    );
    assert.equal(iDec.ok, true);
    db = iDec.db!;

    // Current balance = 20 + 10 - 6 - 3 = 21
    assert.equal(db.items[0].current_stock, 21);

    // Check available months includes 2026-12, 2026-11, 2026-10
    const months = getStoreAvailableMonths(db);
    assert.ok(months.includes('2026-11'));
    assert.ok(months.includes('2026-10'));

    // For November 2026: opening=20, received=10, issued=6, closing=24 (since Dec took 3)
    const novSummary = computeStoreMonthlySummaryReport(db, '2026-11');
    assert.equal(novSummary.rows.length, 1);
    const novRow = novSummary.rows[0];
    assert.equal(novRow.opening_stock, 20);
    assert.equal(novRow.received_qty, 10);
    assert.equal(novRow.issued_qty, 6);
    assert.equal(novRow.closing_stock, 24);
    assert.equal(novSummary.totalBilledAmount, 2500);
    assert.equal(novSummary.pendingBilledAmount, 2500);
    assert.equal(novSummary.departmentBreakdown.length, 1);
    assert.equal(novSummary.departmentBreakdown[0].department, 'Primary Section');
    assert.equal(novSummary.departmentBreakdown[0].units_issued, 6);

    // Bills CSV neutralizes formula injection if present and contains expected columns
    const poisonedBillDb = {
      ...db,
      bills: [
        ...db.bills,
        {
          ...db.bills[0],
          bill_id: 'STR-BILL-9999',
          bill_number: '=BAD()',
          vendor_name: '+MALICIOUS',
        },
      ],
    };
    const billsCsv = buildStoreBillsCsv(poisonedBillDb.bills);
    assert.ok(billsCsv.includes("'=BAD()"));
    assert.ok(billsCsv.includes("'+MALICIOUS"));
    assert.equal(billsCsv.includes('Total Amount'), false);
    assert.equal(billsCsv.includes('Payment Status'), false);

    // Stock-only Inventory & Ledger CSVs omit money columns
    const { buildStoreInventoryCsv, buildStoreLedgerCsv } = await import('./storeLogic.ts');
    const invCsv = buildStoreInventoryCsv(db.items);
    assert.equal(invCsv.includes('Default Unit Cost'), false);
    const ledgerCsv = buildStoreLedgerCsv(db.transactions);
    assert.equal(ledgerCsv.includes('Unit Cost'), false);
    assert.equal(ledgerCsv.includes('Line Total'), false);

    // All-sheets Excel workbook MUST NOT be password-encrypted & contains all 5 tabs (stock-only)
    const allExcel = await generateStoreExcelWorkbook(poisonedBillDb, 'All', {
      month: '2026-11',
    });
    assert.equal(allExcel.filename, 'SVA_School_Store_All_Sheets_2026-11.xlsx');
    assert.equal(officeCrypto.isEncrypted(allExcel.buffer), false);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(allExcel.buffer as unknown as ArrayBuffer);
    assert.deepEqual(
      wb.worksheets.map((ws) => ws.name),
      ['Inventory', 'Staff', 'Stock Ledger', 'Receipts', 'Monthly Summary']
    );
    const invVals = JSON.stringify(wb.getWorksheet('Inventory')?.getSheetValues());
    assert.equal(invVals.includes('Unit Cost'), false);
    assert.equal(invVals.includes('Stock Value'), false);
    const receiptsVals = JSON.stringify(wb.getWorksheet('Receipts')?.getSheetValues());
    assert.equal(receiptsVals.includes('Total Amount'), false);
    assert.equal(receiptsVals.includes('Payment Status'), false);
    const summaryVals = JSON.stringify(wb.getWorksheet('Monthly Summary')?.getSheetValues());
    assert.ok(summaryVals.includes('A4 Paper Ream'));
    assert.ok(summaryVals.includes('Storekeeper'));
    assert.equal(summaryVals.includes('Closing Value'), false);
    assert.equal(summaryVals.includes('Period Bills Total'), false);
    const ledgerVals = JSON.stringify(wb.getWorksheet('Stock Ledger')?.getSheetValues());
    assert.ok(ledgerVals.includes("'=CMD"));
    assert.equal(ledgerVals.includes('Unit Cost'), false);
    assert.equal(ledgerVals.includes('Line Total'), false);

    // Daily Log helpers
    const latest = getStoreLatestActiveDate(db.transactions);
    assert.deepEqual(latest, { date: '2026-12-03', count: 1 });
    assert.equal(filterStoreTransactionsByDate(db.transactions, '2026-11-12').length, 1);
    const novDaySummary = getStoreDailyLogSummary(db.transactions, '2026-11-12');
    assert.equal(novDaySummary.issuedLines, 1);
    assert.equal(novDaySummary.issuedSlips, 1);
    assert.equal(novDaySummary.receivedLines, 0);
    assert.equal(novDaySummary.slips.length, 1);

    // Separate Monthly Issuance & Monthly Receiving CSVs (formula-safe, stock-only)
    const novTxns = db.transactions.filter((t) =>
      String(t.txn_datetime || t.created_at).startsWith('2026-11')
    );
    const issuanceCsv = buildStoreIssuanceCsv(novTxns);
    assert.ok(issuanceCsv.includes('Ms. Sunita Rao'));
    assert.ok(issuanceCsv.includes("'=CMD"));
    assert.equal(issuanceCsv.includes('Acme Paper Mart'), false);
    assert.equal(issuanceCsv.includes('Unit Cost'), false);
    assert.equal(issuanceCsv.includes('Line Total'), false);

    const receivingCsv = buildStoreReceivingCsv(novTxns);
    assert.ok(receivingCsv.includes('Acme Paper Mart'));
    assert.equal(receivingCsv.includes('Ms. Sunita Rao'), false);
    assert.equal(receivingCsv.includes('Unit Cost'), false);
    assert.equal(receivingCsv.includes('Line Total'), false);

    // Separate Monthly Issuance & Monthly Receiving Excel workbooks (unencrypted, stock-only)
    assert.equal(ALLOWED_STORE_EXCEL_TABS.has('Monthly Issuance'), true);
    assert.equal(ALLOWED_STORE_EXCEL_TABS.has('Monthly Receiving'), true);

    const issExcel = await generateStoreExcelWorkbook(db, 'Monthly Issuance', { month: '2026-11' });
    assert.equal(officeCrypto.isEncrypted(issExcel.buffer), false);
    const issWb = new ExcelJS.Workbook();
    await issWb.xlsx.load(issExcel.buffer as unknown as ArrayBuffer);
    assert.deepEqual(issWb.worksheets.map((ws) => ws.name), ['Monthly Issuance']);
    const issVals = JSON.stringify(issWb.getWorksheet('Monthly Issuance')?.getSheetValues());
    assert.ok(issVals.includes('Ms. Sunita Rao'));
    assert.equal(issVals.includes('Acme Paper Mart'), false);
    assert.equal(issVals.includes('Unit Cost'), false);

    const rcvExcel = await generateStoreExcelWorkbook(db, 'Monthly Receiving', { month: '2026-11' });
    assert.equal(officeCrypto.isEncrypted(rcvExcel.buffer), false);
    const rcvWb = new ExcelJS.Workbook();
    await rcvWb.xlsx.load(rcvExcel.buffer as unknown as ArrayBuffer);
    assert.deepEqual(rcvWb.worksheets.map((ws) => ws.name), ['Monthly Receiving']);
    const rcvVals = JSON.stringify(rcvWb.getWorksheet('Monthly Receiving')?.getSheetValues());
    assert.ok(rcvVals.includes('Acme Paper Mart'));
    assert.equal(rcvVals.includes('Ms. Sunita Rao'), false);
    assert.equal(rcvVals.includes('Unit Cost'), false);

    // Regression: Google Sheets coerced Date strings (with non-English TZ label) parse cleanly
    const sheetDateStr = 'Tue Dec 29 2026 08:55:00 GMT+0530 (インド標準時)';
    assert.equal(extractStoreDateKey(sheetDateStr), '2026-12-29');
    assert.equal(extractStoreYearMonthKey(sheetDateStr), '2026-12');
    const sheetTxns = [
      {
        ...db.transactions[0],
        txn_id: 'STR-TXN-SHEET-1',
        slip_id: 'STR-ISS-9999',
        txn_datetime: sheetDateStr,
        created_at: '2026-12-29T08:55:09.305Z',
      },
    ];
    assert.equal(filterStoreTransactionsByDate(sheetTxns, '2026-12-29').length, 1);
    assert.equal(filterStoreTransactionsByMonth(sheetTxns, '2026-12').length, 1);
    assert.equal(getStoreDailyLogSummary(sheetTxns, '2026-12-29').slips.length, 1);

    // Streamlined Store CSVs & Excel omit internal DB IDs while keeping Slip No. & totals
    for (const csvText of [invCsv, ledgerCsv, billsCsv, issuanceCsv, receivingCsv]) {
      const header = csvText.split('\n')[0] || '';
      assert.equal(header.includes('Item ID'), false, `Unexpected Item ID in CSV header: ${header}`);
      assert.equal(header.includes('Transaction ID'), false, `Unexpected Transaction ID in CSV header: ${header}`);
      assert.equal(header.includes('Txn ID'), false, `Unexpected Txn ID in CSV header: ${header}`);
      assert.equal(header.includes('Staff ID'), false, `Unexpected Staff ID in CSV header: ${header}`);
      assert.equal(header.includes('Receipt ID'), false, `Unexpected Receipt ID in CSV header: ${header}`);
    }
    assert.ok(ledgerCsv.split('\n')[0].includes('Slip No.'));
    assert.ok(summaryVals.includes('TOTAL (All Units Combined)'));
    assert.equal(invVals.includes('"Item ID"'), false);
    assert.equal(ledgerVals.includes('"Txn ID"'), false);
    assert.equal(ledgerVals.includes('"Item ID"'), false);
    assert.equal(receiptsVals.includes('"Receipt ID"'), false);
    assert.equal(issVals.includes('"Staff ID"'), false);
    assert.equal(issVals.includes('"Item ID"'), false);
    assert.equal(rcvVals.includes('"Item ID"'), false);

    // Verify Infirmary non-Principal/Bursar Excel omits internal IDs while keeping GR Number & Bills amount
    const { generateEncryptedExcelWorkbook } = await import('../../serverExcel.ts');
    const seedDb = createInitialSeedDatabase();
    const infExcel = await generateEncryptedExcelWorkbook(seedDb, 'All');
    const infWb = new ExcelJS.Workbook();
    await infWb.xlsx.load(infExcel.buffer as unknown as ArrayBuffer);
    const studentsHdr = JSON.stringify(infWb.getWorksheet('Students')?.getRow(4).values);
    assert.ok(studentsHdr.includes('GR Number'));
    const billsHdr = JSON.stringify(infWb.getWorksheet('Bills')?.getRow(4).values);
    assert.equal(billsHdr.includes('Bill ID'), false);
    assert.ok(billsHdr.includes('Total Amount (INR)'));
    const itemsHdr = JSON.stringify(infWb.getWorksheet('Items')?.getRow(4).values);
    assert.equal(itemsHdr.includes('Item ID'), false);
    const infLedgerHdr = JSON.stringify(infWb.getWorksheet('Stock Ledger')?.getRow(4).values);
    assert.equal(infLedgerHdr.includes('Transaction ID'), false);
    assert.equal(infLedgerHdr.includes('Reference ID'), false);
    const visitsHdr = JSON.stringify(infWb.getWorksheet('Visits')?.getRow(4).values);
    assert.equal(visitsHdr.includes('Visit ID'), false);
    const measHdr = JSON.stringify(infWb.getWorksheet('Measurements')?.getRow(4).values);
    assert.equal(measHdr.includes('Record ID'), false);
    const opdHdr = JSON.stringify(infWb.getWorksheet('External OPD')?.getRow(4).values);
    assert.equal(opdHdr.includes('OPD ID'), false);
    const menExcel = await generateEncryptedExcelWorkbook(seedDb, 'Menstrual Log');
    const menWb = new ExcelJS.Workbook();
    await menWb.xlsx.load(menExcel.buffer as unknown as ArrayBuffer);
    const menHdr = JSON.stringify(menWb.getWorksheet('Menstrual Log')?.getRow(4).values);
    assert.equal(menHdr.includes('Log ID'), false);
  });

  it('enforces minimum 12px (9pt) font size across all downloadable report generators', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const zlib = await import('node:zlib');
    const root = path.resolve(process.cwd());

    const ptFiles = [
      'src/utils/storeReportExport.ts',
      'src/utils/pdfExport.ts',
      'serverPdf.ts',
      'serverExcel.ts',
      'serverStoreExcel.ts',
      'src/utils/bursarStockReportExcel.ts',
    ];
    for (const rel of ptFiles) {
      const text = fs.readFileSync(path.join(root, rel), 'utf8');
      for (const m of text.matchAll(/(?:setFontSize\(|fontSize\s*[:=]\s*|font\s*=\s*\{[^}]*size:\s*|^\s*size:\s*)([0-9]+(?:\.[0-9]+)?)/gm)) {
        const val = Number(m[1]);
        assert.ok(val >= 9, `${rel} contains font size ${val}pt (< 9pt / 12px): ${m[0]}`);
      }
    }

    const docxText = fs.readFileSync(path.join(root, 'src/utils/principalReportDocx.ts'), 'utf8');
    docxText.split('\n').forEach((line, idx) => {
      if (line.includes('BorderStyle') || line.includes('WidthType') || line.includes('A4_WIDTH')) return;
      for (const m of line.matchAll(/\bsize:\s*([0-9]+(?:\.[0-9]+)?)/g)) {
        const val = Number(m[1]);
        assert.ok(val >= 18, `principalReportDocx.ts:${idx + 1} contains size ${val} (< 18 half-pt / 12px)`);
      }
    });

    const printableText = fs.readFileSync(path.join(root, 'src/components/PrintableReport.tsx'), 'utf8');
    for (const m of printableText.matchAll(/text-\[([0-9]+(?:\.[0-9]+)?)px\]/g)) {
      const val = Number(m[1]);
      assert.ok(val >= 12, `PrintableReport.tsx contains ${m[0]} (< 12px)`);
    }

    // Verify real generated Menstrual PDF streams contain zero Tf operators below 9pt
    const { generateEncryptedMenstrualPdf } = await import('../../serverPdf.ts');
    const seed = createInitialSeedDatabase();
    const { buffer } = generateEncryptedMenstrualPdf(seed);
    assert.ok(buffer.length > 1000, 'Expected non-empty PDF buffer');
    const rawLatin1 = buffer.toString('latin1');
    assert.equal(rawLatin1.includes('/Encrypt'), false, 'Menstrual PDF must remain unencrypted');

    const streamFontSizes: number[] = [];
    for (const m of rawLatin1.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
      const rawBytes = Buffer.from(m[1], 'latin1');
      let decoded = m[1];
      try {
        decoded = zlib.inflateSync(rawBytes).toString('latin1');
      } catch {
        // Uncompressed stream
      }
      for (const tf of decoded.matchAll(/\/F\d+\s+([0-9]+(?:\.[0-9]+)?)\s+Tf/g)) {
        streamFontSizes.push(Number(tf[1]));
      }
    }
    assert.ok(streamFontSizes.length > 0, 'Expected font operators in generated PDF streams');
    const minPdfFont = Math.min(...streamFontSizes);
    assert.ok(minPdfFont >= 9, `Expected all PDF Tf sizes >= 9pt (12px), found ${minPdfFont}pt`);
  });

  it('computes practical suggested restock quantities and safely autofills staff departments', () => {
    assert.equal(computeSuggestedRestockQty({ current_stock: 0, min_stock_alert: 5 }), 10);
    assert.equal(computeSuggestedRestockQty({ current_stock: 3, min_stock_alert: 5 }), 7);
    assert.equal(computeSuggestedRestockQty({ current_stock: 10, min_stock_alert: 5 }), 1);
    assert.equal(computeSuggestedRestockQty({ current_stock: 0, min_stock_alert: 0 }), 1);
    assert.equal(computeSuggestedRestockQty({ current_stock: -2, min_stock_alert: 4 }), 8);

    // Empty department gets autofilled
    const first = resolveStaffDepartmentAutofill({
      currentDepartment: '',
      lastAutoDepartment: '',
      nextInferredDepartment: 'Science Lab',
    });
    assert.deepEqual(first, { department: 'Science Lab', lastAutoDepartment: 'Science Lab' });

    // Switching staff cleanly swaps an auto-filled department
    const switched = resolveStaffDepartmentAutofill({
      currentDepartment: first.department,
      lastAutoDepartment: first.lastAutoDepartment,
      nextInferredDepartment: 'Primary Wing',
    });
    assert.deepEqual(switched, { department: 'Primary Wing', lastAutoDepartment: 'Primary Wing' });

    // Manual override is NEVER overwritten when switching staff
    const manual = resolveStaffDepartmentAutofill({
      currentDepartment: 'Exam Room',
      lastAutoDepartment: '',
      nextInferredDepartment: 'Library',
    });
    assert.deepEqual(manual, { department: 'Exam Room', lastAutoDepartment: '' });

    // Staff with no history keeps the current value untouched
    const unknown = resolveStaffDepartmentAutofill({
      currentDepartment: 'Primary Wing',
      lastAutoDepartment: 'Primary Wing',
      nextInferredDepartment: '',
    });
    assert.deepEqual(unknown, { department: 'Primary Wing', lastAutoDepartment: 'Primary Wing' });
  });

  it('supports admin deleteTransaction with exact stock restoration, paired reversals, balance recalculation, and sync tombstones', () => {
    let db = createEmptyStoreDatabase();

    // 1. Add item with opening stock 10
    const addRes = applyStoreMutation(
      db,
      'upsertItem',
      { item: { name: 'Blue Marker', category: 'Stationery', unit: 'pcs', current_stock: 10 } },
      'admin'
    );
    assert.equal(addRes.ok, true);
    db = addRes.db!;
    const itemId = addRes.item!.item_id;

    // 2. Receive +10 (stock 20)
    const rcvRes = applyStoreMutation(
      db,
      'recordReceiveSlip',
      {
        vendor_name: 'City Stationery',
        lines: [{ item_id: itemId, qty: 10 }],
      },
      'admin'
    );
    assert.equal(rcvRes.ok, true);
    db = rcvRes.db!;
    const rcvTxnId = rcvRes.transactions![0].txn_id;
    assert.equal(db.items[0].current_stock, 20);

    // 3. Issue -6 (stock 14)
    const issRes = applyStoreMutation(
      db,
      'recordIssueSlip',
      {
        staff_name: 'Meera',
        department: 'Grade 6',
        lines: [{ item_id: itemId, qty: 6 }],
      },
      'admin'
    );
    assert.equal(issRes.ok, true);
    db = issRes.db!;
    const issTxnId = issRes.transactions![0].txn_id;
    assert.equal(db.items[0].current_stock, 14);

    // 4. Deleting the receive (+10) succeeds here because 14 - 10 = 4 >= 0, and recalculates balances
    const delRcv = applyStoreMutation(db, 'deleteTransaction', { txn_id: rcvTxnId }, 'admin');
    assert.equal(delRcv.ok, true);
    assert.deepEqual(delRcv.deletedTxnIds, [rcvTxnId]);
    assert.equal(delRcv.db!.items[0].current_stock, 4);
    assert.equal(delRcv.db!.transactions.some((t) => t.txn_id === rcvTxnId), false);
    const recalculatedIssue = delRcv.db!.transactions.find((t) => t.txn_id === issTxnId);
    assert.equal(recalculatedIssue?.balance_after, 4);
    db = delRcv.db!;

    // 5. Re-receive +1 (stock 5) then issue -2 (stock 3); test paired reversal delete (net 0 stock change)
    const iss2 = applyStoreMutation(
      db,
      'recordIssueSlip',
      { staff_name: 'Raju', department: 'Lab', lines: [{ item_id: itemId, qty: 2 }] },
      'admin'
    );
    db = iss2.db!;
    const iss2TxnId = iss2.transactions![0].txn_id;
    assert.equal(db.items[0].current_stock, 2);

    const rev2 = applyStoreMutation(
      db,
      'reverseTransaction',
      { txn_id: iss2TxnId, reason: 'Typo' },
      'store'
    );
    assert.equal(rev2.ok, true);
    db = rev2.db!;
    const rev2TxnId = rev2.transactions!.find((t) => t.is_reversal)!.txn_id;
    assert.equal(db.items[0].current_stock, 4);

    // Deleting the original reversed entry removes BOTH original and paired reversal with net 0 stock change
    const delPaired = applyStoreMutation(db, 'deleteTransaction', { txn_id: iss2TxnId }, 'admin');
    assert.equal(delPaired.ok, true);
    assert.equal(delPaired.deletedTxnIds!.length, 2);
    assert.ok(delPaired.deletedTxnIds!.includes(iss2TxnId));
    assert.ok(delPaired.deletedTxnIds!.includes(rev2TxnId));
    assert.equal(delPaired.db!.items[0].current_stock, 4);
    assert.equal(delPaired.db!.transactions.some((t) => t.txn_id === iss2TxnId), false);
    assert.equal(delPaired.db!.transactions.some((t) => t.txn_id === rev2TxnId), false);
    db = delPaired.db!;

    // 6. Deleting a reversal entry directly restores stock and reactivates original
    const revFirst = applyStoreMutation(
      db,
      'reverseTransaction',
      { txn_id: issTxnId, reason: 'Undo' },
      'store'
    );
    assert.equal(revFirst.ok, true);
    db = revFirst.db!;
    const revFirstTxnId = revFirst.transactions!.find((t) => t.is_reversal)!.txn_id;
    assert.equal(db.items[0].current_stock, 10);

    const delRevOnly = applyStoreMutation(db, 'deleteTransaction', { txn_id: revFirstTxnId }, 'admin');
    assert.equal(delRevOnly.ok, true);
    assert.deepEqual(delRevOnly.deletedTxnIds, [revFirstTxnId]);
    assert.equal(delRevOnly.db!.items[0].current_stock, 4);
    assert.equal(
      delRevOnly.db!.transactions.find((t) => t.txn_id === issTxnId)?.reversed_by_txn_id,
      undefined
    );
    db = delRevOnly.db!;

    // 7. Block deletion if restoring stock would go negative
    const rcvSmall = applyStoreMutation(
      db,
      'recordReceiveSlip',
      { vendor_name: 'Vendor', lines: [{ item_id: itemId, qty: 10 }] },
      'admin'
    );
    db = rcvSmall.db!;
    const rcvSmallId = rcvSmall.transactions![0].txn_id;
    const issBig = applyStoreMutation(
      db,
      'recordIssueSlip',
      { staff_name: 'Meera', department: 'Lab', lines: [{ item_id: itemId, qty: 12 }] },
      'admin'
    );
    db = issBig.db!;
    assert.equal(db.items[0].current_stock, 2);
    const blocked = applyStoreMutation(db, 'deleteTransaction', { txn_id: rcvSmallId }, 'admin');
    assert.equal(blocked.ok, false);
    assert.equal(blocked.statusCode, 409);

    // 8. Tombstone prevents deleted transaction from reappearing on Google Sheets merge
    const staleRemote = {
      transactions: [
        {
          ...db.transactions[0],
          txn_id: rcvTxnId,
          change_qty: 10,
        },
        {
          ...db.transactions.find((t) => t.txn_id === issTxnId)!,
          reversed_by_txn_id: revFirstTxnId,
        },
      ],
    };
    const merged = mergeStoreDatabasesFromRemote(db, staleRemote, {
      transactions: [rcvTxnId, revFirstTxnId],
    });
    assert.equal(merged.db.transactions.some((t) => t.txn_id === rcvTxnId), false);
    assert.equal(
      merged.db.transactions.find((t) => t.txn_id === issTxnId)?.reversed_by_txn_id,
      undefined
    );
  });
});


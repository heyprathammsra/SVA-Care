import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStoreInventoryCsv,
  buildStoreLedgerCsv,
  computeStoreDashboardStats,
  createEmptyStoreDatabase,
  getStoreTodayDate,
  isStoreItemLowStock,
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

  it('archives items with stock history instead of destroying ledger auditability', () => {
    let db = createEmptyStoreDatabase();
    const added = applyStoreMutation(
      db,
      'upsertItem',
      { item: { name: 'Chalk Box', category: 'Stationery', unit: 'box', current_stock: 4 } },
      'store'
    );
    db = added.db!;
    const delRes = applyStoreMutation(
      db,
      'deleteItem',
      { item_id: added.item!.item_id },
      'store'
    );
    assert.equal(delRes.ok, true);
    assert.equal(delRes.db!.items[0].active_status, 'Archived');
    assert.equal(delRes.db!.transactions.length, 1);
  });
});

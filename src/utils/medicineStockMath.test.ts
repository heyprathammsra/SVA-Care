import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseContainerPackSize,
  classifyMedicineStockKind,
  computeSmartStockDeduction,
  roundStockQty,
  resolveContainerConfig,
  applyOpenContainerDispense,
  convertDoseToPackUnit,
  getOpenContainerQuickChips,
} from './medicineStockMath.ts';
import {
  parseFractionalQuantity,
  normalizeSheetSyncPayload,
  type NurseDatabase,
} from './nurseLogic.ts';

test('parseContainerPackSize extracts bottle/tube capacity while ignoring concentration ratios like 125mg/5ml', () => {
  assert.deepEqual(
    parseContainerPackSize({
      name: 'Paracetamol Suspension',
      form_strength: '125mg/5ml · 60ml',
      unit: 'bottles',
    }),
    { amount: 60, unit: 'ml' }
  );

  assert.deepEqual(
    parseContainerPackSize({
      name: 'Calamine Lotion',
      form_strength: '100 ml',
      unit: 'bottles',
    }),
    { amount: 100, unit: 'ml' }
  );

  assert.deepEqual(
    parseContainerPackSize({
      name: 'Povidone-Iodine Ointment',
      form_strength: '15 g tube',
      unit: 'tubes',
    }),
    { amount: 15, unit: 'g' }
  );

  assert.deepEqual(
    parseContainerPackSize({
      name: 'ORS Ready Drink',
      form_strength: '1 ltr bottle',
      unit: 'bottles',
    }),
    { amount: 1000, unit: 'ml' }
  );

  assert.equal(
    parseContainerPackSize({
      name: 'Paracetamol Syrup',
      form_strength: '125mg/5ml',
      unit: 'bottles',
    }),
    null,
    'Concentration denominator /5ml must not be treated as a 5ml bottle'
  );
});

test('computeSmartStockDeduction computes exact fractional deductions for syrups, lotions, creams, and eye drops (never 1 whole bottle/tube)', () => {
  // 1. Known 100ml syrup bottle, 5ml dose -> 0.05 bottles
  const syrup100 = computeSmartStockDeduction({
    medicine: {
      name: 'Benadryl Cough Syrup',
      form_strength: '100 ml',
      unit: 'bottles',
      category: 'Cough & Cold',
    },
    dosage: '5',
    dosageUnit: 'ml',
  });
  assert.equal(syrup100.kind, 'container');
  assert.equal(syrup100.qty, 0.05);
  assert.equal(syrup100.qtyString, '0.05');
  assert.equal(syrup100.quickChips[0].qty, '0');
  assert.equal(syrup100.quickChips[1].qty, '0.05');
  assert.equal(syrup100.quickChips[2].qty, '0.1');
  assert.equal(syrup100.quickChips[3].qty, '1');

  // 2. Pediatric syrup with concentration + pack size: 125mg/5ml · 60ml, 5ml dose -> 0.083 bottles
  const syrup60 = computeSmartStockDeduction({
    medicine: {
      name: 'Paracetamol Suspension',
      form_strength: '125mg/5ml (60ml)',
      unit: 'bottles',
      category: 'Fever & Pain',
    },
    dosage: '5',
    dosageUnit: 'ml',
  });
  assert.equal(syrup60.qty, 0.083);
  assert.equal(syrup60.isEstimatedContainer, false);

  // 3. Cream / Ointment tube with 15g size, 1 topical application (~0.5g) -> 0.033 tubes
  const ointment15g = computeSmartStockDeduction({
    medicine: {
      name: 'Povidone-Iodine Ointment',
      form_strength: '15g',
      unit: 'tubes',
      category: 'Antiseptic / Topical',
    },
    dosage: '',
    dosageUnit: 'application',
  });
  assert.equal(ointment15g.kind, 'container');
  assert.equal(ointment15g.recommendedDosage, '1');
  assert.equal(ointment15g.qty, 0.033);

  // 4. Lotion bottle WITHOUT listed ml -> safe estimated fraction (0.05), never 1 whole bottle!
  const unspecifiedLotion = computeSmartStockDeduction({
    medicine: {
      name: 'Calamine Lotion',
      form_strength: '',
      unit: 'bottles',
      category: 'Antiseptic / Topical',
    },
    dosage: '',
    dosageUnit: 'application',
  });
  assert.equal(unspecifiedLotion.kind, 'container');
  assert.equal(unspecifiedLotion.isEstimatedContainer, true);
  assert.equal(unspecifiedLotion.qty, 0.05);
  assert.ok(unspecifiedLotion.qty < 0.2, 'Must never deduct a whole bottle for 1 topical application');

  // 5. Eye drops 10ml bottle, 2 drops -> 0.01 bottles
  const eyeDrops = computeSmartStockDeduction({
    medicine: {
      name: 'Refresh Tears Eye Drops',
      form_strength: '10 ml',
      unit: 'bottles',
      category: 'Eye / Ear Drops',
    },
    dosage: '2',
    dosageUnit: 'drops',
  });
  assert.equal(eyeDrops.qty, 0.01);
});

test('computeSmartStockDeduction handles direct ml inventory and countable tablets accurately', () => {
  // Syrup tracked directly in ml: defaults to 5 ml (or matches typed Dose)
  const mlSyrup = computeSmartStockDeduction({
    medicine: {
      name: 'Cetirizine Syrup',
      form_strength: '5mg/5ml',
      unit: 'ml',
      category: 'Allergy & Cold',
    },
    dosage: '7.5',
    dosageUnit: 'ml',
  });
  assert.equal(mlSyrup.kind, 'direct_measure');
  assert.equal(mlSyrup.qty, 7.5);
  assert.equal(mlSyrup.quickChips[1].qty, '5');

  // Tablets remain 1:1 with fractional tablet support
  const tablet = computeSmartStockDeduction({
    medicine: {
      name: 'Paracetamol',
      form_strength: '500mg',
      unit: 'tablets',
      category: 'Fever & Pain',
    },
    dosage: '1/2',
    dosageUnit: 'tablet',
  });
  assert.equal(
    classifyMedicineStockKind({
      name: 'Paracetamol',
      form_strength: '500mg',
      unit: 'tablets',
      category: 'Fever & Pain',
    }),
    'countable'
  );
  assert.equal(tablet.kind, 'countable');
  assert.equal(tablet.qty, 0.5);

  // parseFractionalQuantity & roundStockQty retain 3-decimal precision without losing 0.083 / 0.033 / 0.005
  assert.equal(parseFractionalQuantity('0.083'), 0.083);
  assert.equal(parseFractionalQuantity('0.033'), 0.033);
  assert.equal(parseFractionalQuantity('0.005'), 0.005);
  assert.equal(roundStockQty(4 - 0.05), 3.95);
  assert.equal(roundStockQty(3 - 0.033), 2.967);
});

test('resolveContainerConfig prioritizes saved pack size, auto-detects Form/Strength, and flags missing sizes', () => {
  // 1. Saved pack_size takes precedence over form_strength
  const savedCfg = resolveContainerConfig({
    name: 'Paracetamol Suspension',
    form_strength: '125mg/5ml · 60ml',
    unit: 'bottles',
    category: 'Fever & Pain',
    pack_size: 100,
    pack_unit: 'ml',
  });
  assert.equal(savedCfg.isContainer, true);
  assert.equal(savedCfg.configured, true);
  assert.equal(savedCfg.source, 'saved');
  assert.equal(savedCfg.packSize, 100);
  assert.equal(savedCfg.packUnit, 'ml');

  // 2. Auto-detect liquid bottle size from Form/Strength
  const parsedSyrup = resolveContainerConfig({
    name: 'Paracetamol Suspension',
    form_strength: '125mg/5ml (60ml)',
    unit: 'bottles',
    category: 'Fever & Pain',
  });
  assert.equal(parsedSyrup.configured, true);
  assert.equal(parsedSyrup.source, 'parsed');
  assert.equal(parsedSyrup.packSize, 60);
  assert.equal(parsedSyrup.packUnit, 'ml');

  // 3. Auto-detect cream/ointment tube grams -> estimated uses
  const parsedOintment = resolveContainerConfig({
    name: 'Povidone-Iodine Ointment',
    form_strength: '15g tube',
    unit: 'tubes',
    category: 'Antiseptic / Topical',
  });
  assert.equal(parsedOintment.configured, true);
  assert.equal(parsedOintment.subtype, 'topical');
  assert.equal(parsedOintment.packUnit, 'uses');
  assert.equal(parsedOintment.packSize, 30); // 15g / 0.5g per FTU

  // 4. Auto-detect eye drops ml -> drops
  const parsedDrops = resolveContainerConfig({
    name: 'Refresh Eye Drops',
    form_strength: '10ml',
    unit: 'bottles',
    category: 'Eye / Ear Drops',
  });
  assert.equal(parsedDrops.configured, true);
  assert.equal(parsedDrops.subtype, 'drops');
  assert.equal(parsedDrops.packUnit, 'drops');
  assert.equal(parsedDrops.packSize, 200);

  // 5. Missing pack size on bottle -> configured: false so UI prompts once
  const missingSyrup = resolveContainerConfig({
    name: 'Cough Syrup',
    form_strength: '125mg/5ml',
    unit: 'bottles',
    category: 'Allergy & Cold',
  });
  assert.equal(missingSyrup.isContainer, true);
  assert.equal(missingSyrup.configured, false);
  assert.equal(missingSyrup.source, 'missing');
  assert.equal(missingSyrup.packSize, null);
  assert.equal(missingSyrup.packUnit, 'ml');

  // 6. Countable tablets are not multi-dose containers
  const tabletCfg = resolveContainerConfig({
    name: 'Paracetamol',
    form_strength: '500mg',
    unit: 'tablets',
    category: 'Fever & Pain',
  });
  assert.equal(tabletCfg.isContainer, false);
});

test('applyOpenContainerDispense tracks open ml/uses and deducts whole bottles only at threshold', () => {
  // 1. Opening bottle 1 of 5 for 5ml dose -> 0 bottles deducted, 55/60 ml left
  const firstDose = applyOpenContainerDispense({
    currentStock: 5,
    openRemaining: 0,
    packSize: 60,
    dispenseAmount: 5,
  });
  assert.equal(firstDose.containersDeducted, 0);
  assert.equal(firstDose.nextStock, 5);
  assert.equal(firstDose.nextOpenRemaining, 55);
  assert.equal(firstDose.openedNewContainer, true);
  assert.equal(firstDose.finishedCurrentContainer, false);
  assert.equal(firstDose.shortfall, 0);

  // 2. Subsequent 10ml dose from open bottle -> 0 bottles deducted, 45/60 ml left
  const secondDose = applyOpenContainerDispense({
    currentStock: 5,
    openRemaining: 55,
    packSize: 60,
    dispenseAmount: 10,
  });
  assert.equal(secondDose.containersDeducted, 0);
  assert.equal(secondDose.nextStock, 5);
  assert.equal(secondDose.nextOpenRemaining, 45);
  assert.equal(secondDose.openedNewContainer, false);

  // 3. Exact final 5ml finishes open bottle -> 1 whole bottle deducted, open resets to 0
  const finishDose = applyOpenContainerDispense({
    currentStock: 5,
    openRemaining: 5,
    packSize: 60,
    dispenseAmount: 5,
  });
  assert.equal(finishDose.containersDeducted, 1);
  assert.equal(finishDose.nextStock, 4);
  assert.equal(finishDose.nextOpenRemaining, 0);
  assert.equal(finishDose.finishedCurrentContainer, true);

  // 4. Bulk visit rollover across multiple bottles:
  // 5 bottles (1 open with 15ml + 4 sealed x 60ml = 255ml total), dispensing 140ml (28 x 5ml):
  // Finishes open 15ml (-1) + 2 full 60ml bottles (-2) + 5ml from 4th bottle -> 3 bottles deducted, 2 left, 55ml open
  const bulkRollover = applyOpenContainerDispense({
    currentStock: 5,
    openRemaining: 15,
    packSize: 60,
    dispenseAmount: 140,
  });
  assert.equal(bulkRollover.containersDeducted, 3);
  assert.equal(bulkRollover.nextStock, 2);
  assert.equal(bulkRollover.nextOpenRemaining, 55);
  assert.equal(bulkRollover.effectiveDispensed, 140);
  assert.equal(bulkRollover.shortfall, 0);

  // 5. Shortfall clamping when dispense exceeds total available stock
  const shortfallRes = applyOpenContainerDispense({
    currentStock: 1,
    openRemaining: 10,
    packSize: 60,
    dispenseAmount: 25,
  });
  assert.equal(shortfallRes.containersDeducted, 1);
  assert.equal(shortfallRes.nextStock, 0);
  assert.equal(shortfallRes.nextOpenRemaining, 0);
  assert.equal(shortfallRes.effectiveDispensed, 10);
  assert.equal(shortfallRes.shortfall, 15);
});

test('applyOpenContainerDispense handles cream/lotion Mark Finished override without double-deducting', () => {
  // 1. Cream tube has 14/20 uses left, nurse applies 1 use and ticks "Mark tube finished (-1)"
  const finishEarly = applyOpenContainerDispense({
    currentStock: 3,
    openRemaining: 14,
    packSize: 20,
    dispenseAmount: 1,
    markFinished: true,
  });
  assert.equal(finishEarly.containersDeducted, 1);
  assert.equal(finishEarly.nextStock, 2);
  assert.equal(finishEarly.nextOpenRemaining, 0);
  assert.equal(finishEarly.finishedCurrentContainer, true);

  // 2. Last 1 use already finishes the tube; ticking markFinished must NOT double-deduct 2 tubes
  const noDoubleDeduct = applyOpenContainerDispense({
    currentStock: 3,
    openRemaining: 1,
    packSize: 20,
    dispenseAmount: 1,
    markFinished: true,
  });
  assert.equal(noDoubleDeduct.containersDeducted, 1);
  assert.equal(noDoubleDeduct.nextStock, 2);
  assert.equal(noDoubleDeduct.nextOpenRemaining, 0);

  // 3. 0 dose with markFinished=false leaves open container untouched
  const zeroNoOp = applyOpenContainerDispense({
    currentStock: 3,
    openRemaining: 14,
    packSize: 20,
    dispenseAmount: 0,
    markFinished: false,
  });
  assert.equal(zeroNoOp.containersDeducted, 0);
  assert.equal(zeroNoOp.nextStock, 3);
  assert.equal(zeroNoOp.nextOpenRemaining, 14);

  // 4. 0 dose with markFinished=true closes the container (-1)
  const zeroFinish = applyOpenContainerDispense({
    currentStock: 3,
    openRemaining: 14,
    packSize: 20,
    dispenseAmount: 0,
    markFinished: true,
  });
  assert.equal(zeroFinish.containersDeducted, 1);
  assert.equal(zeroFinish.nextStock, 2);
  assert.equal(zeroFinish.nextOpenRemaining, 0);
});

test('convertDoseToPackUnit and getOpenContainerQuickChips produce expected clinical conversions', () => {
  assert.equal(convertDoseToPackUnit(5, 'ml', 'ml'), 5);
  assert.equal(convertDoseToPackUnit(20, 'drops', 'ml'), 1);
  assert.equal(convertDoseToPackUnit(1, 'ml', 'drops'), 20);
  assert.equal(convertDoseToPackUnit(1, 'g', 'uses'), 2);

  const mlChips = getOpenContainerQuickChips('ml');
  assert.deepEqual(
    mlChips.map((c) => c.label),
    ['0', '2.5 ml', '5 ml', '7.5 ml', '10 ml']
  );

  const useChips = getOpenContainerQuickChips('uses');
  assert.deepEqual(
    useChips.map((c) => c.label),
    ['0', '1 use', '2 uses', '3 uses']
  );
});

test('normalizeSheetSyncPayload preserves local open-container fields when older Sheets omit those columns', () => {
  const existingDb: NurseDatabase = {
    students: [],
    visits: [],
    measurements: [],
    healthProfiles: [],
    medicines: [
      {
        medicine_id: 'MED-1',
        name: 'Paracetamol Suspension',
        category: 'Fever & Pain',
        form_strength: '125mg/5ml',
        unit: 'bottles',
        batch_number: '',
        expiry_date: '',
        current_stock: 5,
        min_stock_alert: 2,
        pack_size: 60,
        pack_unit: 'ml',
        open_remaining: 45,
        updated_at: '2026-11-30T10:00:00Z',
      },
    ],
    items: [],
    stockTransactions: [],
    bills: [],
    settings: {
      school_hours_start: '08:00',
      school_hours_end: '15:00',
    },
  };

  // Legacy Google Sheet row (no pack_size, pack_unit, or open_remaining columns)
  const mergedLegacy = normalizeSheetSyncPayload(
    {
      medicines: [
        {
          medicine_id: 'MED-1',
          name: 'Paracetamol Suspension',
          category: 'Fever & Pain',
          form_strength: '125mg/5ml',
          unit: 'bottles',
          batch_number: '',
          expiry_date: '',
          current_stock: 5,
          min_stock_alert: 2,
          updated_at: '2026-11-30T11:00:00Z',
        },
      ],
    },
    existingDb
  );
  assert.ok(mergedLegacy.medicines && mergedLegacy.medicines.length === 1);
  assert.equal(mergedLegacy.medicines[0].pack_size, 60);
  assert.equal(mergedLegacy.medicines[0].pack_unit, 'ml');
  assert.equal(mergedLegacy.medicines[0].open_remaining, 45);

  // Updated Google Sheet row (explicitly carries new columns, including stringified sheet cells)
  const mergedUpdated = normalizeSheetSyncPayload(
    {
      medicines: [
        {
          medicine_id: 'MED-1',
          name: 'Paracetamol Suspension',
          category: 'Fever & Pain',
          form_strength: '125mg/5ml',
          unit: 'bottles',
          batch_number: '',
          expiry_date: '',
          current_stock: 4,
          min_stock_alert: 2,
          pack_size: '100' as unknown as number,
          pack_unit: 'ml',
          open_remaining: '80' as unknown as number,
          updated_at: '2026-11-30T12:00:00Z',
        },
      ],
    },
    existingDb
  );
  assert.ok(mergedUpdated.medicines && mergedUpdated.medicines.length === 1);
  assert.equal(mergedUpdated.medicines[0].current_stock, 4);
  assert.equal(mergedUpdated.medicines[0].pack_size, 100);
  assert.equal(mergedUpdated.medicines[0].pack_unit, 'ml');
  assert.equal(mergedUpdated.medicines[0].open_remaining, 80);
});


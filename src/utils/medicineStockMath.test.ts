import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseContainerPackSize,
  classifyMedicineStockKind,
  computeSmartStockDeduction,
  roundStockQty,
} from './medicineStockMath.ts';
import { parseFractionalQuantity } from './nurseLogic.ts';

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
  assert.equal(classifyMedicineStockKind({ name: 'Paracetamol', form_strength: '500mg', unit: 'tablets', category: 'Fever & Pain' }), 'countable');
  assert.equal(tablet.kind, 'countable');
  assert.equal(tablet.qty, 0.5);

  // parseFractionalQuantity & roundStockQty retain 3-decimal precision without losing 0.083 / 0.033 / 0.005
  assert.equal(parseFractionalQuantity('0.083'), 0.083);
  assert.equal(parseFractionalQuantity('0.033'), 0.033);
  assert.equal(parseFractionalQuantity('0.005'), 0.005);
  assert.equal(roundStockQty(4 - 0.05), 3.95);
  assert.equal(roundStockQty(3 - 0.033), 2.967);
});

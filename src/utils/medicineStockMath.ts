import {
  parseFractionalQuantity,
  type ContainerPackUnit,
  type MedicineInventoryRecord,
} from './nurseLogic.ts';

export type MedicineStockKind = 'countable' | 'direct_measure' | 'container';

export interface ContainerPackSize {
  amount: number;
  unit: 'ml' | 'g';
}

export interface StockQuickChip {
  label: string;
  qty: string;
  dose?: string;
  unit?: string;
  title: string;
}

export interface ResolvedContainerConfig {
  isContainer: boolean;
  subtype: 'liquid' | 'topical' | 'drops';
  configured: boolean;
  source: 'saved' | 'parsed' | 'missing';
  packSize: number | null;
  packUnit: ContainerPackUnit;
  detectedLabel?: string;
  suggestedPacks: Array<{ label: string; size: number; unit: ContainerPackUnit }>;
}

export interface OpenContainerDispenseInput {
  currentStock: number;
  openRemaining?: number;
  packSize: number;
  dispenseAmount: number;
  markFinished?: boolean;
}

export interface OpenContainerDispenseResult {
  containersDeducted: number;
  nextStock: number;
  nextOpenRemaining: number;
  openedNewContainer: boolean;
  finishedCurrentContainer: boolean;
  effectiveDispensed: number;
  shortfall: number;
}

export interface SmartStockDeductionResult {
  qty: number;
  qtyString: string;
  kind: MedicineStockKind;
  packSize: ContainerPackSize | null;
  recommendedDosage: string;
  recommendedDosageUnit: string;
  isEstimatedContainer: boolean;
  explanation: string;
  quickChips: StockQuickChip[];
}

export function isValidPackUnit(raw: unknown): raw is ContainerPackUnit {
  return raw === 'ml' || raw === 'uses' || raw === 'g' || raw === 'drops';
}

export function roundStockQty(val: number): number {
  if (!Number.isFinite(val) || val <= 0) return 0;
  return Math.max(0, Number(val.toFixed(3)));
}

export function formatStockQty(val: number): string {
  const rounded = roundStockQty(val);
  return String(rounded);
}

export function getContainerWord(unit: string | undefined | null, plural = false): string {
  const u = String(unit || '').trim().toLowerCase();
  if (/tube/.test(u)) return plural ? 'tubes' : 'tube';
  if (/vial/.test(u)) return plural ? 'vials' : 'vial';
  if (/jar/.test(u)) return plural ? 'jars' : 'jar';
  if (/spray/.test(u)) return plural ? 'sprays' : 'spray';
  if (/inhaler/.test(u)) return plural ? 'inhalers' : 'inhaler';
  if (/bottle/.test(u)) return plural ? 'bottles' : 'bottle';
  return plural ? 'containers' : 'container';
}

export function formatPackUnitLabel(unit: ContainerPackUnit, amount?: number): string {
  if (unit === 'uses') return amount === 1 ? 'use' : 'uses';
  if (unit === 'drops') return amount === 1 ? 'drop' : 'drops';
  return unit;
}

export function isCountableMedicineUnit(unitStr: string | undefined | null): boolean {
  return /\b(?:tab|tabs|tablet|tablets|cap|caps|capsule|capsules|pill|pills|sachet|sachets|strip|strips|pcs|piece|pieces)\b/i.test(
    String(unitStr || '')
  );
}

export function inferDosageUnitFromInventory(
  unitStr: string | undefined | null,
  nameOrForm?: string | undefined | null
): string | null {
  const combined = `${String(unitStr || '')} ${String(nameOrForm || '')}`.trim().toLowerCase();
  if (!combined) return null;
  const u = String(unitStr || '').trim().toLowerCase();
  if (/sachet|pouch|packet/.test(u) || /sachet|pouch|packet/.test(combined)) return 'sachet';
  if (/tab|cap|pill/.test(u)) return 'tablet';
  if (/drop/.test(u) || /\bdrops?\b/.test(combined)) return 'drops';
  if (
    /oint|cream|gel|tube|apply|topical|lotion/.test(u) ||
    /oint|cream|gel|lotion|povidone|burnol|soframycin|calamine|betadine|moov|volini/.test(combined)
  ) {
    if (!/antacid|digene|oral|syrup|suspension/.test(combined)) return 'application';
  }
  if (/ml|syrup|susp|liquid|bottle|toniq|tonic|elixir/.test(u) || /\bsyrup\b|\bsuspension\b|\belixir\b/.test(combined)) {
    return 'ml';
  }
  if (/mg/.test(u)) return 'mg';
  if (/\b(?:gram|grams|gm|gms|g)\b/.test(u)) return 'g';
  return null;
}

/**
 * Parses total bottle/tube/vial volume or weight (e.g. `100 ml`, `60ml`, `15 g`, `20gm`)
 * while ignoring per-dose concentration fractions like `125mg/5ml` or `100mg / 5 ml`.
 */
export function parseContainerPackSize(
  med: Pick<MedicineInventoryRecord, 'name' | 'form_strength' | 'unit' | 'notes'>
): ContainerPackSize | null {
  const sources = [med.form_strength, med.name, med.unit, med.notes];
  for (const raw of sources) {
    const cleaned = String(raw || '')
      // Strip per-dose denominator concentrations such as "125mg/5ml" or "20mg / 5 ml"
      .replace(/\/\s*\d+(?:\.\d+)?\s*(?:ml|milliliters?|g|gm|gms|grams?|l|ltr)\b/gi, ' ')
      .trim();
    if (!cleaned) continue;

    // Match liters first (e.g. "1 L", "0.5 ltr")
    const literMatch = cleaned.match(/\b(\d+(?:\.\d+)?)\s*(?:ltr|litre|litres|liter|liters|l)\b/i);
    if (literMatch) {
      const liters = Number(literMatch[1]);
      if (Number.isFinite(liters) && liters > 0 && liters <= 10) {
        return { amount: roundStockQty(liters * 1000), unit: 'ml' };
      }
    }

    // Match milliliters (e.g. "100ml", "60 ml")
    const mlMatch = cleaned.match(/\b(\d+(?:\.\d+)?)\s*(?:ml|milliliters?|millilitres?)\b/i);
    if (mlMatch) {
      const ml = Number(mlMatch[1]);
      if (Number.isFinite(ml) && ml > 0 && ml <= 10000) {
        return { amount: roundStockQty(ml), unit: 'ml' };
      }
    }

    // Match grams (e.g. "15g", "20 gm", "30 grams")
    const gMatch = cleaned.match(/\b(\d+(?:\.\d+)?)\s*(?:gms|grams|gram|gm|g)\b/i);
    if (gMatch) {
      const g = Number(gMatch[1]);
      if (Number.isFinite(g) && g > 0 && g <= 5000) {
        return { amount: roundStockQty(g), unit: 'g' };
      }
    }
  }
  return null;
}

export function classifyMedicineStockKind(
  med: Pick<MedicineInventoryRecord, 'name' | 'form_strength' | 'unit' | 'category'>
): MedicineStockKind {
  const unitLower = String(med.unit || '').trim().toLowerCase();
  if (isCountableMedicineUnit(unitLower)) {
    return 'countable';
  }
  if (
    /\b(?:ml|milliliter|milliliters|millilitre|millilitres|g|gm|gms|gram|grams|drop|drops|puff|puffs|application|applications|dose|doses)\b/i.test(
      unitLower
    )
  ) {
    return 'direct_measure';
  }
  if (
    /\b(?:bottle|bottles|tube|tubes|vial|vials|jar|jars|canister|canisters|inhaler|inhalers|spray|sprays|pack|packs)\b/i.test(
      unitLower
    )
  ) {
    return 'container';
  }
  const combined = `${med.name || ''} ${med.form_strength || ''} ${med.category || ''}`.toLowerCase();
  if (/syrup|suspension|elixir|lotion|cream|ointment|gel|drops|topical|spray/.test(combined)) {
    return 'container';
  }
  return 'countable';
}

export function getContainerSubtype(
  med: Pick<MedicineInventoryRecord, 'name' | 'form_strength' | 'unit' | 'category'>,
  dosageUnit = ''
): 'drops' | 'topical' | 'liquid' {
  const combined = `${med.name || ''} ${med.form_strength || ''} ${med.unit || ''} ${med.category || ''}`.toLowerCase();
  const du = dosageUnit.trim().toLowerCase();
  if (du === 'drops' || /drop|ophthalmic|otic/.test(combined)) {
    return 'drops';
  }
  if (
    du === 'application' ||
    ((/tube|oint|cream|gel|lotion|topical|burnol|povidone|betadine|soframycin|calamine|moov|volini/.test(combined)) &&
      !/antacid|digene|syrup|suspension|elixir|oral/.test(combined))
  ) {
    return 'topical';
  }
  return 'liquid';
}

/**
 * Resolves the threshold-based open-container capacity for a multi-dose medicine
 * (bottles, tubes, vials). Uses explicitly saved `pack_size` first, then auto-reads
 * from `form_strength` / `name` / `notes`, or marks `configured: false` so the UI can
 * prompt the nurse once on visit.
 */
export function resolveContainerConfig(
  med: Pick<
    MedicineInventoryRecord,
    'name' | 'form_strength' | 'unit' | 'category' | 'notes' | 'pack_size' | 'pack_unit'
  >
): ResolvedContainerConfig {
  const kind = classifyMedicineStockKind(med);
  const inferredUnit = inferDosageUnitFromInventory(med.unit, `${med.name} ${med.form_strength || ''}`) || '';
  const subtype = getContainerSubtype(med, inferredUnit);

  const suggestedPacks: Array<{ label: string; size: number; unit: ContainerPackUnit }> =
    subtype === 'topical'
      ? [
          { label: '15 uses', size: 15, unit: 'uses' },
          { label: '20 uses', size: 20, unit: 'uses' },
          { label: '30 uses', size: 30, unit: 'uses' },
          { label: '50 uses', size: 50, unit: 'uses' },
        ]
      : subtype === 'drops'
        ? [
            { label: '100 drops (5ml)', size: 100, unit: 'drops' },
            { label: '200 drops (10ml)', size: 200, unit: 'drops' },
            { label: '300 drops (15ml)', size: 300, unit: 'drops' },
          ]
        : [
            { label: '60 ml', size: 60, unit: 'ml' },
            { label: '100 ml', size: 100, unit: 'ml' },
            { label: '150 ml', size: 150, unit: 'ml' },
            { label: '200 ml', size: 200, unit: 'ml' },
          ];

  if (kind !== 'container') {
    return {
      isContainer: false,
      subtype,
      configured: false,
      source: 'missing',
      packSize: null,
      packUnit: 'ml',
      suggestedPacks,
    };
  }

  // 1. Explicitly saved container capacity on the medicine record
  if (
    typeof med.pack_size === 'number' &&
    Number.isFinite(med.pack_size) &&
    med.pack_size > 0
  ) {
    const unit: ContainerPackUnit = isValidPackUnit(med.pack_unit)
      ? med.pack_unit
      : subtype === 'topical'
        ? 'uses'
        : subtype === 'drops'
          ? 'drops'
          : 'ml';
    return {
      isContainer: true,
      subtype,
      configured: true,
      source: 'saved',
      packSize: roundStockQty(med.pack_size),
      packUnit: unit,
      detectedLabel: `${roundStockQty(med.pack_size)} ${formatPackUnitLabel(unit, med.pack_size)}`,
      suggestedPacks,
    };
  }

  // 2. Auto-detect capacity from Form & Strength / Name / Notes
  const parsed = parseContainerPackSize(med);
  if (parsed && parsed.amount > 0) {
    if (subtype === 'topical') {
      // Convert cream/ointment grams (~0.5g per FTU) or lotion ml (~5ml per application) into estimated uses
      const estUses =
        parsed.unit === 'g'
          ? Math.max(5, Math.round(parsed.amount / 0.5))
          : Math.max(5, Math.round(parsed.amount / 5));
      return {
        isContainer: true,
        subtype,
        configured: true,
        source: 'parsed',
        packSize: estUses,
        packUnit: 'uses',
        detectedLabel: `${parsed.amount}${parsed.unit} (~${estUses} uses)`,
        suggestedPacks,
      };
    }

    if (subtype === 'drops' && parsed.unit === 'ml') {
      const estDrops = Math.max(20, Math.round(parsed.amount * 20));
      return {
        isContainer: true,
        subtype,
        configured: true,
        source: 'parsed',
        packSize: estDrops,
        packUnit: 'drops',
        detectedLabel: `${parsed.amount}ml (~${estDrops} drops)`,
        suggestedPacks,
      };
    }

    return {
      isContainer: true,
      subtype,
      configured: true,
      source: 'parsed',
      packSize: parsed.amount,
      packUnit: parsed.unit,
      detectedLabel: `${parsed.amount} ${parsed.unit}`,
      suggestedPacks,
    };
  }

  // 3. No capacity saved or parseable -> prompt once on visit
  return {
    isContainer: true,
    subtype,
    configured: false,
    source: 'missing',
    packSize: null,
    packUnit: subtype === 'topical' ? 'uses' : subtype === 'drops' ? 'drops' : 'ml',
    suggestedPacks,
  };
}

/**
 * Converts a clinical dose + dosage unit into the open container's tracking unit.
 */
export function convertDoseToPackUnit(
  doseVal: number,
  doseUnit: string,
  packUnit: ContainerPackUnit
): number {
  if (!Number.isFinite(doseVal) || doseVal <= 0) return 0;
  const du = doseUnit.trim().toLowerCase();
  if (packUnit === 'ml') {
    if (du === 'drops') return roundStockQty(doseVal * 0.05);
    if (du === 'application') return roundStockQty(doseVal * 5);
    return roundStockQty(doseVal);
  }
  if (packUnit === 'uses') {
    if (du === 'g') return roundStockQty(doseVal / 0.5);
    if (du === 'ml') return roundStockQty(doseVal / 5);
    return roundStockQty(doseVal);
  }
  if (packUnit === 'g') {
    if (du === 'application') return roundStockQty(doseVal * 0.5);
    if (du === 'mg') return roundStockQty(doseVal / 1000);
    return roundStockQty(doseVal);
  }
  // packUnit === 'drops'
  if (du === 'ml') return roundStockQty(doseVal * 20);
  return roundStockQty(doseVal);
}

/**
 * Returns default quick-tap dose chips for threshold open-container dispensing.
 */
export function getOpenContainerQuickChips(
  packUnit: ContainerPackUnit
): StockQuickChip[] {
  if (packUnit === 'uses') {
    return [
      { label: '0', qty: '0', title: 'Record medicine without deducting from open container' },
      { label: '1 use', qty: '1', dose: '1', unit: 'application', title: '1 topical application' },
      { label: '2 uses', qty: '2', dose: '2', unit: 'application', title: '2 topical applications' },
      { label: '3 uses', qty: '3', dose: '3', unit: 'application', title: '3 topical applications' },
    ];
  }
  if (packUnit === 'drops') {
    return [
      { label: '0', qty: '0', title: 'Record medicine without deducting from open container' },
      { label: '1 drop', qty: '1', dose: '1', unit: 'drops', title: '1 drop' },
      { label: '2 drops', qty: '2', dose: '2', unit: 'drops', title: '2 drops' },
      { label: '4 drops', qty: '4', dose: '4', unit: 'drops', title: '4 drops' },
    ];
  }
  if (packUnit === 'g') {
    return [
      { label: '0', qty: '0', title: 'Record medicine without deducting from open container' },
      { label: '0.5 g', qty: '0.5', dose: '0.5', unit: 'g', title: '0.5 g' },
      { label: '1 g', qty: '1', dose: '1', unit: 'g', title: '1 g' },
      { label: '2 g', qty: '2', dose: '2', unit: 'g', title: '2 g' },
    ];
  }
  // ml
  return [
    { label: '0', qty: '0', title: 'Record medicine without deducting from open bottle' },
    { label: '2.5 ml', qty: '2.5', dose: '2.5', unit: 'ml', title: '2.5 ml' },
    { label: '5 ml', qty: '5', dose: '5', unit: 'ml', title: '5 ml' },
    { label: '7.5 ml', qty: '7.5', dose: '7.5', unit: 'ml', title: '7.5 ml' },
    { label: '10 ml', qty: '10', dose: '10', unit: 'ml', title: '10 ml' },
  ];
}

export function getDefaultOpenContainerDose(packUnit: ContainerPackUnit): {
  amount: string;
  dosageUnit: string;
} {
  if (packUnit === 'uses') return { amount: '1', dosageUnit: 'application' };
  if (packUnit === 'drops') return { amount: '2', dosageUnit: 'drops' };
  if (packUnit === 'g') return { amount: '1', dosageUnit: 'g' };
  return { amount: '5', dosageUnit: 'ml' };
}

/**
 * Pure, authoritative threshold-based open-container rollover engine.
 * Deducts administered volume/uses from `openRemaining` first, opening a new container
 * from `currentStock` when needed, and decrements whole `currentStock` only when an open
 * container actually empties (or when `markFinished` is explicitly requested).
 */
export function applyOpenContainerDispense(
  input: OpenContainerDispenseInput
): OpenContainerDispenseResult {
  const safeStock = Math.max(0, roundStockQty(input.currentStock));
  const safePack = Math.max(0, roundStockQty(input.packSize));
  const safeOpen =
    safePack > 0 ? Math.max(0, Math.min(safePack, roundStockQty(input.openRemaining ?? 0))) : 0;
  const safeDispense = Math.max(0, roundStockQty(input.dispenseAmount));
  const markFinished = Boolean(input.markFinished);

  if (safeStock <= 0 || safePack <= 0) {
    return {
      containersDeducted: 0,
      nextStock: safeStock,
      nextOpenRemaining: safeStock <= 0 ? 0 : safeOpen,
      openedNewContainer: false,
      finishedCurrentContainer: false,
      effectiveDispensed: 0,
      shortfall: safeDispense,
    };
  }

  // Case 1: Nurse only marked the current container finished (0 dose entered)
  if (safeDispense <= 0) {
    if (markFinished) {
      const deducted = Math.min(1, safeStock);
      return {
        containersDeducted: deducted,
        nextStock: Math.max(0, roundStockQty(safeStock - deducted)),
        nextOpenRemaining: 0,
        openedNewContainer: false,
        finishedCurrentContainer: deducted > 0,
        effectiveDispensed: 0,
        shortfall: 0,
      };
    }
    return {
      containersDeducted: 0,
      nextStock: safeStock,
      nextOpenRemaining: safeOpen,
      openedNewContainer: false,
      finishedCurrentContainer: false,
      effectiveDispensed: 0,
      shortfall: 0,
    };
  }

  let stockLeft = safeStock;
  let openLeft = safeOpen;
  let remainingToDispense = safeDispense;
  let containersDeducted = 0;
  let openedNewContainer = false;
  let effectiveDispensed = 0;

  if (openLeft <= 0 && stockLeft > 0) {
    openLeft = safePack;
    openedNewContainer = true;
  }

  // Guard iteration ceiling in case of extreme inputs (max 1000 containers per single call)
  let guard = 0;
  while (remainingToDispense > 0 && stockLeft > 0 && guard < 1000) {
    guard++;
    if (remainingToDispense < openLeft) {
      openLeft = roundStockQty(openLeft - remainingToDispense);
      effectiveDispensed = roundStockQty(effectiveDispensed + remainingToDispense);
      remainingToDispense = 0;
    } else {
      // Finishes the currently open container
      effectiveDispensed = roundStockQty(effectiveDispensed + openLeft);
      remainingToDispense = roundStockQty(remainingToDispense - openLeft);
      const deduct = Math.min(1, stockLeft);
      containersDeducted = roundStockQty(containersDeducted + deduct);
      stockLeft = Math.max(0, roundStockQty(stockLeft - deduct));
      openLeft = 0;
      if (remainingToDispense > 0 && stockLeft > 0) {
        openLeft = safePack;
        openedNewContainer = true;
      }
    }
  }

  // If nurse explicitly checked "Mark bottle/tube finished" AND a container is still open,
  // finish it now (never double-deducting if the dose above already emptied it).
  if (markFinished && openLeft > 0 && stockLeft > 0) {
    const extra = Math.min(1, stockLeft);
    containersDeducted = roundStockQty(containersDeducted + extra);
    stockLeft = Math.max(0, roundStockQty(stockLeft - extra));
    openLeft = 0;
  }

  return {
    containersDeducted,
    nextStock: stockLeft,
    nextOpenRemaining: stockLeft <= 0 ? 0 : openLeft,
    openedNewContainer,
    finishedCurrentContainer: containersDeducted > 0,
    effectiveDispensed,
    shortfall: remainingToDispense,
  };
}

function computeFractionForContainerDose(params: {
  doseVal: number;
  doseUnit: string;
  packSize: ContainerPackSize | null;
  subtype: 'drops' | 'topical' | 'liquid';
  medUnit: string;
}): { qty: number; assumedSizeLabel?: string; isEstimated: boolean } {
  const { doseVal, doseUnit, packSize, subtype, medUnit } = params;
  const du = doseUnit.trim().toLowerCase();
  const safeDose = Math.max(0.1, Math.min(1000, doseVal));

  // Explicit container pack size known (e.g. 60ml bottle, 100ml bottle, 15g tube)
  if (packSize && packSize.amount > 0) {
    let doseInPackUnit = safeDose;
    if (packSize.unit === 'ml') {
      if (du === 'drops') {
        // Standard medical dropper calibration: ~20 drops = 1 ml (1 drop = 0.05 ml)
        doseInPackUnit = safeDose * 0.05;
      } else if (du === 'application') {
        // Topical lotion measured in ml bottle: ~5 ml per application
        doseInPackUnit = safeDose * 5;
      } else {
        doseInPackUnit = safeDose; // ml
      }
    } else {
      // packSize.unit === 'g' (cream/ointment/gel tube)
      if (du === 'application') {
        // 1 Fingertip Unit (FTU) of ointment/cream ≈ 0.5 g
        doseInPackUnit = safeDose * 0.5;
      } else if (du === 'mg') {
        doseInPackUnit = safeDose / 1000;
      } else {
        doseInPackUnit = safeDose; // grams
      }
    }
    const rawRatio = doseInPackUnit / packSize.amount;
    const clamped = Math.min(100, Math.max(0.005, roundStockQty(rawRatio)));
    return { qty: clamped, isEstimated: false };
  }

  // Fallback when bottle/tube capacity is NOT listed in Form & Strength:
  // Never deduct 1 whole bottle/tube for a single dose! Use standard infirmary pack estimates.
  const isTube = /tube/i.test(medUnit);
  if (subtype === 'drops') {
    // Typical 10ml eye/ear drop bottle (~200 drops -> 0.005 per drop, 0.01 for 2 drops)
    const mlPerDose = du === 'ml' ? safeDose : safeDose * 0.05;
    const qty = Math.min(100, Math.max(0.005, roundStockQty(mlPerDose / 10)));
    return { qty, assumedSizeLabel: '10ml bottle', isEstimated: true };
  }
  if (subtype === 'topical' || isTube) {
    // Typical 15g-20g tube / 100ml lotion bottle (~20 applications per container -> 0.05 per application)
    let ratio: number;
    if (du === 'g') {
      ratio = safeDose / 20;
    } else if (du === 'ml') {
      ratio = safeDose / 100;
    } else {
      // 'application'
      ratio = safeDose * 0.05;
    }
    const qty = Math.min(100, Math.max(0.01, roundStockQty(ratio)));
    return {
      qty,
      assumedSizeLabel: isTube ? '~20 uses/tube' : '~20 uses/bottle',
      isEstimated: true,
    };
  }
  // Liquid syrup/suspension without explicit bottle ml: assume standard 100ml bottle (5ml = 0.05 bottle)
  const mlEquivalent = du === 'drops' ? safeDose * 0.05 : safeDose;
  const qty = Math.min(100, Math.max(0.005, roundStockQty(mlEquivalent / 100)));
  return { qty, assumedSizeLabel: '100ml bottle', isEstimated: true };
}

/**
 * Computes smart unit-aware stock deduction quantity, recommended dose, contextual quick chips,
 * and a concise human-readable explanation for syrups, lotions, creams, drops, and tablets.
 */
export function computeSmartStockDeduction(params: {
  medicine: Pick<MedicineInventoryRecord, 'name' | 'form_strength' | 'unit' | 'category' | 'notes'>;
  dosage: string;
  dosageUnit: string;
}): SmartStockDeductionResult {
  const { medicine, dosage, dosageUnit } = params;
  const kind = classifyMedicineStockKind(medicine);
  const packSize = parseContainerPackSize(medicine);
  const inferredUnit =
    inferDosageUnitFromInventory(medicine.unit, `${medicine.name} ${medicine.form_strength || ''}`) ||
    dosageUnit ||
    'tablet';

  const effectiveUnit = (dosageUnit || inferredUnit || 'tablet').trim();
  const parsedDose = parseFractionalQuantity(dosage);

  if (kind === 'countable') {
    const qty = parsedDose !== null && parsedDose > 0 && parsedDose <= 100 ? roundStockQty(parsedDose) : 1;
    return {
      qty,
      qtyString: formatStockQty(qty),
      kind,
      packSize,
      recommendedDosage: dosage.trim() ? dosage : '1',
      recommendedDosageUnit: inferredUnit === 'sachet' ? 'sachet' : 'tablet',
      isEstimatedContainer: false,
      explanation: '',
      quickChips: [
        { label: '¼', qty: '0.25', dose: '1/4', unit: inferredUnit, title: `Deduct 0.25 ${medicine.unit}` },
        { label: '½', qty: '0.5', dose: '1/2', unit: inferredUnit, title: `Deduct 0.5 ${medicine.unit}` },
        { label: '1', qty: '1', dose: '1', unit: inferredUnit, title: `Deduct 1 ${medicine.unit}` },
        { label: '2', qty: '2', dose: '2', unit: inferredUnit, title: `Deduct 2 ${medicine.unit}` },
      ],
    };
  }

  if (kind === 'direct_measure') {
    const invUnitLower = String(medicine.unit || '').trim().toLowerCase();
    const isDrops = /drop/.test(invUnitLower) || effectiveUnit === 'drops';
    const isGrams = /\b(?:g|gm|gms|gram|grams)\b/.test(invUnitLower) || effectiveUnit === 'g';

    const defaultDoseStr = isDrops ? '2' : isGrams ? '1' : '5';
    const effectiveDose = parsedDose !== null && parsedDose > 0 && parsedDose <= 500 ? parsedDose : Number(defaultDoseStr);

    let qty = effectiveDose;
    if (/ml/.test(invUnitLower) && effectiveUnit === 'drops') {
      qty = roundStockQty(effectiveDose * 0.05);
    } else if (/\b(?:g|gm|gms|gram|grams)\b/.test(invUnitLower) && effectiveUnit === 'application') {
      qty = roundStockQty(effectiveDose * 0.5);
    } else {
      qty = roundStockQty(effectiveDose);
    }

    const chips: StockQuickChip[] = isDrops
      ? [
          { label: '1 drop', qty: /ml/.test(invUnitLower) ? '0.05' : '1', dose: '1', unit: 'drops', title: '1 drop' },
          { label: '2 drops', qty: /ml/.test(invUnitLower) ? '0.1' : '2', dose: '2', unit: 'drops', title: '2 drops' },
          { label: '3 drops', qty: /ml/.test(invUnitLower) ? '0.15' : '3', dose: '3', unit: 'drops', title: '3 drops' },
          { label: '4 drops', qty: /ml/.test(invUnitLower) ? '0.2' : '4', dose: '4', unit: 'drops', title: '4 drops' },
        ]
      : isGrams
        ? [
            { label: '0.5 g', qty: '0.5', dose: '0.5', unit: 'g', title: '0.5 g' },
            { label: '1 g', qty: '1', dose: '1', unit: 'g', title: '1 g' },
            { label: '2 g', qty: '2', dose: '2', unit: 'g', title: '2 g' },
            { label: '5 g', qty: '5', dose: '5', unit: 'g', title: '5 g' },
          ]
        : [
            { label: '2.5 ml', qty: '2.5', dose: '2.5', unit: 'ml', title: '2.5 ml' },
            { label: '5 ml', qty: '5', dose: '5', unit: 'ml', title: '5 ml' },
            { label: '10 ml', qty: '10', dose: '10', unit: 'ml', title: '10 ml' },
            { label: '15 ml', qty: '15', dose: '15', unit: 'ml', title: '15 ml' },
          ];

    return {
      qty,
      qtyString: formatStockQty(qty),
      kind,
      packSize,
      recommendedDosage: dosage.trim() ? dosage : defaultDoseStr,
      recommendedDosageUnit: isDrops ? 'drops' : isGrams ? 'g' : 'ml',
      isEstimatedContainer: false,
      explanation: `Syncs directly with Dose (${qty} ${medicine.unit}).`,
      quickChips: chips,
    };
  }

  // Container kind: syrups, lotions, creams, ointments, eye drops in `bottles` / `tubes` / `vials`
  const subtype = getContainerSubtype(medicine, effectiveUnit);
  const defaultDoseStr = subtype === 'drops' ? '2' : subtype === 'topical' ? '1' : '5';
  const defaultUnitStr = subtype === 'drops' ? 'drops' : subtype === 'topical' ? 'application' : 'ml';
  const resolvedUnit = dosage.trim() ? effectiveUnit : defaultUnitStr;
  const resolvedDoseVal =
    parsedDose !== null && parsedDose > 0 && parsedDose <= 1000
      ? parsedDose
      : Number(defaultDoseStr);

  const calc = computeFractionForContainerDose({
    doseVal: resolvedDoseVal,
    doseUnit: resolvedUnit,
    packSize,
    subtype,
    medUnit: medicine.unit,
  });

  const q1 = computeFractionForContainerDose({
    doseVal: subtype === 'drops' ? 2 : subtype === 'topical' ? 1 : 5,
    doseUnit: defaultUnitStr,
    packSize,
    subtype,
    medUnit: medicine.unit,
  }).qty;
  const q2 = computeFractionForContainerDose({
    doseVal: subtype === 'drops' ? 4 : subtype === 'topical' ? 2 : 10,
    doseUnit: defaultUnitStr,
    packSize,
    subtype,
    medUnit: medicine.unit,
  }).qty;

  const doseLabel1 = subtype === 'drops' ? '2 drops' : subtype === 'topical' ? '1 Apply' : '5 ml';
  const doseVal1 = subtype === 'drops' ? '2' : subtype === 'topical' ? '1' : '5';
  const doseLabel2 = subtype === 'drops' ? '4 drops' : subtype === 'topical' ? '2 Apply' : '10 ml';
  const doseVal2 = subtype === 'drops' ? '4' : subtype === 'topical' ? '2' : '10';

  const quickChips: StockQuickChip[] = [
    {
      label: 'Open (0)',
      qty: '0',
      title: `Already opened ${medicine.unit} — record medicine on visit without deducting another ${medicine.unit}`,
    },
    {
      label: `${doseLabel1}`,
      qty: formatStockQty(q1),
      dose: doseVal1,
      unit: defaultUnitStr,
      title: `Deduct ${formatStockQty(q1)} ${medicine.unit} for ${doseLabel1}`,
    },
    {
      label: `${doseLabel2}`,
      qty: formatStockQty(q2),
      dose: doseVal2,
      unit: defaultUnitStr,
      title: `Deduct ${formatStockQty(q2)} ${medicine.unit} for ${doseLabel2}`,
    },
    {
      label: 'Whole (1)',
      qty: '1',
      title: `Deduct 1 full ${medicine.unit} (e.g., sealed ${medicine.unit} handed out)`,
    },
  ];

  const doseDisplay = `${dosage.trim() || defaultDoseStr} ${resolvedUnit === 'application' ? (resolvedDoseVal === 1 ? 'application' : 'applications') : resolvedUnit}`;
  const explanation = packSize
    ? `Auto-calculated: ${doseDisplay} of ${packSize.amount}${packSize.unit} = ${formatStockQty(calc.qty)} ${medicine.unit}`
    : `Estimated ${formatStockQty(calc.qty)} ${medicine.unit} for ${doseDisplay} (set e.g. '100ml' or '15g' in Inventory Form & Strength for exact math, or tap Open (0))`;

  return {
    qty: calc.qty,
    qtyString: formatStockQty(calc.qty),
    kind,
    packSize,
    recommendedDosage: dosage.trim() ? dosage : defaultDoseStr,
    recommendedDosageUnit: resolvedUnit,
    isEstimatedContainer: calc.isEstimated,
    explanation,
    quickChips,
  };
}

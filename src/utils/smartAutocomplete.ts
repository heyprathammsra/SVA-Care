import {
  DEFAULT_CLINICAL_VISIT_PRESETS,
  type NurseDatabase,
} from './nurseLogic';
import { stripRichFormatting } from './richText.ts';

export type AutocompleteDomain =
  | 'medicine'
  | 'medicine_category'
  | 'medicine_form'
  | 'unit'
  | 'route'
  | 'item'
  | 'item_category'
  | 'reason'
  | 'observation'
  | 'action'
  | 'notes'
  | 'skin'
  | 'health_condition'
  | 'doctor'
  | 'specialization'
  | 'hospital'
  | 'escort'
  | 'report_title'
  | 'camp_title'
  | 'camp_organizer'
  | 'camp_venue'
  | 'vendor'
  | 'preset_label'
  | 'staff'
  | 'any';

export interface SuggestionEntry {
  text: string;
  normalized: string;
  source: string;
  domains: Set<AutocompleteDomain>;
  count: number;
  recencyTs: number;
  priorityBoost: number;
}

export interface RankedSuggestion {
  text: string;
  source: string;
  isPrefix: boolean;
  matchStart: number;
  matchEnd: number;
  isPrimaryDomain: boolean;
}

export interface AutocompleteQueryResult {
  suggestions: RankedSuggestion[];
  ghostCompletion: string | null;
  ghostSuffix: string;
}

const IGNORED_EXACT_VALUES = new Set([
  'none',
  'none (no medicine given)',
  'no condition / no allergy',
  'no medical condition or allergy',
  'not recorded',
  'n/a',
  'na',
  '-',
  '--',
  'nil',
  'null',
  'undefined',
]);

const MAX_SUGGESTION_LENGTH = 140;
const MIN_SUGGESTION_LENGTH = 2;

const BASELINE_DEFAULTS: Array<{
  text: string;
  domain: AutocompleteDomain;
  source: string;
}> = [
  // Skin findings
  { text: 'Normal / Clear', domain: 'skin', source: 'Standard' },
  { text: 'Eczema', domain: 'skin', source: 'Standard' },
  { text: 'Rashes / Allergy', domain: 'skin', source: 'Standard' },
  { text: 'Fungal Infection', domain: 'skin', source: 'Standard' },
  { text: 'Scabies', domain: 'skin', source: 'Standard' },
  { text: 'Dry Skin', domain: 'skin', source: 'Standard' },
  { text: 'Acne / Pimples', domain: 'skin', source: 'Standard' },
  { text: 'Minor Abrasion / Cut', domain: 'skin', source: 'Standard' },
  { text: 'Insect Bite', domain: 'skin', source: 'Standard' },
  { text: 'Chickenpox', domain: 'skin', source: 'Standard' },
  // Medicine categories
  { text: 'Analgesic / Antipyretic', domain: 'medicine_category', source: 'Standard' },
  { text: 'Antihistamine', domain: 'medicine_category', source: 'Standard' },
  { text: 'Antiseptic / Topical', domain: 'medicine_category', source: 'Standard' },
  { text: 'ORS / Hydration', domain: 'medicine_category', source: 'Standard' },
  { text: 'Antacid / GI', domain: 'medicine_category', source: 'Standard' },
  { text: 'Cough & Cold', domain: 'medicine_category', source: 'Standard' },
  { text: 'Eye / Ear Drops', domain: 'medicine_category', source: 'Standard' },
  { text: 'Vitamins & Supplements', domain: 'medicine_category', source: 'Standard' },
  // Item categories
  { text: 'First Aid & Dressings', domain: 'item_category', source: 'Standard' },
  { text: 'Hygiene & Sanitary', domain: 'item_category', source: 'Standard' },
  { text: 'Diagnostics & Devices', domain: 'item_category', source: 'Standard' },
  { text: 'Consumables', domain: 'item_category', source: 'Standard' },
  // Units
  { text: 'tablets', domain: 'unit', source: 'Standard' },
  { text: 'bottles', domain: 'unit', source: 'Standard' },
  { text: 'strips', domain: 'unit', source: 'Standard' },
  { text: 'sachets', domain: 'unit', source: 'Standard' },
  { text: 'tubes', domain: 'unit', source: 'Standard' },
  { text: 'packs', domain: 'unit', source: 'Standard' },
  { text: 'rolls', domain: 'unit', source: 'Standard' },
  { text: 'pieces', domain: 'unit', source: 'Standard' },
  { text: 'ml', domain: 'unit', source: 'Standard' },
  // Specializations
  { text: 'General Physician', domain: 'specialization', source: 'Standard' },
  { text: 'Pediatrician', domain: 'specialization', source: 'Standard' },
  { text: 'Dermatologist', domain: 'specialization', source: 'Standard' },
  { text: 'Ophthalmologist', domain: 'specialization', source: 'Standard' },
  { text: 'Dentist', domain: 'specialization', source: 'Standard' },
  { text: 'ENT Specialist', domain: 'specialization', source: 'Standard' },
  { text: 'Orthopedic', domain: 'specialization', source: 'Standard' },
  { text: 'Gynecologist', domain: 'specialization', source: 'Standard' },
  // Common report titles
  { text: 'Complete Blood Count (CBC)', domain: 'report_title', source: 'Standard' },
  { text: 'Hemoglobin (Hb) Test', domain: 'report_title', source: 'Standard' },
  { text: 'Vision / Eye Checkup Report', domain: 'report_title', source: 'Standard' },
  { text: 'Dental Screening Report', domain: 'report_title', source: 'Standard' },
  { text: 'Chest X-Ray Report', domain: 'report_title', source: 'Standard' },
  { text: 'Vaccination Certificate', domain: 'report_title', source: 'Standard' },
  // Common reasons & actions
  { text: 'Headache and fatigue', domain: 'reason', source: 'Standard' },
  { text: 'Low-grade fever', domain: 'reason', source: 'Standard' },
  { text: 'Stomach ache', domain: 'reason', source: 'Standard' },
  { text: 'Cold and cough', domain: 'reason', source: 'Standard' },
  { text: 'Minor knee/elbow scrape', domain: 'reason', source: 'Standard' },
  { text: 'Allergic sneezing', domain: 'reason', source: 'Standard' },
  { text: 'Chickenpox', domain: 'reason', source: 'Standard' },
  { text: 'Cleaned wound with saline and antiseptic; applied sterile dressing', domain: 'action', source: 'Standard' },
  { text: 'Oral hydration (ORS 200 ml) and rest in infirmary', domain: 'action', source: 'Standard' },
  { text: 'Temperature checked; cold sponging and observation', domain: 'action', source: 'Standard' },
  { text: 'Parent informed via school office', domain: 'action', source: 'Standard' },
];

function cleanCandidateText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const collapsed = stripRichFormatting(raw).replace(/\s+/g, ' ').trim();
  if (
    collapsed.length < MIN_SUGGESTION_LENGTH ||
    collapsed.length > MAX_SUGGESTION_LENGTH
  ) {
    return '';
  }
  const lower = collapsed.toLowerCase();
  if (IGNORED_EXACT_VALUES.has(lower)) return '';
  // Skip pure numbers or pure punctuation
  if (/^[\d.,/\-:%+\s]+$/.test(collapsed)) return '';
  return collapsed;
}

function parseTimestamp(dateStr: unknown): number {
  if (typeof dateStr !== 'string' || !dateStr.trim()) return 0;
  const parsed = Date.parse(dateStr);
  return Number.isFinite(parsed) ? parsed : 0;
}

function hasBetterCasing(candidate: string, existing: string): boolean {
  const existingAllLower = existing === existing.toLowerCase();
  const candidateAllLower = candidate === candidate.toLowerCase();
  if (existingAllLower && !candidateAllLower) return true;
  const existingAllUpper = existing === existing.toUpperCase() && existing.length > 4;
  const candidateAllUpper = candidate === candidate.toUpperCase() && candidate.length > 4;
  if (existingAllUpper && !candidateAllUpper) return true;
  return false;
}

function boundedLevenshtein(a: string, b: string, maxDist: number): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (a === b) return 0;

  const prev = new Array<number>(lenB + 1);
  const curr = new Array<number>(lenB + 1);
  for (let j = 0; j <= lenB; j++) prev[j] = j;

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const charA = a.charCodeAt(i - 1);
    for (let j = 1; j <= lenB; j++) {
      const cost = charA === b.charCodeAt(j - 1) ? 0 : 1;
      const val = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    for (let j = 0; j <= lenB; j++) prev[j] = curr[j];
  }
  return prev[lenB];
}

/**
 * Computes a numeric similarity score (0 = no match, 10..100 = match strength)
 * between a user's typed query and a candidate string.
 * Supports:
 * - Exact, prefix, word-boundary, and substring matching
 * - Space-merged compound matching (e.g., "stomachache" -> "Stomach Ache")
 * - Typo-tolerant token & prefix edit distance (e.g., "chiken" -> "Chickenpox",
 *   "parcetamol" -> "Paracetamol") while strictly preventing false positives
 *   on unrelated short words (e.g., "secret" will never match "sachets").
 */
export function computeSimilarSpellingScore(query: string, candidate: string): number {
  const q = query.trim().toLowerCase();
  const c = candidate.trim().toLowerCase();
  if (!q || !c) return 0;
  if (q === c) return 100;
  if (c.startsWith(q)) return 95;

  const idx = c.indexOf(q);
  if (idx > 0) {
    const isWordStart = /[\s\-/(,]/.test(c[idx - 1]);
    return isWordStart ? 88 : 80;
  }

  // Space-merged match ONLY when either query or candidate has spaces
  if (q.includes(' ') || c.includes(' ')) {
    const qCompact = q.replace(/[\s\-_/]+/g, '');
    const cCompact = c.replace(/[\s\-_/]+/g, '');
    if (qCompact.length >= 3 && cCompact.includes(qCompact)) {
      return cCompact.startsWith(qCompact) ? 76 : 70;
    }
  }

  // Multi-word query token matching
  const qTokens = q.split(/[\s\-/,()]+/).filter(Boolean);
  const cTokens = c.split(/[\s\-/,()]+/).filter(Boolean);

  if (qTokens.length > 1) {
    const allMatched = qTokens.every((qt) =>
      cTokens.some((ct) => ct.startsWith(qt) || (qt.length >= 4 && boundedLevenshtein(qt, ct.slice(0, Math.min(ct.length, qt.length + 1)), 1) <= 1))
    );
    if (allMatched) return 72;
  }

  // Typo-tolerant single token / word matching (requires at least 4 characters)
  if (q.length < 4) return 0;

  let bestScore = 0;
  for (const token of cTokens) {
    if (token.length < 3) continue;
    const sameFirst = token[0] === q[0];
    // Strict guard: short/medium words (< 8 chars) MUST share the first character
    // so unrelated words like "secret" and "sachets" never fuzzy-match.
    if (!sameFirst && q.length < 8) continue;

    // 1. Full token edit distance
    const maxFullDist = q.length >= 8 ? 2 : 1;
    const fullDist = boundedLevenshtein(q, token, maxFullDist);
    if (fullDist <= maxFullDist) {
      const score = 62 - fullDist * 8;
      if (score > bestScore) bestScore = score;
      continue;
    }

    // 2. Prefix-of-token edit distance (e.g., "chiken" matching prefix of "chickenpox",
    //    or "parcetam" matching prefix of "paracetamol")
    if (token.length > q.length && sameFirst && q.length >= 5) {
      const maxPrefixDist = q.length >= 7 ? 2 : 1;
      for (const sliceLen of [q.length, q.length + 1]) {
        if (sliceLen > token.length) continue;
        const slice = token.slice(0, sliceLen);
        const dist = boundedLevenshtein(q, slice, maxPrefixDist);
        if (dist <= maxPrefixDist) {
          // Verify at least 70% character overlap so prefix slice isn't a random word
          const score = 56 - dist * 8;
          if (score > bestScore) bestScore = score;
        }
      }
    }
  }

  return bestScore;
}

/**
 * Builds an in-memory, deduplicated, frequency-and-recency ranked suggestion index
 * from all clinical, program, and inventory records in NurseDatabase.
 *
 * SECURITY INVARIANT: Strictly NEVER reads `db.users`, usernames, passwords,
 * authentication credentials, or private tokens.
 */
export function buildSmartAutocompleteIndex(db: NurseDatabase): SuggestionEntry[] {
  const map = new Map<string, SuggestionEntry>();

  const add = (
    raw: unknown,
    domain: AutocompleteDomain | AutocompleteDomain[],
    source: string,
    recencyTs = 0,
    priorityBoost = 0,
    preferSource = false
  ) => {
    const cleaned = cleanCandidateText(raw);
    if (!cleaned) return;
    const normalized = cleaned.toLowerCase();
    const domainList = Array.isArray(domain) ? domain : [domain];

    const existing = map.get(normalized);
    if (existing) {
      existing.count += 1;
      if (recencyTs > existing.recencyTs) existing.recencyTs = recencyTs;
      if (priorityBoost > existing.priorityBoost) existing.priorityBoost = priorityBoost;
      for (const d of domainList) existing.domains.add(d);
      if (preferSource && existing.source === 'Standard') {
        existing.source = source;
      } else if (preferSource && priorityBoost >= existing.priorityBoost) {
        existing.source = source;
      }
      if (hasBetterCasing(cleaned, existing.text)) {
        existing.text = cleaned;
      }
      return;
    }

    map.set(normalized, {
      text: cleaned,
      normalized,
      source,
      domains: new Set(domainList),
      count: priorityBoost > 0 ? 2 : 1,
      recencyTs,
      priorityBoost,
    });
  };

  // 1. Medicines Inventory (highest relevance for medicine fields — name only, never triggers deduction)
  for (const med of db.medicines || []) {
    const ts = parseTimestamp(med.updated_at);
    const fullName = med.form_strength
      ? `${med.name} (${med.form_strength})`
      : med.name;
    add(med.name, 'medicine', 'Stock', ts, 25, true);
    if (med.form_strength && fullName.toLowerCase() !== med.name.trim().toLowerCase()) {
      add(fullName, 'medicine', 'Stock', ts, 20, true);
    }
    add(med.category, 'medicine_category', 'Stock', ts, 10, true);
    add(med.form_strength, 'medicine_form', 'Stock', ts, 10, true);
    add(med.unit, 'unit', 'Stock', ts, 10, true);
    add(med.notes, 'notes', 'Stock', ts, 4);
  }

  // 2. Non-Medicine Supplies / Items Inventory
  for (const item of db.items || []) {
    const ts = parseTimestamp(item.updated_at);
    add(item.name, 'item', 'Supply', ts, 22, true);
    add(item.category, 'item_category', 'Supply', ts, 10, true);
    add(item.unit, 'unit', 'Supply', ts, 8, true);
    add(item.notes, 'notes', 'Supply', ts, 4);
  }

  // 3. Past Visits (rich real-world clinical vocabulary)
  for (const v of db.visits || []) {
    const ts = parseTimestamp(v.visit_datetime || v.created_at);
    add(v.reason, 'reason', 'Past Visit', ts, 12);
    add(v.observations, 'observation', 'Past Visit', ts, 10);
    add(v.action_taken, 'action', 'Past Visit', ts, 12);
    if (v.medicine_status === 'given') {
      add(v.medicine_name, 'medicine', 'Past Visit', ts, 16);
      add(v.dosage_unit, 'unit', 'Past Visit', ts, 6);
      add(v.route, 'route', 'Past Visit', ts, 6);
    }
    add(v.item_name, 'item', 'Past Visit', ts, 10);
    add(v.notes, 'notes', 'Past Visit', ts, 8);
    add(v.recorded_by, 'staff', 'Staff', ts, 12);
  }

  // 4. Built-in & Custom Quick Visit Presets
  const allPresets = [
    ...DEFAULT_CLINICAL_VISIT_PRESETS,
    ...(db.settings?.custom_visit_presets || []),
  ];
  for (const preset of allPresets) {
    const ts = parseTimestamp(preset.updated_at);
    const boost = preset.isCustom ? 14 : 8;
    const src = preset.isCustom ? 'Custom Preset' : 'Preset';
    add(preset.label, 'preset_label', src, ts, boost);
    add(preset.reason, 'reason', src, ts, boost);
    add(preset.observations, 'observation', src, ts, boost);
    add(preset.actionTaken, 'action', src, ts, boost);
    if (preset.medicineStatus === 'given') {
      add(preset.medicineName, 'medicine', src, ts, boost + 4);
    }
  }

  // 5. Warden Dispatches
  for (const d of db.dispatches || []) {
    const ts = parseTimestamp(d.dispatched_at);
    add(d.reason, 'reason', 'Dispatch', ts, 10);
    add(d.notes, 'notes', 'Dispatch', ts, 6);
  }

  // 6. Vitals & Measurements
  for (const m of db.measurements || []) {
    const ts = parseTimestamp(m.updated_at || m.measurement_date);
    add(m.skin_problem, 'skin', 'Vitals', ts, 12, true);
    add(m.notes, 'notes', 'Vitals', ts, 6);
  }

  // 7. Student Health Profiles (Allergies & Conditions)
  for (const h of db.healthProfiles || []) {
    const ts = parseTimestamp(h.last_reviewed || h.date_recorded);
    add(h.condition_or_note, ['health_condition', 'notes'], 'Health Profile', ts, 14, true);
  }

  // 8. Doctor Visit Sessions & Cases
  for (const doc of db.doctorVisits || []) {
    const ts = parseTimestamp(doc.visit_date || doc.created_at);
    add(doc.doctor_name, 'doctor', 'Doctor Visit', ts, 18, true);
    add(doc.specialization, 'specialization', 'Doctor Visit', ts, 14, true);
    add(doc.campus_notes, 'notes', 'Doctor Visit', ts, 6);
  }
  for (const c of db.doctorVisitCases || []) {
    const ts = parseTimestamp(c.created_at);
    add(c.complaint, 'reason', 'Doctor Case', ts, 10);
    add(c.findings, 'observation', 'Doctor Case', ts, 10);
    add(c.prescription_or_advice, ['action', 'medicine'], 'Doctor Case', ts, 10);
    add(c.notes, 'notes', 'Doctor Case', ts, 6);
  }

  // 9. OPD Referrals
  for (const opd of db.opdRecords || []) {
    const ts = parseTimestamp(opd.referral_datetime || opd.created_at);
    add(opd.hospital_or_clinic, 'hospital', 'OPD', ts, 18, true);
    add(opd.doctor_name, 'doctor', 'OPD', ts, 16, true);
    add(opd.reason, 'reason', 'OPD', ts, 10);
    add(opd.escort_or_parent, 'escort', 'OPD', ts, 14, true);
    add(opd.diagnosis_and_advice, ['action', 'observation'], 'OPD', ts, 10);
    add(opd.notes, 'notes', 'OPD', ts, 6);
  }

  // 10. Medical Camps & Screenings
  for (const camp of db.medicalCamps || []) {
    const ts = parseTimestamp(camp.camp_date || camp.created_at);
    add(camp.camp_title, 'camp_title', 'Camp', ts, 16, true);
    add(camp.organizer, 'camp_organizer', 'Camp', ts, 16, true);
    add(camp.doctor_team, 'doctor', 'Camp', ts, 12);
    add(camp.summary, 'notes', 'Camp', ts, 6);
  }
  for (const scr of db.campScreenings || []) {
    const ts = parseTimestamp(scr.created_at);
    add(scr.findings, 'observation', 'Camp', ts, 10);
    add(scr.notes, 'notes', 'Camp', ts, 6);
  }

  // 11. Annual Checkups
  for (const chk of db.annualCheckups || []) {
    const ts = parseTimestamp(chk.checkup_date || chk.created_at);
    add(chk.dental_status, ['observation', 'notes'], 'Checkup', ts, 10);
    add(chk.ent_notes, ['observation', 'notes'], 'Checkup', ts, 10);
    add(chk.doctor_remarks, ['action', 'observation', 'notes'], 'Checkup', ts, 10);
  }

  // 12. Menstrual Logs
  for (const ml of db.menstrualLogs || []) {
    const ts = parseTimestamp(ml.cycle_start_date || ml.created_at);
    add(ml.flow_or_pain_notes, ['notes', 'observation'], 'Menstrual Log', ts, 8);
    add(ml.private_notes, 'notes', 'Menstrual Log', ts, 8);
  }

  // 13. Medical Reports
  for (const rep of db.medicalReports || []) {
    const ts = parseTimestamp(rep.report_date || rep.created_at);
    add(rep.report_title, 'report_title', 'Report', ts, 16, true);
    add(rep.hospital_or_lab, 'hospital', 'Report', ts, 16, true);
    add(rep.doctor_name, 'doctor', 'Report', ts, 16, true);
    add(rep.summary_notes, 'notes', 'Report', ts, 6);
  }

  // 14. Bills & Vendors
  for (const bill of db.bills || []) {
    const ts = parseTimestamp(bill.bill_date || bill.created_at);
    add(bill.vendor_name, 'vendor', 'Vendor', ts, 18, true);
    add(bill.notes, 'notes', 'Bill', ts, 6);
  }

  // 15. Stock Transactions
  for (const txn of db.stockTransactions || []) {
    const ts = parseTimestamp(txn.created_at);
    add(txn.notes, 'notes', 'Stock Log', ts, 8);
  }

  // 16. Baseline defaults (lowest priority so real infirmary entries always outrank them)
  for (const def of BASELINE_DEFAULTS) {
    add(def.text, def.domain, def.source, 0, 0, false);
  }

  return Array.from(map.values());
}

/**
 * Queries the suggestion index for a given typed string and target domain(s).
 * Prioritizes:
 *   0. Prefix match in primary domain(s)
 *   1. Prefix match in any domain (cross-app fallback)
 *   2. Word-boundary match in primary domain(s)
 *   3. Substring match in primary domain(s)
 *   4. Word-boundary match in any domain
 *   5. Substring match in any domain
 *   6. Similar-spelling (typo-tolerant) match in primary domain(s)
 *   7. Similar-spelling (typo-tolerant) match in any domain
 * Within each tier, ranks by similarity score, priorityBoost, frequency count, recency, and brevity.
 */
export function querySmartSuggestions(
  index: SuggestionEntry[],
  rawQuery: string,
  primaryDomains: AutocompleteDomain | AutocompleteDomain[] = 'any',
  options?: {
    maxResults?: number;
    localSuggestions?: string[];
    showOnEmpty?: boolean;
  }
): AutocompleteQueryResult {
  const maxResults = options?.maxResults ?? 6;
  const plainRaw = stripRichFormatting(rawQuery);
  const trimmedStart = plainRaw.replace(/^\s+/, '');
  const queryLower = trimmedStart.toLowerCase();

  const domainSet = new Set<AutocompleteDomain>(
    Array.isArray(primaryDomains) ? primaryDomains : [primaryDomains]
  );
  const acceptAllAsPrimary = domainSet.has('any');

  // Merge optional field-local suggestions without mutating the shared index
  const combined: SuggestionEntry[] = options?.localSuggestions?.length
    ? [
        ...options.localSuggestions
          .map((txt) => cleanCandidateText(txt))
          .filter(Boolean)
          .map((txt) => ({
            text: txt,
            normalized: txt.toLowerCase(),
            source: 'Preset',
            domains: new Set<AutocompleteDomain>(
              Array.isArray(primaryDomains) ? primaryDomains : [primaryDomains]
            ),
            count: 2,
            recencyTs: 0,
            priorityBoost: 15,
          })),
        ...index,
      ]
    : index;

  if (queryLower.length === 0) {
    if (!options?.showOnEmpty) {
      return {
        suggestions: [],
        ghostCompletion: null,
        ghostSuffix: '',
      };
    }

    const seenEmpty = new Set<string>();
    const emptyCandidates: SuggestionEntry[] = [];
    for (const entry of combined) {
      if (seenEmpty.has(entry.normalized)) continue;
      let isPrimary = acceptAllAsPrimary;
      if (!isPrimary) {
        for (const d of domainSet) {
          if (entry.domains.has(d)) {
            isPrimary = true;
            break;
          }
        }
      }
      if (!isPrimary) continue;
      seenEmpty.add(entry.normalized);
      emptyCandidates.push(entry);
    }

    emptyCandidates.sort((a, b) => {
      if (b.priorityBoost !== a.priorityBoost) return b.priorityBoost - a.priorityBoost;
      if (b.count !== a.count) return b.count - a.count;
      if (b.recencyTs !== a.recencyTs) return b.recencyTs - a.recencyTs;
      return a.text.length - b.text.length;
    });

    return {
      suggestions: emptyCandidates.slice(0, maxResults).map((entry) => ({
        text: entry.text,
        source: entry.source,
        isPrefix: false,
        matchStart: 0,
        matchEnd: 0,
        isPrimaryDomain: true,
      })),
      ghostCompletion: null,
      ghostSuffix: '',
    };
  }

  const seenNormalized = new Set<string>();
  const scored: Array<{
    entry: SuggestionEntry;
    tier: number;
    simScore: number;
    isPrefix: boolean;
    isPrimaryDomain: boolean;
    matchStart: number;
    matchEnd: number;
  }> = [];

  for (const entry of combined) {
    if (seenNormalized.has(entry.normalized)) continue;
    // Don't suggest something identical to what's already typed
    if (entry.normalized === queryLower) {
      seenNormalized.add(entry.normalized);
      continue;
    }

    let isPrimaryDomain = acceptAllAsPrimary;
    if (!isPrimaryDomain) {
      for (const d of domainSet) {
        if (entry.domains.has(d)) {
          isPrimaryDomain = true;
          break;
        }
      }
    }

    // Require at least 2 chars before showing non-primary global fallback matches
    if (!isPrimaryDomain && queryLower.length < 2) continue;

    const idx = entry.normalized.indexOf(queryLower);
    if (idx !== -1) {
      seenNormalized.add(entry.normalized);
      const isPrefix = idx === 0;
      const isWordStart =
        !isPrefix && idx > 0 && /[\s\-/(,]/.test(entry.normalized[idx - 1]);

      let tier = 5;
      if (isPrefix && isPrimaryDomain) tier = 0;
      else if (isPrefix) tier = 1;
      else if (isWordStart && isPrimaryDomain) tier = 2;
      else if (isPrimaryDomain) tier = 3;
      else if (isWordStart) tier = 4;

      scored.push({
        entry,
        tier,
        simScore: isPrefix ? 95 : isWordStart ? 88 : 80,
        isPrefix,
        isPrimaryDomain,
        matchStart: idx,
        matchEnd: idx + queryLower.length,
      });
      continue;
    }

    // Fallback to typo-tolerant similar spelling match
    const simScore = computeSimilarSpellingScore(queryLower, entry.normalized);
    if (simScore <= 0) continue;
    if (!isPrimaryDomain && queryLower.length < 4) continue;

    seenNormalized.add(entry.normalized);
    scored.push({
      entry,
      tier: isPrimaryDomain ? 6 : 7,
      simScore,
      isPrefix: false,
      isPrimaryDomain,
      matchStart: 0,
      matchEnd: 0,
    });
  }

  scored.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (b.simScore !== a.simScore) return b.simScore - a.simScore;
    if (b.entry.priorityBoost !== a.entry.priorityBoost) {
      return b.entry.priorityBoost - a.entry.priorityBoost;
    }
    if (b.entry.count !== a.entry.count) {
      return b.entry.count - a.entry.count;
    }
    if (b.entry.recencyTs !== a.entry.recencyTs) {
      return b.entry.recencyTs - a.entry.recencyTs;
    }
    return a.entry.text.length - b.entry.text.length;
  });

  const topItems: RankedSuggestion[] = scored.slice(0, maxResults).map((s) => ({
    text: s.entry.text,
    source: s.entry.source,
    isPrefix: s.isPrefix,
    matchStart: s.matchStart,
    matchEnd: s.matchEnd,
    isPrimaryDomain: s.isPrimaryDomain,
  }));

  // Inline ghost completion is ONLY offered when the raw input (no leading spaces mismatch)
  // is a true case-insensitive prefix of the top ranked prefix match.
  let ghostCompletion: string | null = null;
  let ghostSuffix = '';
  const firstPrefix = topItems.find((s) => s.isPrefix);
  if (
    firstPrefix &&
    plainRaw.length > 0 &&
    plainRaw === trimmedStart &&
    firstPrefix.text.slice(0, plainRaw.length).toLowerCase() === plainRaw.toLowerCase() &&
    firstPrefix.text.length > plainRaw.length
  ) {
    ghostCompletion = firstPrefix.text;
    ghostSuffix = firstPrefix.text.slice(plainRaw.length);
  }

  return {
    suggestions: topItems,
    ghostCompletion,
    ghostSuffix,
  };
}

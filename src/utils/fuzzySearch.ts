/**
 * Zero-dependency Elasticsearch-style fuzzy / typo-tolerant matching helpers.
 * Supports:
 * - Exact, prefix, word-boundary, and substring matching
 * - Space-merged compound matching (e.g., "stomachache" -> "Stomach Ache")
 * - Multi-word AND matching with per-token typo tolerance
 * - Damerau-Levenshtein distance where adjacent swaps ("tset" -> "test", "dmeo" -> "demo")
 *   count as edit distance 1, while strictly rejecting unrelated short words.
 */

export function boundedDamerauLevenshtein(a: string, b: string, maxDist: number): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (a === b) return 0;

  let prevPrev = new Array<number>(lenB + 1).fill(0);
  let prev = new Array<number>(lenB + 1);
  let curr = new Array<number>(lenB + 1);
  for (let j = 0; j <= lenB; j++) prev[j] = j;

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const charA = a.charCodeAt(i - 1);
    for (let j = 1; j <= lenB; j++) {
      const charB = b.charCodeAt(j - 1);
      const cost = charA === charB ? 0 : 1;
      let val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (
        i > 1 &&
        j > 1 &&
        charA === b.charCodeAt(j - 2) &&
        a.charCodeAt(i - 2) === charB
      ) {
        val = Math.min(val, prevPrev[j - 2] + 1);
      }
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prevPrev;
    prevPrev = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[lenB];
}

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

  // Multi-word query token matching (typo-tolerant per token)
  const qTokens = q.split(/[\s\-/,()]+/).filter(Boolean);
  const cTokens = c.split(/[\s\-/,()]+/).filter(Boolean);

  if (qTokens.length > 1) {
    const allMatched = qTokens.every((qt) =>
      cTokens.some(
        (ct) =>
          ct.startsWith(qt) ||
          (qt.length >= 4 &&
            boundedDamerauLevenshtein(qt, ct.slice(0, Math.min(ct.length, qt.length + 1)), 1) <= 1)
      )
    );
    if (allMatched) return 72;
  }

  // Typo-tolerant single token / word matching (requires at least 3 characters)
  if (q.length < 3) return 0;

  let bestScore = 0;
  for (const token of cTokens) {
    if (token.length < 3) continue;
    const sameFirst = token[0] === q[0];
    const swappedFirstTwo =
      token.length >= 2 && q.length >= 2 && token[0] === q[1] && token[1] === q[0];
    // Strict guard: short/medium words (< 8 chars) MUST share the first character
    // (or have the first two characters transposed, e.g. "etst" -> "test")
    // so unrelated words like "secret" and "sachets" never fuzzy-match.
    if (!sameFirst && !swappedFirstTwo && q.length < 8) continue;

    // 1. Full token Damerau-Levenshtein distance
    const maxFullDist = q.length >= 8 ? 2 : 1;
    const fullDist = boundedDamerauLevenshtein(q, token, maxFullDist);
    if (fullDist <= maxFullDist) {
      const score = 62 - fullDist * 8;
      if (score > bestScore) bestScore = score;
      continue;
    }

    // 2. Prefix-of-token edit distance (e.g., "chiken" matching prefix of "chickenpox",
    //    or "parcetam" matching prefix of "paracetamol")
    if (token.length > q.length && (sameFirst || swappedFirstTwo) && q.length >= 4) {
      const maxPrefixDist = q.length >= 7 ? 2 : 1;
      for (const sliceLen of [q.length, q.length + 1]) {
        if (sliceLen > token.length) continue;
        const slice = token.slice(0, sliceLen);
        const dist = boundedDamerauLevenshtein(q, slice, maxPrefixDist);
        if (dist <= maxPrefixDist) {
          const score = 56 - dist * 8;
          if (score > bestScore) bestScore = score;
        }
      }
    }
  }

  return bestScore;
}

export function fuzzySearchScore(
  query: string,
  fields: Array<string | number | undefined | null>
): number {
  const q = query.trim();
  if (!q) return 1;
  let best = 0;
  for (const field of fields) {
    if (field === undefined || field === null) continue;
    const str = String(field);
    if (!str) continue;
    const s = computeSimilarSpellingScore(q, str);
    if (s > best) best = s;
  }
  if (best > 0) return best;

  // Multi-word queries can match across different fields (e.g. "aarav 8b" or "rohn fever")
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    const combined = fields
      .filter((f): f is string | number => f !== undefined && f !== null && String(f) !== '')
      .map((f) => String(f));
    const allMatch = tokens.every((tok) =>
      combined.some((str) => computeSimilarSpellingScore(tok, str) > 0)
    );
    if (allMatch) return 58;
  }
  return 0;
}

export function matchesFuzzySearch(
  query: string,
  fields: Array<string | number | undefined | null>
): boolean {
  return fuzzySearchScore(query, fields) > 0;
}

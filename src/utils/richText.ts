export interface RichTextRun {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

interface ActiveFlags {
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

const DEFAULT_FLAGS: ActiveFlags = {
  bold: false,
  italic: false,
  underline: false,
};

function mergeAdjacentRuns(runs: RichTextRun[]): RichTextRun[] {
  const out: RichTextRun[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.bold === run.bold &&
      prev.italic === run.italic &&
      prev.underline === run.underline
    ) {
      prev.text += run.text;
    } else {
      out.push({ ...run });
    }
  }
  return out;
}

function isStandaloneSpacedDelimiter(
  str: string,
  openEndIdx: number,
  closeStartIdx: number
): boolean {
  const firstInner = str[openEndIdx] ?? '';
  const lastInner = str[closeStartIdx - 1] ?? '';
  return /\s/.test(firstInner) && /\s/.test(lastInner);
}

/**
 * Safely parses inline bold (`**text**`), italic (`*text*`),
 * bold+italic (`***text***`), and underline (`__text__`) into flat styled runs.
 * Preserves literal math/punctuation like `5 * 2 * 3` or `snake_case_id` untouched.
 */
export function parseRichTextRuns(raw: string): RichTextRun[] {
  const input = String(raw ?? '');
  if (!input) return [];
  if (!input.includes('*') && !input.includes('__')) {
    return [{ text: input, bold: false, italic: false, underline: false }];
  }

  let steps = 0;
  const MAX_STEPS = 4000;

  const parseRange = (
    start: number,
    end: number,
    flags: ActiveFlags,
    depth: number
  ): RichTextRun[] => {
    if (start >= end) return [];
    if (depth > 6) {
      return [{ text: input.slice(start, end), ...flags }];
    }

    const runs: RichTextRun[] = [];
    let i = start;
    let plainStart = start;

    const flushPlain = (upTo: number) => {
      if (upTo > plainStart) {
        runs.push({ text: input.slice(plainStart, upTo), ...flags });
      }
    };

    const tryMatchToken = (
      delim: string,
      addFlags: Partial<ActiveFlags>
    ): { closeIdx: number; innerRuns: RichTextRun[] } | null => {
      const openLen = delim.length;
      const openEnd = i + openLen;
      if (openEnd >= end) return null;

      let searchFrom = openEnd;
      while (searchFrom < end) {
        steps++;
        if (steps > MAX_STEPS) return null;
        const idx = input.indexOf(delim, searchFrom);
        if (idx === -1 || idx + openLen > end) return null;

        // Avoid splitting a longer asterisk sequence incorrectly unless valid
        if (idx > openEnd && !isStandaloneSpacedDelimiter(input, openEnd, idx)) {
          const nextFlags: ActiveFlags = {
            bold: flags.bold || Boolean(addFlags.bold),
            italic: flags.italic || Boolean(addFlags.italic),
            underline: flags.underline || Boolean(addFlags.underline),
          };
          const inner = parseRange(openEnd, idx, nextFlags, depth + 1);
          // Only accept if inner parsed cleanly (didn't just echo unmatched opening delimiter of same type)
          return { closeIdx: idx, innerRuns: inner };
        }
        searchFrom = idx + 1;
      }
      return null;
    };

    while (i < end) {
      steps++;
      if (steps > MAX_STEPS) {
        flushPlain(end);
        return mergeAdjacentRuns(runs);
      }

      const ch = input[i];

      // 1. Underline: __...__
      if (ch === '_' && input[i + 1] === '_' && !flags.underline) {
        const matched = tryMatchToken('__', { underline: true });
        if (matched) {
          flushPlain(i);
          runs.push(...matched.innerRuns);
          i = matched.closeIdx + 2;
          plainStart = i;
          continue;
        }
      }

      // 2. Asterisks: ***, **, *
      if (ch === '*') {
        // Triple asterisk (bold + italic) when neither is active
        if (
          input[i + 1] === '*' &&
          input[i + 2] === '*' &&
          !flags.bold &&
          !flags.italic
        ) {
          const matchedTriple = tryMatchToken('***', { bold: true, italic: true });
          if (matchedTriple) {
            flushPlain(i);
            runs.push(...matchedTriple.innerRuns);
            i = matchedTriple.closeIdx + 3;
            plainStart = i;
            continue;
          }
        }

        // Double asterisk (bold)
        if (input[i + 1] === '*' && !flags.bold) {
          const matchedBold = tryMatchToken('**', { bold: true });
          if (matchedBold) {
            flushPlain(i);
            runs.push(...matchedBold.innerRuns);
            i = matchedBold.closeIdx + 2;
            plainStart = i;
            continue;
          }
        }

        // Single asterisk (italic) — do not treat first char of `**` as single `*` unless no bold matched
        if (!flags.italic && input[i + 1] !== '*') {
          const matchedItalic = tryMatchToken('*', { italic: true });
          if (matchedItalic) {
            flushPlain(i);
            runs.push(...matchedItalic.innerRuns);
            i = matchedItalic.closeIdx + 1;
            plainStart = i;
            continue;
          }
        }
      }

      i++;
    }

    flushPlain(end);
    return mergeAdjacentRuns(runs);
  };

  return parseRange(0, input.length, DEFAULT_FLAGS, 0);
}

/**
 * Strips inline formatting markers (`**`, `*`, `__`) while keeping all clinical text intact.
 */
export function stripRichFormatting(raw: unknown): string {
  const s = String(raw ?? '');
  if (!s) return '';
  if (!s.includes('*') && !s.includes('__')) return s;
  return parseRichTextRuns(s)
    .map((r) => r.text)
    .join('');
}

/**
 * Serializes styled runs back into canonical inline formatting markers.
 */
export function serializeRichRuns(runs: RichTextRun[]): string {
  const merged = mergeAdjacentRuns(runs);
  let out = '';

  for (const run of merged) {
    let segment = run.text;
    if (!segment) continue;

    // If a formatted run has leading/trailing pure whitespace, push whitespace outside markers
    // so markers stay clean and unambiguous when saved to Sheets or re-parsed.
    if (run.bold || run.italic || run.underline) {
      const leadingMatch = segment.match(/^(\s+)/);
      const trailingMatch = segment.match(/(\s+)$/);
      const leading = leadingMatch ? leadingMatch[1] : '';
      const trailing = trailingMatch && trailingMatch[1].length < segment.length ? trailingMatch[1] : '';
      const core = segment.slice(leading.length, segment.length - trailing.length);

      if (!core) {
        out += segment;
        continue;
      }

      let wrapped = core;
      if (run.bold && run.italic) {
        wrapped = `***${wrapped}***`;
      } else if (run.bold) {
        wrapped = `**${wrapped}**`;
      } else if (run.italic) {
        wrapped = `*${wrapped}*`;
      }
      if (run.underline) {
        wrapped = `__${wrapped}__`;
      }
      out += `${leading}${wrapped}${trailing}`;
    } else {
      out += segment;
    }
  }

  return out;
}

function readElementFlags(el: HTMLElement, inherited: ActiveFlags): ActiveFlags {
  const tag = el.tagName.toLowerCase();
  const next: ActiveFlags = { ...inherited };

  if (tag === 'b' || tag === 'strong') {
    next.bold = true;
  }
  if (tag === 'i' || tag === 'em') {
    next.italic = true;
  }
  if (tag === 'u') {
    next.underline = true;
  }

  const style = el.style;
  if (style) {
    const fw = style.fontWeight?.toLowerCase();
    if (fw === 'bold' || fw === 'bolder' || (fw && Number(fw) >= 600)) {
      next.bold = true;
    } else if (fw === 'normal' || (fw && Number(fw) > 0 && Number(fw) < 600)) {
      next.bold = false;
    }

    const fs = style.fontStyle?.toLowerCase();
    if (fs === 'italic' || fs === 'oblique') {
      next.italic = true;
    } else if (fs === 'normal') {
      next.italic = false;
    }

    const td = (style.textDecorationLine || style.textDecoration || '').toLowerCase();
    if (td.includes('underline')) {
      next.underline = true;
    } else if (td === 'none') {
      next.underline = false;
    }
  }

  return next;
}

/**
 * Walks a `contentEditable` DOM container and serializes formatted text into canonical markers.
 */
export function serializeRichElementToCanonical(root: HTMLElement): string {
  const runs: RichTextRun[] = [];

  const walk = (node: Node, flags: ActiveFlags) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const rawText = (node.nodeValue || '').replace(/\u00a0/g, ' ').replace(/\r?\n/g, ' ');
      if (rawText) {
        runs.push({ text: rawText, ...flags });
      }
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === 'br') {
      // Single-line clinical input: treat internal line breaks (other than trailing browser BR) as nothing/space
      if (el.nextSibling) {
        runs.push({ text: ' ', ...flags });
      }
      return;
    }

    const nextFlags = readElementFlags(el, flags);
    const isBlock =
      tag === 'div' || tag === 'p' || tag === 'li';
    if (isBlock && runs.length > 0) {
      const last = runs[runs.length - 1];
      if (last && !last.text.endsWith(' ')) {
        runs.push({ text: ' ', ...flags });
      }
    }

    for (let i = 0; i < el.childNodes.length; i++) {
      walk(el.childNodes[i], nextFlags);
    }
  };

  for (let i = 0; i < root.childNodes.length; i++) {
    walk(root.childNodes[i], DEFAULT_FLAGS);
  }

  return serializeRichRuns(runs);
}

/**
 * Safely hydrates a `contentEditable` element using DOM node construction (`createElement` + `createTextNode`).
 * Never uses `innerHTML`.
 */
export function renderRichRunsToElement(container: HTMLElement, canonical: string): void {
  const runs = parseRichTextRuns(canonical);
  const frag = document.createDocumentFragment();

  for (const run of runs) {
    if (!run.text) continue;
    let node: Node = document.createTextNode(run.text);
    if (run.underline) {
      const u = document.createElement('u');
      u.appendChild(node);
      node = u;
    }
    if (run.italic) {
      const em = document.createElement('em');
      em.appendChild(node);
      node = em;
    }
    if (run.bold) {
      const strong = document.createElement('strong');
      strong.appendChild(node);
      node = strong;
    }
    frag.appendChild(node);
  }

  container.replaceChildren(frag);
}

/**
 * Returns plain-text selection offsets inside `root`, or null if selection is outside `root`.
 */
export function getCaretPlainTextOffset(
  root: HTMLElement
): { start: number; end: number } | null {
  if (typeof window === 'undefined') return null;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) {
    return null;
  }

  const measureToPoint = (targetNode: Node, targetOffset: number): number => {
    const r = document.createRange();
    r.selectNodeContents(root);
    try {
      r.setEnd(targetNode, targetOffset);
    } catch {
      return (root.textContent || '').length;
    }
    return r.toString().replace(/\u00a0/g, ' ').length;
  };

  return {
    start: measureToPoint(range.startContainer, range.startOffset),
    end: measureToPoint(range.endContainer, range.endOffset),
  };
}

/**
 * Moves the caret/selection to the specified plain-text character offset inside `root`.
 */
export function setCaretPlainTextOffset(
  root: HTMLElement,
  start: number,
  end: number = start
): void {
  if (typeof window === 'undefined') return;
  const sel = window.getSelection();
  if (!sel) return;

  const findPoint = (targetOffset: number): { node: Node; offset: number } => {
    let remaining = Math.max(0, targetOffset);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let lastText: Text | null = null;
    let current = walker.nextNode() as Text | null;
    while (current) {
      lastText = current;
      const len = (current.nodeValue || '').length;
      if (remaining <= len) {
        return { node: current, offset: remaining };
      }
      remaining -= len;
      current = walker.nextNode() as Text | null;
    }
    if (lastText) {
      return { node: lastText, offset: (lastText.nodeValue || '').length };
    }
    return { node: root, offset: root.childNodes.length };
  };

  const p1 = findPoint(start);
  const p2 = end === start ? p1 : findPoint(end);
  const range = document.createRange();
  range.setStart(p1.node, p1.offset);
  range.setEnd(p2.node, p2.offset);
  sel.removeAllRanges();
  sel.addRange(range);
}

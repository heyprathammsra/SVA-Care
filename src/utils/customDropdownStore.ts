import { useEffect, useState } from 'react';
import {
  mergeCustomDropdownOptions,
  normalizeCustomDropdownOptions,
} from './nurseLogic';

const STORAGE_KEY = 'sva_custom_dropdown_options_v1';

const IGNORED_CUSTOM_OPTION_LOWERS = new Set([
  'none',
  'n/a',
  'na',
  '-',
  '--',
  'nil',
  'null',
  'undefined',
  'no condition / no allergy',
  'no medical condition or allergy',
  'none (no medicine given)',
  'not recorded',
]);

let inMemoryStore: Record<string, string[]> | null = null;
const listeners = new Set<() => void>();
let serverSyncCallback: ((nextMap: Record<string, string[]>) => void) | null = null;

function normalizeKey(rawKey: string): string {
  return String(rawKey || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_\-:/.]+/g, '_')
    .slice(0, 80);
}

function loadStore(): Record<string, string[]> {
  if (inMemoryStore) return inMemoryStore;
  if (typeof window === 'undefined') {
    inMemoryStore = {};
    return inMemoryStore;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    inMemoryStore = raw ? normalizeCustomDropdownOptions(raw) : {};
  } catch {
    inMemoryStore = {};
  }
  return inMemoryStore;
}

function persistLocalOnly(next: Record<string, string[]>): void {
  inMemoryStore = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  for (const listener of listeners) {
    listener();
  }
}

function persistAndSync(next: Record<string, string[]>): void {
  persistLocalOnly(next);
  if (serverSyncCallback) {
    try {
      serverSyncCallback(next);
    } catch {
      // Ignore transient sync error; server state will reconcile
    }
  }
}

export function getAllCustomDropdownOptions(): Record<string, string[]> {
  return { ...loadStore() };
}

export function getCustomDropdownOptions(key?: string): string[] {
  if (!key) return [];
  const cleanKey = normalizeKey(key);
  if (!cleanKey) return [];
  const store = loadStore();
  return store[cleanKey] ? [...store[cleanKey]] : [];
}

/**
 * Adds a newly typed custom dropdown value to the shared dropdown store
 * and triggers persistence to the backend database & Google Sheets.
 */
export function addCustomDropdownOption(key: string | undefined, value: string): string[] {
  if (!key) return [];
  const cleanKey = normalizeKey(key);
  const cleanVal = String(value || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  if (!cleanKey || !cleanVal) return getCustomDropdownOptions(key);
  if (IGNORED_CUSTOM_OPTION_LOWERS.has(cleanVal.toLowerCase())) {
    return getCustomDropdownOptions(key);
  }

  const store = loadStore();
  const current = store[cleanKey] || [];
  const lower = cleanVal.toLowerCase();
  if (current.some((item) => item.toLowerCase() === lower)) {
    return [...current];
  }

  const nextList = [...current, cleanVal];
  const nextStore = {
    ...store,
    [cleanKey]: nextList,
  };
  persistAndSync(nextStore);
  return [...nextList];
}

/**
 * Automatically learns a submitted or selected custom value if it is not already
 * present in `baseOptions`.
 */
export function learnCustomDropdownValue(
  key: string | undefined,
  value: string,
  baseOptions?: ReadonlyArray<string>
): void {
  if (!key) return;
  const cleanVal = String(value || '').replace(/\s+/g, ' ').trim();
  if (!cleanVal) return;
  const lower = cleanVal.toLowerCase();
  if (IGNORED_CUSTOM_OPTION_LOWERS.has(lower)) return;
  if (baseOptions?.some((opt) => String(opt || '').trim().toLowerCase() === lower)) {
    return;
  }
  addCustomDropdownOption(key, cleanVal);
}

/**
 * Merges static base `{ value, label }` dropdown options with any saved custom
 * options for `key`, deduplicating case-insensitively.
 */
export function mergeDropdownOptions<T extends { value: string; label: string }>(
  key: string | undefined,
  baseOptions: ReadonlyArray<T>
): T[] {
  const customList = getCustomDropdownOptions(key);
  if (customList.length === 0) return [...baseOptions];

  const seenValues = new Set<string>();
  const seenLabels = new Set<string>();
  const result: T[] = [];

  for (const opt of baseOptions) {
    seenValues.add(String(opt.value || '').trim().toLowerCase());
    seenLabels.add(String(opt.label || '').trim().toLowerCase());
    result.push(opt);
  }

  for (const custom of customList) {
    const lower = custom.toLowerCase();
    if (seenValues.has(lower) || seenLabels.has(lower)) continue;
    seenValues.add(lower);
    seenLabels.add(lower);
    result.push({ value: custom, label: custom } as T);
  }

  return result;
}

/**
 * Merges a plain string array of options with any saved custom options for `key`.
 */
export function mergeStringDropdownOptions(
  key: string | undefined,
  baseOptions: ReadonlyArray<string>
): string[] {
  const customList = getCustomDropdownOptions(key);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of [...baseOptions, ...customList]) {
    const clean = String(item || '').trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(clean);
  }
  return out;
}

/**
 * Hydrates and merges server-persisted custom dropdown options into the local store.
 * If the local browser had any unsynced custom options, returns the merged map so
 * the caller can push the superset back to the server.
 */
export function hydrateCustomDropdownStoreFromServer(
  serverMap: Record<string, string[]> | undefined
): { merged: Record<string, string[]>; hasLocalAdditions: boolean } {
  const local = loadStore();
  const normalizedServer = normalizeCustomDropdownOptions(serverMap);
  const merged = mergeCustomDropdownOptions(normalizedServer, local);

  const serverJson = JSON.stringify(normalizedServer);
  const localJson = JSON.stringify(local);
  const mergedJson = JSON.stringify(merged);

  if (mergedJson !== localJson) {
    persistLocalOnly(merged);
  }

  return {
    merged,
    hasLocalAdditions: mergedJson !== serverJson,
  };
}

/**
 * Registers a callback invoked whenever a staff member adds a new custom dropdown option
 * so `App.tsx` can persist the updated map to `/api/action` (`saveCustomDropdownOptions`)
 * and Google Sheets.
 */
export function registerCustomDropdownServerSync(
  cb: ((nextMap: Record<string, string[]>) => void) | null
): () => void {
  serverSyncCallback = cb;
  return () => {
    if (serverSyncCallback === cb) {
      serverSyncCallback = null;
    }
  };
}

/**
 * React hook that subscribes to custom dropdown options for `key` (or all keys).
 */
export function useCustomDropdownOptions(key?: string): string[] {
  const [, setTick] = useState(0);

  useEffect(() => {
    const handleUpdate = () => setTick((t) => t + 1);
    listeners.add(handleUpdate);
    return () => {
      listeners.delete(handleUpdate);
    };
  }, []);

  return getCustomDropdownOptions(key);
}

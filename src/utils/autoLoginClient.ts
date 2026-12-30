import type { AuthRole, AuthUser } from './auth';
import type { NurseDatabase, SheetsSyncHealth } from './nurseLogic';

export type AutoLoginPortalHint = 'infirmary' | 'store';

export const AUTO_LOGIN_HINT_STORAGE_KEY = 'sva_auto_login_hint';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

declare global {
  interface Window {
    __svaHasUnsavedChanges?: boolean;
  }
}

export interface AutoLoginResumePayload {
  token: string;
  expiresAt?: string;
  user: AuthUser;
  db?: NurseDatabase;
  updatedAt?: string;
  appsScriptUrl?: string;
  isCustomAppsScriptUrl?: boolean;
  autoSyncEnabled?: boolean;
  autoLoginEnabled?: boolean;
  lastSheetsSyncAt?: string;
  lastSheetsSyncMessage?: string;
  sheetsSyncHealth?: SheetsSyncHealth;
}

export type AutoLoginResumeResult =
  | { ok: true; payload: AutoLoginResumePayload }
  | { ok: false; reason: 'no_hint' | 'unauthorized' | 'network_error' };

function resolveStorage(customStorage?: StorageLike | null): StorageLike | null {
  if (customStorage) return customStorage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function getAutoLoginHintPortal(
  customStorage?: StorageLike | null
): AutoLoginPortalHint | null {
  const storage = resolveStorage(customStorage);
  if (!storage) return null;
  try {
    const raw = storage.getItem(AUTO_LOGIN_HINT_STORAGE_KEY);
    if (raw === 'infirmary' || raw === 'store') return raw;
    return null;
  } catch {
    return null;
  }
}

export function setAutoLoginHintPortal(
  portal: AutoLoginPortalHint,
  customStorage?: StorageLike | null
): void {
  const storage = resolveStorage(customStorage);
  if (!storage) return;
  try {
    storage.setItem(AUTO_LOGIN_HINT_STORAGE_KEY, portal);
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
}

export function clearAutoLoginHint(customStorage?: StorageLike | null): void {
  const storage = resolveStorage(customStorage);
  if (!storage) return;
  try {
    storage.removeItem(AUTO_LOGIN_HINT_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function getPortalForUserRole(
  role?: AuthRole | null,
  viewingStorePortal: boolean = false
): AutoLoginPortalHint {
  if (role === 'store' || (role === 'admin' && viewingStorePortal)) {
    return 'store';
  }
  return 'infirmary';
}

export function shouldDeferServiceWorkerReload(hasUnsavedChanges: boolean): boolean {
  return Boolean(hasUnsavedChanges);
}

let bootResumePromise: Promise<AutoLoginResumeResult> | null = null;
let bootResumeConsumed = false;

export async function requestAutoLoginResume(): Promise<AutoLoginResumeResult> {
  try {
    const res = await fetch('/api/auth/auto-login/resume', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'fetch',
      },
    });
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? ((await res.json()) as Record<string, unknown>)
      : null;

    if (
      !res.ok ||
      !data ||
      data.status !== 'ok' ||
      typeof data.token !== 'string' ||
      !data.token ||
      !data.user
    ) {
      return { ok: false, reason: 'unauthorized' };
    }

    return {
      ok: true,
      payload: {
        token: String(data.token),
        expiresAt: typeof data.expiresAt === 'string' ? data.expiresAt : undefined,
        user: data.user as AuthUser,
        db: data.db as NurseDatabase | undefined,
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
        appsScriptUrl: typeof data.appsScriptUrl === 'string' ? data.appsScriptUrl : undefined,
        isCustomAppsScriptUrl:
          typeof data.isCustomAppsScriptUrl === 'boolean'
            ? data.isCustomAppsScriptUrl
            : undefined,
        autoSyncEnabled:
          typeof data.autoSyncEnabled === 'boolean' ? data.autoSyncEnabled : undefined,
        autoLoginEnabled:
          typeof data.autoLoginEnabled === 'boolean' ? data.autoLoginEnabled : true,
        lastSheetsSyncAt:
          typeof data.lastSheetsSyncAt === 'string' ? data.lastSheetsSyncAt : undefined,
        lastSheetsSyncMessage:
          typeof data.lastSheetsSyncMessage === 'string'
            ? data.lastSheetsSyncMessage
            : undefined,
        sheetsSyncHealth:
          data.sheetsSyncHealth && typeof data.sheetsSyncHealth === 'object'
            ? (data.sheetsSyncHealth as SheetsSyncHealth)
            : undefined,
      },
    };
  } catch {
    return { ok: false, reason: 'network_error' };
  }
}

export function startBootAutoLoginResume(): Promise<AutoLoginResumeResult> | null {
  if (bootResumePromise) return bootResumePromise;
  if (typeof window === 'undefined') return null;
  if (!getAutoLoginHintPortal()) return null;
  bootResumePromise = requestAutoLoginResume();
  return bootResumePromise;
}

export async function consumeBootAutoLoginResume(): Promise<AutoLoginResumeResult> {
  if (!bootResumeConsumed && bootResumePromise) {
    bootResumeConsumed = true;
    return bootResumePromise;
  }
  bootResumeConsumed = true;
  if (!getAutoLoginHintPortal()) {
    return { ok: false, reason: 'no_hint' };
  }
  return requestAutoLoginResume();
}

// Kick off trusted-device resume immediately on module load when Auto Login hint exists,
// running in parallel with first skeleton render so live data hydrates instantaneously.
if (typeof window !== 'undefined') {
  void startBootAutoLoginResume();
}

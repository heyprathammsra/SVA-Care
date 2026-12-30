import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_LOGIN_HINT_STORAGE_KEY,
  clearAutoLoginHint,
  getAutoLoginHintPortal,
  getPortalForUserRole,
  setAutoLoginHintPortal,
  shouldDeferServiceWorkerReload,
  type StorageLike,
} from './autoLoginClient.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, val) => {
      map.set(key, val);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('autoLoginClient pure helpers', () => {
  it('stores only non-sensitive portal UI hints and clears cleanly on sign out', () => {
    const storage = createMemoryStorage();
    assert.equal(getAutoLoginHintPortal(storage), null);

    setAutoLoginHintPortal('infirmary', storage);
    assert.equal(getAutoLoginHintPortal(storage), 'infirmary');

    setAutoLoginHintPortal('store', storage);
    assert.equal(getAutoLoginHintPortal(storage), 'store');

    storage.setItem(AUTO_LOGIN_HINT_STORAGE_KEY, 'malicious_value');
    assert.equal(getAutoLoginHintPortal(storage), null);

    clearAutoLoginHint(storage);
    assert.equal(getAutoLoginHintPortal(storage), null);
  });

  it('resolves skeleton portal hint accurately for nurse, admin, and store roles', () => {
    assert.equal(getPortalForUserRole('nurse', false), 'infirmary');
    assert.equal(getPortalForUserRole('store', false), 'store');
    assert.equal(getPortalForUserRole('admin', false), 'infirmary');
    assert.equal(getPortalForUserRole('admin', true), 'store');
  });

  it('defers automatic app update reload whenever unsaved edits are active', () => {
    assert.equal(shouldDeferServiceWorkerReload(true), true);
    assert.equal(shouldDeferServiceWorkerReload(false), false);
  });
});

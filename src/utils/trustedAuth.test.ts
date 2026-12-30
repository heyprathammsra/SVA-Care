import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_LOGIN_COOKIE_NAME,
  buildAutoLoginCookieHeader,
  createSession,
  exportTrustedDevices,
  extendSessionLifetime,
  getSessionByToken,
  importTrustedDevices,
  issueTrustedDeviceToken,
  parseCookieHeader,
  revokeTrustedDevicesForUsername,
  revokeTrustedDeviceToken,
  verifyTrustedDeviceToken,
} from '../../serverAuth.ts';

describe('serverAuth trusted-device auto-login registry', () => {
  it('parses cookies safely and extracts auto-login token alongside other cookies', () => {
    const parsed = parseCookieHeader(
      `theme=light; ${AUTO_LOGIN_COOKIE_NAME}=abc123%3Ddef; other=hello=world`
    );
    assert.equal(parsed.theme, 'light');
    assert.equal(parsed[AUTO_LOGIN_COOKIE_NAME], 'abc123=def');
    assert.equal(parsed.other, 'hello=world');
    assert.deepEqual(parseCookieHeader(undefined), {});
  });

  it('builds proxy-aware HttpOnly SameSite cookies for HTTPS and HTTP dev origins', () => {
    const httpsCookie = buildAutoLoginCookieHeader('tok_value', true);
    assert.match(httpsCookie, /sva_auto_login=tok_value/);
    assert.match(httpsCookie, /HttpOnly/);
    assert.match(httpsCookie, /SameSite=None/);
    assert.match(httpsCookie, /Secure/);
    assert.match(httpsCookie, /Partitioned/);
    assert.match(httpsCookie, /Max-Age=\d+/);

    const httpCookie = buildAutoLoginCookieHeader('tok_value', false);
    assert.match(httpCookie, /HttpOnly/);
    assert.match(httpCookie, /SameSite=Lax/);
    assert.doesNotMatch(httpCookie, /Secure/);

    const clearedCookie = buildAutoLoginCookieHeader('', true, true);
    assert.match(clearedCookie, /Max-Age=0/);
  });

  it('issues, verifies infinitely across long gaps, enforces UA binding, and persists across restart', () => {
    importTrustedDevices([]);
    const ua = 'Mozilla/5.0 SVA-Clinic-Terminal';
    const { token, tokenHash } = issueTrustedDeviceToken('Nurse', ua, 1_000_000);
    assert.ok(token.length >= 64);
    assert.equal(tokenHash.length, 64);

    // Even 3 years later, trusted device stays valid until explicit Sign Out
    const threeYearsLater = 1_000_000 + 3 * 365 * 24 * 60 * 60 * 1000;
    const verified = verifyTrustedDeviceToken(token, ua, threeYearsLater);
    assert.ok(verified);
    assert.equal(verified.record.username, 'nurse');
    assert.equal(verified.previousLastUsedAt, 1_000_000);

    // Mismatched User-Agent fingerprint is rejected
    const spoofed = verifyTrustedDeviceToken(token, 'Evil-Other-Browser/1.0', threeYearsLater);
    assert.equal(spoofed, null);

    // Persisted export/import restores active device trust cleanly
    const saved = exportTrustedDevices();
    assert.equal(saved.length, 1);
    importTrustedDevices([]);
    assert.equal(verifyTrustedDeviceToken(token, ua), null);
    importTrustedDevices(saved);
    assert.ok(verifyTrustedDeviceToken(token, ua));

    // Revoking single token invalidates immediately
    assert.equal(revokeTrustedDeviceToken(token), true);
    assert.equal(verifyTrustedDeviceToken(token, ua), null);
  });

  it('revokes all trusted devices for a username when deactivated or password changed', () => {
    importTrustedDevices([]);
    const d1 = issueTrustedDeviceToken('pratham', 'UA-1');
    const d2 = issueTrustedDeviceToken('pratham', 'UA-2');
    const dOther = issueTrustedDeviceToken('admin', 'UA-3');

    const removed = revokeTrustedDevicesForUsername('PRATHAM');
    assert.equal(removed, 2);
    assert.equal(verifyTrustedDeviceToken(d1.token, 'UA-1'), null);
    assert.equal(verifyTrustedDeviceToken(d2.token, 'UA-2'), null);
    assert.ok(verifyTrustedDeviceToken(dOther.token, 'UA-3'));
    importTrustedDevices([]);
  });

  it('extends active session lifetime on auto-login keepalive', () => {
    const ua = 'Mozilla/5.0 SVA-Test';
    const { token, expiresAt } = createSession(
      {
        username: 'nurse',
        role: 'nurse',
        displayName: 'School Nurse',
        badgeTitle: 'Infirmary Nurse',
        loginTime: new Date().toISOString(),
      },
      ua
    );
    const rec = getSessionByToken(token, ua);
    assert.ok(rec);
    rec.expiresAt = Date.now() + 5_000;
    const extended = extendSessionLifetime(token, ua);
    assert.ok(extended && extended > expiresAt - 10_000);
  });
});

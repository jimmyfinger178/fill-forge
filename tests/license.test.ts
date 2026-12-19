import { describe, expect, it } from 'vitest';
import { createPrivateKey, sign } from 'node:crypto';
import {
  DAY_MS,
  TRIAL_DAYS,
  accessFromEvaluation,
  evaluateAccess,
  formatLicenseDate,
  formatTrialEnd,
  parseLicenseKey,
  trialStatus,
  verifyLicenseKey,
  verifyStoredLicense,
} from '../src/pro/license';
import { LICENSE_PUBLIC_KEY_SPKI_BASE64 } from '../src/pro/publicKey';
import { fixturePayload, signWithFixtureKey, TEST_PUBLIC_KEY_SPKI_BASE64, TEST_PRIVATE_KEY_PEM } from './fixtures/license/fixture';

// NOTE: the tests below sign with the fixture-only key from tests/fixtures/license and pass
// the matching fixture public key explicitly through the test seam. The production key in
// src/pro/publicKey.ts has no private counterpart in the repository.

const NOW_MS = 1_800_000_000_000; // 2027-01-15T08:00:00Z
const NOW_S = Math.floor(NOW_MS / 1000);

function keyWith(overrides: Record<string, unknown> = {}, nowS = NOW_S): string {
  return signWithFixtureKey(fixturePayload({ iat: nowS - 100, exp: nowS + 365 * 86_400, ...overrides }));
}

describe('license: key format and parsing', () => {
  it('parses FF1-<payload>.<signature> and rejects malformed keys with human-readable reasons', () => {
    const key = keyWith();
    expect(key).toMatch(/^FF1-[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    const parsed = parseLicenseKey(key);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.parsed.payload).toMatchObject({ v: 1, edition: 'pro', seats: 1 });
      expect(parsed.parsed.signature.length).toBe(64);
    }
    expect(parseLicenseKey('')).toMatchObject({ ok: false });
    expect(parseLicenseKey('   ')).toMatchObject({ ok: false });
    expect(parseLicenseKey('PRO-123')).toMatchObject({ ok: false, reason: expect.stringContaining('FF1-') });
    expect(parseLicenseKey('FF1-onlyonepart')).toMatchObject({ ok: false });
    expect(parseLicenseKey('FF1-.abc')).toMatchObject({ ok: false });
    expect(parseLicenseKey('FF1-abc.')).toMatchObject({ ok: false });
    expect(parseLicenseKey('FF1-ab cd.efgh')).toMatchObject({ ok: false });
    expect(parseLicenseKey('FF1-!!!.abc')).toMatchObject({ ok: false });
    expect(parseLicenseKey(`FF1-${'A'.repeat(5000)}.abc`)).toMatchObject({ ok: false, reason: expect.stringContaining('длинн') });
    // A valid base64url payload that is not JSON / not a license payload.
    const notJson = Buffer.from('not json', 'utf8').toString('base64url');
    expect(parseLicenseKey(`FF1-${notJson}.${'A'.repeat(86)}`)).toMatchObject({ ok: false, reason: expect.stringContaining('JSON') });
    const badPayload = Buffer.from(JSON.stringify({ v: 2, id: 'x' }), 'utf8').toString('base64url');
    expect(parseLicenseKey(`FF1-${badPayload}.${'A'.repeat(86)}`)).toMatchObject({ ok: false, reason: expect.stringContaining('формату') });
    // Signature must be exactly 64 bytes (r||s for P-256).
    const payloadSeg = key.slice(4).split('.')[0] ?? '';
    const shortSig = Buffer.alloc(63, 1).toString('base64url');
    expect(parseLicenseKey(`FF1-${payloadSeg}.${shortSig}`)).toMatchObject({ ok: false, reason: expect.stringContaining('Подпись') });
  });

  it('rejects tampered payloads and payload/signature mismatches', async () => {
    const key = keyWith({ name: 'Original' });
    const [payloadSeg, sigSeg] = key.slice(4).split('.');
    const tamperedPayload = Buffer.from(JSON.stringify({ ...fixturePayload({ iat: NOW_S - 100, exp: NOW_S + 86_400 }), name: 'Attacker' }), 'utf8').toString('base64url');
    expect(tamperedPayload).not.toBe(payloadSeg);
    const tampered = `FF1-${tamperedPayload}.${sigSeg}`;
    const result = await verifyLicenseKey(tampered, NOW_MS, TEST_PUBLIC_KEY_SPKI_BASE64);
    expect(result).toMatchObject({ status: 'invalid' });
    if (result.status === 'invalid') expect(result.reason).toContain('Подпись');
  });
});

describe('license: ECDSA P-256 verification via WebCrypto', () => {
  it('accepts a properly signed pro/team/demo key and reports days left', async () => {
    const pro = await verifyLicenseKey(keyWith({ edition: 'pro', seats: 1, name: 'Иван Петров' }), NOW_MS, TEST_PUBLIC_KEY_SPKI_BASE64);
    expect(pro).toMatchObject({ status: 'valid', edition: 'pro', daysLeft: 365 });
    if (pro.status === 'valid') expect(pro.payload).toMatchObject({ edition: 'pro', name: 'Иван Петров', seats: 1 });

    const team = await verifyLicenseKey(keyWith({ edition: 'team', seats: 5 }), NOW_MS, TEST_PUBLIC_KEY_SPKI_BASE64);
    expect(team).toMatchObject({ status: 'valid', edition: 'team', daysLeft: 365 });

    const demo = await verifyLicenseKey(keyWith({ edition: 'demo', seats: 1 }), NOW_MS, TEST_PUBLIC_KEY_SPKI_BASE64);
    expect(demo).toMatchObject({ status: 'demo', edition: 'demo', daysLeft: 365 });
  });

  it('reports expired keys with their expiry date', async () => {
    const expired = await verifyLicenseKey(keyWith({ exp: NOW_S - 10, iat: NOW_S - 1000 }), NOW_MS, TEST_PUBLIC_KEY_SPKI_BASE64);
    expect(expired).toMatchObject({ status: 'expired', edition: 'pro', expiredAt: NOW_S - 10 });
  });

  it('rejects a signature from a different key (the production key is not the fixture key)', async () => {
    expect(LICENSE_PUBLIC_KEY_SPKI_BASE64).not.toBe(TEST_PUBLIC_KEY_SPKI_BASE64);
    // Signed with the fixture private key, verified with the shipped production public key.
    const result = await verifyLicenseKey(keyWith(), NOW_MS);
    expect(result).toMatchObject({ status: 'invalid' });
    // And a fixture-signed key verified with the fixture key succeeds (sanity check of the harness).
    expect(await verifyLicenseKey(keyWith(), NOW_MS, TEST_PUBLIC_KEY_SPKI_BASE64)).toMatchObject({ status: 'valid' });
  });

  it('flags a key with a forged-but-well-formed signature as invalid, never throwing', async () => {
    const payloadSeg = keyWith().slice(4).split('.')[0] ?? '';
    const forged = `FF1-${payloadSeg}.${Buffer.alloc(64, 7).toString('base64url')}`;
    expect(await verifyLicenseKey(forged, NOW_MS, TEST_PUBLIC_KEY_SPKI_BASE64)).toMatchObject({ status: 'invalid' });
  });

  it('reports unsupported when WebCrypto is unavailable instead of throwing', async () => {
    const original = globalThis.crypto;
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    try {
      Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
      const result = await verifyLicenseKey(keyWith(), NOW_MS, TEST_PUBLIC_KEY_SPKI_BASE64);
      expect(result).toMatchObject({ status: 'unsupported' });
      if (result.status === 'unsupported') expect(result.reason).toContain('WebCrypto');
      // Access falls back to the trial, not to Pro.
      const snapshot = await evaluateAccess(null, null, NOW_MS);
      expect(snapshot.access.pro).toBe(false);
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
      else Object.defineProperty(globalThis, 'crypto', { value: original, configurable: true });
    }
  });

  it('the shipped public key is a valid SPKI P-256 key', async () => {
    const raw = Uint8Array.from(atob(LICENSE_PUBLIC_KEY_SPKI_BASE64), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('spki', raw, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(key.type).toBe('public');
    expect(key.algorithm).toMatchObject({ name: 'ECDSA', namedCurve: 'P-256' });
  });

  it('re-verifies the stored key instead of trusting stored fields', async () => {
    const key = keyWith();
    const parsed = parseLicenseKey(key);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const stored = { key, edition: 'pro' as const, exp: parsed.parsed.payload.exp, payload: parsed.parsed.payload };
    // With the production key this stored license is not trusted (different signer).
    const prod = await verifyStoredLicense(stored, NOW_MS);
    expect(prod.status).toBe('invalid');
    // A forged stored license whose payload says "expires in 2099" is still rejected.
    const forgedKey = `FF1-${key.slice(4).split('.')[0]}.${Buffer.alloc(64, 1).toString('base64url')}`;
    const forged = await verifyStoredLicense({ ...stored, key: forgedKey }, NOW_MS);
    expect(forged.status).toBe('invalid');
    expect(await verifyStoredLicense(null, NOW_MS)).toMatchObject({ status: 'invalid' });
    // Structural garbage in storage is rejected without throwing.
    expect(await verifyStoredLicense({ key: 'nope' } as never, NOW_MS)).toMatchObject({ status: 'invalid' });
  });

  it('produces raw r||s signatures compatible with WebCrypto (issue path)', async () => {
    // Mirror scripts/license/issue.mjs signing: ieee-p1363, 64 bytes.
    const payload = fixturePayload({ iat: NOW_S - 10, exp: NOW_S + 100 });
    const segment = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = sign('sha256', Buffer.from(segment, 'ascii'), { key: createPrivateKey(TEST_PRIVATE_KEY_PEM), dsaEncoding: 'ieee-p1363' });
    expect(sig.length).toBe(64);
    const key = `FF1-${segment}.${sig.toString('base64url')}`;
    expect(await verifyLicenseKey(key, NOW_MS, TEST_PUBLIC_KEY_SPKI_BASE64)).toMatchObject({ status: 'valid' });
  });
});

describe('license: trial and access state', () => {
  it('counts the one-time trial honestly for 14 days', () => {
    expect(trialStatus(null, NOW_MS)).toEqual({ started: false, active: false, expired: false, daysLeft: 0, startedAt: null });
    expect(trialStatus(Number.NaN, NOW_MS).started).toBe(false);

    const start = NOW_MS;
    expect(trialStatus(start, start)).toMatchObject({ started: true, active: true, expired: false, daysLeft: TRIAL_DAYS });
    // Almost one full day later 13 days + 1 ms remain, so 14 days are still shown; after 24h — 13.
    expect(trialStatus(start, start + DAY_MS - 1).daysLeft).toBe(14);
    expect(trialStatus(start, start + DAY_MS).daysLeft).toBe(13);
    expect(trialStatus(start, start + 13 * DAY_MS).daysLeft).toBe(1);
    expect(trialStatus(start, start + 14 * DAY_MS - 1)).toMatchObject({ active: true, expired: false, daysLeft: 1 });
    expect(trialStatus(start, start + 14 * DAY_MS)).toMatchObject({ started: true, active: false, expired: true, daysLeft: 0 });
    expect(trialStatus(start, start + 100 * DAY_MS)).toMatchObject({ expired: true, active: false });
    // A clock moved backwards cannot extend the trial beyond 14 days.
    expect(trialStatus(start, start - 100 * DAY_MS).daysLeft).toBe(TRIAL_DAYS);
  });

  it('derives Pro access from a valid license, the demo key, or the trial — and never blocks the core', async () => {
    const valid = await verifyLicenseKey(keyWith(), NOW_MS, TEST_PUBLIC_KEY_SPKI_BASE64);
    const activeTrial = trialStatus(NOW_MS - DAY_MS, NOW_MS);
    const expiredTrial = trialStatus(NOW_MS - 20 * DAY_MS, NOW_MS);

    expect(accessFromEvaluation(valid, expiredTrial)).toMatchObject({ pro: true, source: 'license', edition: 'pro' });
    const demo = await verifyLicenseKey(keyWith({ edition: 'demo' }), NOW_MS, TEST_PUBLIC_KEY_SPKI_BASE64);
    expect(accessFromEvaluation(demo, expiredTrial)).toMatchObject({ pro: true, source: 'demo', edition: 'demo' });

    const expired = await verifyLicenseKey(keyWith({ exp: NOW_S - 10, iat: NOW_S - 1000 }), NOW_MS, TEST_PUBLIC_KEY_SPKI_BASE64);
    expect(accessFromEvaluation(expired, activeTrial)).toMatchObject({ pro: true, source: 'trial', edition: null, daysLeft: activeTrial.daysLeft });
    expect(accessFromEvaluation(expired, expiredTrial)).toMatchObject({ pro: false, source: null, edition: null, daysLeft: 0 });

    const invalid = await verifyLicenseKey('FF1-garbage.garbage', NOW_MS, TEST_PUBLIC_KEY_SPKI_BASE64);
    expect(accessFromEvaluation(invalid, activeTrial)).toMatchObject({ pro: true, source: 'trial' });
    expect(accessFromEvaluation(invalid, expiredTrial)).toMatchObject({ pro: false, source: null });
  });

  it('evaluateAccess combines the stored license (or none) with the trial', async () => {
    const none = await evaluateAccess(null, null, NOW_MS);
    expect(none.access).toMatchObject({ pro: false, source: null });
    expect(none.evaluation).toBeNull();

    const started = await evaluateAccess(null, NOW_MS - 2 * DAY_MS, NOW_MS);
    expect(started.access).toMatchObject({ pro: true, source: 'trial', daysLeft: 12 });
    expect(started.trial.active).toBe(true);

    const over = await evaluateAccess(null, NOW_MS - 15 * DAY_MS, NOW_MS);
    expect(over.access.pro).toBe(false);
    expect(over.trial.expired).toBe(true);
  });

  it('formats expiry dates in UTC as DD.MM.YYYY', () => {
    expect(formatLicenseDate(1_924_991_999)).toBe('31.12.2030');
    expect(formatTrialEnd(Date.UTC(2027, 0, 1))).toBe('15.01.2027');
  });
});

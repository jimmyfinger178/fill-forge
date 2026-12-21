import { describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateLicenseKeypair } from '../scripts/license/keygen.mjs';
import { buildPayload, formatExpiryDate, parseExpiryDate, signLicense } from '../scripts/license/issue.mjs';
import { verifyLicenseKey } from '../src/pro/license';
import { TEST_PRIVATE_KEY_PEM, TEST_PUBLIC_KEY_SPKI_BASE64 } from './fixtures/license/fixture';

const NOW_S = 1_800_000_000;
const NOW_MS = NOW_S * 1000;
// Assembled at runtime so this test file itself does not contain a PEM private-key header.
const privateHeader = ['-----BEGIN', 'PRIVATE KEY-----'].join(' ');

async function publicKeyFromModule(path: string): Promise<string> {
  const source = await readFile(path, 'utf8');
  return source.match(/'([A-Za-z0-9+/=]+)'/)?.[1] ?? '';
}

describe('license scripts: keygen', () => {
  it('writes a public key module and a private PEM into custom paths, and refuses to overwrite an existing key', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ff-keygen-'));
    try {
      const publicPath = join(dir, 'publicKey.ts');
      const privatePath = join(dir, 'nested', 'private.pem');
      const result = await generateLicenseKeypair({ publicPath, privatePath });
      expect(result.fingerprint).toMatch(/^[0-9a-f]{16}$/);
      const publicSource = await readFile(publicPath, 'utf8');
      expect(publicSource).toContain('LICENSE_PUBLIC_KEY_SPKI_BASE64');
      expect(publicSource).not.toContain(privateHeader);
      const privatePem = await readFile(privatePath, 'utf8');
      expect(privatePem).toContain(privateHeader);

      // The generated pair works end to end: sign with the new private key, verify with the new public key.
      const payload = buildPayload({ edition: 'pro', name: 'Script Test', seats: '1', days: '30' }, NOW_S);
      const key = signLicense(payload, privatePem);
      const verified = await verifyLicenseKey(key, NOW_MS, await publicKeyFromModule(publicPath));
      expect(verified).toMatchObject({ status: 'valid', edition: 'pro', daysLeft: 30 });

      // Existing private key is never overwritten without an explicit --force.
      await expect(generateLicenseKeypair({ publicPath, privatePath })).rejects.toThrow(/already exists/);
      const forced = await generateLicenseKeypair({ publicPath, privatePath, force: true });
      expect(forced.fingerprint).not.toBe(result.fingerprint);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('the repository public key module contains no private material', async () => {
    const source = await readFile(join(import.meta.dirname, '..', 'src', 'pro', 'publicKey.ts'), 'utf8');
    expect(source).toContain('LICENSE_PUBLIC_KEY_SPKI_BASE64');
    expect(source).not.toContain(privateHeader);
    expect(source).not.toMatch(/[A-Za-z0-9+/]{160,}/); // only the short SPKI key is present
  });
});

describe('license scripts: issue', () => {
  it('builds validated payloads and rejects bad arguments', () => {
    const pro = buildPayload({ edition: 'pro', name: '  Иван Петров  ', seats: '1', days: '365' }, NOW_S);
    expect(pro).toEqual({
      v: 1,
      id: expect.stringMatching(/^lic-\d{8}-[0-9a-f]{8}$/),
      edition: 'pro',
      name: 'Иван Петров',
      seats: 1,
      iat: NOW_S,
      exp: NOW_S + 365 * 86_400,
    });

    const team = buildPayload({ edition: 'team', name: 'QA Team', days: '365' }, NOW_S);
    expect(team.seats).toBe(5);

    const demo = buildPayload({ edition: 'demo', name: 'Dummy Deck Demo', exp: '2030-12-31', id: 'demo-x', iat: '100' }, NOW_S);
    expect(demo).toMatchObject({ edition: 'demo', seats: 1, id: 'demo-x', iat: 100, exp: parseExpiryDate('2030-12-31') });
    expect(formatExpiryDate(demo.exp)).toBe('2030-12-31');

    expect(() => buildPayload({ name: 'X' }, NOW_S)).toThrow(/edition/);
    expect(() => buildPayload({ edition: 'gold', name: 'X' }, NOW_S)).toThrow(/edition/);
    expect(() => buildPayload({ edition: 'pro' }, NOW_S)).toThrow(/name/);
    expect(() => buildPayload({ edition: 'pro', name: '   ' }, NOW_S)).toThrow(/name/);
    expect(() => buildPayload({ edition: 'pro', name: 'A\u0007B' }, NOW_S)).toThrow(/control/);
    expect(() => buildPayload({ edition: 'pro', name: 'X', seats: '0' }, NOW_S)).toThrow(/seats/);
    expect(() => buildPayload({ edition: 'pro', name: 'X', seats: '1.5' }, NOW_S)).toThrow(/seats/);
    expect(() => buildPayload({ edition: 'demo', name: 'X', seats: '2' }, NOW_S)).toThrow(/demo/);
    expect(() => buildPayload({ edition: 'pro', name: 'X', days: '0' }, NOW_S)).toThrow(/days/);
    expect(() => buildPayload({ edition: 'pro', name: 'X', days: '10', exp: '2030-12-31' }, NOW_S)).toThrow(/either/);
    expect(() => buildPayload({ edition: 'pro', name: 'X', exp: '2030-13-01' }, NOW_S)).toThrow(/calendar/);
    expect(() => buildPayload({ edition: 'pro', name: 'X', exp: '2030-02-30' }, NOW_S)).toThrow(/calendar/);
    expect(() => buildPayload({ edition: 'pro', name: 'X', exp: '2030/12/31' }, NOW_S)).toThrow(/YYYY-MM-DD/);
    expect(() => buildPayload({ edition: 'pro', name: 'X', exp: '2020-01-01' }, NOW_S)).toThrow(/later/);
    expect(() => parseExpiryDate('2030-02-29')).toThrow(/calendar/);
    expect(formatExpiryDate(parseExpiryDate('2032-02-29'))).toBe('2032-02-29');
  });

  it('signs a key that verifies with WebCrypto using the matching public key', async () => {
    const payload = buildPayload({ edition: 'team', name: 'QA Team', seats: '5', days: '365', id: 'team-1' }, NOW_S);
    const key = signLicense(payload, TEST_PRIVATE_KEY_PEM);
    expect(key).toMatch(/^DD1-[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    const verified = await verifyLicenseKey(key, NOW_MS, TEST_PUBLIC_KEY_SPKI_BASE64);
    expect(verified).toMatchObject({ status: 'valid', edition: 'team', daysLeft: 365 });
    if (verified.status === 'valid') expect(verified.payload).toEqual(payload);

    const tampered = key.slice(0, -2) + (key.endsWith('AA') ? 'BB' : 'AA');
    expect(await verifyLicenseKey(tampered, NOW_MS, TEST_PUBLIC_KEY_SPKI_BASE64)).toMatchObject({ status: 'invalid' });
  });

  it('refuses non-EC or malformed private keys', () => {
    const payload = { v: 1 as const, id: 'x', edition: 'pro' as const, name: '', seats: 1, iat: 1, exp: 2 };
    expect(() => signLicense(payload, 'not a pem')).toThrow();
    expect(() => signLicense({ ...payload, id: 'bad id' }, TEST_PRIVATE_KEY_PEM)).toThrow(/validation/);
  });
});

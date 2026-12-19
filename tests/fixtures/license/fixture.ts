// Fixture-only license signing keys for tests. NEVER use these in production and never
// copy them into src/, dist/ or .secrets/. The production private key lives outside git.
// Generated with: node scripts/license/keygen.mjs --out-public tests/fixtures/license/publicKey.ts --out-private tests/fixtures/license/private.pem
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const fixtureDir = import.meta.dirname;
export const TEST_PRIVATE_KEY_PEM = readFileSync(join(fixtureDir, 'private.pem'), 'utf8');
export const TEST_PUBLIC_KEY_SPKI_BASE64 = readFileSync(join(fixtureDir, 'publicKey.ts'), 'utf8').match(/'([A-Za-z0-9+/=]+)'/)?.[1] ?? '';

/** Signs a payload with the fixture key and returns an FF1 key (same format as scripts/license/issue.mjs). */
export function signWithFixtureKey(payload: Record<string, unknown>): string {
  const json = JSON.stringify(payload);
  const payloadSegment = Buffer.from(json, 'utf8').toString('base64url');
  const signature = sign('sha256', Buffer.from(payloadSegment, 'ascii'), { key: createPrivateKey(TEST_PRIVATE_KEY_PEM), dsaEncoding: 'ieee-p1363' });
  return `FF1-${payloadSegment}.${signature.toString('base64url')}`;
}

export function fixturePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { v: 1, id: 'test-lic-1', edition: 'pro', name: 'Test User', seats: 1, iat: 1_700_000_000, exp: 1_900_000_000, ...overrides };
}

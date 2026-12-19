// License data shapes shared by storage, pro verification and the popup.
// The verification itself (WebCrypto ECDSA P-256) lives in src/pro/license.ts.

export type LicenseEdition = 'pro' | 'team' | 'demo';

export const LICENSE_EDITIONS: readonly LicenseEdition[] = ['pro', 'team', 'demo'];

/** Signed payload of a license key: FF1-<base64url(payloadJSON)>.<base64url(signature)>. */
export interface LicensePayload {
  v: 1;
  id: string;
  edition: LicenseEdition;
  name: string;
  seats: number;
  /** Issued at, unix seconds. */
  iat: number;
  /** Expires at, unix seconds. */
  exp: number;
}

/** Stored copy of an activated license. The signature is always re-checked by the pro module. */
export interface StoredLicense {
  key: string;
  edition: LicenseEdition;
  /** Expiry, unix seconds (same as payload.exp). */
  exp: number;
  payload: LicensePayload;
}

const LICENSE_KEY_MAX_LENGTH = 4096;
const LICENSE_ID_MAX_LENGTH = 80;
const LICENSE_NAME_MAX_LENGTH = 120;
const EDITION_SET = new Set<string>(LICENSE_EDITIONS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isLicenseEdition(value: unknown): value is LicenseEdition {
  return typeof value === 'string' && EDITION_SET.has(value);
}

/** Structurally validates a decoded license payload. Signature checks are separate. */
export function sanitizeLicensePayload(raw: unknown): LicensePayload | null {
  if (!isRecord(raw)) return null;
  if (raw['v'] !== 1) return null;
  const id = raw['id'];
  const edition = raw['edition'];
  const name = raw['name'];
  const seats = raw['seats'];
  const iat = raw['iat'];
  const exp = raw['exp'];
  if (typeof id !== 'string' || id.length === 0 || id.length > LICENSE_ID_MAX_LENGTH) return null;
  if (!/^[A-Za-z0-9._-]+$/.test(id)) return null;
  if (!isLicenseEdition(edition)) return null;
  if (typeof name !== 'string' || name.length > LICENSE_NAME_MAX_LENGTH) return null;
  if (!isPositiveInteger(seats) || seats > 100_000) return null;
  if (!isPositiveInteger(iat) || !isPositiveInteger(exp) || exp <= iat) return null;
  return { v: 1, id, edition, name, seats, iat, exp };
}

/** Coerces untrusted storage contents into a stored license, or null. */
export function sanitizeStoredLicense(raw: unknown): StoredLicense | null {
  if (!isRecord(raw)) return null;
  const key = raw['key'];
  if (typeof key !== 'string' || key.length < 10 || key.length > LICENSE_KEY_MAX_LENGTH) return null;
  if (!key.startsWith('FF1-') || /[\s\u0000-\u001f\u007f]/.test(key)) return null;
  if (!/^FF1-[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)) return null;
  const payload = sanitizeLicensePayload(raw['payload']);
  if (!payload) return null;
  if (raw['edition'] !== payload.edition) return null;
  if (raw['exp'] !== payload.exp) return null;
  return { key, edition: payload.edition, exp: payload.exp, payload };
}

// License verification for Dummy Deck Pro.
//
// Keys look like DD1-<base64url(payloadJSON)>.<base64url(signature)> and are signed with
// ECDSA P-256 + SHA-256 over the ASCII bytes of the base64url payload segment. Verification
// uses WebCrypto (crypto.subtle.verify) with the embedded public key; the private key is
// never part of the repository or the shipped bundle. Verification is fully offline.
//
// SECURITY-ALLOWLIST: crypto.subtle (crypto:webcrypto) is allowed in this module only.
import type { LicenseEdition, LicensePayload, StoredLicense } from '../shared/license';
import { sanitizeLicensePayload, sanitizeStoredLicense } from '../shared/license';
import { LICENSE_PUBLIC_KEY_SPKI_BASE64 } from './publicKey';

export type LicenseCheckCode =
  | 'valid'
  | 'demo'
  | 'expired'
  | 'invalid'
  | 'unsupported'
  | 'missing';

export type LicenseCheck =
  | { status: 'valid'; edition: LicenseEdition; payload: LicensePayload; daysLeft: number }
  | { status: 'demo'; edition: 'demo'; payload: LicensePayload; daysLeft: number }
  | { status: 'expired'; edition: LicenseEdition; payload: LicensePayload; expiredAt: number }
  | { status: 'invalid'; reason: string }
  | { status: 'unsupported'; reason: string };

/** Demo license is fully functional for evaluation; shown as «DEMO-лицензия» in the UI. */
export const TRIAL_DAYS = 14;
export const DAY_MS = 86_400_000;

const KEY_PREFIX = 'DD1-';
const MAX_KEY_LENGTH = 4096;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

let cachedKey: { publicKey: string; promise: Promise<CryptoKey> } | null = null;

function getSubtle(): SubtleCrypto | null {
  try {
    const cryptoObj = globalThis.crypto;
    if (cryptoObj && cryptoObj.subtle && typeof cryptoObj.subtle.verify === 'function') return cryptoObj.subtle;
  } catch {
    // ignore
  }
  return null;
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> | null {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function base64UrlToBytes(segment: string): Uint8Array<ArrayBuffer> | null {
  if (!BASE64URL_RE.test(segment) || segment.length % 4 === 1) return null;
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (segment.length % 4)) % 4);
  return base64ToBytes(padded);
}

function decodeUtf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function loadPublicKey(publicKeySpkiBase64: string): Promise<CryptoKey> {
  if (cachedKey && cachedKey.publicKey === publicKeySpkiBase64) return cachedKey.promise;
  const promise = (async () => {
    const subtle = getSubtle();
    if (!subtle) throw new Error('unsupported');
    const raw = base64ToBytes(publicKeySpkiBase64);
    if (!raw) throw new Error('unsupported');
    return subtle.importKey('spki', raw, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  })();
  cachedKey = { publicKey: publicKeySpkiBase64, promise };
  // A failed load must not stay cached forever.
  promise.catch(() => {
    if (cachedKey?.promise === promise) cachedKey = null;
  });
  return promise;
}

export interface ParsedLicenseKey {
  payloadSegment: string;
  payload: LicensePayload;
  signature: Uint8Array<ArrayBuffer>;
}

/** Splits and structurally validates a key without checking the signature. */
export function parseLicenseKey(rawKey: string): { ok: true; parsed: ParsedLicenseKey } | { ok: false; reason: string } {
  const key = rawKey.trim();
  if (key.length === 0) return { ok: false, reason: 'Ключ пуст.' };
  if (key.length > MAX_KEY_LENGTH) return { ok: false, reason: 'Ключ слишком длинный.' };
  if (/[\s\u0000-\u001f\u007f]/.test(key)) return { ok: false, reason: 'Ключ содержит недопустимые символы.' };
  if (!key.startsWith(KEY_PREFIX)) return { ok: false, reason: 'Ключ должен начинаться с DD1-.' };
  const rest = key.slice(KEY_PREFIX.length);
  const parts = rest.split('.');
  if (parts.length !== 2) return { ok: false, reason: 'Неверный формат ключа: ожидается DD1-<данные>.<подпись>.' };
  const payloadSegment = parts[0] ?? '';
  const signatureSegment = parts[1] ?? '';
  if (payloadSegment.length === 0 || signatureSegment.length === 0) return { ok: false, reason: 'Неверный формат ключа: пустая часть.' };

  const payloadBytes = base64UrlToBytes(payloadSegment);
  if (!payloadBytes) return { ok: false, reason: 'Данные ключа повреждены (base64url).' };
  const json = decodeUtf8(payloadBytes);
  if (json === null) return { ok: false, reason: 'Данные ключа повреждены (кодировка).' };
  let rawPayload: unknown;
  try {
    rawPayload = JSON.parse(json);
  } catch {
    return { ok: false, reason: 'Данные ключа повреждены (JSON).' };
  }
  const payload = sanitizeLicensePayload(rawPayload);
  if (!payload) return { ok: false, reason: 'Данные ключа не соответствуют формату лицензии.' };

  const signature = base64UrlToBytes(signatureSegment);
  if (!signature || signature.length !== 64) return { ok: false, reason: 'Подпись ключа повреждена.' };
  return { ok: true, parsed: { payloadSegment, payload, signature } };
}

/**
 * Verifies the ECDSA signature of a parsed key with the embedded production public key.
 * The optional argument is a test seam only: application code never passes it.
 */
export async function verifyLicenseSignature(
  parsed: ParsedLicenseKey,
  publicKeySpkiBase64: string = LICENSE_PUBLIC_KEY_SPKI_BASE64,
): Promise<'valid' | 'invalid' | 'unsupported'> {
  const subtle = getSubtle();
  if (!subtle) return 'unsupported';
  try {
    const key = await loadPublicKey(publicKeySpkiBase64);
    const data = new TextEncoder().encode(parsed.payloadSegment);
    const ok = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, parsed.signature, data);
    return ok ? 'valid' : 'invalid';
  } catch {
    return 'unsupported';
  }
}

export type LicenseEvaluation =
  | { status: 'valid'; edition: 'pro' | 'team'; payload: LicensePayload; daysLeft: number }
  | { status: 'demo'; edition: 'demo'; payload: LicensePayload; daysLeft: number }
  | { status: 'expired'; edition: LicenseEdition; payload: LicensePayload; expiredAt: number }
  | { status: 'invalid'; reason: string }
  | { status: 'unsupported'; reason: string };

/**
 * Full offline check of a key: format, signature, expiry. Never throws.
 * The optional public key argument is a test seam only.
 */
export async function verifyLicenseKey(
  rawKey: string,
  nowMs: number = Date.now(),
  publicKeySpkiBase64: string = LICENSE_PUBLIC_KEY_SPKI_BASE64,
): Promise<LicenseEvaluation> {
  const parsedResult = parseLicenseKey(rawKey);
  if (!parsedResult.ok) return { status: 'invalid', reason: parsedResult.reason };
  const signature = await verifyLicenseSignature(parsedResult.parsed, publicKeySpkiBase64);
  if (signature === 'unsupported') {
    return { status: 'unsupported', reason: 'Проверка подписи недоступна в этом окружении (нужен WebCrypto).' };
  }
  if (signature === 'invalid') return { status: 'invalid', reason: 'Подпись ключа не совпадает с ключом Dummy Deck.' };
  const { payload } = parsedResult.parsed;
  const nowSeconds = Math.floor(nowMs / 1000);
  if (payload.exp <= nowSeconds) {
    return { status: 'expired', edition: payload.edition, payload, expiredAt: payload.exp };
  }
  const daysLeft = Math.max(0, Math.ceil((payload.exp * 1000 - nowMs) / DAY_MS));
  if (payload.edition === 'demo') return { status: 'demo', edition: 'demo', payload, daysLeft };
  return { status: 'valid', edition: payload.edition, payload, daysLeft };
}

/** Re-verifies a stored license (the signature is never trusted from storage alone). */
export async function verifyStoredLicense(stored: StoredLicense | null, nowMs: number = Date.now()): Promise<LicenseEvaluation> {
  if (!stored) return { status: 'invalid', reason: 'Лицензия не активирована.' };
  const clean = sanitizeStoredLicense(stored);
  if (!clean) return { status: 'invalid', reason: 'Сохранённая лицензия повреждена.' };
  return verifyLicenseKey(clean.key, nowMs);
}

export interface TrialStatus {
  started: boolean;
  active: boolean;
  expired: boolean;
  daysLeft: number;
  startedAt: number | null;
}

/** Honest countdown of the one-time local trial: 14 full days from the stored start. */
export function trialStatus(trialStartedAt: number | null, nowMs: number = Date.now()): TrialStatus {
  if (trialStartedAt === null || !Number.isFinite(trialStartedAt) || trialStartedAt <= 0) {
    return { started: false, active: false, expired: false, daysLeft: 0, startedAt: null };
  }
  const remainingMs = trialStartedAt + TRIAL_DAYS * DAY_MS - nowMs;
  if (remainingMs <= 0) return { started: true, active: false, expired: true, daysLeft: 0, startedAt: trialStartedAt };
  const daysLeft = Math.max(1, Math.ceil(remainingMs / DAY_MS));
  return { started: true, active: true, expired: false, daysLeft: Math.min(TRIAL_DAYS, daysLeft), startedAt: trialStartedAt };
}

export interface AccessState {
  /** True when at least one Pro source is active: a valid Pro/Team license, the demo license or the trial. */
  pro: boolean;
  /** Which source grants Pro access. */
  source: 'license' | 'demo' | 'trial' | null;
  edition: LicenseEdition | null;
  daysLeft: number;
  trial: TrialStatus;
}

export interface AccessSnapshot {
  /** Verification result of the stored key; null when no key is activated. */
  evaluation: LicenseEvaluation | null;
  trial: TrialStatus;
  access: AccessState;
}

/** Evaluates the stored license and trial into a single access snapshot. */
export async function evaluateAccess(
  stored: StoredLicense | null,
  trialStartedAt: number | null,
  nowMs: number = Date.now(),
): Promise<AccessSnapshot> {
  const trial = trialStatus(trialStartedAt, nowMs);
  const evaluation = stored ? await verifyStoredLicense(stored, nowMs) : null;
  const access = accessFromEvaluation(evaluation ?? { status: 'invalid', reason: 'Лицензия не активирована.' }, trial);
  return { evaluation, trial, access };
}

/** Formats a license expiry (unix seconds) as DD.MM.YYYY in UTC. */
export function formatLicenseDate(unixSeconds: number): string {
  try {
    const iso = new Date(unixSeconds * 1000).toISOString();
    const [year = '', month = '', day = ''] = iso.slice(0, 10).split('-');
    return `${day}.${month}.${year}`;
  } catch {
    return '';
  }
}

/** Formats a trial end timestamp (unix ms) as DD.MM.YYYY in UTC. */
export function formatTrialEnd(startedAtMs: number): string {
  return formatLicenseDate(Math.floor((startedAtMs + TRIAL_DAYS * DAY_MS) / 1000));
}

export function accessFromEvaluation(evaluation: LicenseEvaluation, trial: TrialStatus): AccessState {
  if (evaluation.status === 'valid') {
    return { pro: true, source: 'license', edition: evaluation.edition, daysLeft: evaluation.daysLeft, trial };
  }
  if (evaluation.status === 'demo') {
    return { pro: true, source: 'demo', edition: 'demo', daysLeft: evaluation.daysLeft, trial };
  }
  if (trial.active) return { pro: true, source: 'trial', edition: null, daysLeft: trial.daysLeft, trial };
  return { pro: false, source: null, edition: null, daysLeft: 0, trial };
}

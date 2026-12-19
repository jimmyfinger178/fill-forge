import type { LicensePayload } from '../../src/shared/license';

export interface IssueArgs {
  edition?: string;
  name?: string;
  seats?: string;
  days?: string;
  exp?: string;
  id?: string;
  iat?: string;
  key?: string;
  json?: boolean;
}

export function formatExpiryDate(exp: number): string;
export function parseExpiryDate(raw: string): number;
export function signLicense(payload: LicensePayload, privateKeyPem: string): string;
export function buildPayload(args: IssueArgs, nowSeconds?: number): LicensePayload;

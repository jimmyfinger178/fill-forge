export interface GenerateLicenseKeypairOptions {
  publicPath?: string;
  privatePath?: string;
  force?: boolean;
}

export interface GenerateLicenseKeypairResult {
  publicKeyBase64: string;
  fingerprint: string;
  publicPath: string;
  privatePath: string;
}

export function renderPublicKeyModule(spkiBase64: string, fingerprint: string): string;
export function generateLicenseKeypair(options?: GenerateLicenseKeypairOptions): Promise<GenerateLicenseKeypairResult>;

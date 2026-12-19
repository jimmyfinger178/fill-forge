// Builds the e2e variant of the extension into dist-e2e/.
// The only difference from dist/ is the extra `http://127.0.0.1/*` host permission
// that lets Playwright's service-worker page drive the content script without
// user gesture (activeTab) during automated tests. Shipped builds never include it.
// Usage: node scripts/build-e2e.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildExtension } from './build.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export async function buildE2eExtension() {
  const templatePath = join(root, '.tmp-e2e-manifest.json');
  const manifest = JSON.parse(await readFile(join(root, 'src', 'manifest.json'), 'utf8'));
  manifest.host_permissions = ['http://127.0.0.1/*'];
  await writeFile(templatePath, JSON.stringify(manifest, null, 2), 'utf8');
  try {
    return await buildExtension({ outDir: resolve(root, 'dist-e2e'), manifestPath: templatePath });
  } finally {
    // Remove the temporary manifest template (it intentionally contains host_permissions
    // and must never live inside src/ or be picked up by the security audit).
    const { rm } = await import('node:fs/promises');
    await rm(templatePath, { force: true });
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const { outDir, manifest } = await buildE2eExtension();
  console.log(`Built ${manifest.name} ${manifest.version} (e2e, host_permissions=${JSON.stringify(manifest.host_permissions)}) -> ${outDir}`);
}

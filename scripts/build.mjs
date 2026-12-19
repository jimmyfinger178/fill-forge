// Builds the unpacked extension into dist/.
// Usage: node scripts/build.mjs
// Env: FILLFORGE_OUTDIR - output directory (default: dist)
//      FILLFORGE_MANIFEST - path to a manifest template (default: src/manifest.json)
import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** @param {{ outDir?: string, manifestPath?: string }} [options] */
export async function buildExtension(options = {}) {
  const outDir = resolve(root, options.outDir ?? process.env.FILLFORGE_OUTDIR ?? 'dist');
  const manifestPath = resolve(root, options.manifestPath ?? process.env.FILLFORGE_MANIFEST ?? 'src/manifest.json');
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  const common = {
    bundle: true,
    target: ['chrome110'],
    legalComments: 'none',
    logLevel: 'warning',
    absWorkingDir: root,
  };

  await Promise.all([
    build({
      ...common,
      entryPoints: ['src/content/index.ts'],
      format: 'iife',
      outfile: join(outDir, 'content.js'),
    }),
    build({
      ...common,
      entryPoints: ['src/background/index.ts'],
      format: 'esm',
      outfile: join(outDir, 'background.js'),
    }),
    build({
      ...common,
      entryPoints: ['src/popup/main.ts'],
      format: 'esm',
      outfile: join(outDir, 'popup.js'),
    }),
  ]);

  await cp(join(root, 'src/popup/popup.html'), join(outDir, 'popup.html'));
  await cp(join(root, 'src/popup/popup.css'), join(outDir, 'popup.css'));
  await cp(join(root, 'public/icons'), join(outDir, 'icons'), { recursive: true });

  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.version = pkg.version;
  await writeFile(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  return { outDir, manifest };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const { outDir, manifest } = await buildExtension();
  console.log(`Built ${manifest.name} ${manifest.version} -> ${outDir}`);
}

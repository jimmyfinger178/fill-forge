// Security audit of the shipped code. Run: npm run check:security
// Checks source files and built bundle for forbidden APIs/patterns and validates the manifest.
import { readdir, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const ALLOWED_PERMISSIONS = ['activeTab', 'storage', 'scripting', 'contextMenus'];
const FORBIDDEN_MANIFEST_KEYS = [
  'host_permissions',
  'optional_host_permissions',
  'content_scripts',
  'web_accessible_resources',
  'externally_connectable',
  'update_url',
  'key',
  'oauth2',
  'sandbox',
  'chrome_url_overrides',
  'tts_engine',
  'native_messaging',
];

const FORBIDDEN_SOURCE_PATTERNS = [
  ['network:fetch', /\bfetch\s*\(/],
  ['network:xhr', /\bXMLHttpRequest\b/],
  ['network:websocket', /\bWebSocket\b/],
  ['network:eventsource', /\bEventSource\b/],
  ['network:beacon', /\bsendBeacon\b/],
  ['network:importScripts', /\bimportScripts\s*\(/],
  ['network:dynamic-import', /\bimport\s*\(/],
  ['network:rtc', /\bRTCPeerConnection\b/],
  ['code:eval', /\beval\s*\(/],
  ['code:new-function', /\bnew\s+Function\b/],
  ['code:string-timer', /\bset(?:Timeout|Interval)\s*\(\s*['"`]/],
  ['dom:innerHTML', /\binnerHTML\b/],
  ['dom:outerHTML', /\bouterHTML\b/],
  ['dom:insertAdjacentHTML', /\binsertAdjacentHTML\b/],
  ['dom:document-write', /\bdocument\s*\.\s*write(?:ln)?\s*\(/],
  ['dom:createContextualFragment', /\bcreateContextualFragment\b/],
  ['dom:srcdoc', /\bsrcdoc\b/],
  ['dom:execCommand', /\bexecCommand\s*\(/],
  ['storage:sync', /\bstorage\s*\.\s*sync\b/],
  ['chrome:tabs-update-url', /\btabs\s*\.\s*update\s*\(/],
  ['chrome:cookies', /\bcookies\s*\./],
  ['chrome:webrequest', /\bwebRequest\b/],
  ['chrome:declarativeNetRequest', /\bdeclarativeNetRequest\b/],
  ['chrome:downloads', /\bdownloads\s*\./],
  ['chrome:history', /\bhistory\s*\.\s*(?:search|getVisits|addUrl)\b/],
  ['chrome:bookmarks', /\bbookmarks\s*\./],
  ['chrome:identity', /\bidentity\s*\./],
  // WebCrypto, Blob downloads and object URLs are allowed only where explicitly allowlisted below.
  ['crypto:subtle', /\bcrypto\s*\.\s*subtle\b|\bsubtle\s*\.\s*(?:verify|sign|importKey|exportKey|generateKey|digest|encrypt|decrypt)\b/],
  ['api:blob', /\bnew\s+Blob\s*\(/],
  ['api:object-url', /\bURL\s*\.\s*createObjectURL\b/],
];

// `.value` may only be assigned (`el.value = ...`), never read.
const VALUE_ASSIGNMENT = /\.\s*value\s*=(?!=)/;

// `value` is an ordinary data property of rule records (not a page field): destructuring
// `const { value } = rule` and `{ value }` helpers in rule-model code are not DOM reads.
// The write-only value scan applies to every other file under src/content/ and src/core/.
const RULE_MODEL_FILES = new Set(['src/core/rules/model.ts', 'src/core/rules/serialize.ts', 'src/core/rules/apply.ts']);

// Point exceptions to the forbidden-pattern list, each with a reason. Everything not listed
// here stays forbidden in src/ and in the built bundles.
const PATTERN_ALLOWLIST = [
  // WebCrypto ECDSA P-256 verification of the offline license signature (no network, no keys exported).
  { file: 'src/pro/license.ts', rule: 'crypto:subtle', reason: 'offline license signature verification (ECDSA P-256)' },
  // Report export builds a local JSON/CSV file and triggers a download without any network or chrome.downloads.
  { file: 'src/pro/report-export.ts', rule: 'api:blob', reason: 'local report export via Blob + a[download], no network' },
  { file: 'src/pro/report-export.ts', rule: 'api:object-url', reason: 'local report export via Blob + a[download], no network' },
  // The same three allowlisted APIs after esbuild bundles the pro modules into the popup script.
  { file: 'dist/popup.js', rule: 'crypto:subtle', reason: 'bundled src/pro/license.ts' },
  { file: 'dist/popup.js', rule: 'api:blob', reason: 'bundled src/pro/report-export.ts' },
  { file: 'dist/popup.js', rule: 'api:object-url', reason: 'bundled src/pro/report-export.ts' },
];

function isPatternAllowed(rel, rule) {
  return PATTERN_ALLOWLIST.some((entry) => entry.file === rel && entry.rule === rule);
}

// Private key material must never ship in src/ or dist/ and must never be committed.
// The only tolerated copy in the working tree is the fixture-only test key.
const PRIVATE_KEY_RE = /-----BEGIN (?:EC |RSA |ENCRYPTED )?PRIVATE KEY-----/;
const PRIVATE_KEY_ALLOWLIST = new Set(['tests/fixtures/license/private.pem']);
const TEST_ONLY_DIR = 'tests/fixtures/';

// `.value` may only be assigned (`el.value = ...`), never read.

async function walk(dir, filter, options = {}) {
  /** @type {string[]} */
  const out = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  const skipDirs = options.skipDirs ?? new Set();
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue;
      out.push(...(await walk(full, filter, options)));
    } else if (filter(full)) out.push(full);
  }
  return out;
}

function stripComments(source) {
  // Good enough for our own code: removes block and line comments, keeps strings intact.
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:\\])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
}

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length;
}

/** @type {{file:string,line:number,rule:string,excerpt:string}[]} */
const violations = [];

function checkPatterns(rel, source, rules, options = {}) {
  const code = stripComments(source);
  for (const [name, re] of rules) {
    if (options.useAllowlist && isPatternAllowed(rel, name)) continue;
    const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    let match;
    while ((match = global.exec(code)) !== null) {
      violations.push({ file: rel, line: lineOf(code, match.index), rule: name, excerpt: match[0].trim() });
      if (match[0].length === 0) global.lastIndex++;
    }
  }
}

function checkValueReads(rel, source) {
  const code = stripComments(source);
  const re = /\.\s*value\b/g;
  let match;
  while ((match = re.exec(code)) !== null) {
    const tail = code.slice(match.index, match.index + 40);
    if (!VALUE_ASSIGNMENT.test(tail)) {
      violations.push({
        file: rel,
        line: lineOf(code, match.index),
        rule: 'write-only:value-read',
        excerpt: code.slice(Math.max(0, match.index - 20), match.index + 20).replace(/\s+/g, ' '),
      });
    }
  }
}

function toPosix(p) {
  return p.split(sep).join('/');
}

async function main() {
  const srcFiles = await walk(join(root, 'src'), (f) => f.endsWith('.ts') || f.endsWith('.json') || f.endsWith('.html') || f.endsWith('.css'));

  for (const file of srcFiles) {
    const rel = toPosix(relative(root, file));
    const source = await readFile(file, 'utf8');

    if (rel.endsWith('.ts')) {
      checkPatterns(rel, source, FORBIDDEN_SOURCE_PATTERNS, { useAllowlist: true });
      // Write-only guarantee applies to every file that works with page DOM.
      // Pure rule-model files handle user rule records (a `value` data property), not page fields.
      if ((rel.startsWith('src/content/') || rel.startsWith('src/core/')) && !RULE_MODEL_FILES.has(rel)) {
        checkValueReads(rel, source);
      }
      // URL literals are allowed only in generator data (they are generated values, never fetched)
      // and in the manifest's public homepage_url (a clickable store/homepage link, never fetched).
      const isHomepageUrl = (index) => rel === 'src/manifest.json' && /"homepage_url"\s*:\s*"[^"]*$/.test(code.slice(Math.max(0, index - 60), index));
      if (!rel.startsWith('src/core/generators/')) {
        const code = stripComments(source);
        const urlRe = /https?:\/\//g;
        let m;
        while ((m = urlRe.exec(code)) !== null) {
          if (isHomepageUrl(m.index)) continue;
          violations.push({ file: rel, line: lineOf(code, m.index), rule: 'network:url-literal', excerpt: code.slice(m.index, m.index + 40) });
        }
      }
    }
  }

  // ---- Manifest audit ----
  const manifestPath = join(root, 'src', 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const manifestProblems = [];
  if (manifest.manifest_version !== 3) manifestProblems.push('manifest_version must be 3');
  for (const key of FORBIDDEN_MANIFEST_KEYS) {
    if (key in manifest) manifestProblems.push(`forbidden key present: ${key}`);
  }
  const perms = manifest.permissions ?? [];
  for (const p of perms) {
    if (!ALLOWED_PERMISSIONS.includes(p)) manifestProblems.push(`unexpected permission: ${p}`);
  }
  for (const p of ALLOWED_PERMISSIONS) {
    if (!perms.includes(p)) manifestProblems.push(`missing required permission: ${p}`);
  }
  if (manifest.optional_permissions && manifest.optional_permissions.length > 0) {
    manifestProblems.push('optional_permissions are not allowed');
  }
  if (Array.isArray(manifest.content_security_policy)) {
    manifestProblems.push('content_security_policy must use the object form');
  }
  for (const problem of manifestProblems) {
    violations.push({ file: 'src/manifest.json', line: 1, rule: 'manifest', excerpt: problem });
  }

  // ---- HTML/CSS audit (sources and built output) ----
  const webFiles = [
    ...(await walk(join(root, 'src'), (f) => f.endsWith('.html') || f.endsWith('.css'))),
    ...(await walk(join(root, 'dist'), (f) => f.endsWith('.html') || f.endsWith('.css') || f.endsWith('.json'))),
  ];
  for (const file of webFiles) {
    const rel = toPosix(relative(root, file));
    const source = await readFile(file, 'utf8');
    // The manifest's homepage_url is a public link shown in the browser UI; it is never fetched
    // by the extension. Strip that single string before the external-URL scan.
    const scanned = rel.endsWith('manifest.json') ? source.replace(/("homepage_url"\s*:\s*")[^"]*(")/g, '$1$2') : source;
    if (/https?:\/\//i.test(scanned)) {
      violations.push({ file: rel, line: lineOf(scanned, scanned.search(/https?:\/\//i)), rule: 'network:external-url', excerpt: scanned.match(/https?:\/\/[^\s"'<>]+/i)?.[0] ?? '' });
    }
    if (/\son[a-z]+\s*=/i.test(source) && rel.endsWith('.html')) {
      violations.push({ file: rel, line: 1, rule: 'dom:inline-handler', excerpt: 'inline event handler' });
    }
    if (/@import\b/i.test(source) || /\burl\s*\(/i.test(source) && rel.endsWith('.css')) {
      violations.push({ file: rel, line: 1, rule: 'network:css-resource', excerpt: '@import/url() in css' });
    }
    if (rel.endsWith('.html') && /<script[^>]+src\s*=\s*["'](?!popup\.js)/i.test(source)) {
      violations.push({ file: rel, line: 1, rule: 'network:html-script-src', excerpt: 'external script tag' });
    }
    if (rel.endsWith('.html')) {
      const linkRe = /<link\b[^>]*>/gi;
      let linkMatch;
      while ((linkMatch = linkRe.exec(source)) !== null) {
        const tag = linkMatch[0];
        const isLocalStylesheet = /rel\s*=\s*["']stylesheet["']/i.test(tag) && /href\s*=\s*["'](?!\/\/|[a-z][a-z0-9+.-]*:|https?:)[^"']+\.css["']/i.test(tag);
        if (!isLocalStylesheet) {
          violations.push({ file: rel, line: lineOf(source, linkMatch.index), rule: 'network:html-link', excerpt: tag.slice(0, 80) });
        }
      }
    }
  }

  // ---- Landing page audit (site/) ----
  // The landing page is published on GitHub Pages: it must not load any external resources
  // (no remote fonts, scripts, images or CSS @import/url()). Links (<a href>) are allowed.
  const siteFiles = await walk(join(root, 'site'), (f) => f.endsWith('.html') || f.endsWith('.css'));
  for (const file of siteFiles) {
    const rel = toPosix(relative(root, file));
    const source = await readFile(file, 'utf8').catch(() => null);
    if (source === null) continue;
    if (/\son[a-z]+\s*=/i.test(source) && rel.endsWith('.html')) {
      violations.push({ file: rel, line: 1, rule: 'dom:inline-handler', excerpt: 'inline event handler' });
    }
    if (rel.endsWith('.css') && (/@import\b/i.test(source) || /\burl\s*\(/i.test(source))) {
      violations.push({ file: rel, line: 1, rule: 'network:css-resource', excerpt: '@import/url() in css' });
    }
    if (rel.endsWith('.html')) {
      const tagRe = /<(?:img|script|iframe|source|video|audio|embed|object|link)\b[^>]*>/gi;
      let tagMatch;
      while ((tagMatch = tagRe.exec(source)) !== null) {
        const tag = tagMatch[0];
        if (/^<iframe/i.test(tag)) {
          violations.push({ file: rel, line: lineOf(source, tagMatch.index), rule: 'site:iframe', excerpt: tag.slice(0, 80) });
        }
        for (const ref of tag.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
          const target = ref[1] ?? '';
          if (target.startsWith('#')) continue;
          if (/^(?:https?:)?\/\//i.test(target) || /^(?:data|javascript|blob):/i.test(target)) {
            violations.push({ file: rel, line: lineOf(source, tagMatch.index), rule: 'site:external-resource', excerpt: tag.slice(0, 80) });
          } else if (!existsSync(join(root, rel, '..', target.split(/[?#]/)[0]))) {
            violations.push({ file: rel, line: lineOf(source, tagMatch.index), rule: 'site:missing-resource', excerpt: tag.slice(0, 80) });
          }
        }
      }
      // Inline <script> or style attributes would require 'unsafe-inline' in the Pages CSP.
      if (/<script\b(?![^>]*\bsrc=)/i.test(source) || /\sstyle\s*=/i.test(source)) {
        violations.push({ file: rel, line: 1, rule: 'site:inline-code', excerpt: 'inline script or style attribute' });
      }
    }
  }

  // ---- Private key material audit ----
  // 1) src/ and dist/ must never contain private keys (public keys and the FF1- format are fine).
  for (const file of srcFiles) {
    const rel = toPosix(relative(root, file));
    const source = await readFile(file, 'utf8');
    if (PRIVATE_KEY_RE.test(source)) {
      violations.push({ file: rel, line: lineOf(source, source.search(PRIVATE_KEY_RE)), rule: 'secrets:private-key', excerpt: 'private key material in shipped sources' });
    }
  }
  // 2) No private key outside .secrets/ (gitignored) and the fixture-only test key.
  const repoFiles = await walk(root, () => true, {
    skipDirs: new Set(['node_modules', '.git', 'dist', 'dist-e2e', 'release', 'test-results', 'playwright-report', '.secrets']),
  });
  for (const file of repoFiles) {
    const rel = toPosix(relative(root, file));
    if (PRIVATE_KEY_ALLOWLIST.has(rel)) continue;
    let source;
    try {
      const info = await stat(file);
      if (info.size > 2_000_000) continue;
      source = await readFile(file, 'utf8');
    } catch {
      continue;
    }
    if (PRIVATE_KEY_RE.test(source)) {
      violations.push({ file: rel, line: lineOf(source, source.search(PRIVATE_KEY_RE)), rule: 'secrets:private-key', excerpt: 'private key material outside .secrets/ (and not an allowlisted test fixture)' });
    }
  }
  // 3) Test-only key material must stay inside tests/fixtures/.
  for (const rel of PRIVATE_KEY_ALLOWLIST) {
    if (!rel.startsWith(TEST_ONLY_DIR)) {
      violations.push({ file: 'scripts/check-security.mjs', line: 1, rule: 'secrets:allowlist', excerpt: `only ${TEST_ONLY_DIR}… may be allowlisted` });
    }
  }
  // 4) .secrets/ must be gitignored so the production private key can never be committed.
  let gitignore = '';
  try {
    gitignore = await readFile(join(root, '.gitignore'), 'utf8');
  } catch {
    gitignore = '';
  }
  if (!/^\s*\.secrets\/?\s*$/m.test(gitignore)) {
    violations.push({ file: '.gitignore', line: 1, rule: 'secrets:gitignore', excerpt: '.secrets/ must be listed in .gitignore' });
  }

  // ---- Built bundle audit ----
  const distDir = join(root, 'dist');
  let distExists = false;
  try {
    distExists = (await stat(distDir)).isDirectory();
  } catch {
    distExists = false;
  }
  if (distExists) {
    const built = await walk(distDir, (f) => f.endsWith('.js'));
    for (const file of built) {
      const rel = toPosix(relative(root, file));
      const source = await readFile(file, 'utf8');
      checkPatterns(rel, source, FORBIDDEN_SOURCE_PATTERNS.filter(([name]) => name !== 'network:dynamic-import'), { useAllowlist: true });
      if (PRIVATE_KEY_RE.test(source)) {
        violations.push({ file: rel, line: lineOf(source, source.search(PRIVATE_KEY_RE)), rule: 'secrets:private-key', excerpt: 'private key material in the built bundle' });
      }
      // dynamic import() in a classic content script bundle would be a runtime fetch
      if (/\bimport\s*\(/.test(stripComments(source))) {
        violations.push({ file: rel, line: 1, rule: 'network:dynamic-import', excerpt: 'import(' });
      }
    }
    const builtManifest = JSON.parse(await readFile(join(distDir, 'manifest.json'), 'utf8'));
    for (const key of FORBIDDEN_MANIFEST_KEYS) {
      if (key in builtManifest) violations.push({ file: 'dist/manifest.json', line: 1, rule: 'manifest', excerpt: `forbidden key present: ${key}` });
    }
    if (builtManifest.host_permissions) {
      violations.push({ file: 'dist/manifest.json', line: 1, rule: 'manifest', excerpt: 'host_permissions present' });
    }
  }

  if (violations.length > 0) {
    console.error(`Security check FAILED: ${violations.length} violation(s)`);
    for (const v of violations) console.error(`  ${v.file}:${v.line} [${v.rule}] ${v.excerpt}`);
    process.exit(1);
  }

  console.log('Security check passed.');
  console.log(`  source files scanned: ${srcFiles.length}`);
  console.log(`  manifest permissions: ${perms.join(', ') || '(none)'}`);
  console.log('  no network APIs, no unsafe DOM sinks, no value reads, no forbidden permissions');
}

await main();

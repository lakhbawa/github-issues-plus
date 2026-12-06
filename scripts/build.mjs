// Builds the extension into dist/. Usage: node scripts/build.mjs [--watch] [--dev]
import { build, context } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// GIP_OUT / GIP_API_BASE exist only for the end-to-end tests (mock API server).
const dist = process.env.GIP_OUT ? join(root, process.env.GIP_OUT) : join(root, 'dist');
const apiBase = process.env.GIP_API_BASE;
const watch = process.argv.includes('--watch');
const dev = process.argv.includes('--dev') || watch;

/** Budget for the script that loads on every GitHub page. */
const CORE_BUDGET_GZIP = 12 * 1024;

const common = {
  bundle: true,
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  target: 'chrome111',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  legalComments: 'none',
  logLevel: 'warning',
  define: {
    'process.env.NODE_ENV': dev ? '"development"' : '"production"',
    __GIP_API_BASE__: JSON.stringify(apiBase ?? 'https://api.github.com'),
  },
};

const configs = [
  // Runs on every GitHub page: must stay tiny. Classic script, as content scripts require.
  { ...common, entryPoints: { content: 'src/content/index.ts' }, outdir: dist, format: 'iife', metafile: true },
  // Loaded on demand with import(chrome.runtime.getURL(...)). Shared code goes to chunks/.
  {
    ...common,
    entryPoints: { editor: 'src/content/lazy/editor.tsx', 'quick-edit': 'src/content/lazy/quick-edit.tsx', notifications: 'src/content/lazy/notifications.tsx', search: 'src/content/lazy/search.tsx', inbox: 'src/content/lazy/inbox.ts' },
    outdir: join(dist, 'lazy'),
    format: 'esm',
    splitting: true,
    chunkNames: 'chunks/[name]-[hash]',
    metafile: true,
  },
  { ...common, entryPoints: { background: 'src/background/service-worker.ts' }, outdir: dist, format: 'esm' },
  {
    ...common,
    entryPoints: { options: 'src/options/options.tsx', popup: 'src/popup/popup.tsx' },
    outdir: dist,
    format: 'esm',
    splitting: true,
    chunkNames: 'chunks/[name]-[hash]',
  },
];

function copyStatic() {
  cpSync(join(root, 'public'), dist, { recursive: true });
  if (apiBase) {
    const manifestPath = join(dist, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.host_permissions.push(`${apiBase}/*`);
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  }
}

function report(results) {
  const rows = [];
  for (const r of results) {
    for (const file of Object.keys(r.metafile?.outputs ?? {})) {
      const abs = join(root, file);
      const size = statSync(abs).size;
      const gz = gzipSync(readFileSync(abs)).length;
      rows.push({ file: relative(dist, abs), kb: (size / 1024).toFixed(1), gzipKb: (gz / 1024).toFixed(1), gz });
    }
  }
  console.log('\nBundle sizes (only content.js loads on page load; lazy/* loads on first hover/click):');
  for (const r of rows) console.log(`  ${r.file.padEnd(40)} ${r.kb.padStart(7)} KB  ${r.gzipKb.padStart(6)} KB gzip`);
  const core = rows.find((r) => r.file === 'content.js');
  if (core && core.gz > CORE_BUDGET_GZIP) {
    console.error(`\n✗ content.js is ${core.gzipKb} KB gzip, over the ${CORE_BUDGET_GZIP / 1024} KB budget.`);
    process.exitCode = 1;
  }
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
copyStatic();

if (watch) {
  for (const c of configs) {
    const ctx = await context({ ...c, absWorkingDir: root });
    await ctx.watch();
  }
  console.log('Watching for changes… (reload the extension in chrome://extensions after edits)');
} else {
  const results = await Promise.all(configs.map((c) => build({ ...c, absWorkingDir: root })));
  report(results);
  console.log(`\nBuilt to ${relative(process.cwd(), dist) || dist}/`);
}

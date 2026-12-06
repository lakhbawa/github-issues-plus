// Builds the extension and zips dist/ into release/github-issues-plus-v<version>.zip, ready to
// attach to a GitHub Release. Usage: node scripts/package.mjs [--version 1.2.3]
// --version stamps that version into the packaged manifest (the release workflow picks the next
// free patch number); by default the version in public/manifest.json is used.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = JSON.parse(readFileSync(join(root, 'public', 'manifest.json'), 'utf8')).version;
const i = process.argv.indexOf('--version');
const version = i > 0 ? (process.argv[i + 1] ?? '').replace(/^v/, '') : base;
if (!/^\d+(\.\d+){0,3}$/.test(version)) throw new Error(`Not a valid extension version: "${version}"`);

// A release always builds against the real GitHub API into dist/ (drop the e2e-only overrides).
const { GIP_OUT, GIP_API_BASE, ...env } = process.env;
execFileSync('node', [join(root, 'scripts', 'build.mjs')], { cwd: root, stdio: 'inherit', env });

const dist = join(root, 'dist');
const manifestPath = join(dist, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.version = version;
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

const outDir = join(root, 'release');
const zip = join(outDir, `github-issues-plus-v${version}.zip`);
mkdirSync(outDir, { recursive: true });
rmSync(zip, { force: true });
// Zip the contents of dist/ (manifest.json at the top level, as Chrome expects).
execFileSync('zip', ['-r', '-X', '-q', zip, '.'], { cwd: dist, stdio: 'inherit' });
console.log(`\nPackaged ${zip.slice(root.length + 1)}`);

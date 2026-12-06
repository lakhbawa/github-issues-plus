// End-to-end test: loads the built extension into Chromium, serves a fixture issue page at a
// real github.com URL, and points the extension's API calls at a local mock server.
// Usage: npm run e2e
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// Playwright may be installed globally; CommonJS resolution also checks NODE_PATH.
const { chromium } = createRequire(import.meta.url)('playwright');

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ISSUE_URL = 'https://github.com/acme/app/issues/1';

// ---------- mock GitHub API ----------
const state = {
  issue: { number: 1, title: 'Improve onboarding', body: '## Tasks\n\n- [x] Write spec\n- [ ] Build UI', updated_at: '2026-01-01T00:00:00Z', user: { login: 'me' }, labels: [], assignees: [], milestone: null },
  comments: {
    2002: { id: 2002, body: 'First comment', updated_at: '2026-01-01T00:00:00Z', user: { login: 'me' } },
    2003: { id: 2003, body: 'Someone else wrote this', updated_at: '2026-01-01T00:00:00Z', user: { login: 'other' } },
  },
  canPush: false,
  patches: [],
};
let clock = 1;
const stamp = () => `2026-01-01T00:00:${String(clock++).padStart(2, '0')}Z`;

function renderMd(md) {
  // Just enough of GitHub's renderer for the fixture.
  return md
    .split('\n')
    .map((l) => {
      const t = /^- \[([ x])\] (.*)$/.exec(l);
      if (t) return `<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" disabled ${t[1] === 'x' ? 'checked' : ''}> ${t[2]}</li></ul>`;
      const h = /^(#{1,6}) (.*)$/.exec(l);
      if (h) return `<h${h[1].length}>${h[2]}</h${h[1].length}>`;
      return l ? `<p>${l}</p>` : '';
    })
    .join('');
}

const server = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const body = raw ? JSON.parse(raw) : undefined;
    const send = (code, data, type = 'application/json') => {
      res.writeHead(code, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' });
      res.end(type === 'application/json' ? JSON.stringify(data) : data);
    };
    if (req.headers.authorization !== 'Bearer test-token') return send(401, { message: 'Bad credentials' });
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    if (req.method === 'GET' && p === '/user') return send(200, { login: 'me', avatar_url: '' });
    if (req.method === 'GET' && p === '/repos/acme/app') return send(200, { permissions: { push: state.canPush } });
    if (p === '/repos/acme/app/issues/1') {
      if (req.method === 'PATCH') {
        state.patches.push({ path: p, body });
        Object.assign(state.issue, body, { updated_at: stamp() });
        if (body.labels) state.issue.labels = body.labels.map((name) => ({ name, color: 'd73a4a' }));
      }
      return send(200, state.issue);
    }
    const cm = /^\/repos\/acme\/app\/issues\/comments\/(\d+)$/.exec(p);
    if (cm) {
      const c = state.comments[cm[1]];
      if (!c) return send(404, { message: 'Not Found' });
      if (req.method === 'PATCH') {
        state.patches.push({ path: p, body });
        Object.assign(c, body, { updated_at: stamp() });
      }
      return send(200, c);
    }
    if (req.method === 'POST' && p === '/markdown') return send(200, renderMd(body.text), 'text/html');
    if (p === '/repos/acme/app/labels') return send(200, [{ name: 'bug', color: 'd73a4a' }, { name: 'enhancement', color: 'a2eeef' }]);
    if (p === '/repos/acme/app/assignees') return send(200, [{ login: 'me', avatar_url: 'https://example.com/a.png?v=4' }]);
    if (p === '/repos/acme/app/milestones') return send(200, [{ number: 1, title: 'v1', state: 'open' }]);
    send(404, { message: 'Not Found' });
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const apiBase = `http://127.0.0.1:${server.address().port}`;

// ---------- build ----------
execFileSync('node', ['scripts/build.mjs'], { cwd: root, env: { ...process.env, GIP_OUT: 'dist-e2e', GIP_API_BASE: apiBase }, stdio: 'inherit' });
const extPath = join(root, 'dist-e2e');
const fixture = readFileSync(join(root, 'tests', 'e2e', 'fixture-issue.html'), 'utf8');

// ---------- browser ----------
const userDataDir = mkdtempSync(join(tmpdir(), 'gip-e2e-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`],
});
await context.route('https://github.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: fixture }));
await context.route('https://avatars.githubusercontent.com/**', (route) => route.fulfill({ status: 200, body: '' }));

let sw = context.serviceWorkers()[0];
if (!sw) sw = await context.waitForEvent('serviceworker');
const extId = new URL(sw.url()).host;

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push(['✓', name]);
  } catch (e) {
    results.push(['✗', name, e]);
  }
}
const lastPatch = () => state.patches[state.patches.length - 1];
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
// End of document: Ctrl+End on Windows/Linux, ⌘+↓ on macOS (⌘+End does nothing there).
const docEnd = process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End';

try {
  // The install handler opens the options page by itself; use our own tab.
  const options = await context.newPage();
  await step('options page connects a token', async () => {
    await options.goto(`chrome-extension://${extId}/options.html`);
    await options.fill('input[type=password]', 'test-token');
    await options.click('button[type=submit]');
    await options.getByText('Connected as @me').waitFor({ timeout: 5000 });
  });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.goto(ISSUE_URL);
  const issueBody = page.locator('[data-testid="issue-body"] > .markdown-body');
  const comment1 = page.locator('#c1 > div > .markdown-body');

  await step('core script marks the description and comments as editable', async () => {
    await issueBody.and(page.locator('[data-gip-editable]')).waitFor({ timeout: 5000 });
    assert.equal(await comment1.getAttribute('data-gip-target'), '2002');
    assert.equal(await page.locator('#c2 .markdown-body').getAttribute('data-gip-target'), '2003');
  });

  await step('progress bar shows 1 / 2 done', async () => {
    await page.locator('.gip-progress-label', { hasText: '1 / 2 done' }).waitFor({ timeout: 3000 });
  });

  await step('ticking a box in view mode saves straight away', async () => {
    await issueBody.locator('input[type=checkbox]').nth(1).click();
    await page.locator('.gip-progress-label', { hasText: '2 / 2 done' }).waitFor({ timeout: 3000 });
    await waitFor(() => lastPatch()?.body.body === '## Tasks\n\n- [x] Write spec\n- [x] Build UI');
    assert.equal(await issueBody.locator('input[type=checkbox]').nth(1).isChecked(), true);
  });

  await step('clicking the description opens a live-rendered editor (no tabs)', async () => {
    await issueBody.locator('h2').click();
    await page.locator('.gip-editor .ProseMirror').waitFor({ timeout: 5000 });
    assert.equal(await page.locator('.gip-editor .ProseMirror h2').textContent(), 'Tasks');
    assert.equal(await page.locator('.gip-editor .ProseMirror ul[data-type="taskList"] li').count(), 2);
    assert.equal(await issueBody.isVisible(), false);
  });

  await step('"[] " starts a checklist item and Ctrl/⌘+Enter saves', async () => {
    const pm = page.locator('.gip-editor .ProseMirror');
    await pm.press(docEnd);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter'); // leave the list
    await page.keyboard.type('Notes:');
    await page.keyboard.press('Enter');
    await page.keyboard.type('[] Ship it');
    assert.equal(await pm.locator('ul[data-type="taskList"]').count(), 2);
    await page.keyboard.press(`${mod}+Enter`);
    await page.locator('.gip-editor').waitFor({ state: 'detached', timeout: 5000 });
    const saved = lastPatch().body.body;
    assert.match(saved, /- \[ \] Ship it/);
    assert.match(saved, /^## Tasks\n\n- \[x\] Write spec\n- \[x\] Build UI/);
    await page.locator('.gip-progress-label', { hasText: '2 / 3 done' }).waitFor({ timeout: 3000 });
  });

  await step('slash menu inserts a checklist; Add item button adds rows', async () => {
    await comment1.click();
    const pm = page.locator('.gip-editor .ProseMirror');
    await pm.waitFor({ timeout: 5000 });
    await pm.press(docEnd);
    await page.keyboard.press('Enter');
    await page.keyboard.type('/check');
    await page.locator('.gip-slash-item[aria-selected="true"]', { hasText: 'Checklist' }).waitFor({ timeout: 2000 });
    await page.keyboard.press('Enter');
    await page.keyboard.type('Alpha');
    await page.locator('.gip-add-item').click();
    await page.keyboard.type('Beta');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Gamma');
    await page.locator('.gip-btn-primary').click();
    await page.locator('.gip-editor').waitFor({ state: 'detached', timeout: 5000 });
    assert.equal(lastPatch().path, '/repos/acme/app/issues/comments/2002');
    assert.equal(lastPatch().body.body, 'First comment\n\n- [ ] Alpha\n- [ ] Beta\n- [ ] Gamma');
  });

  await step("someone else's comment is not editable without push access", async () => {
    const before = state.patches.length;
    await page.locator('#c2 .markdown-body').click();
    await page.getByText('You can only edit your own comments').waitFor({ timeout: 5000 });
    assert.equal(await page.locator('.gip-editor').count(), 0);
    assert.equal(state.patches.length, before);
  });

  await step('Esc cancels without saving when nothing changed', async () => {
    const before = state.patches.length;
    await comment1.click();
    await page.locator('.gip-editor .ProseMirror').waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.locator('.gip-editor').waitFor({ state: 'detached', timeout: 3000 });
    assert.equal(state.patches.length, before);
  });

  await step('clicking the title renames the issue', async () => {
    await page.locator('[data-testid="issue-title"]').click();
    await page.locator('.gip-title-input').fill('Improve onboarding flow');
    await page.keyboard.press('Enter');
    await waitFor(() => lastPatch()?.body.title === 'Improve onboarding flow');
    assert.equal(await page.locator('[data-testid="issue-title"]').textContent(), 'Improve onboarding flow');
  });

  await step('quick edit adds a label from the keyboard', async () => {
    await page.locator('.gip-quick-btn').click();
    await page.locator('.gip-qe-item').first().waitFor({ timeout: 5000 });
    await page.keyboard.type('bug');
    await page.keyboard.press('Enter');
    await page.keyboard.press(`${mod}+Enter`);
    await waitFor(() => Array.isArray(lastPatch()?.body.labels));
    assert.deepEqual(lastPatch().body.labels, ['bug']);
  });

  await step('no page errors', async () => {
    assert.deepEqual(errors.map(String), []);
  });
} finally {
  await context.close();
  server.close();
  rmSync(userDataDir, { recursive: true, force: true });
}

for (const [mark, name, err] of results) {
  console.log(`${mark} ${name}`);
  if (err) console.log(`    ${String(err.message ?? err).split('\n').join('\n    ')}`);
}
const failed = results.filter((r) => r[0] === '✗').length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

async function waitFor(cond, timeout = 5000) {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeout) throw new Error('Timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 50));
  }
}

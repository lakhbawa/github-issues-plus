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
  // Notifications API (filled in once the server knows its own address).
  threads: [],
  notifModified: 'Sun, 06 Dec 2026 10:00:00 GMT',
  notif304: 0,
  notifReads: [],
};
const thread = (id, reason, extra = {}) => ({
  id,
  unread: true,
  reason,
  updated_at: new Date().toISOString(),
  subject: { title: `Thread ${id}`, url: `${apiBase}/repos/acme/app/issues/1`, latest_comment_url: `${apiBase}/repos/acme/app/issues/comments/2003`, type: 'Issue' },
  repository: { full_name: 'acme/app', html_url: 'https://github.com/acme/app' },
  ...extra,
});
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
    const auth = req.headers.authorization;
    if (auth !== 'Bearer test-token' && auth !== 'Bearer notif-token') return send(401, { message: 'Bad credentials' });
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    if (p === '/notifications' && req.method === 'GET') {
      if (auth !== 'Bearer notif-token') return send(403, { message: 'Resource not accessible by personal access token' });
      if (req.headers['if-modified-since'] === state.notifModified) {
        state.notif304++;
        res.writeHead(304, { 'Last-Modified': state.notifModified });
        return res.end();
      }
      const all = url.searchParams.get('all') === 'true';
      res.writeHead(200, { 'Content-Type': 'application/json', 'Last-Modified': state.notifModified, 'X-Poll-Interval': '60' });
      return res.end(JSON.stringify(state.threads.filter((t) => all || t.unread)));
    }
    const nt = /^\/notifications\/threads\/([^/]+)$/.exec(p);
    if (nt) {
      const t = state.threads.find((x) => x.id === nt[1]);
      if (t && req.method === 'PATCH') (t.unread = false), state.notifReads.push(t.id);
      if (req.method === 'DELETE') state.threads = state.threads.filter((x) => x.id !== nt[1]);
      res.writeHead(req.method === 'PATCH' ? 205 : 204);
      return res.end();
    }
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
const newIssueFixture = readFileSync(join(root, 'tests', 'e2e', 'fixture-new-issue.html'), 'utf8');

// ---------- browser ----------
const userDataDir = mkdtempSync(join(tmpdir(), 'gip-e2e-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`],
});
await context.route('https://github.com/**', (route) =>
  route.fulfill({ status: 200, contentType: 'text/html', body: /\/issues\/new(\?|$)/.test(route.request().url()) ? newIssueFixture : fixture }),
);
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

  await step("Activity tabs filter the issue timeline but never GitHub's Activity panel", async () => {
    await page.locator('.gip-tab[data-tab="comments"][aria-selected="true"]').waitFor({ timeout: 3000 });
    assert.equal((await page.locator('.gip-tab[data-tab="comments"]').textContent()).trim(), 'Comments1');
    assert.equal(await page.locator('.tl-event').isVisible(), false);
    assert.equal(await page.locator('.tl-comment').isVisible(), true);
    assert.equal(await page.locator('.panel-event').first().isVisible(), true);
    await page.click('.gip-tab[data-tab="history"]');
    assert.equal(await page.locator('.tl-comment').isVisible(), false);
    assert.equal(await page.locator('.panel-event').nth(1).isVisible(), true);
    await page.click('.gip-tab[data-tab="comments"]');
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

  // ---------- notifications ----------
  await step('new-issue page: rich description box, template checklist, Ctrl/⌘+Enter creates', async () => {
    const np = await context.newPage();
    np.on('pageerror', (e) => errors.push(e));
    await np.goto('https://github.com/acme/app/issues/new');
    const pm = np.locator('.gip-composer .ProseMirror');
    await pm.waitFor({ timeout: 5000 });
    assert.match(await np.locator('.gip-composer .gip-hint').textContent(), /Enter create/);
    // The template's empty "- [ ]" is a real checkbox, and the template is left as-is until edited.
    await np.locator('.gip-composer ul[data-type="taskList"] li p').first().click();
    assert.equal(await np.evaluate(() => window.formValue), '## Steps\n\n- [ ] \n\n## Notes\n');
    await np.keyboard.type('reproduce it');
    await np.keyboard.press(`${mod}+Enter`);
    assert.equal(await np.evaluate(() => window.submitted), '## Steps\n\n- [ ] reproduce it\n\n## Notes');
    await np.close();
  });

  state.threads = [thread('t1', 'mention'), thread('t2', 'subscribed'), thread('t3', 'ci_activity', { subject: { title: 'CI run', url: null, latest_comment_url: null, type: 'CheckSuite' } })];

  await step('notifications token connects (classic token required)', async () => {
    await options.bringToFront();
    const input = options.locator('input[placeholder="ghp_…"]');
    await input.fill('test-token'); // fine-grained-style token: the notifications API refuses it
    await input.press('Enter');
    await options.getByText('classic token with the "notifications" scope').waitFor({ timeout: 5000 });
    await input.fill('notif-token');
    await input.press('Enter');
    await options.getByText('Notifications connected for @me').waitFor({ timeout: 5000 });
  });

  await step('bell in the header shows 1 Direct; toolbar badge says 1', async () => {
    await page.bringToFront();
    await page.reload();
    await page.locator('.gip-bell .gip-bell-count', { hasText: '1' }).waitFor({ timeout: 8000 });
    assert.equal(await sw.evaluate(() => chrome.action.getBadgeText({})), '1');
  });

  await step('panel: mention in Direct with who said what, watch in Watching, CI hidden', async () => {
    await page.locator('.gip-bell').click();
    const rows = page.locator('.gipn-row');
    await rows.first().waitFor({ timeout: 5000 });
    assert.equal(await rows.count(), 1);
    await page.locator('.gipn-row .gipn-snippet', { hasText: '@other: Someone else wrote this' }).waitFor({ timeout: 5000 });
    await page.locator('.gipn-tab', { hasText: 'Watching' }).click();
    assert.deepEqual(await rows.locator('.gipn-title').allTextContents(), ['Thread t2']);
    assert.equal(await page.locator('.gipn', { hasText: 'CI run' }).count(), 0);
    await page.locator('.gipn-tab', { hasText: 'Direct' }).click();
    // GIP_SHOTS=dir saves a picture of the panel for visual review.
    if (process.env.GIP_SHOTS) await page.locator('.gipn-pop').screenshot({ path: join(process.env.GIP_SHOTS, 'panel.png') });
  });

  await step('reopening polls with If-Modified-Since and gets a free 304', async () => {
    const before = state.notif304;
    await page.keyboard.press('Escape');
    await page.locator('.gipn-pop').waitFor({ state: 'detached', timeout: 3000 });
    await page.locator('.gip-bell').click();
    await waitFor(() => state.notif304 > before);
  });

  await step('mark as read updates GitHub, the bell and the badge', async () => {
    const row = page.locator('.gipn-row').first();
    await row.hover();
    await row.getByRole('button', { name: 'Mark as read' }).click();
    await waitFor(() => state.notifReads.includes('t1'));
    await page.locator('.gip-bell .gip-bell-count').waitFor({ state: 'detached', timeout: 3000 });
    assert.equal(await sw.evaluate(() => chrome.action.getBadgeText({})), '');
  });

  await step('a new @mention raises a desktop alert', async () => {
    state.threads.unshift(thread('t4', 'mention'));
    state.notifModified = 'Sun, 06 Dec 2026 11:00:00 GMT';
    await options.evaluate(() => chrome.runtime.sendMessage({ type: 'notifRefresh', force: true }));
    let ids = [];
    for (let i = 0; i < 40 && !ids.includes('gipn:t4'); i++) {
      ids = Object.keys(await sw.evaluate(() => new Promise((r) => chrome.notifications.getAll(r))));
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(ids.includes('gipn:t4'), `alerts: ${ids}`);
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

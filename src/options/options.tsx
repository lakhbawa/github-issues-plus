import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { friendlyError, rpc } from '../lib/messaging';
import { DEFAULT_SETTINGS, getNotifToken, getSettings, getToken, setNotifToken, setSettings, setToken, type Settings } from '../lib/storage';

const TOKEN_URL =
  'https://github.com/settings/personal-access-tokens/new?name=GitHub%20Issues%20Plus&description=Inline%20issue%20editing&issues=write';

type BoolKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

const NOTIF_TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=notifications&description=GitHub%20Issues%20Plus%20notifications';

const DIRECT_CHOICES: { key: keyof Settings['notifDirect']; label: string; help: string }[] = [
  { key: 'assigned', label: 'Assigned or review requested', help: 'An issue or PR is assigned to you, or your review is requested.' },
  { key: 'mentions', label: '@mentions', help: 'You or one of your teams is @mentioned.' },
  { key: 'owned', label: 'Activity on your items', help: 'New comments, closes and merges on issues and PRs you opened.' },
  { key: 'replies', label: 'Replies in threads you joined', help: 'New comments where you have commented before.' },
];

const NOTIF_FLAGS: { key: BoolKey; label: string; help: string }[] = [
  { key: 'notifDesktop', label: 'Desktop alerts', help: 'A system notification as soon as something lands in Direct.' },
  { key: 'notifHideBots', label: 'Hide bot activity', help: 'Bot comments (dependabot, CI bots…). A bot that assigns or @mentions you still shows.' },
  { key: 'notifShowCI', label: 'Show CI activity', help: 'Workflow runs and check suites. Off keeps them out entirely.' },
  { key: 'notifHideGitHubInbox', label: "Hide GitHub's own inbox icon", help: 'Keep only the new bell in the GitHub header.' },
];

const TAB_CHOICES: { value: Settings['defaultActivityTab']; label: string }[] = [
  { value: 'comments', label: 'Comments' },
  { value: 'all', label: 'All' },
  { value: 'history', label: 'History' },
  { value: 'last', label: 'Last used tab' },
];

const FEATURES: { key: BoolKey; label: string; help: string }[] = [
  { key: 'clickToEdit', label: 'Click to edit', help: 'Click the issue description or any comment to edit it in place.' },
  { key: 'viewModeCheckboxes', label: 'Tick checklists without editing', help: 'Ticking a box saves straight away.' },
  { key: 'progressBar', label: 'Checklist progress bar', help: 'Shows "3 / 7 done" above bodies that contain checklists.' },
  { key: 'inlineTitle', label: 'Inline title editing', help: 'Click the title to rename the issue.' },
  { key: 'richComposer', label: 'Rich comment and new-issue box', help: 'The new-comment box and the new-issue description (page and dialog) get the same live editor and checklists.' },
  { key: 'activityTabs', label: 'Comments / History tabs', help: 'Splits the issue timeline into All, Comments and History tabs, like Jira.' },
  { key: 'issueSearch', label: 'Find issue box', help: 'Instant search by title or #number on Issues lists, Projects boards and in the toolbar popup.' },
  { key: 'quickEdit', label: 'Sidebar quick edit', help: 'One popover for labels, assignees and milestone.' },
];

function Options() {
  const [token, setTokenInput] = useState('');
  const [hasToken, setHasToken] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [settings, setLocal] = useState<Settings>(DEFAULT_SETTINGS);

  const [notifToken, setNotifTokenInput] = useState('');
  const [hasNotifToken, setHasNotifToken] = useState(false);
  const [notifStatus, setNotifStatus] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    getNotifToken().then((t) => setHasNotifToken(!!t));
    getToken().then((t) => setHasToken(!!t));
    getSettings().then(setLocal);
  }, []);

  async function connect(e: Event) {
    e.preventDefault();
    const t = token.trim();
    if (!t) return;
    setStatus({ kind: 'info', text: 'Checking token…' });
    try {
      const user = await rpc({ type: 'testToken', token: t });
      await setToken(t);
      setHasToken(true);
      setTokenInput('');
      setStatus({ kind: 'ok', text: `Connected as @${user.login}. Reload any open GitHub tabs.` });
    } catch (err) {
      setStatus({ kind: 'error', text: friendlyError(err) });
    }
  }

  async function test() {
    try {
      const user = await rpc({ type: 'testToken' });
      setStatus({ kind: 'ok', text: `Token works. Connected as @${user.login}.` });
    } catch (err) {
      setStatus({ kind: 'error', text: friendlyError(err) });
    }
  }

  async function disconnect() {
    await setToken(null);
    setHasToken(false);
    setStatus({ kind: 'info', text: 'Token removed.' });
  }

  async function connectNotif(e: Event) {
    e.preventDefault();
    const t = notifToken.trim();
    if (!t) return;
    setNotifStatus({ kind: 'info', text: 'Checking token…' });
    try {
      const user = await rpc({ type: 'testNotifToken', token: t });
      await setNotifToken(t);
      setHasNotifToken(true);
      setNotifTokenInput('');
      setNotifStatus({ kind: 'ok', text: `Notifications connected for @${user.login}.` });
    } catch (err) {
      // The service worker already words notification errors; friendlyError's 403 text is about issues.
      setNotifStatus({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  }

  async function disconnectNotif() {
    await setNotifToken(null);
    setHasNotifToken(false);
    setNotifStatus({ kind: 'info', text: 'Notifications token removed.' });
  }

  async function save(next: Settings) {
    setLocal(next);
    await setSettings(next);
  }
  const toggle = (key: BoolKey) => save({ ...settings, [key]: !settings[key] });

  return (
    <main>
      <h1>GitHub Issues Plus</h1>
      <p class="lead">Jira-style inline editing and fast checklists for GitHub issues.</p>

      <section>
        <h2>1. Connect GitHub</h2>
        {hasToken ? (
          <div class="row">
            <span class="pill ok">● Connected</span>
            <button type="button" onClick={test}>Test token</button>
            <button type="button" class="link" onClick={disconnect}>Disconnect</button>
          </div>
        ) : (
          <>
            <ol>
              <li>
                <a href={TOKEN_URL} target="_blank" rel="noreferrer">Create a fine-grained token</a>. Choose the repositories you
                want to edit, and under <b>Repository permissions</b> set <b>Issues</b> to <b>Read and write</b>.
              </li>
              <li>Paste it below. It's stored only in this browser and sent only to api.github.com.</li>
            </ol>
            <form class="row" onSubmit={connect}>
              <input
                type="password"
                placeholder="github_pat_…"
                value={token}
                autocomplete="off"
                onInput={(e) => setTokenInput((e.target as HTMLInputElement).value)}
              />
              <button type="submit" class="primary">Connect</button>
            </form>
          </>
        )}
        {status && <p class={`status ${status.kind}`}>{status.text}</p>}
      </section>

      <section>
        <h2>2. Features</h2>
        {FEATURES.map((f) => (
          <div key={f.key}>
            <label class="feature">
              <input type="checkbox" checked={settings[f.key]} onChange={() => toggle(f.key)} />
              <span>
                <b>{f.label}</b>
                <small>{f.help}</small>
              </span>
            </label>
            {f.key === 'activityTabs' && settings.activityTabs && (
              <label class="sub-setting">
                Open issues on
                <select
                  value={settings.defaultActivityTab}
                  onChange={(e) => save({ ...settings, defaultActivityTab: (e.target as HTMLSelectElement).value as Settings['defaultActivityTab'] })}
                >
                  {TAB_CHOICES.map((c) => (
                    <option key={c.value} value={c.value}>{c.label}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        ))}
        <p class="muted">Changes apply the next time a GitHub page loads.</p>
      </section>

      <section>
        <h2>3. Notifications</h2>
        <label class="feature">
          <input type="checkbox" checked={settings.notifications} onChange={() => toggle('notifications')} />
          <span>
            <b>Focused notifications</b>
            <small>A bell in GitHub's header and a toolbar badge, with a Direct tab for things about you and a quiet Watching tab for the rest.</small>
          </span>
        </label>
        {settings.notifications && (
          <>
            {hasNotifToken ? (
              <div class="row">
                <span class="pill ok">● Notifications connected</span>
                <button type="button" class="link" onClick={disconnectNotif}>Disconnect</button>
              </div>
            ) : (
              <>
                <ol>
                  <li>
                    GitHub's notifications API only accepts classic tokens.{' '}
                    <a href={NOTIF_TOKEN_URL} target="_blank" rel="noreferrer">Create a classic token</a> with only the{' '}
                    <b>notifications</b> scope ticked (it can't read or change your code or issues).
                  </li>
                  <li>Paste it below. It stays in this browser and is sent only to api.github.com.</li>
                </ol>
                <form class="row" onSubmit={connectNotif}>
                  <input
                    type="password"
                    placeholder="ghp_…"
                    value={notifToken}
                    autocomplete="off"
                    onInput={(e) => setNotifTokenInput((e.target as HTMLInputElement).value)}
                  />
                  <button type="submit" class="primary">Connect</button>
                </form>
              </>
            )}
            {notifStatus && <p class={`status ${notifStatus.kind}`}>{notifStatus.text}</p>}
            <h3>Show in Direct</h3>
            {DIRECT_CHOICES.map((c) => (
              <label class="feature" key={c.key}>
                <input
                  type="checkbox"
                  checked={settings.notifDirect[c.key]}
                  onChange={() => save({ ...settings, notifDirect: { ...settings.notifDirect, [c.key]: !settings.notifDirect[c.key] } })}
                />
                <span>
                  <b>{c.label}</b>
                  <small>{c.help}</small>
                </span>
              </label>
            ))}
            <p class="muted small">Unticked kinds still show in Watching. Security alerts and invitations always show in Direct.</p>
            <h3>Noise and alerts</h3>
            {NOTIF_FLAGS.map((f) => (
              <label class="feature" key={f.key}>
                <input type="checkbox" checked={settings[f.key]} onChange={() => toggle(f.key)} />
                <span>
                  <b>{f.label}</b>
                  <small>{f.help}</small>
                </span>
              </label>
            ))}
            {settings.mutedRepos.length > 0 && (
              <>
                <h3>Muted repositories</h3>
                <ul class="muted-repos">
                  {settings.mutedRepos.map((r) => (
                    <li key={r}>
                      {r}{' '}
                      <button type="button" class="link" onClick={() => save({ ...settings, mutedRepos: settings.mutedRepos.filter((x) => x !== r) })}>
                        Unmute
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </section>

      <section>
        <h2>Shortcuts in the editor</h2>
        <ul class="keys">
          <li><kbd>/</kbd> command menu (checklist, heading, table…)</li>
          <li><kbd>[]</kbd> + <kbd>space</kbd> start a checklist · <kbd>Enter</kbd> next item · <kbd>Tab</kbd> indent</li>
          <li><kbd>Alt</kbd> + <kbd>↑</kbd>/<kbd>↓</kbd> move an item</li>
          <li><kbd>Ctrl/⌘</kbd> + <kbd>Enter</kbd> save · <kbd>Esc</kbd> cancel</li>
          <li>Paste several lines into a checklist item to make one item per line</li>
        </ul>
      </section>
    </main>
  );
}

render(<Options />, document.getElementById('app')!);

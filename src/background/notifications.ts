/**
 * Notification polling for the Jira-style feed. Runs in the service worker:
 * - an alarm polls GET /notifications every minute with If-Modified-Since (a 304 is free);
 * - threads are cached in chrome.storage.local, which the bell panel and popup read directly;
 * - new Direct threads get the latest comment fetched (who said what), a badge and a desktop alert.
 */
import { GitHubClient, GitHubError } from '../lib/github-api';
import {
  classify,
  COUNT_KEY,
  counts,
  htmlUrl,
  itemNumber,
  mergeHistory,
  mergeUnread,
  reasonLabel,
  snippetOf,
  stateOf,
  STORE_KEY,
  type NotifAction,
  type NotifCount,
  type NotifItem,
  type NotifStore,
  type Thread,
} from '../lib/notifications';
import { getNotifToken, getSettings, getToken, notifPrefs, setSettings } from '../lib/storage';

const ALARM = 'gipn-poll';
const PER_PAGE = 50;
/**
 * Full syncs read up to this many pages of unread threads. CI runs can fill whole pages
 * (one real inbox had 50 CI runs on page 1), so one page would bury what's about you.
 */
const MAX_PAGES = 6;
/** Every Nth poll skips If-Modified-Since: threads read on github.com don't always bump Last-Modified. */
const FULL_EVERY = 5;
/** Polls not forced by the user are at least this far apart (page loads ask for one too). */
const MIN_GAP_MS = 20_000;
const ENRICH_PER_POLL = 10;
const ICON = 'icons/icon-128.png';

let polling: Promise<void> | null = null;
let pollCount = 0;

const emptyStore = (): NotifStore => ({ items: [], synced: false });

async function load(): Promise<NotifStore> {
  const r = await chrome.storage.local.get(STORE_KEY);
  return (r[STORE_KEY] as NotifStore | undefined) ?? emptyStore();
}

async function save(store: NotifStore) {
  await chrome.storage.local.set({ [STORE_KEY]: store });
  await publishCount(store);
}

/** Badge + the small count key the content script watches. */
export async function publishCount(store?: NotifStore) {
  const [settings, token] = await Promise.all([getSettings(), getNotifToken()]);
  const connected = settings.notifications && !!token;
  const c = connected ? counts((store ?? (await load())).items, notifPrefs(settings)) : { direct: 0, watching: 0 };
  await chrome.storage.local.set({ [COUNT_KEY]: { ...c, connected } satisfies NotifCount });
  await chrome.action.setBadgeText({ text: c.direct ? (c.direct > 99 ? '99+' : String(c.direct)) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: '#d1242f' });
}

export function poll(force = false): Promise<void> {
  return (polling ??= doPoll(force).finally(() => (polling = null)));
}

async function doPoll(force: boolean) {
  const [settings, token] = await Promise.all([getSettings(), getNotifToken()]);
  if (!settings.notifications || !token) return publishCount();
  const store = await load();
  const gap = Math.max(MIN_GAP_MS, (store.pollInterval ?? 0) * 1000 - 5000);
  if (!force && store.fetchedAt && Date.now() - store.fetchedAt < gap) return;

  const gh = new GitHubClient(token);
  const full = !store.synced || ++pollCount % FULL_EVERY === 0;
  try {
    const res = await gh.listNotifications<Thread>({ perPage: PER_PAGE, ifModifiedSince: full ? undefined : store.lastModified });
    store.fetchedAt = Date.now();
    store.error = undefined;
    store.pollInterval = Number(res.headers.get('X-Poll-Interval')) || store.pollInterval;
    if (res.status === 304 || !res.data) return await save(store);

    const unread = [...res.data];
    let complete = res.data.length < PER_PAGE;
    // Conditional polls only need page 1 (changes arrive on top); full syncs read further.
    for (let page = 2; full && !complete && page <= MAX_PAGES; page++) {
      const more = await gh.listNotifications<Thread>({ perPage: PER_PAGE, page });
      unread.push(...(more.data ?? []));
      complete = (more.data?.length ?? 0) < PER_PAGE;
    }
    const before = new Set(store.items.filter((i) => i.unread).map((i) => `${i.id}@${i.updatedAt}`));
    let items = mergeUnread(store.items, unread, complete);
    if (!store.synced) {
      const history = await gh.listNotifications<Thread>({ all: true, perPage: 30 }).catch(() => null);
      if (history?.data) items = mergeHistory(items, history.data);
      store.me = (await gh.getUser().catch(() => null))?.login;
    }
    store.lastModified = res.headers.get('Last-Modified') ?? store.lastModified;
    items = await enrich(items);
    // Never alert for the backlog found on the first sync.
    const fresh = store.synced ? items.filter((i) => i.unread && !before.has(`${i.id}@${i.updatedAt}`)) : [];
    store.items = items;
    store.synced = true;
    await save(store);
    if (settings.notifDesktop) {
      const prefs = notifPrefs(settings);
      alertNew(fresh.filter((i) => classify(i, prefs) === 'direct'));
    }
  } catch (e) {
    store.fetchedAt = Date.now();
    store.error = describe(e);
    await save(store);
  }
}

function describe(e: unknown): string {
  if (e instanceof GitHubError) {
    if (e.status === 401) return 'Your notifications token is invalid or expired. Replace it in the extension options.';
    if (e.status === 403 || e.status === 404)
      return 'This token can’t read notifications. Use a classic token with the "notifications" scope.';
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

interface Subject {
  state?: string;
  state_reason?: string | null;
  merged_at?: string | null;
  draft?: boolean;
  created_at?: string;
  body?: string | null;
  user?: { login: string } | null;
}

/** Who did the latest thing and what they said, for unread threads that changed. */
async function enrich(items: NotifItem[]): Promise<NotifItem[]> {
  const prefs = notifPrefs(await getSettings());
  const todo = items
    .filter((i) => i.unread && i.enrichedFor !== i.updatedAt && (i.type === 'Issue' || i.type === 'PullRequest'))
    .filter((i) => classify(i, prefs) !== 'hidden')
    .slice(0, ENRICH_PER_POLL);
  if (!todo.length) return items;
  // The fine-grained token can read private repos it was granted; the notifications-only
  // token can read public ones.
  const tokens = [await getToken(), await getNotifToken()].filter((t): t is string => !!t);
  const clients = tokens.map((t) => new GitHubClient(t));
  const get = async <T>(url: string): Promise<T> => {
    let last: unknown;
    for (const c of clients) {
      try {
        return await c.getUrl<T>(url);
      } catch (e) {
        last = e;
        if (!(e instanceof GitHubError) || ![401, 403, 404].includes(e.status)) break;
      }
    }
    throw last;
  };
  await Promise.all(
    todo.map(async (i) => {
      const patch: Partial<NotifItem> = { enrichedFor: i.updatedAt };
      try {
        const subject = i.apiUrl ? await get<Subject>(i.apiUrl) : null;
        if (subject) patch.state = stateOf(i.type, subject);
        if (i.commentUrl && i.commentUrl !== i.apiUrl) {
          const c = await get<{ body?: string | null; user?: { login: string } | null }>(i.commentUrl);
          patch.actor = c.user?.login;
          patch.snippet = snippetOf(c.body);
        } else if (subject?.created_at && Math.abs(Date.parse(subject.created_at) - Date.parse(i.updatedAt)) < 120_000) {
          // Newly opened issue or PR: the author is who did it.
          patch.actor = subject.user?.login;
          patch.snippet = snippetOf(subject.body);
        }
      } catch {
        /* no access to this repo with either token: show the thread without details */
      }
      Object.assign(i, patch);
    }),
  );
  return items;
}

// ---------- desktop alerts ----------
function headline(i: NotifItem): string {
  const num = itemNumber(i.apiUrl);
  const where = `${i.repo}${num ? `#${num}` : ''}`;
  return i.actor ? `@${i.actor} · ${reasonLabel(i.reason)} · ${where}` : `${reasonLabel(i.reason)} · ${where}`;
}

function alertNew(direct: NotifItem[]) {
  if (!direct.length) return;
  if (direct.length === 1) {
    const i = direct[0];
    chrome.notifications.create(`gipn:${i.id}`, {
      type: 'basic',
      iconUrl: ICON,
      title: i.title,
      message: i.snippet || headline(i),
      contextMessage: headline(i),
      priority: 1,
    });
    return;
  }
  chrome.notifications.create('gipn:many', {
    type: 'basic',
    iconUrl: ICON,
    title: `${direct.length} new notifications for you`,
    message: direct
      .slice(0, 3)
      .map((i) => `• ${i.title}`)
      .join('\n'),
    contextMessage: 'GitHub',
    priority: 1,
  });
}

chrome.notifications?.onClicked.addListener(async (nid) => {
  chrome.notifications.clear(nid);
  if (!nid.startsWith('gipn:')) return;
  const id = nid.slice(5);
  if (id === 'many') {
    await chrome.tabs.create({ url: 'https://github.com/notifications' });
    return;
  }
  const item = (await load()).items.find((i) => i.id === id);
  if (!item) return;
  await chrome.tabs.create({ url: htmlUrl(item) });
  await act({ action: 'read', id }).catch(() => {});
});

// ---------- actions from the panel ----------
async function client(): Promise<GitHubClient> {
  const token = await getNotifToken();
  if (!token) throw new GitHubError('Connect a notifications token in the extension options.', 401);
  return new GitHubClient(token);
}

/** Updates the cache first (instant UI), then tells GitHub; restores the cache if GitHub refuses. */
export async function act(a: NotifAction): Promise<true> {
  const store = await load();
  const snapshot = store.items;
  const settings = await getSettings();
  const gh = a.action === 'muteRepo' ? null : await client();
  switch (a.action) {
    case 'read':
      store.items = store.items.map((i) => (i.id === a.id ? { ...i, unread: false } : i));
      break;
    case 'done':
    case 'mute':
      store.items = store.items.filter((i) => i.id !== a.id);
      break;
    case 'readAll': {
      const prefs = notifPrefs(settings);
      store.items = store.items.map((i) => (i.unread && classify(i, prefs) === a.bucket ? { ...i, unread: false } : i));
      break;
    }
    case 'muteRepo':
      if (!settings.mutedRepos.includes(a.repo)) await setSettings({ ...settings, mutedRepos: [...settings.mutedRepos, a.repo] });
      return publishCount(store).then(() => true);
  }
  await save(store);
  try {
    if (a.action === 'read') await gh!.markThreadRead(a.id);
    else if (a.action === 'done') await gh!.markThreadDone(a.id);
    else if (a.action === 'mute') await Promise.all([gh!.muteThread(a.id), gh!.markThreadRead(a.id)]);
    else if (a.action === 'readAll') {
      const ids = snapshot.filter((i) => i.unread && !store.items.find((n) => n.id === i.id && n.unread)).map((i) => i.id);
      await Promise.all(ids.map((id) => gh!.markThreadRead(id)));
    }
  } catch (e) {
    store.items = snapshot;
    await save(store);
    throw new GitHubError(describe(e), e instanceof GitHubError ? e.status : 500);
  }
  return true;
}

export async function testNotifToken(token: string): Promise<{ login: string }> {
  const gh = new GitHubClient(token);
  try {
    await gh.listNotifications({ perPage: 1 });
  } catch (e) {
    throw new GitHubError(describe(e), e instanceof GitHubError ? e.status : 500);
  }
  return { login: (await gh.getUser()).login };
}

// ---------- lifecycle ----------
export function startNotifications() {
  chrome.alarms.get(ALARM).then((a) => {
    if (!a) chrome.alarms.create(ALARM, { periodInMinutes: 1 });
  });
  chrome.alarms.onAlarm.addListener((a) => {
    if (a.name === ALARM) void poll();
  });
  chrome.runtime.onStartup.addListener(() => void poll(true));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && 'notifToken' in changes) {
      // A different token may be a different user: start over (and don't alert for the backlog).
      void chrome.storage.local.remove(STORE_KEY).then(() => poll(true));
    }
    if (area === 'sync' && 'settings' in changes) {
      const was = (changes.settings.oldValue as { notifications?: boolean } | undefined)?.notifications;
      const now = (changes.settings.newValue as { notifications?: boolean } | undefined)?.notifications;
      if (now && !was) void poll(true);
      else void publishCount();
    }
  });
}

/**
 * Local title/number index of issues and PRs per repository, for instant search.
 * Kept in IndexedDB (extension origin, never broadcast to pages). A repo is indexed the first
 * time you search from it (all issues, 100 per request), then refreshed incrementally with
 * `since` when it's searched again and is more than 2 minutes old.
 */
import { GitHubClient, GitHubError } from '../lib/github-api';
import { mergeEntries, search, toEntry, type IndexEntry, type LocalSearch, type SearchResult } from '../lib/issue-search';
import { STORE_KEY, type NotifStore } from '../lib/notifications';
import { getToken } from '../lib/storage';

interface RepoIndex {
  repo: string;
  items: IndexEntry[];
  /** Newest updated_at seen; the next sync asks for changes since then. */
  syncedTo?: string;
  checkedAt: number;
  complete: boolean;
}

const DB = 'gip-issue-index';
const STORE = 'repos';
const STALE_MS = 2 * 60 * 1000;
const MAX_REPOS = 15;
const MAX_PAGES = 100; // 10,000 issues per repo
const RECENT_KEY = 'gipSearchRepos';

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  return (dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'repo' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}
async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = run(d.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

const memory = new Map<string, RepoIndex>();
const syncing = new Map<string, Promise<void>>();
/** Issues fetched so far while a first sync runs, for the "Indexing… 400" status. */
const progress = new Map<string, number>();

async function loadIndex(repo: string): Promise<RepoIndex | undefined> {
  const key = repo.toLowerCase();
  if (memory.has(key)) return memory.get(key);
  const idx = (await tx('readonly', (s) => s.get(key))) as RepoIndex | undefined;
  if (idx) memory.set(key, idx);
  return idx;
}
async function saveIndex(idx: RepoIndex) {
  memory.set(idx.repo, idx);
  await tx('readwrite', (s) => s.put(idx));
}

/** Repos searched recently (most recent first): the "other repos" searched everywhere. */
async function recentRepos(): Promise<string[]> {
  const r = await chrome.storage.local.get(RECENT_KEY);
  return (r[RECENT_KEY] as string[] | undefined) ?? [];
}
const ACTIVE_KEY = 'gipActiveRepos';
const ACTIVE_TTL = 60 * 60 * 1000;

/**
 * Repos you work in, so search finds issues before you've searched from each repo: the
 * token's most recently pushed repos (cached for an hour), then repos with issue/PR
 * notifications.
 */
async function activeRepos(limit = 5): Promise<string[]> {
  const cached = (await chrome.storage.session.get(ACTIVE_KEY))[ACTIVE_KEY] as { at: number; repos: string[] } | undefined;
  let mine = cached && Date.now() - cached.at < ACTIVE_TTL ? cached.repos : null;
  if (!mine) {
    const token = await getToken();
    mine = token
      ? await new GitHubClient(token)
          .listMyRepos()
          .then((rs) => rs.filter((r) => r.has_issues !== false && !r.archived).map((r) => r.full_name.toLowerCase()))
          .catch(() => [])
      : [];
    await chrome.storage.session.set({ [ACTIVE_KEY]: { at: Date.now(), repos: mine } });
  }
  const r = await chrome.storage.local.get(STORE_KEY);
  const counts = new Map<string, number>();
  for (const i of (r[STORE_KEY] as NotifStore | undefined)?.items ?? []) {
    if (i.type === 'Issue' || i.type === 'PullRequest') counts.set(i.repo.toLowerCase(), (counts.get(i.repo.toLowerCase()) ?? 0) + 1);
  }
  const fromNotifs = [...counts].sort((a, b) => b[1] - a[1]).map(([repo]) => repo);
  return [...new Set([...mine.slice(0, limit), ...fromNotifs])].slice(0, limit);
}

/** Every repo the token can access (from the same cached list), for GitHub search's owner scope. */
async function allMyRepos(): Promise<string[]> {
  await activeRepos();
  return ((await chrome.storage.session.get(ACTIVE_KEY))[ACTIVE_KEY] as { repos: string[] } | undefined)?.repos ?? [];
}

/** Everything searched: the current repo, recently searched repos, then active ones. */
async function searchRepos(preferred: string[]): Promise<string[]> {
  return [...new Set([...preferred, ...(await recentRepos()), ...(await activeRepos())])].slice(0, MAX_REPOS);
}

async function touch(repos: string[]) {
  if (!repos.length) return;
  const list = await recentRepos();
  const next = [...new Set([...repos.map((r) => r.toLowerCase()), ...list])].slice(0, MAX_REPOS);
  if (next.join() !== list.join()) await chrome.storage.local.set({ [RECENT_KEY]: next });
  for (const dropped of list.filter((r) => !next.includes(r))) {
    memory.delete(dropped);
    void tx('readwrite', (s) => s.delete(dropped));
  }
}

/** A new token may see different repos: start the index over. */
export async function clearIndex() {
  memory.clear();
  progress.clear();
  await tx('readwrite', (s) => s.clear()).catch(() => {});
  await chrome.storage.local.remove(RECENT_KEY);
  await chrome.storage.session.remove(ACTIVE_KEY);
}

function sync(repo: string): Promise<void> {
  const key = repo.toLowerCase();
  if (!syncing.has(key)) syncing.set(key, doSync(key).finally(() => syncing.delete(key)));
  return syncing.get(key)!;
}

async function doSync(repo: string) {
  const token = await getToken();
  if (!token) throw new GitHubError('Connect a GitHub token to search issues.', 401);
  const gh = new GitHubClient(token);
  const [owner, name] = repo.split('/');
  const prev = await loadIndex(repo);
  const since = prev?.complete ? prev.syncedTo : undefined;
  let items = since ? prev!.items : [];
  let newest = prev?.syncedTo ?? '';
  for (let page = 1; page <= MAX_PAGES; page++) {
    const batch = await gh.listRepoIssues(owner, name, { since, page });
    const entries = batch.map(toEntry);
    items = mergeEntries(items, entries);
    for (const e of entries) if (e.u > newest) newest = e.u;
    if (!since) {
      progress.set(repo, items.length);
      // Save partial results so search works while a big repo is still indexing.
      memory.set(repo, { repo, items, checkedAt: Date.now(), complete: false, syncedTo: newest });
    }
    if (batch.length < 100) break;
  }
  progress.delete(repo);
  await saveIndex({ repo, items, syncedTo: newest, checkedAt: Date.now(), complete: true });
}


export async function searchIssues(q: string, preferred: string[]): Promise<LocalSearch> {
  preferred = preferred.map((r) => r.toLowerCase());
  await touch(preferred);
  const repos = await searchRepos(preferred);
  let error: string | undefined;
  // Refresh what's stale in the background; the first sync of the current repo is awaited
  // briefly so the very first search has something to show.
  for (const repo of repos) {
    const idx = await loadIndex(repo);
    if (!idx || (Date.now() - idx.checkedAt > STALE_MS && !syncing.has(repo))) {
      const p = sync(repo).catch((e) => {
        if (preferred.includes(repo)) error = e instanceof Error ? e.message : String(e);
      });
      if (!idx && preferred.includes(repo)) await Promise.race([p, new Promise((r) => setTimeout(r, 1500))]);
    }
  }
  const indexes: { repo: string; items: IndexEntry[] }[] = [];
  for (const repo of repos) {
    const idx = memory.get(repo) ?? (await loadIndex(repo));
    if (idx) indexes.push({ repo, items: idx.items });
  }
  return {
    results: q.trim() ? search(indexes, q, preferred) : [],
    indexing: [...progress].filter(([r]) => repos.includes(r)).map(([repo, count]) => ({ repo, count })),
    indexed: indexes.map((i) => ({ repo: i.repo, count: i.items.length })),
    error,
  };
}

/** GitHub's own search, for body/comment matches and repos that aren't indexed. */
export async function searchGitHub(q: string, preferred: string[]): Promise<SearchResult[]> {
  const token = await getToken();
  if (!token) return [];
  const gh = new GitHubClient(token);
  const repos = await searchRepos(preferred.map((r) => r.toLowerCase()));
  const owners = [...new Set([...repos, ...(await allMyRepos())].map((r) => r.split('/')[0]))];
  // Without a user:/repo: qualifier GitHub would search every public repository.
  if (!owners.length) {
    const me = await gh.getUser().catch(() => null);
    if (me) owners.push(me.login);
  }
  const scope = owners.map((o) => `user:${o}`).join(' ');
  const items = await gh.searchIssues(`${q} ${scope}`, 15);
  return items.map((i) => {
    const repo = i.repository_url.replace(/^.*\/repos\//, '').toLowerCase();
    return { ...toEntry(i), repo, score: 0, source: 'github' as const };
  });
}

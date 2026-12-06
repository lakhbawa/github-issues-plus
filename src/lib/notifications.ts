/**
 * Jira-style notifications: pure logic shared by the service worker, the bell panel and the
 * popup. GitHub tells us *why* we got each thread (`reason`); we sort threads into
 * Direct (about you), Watching (everything else you follow) and Hidden (noise).
 */

/** A notification thread as returned by GET /notifications (only the fields we use). */
export interface Thread {
  id: string;
  unread: boolean;
  reason: string;
  updated_at: string;
  subject: { title: string; url: string | null; latest_comment_url: string | null; type: string };
  repository: { full_name: string; html_url: string };
}

export type ItemState = 'open' | 'closed' | 'merged' | 'draft' | 'completed' | 'not_planned';

/** What we keep per thread (cached in chrome.storage.local). */
export interface NotifItem {
  id: string;
  unread: boolean;
  reason: string;
  updatedAt: string;
  title: string;
  type: string;
  repo: string;
  repoUrl: string;
  apiUrl: string | null;
  commentUrl: string | null;
  /** Filled in by enrichment (who did the latest thing, and what they said). */
  actor?: string;
  snippet?: string;
  state?: ItemState;
  /** `updatedAt` the enrichment was done for; re-enrich when the thread changes. */
  enrichedFor?: string;
}

export interface NotifPrefs {
  direct: { assigned: boolean; mentions: boolean; owned: boolean; replies: boolean };
  showCI: boolean;
  hideBots: boolean;
  mutedRepos: string[];
}

export type Bucket = 'direct' | 'watching' | 'hidden';

/** The Direct category each GitHub reason belongs to (others are Watching). */
const REASON_CATEGORY: Record<string, keyof NotifPrefs['direct'] | 'always'> = {
  assign: 'assigned',
  review_requested: 'assigned',
  approval_requested: 'assigned',
  mention: 'mentions',
  team_mention: 'mentions',
  author: 'owned',
  state_change: 'owned',
  comment: 'replies',
  security_alert: 'always',
  invitation: 'always',
};

export function classify(item: Pick<NotifItem, 'reason' | 'type' | 'repo' | 'actor'>, prefs: NotifPrefs): Bucket {
  if (prefs.mutedRepos.some((r) => r.toLowerCase() === item.repo.toLowerCase())) return 'hidden';
  if (item.reason === 'ci_activity' || item.type === 'CheckSuite' || item.type === 'WorkflowRun') {
    return prefs.showCI ? 'watching' : 'hidden';
  }
  const cat = REASON_CATEGORY[item.reason];
  if (cat === 'always') return 'direct';
  if (cat && prefs.direct[cat]) {
    // A bot assigning or @mentioning you (CODEOWNERS, triage automation) is still about you;
    // bot comments on your threads are the noise.
    if (prefs.hideBots && item.actor?.endsWith('[bot]') && cat !== 'assigned' && cat !== 'mentions') return 'hidden';
    return 'direct';
  }
  return prefs.hideBots && item.actor?.endsWith('[bot]') ? 'hidden' : 'watching';
}

/** Short, human label for why the user got this. */
export function reasonLabel(reason: string): string {
  return (
    {
      assign: 'Assigned',
      review_requested: 'Review requested',
      approval_requested: 'Approval requested',
      mention: 'Mentioned',
      team_mention: 'Team mentioned',
      author: 'Your item',
      state_change: 'State changed',
      comment: 'Replied',
      security_alert: 'Security alert',
      invitation: 'Invitation',
      subscribed: 'Watching',
      manual: 'Subscribed',
      ci_activity: 'CI',
    }[reason] ?? reason.replace(/_/g, ' ')
  );
}

/** github.com page for a thread, landing on the latest comment when we know it. */
export function htmlUrl(item: Pick<NotifItem, 'apiUrl' | 'commentUrl' | 'repoUrl' | 'type'>): string {
  const api = item.apiUrl;
  if (!api) {
    if (item.type === 'Discussion') return `${item.repoUrl}/discussions`;
    if (item.type === 'CheckSuite' || item.type === 'WorkflowRun') return `${item.repoUrl}/actions`;
    return item.repoUrl;
  }
  const m = api.match(/\/repos\/([^/]+\/[^/]+)\/(issues|pulls|commits|releases)\/([^/?#]+)/);
  if (!m) return item.repoUrl;
  const [, repo, kind, id] = m;
  const base = `https://github.com/${repo}`;
  if (kind === 'releases') return `${base}/releases`;
  if (kind === 'commits') return `${base}/commit/${id}`;
  const page = `${base}/${kind === 'pulls' ? 'pull' : 'issues'}/${id}`;
  const c = item.commentUrl?.match(/\/(issues|pulls)\/comments\/(\d+)$/);
  if (!c) return page;
  return c[1] === 'pulls' ? `${page}#discussion_r${c[2]}` : `${page}#issuecomment-${c[2]}`;
}

/** Issue or PR number from the thread's API URL, for "owner/repo#12" labels. */
export function itemNumber(apiUrl: string | null): string | null {
  return apiUrl?.match(/\/(?:issues|pulls)\/(\d+)$/)?.[1] ?? null;
}

export function fromThread(t: Thread, previous?: NotifItem): NotifItem {
  const same = previous && previous.updatedAt === t.updated_at;
  return {
    id: t.id,
    unread: t.unread,
    reason: t.reason,
    updatedAt: t.updated_at,
    title: t.subject.title,
    type: t.subject.type,
    repo: t.repository.full_name,
    repoUrl: t.repository.html_url,
    apiUrl: t.subject.url,
    commentUrl: t.subject.latest_comment_url,
    // Keep enrichment while the thread hasn't changed.
    ...(same ? { actor: previous.actor, snippet: previous.snippet, state: previous.state, enrichedFor: previous.enrichedFor } : {}),
  };
}

export const MAX_ITEMS = 400;

const byNewest = (a: NotifItem, b: NotifItem) => b.updatedAt.localeCompare(a.updatedAt);
const isNoise = (i: NotifItem) => i.reason === 'ci_activity' || i.type === 'CheckSuite' || i.type === 'WorkflowRun';

/** Caps the cache, dropping read and CI threads before unread ones that may matter. */
export function prune(items: NotifItem[], max = MAX_ITEMS): NotifItem[] {
  const sorted = [...items].sort(byNewest);
  if (sorted.length <= max) return sorted;
  const keep = sorted.filter((i) => i.unread && !isNoise(i)).slice(0, max);
  const rest = sorted.filter((i) => !(i.unread && !isNoise(i))).slice(0, max - keep.length);
  return [...keep, ...rest].sort(byNewest);
}

/**
 * Merges a fresh unread list into the cache. Threads missing from a *complete* unread list
 * were read somewhere else (github.com, another device), so they are marked read.
 */
export function mergeUnread(cache: NotifItem[], unread: Thread[], complete: boolean): NotifItem[] {
  const byId = new Map(cache.map((i) => [i.id, i]));
  const seen = new Set<string>();
  for (const t of unread) {
    byId.set(t.id, fromThread(t, byId.get(t.id)));
    seen.add(t.id);
  }
  if (complete) for (const i of byId.values()) if (i.unread && !seen.has(i.id)) byId.set(i.id, { ...i, unread: false });
  return prune([...byId.values()]);
}

export type DayGroup = 'Today' | 'Yesterday' | 'Earlier';

export function dayGroup(iso: string, now = new Date()): DayGroup {
  const d = new Date(iso);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (d.getTime() >= start) return 'Today';
  if (d.getTime() >= start - 86_400_000) return 'Yesterday';
  return 'Earlier';
}

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  if (s < 30 * 86_400) return `${Math.floor(s / 86_400)}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** First readable line of a markdown comment, for the row preview. */
export function snippetOf(markdown: string | null | undefined, max = 140): string {
  const text = (markdown ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '[image]')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*>.*$/gm, '')
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Cache shape in chrome.storage.local. */
export interface NotifStore {
  items: NotifItem[];
  me?: string;
  lastModified?: string;
  fetchedAt?: number;
  /** Seconds GitHub asks clients to wait between polls (X-Poll-Interval). */
  pollInterval?: number;
  /** False until the first successful sync, so the backlog never fires desktop alerts. */
  synced: boolean;
  error?: string;
}
export const STORE_KEY = 'gipNotifs';
/** Tiny key the content script watches for the bell's unread dot. */
export const COUNT_KEY = 'gipNotifCount';
export interface NotifCount {
  direct: number;
  watching: number;
  connected: boolean;
}

export function counts(items: NotifItem[], prefs: NotifPrefs): { direct: number; watching: number } {
  let direct = 0;
  let watching = 0;
  for (const i of items) {
    if (!i.unread) continue;
    const b = classify(i, prefs);
    if (b === 'direct') direct++;
    else if (b === 'watching') watching++;
  }
  return { direct, watching };
}

/** Adds already-read threads (first sync only) so the panel has some recent history. */
export function mergeHistory(cache: NotifItem[], threads: Thread[]): NotifItem[] {
  const ids = new Set(cache.map((i) => i.id));
  const extra = threads.filter((t) => !ids.has(t.id)).map((t) => fromThread(t));
  return prune([...cache, ...extra]);
}

/** Issue/PR state from its API object. */
export function stateOf(
  type: string,
  s: { state?: string; state_reason?: string | null; merged_at?: string | null; draft?: boolean },
): ItemState | undefined {
  if (type === 'PullRequest') {
    if (s.merged_at) return 'merged';
    if (s.state === 'open') return s.draft ? 'draft' : 'open';
    return s.state === 'closed' ? 'closed' : undefined;
  }
  if (s.state === 'open') return 'open';
  if (s.state === 'closed') return s.state_reason === 'not_planned' ? 'not_planned' : 'completed';
  return undefined;
}

export type NotifAction =
  | { action: 'read' | 'done' | 'mute'; id: string }
  | { action: 'muteRepo'; repo: string }
  | { action: 'readAll'; bucket: 'direct' | 'watching' };

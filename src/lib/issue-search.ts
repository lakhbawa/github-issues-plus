/**
 * Instant issue search: matching and ranking over a local title/number index.
 * Pure functions, shared by the service worker (which holds the index) and tests.
 */

/** One issue or PR in the index (short keys: thousands of these are stored per repo). */
export interface IndexEntry {
  /** number */
  n: number;
  /** title */
  t: string;
  /** state: o open, c closed (completed), x closed as not planned, m merged PR, d draft PR */
  s: 'o' | 'c' | 'x' | 'm' | 'd';
  /** 1 when it's a pull request */
  p?: 1;
  /** updated_at (ISO) */
  u: string;
  /** label names */
  l?: string[];
}

export interface SearchResult extends IndexEntry {
  repo: string;
  score: number;
  /** Where it came from: the local index, or GitHub's search (body/comment matches). */
  source: 'index' | 'github';
}

/** What the service worker returns for a local search. */
export interface LocalSearch {
  results: SearchResult[];
  /** Repos still being indexed for the first time, with how many issues are in so far. */
  indexing: { repo: string; count: number }[];
  indexed: { repo: string; count: number }[];
  error?: string;
}

export interface ParsedQuery {
  /** "castkro" or "lakhbawa/castkro" from "castkro#232" */
  repo?: string;
  number?: number;
  /** Lower-cased words to match against titles and labels. */
  words: string[];
  /** The query was only a number ("232", "#232"). */
  numberOnly: boolean;
}

export function parseQuery(q: string): ParsedQuery {
  let text = q.trim();
  let repo: string | undefined;
  let number: number | undefined;
  // owner/repo#123, repo#123, #123, or a bare number
  const ref = text.match(/(?:^|\s)((?:[\w.-]+\/)?[\w.-]+)?#(\d+)(?=\s|$)/);
  if (ref) {
    repo = ref[1]?.toLowerCase();
    number = Number(ref[2]);
    text = text.replace(ref[0], ' ');
  } else {
    const bare = text.match(/(?:^|\s)(\d{1,7})(?=\s|$)/);
    if (bare) number = Number(bare[1]);
  }
  const words = tokenize(ref ? text : text.replace(/(?:^|\s)\d{1,7}(?=\s|$)/, ' ')).filter((w) => w.length > 0);
  // Keep a bare number as a word too ("v2 2024 roadmap" still matches titles containing it).
  if (!ref && number !== undefined && words.length) words.push(String(number));
  return { repo, number, words, numberOnly: number !== undefined && words.length === 0 };
}

export function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Whether two words are within `max` edits (Levenshtein, stops early once it can't be). */
function closeEnough(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}

/** One typo allowed from 4 letters, two from 7 ("aplicaton" → "application"). */
const typos = (word: string) => (word.length >= 7 ? 2 : word.length >= 4 ? 1 : 0);

/** How well one query word matches a title's words: 0 = no match. */
function wordScore(word: string, titleWords: string[]): number {
  let best = 0;
  for (const tw of titleWords) {
    if (tw === word) return 10;
    if (tw.startsWith(word)) best = Math.max(best, 7);
    else if (word.length >= 3 && tw.includes(word)) best = Math.max(best, 4);
    else if (typos(word)) {
      const max = typos(word);
      // Whole word, or the start of a longer word (typing "aplicat" for "application").
      const near = closeEnough(word, tw, max) || (tw.length > word.length && closeEnough(word, tw.slice(0, word.length + 1), max));
      if (near) best = Math.max(best, 3);
    }
  }
  return best;
}

const repoMatches = (repo: string, want: string) => {
  const r = repo.toLowerCase();
  return want.includes('/') ? r === want : r.split('/')[1] === want;
};

/** Scores one entry; 0 means it doesn't match. */
export function scoreEntry(e: IndexEntry, repo: string, q: ParsedQuery, preferred: Set<string>): number {
  if (q.repo && !repoMatches(repo, q.repo)) return 0;
  let score = 0;
  if (q.number !== undefined) {
    if (e.n === q.number) score += q.numberOnly || q.repo ? 1000 : 300;
    else if (q.numberOnly) {
      // "23" also lists 230-239 and 2300…, after the exact hit.
      if (!String(e.n).startsWith(String(q.number))) return 0;
      score += 50;
    } else if (q.repo) return 0;
  }
  if (q.words.length) {
    const titleWords = tokenize(e.t);
    const labelWords = (e.l ?? []).flatMap(tokenize);
    let words = 0;
    for (const w of q.words) {
      // A bare number already counted above shouldn't have to appear in the title too.
      if (q.number !== undefined && w === String(q.number) && e.n === q.number) continue;
      const s = Math.max(wordScore(w, titleWords), wordScore(w, labelWords) * 0.6);
      if (!s) return 0;
      words += s;
    }
    score += words;
    // Typed words appear together, in order: like matching the exact phrase.
    if (q.words.length > 1 && e.t.toLowerCase().includes(q.words.join(' '))) score += 15;
  }
  if (!score) return 0;
  if (preferred.has(repo.toLowerCase())) score += 20;
  if (e.s === 'o' || e.s === 'd') score += 5;
  // Small nudge for recent activity: up to +5 for things updated in the last ~month.
  const ageDays = (Date.now() - Date.parse(e.u)) / 86_400_000;
  score += Math.max(0, 5 - ageDays / 6);
  return score;
}

export function search(
  indexes: { repo: string; items: IndexEntry[] }[],
  query: string,
  preferredRepos: string[] = [],
  limit = 30,
): SearchResult[] {
  const q = parseQuery(query);
  if (!q.words.length && q.number === undefined) return [];
  const preferred = new Set(preferredRepos.map((r) => r.toLowerCase()));
  const out: SearchResult[] = [];
  for (const { repo, items } of indexes) {
    for (const e of items) {
      const score = scoreEntry(e, repo, q, preferred);
      if (score) out.push({ ...e, repo, score, source: 'index' });
    }
  }
  return out.sort((a, b) => b.score - a.score || b.u.localeCompare(a.u)).slice(0, limit);
}

/** Index entry from a REST issue (the issues list also returns PRs). */
export function toEntry(i: {
  number: number;
  title: string;
  state: string;
  state_reason?: string | null;
  updated_at: string;
  labels?: (string | { name?: string })[];
  draft?: boolean;
  pull_request?: { merged_at?: string | null } | null;
}): IndexEntry {
  const pr = !!i.pull_request;
  const s: IndexEntry['s'] =
    i.state === 'open'
      ? pr && i.draft
        ? 'd'
        : 'o'
      : pr
        ? i.pull_request?.merged_at
          ? 'm'
          : 'c'
        : i.state_reason === 'not_planned'
          ? 'x'
          : 'c';
  const labels = (i.labels ?? []).map((l) => (typeof l === 'string' ? l : (l.name ?? ''))).filter(Boolean);
  return { n: i.number, t: i.title, s, u: i.updated_at, ...(pr ? { p: 1 as const } : {}), ...(labels.length ? { l: labels } : {}) };
}

/** Merges an incremental sync into an index (newer entries replace older ones). */
export function mergeEntries(items: IndexEntry[], fresh: IndexEntry[]): IndexEntry[] {
  const byN = new Map(items.map((e) => [e.n, e]));
  for (const e of fresh) byN.set(e.n, e);
  return [...byN.values()].sort((a, b) => b.n - a.n);
}

/** Repo ("owner/repo") from a github.com URL or path, if it points into one. */
export function repoFromUrl(url: string): string | null {
  const m = url.replace(/^https:\/\/github\.com/, '').match(/^\/([\w.-]+)\/([\w.-]+)(?:\/|$|\?|#)/);
  if (!m) return null;
  const reserved = ['orgs', 'users', 'settings', 'notifications', 'search', 'marketplace', 'explore', 'topics', 'sponsors', 'apps', 'login', 'features', 'enterprise', 'codespaces', 'pulls', 'issues', 'new', 'organizations'];
  return reserved.includes(m[1]) ? null : `${m[1]}/${m[2]}`;
}

import type { IssueRef } from './issue-context';

export interface User {
  login: string;
  avatar_url: string;
}
export interface Label {
  name: string;
  color: string;
  description?: string | null;
}
export interface Milestone {
  number: number;
  title: string;
  state: string;
}
export interface Issue {
  number: number;
  title: string;
  body: string | null;
  updated_at: string;
  user: User | null;
  labels: Label[];
  assignees: User[];
  milestone: Milestone | null;
}
export interface Comment {
  id: number;
  body: string | null;
  updated_at: string;
  user: User | null;
}
export interface Repo {
  id?: number;
  permissions?: { admin?: boolean; maintain?: boolean; push?: boolean; triage?: boolean; pull?: boolean };
}
export interface IssuePatch {
  title?: string;
  body?: string;
  labels?: string[];
  assignees?: string[];
  milestone?: number | null;
}

export interface PullRequest extends Issue {
  merged_at: string | null;
  draft?: boolean;
  state: string;
}

/** The issue fields the search index reads (the issues list also returns PRs). */
export interface RawIssue {
  number: number;
  title: string;
  state: string;
  state_reason?: string | null;
  updated_at: string;
  labels?: (string | { name?: string })[];
  draft?: boolean;
  pull_request?: { merged_at?: string | null } | null;
}

export class GitHubError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

declare const __GIP_API_BASE__: string | undefined;
/** Replaced at build time; only the end-to-end tests point it at a mock server. */
const API = typeof __GIP_API_BASE__ === 'string' ? __GIP_API_BASE__ : 'https://api.github.com';

export class GitHubClient {
  constructor(private token: string) {}

  private async request<T>(method: string, path: string, body?: unknown, accept = 'application/vnd.github+json'): Promise<T> {
    const res = await fetch(API + path, {
      method,
      headers: {
        Accept: accept,
        Authorization: `Bearer ${this.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    if (!res.ok) {
      let message = `GitHub API error ${res.status}`;
      try {
        const j = await res.json();
        if (j?.message) message = j.message;
      } catch {
        /* ignore */
      }
      throw new GitHubError(message, res.status);
    }
    if (accept === 'text/html') return (await res.text()) as T;
    return (await res.json()) as T;
  }

  /** GET that also returns headers and passes a 304 through (conditional notification polling). */
  private async getRaw<T>(path: string, headers: Record<string, string> = {}): Promise<{ status: number; headers: Headers; data: T | null }> {
    const res = await fetch(API + path, {
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${this.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...headers },
      cache: 'no-store',
    });
    if (res.status === 304) return { status: 304, headers: res.headers, data: null };
    if (!res.ok) {
      let message = `GitHub API error ${res.status}`;
      try {
        const j = await res.json();
        if (j?.message) message = j.message;
      } catch {
        /* ignore */
      }
      throw new GitHubError(message, res.status);
    }
    return { status: res.status, headers: res.headers, data: (await res.json()) as T };
  }

  /** Notification threads; unread only unless `all`. Pass `ifModifiedSince` to get a free 304. */
  listNotifications<T>(opts: { all?: boolean; perPage?: number; page?: number; ifModifiedSince?: string } = {}) {
    const q = `?per_page=${opts.perPage ?? 50}${opts.page ? `&page=${opts.page}` : ''}${opts.all ? '&all=true' : ''}`;
    return this.getRaw<T[]>(`/notifications${q}`, opts.ifModifiedSince ? { 'If-Modified-Since': opts.ifModifiedSince } : {});
  }

  markThreadRead(id: string) {
    return this.requestVoid('PATCH', `/notifications/threads/${encodeURIComponent(id)}`);
  }

  /** "Done" on github.com: removes the thread from the inbox. */
  markThreadDone(id: string) {
    return this.requestVoid('DELETE', `/notifications/threads/${encodeURIComponent(id)}`);
  }

  /** Stops notifications for this thread until you are @mentioned or participate again. */
  muteThread(id: string) {
    return this.requestVoid('PUT', `/notifications/threads/${encodeURIComponent(id)}/subscription`, { ignored: true });
  }

  /** Marks every notification up to now as read (optionally in one repo). */
  markAllRead(repo?: string) {
    const body = { last_read_at: new Date().toISOString(), read: true };
    return this.requestVoid('PUT', repo ? `/repos/${repo}/notifications` : '/notifications', body);
  }

  /** Issues and PRs of a repo, most recently updated first; `since` returns only changes. */
  listRepoIssues(owner: string, repo: string, opts: { since?: string; page?: number } = {}) {
    const q = `?state=all&sort=updated&direction=desc&per_page=100&page=${opts.page ?? 1}${opts.since ? `&since=${encodeURIComponent(opts.since)}` : ''}`;
    return this.request<RawIssue[]>('GET', `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues${q}`);
  }

  /** Repos this token can access, most recently pushed first (fine-grained: only granted repos). */
  listMyRepos(perPage = 50) {
    return this.request<{ full_name: string; pushed_at: string | null; has_issues?: boolean; archived?: boolean }[]>(
      'GET',
      `/user/repos?per_page=${perPage}&sort=pushed`,
    );
  }

  /** GitHub issue search (titles, bodies and comments). */
  async searchIssues(q: string, perPage = 15) {
    const r = await this.request<{ items: (RawIssue & { repository_url: string })[] }>(
      'GET',
      `/search/issues?q=${encodeURIComponent(q)}&per_page=${perPage}`,
    );
    return r.items;
  }

  /** GET an absolute api.github.com URL from a notification (subject or latest comment). */
  getUrl<T>(url: string) {
    if (!url.startsWith(API + '/')) throw new GitHubError('Unexpected API URL', 400);
    return this.request<T>('GET', url.slice(API.length));
  }

  private async requestVoid(method: string, path: string, body?: unknown): Promise<void> {
    const res = await fetch(API + path, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${this.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    if (!res.ok) throw new GitHubError(`GitHub API error ${res.status}`, res.status);
  }

  private repoPath(ref: IssueRef) {
    return `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
  }

  getUser() {
    return this.request<User>('GET', '/user');
  }

  getRepo(ref: IssueRef) {
    return this.request<Repo>('GET', this.repoPath(ref));
  }

  getIssue(ref: IssueRef) {
    return this.request<Issue>('GET', `${this.repoPath(ref)}/issues/${ref.number}`);
  }

  updateIssue(ref: IssueRef, patch: IssuePatch) {
    return this.request<Issue>('PATCH', `${this.repoPath(ref)}/issues/${ref.number}`, patch);
  }

  getComment(ref: IssueRef, id: number) {
    return this.request<Comment>('GET', `${this.repoPath(ref)}/issues/comments/${id}`);
  }

  updateComment(ref: IssueRef, id: number, body: string) {
    return this.request<Comment>('PATCH', `${this.repoPath(ref)}/issues/comments/${id}`, { body });
  }

  /** Renders markdown exactly as GitHub would on this repo (mentions, #refs, emoji). */
  renderMarkdown(ref: IssueRef, text: string) {
    return this.request<string>('POST', '/markdown', { text, mode: 'gfm', context: `${ref.owner}/${ref.repo}` }, 'text/html');
  }

  listLabels(ref: IssueRef) {
    return this.request<Label[]>('GET', `${this.repoPath(ref)}/labels?per_page=100`);
  }

  listAssignees(ref: IssueRef) {
    return this.request<User[]>('GET', `${this.repoPath(ref)}/assignees?per_page=100`);
  }

  listMilestones(ref: IssueRef) {
    return this.request<Milestone[]>('GET', `${this.repoPath(ref)}/milestones?state=open&per_page=100`);
  }
}

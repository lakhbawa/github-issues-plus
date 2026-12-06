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
  permissions?: { admin?: boolean; maintain?: boolean; push?: boolean; triage?: boolean; pull?: boolean };
}
export interface IssuePatch {
  title?: string;
  body?: string;
  labels?: string[];
  assignees?: string[];
  milestone?: number | null;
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

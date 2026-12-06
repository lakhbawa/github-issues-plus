import type { IssueRef } from './issue-context';
import type { Issue, IssuePatch, Label, Milestone, User } from './github-api';
import type { NotifAction } from './notifications';
import type { LocalSearch, SearchResult } from './issue-search';

/** What a body editor edits: the issue description or one comment. */
export type EditTarget = { kind: 'issue' } | { kind: 'comment'; id: number };

/** Markdown body plus a version stamp used for conflict detection. */
export interface BodyDoc {
  body: string;
  updatedAt: string;
  /** Whether the token's user may edit it: they wrote it, or they can push to the repo. */
  canEdit: boolean;
}

/** Every request a content script or extension page can send to the service worker. */
export type Request =
  | { type: 'getIssue'; ref: IssueRef }
  | { type: 'updateIssue'; ref: IssueRef; patch: IssuePatch }
  | { type: 'getBody'; ref: IssueRef; target: EditTarget }
  | { type: 'updateBody'; ref: IssueRef; target: EditTarget; body: string }
  | { type: 'renderMarkdown'; ref: IssueRef; text: string }
  | { type: 'getRepoOptions'; ref: IssueRef }
  | { type: 'getRepoId'; ref: IssueRef }
  | { type: 'testToken'; token?: string }
  | { type: 'hasToken' }
  | { type: 'openOptions' }
  | { type: 'notifRefresh'; force?: boolean }
  | { type: 'notifAction'; action: NotifAction }
  | { type: 'testNotifToken'; token: string }
  | { type: 'issueSearch'; q: string; repos: string[] }
  | { type: 'issueSearchGitHub'; q: string; repos: string[] };

export interface RepoOptions {
  labels: Label[];
  assignees: User[];
  milestones: Milestone[];
}

export type ResponseData = {
  getIssue: Issue;
  updateIssue: Issue;
  getBody: BodyDoc;
  updateBody: BodyDoc;
  renderMarkdown: string;
  getRepoOptions: RepoOptions;
  getRepoId: number;
  testToken: User;
  hasToken: boolean;
  openOptions: true;
  notifRefresh: true;
  notifAction: true;
  testNotifToken: { login: string };
  issueSearch: LocalSearch;
  issueSearchGitHub: SearchResult[];
};

export type Result<T> = { ok: true; data: T } | { ok: false; error: string; status?: number };

export class RpcError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

/** Sends a typed request to the service worker. Throws RpcError on failure. */
export async function rpc<R extends Request>(req: R): Promise<ResponseData[R['type']]> {
  let res: Result<ResponseData[R['type']]> | undefined;
  try {
    res = await chrome.runtime.sendMessage(req);
  } catch (e) {
    // Happens after the extension is reloaded while the page stays open.
    throw new RpcError('Extension was updated. Reload the page to keep editing.');
  }
  if (!res) throw new RpcError('No response from the extension');
  if (!res.ok) throw new RpcError(res.error, res.status);
  return res.data;
}

/** Turns an error into a short, friendly message. */
export function friendlyError(e: unknown): string {
  if (e instanceof RpcError) {
    if (e.status === 401) return 'Your GitHub token is invalid or expired. Reconnect it in the extension options.';
    if (e.status === 403 || e.status === 404) return "You don't have write access to this issue (or the token lacks the Issues permission).";
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

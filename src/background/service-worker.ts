import { GitHubClient, GitHubError } from '../lib/github-api';
import type { IssueRef } from '../lib/issue-context';
import type { BodyDoc, RepoOptions, Request, Result } from '../lib/messaging';
import { getToken } from '../lib/storage';

const OPTIONS_TTL = 5 * 60 * 1000;
const optionsCache = new Map<string, { at: number; data: RepoOptions }>();

let viewerLogin: Promise<string> | null = null;
const repoWrite = new Map<string, Promise<boolean>>();

async function canEdit(gh: GitHubClient, ref: IssueRef, author: string | undefined) {
  viewerLogin ??= gh.getUser().then((u) => u.login).catch((e) => {
    viewerLogin = null;
    throw e;
  });
  const key = `${ref.owner}/${ref.repo}`;
  if (!repoWrite.has(key)) {
    repoWrite.set(key, gh.getRepo(ref).then((r) => !!(r.permissions?.push || r.permissions?.maintain || r.permissions?.admin)).catch(() => false));
  }
  const [login, write] = await Promise.all([viewerLogin, repoWrite.get(key)!]);
  return write || (!!author && author.toLowerCase() === login.toLowerCase());
}

async function client(tokenOverride?: string): Promise<GitHubClient> {
  const token = tokenOverride ?? (await getToken());
  if (!token) throw new GitHubError('No GitHub token configured. Open the extension options to connect.', 401);
  return new GitHubClient(token);
}

async function handle(req: Request): Promise<unknown> {
  switch (req.type) {
    case 'hasToken':
      return !!(await getToken());
    case 'openOptions':
      await chrome.runtime.openOptionsPage();
      return true;
    case 'testToken':
      return (await client(req.token)).getUser();
    case 'getIssue':
      return (await client()).getIssue(req.ref);
    case 'updateIssue':
      return (await client()).updateIssue(req.ref, req.patch);
    case 'getBody': {
      const gh = await client();
      const src = req.target.kind === 'issue' ? await gh.getIssue(req.ref) : await gh.getComment(req.ref, req.target.id);
      const editable = await canEdit(gh, req.ref, src.user?.login);
      return { body: src.body ?? '', updatedAt: src.updated_at, canEdit: editable } satisfies BodyDoc;
    }
    case 'updateBody': {
      const gh = await client();
      const src =
        req.target.kind === 'issue'
          ? await gh.updateIssue(req.ref, { body: req.body })
          : await gh.updateComment(req.ref, req.target.id, req.body);
      return { body: src.body ?? '', updatedAt: src.updated_at, canEdit: true } satisfies BodyDoc;
    }
    case 'renderMarkdown':
      return (await client()).renderMarkdown(req.ref, req.text);
    case 'getRepoOptions': {
      const key = `${req.ref.owner}/${req.ref.repo}`;
      const hit = optionsCache.get(key);
      if (hit && Date.now() - hit.at < OPTIONS_TTL) return hit.data;
      const gh = await client();
      const [labels, assignees, milestones] = await Promise.all([
        gh.listLabels(req.ref),
        gh.listAssignees(req.ref).catch(() => []),
        gh.listMilestones(req.ref).catch(() => []),
      ]);
      const data = { labels, assignees, milestones };
      optionsCache.set(key, { at: Date.now(), data });
      return data;
    }
  }
}

chrome.runtime.onMessage.addListener((req: Request, sender, sendResponse) => {
  // Only accept messages from this extension's own content scripts and pages.
  if (sender.id !== chrome.runtime.id) return false;
  handle(req).then(
    (data) => sendResponse({ ok: true, data } satisfies Result<unknown>),
    (e: unknown) =>
      sendResponse({
        ok: false,
        error: e instanceof Error ? e.message : String(e),
        status: e instanceof GitHubError ? e.status : undefined,
      } satisfies Result<unknown>),
  );
  return true; // keep the channel open for the async response
});

// A new token may belong to a different user or have different repo access.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && 'token' in changes) {
    viewerLogin = null;
    repoWrite.clear();
    optionsCache.clear();
  }
});

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install' && !(await getToken())) {
    await chrome.runtime.openOptionsPage();
  }
});

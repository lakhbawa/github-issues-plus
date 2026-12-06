export interface IssueRef {
  owner: string;
  repo: string;
  number: number;
}

const ISSUE_PATH = /^\/([^/]+)\/([^/]+)\/issues\/(\d+)\/?$/;
/** Projects side panel: `?pane=issue&issue=owner|repo|number`. */
const PANE_ISSUE = /^([^|/]+)\|([^|/]+)\|(\d+)$/;

/**
 * Finds the issue a page shows: `/:owner/:repo/issues/:number`, or the issue open in a
 * Projects side panel (`/users|orgs/:x/projects/:n?issue=owner|repo|number`).
 * Returns null for any other page.
 */
export function parseIssueRef(urlOrPath: string): IssueRef | null {
  let url: URL;
  try {
    url = new URL(urlOrPath, 'https://github.com');
  } catch {
    return null;
  }
  const m = ISSUE_PATH.exec(url.pathname);
  if (m) return { owner: m[1], repo: m[2], number: Number(m[3]) };
  if (/^\/(?:users|orgs)\/[^/]+\/projects\//.test(url.pathname)) {
    const p = PANE_ISSUE.exec(url.searchParams.get('issue') ?? '');
    if (p) return { owner: p[1], repo: p[2], number: Number(p[3]) };
  }
  return null;
}

export function issueKey(ref: IssueRef): string {
  return `${ref.owner}/${ref.repo}#${ref.number}`;
}

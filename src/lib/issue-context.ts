export interface IssueRef {
  owner: string;
  repo: string;
  number: number;
}

const ISSUE_PATH = /^\/([^/]+)\/([^/]+)\/issues\/(\d+)\/?$/;

/** Parses `/:owner/:repo/issues/:number` from a URL or pathname. Returns null for any other page. */
export function parseIssueRef(urlOrPath: string): IssueRef | null {
  let path = urlOrPath;
  try {
    path = new URL(urlOrPath, 'https://github.com').pathname;
  } catch {
    /* treat as a path */
  }
  const m = ISSUE_PATH.exec(path);
  if (!m) return null;
  return { owner: m[1], repo: m[2], number: Number(m[3]) };
}

export function issueKey(ref: IssueRef): string {
  return `${ref.owner}/${ref.repo}#${ref.number}`;
}

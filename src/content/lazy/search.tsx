/** Mounts the issue search into the "Find issue" box (loaded on first focus). */
import { render } from 'preact';
import type { SearchResult } from '../../lib/issue-search';
import { repoFromUrl } from '../../lib/issue-search';
import { IssueSearch, SEARCH_CSS } from '../../ui/issue-search';
import { injectStyle } from '../ui';

/** Repos to rank first: the one in the URL, or the ones most linked from a Projects board. */
function currentRepos(): string[] {
  const here = repoFromUrl(location.href);
  if (here) return [here];
  const counts = new Map<string, number>();
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href*="/issues/"], a[href*="/pull/"]')) {
    const r = repoFromUrl(a.href);
    if (r) counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  return [...counts].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([r]) => r);
}

function open(r: SearchResult, newTab: boolean) {
  const url = `https://github.com/${r.repo}/${r.p ? 'pull' : 'issues'}/${r.n}`;
  if (newTab) {
    window.open(url, '_blank', 'noopener');
    return;
  }
  // On a Projects board, clicking the item's own link opens it in GitHub's side panel.
  const path = new URL(url).pathname.toLowerCase();
  const link = [...document.querySelectorAll<HTMLAnchorElement>('main a[href*="/issues/"], main a[href*="/pull/"]')].find(
    (a) => new URL(a.href).pathname.toLowerCase() === path,
  );
  (document.activeElement as HTMLElement | null)?.blur();
  if (link && /\/projects\/\d+/.test(location.pathname)) link.click();
  else location.assign(url);
}

export function mountSearch(host: HTMLElement, text: string) {
  injectStyle('gips-css', SEARCH_CSS);
  host.textContent = '';
  render(<IssueSearch repos={currentRepos()} onOpen={open} autoFocus initial={text} onEscape={() => (document.activeElement as HTMLElement | null)?.blur()} />, host);
}

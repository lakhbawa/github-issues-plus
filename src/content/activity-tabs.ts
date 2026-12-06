/**
 * Jira-style "All / Comments / History" tabs above the issue timeline.
 *
 * Filtering is pure CSS on GitHub's own timeline (`:has()` tells comment rows from event rows),
 * so it keeps working when React re-renders rows or "Load previous activity" adds more.
 * Nothing is removed from the page; only `<html data-gip-tab>` and the tab bar are ours.
 */

export type ActivityTab = 'all' | 'comments' | 'history';

const TIMELINE = '[data-testid="issue-timeline-container"]';
const COMMENT = '[data-testid^="comment-viewer-outer-box-"]';
const COMMENTS_HEADER = '[data-testid="issue-comments-header"]';
const COMMENTS_CONTAINER = '[data-testid="issue-viewer-comments-container"]';
const STORAGE_KEY = 'gipActivityTab';
/** Set on the issue's own timeline, so GitHub's Activity side panel (same markup) is never filtered. */
const MAIN = 'data-gip-timeline';
const LABELS: Record<ActivityTab, string> = { all: 'All', comments: 'Comments', history: 'History' };
const ORDER: ActivityTab[] = ['all', 'comments', 'history'];

export const ACTIVITY_TABS_CSS = `
html[data-gip-tab="comments"] ${TIMELINE}[${MAIN}]>li:not(:has(${COMMENT})),
html[data-gip-tab="history"] ${TIMELINE}[${MAIN}]>li:has(${COMMENT}){display:none!important}
.gip-activity{margin:8px 0 16px;font:14px/20px var(--fontStack-sansSerif,-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif)}
.gip-tabs{display:flex;gap:8px;border-bottom:1px solid var(--borderColor-muted,#d1d9e0b3)}
.gip-tab{position:relative;display:inline-flex;align-items:center;gap:6px;margin:0 0 -1px;padding:6px 8px 10px;border:0;border-radius:6px 6px 0 0;background:none;color:var(--fgColor-default,#1f2328);font:inherit;cursor:pointer}
.gip-tab:hover{background:var(--control-transparent-bgColor-hover,#818b981a)}
.gip-tab:focus-visible{outline:2px solid var(--focus-outlineColor,#0969da);outline-offset:-2px}
.gip-tab[aria-selected="true"]{font-weight:600}
.gip-tab[aria-selected="true"]::after{content:"";position:absolute;right:8px;bottom:0;left:8px;height:2px;border-radius:6px;background:var(--underlineNav-borderColor-active,#fd8c73)}
.gip-tab-count{min-width:20px;padding:0 6px;border-radius:2em;background:var(--bgColor-neutral-muted,#818b981f);font-size:12px;font-weight:500;line-height:18px;text-align:center}
.gip-tabs-empty{margin:16px 0 0;color:var(--fgColor-muted,#59636e)}
`;

/** The tab an issue opens on: the configured default, or the last one used in 'last' mode. */
let saved: ActivityTab = 'comments';
let current: ActivityTab = saved;
let rememberLast = false;
let lastHash = '';

export async function loadActivityTab(defaultTab: ActivityTab | 'last'): Promise<void> {
  rememberLast = defaultTab === 'last';
  if (!rememberLast) {
    saved = current = defaultTab as ActivityTab;
    return;
  }
  const res = await chrome.storage.local.get(STORAGE_KEY).catch(() => ({}) as Record<string, unknown>);
  const v = (res as Record<string, unknown>)[STORAGE_KEY];
  if (v === 'all' || v === 'comments' || v === 'history') saved = current = v;
}

/** A different issue was opened: start it on the default tab. */
export function resetActivityTab() {
  current = saved;
  lastHash = '';
}

function select(tab: ActivityTab, persist: boolean) {
  current = tab;
  // With a fixed default, switching tabs only lasts until the next issue is opened.
  if (persist && rememberLast) {
    saved = tab;
    chrome.storage.local.set({ [STORAGE_KEY]: tab }).catch(() => {});
  }
  syncActivityTabs(true);
}

function buildBar(): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'gip-activity';
  const list = document.createElement('div');
  list.className = 'gip-tabs';
  list.setAttribute('role', 'tablist');
  list.setAttribute('aria-label', 'Activity');
  for (const tab of ORDER) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gip-tab';
    b.dataset.tab = tab;
    b.setAttribute('role', 'tab');
    b.innerHTML = `<span>${LABELS[tab]}</span><span class="gip-tab-count"></span>`;
    list.appendChild(b);
  }
  const empty = document.createElement('p');
  empty.className = 'gip-tabs-empty';
  empty.hidden = true;
  wrap.append(list, empty);

  list.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('.gip-tab');
    if (b) select(b.dataset.tab as ActivityTab, true);
  });
  list.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    const next = ORDER[(ORDER.indexOf(current) + (e.key === 'ArrowRight' ? 1 : ORDER.length - 1)) % ORDER.length];
    select(next, true);
    list.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  });
  return wrap;
}

/** Puts the bar in place (once per timeline), updates counts and applies the filter. Cheap; runs on every scan. */
/**
 * The issue's own timeline. GitHub's Activity side panel renders another one with the same
 * test id (and comes first in the DOM), so prefer the one in the comments container and
 * never pick one inside a side panel / sidebar.
 */
function mainTimeline(): HTMLElement | null {
  const inComments = document.querySelector<HTMLElement>(`${COMMENTS_CONTAINER} ${TIMELINE}`);
  if (inComments) return inComments;
  return [...document.querySelectorAll<HTMLElement>(TIMELINE)].find((t) => !t.closest('[class*="SidePanel"], [class*="SidebarWrapper"], aside')) ?? null;
}

export function syncActivityTabs(enabled: boolean) {
  const timeline = mainTimeline();
  for (const t of document.querySelectorAll(`[${MAIN}]`)) if (t !== timeline) t.removeAttribute(MAIN);
  if (timeline && enabled && !timeline.hasAttribute(MAIN)) timeline.setAttribute(MAIN, '');
  let bar = document.querySelector<HTMLElement>('.gip-activity');
  if (!enabled || !timeline) {
    bar?.remove();
    delete document.documentElement.dataset.gipTab;
    return;
  }

  // A link to a specific comment or event must not land on a tab that hides it.
  if (location.hash !== lastHash) {
    lastHash = location.hash;
    if (lastHash.startsWith('#issuecomment-') && current === 'history') current = 'comments';
    else if (lastHash.startsWith('#event-') && current === 'comments') current = 'all';
    else if (!lastHash) current = saved;
  }

  // Under GitHub's "Comments" header when there is one, otherwise right above the timeline.
  const header = document.querySelector<HTMLElement>(COMMENTS_HEADER);
  const container = timeline.closest<HTMLElement>(COMMENTS_CONTAINER) ?? timeline;
  const placed = bar && (header ? bar.previousElementSibling === header : bar.nextElementSibling === container);
  if (!bar) bar = buildBar();
  if (!placed) {
    if (header) header.after(bar);
    else container.before(bar);
  }

  const rows = timeline.querySelectorAll(':scope > li');
  const comments = timeline.querySelectorAll(`:scope > li:has(${COMMENT})`).length;
  // Long issues load older activity on demand, so counts only cover what is on the page.
  const more = Array.from(container.querySelectorAll('button')).some((b) => /load (previous|more)/i.test(b.textContent ?? ''));
  const counts: Record<ActivityTab, number> = { all: rows.length, comments, history: rows.length - comments };

  for (const b of bar.querySelectorAll<HTMLElement>('.gip-tab')) {
    const tab = b.dataset.tab as ActivityTab;
    const on = tab === current;
    if (b.getAttribute('aria-selected') !== String(on)) b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    const text = `${counts[tab]}${more ? '+' : ''}`;
    const count = b.querySelector('.gip-tab-count')!;
    if (count.textContent !== text) count.textContent = text;
  }
  const empty = bar.querySelector<HTMLElement>('.gip-tabs-empty')!;
  const emptyText = counts[current] || more ? '' : current === 'comments' ? 'No comments yet.' : current === 'history' ? 'No history yet.' : '';
  empty.hidden = !emptyText;
  if (empty.textContent !== emptyText) empty.textContent = emptyText;

  if (document.documentElement.dataset.gipTab !== current) document.documentElement.dataset.gipTab = current;
}

/**
 * Small fixes for github.com/notifications (loaded only there):
 * - runs of identical rows (e.g. 24× "CI runner switch workflow run failed for dev branch")
 *   collapse into the first one, with "+23 more like this" to expand and "Select all 24"
 *   to hand them to GitHub's own bulk actions (Done, Unsubscribe…);
 * - rows that are about you (the Direct kinds chosen in options) get an accent bar.
 */
import { classify, type NotifPrefs } from '../../lib/notifications';
import { ensureFilterBar, FILTERS_CSS, kindFilter, parseInboxQuery } from './inbox-filters';
import { applyKindFilter, KIND_CSS } from './inbox-kind';

export const INBOX_CSS = FILTERS_CSS + KIND_CSS + `
.gip-inbox-direct{box-shadow:inset 3px 0 0 var(--borderColor-accent-emphasis,#0969da)}
.gip-inbox-direct .markdown-title{font-weight:600}
.gip-inbox-dup{display:none!important}
.gip-inbox-more{display:flex;gap:8px;align-items:center;margin:-4px 0 8px 72px;font:12px/18px var(--fontStack-sansSerif,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif)}
.gip-inbox-more button{padding:1px 8px;border:1px solid var(--borderColor-default,#d1d9e0);border-radius:2em;background:var(--bgColor-default,#fff);color:var(--fgColor-default,#1f2328);font:inherit;cursor:pointer}
.gip-inbox-more button:hover{background:var(--bgColor-muted,#f6f8fa)}
.gip-inbox-count{padding:0 6px;border-radius:2em;background:var(--bgColor-neutral-muted,#818b981f);font-weight:600}
`;

const ROW = 'li.notifications-list-item';

function reasonOf(row: Element): string {
  try {
    const raw = row.querySelector<HTMLElement>('a.notification-list-item-link')?.dataset.hydroClick;
    return JSON.parse(raw ?? '{}')?.payload?.metadata?.reason ?? '';
  } catch {
    return '';
  }
}

/** Repo plus title: rows with the same key are "the same notification again". */
function keyOf(row: Element): string {
  const repo = row.querySelector('a.notification-list-item-link p.f6')?.firstChild?.textContent?.trim() ?? '';
  const title = row.querySelector('.markdown-title')?.textContent?.trim().replace(/\s+/g, ' ') ?? '';
  return `${repo.split(/\s[–-]\s/)[0]}|${title}`;
}

let groupId = 0;

function collapse(list: Element) {
  // Undo previous grouping in this list (rows may have been added by "load more").
  list.querySelectorAll('.gip-inbox-more').forEach((m) => m.remove());
  list.querySelectorAll('.gip-inbox-dup').forEach((r) => r.classList.remove('gip-inbox-dup'));
  const rows = Array.from(list.querySelectorAll(`:scope > ${ROW}`));
  let i = 0;
  while (i < rows.length) {
    const k = keyOf(rows[i]);
    let j = i + 1;
    while (j < rows.length && keyOf(rows[j]) === k) j++;
    const run = rows.slice(i, j);
    if (run.length >= 3) {
      const id = String(++groupId);
      const rest = run.slice(1);
      rest.forEach((r) => r.classList.add('gip-inbox-dup'));
      const bar = document.createElement('div');
      bar.className = 'gip-inbox-more';
      bar.innerHTML = `<span class="gip-inbox-count">×${run.length}</span><button type="button" data-act="toggle">+${rest.length} more like this</button><button type="button" data-act="select">Select all ${run.length}</button>`;
      bar.dataset.group = id;
      bar.addEventListener('click', (e) => {
        const act = (e.target as HTMLElement).closest<HTMLElement>('button')?.dataset.act;
        if (!act) return;
        e.preventDefault();
        e.stopPropagation();
        if (act === 'toggle') {
          const open = rest[0].classList.contains('gip-inbox-dup');
          rest.forEach((r) => r.classList.toggle('gip-inbox-dup', !open));
          (e.target as HTMLElement).textContent = open ? 'Show less' : `+${rest.length} more like this`;
        } else {
          // Real clicks, so GitHub's own bulk-action bar (Done, Unsubscribe…) appears.
          for (const r of run) {
            const cb = r.querySelector<HTMLInputElement>('input.js-notification-bulk-action-check-item');
            if (cb && !cb.checked) cb.click();
          }
        }
      });
      run[0].appendChild(bar);
    }
    i = j;
  }
}

export function enhanceInbox(prefs: NotifPrefs) {
  ensureFilterBar();
  const kind = kindFilter(parseInboxQuery(new URLSearchParams(location.search).get('query') ?? ''));
  if (kind) applyKindFilter(kind, () => enhanceInbox(prefs));
  const fresh = document.querySelectorAll<HTMLElement>(`${ROW}:not([data-gip-inbox])`);
  if (!fresh.length) return;
  const lists = new Set<Element>();
  for (const row of fresh) {
    row.dataset.gipInbox = '';
    const reason = reasonOf(row);
    if (reason && classify({ reason, type: '', repo: '' }, prefs) === 'direct') row.classList.add('gip-inbox-direct');
    if (row.parentElement) lists.add(row.parentElement);
  }
  lists.forEach(collapse);
}

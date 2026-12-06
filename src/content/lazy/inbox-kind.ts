/**
 * "Issues" / "Pull requests" on github.com/notifications. GitHub's query treats `is:issue` and
 * `is:pull-request` both as "issues or PRs" and pages are fixed at 25 rows, so we keep the
 * query (GitHub already drops CI and alerts), remove rows of the other kind, and fetch the
 * following pages until there are 25 rows to show or we've checked MAX_PAGES pages; "Load more"
 * continues from there. Fetched rows are GitHub's own markup, so checkboxes and actions work.
 */
export type Kind = 'issue' | 'pull';

const ROW = 'li.notifications-list-item';
const PAGE_TARGET = 25;
const MAX_PAGES = 10;

export const KIND_CSS = `
.gip-kind-paginator{display:none!important}
.gip-kind-status{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:-4px 0 16px;padding:8px 12px;color:var(--fgColor-muted,#59636e);font:13px/20px var(--fontStack-sansSerif,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif)}
.gip-kind-status button{padding:3px 12px;border:1px solid var(--borderColor-default,#d1d9e0);border-radius:6px;background:var(--bgColor-default,#fff);color:var(--fgColor-default,#1f2328);font:inherit;font-weight:500;cursor:pointer}
.gip-kind-status button:disabled{opacity:.6;cursor:default}
`;

export function kindOfRow(row: Element): Kind | 'other' {
  const href = row.querySelector('a.notification-list-item-link')?.getAttribute('href') ?? '';
  if (/\/pull\/\d+/.test(href)) return 'pull';
  if (/\/issues\/\d+/.test(href)) return 'issue';
  return 'other';
}

function nextUrl(root: ParentNode): string | null {
  const a = [...root.querySelectorAll<HTMLAnchorElement>('a[href*="after="]')].find((x) => /next/i.test(x.textContent ?? '') || /next/i.test(x.getAttribute('aria-label') ?? ''));
  return a?.getAttribute('href') ?? null;
}

function totalOf(root: ParentNode): number | null {
  const t = root.querySelector('.js-notifications-list-paginator-counts')?.textContent ?? '';
  const m = t.replace(/,/g, '').match(/of\s+(\d+)/);
  return m ? Number(m[1]) : null;
}

export function applyKindFilter(kind: Kind, onRowsAdded: () => void) {
  const list = document.querySelector<HTMLElement>('.js-notifications-list ul.js-navigation-container');
  if (!list || list.dataset.gipKind) return;
  list.dataset.gipKind = kind;

  let checked = 0;
  for (const row of list.querySelectorAll(`:scope > ${ROW}`)) {
    checked++;
    if (kindOfRow(row) !== kind) row.remove();
  }
  const total = totalOf(document);
  let next = nextUrl(document);
  const paginator = document.querySelector('.js-notifications-list-paginator-counts')?.closest('.d-flex.width-full, .d-flex');
  paginator?.classList.add('gip-kind-paginator');

  const status = document.createElement('div');
  status.className = 'gip-kind-status';
  const text = document.createElement('span');
  const more = document.createElement('button');
  more.type = 'button';
  more.textContent = 'Load more';
  status.append(text, more);
  document.querySelector('.js-notifications-list')?.after(status);

  const noun = kind === 'issue' ? 'issue' : 'pull request';
  const shown = () => list.querySelectorAll(`:scope > ${ROW}`).length;
  const render = (loading: boolean) => {
    const n = shown();
    const of = total ? ` of ${total.toLocaleString()}` : '';
    text.textContent = `${n.toLocaleString()} ${noun}${n === 1 ? '' : 's'} · checked ${checked.toLocaleString()}${of} notifications${loading ? '…' : ''}`;
    more.hidden = !next;
    more.disabled = loading;
  };

  const load = async () => {
    const target = shown() + PAGE_TARGET;
    render(true);
    for (let page = 0; next && page < MAX_PAGES && shown() < target; page++) {
      try {
        const res = await fetch(next, { credentials: 'same-origin', headers: { Accept: 'text/html' } });
        if (!res.ok) break;
        const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
        const rows = [...doc.querySelectorAll(`.js-notifications-list ul.js-navigation-container > ${ROW}`)];
        checked += rows.length;
        for (const row of rows) if (kindOfRow(row) === kind) list.appendChild(document.adoptNode(row));
        next = nextUrl(doc);
        onRowsAdded();
      } catch {
        break;
      }
      render(true);
    }
    render(false);
  };
  more.addEventListener('click', () => void load());
  render(false);
  if (next && shown() < PAGE_TARGET) void load();
}

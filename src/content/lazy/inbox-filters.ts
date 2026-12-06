/**
 * Filter bar for github.com/notifications. GitHub's filters are split across the sidebar
 * (reasons, repos) and the query box (types, read state), and its sidebar can't combine
 * them. This bar puts the useful ones in one place, combinable:
 *   about you:  For me · Assigned · Review requested · Mentioned · Participating · Created by me
 *   refine:     type (Issues & PRs / CI / Security) · repository · Unread only · Clear
 * It replaces GitHub's sidebar (hidden once the bar is in place), including Inbox/Saved/Done.
 * Every chip just rewrites `?query=`, so GitHub does the filtering and bulk actions still work.
 */

export interface InboxQuery {
  read: 'unread' | 'read' | 'done' | 'saved' | null;
  reasons: string[];
  type: string | null;
  repo: string | null;
  /** Anything else typed in the query box (kept as-is). */
  rest: string[];
}

export const TYPES: { key: string; label: string; title: string }[] = [
  { key: 'issue-or-pull-request', label: 'Issues & PRs', title: 'Only issues and pull requests (hides CI runs)' },
  { key: 'issue', label: 'Issues', title: 'Only issues' },
  { key: 'pull-request', label: 'Pull requests', title: 'Only pull requests' },
  { key: 'check-suite', label: 'CI', title: 'Only CI / workflow runs' },
  { key: 'repository-vulnerability-alert', label: 'Security', title: 'Only Dependabot and security alerts' },
];

export const WHO: { key: string; label: string; reasons: string[]; side?: string; title: string }[] = [
  { key: 'forme', label: 'For me', reasons: ['assign', 'review-requested', 'mention', 'team-mention'], title: 'Assigned, review requested, or @mentioned (you or your team)' },
  { key: 'assign', label: 'Assigned', reasons: ['assign'], side: 'reason:assign', title: 'Issues and PRs assigned to you' },
  { key: 'review', label: 'Review requested', reasons: ['review-requested'], side: 'reason:review-requested', title: 'PRs waiting for your review' },
  { key: 'mention', label: 'Mentioned', reasons: ['mention', 'team-mention'], side: 'reason:mention', title: '@you or a team you are on' },
  { key: 'participating', label: 'Participating', reasons: ['participating'], side: 'reason:participating', title: 'Threads you commented on, were assigned or mentioned in' },
  { key: 'author', label: 'Created by me', reasons: ['author'], title: 'Activity on issues and PRs you opened' },
];

const TYPE_KEYS = new Set(TYPES.map((t) => t.key));

export function parseInboxQuery(q: string): InboxQuery {
  const out: InboxQuery = { read: null, reasons: [], type: null, repo: null, rest: [] };
  for (const tok of q.trim().split(/\s+/).filter(Boolean)) {
    const [k, ...v] = tok.split(':');
    const val = v.join(':');
    const alias = k === 'is' && val === 'pr' ? 'pull-request' : val;
    if (k === 'is' && ['unread', 'read', 'done', 'saved'].includes(val)) out.read = val as InboxQuery['read'];
    else if (k === 'is' && TYPE_KEYS.has(alias)) out.type = alias;
    else if (k === 'reason' && val) out.reasons.push(val.toLowerCase());
    else if (k === 'repo' && val) out.repo = val;
    else out.rest.push(tok);
  }
  return out;
}

export function buildInboxQuery(q: InboxQuery): string {
  return [
    q.read && `is:${q.read}`,
    ...q.reasons.map((r) => `reason:${r}`),
    q.type && `is:${q.type}`,
    q.repo && `repo:${q.repo}`,
    ...q.rest,
  ]
    .filter(Boolean)
    .join(' ');
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Issues-only / PRs-only: GitHub can't tell them apart in a query, so the page filters rows. */
export function kindFilter(q: InboxQuery): 'issue' | 'pull' | null {
  return q.type === 'issue' ? 'issue' : q.type === 'pull-request' ? 'pull' : null;
}

export function activeWho(q: InboxQuery): string | null {
  if (!q.reasons.length) return null;
  return WHO.find((w) => sameSet(w.reasons, q.reasons))?.key ?? null;
}

export const FILTERS_CSS = `
body:has(.gip-nf) .js-notifications-container > .d-md-flex.col-md-3,body:has(.gip-nf) .js-notifications-container > .d-md-none{display:none!important}
body:has(.gip-nf) .js-notifications-container > .col-md-9{flex:1 1 auto;width:100%;max-width:none}
.gip-nf-links{display:flex;gap:12px;margin-left:auto}
.gip-nf-links a{color:var(--fgColor-muted,#59636e)}
.gip-nf-links a:hover{color:var(--fgColor-accent,#0969da)}
.gip-nf{display:flex;flex-direction:column;gap:8px;margin:0 0 12px;padding:10px 12px;border:1px solid var(--borderColor-default,#d1d9e0);border-radius:6px;background:var(--bgColor-muted,#f6f8fa);font:12px/20px var(--fontStack-sansSerif,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif)}
.gip-nf-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.gip-nf-label{min-width:64px;color:var(--fgColor-muted,#59636e);font-weight:600}
.gip-nf a.gip-nf-chip,.gip-nf button.gip-nf-chip{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border:1px solid var(--borderColor-default,#d1d9e0);border-radius:2em;background:var(--bgColor-default,#fff);color:var(--fgColor-default,#1f2328);font:inherit;font-weight:500;text-decoration:none;cursor:pointer;white-space:nowrap}
.gip-nf .gip-nf-chip:hover{background:var(--control-bgColor-hover,#eff2f5);text-decoration:none}
.gip-nf .gip-nf-chip[aria-pressed="true"]{border-color:var(--borderColor-accent-emphasis,#0969da);background:var(--bgColor-accent-muted,#ddf4ff);color:var(--fgColor-accent,#0969da)}
.gip-nf-n{padding:0 6px;border-radius:2em;background:var(--bgColor-neutral-muted,#818b981f);color:var(--fgColor-default,#1f2328);font-size:11px;line-height:18px}
.gip-nf-sep{width:1px;height:18px;margin:0 4px;background:var(--borderColor-default,#d1d9e0)}
.gip-nf select{height:26px;max-width:260px;padding:0 24px 0 8px;border:1px solid var(--borderColor-default,#d1d9e0);border-radius:6px;background-color:var(--bgColor-default,#fff);color:var(--fgColor-default,#1f2328);font:inherit}
.gip-nf select.is-set{border-color:var(--borderColor-accent-emphasis,#0969da);color:var(--fgColor-accent,#0969da)}
.gip-nf-toggle{display:inline-flex;align-items:center;gap:6px;margin-left:auto;color:var(--fgColor-default,#1f2328);cursor:pointer}
.gip-nf-clear{border:0;background:none;color:var(--fgColor-accent,#0969da);font:inherit;cursor:pointer;padding:0 4px}
.gip-nf-clear:hover{text-decoration:underline}
`;

/** Unread counts GitHub already prints in its sidebar ("🎯 Assigned 10", "lakhbawa/castkro 600"). */
function sidebarCounts(): { reasons: Map<string, string>; repos: [string, string][] } {
  const reasons = new Map<string, string>();
  const repos: [string, string][] = [];
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href^="/notifications?query="]')) {
    const q = decodeURIComponent(a.getAttribute('href')!.split('query=')[1] ?? '').replace(/\+/g, ' ');
    const n = a.textContent?.trim().match(/(\d[\d,]*)$/)?.[1] ?? '';
    if (/^reason:[\w-]+$/.test(q)) reasons.set(q, n);
    else if (/^repo:[\w.-]+\/[\w.-]+$/.test(q)) repos.push([q.slice(5), n]);
  }
  return { reasons, repos };
}

const hrefFor = (q: InboxQuery) => `/notifications?query=${encodeURIComponent(buildInboxQuery(q))}`;

function chip(label: string, q: InboxQuery, pressed: boolean, title: string, count?: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.className = 'gip-nf-chip';
  a.href = hrefFor(q);
  a.title = title;
  a.setAttribute('aria-pressed', String(pressed));
  a.textContent = label;
  if (count && count !== '0') {
    const n = document.createElement('span');
    n.className = 'gip-nf-n';
    n.textContent = count;
    a.appendChild(n);
  }
  return a;
}

function row(label: string): HTMLDivElement {
  const r = document.createElement('div');
  r.className = 'gip-nf-row';
  const l = document.createElement('span');
  l.className = 'gip-nf-label';
  l.textContent = label;
  r.appendChild(l);
  return r;
}

export function ensureFilterBar() {
  const raw = new URLSearchParams(location.search).get('query') ?? '';
  const existing = document.querySelector<HTMLElement>('.gip-nf');
  if (existing?.dataset.query === raw) return;
  const container = document.querySelector('.js-check-all-container');
  const searchRow = container?.firstElementChild;
  if (!container || !searchRow) return;

  const q = parseInboxQuery(raw);
  const { reasons: counts, repos } = sidebarCounts();
  const bar = document.createElement('div');
  bar.className = 'gip-nf';
  bar.dataset.query = raw;

  // Folder (replaces the hidden sidebar's Inbox / Saved / Done), plus its settings links
  const folder = row('Show');
  const inFolder = q.read === 'saved' || q.read === 'done' ? q.read : 'inbox';
  const folders: [string, InboxQuery['read'], string][] = [
    ['Inbox', q.read === 'unread' ? 'unread' : null, 'Notifications you have not marked done'],
    ['Saved', 'saved', 'Notifications you saved for later'],
    ['Done', 'done', 'Notifications you marked done'],
  ];
  for (const [label, read, title] of folders) {
    const on = (read === 'saved' || read === 'done' ? read : 'inbox') === inFolder;
    folder.appendChild(chip(label, { ...q, read }, on, title));
  }
  const links = document.createElement('span');
  links.className = 'gip-nf-links';
  for (const [label, href] of [
    ['Notification settings', '/settings/notifications'],
    ['Subscriptions', '/notifications/subscriptions'],
    ['Watched repositories', '/watching'],
  ]) {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = label;
    links.appendChild(a);
  }
  folder.appendChild(links);
  bar.appendChild(folder);

  // About you
  const who = row('About you');
  const current = activeWho(q);
  for (const w of WHO) {
    const on = current === w.key;
    who.appendChild(chip(w.label, { ...q, reasons: on ? [] : w.reasons }, on, w.title, w.side ? counts.get(w.side) : undefined));
  }
  bar.appendChild(who);

  // Refine
  const refine = row('Refine');
  for (const t of TYPES) {
    const on = q.type === t.key;
    refine.appendChild(chip(t.label, { ...q, type: on ? null : t.key }, on, t.title));
  }
  const sep = document.createElement('span');
  sep.className = 'gip-nf-sep';
  refine.appendChild(sep);

  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Repository');
  select.add(new Option('All repositories', ''));
  const known = new Set(repos.map(([r]) => r.toLowerCase()));
  if (q.repo && !known.has(q.repo.toLowerCase())) repos.unshift([q.repo, '']);
  for (const [r, n] of repos) select.add(new Option(n ? `${r} (${n})` : r, r));
  select.value = q.repo ?? '';
  select.classList.toggle('is-set', !!q.repo);
  select.addEventListener('change', () => location.assign(hrefFor({ ...q, repo: select.value || null })));
  refine.appendChild(select);

  const toggle = document.createElement('label');
  toggle.className = 'gip-nf-toggle';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = q.read === 'unread';
  cb.addEventListener('change', () => location.assign(hrefFor({ ...q, read: cb.checked ? 'unread' : null })));
  toggle.append(cb, 'Unread only');
  refine.appendChild(toggle);

  if (q.reasons.length || q.type || q.repo || q.rest.length) {
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'gip-nf-clear';
    clear.textContent = 'Clear filters';
    clear.addEventListener('click', () => location.assign(hrefFor({ read: q.read, reasons: [], type: null, repo: null, rest: [] })));
    refine.appendChild(clear);
  }
  bar.appendChild(refine);

  existing?.remove();
  searchRow.after(bar);
}

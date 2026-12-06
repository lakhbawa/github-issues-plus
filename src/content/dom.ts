import type { EditTarget } from '../lib/messaging';

/**
 * Every GitHub DOM selector lives here. GitHub serves two issue UIs (classic Rails and the
 * newer React one), so each entry lists selectors for both. When GitHub changes markup,
 * this is the only file to update.
 */
export const SEL = {
  title: ['[data-testid="issue-title"]', 'bdi.js-issue-title', '.js-issue-title'],
  sidebar: ['[data-testid="issue-viewer-metadata-pane"]', '[data-testid="sidebar-section"]', '#partial-discussion-sidebar'],
  issueBodyContainer: [
    '[data-testid="issue-body"]',
    '[data-testid="issue-body-viewer"]',
    '[data-testid="issue-viewer-issue-container"]',
  ],
  markdownBody: '.markdown-body',
  taskCheckbox: 'input.task-list-item-checkbox, li.task-list-item > input[type="checkbox"], li.task-list-item > p > input[type="checkbox"]',
  /** Places where a .markdown-body is not a rendered comment (previews, editors, our own UI). */
  notABody: 'form, [contenteditable="true"], .gip-root, .js-preview-body, [data-testid="markdown-editor-preview"]',
} as const;

export function queryFirst(selectors: readonly string[], root: ParentNode = document): HTMLElement | null {
  for (const s of selectors) {
    const el = root.querySelector<HTMLElement>(s);
    if (el) return el;
  }
  return null;
}

const COMMENT_ID_RE = /#issuecomment-(\d+)/;
const CLASSIC_COMMENT_ID_RE = /^issuecomment-(\d+)$/;
const CLASSIC_ISSUE_ID_RE = /^issue-\d+$/;

/**
 * Works out what a rendered `.markdown-body` belongs to: a comment (by its permalink,
 * which both UIs render) or the issue description. Returns null for anything else.
 */
export function resolveTarget(body: HTMLElement): EditTarget | null {
  if (body.closest(SEL.notABody)) return null;
  if (body.parentElement?.closest(SEL.markdownBody)) return null; // nested

  // Classic UI: the comment wrapper carries id="issuecomment-123".
  const classic = body.closest<HTMLElement>('[id^="issuecomment-"]');
  const cm = classic && CLASSIC_COMMENT_ID_RE.exec(classic.id);
  if (cm) return { kind: 'comment', id: Number(cm[1]) };

  // The issue description.
  for (const s of SEL.issueBodyContainer) if (body.closest(s)) return { kind: 'issue' };
  const issueWrap = body.closest<HTMLElement>('[id^="issue-"]');
  if (issueWrap && CLASSIC_ISSUE_ID_RE.test(issueWrap.id)) return { kind: 'issue' };

  // React UI: walk up until the ancestor holds exactly one comment permalink, and stop
  // before reaching an ancestor that holds other comment bodies too.
  let node: HTMLElement | null = body.parentElement;
  for (let depth = 0; node && depth < 10; depth++, node = node.parentElement) {
    if (node.querySelectorAll(SEL.markdownBody).length > 1) break;
    const links = node.querySelectorAll<HTMLAnchorElement>('a[href*="#issuecomment-"]');
    if (links.length > 1) break;
    if (links.length === 1) {
      const m = COMMENT_ID_RE.exec(links[0].getAttribute('href') ?? '');
      if (m) return { kind: 'comment', id: Number(m[1]) };
    }
  }

  // Classic fallback: the first comment in the discussion is the description.
  const discussion = document.querySelector('.js-discussion');
  if (discussion && discussion.querySelector(SEL.markdownBody) === body) return { kind: 'issue' };
  return null;
}

export function targetKey(t: EditTarget): string {
  return t.kind === 'issue' ? 'issue' : `comment-${t.id}`;
}

export function encodeTarget(t: EditTarget): string {
  return t.kind === 'issue' ? 'issue' : String(t.id);
}

export function decodeTarget(s: string | undefined): EditTarget | null {
  if (!s) return null;
  if (s === 'issue') return { kind: 'issue' };
  const id = Number(s);
  return Number.isFinite(id) ? { kind: 'comment', id } : null;
}

/** Task-list checkboxes inside a rendered body, in document order. */
export function taskCheckboxes(body: HTMLElement): HTMLInputElement[] {
  return Array.from(body.querySelectorAll<HTMLInputElement>(SEL.taskCheckbox)).filter(
    (cb) => cb.closest(SEL.markdownBody) === body,
  );
}

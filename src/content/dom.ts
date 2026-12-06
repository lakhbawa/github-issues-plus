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
  /** React UI: wraps one comment; its test id ends with the comment's GraphQL node id. */
  commentBox: '[data-testid^="comment-viewer-outer-box-"]',
  /** GitHub's own "…" menus and title pencil, which open our editors instead of GitHub's. */
  commentMenuButton: '[data-testid="comment-header-hamburger"]',
  issueMenuButton: '[data-telemetry-action="issues.body.open_actions_menu"]',
  titleEditButton: '[data-testid="edit-issue-title-button"]',
  /** New-comment box (React UI and classic). */
  composerTextarea: '[data-testid="comment-composer"] textarea, textarea#new_comment_field',
  /** New-issue description: the /issues/new page, and the "Create new issue" dialog (checked by heading). */
  createIssueTextarea: '[data-testid="issue-create-pane-container"] textarea, [role="dialog"] textarea[aria-label="Markdown value"]',
  taskCheckbox: 'input.task-list-item-checkbox, li.task-list-item > input[type="checkbox"], li.task-list-item > p > input[type="checkbox"]',
  /** React UI's own interactive checklists (each item has a "…" menu). GitHub saves ticks on these itself. */
  githubTaskCheckbox: 'input[type="checkbox"][class*="taskStatusCheckbox"], [class*="task-list-item__"] input[type="checkbox"]',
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

/**
 * GitHub now renders each body as `.markdown-body > .markdown-body.safe-html-box`: an inner
 * wrapper that holds the real content. Treat such a wrapper as part of its outer body.
 */
function isContentWrapper(inner: Element): boolean {
  const parent = inner.parentElement;
  if (!parent?.matches(SEL.markdownBody)) return false;
  return /\bsafe-html-box/.test(inner.className) || parent.childElementCount === 1;
}

/** The outermost `.markdown-body` that `el` belongs to, looking through content wrappers. */
function owningBody(el: Element): Element | null {
  let body = el.closest(SEL.markdownBody);
  while (body && isContentWrapper(body)) body = body.parentElement!;
  return body;
}

/** Rendered bodies under `root`, not counting content wrappers. */
function countBodies(root: Element): number {
  let n = 0;
  for (const b of root.querySelectorAll(SEL.markdownBody)) if (!isContentWrapper(b)) n++;
  return n;
}

/**
 * Decodes a new-style issue comment node id (`IC_` + base64url msgpack `[0, repoId, commentId]`)
 * into the REST comment id. Returns null for anything else.
 */
export function commentIdFromNodeId(nodeId: string): number | null {
  const m = /^IC_([A-Za-z0-9_-]+)$/.exec(nodeId);
  if (!m) return null;
  let bytes: number[];
  try {
    bytes = Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  let i = 0;
  const readInt = (): number | null => {
    const t = bytes[i++];
    if (t === undefined) return null;
    if (t <= 0x7f) return t;
    const size = { 0xcc: 1, 0xcd: 2, 0xce: 4, 0xcf: 8 }[t];
    if (!size || i + size > bytes.length) return null;
    let v = 0;
    for (let k = 0; k < size; k++) v = v * 256 + bytes[i++];
    return v;
  };
  if (bytes[i++] !== 0x93) return null; // fixarray of 3
  if (readInt() === null || readInt() === null) return null; // version, repository id
  const id = readInt();
  return id !== null && i === bytes.length && Number.isSafeInteger(id) && id > 0 ? id : null;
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
  if (body.parentElement?.closest(SEL.markdownBody)) return null; // nested, incl. content wrappers

  // Classic UI: the comment wrapper carries id="issuecomment-123".
  const classic = body.closest<HTMLElement>('[id^="issuecomment-"]');
  const cm = classic && CLASSIC_COMMENT_ID_RE.exec(classic.id);
  if (cm) return { kind: 'comment', id: Number(cm[1]) };

  // React UI: the comment box's test id carries the comment's node id.
  const box = body.closest<HTMLElement>(SEL.commentBox);
  if (box) {
    const id = commentIdFromNodeId(box.dataset.testid!.slice('comment-viewer-outer-box-'.length));
    if (id) return { kind: 'comment', id };
  }

  // The issue description.
  for (const s of SEL.issueBodyContainer) if (body.closest(s)) return { kind: 'issue' };
  const issueWrap = body.closest<HTMLElement>('[id^="issue-"]');
  if (issueWrap && CLASSIC_ISSUE_ID_RE.test(issueWrap.id)) return { kind: 'issue' };

  // React UI: walk up until the ancestor holds exactly one comment permalink, and stop
  // before reaching an ancestor that holds other comment bodies too.
  let node: HTMLElement | null = body.parentElement;
  for (let depth = 0; node && depth < 10; depth++, node = node.parentElement) {
    if (countBodies(node) > 1) break;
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

/**
 * Every checklist box in a body, for counting progress: the plain rendered boxes we tick
 * ourselves plus the interactive ones GitHub's React UI renders (and saves) on its own.
 */
export function allTaskCheckboxes(body: HTMLElement): HTMLInputElement[] {
  return Array.from(body.querySelectorAll<HTMLInputElement>(`${SEL.taskCheckbox}, ${SEL.githubTaskCheckbox}`)).filter(
    (cb) => owningBody(cb) === body,
  );
}

/** Task-list checkboxes inside a rendered body, in document order. */
export function taskCheckboxes(body: HTMLElement): HTMLInputElement[] {
  return Array.from(body.querySelectorAll<HTMLInputElement>(SEL.taskCheckbox)).filter(
    (cb) => owningBody(cb) === body,
  );
}

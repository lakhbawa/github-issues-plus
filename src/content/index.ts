/**
 * Core content script. It runs on every GitHub page, so it is deliberately tiny: no
 * framework, a few delegated listeners on `window`, one debounced MutationObserver,
 * and no API calls until the user interacts. The editor (Tiptap) and the quick-edit
 * popover are separate chunks, loaded on first hover or click.
 */
import { issueKey, parseIssueRef, type IssueRef } from '../lib/issue-context';
import { findTasks, setTaskChecked } from '../lib/markdown/checklist';
import { friendlyError, rpc, type BodyDoc, type EditTarget } from '../lib/messaging';
import { DEFAULT_SETTINGS, getSettings, notifPrefs, type Settings } from '../lib/storage';
import { SEL, allTaskCheckboxes, decodeTarget, encodeTarget, queryFirst, resolveTarget, targetKey, taskCheckboxes } from './dom';
import { CORE_CSS, injectStyle, toast, upsertProgress } from './ui';
import { BELL_CSS, ensureBell, HIDE_GITHUB_INBOX_CSS } from './bell';
import { ensureFindBox, FIND_CSS } from './find-box';
import { ACTIVITY_TABS_CSS, loadActivityTab, resetActivityTab, syncActivityTabs } from './activity-tabs';

type EditorModule = typeof import('./lazy/editor');
type QuickEditModule = typeof import('./lazy/quick-edit');

let settings: Settings = DEFAULT_SETTINGS;
let ref: IssueRef | null = null;

// ---------- lazy chunks ----------
let editorMod: Promise<EditorModule> | null = null;
let quickMod: Promise<QuickEditModule> | null = null;
let editorReady: EditorModule | null = null; // set once loaded, so a click can open synchronously
const loadEditor = () =>
  (editorMod ??= import(/* @vite-ignore */ chrome.runtime.getURL('lazy/editor.js')).then((m: EditorModule) => (editorReady = m)));

/** Loads the editor code when the browser is idle, on issue pages only, so the first click is instant. */
let preloadQueued = false;
function preloadEditorWhenIdle() {
  if (preloadQueued) return;
  preloadQueued = true;
  const run = () => void loadEditor().catch(() => (preloadQueued = false));
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 1500);
}

const onProjectsPage = () => /^\/(?:users|orgs)\/[^/]+\/projects\//.test(location.pathname);
type InboxModule = typeof import('./lazy/inbox');
let inboxMod: Promise<InboxModule> | null = null;
const loadInbox = () => (inboxMod ??= import(/* @vite-ignore */ chrome.runtime.getURL('lazy/inbox.js')));
type SearchModule = typeof import('./lazy/search');
let searchMod: Promise<SearchModule> | null = null;
const loadSearch = () => (searchMod ??= import(/* @vite-ignore */ chrome.runtime.getURL('lazy/search.js')));
type NotifModule = typeof import('./lazy/notifications');
let notifMod: Promise<NotifModule> | null = null;
const loadNotifications = () => (notifMod ??= import(/* @vite-ignore */ chrome.runtime.getURL('lazy/notifications.js')));
const loadQuickEdit = () => (quickMod ??= import(/* @vite-ignore */ chrome.runtime.getURL('lazy/quick-edit.js')));

// ---------- body documents (prefetched on hover, short-lived) ----------
// Long enough to cover hover → click; saving re-fetches and checks for conflicts anyway.
const DOC_TTL = 60_000;
const docCache = new Map<string, { at: number; p: Promise<BodyDoc> }>();

function getDoc(r: IssueRef, target: EditTarget, fresh = false): Promise<BodyDoc> {
  const key = `${issueKey(r)}:${targetKey(target)}`;
  const hit = docCache.get(key);
  if (!fresh && hit && Date.now() - hit.at < DOC_TTL) return hit.p;
  const p = rpc({ type: 'getBody', ref: r, target });
  p.catch(() => docCache.delete(key));
  docCache.set(key, { at: Date.now(), p });
  return p;
}

function forgetDoc(r: IssueRef, target: EditTarget) {
  docCache.delete(`${issueKey(r)}:${targetKey(target)}`);
}

// ---------- scanning ----------
function scan() {
  if (settings.notifications) {
    injectStyle('gip-bell-css', BELL_CSS + (settings.notifHideGitHubInbox ? HIDE_GITHUB_INBOX_CSS : ''));
    ensureBell((bell) => void loadNotifications().then((m) => m.toggleNotifPanel(bell)));
  }
  if (settings.notifications && /^\/notifications\/?$/.test(location.pathname) && (document.querySelector('li.notifications-list-item:not([data-gip-inbox])') || !document.querySelector('.gip-nf'))) {
    void loadInbox().then((m) => {
      injectStyle('gip-inbox-css', m.INBOX_CSS);
      m.enhanceInbox(notifPrefs(settings));
    });
  }
  if (settings.issueSearch) {
    injectStyle('gip-find-css', FIND_CSS);
    ensureFindBox((host, text) => void loadSearch().then((m) => m.mountSearch(host, text)));
  }
  if (settings.richComposer) scanComposers();
  const current = parseIssueRef(location.href);
  if (!current) {
    ref = null;
    syncActivityTabs(false);
    return;
  }
  // A Projects side panel can switch to another issue without a page load, and React may
  // reuse the same elements for it, so forget what we worked out for the previous issue.
  if (ref && issueKey(ref) !== issueKey(current)) {
    for (const el of document.querySelectorAll<HTMLElement>('[data-gip-target]:not([data-gip-editing]), [data-gip-skip]')) {
      delete el.dataset.gipTarget;
      delete el.dataset.gipSkip;
      delete el.dataset.gipEditable;
    }
  }
  const changed = !ref || issueKey(ref) !== issueKey(current);
  ref = current;
  injectStyle('gip-core-css', CORE_CSS);
  if (settings.activityTabs) injectStyle('gip-activity-css', ACTIVITY_TABS_CSS);
  if (changed) resetActivityTab();
  syncActivityTabs(settings.activityTabs);
  if (settings.clickToEdit || settings.richComposer) preloadEditorWhenIdle();
  // Opening an issue in the Projects pane is an explicit action: fetch its description now,
  // so clicking into it opens with the markdown already here.
  if (changed && onProjectsPage() && settings.clickToEdit) getDoc(current, { kind: 'issue' }).catch(() => {});

  const fresh = document.querySelectorAll<HTMLElement>(`${SEL.markdownBody}:not([data-gip-target]):not([data-gip-skip])`);
  for (const body of fresh) {
    const target = resolveTarget(body);
    if (!target) {
      body.dataset.gipSkip = '';
      continue;
    }
    body.dataset.gipTarget = encodeTarget(target);
    if (settings.clickToEdit) {
      body.dataset.gipEditable = '';
    }
  }
  if (settings.progressBar) {
    // While a body is open in the editor, the editor owns its progress bar (live counts).
    for (const body of document.querySelectorAll<HTMLElement>('[data-gip-target]:not([data-gip-editing])')) updateProgress(body);
  }
  if (settings.inlineTitle) {
    const title = queryFirst(SEL.title);
    if (title && title.dataset.gipTitle === undefined) title.dataset.gipTitle = '';
  }
  // In Projects, GitHub's own pane sidebar already edits labels, assignees and fields.
  if (settings.quickEdit && !onProjectsPage()) ensureQuickEditButton();
  else document.querySelectorAll('.gip-quick-btn').forEach((b) => b.remove());
}

let scanTimer = 0;
function scheduleScan() {
  if (scanTimer) return;
  scanTimer = window.setTimeout(() => {
    scanTimer = 0;
    scan();
  }, 150);
}

// ---------- progress bar ----------
/** The description gets a bar for any checklist; comments only for 2+ items (keeps long threads light). */
function updateProgress(body: HTMLElement) {
  const boxes = allTaskCheckboxes(body);
  const min = body.dataset.gipTarget === 'issue' ? 1 : 2;
  upsertProgress(body, boxes.filter((b) => b.checked).length, boxes.length >= min ? boxes.length : 0);
}

// ---------- view-mode checkbox toggling ----------
const toggleQueue = new Map<string, Promise<void>>();

function onCheckboxClick(e: MouseEvent, cb: HTMLInputElement, body: HTMLElement) {
  const target = decodeTarget(body.dataset.gipTarget);
  if (!ref || !target) return;
  const boxes = taskCheckboxes(body);
  const index = boxes.indexOf(cb);
  if (index < 0) return;

  // Take over from GitHub's own handler. The browser has already flipped `checked`, and
  // preventDefault will flip it back after this handler, so re-apply it on the next tick.
  e.preventDefault();
  e.stopImmediatePropagation();
  const want = cb.checked;
  setTimeout(() => {
    cb.checked = want;
    if (settings.progressBar) updateProgress(body);
  }, 0);

  const r = ref;
  const key = `${issueKey(r)}:${targetKey(target)}`;
  const run = async () => {
    try {
      const doc = await getDoc(r, target, true);
      if (!doc.canEdit) throw new Error("You can't edit this checklist.");
      if (findTasks(doc.body).length !== boxes.length) {
        throw new Error('This checklist changed since the page loaded. Reload the page and try again.');
      }
      const next = setTaskChecked(doc.body, index, want);
      if (next === null) throw new Error('Could not find that checklist item.');
      if (next !== doc.body) await rpc({ type: 'updateBody', ref: r, target, body: next });
      forgetDoc(r, target);
    } catch (err) {
      cb.checked = !want;
      if (settings.progressBar) updateProgress(body);
      toast(friendlyError(err), 'error');
    }
  };
  // Run toggles on the same body one after another so rapid clicks don't overwrite each other.
  const p = (toggleQueue.get(key) ?? Promise.resolve()).then(run);
  toggleQueue.set(key, p);
}

// ---------- click-to-edit ----------
const INTERACTIVE =
  'a, button, input, textarea, select, summary, label, img, video, audio, clipboard-copy, [role="button"], [role="link"], .zeroclipboard-container';

let tokenKnown = false; // once a token exists we stop asking; a revoked token surfaces as an API error
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && 'token' in changes) tokenKnown = !!changes.token.newValue;
});

async function ensureToken(): Promise<boolean> {
  if (tokenKnown) return true;
  try {
    if (await rpc({ type: 'hasToken' })) return (tokenKnown = true);
  } catch (e) {
    toast(friendlyError(e), 'error');
    return false;
  }
  toast('Connect a GitHub token to edit issues inline.', 'info', {
    label: 'Connect',
    run: () => void rpc({ type: 'openOptions' }),
  });
  return false;
}

/**
 * Opens the editor straight away: the frame appears on this click (showing the rendered body)
 * and unlocks as soon as the markdown arrives. Usually the markdown is already prefetched.
 */
function openEditor(body: HTMLElement, click?: { x: number; y: number }) {
  const target = decodeTarget(body.dataset.gipTarget);
  if (!ref || !target || body.dataset.gipEditing !== undefined || body.dataset.gipOpening !== undefined) return;
  const r = ref;
  const doc = ensureToken().then((ok) => {
    if (!ok) throw new NoTokenError();
    return getDoc(r, target);
  });
  const opts = {
    body,
    ref: r,
    target,
    doc,
    click,
    onSaved: () => {
      forgetDoc(r, target);
      if (settings.progressBar) updateProgress(body);
    },
    onDenied: () => {
      delete body.dataset.gipEditable;
      toast(target.kind === 'issue' ? "You don't have permission to edit this issue." : 'You can only edit your own comments in this repository.', 'info');
    },
  };
  if (editorReady) {
    editorReady.openBodyEditor(opts);
    return;
  }
  // First use before the idle preload finished: wait for the code (local, fast).
  body.dataset.gipOpening = '';
  loadEditor()
    .then((m) => m.openBodyEditor(opts))
    .catch((e) => toast(friendlyError(e), 'error'))
    .finally(() => delete body.dataset.gipOpening);
  // Swallow the no-token rejection here; ensureToken already showed the "Connect" toast.
  doc.catch(() => {});
}

/** Rejection used when there is no token; `silent` because ensureToken already showed a toast. */
class NoTokenError extends Error {
  readonly silent = true;
  constructor() {
    super('No GitHub token');
  }
}

// ---------- inline title ----------
function startTitleEdit(el: HTMLElement) {
  if (!ref || el.nextElementSibling?.classList.contains('gip-title-input')) return;
  const r = ref;
  const original = (el.textContent ?? '').trim();
  const input = document.createElement('input');
  input.className = 'gip-title-input gip-root';
  input.value = original;
  input.setAttribute('aria-label', 'Issue title');
  // GitHub's title area shrinks to fit its content, so once the title is hidden a
  // `width:100%` input collapses. Keep the width the title had.
  input.style.width = `${Math.max(el.getBoundingClientRect().width, el.parentElement?.getBoundingClientRect().width ?? 0, 240)}px`;
  const prevDisplay = el.style.display;
  el.style.display = 'none';
  el.after(input);
  input.focus();
  input.select();

  let done = false;
  const finish = async (save: boolean) => {
    if (done) return;
    done = true;
    const value = input.value.trim();
    input.remove();
    el.style.display = prevDisplay;
    if (!save || !value || value === original) return;
    if (!(await ensureToken())) return;
    el.textContent = value;
    el.dataset.gipSaving = '';
    try {
      await rpc({ type: 'updateIssue', ref: r, patch: { title: value } });
      if (document.title.startsWith(original)) document.title = value + document.title.slice(original.length);
      toast('Title updated', 'success');
    } catch (e) {
      el.textContent = original;
      toast(friendlyError(e), 'error');
    } finally {
      delete el.dataset.gipSaving;
    }
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void finish(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      void finish(false);
    }
    e.stopPropagation(); // keep GitHub's keyboard shortcuts out of the way
  });
  input.addEventListener('blur', () => void finish(true));
}

// ---------- quick edit ----------
function ensureQuickEditButton() {
  const sidebar = queryFirst(SEL.sidebar);
  if (!sidebar || sidebar.querySelector(':scope > .gip-quick-btn')) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'gip-quick-btn gip-root';
  btn.textContent = '⚡ Quick edit';
  btn.title = 'Edit labels, assignees and milestone';
  btn.addEventListener('pointerenter', () => void loadQuickEdit(), { once: true });
  btn.addEventListener('click', async () => {
    if (!ref || !(await ensureToken())) return;
    try {
      (await loadQuickEdit()).openQuickEdit({ anchor: btn, ref });
    } catch (e) {
      toast(friendlyError(e), 'error');
    }
  });
  sidebar.prepend(btn);
}

// ---------- delegated listeners ----------
// ---------- taking over GitHub's own edit entry points ----------
let menuBody: HTMLElement | null = null; // body whose "…" menu is open
let menuButton: HTMLElement | null = null;

/** GitHub's "…" menu button → the rendered body it belongs to (description or comment). */
function bodyForMenuButton(btn: Element): HTMLElement | null {
  if (btn.matches(SEL.commentMenuButton)) {
    return btn.closest(SEL.commentBox)?.querySelector<HTMLElement>('[data-gip-target]') ?? null;
  }
  return btn.closest(SEL.issueBodyContainer.join(','))?.querySelector<HTMLElement>('[data-gip-target="issue"]') ?? null;
}

/** Handles GitHub's "Edit" menu item and the title pencil. Returns true if it took over. */
function takeOverGitHubEdit(e: MouseEvent, t: Element): boolean {
  const menuBtn = t.closest<HTMLElement>(`${SEL.commentMenuButton}, ${SEL.issueMenuButton}`);
  if (menuBtn) {
    menuButton = menuBtn;
    menuBody = bodyForMenuButton(menuBtn);
    return false; // let GitHub open its menu
  }
  const item = t.closest<HTMLElement>('[role="menuitem"]');
  if (item && menuBody?.isConnected && menuBody.dataset.gipEditable !== undefined && item.textContent?.trim() === 'Edit') {
    e.preventDefault();
    e.stopImmediatePropagation();
    const body = menuBody;
    menuBody = null;
    menuButton?.click(); // toggles GitHub's menu closed
    openEditor(body);
    return true;
  }
  if (settings.inlineTitle && t.closest(SEL.titleEditButton)) {
    const title = queryFirst(SEL.title);
    if (title?.dataset.gipTitle !== undefined) {
      e.preventDefault();
      e.stopImmediatePropagation();
      startTitleEdit(title);
      return true;
    }
  }
  return false;
}

function onClick(e: MouseEvent) {
  if (!ref || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const t = e.target as Element | null;
  if (!t || !(t instanceof Element)) return;
  if (takeOverGitHubEdit(e, t)) return;

  const body = t.closest<HTMLElement>('[data-gip-target]');
  if (body && settings.viewModeCheckboxes && t instanceof HTMLInputElement && t.type === 'checkbox') {
    onCheckboxClick(e, t, body);
    return;
  }
  const title = settings.inlineTitle ? t.closest<HTMLElement>('[data-gip-title]') : null;
  if (title && !t.closest(INTERACTIVE)) {
    e.preventDefault();
    startTitleEdit(title);
    return;
  }
  if (!body || body.dataset.gipEditable === undefined || t.closest(INTERACTIVE)) return;
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && body.contains(sel.anchorNode)) return; // user is selecting text
  openEditor(body, { x: e.clientX, y: e.clientY });
}

let hoverTimer = 0;
let hovered: HTMLElement | null = null;
function onPointerOver(e: PointerEvent) {
  if ((e.target as Element | null)?.closest?.('[data-gip-composer="ready"]')) void loadEditor();
  const body = (e.target as Element | null)?.closest?.<HTMLElement>('[data-gip-editable]') ?? null;
  if (body === hovered) return;
  hovered = body;
  clearTimeout(hoverTimer);
  if (!body || !ref) return;
  void loadEditor(); // free: no network beyond the extension's own files
  const r = ref;
  // Prefetch the markdown once the pointer settles on a body (skips bodies merely passed over).
  hoverTimer = window.setTimeout(() => prefetch(r, body), 120);
}

function prefetch(r: IssueRef, body: HTMLElement) {
  const target = decodeTarget(body.dataset.gipTarget);
  if (target && tokenKnown) getDoc(r, target).catch(() => {});
}

/** A press on a body is a click about to happen: start fetching right away. */
function onPointerDown(e: PointerEvent) {
  const body = (e.target as Element | null)?.closest?.<HTMLElement>('[data-gip-editable]');
  if (body && ref && e.button === 0) prefetch(ref, body);
}

// ---------- rich new-comment / new-issue box ----------
/** A new-issue description box: the /issues/new page, or GitHub's "Create … issue" dialog. */
function isCreateIssueBox(ta: HTMLTextAreaElement): boolean {
  if (!ta.matches(SEL.createIssueTextarea)) return false;
  if (ta.closest('[data-testid="issue-create-pane-container"]')) return true;
  const dialog = ta.closest('[role="dialog"]');
  const heading = dialog?.querySelector('h1, h2, h3, [class*="Title"]')?.textContent ?? dialog?.getAttribute('aria-label') ?? '';
  return /create (new )?issue/i.test(heading);
}

/** Marks comment and new-issue boxes; each is swapped for the editor when it nears the viewport. */
function scanComposers() {
  for (const ta of document.querySelectorAll<HTMLTextAreaElement>(`${SEL.composerTextarea}, ${SEL.createIssueTextarea}`)) {
    if (ta.dataset.gipComposer !== undefined) continue;
    const kind = ta.matches(SEL.composerTextarea) ? 'comment' : isCreateIssueBox(ta) ? 'issue' : null;
    if (!kind) continue;
    ta.dataset.gipComposer = 'ready';
    ta.dataset.gipComposerKind = kind;
    composerObserver.observe(ta);
  }
}

/** Swaps GitHub's textarea for the live editor. */
function enhanceComposer(ta: HTMLTextAreaElement, focus: boolean) {
  if (!settings.richComposer || ta.dataset.gipComposer !== 'ready') return;
  composerObserver.unobserve(ta);
  ta.dataset.gipComposer = 'loading';
  const kind = ta.dataset.gipComposerKind === 'issue' ? 'issue' : 'comment';
  loadEditor()
    .then((m) => m.mountComposer(ta, { focus: focus || document.activeElement === ta, kind }))
    .catch((err) => {
      ta.dataset.gipComposer = 'off';
      toast(friendlyError(err), 'error');
    });
}

// Enhance a comment box as soon as it comes near the viewport, so the user never sees the
// plain textarea swap out under their cursor. Focus is the fallback (e.g. keyboard "r").
const composerObserver = new IntersectionObserver(
  (entries) => {
    for (const e of entries) if (e.isIntersecting) enhanceComposer(e.target as HTMLTextAreaElement, false);
  },
  { rootMargin: '300px 0px' },
);

function onFocusIn(e: FocusEvent) {
  if (e.target instanceof HTMLTextAreaElement) enhanceComposer(e.target, true);
}

async function init() {
  settings = await getSettings().catch(() => DEFAULT_SETTINGS);
  if (settings.activityTabs) await loadActivityTab(settings.defaultActivityTab);
  window.addEventListener('click', onClick, true);
  // GitHub's own checklists save their ticks themselves; keep the progress bar in step.
  window.addEventListener('change', (e) => {
    const body = (e.target as Element | null)?.closest?.<HTMLElement>('[data-gip-target]:not([data-gip-editing])');
    if (body && settings.progressBar && (e.target as Element).matches('input[type="checkbox"]')) updateProgress(body);
  }, true);
  window.addEventListener('pointerover', onPointerOver, { passive: true });
  window.addEventListener('focusin', onFocusIn, true);
  window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
  void rpc({ type: 'hasToken' }).then((has) => (tokenKnown = has), () => {});
  new MutationObserver(scheduleScan).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('turbo:load', scheduleScan);
  window.addEventListener('popstate', scheduleScan);
  window.addEventListener('hashchange', scheduleScan);
  scan();
}

void init();

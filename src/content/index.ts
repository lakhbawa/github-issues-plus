/**
 * Core content script. It runs on every GitHub page, so it is deliberately tiny: no
 * framework, a few delegated listeners on `window`, one debounced MutationObserver,
 * and no API calls until the user interacts. The editor (Tiptap) and the quick-edit
 * popover are separate chunks, loaded on first hover or click.
 */
import { issueKey, parseIssueRef, type IssueRef } from '../lib/issue-context';
import { findTasks, setTaskChecked } from '../lib/markdown/checklist';
import { friendlyError, rpc, type BodyDoc, type EditTarget } from '../lib/messaging';
import { DEFAULT_SETTINGS, getSettings, type Settings } from '../lib/storage';
import { SEL, decodeTarget, encodeTarget, queryFirst, resolveTarget, targetKey, taskCheckboxes } from './dom';
import { CORE_CSS, injectStyle, toast, upsertProgress } from './ui';

type EditorModule = typeof import('./lazy/editor');
type QuickEditModule = typeof import('./lazy/quick-edit');

let settings: Settings = DEFAULT_SETTINGS;
let ref: IssueRef | null = null;

// ---------- lazy chunks ----------
let editorMod: Promise<EditorModule> | null = null;
let quickMod: Promise<QuickEditModule> | null = null;
const loadEditor = () => (editorMod ??= import(/* @vite-ignore */ chrome.runtime.getURL('lazy/editor.js')));
const loadQuickEdit = () => (quickMod ??= import(/* @vite-ignore */ chrome.runtime.getURL('lazy/quick-edit.js')));

// ---------- body documents (prefetched on hover, short-lived) ----------
const DOC_TTL = 20_000;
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
  const current = parseIssueRef(location.href);
  if (!current) {
    ref = null;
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
  ref = current;
  injectStyle('gip-core-css', CORE_CSS);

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
  if (settings.quickEdit) ensureQuickEditButton();
  if (settings.richComposer) {
    for (const ta of document.querySelectorAll<HTMLTextAreaElement>(`${SEL.composerTextarea}`)) {
      if (ta.dataset.gipComposer === undefined) {
        ta.dataset.gipComposer = 'ready';
        composerObserver.observe(ta);
      }
    }
  }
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
  const boxes = taskCheckboxes(body);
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

async function ensureToken(): Promise<boolean> {
  try {
    if (await rpc({ type: 'hasToken' })) return true;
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

async function openEditor(body: HTMLElement) {
  const target = decodeTarget(body.dataset.gipTarget);
  if (!ref || !target || body.dataset.gipEditing !== undefined || body.dataset.gipOpening !== undefined) return;
  if (!(await ensureToken())) return;
  const r = ref;
  body.dataset.gipOpening = '';
  body.style.opacity = '0.6';
  try {
    const [mod, doc] = await Promise.all([loadEditor(), getDoc(r, target)]);
    if (!doc.canEdit) {
      delete body.dataset.gipEditable;
      toast(target.kind === 'issue' ? "You don't have permission to edit this issue." : 'You can only edit your own comments in this repository.', 'info');
      return;
    }
    mod.openBodyEditor({
      body,
      ref: r,
      target,
      doc,
      onSaved: () => {
        forgetDoc(r, target);
        if (settings.progressBar) updateProgress(body);
      },
    });
  } catch (e) {
    toast(friendlyError(e), 'error');
  } finally {
    delete body.dataset.gipOpening;
    body.style.opacity = '';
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
function onClick(e: MouseEvent) {
  if (!ref || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const t = e.target as Element | null;
  if (!t || !(t instanceof Element)) return;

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
  void openEditor(body);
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
  // Prefetch the markdown if the pointer rests on the body, so the editor opens instantly.
  hoverTimer = window.setTimeout(() => {
    const target = decodeTarget(body.dataset.gipTarget);
    if (target) getDoc(r, target).catch(() => {});
  }, 300);
}

// ---------- rich new-comment box ----------
/** Swaps GitHub's comment textarea for the live editor. */
function enhanceComposer(ta: HTMLTextAreaElement, focus: boolean) {
  if (!ref || !settings.richComposer || ta.dataset.gipComposer !== 'ready') return;
  composerObserver.unobserve(ta);
  ta.dataset.gipComposer = 'loading';
  loadEditor()
    .then((m) => m.mountComposer(ta, { focus: focus || document.activeElement === ta }))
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
  window.addEventListener('click', onClick, true);
  window.addEventListener('pointerover', onPointerOver, { passive: true });
  window.addEventListener('focusin', onFocusIn, true);
  new MutationObserver(scheduleScan).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('turbo:load', scheduleScan);
  window.addEventListener('popstate', scheduleScan);
  scan();
}

void init();

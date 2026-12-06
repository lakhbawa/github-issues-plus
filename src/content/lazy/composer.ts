/**
 * Rich new-comment box. GitHub's own composer keeps working underneath: its textarea stays
 * in the page (hidden) and remains the source of truth, so GitHub's Comment button, upload
 * handling, saved replies and draft restore all keep working. We mirror in both directions:
 *  - editor → textarea on every change (plus an `input` event so GitHub's React state updates);
 *  - textarea → editor when GitHub changes it (cleared after posting, file upload links, quote reply).
 * Files (paste, drop anywhere in the box, or the Attach button) go to GitHub's textarea too,
 * with its caret moved to the editor's, so uploads land where the person is typing.
 */
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { injectStyle } from '../ui';
import { EDITOR_CSS } from './editor-css';
import { buildExtensions, getMarkdown, serializeMarkdown } from './extensions';
import { attachButton, fileDropTarget } from './uploads';

const POLL_MS = 250;

/**
 * Issue templates often hold an empty "- [ ]" to fill in. Markdown (and GitHub's preview) show
 * that as a bullet reading "[ ]"; turn bullet lists made only of such items into real, empty
 * checklist items, which save back as "- [ ]". Returns whether anything changed.
 */
export function emptyTasksToChecklists(editor: Editor): boolean {
  const { state } = editor;
  const { taskList, taskItem, paragraph } = state.schema.nodes;
  if (!taskList || !taskItem || !paragraph) return false;
  const tr = state.tr;
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'bulletList') return true;
    const checked: boolean[] = [];
    let ok = node.childCount > 0;
    node.forEach((li) => {
      const m = /^\[( |x|X)\]$/.exec(li.textContent.trim());
      if (!m || li.childCount !== 1) ok = false;
      else checked.push(m[1] !== ' ');
    });
    if (ok) {
      const list = taskList.create(null, checked.map((c) => taskItem.create({ checked: c }, paragraph.create())));
      tr.replaceWith(tr.mapping.map(pos), tr.mapping.map(pos + node.nodeSize), list);
    }
    return false;
  });
  if (!tr.docChanged) return false;
  tr.setMeta('addToHistory', false);
  editor.view.dispatch(tr);
  return true;
}
/**
 * Where document position `pos` falls in the markdown `current` (the textarea's value), so a
 * file GitHub uploads lands where the person's caret is. Found by writing a marker at `pos` and
 * serializing; falls back to the end whenever the two texts disagree before that point.
 */
export function markdownOffsetAt(editor: Editor, pos: number, current: string): number {
  const MARK = 'gipcaretq7x';
  let md: string;
  try {
    md = serializeMarkdown(editor, editor.state.tr.insertText(MARK, pos).doc);
  } catch {
    return current.length;
  }
  const i = md.indexOf(MARK);
  if (i < 0) return current.length;
  let k = 0;
  while (k < i && k < current.length && md[k] === current[k]) k++;
  return k === i ? k : current.length;
}

const isMac = navigator.platform.toUpperCase().includes('MAC');

export function mountComposer(ta: HTMLTextAreaElement, opts: { focus?: boolean; kind?: 'comment' | 'issue' } = {}) {
  const isIssue = opts.kind === 'issue';
  if (ta.dataset.gipComposer === 'on' || !ta.isConnected) return;
  injectStyle('gip-editor-css', EDITOR_CSS);
  ta.dataset.gipComposer = 'on';

  // Hide GitHub's textarea wrapper (keeps the toolbar, tabs and buttons around it).
  const hidden = (ta.parentElement?.matches('span, [class*="TextInputBaseWrapper"]') ? ta.parentElement : ta) as HTMLElement;
  const prevDisplay = hidden.style.display;
  hidden.style.display = 'none';

  const host = document.createElement('div');
  host.className = 'gip-root gip-composer';
  const mount = document.createElement('div');
  const footer = document.createElement('div');
  footer.className = 'gip-composer-footer';
  footer.innerHTML = `<span class="gip-hint"><kbd>[]</kbd> checklist · <kbd>Tab</kbd> indent · <kbd>${isMac ? '⌘' : 'Ctrl'}</kbd>+<kbd>Enter</kbd> ${isIssue ? 'create' : 'comment'}</span>`;
  const rawBtn = document.createElement('button');
  rawBtn.type = 'button';
  rawBtn.className = 'gip-btn gip-btn-link';
  rawBtn.textContent = 'Use plain markdown';
  const actions = document.createElement('span');
  actions.className = 'gip-composer-actions';
  actions.append(attachButton((files) => forwardFiles('drop', files), { className: 'gip-btn gip-btn-link gip-btn-attach', label: true }), rawBtn);
  footer.appendChild(actions);
  host.append(mount, footer);
  hidden.before(host);

  let lastSynced = ta.value;
  /** True while we restyle content GitHub put there; that must not rewrite its textarea. */
  let quiet = false;
  const pushToTextarea = (md: string) => {
    if (quiet || md === ta.value) return;
    ta.value = md;
    lastSynced = md;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.dispatchEvent(new Event('change', { bubbles: true }));
  };

  /**
   * Hands files to GitHub's textarea, which uploads them: it writes a placeholder at its caret
   * and later swaps in the link, so first put that caret where the editor's caret (or `pos`) is.
   */
  const forwardFiles = (type: 'paste' | 'drop', files: FileList | File[] | undefined | null, pos?: number): boolean => {
    if (!files?.length) return false;
    pushToTextarea(editor.isEmpty ? '' : getMarkdown(editor));
    const at = markdownOffsetAt(editor, pos ?? editor.state.selection.to, ta.value);
    ta.setSelectionRange(at, at);
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    const ev =
      type === 'paste'
        ? new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
        : new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
    ta.dispatchEvent(ev);
    return true;
  };

  const editor = new Editor({
    element: mount,
    extensions: buildExtensions(ta.placeholder || (isIssue ? 'Add a description' : 'Leave a comment')),
    content: ta.value,
    editorProps: {
      attributes: { class: 'markdown-body gip-prose gip-composer-prose', 'aria-label': isIssue ? 'Description' : 'Comment', spellcheck: 'true' },
      handlePaste: (_v, e) => forwardFiles('paste', e.clipboardData?.files),
      handleDrop: (view, e) => {
        const d = e as DragEvent;
        const hit = view.posAtCoords({ left: d.clientX, top: d.clientY });
        return forwardFiles('drop', d.dataTransfer?.files, hit?.pos);
      },
    },
    onUpdate: ({ editor }) => pushToTextarea(editor.isEmpty ? '' : getMarkdown(editor)),
  });

  const tidy = () => {
    quiet = true;
    try {
      emptyTasksToChecklists(editor);
    } finally {
      quiet = false;
    }
  };
  tidy();

  host.addEventListener('keydown', (e) => {
    // Ctrl/⌘+Enter: let GitHub's own handler on the textarea post the comment.
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      pushToTextarea(editor.isEmpty ? '' : getMarkdown(editor));
      ta.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', ctrlKey: e.ctrlKey, metaKey: e.metaKey, bubbles: true, cancelable: true }),
      );
    }
    e.stopPropagation(); // keep GitHub's single-key shortcuts away from the editor
  });

  // Drops on the footer (or anywhere in the box) attach too; the editor handles its own area.
  const stopDrop = fileDropTarget(host, (files) => forwardFiles('drop', files));

  /**
   * Takes in what GitHub wrote to its textarea (cleared after posting, upload placeholder and
   * link, quote reply), keeping the caret the same distance from the end, so it stays put when
   * GitHub changes something before it (an upload landing above where you type).
   */
  const syncFromTextarea = (): boolean => {
    if (ta.value === lastSynced) return false;
    lastSynced = ta.value;
    const fromEnd = editor.state.doc.content.size - editor.state.selection.to;
    editor.commands.setContent(ta.value, { emitUpdate: false });
    tidy();
    const { doc } = editor.state;
    const pos = Math.max(0, Math.min(doc.content.size, doc.content.size - fromEnd));
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.near(doc.resolve(pos))).setMeta('addToHistory', false));
    return true;
  };

  // GitHub focuses its textarea (quote reply, the "r" shortcut, around uploads): send focus back
  // to us once GitHub is done with it, without moving the caret unless GitHub put its at the end.
  let refocus = 0;
  const onTaFocus = () => {
    clearTimeout(refocus);
    refocus = window.setTimeout(() => {
      if (!ta.isConnected) return;
      const changed = syncFromTextarea();
      const active = document.activeElement;
      if (active !== ta && active !== document.body && active !== null) return;
      editor.commands.focus(changed && ta.selectionEnd >= ta.value.length ? 'end' : null);
    });
  };
  ta.addEventListener('focus', onTaFocus);

  const timer = window.setInterval(() => {
    if (!ta.isConnected) return unmount(false);
    syncFromTextarea();
  }, POLL_MS);

  function unmount(toPlain: boolean) {
    clearInterval(timer);
    clearTimeout(refocus);
    stopDrop();
    ta.removeEventListener('focus', onTaFocus);
    editor.destroy();
    host.remove();
    hidden.style.display = prevDisplay;
    // 'off' keeps this textarea plain; otherwise a re-rendered textarea is enhanced again on focus.
    ta.dataset.gipComposer = toPlain ? 'off' : 'ready';
    if (toPlain) ta.focus();
  }
  rawBtn.addEventListener('click', () => unmount(true));

  if (opts.focus) editor.commands.focus('end');
}

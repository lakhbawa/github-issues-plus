/**
 * Rich new-comment box. GitHub's own composer keeps working underneath: its textarea stays
 * in the page (hidden) and remains the source of truth, so GitHub's Comment button, upload
 * handling, saved replies and draft restore all keep working. We mirror in both directions:
 *  - editor → textarea on every change (plus an `input` event so GitHub's React state updates);
 *  - textarea → editor when GitHub changes it (cleared after posting, file upload links, quote reply).
 */
import { Editor } from '@tiptap/core';
import { injectStyle } from '../ui';
import { EDITOR_CSS } from './editor-css';
import { buildExtensions, getMarkdown } from './extensions';

const POLL_MS = 250;
const isMac = navigator.platform.toUpperCase().includes('MAC');

export function mountComposer(ta: HTMLTextAreaElement, opts: { focus?: boolean } = {}) {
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
  footer.innerHTML = `<span class="gip-hint"><kbd>[]</kbd> checklist · <kbd>Tab</kbd> indent · <kbd>${isMac ? '⌘' : 'Ctrl'}</kbd>+<kbd>Enter</kbd> comment</span>`;
  const rawBtn = document.createElement('button');
  rawBtn.type = 'button';
  rawBtn.className = 'gip-btn gip-btn-link';
  rawBtn.textContent = 'Use plain markdown';
  footer.appendChild(rawBtn);
  host.append(mount, footer);
  hidden.before(host);

  let lastSynced = ta.value;
  const pushToTextarea = (md: string) => {
    if (md === ta.value) return;
    ta.value = md;
    lastSynced = md;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.dispatchEvent(new Event('change', { bubbles: true }));
  };

  /** Hands pasted or dropped files to GitHub's textarea, which knows how to upload them. */
  const forwardFiles = (type: 'paste' | 'drop', files: FileList | undefined | null): boolean => {
    if (!files?.length) return false;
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
    extensions: buildExtensions(ta.placeholder || 'Leave a comment'),
    content: ta.value,
    editorProps: {
      attributes: { class: 'markdown-body gip-prose gip-composer-prose', 'aria-label': 'Comment', spellcheck: 'true' },
      handlePaste: (_v, e) => forwardFiles('paste', e.clipboardData?.files),
      handleDrop: (_v, e) => forwardFiles('drop', (e as DragEvent).dataTransfer?.files),
    },
    onUpdate: ({ editor }) => pushToTextarea(editor.isEmpty ? '' : getMarkdown(editor)),
  });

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

  // GitHub sometimes focuses its textarea (quote reply, keyboard shortcut "r"): send focus to us.
  const onTaFocus = () => editor.commands.focus('end');
  ta.addEventListener('focus', onTaFocus);

  const timer = window.setInterval(() => {
    if (!ta.isConnected) return unmount(false);
    if (ta.value !== lastSynced) {
      lastSynced = ta.value;
      editor.commands.setContent(ta.value, { emitUpdate: false });
    }
  }, POLL_MS);

  function unmount(toPlain: boolean) {
    clearInterval(timer);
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

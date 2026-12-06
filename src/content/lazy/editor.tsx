/**
 * Lazy chunk: the live-rendered body editor.
 *
 * Opening is instant: the editor frame appears on the click, showing a copy of the rendered
 * body while the markdown loads (usually already prefetched on hover). Editing unlocks the
 * moment the markdown arrives, with the caret where the user clicked. The rendered copy is
 * never saved: rebuilding markdown from rendered HTML would quietly change links and mentions.
 */
import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Editor, type Range } from '@tiptap/core';
import { issueKey, type IssueRef } from '../../lib/issue-context';
import { normalizeMarkdown, sameMarkdownRendering } from '../../lib/markdown/checklist';
import { friendlyError, rpc, type BodyDoc, type EditTarget } from '../../lib/messaging';
import { clearDraft, getDraft, setDraft } from '../../lib/storage';
import { injectStyle, toast, upsertProgress } from '../ui';
import { targetKey } from '../dom';
import { countTasks } from './checklist-extension';
import { EDITOR_CSS } from './editor-css';
import { buildExtensions, getMarkdown } from './extensions';
import { ICONS, type IconName } from './icons';
import { attachmentMarkdown, fileDropTarget, hasFiles, uploadIntoEditor, uploadToGitHub } from './uploads';

export { mountComposer } from './composer';

export interface OpenOptions {
  body: HTMLElement;
  ref: IssueRef;
  target: EditTarget;
  /** The markdown, or a promise of it (the editor shows a loading frame until it resolves). */
  doc: BodyDoc | Promise<BodyDoc>;
  /** Where the user clicked, in viewport coordinates, to put the caret there. */
  click?: { x: number; y: number };
  onSaved: () => void;
  /** Called (after the editor closes) when the user turns out not to have edit rights. */
  onDenied?: () => void;
}

const isMac = navigator.platform.toUpperCase().includes('MAC');
const MOD = isMac ? '⌘' : 'Ctrl';

export function openBodyEditor(opts: OpenOptions) {
  injectStyle('gip-editor-css', EDITOR_CSS);
  const { body } = opts;
  if (body.dataset.gipEditing !== undefined) return;
  // Measure before hiding the body, to map the click onto the editor later.
  const rect = body.getBoundingClientRect();
  const clickOffset = opts.click ? { dx: opts.click.x - rect.left, dy: opts.click.y - rect.top } : null;
  const host = document.createElement('div');
  host.className = 'gip-root gip-editor-host';
  body.after(host);
  body.dataset.gipEditing = '';
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    render(null, host);
    host.remove();
    delete body.dataset.gipEditing;
  };
  render(<BodyEditor {...opts} clickOffset={clickOffset} close={close} />, host);
}

/** The body's own content element: GitHub wraps it in an inner `.markdown-body` now. */
function contentElement(body: HTMLElement): HTMLElement {
  const inner = body.firstElementChild;
  return inner instanceof HTMLElement && inner.matches('.markdown-body') && body.childElementCount === 1 ? inner : body;
}

function Icon({ name }: { name: IconName }) {
  return <svg class="gip-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}

// ---------- slash menu ----------
interface SlashItem {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  run: (e: Editor) => void;
}

const SLASH_ITEMS: SlashItem[] = [
  { id: 'checklist', label: 'Checklist', hint: '[ ]', keywords: 'checklist todo task check', run: (e) => e.chain().focus().toggleTaskList().run() },
  { id: 'h2', label: 'Heading', hint: '##', keywords: 'heading title h2', run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { id: 'h3', label: 'Subheading', hint: '###', keywords: 'subheading h3', run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run() },
  { id: 'bullet', label: 'Bullet list', hint: '-', keywords: 'bullet list unordered', run: (e) => e.chain().focus().toggleBulletList().run() },
  { id: 'numbered', label: 'Numbered list', hint: '1.', keywords: 'numbered ordered list', run: (e) => e.chain().focus().toggleOrderedList().run() },
  { id: 'code', label: 'Code block', hint: '```', keywords: 'code block snippet', run: (e) => e.chain().focus().toggleCodeBlock().run() },
  { id: 'quote', label: 'Quote', hint: '>', keywords: 'quote blockquote', run: (e) => e.chain().focus().toggleBlockquote().run() },
  { id: 'table', label: 'Table', hint: '3×3', keywords: 'table grid', run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: 'divider', label: 'Divider', hint: '---', keywords: 'divider rule hr line', run: (e) => e.chain().focus().setHorizontalRule().run() },
];

interface SlashState {
  range: Range;
  query: string;
  x: number;
  y: number;
  index: number;
}

function filterSlash(query: string): SlashItem[] {
  const q = query.toLowerCase();
  return q ? SLASH_ITEMS.filter((i) => i.label.toLowerCase().includes(q) || i.keywords.includes(q)) : SLASH_ITEMS;
}

/** Detects "/query" typed at the start of an empty-ish paragraph. */
function detectSlash(editor: Editor): Omit<SlashState, 'index'> | null {
  const { selection } = editor.state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if ($from.parent.type.name !== 'paragraph') return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼');
  const m = /^\/([a-z0-9]*)$/i.exec(before);
  if (!m) return null;
  const from = $from.pos - before.length;
  const coords = editor.view.coordsAtPos(from);
  return { range: { from, to: $from.pos }, query: m[1], x: coords.left, y: coords.bottom + 4 };
}

// ---------- component ----------
type Mode = 'rich' | 'raw';
const EMPTY: BodyDoc = { body: '', updatedAt: '', canEdit: false };

function BodyEditor({
  body,
  ref,
  target,
  doc: docOrPromise,
  clickOffset,
  onSaved,
  onDenied,
  close,
}: OpenOptions & { clickOffset: { dx: number; dy: number } | null; close: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const rawRef = useRef<HTMLTextAreaElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const baselineRef = useRef<string>('');
  const slashRef = useRef<SlashState | null>(null);
  const draftKey = useMemo(() => `${issueKey(ref)}:${targetKey(target)}`, [ref, target]);

  const [loaded, setLoaded] = useState<BodyDoc | null>(docOrPromise instanceof Promise ? null : docOrPromise);
  const [base, setBase] = useState<BodyDoc>(loaded ?? EMPTY);
  const baseRef = useRef(base);
  baseRef.current = base;
  const [mode, setMode] = useState<Mode>('rich');
  const [raw, setRaw] = useState(base.body);
  const [dirty, setDirty] = useState(false);
  const [lossy, setLossy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<BodyDoc | null>(null);
  const [draft, setDraftOffer] = useState<string | null>(null);
  const [slash, setSlash] = useState<SlashState | null>(null);
  const [, force] = useState(0); // re-render toolbar active states
  const fileRef = useRef<HTMLInputElement>(null);
  const modeRef = useRef<Mode>('rich');
  const [uploading, setUploading] = useState(0);

  const updateSlash = (s: SlashState | null) => {
    slashRef.current = s;
    setSlash(s);
  };

  // While loading: show the rendered body, and take focus so Esc works and GitHub's
  // single-key shortcuts don't fire while the user waits.
  useEffect(() => {
    if (loaded) return;
    if (shellRef.current) shellRef.current.innerHTML = contentElement(body).innerHTML;
    rootRef.current?.focus({ preventScroll: true });
    let live = true;
    Promise.resolve(docOrPromise).then(
      (d) => {
        if (!live) return;
        if (!d.canEdit) {
          close();
          onDenied?.();
          return;
        }
        setBase(d);
        setRaw(d.body);
        setLoaded(d);
      },
      (e) => {
        if (!live) return;
        close();
        if (!(e as { silent?: boolean })?.silent) toast(friendlyError(e), 'error');
      },
    );
    return () => {
      live = false;
    };
  }, []);

  // Create the editor once the markdown is here.
  useEffect(() => {
    if (!loaded) return;
    const doc = loaded;
    const editor = new Editor({
      element: mountRef.current!,
      extensions: buildExtensions("Write something… type '/' for commands, '[] ' for a checklist"),
      content: doc.body,
      editorProps: {
        attributes: { class: 'markdown-body gip-prose', 'aria-label': target.kind === 'issue' ? 'Edit description' : 'Edit comment', spellcheck: 'true' },
        handlePaste: (_view, e) => {
          const files = Array.from(e.clipboardData?.files ?? []);
          if (!files.length) return false;
          attachRef.current(files);
          return true;
        },
        handleDrop: (view, e) => {
          const d = e as DragEvent;
          if (!hasFiles(d.dataTransfer) || !d.dataTransfer!.files.length) return false;
          attachRef.current(Array.from(d.dataTransfer!.files), view.posAtCoords({ left: d.clientX, top: d.clientY })?.pos);
          return true;
        },
        handleKeyDown: (_view, e) => {
          // Runs before Tiptap's keymaps (StarterKit maps Mod+Enter to a hard break).
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            void saveRef.current();
            return true;
          }
          const s = slashRef.current;
          if (!s) {
            if (e.key === 'Escape') {
              cancelRef.current();
              return true;
            }
            return false;
          }
          const items = filterSlash(s.query);
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            const n = items.length || 1;
            updateSlash({ ...s, index: (s.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n });
            return true;
          }
          if ((e.key === 'Enter' || e.key === 'Tab') && items.length) {
            runSlash(items[s.index] ?? items[0]);
            return true;
          }
          if (e.key === 'Escape') {
            updateSlash(null);
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor }) => {
        const md = getMarkdown(editor);
        setDirty(normalizeMarkdown(md) !== normalizeMarkdown(baselineRef.current));
        const { done, total } = countTasks(editor.state.doc);
        upsertProgress(body, done, total >= (target.kind === 'issue' ? 1 : 2) ? total : 0);
        scheduleDraft(md);
        const det = detectSlash(editor);
        updateSlash(det ? { ...det, index: 0 } : null);
      },
      onSelectionUpdate: ({ editor }) => {
        force((n) => n + 1);
        if (slashRef.current && !detectSlash(editor)) updateSlash(null);
      },
    });
    editorRef.current = editor;
    baselineRef.current = getMarkdown(editor);
    // If the visual editor can't reproduce the body (raw HTML, unusual syntax), say so up
    // front and offer the markdown source instead.
    setLossy(!sameMarkdownRendering(baselineRef.current, doc.body));

    // Focus now (not on the next frame), with the caret where the user clicked.
    editor.view.focus();
    let pos: number | null = null;
    if (clickOffset) {
      const r = editor.view.dom.getBoundingClientRect();
      const cs = getComputedStyle(editor.view.dom);
      const hit = editor.view.posAtCoords({
        left: r.left + parseFloat(cs.paddingLeft) + clickOffset.dx,
        top: r.top + parseFloat(cs.paddingTop) + clickOffset.dy,
      });
      pos = hit?.pos ?? null;
    }
    if (pos !== null) editor.commands.setTextSelection(pos);
    else editor.commands.focus('end', { scrollIntoView: false });
    force((n) => n + 1);

    getDraft(draftKey).then((d) => {
      if (d && d.baseUpdatedAt === doc.updatedAt && normalizeMarkdown(d.body) !== normalizeMarkdown(doc.body)) setDraftOffer(d.body);
    });
    return () => editor.destroy();
  }, [loaded]);

  // ---- drafts ----
  const draftTimer = useRef(0);
  function scheduleDraft(md: string) {
    clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(() => {
      void setDraft(draftKey, { body: md, baseUpdatedAt: baseRef.current.updatedAt, savedAt: Date.now() });
    }, 800);
  }

  function runSlash(item: SlashItem) {
    const editor = editorRef.current;
    const s = slashRef.current;
    if (!editor || !s) return;
    editor.chain().focus().deleteRange(s.range).run();
    item.run(editor);
    updateSlash(null);
  }

  // ---- attachments ----
  function upload(file: File): Promise<string> {
    setUploading((n) => n + 1);
    return uploadToGitHub(file, ref).finally(() => setUploading((n) => n - 1));
  }
  const uploadFailed = (msg: string) => toast(msg, 'error');

  /** Uploads files to where the caret (or `pos`) is, in either mode. */
  function attach(files: File[], pos?: number) {
    if (!loaded) return;
    if (modeRef.current === 'rich') {
      const editor = editorRef.current;
      if (editor) uploadIntoEditor(editor, files, upload, { pos, onError: uploadFailed });
      return;
    }
    const ta = rawRef.current;
    if (!ta) return;
    for (const file of files) {
      // The same placeholder GitHub writes, swapped for the link when the upload lands.
      const ph = `<!-- Uploading "${file.name.replace(/"/g, '')}"... -->`;
      const { selectionStart: s, selectionEnd: e, value } = ta;
      const next = `${value.slice(0, s)}${ph}${value.slice(e)}`;
      ta.value = next;
      ta.setSelectionRange(s + ph.length, s + ph.length);
      setRaw(next);
      upload(file).then(
        (href) => setRaw((r) => r.replace(ph, attachmentMarkdown(file, href).trim())),
        (err) => {
          setRaw((r) => r.replace(ph, ''));
          uploadFailed(err instanceof Error ? err.message : String(err));
        },
      );
    }
    ta.focus();
  }
  const attachRef = useRef(attach);
  attachRef.current = attach;

  // Files dropped anywhere on the editor (toolbar, footer, markdown source) attach too.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    return fileDropTarget(root, (files) => attachRef.current(files));
  }, []);

  // ---- mode switching ----
  function currentMarkdown(): string {
    if (mode === 'raw') return raw;
    const editor = editorRef.current!;
    // Untouched content goes back exactly as it was, so nothing is normalized by accident.
    return dirty ? getMarkdown(editor) : base.body;
  }

  function toggleMode() {
    const editor = editorRef.current;
    if (!editor) return;
    if (uploading) {
      toast('Wait for the upload to finish first.', 'info');
      return;
    }
    if (mode === 'rich') {
      setRaw(currentMarkdown());
      setMode('raw');
      modeRef.current = 'raw';
      setTimeout(() => rawRef.current?.focus(), 0);
    } else {
      editor.commands.setContent(raw);
      setDirty(normalizeMarkdown(raw) !== normalizeMarkdown(base.body));
      setMode('rich');
      modeRef.current = 'rich';
      setTimeout(() => editor.commands.focus('end'), 0);
    }
  }

  const isDirty = !loaded ? false : mode === 'raw' ? normalizeMarkdown(raw) !== normalizeMarkdown(base.body) : dirty;

  // ---- save / cancel ----
  async function save(overwrite = false) {
    if (saving || !loaded) return;
    if (uploading) {
      toast('Wait for the upload to finish, then save.', 'info');
      return;
    }
    const md = currentMarkdown();
    if (!isDirty) {
      await clearDraft(draftKey);
      close();
      return;
    }
    setSaving(true);
    try {
      if (!overwrite) {
        const latest = await rpc({ type: 'getBody', ref, target });
        if (latest.updatedAt !== base.updatedAt && normalizeMarkdown(latest.body) !== normalizeMarkdown(base.body)) {
          setConflict(latest);
          return;
        }
      }
      const saved = await rpc({ type: 'updateBody', ref, target, body: md });
      await clearDraft(draftKey);
      try {
        const html = await rpc({ type: 'renderMarkdown', ref, text: saved.body });
        const el = contentElement(body);
        el.innerHTML = html;
        // GitHub's renderer marks task boxes disabled; the user can edit, so enable them.
        el.querySelectorAll<HTMLInputElement>('input.task-list-item-checkbox').forEach((cb) => (cb.disabled = false));
      } catch {
        toast('Saved. Reload the page to see the formatted result.', 'info');
      }
      onSaved();
      close();
      toast('Saved', 'success');
    } catch (e) {
      toast(friendlyError(e), 'error');
    } finally {
      setSaving(false);
    }
  }

  function cancel() {
    if (isDirty && !confirm('Discard your changes?')) return;
    void clearDraft(draftKey);
    upsertProgressFromBody();
    close();
  }

  function upsertProgressFromBody() {
    const boxes = body.querySelectorAll<HTMLInputElement>('input.task-list-item-checkbox');
    const total = boxes.length >= (target.kind === 'issue' ? 1 : 2) ? boxes.length : 0;
    upsertProgress(body, Array.from(boxes).filter((b) => b.checked).length, total);
  }

  const saveRef = useRef(save);
  const cancelRef = useRef(cancel);
  saveRef.current = save;
  cancelRef.current = cancel;

  function onKeyDown(e: KeyboardEvent) {
    e.stopPropagation(); // keep GitHub's single-key shortcuts (and the Projects pane) away
    if (e.defaultPrevented) return; // already handled inside the editor
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void save();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  }

  function reloadFromServer(latest: BodyDoc) {
    setBase(latest);
    setConflict(null);
    setRaw(latest.body);
    editorRef.current?.commands.setContent(latest.body);
    baselineRef.current = editorRef.current ? getMarkdown(editorRef.current) : latest.body;
    setDirty(false);
  }

  function restoreDraft() {
    if (draft === null) return;
    editorRef.current?.commands.setContent(draft);
    setRaw(draft);
    setDirty(true);
    setDraftOffer(null);
  }

  const editor = editorRef.current;
  const ready = !!loaded && !!editor;
  const tb = (name: string, attrs?: Record<string, unknown>) => (editor?.isActive(name, attrs) ? 'gip-tb-btn is-active' : 'gip-tb-btn');
  const cmd = (fn: (e: Editor) => void) => (ev: MouseEvent) => {
    ev.preventDefault(); // keep the editor's selection
    if (editor && mode === 'rich') fn(editor);
  };
  const setLink = (e: Editor) => {
    const prev = e.getAttributes('link').href as string | undefined;
    const url = prompt('Link URL', prev ?? 'https://');
    if (url === null) return;
    if (url === '') e.chain().focus().extendMarkRange('link').unsetLink().run();
    else e.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  };
  const Btn = (icon: IconName, title: string, cls: string, run: (e: Editor) => void) => (
    <button type="button" class={cls} title={title} aria-label={title} disabled={!ready || mode !== 'rich'} onMouseDown={cmd(run)}>
      <Icon name={icon} />
    </button>
  );

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      class={`gip-editor${saving ? ' is-saving' : ''}${ready ? '' : ' is-loading'}`}
      onKeyDown={onKeyDown}
      aria-busy={!ready}
    >
      <div class="gip-toolbar" role="toolbar" aria-label="Formatting">
        <span class="gip-tb-group">
          {Btn('heading', 'Heading', tb('heading', { level: 2 }), (e) => e.chain().focus().toggleHeading({ level: 2 }).run())}
          {Btn('bold', `Bold (${MOD}+B)`, tb('bold'), (e) => e.chain().focus().toggleBold().run())}
          {Btn('italic', `Italic (${MOD}+I)`, tb('italic'), (e) => e.chain().focus().toggleItalic().run())}
          {Btn('strikethrough', 'Strikethrough', tb('strike'), (e) => e.chain().focus().toggleStrike().run())}
        </span>
        <span class="gip-tb-group">
          {Btn('quote', 'Quote', tb('blockquote'), (e) => e.chain().focus().toggleBlockquote().run())}
          {Btn('code', `Inline code (${MOD}+E)`, tb('code'), (e) => e.chain().focus().toggleCode().run())}
          {Btn('code-square', 'Code block', tb('codeBlock'), (e) => e.chain().focus().toggleCodeBlock().run())}
          {Btn('link', 'Link', tb('link'), setLink)}
        </span>
        <span class="gip-tb-group">
          {Btn('list-unordered', 'Bullet list', tb('bulletList'), (e) => e.chain().focus().toggleBulletList().run())}
          {Btn('list-ordered', 'Numbered list', tb('orderedList'), (e) => e.chain().focus().toggleOrderedList().run())}
          {Btn('tasklist', `Checklist (${MOD}+Shift+9, or type [] )`, tb('taskList'), (e) => e.chain().focus().toggleTaskList().run())}
          {Btn('table', 'Table', 'gip-tb-btn', (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}
        </span>
        <span class="gip-tb-group">
          <button
            type="button"
            class="gip-tb-btn"
            title="Attach files (or paste / drop them in)"
            aria-label="Attach files"
            disabled={!ready}
            onMouseDown={(e) => e.preventDefault() /* keep the caret: the file goes there */}
            onClick={() => fileRef.current?.click()}
          >
            <Icon name="paperclip" />
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            hidden
            tabIndex={-1}
            onChange={(e) => {
              const input = e.target as HTMLInputElement;
              const files = Array.from(input.files ?? []);
              input.value = '';
              if (files.length) attach(files);
            }}
          />
        </span>
        <span class="gip-tb-spacer" />
        <button
          type="button"
          class={`gip-tb-btn${mode === 'raw' ? ' is-active' : ''}`}
          title="Edit markdown source"
          aria-label="Edit markdown source"
          aria-pressed={mode === 'raw'}
          disabled={!ready}
          onMouseDown={(e) => {
            e.preventDefault();
            toggleMode();
          }}
        >
          <Icon name="markdown" />
        </button>
      </div>
      {!ready && <div class="gip-loadbar" role="progressbar" aria-label="Loading markdown" />}

      {draft !== null && (
        <div class="gip-banner">
          <span>You have an unsaved draft from earlier.</span>
          <button type="button" class="gip-btn gip-btn-sm" onClick={restoreDraft}>Restore draft</button>
          <button type="button" class="gip-btn gip-btn-sm gip-btn-link" onClick={() => { setDraftOffer(null); void clearDraft(draftKey); }}>Dismiss</button>
        </div>
      )}
      {lossy && mode === 'rich' && (
        <div class="gip-banner gip-banner--muted">
          <span>Some formatting here (such as raw HTML) can't be shown visually and may be simplified if you edit it.</span>
          <button type="button" class="gip-btn gip-btn-sm gip-btn-link" onClick={toggleMode}>Edit markdown instead</button>
        </div>
      )}
      {conflict && (
        <div class="gip-banner gip-banner--danger">
          <span>Someone else changed this since you started editing.</span>
          <button type="button" class="gip-btn gip-btn-sm" onClick={() => reloadFromServer(conflict)}>Load their version</button>
          <button type="button" class="gip-btn gip-btn-sm gip-btn-danger" onClick={() => { setConflict(null); void save(true); }}>Overwrite with mine</button>
        </div>
      )}

      {!loaded && <div ref={shellRef} class="markdown-body gip-prose gip-shell" aria-hidden="true" />}
      <div ref={mountRef} class="gip-mount" hidden={!loaded || mode !== 'rich'} />
      {mode === 'raw' && (
        <textarea
          ref={rawRef}
          class="gip-raw"
          value={raw}
          spellcheck
          aria-label="Markdown source"
          onInput={(e) => setRaw((e.target as HTMLTextAreaElement).value)}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData?.files ?? []);
            if (!files.length) return;
            e.preventDefault();
            attach(files);
          }}
        />
      )}

      <div class="gip-footer">
        <span class="gip-hint">
          {uploading ? (
            <span class="gip-upload-status">Uploading {uploading === 1 ? '1 file' : `${uploading} files`}…</span>
          ) : (
            <>
              <kbd>/</kbd> commands · <kbd>[]</kbd> checklist · <kbd>{MOD}</kbd>+<kbd>Enter</kbd> save · <kbd>Esc</kbd> cancel · drop or paste files to attach
            </>
          )}
        </span>
        <span class="gip-actions">
          <button type="button" class="gip-btn" onClick={cancel} disabled={saving}>Cancel</button>
          <button type="button" class="gip-btn gip-btn-primary" onClick={() => void save()} disabled={saving || !ready || uploading > 0}>
            {saving ? 'Saving…' : uploading ? 'Uploading…' : target.kind === 'issue' ? 'Update description' : 'Update comment'}
          </button>
        </span>
      </div>

      {slash && mode === 'rich' && <SlashMenu state={slash} onPick={runSlash} onHover={(i) => updateSlash({ ...slash, index: i })} />}
    </div>
  );
}

function SlashMenu({ state, onPick, onHover }: { state: SlashState; onPick: (i: SlashItem) => void; onHover: (i: number) => void }) {
  const items = filterSlash(state.query);
  if (!items.length) return null;
  return (
    <div class="gip-slash" role="listbox" style={{ left: `${state.x}px`, top: `${state.y}px` }}>
      {items.map((item, i) => (
        <div
          key={item.id}
          role="option"
          aria-selected={i === state.index}
          class="gip-slash-item"
          onMouseDown={(e) => {
            e.preventDefault();
            onPick(item);
          }}
          onMouseEnter={() => onHover(i)}
        >
          <span>{item.label}</span>
          <span class="gip-slash-hint">{item.hint}</span>
        </div>
      ))}
    </div>
  );
}

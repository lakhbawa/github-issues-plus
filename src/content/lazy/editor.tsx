/**
 * Lazy chunk: the live-rendered body editor. Loaded only when the user hovers or clicks a
 * body, so Tiptap/ProseMirror never weighs on normal page loads.
 */
import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Editor, type Range } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { Markdown } from 'tiptap-markdown';
import { issueKey, type IssueRef } from '../../lib/issue-context';
import { normalizeMarkdown } from '../../lib/markdown/checklist';
import { friendlyError, rpc, type BodyDoc, type EditTarget } from '../../lib/messaging';
import { clearDraft, getDraft, setDraft } from '../../lib/storage';
import { injectStyle, toast, upsertProgress } from '../ui';
import { targetKey } from '../dom';
import { GitHubHardBreak, TightTaskLists } from './markdown-fidelity';
import { ChecklistBoost, countTasks } from './checklist-extension';
import { EDITOR_CSS } from './editor-css';

export interface OpenOptions {
  body: HTMLElement;
  ref: IssueRef;
  target: EditTarget;
  doc: BodyDoc;
  onSaved: () => void;
}

const isMac = navigator.platform.toUpperCase().includes('MAC');
const MOD = isMac ? '⌘' : 'Ctrl';

export function openBodyEditor(opts: OpenOptions) {
  injectStyle('gip-editor-css', EDITOR_CSS);
  const { body } = opts;
  const host = document.createElement('div');
  host.className = 'gip-root gip-editor-host';
  body.after(host);
  body.dataset.gipEditing = '';
  const close = () => {
    render(null, host);
    host.remove();
    delete body.dataset.gipEditing;
  };
  render(<BodyEditor {...opts} close={close} />, host);
}

function getMarkdown(editor: Editor): string {
  return (editor.storage as unknown as { markdown: { getMarkdown(): string } }).markdown.getMarkdown();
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

function BodyEditor({ body, ref, target, doc, onSaved, close }: OpenOptions & { close: () => void }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const rawRef = useRef<HTMLTextAreaElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const baselineRef = useRef<string>('');
  const slashRef = useRef<SlashState | null>(null);
  const draftKey = useMemo(() => `${issueKey(ref)}:${targetKey(target)}`, [ref, target]);

  const [base, setBase] = useState<BodyDoc>(doc);
  const baseRef = useRef(base);
  baseRef.current = base;
  const [mode, setMode] = useState<Mode>('rich');
  const [raw, setRaw] = useState(doc.body);
  const [dirty, setDirty] = useState(false);
  const [lossy, setLossy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<BodyDoc | null>(null);
  const [draft, setDraftOffer] = useState<string | null>(null);
  const [slash, setSlash] = useState<SlashState | null>(null);
  const [, force] = useState(0); // re-render toolbar active states

  const updateSlash = (s: SlashState | null) => {
    slashRef.current = s;
    setSlash(s);
  };

  // Create the editor once.
  useEffect(() => {
    const editor = new Editor({
      element: mountRef.current!,
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3, 4, 5, 6] },
          link: { openOnClick: false, autolink: true },
          hardBreak: false,
        }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Image.configure({ inline: true }),
        Table.configure({ resizable: false }),
        TableRow,
        TableHeader,
        TableCell,
        Placeholder.configure({ placeholder: "Write something… type '/' for commands, '[] ' for a checklist" }),
        Markdown.configure({
          html: true,
          tightLists: true,
          bulletListMarker: '-',
          linkify: false,
          breaks: true,
          transformPastedText: true,
          transformCopiedText: true,
        }),
        ChecklistBoost,
        GitHubHardBreak,
        TightTaskLists,
      ],
      content: doc.body,
      autofocus: 'end',
      editorProps: {
        attributes: { class: 'markdown-body gip-prose', 'aria-label': 'Edit body', spellcheck: 'true' },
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
    // If the visual editor can't reproduce the body exactly (raw HTML, unusual syntax),
    // say so up front and offer the markdown source instead.
    setLossy(normalizeMarkdown(baselineRef.current) !== normalizeMarkdown(doc.body));

    getDraft(draftKey).then((d) => {
      if (d && d.baseUpdatedAt === doc.updatedAt && normalizeMarkdown(d.body) !== normalizeMarkdown(doc.body)) setDraftOffer(d.body);
    });
    return () => editor.destroy();
  }, []);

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

  // ---- mode switching ----
  function currentMarkdown(): string {
    if (mode === 'raw') return raw;
    const editor = editorRef.current!;
    // Untouched content goes back exactly as it was, so nothing is normalized by accident.
    return dirty ? getMarkdown(editor) : base.body;
  }

  function toggleMode() {
    const editor = editorRef.current!;
    if (mode === 'rich') {
      setRaw(currentMarkdown());
      setMode('raw');
      setTimeout(() => rawRef.current?.focus(), 0);
    } else {
      editor.commands.setContent(raw);
      setDirty(normalizeMarkdown(raw) !== normalizeMarkdown(base.body));
      setMode('rich');
      setTimeout(() => editor.commands.focus('end'), 0);
    }
  }

  const isDirty = mode === 'raw' ? normalizeMarkdown(raw) !== normalizeMarkdown(base.body) : dirty;

  // ---- save / cancel ----
  async function save(overwrite = false) {
    if (saving) return;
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
        body.innerHTML = html;
        // GitHub's renderer marks task boxes disabled; the user can edit, so enable them.
        body.querySelectorAll<HTMLInputElement>('input.task-list-item-checkbox').forEach((cb) => (cb.disabled = false));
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
    e.stopPropagation(); // keep GitHub's single-key shortcuts away from the editor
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
  const active = (name: string, attrs?: Record<string, unknown>) => (editor?.isActive(name, attrs) ? 'gip-tb-btn is-active' : 'gip-tb-btn');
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

  return (
    <div class={`gip-editor${saving ? ' is-saving' : ''}`} onKeyDown={onKeyDown}>
      <div class="gip-toolbar" role="toolbar" aria-label="Formatting">
        <button type="button" class={active('heading', { level: 2 })} title="Heading" onMouseDown={cmd((e) => e.chain().focus().toggleHeading({ level: 2 }).run())}>H</button>
        <button type="button" class={active('bold')} title={`Bold (${MOD}+B)`} onMouseDown={cmd((e) => e.chain().focus().toggleBold().run())}><b>B</b></button>
        <button type="button" class={active('italic')} title={`Italic (${MOD}+I)`} onMouseDown={cmd((e) => e.chain().focus().toggleItalic().run())}><i>I</i></button>
        <button type="button" class={active('strike')} title="Strikethrough" onMouseDown={cmd((e) => e.chain().focus().toggleStrike().run())}><s>S</s></button>
        <button type="button" class={active('code')} title={`Inline code (${MOD}+E)`} onMouseDown={cmd((e) => e.chain().focus().toggleCode().run())}>{'<>'}</button>
        <button type="button" class={active('link')} title="Link" onMouseDown={cmd(setLink)}>🔗</button>
        <span class="gip-tb-sep" />
        <button type="button" class={`${active('taskList')} gip-tb-primary`} title={`Checklist (${MOD}+Shift+9, or type [] )`} onMouseDown={cmd((e) => e.chain().focus().toggleTaskList().run())}>☑ Checklist</button>
        <button type="button" class={active('bulletList')} title="Bullet list" onMouseDown={cmd((e) => e.chain().focus().toggleBulletList().run())}>• List</button>
        <button type="button" class={active('orderedList')} title="Numbered list" onMouseDown={cmd((e) => e.chain().focus().toggleOrderedList().run())}>1. List</button>
        <button type="button" class={active('blockquote')} title="Quote" onMouseDown={cmd((e) => e.chain().focus().toggleBlockquote().run())}>❝</button>
        <button type="button" class={active('codeBlock')} title="Code block" onMouseDown={cmd((e) => e.chain().focus().toggleCodeBlock().run())}>{'{ }'}</button>
        <button type="button" class="gip-tb-btn" title="Table" onMouseDown={cmd((e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}>▦</button>
        <span class="gip-tb-spacer" />
        <button type="button" class={`gip-tb-btn${mode === 'raw' ? ' is-active' : ''}`} title="Edit markdown source" onMouseDown={(e) => { e.preventDefault(); toggleMode(); }}>{'</>'}</button>
      </div>

      {draft !== null && (
        <div class="gip-banner">
          <span>You have an unsaved draft from earlier.</span>
          <button type="button" class="gip-btn" onClick={restoreDraft}>Restore draft</button>
          <button type="button" class="gip-btn gip-btn-link" onClick={() => { setDraftOffer(null); void clearDraft(draftKey); }}>Dismiss</button>
        </div>
      )}
      {lossy && mode === 'rich' && (
        <div class="gip-banner gip-banner--muted">
          <span>Some formatting here (such as raw HTML) can't be shown visually and may be simplified if you edit it.</span>
          <button type="button" class="gip-btn gip-btn-link" onClick={toggleMode}>Edit markdown instead</button>
        </div>
      )}
      {conflict && (
        <div class="gip-banner gip-banner--danger">
          <span>Someone else changed this since you started editing.</span>
          <button type="button" class="gip-btn" onClick={() => reloadFromServer(conflict)}>Load their version</button>
          <button type="button" class="gip-btn gip-btn-danger" onClick={() => { setConflict(null); void save(true); }}>Overwrite with mine</button>
        </div>
      )}

      <div ref={mountRef} class="gip-mount" hidden={mode !== 'rich'} />
      {mode === 'raw' && (
        <textarea
          ref={rawRef}
          class="gip-raw"
          value={raw}
          spellcheck
          aria-label="Markdown source"
          onInput={(e) => setRaw((e.target as HTMLTextAreaElement).value)}
        />
      )}

      <div class="gip-footer">
        <span class="gip-hint">
          <kbd>/</kbd> commands · <kbd>[]</kbd> checklist · <kbd>Alt</kbd>+<kbd>↑↓</kbd> move item · <kbd>{MOD}</kbd>+<kbd>Enter</kbd> save · <kbd>Esc</kbd> cancel
        </span>
        <span class="gip-actions">
          <button type="button" class="gip-btn" onClick={cancel} disabled={saving}>Cancel</button>
          <button type="button" class="gip-btn gip-btn-primary" onClick={() => void save()} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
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

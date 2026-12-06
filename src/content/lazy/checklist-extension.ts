import { Extension, InputRule } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';
import { linesToChecklistItems } from '../../lib/markdown/checklist';

const LIST_ITEMS = new Set(['taskItem', 'listItem']);

/** Finds the depth of the closest list item around the cursor. */
function listItemDepth(state: EditorState): number | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) if (LIST_ITEMS.has($from.node(d).type.name)) return d;
  return null;
}

/** Moves the list item under the cursor up or down among its siblings. */
function moveItem(state: EditorState, dispatch: ((tr: Transaction) => void) | undefined, dir: -1 | 1): boolean {
  const d = listItemDepth(state);
  if (d === null) return false;
  const { $from } = state.selection;
  const list = $from.node(d - 1);
  const index = $from.index(d - 1);
  const item = $from.node(d);
  const itemStart = $from.before(d);
  const itemEnd = $from.after(d);
  if (dir === -1) {
    if (index === 0) return false;
    const prev = list.child(index - 1);
    if (dispatch) {
      const tr = state.tr.replaceWith(itemStart - prev.nodeSize, itemEnd, [item, prev]);
      tr.setSelection(TextSelection.create(tr.doc, $from.pos - prev.nodeSize));
      dispatch(tr.scrollIntoView());
    }
    return true;
  }
  if (index >= list.childCount - 1) return false;
  const next = list.child(index + 1);
  if (dispatch) {
    const tr = state.tr.replaceWith(itemStart, itemEnd + next.nodeSize, [next, item]);
    tr.setSelection(TextSelection.create(tr.doc, $from.pos + next.nodeSize));
    dispatch(tr.scrollIntoView());
  }
  return true;
}

function inTaskItem(state: EditorState): boolean {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === 'taskItem') return true;
  return false;
}

/**
 * Speed-ups for checklists:
 * - `[] ` or `[x] ` inside a bullet item turns the list into a checklist (TaskItem already
 *   handles it at the start of a plain paragraph).
 * - Alt+↑ / Alt+↓ move the current item; Mod+Shift+9 toggles a checklist.
 * - Pasting several lines inside a checklist item creates one item per line.
 * - A "+ Add item" button after each checklist adds an item and keeps typing focus.
 */
export const ChecklistBoost = Extension.create({
  name: 'checklistBoost',

  addInputRules() {
    return [
      new InputRule({
        find: /^\s*\[([ xX]?)\]\s$/,
        handler: ({ state, range, match, chain }) => {
          const { $from } = state.selection;
          const inBullet = $from.depth >= 2 && $from.node($from.depth - 1).type.name === 'listItem';
          if (!inBullet) return null;
          const c = chain().deleteRange(range).toggleList('taskList', 'taskItem');
          if (match[1] && match[1] !== ' ') c.updateAttributes('taskItem', { checked: true });
          c.run();
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    return {
      'Alt-ArrowUp': ({ editor }) => moveItem(editor.state, editor.view.dispatch, -1),
      'Alt-ArrowDown': ({ editor }) => moveItem(editor.state, editor.view.dispatch, 1),
      'Mod-Shift-9': ({ editor }) => editor.chain().focus().toggleTaskList().run(),
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: new PluginKey('checklistPaste'),
        props: {
          handlePaste(view, event) {
            const text = event.clipboardData?.getData('text/plain') ?? '';
            if (!text.includes('\n') || !inTaskItem(view.state)) return false;
            const items = linesToChecklistItems(text);
            if (items.length < 2) return false;
            view.dispatch(view.state.tr.insertText(items[0]));
            for (const item of items.slice(1)) {
              editor.chain().splitListItem('taskItem').insertContent({ type: 'text', text: item }).run();
            }
            return true;
          },
        },
      }),
      new Plugin({
        key: new PluginKey('checklistAddItem'),
        props: {
          decorations(state) {
            const decos: Decoration[] = [];
            let n = 0;
            state.doc.descendants((node: PMNode, pos: number, parent: PMNode | null) => {
              if (node.type.name !== 'taskList') return true;
              if (parent?.type.name === 'taskItem') return false; // only outermost lists
              decos.push(
                Decoration.widget(pos + node.nodeSize, (view, getPos) => {
                  const btn = document.createElement('button');
                  btn.type = 'button';
                  btn.className = 'gip-add-item';
                  btn.contentEditable = 'false';
                  btn.textContent = '+ Add item';
                  btn.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    const end = getPos();
                    if (end === undefined) return;
                    const { schema } = view.state;
                    const insertAt = end - 1; // just inside the end of the list
                    const item = schema.nodes.taskItem.create({ checked: false }, schema.nodes.paragraph.create());
                    const tr = view.state.tr.insert(insertAt, item);
                    tr.setSelection(TextSelection.create(tr.doc, insertAt + 2));
                    view.dispatch(tr.scrollIntoView());
                    view.focus();
                  });
                  return btn;
                }, // A position-free key lets ProseMirror keep the same button while text before it changes.
                { side: -1, key: `add-${n++}`, ignoreSelection: true }),
              );
              return false;
            });
            return DecorationSet.create(state.doc, decos);
          },
        },
      }),
    ];
  },
});

/** Counts checklist items in the editor document. */
export function countTasks(doc: PMNode): { done: number; total: number } {
  let done = 0;
  let total = 0;
  doc.descendants((node) => {
    if (node.type.name === 'taskItem') {
      total++;
      if (node.attrs.checked) done++;
    }
    return true;
  });
  return { done, total };
}

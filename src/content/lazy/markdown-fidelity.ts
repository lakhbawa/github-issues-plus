import { Extension } from '@tiptap/core';
import HardBreak from '@tiptap/extension-hard-break';
import BulletList from '@tiptap/extension-bullet-list';
import TaskList from '@tiptap/extension-task-list';

/**
 * Keeps the markdown that the editor writes back as close as possible to what GitHub users
 * write by hand, so editing one line doesn't rewrite the whole body.
 */

/** GitHub renders a single newline in issues and comments as a line break, so a hard
 *  break is written back as a plain newline instead of the backslash form. */
export const GitHubHardBreak = HardBreak.extend({
  addStorage() {
    return {
      markdown: {
        serialize(state: { write(s: string): void; inTable?: boolean }, node: unknown, parent: { childCount: number; child(i: number): { type: unknown } }, index: number) {
          for (let i = index + 1; i < parent.childCount; i++) {
            if (parent.child(i).type !== (node as { type: unknown }).type) {
              state.write(state.inTable ? '<br>' : '\n');
              return;
            }
          }
        },
        parse: {},
      },
    };
  },
});

/** tiptap-markdown only tracks "tight" (no blank lines between items) for bullet and
 *  numbered lists; this adds it to checklists too. */
export const TightTaskLists = Extension.create({
  name: 'tightTaskLists',
  addGlobalAttributes() {
    return [
      {
        types: ['taskList'],
        attributes: {
          tight: {
            default: true,
            parseHTML: (el: HTMLElement) => el.getAttribute('data-tight') === 'true' || !el.querySelector('p'),
            renderHTML: (attrs: Record<string, unknown>) => (attrs.tight ? { 'data-tight': 'true' } : {}),
          },
        },
      },
    ];
  },
});

// ---------- adjacent lists ----------
interface PMNodeLike {
  type: { name: string };
  childCount: number;
  child(i: number): PMNodeLike;
}
interface ListState {
  closed: unknown;
  flushClose(size?: number): void;
  renderList(node: unknown, delim: string, firstDelim: (i: number) => string): void;
}
const DASH_LISTS = new Set(['bulletList', 'taskList']);

/**
 * GitHub (CommonMark) merges adjacent lists that share a marker into one list, and the blank
 * line between them makes it "loose": every item gets paragraph margins. So a checklist right
 * after a bullet list would come back from GitHub as one widely spaced list. Alternating the
 * marker (`-`, `*`, `-`, …) for each list that directly follows another keeps them separate.
 */
function serializeAlternating(state: ListState, node: unknown, parent: PMNodeLike, index: number) {
  let run = 0;
  for (let i = index - 1; i >= 0 && DASH_LISTS.has(parent.child(i).type.name); i--) run++;
  const marker = run % 2 ? '*' : '-';
  // The marker already separates the lists; one blank line is enough (prosemirror-markdown
  // would write two between lists of the same type, an old-Markdown way of ending a list).
  if (run && state.closed) state.flushClose(2);
  state.renderList(node, '  ', () => `${marker} `);
}

const alternatingStorage = { markdown: { serialize: serializeAlternating } };

export const GitHubBulletList = BulletList.extend({ addStorage: () => alternatingStorage });
export const GitHubTaskList = TaskList.extend({ addStorage: () => alternatingStorage });

/**
 * GitHub allows one list to mix plain items and checklist items (`- note` then `- [ ] task`).
 * The editor's schema can't: such a list used to come back as a phantom empty checkbox plus a
 * numbered list. Split it into runs while parsing: checklist items become a checklist, plain
 * items a bullet list, each written back as a tight list (with alternating markers, above).
 */
export const SplitMixedLists = Extension.create({
  name: 'splitMixedLists',
  addStorage() {
    return {
      markdown: {
        parse: {
          updateDOM(element: HTMLElement) {
            for (const ul of Array.from(element.querySelectorAll('ul.contains-task-list'))) {
              const items = Array.from(ul.children);
              const isTask = (li: Element) => li.classList.contains('task-list-item');
              if (items.every(isTask) || !items.some(isTask)) continue;
              const runs: HTMLElement[] = [];
              let current: HTMLElement | null = null;
              let currentIsTask = false;
              for (const li of items) {
                const task = isTask(li);
                if (!current || task !== currentIsTask) {
                  current = ul.ownerDocument.createElement('ul');
                  current.setAttribute('data-tight', 'true');
                  if (task) {
                    current.className = 'contains-task-list';
                    current.setAttribute('data-type', 'taskList');
                  }
                  runs.push(current);
                  currentIsTask = task;
                }
                // A loose list wraps item text in <p>; unwrap single paragraphs so the run is tight.
                const only = li.children.length === 1 ? li.firstElementChild : null;
                if (only?.tagName === 'P' && !task) only.replaceWith(...Array.from(only.childNodes));
                current.appendChild(li);
              }
              ul.replaceWith(...runs);
            }
          },
        },
      },
    };
  },
});

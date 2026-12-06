import { Extension } from '@tiptap/core';
import HardBreak from '@tiptap/extension-hard-break';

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

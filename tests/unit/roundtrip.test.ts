// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { normalizeMarkdown } from '../../src/lib/markdown/checklist';
import { countTasks } from '../../src/content/lazy/checklist-extension';
import { buildExtensions } from '../../src/content/lazy/extensions';

let editor: Editor | null = null;
afterEach(() => editor?.destroy());

function make(content: string) {
  // The exact extension set the extension ships with.
  editor = new Editor({ extensions: buildExtensions(''), content });
  return editor;
}
const md = (e: Editor) => (e.storage as any).markdown.getMarkdown() as string;

// Real-world shaped issue bodies that must survive the visual editor unchanged.
const CORPUS: Record<string, string> = {
  checklist: '## Tasks\n\n- [ ] design the API\n- [x] write tests\n- [ ] ship it',
  nested: '- [ ] parent\n  - [ ] child\n  - [x] done child\n- [ ] sibling',
  mixed: '# Bug\n\nSteps to reproduce:\n\n1. Open the page\n2. Click **Save**\n\nExpected `200`, got `500`. See #123 and @octocat.',
  code: 'Logs:\n\n```js\nconst a = 1;\n- [ ] not a task\n```',
  links: 'See [the docs](https://example.com/docs) and ![screenshot](https://example.com/a.png).',
  table: '| Name | Status |\n| --- | --- |\n| api | done |\n| ui | todo |',
  quote: '> Quoted text\n> over two lines',
  softBreaks: 'Line one\nline two\n\nNew paragraph',
  comment: 'LGTM :+1: thanks @octocat, fixed in abc1234',
};

describe('markdown round trip', () => {
  for (const [name, input] of Object.entries(CORPUS)) {
    it(`keeps "${name}" unchanged`, () => {
      expect(normalizeMarkdown(md(make(input)))).toBe(normalizeMarkdown(input));
    });
  }

  it('flags bodies the visual editor cannot reproduce (raw HTML blocks)', () => {
    const input = '<details>\n<summary>Logs</summary>\n\nsecret\n</details>';
    expect(normalizeMarkdown(md(make(input)))).not.toBe(normalizeMarkdown(input));
  });

  it('renders checklists as task items and counts them', () => {
    const e = make(CORPUS.nested);
    expect(countTasks(e.state.doc)).toEqual({ done: 1, total: 4 });
  });
});

describe('adjacent lists', () => {
  // GitHub merges adjacent lists that use the same marker into ONE list, and a blank line
  // between them makes it "loose" (16px paragraph margins on every item).
  const html = '<ul><li><p>bullet</p></li></ul><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>task</p></li></ul><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>done</p></li></ul>';

  it('alternates the marker so GitHub keeps them as separate, tight lists', () => {
    expect(md(make(html))).toBe('- bullet\n\n* [ ] task\n\n- [x] done');
  });

  it('reads the alternated markdown back as the same three lists', () => {
    const out = md(make(html));
    const again = make(out);
    expect(again.getJSON().content?.map((n) => n.type)).toEqual(['bulletList', 'taskList', 'taskList']);
    expect(md(again)).toBe(out);
  });

  it('splits a list that mixes plain and checklist items instead of mangling it', () => {
    // Before: "- note\n\n- [ ] a" came back as an empty "- [ ]" plus "1. note" (data loss).
    expect(md(make('- note\n\n- [ ] a\n- [ ] b'))).toBe('- note\n\n* [ ] a\n* [ ] b');
    expect(md(make('- [ ] a\n- note\n- [x] b'))).toBe('- [ ] a\n\n* note\n\n- [x] b');
    const types = make('- note\n- [ ] a').getJSON().content?.map((n) => n.type);
    expect(types).toEqual(['bulletList', 'taskList']);
  });

  it('leaves ordinary loose lists loose', () => {
    expect(md(make('- one\n\n- two'))).toBe('- one\n\n- two');
  });

  it('a list after a paragraph still uses "-"', () => {
    expect(md(make('Intro\n\n- [ ] a\n- [ ] b'))).toBe('Intro\n\n- [ ] a\n- [ ] b');
  });
});

describe('checklist editing', () => {
  it('toggling a task item serializes to [x]', () => {
    const e = make('- [ ] one\n- [ ] two');
    let pos = -1;
    e.state.doc.descendants((n, p) => {
      if (pos < 0 && n.type.name === 'taskItem') pos = p;
    });
    e.view.dispatch(e.state.tr.setNodeMarkup(pos, undefined, { checked: true }));
    expect(md(e)).toBe('- [x] one\n- [ ] two');
  });

  it('Alt+Down moves an item', () => {
    const e = make('- [ ] one\n- [ ] two\n- [ ] three');
    e.commands.setTextSelection(5); // inside "one"
    e.commands.keyboardShortcut('Alt-ArrowDown');
    expect(md(e)).toBe('- [ ] two\n- [ ] one\n- [ ] three');
  });
});

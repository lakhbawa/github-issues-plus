// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Image from '@tiptap/extension-image';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { Markdown } from 'tiptap-markdown';
import { normalizeMarkdown } from '../../src/lib/markdown/checklist';
import { GitHubHardBreak, TightTaskLists } from '../../src/content/lazy/markdown-fidelity';
import { ChecklistBoost, countTasks } from '../../src/content/lazy/checklist-extension';

let editor: Editor | null = null;
afterEach(() => editor?.destroy());

function make(content: string) {
  editor = new Editor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false }, hardBreak: false }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Image.configure({ inline: true }),
      Table,
      TableRow,
      TableHeader,
      TableCell,
      Markdown.configure({ html: true, tightLists: true, bulletListMarker: '-', linkify: false, breaks: true }),
      ChecklistBoost,
      GitHubHardBreak,
      TightTaskLists,
    ],
    content,
  });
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

import { describe, expect, it } from 'vitest';
import { findTasks, linesToChecklistItems, normalizeMarkdown, sameMarkdownRendering, setTaskChecked, taskProgress } from '../../src/lib/markdown/checklist';

const body = [
  '## Plan',
  '- [ ] design',
  '- [x] build',
  '  - [ ] nested item',
  '* [X] star marker',
  '1. [ ] numbered',
  '> - [ ] quoted',
  '```md',
  '- [ ] inside a code fence',
  '```',
  '- [] not a task (no space)',
  'text - [ ] not at line start',
].join('\n');

describe('findTasks', () => {
  it('finds tasks with every list marker and skips code fences', () => {
    const tasks = findTasks(body);
    expect(tasks.map((t) => t.text)).toEqual(['design', 'build', 'nested item', 'star marker', 'numbered', 'quoted']);
    expect(tasks.map((t) => t.checked)).toEqual([false, true, false, true, false, false]);
  });

  it('handles CRLF line endings', () => {
    expect(findTasks('- [ ] a\r\n- [x] b\r\n').map((t) => t.checked)).toEqual([false, true]);
  });

  it('handles ~~~ fences and longer fences', () => {
    const md = '~~~\n- [ ] no\n~~~\n````\n```\n- [ ] still code\n````\n- [ ] yes';
    expect(findTasks(md).map((t) => t.text)).toEqual(['yes']);
  });
});

describe('setTaskChecked', () => {
  it('changes exactly one character', () => {
    const next = setTaskChecked(body, 2, true)!;
    expect(next).toBe(body.replace('  - [ ] nested item', '  - [x] nested item'));
  });

  it('unchecks uppercase X', () => {
    expect(setTaskChecked(body, 3, false)).toContain('* [ ] star marker');
  });

  it('preserves CRLF', () => {
    expect(setTaskChecked('- [ ] a\r\n- [ ] b', 1, true)).toBe('- [ ] a\r\n- [x] b');
  });

  it('returns null for an out-of-range index', () => {
    expect(setTaskChecked(body, 99, true)).toBeNull();
  });
});

describe('helpers', () => {
  it('computes progress', () => {
    expect(taskProgress(body)).toEqual({ done: 2, total: 6 });
  });

  it('turns pasted lines into checklist items', () => {
    expect(linesToChecklistItems('- [ ] one\n* two\n\n3. three\n[x] four\nfive')).toEqual(['one', 'two', 'three', 'four', 'five']);
  });

  it('normalizes whitespace-only differences', () => {
    expect(normalizeMarkdown('a  \r\n\r\n\r\nb\n')).toBe(normalizeMarkdown('a\n\nb'));
  });
});

describe('sameMarkdownRendering', () => {
  it('treats bullet markers and rule styles as equivalent (Jira-imported bodies)', () => {
    const jira = '**Jira:** [CK-104](https://x)  \n**Status:** To Do\n\n---\n\n* One\n* Two\n  + nested';
    const editor = '**Jira:** [CK-104](https://x)\n**Status:** To Do\n\n---\n\n- One\n- Two\n  - nested';
    expect(sameMarkdownRendering(jira, editor)).toBe(true);
    expect(sameMarkdownRendering('***', '---')).toBe(true);
  });

  it('still notices real differences, and leaves code blocks alone', () => {
    expect(sameMarkdownRendering('* One', '- Two')).toBe(false);
    expect(sameMarkdownRendering('<details>x</details>', 'x')).toBe(false);
    expect(sameMarkdownRendering('```\n* a\n```', '```\n- a\n```')).toBe(false);
    expect(sameMarkdownRendering('**bold**', 'bold')).toBe(false);
  });
});

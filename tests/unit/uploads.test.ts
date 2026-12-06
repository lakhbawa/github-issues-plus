// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { buildExtensions, getMarkdown } from '../../src/content/lazy/extensions';
import { markdownOffsetAt } from '../../src/content/lazy/composer';
import { attachmentMarkdown, hasPendingUploads, uploadIntoEditor } from '../../src/content/lazy/uploads';

let editor: Editor | null = null;
afterEach(() => editor?.destroy());
const make = (content: string) => (editor = new Editor({ extensions: buildExtensions(''), content }));
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('GitHub upload placeholders survive the editor', () => {
  const cases = {
    'React UI comment': 'First\n\n<!-- Uploading "shot.png"... -->\n\nline',
    'classic image': 'Hi\n\n![Uploading shot.png…]()\n\nafter',
    'classic file': 'Hi [Uploading log.txt…]() x',
  };
  for (const [name, md] of Object.entries(cases)) {
    it(`keeps the ${name} placeholder exactly, shown as a chip`, () => {
      const e = make(md);
      expect(getMarkdown(e)).toBe(md);
      expect(e.getHTML()).toContain('class="gip-uploading"');
    });
  }

  it('keeps the placeholder while the person types elsewhere', () => {
    const e = make('<!-- Uploading "shot.png"... -->');
    e.commands.focus('end');
    e.commands.insertContent(' typed');
    expect(getMarkdown(e)).toBe('<!-- Uploading "shot.png"... --> typed');
  });

  it('leaves other HTML comments alone', () => {
    expect(getMarkdown(make('<!-- just a note -->\n\ntext'))).not.toContain('gip');
  });

  it("keeps GitHub's sized <img> instead of rewriting it as ![]()", () => {
    const md = 'Hi\n\n<img width="300" height="200" alt="shot" src="https://github.com/user-attachments/assets/abc" />\n\nafter';
    expect(getMarkdown(make(md))).toBe(md);
    expect(getMarkdown(make('a ![x](https://e.com/a.png) b'))).toBe('a ![x](https://e.com/a.png) b');
  });
});

describe('markdownOffsetAt (where a forwarded upload lands)', () => {
  it('maps the caret into the markdown', () => {
    const e = make('First line\n\nSecond line');
    const md = getMarkdown(e);
    // Caret after "First" (doc position 1 is the start of the first paragraph).
    expect(markdownOffsetAt(e, 1 + 'First'.length, md)).toBe('First'.length);
    expect(markdownOffsetAt(e, e.state.doc.content.size - 1, md)).toBe(md.length);
  });

  it('accounts for markdown syntax before the caret', () => {
    const e = make('## Title\n\n- [ ] one\n- [ ] two');
    const md = getMarkdown(e);
    let pos = -1;
    e.state.doc.descendants((n, p) => {
      if (n.isText && n.text === 'two') pos = p + 3;
    });
    expect(md.slice(0, markdownOffsetAt(e, pos, md))).toBe('## Title\n\n- [ ] one\n- [ ] two');
  });

  it('falls back to the end when the textarea says something else', () => {
    const e = make('Hello world');
    expect(markdownOffsetAt(e, 3, 'Different text')).toBe('Different text'.length);
  });
});

describe('uploadIntoEditor (description and comment editors)', () => {
  const file = (name: string, type: string) => new File(['x'], name, { type });

  it('shows a chip at the caret, then swaps in the image', async () => {
    const e = make('Before after');
    let finish!: (href: string) => void;
    uploadIntoEditor(e, [file('shot.png', 'image/png')], () => new Promise((r) => (finish = r)), { pos: 1 + 'Before '.length, onError: () => {} });
    expect(hasPendingUploads(e)).toBe(true);
    expect(e.getHTML()).toContain('Uploading shot.png…');
    finish('https://github.com/user-attachments/assets/1');
    await flush();
    expect(hasPendingUploads(e)).toBe(false);
    expect(getMarkdown(e)).toBe('Before ![shot](https://github.com/user-attachments/assets/1)after');
  });

  it('removes the chip and reports when the upload fails', async () => {
    const e = make('Text');
    const errors: string[] = [];
    uploadIntoEditor(e, [file('big.zip', 'application/zip')], () => Promise.reject(new Error('File is too big')), { onError: (m) => errors.push(m) });
    await flush();
    expect(hasPendingUploads(e)).toBe(false);
    expect(getMarkdown(e)).toBe('Text');
    expect(errors).toEqual(['File is too big']);
  });

  it('writes links for non-image files', () => {
    expect(attachmentMarkdown(file('log [1].txt', 'text/plain'), 'https://h/1')).toBe('[log 1.txt](https://h/1)');
    expect(attachmentMarkdown(file('demo.mp4', 'video/mp4'), 'https://h/2').trim()).toBe('https://h/2');
  });
});

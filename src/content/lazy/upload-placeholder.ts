import { Node } from '@tiptap/core';
import Image from '@tiptap/extension-image';

/**
 * While GitHub uploads a file it writes a placeholder into the textarea and later swaps it for
 * the real link. The React UI writes an HTML comment, `<!-- Uploading "a.png"... -->`; the
 * classic UI writes `![Uploading a.png…]()` (or `[Uploading a.zip…]()` for other files). The
 * swap only finds the placeholder if its text is still exactly the same, but the editor would
 * drop the comment (and the empty link) as soon as the person typed. This node holds the
 * placeholder, shows it as an "Uploading…" chip and writes it back character for character.
 */
const COMMENT_RE = /^<!--\s*Uploading\s+"?([^"]*?)"?\s*(?:\.\.\.|…)\s*-->$/;
const isUploadingText = (text: string | null | undefined) => /^Uploading .+/.test((text ?? '').trim());

const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The chip markup a placeholder comment becomes before the HTML is parsed, or null. */
export function placeholderHtml(raw: string): string | null {
  const m = COMMENT_RE.exec(raw.trim());
  return m ? `<span data-gip-upload="${escAttr(raw.trim())}" data-label="${escAttr(`Uploading ${m[1]}…`)}"></span>` : null;
}

interface MdToken {
  type: string;
  content: string;
  children: MdToken[] | null;
}

export const UploadPlaceholder = Node.create({
  name: 'uploadPlaceholder',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  // Ahead of Image and Link, which would otherwise take the classic placeholders.
  priority: 1100,

  addAttributes() {
    // raw: the exact placeholder text (comment form); otherwise it is rebuilt from label/image.
    return {
      label: { default: 'Uploading…' },
      image: { default: false },
      raw: { default: null },
      // Set on uploads this extension runs itself, to find the chip again when the upload lands.
      uid: { default: null, rendered: false },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-gip-upload]',
        getAttrs: (el) => ({ raw: (el as HTMLElement).dataset.gipUpload, label: (el as HTMLElement).dataset.label }),
      },
      {
        tag: 'img[src=""]',
        getAttrs: (el) => (isUploadingText((el as HTMLElement).getAttribute('alt')) ? { label: (el as HTMLElement).getAttribute('alt'), image: true } : false),
      },
      {
        tag: 'a[href=""]',
        getAttrs: (el) => (isUploadingText((el as HTMLElement).textContent) ? { label: (el as HTMLElement).textContent, image: false } : false),
      },
    ];
  },

  renderHTML({ node }) {
    return ['span', { class: 'gip-uploading', contenteditable: 'false', title: node.attrs.label }, node.attrs.label];
  },

  addStorage() {
    return {
      markdown: {
        serialize(state: { write(s: string): void }, node: { attrs: { label: string; image: boolean; raw: string | null } }) {
          const { raw, image, label } = node.attrs;
          state.write(raw ?? `${image ? '!' : ''}[${label}]()`);
        },
        parse: {
          // markdown-it keeps HTML comments as raw HTML, which the editor would discard:
          // turn upload-placeholder comments into an element this node parses.
          setup(md: { core: { ruler: { push(name: string, fn: (state: { tokens: MdToken[] }) => void): void } } }) {
            md.core.ruler.push('gip_upload_placeholder', (state) => {
              const visit = (tokens: MdToken[]) => {
                for (const t of tokens) {
                  if (t.type === 'html_block') {
                    const html = placeholderHtml(t.content);
                    if (html) t.content = `<p>${html}</p>\n`;
                  } else if (t.type === 'html_inline') {
                    const html = placeholderHtml(t.content);
                    if (html) t.content = html;
                  } else if (t.children) visit(t.children);
                }
              };
              visit(state.tokens);
            });
          },
        },
      },
    };
  },
});

/**
 * GitHub writes uploaded images as `<img width height alt src />` so HiDPI screenshots show at
 * their real size. Keep that form when it had a size, instead of rewriting it as `![alt](src)`.
 */
export const GitHubImage = Image.extend({
  addStorage() {
    return {
      markdown: {
        serialize(state: { write(s: string): void; esc(s: string): string }, node: { attrs: Record<string, string | null> }) {
          const { src, alt, title, width, height } = node.attrs;
          if (width || height) {
            const size = `${width ? ` width="${escAttr(String(width))}"` : ''}${height ? ` height="${escAttr(String(height))}"` : ''}`;
            state.write(`<img${size} alt="${escAttr(alt ?? '')}" src="${escAttr(src ?? '')}" />`);
            return;
          }
          const t = title ? ` "${title.replace(/"/g, '\\"')}"` : '';
          state.write(`![${state.esc(alt ?? '')}](${(src ?? '').replace(/[()]/g, '\\$&')}${t})`);
        },
        parse: {},
      },
    };
  },
});

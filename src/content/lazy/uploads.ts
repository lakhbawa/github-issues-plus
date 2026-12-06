/**
 * File attachments for our editors.
 *
 * - The new-comment and new-issue boxes hand files to GitHub's own (hidden) textarea, which
 *   uploads them and swaps its placeholder for the link (see composer.ts).
 * - The description and comment editors save through the REST API, so there is no GitHub
 *   textarea behind them: they upload the way GitHub's own editor does (same-origin requests
 *   with the signed-in session), via `uploadToGitHub`.
 *
 * Shared here: the paperclip button, the drop target and the upload itself.
 */
import type { Editor } from '@tiptap/core';
import type { IssueRef } from '../../lib/issue-context';
import { rpc } from '../../lib/messaging';
import { ICONS } from './icons';

/** Did this drag or paste carry files (rather than text, or a node being moved)? */
export function hasFiles(dt: DataTransfer | null | undefined): boolean {
  return !!dt && Array.from(dt.types).includes('Files');
}

/**
 * A paperclip button that opens the file picker. Returned as an element so both the plain-DOM
 * composer and the Preact editor can use it.
 */
export function attachButton(onFiles: (files: File[]) => void, opts: { className: string; label?: boolean }): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = 'gip-attach';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = opts.className;
  btn.title = 'Attach files (or paste / drop them in)';
  btn.setAttribute('aria-label', 'Attach files');
  btn.innerHTML = `<svg class="gip-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">${ICONS.paperclip}</svg>${opts.label ? '<span>Attach files</span>' : ''}`;
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.hidden = true;
  input.tabIndex = -1;
  // Keep the editor's selection: the upload goes where the caret was.
  btn.addEventListener('mousedown', (e) => e.preventDefault());
  btn.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (files.length) onFiles(files);
  });
  wrap.append(btn, input);
  return wrap;
}

/**
 * Makes `el` a drop target for files: highlights while files are dragged over it and hands
 * them to `onFiles` (with the drop point). Drops the editor itself handled are left alone.
 * File drags and pastes never bubble past `el`, so GitHub's own drop zones around it don't
 * upload the same file a second time.
 */
export function fileDropTarget(el: HTMLElement, onFiles: (files: File[], at: { x: number; y: number }) => void): () => void {
  let depth = 0;
  const set = (on: boolean) => el.classList.toggle('is-dragover', on);
  const onEnter = (e: DragEvent) => {
    if (!hasFiles(e.dataTransfer)) return;
    depth++;
    set(true);
  };
  const onOver = (e: DragEvent) => {
    if (!hasFiles(e.dataTransfer)) return;
    e.preventDefault(); // allow dropping anywhere in the box, footer included
    e.dataTransfer!.dropEffect = 'copy';
    e.stopPropagation();
  };
  const onLeave = (e: DragEvent) => {
    if (!hasFiles(e.dataTransfer)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) set(false);
  };
  const onDrop = (e: DragEvent) => {
    depth = 0;
    set(false);
    if (!hasFiles(e.dataTransfer)) return;
    e.stopPropagation();
    if (e.defaultPrevented) return; // the editor took it
    e.preventDefault();
    const files = Array.from(e.dataTransfer!.files);
    if (files.length) onFiles(files, { x: e.clientX, y: e.clientY });
  };
  const onPaste = (e: ClipboardEvent) => {
    if (e.clipboardData?.files.length) e.stopPropagation();
  };
  el.addEventListener('dragenter', onEnter);
  el.addEventListener('dragover', onOver);
  el.addEventListener('dragleave', onLeave);
  el.addEventListener('drop', onDrop);
  el.addEventListener('paste', onPaste);
  return () => {
    el.removeEventListener('dragenter', onEnter);
    el.removeEventListener('dragover', onOver);
    el.removeEventListener('dragleave', onLeave);
    el.removeEventListener('drop', onDrop);
    el.removeEventListener('paste', onPaste);
  };
}

// ---------- uploading (description and comment editors) ----------

const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? '';

const repoIds = new Map<string, Promise<number>>();
function repositoryId(ref: IssueRef): Promise<number> {
  const nwo = `${ref.owner}/${ref.repo}`;
  const onPage = meta('octolytics-dimension-repository_id');
  if (onPage && meta('octolytics-dimension-repository_nwo').toLowerCase() === nwo.toLowerCase()) return Promise.resolve(Number(onPage));
  let id = repoIds.get(nwo);
  if (!id) {
    id = rpc({ type: 'getRepoId', ref });
    id.catch(() => repoIds.delete(nwo));
    repoIds.set(nwo, id);
  }
  return id;
}

function githubHeaders(): Record<string, string> {
  const h: Record<string, string> = { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'GitHub-Verified-Fetch': 'true' };
  const nonce = meta('fetch-nonce');
  const release = meta('release');
  if (nonce) h['X-Fetch-Nonce'] = nonce;
  if (release) h['X-GitHub-Client-Version'] = release;
  return h;
}

interface Policy {
  upload_url: string;
  header?: Record<string, string>;
  form: Record<string, string>;
  same_origin?: boolean;
  asset: { href: string; name: string };
  asset_upload_url: string;
  upload_authenticity_token: string;
}

async function failure(res: Response, fallback: string): Promise<Error> {
  try {
    const j = (await res.json()) as { errors?: { message?: string }[] | string; message?: string };
    const msg = Array.isArray(j.errors) ? j.errors.map((e) => e.message).filter(Boolean).join(', ') : j.errors || j.message;
    if (msg) return new Error(String(msg));
  } catch {
    /* not JSON */
  }
  if (res.status === 401 || res.status === 403) return new Error('GitHub refused the upload. Are you signed in to github.com?');
  return new Error(`${fallback} (HTTP ${res.status})`);
}

/** Uploads a file the way GitHub's editor does and returns its link (a user-attachments URL). */
export async function uploadToGitHub(file: File, ref: IssueRef): Promise<string> {
  const repoId = await repositoryId(ref);
  const pf = new FormData();
  pf.append('repository_id', String(repoId));
  pf.append('name', file.name);
  pf.append('size', String(file.size));
  pf.append('content_type', file.type || 'application/octet-stream');
  const pr = await fetch(`${location.origin}/upload/policies/assets`, { method: 'POST', body: pf, headers: githubHeaders(), credentials: 'same-origin' });
  if (!pr.ok) throw await failure(pr, `Could not upload ${file.name}`);
  const policy = (await pr.json()) as Policy;

  const sf = new FormData();
  for (const [k, v] of Object.entries(policy.form)) sf.append(k, v);
  sf.append('file', file);
  const sr = await fetch(policy.upload_url, {
    method: 'POST',
    body: sf,
    headers: policy.header ?? {},
    credentials: policy.same_origin ? 'include' : 'omit',
  });
  if (!sr.ok) throw new Error(`Could not upload ${file.name} (HTTP ${sr.status})`);

  const cf = new FormData();
  cf.append('authenticity_token', policy.upload_authenticity_token);
  const cr = await fetch(new URL(policy.asset_upload_url, location.origin).href, { method: 'PUT', body: cf, headers: githubHeaders(), credentials: 'same-origin' });
  if (!cr.ok) throw await failure(cr, `Could not finish uploading ${file.name}`);
  return policy.asset.href;
}

/** Markdown for an uploaded file, as GitHub writes it: an image, a bare video link, or a link. */
export function attachmentMarkdown(file: File, href: string): string {
  const alt = file.name.replace(/\.[^.]+$/, '').replace(/[[\]]/g, '');
  if (file.type.startsWith('image/')) return `![${alt}](${href})`;
  if (file.type.startsWith('video/')) return `\n\n${href}\n\n`;
  return `[${file.name.replace(/[[\]]/g, '')}](${href})`;
}

let seq = 0;

/**
 * Uploads `files` into a Tiptap editor: an "Uploading…" chip appears at `pos` (default: the
 * caret) for each file right away and is replaced by the file's markdown when it lands.
 */
export function uploadIntoEditor(editor: Editor, files: File[], upload: (f: File) => Promise<string>, opts: { pos?: number; onError(msg: string): void }) {
  let pos = opts.pos ?? editor.state.selection.to;
  for (const file of files) {
    const uid = `gip-up-${++seq}`;
    const node = editor.schema.nodes.uploadPlaceholder.create({ label: `Uploading ${file.name}…`, image: file.type.startsWith('image/'), uid });
    editor.view.dispatch(editor.state.tr.insert(pos, node));
    pos += node.nodeSize;
    upload(file).then(
      (href) => replacePlaceholder(editor, uid, attachmentMarkdown(file, href)),
      (e) => {
        replacePlaceholder(editor, uid, null);
        opts.onError(e instanceof Error ? e.message : String(e));
      },
    );
  }
  editor.commands.setTextSelection(pos);
  editor.commands.focus();
}

function replacePlaceholder(editor: Editor, uid: string, markdown: string | null) {
  if (editor.isDestroyed) return;
  let at = -1;
  editor.state.doc.descendants((n, p) => {
    if (at < 0 && n.type.name === 'uploadPlaceholder' && n.attrs.uid === uid) at = p;
    return at < 0;
  });
  if (at < 0) return; // the person deleted the chip: drop the result
  const range = { from: at, to: at + 1 };
  if (markdown === null) editor.chain().deleteRange(range).run();
  else editor.chain().insertContentAt(range, markdown.trim(), { updateSelection: false }).run();
}

/** Whether the editor still shows uploads in progress (saving now would save placeholders). */
export function hasPendingUploads(editor: Editor): boolean {
  let found = false;
  editor.state.doc.descendants((n) => {
    if (n.type.name === 'uploadPlaceholder') found = true;
    return !found;
  });
  return found;
}

/**
 * Line-level GFM task list helpers. They work on the raw markdown so that toggling a box
 * changes exactly one character and leaves the rest of the issue body untouched.
 */

export interface TaskLine {
  /** Index of the line in the body (split on \n). */
  line: number;
  checked: boolean;
  text: string;
  indent: number;
}

// A task item: optional indent (or blockquote markers), a list marker, then [ ], [x] or [X].
const TASK_RE = /^((?:[ \t]*>)*[ \t]*(?:[-*+]|\d+[.)])[ \t]+)\[([ xX])\](?=[ \t]|$)(.*)$/;
const FENCE_RE = /^[ \t]*(`{3,}|~{3,})/;

/** Finds every task line, skipping fenced code blocks. */
export function findTasks(markdown: string): TaskLine[] {
  const lines = markdown.split('\n');
  const tasks: TaskLine[] = [];
  let fence: string | null = null;
  lines.forEach((raw, i) => {
    const line = raw.replace(/\r$/, '');
    const f = FENCE_RE.exec(line);
    if (f) {
      const marker = f[1];
      if (fence === null) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      return;
    }
    if (fence !== null) return;
    const m = TASK_RE.exec(line);
    if (m) {
      tasks.push({
        line: i,
        checked: m[2] !== ' ',
        text: m[3].trim(),
        indent: m[1].length - m[1].trimStart().length,
      });
    }
  });
  return tasks;
}

/** Sets the checked state of the Nth task (0-based, in document order). Returns null if there is no such task. */
export function setTaskChecked(markdown: string, index: number, checked: boolean): string | null {
  const task = findTasks(markdown)[index];
  if (!task) return null;
  const lines = markdown.split('\n');
  lines[task.line] = lines[task.line].replace(TASK_RE, (_all, prefix: string, _mark: string, rest: string) => {
    return `${prefix}[${checked ? 'x' : ' '}]${rest}`;
  });
  return lines.join('\n');
}

export function taskProgress(markdown: string): { done: number; total: number } {
  const tasks = findTasks(markdown);
  return { done: tasks.filter((t) => t.checked).length, total: tasks.length };
}

/**
 * Turns pasted plain text into checklist item texts: one per non-empty line, with any
 * leading list or checkbox marker removed.
 */
export function linesToChecklistItems(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)])?\s*(?:\[[ xX]?\]\s*)?/, '').trim())
    .filter((l) => l.length > 0);
}

/** Normalizes markdown for "did anything really change" comparisons. */
export function normalizeMarkdown(md: string): string {
  return md
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * True when two markdown strings render the same, ignoring syntax choices the visual editor
 * normalizes: `*`/`+` bullets (written as `-`) and `***`/`___` rules (written as `---`).
 * Fenced code is compared verbatim. Used only to decide whether to warn that the editor
 * can't show a body exactly; never to decide what to save.
 */
export function sameMarkdownRendering(a: string, b: string): boolean {
  const canon = (md: string) => {
    let fence: string | null = null;
    return normalizeMarkdown(md)
      .split('\n')
      .map((line) => {
        const f = /^\s*(```+|~~~+)/.exec(line);
        if (f) {
          if (fence === null) fence = f[1][0];
          else if (f[1][0] === fence) fence = null;
          return line;
        }
        if (fence !== null) return line;
        if (/^\s{0,3}([*_])(\s*\1){2,}\s*$/.test(line)) return '---';
        return line.replace(/^(\s*)[*+](\s+)/, '$1-$2');
      })
      .join('\n');
  };
  return canon(a) === canon(b);
}

import type { Editor, Extensions } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { Markdown } from 'tiptap-markdown';
import { GitHubBulletList, GitHubHardBreak, GitHubTaskList, SplitMixedLists, TightTaskLists } from './markdown-fidelity';
import { ChecklistBoost } from './checklist-extension';
import { GitHubImage, UploadPlaceholder } from './upload-placeholder';

/** The Tiptap setup shared by the body editor and the new-comment box. */
export function buildExtensions(placeholder: string): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      link: { openOnClick: false, autolink: true },
      hardBreak: false,
      bulletList: false,
    }),
    GitHubBulletList,
    GitHubTaskList,
    TaskItem.configure({ nested: true }),
    GitHubImage.configure({ inline: true }),
    UploadPlaceholder,
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    Placeholder.configure({ placeholder }),
    Markdown.configure({
      html: true,
      tightLists: true,
      bulletListMarker: '-',
      linkify: false,
      breaks: true,
      transformPastedText: true,
      transformCopiedText: true,
    }),
    ChecklistBoost,
    GitHubHardBreak,
    TightTaskLists,
    SplitMixedLists,
  ];
}

/** Markdown for any document of this editor's schema (not only its current one). */
export function serializeMarkdown(editor: Editor, doc: PMNode): string {
  return (editor.storage as unknown as { markdown: { serializer: { serialize(d: PMNode): string } } }).markdown.serializer.serialize(doc);
}

export function getMarkdown(editor: Editor): string {
  return (editor.storage as unknown as { markdown: { getMarkdown(): string } }).markdown.getMarkdown();
}

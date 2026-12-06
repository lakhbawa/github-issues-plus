// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { resolveTarget, taskCheckboxes } from '../../src/content/dom';

const bodies = () => Array.from(document.querySelectorAll<HTMLElement>('.markdown-body'));

describe('resolveTarget — classic UI', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <div class="js-discussion">
        <div class="timeline-comment-group" id="issue-555">
          <div class="comment-body markdown-body"><p>Description</p></div>
        </div>
        <div class="timeline-comment-group" id="issuecomment-1001">
          <div class="comment-body markdown-body"><p>First comment</p></div>
        </div>
      </div>
      <form><div class="markdown-body js-preview-body">preview</div></form>`;
  });

  it('maps the description, comments and skips previews', () => {
    expect(bodies().map(resolveTarget)).toEqual([{ kind: 'issue' }, { kind: 'comment', id: 1001 }, null]);
  });
});

describe('resolveTarget — React UI', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <div data-testid="issue-viewer-issue-container">
        <div data-testid="issue-body"><div class="markdown-body"><p>Description</p></div></div>
      </div>
      <div class="timeline">
        <div class="comment">
          <header><a href="/acme/app/issues/1#issuecomment-2002">2 days ago</a></header>
          <div><div class="markdown-body"><p>One</p></div></div>
        </div>
        <div class="comment">
          <header><a href="https://github.com/acme/app/issues/1#issuecomment-2003">1 day ago</a></header>
          <div><div class="markdown-body"><p>Two</p></div></div>
        </div>
      </div>`;
  });

  it('finds each comment by its permalink without mixing them up', () => {
    expect(bodies().map(resolveTarget)).toEqual([
      { kind: 'issue' },
      { kind: 'comment', id: 2002 },
      { kind: 'comment', id: 2003 },
    ]);
  });
});

describe('taskCheckboxes', () => {
  it('returns only the boxes of this body', () => {
    document.body.innerHTML = `
      <div class="markdown-body" id="a">
        <ul><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox"> one</li></ul>
        <div class="markdown-body"><input type="checkbox" class="task-list-item-checkbox"></div>
      </div>`;
    expect(taskCheckboxes(document.getElementById('a')!)).toHaveLength(1);
  });
});

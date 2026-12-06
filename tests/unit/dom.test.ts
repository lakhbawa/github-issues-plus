// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { allTaskCheckboxes, commentIdFromNodeId, resolveTarget, taskCheckboxes } from '../../src/content/dom';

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

describe('resolveTarget — React UI with nested safe-html wrappers (2026 markup)', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <div data-testid="issue-viewer-issue-container">
        <div data-testid="issue-body"><div id="issue-body-viewer" data-testid="issue-body-viewer">
          <div data-testid="markdown-body" class="markdown-body"><div class="markdown-body safe-html-box__x"><p>Description</p></div></div>
        </div></div>
      </div>
      <ol data-testid="issue-timeline-container">
        <li><div data-testid="timeline-row-border-IC_kwDOEdHkZ88AAAABvFQC6A">
          <div data-testid="comment-header-left-side-items"><a href="https://github.com/o/r/issues/1#issuecomment-7454589672">now</a></div>
          <div data-testid="comment-viewer-outer-box-IC_kwDOEdHkZ88AAAABvFQC6A"><div class="Body">
            <div data-testid="markdown-body" class="markdown-body"><div class="markdown-body safe-html-box__x">
              <ul><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox"> a</li></ul>
            </div></div>
          </div></div>
        </div></li>
        <li><div data-testid="comment-viewer-outer-box-IC_kwDOEdHkZ88AAAABvFQC6Q"><div class="Body">
          <div data-testid="markdown-body" class="markdown-body"><div class="markdown-body safe-html-box__x"><p>No permalink</p></div></div>
        </div></div></li>
      </ol>`;
  });

  it('maps outer bodies and skips the inner wrappers', () => {
    expect(bodies().map(resolveTarget)).toEqual([
      { kind: 'issue' },
      null,
      { kind: 'comment', id: 7454589672 },
      null,
      { kind: 'comment', id: 7454589673 },
      null,
    ]);
  });

  it('counts checkboxes inside the safe-html wrapper as the body’s own', () => {
    expect(taskCheckboxes(bodies()[2])).toHaveLength(1);
  });
});

describe('commentIdFromNodeId', () => {
  it('decodes new-style issue comment node ids', () => {
    expect(commentIdFromNodeId('IC_kwDOEdHkZ88AAAABvFQC6A')).toBe(7454589672);
    expect(commentIdFromNodeId('I_kwDOEdHkZ88AAAAB')).toBeNull();
    expect(commentIdFromNodeId('IC_garbage!!')).toBeNull();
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

describe('allTaskCheckboxes', () => {
  it("also counts GitHub's interactive React checklists (but leaves ticking them to GitHub)", () => {
    document.body.innerHTML = `
      <div class="markdown-body" id="a">
        <div class="position-relative task-list-item__j0Lg7R"><div class="task-list-item__iTV0FK"><div><div class="checkbox-items__1mMWFk">
          <input type="checkbox" class="taskStatusCheckbox__AyPDy9 prc-Checkbox-Input-lWIkv" checked> one
        </div></div></div></div>
        <div class="position-relative task-list-item__j0Lg7R"><div class="task-list-item__iTV0FK"><div><div class="checkbox-items__1mMWFk">
          <input type="checkbox" class="taskStatusCheckbox__AyPDy9 prc-Checkbox-Input-lWIkv"> two
        </div></div></div></div>
      </div>`;
    const body = document.getElementById('a')!;
    expect(allTaskCheckboxes(body).map((b) => b.checked)).toEqual([true, false]);
    expect(taskCheckboxes(body)).toHaveLength(0);
  });
});

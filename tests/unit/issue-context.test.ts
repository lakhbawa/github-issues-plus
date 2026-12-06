import { describe, expect, it } from 'vitest';
import { parseIssueRef } from '../../src/lib/issue-context';

describe('parseIssueRef', () => {
  it('parses issue URLs and paths', () => {
    expect(parseIssueRef('https://github.com/acme/app/issues/42')).toEqual({ owner: 'acme', repo: 'app', number: 42 });
    expect(parseIssueRef('/acme/app/issues/7/')).toEqual({ owner: 'acme', repo: 'app', number: 7 });
    expect(parseIssueRef('https://github.com/acme/app/issues/42#issuecomment-1')).toEqual({ owner: 'acme', repo: 'app', number: 42 });
  });

  it('ignores other pages', () => {
    expect(parseIssueRef('https://github.com/acme/app/issues')).toBeNull();
    expect(parseIssueRef('https://github.com/acme/app/pull/3')).toBeNull();
    expect(parseIssueRef('https://github.com/acme/app/issues/new')).toBeNull();
  });
});

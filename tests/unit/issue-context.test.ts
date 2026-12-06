import { describe, expect, it } from 'vitest';
import { parseIssueRef } from '../../src/lib/issue-context';

describe('parseIssueRef', () => {
  it('parses issue URLs and paths', () => {
    expect(parseIssueRef('https://github.com/acme/app/issues/42')).toEqual({ owner: 'acme', repo: 'app', number: 42 });
    expect(parseIssueRef('/acme/app/issues/7/')).toEqual({ owner: 'acme', repo: 'app', number: 7 });
    expect(parseIssueRef('https://github.com/acme/app/issues/42#issuecomment-1')).toEqual({ owner: 'acme', repo: 'app', number: 42 });
  });

  it('parses the issue open in a Projects side panel', () => {
    expect(
      parseIssueRef('https://github.com/users/lakhbawa/projects/7/views/1?pane=issue&itemId=231658179&issue=lakhbawa%7Ccastkro%7C232'),
    ).toEqual({ owner: 'lakhbawa', repo: 'castkro', number: 232 });
    expect(parseIssueRef('https://github.com/orgs/acme/projects/3?pane=issue&issue=acme|app|9')).toEqual({ owner: 'acme', repo: 'app', number: 9 });
    expect(parseIssueRef('https://github.com/users/acme/projects/7/views/1')).toBeNull();
    expect(parseIssueRef('https://github.com/users/acme/projects/7?issue=acme|app|abc')).toBeNull();
  });

  it('ignores other pages', () => {
    expect(parseIssueRef('https://github.com/acme/app/issues')).toBeNull();
    expect(parseIssueRef('https://github.com/acme/app/pull/3')).toBeNull();
    expect(parseIssueRef('https://github.com/acme/app/issues/new')).toBeNull();
  });
});

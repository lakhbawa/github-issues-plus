import { describe, expect, it } from 'vitest';
import { activeWho, buildInboxQuery, parseInboxQuery } from '../../src/content/lazy/inbox-filters';

describe('inbox filter query', () => {
  it('splits a query into read state, reasons, type, repo and the rest', () => {
    const q = parseInboxQuery('is:unread reason:assign reason:mention is:issue-or-pull-request repo:a/b flaky');
    expect(q).toEqual({ read: 'unread', reasons: ['assign', 'mention'], type: 'issue-or-pull-request', repo: 'a/b', rest: ['flaky'] });
  });
  it('round-trips and lets one group change without touching the others', () => {
    const q = parseInboxQuery('is:unread repo:a/b');
    expect(buildInboxQuery({ ...q, reasons: ['review-requested'] })).toBe('is:unread reason:review-requested repo:a/b');
    expect(buildInboxQuery({ ...q, read: null, repo: null })).toBe('');
  });
  it('recognises the "About you" chip from its reasons, in any order', () => {
    expect(activeWho(parseInboxQuery('reason:mention reason:assign reason:team-mention reason:review-requested'))).toBe('forme');
    expect(activeWho(parseInboxQuery('reason:team-mention reason:mention'))).toBe('mention');
    expect(activeWho(parseInboxQuery('reason:comment'))).toBeNull();
    expect(activeWho(parseInboxQuery('is:unread'))).toBeNull();
  });
});

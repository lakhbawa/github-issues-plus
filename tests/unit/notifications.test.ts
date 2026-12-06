import { describe, expect, it } from 'vitest';
import {
  classify,
  counts,
  dayGroup,
  htmlUrl,
  mergeHistory,
  mergeUnread,
  prune,
  snippetOf,
  stateOf,
  type NotifItem,
  type NotifPrefs,
  type Thread,
} from '../../src/lib/notifications';

const prefs = (over: Partial<NotifPrefs> = {}): NotifPrefs => ({
  direct: { assigned: true, mentions: true, owned: true, replies: true },
  showCI: false,
  hideBots: true,
  mutedRepos: [],
  ...over,
});
const item = (over: Partial<NotifItem> = {}): NotifItem => ({
  id: '1',
  unread: true,
  reason: 'mention',
  updatedAt: '2026-12-06T10:00:00Z',
  title: 'Bug',
  type: 'Issue',
  repo: 'acme/app',
  repoUrl: 'https://github.com/acme/app',
  apiUrl: 'https://api.github.com/repos/acme/app/issues/12',
  commentUrl: null,
  ...over,
});
const thread = (id: string, updated: string, unread = true): Thread => ({
  id,
  unread,
  reason: 'mention',
  updated_at: updated,
  subject: { title: `T${id}`, url: `https://api.github.com/repos/acme/app/issues/${id}`, latest_comment_url: null, type: 'Issue' },
  repository: { full_name: 'acme/app', html_url: 'https://github.com/acme/app' },
});

describe('classify', () => {
  it.each([
    ['assign', 'direct'],
    ['review_requested', 'direct'],
    ['approval_requested', 'direct'],
    ['mention', 'direct'],
    ['team_mention', 'direct'],
    ['author', 'direct'],
    ['state_change', 'direct'],
    ['comment', 'direct'],
    ['security_alert', 'direct'],
    ['invitation', 'direct'],
    ['subscribed', 'watching'],
    ['manual', 'watching'],
    ['something_new', 'watching'],
    ['ci_activity', 'hidden'],
  ])('%s → %s', (reason, bucket) => {
    expect(classify(item({ reason }), prefs())).toBe(bucket);
  });

  it('a switched-off category moves to Watching, not away', () => {
    const p = prefs({ direct: { assigned: true, mentions: false, owned: true, replies: false } });
    expect(classify(item({ reason: 'mention' }), p)).toBe('watching');
    expect(classify(item({ reason: 'comment' }), p)).toBe('watching');
    expect(classify(item({ reason: 'assign' }), p)).toBe('direct');
    expect(classify(item({ reason: 'security_alert' }), prefs({ direct: { assigned: false, mentions: false, owned: false, replies: false } }))).toBe('direct');
  });

  it('CI is hidden unless shown, and then only Watching', () => {
    expect(classify(item({ reason: 'subscribed', type: 'CheckSuite' }), prefs())).toBe('hidden');
    expect(classify(item({ reason: 'ci_activity' }), prefs({ showCI: true }))).toBe('watching');
  });

  it('bots and muted repos are hidden', () => {
    expect(classify(item({ reason: 'comment', actor: 'dependabot[bot]' }), prefs())).toBe('hidden');
    expect(classify(item({ reason: 'subscribed', actor: 'dependabot[bot]' }), prefs())).toBe('hidden');
    expect(classify(item({ reason: 'comment', actor: 'dependabot[bot]' }), prefs({ hideBots: false }))).toBe('direct');
    // A bot assigning or @mentioning you still counts.
    expect(classify(item({ reason: 'mention', actor: 'github-actions[bot]' }), prefs())).toBe('direct');
    expect(classify(item({ reason: 'assign', actor: 'triage[bot]' }), prefs())).toBe('direct');
    expect(classify(item(), prefs({ mutedRepos: ['ACME/app'] }))).toBe('hidden');
  });

  it('counts only unread, per bucket', () => {
    const items = [item(), item({ id: '2', unread: false }), item({ id: '3', reason: 'subscribed' }), item({ id: '4', reason: 'ci_activity' })];
    expect(counts(items, prefs())).toEqual({ direct: 1, watching: 1 });
  });
});

describe('htmlUrl', () => {
  it('maps issues, PRs and comment anchors', () => {
    expect(htmlUrl(item())).toBe('https://github.com/acme/app/issues/12');
    expect(htmlUrl(item({ commentUrl: 'https://api.github.com/repos/acme/app/issues/comments/99' }))).toBe(
      'https://github.com/acme/app/issues/12#issuecomment-99',
    );
    const pr = { apiUrl: 'https://api.github.com/repos/acme/app/pulls/7', type: 'PullRequest' };
    expect(htmlUrl(item(pr))).toBe('https://github.com/acme/app/pull/7');
    expect(htmlUrl(item({ ...pr, commentUrl: 'https://api.github.com/repos/acme/app/pulls/comments/5' }))).toBe(
      'https://github.com/acme/app/pull/7#discussion_r5',
    );
  });

  it('falls back sensibly for releases, commits, discussions and CI', () => {
    expect(htmlUrl(item({ type: 'Release', apiUrl: 'https://api.github.com/repos/acme/app/releases/3' }))).toBe('https://github.com/acme/app/releases');
    expect(htmlUrl(item({ type: 'Commit', apiUrl: 'https://api.github.com/repos/acme/app/commits/abc' }))).toBe('https://github.com/acme/app/commit/abc');
    expect(htmlUrl(item({ type: 'Discussion', apiUrl: null }))).toBe('https://github.com/acme/app/discussions');
    expect(htmlUrl(item({ type: 'CheckSuite', apiUrl: null }))).toBe('https://github.com/acme/app/actions');
  });
});

describe('cache merge', () => {
  it('adds and updates threads, keeping enrichment only while unchanged', () => {
    const cache = [item({ id: '1', updatedAt: '2026-12-06T10:00:00Z', actor: 'alice', enrichedFor: '2026-12-06T10:00:00Z' })];
    const same = mergeUnread(cache, [thread('1', '2026-12-06T10:00:00Z')], true);
    expect(same[0].actor).toBe('alice');
    const changed = mergeUnread(cache, [thread('1', '2026-12-06T11:00:00Z'), thread('2', '2026-12-06T09:00:00Z')], true);
    expect(changed.map((i) => i.id)).toEqual(['1', '2']);
    expect(changed[0].actor).toBeUndefined();
  });

  it('marks threads read elsewhere as read, but only from a complete list', () => {
    const cache = [item({ id: '1' }), item({ id: '2' })];
    expect(mergeUnread(cache, [thread('1', '2026-12-06T10:00:00Z')], true).find((i) => i.id === '2')?.unread).toBe(false);
    expect(mergeUnread(cache, [thread('1', '2026-12-06T10:00:00Z')], false).find((i) => i.id === '2')?.unread).toBe(true);
  });

  it('pruning drops CI and read threads before unread ones about you', () => {
    const ci = Array.from({ length: 5 }, (_, n) => item({ id: `ci${n}`, reason: 'ci_activity', updatedAt: `2026-12-06T1${n}:00:00Z` }));
    const old = item({ id: 'mine', reason: 'mention', updatedAt: '2026-11-01T00:00:00Z' });
    const read = item({ id: 'read', unread: false, updatedAt: '2026-12-06T09:00:00Z' });
    const out = prune([...ci, old, read], 3);
    expect(out.map((i) => i.id)).toContain('mine');
    expect(out).toHaveLength(3);
  });

  it('history adds read threads without overwriting known ones', () => {
    const out = mergeHistory([item({ id: '1' })], [thread('1', '2026-12-01T00:00:00Z', false), thread('9', '2026-12-01T00:00:00Z', false)]);
    expect(out.find((i) => i.id === '1')?.unread).toBe(true);
    expect(out.find((i) => i.id === '9')?.unread).toBe(false);
  });
});

describe('helpers', () => {
  it('state of issues and PRs', () => {
    expect(stateOf('PullRequest', { state: 'closed', merged_at: '2026-01-01' })).toBe('merged');
    expect(stateOf('PullRequest', { state: 'open', draft: true })).toBe('draft');
    expect(stateOf('Issue', { state: 'closed', state_reason: 'not_planned' })).toBe('not_planned');
    expect(stateOf('Issue', { state: 'closed', state_reason: 'completed' })).toBe('completed');
  });

  it('snippet strips markdown noise', () => {
    expect(snippetOf('> quoted\n\n**Looks good**, see [docs](http://x)\n```js\ncode\n```')).toBe('Looks good, see docs');
  });

  it('day groups', () => {
    const now = new Date('2026-12-06T15:00:00');
    expect(dayGroup('2026-12-06T09:00:00', now)).toBe('Today');
    expect(dayGroup('2026-12-05T09:00:00', now)).toBe('Yesterday');
    expect(dayGroup('2026-12-01T09:00:00', now)).toBe('Earlier');
  });
});

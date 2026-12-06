import { describe, expect, it } from 'vitest';
import { mergeEntries, parseQuery, repoFromUrl, search, toEntry, type IndexEntry } from '../../src/lib/issue-search';

const recent = new Date().toISOString();
const old = '2024-01-01T00:00:00Z';
const castkro: IndexEntry[] = [
  { n: 232, t: '[CK-105] Application in My Application manager does not show up sometimes', s: 'o', u: recent, l: ['bug', 'jira-import'] },
  { n: 233, t: '[CK-106] Relevant Job Suggestions should show up in My Application manager', s: 'o', u: recent },
  { n: 23, t: 'Login page crashes on Safari', s: 'c', u: old },
  { n: 2301, t: 'Upgrade Laravel', s: 'o', u: old },
  { n: 1370, t: 'Chat conversation lookup N+1s on chat_conversations', s: 'o', u: recent, l: ['Should have'] },
  { n: 900, t: 'Add dark mode', s: 'm', p: 1, u: old },
];
const utility: IndexEntry[] = [
  { n: 232, t: 'Meter readings import fails', s: 'o', u: recent },
  { n: 3117, t: 'Security: harden the Terraform CI', s: 'o', u: recent },
];
const idx = [
  { repo: 'lakhbawa/castkro', items: castkro },
  { repo: 'utilityos/utilityos', items: utility },
];
const ids = (q: string, pref: string[] = []) => search(idx, q, pref).map((r) => `${r.repo.split('/')[1]}#${r.n}`);

describe('parseQuery', () => {
  it('reads numbers and repo refs', () => {
    expect(parseQuery('232')).toMatchObject({ number: 232, numberOnly: true, words: [] });
    expect(parseQuery('#232')).toMatchObject({ number: 232, numberOnly: true });
    expect(parseQuery('castkro#232')).toMatchObject({ repo: 'castkro', number: 232 });
    expect(parseQuery('lakhbawa/castkro#232')).toMatchObject({ repo: 'lakhbawa/castkro', number: 232 });
    expect(parseQuery('application manager')).toMatchObject({ words: ['application', 'manager'], numberOnly: false });
  });
});

describe('search', () => {
  it('a number puts the exact issue first, current repo before others', () => {
    expect(ids('232', ['lakhbawa/castkro']).slice(0, 2)).toEqual(['castkro#232', 'utilityos#232']);
    expect(ids('#232', ['utilityos/utilityos'])[0]).toBe('utilityos#232');
  });

  it('a short number also lists numbers starting with it, after the exact one', () => {
    const r = ids('23', ['lakhbawa/castkro']);
    expect(r[0]).toBe('castkro#23');
    expect(r).toEqual(expect.arrayContaining(['castkro#232', 'castkro#233', 'castkro#2301']));
  });

  it('repo#number is exact', () => {
    expect(ids('utilityos#232')).toEqual(['utilityos#232']);
  });

  it('matches title words by prefix, in any order', () => {
    expect(ids('applic manag')).toEqual(expect.arrayContaining(['castkro#232', 'castkro#233']));
    expect(ids('manager application')[0]).toMatch(/castkro#23[23]/);
    expect(ids('terraform')).toEqual(['utilityos#3117']);
  });

  it('forgives a typo', () => {
    expect(ids('aplication')).toContain('castkro#232');
    expect(ids('converstion lookup')).toEqual(['castkro#1370']);
    expect(ids('aplicaton manger')).toEqual(expect.arrayContaining(['castkro#232', 'castkro#233']));
    expect(ids('dakr')).toEqual([]); // short words must match exactly or by prefix
  });

  it('the exact phrase ranks first', () => {
    expect(ids('does not show up')[0]).toBe('castkro#232');
  });

  it('matches labels and ticket keys', () => {
    expect(ids('ck-105')[0]).toBe('castkro#232');
    expect(ids('jira')).toContain('castkro#232');
  });

  it('every word has to match', () => {
    expect(ids('application terraform')).toEqual([]);
  });
});

describe('index helpers', () => {
  it('toEntry maps states for issues and PRs', () => {
    expect(toEntry({ number: 1, title: 'a', state: 'closed', state_reason: 'not_planned', updated_at: old }).s).toBe('x');
    expect(toEntry({ number: 2, title: 'b', state: 'closed', updated_at: old, pull_request: { merged_at: old } })).toMatchObject({ s: 'm', p: 1 });
    expect(toEntry({ number: 3, title: 'c', state: 'open', draft: true, updated_at: old, pull_request: {}, labels: [{ name: 'bug' }] })).toMatchObject({ s: 'd', l: ['bug'] });
  });

  it('mergeEntries replaces updated issues', () => {
    const out = mergeEntries([{ n: 1, t: 'old', s: 'o', u: old }], [{ n: 1, t: 'new', s: 'c', u: recent }, { n: 2, t: 'x', s: 'o', u: recent }]);
    expect(out.map((e) => e.t)).toEqual(['x', 'new']);
  });

  it('repoFromUrl', () => {
    expect(repoFromUrl('https://github.com/lakhbawa/castkro/issues')).toBe('lakhbawa/castkro');
    expect(repoFromUrl('https://github.com/users/lakhbawa/projects/7')).toBeNull();
    expect(repoFromUrl('https://github.com/notifications?query=x')).toBeNull();
  });
});

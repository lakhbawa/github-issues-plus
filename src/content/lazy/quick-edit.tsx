/** Lazy chunk: one keyboard-friendly popover for labels, assignees and milestone. */
import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { IssueRef } from '../../lib/issue-context';
import type { Issue } from '../../lib/github-api';
import { friendlyError, rpc, type RepoOptions } from '../../lib/messaging';
import { injectStyle, toast } from '../ui';

const CSS = `
.gip-qe{position:fixed;z-index:2147483000;width:320px;max-height:min(520px,80vh);display:flex;flex-direction:column;border-radius:12px;border:1px solid var(--borderColor-default,#d0d7de);background:var(--overlay-bgColor,var(--bgColor-default,#fff));color:var(--fgColor-default,#1f2328);box-shadow:0 8px 24px rgba(140,149,159,.35);font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.gip-qe-search{margin:8px;padding:6px 10px;border-radius:6px;border:1px solid var(--borderColor-default,#d0d7de);background:var(--bgColor-default,#fff);color:inherit;font:inherit;outline:none}
.gip-qe-search:focus{border-color:var(--borderColor-accent-emphasis,#0969da);box-shadow:0 0 0 3px var(--borderColor-accent-muted,rgba(9,105,218,.3))}
.gip-qe-list{overflow:auto;padding:0 4px 4px;flex:1}
.gip-qe-h{padding:8px 8px 4px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:var(--fgColor-muted,#57606a)}
.gip-qe-item{display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:6px;cursor:pointer}
.gip-qe-item[aria-selected="true"]{background:var(--bgColor-accent-muted,rgba(84,174,255,.2))}
.gip-qe-check{width:14px;text-align:center;color:var(--fgColor-accent,#0969da);font-weight:700}
.gip-qe-dot{width:12px;height:12px;border-radius:50%;flex:0 0 auto}
.gip-qe-avatar{width:18px;height:18px;border-radius:50%}
.gip-qe-name{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gip-qe-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px;border-top:1px solid var(--borderColor-muted,#d8dee4)}
.gip-qe-hint{font-size:11px;color:var(--fgColor-muted,#57606a)}
.gip-qe-empty{padding:16px;text-align:center;color:var(--fgColor-muted,#57606a)}
.gip-qe-btn{padding:4px 12px;border-radius:6px;border:1px solid transparent;background:var(--button-primary-bgColor-rest,#1f883d);color:#fff;font:500 13px/20px inherit;cursor:pointer}
.gip-qe-btn:disabled{opacity:.6;cursor:default}
`;

let openHost: HTMLElement | null = null;

export function openQuickEdit({ anchor, ref }: { anchor: HTMLElement; ref: IssueRef }) {
  injectStyle('gip-qe-css', CSS);
  if (openHost) {
    closeQuickEdit();
    return;
  }
  const host = document.createElement('div');
  host.className = 'gip-root';
  document.body.appendChild(host);
  openHost = host;
  const rect = anchor.getBoundingClientRect();
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - 328));
  const top = Math.min(rect.bottom + 6, window.innerHeight - 200);
  render(<QuickEdit ref_={ref} pos={{ left, top }} anchor={anchor} />, host);
}

function closeQuickEdit() {
  if (!openHost) return;
  render(null, openHost);
  openHost.remove();
  openHost = null;
}

type Row =
  | { kind: 'label'; key: string; name: string; color: string }
  | { kind: 'assignee'; key: string; name: string; avatar: string }
  | { kind: 'milestone'; key: string; name: string; number: number | null };

function QuickEdit({ ref_: ref, pos, anchor }: { ref_: IssueRef; pos: { left: number; top: number }; anchor: HTMLElement }) {
  const [data, setData] = useState<{ issue: Issue; options: RepoOptions } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [labels, setLabels] = useState<Set<string>>(new Set());
  const [assignees, setAssignees] = useState<Set<string>>(new Set());
  const [milestone, setMilestone] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    Promise.all([rpc({ type: 'getIssue', ref }), rpc({ type: 'getRepoOptions', ref })]).then(
      ([issue, options]) => {
        setData({ issue, options });
        setLabels(new Set(issue.labels.map((l) => l.name)));
        setAssignees(new Set(issue.assignees.map((a) => a.login)));
        setMilestone(issue.milestone?.number ?? null);
      },
      (e) => setError(friendlyError(e)),
    );
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!rootRef.current?.contains(t) && !anchor.contains(t)) closeQuickEdit();
    };
    // Esc closes only this popover. Catch it on window in the capture phase: the popover lives
    // outside GitHub's dialogs (e.g. the Projects pane), whose own Esc handlers run first.
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      closeQuickEdit();
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onEsc, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onEsc, true);
    };
  }, []);

  const rows = useMemo<Row[]>(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    const match = (s: string) => !q || s.toLowerCase().includes(q);
    return [
      ...data.options.labels.filter((l) => match(l.name)).map((l): Row => ({ kind: 'label', key: `l:${l.name}`, name: l.name, color: l.color })),
      ...data.options.assignees.filter((a) => match(a.login)).map((a): Row => ({ kind: 'assignee', key: `a:${a.login}`, name: a.login, avatar: a.avatar_url })),
      ...[{ number: null as number | null, title: 'No milestone' }, ...data.options.milestones]
        .filter((m) => match(m.title))
        .map((m): Row => ({ kind: 'milestone', key: `m:${m.number}`, name: m.title, number: m.number })),
    ];
  }, [data, query]);

  useEffect(() => setIndex(0), [query]);

  const isOn = (r: Row) =>
    r.kind === 'label' ? labels.has(r.name) : r.kind === 'assignee' ? assignees.has(r.name) : milestone === r.number;

  function toggle(r: Row) {
    if (r.kind === 'label') setLabels(flip(labels, r.name));
    else if (r.kind === 'assignee') setAssignees(flip(assignees, r.name));
    else setMilestone(r.number);
  }

  const changed =
    !!data &&
    (!sameSet(labels, data.issue.labels.map((l) => l.name)) ||
      !sameSet(assignees, data.issue.assignees.map((a) => a.login)) ||
      milestone !== (data.issue.milestone?.number ?? null));

  async function apply() {
    if (!data || !changed || saving) {
      closeQuickEdit();
      return;
    }
    setSaving(true);
    try {
      await rpc({
        type: 'updateIssue',
        ref,
        patch: { labels: [...labels], assignees: [...assignees], milestone },
      });
      closeQuickEdit();
      toast('Issue updated', 'success', { label: 'Refresh sidebar', run: () => location.reload() });
    } catch (e) {
      toast(friendlyError(e), 'error');
      setSaving(false);
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      closeQuickEdit();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = rows.length || 1;
      setIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (e.metaKey || e.ctrlKey) void apply();
      else if (rows[index]) toggle(rows[index]);
    }
  }

  useEffect(() => {
    rootRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  let lastKind: Row['kind'] | null = null;
  const headings: Record<Row['kind'], string> = { label: 'Labels', assignee: 'Assignees', milestone: 'Milestone' };

  return (
    <div ref={rootRef} class="gip-qe" style={{ left: `${pos.left}px`, top: `${pos.top}px` }} onKeyDown={onKeyDown} role="dialog" aria-label="Quick edit">
      <input
        ref={inputRef}
        class="gip-qe-search"
        placeholder="Filter labels, people, milestones…"
        value={query}
        onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
      />
      <div class="gip-qe-list" role="listbox" aria-multiselectable="true">
        {error && <div class="gip-qe-empty">{error}</div>}
        {!error && !data && <div class="gip-qe-empty">Loading…</div>}
        {data && rows.length === 0 && <div class="gip-qe-empty">No matches</div>}
        {rows.map((r, i) => {
          const heading = r.kind !== lastKind ? <div class="gip-qe-h">{headings[r.kind]}</div> : null;
          lastKind = r.kind;
          return (
            <>
              {heading}
              <div
                key={r.key}
                role="option"
                aria-selected={i === index}
                aria-checked={isOn(r)}
                class="gip-qe-item"
                onMouseEnter={() => setIndex(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  toggle(r);
                }}
              >
                <span class="gip-qe-check">{isOn(r) ? '✓' : ''}</span>
                {r.kind === 'label' && <span class="gip-qe-dot" style={{ background: `#${r.color}` }} />}
                {r.kind === 'assignee' && <img class="gip-qe-avatar" src={`${r.avatar}${r.avatar.includes('?') ? '&' : '?'}s=36`} alt="" loading="lazy" />}
                <span class="gip-qe-name">{r.name}</span>
              </div>
            </>
          );
        })}
      </div>
      <div class="gip-qe-foot">
        <span class="gip-qe-hint">↑↓ move · Enter toggle · Ctrl/⌘+Enter apply</span>
        <button type="button" class="gip-qe-btn" disabled={saving || !data} onClick={() => void apply()}>
          {saving ? 'Saving…' : changed ? 'Apply' : 'Done'}
        </button>
      </div>
    </div>
  );
}

function flip(set: Set<string>, v: string): Set<string> {
  const next = new Set(set);
  if (next.has(v)) next.delete(v);
  else next.add(v);
  return next;
}

function sameSet(a: Set<string>, b: string[]): boolean {
  return a.size === b.length && b.every((x) => a.has(x));
}

/**
 * "Find issue by title or #number": results on every keystroke from the local index in the
 * service worker, then GitHub's own search (bodies, comments, other repos) after a pause.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { parseQuery, type LocalSearch, type SearchResult } from '../lib/issue-search';
import { rpc } from '../lib/messaging';
import { timeAgo } from '../lib/notifications';
import { NOTIF_ICONS } from './notif-icons';

export const SEARCH_CSS = `
.gips{--gips-fg:var(--fgColor-default,var(--fg,#1f2328));--gips-muted:var(--fgColor-muted,var(--muted,#59636e));--gips-border:var(--borderColor-default,var(--border,#d1d9e0));--gips-bg:var(--overlay-bgColor,var(--bgColor-default,var(--bg,#fff)));--gips-hover:var(--bgColor-muted,#f6f8fa);--gips-accent:var(--fgColor-accent,var(--accent,#0969da));
  display:flex;flex-direction:column;min-height:0;color:var(--gips-fg);font:14px/20px var(--fontStack-sansSerif,-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif);text-align:left}
.gips *{box-sizing:border-box}
.gips svg{display:block;flex:0 0 auto;fill:currentColor}
.gips-field{display:flex;align-items:center;gap:8px;height:32px;padding:0 8px;border:1px solid var(--gips-border);border-radius:6px;background:var(--bgColor-default,var(--bg,#fff));color:var(--gips-muted)}
.gips-field:focus-within{border-color:var(--borderColor-accent-emphasis,#0969da);box-shadow:inset 0 0 0 1px var(--borderColor-accent-emphasis,#0969da)}
.gips-input{flex:1;min-width:0;height:30px;padding:0;border:0;outline:none;background:transparent;color:var(--gips-fg);font:inherit}
.gips-input::placeholder{color:var(--gips-muted)}
.gips-kbd{padding:0 4px;border:1px solid var(--gips-border);border-radius:4px;font:11px/16px var(--fontStack-monospace,ui-monospace,SFMono-Regular,Menlo,monospace);color:var(--gips-muted)}
.gips-drop{display:flex;flex-direction:column;flex:1;min-height:0}
.gips-results{flex:1;min-height:0;overflow:auto;padding:4px 0}
.gips-section{margin:0;padding:8px 12px 4px;color:var(--gips-muted);font-size:12px;font-weight:600}
.gips-row{display:flex;gap:10px;padding:6px 12px;border-radius:6px;margin:0 4px;cursor:pointer}
.gips-row[aria-selected="true"]{background:var(--control-transparent-bgColor-hover,#818b981a)}
.gips-row .s-o,.gips-row .s-d{color:var(--fgColor-open,#1a7f37)}.gips-row .s-c,.gips-row .s-m{color:var(--fgColor-done,#8250df)}.gips-row .s-x{color:var(--gips-muted)}.gips-row .s-d{color:var(--gips-muted)}
.gips-icon{margin-top:2px}
.gips-main{flex:1;min-width:0}
.gips-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gips-title mark{background:transparent;color:inherit;font-weight:600;text-decoration:underline;text-decoration-color:var(--gips-accent);text-underline-offset:2px}
.gips-meta{display:flex;align-items:center;gap:6px;overflow:hidden;color:var(--gips-muted);font-size:12px;line-height:18px;white-space:nowrap}
.gips-num{color:var(--gips-fg);font-weight:600}
.gips-label{padding:0 6px;border:1px solid var(--gips-border);border-radius:2em;font-size:11px;line-height:16px}
.gips-empty{padding:16px 12px;color:var(--gips-muted);font-size:13px}
.gips-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 12px;border-top:1px solid var(--gips-border);color:var(--gips-muted);font-size:12px}
.gips-error{color:var(--fgColor-danger,#d1242f)}
`;

const ICON: Record<string, [string, string]> = {
  o: ['issue-opened', 'git-pull-request'],
  c: ['issue-closed', 'git-pull-request-closed'],
  x: ['skip', 'git-pull-request-closed'],
  m: ['issue-closed', 'git-merge'],
  d: ['issue-opened', 'git-pull-request-draft'],
};

function Icon({ name }: { name: string }) {
  return <svg viewBox="0 0 16 16" width={16} height={16} aria-hidden="true" dangerouslySetInnerHTML={{ __html: NOTIF_ICONS[name] ?? '' }} />;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function Highlight({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${words.map(esc).join('|')})`, 'giu');
  const parts = text.split(re);
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>;
}

export interface SearchProps {
  /** Repos to rank first ("owner/repo"), e.g. the one being viewed. */
  repos: string[];
  onOpen: (r: SearchResult, newTab: boolean) => void;
  onEscape?: () => void;
  autoFocus?: boolean;
  initial?: string;
  /** Called with the query, so a host can show/hide its results area. */
  onQuery?: (q: string) => void;
  placeholder?: string;
}

const key = (r: SearchResult) => `${r.repo}#${r.n}`;
const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

export function IssueSearch({ repos, onOpen, onEscape, autoFocus, initial = '', onQuery, placeholder }: SearchProps) {
  const [q, setQ] = useState(initial);
  const [local, setLocal] = useState<LocalSearch | null>(null);
  const [remote, setRemote] = useState<SearchResult[]>([]);
  const [remoteFor, setRemoteFor] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const reposKey = repos.join(',');

  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, []);

  // Local index: every keystroke. While a repo is still indexing, ask again until it's done.
  useEffect(() => {
    const mine = ++seq.current;
    let timer = 0;
    const run = () =>
      rpc({ type: 'issueSearch', q, repos })
        .then((res) => {
          if (mine !== seq.current) return;
          setLocal(res);
          if (res.indexing.length) timer = window.setTimeout(run, 700);
        })
        .catch((e) => mine === seq.current && setLocal({ results: [], indexing: [], indexed: [], error: e instanceof Error ? e.message : String(e) }));
    void run();
    setActive(0);
    onQuery?.(q);
    return () => clearTimeout(timer);
  }, [q, reposKey]);

  // GitHub search: after a pause, for word queries (finds body/comment matches too).
  useEffect(() => {
    const parsed = parseQuery(q);
    const text = parsed.words.join(' ');
    if (text.length < 3 || parsed.repo) {
      setRemote([]);
      setRemoteFor('');
      return;
    }
    const t = window.setTimeout(() => {
      rpc({ type: 'issueSearchGitHub', q: q.trim(), repos })
        .then((r) => {
          setRemote(r);
          setRemoteFor(q);
        })
        .catch(() => setRemote([]));
    }, 450);
    return () => clearTimeout(t);
  }, [q, reposKey]);

  const words = useMemo(() => parseQuery(q).words, [q]);
  const current = repos[0]?.toLowerCase();
  const sections = useMemo(() => {
    const results = local?.results ?? [];
    const seen = new Set(results.map(key));
    const here = results.filter((r) => r.repo === current);
    const elsewhere = results.filter((r) => r.repo !== current);
    const more = remoteFor === q ? remote.filter((r) => !seen.has(key(r))) : [];
    return [
      { title: current ? `In ${current.split('/')[1]}` : '', rows: here },
      { title: here.length || current ? 'Other repositories' : '', rows: elsewhere },
      { title: 'More from GitHub search', rows: more },
    ].filter((s) => s.rows.length);
  }, [local, remote, remoteFor, q, current]);
  const flat = sections.flatMap((s) => s.rows);

  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation(); // keep GitHub's single-key shortcuts out of the box
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!flat.length) return;
      setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : flat.length - 1)) % flat.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const r = flat[active];
      if (r) onOpen(r, e.metaKey || e.ctrlKey);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (q) setQ('');
      else onEscape?.();
    }
  };

  useEffect(() => {
    document.querySelector('.gips-row[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const status = local?.error ? (
    <span class="gips-error">{local.error}</span>
  ) : local?.indexing.length ? (
    `Indexing ${local.indexing.map((i) => `${i.repo.split('/')[1]} (${i.count.toLocaleString()})`).join(', ')}…`
  ) : local?.indexed.length ? (
    `${local.indexed.reduce((n, i) => n + i.count, 0).toLocaleString()} issues indexed in ${local.indexed.length} repo${local.indexed.length > 1 ? 's' : ''}`
  ) : (
    ''
  );

  let n = -1;
  return (
    <div class="gips">
      <label class="gips-field">
        <Icon name="search" />
        <input
          ref={input}
          class="gips-input"
          value={q}
          placeholder={placeholder ?? 'Find issue by title or #number'}
          aria-label="Find issue by title or number"
          role="combobox"
          aria-expanded={!!q}
          aria-controls="gips-results"
          autocomplete="off"
          spellcheck={false}
          onInput={(e) => setQ((e.target as HTMLInputElement).value)}
          onKeyDown={onKey}
        />
        {!q && <span class="gips-kbd">#</span>}
      </label>
      {q && (
        <div class="gips-drop">
          <div class="gips-results" id="gips-results" role="listbox">
            {sections.length ? (
              sections.map((s) => (
                <div key={s.title}>
                  {s.title && <h3 class="gips-section">{s.title}</h3>}
                  {s.rows.map((r) => {
                    const i = ++n;
                    const [issueIcon, prIcon] = ICON[r.s] ?? ICON.o;
                    return (
                      <div
                        key={key(r)}
                        class="gips-row"
                        role="option"
                        aria-selected={i === active}
                        onMouseMove={() => i !== active && setActive(i)}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => onOpen(r, e.metaKey || e.ctrlKey)}
                        onAuxClick={(e) => e.button === 1 && onOpen(r, true)}
                      >
                        <span class={`gips-icon s-${r.s}`}>
                          <Icon name={r.p ? prIcon : issueIcon} />
                        </span>
                        <div class="gips-main">
                          <div class="gips-title">
                            <Highlight text={r.t} words={words} />
                          </div>
                          <div class="gips-meta">
                            <span class="gips-num">#{r.n}</span>
                            {r.repo !== current && <span>{r.repo}</span>}
                            {(r.l ?? []).slice(0, 3).map((l) => (
                              <span key={l} class="gips-label">
                                {l}
                              </span>
                            ))}
                            <span>· {timeAgo(r.u)}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))
            ) : (
              <div class="gips-empty">
                {local?.indexing.length ? 'Still indexing… results will appear as issues arrive.' : 'No issues match. Try fewer words, or the issue number.'}
              </div>
            )}
          </div>
          <div class="gips-foot">
            <span>{status}</span>
            <span>
              ↑↓ · Enter open · {isMac ? '⌘' : 'Ctrl'}+Enter new tab
            </span>
          </div>
        </div>
      )}
      {!q && status && <div class="gips-foot gips-foot--idle">{status}</div>}
    </div>
  );
}

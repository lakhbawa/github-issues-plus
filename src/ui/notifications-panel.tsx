/**
 * Jira-style notification panel: Direct / Watching tabs, grouped by day, one row per thread.
 * Used by the bell on github.com (lazy chunk) and by the toolbar popup. Reads the cache the
 * service worker keeps in chrome.storage.local and re-renders when it changes.
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { rpc } from '../lib/messaging';
import {
  classify,
  dayGroup,
  htmlUrl,
  itemNumber,
  reasonLabel,
  STORE_KEY,
  timeAgo,
  type DayGroup,
  type NotifAction,
  type NotifItem,
  type NotifStore,
} from '../lib/notifications';
import { DEFAULT_SETTINGS, getNotifToken, getSettings, notifPrefs, type Settings } from '../lib/storage';
import { NOTIF_ICONS } from './notif-icons';

export const PANEL_CSS = `
.gipn{--gipn-fg:var(--fgColor-default,var(--fg,#1f2328));--gipn-muted:var(--fgColor-muted,var(--muted,#59636e));--gipn-border:var(--borderColor-default,var(--border,#d1d9e0));--gipn-bg:var(--overlay-bgColor,var(--bgColor-default,var(--bg,#fff)));--gipn-hover:var(--bgColor-muted,#f6f8fa);--gipn-accent:var(--fgColor-accent,var(--accent,#0969da));
  display:flex;flex-direction:column;min-height:0;max-height:inherit;background:var(--gipn-bg);color:var(--gipn-fg);font:14px/20px var(--fontStack-sansSerif,-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif);text-align:left}
.gipn *{box-sizing:border-box}
.gipn section{margin:0;padding:0;border:0;border-radius:0}
.gipn svg{display:block;fill:currentColor;flex:0 0 auto}
.gipn-head{display:flex;align-items:center;gap:8px;padding:12px 16px 0}
.gipn-head h2{flex:1;margin:0;font-size:16px;font-weight:600}
.gipn-switch{display:flex;align-items:center;gap:6px;color:var(--gipn-muted);font-size:12px;cursor:pointer;user-select:none}
.gipn-icon-btn{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:6px;background:none;color:var(--gipn-muted);cursor:pointer}
.gipn-icon-btn:hover{background:var(--gipn-hover);color:var(--gipn-fg)}
.gipn-tabs{display:flex;gap:4px;padding:8px 16px 0;border-bottom:1px solid var(--gipn-border)}
.gipn-tab{position:relative;display:inline-flex;align-items:center;gap:6px;margin-bottom:-1px;padding:6px 8px 10px;border:0;border-radius:6px 6px 0 0;background:none;color:var(--gipn-fg);font:inherit;cursor:pointer}
.gipn-tab:hover{background:var(--gipn-hover)}
.gipn-tab[aria-selected="true"]{font-weight:600}
.gipn-tab[aria-selected="true"]::after{content:"";position:absolute;right:8px;bottom:0;left:8px;height:2px;border-radius:6px;background:var(--underlineNav-borderColor-active,#fd8c73)}
.gipn-count{min-width:20px;padding:0 6px;border-radius:2em;background:var(--bgColor-neutral-muted,#818b981f);font-size:12px;font-weight:500;line-height:18px;text-align:center}
.gipn-count.is-hot{background:var(--bgColor-danger-emphasis,#cf222e);color:#fff}
.gipn-tools{display:flex;justify-content:flex-end;padding:4px 12px}
.gipn-link{padding:2px 4px;border:0;background:none;color:var(--gipn-accent);font:12px/18px inherit;cursor:pointer}
.gipn-link:hover{text-decoration:underline}
.gipn-link:disabled{color:var(--gipn-muted);cursor:default;text-decoration:none}
.gipn-list{flex:1;min-height:0;overflow:auto;padding:0 0 8px}
.gipn-day{margin:0;padding:8px 16px 4px;color:var(--gipn-muted);font-size:12px;font-weight:600}
.gipn-row{position:relative;display:flex;gap:12px;padding:8px 16px;cursor:pointer}
.gipn-row:hover,.gipn-row:focus-visible{background:var(--gipn-hover);outline:none}
.gipn-type{margin-top:2px}
.gipn-type.s-open{color:var(--fgColor-open,#1a7f37)}.gipn-type.s-merged,.gipn-type.s-completed{color:var(--fgColor-done,#8250df)}.gipn-type.s-closed{color:var(--fgColor-closed,#d1242f)}.gipn-type.s-draft,.gipn-type.s-not_planned,.gipn-type.s-none{color:var(--gipn-muted)}
.gipn-type.s-alert{color:var(--fgColor-attention,#9a6700)}
.gipn-body{flex:1;min-width:0}
.gipn-meta{display:flex;align-items:center;gap:6px;color:var(--gipn-muted);font-size:12px;line-height:18px}
.gipn-meta .gipn-repo{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gipn-reason{flex:0 0 auto;padding:0 6px;border:1px solid var(--gipn-border);border-radius:2em;font-size:11px;line-height:16px}
.gipn-reason.is-direct{border-color:transparent;background:var(--bgColor-accent-muted,#ddf4ff);color:var(--gipn-accent)}
.gipn-time{margin-left:auto;flex:0 0 auto}
.gipn-title{display:-webkit-box;overflow:hidden;-webkit-line-clamp:2;-webkit-box-orient:vertical;color:var(--gipn-muted)}
.gipn-row.is-unread .gipn-title{color:var(--gipn-fg);font-weight:600}
.gipn-snippet{overflow:hidden;color:var(--gipn-muted);font-size:12px;line-height:18px;text-overflow:ellipsis;white-space:nowrap}
.gipn-snippet b{color:var(--gipn-fg);font-weight:600}
.gipn-dot{flex:0 0 8px;width:8px;height:8px;margin-top:6px;border-radius:50%;background:var(--gipn-accent)}
.gipn-dot.is-read{background:transparent}
.gipn-actions{position:absolute;top:6px;right:12px;display:none;gap:2px;padding:2px;border:1px solid var(--gipn-border);border-radius:6px;background:var(--gipn-bg);box-shadow:0 1px 3px #1f232826}
.gipn-row:hover .gipn-actions,.gipn-row:focus-within .gipn-actions{display:flex}
.gipn-empty{padding:40px 24px;color:var(--gipn-muted);text-align:center}
.gipn-empty svg{margin:0 auto 8px;width:32px;height:32px}
.gipn-empty b{display:block;margin-bottom:4px;color:var(--gipn-fg);font-size:15px}
.gipn-cta{margin-top:12px;padding:5px 12px;border:1px solid transparent;border-radius:6px;background:var(--button-primary-bgColor-rest,#1f883d);color:#fff;font:500 13px/20px inherit;cursor:pointer}
.gipn-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 16px;border-top:1px solid var(--gipn-border);color:var(--gipn-muted);font-size:12px}
.gipn-error{padding:8px 16px;background:var(--bgColor-danger-muted,#ffebe9);color:var(--fgColor-danger,#d1242f);font-size:12px}
`;

function Icon({ name, size = 16 }: { name: string; size?: number }) {
  return <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" dangerouslySetInnerHTML={{ __html: NOTIF_ICONS[name] ?? '' }} />;
}

function typeIcon(i: NotifItem): { name: string; cls: string } {
  if (i.reason === 'security_alert') return { name: 'alert', cls: 's-alert' };
  const s = i.state ?? 'none';
  switch (i.type) {
    case 'Issue':
      return { name: s === 'completed' ? 'issue-closed' : s === 'not_planned' ? 'skip' : 'issue-opened', cls: `s-${s}` };
    case 'PullRequest':
      return {
        name: s === 'merged' ? 'git-merge' : s === 'draft' ? 'git-pull-request-draft' : s === 'closed' ? 'git-pull-request-closed' : 'git-pull-request',
        cls: `s-${s}`,
      };
    case 'Release':
      return { name: 'tag', cls: 's-none' };
    case 'Discussion':
      return { name: 'comment-discussion', cls: 's-none' };
    case 'Commit':
      return { name: 'git-commit', cls: 's-none' };
    case 'CheckSuite':
    case 'WorkflowRun':
      return { name: 'play', cls: 's-none' };
    default:
      return { name: 'bell', cls: 's-none' };
  }
}

type Tab = 'direct' | 'watching';
const GROUPS: DayGroup[] = ['Today', 'Yesterday', 'Earlier'];

export interface PanelProps {
  /** Opens a github.com URL; `newTab` when the user Ctrl/⌘/middle-clicked. */
  onOpen: (url: string, newTab: boolean) => void;
  onClose?: () => void;
}

export function NotificationsPanel({ onOpen, onClose }: PanelProps) {
  const [store, setStore] = useState<NotifStore | null>(null);
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Tab>('direct');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [error, setError] = useState('');
  const [, tick] = useState(0);

  useEffect(() => {
    const read = () => chrome.storage.local.get(STORE_KEY).then((r) => setStore((r[STORE_KEY] as NotifStore) ?? { items: [], synced: false }));
    void read();
    void getSettings().then(setSettingsState);
    void getNotifToken().then((t) => setConnected(!!t));
    void rpc({ type: 'notifRefresh', force: true }).catch(() => {});
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && STORE_KEY in changes) void read();
      if (area === 'local' && 'notifToken' in changes) setConnected(!!changes.notifToken.newValue);
      if (area === 'sync' && 'settings' in changes) void getSettings().then(setSettingsState);
    };
    chrome.storage.onChanged.addListener(onChange);
    const timer = setInterval(() => tick((n) => n + 1), 60_000); // refresh "5m ago"
    return () => {
      chrome.storage.onChanged.removeListener(onChange);
      clearInterval(timer);
    };
  }, []);

  const prefs = notifPrefs(settings);
  const buckets = useMemo(() => {
    const out: Record<Tab, NotifItem[]> = { direct: [], watching: [] };
    for (const i of store?.items ?? []) {
      const b = classify(i, prefs);
      if (b !== 'hidden') out[b].push(i);
    }
    return out;
  }, [store, settings]);
  const unread = { direct: buckets.direct.filter((i) => i.unread).length, watching: buckets.watching.filter((i) => i.unread).length };
  const shown = buckets[tab].filter((i) => !unreadOnly || i.unread);

  const run = (action: NotifAction) => {
    setError('');
    rpc({ type: 'notifAction', action }).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  };
  const open = (i: NotifItem, e: MouseEvent | KeyboardEvent) => {
    if (i.unread) run({ action: 'read', id: i.id });
    onOpen(htmlUrl(i), e.metaKey || e.ctrlKey || (e instanceof MouseEvent && e.button === 1));
  };
  const options = () => {
    void rpc({ type: 'openOptions' });
    onClose?.();
  };

  if (connected === false) {
    return (
      <div class="gipn">
        <div class="gipn-empty">
          <Icon name="bell" size={32} />
          <b>Get notified about what matters</b>
          Add a notifications token to see assignments, @mentions, review requests and replies here, sorted from the noise.
          <div>
            <button type="button" class="gipn-cta" onClick={options}>
              Connect notifications
            </button>
          </div>
        </div>
      </div>
    );
  }

  const groups = GROUPS.map((g) => ({ g, rows: shown.filter((i) => dayGroup(i.updatedAt) === g) })).filter((x) => x.rows.length);

  return (
    <div class="gipn" role="dialog" aria-label="Notifications">
      <div class="gipn-head">
        <h2>Notifications</h2>
        <label class="gipn-switch">
          <input type="checkbox" checked={unreadOnly} onChange={() => setUnreadOnly(!unreadOnly)} />
          Only unread
        </label>
        <button type="button" class="gipn-icon-btn" title="Notification settings" aria-label="Notification settings" onClick={options}>
          <Icon name="gear" />
        </button>
      </div>
      <div class="gipn-tabs" role="tablist">
        {(['direct', 'watching'] as Tab[]).map((t) => (
          <button key={t} type="button" role="tab" class="gipn-tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            {t === 'direct' ? 'Direct' : 'Watching'}
            <span class={`gipn-count${t === 'direct' && unread.direct ? ' is-hot' : ''}`}>{unread[t]}</span>
          </button>
        ))}
      </div>
      {(error || store?.error) && <div class="gipn-error">{error || store?.error}</div>}
      <div class="gipn-tools">
        <button type="button" class="gipn-link" disabled={!unread[tab]} onClick={() => run({ action: 'readAll', bucket: tab })}>
          Mark all as read
        </button>
      </div>
      <div class="gipn-list">
        {!store ? (
          <div class="gipn-empty">Loading…</div>
        ) : !groups.length ? (
          <div class="gipn-empty">
            <Icon name={tab === 'direct' ? 'check' : 'inbox'} size={32} />
            <b>{!store.synced ? 'Checking GitHub…' : tab === 'direct' ? 'You’re all caught up' : 'Nothing here'}</b>
            {store.synced && (tab === 'direct' ? 'Nothing needs you right now.' : 'No activity on threads you watch.')}
          </div>
        ) : (
          groups.map(({ g, rows }) => (
            <section key={g}>
              <h3 class="gipn-day">{g}</h3>
              {rows.map((i) => {
                const ic = typeIcon(i);
                const num = itemNumber(i.apiUrl);
                return (
                  <div
                    key={i.id}
                    class={`gipn-row${i.unread ? ' is-unread' : ''}`}
                    tabIndex={0}
                    role="link"
                    onClick={(e) => open(i, e)}
                    onAuxClick={(e) => e.button === 1 && open(i, e)}
                    onKeyDown={(e) => e.key === 'Enter' && open(i, e)}
                  >
                    <span class={`gipn-type ${ic.cls}`}>
                      <Icon name={ic.name} />
                    </span>
                    <div class="gipn-body">
                      <div class="gipn-meta">
                        <span class="gipn-repo">
                          {i.repo}
                          {num ? ` #${num}` : ''}
                        </span>
                        <span class={`gipn-reason${tab === 'direct' ? ' is-direct' : ''}`}>{reasonLabel(i.reason)}</span>
                        <span class="gipn-time">{timeAgo(i.updatedAt)}</span>
                      </div>
                      <div class="gipn-title">{i.title}</div>
                      {(i.actor || i.snippet) && (
                        <div class="gipn-snippet">
                          {i.actor && <b>@{i.actor}</b>}
                          {i.actor && i.snippet ? ': ' : ''}
                          {i.snippet}
                        </div>
                      )}
                    </div>
                    <span class={`gipn-dot${i.unread ? '' : ' is-read'}`} />
                    <div class="gipn-actions" onClick={(e) => e.stopPropagation()}>
                      {i.unread && (
                        <button type="button" class="gipn-icon-btn" title="Mark as read" aria-label="Mark as read" onClick={() => run({ action: 'read', id: i.id })}>
                          <Icon name="check" />
                        </button>
                      )}
                      <button type="button" class="gipn-icon-btn" title="Done (remove from inbox)" aria-label="Done" onClick={() => run({ action: 'done', id: i.id })}>
                        <Icon name="inbox" />
                      </button>
                      <button type="button" class="gipn-icon-btn" title="Unsubscribe from this thread" aria-label="Unsubscribe" onClick={() => run({ action: 'mute', id: i.id })}>
                        <Icon name="bell-slash" />
                      </button>
                      <button type="button" class="gipn-link" title={`Hide everything from ${i.repo}`} onClick={() => run({ action: 'muteRepo', repo: i.repo })}>
                        Mute repo
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>
          ))
        )}
      </div>
      <div class="gipn-foot">
        <span>{store?.fetchedAt ? `Updated ${timeAgo(new Date(store.fetchedAt).toISOString())} ago`.replace('now ago', 'just now') : ''}</span>
        <button type="button" class="gipn-link" onClick={(e) => onOpen('https://github.com/notifications', e.metaKey || e.ctrlKey)}>
          Open GitHub inbox
        </button>
      </div>
    </div>
  );
}

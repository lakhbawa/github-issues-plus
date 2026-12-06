import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { rpc } from '../lib/messaging';
import { getSettings } from '../lib/storage';
import { repoFromUrl, type SearchResult } from '../lib/issue-search';
import { IssueSearch, SEARCH_CSS } from '../ui/issue-search';
import { NotificationsPanel, PANEL_CSS } from '../ui/notifications-panel';

function Status() {
  const [state, setState] = useState<'loading' | 'connected' | 'missing' | 'invalid'>('loading');
  const [login, setLogin] = useState('');

  useEffect(() => {
    rpc({ type: 'hasToken' }).then(async (has) => {
      if (!has) return setState('missing');
      try {
        const u = await rpc({ type: 'testToken' });
        setLogin(u.login);
        setState('connected');
      } catch {
        setState('invalid');
      }
    });
  }, []);

  return (
    <div class="popup-status">
      {state === 'loading' && <span class="muted">Checking…</span>}
      {state === 'connected' && <span><span class="pill ok">●</span> Editing as <b>@{login}</b></span>}
      {state === 'missing' && <span>Connect a GitHub token to edit issues inline.</span>}
      {state === 'invalid' && <span class="status error">Your token no longer works.</span>}
      <button type="button" class={state === 'connected' ? 'link' : 'primary'} onClick={() => chrome.runtime.openOptionsPage()}>
        {state === 'connected' ? 'Settings' : 'Connect GitHub'}
      </button>
    </div>
  );
}

/** Search on top; while there's a query its results replace the rest of the popup. */
function Popup({ notifications, search }: { notifications: boolean; search: boolean }) {
  const [tab, setTab] = useState<chrome.tabs.Tab | null>(null);
  const [query, setQuery] = useState('');
  useEffect(() => {
    // activeTab: the popup may read the URL of the tab it was opened from.
    chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => setTab(t ?? null));
  }, []);
  const here = tab?.url ? repoFromUrl(tab.url) : null;

  const openUrl = (url: string, newTab: boolean) => {
    // Reuse the current tab when it's already GitHub; otherwise keep the user's page.
    if (!newTab && tab?.id && tab.url?.startsWith('https://github.com/')) void chrome.tabs.update(tab.id, { url });
    else void chrome.tabs.create({ url, active: !newTab });
    if (!newTab) window.close();
  };
  const openIssue = (r: SearchResult, newTab: boolean) => openUrl(`https://github.com/${r.repo}/${r.p ? 'pull' : 'issues'}/${r.n}`, newTab);

  const searchBox = search && tab !== null && (
    <div class={`popup-search${query ? ' has-query' : ''}`}>
      <IssueSearch repos={here ? [here] : []} onOpen={openIssue} onQuery={setQuery} autoFocus onEscape={() => window.close()} />
    </div>
  );

  if (!notifications) {
    return (
      <main class={query ? 'popup-searching' : ''}>
        {!query && <h1>GitHub Issues Plus</h1>}
        {searchBox}
        {!query && <Status />}
        {!query && <p class="muted small">Tip: click any issue description or comment to edit it.</p>}
      </main>
    );
  }
  return (
    <div class="popup-notifs">
      {searchBox}
      {!query && <NotificationsPanel onOpen={openUrl} onClose={() => window.close()} />}
      {!query && <Status />}
    </div>
  );
}

getSettings().then((s) => {
  if (s.notifications || s.issueSearch) document.body.classList.add('has-notifs');
  const style = document.createElement('style');
  style.textContent = (s.notifications ? PANEL_CSS : '') + (s.issueSearch ? SEARCH_CSS : '');
  document.head.appendChild(style);
  render(<Popup notifications={s.notifications} search={s.issueSearch} />, document.getElementById('app')!);
});

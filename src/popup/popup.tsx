import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { rpc } from '../lib/messaging';
import { getSettings } from '../lib/storage';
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

function Popup({ notifications }: { notifications: boolean }) {
  if (!notifications) {
    return (
      <main>
        <h1>GitHub Issues Plus</h1>
        <Status />
        <p class="muted small">Tip: click any issue description or comment to edit it.</p>
      </main>
    );
  }
  const open = (url: string, newTab: boolean) => {
    void chrome.tabs.create({ url, active: !newTab });
    if (!newTab) window.close();
  };
  return (
    <div class="popup-notifs">
      <NotificationsPanel onOpen={open} onClose={() => window.close()} />
      <Status />
    </div>
  );
}

getSettings().then((s) => {
  if (s.notifications) {
    document.body.classList.add('has-notifs');
    const style = document.createElement('style');
    style.textContent = PANEL_CSS;
    document.head.appendChild(style);
  }
  render(<Popup notifications={s.notifications} />, document.getElementById('app')!);
});

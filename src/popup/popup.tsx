import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { rpc } from '../lib/messaging';

function Popup() {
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
    <main>
      <h1>GitHub Issues Plus</h1>
      {state === 'loading' && <p class="muted">Checking…</p>}
      {state === 'connected' && <p><span class="pill ok">● Connected</span> as <b>@{login}</b></p>}
      {state === 'missing' && <p>Connect a GitHub token to start editing issues inline.</p>}
      {state === 'invalid' && <p class="status error">Your token no longer works. Reconnect it.</p>}
      <button type="button" class={state === 'connected' ? '' : 'primary'} onClick={() => chrome.runtime.openOptionsPage()}>
        {state === 'connected' ? 'Settings' : 'Connect GitHub'}
      </button>
      <p class="muted small">Tip: click any issue description or comment to edit it.</p>
    </main>
  );
}

render(<Popup />, document.getElementById('app')!);

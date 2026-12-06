/** The bell panel on github.com (loaded on first click of the bell). */
import { render } from 'preact';
import { NotificationsPanel, PANEL_CSS } from '../../ui/notifications-panel';
import { injectStyle } from '../ui';

const HOST_CSS = `
.gipn-pop{position:fixed;z-index:2147482000;width:440px;max-width:calc(100vw - 16px);max-height:min(640px,calc(100vh - 72px));display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--borderColor-default,#d1d9e0);border-radius:12px;background:var(--overlay-bgColor,var(--bgColor-default,#fff));box-shadow:var(--shadow-floating-large,0 8px 24px rgba(140,149,159,.3))}
.gipn-pop>.gipn{flex:1;max-height:100%}
`;

let host: HTMLElement | null = null;
let cleanup: (() => void) | null = null;

export function closeNotifPanel() {
  if (!host) return;
  render(null, host);
  host.remove();
  host = null;
  cleanup?.();
  cleanup = null;
  document.querySelector('.gip-bell')?.setAttribute('aria-expanded', 'false');
}

export function toggleNotifPanel(anchor: HTMLElement) {
  if (host) return closeNotifPanel();
  injectStyle('gipn-css', PANEL_CSS + HOST_CSS);
  host = document.createElement('div');
  host.className = 'gipn-pop';
  const r = anchor.getBoundingClientRect();
  host.style.top = `${Math.round(r.bottom + 8)}px`;
  host.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
  document.body.appendChild(host);
  anchor.setAttribute('aria-expanded', 'true');

  const onOpen = (url: string, newTab: boolean) => {
    if (newTab) {
      window.open(url, '_blank', 'noopener');
      return;
    }
    closeNotifPanel();
    location.assign(url);
  };
  render(<NotificationsPanel onOpen={onOpen} onClose={closeNotifPanel} />, host);

  const onDown = (e: PointerEvent) => {
    const t = e.target as Node;
    if (!host?.contains(t) && !anchor.contains(t)) closeNotifPanel();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    // Keep Esc from also closing a GitHub dialog or the Projects side panel underneath.
    e.preventDefault();
    e.stopImmediatePropagation();
    closeNotifPanel();
    anchor.focus();
  };
  document.addEventListener('pointerdown', onDown, true);
  window.addEventListener('keydown', onKey, true);
  cleanup = () => {
    document.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('keydown', onKey, true);
  };
}

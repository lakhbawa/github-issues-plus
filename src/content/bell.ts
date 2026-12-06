/**
 * The notification bell in GitHub's header. Lives in the core script, so it stays tiny:
 * the count comes from a small key the service worker writes, and the panel itself is a
 * lazy chunk loaded on first click.
 */
import { rpc } from '../lib/messaging';

const COUNT_KEY = 'gipNotifCount'; // same as lib/notifications COUNT_KEY (not imported, to keep this file small)
/** GitHub's own inbox button, new header first. */
const INBOX = [
  '#global-nav-notifications-button',
  '#AppHeader-notifications-button',
  'notification-indicator',
  'header a[href="/notifications"]',
];
const BELL_PATH =
  'M8 16a2 2 0 0 0 1.985-1.75c.017-.137-.097-.25-.235-.25h-3.5c-.138 0-.252.113-.235.25A2 2 0 0 0 8 16ZM3 5a5 5 0 0 1 10 0v2.947c0 .05.015.098.042.139l1.703 2.555A1.519 1.519 0 0 1 13.482 13H2.518a1.516 1.516 0 0 1-1.263-2.36l1.703-2.554A.255.255 0 0 0 3 7.947Zm5-3.5A3.5 3.5 0 0 0 4.5 5v2.947c0 .346-.102.683-.294.97l-1.703 2.556a.017.017 0 0 0-.003.01l.001.006c0 .002.002.004.004.006l.006.004.007.001h10.964l.007-.001.006-.004.004-.006.001-.007a.017.017 0 0 0-.003-.01l-1.703-2.554a1.745 1.745 0 0 1-.294-.97V5A3.5 3.5 0 0 0 8 1.5Z';

export const BELL_CSS = `
.gip-bell{position:relative;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:32px;height:32px;margin-right:8px;padding:0;border:1px solid var(--borderColor-default,#d1d9e0);border-radius:6px;background:transparent;color:var(--fgColor-muted,#59636e);cursor:pointer}
.gip-bell:hover{background:var(--control-transparent-bgColor-hover,#818b981a);color:var(--fgColor-default,#1f2328)}
.gip-bell svg{fill:currentColor}
.gip-bell-count{position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;padding:0 5px;border:2px solid var(--bgColor-default,#fff);border-radius:9px;background:var(--bgColor-danger-emphasis,#cf222e);color:#fff;font:600 10px/14px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-align:center}
.gip-bell-dot{position:absolute;top:4px;right:4px;width:8px;height:8px;border:2px solid var(--bgColor-default,#fff);border-radius:50%;background:var(--bgColor-accent-emphasis,#0969da)}
`;
export const HIDE_GITHUB_INBOX_CSS = `${INBOX.join(',')}{display:none!important}`;

interface Count {
  direct: number;
  watching: number;
  connected: boolean;
}
let count: Count = { direct: 0, watching: 0, connected: false };
let listening = false;
let refreshed = false;

function paint(bell: HTMLElement) {
  const label = count.direct ? `${count.direct > 99 ? '99+' : count.direct}` : '';
  bell.querySelector('.gip-bell-count')?.remove();
  bell.querySelector('.gip-bell-dot')?.remove();
  if (label) bell.insertAdjacentHTML('beforeend', `<span class="gip-bell-count">${label}</span>`);
  else if (count.watching) bell.insertAdjacentHTML('beforeend', '<span class="gip-bell-dot"></span>');
  const parts = [count.direct && `${count.direct} for you`, count.watching && `${count.watching} watching`].filter(Boolean);
  bell.setAttribute('aria-label', `Notifications${parts.length ? ` (${parts.join(', ')})` : ''}`);
  bell.title = bell.getAttribute('aria-label')!;
}

export function ensureBell(onClick: (bell: HTMLElement) => void) {
  if (!listening) {
    listening = true;
    chrome.storage.local.get(COUNT_KEY).then((r) => {
      if (r[COUNT_KEY]) count = r[COUNT_KEY] as Count;
      const b = document.querySelector<HTMLElement>('.gip-bell');
      if (b) paint(b);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !(COUNT_KEY in changes)) return;
      count = (changes[COUNT_KEY].newValue as Count) ?? count;
      const b = document.querySelector<HTMLElement>('.gip-bell');
      if (b) paint(b);
    });
  }
  // One cheap conditional poll per page load keeps the bell fresh while you browse.
  if (!refreshed) {
    refreshed = true;
    void rpc({ type: 'notifRefresh' }).catch(() => {});
  }
  if (document.querySelector('.gip-bell')?.isConnected) return;
  let inbox: Element | null = null;
  for (const s of INBOX) if ((inbox = document.querySelector(s))) break;
  if (!inbox) return;
  // Insert next to the outermost wrapper of GitHub's button, inside the header's flex row.
  const anchor = inbox.closest('notification-indicator') ?? inbox;
  const bell = document.createElement('button');
  bell.type = 'button';
  bell.className = 'gip-bell';
  bell.setAttribute('aria-haspopup', 'dialog');
  bell.setAttribute('aria-expanded', 'false');
  bell.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="${BELL_PATH}"></path></svg>`;
  bell.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick(bell);
  });
  anchor.before(bell);
  paint(bell);
}

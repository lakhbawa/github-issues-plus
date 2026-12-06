/**
 * "Find issue by title or #number" box on repo Issues lists and Projects boards. The core
 * script only places a plain input; the search UI loads when it's first focused.
 */
const ISSUES_LIST = /^\/[^/]+\/[^/]+\/issues\/?$/;
const PROJECT = /^\/(orgs|users)\/[^/]+\/projects\/\d+/;

export const FIND_CSS = `
.gip-find{position:relative;flex:0 1 340px;min-width:220px;margin-right:8px}
.gip-find-static{display:block;box-sizing:border-box;width:100%;height:32px;padding:0 8px 0 32px;border:1px solid var(--borderColor-default,#d1d9e0);border-radius:6px;background:var(--bgColor-default,#fff) no-repeat 9px center;color:var(--fgColor-default,#1f2328);font:14px/20px var(--fontStack-sansSerif,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif)}
.gip-find .gips-drop{position:absolute;z-index:2147481000;top:36px;right:0;width:min(600px,calc(100vw - 32px));max-height:min(520px,70vh);border:1px solid var(--borderColor-default,#d1d9e0);border-radius:12px;background:var(--overlay-bgColor,var(--bgColor-default,#fff));box-shadow:var(--shadow-floating-large,0 8px 24px rgba(140,149,159,.3));overflow:hidden}
.gip-find:not(:focus-within) .gips-drop,.gip-find .gips-foot--idle{display:none}
`;

export function findBoxPage(): 'issues' | 'project' | null {
  if (ISSUES_LIST.test(location.pathname)) return 'issues';
  if (PROJECT.test(location.pathname)) return 'project';
  return null;
}

/** Where the box goes: before "New issue", or at the start of a project's header actions. */
function anchor(page: 'issues' | 'project'): { el: Element; where: 'before' | 'prepend' } | null {
  if (page === 'issues') {
    const btn = document.querySelector('a[href$="/issues/new/choose"], a[href$="/issues/new"]');
    return btn?.parentElement ? { el: btn.parentElement, where: 'before' } : null;
  }
  const actions = document.querySelector('[class*="topBarActions"]');
  return actions ? { el: actions, where: 'prepend' } : null;
}

export function ensureFindBox(activate: (host: HTMLElement, text: string) => void) {
  const page = findBoxPage();
  const existing = document.querySelector<HTMLElement>('.gip-find');
  if (!page) {
    existing?.remove();
    return;
  }
  if (existing?.isConnected) return;
  const a = anchor(page);
  if (!a) return;
  const host = document.createElement('div');
  host.className = 'gip-find';
  const input = document.createElement('input');
  input.className = 'gip-find-static';
  input.placeholder = 'Find issue by title or #number';
  input.setAttribute('aria-label', 'Find issue by title or number');
  input.style.backgroundImage =
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%2359636e'%3E%3Cpath d='M10.68 11.74a6 6 0 0 1-7.922-8.982 6 6 0 0 1 8.982 7.922l3.04 3.04a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215ZM11.5 7a4.499 4.499 0 1 0-8.997 0A4.499 4.499 0 0 0 11.5 7Z'/%3E%3C/svg%3E\")";
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    activate(host, input.value);
  };
  input.addEventListener('focus', start);
  input.addEventListener('keydown', (e) => e.stopPropagation());
  host.appendChild(input);
  if (a.where === 'before') a.el.before(host);
  else a.el.prepend(host);
}

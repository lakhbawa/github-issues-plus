/** Tiny vanilla UI helpers shared by the core content script and lazy chunks. */

const TOAST_HOST_ID = 'gip-toasts';

export function toast(message: string, kind: 'info' | 'success' | 'error' = 'info', action?: { label: string; run: () => void }) {
  let host = document.getElementById(TOAST_HOST_ID);
  if (!host) {
    host = document.createElement('div');
    host.id = TOAST_HOST_ID;
    host.className = 'gip-root gip-toasts';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `gip-toast gip-toast--${kind}`;
  el.textContent = message;
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gip-toast-action';
    b.textContent = action.label;
    b.addEventListener('click', () => {
      action.run();
      el.remove();
    });
    el.appendChild(b);
  }
  host.appendChild(el);
  setTimeout(() => el.remove(), kind === 'error' ? 7000 : 3500);
}

/** Octicon "pencil" (MIT, (c) GitHub Inc.), used as a CSS mask so it takes the theme's text color. */
const PENCIL_MASK = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M11.013 1.427a1.75 1.75 0 0 1 2.474 0l1.086 1.086a1.75 1.75 0 0 1 0 2.474l-8.61 8.61c-.21.21-.47.364-.756.445l-3.251.93a.75.75 0 0 1-.927-.928l.929-3.25c.081-.286.235-.547.445-.758l8.61-8.61Zm.176 4.823L9.75 4.81l-6.286 6.287a.253.253 0 0 0-.064.108l-.558 1.953 1.953-.558a.253.253 0 0 0 .108-.064Zm1.238-3.763a.25.25 0 0 0-.354 0L10.811 3.75l1.439 1.44 1.263-1.263a.25.25 0 0 0 0-.354Z"/></svg>',
)}")`;

export const CORE_CSS = `
[data-gip-editable]{position:relative;border-radius:6px;transition:box-shadow .12s ease,background-color .12s ease;cursor:text}
[data-gip-editable]:hover{background-color:var(--bgColor-muted,#f6f8fa);box-shadow:0 0 0 6px var(--bgColor-muted,#f6f8fa)}
[data-gip-editable]:hover::after{content:"";display:block;position:absolute;top:0;right:0;width:16px;height:16px;background-color:var(--fgColor-muted,#59636e);-webkit-mask:${PENCIL_MASK} center/16px no-repeat;mask:${PENCIL_MASK} center/16px no-repeat;pointer-events:none}
[data-gip-editable] a,[data-gip-editable] input,[data-gip-editable] img,[data-gip-editable] summary{cursor:pointer}
[data-gip-editable][data-gip-editing]{display:none!important}
.gip-progress{display:flex;align-items:center;gap:8px;margin:0 0 8px;font:12px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--fgColor-muted,#57606a)}
.gip-progress-track{flex:1;max-width:240px;height:6px;border-radius:3px;background:var(--bgColor-neutral-muted,rgba(175,184,193,.3));overflow:hidden}
.gip-progress-fill{height:100%;border-radius:3px;background:var(--bgColor-success-emphasis,#1f883d);transition:width .2s ease}
.gip-progress[data-complete] .gip-progress-label{color:var(--fgColor-success,#1a7f37);font-weight:600}
.gip-title-input{box-sizing:border-box;max-width:calc(100vw - 32px);font:inherit;font-size:inherit;line-height:1.3;padding:2px 8px;border-radius:6px;border:1px solid var(--borderColor-accent-emphasis,#0969da);background:var(--bgColor-default,#fff);color:var(--fgColor-default,#1f2328);outline:none;box-shadow:0 0 0 3px var(--borderColor-accent-muted,rgba(9,105,218,.3))}
[data-gip-title]{cursor:text;border-radius:6px}
[data-gip-title]:hover{background:var(--bgColor-muted,rgba(175,184,193,.15))}
[data-gip-title][data-gip-saving]{opacity:.55}
.gip-quick-btn{display:inline-flex;align-items:center;gap:4px;margin:0 0 12px;padding:3px 10px;font:500 12px/20px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;border-radius:6px;border:1px solid var(--borderColor-default,#d0d7de);background:var(--bgColor-default,#fff);color:var(--fgColor-default,#1f2328);cursor:pointer}
.gip-quick-btn:hover{background:var(--bgColor-muted,#f6f8fa)}
.gip-toasts{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;gap:8px;z-index:2147483000}
.gip-toast{display:flex;align-items:center;gap:12px;padding:8px 14px;border-radius:8px;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#fff;background:#24292f;box-shadow:0 8px 24px rgba(0,0,0,.2);max-width:520px}
.gip-toast--success{background:#1a7f37}.gip-toast--error{background:#cf222e}
.gip-toast-action{background:none;border:1px solid rgba(255,255,255,.6);color:#fff;border-radius:6px;padding:2px 8px;cursor:pointer;font:inherit}
`;

export function injectStyle(id: string, css: string) {
  if (document.getElementById(id)) return;
  const s = document.createElement('style');
  s.id = id;
  s.textContent = css;
  (document.head ?? document.documentElement).appendChild(s);
}

/**
 * Shows, updates or removes the checklist progress bar just above a rendered body.
 * Writes to the DOM only when something changed, so MutationObservers don't loop.
 */
export function upsertProgress(body: HTMLElement, done: number, total: number) {
  const prev = body.previousElementSibling as HTMLElement | null;
  let bar = prev?.classList.contains('gip-progress') ? prev : null;
  if (total === 0) {
    bar?.remove();
    return;
  }
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'gip-progress gip-root';
    bar.innerHTML = '<div class="gip-progress-track"><div class="gip-progress-fill"></div></div><span class="gip-progress-label"></span>';
    body.parentElement?.insertBefore(bar, body);
  }
  const label = `${done} / ${total} done`;
  const labelEl = bar.querySelector<HTMLElement>('.gip-progress-label')!;
  const fill = bar.querySelector<HTMLElement>('.gip-progress-fill')!;
  const width = `${Math.round((done / total) * 100)}%`;
  if (labelEl.textContent !== label) labelEl.textContent = label;
  if (fill.style.width !== width) fill.style.width = width;
  const complete = done === total;
  if (complete !== bar.hasAttribute('data-complete')) bar.toggleAttribute('data-complete', complete);
}

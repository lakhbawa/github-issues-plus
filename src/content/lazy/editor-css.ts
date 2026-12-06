/** Editor styles. Built on GitHub's Primer CSS variables (with light-theme fallbacks) so the
 *  editor matches GitHub's own comment edit box in light, dark and high-contrast themes.
 *  The editable area also carries GitHub's `markdown-body` class, so content looks exactly
 *  like the rendered issue; these rules only add editor chrome. */
export const EDITOR_CSS = `
.gip-editor,.gip-composer{--gip-font:var(--fontStack-sansSerif,-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif)}
.gip-editor{position:relative;margin:0 0 8px;border:1px solid var(--borderColor-default,#d1d9e0);border-radius:6px;background:var(--bgColor-default,#fff);color:var(--fgColor-default,#1f2328);font-family:var(--gip-font);outline:none}
.gip-editor:focus-within{border-color:var(--borderColor-accent-emphasis,#0969da);box-shadow:inset 0 0 0 1px var(--borderColor-accent-emphasis,#0969da)}
.gip-editor.is-saving{opacity:.7;pointer-events:none}
.gip-icon{display:block;fill:currentColor}
.gip-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:4px 8px;border-bottom:1px solid var(--borderColor-default,#d1d9e0);background:var(--bgColor-muted,#f6f8fa);border-radius:6px 6px 0 0}
.gip-tb-group{display:inline-flex;align-items:center;gap:2px}
.gip-tb-group+.gip-tb-group{padding-left:6px;margin-left:2px;border-left:1px solid var(--borderColor-muted,#d1d9e0b3)}
.gip-tb-btn{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--fgColor-muted,#59636e);cursor:pointer}
.gip-tb-btn:hover:not(:disabled){background:var(--control-transparent-bgColor-hover,#818b981a);color:var(--fgColor-default,#1f2328)}
.gip-tb-btn:focus-visible{outline:2px solid var(--focus-outlineColor,#0969da);outline-offset:-2px}
.gip-tb-btn.is-active{background:var(--control-transparent-bgColor-selected,#818b9826);color:var(--fgColor-accent,#0969da)}
.gip-tb-btn:disabled{opacity:.45;cursor:default}
.gip-tb-spacer{flex:1}
.gip-loadbar{height:2px;margin-top:-1px;background:linear-gradient(90deg,transparent,var(--bgColor-accent-emphasis,#0969da),transparent);background-size:40% 100%;background-repeat:no-repeat;animation:gip-load 1s ease-in-out infinite}
@keyframes gip-load{from{background-position:-40% 0}to{background-position:140% 0}}
.gip-mount[hidden]{display:none}
.gip-prose{padding:12px 16px!important;min-height:96px;outline:none;font-size:14px}
.gip-prose>*:first-child{margin-top:0!important}
.gip-shell{opacity:.55;cursor:progress;user-select:none;pointer-events:none}
.gip-prose p.is-editor-empty:first-child::before{content:attr(data-placeholder);float:left;height:0;pointer-events:none;color:var(--fgColor-muted,#59636e)}
/* Checklists: match GitHub's rendered task lists (21px line, li+li .25em gap from GitHub's own
   .markdown-body rules, text at 28px with a 13px box hanging at ~8px, no strikethrough). */
.gip-prose ul[data-type="taskList"]{list-style:none;padding-left:8px}
.gip-prose ul[data-type="taskList"] ul[data-type="taskList"]{margin:0}
.gip-prose ul[data-type="taskList"] li{display:flex;align-items:flex-start;gap:7px;margin:0}
.gip-prose ul[data-type="taskList"] li+li{margin-top:.25em}
.gip-prose ul[data-type="taskList"] li>label{flex:0 0 auto;display:flex;align-items:center;height:1.5em;margin:0;user-select:none}
.gip-prose ul[data-type="taskList"] li>label input{width:13px;height:13px;margin:0;cursor:pointer}
.gip-prose ul[data-type="taskList"] li>div{flex:1 1 auto;min-width:0}
.gip-prose ul[data-type="taskList"] li>div>p{margin:0}
.gip-prose table{display:table}
.gip-prose .selectedCell{background:var(--bgColor-accent-muted,#ddf4ff)}
.gip-prose img{max-width:100%}
.gip-prose img.ProseMirror-selectednode{outline:2px solid var(--borderColor-accent-emphasis,#0969da)}
.gip-add-item{display:block;height:16px;margin:-14px 0 -2px 24px;padding:0 6px;border:0;border-radius:6px;background:transparent;color:var(--fgColor-muted,#59636e);font:12px/16px var(--gip-font);cursor:pointer;opacity:.7}
.gip-add-item:hover{opacity:1;background:var(--control-transparent-bgColor-hover,#818b981a);color:var(--fgColor-accent,#0969da)}
.gip-raw{display:block;box-sizing:border-box;width:100%;min-height:220px;padding:12px 16px;border:0;resize:vertical;outline:none;background:transparent;color:inherit;font:12px/1.6 var(--fontStack-monospace,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace)}
.gip-banner{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 16px;font-size:13px;background:var(--bgColor-attention-muted,#fff8c5);border-bottom:1px solid var(--borderColor-muted,#d1d9e0b3)}
.gip-banner--muted{background:var(--bgColor-muted,#f6f8fa);color:var(--fgColor-muted,#59636e)}
.gip-banner--danger{background:var(--bgColor-danger-muted,#ffebe9)}
.gip-banner>span{flex:1;min-width:200px}
.gip-footer{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:8px}
.gip-hint{font-size:12px;color:var(--fgColor-muted,#59636e)}
.gip-hint kbd{display:inline-block;padding:0 4px;font:11px/16px var(--fontStack-monospace,ui-monospace,SFMono-Regular,Menlo,monospace);color:var(--fgColor-default,#1f2328);border:1px solid var(--borderColor-default,#d1d9e0);border-bottom-width:2px;border-radius:4px;background:var(--bgColor-muted,#f6f8fa)}
.gip-actions{display:flex;gap:8px;margin-left:auto}
.gip-btn{display:inline-flex;align-items:center;height:32px;padding:0 12px;border-radius:6px;border:1px solid var(--button-default-borderColor-rest,#d1d9e0);background:var(--button-default-bgColor-rest,#f6f8fa);color:var(--button-default-fgColor-rest,#25292e);box-shadow:var(--button-default-shadow-resting,0 1px 0 0 #1f23280a);font:500 14px/20px var(--gip-font);white-space:nowrap;cursor:pointer}
.gip-btn:hover:not(:disabled){background:var(--button-default-bgColor-hover,#eff2f5)}
.gip-btn:focus-visible{outline:2px solid var(--focus-outlineColor,#0969da);outline-offset:-2px}
.gip-btn:disabled{opacity:.5;cursor:default}
.gip-btn-sm{height:28px;padding:0 8px;font-size:12px}
.gip-btn-primary{background:var(--button-primary-bgColor-rest,#1f883d);border-color:var(--button-primary-borderColor-rest,#1f232826);color:var(--button-primary-fgColor-rest,#fff)}
.gip-btn-primary:hover:not(:disabled){background:var(--button-primary-bgColor-hover,#1c8139)}
.gip-btn-danger{color:var(--button-danger-fgColor-rest,#d1242f)}
.gip-btn-link{border-color:transparent;background:none;box-shadow:none;color:var(--fgColor-accent,#0969da)}
.gip-btn-link:hover:not(:disabled){background:none;text-decoration:underline}
.gip-slash{position:fixed;z-index:2147483000;min-width:220px;max-height:300px;overflow:auto;padding:4px;border-radius:12px;border:1px solid var(--borderColor-default,#d1d9e0);background:var(--overlay-bgColor,var(--bgColor-default,#fff));box-shadow:var(--shadow-floating-large,0 8px 24px rgba(140,149,159,.3));font:14px/1.4 var(--gip-font)}
.gip-slash-item{display:flex;justify-content:space-between;gap:16px;padding:6px 8px;border-radius:6px;cursor:pointer;color:var(--fgColor-default,#1f2328)}
.gip-slash-item[aria-selected="true"]{background:var(--control-transparent-bgColor-hover,#818b981a)}
.gip-slash-hint{color:var(--fgColor-muted,#59636e);font-family:var(--fontStack-monospace,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:12px}
.gip-composer{border:1px solid var(--borderColor-default,#d1d9e0);border-radius:6px;background:var(--bgColor-default,#fff);color:var(--fgColor-default,#1f2328);font-family:var(--gip-font)}
.gip-composer:focus-within{border-color:var(--borderColor-accent-emphasis,#0969da);box-shadow:inset 0 0 0 1px var(--borderColor-accent-emphasis,#0969da)}
.gip-composer-prose{min-height:110px;max-height:60vh;overflow:auto}
.gip-composer-actions{display:inline-flex;align-items:center;gap:4px}
.gip-btn-attach{gap:4px;color:var(--fgColor-muted,#59636e)}
.gip-btn-attach:hover:not(:disabled){color:var(--fgColor-accent,#0969da);text-decoration:none!important}
.gip-btn-attach .gip-icon{flex:none}
.gip-composer-footer{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 8px;border-top:1px solid var(--borderColor-muted,#d1d9e0b3)}
/* Attachments: "Uploading…" chips and the drop highlight. */
.gip-uploading{display:inline-flex;align-items:center;gap:6px;max-width:100%;padding:1px 8px;border:1px solid var(--borderColor-default,#d1d9e0);border-radius:999px;background:var(--bgColor-muted,#f6f8fa);color:var(--fgColor-muted,#59636e);font-size:12px;line-height:18px;vertical-align:middle;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;user-select:none}
.gip-uploading::before{content:"";flex:none;width:10px;height:10px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:gip-spin .8s linear infinite}
.gip-uploading.ProseMirror-selectednode{outline:2px solid var(--borderColor-accent-emphasis,#0969da)}
@keyframes gip-spin{to{transform:rotate(360deg)}}
.gip-upload-status{color:var(--fgColor-accent,#0969da)}
.gip-editor,.gip-composer{position:relative}
.gip-editor.is-dragover::after,.gip-composer.is-dragover::after{content:"Drop to attach";position:absolute;inset:0;z-index:2;display:flex;align-items:center;justify-content:center;border:2px dashed var(--borderColor-accent-emphasis,#0969da);border-radius:6px;background:color-mix(in srgb,var(--bgColor-accent-muted,#ddf4ff) 85%,transparent);color:var(--fgColor-accent,#0969da);font:600 14px/20px var(--gip-font);pointer-events:none}
`;

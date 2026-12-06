/** Editor styles. The editable area also carries GitHub's own `markdown-body` class, so the
 *  content looks exactly like the rendered issue; these rules only add editor chrome. */
export const EDITOR_CSS = `
.gip-editor{position:relative;margin:4px 0 8px;border:1px solid var(--borderColor-default,#d0d7de);border-radius:6px;background:var(--bgColor-default,#fff);color:var(--fgColor-default,#1f2328)}
.gip-editor:focus-within{border-color:var(--borderColor-accent-emphasis,#0969da);box-shadow:0 0 0 3px var(--borderColor-accent-muted,rgba(9,105,218,.3))}
.gip-editor.is-saving{opacity:.7;pointer-events:none}
.gip-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:2px;padding:4px 6px;border-bottom:1px solid var(--borderColor-muted,#d8dee4);background:var(--bgColor-muted,#f6f8fa);border-radius:6px 6px 0 0}
.gip-tb-btn{min-width:28px;height:28px;padding:0 7px;border:0;border-radius:6px;background:transparent;color:var(--fgColor-muted,#57606a);font:500 13px/28px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;cursor:pointer;white-space:nowrap}
.gip-tb-btn:hover{background:var(--bgColor-neutral-muted,rgba(175,184,193,.2));color:var(--fgColor-default,#1f2328)}
.gip-tb-btn.is-active{background:var(--bgColor-accent-muted,rgba(84,174,255,.2));color:var(--fgColor-accent,#0969da)}
.gip-tb-primary{color:var(--fgColor-default,#1f2328)}
.gip-tb-sep{width:1px;height:18px;margin:0 4px;background:var(--borderColor-default,#d0d7de)}
.gip-tb-spacer{flex:1}
.gip-mount[hidden]{display:none}
.gip-prose{padding:12px 16px!important;min-height:96px;outline:none;font-size:14px}
.gip-prose>*:first-child{margin-top:0!important}
.gip-prose p.is-editor-empty:first-child::before{content:attr(data-placeholder);float:left;height:0;pointer-events:none;color:var(--fgColor-muted,#8c959f)}
.gip-prose ul[data-type="taskList"]{list-style:none;padding-left:0}
.gip-prose ul[data-type="taskList"] ul[data-type="taskList"]{padding-left:1.5em;margin:2px 0 0}
.gip-prose ul[data-type="taskList"] li{display:flex;align-items:flex-start;gap:8px;margin:2px 0}
.gip-prose ul[data-type="taskList"] li>label{flex:0 0 auto;margin-top:.3em;user-select:none}
.gip-prose ul[data-type="taskList"] li>label input{width:15px;height:15px;cursor:pointer;margin:0}
.gip-prose ul[data-type="taskList"] li>div{flex:1 1 auto;min-width:0}
.gip-prose ul[data-type="taskList"] li>div>p{margin:0}
.gip-prose ul[data-type="taskList"] li[data-checked="true"]>div>p{color:var(--fgColor-muted,#57606a);text-decoration:line-through}
.gip-prose table{display:table}
.gip-prose .selectedCell{background:var(--bgColor-accent-muted,rgba(84,174,255,.2))}
.gip-prose img{max-width:100%}
.gip-prose img.ProseMirror-selectednode{outline:2px solid var(--borderColor-accent-emphasis,#0969da)}
.gip-add-item{display:block;margin:-8px 0 12px 22px;padding:2px 6px;border:0;border-radius:6px;background:transparent;color:var(--fgColor-muted,#57606a);font:13px/20px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;cursor:pointer;opacity:.75}
.gip-add-item:hover{opacity:1;background:var(--bgColor-neutral-muted,rgba(175,184,193,.2));color:var(--fgColor-accent,#0969da)}
.gip-raw{display:block;box-sizing:border-box;width:100%;min-height:220px;padding:12px 16px;border:0;resize:vertical;outline:none;background:transparent;color:inherit;font:12px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.gip-banner{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 12px;font-size:13px;background:var(--bgColor-attention-muted,#fff8c5);border-bottom:1px solid var(--borderColor-muted,#d8dee4)}
.gip-banner--muted{background:var(--bgColor-muted,#f6f8fa);color:var(--fgColor-muted,#57606a)}
.gip-banner--danger{background:var(--bgColor-danger-muted,#ffebe9)}
.gip-banner>span{flex:1;min-width:200px}
.gip-footer{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border-top:1px solid var(--borderColor-muted,#d8dee4)}
.gip-hint{font-size:12px;color:var(--fgColor-muted,#57606a)}
.gip-hint kbd{font:11px ui-monospace,SFMono-Regular,Menlo,monospace;padding:1px 4px;border:1px solid var(--borderColor-default,#d0d7de);border-bottom-width:2px;border-radius:4px;background:var(--bgColor-default,#fff)}
.gip-actions{display:flex;gap:6px;margin-left:auto}
.gip-btn{padding:4px 12px;border-radius:6px;border:1px solid var(--borderColor-default,#d0d7de);background:var(--button-default-bgColor-rest,#f6f8fa);color:var(--fgColor-default,#1f2328);font:500 13px/20px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;cursor:pointer}
.gip-btn:hover{background:var(--button-default-bgColor-hover,#eaeef2)}
.gip-btn:disabled{opacity:.6;cursor:default}
.gip-btn-primary{background:var(--button-primary-bgColor-rest,#1f883d);border-color:transparent;color:#fff}
.gip-btn-primary:hover{background:var(--button-primary-bgColor-hover,#1a7f37)}
.gip-btn-danger{color:var(--fgColor-danger,#d1242f)}
.gip-btn-link{border:0;background:none;color:var(--fgColor-accent,#0969da);padding:4px 6px}
.gip-btn-link:hover{background:none;text-decoration:underline}
.gip-slash{position:fixed;z-index:2147483000;min-width:220px;max-height:300px;overflow:auto;padding:4px;border-radius:8px;border:1px solid var(--borderColor-default,#d0d7de);background:var(--overlay-bgColor,var(--bgColor-default,#fff));box-shadow:0 8px 24px rgba(140,149,159,.3);font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.gip-slash-item{display:flex;justify-content:space-between;gap:16px;padding:6px 10px;border-radius:6px;cursor:pointer;color:var(--fgColor-default,#1f2328)}
.gip-slash-item[aria-selected="true"]{background:var(--bgColor-accent-muted,rgba(84,174,255,.2))}
.gip-slash-hint{color:var(--fgColor-muted,#57606a);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
.gip-composer{border:1px solid var(--borderColor-default,#d0d7de);border-radius:6px;background:var(--bgColor-default,#fff);color:var(--fgColor-default,#1f2328)}
.gip-composer:focus-within{border-color:var(--borderColor-accent-emphasis,#0969da);box-shadow:0 0 0 1px var(--borderColor-accent-emphasis,#0969da)}
.gip-composer-prose{min-height:110px;max-height:60vh;overflow:auto}
.gip-composer-footer{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 8px;border-top:1px solid var(--borderColor-muted,#d8dee4)}
`;

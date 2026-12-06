# GitHub Projects UX pass: findings and fix plan

Tested 2026-12-06 in Microsoft Edge 158 (the user's own signed-in profile), on
`users/lakhbawa/projects/7` (table view + issue side pane) and the full issue page
`lakhbawa/castkro#232`. Writes to GitHub (saving bodies, ticking boxes, posting comments,
renaming) were **not** exercised, to avoid changing real issues.

## Fixed in this round (verified in Edge)

| Report | Root cause | Fix |
| --- | --- | --- |
| Nothing happens on Projects | `parseIssueRef` only matched `/owner/repo/issues/N`; the pane uses `?issue=owner\|repo\|N` | Parse the `issue` query param on `/users\|orgs/*/projects/*`; reset tags when the pane switches issue |
| Comments not editable | GitHub now nests `.markdown-body > .markdown-body.safe-html-box`; the permalink walk stopped at "2 bodies" | Ignore content wrappers when counting; also decode the comment id from the `comment-viewer-outer-box-IC_…` node id |
| (same cause) checkbox ticking / progress bar | `taskCheckboxes` used `closest('.markdown-body') === body`, which hit the inner wrapper | Resolve the owning body through wrappers |
| Layout shift while typing | Editor inserted the progress bar on each change; the core scan removed it again (count from the hidden body) → 50px jump every keystroke. Also the `+ Add item` widget key used its position, so it was recreated every keystroke | Scan skips bodies being edited; widget key is position-free. Measured: 20 layout shifts → 0 |
| Title input too small | GitHub's title area shrinks to its content; once the title is hidden, `width:100%` collapsed (868px → 456px) | Input keeps the title's measured width (now 896px) |
| New-comment box has no editor | Not implemented | Rich composer: mirrors GitHub's hidden textarea both ways, so Comment button, uploads, drafts and quote-reply keep working. Toggle in options; "Use plain markdown" per box. Mounts as soon as the box nears the viewport (no focus steal); survives GitHub's Write/Preview tabs |

## Round 2 (done, verified in Edge)

| Item | Result |
| --- | --- |
| Esc in Quick edit closed the Projects pane | Capture-phase Esc guard on window; Quick edit is also hidden inside Projects (GitHub's pane sidebar covers it) |
| False "can't be shown visually" banner on Jira-imported issues | Lossy check ignores `*`/`+` vs `-` bullets and rule styles (`sameMarkdownRendering`); verified gone on #231 |
| e2e "Esc cancels…" failure | Root cause: Tiptap autofocus is async, so an early Esc went to `<body>`. Editor now focuses synchronously. The e2e also used ⌘+End, which doesn't move on macOS; now ⌘+↓ |
| Rich composer only after focus | Mounts when the box nears the viewport |
| Edit box not instant | Frame on click, caret at click point, prefetch on pane open / hover (120 ms) / press, parallel API calls, session-cached permissions, idle preload. Pane description: 770 ms → 37 ms to editable; uncached comment: frame in 2 ms, editable ~570 ms (network) |
| Native GitHub look | Octicon toolbar, Primer tokens and button sizes, "Update comment" / "Update description", subtle hover with a pencil instead of the "Click to edit" pill |
| Checklist items too far apart | Two causes. (1) Saving a checklist that follows a bullet list wrote both with `-`, so GitHub merged them into one *loose* list (16px paragraph gaps per item); lists that directly follow another now alternate `-`/`*`. A list mixing plain and checklist items was also mangled into an empty `- [ ]` plus `1.` list; it is now split. (2) Editor CSS gave items flex + 2px margins (27px pitch); now 25px, like GitHub's markdown rendering |
| GitHub's own edit entry points | "… → Edit" (description and comments) and the title pencil open our editors |

## Open issues

### P3. Untested write paths (need a sandbox issue)
Not run against real data: view-mode checkbox ticking, saving description/comment, title rename, Ctrl/⌘+Enter posting from the rich composer, image paste/drop forwarding to GitHub's uploader. Suggested approach: create a throwaway issue in `castkro` (or a scratch repo), then run each path once in Edge.

### P3. Dark theme
GitHub's theme follows the account setting, not `prefers-color-scheme`, so this pass couldn't check it. Our CSS uses GitHub's `--bgColor-*` tokens with light fallbacks. Verify with the account set to dark.

## Not a bug
- The editor that once opened on its own came from the user clicking in the same browser during the automated run. It didn't reproduce in 3 retries.
- The narrow window (1000px) has no horizontal scroll and the toolbar wraps cleanly.

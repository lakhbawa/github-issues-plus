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

## Open issues, in priority order

### P1. Escape in Quick edit closes the whole Projects pane
- **Repro:** open an issue in the pane → ⚡ Quick edit → press Esc. Both the popover and the pane close.
- **Cause:** the popover doesn't stop Esc propagating; the Projects pane listens for Esc.
- **Fix:** in `quick-edit.tsx`, handle Esc in a capture-phase keydown on the popover root, then `preventDefault()` + `stopPropagation()` and close only the popover. Add the same guard to the body editor's cancel-confirm path.
- **Test:** e2e: open the popover inside a fixture with a document-level Esc listener and assert that listener never fires.

### P1. False "can't be shown visually" banner on Jira-imported issues
- **Repro:** open the editor on #231 or #225. The banner appears although nothing is lost.
- **Cause:** the body uses `* ` bullets and the editor writes `- `. `normalizeMarkdown` treats them as different. (Trailing two-space hard breaks already normalize.)
- **Fix:** for the *lossy check only*, normalize the leading list markers (`^(\s*)[*+] ` → `$1- `). Keep `dirty` detection strict so untouched bodies are never rewritten.
- **Test:** roundtrip unit test with the real #231 body shape.

### P2. Existing e2e failure: "Esc cancels without saving when nothing changed"
- Fails on the original code too (not a regression). The editor stays open after Esc in the fixture.
- **Investigate:** an Esc keydown reaching `handleKeyDown` while the draft/lossy banner holds focus, or `cancel()` being blocked by `isDirty` from a normalization mismatch in the fixture body.

### P3. Untested write paths (need a sandbox issue)
Not run against real data: view-mode checkbox ticking, saving description/comment, title rename, Ctrl/⌘+Enter posting from the rich composer, image paste/drop forwarding to GitHub's uploader. Suggested approach: create a throwaway issue in `castkro` (or a scratch repo), then run each path once in Edge.

### P3. Dark theme
GitHub's theme follows the account setting, not `prefers-color-scheme`, so this pass couldn't check it. Our CSS uses GitHub's `--bgColor-*` tokens with light fallbacks. Verify with the account set to dark.

## Not a bug
- The editor that once opened on its own came from the user clicking in the same browser during the automated run. It didn't reproduce in 3 retries.
- The narrow window (1000px) has no horizontal scroll and the toolbar wraps cleanly.

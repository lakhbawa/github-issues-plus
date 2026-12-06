# GitHub Issues Plus

A Chrome extension that makes editing GitHub issues feel like Jira:

- **Works in GitHub Projects**: everything below also works in the issue side panel of a Projects board or table.
- **Click to edit**: click the issue description *or any comment* to edit it in place. The editor opens instantly with the caret where you clicked. GitHub's own **… → Edit** menu item and the title pencil open these inline editors too.
- **Live-rendered editor**: the markdown is shown formatted while you type. There are no Write/Preview tabs. Typing `## `, `**bold**`, `- ` or three backticks formats the text straight away, and pasted markdown is rendered.
- **Fast checklists**
  - `[] ` + space starts a checklist. `Enter` adds the next item, and `Enter` on an empty item ends the list.
  - `Tab` / `Shift+Tab` indent or outdent an item. `Alt+↑/↓` move it up or down.
  - The `/` menu offers `/checklist`, `/heading`, `/table` and more.
  - A **+ Add item** button sits under every checklist.
  - Pasting several lines into a checklist item creates one item per line.
  - Boxes can be ticked **without opening the editor**; each tick saves straight away.
- **Checklist progress bar**: shows "3 / 7 done" above the description, and above comments with two or more items.
- **Rich new-comment box**: the "Add a comment" box gets the same live editor and checklists. GitHub's Comment button, uploads and drafts keep working (switch off in options, or per box with *Use plain markdown*).
- **Comments / History tabs**: the timeline is split into *All*, *Comments* and *History* tabs, like Jira. Choose which tab issues open on in options (Comments by default, or *Last used tab*). Links to a comment always show it.
- **Inline title editing**: click the title to rename the issue.
- **Sidebar quick edit**: one keyboard-driven popover for labels, assignees and milestone (on issue pages; in Projects, GitHub's panel sidebar already covers this).

## Install (development)

```bash
npm install
```

```bash
npm run build
```

Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose `dist/`.

The options page opens on first install. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) with **Issues: Read and write** for the repositories you want to edit, then paste it in. The token is stored only in `chrome.storage.local`. Only the service worker reads it, and it is sent only to `api.github.com`.

## Keyboard shortcuts in the editor

| Keys | Action |
| --- | --- |
| `/` | Command menu |
| `[]` + space | Start a checklist |
| `Ctrl/⌘+Shift+9` | Toggle checklist |
| `Alt+↑` / `Alt+↓` | Move a list item |
| `Ctrl/⌘+Enter` | Save |
| `Esc` | Cancel (asks first if there are changes) |

## Page speed

Only `content.js` (~8 KB gzipped, with a build-time budget of 12 KB) loads on GitHub pages, and it makes **no API calls** on page load. The one exception is opening an issue in a Projects panel, which fetches that description so clicking into it is instant.

- It uses no framework. It runs one debounced `MutationObserver` and a few delegated listeners on `window`.
- It writes to the DOM only when something changed.
- The editor (Tiptap/ProseMirror, about 210 KB gzipped) loads from the extension's local files when the browser is idle, and only on issue pages and in Projects panels. The quick-edit popover loads on first hover of its button.
- Resting the pointer on a body for 120 ms, or pressing on it, prefetches its markdown. Clicking shows the editor frame immediately, and editing unlocks as soon as the markdown arrives (measured in Edge: 37 ms when prefetched).
- The service worker keeps your login and per-repository write access in session storage, so a restarted worker needs one request, not three.

Measured on a fixture issue with 300 comments (headless Chromium), the extension adds about **2 ms of script** and roughly 5–10 ms of style and layout compared with an empty extension.

## How it works

```
src/
  background/service-worker.ts   all GitHub API calls; holds the token
  content/index.ts               tiny core: finds bodies, click-to-edit, checkbox toggles, title, progress bar
  content/dom.ts                 every GitHub selector (classic + React issue UI) in one place
  content/lazy/editor.tsx        live-rendered Tiptap editor (lazy chunk)
  content/lazy/quick-edit.tsx    labels/assignees/milestone popover (lazy chunk)
  lib/markdown/checklist.ts      line-level task-list engine (view-mode toggles change one character)
```

- **Which body is which?** A comment is identified by its permalink (`#issuecomment-123`), which both GitHub UIs render. The description is identified by its container.
- **Saving** goes through `PATCH /repos/{o}/{r}/issues/{n}` or `/issues/comments/{id}`. The new body is then rendered with GitHub's own `POST /markdown`, so it looks exactly like GitHub's output.
- **Conflict safety:** before saving, the latest version is fetched again. If someone else changed it, you choose between *Load their version* and *Overwrite with mine*.
- **Markdown fidelity:**
  - Untouched content is never rewritten: closing without changes sends nothing.
  - A single newline stays a newline, as GitHub renders it.
  - If a body holds something the visual editor can't show exactly (for example `<details>` HTML), a banner offers the `</>` markdown source instead.
- **Drafts** autosave per issue and comment, and are offered back if the tab closes before you save.
- **Permissions:** the editor opens only where you can edit: your own posts, or any post in repositories you can push to.

## Tests

```bash
npm test
```

Unit tests (Vitest) cover the checklist engine, URL parsing, finding bodies in both UIs, and markdown round trips through the real editor.

```bash
npm run e2e
```

The end-to-end test loads the built extension in Chromium against a fixture issue page and a mock GitHub API.

```bash
npm run typecheck
```

## Known limitations

- GitHub changes its markup from time to time. All selectors live in `src/content/dom.ts`, so fixes are usually a one-line change there.
- After a quick edit, the sidebar refreshes on GitHub's next live update, or straight away via the toast's *Refresh sidebar* button.
- Checklist items are reordered with `Alt+↑/↓`. Drag-and-drop is not built yet.
- Pull request comments are not covered yet; only issues are.

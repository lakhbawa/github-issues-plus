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
- **Rich comment and new-issue boxes**: the "Add a comment" box and the new-issue description (the *New issue* page and GitHub's *Create new issue* dialog) get the same live editor and checklists. Issue templates open formatted, with their empty `- [ ]` lines as real checkboxes, and are submitted unchanged unless you edit them. GitHub's Comment/Create buttons, Ctrl/⌘+Enter, uploads and drafts keep working (switch off in options, or per box with *Use plain markdown*).
- **Attachments everywhere**: in the comment and new-issue boxes and when editing a description or comment, attach files with the paperclip button, by pasting, or by dropping them anywhere on the box. The file goes where your cursor is, shows as an *Uploading…* chip until GitHub has it, and survives you typing meanwhile. Edits can't be saved until uploads finish.
- **Comments / History tabs**: the timeline is split into *All*, *Comments* and *History* tabs, like Jira. Choose which tab issues open on in options (Comments by default, or *Last used tab*). Links to a comment always show it.
- **Inline title editing**: click the title to rename the issue.
- **Find any issue instantly**: a *Find issue by title or #number* box on repo Issues lists, Projects boards and at the top of the toolbar popup. Type `232`, `#232`, `castkro#232`, a ticket key like `CK-105`, or a few words of the title in any order. Results update on every keystroke (1–10 ms), forgive typos, rank the current repo first, and are followed by GitHub's own search for matches in bodies and comments. On a Projects board, choosing a result opens it in the side panel. It covers the repos your token can access: each is indexed (titles and numbers only) the first time it's searched, then kept fresh with small incremental updates.
- **Tidier notifications inbox**: on github.com/notifications, a filter bar replaces GitHub's sidebar (Inbox/Saved/Done and the settings links included) and puts the useful filters in one place and lets you combine them: *About you* (For me, Assigned, Review requested, Mentioned, Participating, Created by me, with unread counts), type (*Issues & PRs* hides CI runs, *Issues* or *Pull requests* on their own, *CI*, *Security*; GitHub can't separate issues from PRs in a query, so for those two the page drops the other kind and loads further pages until the list is full), a repository picker and *Unread only*. Also, runs of identical rows (like 17 copies of the same failed CI run) collapse into one, with *Select all* to clear them with GitHub's own Done button. Rows that are about you get an accent bar.
- **Focused notifications**: a bell in GitHub's header, a badge on the toolbar icon and desktop alerts. A **Direct** tab holds what's about you (assigned, review requested, @mentions, activity on your issues and PRs, replies in threads you joined; each kind can be switched off in options). A quiet **Watching** tab holds the rest. CI runs and bot activity are filtered out by default, and you can mute a repository from the panel. Each row shows who did what (*@alice: looks good…*) and opens on that comment.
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

**Notifications** need a second token, because GitHub's notifications API doesn't accept fine-grained tokens. [Create a classic token](https://github.com/settings/tokens/new?scopes=notifications&description=GitHub%20Issues%20Plus%20notifications) with only the **notifications** scope; it can't read or change code or issues. It's stored the same way. Comment details for private repos come from your fine-grained token, so they show for repos that token covers. If your organization uses SAML single sign-on, authorize the classic token for it on GitHub.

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

Only `content.js` (~10 KB gzipped, with a build-time budget of 12 KB) loads on GitHub pages, and it makes **no API calls** on page load. The one exception is opening an issue in a Projects panel, which fetches that description so clicking into it is instant.

Notifications are polled by the service worker, not by pages: once a minute (or GitHub's `X-Poll-Interval`) with `If-Modified-Since`, so an unchanged inbox costs one free `304` per minute. Opening a GitHub page or the panel asks for a refresh at most every 20 seconds. Comment details are fetched once per changed unread thread (up to 10 per poll). The bell's count comes from a small storage key, and the panel itself (~8 KB gzipped) loads on first click.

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

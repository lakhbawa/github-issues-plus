# GitHub Issues Plus

**Edit GitHub issues the way you would in Jira or Notion: click, type, done.**

GitHub Issues Plus is a browser extension for Chrome and Edge. It lets you edit an issue's description, comments and title in place, in an editor that shows formatting as you type. Checklists are fast to write and tick. It also adds a quick way to jump to any issue and a quieter notifications inbox. It works on issue pages and in the issue side panel of GitHub Projects.

No server, no account and no tracking. The extension talks only to GitHub, using a token you create.

<p align="center"><img src="docs/screenshots/click-to-edit.png" alt="Editing an issue description in place: formatting toolbar, checklist, and Update description button" width="760"></p>

---

## What it does

| | |
| --- | --- |
| ✏️ **Click to edit** | Click an issue description or any comment and edit it right there. There are no Write/Preview tabs: what you type is shown formatted straight away. |
| ☑️ **Fast checklists** | Type `[] ` to start a checklist. Tick boxes without opening an editor, and see "3 / 7 done" progress above the issue. |
| 📎 **Attachments** | Paste, drop, or use the paperclip to attach screenshots and files. They land where your cursor is. |
| 💬 **Better comment and new-issue boxes** | The same live editor in "Add a comment" and on the New issue page, with issue templates opened formatted. |
| 🔎 **Find any issue instantly** | Type `#232`, `CK-105` or a few words of the title and get results as you type, typos forgiven. |
| 🗂️ **Comments / History tabs** | Split the long issue timeline into *All*, *Comments* and *History*. |
| 🔔 **Focused notifications** | A bell that shows only what is about you (assigned, mentioned, review requested) and a tidier notifications inbox. |
| ⚡ **Quick edit** | One keyboard-friendly popover for labels, assignees and milestone. |

Every feature can be switched on or off in the extension's options.

---

## Install

The extension isn't in the Chrome Web Store yet. You load it yourself, which takes about a minute. It works in Google Chrome (version 111 or newer) and Microsoft Edge.

### Download (easiest)

1. Go to the [**latest release**](https://github.com/lakhbawa/github-issues-plus/releases/latest) and download **`github-issues-plus-vX.Y.Z.zip`**.
2. Unzip it somewhere you'll keep it, for example `Documents/github-issues-plus`. The browser loads the extension from this folder, so don't delete it.
3. Open the extensions page:
   - **Chrome:** `chrome://extensions`
   - **Edge:** `edge://extensions`
4. Turn on **Developer mode** (top right in Chrome, left sidebar in Edge).
5. Click **Load unpacked** and choose the unzipped folder: the one that contains `manifest.json`.
6. Optional: pin it from the puzzle-piece icon in the toolbar.

**To update:** download the new zip and unzip it into the same folder, replacing the old files. Then click the reload ↻ button on the extension's card on the extensions page. Your settings and token are kept.

### Build from source

**You need:** [Node.js](https://nodejs.org/) 20 or newer and [Git](https://git-scm.com/).

```bash
git clone https://github.com/lakhbawa/github-issues-plus.git
cd github-issues-plus
npm install
npm run build
```

Then load the `dist/` folder with **Load unpacked**, as in steps 3–5 above. To update, run `git pull` and `npm run build`, then click reload ↻ on the extension's card.

---

## Set up (one time)

The options page opens by itself after install. You can also open it from the toolbar icon or by right-clicking the icon and choosing **Options**.

### 1. Connect a token for editing

The extension edits issues through GitHub's API, so it needs a personal access token.

1. Open the extension's options page and click the link to create a token. Or go to GitHub → **Settings** → **Developer settings** → [**Fine-grained personal access tokens**](https://github.com/settings/personal-access-tokens/new).
2. Under **Repository access**, choose the repositories you want to edit, or **All repositories**.
3. Under **Permissions → Repository permissions**, set **Issues** to **Read and write**.
4. Click **Generate token**, copy it, paste it into the options page and press Enter.

You'll see *Connected as @yourname*. For organization repositories, the organization may need to approve the token first.

### 2. Connect notifications (optional)

The bell and toolbar badge need a second token, because GitHub's notifications API only accepts classic tokens.

1. [Create a classic token](https://github.com/settings/tokens/new?scopes=notifications&description=GitHub%20Issues%20Plus%20notifications) with **only** the **notifications** scope. That scope can't read or change code or issues.
2. Paste it into the **Notifications** section of the options page.

If your organization uses SAML single sign-on, click **Configure SSO** next to the token on GitHub and authorize it for that organization.

---

## How to use it

### Edit a description or comment

- **Click** the issue description or any comment you're allowed to edit. The editor opens immediately, with the cursor where you clicked. GitHub's own **… → Edit** menu item opens it too.
- Type normally. Markdown shortcuts format as you type: `## ` makes a heading, `**bold**` makes bold, `- ` starts a list, and three backticks start a code block. Pasted markdown is formatted too.
- Press **Ctrl/⌘ + Enter** or click **Update description** / **Update comment** to save. Press **Esc** to cancel.
- Need the raw markdown? Click the **`</>`** markdown button at the right of the toolbar.
<img src="docs/screenshots/slash-menu.png" alt="The / command menu with Checklist, Heading, Bullet list, Code block, Table and more" width="640">

- Unsaved changes are kept as a draft. If the tab closes, you're offered the draft next time.
- If someone else edited the same text while you were typing, you choose between **Load their version** and **Overwrite with mine**, so nothing is lost silently.

### Checklists

- Type **`[]`** and a space to start a checklist. **Enter** adds the next item, and **Enter** on an empty item ends the list.
- **Tab** / **Shift+Tab** indents or outdents an item. **Alt + ↑ / ↓** moves it up or down.
- Click **+ Add item** under any checklist to add to the end.
- Paste several lines into an item to get one item per line.
- **Tick boxes without opening the editor**: just click a checkbox on the issue. It saves right away. Where GitHub shows its own interactive checklist (with a "…" menu on each item), GitHub saves the tick itself.
- A progress bar ("3 / 7 done") shows above the description, and above comments with two or more items.

<img src="docs/screenshots/issue-progress-tabs.png" alt="An issue with a '2 / 5 done' progress bar above its checklist, and All / Comments / History tabs below" width="640">

### Comment and new-issue boxes

The **Add a comment** box, the **New issue** page and GitHub's **Create new issue** dialog use the same live editor. GitHub's **Comment** and **Create** buttons, **Ctrl/⌘ + Enter**, saved replies and drafts all keep working. Issue templates open formatted, with their empty `- [ ]` lines as real checkboxes. Templates are submitted exactly as written unless you change them.

<img src="docs/screenshots/new-issue-attachments.png" alt="The New issue page with the live editor: a formatted checklist, an 'Uploading inbox-screenshot.png…' chip and an Attach files button" width="640">

Prefer GitHub's plain box? Click **Use plain markdown** under the editor, or switch the feature off in options.

### Attach files

In every editor (comments, new issues, and when editing a description or comment):

- **Paste** a screenshot, **drop** files anywhere on the box, or click the **📎 paperclip** (*Attach files*).
- The file goes where your cursor is (or where you drop it). It shows as an *Uploading…* chip until GitHub has stored it, then turns into the image or link. You can keep typing meanwhile.
- When editing a description or comment, **Update** waits until uploads finish.

Files are uploaded to GitHub exactly as GitHub's own editor uploads them, using your normal github.com sign-in.

<img src="docs/screenshots/drop-to-attach.png" alt="Dragging a file over the editor shows a 'Drop to attach' highlight" width="640">

### Rename an issue

Click the issue **title**, type the new one, and press **Enter**. Press **Esc** to cancel.

### Find an issue

A **Find issue by title or #number** box appears on a repository's Issues list, on Projects boards, and at the top of the toolbar popup.

- Type a number (`232`, `#232`), a repo and number (`castkro#232`), a ticket key from the title (`CK-105`), or any words of the title in any order.
- Results appear as you type and forgive typos. Issues from the current repository come first, followed by GitHub's own search for matches in bodies and comments.
- On a Projects board, choosing a result opens it in the side panel.

Typos are forgiven: *onbording* finds both onboarding issues, and *remindr email sent twise* still finds the reminder bug.

<img src="docs/screenshots/find-issue.png" alt="The Find issue box: typing the misspelled 'onbording' still finds both onboarding issues" width="640">

<img src="docs/screenshots/find-issue-typos.png" alt="Searching 'remindr email sent twise' finds 'Reminder email is sent twice for some workspaces'" width="640">

The first time you search a repository, the extension indexes its issue titles and numbers (nothing else). After that it keeps them up to date with small updates.

### Comments / History tabs

On an issue page, the timeline gets **All**, **Comments** and **History** tabs. In options, choose which tab issues open on: *Comments* by default, or *Last used tab*. A link to a specific comment always shows it.

### Quick edit labels, assignees and milestone

On an issue page, click **⚡ Quick edit** in the sidebar. Type to filter, use **↑ / ↓** to move and **Enter** to toggle. Apply with **Done** or **Ctrl/⌘ + Enter**, and close with **Esc**. In Projects, GitHub's own side-panel sidebar already does this, so the button isn't shown there.

<img src="docs/screenshots/quick-edit.png" alt="The Quick edit popover listing labels, assignees and milestone with a filter box" width="420">

### Notifications

- **Bell and badge:** a bell in GitHub's header and a count on the toolbar icon. Optional desktop alerts can be turned on in options.
- **Direct** tab: what's about you. This covers issues and PRs assigned to you, review requests, @mentions, activity on things you opened, and replies in threads you joined. Each kind can be switched off in options.
- **Watching** tab: everything else from repositories you watch, kept quiet.
<img src="docs/screenshots/notifications-bell.png" alt="The notifications panel: Direct and Watching tabs, with rows showing review requests, mentions and assignments, and who said what" width="420">

<sub>Screenshot shows sample notifications.</sub>

- CI runs and bot activity are hidden by default. You can mute a repository from the panel. Each row shows who did what (*@alice: looks good…*) and opens on that comment.
- **On github.com/notifications**, a filter bar replaces GitHub's sidebar. Combine *About you* (For me, Assigned, Review requested, Mentioned, Participating, Created by me), the item type (Issues & PRs, Issues, Pull requests, CI, Security), a repository and *Unread only*. Runs of identical rows, such as 17 copies of the same failed CI run, collapse into one. **Select all** then clears them with GitHub's own Done button.

<img src="docs/screenshots/notifications-inbox-filters.png" alt="The filter bar on github.com/notifications: Show (Inbox, Saved, Done), About you (For me, Assigned, Review requested, Mentioned, Participating, Created by me) and Refine (Issues & PRs, Issues, Pull requests, CI, Security, repository, Unread only)" width="760">

---

## Keyboard shortcuts

| Keys | Where | Action |
| --- | --- | --- |
| `Ctrl/⌘ + Enter` | Any editor | Save / comment / create |
| `Esc` | Any editor | Cancel (asks first if there are changes) |
| `/` | Editor | Command menu (`/checklist`, `/heading`, `/table`, …) |
| `[]` + space | Editor | Start a checklist |
| `Ctrl/⌘ + Shift + 9` | Editor | Toggle checklist |
| `Tab` / `Shift + Tab` | Checklist or list | Indent / outdent |
| `Alt + ↑` / `Alt + ↓` | Checklist or list | Move the item up / down |
| `Enter` | Title | Save the new title |
| `↑` / `↓`, `Enter`, `Ctrl/⌘ + Enter` | Quick edit | Move, toggle, apply |

---

## Privacy and permissions

- **Your tokens** are stored only in your browser (`chrome.storage.local`). Only the extension's background worker reads them, and it sends them only to `api.github.com`.
- **No servers of our own, no analytics, no tracking.** The extension talks only to GitHub. Attachment uploads go to GitHub's own upload service, the same as when you upload in GitHub.
- **The search index** (issue titles and numbers) is kept locally in your browser.
- **Browser permissions it asks for:**
  - Run on `github.com` pages.
  - Call `api.github.com`.
  - `storage`, for settings, drafts and the search index.
  - `alarms`, to check notifications once a minute.
  - `notifications`, for optional desktop alerts.
- **It only edits what you can edit**: your own posts, or anything in repositories you can push to.

---

## Troubleshooting

- **Clicking an issue does nothing:** check that your token covers that repository and has **Issues: Read and write**. For organization repositories, the organization may need to approve fine-grained tokens. Also check that **Click to edit** is on in options.
- **"Bad credentials" or "Resource not accessible":** the token expired or lacks access. Create a new one and paste it into options.
- **Notifications say a classic token is required:** the notifications API doesn't accept fine-grained tokens. Create a classic token with only the `notifications` scope (see [Set up](#2-connect-notifications-optional)).
- **Something looks off after GitHub changed its layout:** reload the page. If it's still broken, please [open an issue](https://github.com/lakhbawa/github-issues-plus/issues). GitHub's markup changes from time to time, and fixes are usually small.
- **Want GitHub's original behaviour for one box?** Click **Use plain markdown**, or switch that feature off in options.

## Known limitations

- Pull request comments aren't covered yet; only issues are.
- Checklist items are reordered with `Alt + ↑ / ↓`. Drag-and-drop isn't built yet.
- If an issue body uses something the visual editor can't show exactly (for example `<details>` HTML), a banner offers the markdown source instead, so nothing is changed by accident.
- After a quick edit, GitHub's sidebar refreshes on its next live update, or right away with the toast's **Refresh sidebar** button.

---

## For developers

### Commands

```bash
npm run build       # build to dist/
npm run watch       # rebuild on change
npm test            # unit tests (Vitest)
npm run typecheck   # TypeScript
npm run e2e         # end-to-end: built extension in Chromium against fixture pages and a mock API (needs Playwright)
```

### Releasing

Every push to `main` publishes a release automatically. Changes that touch only the README or `docs/` don't. The **Release** workflow typechecks, runs the tests, builds and zips the extension (`npm run package`), and publishes a GitHub Release with the zip attached.

Versions come from `public/manifest.json`. The first release of `0.1.0` is `v0.1.0`, and each later push bumps the patch number: `v0.1.1`, `v0.1.2`, and so on. To start a new series, raise the version in `public/manifest.json` (and `package.json`), for example to `0.2.0`. The **CI** workflow runs the same checks on pull requests.

### Project layout

```
src/
  background/service-worker.ts   all GitHub API calls; holds the tokens
  content/index.ts               small core: finds bodies, click to edit, checkbox ticks, title, progress bar
  content/dom.ts                 every GitHub selector (classic and React issue UI) in one place
  content/lazy/editor.tsx        live-rendered Tiptap editor (loaded on demand)
  content/lazy/composer.ts       rich comment and new-issue boxes
  content/lazy/uploads.ts        attachments: paperclip, drop target, uploads
  content/lazy/quick-edit.tsx    labels / assignees / milestone popover
  lib/markdown/checklist.ts      line-level task-list engine (a tick changes one character)
```

### How it works

- **Finding bodies:** a comment is identified by its permalink (`#issuecomment-123`), which both GitHub UIs render. The description is identified by its container.
- **Saving:** goes through `PATCH /repos/{o}/{r}/issues/{n}` or `/issues/comments/{id}`. The result is rendered with GitHub's own `POST /markdown`, so it looks exactly like GitHub's output. The latest version is fetched again just before saving to detect conflicts.
- **Markdown fidelity:** untouched content is never rewritten, and closing without changes sends nothing. A single newline stays a newline, as GitHub renders it.
- **Comment and new-issue boxes:** GitHub's textarea stays in the page, hidden, and remains the source of truth. That is why GitHub's buttons, uploads and drafts keep working.

### Page speed

- Only `content.js` (about 10 KB gzipped, with a build-time budget of 12 KB) loads on GitHub pages, and it makes no API calls on page load.
- The editor (Tiptap/ProseMirror, about 210 KB gzipped) loads from the extension's own files when the browser is idle, and only on issue pages.
- Hovering a body prefetches its markdown, so the editor unlocks almost instantly: 37 ms measured in Edge.
- Notifications are polled by the background worker, not by pages: once a minute with `If-Modified-Since`, so an unchanged inbox costs one free `304`.
- On a fixture issue with 300 comments, the extension adds about 2 ms of script and 5–10 ms of style and layout.

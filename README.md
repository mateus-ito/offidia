<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/logo-dark.svg">
  <img src="docs/media/logo.svg" alt="offidia logo: a book with a serif A on its cover" width="260">
</picture>

**A complete note-taking app in a single HTML file.**<br>
Your notes, the viewer and the editor travel together. Open the file in a browser and start writing:


no server, no install, no account, no subscription.

<a href="https://cr545l.github.io/offidia/"><img src="docs/media/try-in-browser.svg" height="56" alt="Try it in your browser"></a>&nbsp;&nbsp;
<a href="https://github.com/cr545l/offidia/releases/latest/download/offidia.html"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/download-dark.svg"><img src="docs/media/download.svg" height="56" alt="Download offidia.html (latest release)"></picture></a>&nbsp;&nbsp;
<a href="https://play.google.com/store/apps/details?id=tc.wo.limdh.offidia"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/android-dark.svg"><img src="docs/media/android.svg" height="56" alt="Get the Android app on Google Play"></picture></a>

[![Latest release](https://img.shields.io/github/v/release/cr545l/offidia?label=release&color=2383e2)](https://github.com/cr545l/offidia/releases/latest)
![One file](https://img.shields.io/badge/app-one%20HTML%20file-555)
![Runtime dependencies: 0](https://img.shields.io/badge/runtime%20dependencies-0-2ea44f)

<a href="https://cr545l.github.io/offidia/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.png">
    <img src="docs/media/hero-light.png" alt="offidia: a page with a cover image, the page tree in the sidebar and an English sample document" width="900">
  </picture>
</a>

</div>

> [!NOTE]
> The interface comes in English, Korean, Simplified Chinese, Japanese, Spanish, French,
> German, Brazilian Portuguese, Romanian, Arabic and Hebrew. Arabic and Hebrew mirror
> the whole interface from right to left. It follows your browser's language; to switch, open
> **Settings** (the gear at the bottom of the sidebar, or **Ctrl+,**) and choose **Language** under **This browser** › **General**.

## Why offidia

- **One file is the whole app.** `offidia.html` holds the editor and your document. Copy it, mail it,
  keep it on a USB stick or in git. Whoever opens it gets both the notes and the app that edits them.
- **It saves into itself.** In Chrome or Edge, press **✏️ Edit** and pick the same file once.
  From then on every change is written back into the file as you type. Only the document block is
  rewritten; the app code stays byte-for-byte the same.
- **The document is plain JSON.** It sits in a `<script type="application/offidia+json">` block, so a text
  editor, a script or an AI agent can read and change it. An editor that has the file open notices the
  change and reloads it.
- **It works offline.** Writing, search, databases, Mermaid diagrams and TeX math run on built-in code.
  Only things that point at the web, such as embeds or image links, need a connection.
- **Plugins travel with it.** Plugins are stored in the file too and run in a sandbox: they touch only what their
  permissions allow, and a plugin you did not install runs nothing until you allow it.

## Feature tour

### Write in blocks

Type `/` for the block menu (English names work: `/h2`, `/todo`, `/code`), or use Markdown at the start of
a line: `#`, `-`, `1.`, `[]`, `>`, `>>` (toggle), ` ``` ` and `---`. Inside a line, `**bold**`, `*italic*`,
`~~strike~~`, `` `code` `` and `$$math$$` turn into formatting as you type. Select text to get the
formatting toolbar: bold, italic, underline, strike, code, highlight, link, comment, math and colors.
Callouts can hold other blocks, and page titles take formatting, inline math and mentions. A link opens with one
click even while you edit; hover it to copy, change or remove it, or type a page name in the link box to link a page.

Right-to-left text works in any interface language. Each block takes its direction from its first letter, so an Arabic
or Hebrew paragraph lines up on the right, with its bullet, checkbox, toggle and indentation on the right too. To set a
block's direction yourself, use **Text direction** in the block menu (⋮⋮); turn on **Always show direction controls** in
**Settings** to see it on every block. Code blocks always run left to right.

The top bar shows **● Saved · offidia.html**: the edit has already been written to the file.

![Typing a heading with the slash menu, a bullet with Markdown shortcuts, a to-do, then highlighting text from the toolbar and checking the to-do](docs/media/editing.gif)

### Databases with many views

A database is a set of pages with properties. Show the same rows as a **table, board, list, gallery,
calendar, timeline** (day to year), **chart** (bar, line, donut), **form** or **feed**.

- Properties: text, number, select, multi-select, status, date and date ranges, checkbox, URL, email,
  phone, files, person, created and edited time, created and edited by, auto ID, **formula**, **relation**,
  **rollup** and **button**.
- Formulas follow Notion's formula 2.0: `let`, list functions such as `map`, `filter` and `sort`, `formatDate`
  with Moment-style tokens, `style` and more. The formula editor lists every function and previews the result on a row.
- Buttons run steps: add a page, edit properties, open a page, ask to confirm. A button block can run the same steps.
- Filters with and/or groups, multi-level sorts, grouping, frozen and wrapped columns, and per-column totals,
  averages and counts.
- Select a range of cells to edit, copy, paste or clear them together (**Ctrl+D** fills them from the first cell),
  and double-click a column edge to fit its content. Right-click any row, or use ⋯ on cards and list items, for row
  actions; drag a box over cards on a board, calendar or other view to select several.
- Inline and linked views load the first rows (50 in a table, 25 per board column) and show **Load more** for the rest.
- Property descriptions, a copy button on values, and a first day of the week for calendars and weekly groups.
- Sub-items, dependencies on the timeline, row templates, automations, linked views on other pages,
  and CSV import, export and merge.

![Switching the Launch Plan database between table, board, calendar, timeline and chart views](docs/media/db-views.gif)

### Every row is a page

Drag a card to change its status. Open a row in a side peek, a centered window or as a full page,
edit its properties there, and write notes in its body.

**Customize layout** sets how every row page of a database looks: pin properties under the title, group the rest
into sections, hide them (always, or only when empty), move them to a side panel, or add tabs that show related
rows from another database.

![Dragging a card to another column on the board, opening a row in the side peek and changing its status](docs/media/db-board.gif)

### Code, diagrams and math

Syntax-highlighted code, Mermaid flowcharts and sequence diagrams, TeX equations (block and inline), simple
tables (select a range of cells to color, copy or clear them), multi-column layouts, toggles and toggle headings,
callouts, quotes, buttons, synced blocks, a table of contents and breadcrumbs. Media blocks cover images, video,
audio, files, PDFs, web bookmarks and embeds (YouTube, Vimeo, Figma, Google Maps, CodePen).

![Scrolling through the Block Gallery page: code, a Mermaid diagram, an equation, a table, columns and a toggle heading being folded](docs/media/blocks.gif)

### Find anything

**Ctrl+P** searches titles, text, comments and database values, and narrows results by scope, location,
type and date. Backlinks, favorites and recently visited pages keep related notes one click away.

![Opening search from the sidebar, typing "launch" and jumping to a matching database row](docs/media/search.gif)

### Tags, the sidebar and your tasks

Give a page or a database row tags with **Add tag** above its title. Tags can nest: `project/offidia` also turns up
when you look for `project`. Click a tag to search for every page that has it, or type `#tag` in search.

The sidebar has **Favorites**, **Recent** and **Pages** sections. Fold them, change their sort order, limit how many
pages they show, move them up or down, or hide them. **Library** lists every page of a section in one window, with
search and sorting, and brings hidden sections back. **Tasks** gathers the to-do blocks from every page, so you can
check them off, edit them or add new ones in one place. Database views unfold under their database in the page tree.
With the sidebar folded, move the mouse to the left edge to peek at it, which also works while you drag a block or page.

The **right sidebar** (the button at the end of the top bar, or Ctrl+Alt+B) keeps the page's table of contents, its
backlinks and the tree of all tags beside the page. Rename, merge or remove a tag everywhere from its ⋯ menu. Plugin
panels open there too. In **Settings › Style › Status position** you can move the save status to a bar at the
bottom of the window, which also counts words.

![Tagging Weekly Sync team/meetings, clicking the tag to search it and widening the search to #team, which also finds Launch Plan, then checking off a to-do in Tasks and seeing it under Completed](docs/media/tags.gif)

### Make it yours

Covers (colors, gradients, your own images) with adjustable position, emoji, line icons (the full Lucide set, in any
text color) or image icons, serif or monospace fonts, small text, full width, page lock, and light or dark themes
(**Ctrl+Shift+L**). **Settings** (**Ctrl+,**) also holds the language, the date format of your region and the first
day of the week.

Fonts come in two kinds. Under **Settings** › **This document** › **General** › **Fonts**, add font files (woff2, woff, ttf or otf) to the
document. They are stored inside the HTML file, so the text looks the same on every computer. Pick an added font for one
page under **•••** › **Style**, or make it the document's default. Under **Settings** › **Style** › **Fonts**, set
the interface, text and code fonts from fonts installed on your computer. These apply in this browser only.

![Adding a gradient cover to a page, then switching the theme to dark in Settings and opening the Launch Plan database](docs/media/look.gif)

### Bring your notes in

Click the **Import** button at the bottom of the sidebar and choose files or a whole folder. In edit mode you can
also drop them on the window.

- **Notion**: an export zip (Markdown & CSV or HTML), or **From Notion…**, which skips the zip. Paste the secret of
  a Notion internal integration and offidia reads the pages you shared with it straight from the Notion API:
  sub-pages, databases with their property types, relations and views, linked views, and uploaded images and files.
  Notion's built-in icons become the closest line icon in the same color. Authors, editors, people mentions and
  person properties point to the document's members (rename them with **Members…** in the document menu), and open
  comments come along. The browser talks to Notion directly; there is no server in between. If an import is cut
  off, running it again reuses what was already downloaded.
- **Paste from Notion**: blocks copied in Notion keep their types, formatting, colors and callouts.
- **Obsidian**: the vault folder (**Choose folder…**) or its zip. Wikilinks, callouts, highlights, embedded
  attachments and folder notes come along, and Bases become databases with their views and filters.
- **Another offidia notebook**: **From offidia…** lists the pages of another `offidia.html` so you can pick
  the ones to bring over. Links to pages you leave behind become plain text, and the notebook's page templates
  and custom emoji can come too.
- **A folder** of notes becomes a page, with its subfolders as sub-pages.
- Markdown and plain text, HTML, CSV/TSV (as a new database), Word (`.docx`) and Evernote (`.enex`).

While a long import runs, fold its window away and keep writing, or open a read-only preview of the pages read so
far. Everything goes into the document at once at the end, and a single undo takes it back out.

![Importing an Obsidian vault folder: notes with wikilinks, a callout and an image, and a Base that becomes a database with two views](docs/media/import.gif)

![Picking two pages from another offidia notebook in the From offidia dialog and importing them with their sub-pages and rows](docs/media/import-offidia.gif)

### Take them out

**Export** writes a page, a page with its sub-pages, or everything in one of four formats:

- **offidia document**: one HTML file with the app, holding only the pages you export and their databases.
  Whoever gets it can open and edit it in a browser. Links to pages you left out become plain text.
- **Markdown** (databases as CSV), **HTML** (read-only) or **PDF**, zipped when there is more than one file.

**Include linked pages** adds the pages they mention or link to, one level deep, and keeps those links working.
Export from the document menu (click the notebook name at the bottom of the sidebar), or from a page's ⋯ menu to
export that page without opening it.

The document menu also has **Download a copy**, which saves a new `offidia.html` with your current notes inside,
**New document…**, which starts a blank document in its own file and leaves the open file alone, and
**Split document…**, which moves some pages into a new HTML file and keeps the links between the two files.

### Let AI do the editing

Open the AI chat with the button at the bottom-right or **Ctrl+J**, then ask about the page or hand it a task.
The AI works with the same building blocks you do: it reads pages, writes and rearranges blocks, creates and
moves pages, adds rows and changes properties and views in databases, and leaves comments. Before each change it
shows what will be added or replaced and waits for **Allow**, **Allow all in this chat** or **Deny**. Set the
button under the input to **Read only** to keep it from changing anything. Each change is one step in the
undo history, so **Ctrl+Z** takes it back.

The chat starts with the current page; add other pages with `@`. Attach images with the paperclip button, or paste
or drop them into the chat; the AI can also look at the images in your pages (screenshots, diagrams, scanned text)
when a question needs them. It uses your own OpenAI, Anthropic (Claude), or OpenRouter API key, any other
[OpenAI-compatible service](#use-another-openai-compatible-service), a local model server such as Ollama or LM Studio, or an
[OpenCode](https://opencode.ai) server (Settings › **AI** › **AI provider**). The key, the chat history and attached
images stay in your browser and are never written into the file. A local server keeps everything on your computer
and works offline; allow the page in its CORS setting (Ollama: `OLLAMA_ORIGINS=*`, LM Studio: **Enable CORS**) and
give the model a context length of 32k tokens or more. To use images with a local server, pick a model that reads
images (a vision model).

#### Use another OpenAI-compatible service

Any service or gateway with an OpenAI-compatible Chat Completions API works without a change to Offidia:

1. Open Settings › **AI** and press **Add provider**.
2. Enter a name, the server address (the base URL, such as `https://api.example.com/v1`) and your API key.
3. Press **Test connection** to get the model list, then choose a model. If the service has no list, type the model name.
4. Press **Check now** under the model. It sends one short request, which checks the key and whether the model can use tools.

You can add as many as you like and switch between them in the chat's model menu. The service must allow calls from a
browser (CORS), including from a page opened as a file (origin `null`). Your chats and page content are sent to the address
you enter, so add only services you trust. The key stays in your browser, like the other keys.

#### Use OpenCode

To chat through OpenCode with the models you have connected there, start its server and enter the address and password
under **OpenCode**:

```bash
OPENCODE_PASSWORD=<password> opencode serve --port 4096 --cors null
```

`--cors null` is for a page opened as a file; for a hosted page use its origin (such as `--cors https://example.com`),
and leave the option out for a page on `localhost`. Each question runs in a temporary OpenCode session that can use
Offidia's tools and the MCP servers and skills set up in OpenCode, and is deleted afterwards. OpenCode runs the MCP tools,
and an approval card in Offidia asks before each call unless you allow them all for that chat. A skill asks the first time
it loads in a chat. A tool or skill saved as always allowed in OpenCode is blocked here, because OpenCode would use it
without asking. OpenCode's own shell and file tools are turned off, so a skill that runs commands or reads other files
works only in part. OpenCode adds the instructions of the folder it runs in (such as `AGENTS.md`), so start it in an empty
folder if you do not want them. Tested with OpenCode 2.6.7; attaching the tools relies on an API that OpenCode marks as
experimental.

To use tools from an MCP server (Streamable HTTP), open Settings › **MCP** (or the chat's model menu › **MCP servers…**),
add a server with its URL and an optional Bearer token, test the connection and pick the tools to enable. Changes are
saved right away, and each server has an on/off switch. MCP tools ask for permission
before every call like write tools, are hidden in **Read only** mode, and are never undone by **Ctrl+Z** because
they act outside the file. The browser calls the server directly, so the server must allow this page with CORS.
Addresses and tokens stay in the browser and are never written into the file.

![Asking the AI chat to summarize Weekly Sync and move its action items to Launch Plan: it reads both pages, asks before adding a summary callout and three rows, and the new tasks appear in the Launch Plan table](docs/media/ai-chat.gif)

### Edit pages in Neovim

The optional [Offidia CLI](cli/README.md) lets you search page paths and tags with fzf, press Enter
to edit a page as Markdown, and use `:w` to save to the local HTML notebook without leaving Neovim.
Edit table cells directly or press `gf` on a database row to open its page. Save and press Backspace
to return. In the picker, press Ctrl-N to create a page or Ctrl-A to add a child.

The [Neovim plugin](cli/README.md#use-offidia-inside-neovim) opens the picker in a floating
window. Each note gets its own buffer, with Ctrl-O and Ctrl-I navigation and automatic refresh
when the file changes externally.

### Meeting notes from a recording

Type `/meeting` to add a meeting notes block, then record with the microphone or upload an audio file. The audio is
transcribed while you record; when you stop, your AI provider writes a summary with decisions and action items as
ordinary blocks, using the notes you typed under the block. Transcription uses your OpenAI key, a Groq key or your own
server with an OpenAI-compatible `/audio/transcriptions` endpoint (Settings › **Speech recognition**).
Recordings stay in your browser until they are transcribed, so a closed tab or a failed request can be resumed from
the block. Only the microphone is recorded: other people in a video call are heard only through your speakers.
Speakers are not told apart, and recording is not available in the Android app yet (uploading a file is).

### Let other tools edit the file

Because the document is JSON inside the file, anything that can write a file can update your notes.
Here a small script opens the same `offidia.html` through its own file handle and rewrites only the
document block: first it adds a task, then it marks two tasks done. The open editor checks the file every
second, reloads the change and says **Loaded changes from the file**.
If both sides changed, it asks which version to keep.

This also works while you save to a cloud with **Also save to this HTML file** on: the change loads on screen and
goes on to the cloud. A change made while offidia was closed is picked up when you open the file and reconnect.

![A script adds a "Write the README" task and completes two others by editing the file; the board updates without a page refresh](docs/media/agent.gif)

### Extend it with plugins

A plugin can add commands with shortcuts and toolbar buttons, slash items, custom blocks and whole page types,
database views, right sidebar panels, status bar items, formula functions, tools for the AI chat, settings and styles. Install one from
Settings › **Plugins**: **Browse…** a plugin list, or **Install…** from a file or an address (a GitHub repository
address works as it is). A link that ends in `?plugin=<address>` offers to install that plugin.

Custom blocks connect to your data the way Notion's do: you pick the database and which property fills each slot, and the
block reads and changes only that. They also work as modules in the layout of database pages. No code needed: choose
**Build with AI**, describe the block, review its permissions and code, and it is in your document.
See [docs/plugins.md](docs/plugins.md#connected-data).

![Browsing the example plugin list in Settings › Plugins, reviewing what Mini chart can do before installing it, then adding a mini chart block with /mini and switching it from bars to a donut](docs/media/plugins.gif)

Plugins are stored inside the HTML file, so they travel with it: copies, updates, cloud and WebDAV sync and the
Android app all carry them. Each one runs in a sandboxed frame with no access to the offidia page, this browser's
storage (AI keys, cloud tokens) or your files:

- It reads the document only with `doc:read`, and changes it only with `doc:write`, in edit mode and with undo.
- It reaches the network only at the addresses it declares, and uses your AI provider without ever seeing the key.
- You see its permissions before it runs. A plugin that arrives with a file from someone else, a sync or an agent
  runs nothing until you allow it in this browser, and a change to its code asks again.
- Turn off **Run plugins** in the same settings, or add `?plugins=off` to the address, to stop every plugin.

The plugin API is in [docs/plugins.md](docs/plugins.md); example plugins are in
[offidia-plugin-demo](https://github.com/cr545l/offidia-plugin-demo).

### And more

- **Comments** on a selection, a block or the whole page, with replies and resolve.
- **Version history**: snapshots are kept while you edit; compare an old version with the current one and restore it.
- **Trash** for deleted pages and their sub-pages, cleaned up after 30 days by default.
- **Templates**: meeting notes, to-do list, journal, project plan, reading list and weekly plan, plus your own pages saved as templates.
- **Mentions**: link pages with `[[` or `@`, insert dates with `@today` or `@tomorrow` and set reminders
  that show up in the sidebar **Inbox**, add emoji with `:name:`.
- **Cloud saving**: choose **Connect to cloud / file / WebDAV…** in the document menu to save to Dropbox or Google Drive
  as you type, straight from the browser. You register your own Dropbox or Google app once and enter its credentials.
  While connected, edits go to the cloud file. In Chrome or Edge, with the file opened from your disk, turn on
  **Also save to this HTML file** (in the connect dialog or the connection menu) to keep that file up to date as
  well, even while you are offline; this also works for a WebDAV URL connection. Otherwise the HTML file you opened
  keeps the content it had before you connected: open it again in the same browser and it offers to reconnect and
  load the latest content, or to go on editing without the cloud. Long saves, uploads and downloads show their progress.
- **WebDAV server saving**: put `offidia.html` on a WebDAV server (for example Apache `mod_dav`, rclone `serve webdav`
  or WsgiDAV) and open it from there. offidia sends an `OPTIONS` request for the file, and if the server answers with a
  `DAV` header, every edit is written back to the same address with `PUT`, guarded by `If-Match` so a save made
  elsewhere is never overwritten silently. Sign-in is left to the browser's own HTTP authentication; offidia never
  sees or stores your password. This works in any browser, including Firefox and Safari.
- **Connect by WebDAV URL**: use the same document menu to enter the direct HTTPS URL of an existing Offidia HTML file.
  For a cross-origin connection, the server must allow CORS requests for `GET`, `HEAD`, and `PUT`, allow
  `Authorization`, `If-Match`, and `Content-Type` request headers, and expose a strong `ETag`.
  The last address without a query string is remembered for the next connection. Optional basic-auth credentials
  stay in memory for the current connection.
- **Undo and redo**, including imports and version restores.

## Getting started

1. Download `offidia.html` from the [latest release](https://github.com/cr545l/offidia/releases/latest),
   or build it yourself: clone this repository and run `node tools/build.mjs` (Node.js only, no packages).
2. Open it in **Chrome** or **Edge**.
3. Click **✏️ Edit** in the top-right corner and choose the same `offidia.html` file to allow writing to it.
   Your changes are now saved into the file as you type. Next time you open it, the browser only asks to confirm the permission.

Firefox and Safari do not have the File System Access API, so they cannot write back into the file.
Edit as usual and press **Ctrl+S** to download an updated copy; until then, unsaved changes are kept in the browser.
Changes that are not in the file yet, images included, stay in the browser as a draft, and offidia offers to restore them the next time you open the file.
To skip that question, turn on **Settings** › **General** › **Automatically restore changes**. offidia still asks when the file
has changed in the meantime, when it is linked to a cloud file, or when older drafts are left over.
A draft is a safety net, not a save: clearing the browser's site data or using a private window removes it.
If you open the file from a WebDAV server instead, any browser saves straight back to the server (see **WebDAV server saving** above).

Brave ships with that API turned off. Enable `brave://flags/#file-system-access-api` and restart Brave to save into the file as in Chrome.

To keep separate notebooks, copy the file, or choose **New document…** in the document menu for a blank one.
Each file carries its own document.

> [!TIP]
> **Keeping your notebook in Google Drive?** Drive does not preview HTML files. Install
> [Drive HTML Viewer](https://chromewebstore.google.com/detail/drive-html-viewer/ekibjoidfdomfnaifepmdnjloapjmknl)
> for Chrome and `offidia.html` opens rendered right in Drive, so you can use your notes without downloading the file first.

### On Android

Install offidia from [Google Play](https://play.google.com/store/apps/details?id=tc.wo.limdh.offidia). For a device without Google Play, each release also carries the app as `offidia.apk` ([download the latest](https://github.com/cr545l/offidia/releases/latest/download/offidia.apk)).

<p align="center">
  <img src="docs/media/mobile-light.png" alt="offidia on an Android phone in the light theme: the Getting started page, the Tasks board and the page tree in the sidebar" width="900"><br>
  <img src="docs/media/mobile-dark.png" alt="offidia on an Android phone in the dark theme: the Getting started page, the Tasks board and the page tree in the sidebar" width="900">
</p>

The Android app bundles the editor and keeps your documents on the device, so your notebook works offline.
Keep several documents in the app's library, open an `offidia.html` or JSON file from Android's file picker,
or connect a document to a WebDAV server to sync it automatically. Reminders set on dates in your notes
arrive as native Android notifications, even while the app is closed; tapping one opens its document, page
and block. The app asks for notification permission the first time you set a reminder, and **Settings** ›
**General** › **Notifications** turns them on or off. By default reminders can be a few minutes late; allow
**Alarms & reminders** in Android settings to get them on time. A document you only opened from Dropbox or
Google Drive, without a copy on the device, has no notifications.

## Updating

When a newer release is out, a **New version 1.5.0** badge appears in the top bar.
Click it to read the release notes, then press **Apply** to update the file in place, or
**Download a copy (new version)** to get a new `offidia.html` with your current document inside.

- If the page is connected to its file (Chrome or Edge), **Apply** downloads the new app, puts your current
  document into it, writes the result back into the same file and reopens it. Only the app part changes;
  your notes come along as they are, including edits that were not saved yet.
- If the page is not connected yet, the browser first asks for write access to the file, the same way
  **✏️ Edit** does.
- If the page is connected to Dropbox or Google Drive, **Apply** asks you to pick the HTML file you opened and updates
  it there; the cloud connection stays. Opened from a web address, **Apply** updates an offidia file you pick.
- If the page was opened from a WebDAV server and is connected to it, the new version is written back to the same
  address on the server and the page reloads.
- Otherwise Firefox and Safari, which cannot write files, offer only the new copy. Replace your old file with it.

In the Android app, the badge leads to a new app instead, since the editor is part of the app and your documents stay on
the device. If the app came from Google Play, **Update** runs Google Play's in-app update, and the badge appears only once
Google Play has the new version. Otherwise **Download APK** opens the release's `offidia.apk` in the browser; open the
download to install it. Android installs an APK over the app only when both are signed with the same key.

offidia asks GitHub for the latest release a few seconds after it opens, at most once every 12 hours,
and remembers the answer, so the badge also shows offline. You can turn this off in Settings ›
**About · Updates**, where **Check for updates** also lives. If the download fails, get `offidia.html` from the releases
page and choose it with **Choose a new-version file…**.

## Keyboard shortcuts

Press **Ctrl+Shift+/** in the app for the full list, or see Settings › **Keyboard shortcuts**. On a Mac, use ⌘ instead of Ctrl.

| Action | Shortcut |
| --- | --- |
| Switch between view and edit mode | Ctrl+Alt+E |
| Search pages | Ctrl+P |
| New page / open the current page in a new window | Ctrl+Alt+N / Ctrl+Alt+Shift+N |
| AI chat | Ctrl+J |
| Back / forward | Ctrl+[ / Ctrl+] |
| Go to the parent page | Ctrl+Shift+U |
| Show or hide the sidebar | Ctrl+\ |
| Show or hide the right sidebar | Ctrl+Alt+B |
| Light / dark theme | Ctrl+Shift+L |
| Save now | Ctrl+S |
| Settings | Ctrl+, |
| Version history / save a version now | Ctrl+Alt+H / Ctrl+Alt+S |
| Block menu | `/` |
| Turn into text, heading 1–3, to-do, bullet, numbered, toggle, code | Ctrl+Shift+0…8 (or Ctrl+Alt+0…8) |
| Indent / outdent | Tab / Shift+Tab |
| Move block up / down | Ctrl+Shift+↑ / ↓ |
| Duplicate block | Ctrl+D |
| Check a to-do, open or close a toggle | Ctrl+Enter |
| Open or close all toggles | Ctrl+Alt+T |
| Comment | Ctrl+Shift+M |
| Bold, italic, underline, code, link | Ctrl+B, I, U, E, K |
| Strikethrough / highlight | Ctrl+Shift+S / Ctrl+Shift+H |
| Inline math | Ctrl+Shift+E |
| Undo / redo | Ctrl+Z / Ctrl+Shift+Z |

## For scripts and AI agents

### The document block

```html
<script type="application/offidia+json" id="offidia-doc">
{"format":"offidia/notes","version":1,"docId":"…","title":"…","home":"p-home","pages":[…],"assets":{…}}
</script>
```

- Every `<` inside the JSON is written as `\u003c`, so the block can never close itself early.
- A large document (more than 64 MB of images and files) keeps each image or file in its own block right
  after the document block, and its JSON has no `"assets"`:
  `<script type="application/offidia+asset" data-key="img-…">data:image/webp;base64,…</script>`.
  Each block holds one asset, so one file can hold gigabytes without hitting the browser's string limit.
- Installed plugins follow as `<script type="application/offidia+plugin" data-id="…">` blocks. They are not part of
  the document JSON, so editing the document cannot add or change plugin code (see [docs/plugins.md](docs/plugins.md)).
- A page is `{ "id", "title", "icon", "parent", "blocks": [...] }`. A database is a page with a `db` field
  (`{ "props", "views" }`); its child pages are the rows, with their values in `props`.
- Blocks look like `{ "type": "p", "html": "…" }`, `{ "type": "code", "text": "…", "lang": "js" }` or
  `{ "type": "equation", "tex": "…" }`. Nesting uses `indent`.
- The comment at the top of `offidia.html` starts with a guide for editing the file directly (what to change, what to
  leave alone, how to save, with a script example), then documents every field: blocks, mentions, dates, comments,
  databases, trash, templates and history. An agent that opens the file finds the rules there.

### `window.offidia`

```js
offidia.version            // '1.4.248': major.minor.revision
offidia.doc()              // a deep copy of the document
offidia.loadDoc(json)      // replace the whole document (can be undone)
offidia.setMode('edit')    // or 'view'
offidia.status()           // { mode, connected, file, dirty, conflict, error, … }
offidia.flush()            // write pending changes to the file now
offidia.exportFiles({ format: 'md', scope: 'all' })   // [{ name, data }] without downloading
offidia.importFiles(files) // import File objects, like the Import dialog
offidia.importOffidia(file, { only: ['p-…'] })  // merge picked pages from another offidia document
offidia.importNotion({ token })                  // import from the Notion API
// also: serialize(), docText(), export(), zip(), isTrashed(), livePages(), trash.*, templates.*, history.*
```

## Development

`offidia.html` is a build output and is not committed. Edit the files in `src/` and rebuild.

```text
src/
  index.html    page skeleton with build markers
  doc.json      starter document
  css/*.css     styles, in the order listed in css/order.txt
  js/*.js       scripts, in the order listed in js/order.txt (joined into one scope, no modules)
tools/
  build.mjs     src/ → offidia.html
  split.mjs     offidia.html → src/ (for changes that arrive as a single file)
  test.mjs      runs tests/*.test.js in headless Chromium
  icons.mjs     regenerates the bundled Lucide icons (the UI subset, and with tags.json the full page-icon set)
  twemoji.mjs   regenerates the bundled Twemoji images for the emoji the app uses
  i18n.mjs      checks the translation dictionaries for missing or unused strings (--sync rewrites them)
  release.mjs   publishes a GitHub release (the Publish command), with offidia.html and the Android app
  android-apk.mjs  builds the signed Android release APK (offidia.apk) that release.mjs attaches, and the Google Play bundle (.aab), which stays on your PC
  release-notes.mjs  release notes: from commit subjects, or written by OpenAI in GitHub Actions
docs/
  plugins.md    the plugin API
CONTRIBUTING.md  what to know before opening a pull request, such as when a new AI provider is accepted
mobile/         the Android app (Capacitor) that bundles the editor; see mobile/README.md
```

```bash
node tools/build.mjs              # build offidia.html from src/
node tools/build.mjs --check      # exit 1 if offidia.html does not match src/
node tools/build.mjs --keep-doc   # rebuild the app but keep the document already in offidia.html
node tools/build.mjs --reset-doc  # rebuild with the starter document from src/doc.json
```

The build uses only Node built-ins. The tests need `playwright-core`, installed outside the repository:

```bash
mkdir ~/offidia-pw && cd ~/offidia-pw && npm init -y && npm i playwright-core
npx playwright-core install chromium
NODE_PATH=~/offidia-pw/node_modules node tools/test.mjs   # run from the repository root
```

## Support

If offidia is useful to you, you can buy me a coffee. It helps me keep improving it.

<a href="https://buymeacoffee.com/cr545l7"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

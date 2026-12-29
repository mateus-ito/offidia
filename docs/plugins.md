# offidia plugins

A plugin can add to an offidia document:
- commands, with keyboard shortcuts and toolbar buttons
- slash items
- custom blocks and whole page types, connected to the databases and pages you pick
- modules in the layout of database pages
- database views
- panels in the right sidebar
- items in the status bar
- formula functions
- AI calls and tools for the AI chat
- settings
- styles

Installed plugins are stored **inside the document's HTML file**, so they travel with it: copies, updates, cloud and WebDAV sync and the Android app all carry them.

Plugins run in a sandbox. That is the difference from most note apps:

- **No access to offidia or the browser.** A plugin runs in an `<iframe sandbox="allow-scripts">` with an opaque origin. It cannot touch the offidia page, this browser's `localStorage` (AI keys, cloud tokens), file handles or other plugins.
- **Network only to declared origins.** A Content Security Policy blocks all network access except the origins the plugin declares in `permissions` (`net:https://api.example.com`).
- **Document access by permission.** It reads the document only with `doc:read`, or just the databases and pages you connect to it with `linked:read`. It changes them only with `doc:write` or `linked:write`, in edit mode, through undoable operations. It uses your AI provider only with `ai`, and never sees the key.
- **Review before anything runs.** The person installing a plugin sees its permissions first. Each browser approves a plugin by the sha256 of its code. A file that arrives with a new or changed plugin (from a coworker, a sync or a coding agent) runs nothing until someone reviews it in **Settings › Plugins**.
- **Code stays out of the document.** Plugin code is not part of the document JSON, so document imports cannot add code. The AI chat can write a plugin for you, but installing it always asks first and shows its permissions and code, even in a chat that allows all edits.

Example plugins to read and copy: **https://github.com/cr545l/offidia-plugin-demo**.

## Install

**Settings (Ctrl+,) › Plugins**

- **Browse…** opens a plugin list (a `catalog.json`). It is fetched fresh each time and never cached. The default list is the [demo repository](https://github.com/cr545l/offidia-plugin-demo). You can paste another GitHub repository or `catalog.json` address into the field.
- **Install… › From file…**: pick a bundle (`*.json`, see below), or `manifest.json` + `main.js` (+ `styles.css`) together.
- **Install… › From URL…** accepts any of these:
  - an https address of a bundle;
  - a `manifest.json` (its `main.js` and `styles.css` are fetched from the same folder) or that folder;
  - a plugin list.

  GitHub addresses work as they are:
  - `https://github.com/you/repo` (its `catalog.json`, or `manifest.json` at the top);
  - `…/tree/main/plugins/x` (a folder);
  - `…/blob/main/x.json` (a file).

  `http://localhost` works for development.
- **A link**: open offidia with `?plugin=<address>` at the end of its URL (for example `https://cr545l.github.io/offidia/?plugin=https://github.com/cr545l/offidia-plugin-demo`). offidia offers to start editing, then shows the same review dialog. Use it for "Try in offidia" links.

Install, update, turn off, remove and document settings need edit mode. Allowing a plugin that came with a file works in view mode too.

**Safe mode**: turn off *Run plugins* in Settings › Plugins, or open the file with `?plugins=off` at the end of the URL. No plugin runs in this browser until you turn it back on.

**Android app**: the app runs the plugins of the documents it opens and keeps them when it writes a document back or downloads a copy. Allowing works there too. Installing, removing and turning plugins off happens on the desktop.

## Files

```
my-plugin/
  manifest.json
  main.js
  styles.css     (optional)
```

A **bundle** is the same in one JSON file: `{ "manifest": {…}, "main": "…", "styles": "…" }`.

### manifest.json

```json
{
  "id": "word-count",
  "name": "Word count",
  "version": "1.0.0",
  "api": 1,
  "minAppVersion": "1.4.0",
  "author": "You",
  "url": "https://example.com/word-count",
  "description": "Counts the words on the current page.",
  "locales": {
    "ko": { "name": "단어 수", "description": "지금 페이지의 단어 수를 셉니다." },
    "ja": { "name": "単語数", "description": "現在のページの単語数を数えます。" }
  },
  "permissions": ["doc:read"]
}
```

| Field | |
| --- | --- |
| `id` | Required. Lowercase letters, digits, `-`; up to 64 characters. Installing a plugin with the same id updates it. |
| `name`, `version` | Required. `version` is `1.0.0` style. |
| `api` | Plugin API version. `1` today; a file that needs a newer API is refused. |
| `minAppVersion` | Oldest offidia that can run it. |
| `author`, `url`, `description` | Shown in the review dialog and settings. |
| `locales` | Translations of `name` and `description`, by app language: `en`, `ko`, `ja`, `zh`, `es`, `fr`, `ar`, `he`. See [Languages](#languages). |
| `permissions` | See below. Up to 20. |

### Permissions

| Permission | Allows |
| --- | --- |
| *(none)* | Its own blocks' data, the rows of a database view it draws, its settings and storage, `ui.*`, events other than `change` and `selection`. |
| `linked:read` | Only what the user connects to a block or view (see [Connected data](#connected-data)), plus the title and property values of the page the block is on (`ctx.containingPage`). |
| `linked:write` | Changing those: rows of connected databases (connected properties only), connected pages, the containing page (edit mode only, undoable). |
| `doc:read` | `doc.pages`, `doc.page`, `doc.children`, `doc.markdown`, `doc.query`, `doc.selection`, and the `change` and `selection` events. |
| `doc:write` | `doc.appendBlocks`, `doc.appendMarkdown`, `doc.createPage`, `doc.updatePage`, `doc.deletePage`, `doc.updateBlock`, `doc.deleteBlocks`, `doc.addRow`, `doc.updateRow` (edit mode only, undoable). |
| `ai` | `ai.complete`: a request through the AI provider set up in this browser (Settings › AI). The plugin gets the answer, never the key. |
| `net:https://host` | `fetch`, images, media and fonts from that origin. `net:https://*.example.com` covers subdomains. `http://localhost` and `http://127.0.0.1` are allowed for development. |

Prefer `linked:read` and `linked:write` to `doc:read` and `doc:write`: the plugin then sees only what the person chose. `doc:read` and `doc:write` also cover connected databases and pages, but `ctx.containingPage` needs `linked:read`.

`doc:read` or `linked:read` with any `net:` permission means the plugin *can* send document content to that origin. The review dialog says so.

AI tools (`ai.tool`) need no permission. The AI chat asks the user before each call, unless the chat allows external tools.

### Limits

- `main`: up to 2 MB.
- `styles`: up to 500 KB.
- One block's data, a stored value, or one setting value: up to 256 KB.

`styles` is applied to the offidia page. Use it for themes and tweaks; a plugin may ship only styles (with a one-line `main.js`). It may not load anything from outside: `@import`, `url(…)` other than `data:`, `image-set()` and similar are rejected, and the styles are left off. To style what your frames draw, put a `<style>` element in the frame from `main.js`.

## The file format

Each plugin is one block placed after the document block (and after any asset blocks):

```html
<script type="application/offidia+plugin" data-id="word-count" data-version="1.0.0" data-sha256="…">{"manifest":{…},"main":"…","styles":"…"}</script>
```

The text is JSON with `<` written as `\u003c`.
- `data-off` marks a plugin turned off in this document.
- `data-sha256` is the sha256 of the text.

Older offidia versions keep these blocks untouched. A block offidia cannot read is kept as is and listed as *Unreadable*.

## Frames

`main.js` runs in a sandboxed frame with a global `offidia` object. A plugin has several frames, and **the same `main.js` runs in each of them**:

| `offidia.context` | Frame | What runs there |
| --- | --- | --- |
| `"main"` | One hidden frame per plugin | `onload`, commands, slash items with `run`, formula functions, AI tools |
| `"block"` | One per plugin block on screen (and per page of a plugin page type) | `blocks.define` / `pages.define` `render` and `update` |
| `"view"` | One per plugin database view on screen | `views.define` `render` and `update` |
| `"panel"` | The open panel in the right sidebar | `panels.add` `render` |

So **register everything at the top level** of `main.js`: each frame needs the definitions it draws. You may also register or remove things later (after a `fetch`, or when a setting changes): every `add` / `define` returns a function that removes it, and offidia picks up changes within a moment. A frame whose block or view leaves the screen (another page opens, the block is deleted) is thrown away. Block and view frames survive re-renders of the page, so local state (a running timer, a chosen option) stays while the block is on screen.

```js
offidia.api        // 1
offidia.version    // offidia version, e.g. "1.4.250"
offidia.lang       // app language: "en" | "ko" | "ja" | "zh" | "es" | "fr" | "de" | "pt" | "ro" | "ar" | "he"
offidia.locale     // the locale offidia formats numbers and dates with, e.g. "ko-KR", "es-419"
offidia.i18n(dict) // a translate function, see Languages
offidia.context    // "main" | "block" | "view" | "panel"
offidia.theme      // { mode: "light" | "dark", vars: { "--bg": …, "--fg": …, … } }
offidia.plugin     // { id, manifest }

offidia.onload(fn)          // in the main frame, after it is connected
offidia.onunload(fn)        // before the plugin is stopped
```

All calls return promises. Arguments and results are JSON.

## API

### Commands, shortcuts and toolbar buttons

```js
offidia.commands.add({
  id: 'count',
  name: 'Count words',
  hotkey: 'Alt+Shift+O',                               // optional
  toolbar: { icon: 'whole-word', title: 'Word count' }, // optional: a button in the top bar
  async run(ctx) {                                     // ctx: { pageId, mode }
    const md = await offidia.doc.markdown(ctx.pageId)  // needs doc:read
    offidia.ui.toast(md.split(/\s+/).filter(Boolean).length + ' words')
  },
})
```

- Commands appear under **Plugins** in the page's ⋯ menu.
- A `hotkey` needs `Mod` (Ctrl, or ⌘ on a Mac), `Ctrl`, `Alt` or `Meta`, plus one key (a letter, digit, `F1`–`F12` or punctuation). offidia's own shortcuts come first. The browser's (Ctrl+W, Ctrl+Shift+W …) cannot be taken. Shortcuts are listed in Settings › Shortcuts.
- `icon` names are [Lucide](https://lucide.dev/icons) icons.

**While a command runs**, offidia shows it, so a click never looks like nothing happened. This also covers slash items that have `run`:

- The command's toolbar button, if it has one, spins until `run()` settles, however the command was started. Clicking it again meanwhile does nothing.
- After about half a second, the status at the top right of the window (or at the bottom, if the user moved it there) shows "*Plugin name*: *command name*…" with a spinner until the end, the same place where offidia shows its own progress (saving, syncing, updating). It shows in view mode too. Call `offidia.ui.progress(text)` to say what is going on instead, for example "Summarizing…".
- Whatever `run()` throws is shown to the user, so no `try`/`catch` is needed just to report an error.
- Errors and any `ui.toast` sent while the command runs appear where it was started: under its toolbar button if it has one, otherwise under the ⋯ button when it was run from that menu. Only a shortcut with no toolbar button shows them at the bottom of the window. Toasts are for results, not progress. End with a short toast when the result is not in view (for example "Added a callout at the top of the page").

```js
offidia.commands.add({ id: 'tldr', name: 'Add a TL;DR', async run({ pageId }) {
  offidia.ui.progress('Summarizing…')                  // in the status at the top until run() settles
  const r = await offidia.ai.complete({ prompt: await offidia.doc.markdown(pageId) })
  await offidia.doc.appendBlocks(pageId, [{ type: 'callout', icon: '✨', html: r.text }])
  offidia.ui.toast('Added a TL;DR at the end of the page')
} })
```

### Slash items

```js
// insert one of your blocks
offidia.slash.add({ id: 'counter', label: 'Counter', block: 'counter', keywords: 'count tally', icon: 'plus', data: { n: 0 } })
// or run code: ctx is { pageId, blockId, mode }, blockId is the block where / was typed
offidia.slash.add({ id: 'stamp', label: 'Insert date', run: async (ctx) => {
  await offidia.doc.appendBlocks(ctx.pageId, [{ type: 'p', html: new Date().toDateString() }], { after: ctx.blockId })
} })
```

They appear under **Plugins** in the / menu.

### Custom blocks

```js
offidia.blocks.define('counter', {
  name: 'Counter',          // shown while it loads and in the fallback
  icon: 'plus',
  data: { n: 0 },           // initial data when inserted
  render(el, ctx) {         // draw into el (the frame's #root)
    const b = document.createElement('button')
    b.textContent = 'Clicked ' + ctx.data.n + ' times'
    b.disabled = !ctx.edit
    b.onclick = () => {
      const n = ctx.data.n + 1
      b.textContent = 'Clicked ' + n + ' times'
      ctx.update({ n }, { text: 'Counter: ' + n })   // data, snapshot
    }
    el.append(b)
  },
  update(el, ctx) {         // optional: data or mode changed (undo, redo, a sync); without it render runs again on an empty el
    el.querySelector('button').textContent = 'Clicked ' + ctx.data.n + ' times'
  },
})
```

`ctx` is `{ kind, data, edit, page, module, blockId, pageId, theme, update(data, snapshot) }`, plus `sources`, `pages`, `containingPage` and `connect()` from [Connected data](#connected-data).

- `data` is stored in the document (any JSON, up to 256 KB). `ctx.update` works in edit mode and is one undo step. offidia does not send your own update back to the frame.
- `snapshot` is what the block shows when the plugin does not run, for example:
  - not allowed in this browser, turned off, removed or in safe mode;
  - an older offidia.

  Search, Markdown and HTML export use it too. Give `{ text }` and/or `{ html }`. HTML is cleaned to inline formatting.
- The frame height follows the content (24 to 10,000 px). In edit mode people can drag the bottom edge to fix the height; `#root` then scrolls. **Fit content** in the block menu undoes it.
- `/custom` in the / menu lists all plugin blocks.
- The frame gets the app's colors as CSS variables (`--bg`, `--fg`, `--muted`, `--line`, `--accent`, …) and `color-scheme`.

### Connected data

A block declares the *shape* of the data it needs. The person who adds the block picks the database, and which of its properties fills each slot. The same block then works with any database, whatever its columns are called, and the plugin sees only the connected properties. This is offidia's version of Notion's custom blocks. Needs offidia 1.4.281 (`minAppVersion`).

```js
offidia.blocks.define('open-tasks', {
  name: 'Open tasks',
  dataSources: {
    tasks: {
      name: 'Tasks',
      properties: {
        name: { name: 'Name', type: 'title' },
        done: { name: 'Done', type: 'checkbox' },
        due: { name: 'Due', type: 'date', optional: true },
        state: { name: 'State', type: ['select', 'status'], optional: true },   // any of these types
      },
    },
  },
  pages: { brief: { name: 'Project brief', optional: true } },
  render(el, ctx) { this.update(el, ctx) },
  update(el, ctx) {
    const { tasks } = ctx.sources
    if (tasks.status !== 'ok') { el.textContent = 'Connect a task database.'; return }
    el.replaceChildren(...tasks.rows.filter((r) => !r.values.done).map((r) => {
      const b = document.createElement('button')
      b.textContent = r.values.name
      b.disabled = !ctx.edit
      b.onclick = () => tasks.update(r.id, { done: true })
      return b
    }))
  },
})
```

`"permissions": ["linked:read", "linked:write"]` is all this needs.

**Connecting.** Until every required slot is filled, offidia shows a line above the block with **Connect data…** (edit mode). Later it is in the block menu, in the corner of the block on hover, in a view's settings and in the layout editor. offidia fills in properties with the same name, then required ones by type. It can also create a matching database or a missing property. A plugin can open the dialog with `ctx.connect()`, but it cannot read or change the choice by itself.

`ctx.sources.<key>`:

| Field | Value |
| --- | --- |
| `status` | `ok`, `not_bound` (nothing connected), `unavailable` (the database is gone), `no_permission` (`linked:read` is missing) |
| `id`, `title` | The connected database |
| `properties` | `{ <key>: { id, name, type, options? } }`, or `null` for a slot with no property |
| `missing` | Keys of required slots with no property |
| `rows` | `[{ id, title, icon, values: { <key>: value } }]`, up to 2000; empty values are `null` |
| `more` | `true` when there are more rows |
| `add(values)`, `update(rowId, values)`, `remove(rowId)` | Values by declared key. `add` gives the new row's id; `remove` moves the row to the trash. |
| `openRow(rowId)` | Opens the row |

`ctx.pages.<key>` is `{ status, id, title, icon, values?, update({ title, icon, values }), open() }`. `ctx.containingPage` is the same for the page the block is on, without `status`; it is `null` without `linked:read`. `values` is there when the page is a database row, by property name.

Rows are live. When anything changes (a cell, an undo, a sync), `update(el, ctx)` runs again with new values. Filter and sort them with ordinary JavaScript.

A **full page type** and a **database view** take `dataSources` and `pages` too. In a view, a data source with nothing connected is the view's own database, with the view's filters and sorts, and needs no permission to read. Declare one to let people choose which column is which.

**Layout modules.** Every block type can also be placed in the layout of a database's pages: open a row › **Customize layout** › **+** › **Custom blocks**. It then shows on every row of that database. `ctx.module` is `true`, `ctx.containingPage` is the row, and `ctx.data` is shared by all rows, so keep what belongs to one row in its properties.

### Page types

```js
offidia.pages.define('sketch', { name: 'Sketch', icon: 'pencil', data: { strokes: [] }, render(el, ctx) { … } })
```

A page type is a block type with `page: true`. offidia adds:
- **New Sketch page** to the sidebar's **+** menu;
- **Sketch page** to the / menu, which makes a sub-page and links it there.

The new page holds one full-page block of that kind; `ctx.page` is `true`. Everything else works as for blocks.

### Database views

```js
offidia.views.define('heatmap', {
  name: 'Heatmap',
  icon: 'grid-3x3',
  render(el, ctx) { … },
  update(el, ctx) { … },     // optional: rows, properties or mode changed
})
```

The view is listed by its `name` and `icon` in a database's **+** (add view) menu under **Plugins**, and in view settings › **Layout**, next to offidia's own layouts; its tab shows the same icon. Offer something those do not: offidia already has table, board, list, gallery, calendar, chart, form, timeline and feed, so a second chart is only confusing. `ctx` contains:

- `kind`, `dbId`, `viewId`, `title`, `edit`, `theme`.
- `properties`: `[{ id, name, type, options? }]`.
- `rows`: the rows this view shows, after its filters and sorts, up to 2000:
  - each row is `{ id, title, values: { "<property name>": value } }`;
  - values are numbers, text, true/false, option names (lists for multi-select), `{ id, title }` for relations, dates as `YYYY-MM-DD` (with `THH:mm` when a time is set, and `start/end` for a range), and created or edited times as ISO moments.
- `openRow(id)`: opens a row.
- `updateRow(id, values)` and `addRow({ title, values, markdown })`: need `doc:write`.
- `sources`, `pages` and `connect()`: see [Connected data](#connected-data).

A view reads the rows of its own database without `doc:read`.

### Status bar items

```js
offidia.statusBar.add({
  id: 'goal',
  text: '320 / 500',             // plain text, up to 60 characters
  icon: 'target',                // optional
  title: 'Daily writing goal',   // optional tooltip
  command: 'count',              // optional: id of one of this plugin's commands, run on click
})
```

- Items appear next to the save status: in the top bar, or at the bottom of the window if the user chose that in Settings › Style › Status position.
- To change an item, call `add` again with the same `id`. `add` returns a function that removes the item.
- Up to 5 items per plugin. Add them from the main context (at the top level of `main.js` or from commands and events there), not from a block, view or panel.
- For progress of a running command use `offidia.ui.progress`, not a status item.
- Older versions of offidia have no `offidia.statusBar`. Check for it first if the plugin should still load there.

### Right sidebar panels

```js
offidia.panels.add({ id: 'timer', name: 'Focus timer', icon: 'timer', render(el, ctx) { … } })
offidia.ui.openPanel('timer')     // open it from a command
```

- Each panel is a tab of the right sidebar, next to the table of contents, backlinks and tags. It also gets a button in the left sidebar.
- `ctx` is `{ id, pageId, mode, theme, close() }`.
- The panel frame lives while its tab is showing; switching tabs or closing the sidebar removes it. Follow along with the `page` and `mode` events.

### Formula functions

```js
offidia.formulas.add({
  name: 'roman', args: 'number', description: 'Roman numerals', example: 'roman(2026) == "MMXXVI"',
  run: (n) => …,
})
```

Use them in database formulas like built-in functions. They are listed under **Plugins** in the formula editor. A built-in function with the same name wins.

- **Arguments**: text, numbers, true/false, lists, dates (`"2026-12-20"` or an ISO time) and pages (`{ id, title }`).
- **Results**: text, a number, true/false, a list or `null`.
- **Timing**: functions run in the main frame. A cell is empty until the answer arrives (usually at once).
- **Purity**: results are remembered per arguments, so keep functions pure.

### AI

```js
const r = await offidia.ai.complete({ system: 'Summarize in 3 bullets.', prompt: markdown })   // needs "ai" — r: { text, model }
await offidia.ai.complete({ messages: [{ role: 'user', content: '…' }, …] })

offidia.ai.tool({
  name: 'text_stats',
  description: 'Counts words exactly.',                       // the model reads this
  parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  run: ({ text }) => ({ words: text.split(/\s+/).filter(Boolean).length }),
})
```

- **`ai.complete`** uses the provider and model chosen in Settings › AI.
  - Requests are limited to 400,000 characters, and two at a time per plugin.
  - Without a provider it fails with a message telling the user where to set one up.
- **`ai.tool`** adds a tool to the AI chat's agent (`plugin__<id>__<name>`).
  - offidia asks the user before each call, unless the chat allows external tools. Read-only chats cannot call it.
  - The tool runs in the main frame. Its result goes back to the model.

### Settings

```js
offidia.settings.define([
  { key: 'units', type: 'select', label: 'Units', options: [{ value: 'c', label: '°C' }, { value: 'f', label: '°F' }], default: 'c' },
  { key: 'city', type: 'text', label: 'Default city', default: 'Seoul' },
  { key: 'token', type: 'secret', label: 'API token' },
])
const v = await offidia.settings.get()          // { units, city, token }
offidia.on('settings', (v) => { … })            // after the user saves
```

Defining fields adds a **Settings…** button to the plugin's row in Settings › Plugins.
- **Field types**: `text`, `textarea`, `number`, `toggle`, `select` and `secret`.
- **Storage**: values are stored in the document, so they travel with the file. `secret` values are kept in this browser only, never in the document or the file.
- **Edit mode**: changing document values needs edit mode.

### Events

```js
const off = offidia.on('page', ({ pageId }) => { … })   // returns a function that stops listening
```

| Event | Detail | |
| --- | --- | --- |
| `page` | `{ pageId }` | Another page was opened. |
| `mode` | `{ mode }` | `"view"` or `"edit"`. |
| `theme` | `{ mode, vars }` | The app theme changed (the frame's CSS variables are already updated). |
| `settings` | the values | The plugin's settings were saved. Also sent once to the main frame when it starts. |
| `change` | `{ pageId, rev }` | The document changed (debounced). Needs `doc:read`. |
| `selection` | `{ pageId, blockIds, text }` | The selected blocks or text changed (debounced). Needs `doc:read`. |

Each frame gets only the events it listens to.

### Document

```js
await offidia.doc.current()                      // { pageId, mode }
await offidia.doc.pages()                        // doc:read — [{ id, title, icon, parent, database, props?, tags? }]
await offidia.doc.page(id)                       // doc:read — the same plus blocks, db, created, updated
await offidia.doc.children(id)                   // doc:read — child pages
await offidia.doc.markdown(id)                   // doc:read — the page as Markdown
await offidia.doc.selection()                    // doc:read — { pageId, blockIds, text }
await offidia.doc.query(dbId)                    // doc:read — { id, title, properties, rows } (all rows, up to 5000)

await offidia.doc.appendBlocks(pageId, blocks, { after: blockId } | { before: blockId })   // doc:write — new block ids; at the end without a position
await offidia.doc.appendMarkdown(pageId, markdown, { after } | { before })                // doc:write — new block ids
await offidia.doc.createPage({ title, icon, tags, parent, blocks | markdown })            // doc:write — the page id
await offidia.doc.updatePage(id, { title, icon, tags })                                   // doc:write — tags: ['work', 'area/sub'] replaces the page's tags, [] clears them
await offidia.doc.deletePage(id)                                                          // doc:write — moves it to the trash
await offidia.doc.updateBlock(pageId, blockId, { html: '…', checked: true, … })           // doc:write — merges the fields
await offidia.doc.deleteBlocks(pageId, [blockId, …])                                      // doc:write — with their nested blocks; returns how many
await offidia.doc.addRow(dbId, { title, values: { Status: 'Done', Points: 3 }, markdown }) // doc:write — the row id
await offidia.doc.updateRow(rowId, { Status: 'Done', Due: '2026-12-24' })                 // doc:write — values by property name

await offidia.ui.toast(text)
await offidia.ui.progress(text)   // in the status at the top until the running command settles; outside a command, until ui.progress() (at most 2 minutes)
await offidia.ui.openPage(id)
await offidia.ui.openPanel(panelId)
await offidia.ui.openUrl('https://…')   // an https address of a net: origin; asks with the whole address, then opens a new tab. true, or false when declined
```

Every change is one undo step and works only in edit mode.

**Blocks** are offidia blocks:
- Text blocks keep inline HTML in `html`: `{ type: 'p', html: 'Hello <b>world</b>' }`, `{ type: 'h2', html: '…' }`, `{ type: 'todo', html: '…', checked: true }`, `{ type: 'callout', icon: '💡', html: '…' }`.
- Code blocks keep plain text in `text`: `{ type: 'code', text: '…', lang: 'js' }`.

What a plugin may add or change:
- **Its own plugin blocks**: `{ type: 'plugin', plugin: '<its id>', kind: 'counter', data: {…} }`.
- **Not**: databases, synced blocks, columns, or other plugins' blocks.
- **Outside addresses**: images, embeds, bookmarks and page icons may point only to origins in the plugin's `net:` permissions (or `data:`). Otherwise a plugin could send document content out without the `net:` permission.

**Row values** use property names. They take the same forms `doc.query` returns: option names, numbers, `true`/`false`, `YYYY-MM-DD` dates, page ids for relations. A value that does not fit fails the whole call, and nothing changes.

### Languages

offidia's app is in English, Korean, Japanese, Simplified Chinese, Spanish, French, German, Brazilian Portuguese (`pt`), Romanian (`ro`), Arabic and Hebrew. Changing the app language reloads the page, so a plugin always starts in the language it will show. Arabic (`ar`) and Hebrew (`he`) mirror the app from right to left; when `offidia.lang` is one of them, set `dir="rtl"` on what your frames draw.

- **Name and description**: `manifest.locales` (and the same field in `catalog.json`) translates them. offidia shows the app language's text in Browse, the review dialog, settings, menus and fallbacks, and the default `name` / `description` where a language is missing. The translations are part of the plugin's code hash like the rest of the manifest.
- **Everything the plugin shows** (command names, slash items, block, page, view and panel names, setting labels, toasts, what frames draw): translate it in `main.js`. `offidia.i18n` picks a table by `offidia.lang`, falls back to `en`, then to the first table, then to the key, and fills in `{name}` placeholders:

  ```js
  const t = offidia.i18n({
    en: { count: 'Count words', done: '{n} words' },
    ko: { count: '단어 세기', done: '단어 {n}개' },
  })
  offidia.commands.add({ id: 'count', name: t('count'), run: async ({ pageId }) => offidia.ui.toast(t('done', { n: 42 })) })
  ```
- **Numbers and dates**: format them with `offidia.locale` (`n.toLocaleString(offidia.locale)`, `Intl.DateTimeFormat(offidia.locale, …)`) so they match offidia.
- **Slash keywords**: add the English words to the translated ones (`keywords: 'chart graph ' + t('kw')`) so a `/chart` people learned keeps working in every language.
- **Text for the AI model** (`ai.tool` descriptions, system prompts): keep it in English. Ask the model to answer in the language of the page or of `offidia.lang`.

### Storage and secrets

```js
await offidia.storage.get()          // a JSON value stored in the document for this plugin (travels with the file)
await offidia.storage.set(value)     // edit mode; null removes
await offidia.secrets.get('apiKey')  // this browser only: never written to the document or the file
await offidia.secrets.set('apiKey', 'sk-…')   // null removes
```

Put API keys in `secrets` (or a `secret` setting), never in `storage`, settings or block data.

## Publishing on GitHub

1. Put each plugin in its own folder: `plugins/<id>/manifest.json`, `main.js`, `styles.css`.
2. Add a `catalog.json` at the top of the repository:

   ```json
   {
     "name": "My plugins",
     "description": "…",
     "plugins": [
       { "id": "word-count", "name": "Word count", "version": "1.0.0", "author": "You", "description": "…",
         "icon": "whole-word", "permissions": ["doc:read"], "path": "plugins/word-count/manifest.json",
         "locales": { "ko": { "name": "단어 수", "description": "…" } } }
     ],
     "locales": { "ko": { "name": "내 플러그인", "description": "…" } }
   }
   ```

   `path` is relative to `catalog.json`. It can point to a bundle, a `manifest.json` or a folder. `name`, `version`, `description`, `icon`, `permissions` and `locales` are what the list shows; the review dialog shows the real manifest.

3. People paste `https://github.com/you/repo` into Settings › Plugins › Browse, or open `…/offidia.html?plugin=https://github.com/you/repo`.

offidia reads `https://raw.githubusercontent.com/you/repo/HEAD/…`, which serves the default branch. The [demo repository](https://github.com/cr545l/offidia-plugin-demo) has a `tools/bundle.mjs` that checks every plugin and writes `catalog.json` and one-file bundles.

## Rules the sandbox enforces

- No `localStorage`, `sessionStorage`, cookies or IndexedDB (opaque origin). Use `storage`, settings and `secrets`.
- No `window.parent` / `window.top` access, no popups, no forms, no top navigation.
- If a frame navigates away (for example `location.href = …`), offidia stops the plugin and removes its frames. Settings › Plugins shows the reason, and the plugin can be restarted there.
- Uncaught errors are reported to offidia and logged to the console.

## Example: word count

`manifest.json`

```json
{ "id": "word-count", "name": "Word count", "version": "1.0.0", "api": 1, "description": "Counts the words on the current page.", "permissions": ["doc:read"] }
```

`main.js`

```js
let selected = ''
offidia.on('selection', (s) => { selected = s.text })
offidia.commands.add({ id: 'count', name: 'Count words', hotkey: 'Alt+Shift+W', toolbar: { icon: 'whole-word' }, async run(ctx) {
  const text = selected || await offidia.doc.markdown(ctx.pageId)
  offidia.ui.toast(text.split(/\s+/).filter(Boolean).length + (selected ? ' words selected' : ' words on this page'))
} })
```

More in the [demo repository](https://github.com/cr545l/offidia-plugin-demo):
- a chart block;
- a sketch page type;
- a chart database view;
- a focus-timer panel;
- formula functions;
- an AI summary block with an AI tool;
- a weather block with network access and settings;
- a theme.

## Building a block in the AI chat

Settings › Plugins › **Build with AI**, or `/custom` › **Build a custom block with AI**, opens the AI chat. Describe what you want. The agent reads a short version of this page, writes the plugin and asks to install it with its permissions and full code on the card. After that it places the block, connects it to your databases, reads back its errors and fixes them. To change a block later, ask in the chat.

## Writing plugins with a coding agent

Give the agent this page and describe the plugin. Ask for a bundle (`{ manifest, main, styles }` in one JSON file) so it can be installed from a file in one step.

A coding agent must not paste a plugin block into an offidia file by itself. offidia treats such a block like any unreviewed plugin and runs it only after someone allows it in Settings › Plugins.

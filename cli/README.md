# Offidia for Neovim

Search a local Offidia notebook, edit one page as Markdown, and return to the picker.
The HTML file remains the notebook. The CLI creates a private temporary `page.md` for each edit.

## Install and try it

You'll need Node.js 20.19+ with npm, Neovim 0.10+ (`nvim`), and a recent `fzf` (tested with 0.75) on your PATH.
Run these commands from the repository root to install and build a disposable notebook.

```sh
npm ci --prefix cli
npm install --global --install-links ./cli
demo=$(mktemp -d)
node tools/build.mjs --out "$demo/offidia.html"
offidia -f "$demo/offidia.html"
```

Type `Trip plan`, press **Ctrl-N**, enter insert mode, and write a few lines.
Use `:w` to save without leaving Neovim. Edit again and repeat. Use `:q` to return to the picker.

To see changes live, open the HTML in Chrome or Edge, click **Edit**, and select the same
file. A visible, connected tab checks the file about once a second. A view-only tab needs
a refresh. Finish any pending browser edits before opening the Neovim draft.

## Use Offidia inside Neovim

The optional plugin runs the picker in a floating terminal and opens each page in its own
Markdown buffer. Install the CLI as above. For a user-local install on macOS or Linux, run
`npm install --global --prefix ~/.local --install-links ./cli` from the repository root.
Then add this to your Neovim configuration (adjust the prefix for other installs).

```lua
local prefix = vim.fn.expand("~/.local")
vim.opt.runtimepath:prepend(prefix .. "/lib/node_modules/offidia-cli")
require("offidia").setup({ cli = prefix .. "/bin/offidia", key = "<leader>on" })
```

Use `key = false` to define your own mapping. Restart Neovim, then press **Leader o n** or
run `:Offidia`. Use `:Offidia!` to choose another notebook. The picker uses the CLI folder,
last notebook, and new-page shortcuts. Click an internal link or use `gf` or Enter. Jump
back with Ctrl-O and forward with Ctrl-I. The plugin reuses open buffers, including their
unsaved edits. Use `:w` to save the current buffer. The standalone CLI shortcuts below
apply when launching Neovim from the shell.

### Complete row properties in Neovim

Open a database row with `offidia` or `:Offidia` and change a value under `properties:`
in the YAML frontmatter. For example, put the cursor on `null` in `Status: null`
and type `ciw`. Neovim
shows the field's choices as you type. Use **Ctrl-N** or **Ctrl-P** to select one
and **Ctrl-Y** to accept it. **Ctrl-E** dismisses the menu and keeps your typing.
Completion works for status, select, multi-select and checkbox values. For
multi-select, use a list such as `[Blue, Red]` or one `- value` per line.

To create an option, type its name and run `:w`. Offidia lists all new options
for the row. Press **Enter** to add them and save all edits together, or **Esc**
to cancel the write and keep editing. New statuses start in the To-do group.
Quote names that YAML would interpret as other types, such as `"true"` or `"123"`.
Table cells and editors without the Neovim integration still require existing options.

### Buttons in the plugin

Press **Enter** in Normal mode anywhere on a **▶** line. To run a database property
button, open the row from the table first. Its buttons appear below the frontmatter.
Configure buttons in the browser. If you delete, edit, or paste a button line,
`:w` restores the original buttons and saves your other edits. The plugin tells
you when it makes a repair. Button examples inside fenced code stay as text.

- Open a page in the current window, a right split (side), or a centered float (center).
  Use `:close` to dismiss a split or float. External links ask before launching.
- Insert template blocks, create a child page, add a database row, edit properties, or
  change icons. A later step can open or edit the row just created.
- Confirm or cancel prompts. Cancellation discards the whole sequence. Save local
  edits to affected pages first. Successful changes write directly to the HTML.

The install builds the action engine from this checkout's browser code. It never runs
notebook scripts or plugin formulas. Browser-local settings (the “me” identity, locale
and start of week) are unavailable. The plugin rejects “me” filters and uses English and Monday.
Mirrored synced blocks remain previews. Open their source to run a button.

The plugin checks each open notebook roughly every second. Clean buffers refresh when
the file changes. To sync from Chrome or Edge, connect the same file in Edit mode.
A change to an unrelated page can coexist with your edits. If the same page or its
displayed data changes, the plugin preserves unsaved text and blocks stale writes.

- Run `:OffidiaDiff` to compare the current buffer with a read-only copy from disk.
- Merge the changes you want into your buffer. Run `:OffidiaResolve` there to save against
  the version you reviewed. If it has changed again, compare again.
- To discard local edits instead, run `:OffidiaReload!`. Close the comparison split with `:q`.

## Picker colors

Both pickers inherit the terminal foreground, background and ANSI palette. The current row
uses the terminal’s muted gray (ANSI color 8) and bold text. Inside Neovim the palette comes from its embedded
terminal, which your colorscheme can customize. Set `NO_COLOR=1` for monochrome.

The CLI sends palette indices, so an open picker follows changes if the terminal repaints
existing cells. In true-color Neovim, the embedded terminal reads the palette when it
starts. The plugin restarts the picker on `ColorScheme`, retaining the search query.
The highlighted result may reset. Press F12 in the plugin picker to refresh manually
after editing Neovim's terminal palette. Changing only the outer terminal theme may
not update Neovim's own colorscheme.

To check, filter the picker, switch Neovim colorschemes (for example, from another
window), and verify the search remains filtered. The selection uses `g:terminal_color_8`
when defined by the colorscheme.

## Choose your notebook folder

Run `offidia` from any directory. It searches your system Documents folder (falling back to
`~/Documents`) for local, unencrypted Offidia HTML files. It skips subfolders and unrelated HTML.
With one notebook it goes straight to the page list. With several it asks once and remembers
your selection while that file is still there.

```sh
offidia folder                     # Show the current folder
offidia folder "$HOME/Notes"       # Set an existing folder and clear the remembered choice
offidia                            # Resume the last notebook
offidia --switch                   # Choose again
```

![Notebook picker showing the last choice](../docs/media/cli-notebooks.png)

The folder and last selection live in `$XDG_CONFIG_HOME/offidia/config.json` (normally
`~/.config/offidia/config.json`). Using `-f FILE` or `OFFIDIA_FILE` overrides discovery for
that launch. If you previously exported `OFFIDIA_FILE`, unset it to resume normal folder discovery.
Use Ctrl-O in the page picker to switch notebooks, or Esc to cancel the switch.

![Page picker with nested pages and tags](../docs/media/cli-pages.png)

| Picker key | Action |
| --- | --- |
| Type | Fuzzy search paths and tags |
| Tab | Show or hide searchable page IDs |
| Ctrl-O | Switch notebooks |
| Up / Down | Select a result |
| Enter | Edit a page or row, or browse a database |
| Ctrl-N | Create a top-level page using the query as its title |
| Ctrl-A | Create a child of the selection, or a row under a database |
| Esc | Quit |

Skip the picker with these commands. Pass `-f FILE` to use them without fzf. Use a page ID when titles repeat.

```sh
offidia list
offidia add "Trip plan"
offidia add "Packing" --parent "Trip plan"
offidia edit "Packing"
```

## Choosing a page icon

Run `:OffidiaIcon` anywhere in a note, or type `[[` on the `icon:` line in Insert mode.
Search by name or keyword, use the arrow keys or Tab, and press Enter to replace the
current value. Esc cancels. Select **Remove icon** to clear it. Save with `:w`.

For example, search `launch` for 🚀 or `book-open` for the Lucide icon. Emoji appear as
characters. Lucide icons and custom images appear by name and render in the browser.
The picker reads the catalogs bundled in your HTML file and includes custom emoji and
icons already in use. Older notebooks without the bundled catalogs offer fewer choices.

## Linking pages

In Insert mode type `[[` to search the current notebook by page title or parent path.
Type a few letters to narrow the results. Use the arrow keys, Tab / Shift-Tab or
Ctrl-N / Ctrl-P to choose a result. Enter inserts a Markdown link such as
`[Meeting notes](#p/p-123)` at the cursor. Esc cancels. The link uses the page ID,
so two pages with the same title can point to different destinations.

## Editing

```markdown
---
title: Packing
icon: 🎒
tags: [travel, summer]
---

## Before leaving
- [ ] Pack **passport**
- [x] Check [forecast](https://example.org)
```

Each nonblank line becomes one block. Use two spaces per indentation level.
Supported syntax includes headings (levels 1–3), bullets, numbered lists, tasks, quotes,
dividers, backtick fences, emphasis, strikethrough, inline code and links.
Write a one-line callout as `> [!note] Remember **Friday**`. Simple callouts are editable.
Renaming a formatted title makes it plain text.

**🔒 marks a read-only preview.** Leave the entire preview intact and in order, including any
lines below the label. You can edit the surrounding Markdown. Synced copies display the original
note, and columns appear one after another with their headings, lists and links. Rich paragraphs
show dates and page links while keeping reminders and formatting in the notebook. Button labels
are informational. Use the browser to run actions or edit locked content. If a preview changes,
the CLI keeps the draft and leaves the notebook untouched.

## Tables and database rows

Open a page containing a database to see a Markdown table with the title and up
to four visible properties. Select the **[database]** entry in the picker to browse all rows
and stored columns in groups of four, even for boards and galleries. Press `:q` to return.
Press **Ctrl-A** on a database in the picker to add a row.

| Inside Neovim | Action |
| --- | --- |
| `:w` | Commit the current page and its table edits to the notebook |
| `gf` or Enter on a database row | Open its page, properties and body |
| Backspace in Normal mode | Return to the previous page and refresh its table |

Save before following a link or returning. Navigation replaces the current buffer and clears
its undo history. In `[Launch](#p/p-123)`, edit `Launch` to rename the row. Keep the link
target, row order, table labels, separators and column structure intact.

**▦ marks an editable table.** Edit existing cells, using `\|` for a literal pipe. Ordinary tables
accept inline Markdown when the original cell can round-trip. Database cells use plain values.
Use existing option names, comma-separated multi-select values, numbers and Yes/No for
checkboxes. Clear a property by emptying its cell. People, files, relations, auto IDs, locked
rows and rich cells that cannot round-trip stay read-only. Use the browser for structural
changes. A row may appear in multiple views. Edit it once and `:w` refreshes the others.
Conflicting edits to the same cell are rejected.

Tables use notebook order and skip templates, formulas, rollups, buttons and audit fields.
Linked blocks use the first view and support select/status equality and inequality filters.
Other filters show a labeled, unfiltered fallback. The browser's views stay unchanged.

Database rows also show a YAML `properties` mapping. Use column names and option names.
Text, URL, email, phone, date, number, checkbox, select, status and multi-select are editable.
Use ISO date strings, YAML lists for multi-select, and `null` to clear a property.
Other fields stay in the notebook. Creating rows assigns auto IDs but skips browser templates and automations.

## Saving and recovery

Successful saves are silent. A completely blank buffer restores the page frontmatter,
including existing properties. It clears editable text and preserves protected blocks
and tables. A blank database buffer restores its rows. Nonempty notes still require
valid frontmatter.

Every successful `:w` or `:wq` writes immediately. `:q!` and `:cq` cannot undo earlier writes.
If validation fails, correct the buffer and retry `:w`. If the notebook changed on disk, the
CLI refuses to overwrite it. Quit with `:q!`, reopen the page, and merge the recovery draft
at the printed path. Remove the draft after recovery. Editors that ignore the Neovim startup
commands fall back to a single save on successful exit.
Only local, unencrypted v1 notebooks are supported. The CLI reads the whole file into memory,
checks for concurrent changes and replaces it via a temporary file in the same directory.
Keep a backup and avoid simultaneous saves. CLI edits do not create browser history snapshots.

To run the tests from the repository root, use `npm ci --prefix cli` and `npm test --prefix cli`.
To uninstall, run `npm uninstall --global offidia-cli`.

# Offidia for Neovim

Search a local Offidia notebook, edit one page as Markdown, and return to the picker.
The HTML file remains the notebook. The CLI creates a private temporary `page.md` for each edit.

## Install and try it

You'll need Node.js 20.19+ with npm, Neovim (`nvim`), and a recent `fzf` (tested with 0.75) on your PATH.
Run these commands from the repository root to install and build a disposable notebook.

```sh
npm install --global --install-links ./cli
demo=$(mktemp -d)
node tools/build.mjs --out "$demo/offidia.html"
offidia -f "$demo/offidia.html"
```

Type `Trip plan`, press **Ctrl-N**, enter insert mode, and write a few lines.
Use `:wq` to save and return. Search for `Trip plan`, press **Enter**, change a checkbox,
and save again. Open the demo HTML in a browser to check both edits.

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

## Databases

Open a page containing a database to see a read-only Markdown table with the title and up
to four visible properties. Select the **[database]** entry in the picker to browse all rows
and stored columns in groups of four, even for boards and galleries. Press `:q` to return.
Select a row by title to edit it, or press **Ctrl-A** on the database to add a row.

Tables use notebook order and skip templates, formulas, rollups, buttons and audit fields.
Linked blocks use the first view and support select/status equality and inequality filters.
Other filters show a labeled, unfiltered fallback. The browser's views stay unchanged.

Database rows also show a YAML `properties` mapping. Use column names and existing option names.
Text, URL, email, phone, date, number, checkbox, select, status and multi-select are editable.
Use ISO date strings, YAML lists for multi-select, and `null` to clear a property.
Other fields stay in the notebook. Creating rows assigns auto IDs but skips browser templates and automations.

## Saving and recovery

The CLI writes the notebook when Neovim exits successfully. `:q!` before writing cancels the edit.
After `:w`, use `:cq` to abort. A failed save, changed notebook or editor failure leaves a changed
draft at the printed path. Reopen the page, merge the draft manually and remove it after recovery.
Only local, unencrypted v1 notebooks are supported. The CLI reads the whole file into memory,
checks for concurrent changes and replaces it via a temporary file in the same directory.
Keep a backup and avoid simultaneous saves. CLI edits do not create browser history snapshots.

To run the tests from the repository root, use `npm ci --prefix cli` and `npm test --prefix cli`.
To uninstall, run `npm uninstall --global offidia-cli`.

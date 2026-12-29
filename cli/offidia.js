#!/usr/bin/env node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { draft } from './page.js'
import { choose, folder, picker, printable, tag } from './notebooks.js'

const usage = 'offidia [--file FILE | --switch] [list | add [title] [--parent ID] | edit ID_OR_TITLE]\n' +
  'offidia folder [PATH]   Show or set your notebook folder (default: Documents)\n' +
  'Run offidia to browse pages. Press Ctrl-O to switch notebooks.'

function open(file) {
  const html = fs.readFileSync(file, 'utf8')
  const at = html.indexOf(tag)
  if (at < 0) throw Error('Missing Offidia document')
  const start = at + tag.length, end = html.indexOf('</script>', start)
  if (end < 0) throw Error('Missing closing script tag')
  const doc = JSON.parse(html.slice(start, end))
  if (doc.format !== 'offidia/notes' || doc.version !== 1 || !Array.isArray(doc.pages))
    throw Error('Expected an unencrypted Offidia v1 notebook')

  function save() {
    const json = JSON.stringify(doc).replaceAll('<', '\\u003c')
    const tmp = file + '.' + randomUUID()
    const mode = fs.statSync(file).mode & 0o777
    try {
      fs.writeFileSync(tmp, html.slice(0, start) + '\n' + json + '\n' + html.slice(end), { flag: 'wx', mode: 0o600, flush: true })
      fs.chmodSync(tmp, mode)
      if (fs.readFileSync(file, 'utf8') !== html) throw Error('Notebook changed during editing. Reopen it and merge your draft')
      fs.renameSync(tmp, file)
    } finally {
      fs.rmSync(tmp, { force: true })
    }
  }
  return { doc, save }
}

function find(pages, ref) {
  const exact = pages.find(p => p.id === ref)
  if (exact) return exact
  const matches = pages.filter(p => p.title === ref)
  if (matches.length !== 1) throw Error(matches.length ? 'Ambiguous title. Use a page ID' : 'Page not found. Run list for IDs')
  return matches[0]
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      file: { type: 'string', short: 'f' }, switch: { type: 'boolean', short: 's' },
      parent: { type: 'string' }, help: { type: 'boolean', short: 'h' }
    }
  })
  const [command, ref] = positionals
  if (values.help) return console.log(usage)
  if (values.switch && values.file !== undefined) throw Error(usage)
  if (command === 'folder') {
    if (positionals.length > 2 || values.file || values.switch || values.parent) throw Error(usage)
    return console.log(printable(folder(ref)))
  }
  if (![undefined, 'list', 'edit', 'add'].includes(command) || positionals.length > 2 ||
      (command === 'list' && ref !== undefined) || (command === 'edit' && !ref) ||
      (command !== 'add' && values.parent !== undefined)) throw Error(usage)

  const explicit = values.file || (!values.switch && process.env.OFFIDIA_FILE)
  const file = explicit && fs.realpathSync(explicit)
  let current = file ? { file, notebook: open(file) } : choose(values.switch, open)
  if (!current) return
  if (command === 'list') {
    for (const p of current.notebook.doc.pages) console.log(printable(p.id) + '\t' + printable(p.title || '(untitled)'))
    return
  }
  if (command) return console.log(edit(current.notebook, command === 'add', ref, values.parent))

  let status = ''
  while (true) {
    const { notebook } = current
    const choice = pick(notebook.doc.pages, path.basename(current.file), status)
    if (!choice) return
    const { key, query, index } = choice
    const selected = notebook.doc.pages[index]
    if (key === 'ctrl-o') {
      try {
        current = choose(true, open) || current
        status = ''
      } catch (error) { status = printable(error.message) }
      continue
    }
    if (key !== 'ctrl-n' && (!selected || selected.locked || (!key && selected.db))) {
      status = !selected ? 'Select a page first' : selected.locked ? 'Page locked' : 'Select a row or press Ctrl-A to add one'
      continue
    }
    if (key === 'ctrl-n') status = edit(notebook, true, query)
    else if (key === 'ctrl-a') status = edit(notebook, true, '', selected.id)
    else status = edit(notebook, false, selected.id)
    current.notebook = open(current.file)
  }
}

function pick(pages, file, status) {
  const byId = new Map(pages.map(p => [p.id, p]))
  const rows = pages.map(page => {
    const names = [], seen = new Set()
    for (let p = page; p && !seen.has(p); p = byId.get(p.parent)) {
      seen.add(p)
      names.unshift(p.title || '(untitled)')
    }
    const tags = (page.tags || []).map(t => ' #' + t).join('')
    const kind = page.locked ? ' [locked]' : page.db ? ' [database]' : ''
    const title = names.pop()
    const parent = names.length ? names.join(' / ') + ' / ' : ''
    const dim = text => '\x1b[38;5;146m' + printable(text) + '\x1b[0m'
    return dim(parent) + printable(title + kind) + '\x1b[38;5;109m' + printable(tags) + '\x1b[0m' + '\t' + dim(page.id)
  })
  return picker(rows, printable(file), 'Find page',
    'Enter edit   Ctrl-N new   Ctrl-A child   Ctrl-O notebooks   Tab IDs   Esc quit',
    status, 'ctrl-n,ctrl-a,ctrl-o')
}

function edit({ doc, save }, adding, ref, parentId) {
  const parent = parentId ? find(doc.pages, parentId) : null
  const page = adding ? { id: 'p-' + randomUUID(), title: ref || '', icon: '', parent: parent?.id || null, blocks: [] } : find(doc.pages, ref)
  if (page.locked || parent?.locked) throw Error('Unlock the page in Offidia first')
  if (page.db) throw Error('Edit individual rows of a database')
  const db = doc.pages.find(p => p.id === page.parent)?.db
  const before = JSON.stringify(page)
  const editor = draft(page, db)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'offidia-'))
  const file = path.join(dir, 'page.md')
  let keep = false
  try {
    fs.writeFileSync(file, editor.text, { mode: 0o600 })
    const stamp = fs.statSync(file, { bigint: true }).mtimeNs
    const args = ['-n', '-i', 'NONE', '--cmd', 'set nomodeline']
    if (adding) args.push('-c', ref ? 'normal! G' : 'normal! 2G$')
    const result = spawnSync(process.env.OFFIDIA_EDITOR || 'nvim', [...args, '--', file], { stdio: 'inherit' })
    if (result.error) throw result.error
    const input = fs.readFileSync(file, 'utf8')
    keep = input !== editor.text || (adding && fs.statSync(file, { bigint: true }).mtimeNs !== stamp)
    if (result.status !== 0) throw Error('Editor exited without committing')
    if (!keep) return 'No changes'
    editor.apply(input)
    if (!adding && before === JSON.stringify(page)) {
      keep = false
      return 'No changes'
    }
    page.updated = doc.modified = new Date().toISOString()
    if (adding) {
      page.created = page.updated
      if (db) {
        page.props ??= {}
        for (const p of db.props.filter(p => p.type === 'unique_id')) {
          let next = p.next || 1
          for (const row of doc.pages) if (row.parent === page.parent && row.props?.[p.id] >= next) next = row.props[p.id] + 1
          page.props[p.id] = next
          p.next = next + 1
        }
      }
      doc.pages.push(page)
    }
    save()
    keep = false
    return 'Saved ' + printable(page.id)
  } finally {
    if (keep) console.error('Draft kept at ' + file)
    else fs.rmSync(dir, { recursive: true, force: true })
  }
}

try { main() } catch (error) {
  console.error('offidia: ' + printable(error.message))
  process.exitCode = 1
}

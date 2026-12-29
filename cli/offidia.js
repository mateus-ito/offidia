#!/usr/bin/env node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { parseArgs, stripVTControlCharacters } from 'node:util'
import { draft } from './page.js'

const usage = 'offidia [--file offidia.html] [list | add [title] [--parent ID] | edit ID_OR_TITLE]\nWithout a command, browse pages with fzf. Set OFFIDIA_FILE to choose a default notebook.'
const printable = s => stripVTControlCharacters(s).replace(/[\x00-\x1f\x7f]/g, ' ')

function open(file) {
  const html = fs.readFileSync(file, 'utf8')
  const tag = /<script type="application\/offidia\+json" id="offidia-doc">/.exec(html)
  if (!tag) throw Error('Missing Offidia document')
  const start = tag.index + tag[0].length, end = html.indexOf('</script>', start)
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
      file: { type: 'string', short: 'f', default: process.env.OFFIDIA_FILE || 'offidia.html' },
      parent: { type: 'string' }, help: { type: 'boolean', short: 'h' }
    }
  })
  const [command, ref] = positionals
  if (values.help) return console.log(usage)
  if (![undefined, 'list', 'edit', 'add'].includes(command) || positionals.length > 2 ||
      (command === 'list' && ref !== undefined) || (command === 'edit' && !ref) ||
      (command !== 'add' && values.parent !== undefined)) throw Error(usage)

  const file = fs.realpathSync(values.file)
  if (command === 'list') {
    for (const p of open(file).doc.pages) console.log(printable(p.id) + '\t' + printable(p.title || '(untitled)'))
    return
  }
  if (command) return console.log(edit(open(file), command === 'add', ref, values.parent))

  let status = ''
  while (true) {
    const notebook = open(file)
    const choice = pick(notebook.doc.pages, status)
    if (!choice) return
    const { key, selected, query } = choice
    if (key !== 'ctrl-n' && (!selected || selected.locked || (!key && selected.db))) {
      status = !selected ? 'Select a page first' : selected.locked ? 'Page locked' : 'Select a row or press Ctrl-A to add one'
      continue
    }
    if (key === 'ctrl-n') status = edit(notebook, true, query)
    else if (key === 'ctrl-a') status = edit(notebook, true, '', selected.id)
    else status = edit(notebook, false, selected.id)
  }
}

function pick(pages, status) {
  const byId = new Map(pages.map(p => [p.id, p]))
  const rows = pages.map((page, i) => {
    const names = [], seen = new Set()
    for (let p = page; p && !seen.has(p); p = byId.get(p.parent)) {
      seen.add(p)
      names.unshift(p.title || '(untitled)')
    }
    const tags = (page.tags || []).map(t => ' #' + t).join('')
    const kind = page.locked ? ' [locked]' : page.db ? ' [database]' : ''
    return i + '\t' + printable(names.join(' / ') + kind + tags + '  ·  ' + page.id)
  })
  const result = spawnSync('fzf', [
    '--layout=reverse', '--prompt=Offidia > ', '--delimiter=\t', '--with-nth=2..',
    '--header=' + (status ? status + '\n' : '') + 'Enter edit   Ctrl-N new   Ctrl-A new child   Esc quit',
    '--print-query', '--expect=ctrl-n,ctrl-a', '--no-multi'
  ], {
    input: rows.join('\n'), encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, FZF_DEFAULT_OPTS: '', FZF_DEFAULT_OPTS_FILE: '' }
  })
  if (result.error?.code === 'ENOENT') throw Error('Install fzf to browse, or run offidia list')
  if (result.error) throw result.error
  if (result.status === 130 || result.signal === 'SIGINT') return
  if (![0, 1].includes(result.status)) throw Error('fzf failed. Run offidia in an interactive terminal')
  const [query, key, row] = result.stdout.split('\n')
  if (!key && !row) return
  return { query, key, selected: row ? pages[Number(row.split('\t')[0])] : null }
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

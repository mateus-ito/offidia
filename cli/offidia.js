#!/usr/bin/env node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { bufferRequest } from './buffers.js'
import { open, prepare } from './notebook.js'
import { fileURLToPath } from 'node:url'
import { choose, folder, picker, printable } from './notebooks.js'

const usage = 'offidia [--file FILE | --switch] [list | add [title] [--parent ID] | edit ID_OR_TITLE]\n' +
  'offidia folder [PATH]   Show or set your notebook folder (default: Documents)\n' +
  'Run offidia to browse pages. Press Ctrl-O to switch notebooks.'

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
  if (command === 'nvim') {
    const request = JSON.parse(fs.readFileSync(0, 'utf8'))
    return process.stdout.write(JSON.stringify(bufferRequest(request)))
  }
  const picking = command === 'pick' && ref
  if (command === 'folder') {
    if (positionals.length > 2 || values.file || values.switch || values.parent) throw Error(usage)
    return console.log(printable(folder(ref)))
  }
  if (![undefined, 'list', 'edit', 'add', 'pick'].includes(command) || positionals.length > 2 ||
      (command === 'list' && ref !== undefined) || (['edit', 'pick'].includes(command) && !ref) ||
      (command !== 'add' && values.parent !== undefined)) throw Error(usage)

  const explicit = values.file || (!values.switch && process.env.OFFIDIA_FILE)
  const file = explicit && fs.realpathSync(explicit)
  let current = file ? { file, notebook: open(file) } : choose(values.switch, open)
  if (!current) return
  if (command === 'list') {
    for (const p of current.notebook.doc.pages) console.log(printable(p.id) + '\t' + printable(p.title || '(untitled)'))
    return
  }
  if (command && !picking) return console.log(edit(current.notebook, command === 'add', ref, values.parent))

  const respond = item => fs.writeFileSync(ref, JSON.stringify(item), { flag: 'wx', mode: 0o600 })
  let status = ''
  while (true) {
    if (picking && current.refresh !== undefined) return respond(current)
    const { notebook } = current
    const choice = pick(notebook.doc.pages, path.basename(current.file), status)
    if (!choice) return
    const { key, query, index } = choice
    if (picking && key === 'f12') return respond({ file: current.file, refresh: query })
    const selected = notebook.doc.pages[index]
    if (key === 'ctrl-o') {
      try {
        current = choose(true, open) || current
        status = ''
      } catch (error) { status = printable(error.message) }
      continue
    }
    if (key !== 'ctrl-n' && (!selected || (selected.locked && (!selected.db || key === 'ctrl-a')))) {
      status = !selected ? 'Select a page first' : 'Page locked'
      continue
    }
    if (picking) {
      const adding = key === 'ctrl-n' || key === 'ctrl-a'
      const selection = { file: notebook.file, id: adding ? 'p-' + randomUUID() : selected.id }
      if (adding) selection.seed = { title: key === 'ctrl-n' ? query : '', parent: key === 'ctrl-a' ? selected.id : null }
      return respond(selection)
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
    if (process.env.NO_COLOR) return printable(parent + title + kind + tags) + '\t' + printable(page.id)
    const dim = text => '\x1b[2m' + printable(text) + '\x1b[0m'
    return dim(parent) + printable(title + kind) + '\x1b[36m' + printable(tags) + '\x1b[0m' + '\t' + dim(page.id)
  })
  return picker(rows, printable(file), 'Find page',
    'Enter edit   Ctrl-N new   Ctrl-A child   Ctrl-O notebooks   Tab IDs   Esc quit',
    status, 'ctrl-n,ctrl-a,ctrl-o')
}

function edit(notebook, adding, ref, parentId) {
  const { doc } = notebook
  const parent = parentId ? find(doc.pages, parentId) : null
  const page = adding ? { id: 'p-' + randomUUID(), title: ref || '', icon: '', parent: parent?.id || null, blocks: [] } : find(doc.pages, ref)
  const editor = prepare(notebook, page, adding)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'offidia-'))
  const file = path.join(dir, 'page.md')
  const recovery = path.join(dir, 'recovery.md')
  const state = path.join(dir, 'session.json')
  let keep = false
  try {
    fs.writeFileSync(file, editor.text, { mode: 0o600 })
    const stamp = fs.statSync(file, { bigint: true }).mtimeNs
    const args = ['-n', '-i', 'NONE', '--cmd', 'set nomodeline']
    fs.writeFileSync(state, JSON.stringify({
      file: notebook.file, version: notebook.version, id: page.id, seed: adding ? page : undefined
    }), { mode: 0o600 })
    args.push('-c', 'lua dofile(vim.env.OFFIDIA_LUA)')
    if (adding) args.push('-c', ref ? 'normal! G' : 'normal! 2G$')
    const result = spawnSync(process.env.OFFIDIA_EDITOR || 'nvim', [...args, '--', file], {
      stdio: 'inherit',
      env: { ...process.env, OFFIDIA_NODE: process.execPath, OFFIDIA_SESSION: dir,
        OFFIDIA_LUA: fileURLToPath(new URL('./editor.lua', import.meta.url)),
        OFFIDIA_HELPER: fileURLToPath(new URL('./live.js', import.meta.url)) }
    })
    if (result.error) throw result.error
    if (fs.existsSync(path.join(dir, 'live'))) {
      keep = fs.existsSync(recovery)
      if (keep) throw Error('Uncommitted changes after a failed write')
      if (result.status !== 0) throw Error('Editor exited. Previous writes remain saved')
      return JSON.parse(fs.readFileSync(state, 'utf8')).saved ? 'Saved' : 'No changes'
    }
    // Editors that ignore Neovim startup commands still commit once on exit.
    const input = fs.readFileSync(file, 'utf8')
    keep = input !== editor.text || (adding && fs.statSync(file, { bigint: true }).mtimeNs !== stamp)
    if (result.status !== 0) throw Error('Editor exited without committing')
    if (!keep) return 'No changes'
    const written = editor.write(input)
    keep = false
    return written ? 'Saved ' + printable(page.id) : 'No changes'
  } finally {
    if (keep) console.error('Draft kept at ' + (fs.existsSync(recovery) ? recovery : file))
    else fs.rmSync(dir, { recursive: true, force: true })
  }
}

try { main() } catch (error) {
  console.error('offidia: ' + printable(error.message))
  process.exitCode = 1
}

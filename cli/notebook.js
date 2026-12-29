import fs from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { runtime } from './button-runtime.js'
import { draft } from './page.js'
import { tag } from './notebooks.js'

const revision = text => createHash('sha256').update(text).digest('hex')

export function open(file) {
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
      const output = html.slice(0, start) + '\n' + json + '\n' + html.slice(end)
      fs.writeFileSync(tmp, output, { flag: 'wx', mode: 0o600, flush: true })
      fs.chmodSync(tmp, mode)
      if (fs.readFileSync(file, 'utf8') !== html) throw Error('Notebook changed during editing. Reopen it and merge your draft')
      fs.renameSync(tmp, file)
      return revision(output)
    } finally {
      fs.rmSync(tmp, { force: true })
    }
  }
  return { doc, save, file, version: revision(html), appSource: () => html.slice(end) }
}

export function prepare(notebook, page, adding = false, buttons) {
  const { doc, save } = notebook
  const parent = doc.pages.find(p => p.id === page.parent)
  if ((page.locked && !page.db) || (adding && parent?.locked)) throw Error('Unlock the page in Offidia first')
  const db = parent?.db
  const before = JSON.stringify(page)
  const editor = draft(page, db, doc, buttons)
  function write(input, approvedOptions) {
    // Stage options in the request's private document. Validate the entire draft
    // before asking, then replay against the same page/schema on confirmation.
    const newOptions = []
    let engine
    function addOption(field, name) {
      if (parent.locked) throw Error('Unlock the database before adding options')
      engine ??= runtime(doc)
      newOptions.push([field.name, name])
      return engine.optionByName(field, name, true).id
    }
    const rows = editor.apply(input, approvedOptions && addOption)
    if (approvedOptions && !isDeepStrictEqual(approvedOptions, newOptions)) {
      if (approvedOptions.length) throw Error('Options changed during confirmation. Try again')
      return { newOptions }
    }
    const changed = adding || before !== JSON.stringify(page)
    if (!changed && !rows.length) return null
    doc.modified = new Date().toISOString()
    if (newOptions.length) parent.updated = doc.modified
    if (changed) page.updated = doc.modified
    for (const row of rows) row.updated = doc.modified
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
    // Recompute linked filters and repeated columns before committing a table edit.
    const text = rows.length || !input.trim() ? draft(page, db, doc).text : input
    return { version: save(), text }
  }
  return { text: editor.text, write, get completions() { return editor.completions } }
}

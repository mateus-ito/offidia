import { createHash } from 'node:crypto'
import { open, prepare } from './notebook.js'

// Rebuild the draft against the latest file on every request. Unrelated pages
// may change freely, but edits to this page or its projected rows require review.
function buffer(book, { id, seed, input, base }) {
  const { pages } = book.doc
  const existing = pages.find(p => p.id === id)
  if (seed && existing) throw Error('Page already exists')
  if (!seed && !existing) throw Error('Page no longer exists')
  if (seed?.parent && !pages.some(p => p.id === seed.parent)) throw Error('Parent no longer exists')
  const page = existing || { id, title: seed.title, parent: seed.parent, icon: '', blocks: [] }
  const editor = prepare(book, page, !!seed)
  const schema = pages.find(p => p.id === page.parent)?.db?.props
  const version = createHash('sha256').update(JSON.stringify([page, schema, editor.text])).digest('hex')
  if (input !== undefined) {
    if (version !== base) throw Error('Page changed on disk. Use :OffidiaDiff to compare before saving')
    const written = editor.write(input)
    if (written) return buffer(book, { id })
  }
  return { text: editor.text, version, title: page.title }
}

function linkTargets(pages) {
  const byId = new Map(pages.map(p => [p.id, p]))
  return pages.map(page => {
    const names = [], seen = new Set()
    for (let p = page; p && !seen.has(p.id); p = byId.get(p.parent)) {
      seen.add(p.id)
      names.push(p.title?.replace(/\s+/g, ' ').trim() || '(untitled)')
    }
    const label = names[0].replace(/[\\[\]*_`<>~]/g, '\\$&')
    const id = encodeURIComponent(page.id).replaceAll('(', '%28').replaceAll(')', '%29')
    return { path: names.reverse().join(' / '), value: '[' + label + '](#p/' + id + ')' }
  })
}

// Match the catalog shipped in this notebook. Never execute notebook scripts.
function iconTargets(book) {
  const source = book.appSource()
  const items = new Map()
  const add = (value, label) => {
    if (typeof value === 'string' && !items.has(value))
      items.set(value, { path: label.replace(/\s+/g, ' ').trim(), value: JSON.stringify(value) })
  }
  add('', 'Remove icon')
  for (const emoji of book.doc.emojis || []) add(emoji.src, emoji.name + ' · custom')
  const data = source.match(/const EMOJI_DATA\s*=\s*\[([\s\S]*?)\r?\n\]/)?.[1] || ''
  for (const [, symbol, words, category] of data.matchAll(/\['([^']+)',\s*'([^']+)',\s*'([^']+)'\]/g))
    add(symbol, symbol + '  ' + words + ' · ' + category)
  const names = source.match(/const PAGE_ICON_NAMES\s*=\s*`([\sa-z0-9-]+)`/)?.[1] || ''
  for (const name of names.trim().split(/\s+/)) if (name) add('icon:' + name, name + ' · Lucide')
  for (const page of book.doc.pages) {
    if (page.icon && !page.icon.startsWith('data:')) add(page.icon, page.icon + ' · ' + page.title)
  }
  return [...items.values()]
}

export function bufferRequest({ file, pages, links, icons }) {
  const book = open(file)
  if (icons) return iconTargets(book)
  if (links) return linkTargets(book.doc.pages)
  if (!pages.length || (pages.length > 1 && pages.some(p => p.input !== undefined)))
    throw Error('Write one page at a time')
  return pages.map(page => {
    try { return buffer(book, page) }
    catch (error) { return { error: error.message } }
  })
}

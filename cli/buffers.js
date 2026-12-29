import { createHash } from 'node:crypto'
import { diffArrays } from 'diff'
import { press } from './buttons.js'
import { buttonLine } from './markdown.js'
import { open, prepare } from './notebook.js'

// Match generated controls separately from identical text in code examples.
// Restore missing buttons at their offsets within each changed run of lines.
function repairButtons(original, input, buttons) {
  if (!input.trim() || (!buttons.length && !input.includes('▶'))) return input
  const split = text => text.match(/^(---\n[\s\S]*?\n---\n)?([\s\S]*)$/)
  const [, header = '', body] = split(input)
  const [, oldHeader = '', oldBody] = split(original)
  const first = oldHeader.split('\n').length
  const generated = new Set(buttons.map(b => b.line - first))
  const before = oldBody.split('\n').map((text, i) => ({ text, button: generated.has(i) }))
  let fence
  const after = body.split('\n').map(text => {
    const button = !fence && buttonLine(text)
    if (fence) {
      if (text.trimEnd() === fence) fence = undefined
    } else fence = text.match(/^(`{3,})\s*([^`\s]*)\s*$/)?.[1]
    return { text, button }
  })
  const parts = diffArrays(before, after, {
    comparator: (a, b) => a.text === b.text && a.button === b.button
  })
  const result = []
  let removed = []
  for (const part of parts) {
    if (part.removed) {
      removed = part.value
      continue
    }
    const kept = part.added ? part.value.filter(line => !line.button) : []
    removed.forEach((line, index) => {
      if (line.button) kept.splice(index, 0, line)
    })
    result.push(...kept)
    removed = []
    if (!part.added) result.push(...part.value)
  }
  result.push(...removed.filter(line => line.button))
  return header + result.map(line => line.text).join('\n')
}

// Rebuild the draft against the latest file on every request. Unrelated pages
// may change freely, but edits to this page or its projected rows require review.
function buffer(book, { id, seed, input, base }) {
  const { pages } = book.doc
  const existing = pages.find(p => p.id === id)
  if (seed && existing) throw Error('Page already exists')
  if (!seed && !existing) throw Error('Page no longer exists')
  if (seed?.parent && !pages.some(p => p.id === seed.parent)) throw Error('Parent no longer exists')
  const page = existing || { id, title: seed.title, parent: seed.parent, icon: '', blocks: [] }
  const buttons = []
  const editor = prepare(book, page, !!seed, buttons)
  const schema = pages.find(p => p.id === page.parent)?.db?.props
  const version = createHash('sha256').update(JSON.stringify([page, schema, editor.text])).digest('hex')
  if (input !== undefined) {
    if (version !== base) throw Error('Page changed on disk. Use :OffidiaDiff to compare before saving')
    const corrected = repairButtons(editor.text, input, buttons)
    const repaired = corrected !== input || (!input.trim() && buttons.length > 0)
    try {
      const written = editor.write(corrected)
      if (written || repaired) return { ...buffer(book, { id }), repaired }
    } catch (error) {
      if (corrected !== input) return { corrected, saveError: error.message }
      throw error
    }
  }
  return { text: editor.text, version, title: page.title, buttons }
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

export async function bufferRequest({ file, pages, links, icons }) {
  const book = open(file)
  if (icons) return iconTargets(book)
  if (links) return linkTargets(book.doc.pages)
  if (!pages.length || (pages.length > 1 && pages.some(p => p.input !== undefined || p.button)))
    throw Error('Write one page at a time')
  const action = pages[0].button
  if (action) {
    const { id, base } = pages[0]
    const current = buffer(book, { id })
    if (current.version !== base) throw Error('Page changed on disk. Check the button and try again')
    const control = current.buttons.find(b => b.line === action.line)
    if (!control) throw Error('No button here')
    const result = await press(book, book.doc.pages.find(p => p.id === id), control, action)
    if (result.changed) {
      result.buffer = buffer(book, { id })
      book.save()
    }
    return [result]
  }
  return pages.map(page => {
    try { return buffer(book, page) }
    catch (error) { return { error: error.message } }
  })
}

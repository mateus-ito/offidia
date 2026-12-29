import { createHash } from 'node:crypto'
import { diffArrays } from 'diff'
import { press } from './buttons.js'
import { buttonLine } from './markdown.js'
import { open, prepare } from './notebook.js'

// Treat a fenced example as one unit so repairs never insert a live button
// between the backticks. Only the original draft has trusted line metadata.
function buttonTokens(body, generated) {
  const lines = body.split('\n'), tokens = []
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i]
    const fence = text.match(/^(`{3,})\s*([^`\s]*)\s*$/)?.[1]
    if (fence) {
      const start = i++
      while (i < lines.length && lines[i].trimEnd() !== fence) i++
      tokens.push({ text: lines.slice(start, i + 1).join('\n'), button: false })
    } else {
      tokens.push({ text, button: generated ? generated.has(i) : buttonLine(text) })
    }
  }
  return tokens
}

function repairButtons(original, input, buttons) {
  if (original === input || !input.trim() || (!buttons.length && !input.includes('▶'))) return input
  // A pasted button alone must never turn into an intentional blank write.
  if (input.split('\n').every(line => !line.trim() || buttonLine(line))) return original
  const split = text => text.match(/^(---\n[\s\S]*?\n---\n)?([\s\S]*)$/)
  const [, oldHeader = '', oldBody] = split(original)
  // Pasting at the first line can put a control above the YAML delimiter.
  if (oldHeader) input = input.replace(/^(?:▶ .* · button[ \t]*\n)+(?=---\n)/, '')
  const [, rawHeader = '', body] = split(input)
  const header = rawHeader.split('\n').filter(line => !line.startsWith('▶ ') || !buttonLine(line)).join('\n')
  if (oldHeader && !header) return input // Let frontmatter validation report the problem.
  const first = oldHeader.split('\n').length
  const generated = new Set(buttons.map(b => b.line - first))
  const before = buttonTokens(oldBody, generated)
  const after = buttonTokens(body, null)
  // A move across a single paragraph can look like the paragraph moved.
  // If only controls changed, retain the exact original order and block IDs.
  const plain = tokens => tokens.filter(t => !t.button).map(t => t.text).join('\n')
  if (plain(before) === plain(after)) return header + oldBody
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
      if (!line.button) return
      // Recognize a removed marker or suffix only at the original control.
      const candidate = kept[index]?.text
      const partial = candidate === line.text.slice(2) || candidate === line.text.replace(/ · button$/, '')
      kept.splice(index, partial ? 1 : 0, line)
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
function buffer(book, { id, seed, input, base, approvedOptions = [] }) {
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
  const snapshot = () => ({ text: editor.text, version, title: page.title, buttons, completions: editor.completions })
  if (input !== undefined) {
    if (version !== base) throw Error('Page changed on disk. Use :OffidiaDiff to compare before saving')
    const corrected = repairButtons(editor.text, input, buttons)
    const repaired = corrected !== input || (!input.trim() && buttons.length > 0)
    if (!seed && corrected === editor.text) return { ...snapshot(), repaired }
    try {
      const written = editor.write(corrected, approvedOptions)
      if (written?.newOptions) return written
      if (written || repaired) return { ...buffer(book, { id }), repaired }
    } catch (error) {
      if (corrected !== input) return { corrected, saveError: error.message }
      throw error
    }
  }
  return snapshot()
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

import { databasePreview } from './database.js'
import { randomUUID } from 'node:crypto'
import { diffArrays } from 'diff'
import MarkdownIt from 'markdown-it'
import Turndown from 'turndown'

const md = new MarkdownIt().disable('image')
const down = new Turndown({ emDelimiter: '*' })
down.addRule('strike', { filter: ['s', 'del'], replacement: text => '~~' + text + '~~' })

function lineBlock(line) {
  const spaces = line.match(/^ */)[0].length
  if (spaces % 2 || spaces > 16 || line[spaces] === '\t') throw Error('Use two spaces per indent (up to eight levels)')
  const b = spaces ? { indent: spaces / 2 } : {}
  let text = line.slice(spaces)
  if (text === '---') return { ...b, type: 'divider' }
  const prefix = text.match(/^(#{1,3}|[-+*] \[[ xX]\]|[-+*]|\d+\.|>) /)
  if (!prefix) b.type = 'p'
  else {
    const mark = prefix[1]
    text = text.slice(prefix[0].length)
    if (mark.startsWith('#')) b.type = 'h' + mark.length
    else if (mark === '>') b.type = 'quote'
    else if (mark.includes('[')) {
      b.type = 'todo'
      b.checked = /x/i.test(mark)
    } else b.type = mark.endsWith('.') ? 'number' : 'bullet'
  }
  b.html = md.renderInline(text).replace(/<(\/?)strong>/g, '<$1b>').replace(/<(\/?)em>/g, '<$1i>')
  return b
}

function render(b, i) {
  const marker = '<!-- offidia:' + (i + 1) + ' ' + b.type + ' -->'
  if (b.type === 'divider' && !b.indent) return '---'
  if (b.type === 'code' && !b.indent && !/\s|`/.test(b.lang || '')) {
    let size = 3
    for (const [run] of b.text.matchAll(/`+/g)) size = Math.max(size, run.length + 1)
    const fence = '`'.repeat(size)
    return fence + (b.lang || '') + '\n' + b.text + '\n' + fence
  }
  const prefixes = { p: '', h1: '# ', h2: '## ', h3: '### ', quote: '> ', bullet: '- ', number: '1. ', todo: b.checked ? '- [x] ' : '- [ ] ' }
  if (!Object.hasOwn(prefixes, b.type) || !b.html || /<(?!\/?(?:b|i|s|code|a)(?:>| href="[^"]*">))/.test(b.html)) return marker
  const line = '  '.repeat(b.indent || 0) + prefixes[b.type] + down.turndown(b.html)
  if (line.includes('\n') || /^`{3}/.test(line)) return marker
  // Only expose inline formatting we can reproduce without losing markup.
  const check = lineBlock(line)
  return check.type === b.type && check.html === b.html ? line : marker
}

function parse(body, previews) {
  const lines = body.split('\n'), result = []
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    if (!raw.trim()) continue
    const preview = previews.get(raw)
    if (preview) {
      if (lines.slice(i + 1, i + 1 + preview.length).join('\n') !== preview.join('\n'))
        throw Error('Database tables are read-only. Open a row to edit it')
      result.push({ raw })
      i += preview.length
      continue
    }
    const fence = raw.match(/^(`{3,})\s*([^`\s]*)\s*$/)
    if (fence) {
      const start = ++i
      while (i < lines.length && lines[i].trimEnd() !== fence[1]) i++
      if (i === lines.length) throw Error('Unclosed code fence')
      const text = lines.slice(start, i).join('\n')
      result.push({ raw: lines.slice(start - 1, i + 1).join('\n'), block: { type: 'code', lang: fence[2], text } })
    } else if (raw.startsWith('<!-- offidia:')) result.push({ raw })
    else result.push({ raw, block: lineBlock(raw) })
  }
  return result
}

export function markdown(blocks, doc) {
  // The app seeds a new page with one empty paragraph. Let the first edit fill it.
  const empty = blocks.length === 1 && blocks[0].type === 'p' && blocks[0].html === ''
  const before = empty ? [''] : blocks.map(render)
  const previews = new Map()
  if (doc) blocks.forEach((block, i) => {
    if (block.type === 'database') {
      previews.set(before[i], ['', ...databasePreview(doc, block).split('\n'), '', '<!-- offidia:end -->'])
    }
  })
  function read(body) {
    if (empty && !body.trim()) return blocks
    const after = parse(body, previews)
    const markers = lines => lines.filter(s => s.startsWith('<!-- offidia:')).join('\n')
    const lines = after.map(item => item.raw)
    if (markers(before) !== markers(lines)) throw Error('Keep protected Offidia comments intact and in order')
    const result = []
    let old = 0, pos = 0, removed = []
    for (const part of diffArrays(before, lines)) {
      if (part.removed) {
        removed = blocks.slice(old, old + part.count)
        old += part.count
        continue
      }
      for (let j = 0; j < part.count; j++, pos++) {
        if (!part.added) result.push(blocks[old++])
        else {
          const { block } = after[pos], prior = removed[j]
          if (!block) throw Error('Cannot move protected blocks')
          const base = prior?.type === block.type ? { ...prior } : { id: prior?.id || 'b-' + randomUUID() }
          delete base.indent
          result.push({ ...base, ...block })
        }
      }
      removed = []
    }
    return result
  }
  const body = before.map(raw => previews.has(raw) ? [raw, ...previews.get(raw)].join('\n') : raw).join('\n')
  return { body, read }
}

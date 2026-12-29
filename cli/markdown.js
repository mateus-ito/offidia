import { databaseTable, cells } from './database.js'
import { randomUUID } from 'node:crypto'
import { diffArrays } from 'diff'
import MarkdownIt from 'markdown-it'
import Turndown from 'turndown'

const md = new MarkdownIt().disable('image')
const down = new Turndown({ emDelimiter: '*' })
down.addRule('strike', { filter: ['s', 'del'], replacement: text => '~~' + text + '~~' })

function inline(text) {
  return md.renderInline(text).replace(/<(\/?)strong>/g, '<$1b>').replace(/<(\/?)em>/g, '<$1i>')
}

function lineBlock(line) {
  const spaces = line.match(/^ */)[0].length
  if (spaces % 2 || spaces > 16 || line[spaces] === '\t') throw Error('Use two spaces per indent (up to eight levels)')
  const b = spaces ? { indent: spaces / 2 } : {}
  let text = line.slice(spaces)
  if (text === '---') return { ...b, type: 'divider' }
  const prefix = text.match(/^(#{1,3}|[-+*] \[[ xX]\]|[-+*]|\d+\.|> \[!note\]|>) /)
  if (!prefix) b.type = 'p'
  else {
    const mark = prefix[1]
    text = text.slice(prefix[0].length)
    if (mark.startsWith('#')) b.type = 'h' + mark.length
    else if (mark === '> [!note]') b.type = 'callout'
    else if (mark === '>') b.type = 'quote'
    else if (mark.includes('[')) {
      b.type = 'todo'
      b.checked = /x/i.test(mark)
    } else b.type = mark.endsWith('.') ? 'number' : 'bullet'
  }
  b.html = inline(text)
  return b
}

export const buttonLine = text => /^\s*▶ .* · button\s*$/.test(text)

function editable(b) {
  if (b.type === 'divider' && !b.indent) return '---'
  if (b.type === 'code' && !b.indent && !/\s|`/.test(b.lang || '')) {
    let size = 3
    for (const [run] of b.text.matchAll(/`+/g)) size = Math.max(size, run.length + 1)
    const fence = '`'.repeat(size)
    return fence + (b.lang || '') + '\n' + b.text + '\n' + fence
  }
  const prefixes = { p: '', h1: '# ', h2: '## ', h3: '### ', quote: '> ', callout: '> [!note] ', bullet: '- ', number: '1. ', todo: b.checked ? '- [x] ' : '- [ ] ' }
  if (!Object.hasOwn(prefixes, b.type) || !b.html || /<(?!\/?(?:b|i|s|code|a)(?:>| href="[^"]*">))/.test(b.html)) return null
  const line = '  '.repeat(b.indent || 0) + prefixes[b.type] + down.turndown(b.html)
  if (buttonLine(line) || line.startsWith('🔒 ') || line.startsWith('▦ ') || line.includes('\n') || /^`{3}/.test(line)) return null
  // Only expose inline formatting we can reproduce without losing markup.
  const check = lineBlock(line)
  return check.type === b.type && check.html === b.html ? line : null
}

const singleLine = value => String(value ?? '').replace(/\s+/g, ' ').trim()
const richText = html => singleLine(down.turndown(html || ''))

function link(label, url) {
  const text = singleLine(label || url).replace(/[\\[\]]/g, '\\$&')
  if (!/^(https?:\/\/|#p\/)/i.test(url)) return text
  return '[' + text + '](' + url.replace(/[\s()<>\\]/g, c => c === '(' ? '%28' : c === ')' ? '%29' : encodeURIComponent(c)) + ')'
}

function previewBlock(b, doc, blocks) {
  const page = id => doc.pages.find(p => p.id === id)
  const icon = b.icon && !b.icon.startsWith('asset:') ? b.icon + ' ' : ''
  const text = richText(b.html)
  switch (b.type) {
    case 'database': return databaseTable(doc, b).text
    case 'callout': return '> ' + (icon || '💡 ') + text
    case 'toggle': return '▸ ' + text
    case 'page': case 'transclude': {
      const target = page(b.page)
      const child = b.block && target?.blocks?.find(x => x.id === b.block)
      return link(target?.title || b.page, '#p/' + b.page) + (child?.html ? ' — ' + richText(child.html) : '')
    }
    case 'bookmark': case 'embed':
      return link(b.title || b.caption, b.url) + (b.desc ? ' — ' + singleLine(b.desc) : '')
    case 'button': return icon + '**' + singleLine(b.label || 'Button') + '** · button'
    case 'image': case 'video': case 'audio': case 'pdf': case 'file':
      return [b.type, b.name, b.caption || b.alt].filter(Boolean).map(singleLine).join(' · ')
    case 'equation': return '$$\n' + b.tex + '\n$$'
    case 'table': {
      const rows = b.rows.map(row => '| ' + row.map(v => richText(v).replaceAll('|', '\\|')).join(' | ') + ' |')
      if (rows.length) rows.splice(1, 0, '|' + ' --- |'.repeat(b.rows[0].length))
      return 'Table\n\n' + rows.join('\n')
    }
    case 'toc': return '**Contents**\n' + blocks.filter(x => /^h[123]$/.test(x.type))
      .map(x => '  '.repeat(Number(x.type[1]) - 1) + '- ' + richText(x.html)).join('\n')
    case 'breadcrumb': {
      const path = []
      let current = doc.pages.find(p => p.blocks === blocks)
      while (current && !path.includes(current)) {
        path.unshift(current)
        current = page(current.parent)
      }
      return path.map(p => singleLine(p.title)).join(' / ') || 'Breadcrumb'
    }
    case 'code': return b.text
    case 'divider': return '---'
    default: {
      const prefixes = { h1: '# ', h2: '## ', h3: '### ', bullet: '- ', number: '1. ', quote: '> ',
        todo: b.checked ? '- [x] ' : '- [ ] ' }
      return (prefixes[b.type] || '') + (text || (b.type === 'p' ? 'Empty paragraph' : b.type))
    }
  }
}

function subtreeEnd(blocks, index) {
  let end = index + 1
  while (end < blocks.length && blocks[end].indent > (blocks[index].indent || 0)) end++
  return end
}

function previewGroup(group, doc, blocks, controls) {
  const [head] = group
  if (head.type !== 'synced' && head.type !== 'columns') return previewBlock(head, doc, blocks)
  let label = '**Columns**'
  if (head.type === 'synced') {
    label = '**Synced note**'
    if (!head.orig && group.length === 1) {
      for (const page of doc.pages) {
        const i = page.blocks?.findIndex(b => b.type === 'synced' && b.orig && b.sync === head.sync)
        if (i >= 0) {
          group = page.blocks.slice(i, subtreeEnd(page.blocks, i))
          label += ' · ' + link(page.title, '#p/' + page.id)
          break
        }
      }
      if (group.length === 1) label += ' · source unavailable'
    }
  }
  let line = (controls?.line || 0) + 1
  const lines = group.slice(1).map(b => {
    const text = b.type === 'column' ? '' : previewBlock(b, doc, blocks)
    const button = controls && b.type === 'button' && blocks.includes(b)
    if (button) controls.buttons.push({ line, block: b.id })
    line += text.split('\n').length
    return button ? '▶ ' + text : text
  })
  return [label, ...lines].join('\n').trimEnd()
}

function simpleTable(block, doc, blocks) {
  const text = previewBlock(block, doc, blocks)
  const lines = text.split('\n')
  function read(input) {
    const rows = block.rows.map((row, i) => {
      const index = i === 0 ? 2 : i + 3
      if (input[index] === lines[index]) return row
      const values = cells(input[index], row.length)
      const original = cells(lines[index], row.length)
      return row.map((html, j) => {
        if (values[j] === original[j]) return html
        if (inline(richText(html)) !== html) throw Error('Rich table cells are read-only')
        return inline(values[j])
      })
    })
    if (input[0] !== lines[0] || input[1] !== '' || input[3] !== lines[3])
      throw Error('Keep the table header separator intact')
    return { ...block, rows }
  }
  return { text, read }
}

// Each special span has an internal diff key, independent of its editable cells.
function parse(body, previews, changes) {
  const lines = body.split('\n'), result = []
  let next = 0
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    if (!raw.trim()) continue
    if (buttonLine(raw) || raw.startsWith('🔒 ') || raw.startsWith('▦ ')) {
      const preview = previews[next++]
      if (!preview || raw !== preview.lines[0]) throw Error('Keep table labels and read-only blocks intact and in order')
      const input = lines.slice(i, i + preview.lines.length)
      input[0] = raw.slice(preview.prefix.length)
      let replacement
      if (preview.read && input.length === preview.lines.length) replacement = preview.read(input, changes)
      else if (!preview.lines.every((line, j) => lines[i + j] === line))
        throw Error('Locked blocks are read-only. Keep their content and order intact')
      result.push({ raw: preview.key, replacement })
      i += preview.lines.length - 1
      if (preview.read && lines[i + 1]?.trimStart().startsWith('|'))
        throw Error('Keep the same number of table rows')
      continue
    }
    const fence = raw.match(/^(`{3,})\s*([^`\s]*)\s*$/)
    if (fence) {
      const start = ++i
      while (i < lines.length && lines[i].trimEnd() !== fence[1]) i++
      if (i === lines.length) throw Error('Unclosed code fence')
      const text = lines.slice(start, i).join('\n')
      result.push({ raw: lines.slice(start - 1, i + 1).join('\n'), block: { type: 'code', lang: fence[2], text } })
    } else result.push({ raw, block: lineBlock(raw) })
  }
  if (next !== previews.length) throw Error('Keep all read-only blocks intact')
  return result
}

export function markdown(blocks, doc = { pages: [] }, controls) {
  // The app seeds a new page with one empty paragraph. Let the first edit fill it.
  const empty = blocks.length === 1 && blocks[0].type === 'p' && blocks[0].html === ''
  const groups = [], before = [], display = [], previews = []
  function preview(view, prefix) {
    const key = Symbol()
    const text = prefix + view.text.replace(/\r\n?/g, '\n').trimEnd()
    previews.push({ key, prefix, read: view.read, lines: text.split('\n') })
    before.push(key)
    display.push(text.includes('\n') ? text + '\n' : text)
  }
  // Database properties have a protected line but no backing content block.
  for (const property of controls?.properties || []) {
    controls.buttons.push({ line: controls.line++, property: property.id })
    groups.push([])
    preview({ text: '**' + singleLine(property.label || property.name || 'Button') + '** · button' }, '▶ ')
  }
  for (let i = 0; i < blocks.length;) {
    const block = blocks[i]
    const end = ['synced', 'columns'].includes(block.type) ? subtreeEnd(blocks, i) : i + 1
    const group = blocks.slice(i, end)
    groups.push(group)
    const line = empty ? '' : editable(block)
    if (line != null) {
      before.push(line)
      display.push(line)
    } else {
      const view = block.type === 'database' ? databaseTable(doc, block)
        : block.type === 'table' && block.rows?.length ? simpleTable(block, doc, blocks)
        : { text: previewGroup(group, doc, blocks, controls) }
      const button = controls && block.type === 'button'
      if (button) controls.buttons.push({ line: controls.line, block: block.id })
      preview(view, button ? '▶ ' : view.read ? '▦ ' : '🔒 ')
    }
    if (controls) controls.line += display.at(-1).split('\n').length
    i = end
  }
  function read(body, changes) {
    if (empty && !body.trim()) return blocks
    const after = parse(body, previews, changes)
    const lines = after.map(item => item.raw)
    const result = []
    let old = 0, pos = 0, removed = []
    for (const part of diffArrays(before, lines)) {
      if (part.removed) {
        removed = groups.slice(old, old + part.count).map(group => group[0])
        old += part.count
        continue
      }
      for (let j = 0; j < part.count; j++, pos++) {
        if (!part.added) {
          const group = groups[old++]
          if (after[pos].replacement) result.push(after[pos].replacement)
          else result.push(...group)
        }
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
    // Indenting the next paragraph would silently append it to the shared note or layout.
    for (const group of groups) {
      if (!group.length) continue
      const head = group[0]
      if (!['synced', 'columns'].includes(head.type)) continue
      const index = result.indexOf(head)
      if (index < 0 || subtreeEnd(result, index) !== index + group.length)
        throw Error('Keep text after a locked group outside its indentation')
    }
    return result
  }
  const body = display.join('\n')
  return { body, read, protectedBlocks: groups.filter((_, i) => typeof before[i] === 'symbol').flat() }
}

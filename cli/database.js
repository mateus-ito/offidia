import stringWidth from 'string-width'

export const editable = new Set(['text', 'url', 'phone', 'email', 'date', 'number', 'checkbox', 'select', 'status', 'multi_select'])

export function propertyValue(field, value, writing, addOption) {
  if (value == null) return null
  const option = v => {
    const matches = (field.options || []).filter(o => (writing ? o.name : o.id) === v)
    if (!matches.length && writing && addOption && typeof v === 'string' && v && v === v.trim() && !/[\r\n]/.test(v))
      return addOption(field, v)
    if (matches.length !== 1) throw Error('Unknown or ambiguous option for ' + field.name)
    return writing ? matches[0].id : matches[0].name
  }
  switch (field.type) {
    case 'select': case 'status': return option(value)
    case 'multi_select': if (Array.isArray(value)) return [...new Set(value.map(option))]; break
    case 'number': if (Number.isFinite(value)) return value; break
    case 'checkbox': if (typeof value === 'boolean') return value; break
    default: if (typeof value === 'string') return value
  }
  throw Error('Expected ' + field.type + ' for ' + field.name)
}

function cell(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().replace(/[\\|`*_[\]<>]/g, '\\$&')
}

function valueOf(row, field, doc) {
  const value = row.props?.[field.id]
  if (field.type === 'checkbox') return value ? 'Yes' : 'No'
  if (value == null) return ''
  const values = Array.isArray(value) ? value : [value]
  switch (field.type) {
    case 'select': case 'status': case 'multi_select':
      return values.map(id => field.options?.find(o => o.id === id)?.name ?? id).join(', ')
    case 'person': return values.map(id => doc.people?.find(p => p.id === id)?.name ?? id).join(', ')
    case 'relation': return values.map(id => doc.pages.find(p => p.id === id)?.title ?? id).join(', ')
    case 'files': return values.map(file => file.name).join(', ')
    case 'unique_id': return field.prefix ? field.prefix + '-' + value : value
    default: return value
  }
}

// Split only unescaped pipes. A literal backslash before a delimiter is doubled.
export function cells(line, count) {
  const values = []
  let part = ''
  for (let i = 1; i < line.length; i++) {
    if (line[i] === '\\' && i + 1 < line.length) part += line[i] + line[++i]
    else if (line[i] === '|') { values.push(part.trim()); part = '' }
    else part += line[i]
  }
  if (!line.startsWith('|') || !line.endsWith('|') || part || values.length !== count)
    throw Error('Keep the table columns and outer pipes intact. Escape literal pipes with \\|')
  return values
}

function parseValue(field, raw) {
  if (!raw) return null
  let value = raw
  if (field.type === 'checkbox') {
    if (!/^(yes|no|true|false)$/i.test(raw)) throw Error('Use Yes or No for ' + field.name)
    value = /^(yes|true)$/i.test(raw)
  }
  if (field.type === 'number') {
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) throw Error('Expected a number for ' + field.name)
    value = Number(raw)
  }
  if (field.type === 'multi_select') {
    if (field.options?.some(o => o.name.includes(','))) throw Error('Edit ' + field.name + ' in the row frontmatter')
    value = raw.split(',').map(x => x.trim())
  }
  return propertyValue(field, value, true)
}

function stage(changes, row, field, raw) {
  if (row.locked) throw Error('Row is locked: ' + row.title)
  if (field && !editable.has(field.type)) throw Error(field.name + ' is read-only')
  const text = raw.replace(/\\([\\|`*_\[\]<>])/g, '$1')
  const value = field ? parseValue(field, text) : text
  if (!changes.has(row)) changes.set(row, new Map())
  const patch = changes.get(row)
  const key = field?.id ?? null
  if (patch.has(key) && JSON.stringify(patch.get(key)) !== JSON.stringify(value))
    throw Error('Conflicting edits to the same cell in ' + row.title)
  patch.set(key, value)
}

export function applyCells(changes) {
  for (const [row, patch] of changes) {
    for (const [key, value] of patch) {
      if (key === null) { row.title = value; delete row.titleHtml }
      else if (value === null) { if (row.props) delete row.props[key] }
      else { row.props ??= {}; row.props[key] = value }
    }
  }
  return [...changes.keys()]
}

function table(rows, title, fields, doc, bindings, offset) {
  const header = [title, ...fields.map(f => f.name)].map(cell)
  const data = rows.map((row, i) => {
    const id = encodeURIComponent(row.id).replaceAll('(', '%28').replaceAll(')', '%29')
    const suffix = '](#p/' + id + ')'
    const values = ['[' + cell(row.title || '(untitled)') + suffix, ...fields.map(f => cell(valueOf(row, f, doc)))]
    bindings.set(offset + 2 + i, (line, changes) => {
      const input = cells(line, values.length)
      if (!input[0].startsWith('[') || !input[0].endsWith(suffix))
        throw Error('Keep row links and row order intact')
      if (input[0] !== values[0]) stage(changes, row, null, input[0].slice(1, -suffix.length))
      fields.forEach((field, j) => {
        if (input[j + 1] !== values[j + 1]) stage(changes, row, field, input[j + 1])
      })
    })
    return values
  })
  const widths = header.map((name, i) => data.reduce((w, r) => Math.max(w, stringWidth(r[i])), Math.max(3, stringWidth(name))))
  const line = cells => '| ' + cells.map((s, i) => s + ' '.repeat(widths[i] - stringWidth(s))).join(' | ') + ' |'
  return [line(header), line(widths.map(w => '-'.repeat(w))), ...data.map(line)].join('\n')
}

export function databaseTable(doc, block, full = false) {
  const view = block.views?.[0]
  const database = doc.pages.find(p => p.id === (view?.db || block.db))
  if (!database?.db) return { text: 'Database unavailable' }
  const { props, views } = database.db
  let rows = doc.pages.filter(p => p.parent === database.id && !p.tpl)
  const filters = view?.filters || []
  const supported = filters.every(f => ['is', 'is_not'].includes(f.op) &&
    props.some(p => p.id === f.prop && ['status', 'select'].includes(p.type)) &&
    f.value && !String(f.value).startsWith('g:'))
  if (filters.length && supported) {
    const method = view.filterOp === 'or' ? 'some' : 'every'
    rows = rows.filter(row => filters[method](f => (row.props?.[f.prop] === f.value) === (f.op === 'is')))
  }
  const label = !supported ? 'all rows, filter unsupported' : view?.name || (filters.length ? 'filtered' : 'all rows')
  const title = props.find(p => p.type === 'title')?.name || 'Title'
  const hidden = (view || views?.find(v => v.type === 'table') || views?.[0])?.hidden || []
  const fields = props.filter(p => !['title', 'formula', 'rollup', 'button', 'created_time', 'last_edited_time',
    'created_by', 'last_edited_by'].includes(p.type) && (full || !hidden.includes(p.id)))
  const bindings = new Map()
  const parts = ['**' + cell(database.title || 'Database') + '** · ' + cell(label) + ' · ' + rows.length + (rows.length === 1 ? ' row' : ' rows') + ' · gf to open']
  // Repeat titles in narrow groups so the database remains readable in a terminal.
  let offset = 2 // label and blank line
  for (let i = 0; i < Math.max(1, fields.length); i += 4) {
    parts.push(table(rows, title, fields.slice(i, i + 4), doc, bindings, offset))
    offset += rows.length + 3 // header, separator and blank line
    if (!full) break
  }
  const text = parts.join('\n\n')
  const lines = text.split('\n')
  function read(input, changes) {
    if (input.length !== lines.length) throw Error('Keep the same number of database rows')
    input.forEach((line, i) => {
      if (line === lines[i]) return
      const bind = bindings.get(i)
      if (!bind) throw Error('Keep the database heading and columns intact')
      bind(line, changes)
    })
  }
  return { text, read }
}

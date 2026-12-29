import stringWidth from 'string-width'

// A projection only. The notebook owns row identity, views and calculated values.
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

function table(rows, title, fields, doc) {
  const header = [title, ...fields.map(f => f.name)].map(cell)
  const data = rows.map(row => [row.title || '(untitled)', ...fields.map(f => valueOf(row, f, doc))].map(cell))
  const widths = header.map((name, i) => data.reduce((w, r) => Math.max(w, stringWidth(r[i])), Math.max(3, stringWidth(name))))
  const line = cells => '| ' + cells.map((s, i) => s + ' '.repeat(widths[i] - stringWidth(s))).join(' | ') + ' |'
  return [line(header), line(widths.map(w => '-'.repeat(w))), ...data.map(line)].join('\n')
}

export function databasePreview(doc, block, full = false) {
  const view = block.views?.[0]
  const database = doc.pages.find(p => p.id === (view?.db || block.db))
  if (!database?.db) return 'Database unavailable'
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
  const parts = ['**' + cell(database.title || 'Database') + '** · ' + cell(label) + ' · ' + rows.length + (rows.length === 1 ? ' row' : ' rows') + ' · read-only']
  // Repeat titles in narrow groups so the database remains readable in a terminal.
  for (let i = 0; i < Math.max(1, fields.length); i += 4) {
    parts.push(table(rows, title, fields.slice(i, i + 4), doc))
    if (!full) break
  }
  return parts.join('\n\n')
}

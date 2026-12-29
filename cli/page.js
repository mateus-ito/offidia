import { isDeepStrictEqual } from 'node:util'
import { databasePreview } from './database.js'
import YAML from 'yaml'
import { markdown } from './markdown.js'

const editable = new Set(['text', 'url', 'phone', 'email', 'date', 'number', 'checkbox', 'select', 'status', 'multi_select'])

function propertyValue(field, value, writing) {
  if (value == null) return null
  const option = v => {
    const matches = field.options?.filter(o => (writing ? o.name : o.id) === v)
    if (matches?.length !== 1) throw Error('Unknown or ambiguous option for ' + field.name)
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

export function draft(page, db, doc) {
  if (page.db) {
    const text = databasePreview(doc, { db: page.id }, true) + '\n'
    return { text, apply() { throw Error('Database tables are read-only. Open a row to edit it') } }
  }
  const fields = new Map()
  const meta = { title: page.title, icon: page.icon || '', tags: page.tags || [] }
  if (db) {
    meta.properties = Object.create(null)
    for (const field of db.props.filter(p => editable.has(p.type))) {
      if (fields.has(field.name)) throw Error('Duplicate database property name ' + field.name)
      fields.set(field.name, field)
      meta.properties[field.name] = propertyValue(field, page.props?.[field.id], false)
    }
  }
  const content = markdown(page.blocks, doc)
  const text = '---\n' + YAML.stringify(meta, { lineWidth: 0 }) + '---\n\n' + content.body + '\n'
  function apply(input) {
    const match = input.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/)
    if (!match) throw Error('Expected YAML frontmatter between --- lines')
    const data = YAML.parse(match[1], { maxAliasCount: 0 })
    if (!data || typeof data.title !== 'string' || /[\r\n]/.test(data.title)) throw Error('Expected a single-line title')
    for (const key of Object.keys(data)) if (!Object.hasOwn(meta, key)) throw Error('Unknown key ' + key)
    if (data.title !== page.title) {
      page.title = data.title
      delete page.titleHtml
    }
    if ('icon' in data) {
      if (typeof data.icon !== 'string') throw Error('Expected an icon string')
      if (data.icon !== meta.icon) page.icon = data.icon
    }
    if ('tags' in data && !isDeepStrictEqual(data.tags, meta.tags)) {
      if (!Array.isArray(data.tags) || data.tags.length > 50 ||
          data.tags.some(t => typeof t !== 'string' || !t.trim() || [...t].length > 60)) throw Error('Expected up to 50 tags of 1–60 characters')
      if (data.tags.length) page.tags = data.tags
      else delete page.tags
    }
    if ('properties' in data) {
      if (!data.properties || typeof data.properties !== 'object' || Array.isArray(data.properties)) throw Error('Expected a properties mapping')
      for (const [key, value] of Object.entries(data.properties)) {
        const field = fields.get(key)
        if (!field) throw Error('Unknown property ' + key)
        if (isDeepStrictEqual(value, meta.properties[key])) continue
        page.props ??= {}
        if (value === null) delete page.props[field.id]
        else page.props[field.id] = propertyValue(field, value, true)
      }
    }
    page.blocks = content.read(match[2])
  }
  return { text, apply }
}

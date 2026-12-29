import { isDeepStrictEqual } from 'node:util'
import { databaseTable, applyCells, editable, propertyValue } from './database.js'
import YAML from 'yaml'
import { markdown } from './markdown.js'

function completions(fields) {
  const result = Object.create(null)
  for (const field of fields.values()) {
    const checkbox = field.type === 'checkbox'
    if (!checkbox && !['select', 'status', 'multi_select'].includes(field.type)) continue
    const names = checkbox ? [true, false] : (field.options || []).map(o => o.name)
    // Use the same key spelling as the draft, and quote values safely even
    // inside inline YAML lists (including names like "true" and "a,b").
    const key = YAML.stringify({ [field.name]: null }, { lineWidth: 0 }).replace(/: null\n$/, '')
    const items = names.filter(name => checkbox || (typeof name === 'string' && name && !/[\r\n]/.test(name)))
      .map(name => ({
        abbr: String(name),
        word: YAML.stringify(name, { collectionStyle: 'flow', blockQuote: false, lineWidth: 0 }).trimEnd()
      }))
    result[key] = { multi: field.type === 'multi_select', items }
  }
  return result
}

export function draft(page, db, doc, buttons) {
  if (page.db) {
    const table = databaseTable(doc, { db: page.id }, true)
    return {
      text: table.text + '\n',
      apply(input) {
        if (!input.trim()) return [] // Restore the table instead of deleting rows.
        const changes = new Map()
        table.read(input.replace(/\r\n/g, '\n').trimEnd().split('\n'), changes)
        return applyCells(changes)
      }
    }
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
  const header = '---\n' + YAML.stringify(meta, { lineWidth: 0 }) + '---\n\n'
  const content = markdown(page.blocks, doc, buttons && {
    buttons, line: header.split('\n').length, properties: db?.props.filter(p => p.type === 'button')
  })
  const text = header + content.body + '\n'
  function apply(input, addOption) {
    if (!input.trim()) {
      // A blank write clears ordinary content without deleting protected structures.
      page.blocks = content.protectedBlocks
      return []
    }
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
        else page.props[field.id] = propertyValue(field, value, true, addOption)
      }
    }
    const changes = new Map()
    page.blocks = content.read(match[2], changes)
    return applyCells(changes)
  }
  return { text, apply, get completions() { return completions(fields) } }
}

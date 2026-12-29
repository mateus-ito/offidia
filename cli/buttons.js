// Resolve actions exclusively from the notebook, never from the Markdown label.
// Each confirmation replays the same snapshot in memory. Only the final request
// can commit, so cancellation leaves no partially applied sequence on disk.
export async function press(book, page, control, { revision, approved = 0, dirty = [] }) {
  if (approved && revision !== book.version) throw Error('Notebook changed during confirmation. Try again')
  const { runtime } = await import('./button-runtime.js')
  let prompt
  const engine = runtime(book.doc, ({ body, actions }) => {
    if (approved-- > 0) return true
    prompt = { body, cancel: actions[0].label, ok: actions[1].label }
    return false
  })
  const db = engine.dbPageOf(page.parent)
  let steps, host
  if (control.property) {
    const prop = db.db.props.find(p => p.type === 'button' && p.id === control.property)
    steps = engine.btnNormAction(prop.action).steps
  } else {
    const block = page.blocks.find(b => b.type === 'button' && b.id === control.block)
    if (block.editing != null) throw Error('Finish editing the button template in Offidia first')
    const copy = structuredClone(block)
    engine.normalizeButton(copy)
    steps = copy.actions
    host = engine.btnBlockHost(page, block)
  }
  if (!steps.length) throw Error('No actions configured for this button')
  // Missing filters would otherwise widen a bulk edit to every row.
  for (const step of steps) {
    if (step.target !== 'db') continue
    const target = engine.dbPageOf(step.db)
    if (step.where.some(f => !target?.db.props.some(p => p.id === f.prop)))
      throw Error('Button filter refers to a missing property')
  }
  const before = new Map(book.doc.pages.map(p => [p.id, JSON.stringify(p)]))
  const result = await engine.btnRun(db, page, steps, host)
  if (prompt) return { prompt, revision: book.version }
  if (!result.open && host?.goTo) result.open = { id: host.goTo, how: 'full' }
  if (control.property && result.open && !result.open.how) {
    const target = book.doc.pages.find(p => p.id === result.open.id)
    if (engine.dbPageOf(target?.parent)) result.open.how = 'side'
  }
  result.urls = result.urls.map(value => {
    if (!URL.canParse(value)) throw Error('Unsupported button URL')
    const url = new URL(value)
    if (!['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol)) throw Error('Unsupported button URL')
    return url.href
  })
  const changed = book.doc.pages.filter(p => before.get(p.id) !== JSON.stringify(p))
  for (const target of changed) {
    if (dirty.includes(target.id)) throw Error('Save unsaved edits to ' + target.title + ' first')
    if (target.locked && !target.db) throw Error('Unlock ' + target.title + ' first')
  }
  if (changed.length) {
    book.doc.modified = new Date().toISOString()
    for (const target of changed) target.updated = book.doc.modified
    result.changed = true
  }
  return result
}

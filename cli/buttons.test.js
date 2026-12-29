import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { bufferRequest } from './buffers.js'
import { open } from './notebook.js'

function demo(t, actions) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'offidia-buttons-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'test.html')
  const doc = JSON.parse(fs.readFileSync('../src/doc.json'))
  if (actions) doc.pages.find(p => p.id === 'p-dm-proj').blocks.push({ type: 'button', id: 'extra', actions })
  fs.writeFileSync(file, '<script type="application/offidia+json" id="offidia-doc">' + JSON.stringify(doc) + '</script>')
  const page = id => open(file).doc.pages.find(p => p.id === id)
  const request = async (id, args) => (await bufferRequest({ file, pages: [{ id, ...args }] }))[0]
  async function run(id, key, options) {
    const { version, buttons, text } = await request(id)
    const { line } = buttons.find(b => (b.property || b.block) === key)
    assert.match(text.split('\n')[line - 1], /^▶ /)
    return request(id, { base: version, button: { line, ...options } })
  }
  return { file, page, request, run }
}

test('project shortcuts open a page, open a URL and create and open a task with automation defaults', async t => {
  const { run, page } = demo(t)
  assert.equal((await run('p-dm-proj', 'b-dm-p27')).open.id, 'p-dm-kickoff')
  assert.deepEqual((await run('p-dm-proj', 'b-dm-p28')).urls, ['https://developer.mozilla.org/'])
  const { open, buffer } = await run('p-dm-proj', 'b-dm-p26')
  assert.equal(open.how, 'full')
  assert.equal(page(open.id).parent, 'p-dm-tasks')
  assert.equal(page(open.id).props['c-dm-st'], 'o-dm-todo')
  assert.ok(buffer.text.includes('#p/' + open.id))
})

test('row property buttons survive regular edits and run edit automations', async t => {
  const { request, run, page } = demo(t)
  const id = 'p-dm-t1'
  const { version, text } = await request(id)
  await request(id, { base: version, input: text + 'Extra text\n' })
  assert.equal(page(id).blocks.at(-1).html, 'Extra text')
  assert.ok(!page(id).blocks.some(b => b.type === 'button'))
  await run(id, 'c-dm-btn')
  assert.equal(page(id).props['c-dm-st'], 'o-dm-done')
  assert.equal(page(id).props['c-dm-prog'], 100)
  assert.equal(page(id).props['c-dm-ok'], true)
})

test('insert clones blocks and newpage creates a child with a page link', async t => {
  const { run, page } = demo(t)
  await run('p-demo', 'b-help036')
  const blocks = page('p-demo').blocks
  const inserted = blocks[blocks.findIndex(b => b.id === 'b-help036') + 1]
  assert.equal(inserted.type, 'todo')
  assert.notEqual(inserted.id, 'b-help-btn1')
  const { open } = await run('p-demo', 'b-dm-d08')
  assert.equal(page(open.id).parent, 'p-demo')
  assert.ok(page('p-demo').blocks.some(b => b.page === open.id))
})

test('confirmation stages changes and rejects concurrent edits and unsaved targets', async t => {
  const { run, file, page } = demo(t, [
    { type: 'icon', icon: '📎' }, { type: 'confirm', text: 'Apply?', ok: 'Apply' },
    { type: 'icon', target: 'db', db: 'p-dm-tasks', icon: '⭐' }
  ])
  const press = opts => run('p-dm-proj', 'extra', opts)
  const before = fs.readFileSync(file)
  const { prompt, revision } = await press()
  assert.equal(prompt.body, 'Apply?')
  assert.equal(prompt.ok, 'Apply')
  assert.deepEqual(fs.readFileSync(file), before)
  await assert.rejects(press({ approved: 1, revision, dirty: ['p-dm-t1'] }), /unsaved/)
  assert.deepEqual(fs.readFileSync(file), before)
  fs.appendFileSync(file, '\n')
  await assert.rejects(press({ approved: 1, revision }), /changed/)
  await press({ approved: 1, revision: (await press()).revision })
  assert.equal(page('p-dm-proj').icon, '📎')
  assert.equal(page('p-dm-t1').icon, '⭐')
})

test('refuse stale lines, missing filters and local file URLs without persisting earlier steps', async t => {
  const { file, request, run } = demo(t, [
    { type: 'icon', icon: '⚠️' }, { type: 'open', target: 'url', url: './local.html' }
  ])
  const before = fs.readFileSync(file)
  await assert.rejects(request('p-dm-proj', { base: 'old', button: { line: 64 } }), /changed/)
  await assert.rejects(run('p-dm-proj', 'extra'), /Unsupported/)
  assert.deepEqual(fs.readFileSync(file), before)
  const bulk = demo(t, [
    { type: 'icon', target: 'db', db: 'p-dm-tasks', where: [{ prop: 'missing', op: 'empty' }] }
  ])
  await assert.rejects(bulk.run('p-dm-proj', 'extra'), /missing property/)
})

test('legacy addrow still opens the new row', async t => {
  const { run, page } = demo(t, [{ type: 'addrow', db: 'p-dm-tasks', title: 'Legacy task', open: true }])
  const result = await run('p-dm-proj', 'extra')
  assert.equal(page(result.open.id).title, 'Legacy task')
})

test('restore a deleted database button while saving the title and body', async t => {
  const { request, page } = demo(t)
  const id = 'p-dm-t1'
  const { text, buttons, version } = await request(id)
  const lines = text.split('\n')
  const [button] = lines.splice(buttons[0].line - 1, 1)
  const input = lines.join('\n').replace(/^title:.*$/m, 'title: Updated task') + 'My notes\n'
  const result = await request(id, { base: version, input })
  assert.equal(result.repaired, true)
  assert.ok(result.text.includes(button))
  assert.equal(page(id).title, 'Updated task')
  assert.equal(page(id).blocks.at(-1).html, 'My notes')
  assert.deepEqual(result.buttons.map(b => b.property), ['c-dm-btn'])
})

test('repair copied and edited buttons but preserve fenced examples and original actions', async t => {
  const { request, page } = demo(t)
  const id = 'p-dm-proj'
  const original = page(id).blocks.filter(b => b.type === 'button')
  const { text, buttons, version } = await request(id)
  const line = text.split('\n')[buttons[0].line - 1]
  const input = text.replace(line, '▶ **Renamed** · button') + line + '\n▶ My notes\n```\n' + line + '\n```\n'
  const result = await request(id, { base: version, input })
  assert.equal(result.repaired, true)
  assert.deepEqual(page(id).blocks.filter(b => b.type === 'button'), original)
  assert.equal(page(id).blocks.at(-1).text, line)
  assert.equal(page(id).blocks.at(-2).html, '▶ My notes')
  assert.equal(result.buttons.length, buttons.length)
  const again = await request(id, { base: result.version, input: result.text })
  assert.ok(!again.repaired)
})

test('keep a repaired draft unsaved when a separate validation error remains', async t => {
  const { request, file } = demo(t)
  const id = 'p-dm-t1'
  const before = fs.readFileSync(file)
  const { text, buttons, version } = await request(id)
  const lines = text.split('\n')
  const [button] = lines.splice(buttons[0].line - 1, 1)
  const input = lines.join('\n') + 'Keep this\n```\n'
  const result = await request(id, { base: version, input })
  assert.match(result.saveError, /Unclosed/)
  assert.ok(result.corrected.includes(button))
  assert.ok(result.corrected.includes('Keep this'))
  assert.deepEqual(fs.readFileSync(file), before)
})

test('pasting only a button over the entire buffer cannot clear a page', async t => {
  const { request, file } = demo(t)
  const id = 'p-dm-kickoff'
  const { text, version } = await request(id)
  const original = fs.readFileSync(file)
  const result = await request(id, { base: version, input: '▶ **Add task** · button\n' })
  assert.equal(result.repaired, true)
  assert.equal(result.text, text)
  assert.deepEqual(fs.readFileSync(file), original)
})

test('a moved button keeps its original position and a new adjacent code block stays intact', async t => {
  const { file, page, request } = demo(t)
  const book = open(file)
  const id = 'p-dm-proj'
  const project = book.doc.pages.find(p => p.id === id)
  const button = project.blocks.find(b => b.type === 'button')
  project.blocks = [{ id: 'a', type: 'p', html: 'Before' }, button, { id: 'z', type: 'p', html: 'After' }]
  book.save()
  const { text, version } = await request(id)
  const line = text.split('\n').find(l => l.startsWith('▶'))
  const moved = text.replace('Before\n' + line, line + '\nBefore')
  const restored = await request(id, { base: version, input: moved })
  assert.equal(restored.text, text)
  assert.deepEqual(page(id).blocks, project.blocks)
  const input = text.replace('Before\n' + line, '```js\nnewCode()\n```')
  const saved = await request(id, { base: version, input })
  assert.equal(saved.repaired, true)
  assert.equal(page(id).blocks[0].text, 'newCode()')
  assert.deepEqual(page(id).blocks[1], button)
  assert.equal(saved.text.split('\n')[saved.buttons[0].line - 1], line)
})

test('bulk edits reject invalid conditions before committing any step', async t => {
  for (const filter of [
    { prop: 'title' },
    { prop: 'title', op: 'contains', value: '' },
    { prop: 'title', op: 'unknown', value: 'anything' },
    { prop: 'c-dm-st', op: 'is_not', value: 'deleted-option' }
  ]) {
    const { file, run } = demo(t, [
      { type: 'icon', icon: '⚠️' },
      { type: 'icon', target: 'db', db: 'p-dm-tasks', where: [filter], icon: '⭐' }
    ])
    const before = fs.readFileSync(file)
    await assert.rejects(run('p-dm-proj', 'extra'), /filters/)
    assert.deepEqual(fs.readFileSync(file), before)
  }
})

test('a valid filter only changes matching rows and excludes templates', async t => {
  const { file, run } = demo(t, [{
    type: 'icon', target: 'db', db: 'p-dm-tasks', icon: '⭐',
    where: [{ prop: 'c-dm-st', op: 'is', value: 'o-dm-todo' }]
  }])
  await run('p-dm-proj', 'extra')
  const starred = open(file).doc.pages.filter(p => p.icon === '⭐').map(p => p.id)
  assert.deepEqual(starred, ['p-dm-t7', 'p-dm-t8', 'p-dm-t9'])
})

test('repeated confirmations create a single row and open that row only after approval', async t => {
  const { file, run } = demo(t, [
    { type: 'add', db: 'p-dm-tasks', id: 'row' },
    { type: 'confirm', text: 'First?' },
    { type: 'icon', target: 'made', from: 'row', icon: '🚀' },
    { type: 'confirm', text: 'Second?' },
    { type: 'open', target: 'made', from: 'row', how: 'side' }
  ])
  const before = fs.readFileSync(file)
  const count = open(file).doc.pages.length
  const first = await run('p-dm-proj', 'extra')
  assert.equal(first.prompt.body, 'First?')
  const second = await run('p-dm-proj', 'extra', { approved: 1, revision: first.revision })
  assert.equal(second.prompt.body, 'Second?')
  assert.deepEqual(fs.readFileSync(file), before)
  const result = await run('p-dm-proj', 'extra', { approved: 2, revision: second.revision })
  const pages = open(file).doc.pages
  assert.equal(pages.length, count + 1)
  assert.equal(result.open.how, 'side')
  assert.equal(pages.find(p => p.id === result.open.id).icon, '🚀')
})

test('repair buttons pasted above or into YAML without losing frontmatter edits', async t => {
  const { request, page } = demo(t)
  const id = 'p-dm-t1'
  const { text, version, buttons } = await request(id)
  const button = text.split('\n')[buttons[0].line - 1]
  const input = button + '\n' + text.replace(/^title:.*$/m, 'title: Changed\n' + button)
  const saved = await request(id, { base: version, input })
  assert.equal(saved.repaired, true)
  assert.equal(page(id).title, 'Changed')
  assert.equal(saved.text.split(button).length, 2)
})

test('removing just the marker or suffix does not leave a duplicate paragraph', async t => {
  const { request } = demo(t)
  const id = 'p-dm-proj'
  const { text, version, buttons } = await request(id)
  const button = text.split('\n')[buttons[0].line - 1]
  for (const fragment of [button.slice(2), button.replace(/ · button$/, '')]) {
    const saved = await request(id, { base: version, input: text.replace(button, fragment) })
    assert.equal(saved.repaired, true)
    assert.equal(saved.text, text)
  }
})

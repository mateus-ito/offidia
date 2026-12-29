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

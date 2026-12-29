import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import { draft } from './page.js'

const page = {
  id: 'p1', title: 'Notes', icon: '', parent: null, blocks: [
    { id: 'a', type: 'p', html: 'First', color: 'red' },
    { id: 'b', type: 'image', src: 'asset:one' },
    { id: 'c', type: 'todo', html: 'Last', checked: false }
  ]
}
const prefix = '<!DOCTYPE html><script type="application/offidia+json" id="offidia-doc">\n'
const suffix = '\n</script><script type="application/offidia+asset" data-key="one">data:x</script>'

function fixture(t, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'my notes.html')
  const html = prefix + JSON.stringify({ format: 'offidia/notes', version: 1, pages: [page], ...extra }) + suffix
  fs.writeFileSync(file, html)
  const editor = path.join(dir, 'editor')
  fs.writeFileSync(editor, '#!/bin/sh\nfor file do :; done\nexec node "$SCRIPT" "$file"\n', { mode: 0o700 })
  const script = path.join(dir, 'editor.cjs')
  function run(args, body = '') {
    fs.writeFileSync(script, "const fs = require('node:fs'), file = process.argv[2], source = fs.readFileSync(file, 'utf8')\n" + body)
    return spawnSync(process.execPath, ['offidia.js', ...args], {
      encoding: 'utf8', timeout: 10000, env: { ...process.env, TMPDIR: dir, OFFIDIA_EDITOR: editor, SCRIPT: script, OFFIDIA_FILE: file }
    })
  }
  const read = () => fs.readFileSync(file, 'utf8')
  function doc() {
    assert.ok(read().startsWith(prefix) && read().endsWith(suffix))
    return JSON.parse(read().slice(prefix.length, -suffix.length))
  }
  return { run, read, doc, html }
}

test('list, add child, edit by title and preserve untouched data', t => {
  const { run, doc, read } = fixture(t)
  assert.match(run(['list']).stdout, /p1\tNotes/)
  const added = run(['add', 'Child', '--parent', 'p1'], 'fs.appendFileSync(file, "# Heading\\n- [x] **Done**\\n```js\\n</script>\\n```\\n")')
  assert.equal(added.status, 0, added.stderr)
  const child = doc().pages[1]
  assert.equal(child.parent, 'p1')
  assert.deepEqual(child.blocks.map(b => b.type), ['h1', 'todo', 'code'])
  assert.equal(child.blocks[1].html, '<b>Done</b>')
  assert.equal(child.blocks[2].text, '</script>')
  assert.ok(read().includes('\\u003c/script>'))
  const edited = run(['edit', 'Notes'], "fs.writeFileSync(file, source.replace('tags: []', 'tags: [work]').replace('First', '*New*').replace('[ ]', '[x]'))")
  assert.equal(edited.status, 0, edited.stderr)
  const [p, other] = doc().pages
  assert.deepEqual(other, child)
  assert.deepEqual(p.tags, ['work'])
  assert.deepEqual(p.blocks[0], { ...page.blocks[0], html: '<i>New</i>' })
  assert.deepEqual(p.blocks[1], page.blocks[1])
  assert.deepEqual(p.blocks[2], { ...page.blocks[2], checked: true })
})

test('unchanged edits and cancelled adds leave bytes intact', t => {
  const { run, html, read } = fixture(t)
  assert.equal(run(['edit', 'p1']).status, 0)
  assert.equal(run(['add']).status, 0)
  assert.equal(read(), html)
})

test('reject invalid frontmatter, missing markers, failed editors and concurrent writes, keep drafts', t => {
  const { run, html, read } = fixture(t)
  for (const body of [
    "fs.writeFileSync(file, source.replace('tags: []', 'tags: true'))",
    "fs.writeFileSync(file, source.replace('<!-- offidia:2 image -->', ''))",
    "fs.appendFileSync(file, 'new'); process.exit(1)",
    "fs.appendFileSync(file, 'new'); fs.appendFileSync(process.env.OFFIDIA_FILE, '!')"
  ]) {
    const r = run(['edit', 'p1'], body)
    assert.equal(r.status, 1)
    assert.ok(fs.existsSync(r.stderr.match(/Draft kept at (.*)/)[1]))
    assert.equal(read(), html + (body.includes('OFFIDIA_FILE') ? '!' : ''))
  }
})

test('reject ambiguous titles and encrypted documents', t => {
  const a = fixture(t, { pages: [page, { ...page, id: 'p2' }] })
  assert.match(a.run(['edit', 'Notes']).stderr, /Ambiguous/)
  const b = fixture(t, { format: 'offidia/encrypted' })
  assert.match(b.run(['list']).stderr, /unencrypted/)
})

test('database rows use option names and preserve unrelated properties', () => {
  const row = { ...page, props: { stage: 'o1', rel: ['other'] } }
  const db = { props: [
    { id: 'stage', name: 'Stage', type: 'status', options: [{ id: 'o1', name: 'Open' }, { id: 'o2', name: 'Done' }] },
    { id: 'rel', name: 'Related', type: 'relation' }
  ] }
  const editor = draft(row, db)
  editor.apply(editor.text.replace('Stage: Open', 'Stage: Done'))
  assert.deepEqual(row.props, { stage: 'o2', rel: ['other'] })
  assert.throws(() => editor.apply(editor.text.replace('Stage: Open', 'Stage: Unknown')), /option/)
})

test('sample pages survive a Markdown round trip', () => {
  const { pages } = JSON.parse(fs.readFileSync(new URL('../src/doc.json', import.meta.url)))
  for (const p of pages.filter(p => !p.db)) {
    const original = structuredClone(p)
    const editor = draft(p, pages.find(x => x.id === p.parent)?.db)
    editor.apply(editor.text)
    assert.deepEqual(p, original)
  }
})

test('picker reloads after adding from a query and editing the selection', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'picker-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const { run, doc } = fixture(t)
  fs.writeFileSync(path.join(dir, 'fzf'), `#!/bin/sh
rows=$(cat)
case "$rows" in
  *Renamed*) exit 130 ;;
  *Second*) printf '\\n\\n%s\\n' "$(echo "$rows" | tail -1)" ;;
  *) printf 'Second\\nctrl-n\\n'; exit 1 ;;
esac
`, { mode: 0o700 })
  const oldPath = process.env.PATH
  t.after(() => { process.env.PATH = oldPath })
  process.env.PATH = dir + path.delimiter + oldPath
  const r = run([], "fs.writeFileSync(file, source.includes('Body') ? source.replace('Second', 'Renamed') : source + 'Body')")
  assert.equal(r.status, 0, r.stderr)
  assert.equal(doc().pages[1].title, 'Renamed')
  assert.equal(doc().pages[1].blocks[0].html, 'Body')
})

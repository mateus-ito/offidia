import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import { draft } from './page.js'
import { bufferRequest } from './buffers.js'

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
  return { run, read, doc, html, file }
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

test('reject invalid frontmatter, missing locked previews, failed editors and concurrent writes, keep drafts', t => {
  const { run, html, read } = fixture(t)
  for (const body of [
    "fs.writeFileSync(file, source.replace('tags: []', 'tags: true'))",
    "fs.writeFileSync(file, source.replace('🔒 image', ''))",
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

function optionFixture(t) {
  const db = { id: 'db', title: 'Tasks', blocks: [], db: { props: [
    { id: 'stage', name: 'Stage', type: 'status', options: [{ id: 'a', name: 'Open' }, { id: 'b', name: 'Done' }] },
    { id: 'priority', name: 'Priority', type: 'select', options: [{ id: 'c', name: 'true' }] },
    { id: 'labels', name: 'Labels', type: 'multi_select', options: [{ id: 'd', name: 'Blue' }, { id: 'e', name: 'Red' }] },
    { id: 'paid', name: 'Paid', type: 'checkbox' },
    { id: 'notes', name: 'Notes', type: 'text' }
  ] } }
  const row = { id: 'row', title: 'Task', parent: 'db', props: { stage: 'a' }, blocks: [] }
  return fixture(t, { pages: [db, row] })
}

test('plugin validates option additions as a batch and rechecks the schema on approval', async t => {
  const { file, html, read } = optionFixture(t)
  const request = async args => (await bufferRequest({ file, pages: [{ id: 'row', ...args }] }))[0]
  const { text, version: base } = await request()
  const input = text.replace('Stage: Open', 'Stage: Waiting').replace('Labels: null', 'Labels: [New, New, Blue, "A,B"]')
  const { newOptions } = await request({ base, input })
  assert.deepEqual(newOptions, [['Stage', 'Waiting'], ['Labels', 'New'], ['Labels', 'A,B']])
  for (const invalid of ['true', '123', '""', '[Open]']) {
    assert.match((await request({ base, input: input.replace('Waiting', invalid) })).error, /option/)
  }
  assert.match((await request({ base, input: input.replace('Paid: null', 'Paid: whoops') })).error, /checkbox/)
  assert.match((await request({ base, input: input.replace('Waiting', 'Other'), approvedOptions: newOptions })).error, /changed/)
  assert.equal(read(), html)
  const external = html.replace('"Done"', '"Finished"')
  fs.writeFileSync(file, external)
  assert.match((await request({ base, input, approvedOptions: newOptions })).error, /changed on disk/)
  assert.equal(read(), external)
  const locked = html.replace('"id":"db"', '"id":"db","locked":true')
  fs.writeFileSync(file, locked)
  assert.match((await request({ base, input, approvedOptions: newOptions })).error, /Unlock the database/)
  assert.equal(read(), locked)
})

for (const mode of ['plugin', 'standalone']) {
  test(`Neovim ${mode} completes property values and cancels or accepts option creation on save`, t => {
    if (spawnSync('nvim', ['--version']).error) return t.skip('Neovim unavailable')
    const { file, doc } = optionFixture(t)
    const env = { ...process.env, OFFIDIA_FILE: file }
    const opts = { encoding: 'utf8', timeout: 15000, env }
    let result
    if (mode === 'standalone') {
      env.OFFIDIA_EDITOR = path.join(path.dirname(file), 'headless')
      fs.writeFileSync(env.OFFIDIA_EDITOR, `#!/bin/sh
exec nvim --clean --headless -c 'autocmd VimEnter * ++nested luafile properties-test.lua' "$@"
`, { mode: 0o700 })
      result = spawnSync(process.execPath, ['offidia.js', 'edit', 'row'], opts)
    } else {
      result = spawnSync('nvim', ['--clean', '--headless', '--cmd', 'set rtp+=.', '-c', 'luafile properties-test.lua'], opts)
    }
    assert.equal(result.status, 0, result.stderr)
    const [db, row] = doc().pages
    const [stage, priority, labels] = db.db.props.map(field => field.options?.at(-1))
    assert.equal(stage.group, 'todo')
    assert.deepEqual([stage.name, priority.name, labels.name], ['In review', 'Urgent', 'Green'])
    assert.deepEqual(row.props, { stage: stage.id, priority: priority.id, labels: ['d', labels.id], paid: false, notes: 'Do' })
    assert.equal(db.updated, row.updated)
  })
}

test('sample pages survive a Markdown round trip', () => {
  const doc = JSON.parse(fs.readFileSync(new URL('../src/doc.json', import.meta.url)))
  const { pages } = doc
  for (const p of pages.filter(p => !p.db)) {
    const original = structuredClone(p)
    const editor = draft(p, pages.find(x => x.id === p.parent)?.db, doc)
    assert.doesNotMatch(editor.text, /<!-- offidia:/)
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

function library(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'offidia-home-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const docs = path.join(home, 'Documents')
  fs.mkdirSync(docs)
  fs.writeFileSync(path.join(home, 'xdg-user-dir'), '#!/bin/sh\necho "$HOME/Documents"\n', { mode: 0o700 })
  fs.writeFileSync(path.join(home, 'fzf'), `#!/bin/sh
rows=$(cat)
echo "$*" >> "$HOME/args"
case "$*" in
  *"Find page"*)
    echo "$rows" >> "$HOME/seen"
    if [ -e "$HOME/switched" ]; then exit 130; fi
    touch "$HOME/switched"
    printf '\\nctrl-o\\n' ;;
  *)
    if [ -z "$PICK" ]; then exit 130; fi
    echo "$rows" | grep -F "$PICK" ;;
esac
`, { mode: 0o700 })
  function add(name, dir = docs) {
    const file = path.join(dir, name)
    fs.writeFileSync(file, prefix + JSON.stringify({ format: 'offidia/notes', version: 1, pages: [{ ...page, title: name }] }) + suffix)
    return file
  }
  function run(args, pick = '', env = {}) {
    return spawnSync(process.execPath, ['offidia.js', ...args], {
      encoding: 'utf8', timeout: 5000, env: { ...process.env, HOME: home, OFFIDIA_FILE: '', PICK: pick, ...env,
        XDG_CONFIG_HOME: path.join(home, '.config'), PATH: home + path.delimiter + process.env.PATH }
    })
  }
  return { add, run, home, docs }
}

test('Documents discovery ignores unrelated HTML and handles a folder change', t => {
  const { run, docs, add, home } = library(t)
  assert.equal(run(['folder']).stdout.trim(), docs)
  fs.writeFileSync(path.join(docs, 'unrelated.html'), '<html></html>')
  fs.writeFileSync(path.join(docs, 'private.html'), prefix + '{"format":"offidia/encrypted"}' + suffix)
  assert.match(run(['list']).stderr, /No unencrypted Offidia/)
  add('Notes.HTML')
  assert.match(run(['list']).stdout, /Notes.HTML/)
  const other = path.join(home, 'My notebooks')
  fs.mkdirSync(other)
  add('Other.htm', other)
  assert.equal(run(['folder', other]).stdout.trim(), fs.realpathSync(other))
  assert.match(run(['list']).stdout, /Other.htm/)
})

test('remember explicit choices, cancel switching, honor overrides and recover after removal', t => {
  const { run, add } = library(t)
  const first = add('First.html')
  add('Second.html')
  assert.match(run(['list'], 'Second').stdout, /Second/)
  assert.match(run(['list']).stdout, /Second/)
  assert.equal(run(['--switch', 'list']).stdout, '')
  assert.match(run(['-f', first, 'list']).stdout, /First/)
  assert.match(run(['list']).stdout, /Second/)
  assert.match(run(['--switch', 'list'], 'First').stdout, /First/)
  assert.match(run(['list']).stdout, /First/)
  fs.unlinkSync(first)
  assert.match(run(['list']).stdout, /Second/)
  add('Third.html')
  assert.match(run(['list'], 'Third').stdout, /Third/)
})

test('Ctrl-O switches from the page picker and persists the new notebook', t => {
  const { run, add, home } = library(t)
  add('One.html')
  add('Two.html')
  run(['list'], 'One')
  const result = run([], 'Two')
  assert.equal(result.status, 0, result.stderr)
  assert.match(fs.readFileSync(path.join(home, 'seen'), 'utf8'), /One.html[\s\S]*Two.html/)
  assert.match(run(['list']).stdout, /Two/)
})

test('embedded databases show readable values and protect rows during surrounding edits', t => {
  const database = { id: 'tasks', title: 'Tasks', blocks: [], db: { props: [
    { type: 'title', name: 'Task' },
    { id: 'stage', type: 'status', name: 'Stage', options: [{ id: 'o1', name: 'Done' }] },
    { id: 'who', type: 'person', name: 'Owner' },
    { id: 'cost', type: 'number', name: 'Cost' }
  ], views: [{ type: 'board', hidden: ['cost'] }] } }
  const row = { id: 'r', parent: 'tasks', title: 'Ship | test\nnow', props: { stage: 'o1', who: ['u'], cost: 0 } }
  const block = { id: 'b', type: 'database', db: 'tasks' }
  const project = { ...page, blocks: [block, { id: 'note', type: 'p', html: 'After' }] }
  const data = { pages: [project, database, row, { ...row, id: 'tpl', tpl: true, title: 'Template' }],
    people: [{ id: 'u', name: 'Mia' }] }
  const { run, doc, read, html } = fixture(t, data)
  const editor = draft(project, null, data)
  assert.match(editor.text, /Ship \\\| test now\]\(#p\/r\) +\| Done +\| Mia/)
  assert.doesNotMatch(editor.text, /Cost|Template/)
  const failed = run(['edit', 'p1'], "fs.writeFileSync(file, source.replace('Done', 'Open'))")
  assert.match(failed.stderr, /option/)
  assert.equal(read(), html)
  const opened = run(['edit', 'tasks'], "if (!source.includes('Cost') || !source.includes('| 0 ')) process.exit(1)")
  assert.equal(opened.status, 0, opened.stderr)
  assert.equal(read(), html)
  const saved = run(['edit', 'p1'], "fs.writeFileSync(file, source.replace('After', 'Changed'))")
  assert.equal(saved.status, 0, saved.stderr)
  assert.deepEqual(doc().pages.slice(1), data.pages.slice(1))
  assert.deepEqual(doc().pages[0].blocks, [block, { id: 'note', type: 'p', html: 'Changed' }])
})

test('demo shows Tasks, Team and the filtered linked board without changing views', () => {
  const doc = JSON.parse(fs.readFileSync(new URL('../src/doc.json', import.meta.url)))
  const project = doc.pages.find(p => p.id === 'p-dm-proj')
  const original = structuredClone(doc)
  const editor = draft(project, null, doc)
  assert.deepEqual(editor.text.match(/\d+ rows · gf to open/g), ['9 rows · gf to open', '3 rows · gf to open', '6 rows · gf to open'])
  editor.apply(editor.text)
  assert.deepEqual(doc, original)
  project.blocks.find(b => b.views).views[0].filters[0].op = 'unsupported'
  assert.match(draft(project, null, doc).text, /all rows, filter unsupported · 9 rows/)
})

test('simple callouts can be edited and created without losing original styling', () => {
  const original = { id: 'note', type: 'callout', icon: 'asset:custom', color: 'yellow_bg', html: 'Hi <b>there</b>' }
  const p = { ...page, blocks: [original] }
  const editor = draft(p)
  assert.match(editor.text, /> \[!note\] Hi \*\*there\*\*/)
  editor.apply(editor.text.replace('there', 'again') + '> [!note] New note\n')
  assert.deepEqual(p.blocks[0], { ...original, html: 'Hi <b>again</b>' })
  assert.equal(p.blocks[1].type, 'callout')
  assert.equal(p.blocks[1].html, 'New note')
})

test('demo columns, rich dates, buttons and synced notes survive surrounding edits', () => {
  const doc = JSON.parse(fs.readFileSync(new URL('../src/doc.json', import.meta.url)))
  const project = doc.pages.find(p => p.id === 'p-dm-proj')
  const original = structuredClone(project.blocks)
  const editor = draft(project, null, doc)
  assert.match(editor.text, /🔒 .*14:00.*\]\(#p\/p-dm-kickoff\)/)
  assert.match(editor.text, /🔒 \*\*Synced note\*\*\n> 📢/)
  assert.match(editor.text, /### [^\n]+\n- .*2026.*\n- .*2027/)
  assert.match(editor.text, /\[MDN Web Docs\]\(https:\/\/developer.mozilla.org\/\)/)
  assert.match(editor.text, /🔒 ➕ .* · button/)
  const copy = draft(doc.pages.find(p => p.id === 'p-dm-kickoff'), null, doc)
  assert.match(copy.text, /Synced note.*\(#p\/p-dm-proj\)\n> 📢/)
  for (const needle of ['14:00', '📢', 'MDN Web Docs', '➕']) {
    assert.throws(() => editor.apply(editor.text.replace(needle, 'edited')), /read-only/)
  }
  assert.throws(() => editor.apply(editor.text.replace('\n## ', '\n  ## ')), /indentation/)
  editor.apply(editor.text.replace('# ' + original[1].html, '# New project') + 'After shortcuts\n')
  original[1].html = 'New project'
  assert.deepEqual(project.blocks.slice(0, -1), original)
  assert.equal(project.blocks.at(-1).html, 'After shortcuts')
})

function tasks() {
  const db = { id: 'tasks', title: 'Tasks', blocks: [], db: { props: [
    { type: 'title', name: 'Name' },
    { type: 'select', name: 'Stage', id: 'stage', options: [{ id: 'a', name: 'Open' }, { id: 'b', name: 'Done' }] },
    { type: 'number', name: 'Hours', id: 'hours' },
    { type: 'checkbox', name: 'Paid', id: 'paid' },
    { type: 'text', name: 'Notes', id: 'notes' },
    { type: 'person', name: 'Lead', id: 'lead' }
  ] } }
  const row = { id: 'r1', title: 'Ship', parent: 'tasks', props: { stage: 'a', hours: 12, lead: ['u'] }, blocks: [] }
  return { pages: [db, row, { ...structuredClone(row), id: 'r2' }] }
}

test('edit typed database cells by stable link and preserve unrelated rows and properties', t => {
  const data = tasks()
  const { run, doc, read, html } = fixture(t, data)
  for (const edit of ["replace('r1)', 'r2)')", "replace('12', 'none')", "replace('| u ', '| X ')",
    "replace('Ship', 'A').replace('Ship](#p/r1)', 'B](#p/r1)')", "replace('Open', 'Done').replace('No ', 'Maybe ')"]) {
    const r = run(['edit', 'tasks'], 'fs.writeFileSync(file, source.' + edit + ')')
    assert.equal(r.status, 1, edit)
    assert.equal(read(), html)
  }
  const r = run(['edit', 'tasks'], "fs.writeFileSync(file, source.replace('Ship', 'Launch').replace('Open', 'Done').replace('12', '0').replace('No ', 'Yes '))")
  assert.equal(r.status, 0, r.stderr)
  const [db, row, other] = doc().pages
  assert.deepEqual(db, data.pages[0])
  assert.equal(row.title, 'Launch')
  assert.deepEqual(row.props, { stage: 'b', hours: 0, paid: true, lead: ['u'] })
  assert.ok(row.updated)
  assert.deepEqual(other, data.pages[2])
})

test('simple tables edit Markdown cells while keeping styles and rich data intact', t => {
  const block = { type: 'table', id: 't', hrow: true, rows: [['A', 'B'], ['before', '<time data-date="2026-12-12">Today</time>']] }
  const { run, doc, read, html } = fixture(t, { pages: [{ ...page, blocks: [block] }] })
  assert.equal(run(['edit', 'p1'], "fs.writeFileSync(file, source.replace('Today', 'Tomorrow'))").status, 1)
  assert.equal(read(), html)
  const result = run(['edit', 'p1'], "fs.writeFileSync(file, source.replace('before', '**after**'))")
  assert.equal(result.status, 0, result.stderr)
  block.rows[1][0] = '<b>after</b>'
  assert.deepEqual(doc().pages[0].blocks, [block])
})

function neovim(t, args, data, commands) {
  if (spawnSync('nvim', ['--version']).error) { t.skip('Neovim unavailable'); return }
  const { doc, file } = fixture(t, data)
  const dir = path.dirname(file)
  const wrapper = path.join(dir, 'headless')
  fs.writeFileSync(wrapper, `#!/bin/sh
exec nvim --headless --clean -c 'autocmd VimEnter * ++nested lua dofile(vim.env.TEST_LUA)' "$@"
`, { mode: 0o700 })
  const script = path.join(dir, 'check.lua')
  fs.writeFileSync(script, `local ok, err = pcall(function()
    local function disk() return table.concat(vim.fn.readfile(vim.env.OFFIDIA_FILE), '\\n') end
    ${commands}
  end)
  if not ok then print(err); vim.cmd('cq') end
  vim.cmd('qa!')
  `)
  const result = spawnSync(process.execPath, ['offidia.js', ...args], {
    encoding: 'utf8', timeout: 15000, env: { ...process.env, TMPDIR: dir, OFFIDIA_EDITOR: wrapper, TEST_LUA: script, OFFIDIA_FILE: file }
  })
  return { result, doc }
}

test('Neovim saves while open, follows a row, returns with fresh values and retries failed writes', t => {
  const data = tasks()
  data.pages.push({ ...page, blocks: [{ id: 'db', type: 'database', db: 'tasks' }] })
  const run = neovim(t, ['edit', 'p1'], data, String.raw`
    vim.fn.search('#p/r1)')
    vim.cmd('s/Open/Invalid/')
    assert(not pcall(vim.cmd.write))
    assert(vim.bo.modified and not disk():find('Invalid'))
    vim.cmd('s/Invalid/Done/')
    vim.cmd.write()
    assert(not vim.bo.modified and disk():find('"stage":"b"'))
    vim.cmd('normal gf')
    assert(vim.fn.getline(2) == 'title: Ship')
    vim.cmd('2s/Ship/Launch/')
    vim.cmd.write()
    assert(disk():find('"title":"Launch"'))
    vim.cmd('execute "normal \\<BS>"')
    assert(vim.api.nvim_get_current_line():find('Launch'))
    vim.cmd('s/Launch/Ready/')
    vim.cmd.write()
    assert(disk():find('"title":"Ready"'))
  `)
  if (!run) return
  assert.equal(run.result.status, 0, run.result.stderr)
  assert.equal(run.doc().pages[1].title, 'Ready')
  assert.equal(run.doc().pages[2].title, 'Ship')
})

test('Neovim adds just once and rejects a concurrent writer on a later save', t => {
  const run = neovim(t, ['add', 'First write'], {}, `
    vim.cmd.write()
    assert(disk():find('First write'))
    vim.cmd('2s/First/Second/')
    vim.cmd.write()
    local text = disk()
    assert(text:find('Second write') and not text:find('First write'))
    vim.fn.writefile({'other writer'}, vim.env.OFFIDIA_FILE, 'a')
    vim.cmd('2s/Second/Third/')
    assert(not pcall(vim.cmd.write))
    assert(vim.bo.modified and disk():find('other writer') and not disk():find('Third write'))
  `)
  if (!run) return
  assert.equal(run.result.status, 1)
  assert.match(run.result.stderr, /Uncommitted changes/)
  assert.match(fs.readFileSync(run.result.stderr.match(/Draft kept at (.*)/)[1], 'utf8'), /Third write/)
})

test('Neovim plugin picks, jumps between buffers, refreshes and detects conflicts', t => {
  for (const cmd of ['nvim', 'fzf']) {
    if (spawnSync(cmd, ['--version']).error) return t.skip(cmd + ' unavailable')
  }
  const result = spawnSync('nvim', ['--clean', '--headless', '--cmd', 'set rtp+=.', '-l', 'plugin-test.lua'],
    { encoding: 'utf8', timeout: 20000 })
  assert.equal(result.status, 0, result.stderr)
})

test('both pickers use the terminal palette and respect NO_COLOR', t => {
  for (const NO_COLOR of ['', '1']) {
    const { run, add, home } = library(t)
    add('One.html')
    add('Two.html')
    const result = run([], 'One', { NO_COLOR })
    assert.equal(result.status, 0, result.stderr)
    const args = fs.readFileSync(path.join(home, 'args'), 'utf8').trim().split('\n')
    assert.ok(args.some(line => line.includes('Find notebook')))
    assert.ok(args.some(line => line.includes('Find page')))
    for (const line of args) {
      assert.match(line, NO_COLOR ? /--no-color/ : /--color=base16,.*bg\+:8,fg\+:-1:regular:strip:bold/)
      for (const [, index] of line.matchAll(/(?:,|=)[a-z+-]+:(\d+)/g)) assert.ok(Number(index) < 16)
      assert.doesNotMatch(line, /:reverse\b(?=[:,]|$)|#[a-f0-9]{6}/i)
    }
    const rows = fs.readFileSync(path.join(home, 'seen'), 'utf8')
    assert.doesNotMatch(rows, NO_COLOR ? /\x1b/ : /\x1b\[(?:38|48);/)
  }
})

test('blank writes retain page metadata and protected content, and reject malformed frontmatter', t => {
  const row = { ...page, icon: '🌲', tags: ['keep'], props: { hours: 4 } }
  const { run, doc } = fixture(t, { pages: [row] })
  const result = run(['edit', 'p1'], "fs.writeFileSync(file, '   ')")
  assert.equal(result.status, 0, result.stderr)
  const { updated, ...rest } = doc().pages[0]
  assert.ok(updated)
  assert.deepEqual(rest, { ...row, blocks: [page.blocks[1]] })
  assert.equal(run(['edit', 'p1'], "fs.writeFileSync(file, '---\\nbroken')").status, 1)
})

test('standalone Neovim restores frontmatter, inserts a fuzzy page link and saves quietly', t => {
  const run = neovim(t, ['add', 'New page'], {}, `
    vim.notify = function(msg) error('unexpected notification: ' .. msg) end
    vim.cmd('%delete _')
    vim.cmd.write()
    assert(vim.fn.getline(2) == 'title: New page')
    assert(disk():find('New page'))
    vim.api.nvim_feedkeys(vim.keycode("GASee [[Nts<CR>.<Esc>"), "mx", false)
    assert(vim.fn.getline('$') == "See [Notes](#p/p1).", vim.fn.getline('$'))
    vim.cmd.write()
  `)
  if (!run) return
  assert.equal(run.result.status, 0, run.result.stderr)
  assert.equal(run.result.stdout, '')
  assert.equal(run.doc().pages[1].blocks[0].html, 'See <a href="#p/p1">Notes</a>.')
})

test('icon completion reads the browser catalogs and replaces only the frontmatter icon', t => {
  const { file } = fixture(t)
  const app = ['emoji.js', 'icon-pack-data.js'].map(name =>
    fs.readFileSync(new URL('../src/js/' + name, import.meta.url), 'utf8')).join('\n')
  fs.appendFileSync(file, app)
  const result = spawnSync(process.execPath, ['offidia.js', 'nvim'], {
    encoding: 'utf8', input: JSON.stringify({ file, icons: true })
  })
  assert.equal(result.status, 0, result.stderr)
  const items = JSON.parse(result.stdout)
  assert.ok(items.some(item => item.path.includes('launch') && JSON.parse(item.value) === '🚀'))
  assert.ok(items.some(item => item.path.includes('Lucide') && JSON.parse(item.value) === 'icon:book-open'))

  const run = neovim(t, ['edit', 'p1'], { emojis: [{ name: 'planet', src: 'asset:planet' }] }, `
    vim.api.nvim_feedkeys(vim.keycode("3GA[[plnt<CR><Esc>"), "mx", false)
    vim.cmd.write()
    assert(disk():find('"icon":"asset:planet"'))
  `)
  if (!run) return
  assert.equal(run.result.status, 0, run.result.stderr)
  assert.deepEqual(run.doc().pages[0].blocks, page.blocks)
})

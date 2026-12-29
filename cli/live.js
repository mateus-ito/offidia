// Invoked synchronously by the buffer-local Neovim commands.
import fs from 'node:fs'
import path from 'node:path'
import { open, prepare } from './notebook.js'
import { printable } from './notebooks.js'

const dir = process.env.OFFIDIA_SESSION
const state = path.join(dir, 'session.json')
const recovery = path.join(dir, 'recovery.md')

function run() {
  const session = JSON.parse(fs.readFileSync(state, 'utf8'))
  const action = process.argv[2]
  const writing = action === 'save' || action === 'write'
  const raw = fs.readFileSync(0, 'utf8')
  // Editors already open at upgrade time still send plain Markdown.
  const { input, approvedOptions } = action === 'save' ? JSON.parse(raw) : { input: raw }
  if (writing) fs.writeFileSync(recovery, input, { mode: 0o600 })
  if (session.id !== decodeURIComponent(process.argv[3])) throw Error('Stale page. Reopen your notebook')
  const notebook = open(session.file)
  if (notebook.version !== session.version) throw Error('Notebook changed on disk. Reopen and merge your draft')
  if (!writing) {
    if (session.seed) throw Error('Save the new page first')
    session.id = decodeURIComponent(input)
  }
  const page = session.seed || notebook.doc.pages.find(p => p.id === session.id)
  if (!page) throw Error('Page not found')
  const editor = prepare(notebook, page, !!session.seed)
  let text = editor.text
  if (writing) {
    const result = editor.write(input, action === 'save' ? approvedOptions ?? [] : undefined)
    if (result?.newOptions) {
      fs.unlinkSync(recovery)
      return process.stdout.write(JSON.stringify(result))
    }
    text = result?.text ?? (input.trim() ? input : editor.text)
    if (result) {
      session.version = result.version
      delete session.seed
    }
  }
  session.completions = editor.completions
  fs.writeFileSync(state, JSON.stringify(session))
  if (writing) fs.unlinkSync(recovery)
  process.stdout.write(JSON.stringify({ text, id: encodeURIComponent(page.id), completions: session.completions }))
}

try { run() } catch (error) {
  console.error(printable(error.message))
  process.exitCode = 1
}

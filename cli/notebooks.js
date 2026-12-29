import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { stripVTControlCharacters } from 'node:util'

export const printable = s => stripVTControlCharacters(s).replace(/[\x00-\x1f\x7f]/g, ' ')
export const tag = '<script type="application/offidia+json" id="offidia-doc">'
const config = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'offidia', 'config.json')

function settings() {
  if (fs.existsSync(config)) return JSON.parse(fs.readFileSync(config, 'utf8'))
  const docs = spawnSync('xdg-user-dir', ['DOCUMENTS'], { encoding: 'utf8' }).stdout?.trim()
  return { folder: docs && path.isAbsolute(docs) ? docs : path.join(os.homedir(), 'Documents') }
}

function store(data) {
  fs.mkdirSync(path.dirname(config), { recursive: true, mode: 0o700 })
  const tmp = config + '.' + randomUUID()
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    fs.renameSync(tmp, config)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}

export function folder(dir) {
  if (dir === undefined) return settings().folder
  if (!dir || !fs.statSync(dir).isDirectory()) throw Error('Choose an existing directory')
  const folder = fs.realpathSync(dir)
  store({ folder })
  return folder
}

// Offidia places the document before the bundled CSS, assets and application.
// Read just the header of each candidate so large attachments stay on disk.
function isNotebook(file) {
  let fd
  try {
    fd = fs.openSync(file, 'r')
    const buf = Buffer.allocUnsafe(65536)
    const head = buf.toString('utf8', 0, fs.readSync(fd, buf))
    const at = head.indexOf(tag)
    if (at < 0) return false
    const json = head.slice(at + tag.length).split('</script>', 1)[0]
    return /^\s*\{/.test(json) && /"format"\s*:\s*"offidia\/notes"/.test(json)
  } catch (error) {
    if (!['ENOENT', 'EACCES'].includes(error.code)) throw error
    return false
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

export function choose(switching, open) {
  const { folder, last } = settings()
  const files = (fs.existsSync(folder) ? fs.readdirSync(folder, { withFileTypes: true }) : [])
    .filter(entry => entry.isFile() && /\.html?$/i.test(entry.name))
    .map(entry => entry.name).filter(name => isNotebook(path.join(folder, name)))
    .sort((a, b) => a.localeCompare(b))
  if (!files.length) throw Error('No unencrypted Offidia notebooks in ' + folder + '. Set a folder with offidia folder PATH or use -f FILE')
  let name = !switching && files.includes(last) ? last : undefined
  if (!name && !switching && files.length === 1) name = files[0]
  if (!name) {
    const rows = files.map(f => printable(f) + (f === last ? '  ·  last opened' : ''))
    const display = folder.startsWith(os.homedir() + path.sep) ? '~' + folder.slice(os.homedir().length) : folder
    const choice = picker(rows, 'Notebooks', 'Find notebook', 'Enter  open     Esc  cancel', printable(display))
    if (!choice) return
    if (choice.key === 'f12') return { refresh: choice.query }
    name = files[choice.index]
  }
  const file = path.join(folder, name)
  const notebook = open(file)
  if (name !== last && (switching || files.length > 1)) store({ folder, last: name })
  return { file, notebook }
}

// Let the terminal (including Neovim's terminal buffer) resolve its own palette.
const colors = process.env.NO_COLOR ? '--no-color' : [
  '--color=base16', 'fg:-1', 'bg:-1', 'gutter:-1', 'border:-1:dim', 'info:-1:dim', 'footer:-1',
  'label:cyan', 'prompt:cyan:bold', 'pointer:cyan:bold', 'header:green', 'hl:yellow:bold',
  'bg+:8', 'fg+:-1:regular:strip:bold', 'hl+:-1:regular:bold:underline'
].join(',')

let initialQuery = process.env.OFFIDIA_PICKER_QUERY

export function picker(rows, label, prompt, footer, header, keys) {
  const args = [
    '--layout=reverse', '--delimiter=\t', '--with-nth=2', '--highlight-line', '--no-multi', '--ansi',
    '--border=rounded', '--border-label= Offidia  /  ' + label + ' ', '--border-label-pos=3',
    '--padding=1,2', '--prompt=' + prompt + '  › ', '--pointer=▸', '--info=inline-right',
    colors,
    '--footer=' + footer, '--footer-border=top'
  ]
  if (header) args.push('--header=' + header)
  if (keys) args.push('--bind=tab:change-with-nth(2..|2)')
  // The plugin sends F12 to collect the full query before rebuilding its terminal.
  if (initialQuery !== undefined) {
    keys = keys ? keys + ',f12' : 'f12'
    args.push('--query=' + initialQuery)
    initialQuery = ''
  }
  if (keys) args.push('--print-query', '--expect=' + keys)
  const result = spawnSync('fzf', args, {
    input: rows.map((row, i) => i + '\t' + row).join('\n'), encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, FZF_DEFAULT_OPTS: '', FZF_DEFAULT_OPTS_FILE: '' }
  })
  if (result.error?.code === 'ENOENT') throw Error('Install fzf to browse, or use offidia -f FILE list')
  if (result.error) throw result.error
  if (result.status === 130 || result.signal === 'SIGINT') return
  if (![0, 1].includes(result.status)) throw Error('fzf failed. Use a recent fzf in an interactive terminal')
  const lines = result.stdout.split('\n')
  const query = keys ? lines.shift() : ''
  const key = keys ? lines.shift() : ''
  const row = lines[0]
  if (!key && !row) return
  return { query, key, index: row ? Number(row.split('\t')[0]) : undefined }
}

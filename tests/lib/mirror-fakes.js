// 함께 저장(cloud-mirror.js) 테스트의 공통 준비: 가짜 Dropbox와, 선택 창 대신 디스크의 사본을 읽고 쓰는 가짜 파일 핸들.
// 핸들은 페이지에 붙인 __localRead · __localWrite(exposeBinding)로 사본을 다룬다
'use strict'
const crypto = require('crypto')
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, dropbox-api-arg',
  'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-expose-headers': 'dropbox-api-result' }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 8000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(40) } return false }
const asciiJson = (o) => JSON.stringify(o).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
const send = (route, status, body, extra = {}) => route.fulfill({ status, headers: { ...CORS, 'content-type': typeof body === 'string' ? 'application/octet-stream' : 'application/json', ...extra },
  body: typeof body === 'string' ? body : JSON.stringify(body) })
const DOC_OPEN = 'id="offidia-doc">'
function docBlock(html) { const i = html.indexOf(DOC_OPEN); if (i < 0) return null; const a = i + DOC_OPEN.length; return html.slice(a, html.indexOf('</script>', a)).trim() }

// ---- 가짜 Dropbox(cloud-sync.test.js의 것을 줄였다: 로그인은 토큰을 미리 넣어 건너뛴다) ----
function fakeDropbox() {
  const D = { files: new Map(), seq: 1, access: new Set(['dbx-acc-0']), down: false, log: [] }
  const rev = () => (D.seq++).toString(16).padStart(9, '0')
  const meta = (f) => ({ '.tag': 'file', id: f.id, name: f.name, path_lower: '/' + f.name.toLowerCase(), path_display: '/' + f.name, rev: f.rev,
    size: Buffer.byteLength(f.content), server_modified: new Date(f.mtime).toISOString().replace(/\.\d+Z$/, 'Z') })
  D.put = (name, content) => { const f = { id: 'id:' + crypto.randomBytes(6).toString('hex'), name, content, rev: rev(), mtime: Date.now() }; D.files.set(f.id, f); return f }
  const find = (p) => D.files.get(p) || [...D.files.values()].find((f) => '/' + f.name.toLowerCase() === String(p).toLowerCase())
  const notFound = { error_summary: 'path/not_found/..', error: { '.tag': 'path', path: { '.tag': 'not_found' } } }
  D.handle = async (route) => {
    const req = route.request(), url = new URL(req.url())
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const hdr = req.headers(), auth = (hdr.authorization || '').replace(/^Bearer /, ''), path = url.pathname
    D.log.push(path)
    if (D.down) return send(route, 503, 'service unavailable')
    if (!D.access.has(auth)) return send(route, 401, { error_summary: 'expired_access_token/..', error: { '.tag': 'expired_access_token' } })
    const json = () => { try { return JSON.parse(req.postData() || 'null') } catch { return null } }
    if (path === '/2/files/list_folder') return send(route, 200, { entries: [...D.files.values()].map(meta), cursor: 'c1', has_more: false })
    if (path === '/2/files/get_metadata') { const f = find((json() || {}).path); return f ? send(route, 200, meta(f)) : send(route, 409, notFound) }
    if (path === '/2/files/download') {
      const f = find(JSON.parse(hdr['dropbox-api-arg']).path)
      return f ? send(route, 200, f.content, { 'dropbox-api-result': asciiJson(meta(f)) }) : send(route, 409, notFound)
    }
    if (path === '/2/files/upload') {
      const arg = JSON.parse(hdr['dropbox-api-arg']), body = req.postDataBuffer().toString('utf8'), mode = arg.mode['.tag']
      if (mode === 'add') return send(route, 200, meta(D.put(arg.path.replace(/^\//, ''), body)))
      const f = find(arg.path)
      if (mode === 'update' && (!f || f.rev !== arg.mode.update)) return send(route, 409, { error_summary: 'path/conflict/file/..', error: { '.tag': 'path', reason: { '.tag': 'conflict', conflict: { '.tag': 'file' } } } })
      f.content = body; f.rev = rev(); f.mtime = Date.now()
      return send(route, 200, meta(f))
    }
    return send(route, 404, { error_summary: 'unknown endpoint' })
  }
  return D
}

// ---- 이 HTML 파일: 선택 창 대신 디스크의 사본을 읽고 쓰는 가짜 핸들 ----
// window.__pickOK가 참일 때만 고른 것으로 돌려준다(아니면 취소). 고를 때마다 __pickCalls를 센다
const FAKE_PICKER = () => {
  window.__pickCalls = 0
  window.__pickOK = false
  const name = decodeURIComponent(location.pathname.split('/').pop())
  const handle = { kind: 'file', name,
    queryPermission: async () => 'granted', requestPermission: async () => 'granted', isSameEntry: async () => false,
    getFile: async () => { const r = await window.__localRead(); return new File([r.text], name, { lastModified: r.mtime }) },
    createWritable: async () => {
      const parts = []
      return { write: async (d) => { parts.push(typeof d === 'string' ? d : await d.text()) }, close: async () => { await window.__localWrite(parts.join('')) }, abort: async () => {} }
    } }
  window.showOpenFilePicker = async () => {
    window.__pickCalls++
    if (!window.__pickOK) { const e = new Error('The user aborted a request.'); e.name = 'AbortError'; throw e }
    return [handle]
  }
}

module.exports = { CORS, sleep, until, send, docBlock, fakeDropbox, FAKE_PICKER }

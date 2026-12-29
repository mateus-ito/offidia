// 이어 둔 클라우드 파일은 HTML 파일마다 따로 기억한다(cloud-core.js의 linkRead · linkWrite).
// 사본은 docId가 같고 file:// 로 연 파일들은 localStorage를 함께 쓴다. 예전에는 docId 자리 하나만 써서, 나중에 이은 파일이
// 앞 파일의 기록을 덮었다: "열 때 클라우드에 바로 연결"의 알림이 다른 파일을 말하고, 다시 열면 그 파일에 이었다.
const H = require('./lib/harness'), { ok, eq } = H
const fs = require('fs')

;(async () => {
  const a = H.copy('link-a.html', 'empty+hook')
  const br = await H.chromium.launch()
  const ctx = await br.newContext({ viewport: { width: 1300, height: 900 } })
  await ctx.route(/^https?:\/\//, (r) => r.abort())
  const open = async (file) => {
    const page = await ctx.newPage(); page.setDefaultTimeout(8000)
    await page.goto(H.url(file)); await page.waitForFunction(() => !!window.offidia)
    page.run = (s) => page.evaluate((x) => window.__ev(x), s)
    /** 내용이 text인 클라우드 파일에 잇는다. 물으면 취소한다 */
    page.adopt = (text) => page.evaluate(async (t) => { window.__t = t; window.__n = 0
      return window.__ev(`(async () => { const hd = cloudHandle('dropbox', { id: 'id:cloud-b', name: 'cloud-b.html' }); hd.getFile = async () => new File([window.__t], 'cloud-b.html'); hd.queryPermission = async () => 'granted'; askSync = async () => { window.__n++; return null }; const r = await adopt(hd, true, true); return { asked: window.__n, connected: r } })()`) }, text)
    page.link = () => page.run('(({ id, auto } = {}) => ({ id, auto: !!auto }))(cloudLink() || {})')
    return page
  }
  // 문서가 든 파일 하나와 그 사본들
  let A = await open(a)
  const html = await A.run('docOutData(docOut(pristineShell(), S.doc))')
  await A.close()
  fs.writeFileSync(a, html)
  const at = (n) => a.replace('link-a.html', n), b = at('link-b.html'), c = at('link-c.html')
  fs.copyFileSync(a, b); fs.copyFileSync(a, c)
  A = await open(a)
  let B = await open(b)
  eq('사본은 docId가 같다', await A.run('S.doc.docId'), await B.run('S.doc.docId'))
  // 연결된 것처럼: 저장 대상을 꽂고 기억한다(네트워크 없이)
  const connect = (page, id) => page.run(`F.handle = cloudHandle('dropbox', { id: 'id:${id}', name: '${id}.html' }); cloudRemember(F.handle); setMode('edit'); renderStatus()`)
  await connect(A, 'cloud-a'); await connect(B, 'cloud-b')
  eq('나중에 이은 파일이 앞 파일의 기록을 덮지 않는다', [(await A.link()).id, (await B.link()).id], ['id:cloud-a', 'id:cloud-b'])

  const toggle = async (page) => {
    await page.bringToFront()
    await page.click('.status')
    await page.click('.menu.conn-menu .item:has-text("열 때 클라우드에 바로 연결")')
    return page.evaluate(() => document.querySelector('.toast:not([hidden])').textContent)
  }
  const said = await toggle(A)
  ok(/cloud-a\.html/.test(said) && !/cloud-b/.test(said), '토글 알림은 이 파일이 이어진 클라우드 파일을 말한다', said)
  eq('다른 파일의 바로 연결은 그대로', [(await A.link()).auto, (await B.link()).auto], [true, false])
  const saidB = await toggle(B)
  ok(/cloud-b\.html/.test(saidB) && !/cloud-a/.test(saidB), '다른 파일의 토글 알림도 제 것을 말한다', saidB)

  await A.close(); await B.close()
  A = await open(a); B = await open(b)
  eq('다시 열어도 저마다의 클라우드 파일', [await A.link(), await B.link()], [{ id: 'id:cloud-a', auto: true }, { id: 'id:cloud-b', auto: true }])
  const C = await open(c)
  eq('기록이 없는 사본은 마지막 기록을 따른다', (await C.link()).id, 'id:cloud-b')

  await A.run('cloudForget()')
  eq('연결을 잊어도 다른 파일은 그대로', [(await A.link()).id, (await B.link()).id], [undefined, 'id:cloud-b'])
  await B.run('cloudSetAuto(false)')
  await A.close(); A = await open(a)
  eq('잊은 파일은 다른 파일의 기록에 잇지 않는다', (await A.link()).id, undefined)

  // ---- 이 파일의 지문(fp — 닫아 둔 동안 고쳤는지, cloud-mirror.js)도 파일마다 따로 본다 ----
  const d = at('link-d.html'), mark = (page) => page.run(`mirrorLinkSet({ mirror: true, fp: [mirrorHash(BOOT_BLOCK)] })`)
  const bootEdited = (page) => page.run('[mirrorBootEdited(), mirrorFileEdited(F.handle || cloudHandle("dropbox", { id: "id:cloud-b", name: "cloud-b.html" }))]')
  const change = (file, t) => { const x = fs.readFileSync(file, 'utf8'), i = x.indexOf('"title":"', x.indexOf('id="offidia-doc">')) + 9; fs.writeFileSync(file, x.slice(0, i) + t + x.slice(i)) }
  await connect(A, 'cloud-a'); await mark(A); await A.close()
  change(b, 'B-'); await B.close(); B = await open(b)
  await connect(B, 'cloud-b'); await mark(B) // 마지막 기록은 B의 지문
  A = await open(a)
  eq('다른 파일의 지문과 견줘 고친 것으로 보지 않는다', await A.run('mirrorBootEdited()'), false)
  await A.close(); change(a, 'A-'); A = await open(a)
  eq('이 파일을 고친 것은 알아본다(제 기록)', await A.run('[mirrorBootEdited(), mirrorBootBorrowed({ cloud: "dropbox" })]'), [true, false])
  // 기록이 없는 옛 사본: 클라우드가 B의 지문 그대로여도 묻지 않고 올리지 않는다
  fs.copyFileSync(c, d); const Dp = await open(d)
  eq('사본: 마지막 기록의 지문과 다르다', await bootEdited(Dp), [true, true])
  await B.run('mirrorLinkSet({ fp: ["other"] })'); await B.run('mirrorLinkSet({ fp: [mirrorHash(BOOT_BLOCK), "x"] })')
  eq('사본: 다른 파일이 계속 저장해도 그대로', await bootEdited(Dp), [true, true])
  const asked = await Dp.adopt(fs.readFileSync(b, 'utf8'))
  eq('사본: 어느 쪽을 남길지 묻는다', asked, { asked: 1, connected: false })
  await br.close()
  process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.log('FAIL 예외 ::', e && e.stack); process.exit(1) })

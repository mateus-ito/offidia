// 번역 사전 묶음(tools/i18n-pack.mjs · src/js/dict-pack.js): 빌드한 파일에서 푼 사전이 src 의 것과 같은지,
// 압축 풀기가 deflate 의 세 구간 종류를 다 읽는지, split.mjs 가 묶음을 사전 파일로 되돌리는지.
const { chromium, targetHtml, tmp, url, noPicker, ok, TARGET, ROOT } = require('./lib/harness')
const fs = require('fs'), path = require('path'), zlib = require('zlib')
const { spawnSync } = require('child_process'), { pathToFileURL } = require('url')
const canon = (v) => (v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v)
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b))
const filled = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v))

;(async () => {
  const { isDict, readDict } = await import(pathToFileURL(path.join(ROOT, 'tools', 'i18n-pack.mjs')))
  const jsDir = path.join(ROOT, 'src', 'js'), dicts = {}
  for (const f of fs.readdirSync(jsDir).filter(isDict)) dicts[f] = readDict(f, fs.readFileSync(path.join(jsDir, f), 'utf8'))
  const langs = Object.keys(dicts).filter((f) => f.startsWith('i18n-')).map((f) => f.slice(5, 7))

  const b = await chromium.launch()
  fs.writeFileSync(tmp('hook.html'), targetHtml({ hook: true }))
  const ctx = await b.newContext({ locale: 'ko-KR' })
  await ctx.addInitScript(noPicker)
  const p = await ctx.newPage()
  await p.goto(url('hook.html'))
  await p.waitForFunction(() => window.offidia && window.__ev)
  ok(langs.length >= 9, '사전이 있는 언어', langs)
  ok(await p.evaluate(() => window.__ev('Object.keys(I18N).length')) === 0, '한국어 화면은 사전을 풀지 않는다')
  for (const l of langs) {
    const got = await p.evaluate((x) => window.__ev(`i18nUnpack(I18N_PACK, '${x}')`), l), demo = dicts[`demo-${l}.js`]
    ok(same(got.dict, filled(dicts[`i18n-${l}.js`])), l + ': 화면 사전이 src 와 같다', Object.keys(got.dict).length)
    ok(same(got.t, filled(demo.t)) && same(got.assets, demo.assets || {}), l + ': 시작 문서 사전이 src 와 같다', Object.keys(got.t).length)
    ok(await p.evaluate((x) => window.__ev(`DEMO_I18N['${x}'].src`), l) === demo.src, l + ': 시작 문서의 지문')
  }

  // 압축 풀기: 저장 구간(여러 개) · 고정 허프만 · 동적 허프만, 먼 거리의 되풀이, 빈 값
  const text = Array.from({ length: 9000 }, (_, i) => '번역 ' + (i * 7919 % 1009) + (i % 3 ? ' abc' : '…')).join('\n'), noise = Buffer.from(Array.from({ length: 70000 }, (_, i) => (i * i * 31 + (i >> 3)) & 255))
  const inflate = (z) => p.evaluate((s) => window.__ev(`(() => { try { const u = i18nInflate(Uint8Array.from(atob('${s}'), (c) => c.charCodeAt(0))); let r = ''; for (const c of u) r += String.fromCharCode(c); return btoa(r) } catch (e) { return 'error: ' + e.message } })()`), z.toString('base64'))
  for (const [name, buf, o] of [['저장', noise, { level: 0 }], ['고정', Buffer.from(text), { strategy: zlib.constants.Z_FIXED }], ['동적', Buffer.from(text), { level: 9 }], ['빈 값', Buffer.alloc(0), {}]]) {
    ok(await inflate(zlib.deflateRawSync(buf, o)) === buf.toString('base64'), '압축 풀기: ' + name)
  }
  const cut = await inflate(zlib.deflateRawSync(Buffer.from(text)).subarray(0, 500))
  ok(cut.startsWith('error: '), '잘린 묶음은 멈추지 않고 오류가 난다', cut.slice(0, 40))

  // 묶음이 깨져도 앱은 원문(한국어)으로 열린다
  fs.writeFileSync(tmp('broken.html'), targetHtml({ hook: true }).replace(/(const I18N_PACK = \{\n.*\n {2}keys: `)[^\n]{40}/, '$1' + 'A'.repeat(40)))
  const c2 = await b.newContext({ locale: 'en-US' }), p2 = await c2.newPage()
  await p2.goto(url('broken.html'))
  await p2.waitForFunction(() => window.offidia && window.__ev)
  ok(await p2.evaluate(() => window.__ev("tt('취소')")) === '취소', '깨진 묶음: 원문으로 보인다')
  await b.close()

  // split: 묶음 → 사전 파일
  const split = (out) => spawnSync(process.execPath, [path.join(ROOT, 'tools', 'split.mjs'), TARGET, '--out', out], { encoding: 'utf8' })
  fs.mkdirSync(tmp('kept', 'js'), { recursive: true })
  for (const f of Object.keys(dicts)) fs.copyFileSync(path.join(jsDir, f), tmp('kept', 'js', f))
  const names = Object.keys(dicts), read = (d, f) => fs.readFileSync(tmp(d, 'js', f), 'utf8')
  let r = split(tmp('kept'))
  ok(r.status === 0 && r.stdout.includes('왕복 확인: 동일'), 'split: 왕복 확인', (r.stderr || '').slice(-300))
  ok(names.every((f) => read('kept', f) === fs.readFileSync(path.join(jsDir, f), 'utf8')), 'split: 값이 같은 사전 파일은 그대로 둔다')
  r = split(tmp('fresh'))
  ok(r.status === 0, 'split: 빈 폴더에도 펼친다', (r.stderr || '').slice(-300))
  ok(names.every((f) => same(readDict(f, read('fresh', f)), dicts[f])), 'split: 새로 쓴 사전의 값이 같다')
})()

// 노션 수식 2.0(이슈 #10): 목록 · current · index · 관계형 행(current.prop) · 사람 · style · link. 식은 tests/inpage/db-formula-notion2.js 에 있다.
const H = require('./lib/harness')

// formatDate의 언어별 이름 · 긴 형식 · 서수 · 오전/오후 · 주(이슈 #28). 기대값은 moment 2.29.4 로캘(en · ja · zh-cn · es · fr · de · pt-br · ro)로 얻은 값이다.
// 형식에 -MMM-이 있으면 스페인어 줄임 달 이름에서 점이 빠지는 것도 moment와 같다.
const FMT = 'MM(MMM)|LLLL|llll|Do|Wo|wo|e|A|L|dd|D-MMM-YYYY'
const LANGS = [
  ['en-US', '01(Jan)|Sunday, January 3, 2027 3:04 PM|Sun, Jan 3, 2027 3:04 PM|3rd|53rd|2nd|0|PM|01/03/2027|Su|3-Jan-2027'],
  ['ja-JP', '01(1月)|2027年1月3日 日曜日 15:04|2027年1月3日(日) 15:04|3日|53|2|0|午後|2027/01/03|日|3-1月-2027'],
  ['zh-CN', '01(1月)|2027年1月3日星期日下午3点04分|2027年1月3日星期日 15:04|3日|53周|53周|6|下午|2027/01/03|日|3-1月-2027'],
  ['es-ES', '01(ene)|domingo, 3 de enero de 2027 15:04|dom., 3 de ene de 2027 15:04|3º|53º|53º|6|PM|03/01/2027|do|3-ene-2027'],
  ['fr-FR', '01(janv.)|dimanche 3 janvier 2027 15:04|dim. 3 janv. 2027 15:04|3|53e|53e|6|PM|03/01/2027|di|3-janv.-2027'],
  ['de-DE', '01(Jan.)|Sonntag, 3. Januar 2027 15:04|So., 3. Jan. 2027 15:04|3.|53.|53.|6|PM|03.01.2027|So|3-Jan.-2027'],
  ['pt-BR', '01(jan)|domingo, 3 de janeiro de 2027 às 15:04|dom, 3 de jan de 2027 às 15:04|3º|53º|2º|0|PM|03/01/2027|do|3-jan-2027'],
  ['ro-RO', '01(ian.)|duminică, 3 ianuarie 2027 15:04|Dum, 3 ian. 2027 15:04|3|53|1|6|PM|03.01.2027|Du|3-ian.-2027'],
]
async function langs() {
  const file = H.copy('fx-langs.html', 'empty+hook')
  const browser = await H.chromium.launch()
  const expr = `formatDate(dateAdd(dateAdd(parseDate("2027-01-03"), 15, "hours"), 4, "minutes"), "${FMT}")`
  const issue = 'parseDate("2026-12-19").formatDate("MM(MMM)").upper().style("purple", "b") + "_W".style("gray") + parseDate("2026-12-19").formatDate("WW").style("purple")'
  for (const [locale, want] of LANGS) {
    const page = await browser.newPage({ locale })
    await page.goto(H.url(file)); await page.waitForFunction(() => !!window.offidia)
    const run = (x) => page.evaluate((x) => window.__ev(`(() => { const f = fxCompile(${JSON.stringify(x)}); return f.err ? 'ERR ' + f.err : fxOut(fxEval(f.ast, {})) })()`), x)
    H.eq('formatDate ' + locale, await run(expr), want)
    if (locale === 'en-US') H.eq('issue #28 example in English', await run(issue), '12(DEC)_W51')
    await page.close()
  }
  await browser.close()
}

H.runInPage(['db-formula-notion2.js'], { kind: 'full+hook' }).then(langs).then(() => process.exit(H.fails() ? 1 : 0))

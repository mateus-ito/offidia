// ---- 다국어: 화면 글의 언어 ------------------------------------------------------------
// 화면에 보이는 글은 한국어 원문을 그대로 키로 쓴다: tt('검색') → 지금 언어의 번역, 없으면 원문(한국어).
// - 자리 표시: tt('속성 “{name}”이 없습니다', { name }) — {이름}이 vars의 값으로 바뀐다(vars에 없는 이름은 그대로 둔다).
// - 복수형: 번역 값이 { one, other } 객체면 vars.n(없으면 첫 숫자 값)으로 고른다(Intl.PluralRules). 루마니아어는 { one, few, other }(1 pagină · 2 pagini · 20 de pagini).
// - 같은 원문이 자리마다 다르게 옮겨져야 하면 셋째 인자로 맥락을 준다: tt('제목', null, 'heading') → 사전 키 'heading::제목'.
// - 문장 가운데에 요소(굵은 글씨 · 링크)를 끼우려면 ttParts('… {kind} …', { kind: h('b', null, …) }) — 같은 규칙의 사전 키를 쓴다.
// - 첫 인자는 늘 글자 그대로(문자열 리터럴)여야 한다. node tools/i18n.mjs 가 소스에서 키를 모아 빠진 번역을 찾는다.
// - 사전: I18N[언어] = { 원문: 번역 }. 영어는 i18n-en.js, 중국어(간체)는 i18n-zh.js, 일본어는 i18n-ja.js, 독일어는 i18n-de.js, 포르투갈어(브라질)는 i18n-pt.js, 루마니아어는 i18n-ro.js …. 새 문구를 쓰면 node tools/i18n.mjs --sync 로 자리를 만든다.
//   빌드한 파일에는 사전들이 압축한 묶음으로 들어가고, 부팅할 때 화면 언어의 것만 I18N 에 채워진다(dict-pack.js).
// - 언어는 이 브라우저(localStorage)에 두고, 없으면 브라우저 언어를 따른다(모르는 언어면 영어. zh-TW · zh-HK도 간체 중국어로, pt-PT도 브라질 포르투갈어로).
//   부팅할 때 한 번 정하므로 모듈 최상위의 표·상수도 tt()로 만들 수 있다. 바꾸면 저장을 마친 뒤 다시 연다.
// - 번역하지 않는 한글(입력을 알아듣는 패턴, 검색 키워드 등)은 그 줄 끝에 // i18n-ignore 를 단다.
const UI_LANG_KEY = 'offidia:lang'
const UI_LANGS = { ko: '한국어', en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', pt: 'Português (Brasil)', ro: 'Română', zh: '简体中文', ja: '日本語', ar: 'العربية', he: 'עברית' } // i18n-ignore — 언어 이름은 늘 그 언어로 적는다
const I18N = {}
const UI_LANG = (() => {
  let saved = null
  try { saved = JSON.parse(localStorage.getItem(UI_LANG_KEY) || 'null') } catch { /* 저장소를 못 쓰는 환경 */ }
  if (saved && UI_LANGS[saved]) return saved
  // 고르지 않았으면(“브라우저 설정 따르기”) 늘 브라우저 언어를 따른다. 호스팅 데모도 같다(페이지가 정한 기본 언어로 덮지 않는다)
  const prefs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || '']).map((l) => String(l).toLowerCase())
  for (const l of prefs) { const base = l.split('-')[0]; if (UI_LANGS[base]) return base }
  return 'en'
})()
// 숫자 표기 · 글자 정렬 · 복수형: 늘 화면 언어의 기본 로캘이다. 지역을 따르게 하면 안 된다 — 화면에 보인 숫자를 다시 읽는 곳이
// 있어서(데이터베이스 칸 복사 → 붙여넣기, CSV, 차트) 소수점이 쉼표인 지역(en-ZA 1 234,5 · en-CH 1'234.5)에서 값이 바뀐다.
// 아랍어는 라틴 숫자(0-9)로 쓴다: 지역(ar-EG · ar-SA)에 따라 아랍-인도 숫자(١٢٣)가 나오면 화면의 숫자 · 날짜를 다시 읽는 곳이 깨진다.
const UI_LOCALE = { ko: 'ko-KR', en: 'en-US', es: 'es-419', fr: 'fr-CA', de: 'de-DE', pt: 'pt-BR', ro: 'ro-RO', zh: 'zh-CN', ja: 'ja-JP', ar: 'ar-u-nu-latn', he: 'he-IL' }[UI_LANG]
/** 화면 언어의 소수점 글자('.' 또는 ','). 독일어 · 포르투갈어 · 루마니아어 · 프랑스어는 언어 자체가 쉼표(1.234,5)라, 화면의 숫자를 다시 읽는 parseNum이 이것을 따른다 */
const UI_NUM_DEC = (() => { try { return (new Intl.NumberFormat(UI_LOCALE).formatToParts(1.5).find((p) => p.type === 'decimal') || {}).value || '.' } catch { return '.' } })()
// ---- 글 방향: 아랍어 · 히브리어 화면은 오른쪽에서 왼쪽으로(노션처럼 화면 전체를 거울처럼 뒤집는다) ----
// CSS는 논리 속성(margin-inline-start · inset-inline-end …)으로 쓰므로 html의 dir만 바꾸면 따라온다. 자리를 계산하는 JS는 UI_RTL을 본다.
// 문서의 글 방향은 화면 언어와 따로다: 블록마다 첫 글자로 정하고(dir=auto), 블록 메뉴에서 직접 정할 수 있다(text-dir.js).
const UI_RTL_LANGS = new Set(['ar', 'he'])
const UI_RTL = UI_RTL_LANGS.has(UI_LANG)
// 날짜 · 시각 표기의 지역(UI_DATE_LOCALE): 고른 값 → 브라우저 언어 목록에서 화면 언어와 같은 언어의 지역(en-AU 등) → 시스템 로캘 → UI_LOCALE.
// 영어 화면이 늘 en-US(12/15/2026)로 보이던 것을 고친다. 고른 지역은 화면 언어가 같을 때만 쓴다.
const UI_REGION_KEY = 'offidia:region'
const UI_REGIONS = { 
  ko: ['ko-KR'], 
  en: ['en-US', 'en-GB', 'en-AU', 'en-NZ', 'en-IE', 'en-CA', 'en-IN', 'en-ZA'], 
  es: ['es-419', 'es-CL', 'es-MX', 'es-ES', 'es-US', 'es-CA'],
  fr: ['fr-CA', 'fr-FR', 'fr-BE', 'fr-CH'],
  de: ['de-DE', 'de-AT', 'de-CH'], pt: ['pt-BR', 'pt-PT'], ro: ['ro-RO', 'ro-MD'],
  zh: ['zh-CN', 'zh-SG', 'zh-TW', 'zh-HK'], ja: ['ja-JP'],
  ar: ['ar-EG', 'ar-SA', 'ar-AE', 'ar-JO', 'ar-LB', 'ar-MA', 'ar-DZ', 'ar-TN'], he: ['he-IL'],
}
/** 날짜 · 시각을 쓸 때의 로캘: 아랍어는 라틴 숫자와 그레고리력으로 고정한다(ar-SA는 기본이 이슬람력, ar-EG는 아랍-인도 숫자) */
const uiLatn = (l) => (String(l).split('-')[0].toLowerCase() === 'ar' && !/-u-/.test(l) ? l + '-u-nu-latn-ca-gregory' : l)
const uiLocaleOk = (l) => { try { return typeof l === 'string' && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(l) && Intl.DateTimeFormat.supportedLocalesOf([l]).length > 0 } catch { return false } }
const uiLocaleBase = (l) => String(l || '').split('-')[0].toLowerCase()
const UI_REGION_AUTO = (() => {
  const langs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || '']
  for (const l of langs) if (uiLocaleBase(l) === UI_LANG && String(l).includes('-') && uiLocaleOk(l)) return String(l)
  try { const sys = Intl.DateTimeFormat().resolvedOptions().locale; if (uiLocaleBase(sys) === UI_LANG && sys.includes('-')) return sys } catch { /* Intl 없음 */ }
  return UI_LOCALE
})()
const UI_DATE_LOCALE = (() => {
  let saved = null
  try { saved = JSON.parse(localStorage.getItem(UI_REGION_KEY) || 'null') } catch { /* 저장소를 못 쓰는 환경 */ }
  return uiLatn(saved && uiLocaleBase(saved) === UI_LANG && uiLocaleOk(saved) ? saved : UI_REGION_AUTO)
})()
/** 숫자만 쓴 날짜를 일 · 달 차례로 읽는 화면(25.12.2026 · 25/12/2026) */
const UI_DAY_FIRST = ['de', 'pt', 'ro'].includes(UI_LANG)
/** 찾기용 글자: 소문자로, 라틴 글자의 악센트는 뗀다(Überschrift → uberschrift, equação → equacao). 한글 · 가나는 다시 모아(NFC) 그대로 둔다 */
const uiFold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase()
document.documentElement.lang = UI_LANG
document.documentElement.dir = UI_RTL ? 'rtl' : 'ltr'

let uiPlural = null
function tt(src, vars, ctx) {
  const dict = I18N[UI_LANG]
  let s = null
  if (dict) {
    if (ctx && Object.prototype.hasOwnProperty.call(dict, ctx + '::' + src)) s = dict[ctx + '::' + src]
    else if (Object.prototype.hasOwnProperty.call(dict, src)) s = dict[src]
  }
  if (s == null || s === '') s = src
  if (typeof s === 'object') {
    let n = vars && typeof vars.n === 'number' ? vars.n : null
    if (n == null && vars) for (const v of Object.values(vars)) if (typeof v === 'number') { n = v; break }
    if (!uiPlural && typeof Intl !== 'undefined' && Intl.PluralRules) uiPlural = new Intl.PluralRules(UI_LOCALE)
    const cat = n == null ? 'other' : uiPlural ? uiPlural.select(n) : n === 1 ? 'one' : 'other'
    s = s[cat] != null ? s[cat] : s.other != null ? s.other : src
  }
  return vars ? String(s).replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) && vars[k] != null ? String(vars[k]) : m)) : s
}

/** 번역문 가운데에 요소를 끼운다(언어마다 자리가 다르다). nodes의 {이름} 자리에 그 값(요소 · 글자)이 들어간 배열 → h()의 자식으로 쓴다.
 *  ttParts('유형은 {kind}입니다', { kind: h('b', null, tt('내부')) }) → ['유형은 ', <b>, '입니다'] */
function ttParts(src, nodes, ctx) {
  return String(tt(src, null, ctx)) // i18n-ignore — 받은 원문(호출한 곳에서 검사된다)을 그대로 넘긴다
    .split(/(\{\w+\})/).filter((x) => x !== '')
    .map((x) => { const m = /^\{(\w+)\}$/.exec(x); return m && Object.prototype.hasOwnProperty.call(nodes, m[1]) ? nodes[m[1]] : x })
}

// ---- 날짜·시간 표기: 지금 언어에 맞춘다(한국어는 예전 표기 그대로) ----
// 인자는 달력의 숫자(월은 1~12)다. 시간대 변환은 부르는 쪽이 이미 해 둔 값을 쓴다.
const uiPad2 = (n) => String(n).padStart(2, '0')
const uiDtf = {}
function uiFmt(opts, y, m, d) {
  const key = JSON.stringify(opts)
  if (!uiDtf[key]) uiDtf[key] = new Intl.DateTimeFormat(UI_DATE_LOCALE, opts)
  return uiDtf[key].format(new Date(y, m - 1, d || 1, 12))
}
/** 2026년 12월 · December 2026 */
const fmtYM = (y, m) => (UI_LANG === 'ko' ? `${y}년 ${m}월` : uiFmt({ year: 'numeric', month: 'long' }, y, m)) // i18n-ignore
/** 12월 25일 · Dec 25 */
const fmtMD = (m, d) => (UI_LANG === 'ko' ? `${m}월 ${d}일` : uiFmt({ month: 'short', day: 'numeric' }, 2000, m, d)) // i18n-ignore
/** 2026년 12월 25일 · Dec 25, 2026 */
const fmtYMD = (y, m, d) => (UI_LANG === 'ko' ? `${y}년 ${m}월 ${d}일` : uiFmt({ year: 'numeric', month: 'short', day: 'numeric' }, y, m, d)) // i18n-ignore
/** 12월 · Dec (짧은 달 이름) */
const fmtMonth = (m) => (UI_LANG === 'ko' ? `${m}월` : uiFmt({ month: 'short' }, 2000, m)) // i18n-ignore
/** 라틴 글자 달 이름 → 1~12(못 찾거나 둘 이상이면 0). 영어 · 독일어 · 포르투갈어 · 스페인어 · 프랑스어 · 루마니아어와 날짜 지역의 긴 이름 · 짧은 이름.
 *  앞 세 글자 이상이면 되고 악센트 · 끝 마침표는 무시한다: 'Dec' · 'Dez.' · 'dezembro' · 'März' · 'Jän.'. 화면에 보인 날짜를 다시 읽을 때 쓴다. */
let uiMonthMap = null
function uiMonthsOf(w) {
  if (!uiMonthMap) {
    uiMonthMap = new Map()
    for (const loc of [UI_DATE_LOCALE, 'en', 'de', 'pt', 'es', 'fr', 'ro']) for (const month of ['long', 'short']) for (let i = 0; i < 12; i++) {
      const n = uiFold(new Intl.DateTimeFormat(loc, { month }).format(new Date(2000, i, 1, 12))).replace(/\.$/, '')
      if (/^[a-z]{3,}$/.test(n) && !uiMonthMap.has(n)) uiMonthMap.set(n, i + 1)
    }
  }
  w = uiFold(w).replace(/\.$/, '')
  if (uiMonthMap.has(w)) return [uiMonthMap.get(w)]
  return w ? [...new Set([...uiMonthMap].filter(([n]) => n.startsWith(w)).map(([, i]) => i))] : []
}
const monthOfName = (w) => { const m = str(w).replace(/\.$/, '').length >= 3 ? uiMonthsOf(w) : []; return m.length === 1 ? m[0] : 0 }
/** 2026년 · 2026 · 2026年 */
const fmtYear = (y) => (UI_LANG === 'ko' ? `${y}년` : UI_LANG === 'zh' || UI_LANG === 'ja' ? `${y}年` : String(y)) // i18n-ignore
/** 오후 3:00 · 3:00 PM · 下午3:00 · 午後3:00 */
const UI_H24 = (() => { try { const o = new Intl.DateTimeFormat(UI_DATE_LOCALE, { hour: 'numeric' }).resolvedOptions(); return o.hourCycle ? o.hourCycle === 'h23' || o.hourCycle === 'h24' : o.hour12 === false } catch { return false } })()
const fmtHM = (hh, mm) => (UI_LANG === 'ko' ? `${hh < 12 ? '오전' : '오후'} ${hh % 12 || 12}:${uiPad2(mm)}` // i18n-ignore
  : UI_LANG === 'zh' ? `${hh < 12 ? '上午' : '下午'}${hh % 12 || 12}:${uiPad2(mm)}`
  : UI_LANG === 'ja' ? `${hh < 12 ? '午前' : '午後'}${hh % 12 || 12}:${uiPad2(mm)}`
    : UI_H24 ? `${uiPad2(hh)}:${uiPad2(mm)}` // 24시간제 지역(en-GB · he-IL · ar-MA 등)
    : UI_LANG === 'ar' ? `${hh % 12 || 12}:${uiPad2(mm)} ${hh < 12 ? 'ص' : 'م'}`
    : `${hh % 12 || 12}:${uiPad2(mm)} ${hh < 12 ? 'AM' : 'PM'}`)
/** 요일 이름. i: 0(일)~6(토). form: 'short'(일 · Sun · 周日 · 日) | 'long'(일요일 · Sunday · 星期日 · 日曜日) */
const UI_DOW = {
  ko: { short: ['일', '월', '화', '수', '목', '금', '토'], long: ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'] }, // i18n-ignore
  en: { short: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], long: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] },
  es: { short: ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'], long: ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'] },
  fr: { short: ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'], long: ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'] },
  de: { short: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'], long: ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'] },
  pt: { short: ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'], long: ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'] },
  ro: { short: ['Dum', 'Lun', 'Mar', 'Mie', 'Joi', 'Vin', 'Sâm'], long: ['Duminică', 'Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă'] },
  zh: { short: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'], long: ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'] },
  ja: { short: ['日', '月', '火', '水', '木', '金', '土'], long: ['日曜日', '月曜日', '火曜日', '水曜日', '木曜日', '金曜日', '土曜日'] },
  ar: { short: ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'], long: ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'] },
  he: { short: ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'], long: ['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי', 'שבת'] },
}
const fmtDow = (i, form = 'short') => (UI_DOW[UI_LANG] || UI_DOW.en)[form][((i % 7) + 7) % 7]
/** 글자 정렬: 지금 언어의 순서(숫자는 크기대로) */
const uiCollator = typeof Intl !== 'undefined' && Intl.Collator ? new Intl.Collator(UI_LOCALE, { numeric: true }) : null
const cmpText = (a, b) => (uiCollator ? uiCollator.compare(String(a), String(b)) : String(a).localeCompare(String(b)))

// ---- 시작 문서(데모)의 언어 ----
// 빌드가 파일에 넣는 시작 문서(src/doc.json)는 한국어로 쓴다. 파일의 문서 블록이 그 글과 한 글자도 다르지 않으면(아직 아무도
// 저장하지 않은 배포본이면) 읽을 때 지금 언어로 옮겨 보여 준다. 한 번 저장하면 옮긴 글이 파일에 들어가 그때부터는 사용자의 문서다.
// - 사전: DEMO_I18N[언어] = { src: 원문의 지문, t: { 원문: 번역 }, assets: { 에셋 id: data URL } } — demo-<언어>.js
// - 글은 통째로 옮긴다(문단 HTML · 제목 · 속성 이름 · 수식 …). 'id::원문' 키는 그 id를 가진 것(블록 · 속성 · 보기 …) 안에서 먼저 찾는다.
// - src/doc.json 을 고치면 node tools/i18n.mjs --sync 로 지문과 자리를 맞추고 빠진 번역을 채운다(지문이 다르면 옮기지 않는다).
const DEMO_I18N = {}
/** 문서 글의 지문: 길이와 cyrb53. tools/i18n.mjs 가 src/doc.json 으로 같은 값을 만든다. */
const demoPrint = (text) => text.length + ':' + cyrb53(text).toString(36)
/** 배포본의 시작 문서 그대로인가(어느 언어에서나 — 사전들은 같은 지문을 가진다) */
function demoPristine(text) {
  const L = Object.values(DEMO_I18N)[0]
  text = str(text).trim()
  return !!L && String(L.src).startsWith(text.length + ':') && demoPrint(text) === L.src
}
// 시작 문서의 docId는 모든 배포본에서 같다. 그대로 두면 서로 상관없는 두 사용 문서가 "같은 문서"로 보여 기기 간 동기화가 합쳐 버린다(이슈 #40).
// 그래서 읽을 때 이 브라우저 · 이 파일 자리의 id를 준다. 저장 전에 다시 열어도 같은 문서로 알아보게(임시본 · 클라우드 연결을 docId로 찾는다) 기억해 둔다.
// 이 브라우저에 예전 id로 남긴 임시본이나 연결이 있으면 잃지 않게 예전 id를 그대로 쓴다.
const DEMO_DOC_ID = 'offidia-demo'
let demoId = ''
function demoDocId() {
  if (demoId) return demoId
  const key = 'offidia:demo-id:' + cyrb53(location.origin + location.pathname).toString(36), saved = lsGet(key, null)
  if (typeof saved === 'string' && saved) return (demoId = saved)
  demoId = ['draft', 'cloud-link', 'dav-link'].some((k) => lsGet('offidia:' + k + ':' + DEMO_DOC_ID, null)) ? DEMO_DOC_ID : uuid()
  lsSet(key, demoId)
  return demoId
}
/** 파싱한 문서(JSON 값)를 지금 언어의 데모로 바꾼다. text가 그 사전이 만들어진 시작 문서가 아니면 doc을 그대로 돌려준다. */
function demoLocalize(text, doc) {
  const L = DEMO_I18N[UI_LANG]
  if (!L || !L.t || !isObj(doc) || typeof text !== 'string') return doc
  text = text.trim()
  if (!String(L.src).startsWith(text.length + ':') || demoPrint(text) !== L.src) return doc
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k) && typeof o[k] === 'string' && o[k] !== ''
  const tr = (s, id) => (id != null && own(L.t, id + '::' + s) ? L.t[id + '::' + s] : own(L.t, s) ? L.t[s] : s)
  const walk = (v, id) => {
    if (typeof v === 'string') return tr(v, id)
    if (Array.isArray(v)) return v.map((x) => walk(x, id))
    if (!isObj(v)) return v
    const at = typeof v.id === 'string' ? v.id : id, o = {}
    for (const [k, x] of Object.entries(v)) o[k] = k === 'id' ? x : walk(x, at)
    return o
  }
  const { assets, ...rest } = doc
  const out = walk(rest, null)
  if (isObj(assets)) {
    out.assets = { ...assets }
    for (const [k, v] of Object.entries(L.assets || {})) if (typeof v === 'string' && Object.prototype.hasOwnProperty.call(assets, k)) out.assets[k] = v
  }
  return out
}

// ---- 언어 바꾸기: 설정 창 › 일반 › 언어 ----
/** 고른 언어를 기억하고(null = 브라우저 설정 따르기) 저장을 마친 뒤 다시 연다. */
async function setUiLang(lang) {
  const next = lang && UI_LANGS[lang] ? lang : null
  // 새 문서(문서 메뉴 "새 문서")는 이 HTML 파일에 없다: 다시 열면 이 파일의 문서로 돌아가므로, 저장하지 않았으면 먼저 묻는다
  if (S.detached && !F.handle && dirty() && !(await modal({ title: tt('저장하지 않은 새 문서'),
    body: tt('언어를 바꾸면 창을 다시 열어 이 HTML 파일의 문서로 돌아갑니다. 저장하지 않은 새 문서는 사라집니다. 먼저 Ctrl+S로 저장하세요.'),
    actions: [{ label: tt('취소'), value: false }, { label: tt('저장하지 않고 바꾸기'), value: true, danger: true }] }))) return
  await uiSettingReload(UI_LANG_KEY, next)
}
/** 부팅 때 정하는 화면 설정(언어 · 지역 형식)을 기억하고, 저장을 마친 뒤 다시 연다. next = null 이면 지운다(브라우저 설정 따르기). */
async function uiSettingReload(key, next) {
  try { if (next) localStorage.setItem(key, JSON.stringify(next)); else localStorage.removeItem(key) } catch { /* 저장소를 못 쓰는 환경 */ }
  await window.offidiaMobile?.rememberSetting(key, next)
  try {
    endRun()
    if (F.handle && dirty()) await flush()
    if (dirty()) await draftPut() // 파일에 못 쓴 변경은 임시본으로: 다시 열면 복구를 묻는다
  } catch { /* 저장은 다시 연 뒤 임시본·파일 감시가 맡는다 */ }
  cloudReopenMark() // 클라우드에 이어져 있었으면 다시 연 뒤 묻지 않고 잇는다(cloud-core.js)
  S.reloading = true // 떠나기 확인(beforeunload)을 건너뛴다: 변경은 위에서 파일이나 임시본에 남겼다
  location.reload()
}

// ---- 지역 형식: 설정 창 › 일반 › 날짜 형식 ----
const UI_SAMPLE_DAY = new Date(2026, 11, 15, 15, 5)
/** 이 지역의 날짜 · 시각 보기: 15/12/2026 · 3:05 pm */
const uiRegionSample = (loc) => { try { loc = uiLatn(loc); return UI_SAMPLE_DAY.toLocaleDateString(loc) + ' · ' + UI_SAMPLE_DAY.toLocaleTimeString(loc, { hour: 'numeric', minute: '2-digit' }) } catch { return '' } }
const uiRegionName = (loc) => { try { const r = loc.split('-')[1]; return (Intl.DisplayNames && r && new Intl.DisplayNames([UI_LOCALE], { type: 'region' }).of(r)) || loc } catch { return loc } }
/** 고른 지역 형식(null = 브라우저 설정 따르기). 다른 언어용으로 고른 값은 없는 것으로 친다 */
const uiRegionSaved = () => { const v = lsGet(UI_REGION_KEY, null); return v && uiLocaleBase(v) === UI_LANG && uiLocaleOk(v) ? v : null }
async function setUiRegion(loc) {
  const next = loc && uiLocaleBase(loc) === UI_LANG && uiLocaleOk(loc) ? loc : null
  if (S.detached && !F.handle && dirty() && !(await modal({ title: tt('저장하지 않은 새 문서'),
    body: tt('날짜 형식을 바꾸면 창을 다시 열어 이 HTML 파일의 문서로 돌아갑니다. 저장하지 않은 새 문서는 사라집니다. 먼저 Ctrl+S로 저장하세요.'),
    actions: [{ label: tt('취소'), value: false }, { label: tt('저장하지 않고 바꾸기'), value: true, danger: true }] }))) return
  await uiSettingReload(UI_REGION_KEY, next)
}
/** 고를 수 있는 지역(브라우저의 지역이 목록에 없으면 맨 앞에). 하나뿐이면(한국어 · 일본어) 설정 창에 "날짜 형식"을 두지 않는다 */
function uiRegionChoices() {
  const list = (UI_REGIONS[UI_LANG] || []).filter(uiLocaleOk)
  if (!list.includes(UI_REGION_AUTO)) list.unshift(UI_REGION_AUTO)
  return list
}

// ---- 주 시작 요일: 설정 창 › 일반 › 주 시작 요일 (이슈 #31) ----
// 노션처럼 사람(이 브라우저)의 설정이다. 캘린더 보기 · 날짜 고르기 · 날짜 멘션의 달력과 타임라인의 "주" 눈금이 따르고,
// 보기를 새로 "주"로 묶을 때(그룹 · 차트 X축)의 기본값이 된다. 묶은 보기는 시작 요일을 보기에 저장한다(groupCfg.weekStart · chart.weekStart)
// — 그룹 키(접기 · 숨기기)가 문서에 남으므로 보는 사람마다 달라지면 안 된다. 값은 노션처럼 0(일요일) · 1(월요일)만.
// 자동 = 날짜 형식 지역의 주 정보(노션: "지역에 따라 일요일 또는 월요일"). 토요일 · 금요일에 시작하는 지역은 일요일로 둔다.
const UI_WEEK_KEY = 'offidia:week-start'
// 월요일에 시작하지 않는 지역(CLDR). Intl 주 정보를 주지 않는 브라우저에서만 쓴다
const UI_WEEK_NOT_MON = new Set(('AG AS BD BR BS BT BW BZ CA CO DM DO ET GT GU HK HN ID IL IN JM JP KE KH KR LA MH MM MO MT MX MZ NI NP PA PE PH PK PR PT PY SA SG SV TH TT TW UM US VE VI WS YE ZA ZW'
  + ' AF BH DJ DZ EG IQ IR JO KW LY OM QA SD SY MV').split(' '))
const UI_WEEK_AUTO = (() => {
  try {
    const L = new Intl.Locale(UI_DATE_LOCALE), w = typeof L.getWeekInfo === 'function' ? L.getWeekInfo() : L.weekInfo
    if (w && w.firstDay) return w.firstDay === 1 ? 1 : 0
  } catch { /* Intl.Locale 없음 */ }
  const r = (/-([A-Z]{2})(?:-|$)/.exec(String(UI_DATE_LOCALE)) || [])[1]
  return r && UI_WEEK_NOT_MON.has(r) ? 0 : 1 // 지역이 없거나(es-419) 목록에 없으면 세계 기본(월요일)
})()
/** 고른 시작 요일('sun' · 'mon'). null = 자동(날짜 형식 따르기) */
const uiWeekSaved = () => { try { const v = JSON.parse(localStorage.getItem(UI_WEEK_KEY) || 'null'); return v === 'sun' || v === 'mon' ? v : null } catch { return null } }
const uiWeekOf = (v) => (v === 'mon' ? 1 : v === 'sun' ? 0 : UI_WEEK_AUTO)
let UI_WEEK_START = uiWeekOf(uiWeekSaved())
/** 요일(0 일 ~ 6 토)이 주의 몇 번째 칸인가(0~6). ws: 시작 요일(기본은 이 브라우저 설정) */
const weekPos = (dow, ws = UI_WEEK_START) => (((dow - ws) % 7) + 7) % 7
/** 주의 i번째 칸(0~6)의 요일 */
const weekDow = (i, ws = UI_WEEK_START) => (i + ws) % 7
function setUiWeekStart(v) {
  const next = v === 'sun' || v === 'mon' ? v : null
  lsSet(UI_WEEK_KEY, next)
  UI_WEEK_START = uiWeekOf(next)
  renderAll() // 달력은 다시 그릴 때 이 값을 읽는다(창을 다시 열 필요 없음)
}

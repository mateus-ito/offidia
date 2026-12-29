// ---- 값 ---------------------------------------------------------------------
function propVal(row, p) {
  if (p.type === 'title') return row.title || ''
  if (p.type === 'created_time') return row.created || ''
  if (p.type === 'last_edited_time') return row.updated || row.created || ''
  if (p.type === 'created_by') { const id = pageCreator(row); return id ? [id] : [] }
  if (p.type === 'last_edited_by') { const id = pageEditor(row); return id ? [id] : [] }
  if (p.type === 'formula') return fxOut(formulaRaw(row, p))
  if (p.type === 'rollup') { const r = rollupRaw(row, p); return r.kind === 'list' ? r.value.join(', ') : r.value }
  if (p.type === 'relation') return relIds(row, p)
  if (p.type === 'files') return fileList(row, p)
  if (p.type === 'button') return undefined
  return row.props ? row.props[p.id] : undefined
}
function fillStatusDefault(row, p) {
  const value = row.props?.[p.id]
  if (row.tpl || (value != null && value !== '')) return
  if (!isObj(row.props)) row.props = {}
  row.props[p.id] = p.defaultOption
}
function backfillStatusDefault(p, rows) {
  for (const row of rows) fillStatusDefault(row, p)
  p.defaultBackfilled = p.defaultOption
}
function toggleStatusDefault(dbp, p, optionId) {
  if (!dbp || p?.type !== 'status' || !optOf(p, optionId)) return
  if (p.defaultOption === optionId) {
    delete p.defaultOption
    delete p.defaultBackfilled
  } else {
    p.defaultOption = optionId
    backfillStatusDefault(p, dbRows(dbp))
  }
}
function setPropVal(row, p, v) {
  if (READONLY_TYPES.has(p.type)) return
  const before = AUTO.busy ? '' : JSON.stringify(propVal(row, p) ?? null) // 자동화: 값이 정말 바뀌었는지 볼 때 쓴다
  if (p.type === 'title') row.title = str(v).replace(/\n/g, ' ')
  else if (p.type === 'relation') setRelation(row, p, v)
  else if (p.type === 'date') dateValInto(row, p, v) // 단위 글자(2027-W33 · 2027-06 …)면 기간 + 단위(db-date-units.js)
  else {
    if (p.type === 'files') v = normFiles(v)
    const empty = v == null || v === '' || v === false || (Array.isArray(v) && !v.length) || (typeof v === 'number' && !Number.isFinite(v))
    if (!isObj(row.props)) row.props = {}
    if (empty) delete row.props[p.id]; else row.props[p.id] = v
  }
  row.updated = nowIso()
  if (!AUTO.busy) autoOnEdit(row, p, before)
}
const pad2 = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
/** 날짜 값의 날짜 부분(로컬). ISO 시각(…Z)은 로컬 날짜로 바꾼다. */
function datePart(v) {
  const s = str(v)
  if (/Z$|[+-]\d\d:\d\d$/.test(s)) { const d = new Date(s); return Number.isNaN(+d) ? '' : ymd(d) }
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : ''
}
function fmtDate(v) {
  const m = str(v).match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/)
  return m ? fmtYMD(+m[1], +m[2], +m[3]) + (m[4] ? ` ${m[4]}:${m[5]}` : '') : str(v)
}
function fmtNumber(v, f) {
  const n = Number(v)
  if (v === '' || v == null || !Number.isFinite(n)) return ''
  switch (f) {
    case 'comma': return n.toLocaleString(UI_LOCALE)
    case 'percent': return n.toLocaleString(UI_LOCALE) + '%'
    case 'won': return '₩' + n.toLocaleString(UI_LOCALE)
    case 'dollar': return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    default: return String(n)
  }
}
/** 기계가 쓴 숫자 글자(수식 toNumber · AI 도구) → 숫자. 쉼표는 늘 자릿수 구분이다: 문서의 계산 결과가 보는 사람의 화면 언어에 따라 달라지면 안 된다 */
function parseNumPlain(s) { const n = parseFloat(String(s).replace(/[,₩$%\s]/g, '')); return Number.isFinite(n) ? n : null }
/** 사람이 치거나 화면에서 복사한 숫자 글자 → 숫자. 소수점이 쉼표인 화면 언어(UI_NUM_DEC)에서는
 *  1.234,5 → 1234.5 · 12,5 → 12.5 · 1.234.567 → 1234567 · 1,234.50(달러) → 1234.5.
 *  점 하나에 세 자리(1.234)는 자릿수를 나눠 보이는 형식(format)의 칸에서만 1234로, 아니면 1.234로 읽는다. */
function parseNum(s, format) {
  let t = String(s).replace(/[₩$%\s]/g, '')
  if (UI_NUM_DEC !== ',') return parseNumPlain(t)
  const c = t.lastIndexOf(','), d = t.lastIndexOf('.')
  if (c > d) t = d < 0 && t.indexOf(',') !== c ? t.replace(/,/g, '') : t.replace(/\./g, '').replace(',', '.')
  else if (c < 0 && (t.indexOf('.') !== d || (['comma', 'percent', 'won'].includes(format) && /^[-+]?\d{1,3}\.\d{3}$/.test(t)))) t = t.replace(/\./g, '')
  return parseNumPlain(t)
}
/** 연 · 월 · 일(· 시 · 분) → 'YYYY-MM-DD[THH:MM]'. 없는 날(2월 30일)이면 '' */
function ymdhm(y, mo, d, hh, mm) {
  const t = new Date(+y, +mo - 1, +d)
  if (t.getFullYear() !== +y || t.getMonth() !== +mo - 1 || t.getDate() !== +d || +(hh || 0) > 23 || +(mm || 0) > 59) return ''
  return `${y}-${pad2(mo)}-${pad2(d)}` + (hh ? `T${pad2(hh)}:${mm}` : '')
}
/** 여러 모양의 날짜 글자 → 'YYYY-MM-DD'(시각이 붙어 있으면 'YYYY-MM-DDTHH:MM'). 못 읽으면 ''.
 *  (2026-12-11, 2026.12.11, 2026년 12월 11일, December 11, 2026, 11. Dez. 2026 15:00, 11 de dez. de 2026, 독일어 · 포르투갈어 · 루마니아어 화면의 11.12.2026 · 11/12/2026) */
function parseDateLoose(s) {
  s = str(s).trim()
  let m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[T ](\d{1,2}):(\d{2}))?/)
  if (m) return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}` + (m[4] ? `T${pad2(m[4])}:${m[5]}` : '')
  m = s.match(/^(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일/)
  if (m) return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`
  // 일이 앞인 달 이름 날짜 · 일/달/해: 화면에 보인 날짜(fmtDate)를 다시 읽는다
  const t = uiFold(s).replace(/,/g, ' ').replace(/\s+/g, ' ').trim()
  m = t.match(/^(\d{1,2})\.? (?:de )?([a-z]+)\.? (?:de )?(\d{4})(?: (\d{1,2}):(\d{2})(?::\d{2})?)?$/)
  if (m && monthOfName(m[2])) return ymdhm(m[3], monthOfName(m[2]), m[1], m[4], m[5])
  m = UI_DAY_FIRST && t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?: (\d{1,2}):(\d{2})(?::\d{2})?)?$/)
  if (m) return ymdhm(m[3], m[2], m[1], m[4], m[5])
  if (/[a-z]/i.test(s) && /\d{4}/.test(s)) { const d = new Date(s); if (!Number.isNaN(+d)) return ymd(d) }
  return ''
}
/** 화면·검색·CSV에 쓰는 글자 */
function valText(row, p) {
  const v = propVal(row, p)
  // 수식의 결과 유형은 첫 값으로 정하므로, 행마다 유형이 다른 식(if(…, 1, "없음"))은 어긋난 값을 글자 그대로 보여 준다
  if (p.type === 'formula' && v != null && { number: 'number', checkbox: 'boolean', text: 'string', date: 'string' }[formulaKind(p)] !== typeof v) return typeof v === 'boolean' ? (v ? '✓' : '') : typeof v === 'number' ? String(v) : dateRange(v) && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?(\/|$)/.test(v) && formulaRaw(row, p) instanceof Date ? fmtDateRange(v) : str(v)
  switch (effType(p)) {
    case 'number': return p.type === 'rollup' && str(p.calc).startsWith('percent') ? (v == null ? '' : fmtNumber(v, 'number') + '%') : fmtNumber(v, p.format)
    case 'select': case 'status': { const o = optOf(p, v); return o ? o.name : '' }
    case 'multi_select': return (Array.isArray(v) ? v : []).map((id) => (optOf(p, id) || {}).name).filter(Boolean).join(', ')
    case 'checkbox': return v ? '✓' : ''
    case 'date': { const dy = dynDateOf(row, p); return dy ? DYN_DATE_NAMES[dy] : v ? dateValText(row, p, v) : '' } // 단위 날짜는 "2027년 33주"처럼, 템플릿의 움직이는 날짜는 "오늘" · "지금"
    case 'created_time': case 'last_edited_time': return v ? new Date(v).toLocaleString(UI_DATE_LOCALE) : ''
    case 'person': case 'created_by': case 'last_edited_by': return (Array.isArray(v) ? v : []).map(personName).join(', ')
    case 'relation': return relRows(row, p).map((r) => r.title || tt('제목 없음')).join(', ')
    case 'files': return v.map((f) => f.name).join(', ')
    case 'unique_id': return v == null || v === '' ? '' : (str(p.prefix) ? p.prefix + '-' : '') + v
    case 'button': return ''
    default: return typeof v === 'number' ? String(v) : str(v)
  }
}
/** 계산되는 속성(수식·롤업)의 결과 유형까지 푼 유형: 표시·정렬·필터는 이 값으로 갈라진다.
 *  수식 → 'number' | 'text' | 'date' | 'checkbox', 롤업 → 'number' | 'date' | 'text', 나머지는 p.type 그대로. */
function effType(p) {
  if (p.type === 'formula') return formulaKind(p)
  if (p.type === 'rollup') return rollupKind(p)
  return p.type
}
/** 숫자로 읽기(숫자·숫자 결과의 수식/롤업·ID). 아니면 null. 열 계산·차트용. (유형을 가리지 않고 읽으려면 numOf) */
function valNum(row, p) {
  const t = effType(p)
  return t === 'number' || t === 'unique_id' ? numOf(row, p) : null
}
/** 날짜로 읽기 → { start, end } ('YYYY-MM-DD' 또는 'YYYY-MM-DDTHH:mm', end는 없으면 ''). 날짜가 아니거나 비었으면 null. 타임라인·캘린더용. */
function valDate(row, p) {
  const t = effType(p), v = propVal(row, p)
  if (t === 'date') return dateRange(v)
  if ((t === 'created_time' || t === 'last_edited_time') && v) { const d = new Date(v); return Number.isNaN(+d) ? null : { start: dateStr(d, true), end: '' } }
  return null
}
/** 값을 글자 항목 여럿으로(다중 선택·관계형·파일은 항목마다, 나머지는 하나, 비었으면 []). 그룹화·롤업용. */
function valItems(row, p) {
  const v = propVal(row, p)
  switch (p.type) {
    case 'multi_select': return (Array.isArray(v) ? v : []).map((id) => (optOf(p, id) || {}).name).filter(Boolean)
    case 'person': case 'created_by': case 'last_edited_by': return (Array.isArray(v) ? v : []).map(personName)
    case 'relation': return relRows(row, p).map((r) => r.title || tt('제목 없음'))
    case 'files': return v.map((f) => f.name)
    case 'rollup': { const r = rollupRaw(row, p); if (r.kind === 'list') return r.value.slice(); break }
  }
  const t = valText(row, p)
  return t === '' ? [] : [t]
}
/** 다른 속성 유형으로 바꿀 때 값 옮기기 */
function convertProp(dbp, p, type) {
  if (p.type === type || type === 'title' || p.type === 'title') return
  const rows = dbRows(dbp)
  const texts = rows.map((r) => (p.type === 'multi_select' || PERSON_TYPES.has(p.type) ? valItems(r, p) : [valText(r, p)]))
  const wasOpt = OPTION_TYPES.has(p.type), oldOptions = p.options || []
  const links = p.type === 'url' ? rows.map((r) => str(propVal(r, p))) : p.type === 'files' ? rows.map((r) => propVal(r, p).filter((f) => !f.src.startsWith('asset:')).map((f) => f.src)) : null
  if (p.type === 'relation') unpairRelation(dbp, p, false)
  hierDropProp(dbp, p.id)
  p.type = type
  delete p.format; delete p.options; delete p.defaultOption; delete p.defaultBackfilled
  for (const k of PROP_EXTRA_KEYS) delete p[k]
  if (type === 'number' || type === 'formula' || type === 'rollup') p.format = 'number'
  if (OPTION_TYPES.has(type)) p.options = wasOpt ? oldOptions : []
  if (type === 'status' && !p.options.length) p.options = statusDefault() // 노션처럼 시작 전 · 진행 중 · 완료로 시작한다(같은 이름의 값은 그 옵션으로)
  if (type === 'status') fixStatusGroups(p.options)
  initPropExtra(dbp, p)
  rows.forEach((r, i) => {
    const list = texts[i].filter((t) => t !== '')
    if (!isObj(r.props)) r.props = {}
    delete r.props[p.id]
    if (type === 'files' && links) { const fs = normFiles([links[i]].flat().filter(Boolean).map((src) => ({ src }))); if (fs.length) r.props[p.id] = fs; return }
    if (type === 'url' && links && links[i].length) { r.props[p.id] = links[i][0]; return }
    if (READONLY_TYPES.has(type) || !list.length) return
    if (wasOpt && OPTION_TYPES.has(type)) {
      const ids = list.map((n) => optionByName(p, n, true).id)
      r.props[p.id] = type === 'multi_select' ? ids : ids[0]
      return
    }
    const v = fromText(p, list.join(', '))
    if (p.type === 'relation') setRelation(r, p, v)
    else if (v != null && v !== '' && v !== false && !(Array.isArray(v) && !v.length)) r.props[p.id] = v
  })
  if (type === 'unique_id') assignUniqueIds(dbp, rows, p)
}
function optionByName(p, name, create) {
  name = str(name).trim()
  let o = (p.options || []).find((x) => x.name === name)
  if (!o && create && name) { o = { id: uid('o'), name, color: nextOptColor(p) }; if (p.type === 'status') o.group = 'todo'; (p.options || (p.options = [])).push(o) }
  return o
}
/** 글자 → 속성 값(선택 옵션은 없으면 만든다) */
function fromText(p, raw) {
  raw = str(raw).trim()
  if (!raw) return null
  switch (p.type) {
    case 'number': return parseNum(raw, p.format)
    case 'checkbox': return /^(yes|true|y|✓|✔|o|예|1|checked)$/i.test(raw)
    case 'date': return parseDateRangeLoose(raw) || null
    case 'select': case 'status': return optionByName(p, raw, true).id
    case 'multi_select': return raw.split(/\s*,\s*/).filter(Boolean).map((n) => optionByName(p, n, true).id)
    case 'person': return [...new Set(raw.split(/\s*,\s*/).map((n) => (personByName(n, true) || {}).id).filter(Boolean))] // 이름 → 구성원(없으면 더한다)
    case 'created_time': case 'last_edited_time': case 'created_by': case 'last_edited_by': case 'formula': case 'rollup': case 'button': case 'unique_id': return null
    case 'relation': { // 대상 DB에서 같은 제목의 행을 찾아 잇는다(없는 제목은 버린다)
      const t = dbPageOf(p.db), rows = t ? dbRows(t) : []
      const untitled = (n) => n === tt('제목 없음') || n === '제목 없음' // 제목 없는 행은 어느 언어로 적힌 "제목 없음"으로도 찾는다 // i18n-ignore
      return raw.split(/\s*,\s*/).map((n) => (rows.find((r) => (r.title ? r.title === n : untitled(n))) || {}).id).filter(Boolean)
    }
    case 'files': return normFiles(raw.split(/\s*,\s*|\s+/).filter((s) => /^(https?:|file:)|[\\/.]/i.test(s)).map((src) => ({ src })))
    default: return raw
  }
}


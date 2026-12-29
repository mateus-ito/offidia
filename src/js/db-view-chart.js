// ---- 차트 보기 ------------------------------------------------------------------------
// 외부 라이브러리 없이 SVG로 그린다. 색: 묶음/조각은 "자동"일 때 옵션 색(알약과 같은 색)을, 옵션 색이 없으면
// 차트 팔레트(--ch-1…8, 색각 이상 구분 검증된 순서)를 순서대로 쓴다. 8개를 넘는 계열은 "기타"로 접는다(색을 돌려 쓰지 않는다).
const CHART_KINDS = { bar: { label: tt('세로 막대'), icon: 'chart-column' }, hbar: { label: tt('가로 막대'), icon: 'chart-bar' }, line: { label: tt('선'), icon: 'chart-line' }, donut: { label: tt('도넛'), icon: 'chart-pie' } }
const CHART_AGGS = { sum: tt('합계'), avg: tt('평균'), min: tt('최소'), max: tt('최대') }
const CHART_UNITS = { day: tt('일', null, 'unit'), week: tt('주', null, 'unit'), month: tt('월', null, 'unit'), year: tt('년', null, 'unit') }
const CHART_SORTS = { default: tt('기본 순서'), value_desc: tt('값 내림차순'), value_asc: tt('값 오름차순'), name_asc: tt('이름 오름차순'), name_desc: tt('이름 내림차순') }
const CHART_HEIGHTS = { small: [tt('작게'), 240], medium: [tt('보통'), 340], large: [tt('크게'), 460] }
const CHART_MAX_SERIES = 8
function chartCfg(dbp, view) {
  const c = { kind: 'bar', x: '', xUnit: 'month', y: 'count', agg: 'sum', group: '', sort: 'default', omitEmpty: false, legend: true, values: true, grid: true, palette: 'auto', height: 'medium', ...(isObj(view.chart) ? view.chart : {}) }
  const props = dbp.db.props
  if (!CHART_KINDS[c.kind]) c.kind = 'bar'
  if (!props.some((p) => p.id === c.x)) c.x = (props.find((p) => p.type === 'status') || props.find((p) => hasOptions(p)) || props.find((p) => p.type !== 'title') || props[0]).id
  if (c.y !== 'count' && !props.some((p) => p.id === c.y && opKind(p) === 'number')) c.y = 'count'
  if (!props.some((p) => p.id === c.group) || c.group === c.x) c.group = ''
  if (!CHART_AGGS[c.agg]) c.agg = 'sum'
  if (!CHART_UNITS[c.xUnit]) c.xUnit = 'month'
  c.weekStart = c.weekStart === 1 ? 1 : 0 // 주 단위의 시작 요일(1 월요일). 그룹의 weekStart와 같이 보기에 저장한다
  if (!CHART_SORTS[c.sort]) c.sort = 'default'
  if (!CHART_HEIGHTS[c.height]) c.height = 'medium'
  if (c.palette !== 'auto' && c.palette !== 'chart' && !COLOR_NAMES.includes(c.palette)) c.palette = 'auto'
  return c
}
function dateBucket(d, unit, ws = 0) {
  const [y, m, dd] = [d.slice(0, 4), +d.slice(5, 7), +d.slice(8, 10)]
  if (unit === 'year') return { k: y, label: fmtYear(y), ord: y }
  if (unit === 'month') return { k: d.slice(0, 7), label: fmtYM(y, m), ord: d.slice(0, 7) }
  if (unit === 'week') { const n = dayNum(d), s = dayStr(n - weekPos(dayDate(n).getUTCDay(), ws)); return { k: s, label: tt('{date} 주', { date: fmtYMD(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10)) }), ord: s } }
  return { k: d, label: fmtYMD(y, m, dd), ord: d }
}
/** 행이 속하는 묶음(들). 속성 유형을 가르지 않고 값 모양(옵션 · 날짜 · 숫자 · 글자)으로 읽는다. */
function chartKeys(row, p, unit, byGroup = false, ws = 0) {
  const v = propVal(row, p)
  if (byGroup && p.type === 'status') { // 상태 그룹(할 일·진행 중·완료)으로 묶기
    const o = optOf(p, v), g = o && statusGroup(o)
    return g ? [{ k: 'g:' + g, label: STATUS_GROUPS[g], color: { todo: 'default', doing: 'blue', done: 'green' }[g], ord: Object.keys(STATUS_GROUPS).indexOf(g) }] : []
  }
  if (PERSON_TYPES.has(p.type)) return (Array.isArray(v) ? v : []).map((id) => ({ k: 'u:' + id, label: personName(id), color: personColor(id), ord: null })) // 사람마다
  if (hasOptions(p)) {
    return (Array.isArray(v) ? v : v ? [v] : []).map((id) => { const i = p.options.findIndex((o) => o.id === id), o = p.options[i]; return o ? { k: 'o:' + id, label: o.name || ' ', color: o.color, ord: i } : null }).filter(Boolean)
  }
  if (p.type === 'relation') return relRows(row, p).map((r) => ({ k: 'r:' + r.id, label: r.title || tt('제목 없음'), ord: null })) // 관계형: 이어진 행마다
  if (p.type === 'files') return fileList(row, p).map((f) => ({ k: 'f:' + f.name, label: f.name, ord: null }))
  if (p.type === 'button') return []
  if (opKind(p) === 'date') { const d = dateOf(row, p); return d ? [dateBucket(d, unit, ws)] : [] }
  if (effType(p) === 'checkbox') return [v ? { k: 'b:1', label: tt('체크됨'), ord: 0 } : { k: 'b:0', label: tt('체크 안 됨'), ord: 1 }]
  if (opKind(p) === 'number') { const n = Number(v); return v === '' || v == null || !Number.isFinite(n) ? [] : [{ k: 'n:' + n, label: valText(row, p) || String(n), ord: n }] }
  const t = valText(row, p)
  return t ? [{ k: 't:' + t, label: t, ord: null }] : []
}
function chartAgg(vals, n, agg, count) {
  if (count) return n
  if (!vals.length) return null
  if (agg === 'avg') return vals.reduce((a, b) => a + b, 0) / vals.length
  if (agg === 'min') return Math.min(...vals)
  if (agg === 'max') return Math.max(...vals)
  return vals.reduce((a, b) => a + b, 0)
}
/** 보기의 행 → { cats: [{k,label,color,total,rows,cells: Map(계열 k → {v, rows})}], series: [{k,label,color}], … } */
function chartData(dbp, rows, c) {
  const xp = propById(dbp, c.x), yp = c.y === 'count' ? null : propById(dbp, c.y), gp = c.group && c.kind !== 'donut' ? propById(dbp, c.group) : null
  const count = !yp, additive = count || c.agg === 'sum'
  const yLabel = count ? tt('개수') : tt('{prop} {agg}', { prop: yp.name, agg: CHART_AGGS[c.agg] })
  const cats = new Map(), series = new Map()
  let seq = 0
  for (const row of rows) {
    let n = 1
    if (yp) { const raw = propVal(row, yp); n = typeof raw === 'number' ? raw : parseNum(valText(row, yp), yp.format); if (n == null || !Number.isFinite(n)) continue }
    let xs = chartKeys(row, xp, c.xUnit, !!c.byGroup, c.weekStart)
    if (!xs.length) { if (c.omitEmpty) continue; xs = [{ k: '', label: tt('{prop} 없음', { prop: xp.name }), ord: null, empty: true }] }
    let ss = gp ? chartKeys(row, gp, c.xUnit, !!c.byGroup, c.weekStart) : [{ k: '', label: yLabel, ord: 0 }]
    if (!ss.length) ss = [{ k: '', label: tt('{prop} 없음', { prop: gp.name }), ord: null, empty: true }]
    for (const x of xs) {
      let cat = cats.get(x.k)
      if (!cat) { cat = { ...x, seq: seq++, cells: new Map(), rows: [], vals: [] }; cats.set(x.k, cat) }
      cat.rows.push(row); cat.vals.push(n)
      for (const s of ss) {
        if (!series.has(s.k)) series.set(s.k, { ...s, seq: seq++, vals: [], n: 0 })
        const sr = series.get(s.k); sr.vals.push(n); sr.n++
        let cell = cat.cells.get(s.k)
        if (!cell) { cell = { rows: [], vals: [] }; cat.cells.set(s.k, cell) }
        cell.rows.push(row); cell.vals.push(n)
      }
    }
  }
  const natural = (a, b) => (a.empty ? 1 : 0) - (b.empty ? 1 : 0) || (a.ord != null && b.ord != null ? cmpKeys(a.ord, b.ord, false) : 0) || a.seq - b.seq
  let ser = Array.from(series.values()).sort(natural)
  for (const s of ser) s.total = chartAgg(s.vals, s.n, c.agg, count)
  // 계열이 너무 많으면 값이 작은 것부터 "기타"로 접는다
  let other = null
  if (ser.length > CHART_MAX_SERIES) {
    const keep = new Set(ser.slice().sort((a, b) => Math.abs(b.total || 0) - Math.abs(a.total || 0)).slice(0, CHART_MAX_SERIES - 1).map((s) => s.k))
    other = { k: '~other', label: tt('기타'), other: true }
    const folded = new Set(ser.filter((s) => !keep.has(s.k)).map((s) => s.k))
    ser = [...ser.filter((s) => keep.has(s.k)), other]
    for (const cat of cats.values()) {
      const merged = { rows: [], vals: [] }
      for (const [k, cell] of Array.from(cat.cells)) if (folded.has(k)) { merged.rows.push(...cell.rows); merged.vals.push(...cell.vals); cat.cells.delete(k) }
      if (merged.rows.length) { merged.rows = Array.from(new Set(merged.rows)); cat.cells.set(other.k, merged) }
    }
  }
  let list = Array.from(cats.values())
  for (const cat of list) {
    for (const cell of cat.cells.values()) cell.v = chartAgg(cell.vals, cell.rows.length, c.agg, count)
    cat.rows = Array.from(new Set(cat.rows))
    // 묶음이 있을 때 한 행이 여러 계열에 들어가면(다중 선택) 쌓은 높이는 칸들의 합이다
    cat.total = gp && additive ? Array.from(cat.cells.values()).reduce((a, x) => a + (x.v || 0), 0) : chartAgg(cat.vals, cat.rows.length, c.agg, count)
  }
  const byName = (a, b) => cmpText(a.label, b.label)
  list.sort({ value_desc: (a, b) => (b.total || 0) - (a.total || 0) || natural(a, b), value_asc: (a, b) => (a.total || 0) - (b.total || 0) || natural(a, b), name_asc: byName, name_desc: (a, b) => byName(b, a) }[c.sort] || natural)
  // 도넛: 조각이 8개를 넘으면 작은 것부터 "기타"
  if (c.kind === 'donut') {
    list = list.filter((x) => x.total > 0)
    if (list.length > CHART_MAX_SERIES) {
      const keep = new Set(list.slice().sort((a, b) => b.total - a.total).slice(0, CHART_MAX_SERIES - 1))
      const rest = list.filter((x) => !keep.has(x))
      const o = { k: '~other', label: tt('기타'), other: true, rows: Array.from(new Set(rest.flatMap((x) => x.rows))), cells: new Map() }
      o.total = additive ? rest.reduce((a, x) => a + x.total, 0) : chartAgg(rest.flatMap((x) => x.vals), o.rows.length, c.agg, count)
      list = [...list.filter((x) => keep.has(x)), o]
    }
  }
  const fmt = (v) => (v == null ? '' : count ? String(v) : fmtNumber(Math.round(v * 100) / 100, yp.format))
  // 색: 계열이 하나면 묶음(X)마다 옵션 색을 쓸 수 있다
  const mono = COLOR_NAMES.includes(c.palette) ? c.palette : ''
  const optColored = (items) => c.palette === 'auto' && items.some((x) => x.color && x.color !== 'default')
  const paint = (items) => {
    const useOpt = optColored(items)
    items.forEach((it, i) => {
      if (it.other) it.fill = 'var(--t-gray)'
      else if (mono) it.fill = items.length <= 1 ? `var(--t-${mono})` : `color-mix(in srgb,var(--t-${mono}) ${Math.round(100 - i * (60 / (items.length - 1)))}%,var(--bg))`
      else if (useOpt) it.fill = it.color && it.color !== 'default' ? `var(--t-${it.color})` : 'var(--t-gray)'
      else it.fill = `var(--ch-${(i % CHART_MAX_SERIES) + 1})`
    })
  }
  const multi = !!gp
  if (multi) paint(ser)
  else {
    ser[0] && (ser[0].fill = mono ? `var(--t-${mono})` : 'var(--ch-1)')
    if (c.kind === 'donut') paint(list)
    else if (optColored(list) && !mono) paint(list)
    else for (const x of list) x.fill = ser[0] ? ser[0].fill : 'var(--ch-1)'
  }
  return { cats: list, series: ser, multi, additive, count, yLabel, xName: xp.name, gName: gp ? gp.name : '', fmt }
}
// 글자 너비 어림(12px 기준): 한글·한자는 넓게
const textW = (s, fs = 12) => { let w = 0; for (const ch of String(s)) w += ch.charCodeAt(0) > 0x2e7f ? fs : fs * 0.58; return w }
function fitText(s, maxW, fs = 12) {
  s = String(s)
  if (textW(s, fs) <= maxW) return s
  let out = ''
  for (const ch of s) { if (textW(out + ch + '…', fs) > maxW) break; out += ch }
  return out + '…'
}
function niceTicks(min, max, n = 5) {
  if (min === max) { if (max === 0) max = 1; else if (max > 0) min = 0; else max = 0 }
  const span = max - min, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, out = []
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v / step) * step)
  return out.map((v) => +v.toPrecision(12))
}
const tickText = (v) => (Math.abs(v) >= 10000 ? v.toLocaleString(UI_LOCALE, { notation: 'compact', maximumFractionDigits: 1 }) : v.toLocaleString(UI_LOCALE, { maximumFractionDigits: 2 }))
/** 한쪽 끝(값 쪽)만 둥근 막대. dir: 값이 뻗는 방향 */
function barPath(x, y, w, hh, r, dir) {
  r = Math.max(0, Math.min(r, w / 2, hh / 2))
  if (!r) return `M${x},${y}h${w}v${hh}h${-w}z`
  if (dir === 'up') return `M${x},${y + hh}V${y + r}q0,${-r} ${r},${-r}H${x + w - r}q${r},0 ${r},${r}V${y + hh}z`
  if (dir === 'down') return `M${x},${y}V${y + hh - r}q0,${r} ${r},${r}H${x + w - r}q${r},0 ${r},${-r}V${y}z`
  if (dir === 'right') return `M${x},${y}H${x + w - r}q${r},0 ${r},${r}V${y + hh - r}q0,${r} ${-r},${r}H${x}z`
  return `M${x + w},${y}H${x + r}q${-r},0 ${-r},${r}V${y + hh - r}q0,${r} ${r},${r}H${x + w}z`
}
// 툴팁(하나를 돌려 쓴다)
let chTip = null
function showChartTip(e, info) {
  if (!chTip) { chTip = h('div', { class: 'ch-tip', role: 'tooltip' }); document.body.append(chTip) }
  chTip.replaceChildren(h('div', { class: 'tt' }, info.title),
    ...info.lines.map((l) => h('div', { class: 'tl' + (l.on ? ' on' : '') }, h('i', { style: `background:${l.fill}` }), h('span', { class: 'tn' }, l.label), h('b', null, l.value))),
    info.rows && info.rows.length ? h('div', { class: 'th' }, tt('눌러서 행 보기')) : null)
  const r = chTip.getBoundingClientRect()
  let x = e.clientX + 14, y = e.clientY + 14
  if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 10
  if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 10
  chTip.style.left = Math.max(4, x) + 'px'; chTip.style.top = Math.max(4, y) + 'px'
}
function hideChartTip() { if (chTip) { chTip.remove(); chTip = null } }
document.addEventListener('pointermove', (e) => { if (chTip && !(e.target.closest && e.target.closest('.ch-mark'))) hideChartTip() })
document.addEventListener('pointerdown', hideChartTip, true)
/** 막대·점·조각: 호버 툴팁, 누르면(Enter) 해당 행 목록 */
function bindMark(el, info) {
  el.classList.add('ch-mark')
  el.setAttribute('tabindex', '0')
  el.setAttribute('role', 'button')
  el.setAttribute('aria-label', `${info.title}: ${info.lines.filter((l) => l.on || info.lines.length === 1).map((l) => `${l.label} ${l.value}`).join(', ')}`)
  el.addEventListener('pointermove', (e) => showChartTip(e, info))
  el.addEventListener('pointerleave', hideChartTip)
  const open = () => { hideChartTip(); openRowsPop(el, info.popTitle || info.title, info.rows.map((r) => r.id)) }
  el.addEventListener('click', open)
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() } })
  return el
}
function openRowsPop(anchor, title, rowIds) {
  const root = anchor.closest && anchor.closest('.db'), src = root ? { dbId: root.dataset.db, viewId: root.dataset.view || '' } : null // 보기의 "열기 방식"을 따른다
  openPop(anchor, () => {
    const rows = rowIds.map((id) => pageById(id)).filter(Boolean)
    const box = h('div', { class: 'rpop' }, h('div', { class: 'sec' }, tt('{title} · {n}개', { title, n: rows.length })))
    for (const r of rows.slice(0, 200)) { const b = popBtn([h('span', { class: 'pi' }, pageIcon(r)), ' ', r.title || h('span', { class: 'faint' }, tt('제목 없음'))], () => { closePop(); openRow(r.id, src) }, 'wide rowlink'); b.dataset.row = r.id; box.append(b) }
    if (rows.length > 200) box.append(h('div', { class: 'faint pad' }, tt('외 {n}개', { n: rows.length - 200 })))
    if (!rows.length) box.append(h('div', { class: 'faint pad' }, tt('행이 없습니다')))
    return box
  }, { focus: '.rowlink' })
}
function markInfo(d, cat, onKey) {
  const lines = d.multi ? d.series.filter((s) => cat.cells.has(s.k)).map((s) => ({ fill: s.fill, label: s.label, value: d.fmt(cat.cells.get(s.k).v), on: s.k === onKey }))
    : [{ fill: cat.fill, label: d.yLabel, value: d.fmt(cat.total), on: true }]
  if (d.multi && d.additive && lines.length > 1) lines.push({ fill: 'transparent', label: tt('합계', null, 'total'), value: d.fmt(cat.total) })
  const cell = d.multi && onKey != null ? cat.cells.get(onKey) : null, s = cell && d.series.find((x) => x.k === onKey)
  return { title: cat.label, lines, rows: cell ? cell.rows : cat.rows, popTitle: s ? `${cat.label} · ${s.label}` : cat.label }
}
/** 세로 막대 · 선 */
function drawCartesian(c, d, w, H) {
  const n = d.cats.length, line = c.kind === 'line', stacked = d.multi && !line
  let lo = 0, hi = 0
  for (const cat of d.cats) {
    if (stacked) { let p = 0, q = 0; for (const cell of cat.cells.values()) { if (cell.v >= 0) p += cell.v; else q += cell.v } hi = Math.max(hi, p); lo = Math.min(lo, q) }
    else if (d.multi) for (const cell of cat.cells.values()) { hi = Math.max(hi, cell.v || 0); lo = Math.min(lo, cell.v || 0) }
    else { hi = Math.max(hi, cat.total || 0); lo = Math.min(lo, cat.total || 0) }
  }
  const ticks = niceTicks(lo, hi, H < 280 ? 4 : 5)
  lo = ticks[0]; hi = ticks[ticks.length - 1]
  const mL = Math.ceil(Math.max(...ticks.map((t) => textW(tickText(t), 11)))) + 12, mR = 14, mT = 22
  const minBand = line ? 26 : 18
  const W = Math.max(w, mL + mR + n * minBand), band = (W - mL - mR) / n
  const maxLab = Math.max(...d.cats.map((x) => textW(x.label, 11)))
  const rot = maxLab > band - 6
  const mB = rot ? Math.min(84, Math.ceil(maxLab * 0.66) + 18) : 26
  const pH = H - mT - mB, y = (v) => mT + (hi - v) / (hi - lo) * pH, y0 = y(0)
  const svg = sv('svg', { class: 'ch-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': tt('{x}별 {y} {kind} 차트', { x: d.xName, y: d.yLabel, kind: CHART_KINDS[c.kind].label }) })
  const g = sv('g', { class: 'ch-axis' })
  for (const t of ticks) {
    if (c.grid && t !== 0) g.append(sv('line', { class: 'ch-grid', x1: mL, x2: W - mR, y1: y(t), y2: y(t) }))
    g.append(sv('text', { class: 'ch-tick', x: mL - 6, y: y(t) + 4, 'text-anchor': 'end' }, tickText(t)))
  }
  g.append(sv('line', { class: 'ch-base', x1: mL, x2: W - mR, y1: y0, y2: y0 }))
  const step = Math.max(1, Math.ceil((rot ? 16 : Math.min(maxLab + 8, 60)) / band))
  d.cats.forEach((cat, i) => {
    if (i % step) return
    const cx = mL + band * (i + 0.5), ty = H - mB + 16
    g.append(rot ? sv('text', { class: 'ch-tick', x: cx, y: ty - 4, 'text-anchor': 'end', transform: `rotate(-40 ${cx} ${ty - 4})` }, fitText(cat.label, (mB - 14) / 0.66, 11), sv('title', null, cat.label))
      : sv('text', { class: 'ch-tick', x: cx, y: ty, 'text-anchor': 'middle' }, fitText(cat.label, band * step - 4, 11)))
  })
  svg.append(g)
  const showVals = c.values && (d.additive || !stacked)
  const valOk = (t) => textW(t, 11) <= band - 2
  if (line) {
    for (const s of d.series) {
      const pts = d.cats.map((cat, i) => {
        const cell = d.multi ? cat.cells.get(s.k) : { v: cat.total }
        const v = cell && cell.v != null ? cell.v : d.additive ? 0 : null
        return v == null ? null : { x: mL + band * (i + 0.5), y: y(v), v, cat, has: !!cell }
      })
      let path = '', pen = false
      for (const p of pts) { if (!p) { pen = false; continue } path += `${pen ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`; pen = true }
      const fill = d.multi ? s.fill : (d.series[0] || {}).fill
      svg.append(sv('path', { class: 'ch-line', d: path, style: `stroke:${fill}` }))
      for (const p of pts) {
        if (!p) continue
        const dot = sv('g', null, sv('circle', { class: 'ch-hit', cx: p.x, cy: p.y, r: Math.min(14, Math.max(8, band / 2)) }), sv('circle', { class: 'ch-dot', cx: p.x, cy: p.y, r: 4, style: `fill:${fill}` }))
        svg.append(bindMark(dot, markInfo(d, p.cat, d.multi ? (p.has ? s.k : null) : null)))
        if (showVals && !d.multi) { const t = d.fmt(p.v); if (valOk(t)) svg.append(sv('text', { class: 'ch-val', x: p.x, y: p.y - 9, 'text-anchor': 'middle' }, t)) }
      }
    }
    return svg
  }
  const bw = Math.max(4, Math.min(band * 0.68, 56))
  d.cats.forEach((cat, i) => {
    const x = mL + band * i + (band - bw) / 2
    if (!d.multi) {
      const v = cat.total || 0, top = Math.min(y(v), y0), hh = Math.max(Math.abs(y(v) - y0), v ? 1.5 : 0)
      const gEl = sv('g', null, sv('rect', { class: 'ch-hit', x: mL + band * i, y: mT, width: band, height: pH }), sv('path', { class: 'ch-bar', d: barPath(x, top, bw, hh, 4, v >= 0 ? 'up' : 'down'), style: `fill:${cat.fill}` }))
      svg.append(bindMark(gEl, markInfo(d, cat, null)))
      if (showVals) { const t = d.fmt(cat.total); if (valOk(t)) svg.append(sv('text', { class: 'ch-val', x: x + bw / 2, y: v >= 0 ? top - 5 : top + hh + 13, 'text-anchor': 'middle' }, t)) }
      return
    }
    let p = 0, q = 0
    const segs = d.series.filter((s) => cat.cells.has(s.k) && cat.cells.get(s.k).v).map((s) => ({ s, v: cat.cells.get(s.k).v }))
    const lastPos = segs.filter((z) => z.v > 0).pop(), lastNeg = segs.filter((z) => z.v < 0).pop()
    for (const z of segs) {
      const a = z.v > 0 ? p : q, b = a + z.v
      if (z.v > 0) p = b; else q = b
      let top = Math.min(y(a), y(b)), hh = Math.abs(y(a) - y(b))
      // 쌓은 조각 사이 2px 틈(바탕색)
      if (a !== 0 && hh > 3) { if (z.v > 0) hh -= 2; else { top += 2; hh -= 2 } }
      const end = z === lastPos || z === lastNeg
      svg.append(bindMark(sv('path', { class: 'ch-bar', d: barPath(x, top, bw, Math.max(hh, 1), end ? 4 : 0, z.v > 0 ? 'up' : 'down'), style: `fill:${z.s.fill}` }), markInfo(d, cat, z.s.k)))
    }
    if (showVals && d.additive) { const t = d.fmt(cat.total); if (valOk(t)) svg.append(sv('text', { class: 'ch-val', x: x + bw / 2, y: y(p) - 5, 'text-anchor': 'middle' }, t)) }
  })
  return svg
}
/** 가로 막대: 높이는 묶음 수에 맞춘다 */
function drawHBars(c, d, w) {
  const n = d.cats.length, rowH = 30, bh = 18
  let lo = 0, hi = 0
  for (const cat of d.cats) {
    if (d.multi) { let p = 0, q = 0; for (const cell of cat.cells.values()) { if (cell.v >= 0) p += cell.v; else q += cell.v } hi = Math.max(hi, p); lo = Math.min(lo, q) }
    else { hi = Math.max(hi, cat.total || 0); lo = Math.min(lo, cat.total || 0) }
  }
  const ticks = niceTicks(lo, hi, w < 480 ? 3 : 5)
  lo = ticks[0]; hi = ticks[ticks.length - 1]
  const showVals = c.values && (d.additive || !d.multi)
  const mL = Math.ceil(Math.min(Math.max(...d.cats.map((x) => textW(x.label))) + 12, w * 0.34, 240))
  const mR = showVals ? Math.ceil(Math.max(...d.cats.map((x) => textW(d.fmt(x.total), 11)))) + 14 : 16, mT = 6, mB = 24
  const H = mT + n * rowH + mB, pW = Math.max(40, w - mL - mR), x = (v) => mL + (v - lo) / (hi - lo) * pW, x0 = x(0)
  const svg = sv('svg', { class: 'ch-svg', width: w, height: H, viewBox: `0 0 ${w} ${H}`, role: 'img', 'aria-label': tt('{x}별 {y} 가로 막대 차트', { x: d.xName, y: d.yLabel }) })
  const g = sv('g', { class: 'ch-axis' })
  for (const t of ticks) {
    if (c.grid && t !== 0) g.append(sv('line', { class: 'ch-grid', x1: x(t), x2: x(t), y1: mT, y2: H - mB }))
    g.append(sv('text', { class: 'ch-tick', x: x(t), y: H - mB + 16, 'text-anchor': 'middle' }, tickText(t)))
  }
  g.append(sv('line', { class: 'ch-base', x1: x0, x2: x0, y1: mT, y2: H - mB }))
  svg.append(g)
  d.cats.forEach((cat, i) => {
    const top = mT + rowH * i + (rowH - bh) / 2
    svg.append(sv('text', { class: 'ch-cat', x: mL - 8, y: top + bh / 2 + 4, 'text-anchor': 'end' }, fitText(cat.label, mL - 12), sv('title', null, cat.label)))
    let endX
    if (!d.multi) {
      const v = cat.total || 0, left = Math.min(x(v), x0), ww = Math.max(Math.abs(x(v) - x0), v ? 1.5 : 0)
      const gEl = sv('g', null, sv('rect', { class: 'ch-hit', x: mL, y: mT + rowH * i, width: pW, height: rowH }), sv('path', { class: 'ch-bar', d: barPath(left, top, ww, bh, 4, v >= 0 ? 'right' : 'left'), style: `fill:${cat.fill}` }))
      svg.append(bindMark(gEl, markInfo(d, cat, null)))
      endX = Math.max(x(v), x0)
    } else {
      let p = 0, q = 0
      const segs = d.series.filter((s) => cat.cells.has(s.k) && cat.cells.get(s.k).v).map((s) => ({ s, v: cat.cells.get(s.k).v }))
      const lastPos = segs.filter((z) => z.v > 0).pop(), lastNeg = segs.filter((z) => z.v < 0).pop()
      for (const z of segs) {
        const a = z.v > 0 ? p : q, b = a + z.v
        if (z.v > 0) p = b; else q = b
        let left = Math.min(x(a), x(b)), ww = Math.abs(x(a) - x(b))
        if (a !== 0 && ww > 3) { if (z.v > 0) { left += 2; ww -= 2 } else ww -= 2 }
        const end = z === lastPos || z === lastNeg
        svg.append(bindMark(sv('path', { class: 'ch-bar', d: barPath(left, top, Math.max(ww, 1), bh, end ? 4 : 0, z.v > 0 ? 'right' : 'left'), style: `fill:${z.s.fill}` }), markInfo(d, cat, z.s.k)))
      }
      endX = x(p)
    }
    if (showVals) svg.append(sv('text', { class: 'ch-val', x: endX + 6, y: top + bh / 2 + 4 }, d.fmt(cat.total)))
  })
  return svg
}
function drawDonut(c, d, w, H) {
  const total = d.cats.reduce((a, x) => a + x.total, 0)
  const pad = c.values ? 30 : 8, R = Math.max(40, Math.min(w / 2 - (c.values ? 54 : 8), H / 2 - pad)), r = R * 0.62, cx = w / 2, cy = H / 2
  const svg = sv('svg', { class: 'ch-svg', width: w, height: H, viewBox: `0 0 ${w} ${H}`, role: 'img', 'aria-label': tt('{x}별 {y} 도넛 차트', { x: d.xName, y: d.yLabel }) })
  const pt = (rad, a) => [cx + rad * Math.sin(a), cy - rad * Math.cos(a)]
  let a0 = 0
  for (const cat of d.cats) {
    const frac = cat.total / total, a1 = a0 + frac * Math.PI * 2
    let path
    if (frac > 0.9995) path = `M${cx},${cy - R}A${R},${R} 0 1 1 ${cx - 0.01},${cy - R}ZM${cx},${cy - r}A${r},${r} 0 1 0 ${cx + 0.01},${cy - r}Z`
    else {
      const [x1, y1] = pt(R, a0), [x2, y2] = pt(R, a1), [x3, y3] = pt(r, a1), [x4, y4] = pt(r, a0), big = a1 - a0 > Math.PI ? 1 : 0
      path = `M${x1},${y1}A${R},${R} 0 ${big} 1 ${x2},${y2}L${x3},${y3}A${r},${r} 0 ${big} 0 ${x4},${y4}Z`
    }
    const pct = Math.round(frac * 1000) / 10
    const info = { title: cat.label, lines: [{ fill: cat.fill, label: d.yLabel, value: `${d.fmt(cat.total)} (${pct}%)`, on: true }], rows: cat.rows }
    svg.append(bindMark(sv('path', { class: 'ch-slice', d: path, 'fill-rule': 'evenodd', style: `fill:${cat.fill}` }), info))
    if (c.values && frac >= 0.04) {
      const mid = (a0 + a1) / 2, [lx, ly] = pt(R + 12, mid)
      svg.append(sv('text', { class: 'ch-val', x: lx, y: ly + 4, 'text-anchor': Math.sin(mid) > 0.25 ? 'start' : Math.sin(mid) < -0.25 ? 'end' : 'middle' }, `${pct}%`))
    }
    a0 = a1
  }
  if (d.additive) svg.append(sv('text', { class: 'ch-center', x: cx, y: cy + 2, 'text-anchor': 'middle' }, d.fmt(total)), sv('text', { class: 'ch-tick', x: cx, y: cy + 22, 'text-anchor': 'middle' }, d.count ? tt('전체') : d.yLabel))
  else svg.append(sv('text', { class: 'ch-tick', x: cx, y: cy + 4, 'text-anchor': 'middle' }, d.yLabel))
  return svg
}
function chartView(dbp, view, rows, edit) {
  const body = h('div', { class: 'db-body db-chart' })
  const c = chartCfg(dbp, view), d = chartData(dbp, rows, c)
  body.append(h('div', { class: 'ch-head' },
    h('span', { class: 'ch-title' }, tt('{x}별 {y}', { x: d.xName, y: d.yLabel }), d.gName ? h('span', { class: 'faint' }, ' · ' + tt('묶음: {group}', { group: d.gName })) : null),
    edit && h('button', { class: 'ch-set', type: 'button', onclick: (e) => openViewSettings(dbp.id, view.id, e.currentTarget, 'layout') }, ico(tt('⚙ 차트 설정')))))
  if (!d.cats.length) { body.append(h('div', { class: 'db-empty' }, rows.length ? tt('표시할 값이 없습니다. ⋯ 보기 설정에서 축을 확인하세요.') : tt('행이 없습니다'))); return body }
  const plot = h('div', { class: 'ch-plot k-' + c.kind })
  const H = CHART_HEIGHTS[c.height][1]
  if (c.kind !== 'hbar') plot.style.minHeight = H + 'px'
  onSized(plot, (w) => { hideChartTip(); plot.replaceChildren(c.kind === 'hbar' ? drawHBars(c, d, w) : c.kind === 'donut' ? drawDonut(c, d, w, H) : drawCartesian(c, d, w, H)) })
  body.append(plot)
  const items = c.kind === 'donut' ? d.cats : d.multi ? d.series : []
  if (c.legend && items.length) {
    const total = d.cats.reduce((a, x) => a + (x.total || 0), 0)
    body.append(h('div', { class: 'ch-legend', 'aria-label': tt('범례') }, items.map((it) => h('span', { class: 'lg' }, h('i', { style: `background:${it.fill}` }), h('span', { class: 'ln' }, it.label),
      c.kind === 'donut' ? h('span', { class: 'faint' }, ` ${d.fmt(it.total)}${total ? ` · ${Math.round(it.total / total * 1000) / 10}%` : ''}`) : null))))
  }
  body.append(h('div', { class: 'db-count' }, tt('행 {n}개', { n: rows.length }) + ' · ' + tt('묶음 {n}개', { n: d.cats.length })))
  return body
}
function chartSettings(box, dbp, view, dbId, viewId) {
  const c = chartCfg(dbp, view), props = dbp.db.props
  const set = (patch) => popCommit(() => {
    const d = dbPageOf(dbId), v = viewOf(dbId, viewId)
    if (!v) return
    v.chart = { ...chartCfg(d, v), ...patch }
    if (v.chart.weekStart !== 1) delete v.chart.weekStart // 일요일(기본)은 적지 않는다
  })
  const xp = propById(dbp, c.x)
  box.append(h('div', { class: 'sec' }, tt('차트 종류')),
    h('div', { class: 'layouts' }, Object.entries(CHART_KINDS).map(([k, x]) => h('button', { class: 'lay' + (k === c.kind ? ' on' : ''), type: 'button', dataset: { kind: k }, onmousedown: (e) => e.preventDefault(), onclick: () => set({ kind: k }) }, h('span', null, svgIcon(x.icon)), x.label))),
    h('div', { class: 'sec' }, tt('데이터')),
    setRow(c.kind === 'donut' ? tt('조각 기준') : tt('X축'), popSel(propPairs(props.filter((p) => p.type !== 'button')), c.x, (x) => set({ x }))))
  if (opKind(xp) === 'date') {
    // 새로 "주"를 고르면 이 브라우저의 주 시작 요일을 보기에 적는다(노션 차트 X축 "주별"과 같음)
    box.append(setRow(tt('날짜 단위'), popSel(Object.entries(CHART_UNITS), c.xUnit, (xUnit) => set({ xUnit, weekStart: xUnit !== 'week' ? 0 : c.xUnit === 'week' ? c.weekStart : UI_WEEK_START }))))
    if (c.xUnit === 'week') box.append(setRow(tt('시작 요일'), popSel([['0', fmtDow(0, 'long')], ['1', fmtDow(1, 'long')]], String(c.weekStart), (s) => set({ weekStart: +s }))))
  }
  if (xp.type === 'status' || (propById(dbp, c.group) || {}).type === 'status') box.append(setToggle(tt('상태 그룹으로 묶기 (할 일·진행 중·완료)'), !!c.byGroup, (byGroup) => set({ byGroup })))
  box.append(setRow(c.kind === 'donut' ? tt('값') : tt('Y축'), popSel([['count', tt('개수')], ...propPairs(props.filter((p) => opKind(p) === 'number'))], c.y, (y) => set({ y }))))
  if (c.y !== 'count') box.append(setRow(tt('계산'), popSel(Object.entries(CHART_AGGS), c.agg, (agg) => set({ agg }))))
  if (c.kind !== 'donut') box.append(setRow(tt('묶음'), popSel([['', tt('없음')], ...propPairs(props.filter((p) => p.id !== c.x && p.type !== 'button'))], c.group, (group) => set({ group }))))
  box.append(setRow(tt('정렬'), popSel(Object.entries(CHART_SORTS), c.sort, (sort) => set({ sort }))),
    setToggle(tt('빈 값 제외'), c.omitEmpty, (omitEmpty) => set({ omitEmpty })),
    h('div', { class: 'sec' }, tt('모양')),
    setRow(tt('색'), popSel([['auto', tt('자동 (옵션 색)')], ['chart', tt('차트 팔레트')], ...COLOR_NAMES.map((n) => [n, tt('{color} 단색', { color: COLOR_LABEL[n] })])], c.palette, (palette) => set({ palette }))))
  if (c.kind !== 'hbar') box.append(setRow(tt('높이'), popSel(Object.entries(CHART_HEIGHTS).map(([k, x]) => [k, x[0]]), c.height, (height) => set({ height }))))
  box.append(setToggle(tt('범례'), c.legend, (legend) => set({ legend })), setToggle(tt('값 표시'), c.values, (values) => set({ values })))
  if (c.kind !== 'donut') box.append(setToggle(tt('격자'), c.grid, (grid) => set({ grid })))
}


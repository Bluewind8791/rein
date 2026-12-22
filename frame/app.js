// The Rein frame page: run tabs, the status card and stage timeline of the
// open run, and the artifact picked from it. Data comes from /api/runs and
// is fetched again whenever /api/events says something changed.
"use strict"

const CHAIN = ["spec", "build", "review", "qa", "e2e", "land"]
const KO = { request: "요청", spec: "명세", build: "설계·구현", review: "리뷰", qa: "검증", e2e: "통합 확인", land: "반영" }
const STATUS = { run: "진행 중", ask: "질문 대기", halt: "멈춤", done: "완료", defer: "보류", drop: "버림" }
const TAB_ST = { ask: "질문", halt: "멈춤" }
// the status card crab's mood (crab.js)
const CRAB = { run: "stab", ask: "angry", halt: "scowl", done: "happy", defer: "content", drop: "content" }
const CARD = { run: "", ask: "ask", halt: "halt", done: "done", defer: "held", drop: "held" }
// what the explorer calls a stage's file, before its name
const DOC_KO = { request: "요청", "1-mockup": "목업", "1-spec": "명세", "2-plan": "설계", "2-build": "구현 diff", "5-checklist": "체크리스트", "6-land": "반영", "7-retro": "회고" }
// a run from before build has 2-plan and 3-dev files: both are build's now
const NUM_STAGE = { 1: "spec", 2: "build", 3: "build", 4: "review", 5: "qa", 6: "land", 7: "land" }
// runs opened before the numbered names kept these at the root
const LEGACY = { spec: "spec", plan: "build", dev: "build", "qa-integration": "e2e", land: "land" }
const AGENT_FILE = /^(grade|review(-\d+|-groups)?|qa|e2e|test-plan|dev-items|dev-diff|deviation|retro|land-review)$/
const GROUPS = [["active", "진행 중"], ["complete", "완료"], ["defer", "보류"], ["drop", "버림"]]
const VIEWABLE = new Set(["pdf", "png", "jpg", "jpeg", "gif", "svg", "webp", "txt", "json"])
const IMAGE = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp"])
// what the server opens on this PC (view.js OPEN)
const OPENABLE = new Set(["xlsx", "xls", "csv", "sql", "docx", "pptx"])
// run subfolders and the stage each belongs to
const SUB_STAGE = { brief: "request", handoff: "land" }
// the explorer's rows: the request the run opened on (request.md and the
// files the user gave, brief/), then the stages
const TREE = ["request", ...CHAIN]
// the location hash of the all-runs page
const RUNS_HASH = "~runs"
// the location hash of the new-request page, followed by /<project>/<id> of the request shown
const REQ_HASH = "~requests"
// the key of a run's 추가 기록 (followup/) among its artifacts: a row of the
// explorer and a page of the main view, with no file of its own
const FU_KEY = "~followup"
// the location hash of the 워크플로우 안내 page, followed by /<stage> of the stage shown
const GUIDE_HASH = "~guide"
// the location hash of the 설정 page, followed by /<part> of the part shown
const SET_HASH = "~settings"
// the 설정 page's parts, as its left list has them
const SET_PARTS = [["hub", "허브 서버"], ["catalog", "도메인 카탈로그"], ["config", "프로젝트 검증 명령"]]
// cards a group of the all-runs page shows before 더 보기
const LIST_MAX = 6

const $ = (id) => document.getElementById(id)
const esc = Md.esc
const enc = encodeURIComponent
// a run from before build was in plan or dev: build's place in the chain
const shortOf = (s) => (s === "qa-integration" ? "e2e" : s === "plan" || s === "dev" ? "build" : s)

let data = null // [{ name, runs: [run] }]
let skew = 0 // server clock minus ours
let ro = false // the hub's page: read only, and each run names its PC
let hub = null // a local page's uploader status (/api/runs hub); null without a server
// list: the all-runs page instead of a run
let sel = readHash() // { project, slug, key, view, side, list }
let lastRun = null // the run selection the all-runs page was opened from
// the all-runs page: the state and the project its cards are filtered to, and the groups shown whole
const rv = { filter: null, project: null, more: new Set() }
let sideAt = { page: null, req: null } // the PDF page and the 요구사항 row the right tab was opened for
let fav = "done"
let shown = null // { id, sig } of what the right pane shows
const openQ = new Set() // "<project>/<slug>" of runs whose open questions are unfolded
const openSum = new Set() // "<project>/<slug>" of runs whose goal, slug and reference are unfolded
let xtab = "stages" // the explorer's tab: "stages" | "files" | "repos"
let doc = null // { src, run } of the markdown on screen
let drawn = null // { run, a, src, plan } of the spec, land or retro view on screen
let ui = {} // what the person picked in the drawn view: tab, page, row, filter, why
const folded = { active: false, complete: false, defer: true, drop: true }
// 1-mockup.html is shown with its comment panel on its right; a planning
// document opens beside it only when the person asks for one. The
// explorer stays open until the person folds it into a rail.
// mockShow: the part of each screen shown.
let railFold = false
let mockShow = "after" // "before" | "after" | "both"
const isMock = (run) => !!run && sel.key === "1-mockup"

// what this browser remembers: the theme, the run tabs, the open editor tabs
// of each run and whether the comment panel is closed; storage may be blocked
const lsGet = (k) => { try { return localStorage.getItem(k) } catch { return null } }
const lsSet = (k, v) => { try { localStorage.setItem(k, v) } catch {} }
let theme = lsGet("rein.theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
document.documentElement.dataset.theme = theme
// "<project>/<slug>" -> the artifact keys open as editor tabs, in order
const etabs = (() => { try { return new Map(Object.entries(JSON.parse(lsGet("rein.etabs") || "{}"))) } catch { return new Map() } })()
// the run tabs: open, the "<project>/<slug>" of the runs open as tabs, in
// order; shut, the active runs whose tab the person closed, each with the
// status it was last seen in, so that it opens again when the run starts
// asking or halts
const rtabs = (() => {
  try {
    const j = JSON.parse(lsGet("rein.rtabs") || "{}")
    return { open: Array.isArray(j.open) ? j.open : [], shut: j.shut && typeof j.shut === "object" ? j.shut : {} }
  } catch { return { open: [], shut: {} } }
})()
const saveRtabs = () => lsSet("rein.rtabs", JSON.stringify(rtabs))
let cpOff = lsGet("rein.cpoff") === "1"

// ---------- location hash: #<project>/<slug>/<artifact>[/md][&r=<artifact on the right>] ----------
// the all-runs page: #~runs (RUNS_HASH); the new-request page: #~requests[/<project>/<id>] (REQ_HASH);
// the 워크플로우 안내 page: #~guide[/<stage>] (GUIDE_HASH)
// the 설정 page: #~settings/<part> (SET_HASH)

function readHash() {
  const de = (s) => {
    try { return decodeURIComponent(s) } catch { return "" }
  }
  const [main, r] = location.hash.slice(1).split("&r=")
  if (main === RUNS_HASH) return { project: null, slug: null, key: null, view: null, side: null, list: true }
  if (main === REQ_HASH || main.startsWith(REQ_HASH + "/")) {
    const [, rp, rid] = main.split("/").map(de)
    return { project: null, slug: null, key: null, view: null, side: null, list: false, reqs: true, rp: rp || null, rid: rid || null }
  }
  if (main === GUIDE_HASH || main.startsWith(GUIDE_HASH + "/")) {
    const gs = de(main.split("/")[1] || "")
    return { project: null, slug: null, key: null, view: null, side: null, list: false, guide: true, gs: Guide.has(gs) ? gs : null }
  }
  if (main === SET_HASH || main.startsWith(SET_HASH + "/")) {
    const part = de(main.split("/")[1] || "")
    return { project: null, slug: null, key: null, view: null, side: null, list: false, settings: true, part: SET_PARTS.some(([k]) => k === part) ? part : "hub" }
  }
  const p = main.split("/").map(de)
  return { project: p[0] || null, slug: p[1] || null, key: p[2] || null, view: p[3] === "md" || p[3] === "html" ? p[3] : null, side: r ? de(r) || null : null, list: false }
}

function writeHash() {
  if (sel.list) {
    if (location.hash !== "#" + RUNS_HASH) history.replaceState(null, "", "#" + RUNS_HASH)
    return
  }
  if (sel.reqs) {
    const h = "#" + REQ_HASH + (sel.rp && sel.rid ? "/" + [sel.rp, sel.rid].map(enc).join("/") : "")
    if (location.hash !== h) history.replaceState(null, "", h)
    return
  }
  if (sel.guide) {
    const h = "#" + GUIDE_HASH + (sel.gs ? "/" + sel.gs : "")
    if (location.hash !== h) history.replaceState(null, "", h)
    return
  }
  if (sel.settings) {
    const h = "#" + SET_HASH + "/" + sel.part
    if (location.hash !== h) history.replaceState(null, "", h)
    return
  }
  if (!sel.project || !sel.slug) return
  const h = "#" + [sel.project, sel.slug, sel.key || ""].map(enc).join("/") + (sel.view ? "/" + sel.view : "") + (sel.side ? "&r=" + enc(sel.side) : "")
  if (location.hash !== h) history.replaceState(null, "", h)
}

// ---------- formatting ----------

const pad = (n) => String(n).padStart(2, "0")

function fmtDate(t) {
  const d = new Date(t)
  if (isNaN(d)) return ""
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function fmtElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60), h = Math.floor(m / 60), d = Math.floor(h / 24)
  if (s < 60) return `${s}초째`
  if (m < 60) return `${m}분 ${s % 60}초째`
  if (h < 24) return `${h}시간 ${m % 60}분째`
  return `${d}일 ${h % 24}시간째`
}

// how long a run has been open: N일째, N시간째, N분째
function fmtAge(ms) {
  const m = Math.max(0, Math.floor(ms / 60000)), h = Math.floor(m / 60), d = Math.floor(h / 24)
  return d > 0 ? `${d}일째` : h > 0 ? `${h}시간째` : `${m}분째`
}

// how long the main session worked on a closed run
function fmtSpan(ms) {
  const m = Math.max(0, Math.floor(ms / 60000)), h = Math.floor(m / 60), d = Math.floor(h / 24)
  return d > 0 ? `${d}일 ${h % 24}시간` : h > 0 ? `${h}시간 ${m % 60}분` : `${m}분`
}

function fmtSize(n) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

// ---------- runs ----------

function artifacts(r) {
  const map = new Map()
  for (const f of r.files) {
    // the 추가 기록's files are shown on its page
    if (f.name.startsWith("followup/")) continue
    const dot = f.name.lastIndexOf(".")
    const ext = dot > 0 ? f.name.slice(dot + 1).toLowerCase() : ""
    const base = dot > 0 ? f.name.slice(0, dot) : f.name
    const slash = f.name.indexOf("/")
    if (slash > 0) {
      const sub = f.name.slice(0, slash)
      const a = { key: f.name, stage: SUB_STAGE[sub] || "other", sub, label: f.name.slice(slash + 1), mtime: f.mtime }
      // a markdown or HTML file is shown like one at the root, not downloaded
      if (ext === "md") a.md = f
      else if (ext === "html") a.html = f
      else { a.file = f; a.ext = ext }
      map.set(f.name, a)
      continue
    }
    const twin = ext === "md" || ext === "html"
    if (ext === "jsonl" || ext === "log" || ext === "json" || (twin && AGENT_FILE.test(base))) continue
    const num = /^(\d)-/.exec(f.name)
    let stage
    if (/^5-checklist\./.test(f.name)) stage = "e2e"
    else if (num) stage = NUM_STAGE[num[1]] || "other"
    else if (twin && LEGACY[base]) stage = LEGACY[base]
    else if (twin && base === "request") stage = "request"
    else stage = "other"
    const key = twin ? base : f.name
    let a = map.get(key)
    if (!a) map.set(key, (a = { key, stage, label: twin ? base : base.replace("_" + r.slug, ""), mtime: 0 }))
    if (ext === "md") a.md = f
    else if (ext === "html") a.html = f
    else { a.file = f; a.ext = ext }
    a.mtime = Math.max(a.mtime, f.mtime)
  }
  // the comments on 1-mockup.html not yet reflected
  const mock = map.get("1-mockup")
  if (mock) mock.cn = (r.comments || []).filter((c) => c && (c.status === "draft" || c.status === "sent")).length
  // the 추가 기록, on the hub's page only when there are some: it adds none
  const fus = fuRecords(r)
  if (!ro || fus.length) map.set(FU_KEY, { key: FU_KEY, stage: "followup", label: "추가 기록", fu: true, n: fus.length, wait: fus.filter(fuWaits).length, mtime: 0 })
  return [...map.values()].sort((a, b) => (a.key < b.key ? -1 : 1))
}

function decorate(project, r) {
  const status = r.state === "active" ? (r.frame && r.frame.state) || "run" : r.state === "complete" ? "done" : r.state
  const stage = shortOf(r.stage) || "spec"
  const idx = CHAIN.indexOf(stage)
  const view = r.state === "active" && r.frame && r.frame.view
  let tones
  if (view && view.stages && view.stages.length) tones = Object.fromEntries(view.stages.map((s) => [s.name, s.tone]))
  else {
    const cur = r.state === "active" ? (status === "halt" ? "bad" : "now") : "held"
    tones = Object.fromEntries(CHAIN.map((s, i) => [s, r.state === "complete" || i < idx ? "done" : i > idx ? "wait" : cur]))
  }
  const touched = Math.max(Date.parse(r.closed || r.opened) || 0, ...r.files.map((f) => f.mtime))
  return { ...r, project, status, stageShort: stage, tones, view: view || null, arts: artifacts(r), touched }
}

const allRuns = () => (data ? data.flatMap((p) => p.runs) : [])
const findRun = (project, slug) => allRuns().find((r) => r.project === project && r.slug === slug)
const activeRuns = () => allRuns().filter((r) => r.state === "active").sort((a, b) => (Date.parse(a.opened) || 0) - (Date.parse(b.opened) || 0))
const newest = (rs) => rs.slice().sort((a, b) => b.touched - a.touched)[0]
const runId = (r) => `${r.project}/${r.slug}`
const runById = () => new Map(allRuns().map((r) => [runId(r), r]))
// the requests written on this page waiting for /rein:spec, each with its project
const allRequests = () => (data ? data.flatMap((p) => p.requests.map((q) => ({ ...q, project: p.name }))) : [])
const openRuns = () => {
  const m = runById()
  return rtabs.open.map((id) => m.get(id)).filter(Boolean)
}

// bring the run tabs up to date with the runs: a run gone from the list loses
// its tab, an active run not seen before gets one, and a closed tab opens
// again when its run starts asking or halts. A run that leaves active is
// forgotten, so it gets a tab again when it is resumed. The 새 요청 page's
// tab goes when no request is left.
const WAITS = new Set(["ask", "halt"])
function syncRtabs() {
  const m = runById()
  const open = rtabs.open.filter((id) => m.has(id) || (id === REQ_HASH && (!data || allRequests().length)))
  const shut = {}
  for (const r of activeRuns()) {
    const id = runId(r)
    if (open.includes(id)) continue
    const was = rtabs.shut[id]
    if (was === undefined || (WAITS.has(r.status) && !WAITS.has(was))) open.push(id)
    else shut[id] = r.status
  }
  const next = { open, shut }
  if (JSON.stringify(next) === JSON.stringify(rtabs)) return
  rtabs.open = open
  rtabs.shut = shut
  saveRtabs()
}

// the run shown, and the 새 요청 page (its id REQ_HASH, which holds no "/") while it holds a request, has a tab
function openRtab(id) {
  if (rtabs.open.includes(id)) return
  rtabs.open.push(id)
  delete rtabs.shut[id]
  saveRtabs()
}

// close a run tab; when it is the run shown, its neighbor is shown instead,
// and the all-runs page when no tab is left
function closeRtab(id) {
  const i = rtabs.open.indexOf(id)
  if (i < 0) return
  rtabs.open.splice(i, 1)
  const r = runById().get(id)
  if (r && r.state === "active") rtabs.shut[id] = r.status
  saveRtabs()
  const shown = sel.reqs ? REQ_HASH : sel.list || sel.guide || sel.settings ? null : `${sel.project}/${sel.slug}`
  if (id !== shown) return renderTop(findRun(sel.project, sel.slug))
  // the 새 요청 tab gives way to the run it was opened from, when that still has a tab
  if (id === REQ_HASH && lastRun && rtabs.open.includes(`${lastRun.project}/${lastRun.slug}`)) {
    sel = { ...lastRun, list: false }
    return render()
  }
  const nid = rtabs.open[Math.min(i, rtabs.open.length - 1)]
  if (nid === REQ_HASH) return showReqs()
  const near = runById().get(nid)
  if (near) return pick(near.project, near.slug)
  lastRun = null
  sel = { project: null, slug: null, key: null, view: null, side: null, list: true }
  render()
}

function defaultKey(run) {
  const real = run.arts.filter((a) => !a.sub && !a.fu)
  const upto = CHAIN.indexOf(run.stageShort)
  let pool = real.filter((a) => a.stage === run.stageShort)
  if (!pool.length) pool = real.filter((a) => CHAIN.indexOf(a.stage) >= 0 && CHAIN.indexOf(a.stage) <= upto)
  if (!pool.length) pool = real
  return pool.length ? pool.reduce((a, b) => (b.mtime > a.mtime ? b : a)).key : null
}

// the run and artifact to show, from the selection or a sensible default.
function resolve() {
  let run = sel.project && sel.slug ? findRun(sel.project, sel.slug) : null
  if (!run) {
    const proj = data.find((p) => p.name === sel.project)
    const pool = proj ? proj.runs : allRuns()
    run = openRuns().find((r) => pool.includes(r)) || newest(pool) || openRuns()[0] || newest(allRuns()) || null
    if (run && run.slug !== sel.slug) sel.key = sel.side = null
  }
  if (!run) {
    sel = { project: sel.project || (data[0] && data[0].name) || null, slug: null, key: null, view: null, side: null }
    return null
  }
  sel.project = run.project
  sel.slug = run.slug
  if (!sel.key || !run.arts.some((a) => a.key === sel.key)) {
    sel.key = defaultKey(run)
    sel.view = null
  }
  if (sel.side && !run.arts.some((a) => a.key === sel.side && !a.fu)) sel.side = null
  return run
}

// ---------- rendering ----------

function setHTML(el, html) {
  if (el._html !== html) {
    el.innerHTML = html
    el._html = html
  }
}

// name is a path in the run folder: "1-spec.md", "brief/a.pdf", "agent/e2e.md"
const fileUrl = (run, name) => `/files/${[run.project, run.state, run.slug, ...name.split("/")].map(enc).join("/")}`
// what a link to a run file does: the local page has the server open the
// types it can on this PC; anything else, and every file on the hub's page,
// is downloaded
const fileAct = (name) => (!ro && OPENABLE.has(extOf(name)) ? ["data-open", "열기"] : ["download", "내려받기"])

function render() {
  // the hub's page writes nothing, so it has no requests, and no settings:
  // they are of the PC whose page it is
  if (ro && (sel.reqs || sel.settings)) sel = { project: null, slug: null, key: null, view: null, side: null, list: false }
  const list = !!sel.list
  const reqs = !!sel.reqs
  const guide = !!sel.guide
  const settings = !!sel.settings
  if (onReqs && !reqs) leaveRequest()
  onReqs = reqs
  document.querySelector(".body").hidden = list || reqs || guide || settings
  $("runs").hidden = !list
  $("reqs").hidden = !reqs
  $("guide").hidden = !guide
  $("settings").hidden = !settings
  syncRtabs()
  const run = list || reqs || guide || settings ? null : resolve()
  if (run) openRtab(runId(run))
  if (reqs && allRequests().length) openRtab(REQ_HASH)
  const active = activeRuns()
  fav = active.some((r) => r.status === "halt") ? "halt" : active.some((r) => r.status === "ask") ? "idle" : active.length ? "walk" : "done"
  document.title = run ? `${run.slug} · Rein` : list ? "작업 기록 · Rein" : reqs ? "새 요청 · Rein" : guide ? "워크플로우 안내 · Rein" : settings ? "설정 · Rein" : "Rein"
  renderTop(run)
  renderHub()
  renderStatus(run)
  if (list) {
    renderRuns()
    writeHash()
    return tick()
  }
  if (reqs) {
    renderRequests()
    writeHash()
    return tick()
  }
  if (guide) {
    Guide.render($("guide"), sel.gs)
    writeHash()
    return tick()
  }
  if (settings) {
    renderSettings()
    if (Date.now() - setAt > SET_MS) loadSettings()
    writeHash()
    return tick()
  }
  const mock = isMock(run)
  const key = mock ? `${run.project}/${run.slug}` : null
  if (cm.key !== key) {
    clearTimeout(cm.timer)
    cm = freshCm(key)
  }
  const railed = railFold
  document.querySelector(".body").classList.toggle("railed", railed)
  $("work").classList.toggle("left", mock)
  $("work").classList.toggle("nocp", mock && cpOff)
  if (run) keepTab(run)
  renderLeft(run, railed)
  renderMain(run)
  renderSide(run)
  renderPanel(run, mock)
  if (mock) {
    const a = run.arts.find((x) => x.key === "1-mockup" && x.html)
    if (a) mockScreens(run, a.html)
    sendComments(run)
    drawToggle(run)
  }
  writeHash()
  tick()
}

const ICON = {
  run: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h7"/></svg>`,
  all: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>`,
  sun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
  moon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>`,
  req: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M12 12v6M9 15h6"/></svg>`,
  flow: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="6" cy="5" r="2"/><circle cx="18" cy="19" r="2"/><path d="M8 5h7a3.5 3.5 0 0 1 0 7H9a3.5 3.5 0 0 0 0 7h7"/></svg>`,
  comment: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>`,
  gear: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>`,
  restart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>`,
}

// the explorer's icons: what kind of file a row is, and its groups
const FILE_ICON = {
  doc: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg>`,
  pic: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16"/><path d="M3 16l5-5 5 5 3-3 5 4"/></svg>`,
  sheet: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16"/><path d="M4 9h16M4 14.5h16M10 4v16"/></svg>`,
  code: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/></svg>`,
  brief: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>`,
  handoff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M4 20h16"/></svg>`,
  other: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h7l2 3h9v11H3z"/></svg>`,
}

// the run tabs, with the 새 요청 page's tab among them, and the icon rail:
// run | 새 요청 (not on the hub's page) | 작업 기록, 워크플로우 안내, the theme and
// 설정 (not on the hub's page) at its foot
let rtabOn = null // "<project>/<slug>" (or REQ_HASH) of the tab last shown as on
function renderTop(run) {
  document.querySelector(".brand").textContent = ro ? "HUB" : "REIN"
  const list = !!sel.list
  const reqs = !!sel.reqs
  const guide = !!sel.guide
  const settings = !!sel.settings
  const nreq = allRequests().length
  const btn = (attr, on, label, icon, count) => `<button type="button" ${attr} class="${on ? "on" : ""}" title="${label}" aria-label="${label}">${icon}${count ? `<span class="n">${count}</span>` : ""}</button>`
  setHTML($("arail"), btn(`data-mode="run"`, !list && !reqs && !guide && !settings, "run", ICON.run, 0) +
    (ro ? "" : btn(`data-reqs`, reqs, `새 요청 ${nreq}`, ICON.req, nreq)) +
    btn(`data-allruns`, list, `작업 기록 ${allRuns().length}`, ICON.all, allRuns().length) +
    btn(`data-guide`, guide, "워크플로우 안내", ICON.flow, 0) +
    `<button type="button" class="theme" id="theme"></button>` +
    (ro ? "" : btn(`data-settings`, settings, "설정", ICON.gear, 0)))
  const m = runById()
  setHTML($("tabs"), rtabs.open.map((id) => {
    if (id === REQ_HASH) {
      if (ro) return ""
      return `<div class="rtab${reqs ? " on" : ""}" data-rq title="새 요청 ${nreq}">${ICON.req}<span>새 요청</span>${nreq ? `<span class="st">${nreq}</span>` : ""}` +
        `<button type="button" class="x" data-rtabx="${REQ_HASH}" aria-label="새 요청 닫기">×</button></div>`
    }
    const r = m.get(id)
    if (!r) return ""
    const on = run && r.project === run.project && r.slug === run.slug ? " on" : ""
    const label = r.state === "active" ? TAB_ST[r.status] || r.stageShort : STATUS[r.status]
    return `<div class="rtab${on}" data-p="${esc(r.project)}" data-s="${esc(r.slug)}" title="${esc(r.project)} / ${esc(r.slug)} · ${STATUS[r.status]}${r.pc ? ` · ${esc(r.pc)}` : ""}">` +
      `<span class="d ${r.status}"></span><span>${esc(r.slug)}</span><span class="st ${r.status}">${r.pc ? `${esc(r.pc)} · ` : ""}${label}</span>` +
      `<button type="button" class="x" data-rtabx="${esc(runId(r))}" aria-label="${esc(r.slug)} 닫기">×</button></div>`
  }).join(""))
  // the tab shown is scrolled into sight when it changes
  const onId = run ? runId(run) : reqs ? REQ_HASH : null
  if (onId !== rtabOn) {
    rtabOn = onId
    const t = $("tabs").querySelector(".rtab.on")
    if (t) t.scrollIntoView({ block: "nearest", inline: "nearest" })
  }
  const dark = theme === "dark"
  setHTML($("theme"), dark ? ICON.sun : ICON.moon)
  $("theme").title = dark ? "라이트 모드로 전환" : "다크 모드로 전환"
  $("theme").setAttribute("aria-label", $("theme").title)
}

// the status bar: the open run's stage and time, its start, and how many runs are open
function renderStatus(run) {
  const parts = []
  if (ro) parts.push(`<span>허브 · 읽기 전용</span>`)
  if (run) {
    const st = run.stageShort
    const tone = run.status === "run" ? "now" : run.status === "done" ? "done" : run.status === "ask" || run.status === "halt" ? run.status : ""
    const from = Date.parse(run.stages[st] || run.opened)
    const live = run.state === "active" && !isNaN(from)
    parts.push(`<span class="${tone}">● ${esc(st)} ${KO[st] || ""} · ${STATUS[run.status]}</span>`)
    if (live) parts.push(`<span data-from="${from}"></span>`)
    const calls = run.view ? (run.view.pills || []).filter((p) => p.pulse).length : 0
    if (calls) parts.push(`<span>실행 중 ${calls}</span>`)
    const fw = fuRecords(run).filter(fuWaits).length
    if (fw) parts.push(`<span class="ask">추가 기록 대기 ${fw}</span>`)
    const opened = Date.parse(run.opened)
    if (!isNaN(opened)) {
      const to = Date.parse(run.closed)
      const tail = run.state === "active" ? ` · <span data-age="${opened}"></span>` : !isNaN(to) && run.work != null ? ` · 일한 시간 ${fmtSpan(run.work)}` : ""
      parts.push(`<span>시작 ${fmtDate(opened)}${tail}</span>`)
    }
  } else if (sel.list) parts.push(`<span>작업 기록 ${allRuns().length}</span>`)
  else if (sel.reqs) parts.push(`<span>새 요청 ${allRequests().length}</span>`)
  else if (sel.guide) parts.push(`<span>워크플로우 안내${sel.gs ? ` · ${sel.gs}` : ""}</span>`)
  else if (sel.settings) parts.push(`<span>설정 · ${SET_PARTS.find(([k]) => k === sel.part)[1]}</span>`)
  parts.push(`<span>진행 중 run ${activeRuns().length}</span>`)
  setHTML($("sinfo"), parts.join(""))
}

// the local page's badge of the hub server: reached, sending, or not reached
// with what waits; a red dot when runs or files disagree with the hub
function renderHub() {
  const b = $("hubst")
  b.hidden = !hub
  if (!hub) return
  const off = hub.reachable === false
  // reached, but the hub refused what waits: it is tried again at the next
  // comparison only
  const refused = !off && hub.unsent > 0 && hub.error && !hub.sending
  const text = off ? `서버에 닿지 않음, 미전송 ${hub.unsent}건` : refused ? `올리지 못함 ${hub.unsent}건` : hub.unsent > 0 ? `올리는 중 ${hub.unsent}건` : hub.reachable ? "서버 연결됨" : "서버 확인 중"
  const tip = [hub.server]
  if (hub.unsent > 0) tip.push(`미전송 파일 ${hub.unsent}건 · run ${hub.unsentRuns}개`)
  if (off) tip.push(`마지막 연결: ${hub.lastOkAt ? fmtDate(hub.lastOkAt) : "없음"}`)
  if (hub.error) tip.push(`오류: ${hub.error}`)
  for (const l of hub.lost) tip.push(`다른 PC가 가져간 run: ${l.project}/${l.runId} (${l.pc})`)
  for (const c of hub.collisions) tip.push(`이름이 겹친 run: ${c.project}/${c.runId} (${c.pc}의 다른 run)`)
  for (const c of hub.conflicts) tip.push(`충돌: ${c.kind} ${c.path || `${c.project}/${c.runId}`}`)
  const warn = hub.lost.length + hub.collisions.length + hub.conflicts.length > 0
  setHTML(b, `${warn ? `<span class="wd"></span>` : ""}${esc(text)}`)
  b.title = tip.join("\n")
  b.classList.toggle("off", off || refused)
  if (hub.reachable) b.href = hub.server
  else b.removeAttribute("href")
}

// the all-runs page (작업 기록): a card per run, grouped by state, saying what
// each run was for; with more than one project (and on the hub) each card
// names its own, and with runs in more than one project a list on the left
// filters the cards to one
function renderRuns() {
  const every = allRuns()
  const names = data.filter((p) => p.runs.length).map((p) => p.name)
  if (!names.includes(rv.project)) rv.project = null
  const runs = rv.project ? every.filter((r) => r.project === rv.project) : every
  const many = ro || data.length > 1
  const chip = (st, label, n) => `<button type="button" class="${rv.filter === st ? "on" : ""}" data-rf="${st || ""}">${label} <b>${n}</b></button>`
  const chips = chip(null, "전체", runs.length) + GROUPS.map(([st, label]) => chip(st, label, runs.filter((r) => r.state === st).length)).join("")
  const groups = GROUPS.filter(([st]) => !rv.filter || rv.filter === st).map(([st, label]) => {
    const rs = runs.filter((r) => r.state === st).sort((a, b) => b.touched - a.touched)
    // a group picked in the filter is shown open and whole
    const only = rv.filter === st
    const fold = folded[st] && !only
    const head = `<button class="rghead" type="button" data-fold="${st}" aria-expanded="${!fold}"><span class="tw">${fold ? "▸" : "▾"}</span>${label}<span class="n">${rs.length}</span></button>`
    if (fold) return `<section class="rgroup">${head}</section>`
    const shown = only || rv.more.has(st) ? rs : rs.slice(0, LIST_MAX)
    const more = rs.length > shown.length ? `<button class="rmore" type="button" data-more="${st}">${label} ${rs.length - shown.length}개 더 보기</button>` : ""
    const body = rs.length ? `<div class="rgrid">${shown.map((r) => runCard(r, many, !rv.project)).join("")}</div>${more}` : `<div class="rempty">없음</div>`
    return `<section class="rgroup">${head}${body}</section>`
  }).join("")
  const pitem = (name, label, n) => `<button type="button" class="${rv.project === name ? "on" : ""}" data-rp="${esc(name || "")}">${label}<span class="n">${n}</span></button>`
  const plist = names.length > 1 ? `<nav class="rplist"><div class="rph">프로젝트</div>${pitem(null, "모든 프로젝트", every.length)}` +
    names.map((n) => pitem(n, `<span class="nm">${esc(n)}</span>`, every.filter((r) => r.project === n).length)).join("") + `</nav>` : ""
  const sub = rv.project ? `${esc(rv.project)} 프로젝트의 run마다 무슨 작업이었는지` : "run마다 무슨 작업이었는지"
  $("runs").classList.toggle("side", !!plist)
  setHTML($("runs"), `${plist}<div class="rmain"><div class="rhead"><div><h1>작업 기록</h1><p>${sub}</p></div><div class="rfilter">${chips}</div></div>${groups}</div>`)
}

// a line of markdown as plain text: a card is one button, with no links in it
const plain = (t) => esc(String(t).replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/`+/g, ""))

// what agent/land.json says land committed: files, lines and commits
function landFacts(land) {
  const repos = land && Array.isArray(land.repos) ? land.repos : []
  const files = repos.flatMap((r) => (r && Array.isArray(r.files) ? r.files : []))
  if (!files.length) return ""
  const sum = (k) => files.reduce((n, f) => n + (f && typeof f[k] === "number" ? f[k] : 0), 0)
  const commits = (land && Array.isArray(land.result) ? land.result : []).map((x) => x && x.commit).filter((c) => typeof c === "string" && c)
  return `<span>파일 ${files.length}</span><span class="add">+${sum("add")}</span><span class="del">−${sum("del")}</span>` +
    commits.map((c) => `<span class="cm">${esc(c.slice(0, 7))}</span>`).join("")
}

// one run at a glance: its title and goal; a run in progress shows its stage
// and what it waits on, a closed one what land committed and how long it took
function runCard(r, many, named) {
  const s = r.summary || {}
  const label = r.state === "complete" ? STATUS.done : `${STATUS[r.status]} · ${r.stageShort}`
  const tag = [named ? r.project : "", r.pc || ""].filter(Boolean).map(esc).join(" · ")
  const pj = many && tag ? `<span class="pj">${tag}</span>` : ""
  const opened = Date.parse(r.opened)
  // every card keeps the line, empty without a reference, so cards stay even
  const ref = s.ref && s.ref !== "없음" ? plain(s.ref) : ""
  let mid = ""
  let facts
  let when
  if (r.state === "active") {
    const segs = CHAIN.map((st) => {
      const t = r.tones[st] || "wait"
      return `<span class="${t === "now" && r.status === "ask" ? "ask" : t}"></span>`
    }).join("")
    const from = Date.parse(r.stages[r.stageShort] || r.opened)
    mid = `<div class="rc-bar"><span class="segs">${segs}</span><span>${esc(r.stageShort)} ${KO[r.stageShort] || ""}${isNaN(from) ? "" : ` · <span data-age="${from}"></span>`}</span></div>`
    const qs = s.questions && s.questions.length ? [`미해결 질문 ${s.questions.length}`] : []
    const calls = r.view ? (r.view.pills || []).filter((p) => p.pulse).map((p) => `${esc(p.name)} 실행 중`) : []
    const as = s.assumed ? [`가정 ${s.assumed}`] : []
    facts = [...qs, ...calls, ...as].map((x) => `<span>${x}</span>`).join("")
    when = isNaN(opened) ? "" : `시작 ${fmtDate(opened)} · <span data-age="${opened}"></span>`
  } else {
    facts = landFacts(r.land)
    const to = Date.parse(r.closed)
    when = fmtDate(r.closed || r.touched) + (!isNaN(to) && r.work != null ? ` · 일한 시간 ${fmtSpan(r.work)}` : "")
  }
  // the ⋯ menu sits beside the card's button, not in it: a button holds no button
  const menu = ro ? "" : `<button class="rc-more" type="button" data-rm data-p="${esc(r.project)}" data-s="${esc(r.slug)}" aria-label="run 메뉴" title="옮기기·삭제">⋯</button>`
  return `<div class="rcw${ro ? "" : " m"}"><button class="rcard" type="button" data-p="${esc(r.project)}" data-s="${esc(r.slug)}">` +
    `<div class="rc-h"><span class="sl">${esc(r.slug)}</span>${pj}<span class="rst ${r.status}">${esc(label)}</span></div>` +
    `<div class="rc-t">${plain(s.title || r.slug)}</div>` +
    (s.goal ? `<div class="rc-g">${plain(s.goal)}</div>` : "") +
    `<div class="rc-r"><span class="k">참조</span><span class="v">${ref}</span></div>` +
    mid +
    `<div class="rc-f"><span class="fx">${facts}</span><span class="w">${when}</span></div></button>${menu}</div>`
}

// ---------- 작업 기록: move a closed run to another project, or delete it ----------
// Only a completed or dropped run with no worktree left: an active run is
// worked on, and resume finds a deferred one under its project.

let targets = [] // every project folder a run may move to (/api/runs targets)
const rop = { run: null, op: null, to: null, busy: false, err: null, btn: null }

// why the run can be neither moved nor deleted, or null when it can
function lockedWhy(r) {
  if (r.state === "active") return "진행 중인 run은 옮기거나 지울 수 없습니다. 버림이나 완료로 닫은 뒤에 하세요."
  if (r.state === "defer") return "보류 run은 옮기거나 지울 수 없습니다. 이어가기가 원래 프로젝트에서 이 run을 찾습니다. 이어가서 버림으로 닫은 뒤에 하세요."
  if (r.trees && r.trees.length) return `워크트리가 남아 있어 옮기거나 지울 수 없습니다: ${r.trees.join(", ")}`
  return null
}

const moveTargets = (r) => targets.filter((n) => n !== r.project)

function closeRunMenu() {
  $("rmenu").hidden = true
  if (rop.btn) rop.btn.classList.remove("on")
  rop.btn = null
}

function openRunMenu(btn) {
  const r = findRun(btn.dataset.p, btn.dataset.s)
  if (!r) return
  rop.run = r
  rop.btn = btn
  btn.classList.add("on")
  const why = lockedWhy(r)
  const m = $("rmenu")
  setHTML(m, `<button type="button" data-rop="move"${why || !moveTargets(r).length ? " disabled" : ""}>다른 프로젝트로 옮기기…</button>` +
    `<div class="sep"></div><button type="button" class="bad" data-rop="delete"${why ? " disabled" : ""}>삭제…</button>` +
    (why ? `<div class="why">${esc(why)}</div>` : ""))
  m.hidden = false
  const b = btn.getBoundingClientRect()
  m.style.left = Math.max(8, Math.min(b.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + "px"
  m.style.top = Math.max(8, Math.min(b.bottom + 4, innerHeight - m.offsetHeight - 8)) + "px"
}

function renderRunDialog() {
  const d = $("rdlg")
  const r = rop.run
  if (!rop.op || !r) return void (d.hidden = true)
  const box = `<div class="mrun"><div class="h"><span>${esc(r.project)} / ${esc(r.slug)}</span><span class="st">${STATUS[r.status]}</span></div>` +
    `<div class="t">${plain((r.summary && r.summary.title) || r.slug)}</div></div>`
  const err = rop.err ? `<div class="merr">${esc(rop.err)}</div>` : ""
  const hubOn = !!hub
  let body
  let go
  if (rop.op === "move") {
    const taken = (n) => { const p = data.find((x) => x.name === n); return !!p && p.runs.some((x) => x.slug === r.slug) }
    const count = (n) => { const p = data.find((x) => x.name === n); return p ? p.runs.length : 0 }
    const opts = moveTargets(r).map((n) => {
      const off = taken(n)
      const on = rop.to === n
      return `<label class="${off ? "off" : on ? "on" : ""}"><input type="radio" name="rto" value="${esc(n)}"${off ? " disabled" : ""}${on ? " checked" : ""}>` +
        `<span class="nm">${esc(n)}</span><span class="n">${off ? "같은 이름 run이 있음" : `run ${count(n)}`}</span></label>`
    }).join("")
    const to = rop.to ? esc(rop.to) : "&lt;프로젝트&gt;"
    body = `<h2>다른 프로젝트로 옮기기</h2>${box}<div class="mlab">옮길 프로젝트</div><div class="mproj">${opts}</div>` +
      `<div class="mnote">run 폴더를 통째로 옮깁니다.<br><code>~/.rein/${esc(r.project)}/${r.state}/${esc(r.slug)}</code><br>→ <code>~/.rein/${to}/${r.state}/${esc(r.slug)}</code><br>` +
      `${hubOn ? "허브 서버의 사본도 함께 옮깁니다. " : ""}저장소의 커밋·코드는 그대로 둡니다.</div>`
    go = `<button type="button" class="go" data-rgo${rop.to && !rop.busy ? "" : " disabled"}>옮기기</button>`
  } else {
    const items = [`산출물·trace·회고 등 run 폴더의 모든 파일`]
    if (hubOn) items.push("허브 서버의 사본도 지웁니다")
    if (r.retroOpen) items.push(`learn이 아직 반영하지 않은 회고 후보 ${r.retroOpen}개도 함께 지워집니다`)
    body = `<h2>run 삭제</h2>${box}<div class="mwarn">run을 지웁니다. 되돌릴 수 없습니다.<ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` +
      `<div class="mnote">저장소의 커밋·코드는 그대로 둡니다.</div>`
    go = `<button type="button" class="go bad" data-rgo${rop.busy ? " disabled" : ""}>삭제</button>`
  }
  setHTML(d, `<div class="mbox" role="dialog" aria-modal="true">${body}${err}<div class="mbtns"><button type="button" data-rno>취소</button>${go}</div></div>`)
  d.hidden = false
}

function closeRunDialog() {
  if (rop.busy) return
  rop.op = null
  $("rdlg").hidden = true
}

let toastT = 0
function toast(text) {
  const t = $("toast")
  t.textContent = text
  t.hidden = false
  clearTimeout(toastT)
  toastT = setTimeout(() => (t.hidden = true), 3000)
}

async function runOpGo() {
  const r = rop.run
  rop.busy = true
  rop.err = null
  renderRunDialog()
  try {
    const res = await fetch("/api/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: rop.op, project: r.project, state: r.state, slug: r.slug, to: rop.op === "move" ? rop.to : undefined }),
    })
    const j = await res.json().catch(() => ({}))
    rop.busy = false
    if (!res.ok) {
      rop.err = `${rop.op === "move" ? "옮기지" : "지우지"} 못했습니다${j.error ? `: ${j.error}` : ` (${res.status})`}`
      return renderRunDialog()
    }
    toast(rop.op === "move" ? `${r.slug}를 ${rop.to} 프로젝트로 옮겼습니다` : `${r.slug}를 지웠습니다`)
    closeRunDialog()
    load()
  } catch {
    rop.busy = false
    rop.err = "프레임 서버에 닿지 않습니다."
    renderRunDialog()
  }
}

$("rmenu").addEventListener("click", (e) => {
  const b = e.target.closest("[data-rop]")
  if (!b || b.disabled) return
  closeRunMenu()
  Object.assign(rop, { op: b.dataset.rop, to: null, err: null, busy: false })
  renderRunDialog()
})

$("rdlg").addEventListener("change", (e) => {
  if (e.target.name !== "rto") return
  rop.to = e.target.value
  renderRunDialog()
})

$("rdlg").addEventListener("click", (e) => {
  if (e.target === $("rdlg") || e.target.closest("[data-rno]")) return closeRunDialog()
  const g = e.target.closest("[data-rgo]")
  if (g && !g.disabled) runOpGo()
})

document.addEventListener("click", (e) => {
  if (!$("rmenu").hidden && !e.target.closest("#rmenu") && !e.target.closest("[data-rm]")) closeRunMenu()
})
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return
  closeRunMenu()
  if (!$("rdlg").hidden) closeRunDialog()
})
document.addEventListener("scroll", () => { if (!$("rmenu").hidden) closeRunMenu() }, true)

function extLabel(a) {
  if (a.fu) return "followup/"
  if (a.md && a.html) return "md·html"
  return a.html ? "html" : a.md ? "md" : a.ext || "파일"
}

const SHEET = new Set(["xlsx", "xls", "csv"])
const CODE = new Set(["sql", "js", "ts", "json", "xml", "sh", "ps1"])

function iconOf(a) {
  if (a.key === "1-mockup" || IMAGE.has(a.ext)) return FILE_ICON.pic
  if (a.key === "2-build" || CODE.has(a.ext)) return FILE_ICON.code
  return SHEET.has(a.ext) ? FILE_ICON.sheet : FILE_ICON.doc
}

// a stage's file is named in Korean first, any other by its file name
function artRow(a) {
  const ko = a.sub ? "" : DOC_KO[a.key]
  const ext = a.file ? a.ext : extLabel(a)
  const name = a.stage === "other" && !a.sub && ext ? `${a.label}.${ext}` : a.label
  return `<button class="art${a.key === sel.key ? " on" : ""}" type="button" data-key="${esc(a.key)}" title="${esc(a.key)}">${iconOf(a)}` +
    (ko ? `<span class="ko">${ko}</span>` : "") + `<span class="nm">${esc(name)}</span>` +
    (a.cn ? `<span class="cn" title="반영되지 않은 코멘트 ${a.cn}개">${a.cn}</span>` : "") + `</button>`
}

function statusCard(run) {
  const st = run.stageShort
  let what
  if (run.state === "active") {
    const from = Date.parse(run.stages[st] || run.opened)
    what = `${st} ${KO[st] || ""} · ${run.status === "run" ? "" : `${STATUS[run.status]} · `}${isNaN(from) ? "" : `<span data-from="${from}"></span>`}`
  } else if (run.state === "complete") {
    what = `완료${run.closed ? ` · ${fmtDate(run.closed)}` : ""}`
  } else {
    what = `${st}에서 ${STATUS[run.status]} · ${fmtDate(run.closed || run.touched)}`
  }
  const s = run.summary
  const title = s && s.title ? Md.inline(s.title, { href: linkHref(run) }) : esc(run.slug)
  return `<div class="scard">${Crab.svg(CRAB[run.status], 36)}` +
    `<div class="shd"><b class="rtitle"${s && s.title ? ` title="${esc(s.title)}"` : ""}>${title}</b><div class="stage ${CARD[run.status]}">${what}</div></div>` +
    `<button type="button" class="rlx fold" data-fold-rail title="탐색기 접기">«</button>${summary(run)}</div>`
}

// a link in a run file, relative to dir of the run folder ("" or "agent/")
const linkHref = (run, dir = "") => (u) => {
  if (/^([a-z][\w+.-]*:|#|\/)/i.test(u)) return u
  const k = u.indexOf("#")
  const p = k < 0 ? u : u.slice(0, k)
  let name = p
  try { name = decodeURIComponent(p) } catch {}
  return fileUrl(run, dir + name) + (k < 0 ? "" : u.slice(k))
}

// under the card's title: the goal, slug and reference, folded until the
// person opens them, and the open questions; what is missing is left out
function summary(run) {
  const s = run.summary
  if (!s) return ""
  const md = (t) => Md.inline(t, { href: linkHref(run) })
  // the title heads the card, the repositories are listed under the stage
  // tree, the start in the status bar
  // without a title the card is headed by the slug already
  const rows = []
  if (s.title) rows.push(["slug", esc(run.slug), "slug"])
  if (s.ref) rows.push(["참조", md(s.ref), ""])
  const id = `${run.project}/${run.slug}`
  let chip = ""
  if (s.questions.length) {
    const open = openQ.has(id)
    chip = `<button class="chip q" type="button" data-sumq="${esc(id)}" aria-expanded="${open}">미해결 ${s.questions.length} · 가정 ${s.assumed} ${open ? "▴" : "▾"}</button>`
    if (open) {
      const qs = s.questions.map((q) => `<span class="m">[?]</span><span>${md(q.q)}</span>` +
        q.a.map((a) => `<span class="m">→</span><span>${md(a)}</span>`).join("")).join("")
      const rest = s.assumptions.length
        ? `<span class="qh">plan의 다른 가정</span><div class="qa">${s.assumptions.map((a) => `<span class="m">·</span><span>${md(a.q)}</span><span class="m">→</span><span>${md(a.a)}</span>`).join("")}</div>`
        : ""
      chip += `<div class="qbox"><div class="qa">${qs}</div>${rest}</div>`
    }
  }
  const names = [...(s.goal ? ["목표"] : []), ...rows.map(([k]) => k)]
  const open = openSum.has(id)
  const more = names.length
    ? `<button type="button" class="smore" data-sum="${esc(id)}" aria-expanded="${open}"><span class="tw">${open ? "▾" : "▸"}</span>${names.join(" · ")}</button>`
    : ""
  const parts = [
    more,
    open && s.goal ? `<p class="goal">${md(s.goal)}</p>` : "",
    open && rows.length ? `<div class="sumrow">${rows.map(([k, v, c]) => `<span class="k">${k}</span><span${c ? ` class="${c}"` : ""}>${v}</span>`).join("")}</div>` : "",
    chip,
  ].join("")
  return parts ? `<div class="sum">${parts}</div>` : ""
}

// rail: the explorer folded to its stage marks
function renderLeft(run, rail = false) {
  if (!run) return setHTML($("left"), `<div class="empty">run이 없습니다</div>`)
  // the request is there once the run is: done, dated to its opening
  const toneOf = (s) => (s === "request" ? "done" : run.tones[s] || "wait")
  if (rail) {
    const marks = TREE.map((s, i) => {
      const tone = toneOf(s)
      const stem = i === TREE.length - 1 ? "" : `<div class="stem${tone === "done" ? " done" : ""}"></div>`
      return `<div class="rail" title="${s} · ${KO[s]}"><div class="node ${tone}">${tone === "done" ? "✓" : tone === "bad" ? "!" : ""}</div>${stem}</div>`
    }).join("")
    return setHTML($("left"), `<button type="button" class="rlx" title="타임라인 펼치기">»</button>${marks}`)
  }
  const steps = TREE.map((s) => {
    const tone = toneOf(s)
    const at = s === "request" ? run.opened : run.stages[s]
    const when = tone !== "wait" && at ? fmtDate(at) : ""
    const docs = run.arts.filter((a) => a.stage === s && !a.sub).map(artRow).join("") + (s === "request" ? fuRow(run) : "")
    return `<div class="tst ${tone}"><span class="dot"></span><div class="tbd"><div class="tnm"><span>${KO[s]}</span><span class="en">${s}</span>` +
      `<span class="when" title="${when}">${when.split(" ")[0]}</span></div>${docs}</div></div>`
  }).join("")
  // the files that are no stage's document, by where they came from
  const groups = [["brief", "받은 자료", "brief/"], ["handoff", "넘길 파일", "handoff/"], ["other", "그 밖의 파일", ""]]
    .map(([k, name, dir]) => [k, name, dir, run.arts.filter((a) => (k === "other" ? a.stage === "other" : a.sub === k))])
    .filter((g) => g[3].length)
  const files = groups.map(([k, name, dir, arts]) => `<div class="fgh">${FILE_ICON[k]}<span>${name}</span><span class="en">${dir}</span></div>${arts.map(artRow).join("")}`).join("")
  const trees = (run.summary && run.summary.trees) || []
  const repos = trees.map((t) => `<div class="repo" title="${esc([t.repo, t.base, t.branch].filter(Boolean).join(" · "))}">` +
    `<span>${esc(t.repo || "")}</span><span class="b">${esc(t.branch || t.base || "")}</span></div>`).join("")
  // a tab with nothing in it is left out
  const tabs = [["stages", "단계", 0, steps], ["files", "파일", groups.reduce((n, g) => n + g[3].length, 0), files], ["repos", "저장소", trees.length, repos]].filter((t) => t[3])
  const cur = tabs.find((t) => t[0] === xtab) || tabs[0]
  setHTML($("left"), statusCard(run) +
    `<div class="xtabs">${tabs.map(([k, name, n]) => `<button type="button" data-xtab="${k}" aria-pressed="${k === cur[0]}">${name}${n ? ` <span>${n}</span>` : ""}</button>`).join("")}</div>` +
    `<div class="xpane ${cur[0]}">${cur[3]}</div>`)
}

// the ways an artifact can be shown, its default first: the frame's own
// view of 1-spec.md, 6-land.md or 7-retro.md, the HTML, the raw markdown, the file
function viewsOf(a) {
  if (a.fu) return ["fu"]
  const out = []
  if (DRAWN[a.key] && a.md) out.push("draw")
  if (a.html) out.push("html")
  if (a.md) out.push("md")
  if (!out.length) out.push("file")
  return out
}

const VIEW_LABEL = { draw: "화면 보기", html: "HTML 보기", md: "원본 md" }

// ---------- editor tabs: the artifacts of a run kept open above the main view ----------

const tabKeys = (run) => {
  const id = `${run.project}/${run.slug}`
  const keys = (etabs.get(id) || []).filter((k) => run.arts.some((a) => a.key === k))
  etabs.set(id, keys)
  return keys
}

function saveTabs() {
  lsSet("rein.etabs", JSON.stringify(Object.fromEntries(etabs)))
}

// the artifact shown gets a tab, after the tab that was shown before it
let lastTab = null
function keepTab(run) {
  if (!sel.key) return
  const keys = tabKeys(run)
  if (!keys.includes(sel.key)) {
    const at = keys.indexOf(lastTab)
    keys.splice(at < 0 ? keys.length : at + 1, 0, sel.key)
    saveTabs()
  }
  lastTab = sel.key
}

// close the tabs keep does not hold, from the tab menu; when the one shown
// is among them, key, the tab the menu was opened on, is shown instead
function keepTabs(run, keep, key) {
  const keys = tabKeys(run)
  const left = keys.filter(keep)
  if (left.length === keys.length) return
  etabs.set(`${run.project}/${run.slug}`, left)
  saveTabs()
  if (!left.includes(sel.key)) {
    sel.key = key
    sel.view = null
  }
  render()
}

// close a tab; when it is the one shown, its neighbor is shown instead
function closeTab(run, key) {
  const keys = tabKeys(run)
  const i = keys.indexOf(key)
  if (i < 0 || keys.length < 2) return
  keys.splice(i, 1)
  saveTabs()
  if (sel.key === key) {
    sel.key = keys[Math.min(i, keys.length - 1)]
    sel.view = null
  }
  render()
}

function crumb(run, a, view) {
  const keys = tabKeys(run)
  const many = keys.length > 1
  const tabs = keys.map((k) => {
    const x = run.arts.find((y) => y.key === k)
    return `<div class="etab${k === sel.key ? " on" : ""}" title="${esc(k)}"><button type="button" class="nm" data-etab="${esc(k)}">${esc(x.label)}<span class="ext">${extLabel(x)}</span></button>` +
      (many ? `<button type="button" class="ex" data-etabx="${esc(k)}" aria-label="${esc(x.label)} 닫기">×</button>` : "") + `</div>`
  }).join("")
  let right = ""
  if (a && !a.fu) {
    const views = viewsOf(a)
    for (const v of views) if (v !== view) right += `<button type="button" data-view="${v === views[0] ? "" : v}">${VIEW_LABEL[v]}</button>`
    const f = view === "html" ? a.html : view === "md" || view === "draw" ? a.md : a.file
    right += `<a href="${fileUrl(run, f.name)}" target="_blank" rel="noopener">새 탭 ↗</a>`
    if (isMock(run)) {
      const n = commentsOfRun(run).length
      right = `${showSeg()}<span class="ctogw" id="ctog"></span><button type="button" class="cpt${cpOff ? "" : " on"}" data-cpt aria-pressed="${!cpOff}" title="코멘트 패널 ${cpOff ? "열기" : "닫기"}">${ICON.comment}코멘트 ${n}</button>${right}`
    }
  }
  return `<div class="mhd"><div class="etabs">${tabs}</div><span class="sp"></span><div class="macts">${right}</div></div>`
}

// ---------- 1-mockup.html: which part of each screen, and its planning document ----------

const SHOW = { before: "현재", after: "목표", both: "둘 다" }
const showSeg = () => `<span class="seg">${Object.entries(SHOW).map(([k, l]) => `<button type="button" class="${k === mockShow ? "on" : ""}" data-show="${k}">${l}</button>`).join("")}</span>`

// The server sandboxes a run's page, so the frame and the mockup talk by
// message (skills/spec/template.html's script): the frame says which part
// of each screen to show, whether a click picks an element to comment on,
// and the comments to pin; the mockup says which screen's 원본 보기 was clicked, with
// its `to-be source` (the planning document scrolls to that page), which
// element was picked, which comments found no element and which pin was
// clicked. A mockup from an older template answers none of it.
const mockFrame = () => $("main").querySelector(".pane iframe")

function toMock(msg) {
  const f = mockFrame()
  try { if (f) f.contentWindow.postMessage(msg, "*") } catch {}
}

function dressMock() {
  const run = findRun(sel.project, sel.slug)
  toMock({ rein: "show", show: mockShow })
  toMock({ rein: "comment-mode", on: cm.mode && canComment(run) })
  sendComments(run, true)
  // a mockup that answers the comments is one of this template
  clearTimeout(cm.timer)
  if (cm.old !== false) {
    const key = cm.key
    cm.timer = setTimeout(() => {
      if (cm.key !== key || cm.old !== null) return
      cm.old = true
      cm.mode = false
      renderPanel(findRun(sel.project, sel.slug))
      drawToggle(findRun(sel.project, sel.slug))
    }, 2000)
  }
}

addEventListener("message", (e) => {
  const f = mockFrame()
  const run = findRun(sel.project, sel.slug)
  const m = e.data
  if (!f || e.source !== f.contentWindow || !isMock(run) || !m) return
  if (m.rein === "screen") jumpBrief(run, String(m.source || ""))
  else if (m.rein === "anchors") {
    cm.old = false
    cm.missing = new Set(Array.isArray(m.missing) ? m.missing : [])
    renderPanel(run)
    drawToggle(run)
  } else if (m.rein === "pick" && canComment(run) && typeof m.screen === "string" && m.screen) {
    cm.pick = { screen: m.screen, el: typeof m.el === "string" && m.el ? m.el : null }
    cm.edit = null
    cm.text = ""
    cm.err = null
    openPanel()
    renderPanel(run)
    const t = $("cpanel").querySelector("[data-cin]")
    if (t) {
      t.scrollIntoView({ block: "nearest" })
      t.focus()
    }
  } else if (m.rein === "pin" && Number.isInteger(m.n)) {
    cm.on = m.n
    openPanel()
    renderPanel(run)
    const c = $("cpanel").querySelector(`.ccard[data-cn="${m.n}"]`)
    if (c) c.scrollIntoView({ block: "nearest" })
  }
})

// a new comment or a pin picked in the mockup opens the panel the person closed
function openPanel() {
  if (!cpOff) return
  cpOff = false
  lsSet("rein.cpoff", "0")
  render()
}

// the planning document a `to-be source` names, opened at its page
function jumpBrief(run, source) {
  const src = sourceOf(source)
  const doc = src && briefDocs(run).find((x) => x.id === src.file || x.show.name === src.file)
  if (doc) openSide(doc.id, doc.ext === "pdf" ? src.page : null)
  return !!doc
}

// a `to-be source:` value, `brief/<file> (<page>)`: the file, relative to the
// run folder, and the page (its number before 쪽, else its first number)
function sourceOf(text) {
  const m = /^\s*(.+?)\s*(?:\((.*)\))?\s*$/s.exec(text)
  if (!m || !m[1]) return null
  const p = m[2] ? /(\d+)\s*쪽/.exec(m[2]) || /(\d+)/.exec(m[2]) : null
  return { file: m[1], page: p ? Number(p[1]) : null }
}

// ---------- 1-mockup.html: the person's comments (agent/comments.json) ----------

// The panel right of the mockup. Comments are added only while the run is
// active in spec, and never on the hub's page; the hook hands the drafts to
// the agent at the next prompt, and the agent marks them done or declined.
const CST = { draft: "보내기 전", sent: "보냄", done: "반영됨", declined: "반영 안 함" }
const canComment = (run) => !!run && run.state === "active" && run.stageShort === "spec" && !ro

// key: the run shown; mode: a click on the mockup picks an element; pick:
// { screen, el } being written; edit: the n of the draft being changed; text:
// what the input holds; on: the selected card; missing: the n of comments
// whose element the mockup lacks; old: null until the mockup answers, true
// when it never does; sent: what the mockup was last given; srcs: the
// mockup's screens, id -> { name, source }; basis: the n of the draft whose
// basis box is being picked on the planning document; flash: the n of the
// box to scroll to and flash once it is drawn
const freshCm = (key) => ({ key, mode: false, pick: null, edit: null, text: "", on: null, missing: new Set(), old: null, err: null, busy: false, sent: null, srcs: null, timer: null, basis: null, flash: null })

let cm = freshCm(null)

const commentsOfRun = (run) => (run.comments || []).filter((c) => c && Number.isInteger(c.n) && typeof c.screen === "string").sort((a, b) => a.n - b.n)

// the 코멘트 toggle beside 현재|목표|둘 다, once the mockup answered
function drawToggle(run) {
  const w = $("ctog")
  if (!w) return
  const show = canComment(run) && cm.old === false
  setHTML(w, show ? `<span class="seg"><button type="button" class="${cm.mode ? "on" : ""}" data-cmode title="켜면 목업의 요소를 눌러 코멘트를 답니다 (C)">코멘트</button></span>` : "")
}

function setMode(run, on) {
  cm.mode = on
  toMock({ rein: "comment-mode", on })
  drawToggle(run)
}

function sendComments(run, force = false) {
  const items = commentsOfRun(run).map((c) => ({ n: c.n, screen: c.screen, el: c.el ?? null, status: c.status }))
  const sig = JSON.stringify(items)
  if (!force && sig === cm.sent) return
  cm.sent = sig
  toMock({ rein: "comments", items })
}

// the screens of 1-mockup.html, read from the file: each one's name and
// `to-be source`, which the cards show
async function mockScreens(run, file) {
  const sig = `${run.project}/${run.slug}/${file.mtime}:${file.size}`
  if (cm.srcs && cm.srcs.sig === sig) return
  const mine = (cm.srcs = { sig, map: {} })
  let text
  try {
    text = await (await fetch(fileUrl(run, file.name), { cache: "no-store" })).text()
  } catch {
    return
  }
  if (cm.srcs !== mine) return
  const d = new DOMParser().parseFromString(text, "text/html")
  for (const sec of d.querySelectorAll("section.screen[id]")) {
    // the name is the h2's own text: its #id and pins are in elements
    const h = sec.querySelector(":scope > h2")
    const name = h ? [...h.childNodes].filter((x) => x.nodeType === 3).map((x) => x.textContent).join("").trim() : ""
    const walk = d.createTreeWalker(sec, NodeFilter.SHOW_COMMENT)
    let n, source = ""
    while ((n = walk.nextNode())) {
      const m = /^\s*to-be source:\s*([\s\S]*?)\s*$/.exec(n.nodeValue)
      if (m) { source = m[1]; break }
    }
    mine.map[sec.id] = { name, source }
  }
  renderPanel(findRun(sel.project, sel.slug))
}

// while the IME composes a syllable in the comment input, the panel is not
// drawn again: a new textarea would end the composition and split 안 into ㅇㅏㄴ
let composing = false
let redraw = false

function renderPanel(run, mock = isMock(run)) {
  if (composing) {
    redraw = true
    return
  }
  const p = $("cpanel")
  p.hidden = !mock || cpOff
  if (!mock) return setHTML(p, "")
  const can = canComment(run)
  const canBasis = can && briefDocs(run).some(boxable)
  pickingBasis(run)
  const list = commentsOfRun(run)
  const drafts = list.filter((c) => c.status === "draft").length
  const open = list.filter((c) => c.status === "draft" || c.status === "sent").length
  const where = (screen, el) => {
    const s = cm.srcs && cm.srcs.map[screen]
    return `<span class="cwh" title="#${esc(screen)}${el ? ` · ${esc(el)}` : ""}"><span class="sc">${esc((s && s.name) || "#" + screen)}</span><span class="el">${el ? esc(el) : "화면 전체"}</span></span>`
  }
  const input = (save) => `<textarea class="cin" rows="3" placeholder="코멘트" data-cin>${esc(cm.text)}</textarea>` +
    `<div class="cbt"><button type="button" class="pri" data-cact="${save}"${cm.busy ? " disabled" : ""}>저장</button><button type="button" data-cact="cancel">취소</button><span class="hint">Ctrl+Enter</span></div>`
  const cards = list.map((c) => {
    const st = CST[c.status] ? c.status : "other"
    const s = cm.srcs && cm.srcs.map[c.screen]
    const src = s && s.source ? sourceOf(s.source) : null
    const doc = src && briefDocs(run).find((x) => x.id === src.file || x.show.name === src.file)
    const srcHtml = !src ? ""
      : doc ? `<button type="button" class="csrc" data-csrc="${esc(s.source)}" title="기획서 열에서 보기">${esc(baseOf(doc.id))}${doc.ext === "pdf" && src.page ? ` · p.${src.page}` : ""}</button>`
      : `<span class="csrc">${esc(s.source)}</span>`
    const editing = can && cm.edit === c.n && c.status === "draft"
    // the basis box on the planning document, and setting it while a draft
    let bas = ""
    if (c.basis) bas = `<button type="button" class="cbas" data-cbas title="기획서 열에서 보기">← 기획서 ${Number.isInteger(c.basis.page) ? `p.${c.basis.page}` : esc(baseOf(c.basis.doc))}` +
      `${c.basis.quote ? ` · <q>${esc(c.basis.quote)}</q>` : " · 글자 없음"}</button>`
    let bacts = ""
    if (canBasis && c.status === "draft" && !editing) {
      bacts = cm.basis === c.n ? `<button type="button" data-cact="basis-cancel">고르는 중… (Esc 취소)</button>`
        : c.basis ? `<button type="button" data-cact="basis">다시 지정</button><button type="button" data-cact="basis-clear">근거 지우기</button>`
        : `<button type="button" data-cact="basis">기획서에서 근거 지정</button>`
    }
    let acts = ""
    if (can && !editing && c.status === "draft") acts = `<button type="button" data-cact="edit">고치기</button><button type="button" data-cact="del">지우기</button>`
    else if (can && (c.status === "done" || c.status === "declined")) acts = `<button type="button" data-cact="reopen">다시 열기</button>`
    // a reflected comment whose element went away is shown as it is
    const miss = cm.missing.has(c.n) && c.status !== "done"
    return `<div class="ccard ${st}${cm.on === c.n ? " on" : ""}" data-cn="${c.n}">` +
      `<div class="cct"><span class="cno ${st}">${c.n}</span>${where(c.screen, c.el)}<span class="cst ${st}">${esc(CST[c.status] || String(c.status))}</span></div>` +
      (miss ? `<div class="cmiss">요소 없음</div>` : "") +
      (editing ? input("save-edit") : `<div class="ctx">${esc(c.text || "")}</div>`) +
      (c.note ? `<div class="cnote"><b>Rein</b>${esc(c.note)}</div>` : "") +
      (bas || bacts ? `<div class="cbrow">${bas}<span class="sp"></span>${bacts}</div>` : "") +
      (srcHtml || acts ? `<div class="cact">${srcHtml}<span class="sp"></span>${acts}</div>` : "") + `</div>`
  }).join("")
  const pick = can && cm.pick
    ? `<div class="ccard new"><div class="cct"><span class="cno draft">+</span>${where(cm.pick.screen, cm.pick.el)}<span class="cst draft">새 코멘트</span></div>${input("save-new")}</div>`
    : ""
  let note = ""
  if (cm.old) note = `<div class="cline">이 목업은 코멘트 기능 이전 템플릿으로 그려져 핀과 코멘트 달기가 동작하지 않습니다.</div>`
  else if (!can && !ro) note = `<div class="cline">코멘트는 spec 단계에서만 답니다. 지금은 읽기 전용입니다.</div>`
  const empty = !list.length && !pick
    ? `<div class="cempty">${can && cm.old === false ? "「코멘트」를 켜고 목업의 요소를 누르면 코멘트를 답니다." : "코멘트가 없습니다."}</div>`
    : ""
  const html = `<div class="chd"><b>코멘트</b><span class="cnt">${list.length}${open ? ` · 반영 전 ${open}` : ""}</span></div>${note}` +
    `<div class="clist">${cards}${pick}${empty}</div>` +
    (cm.err ? `<div class="cerr">${esc(cm.err)}</div>` : "") +
    (can ? `<div class="cfoot">다음 입력 때 보낼 코멘트 <b>${drafts}</b>개</div>` : "")
  // the input keeps its focus and caret when the panel is drawn again
  const f = document.activeElement
  const at = f && f.matches && f.matches("#cpanel [data-cin]") ? [f.selectionStart, f.selectionEnd] : null
  const top = p.querySelector(".clist") ? p.querySelector(".clist").scrollTop : 0
  setHTML(p, html)
  if (p.querySelector(".clist")) p.querySelector(".clist").scrollTop = top
  const t = at && p.querySelector("[data-cin]")
  if (t && document.activeElement !== t) {
    t.focus()
    t.setSelectionRange(at[0], at[1])
  }
}

// one change to agent/comments.json; the run list brings the result back
async function postComment(run, body) {
  cm.busy = true
  cm.err = null
  renderPanel(run)
  let ok = false
  try {
    const res = await fetch("/api/comments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ project: run.project, runId: run.slug, ...body }),
    })
    if (res.status === 409) cm.err = "지금은 바꿀 수 없습니다. 코멘트는 spec 단계의 진행 중인 run에서만 달고 고칩니다."
    else if (!res.ok) cm.err = `저장하지 못했습니다 (${res.status})`
    ok = res.ok
  } catch {
    cm.err = "저장하지 못했습니다. 프레임 서버에 닿지 않습니다."
  }
  cm.busy = false
  // a basis box leaves the comment being written as it is
  if (ok && body.op !== "basis") {
    cm.pick = null
    cm.edit = null
    cm.text = ""
  }
  renderPanel(findRun(sel.project, sel.slug))
  if (ok) load()
}

function renderMain(run) {
  const main = $("main")
  if (!run) {
    shown = null
    return setHTML(main, `<div class="empty">아직 run이 없습니다. Claude Code에서 /rein:spec 으로 시작하세요.</div>`)
  }
  const a = run.arts.find((x) => x.key === sel.key)
  if (!a) {
    shown = null
    return setHTML(main, crumb(run, null) + `<div class="empty">아직 산출물이 없습니다.</div>`)
  }
  if (a.fu) return renderFollowup(run, a)
  const views = viewsOf(a)
  const view = views.includes(sel.view) ? sel.view : views[0]
  const file = view === "html" ? a.html : view === "md" || view === "draw" ? a.md : a.file
  const id = [run.project, run.state, run.slug, a.key, view].join("/")
  // a drawn view reads other files of the run and land.json too
  const sig = `${file.mtime}:${file.size}` + (view === "draw" ? run.files.map((f) => `|${f.name}:${f.mtime}`).join("") + JSON.stringify(run.land) : "") +
    (file.name === "5-checklist.md" ? `|e2e:${run.e2eAt}` : "")
  const url = fileUrl(run, file.name)
  if (shown && shown.id === id) {
    // the tab bar changes without the view: closed tabs, the comment panel
    const h = main.querySelector(".mhd")
    const head = crumb(run, a, view)
    if (h && h._html !== head) {
      const t = document.createElement("div")
      t.innerHTML = head
      t.firstChild._html = head
      h.replaceWith(t.firstChild)
      main._html = null
    }
    if (shown.sig === sig) return
    shown.sig = sig
    if (view === "md") return showMd(run, file, true)
    if (view === "draw") return showDraw(run, a, true)
    if (view === "html") return reloadFrame(main.querySelector("iframe"))
  }
  shown = { id, sig }
  doc = null
  drawn = null
  ui = {}
  const head = crumb(run, a, view)
  if (view === "draw") {
    setHTML(main, head + `<div class="pane draw"></div>`)
    showDraw(run, a, false)
  } else if (view === "html" || (view === "file" && VIEWABLE.has(a.ext))) {
    setHTML(main, head + `<div class="pane fr"><iframe src="${url}" title="${esc(file.name)}"></iframe></div>`)
  } else if (view === "md") {
    setHTML(main, head + `<div class="pane"><div class="doc"></div></div>`)
    showMd(run, file, false)
  } else {
    const [act, label] = fileAct(file.name)
    setHTML(main, head + `<div class="pane"><div class="doc"><div class="dl"><span class="fn">${esc(file.name)}</span>` +
      `<span class="meta">${fmtSize(file.size)} · ${fmtDate(file.mtime)}</span><a class="btn" href="${url}" ${act}>${label}</a></div></div></div>`)
  }
}

async function showMd(run, file, keep) {
  const id = shown && shown.id
  let src
  try {
    src = await (await fetch(fileUrl(run, file.name), { cache: "no-store" })).text()
  } catch {
    return
  }
  const list = file.name === "5-checklist.md"
  if (list) failed = await failedChecks(run)
  if (!shown || shown.id !== id) return
  const pane = $("main").querySelector(".pane")
  const top = pane.scrollTop
  doc = { src, run }
  const checkable = list && run.state === "active" && !ro
  const d = pane.querySelector(".doc")
  d.innerHTML = Md.render(src, { href: linkHref(run), checkable, item: list ? checkItem : null })
  if (list) dressChecklist(d)
  if (keep) pane.scrollTop = top
}

// 5-checklist.md as cards: a progress box under the title, the how-to list
// as commands, and each check as a card with 할 일 and 기대 side by side
function dressChecklist(d) {
  d.classList.add("ckdoc")
  let seenPage = false
  for (const el of d.children) {
    if (el.tagName === "H2") seenPage = true
    if (!el.matches("ul.ul")) continue
    if (!seenPage) { el.classList.add("howto"); continue }
    let cards = 0
    for (const li of el.children) {
      const head = li.querySelector(":scope > span")
      const strong = head && head.firstElementChild
      if (!strong || strong.tagName !== "STRONG" || head.firstChild !== strong) continue
      li.classList.add("ck")
      cards++
      const sub = li.querySelector(":scope > ul.ul")
      if (!sub) continue
      const items = [...sub.children]
      const lead = (x) => (x.querySelector(":scope > span") || x).textContent.trim()
      const todo = items.find((x) => /^할 일/.test(lead(x)))
      const exp = items.find((x) => /^기대/.test(lead(x)))
      if (!todo || !exp) continue
      sub.classList.add("ckgrid")
      todo.classList.add("todo")
      exp.classList.add("exp")
      let after = false
      for (const x of items) {
        if (x === todo) after = true
        else if (after && x !== exp) x.classList.add("after")
      }
      head.insertAdjacentHTML("beforeend", `<span class="ckn"></span>`)
    }
    if (cards) el.classList.add("cks")
  }
  // each page heading with what follows it, up to the next one, as one card
  for (const h of [...d.querySelectorAll(":scope > h2")]) {
    const sec = document.createElement("section")
    sec.className = "cksec"
    const body = document.createElement("div")
    body.className = "ckb"
    for (let n = h.nextElementSibling; n && !/^H[12]$|^HR$/.test(n.tagName);) {
      const next = n.nextElementSibling
      body.appendChild(n)
      n = next
    }
    h.replaceWith(sec)
    const hd = document.createElement("div")
    hd.className = "cksh"
    hd.append(h)
    hd.insertAdjacentHTML("beforeend", `<span class="ckn"></span>`)
    sec.append(hd, body)
  }
  // "통합 테스트 체크리스트 — title": the kind above the title
  const title = d.querySelector(":scope > h1")
  const top = document.createElement("div")
  top.className = "cktop"
  if (title) {
    const head = document.createElement("div")
    const t = title.textContent
    const k = t.indexOf(" — ")
    if (k > 0 && !title.children.length) {
      head.insertAdjacentHTML("beforeend", `<span class="eb">${esc(t.slice(0, k))}</span>`)
      title.textContent = t.slice(k + 3)
    }
    title.replaceWith(top)
    head.append(title)
    top.append(head)
  }
  top.insertAdjacentHTML("beforeend", `<span class="ckcount"><b></b><span></span></span>`)
  if (!title) d.prepend(top)
  top.insertAdjacentHTML("afterend", `<div class="ckseg"></div>`)
  countChecklist(d)
}

// the counts from the boxes as they are now, again after each click
function countChecklist(d) {
  const top = d && d.querySelector(".cktop")
  if (!top) return
  const count = (el) => {
    const bs = [...el.querySelectorAll("input.cb")]
    return [bs.filter((b) => b.checked).length, bs.length]
  }
  const segs = []
  for (const li of d.querySelectorAll("li.ck")) {
    const [n, all] = count(li)
    const ok = all > 0 && n === all
    li.classList.toggle("ok", ok)
    const c = li.querySelector(":scope > span > .ckn")
    if (c) c.textContent = all ? `${ok ? "✓ " : ""}${n} / ${all}` : ""
    if (all) segs.push(`<i class="${ok ? "ok" : n ? "part" : ""}"></i>`)
  }
  for (const sec of d.querySelectorAll(".cksec")) {
    const [n, all] = count(sec)
    const c = sec.querySelector(".cksh > .ckn")
    c.textContent = all ? `${n} / ${all}` : ""
    c.classList.toggle("ok", all > 0 && n === all)
  }
  const [on, all] = count(d)
  top.querySelector(".ckcount b").textContent = String(on)
  top.querySelector(".ckcount span").textContent = ` / ${all} 칸 확인`
  const seg = d.querySelector(".ckseg")
  if (seg) seg.innerHTML = segs.join("")
}

// a reload keeps the scroll position, except in a run's page or picture: the
// server sandboxes those (an origin of their own), so they reload at the top
function reloadFrame(iframe) {
  if (!iframe) return
  try {
    const w = iframe.contentWindow
    const x = w.scrollX, y = w.scrollY
    iframe.addEventListener("load", () => { try { iframe.contentWindow.scrollTo(x, y) } catch {} }, { once: true })
    w.location.reload()
  } catch {
    iframe.src = iframe.src
  }
}

// ---------- drawn views: 1-spec.md, 6-land.md and 7-retro.md ----------

// the sections of 1-spec.md the spec view shows, in this order; the others
// (완료 판정, 전제 확인, 현행 동작, 영향 범위, ...) are for the agents.
// 기획서 대조 is what 요구사항 was called before #4.
// A section without its own drawing below is shown as markdown.
const SPEC_SHOWN = ["문제", "범위", "요구사항", "기획서 대조"]

const DRAWN = { "1-spec": { draw: drawSpec }, "6-land": { draw: drawLand, plan: true }, "7-retro": { draw: drawRetro }, "agent/retro.md": { draw: drawRetro } }

async function showDraw(run, a, keep) {
  const id = shown && shown.id
  const get = async (name) => {
    const res = await fetch(fileUrl(run, name), { cache: "no-store" })
    return res.ok ? res.text() : null
  }
  let src, plan = null
  try {
    src = await get(a.md.name)
    // the design note: agent/plan.md, or 2-plan.md of a run from before build
    if (DRAWN[a.key].plan) plan = (await get("agent/plan.md")) ?? (run.files.some((f) => f.name === "2-plan.md") ? await get("2-plan.md") : null)
  } catch {
    return
  }
  if (!shown || shown.id !== id || src === null) return
  drawn = { run, a, src, plan }
  paint(keep)
}

// draw the view from what showDraw read and what the person picked
function paint(keep = true) {
  const pane = $("main").querySelector(".pane.draw")
  if (!pane || !drawn) return
  DRAWN[drawn.a.key].draw(pane, drawn, keep)
}

// "## <name>" sections of a markdown file, fenced code kept, front matter left out
function sectionsOf(src) {
  const lines = src.replace(/\r/g, "").split("\n")
  let i = 0
  if (lines[0] && lines[0].trim() === "---") {
    const end = lines.findIndex((l, k) => k > 0 && l.trim() === "---")
    if (end > 0) i = end + 1
  }
  const out = new Map()
  let cur = null
  let fence = false
  for (; i < lines.length; i++) {
    const l = lines[i]
    if (/^\s*(`{3,}|~{3,})/.test(l)) fence = !fence
    const h = !fence && /^##\s+(.*?)\s*#*\s*$/.exec(l)
    if (h) out.set(h[1], (cur = []))
    else if (!fence && /^#\s/.test(l)) cur = null
    else if (cur) cur.push(l)
  }
  return out
}

const cellsOf = (row) => row.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"))
const baseOf = (p) => p.split(/[\\/]/).filter(Boolean).pop() || p
const extOf = (n) => (n.lastIndexOf(".") > 0 ? n.slice(n.lastIndexOf(".") + 1).toLowerCase() : "")

// ----- spec -----

function drawSpec(pane, d, keep) {
  const { run, src } = d
  const secs = sectionsOf(src)
  const md = (t) => Md.render(t, { href: linkHref(run) })
  const docs = briefDocs(run)
  if (!SPEC_SHOWN.some((n) => secs.has(n))) {
    // not a spec this view can read: the old HTML if there is one, else the markdown
    if (d.a.html) pane.innerHTML = `<iframe src="${fileUrl(run, d.a.html.name)}" title="${esc(d.a.html.name)}"></iframe>`
    else pane.innerHTML = `<div class="sdoc"><div class="doc">${md(src)}</div></div>`
    return
  }
  ui.rows = []
  const body = SPEC_SHOWN.filter((n) => secs.has(n)).map((n) => {
    const lines = secs.get(n)
    if (n === "범위") return scopeSec(lines, md)
    if (n === "요구사항" || n === "기획서 대조") return briefSec(run, lines, docs, n)
    return `<h2>${esc(n)}</h2>${md(lines.join("\n"))}`
  }).join("")
  if (!pane.querySelector(".sdoc")) pane.innerHTML = `<div class="sdoc"><div class="doc"></div></div>`
  const top = pane.scrollTop
  pane.querySelector(".sdoc").firstChild.innerHTML = body
  if (keep) pane.scrollTop = top
}

// the side tab's width: dragged by the bar beside it, kept in this browser
// for the next page as a share of the whole width, so the tab narrows with
// the window; the right tab and the planning documents right of
// 1-mockup.html each keep their own.
const BRIEF_W = "rein.sideWidth"
const BRIEF_LW = "rein.leftWidth"
function dragWidth(grip) {
  const split = grip.parentElement
  const put = (f, left) => split.style.setProperty(left ? "--bwl" : "--bw", `clamp(260px, ${(f * 100).toFixed(2)}%, 100% - 320px)`)
  // w in px; returns the share it was kept as
  const set = (w, left) => {
    const all = split.clientWidth
    const f = Math.min(Math.max(w, 260), Math.max(260, all - 320)) / all
    put(f, left)
    return f
  }
  // a share below 1; a width kept in px by an older frame is dropped
  for (const [key, left] of [[BRIEF_W, false], [BRIEF_LW, true]]) {
    try { const f = Number(localStorage.getItem(key)); if (f > 0 && f < 1) put(f, left) } catch {}
  }
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault()
    grip.setPointerCapture(e.pointerId)
    split.classList.add("drag")
    const left = split.classList.contains("left")
    const w0 = split.querySelector(".sbrief").offsetWidth
    const move = (ev) => set(w0 + e.clientX - ev.clientX, left)
    const up = () => {
      grip.removeEventListener("pointermove", move)
      split.classList.remove("drag")
      try { localStorage.setItem(left ? BRIEF_LW : BRIEF_W, String(set(split.querySelector(".sbrief").offsetWidth, left))) } catch {}
    }
    grip.addEventListener("pointermove", move)
    grip.addEventListener("pointerup", up, { once: true })
    grip.addEventListener("pointercancel", up, { once: true })
  })
}

// 범위: the 대상 rows as chips, the 제외 rows on one line with their reasons folded
function scopeSec(lines, md) {
  const rows = lines.filter((l) => /^\s*\|/.test(l))
  if (rows.length < 3) return `<h2>범위</h2>${md(lines.join("\n"))}`
  const head = cellsOf(rows[0])
  const col = head.indexOf("상태") >= 0 ? head.indexOf("상태") : 1
  const name = Math.max(0, head.indexOf("구성 요소"))
  const on = [], off = [], open = []
  for (const r of rows.slice(1)) {
    if (/^\s*\|?\s*:?-{2,}/.test(r)) continue
    const c = cellsOf(r)
    const what = c[name] || "", st = c[col] || ""
    const x = /^제외\s*(?:\((.*)\))?\s*(.*)$/.exec(st)
    if (x) off.push({ what, why: (x[1] || x[2] || "").trim() })
    else if (st.includes("[?]")) open.push({ what, why: st })
    else on.push({ what, why: st.replace(/^대상\s*/, "") })
  }
  const chip = (x, cls = "") => `<span class="chip${cls}" title="${esc(x.why)}">${Md.inline(x.what, { href: (u) => u })}</span>`
  let html = `<h2>범위 <span class="cnt">대상 ${on.length} · 제외 ${off.length}${open.length ? ` · [?] ${open.length}` : ""}</span></h2>`
  if (on.length || open.length) html += `<div class="scope"><span class="lab t">대상</span>${on.map((x) => chip(x)).join("")}${open.map((x) => chip(x, " q")).join("")}</div>`
  if (off.length) {
    html += `<div class="scope"><span class="lab x">제외</span><span>${off.map((x) => esc(x.what)).join(" · ")}</span>` +
      `<button type="button" class="why" data-why>이유 ${ui.why ? "▴" : "▾"}</button></div>`
    if (ui.why) html += `<ul class="ul whys">${off.map((x) => `<li><b>${esc(x.what)}</b> — ${Md.inline(x.why || "이유 없음", { href: (u) => u })}</li>`).join("")}</ul>`
  }
  return html
}

const STATUS_WORD = /포함|변경|보류|제외|\[\?\]/
const STATUS_CLS = { 포함: "inc", 변경: "chg", 보류: "hold", 제외: "exc", "[?]": "q" }

// one row of 요구사항: "p.N <requirement> — <status>[: <detail>] [<element>]";
// the status word is looked for anywhere, as older rows put it elsewhere.
// The element, the mockup's data-id (`-`: the whole screen), is the last
// bracket of the line that is not [?].
function briefRow(line) {
  const em = /\s\[([^\]?][^\]]*)\]\s*$/.exec(line)
  const el = em ? em[1].trim() : null
  const text = em ? line.slice(0, em.index) : line
  const pm = /^p\.(\d+)\s+/.exec(text)
  const k = text.indexOf(" — ")
  const req = (k < 0 ? text : text.slice(0, k)).slice(pm ? pm[0].length : 0)
  const tail = k < 0 ? "" : text.slice(k + 3)
  const sm = STATUS_WORD.exec(tail) || STATUS_WORD.exec(text)
  const status = sm ? sm[0] : null
  const detail = sm && tail.startsWith(sm[0]) ? tail.slice(sm[0].length).replace(/^\s*[:：.,]?\s*/, "") : tail
  return { p: pm ? Number(pm[1]) : null, req, status, detail, q: text.includes("[?]"), el }
}

// 원본: `brief/a.pptx` (p.3~p.5 = 1~3쪽, p.7 = 4쪽)
function briefSrc(t) {
  const m = /^`([^`]+)`\s*(?:\((.*)\))?/.exec(t) || /^(.*?)\s*(?:\((.*)\))?\s*$/.exec(t)
  const path = m[1].trim()
  const maps = []
  for (const x of (m[2] || "").matchAll(/p\.(\d+)(?:\s*~\s*p\.(\d+))?\s*=\s*(\d+)(?:\s*~\s*\d+)?\s*쪽/g)) {
    maps.push({ a: Number(x[1]), b: Number(x[2] || x[1]), at: Number(x[3]) })
  }
  return { path, name: baseOf(path), note: m[2] || "", brief: /^brief\//.test(path) ? path.slice(6) : null, maps }
}

// the file page a printed page number is on, or null
function pageOf(src, n) {
  const m = src.maps.find((x) => n >= x.a && n <= x.b)
  return m ? m.at + n - m.a : null
}

function briefSec(run, lines, docs, title) {
  // groups: each 원본 line with the rows under it; consecutive 원본 lines
  // (older runs listed them all on top) share the rows that follow
  const groups = []
  let cur = null
  let srcLine = false
  const need = () => cur || (groups.push((cur = { srcs: [], items: [] })), cur)
  for (const l of lines) {
    if (!l.trim()) continue
    const o = /^원본\s*[:：]\s*(.*)$/.exec(l.trim())
    if (o) {
      if (cur && srcLine) cur.srcs.push(briefSrc(o[1]))
      else groups.push((cur = { srcs: [briefSrc(o[1])], items: [] }))
      srcLine = true
      continue
    }
    srcLine = false
    const h = /^#{3,6}\s+(.*)$/.exec(l)
    const r = /^[-*+]\s+(.*)$/.exec(l)
    need().items.push(h ? { head: h[1] } : r ? briefRow(r[1]) : { plain: l.trim() })
  }
  const all = groups.flatMap((g) => g.items.filter((x) => x.req !== undefined))
  const nChg = all.filter((x) => x.status === "변경").length
  const nQ = all.filter((x) => x.q).length
  const keep = (x) => !ui.filter || (ui.filter === "chg" ? x.status === "변경" : x.q)
  const ctx = { href: linkHref(run) }
  const filt = [[null, "전체", all.length], ["chg", "변경", nChg], ["q", "[?]", nQ]]
    .map(([f, label, n]) => `<button type="button" class="${(ui.filter || null) === f ? "on" : ""}" data-filter="${f || ""}">${label} <b>${n}</b></button>`).join("")
  let html = `<h2>${esc(title)} <span class="cnt">${all.length}줄</span></h2><div class="bfilter">${filt}</div>`
  for (const g of groups) {
    const rows = g.items.filter((x) => x.req !== undefined)
    // the tab of the brief/ file this group reads, when it has exactly one
    const doc = g.srcs.length === 1 && g.srcs[0].brief ? docs.find((x) => x.id === "brief/" + g.srcs[0].brief || x.show.name === "brief/" + g.srcs[0].brief) : null
    const names = g.srcs.map((s) => `<span class="nm" title="${esc(s.path)}">${esc(s.name)}</span><span class="rel">${s.note ? `(${esc(s.note)})` : ""}</span>`).join("")
    const cnt = `${rows.length}줄${rows.some((x) => x.status === "변경") ? ` · 변경 ${rows.filter((x) => x.status === "변경").length}` : ""}${rows.some((x) => x.q) ? ` · [?] ${rows.filter((x) => x.q).length}` : ""}`
    // the lines above every 원본 line come from the request itself
    const head = g.srcs.length
      ? `<${doc ? `button type="button" data-tab="${esc(doc.id)}"` : "div"} class="bgh"><span class="srcs">${names}</span><span class="cnt">${cnt}</span></${doc ? "button" : "div"}>`
      : rows.length && title === "요구사항" ? `<div class="bgh"><span class="srcs"><span class="nm">요청</span></span><span class="cnt">${cnt}</span></div>` : ""
    let body = ""
    for (const x of g.items) {
      if (x.head !== undefined) { body += `<div class="bsub">${Md.inline(x.head, ctx)}</div>`; continue }
      if (x.plain !== undefined) { body += `<div class="brow plain">${Md.inline(x.plain, ctx)}</div>`; continue }
      // a row jumps to its page of a PDF, or shows its image; numbered
      // before filtering so a picked row stays picked
      let jump = null
      if (doc && doc.ext === "pdf" && x.p !== null && pageOf(g.srcs[0], x.p) !== null) jump = { tab: doc.id, page: pageOf(g.srcs[0], x.p) }
      else if (doc && IMAGE.has(doc.ext)) jump = { tab: doc.id, page: null }
      const i = jump ? ui.rows.push({ ...jump, req: x.req }) - 1 : -1
      if (!keep(x)) continue
      const badges = (x.status ? `<span class="sb ${STATUS_CLS[x.status]}">${esc(x.status)}</span>` : "") + (x.q && x.status !== "[?]" ? `<span class="sb q">[?]</span>` : "")
      const inner = `<span class="rq">${x.p !== null ? `<span class="pn">p.${x.p}</span>` : ""}${Md.inline(x.req, ctx)}${x.el ? `<span class="el">[${esc(x.el)}]</span>` : ""}</span><span class="st">${badges}</span>` +
        (x.detail ? `<span class="dt">${Md.inline(x.detail, ctx)}</span>` : "")
      if (jump) {
        body += `<button type="button" class="brow${ui.row === i ? " on" : ""}" data-row="${i}" title="${jump.page ? `${jump.page}쪽으로` : "그림 보기"}">${inner}</button>`
      } else body += `<div class="brow">${inner}</div>`
    }
    html += `<div class="bgrp">${head}${body}</div>`
  }
  return html
}

// the documents of brief/ the right tab opens for 요구사항, by artifact
// key, oldest first: the request's own files on top, each added later
// below (the hook dates a pasted image to its paste). A .pptx stands for
// the PDF of the same name.
function briefDocs(run) {
  const files = run.files.filter((f) => f.name.startsWith("brief/"))
  const has = new Set(files.map((f) => f.name.slice(6)))
  const docs = []
  for (const f of files) {
    const name = f.name.slice(6)
    const ext = extOf(name)
    const base = ext ? name.slice(0, -ext.length - 1) : name
    if (ext === "pdf" && (has.has(base + ".pptx") || has.has(base + ".ppt"))) continue
    const twin = ext === "pptx" || ext === "ppt" ? files.find((x) => x.name === `brief/${base}.pdf`) : null
    docs.push({ id: f.name, ext: twin ? "pdf" : ext, show: twin || f, mtime: f.mtime })
  }
  return docs.sort((x, y) => x.mtime - y.mtime || x.id.localeCompare(y.id, undefined, { numeric: true }))
}

// ---------- the right tab: one artifact beside the main view ----------

function openSide(key, page = null, req = null) {
  sel.side = key
  sideAt = { page, req }
  renderSide(findRun(sel.project, sel.slug))
  writeHash()
}

function closeSide() {
  sel.side = null
  renderSide(null)
  writeHash()
  if (drawn && ui.row !== null && ui.row !== undefined) {
    ui.row = null
    paint()
  }
}

// how the right tab shows an artifact: its HTML, else its markdown, else the
// file. A .pptx shows the PDF of the same name and offers itself as a download.
function sideDoc(run, a) {
  if (a.html) return { file: a.html, how: "frame" }
  if (a.md) return { file: a.md, how: "md" }
  let ext = a.ext, file = a.file, dl = null
  if (ext === "pptx" || ext === "ppt") {
    const twin = run.files.find((x) => x.name === a.file.name.slice(0, -ext.length) + "pdf")
    if (twin) { file = twin; dl = a.file; ext = "pdf" }
  }
  const how = IMAGE.has(ext) ? "img" : ext === "pdf" || ext === "html" || ext === "htm" || VIEWABLE.has(ext) ? "frame" : "dl"
  return { file, dl, ext, how }
}

function renderSide(run) {
  const aside = $("side")
  const a = run && sel.side ? run.arts.find((x) => x.key === sel.side) : null
  $("work").classList.toggle("one", !a)
  aside.hidden = $("grip").hidden = !a
  if (!a) {
    aside._sig = null
    aside._at = null
    closeCol(aside)
    aside.innerHTML = ""
    return
  }
  const d = sideDoc(run, a)
  const docs = briefDocs(run)
  if (docs.some((x) => x.id === a.key) || d.how === "img" || d.ext === "pdf") return renderCol(run, a, d, docs, aside)
  const url = fileUrl(run, d.file.name)
  const sig = [run.project, run.state, run.slug, a.key].join("/")
  const ver = `${d.file.mtime}:${d.file.size}`
  // the viewer is rebuilt only when it shows something else; a changed file
  // is reloaded where it is scrolled to
  if (aside._sig !== sig) {
    aside._sig = sig
    aside._ver = ver
    closeCol(aside)
    let view
    if (d.how === "frame") view = `<iframe src="${url}" title="${esc(d.file.name)}"></iframe>`
    else if (d.how === "md") view = `<div class="doc"></div>`
    else {
      const [act, label] = fileAct(d.file.name)
      view = `<div class="dl"><span class="fn">${esc(d.file.name)}</span><span class="meta">${fmtSize(d.file.size)}</span><a class="btn" href="${url}" ${act}>${label}</a></div>`
    }
    aside.innerHTML = `<div class="bhead"></div><div class="bview">${view}</div><div class="bft"></div>`
    if (d.how === "md") sideMd(run, d.file, aside, sig, false)
  } else if (aside._ver !== ver) {
    aside._ver = ver
    if (d.how === "md") sideMd(run, d.file, aside, sig, true)
    else if (d.how === "frame") reloadFrame(aside.querySelector("iframe"))
  }
  const head = `<div class="bhd"><span class="fn" title="${esc(d.file.name)}">${esc(d.file.name)}</span>` +
    `<a href="${url}" target="_blank" rel="noopener">새 탭 ↗</a>${sideX()}</div>`
  setHTML(aside.querySelector(".bhead"), head + basisHint(run, false))
  sideFoot(run, aside)
}

const sideX = () => `<button type="button" class="bx" data-sidex title="${$("work").classList.contains("left") ? "기획서 닫기" : "우측 탭 닫기"}">×</button>`

// the line shown while a comment's basis box is being picked
function basisHint(run, boxes) {
  if (!$("work").classList.contains("left") || pickingBasis(run) === null) return ""
  return `<div class="bpick">${boxes ? `코멘트 ${cm.basis}의 근거: 쪽을 눌러 크게 본 뒤 끌어서 상자를 그리세요.` : "이 문서에는 근거 상자를 그릴 수 없습니다. PDF나 이미지 기획서를 고르세요."} Esc 취소</div>`
}

function sideFoot(run, aside) {
  const foot = sideAt.req ? `<span>선택한 줄: <b>${Md.inline(sideAt.req, { href: (u) => u })}</b></span>` : ""
  setHTML(aside.querySelector(".bft"), foot)
  aside.querySelector(".bft").hidden = !foot
}

// ----- the planning documents in one column -----

// Each image and each PDF page (drawn by pdf.js) of brief/ under its file's
// name, in the order briefDocs gives, read on as one long page: a planning document is often
// cut into several images. The files neither can be drawn are listed at its
// end. The head's chips, one per file drawn, follow the file at the top and
// scroll to the one picked. Another artifact that is a PDF or an image is a
// column of its own.
let colFit = true // pages fit the column's width, else each at its own size (100%)

function renderCol(run, a, d, docs, aside) {
  const brief = docs.some((x) => x.id === a.key)
  const all = brief ? docs.map((x) => ({ id: x.id, file: x.show, ext: x.ext })) : [{ id: a.key, file: d.file, ext: d.ext }]
  const drawn = all.filter((x) => x.ext === "pdf" || IMAGE.has(x.ext))
  // the rest, and the .pptx each PDF of the same name stands for
  const rest = all.filter((x) => !drawn.includes(x)).map((x) => x.file)
  for (const x of drawn) {
    const orig = !brief ? d.dl : x.file.name !== x.id ? run.files.find((f) => f.name === x.id) : null
    if (orig) rest.push(orig)
  }
  const sig = [run.project, run.state, run.slug, colFit ? "fit" : "full", ...all.map((x) => x.file.name)].join("/")
  const ver = drawn.map((x) => `${x.file.mtime}:${x.file.size}`).join()
  const was = aside._col
  if (aside._sig !== sig || aside._ver !== ver) {
    // a changed file or another width is drawn where the column was
    const keep = was && was.of === `${run.project}/${run.slug}` && aside._at === sideAt ? { k: was.cur, page: was.page } : null
    aside._sig = sig
    aside._ver = ver
    closeCol(aside)
    const tool = (z, label) => `<button type="button" data-bzoom="${z}"${z === "big" ? "" : ` class="${(z === "fit") === colFit ? "on" : ""}"`}>${label}</button>`
    aside.innerHTML = `<div class="bhead"></div><div class="bview own"><div class="pdfv${colFit ? "" : " full"}"></div>` +
      (drawn.length ? `<div class="bzt">${tool("fit", "폭 맞춤")}${tool("full", "100%")}${tool("big", "⤢ 크게")}</div>` : "") + `</div><div class="bft"></div>`
    openCol(run, aside, drawn, rest, d.file)
    if (keep) aside._col.go(keep.k, keep.page)
    else aside._at = null
  }
  if (aside._at !== sideAt) {
    aside._at = sideAt
    aside._col.go(drawn.findIndex((x) => x.id === a.key), sideAt.page)
  }
  colHead(aside)
  sideFoot(run, aside)
  paintBoxes(run)
}

// a planning document's tab: its name without the extension, to fit the column
function chipName(name) {
  const b = baseOf(name)
  const x = extOf(b)
  return esc(x ? b.slice(0, -x.length - 1) : b)
}

function colHead(aside) {
  const col = aside._col
  const run = findRun(sel.project, sel.slug)
  if (!col || !run) return
  const x = col.drawn[col.cur]
  const f = x ? x.file : col.file
  const pdf = col.pdfs[col.cur]
  const name = col.drawn.length > 1
    ? `<span class="bchips">${col.drawn.map((y, k) => `<button type="button" class="bchip${k === col.cur ? " on" : ""}" data-bchip="${k}" title="${esc(y.file.name)}">${chipName(y.file.name)}</button>`).join("")}</span>`
    : `<span class="fn" title="${esc(f.name)}">${esc(f.name)}</span>`
  const head = `<div class="bhd">${name}` + (pdf && pdf.total ? `<span class="pg">p.${col.page || 1} / ${pdf.total}</span>` : "") +
    `<a href="${fileUrl(run, f.name)}" target="_blank" rel="noopener">새 탭 ↗</a>${sideX()}</div>`
  setHTML(aside.querySelector(".bhead"), head + basisHint(run, col.drawn.length > 0))
  // the tab of the file at the top stays in sight when the strip is narrower than its tabs
  const on = aside.querySelector(".bchip.on")
  if (on) on.scrollIntoView({ block: "nearest", inline: "nearest" })
}

// aside._col: { drawn, cur, page, pdfs, go(k, page), big(), close() }; cur is
// the file at the top (its index in drawn), page its PDF page
function openCol(run, aside, drawn, rest, file) {
  const box = aside.querySelector(".pdfv")
  const col = { of: `${run.project}/${run.slug}`, drawn, file, cur: 0, page: null, pdfs: [], want: null, skip: false, closed: false }
  const lab = (x, k) => (more) => `<div class="lab"><b>${esc(baseOf(x.file.name))}</b>${more}` +
    (drawn.length > 1 ? `<span class="n">${k + 1} / ${drawn.length}</span>` : "") + `</div>`
  box.innerHTML = drawn.map((x, k) => `<section class="cdoc" data-k="${k}">` + (x.ext === "pdf" ? "" : `<div class="pg" title="크게 보기">${lab(x, k)("")}` +
    `<div class="pgc"><img src="${fileUrl(run, x.file.name)}?v=${enc(`${x.file.mtime}:${x.file.size}`)}" alt="${esc(x.file.name)}"><div class="bxs" data-doc="${esc(x.file.name)}"></div></div></div>`) + `</section>`).join("") +
    (rest.length ? `<div class="cfiles">${rest.map((f) => {
      const [act, label] = fileAct(f.name)
      return `<div class="dl"><span class="fn">${esc(baseOf(f.name))}</span><span class="meta">${fmtSize(f.size)}</span><a class="btn" href="${fileUrl(run, f.name)}" ${act}>${label}</a></div>`
    }).join("")}</div>` : "")
  const setCur = (k, page) => {
    if (k === col.cur && page === col.page) return
    col.cur = k
    col.page = page
    const x = drawn[k]
    if (x && sel.side !== x.id) {
      sel.side = x.id
      writeHash()
    }
    colHead(aside)
  }
  // the place asked for is kept until the person scrolls: images and PDF
  // pages drawn above it later push it down
  const place = () => {
    const w = col.want
    if (!w) return
    const pdf = col.pdfs[w.k]
    const el = (pdf && w.page && pdf.pages[w.page - 1]) || (w.k < 0 ? box.querySelector(".cfiles") : box.querySelector(`.cdoc[data-k="${w.k}"]`))
    if (!el) return
    const top = box.scrollTop
    box.scrollTop = el.offsetTop - 12
    col.skip = box.scrollTop !== top
    if (w.k >= 0) setCur(w.k, pdf ? w.page || 1 : null)
  }
  col.go = (k, page) => {
    col.want = { k, page }
    place()
  }
  col.added = () => {
    place()
    colHead(aside)
    paintBoxes(findRun(sel.project, sel.slug))
  }
  const pageEl = (k, page) => (col.pdfs[k] ? col.pdfs[k].pages[(page || 1) - 1] : box.querySelector(`.cdoc[data-k="${k}"] .pg`))
  const zoom = (k, pg) => {
    if (!pg) return
    if (pg._page) openZoom({ page: pg._page, n: pg._n, total: col.pdfs[k].total, doc: drawn[k].file.name })
    else openZoom({ img: pg.querySelector("img").src, doc: drawn[k].file.name })
  }
  col.big = () => zoom(col.cur, pageEl(col.cur, col.page))
  col.close = () => {
    col.closed = true
    for (const p of col.pdfs) if (p) p.close()
  }
  for (const e of ["wheel", "pointerdown", "keydown"]) box.addEventListener(e, () => { col.want = null }, { passive: true })
  // an image does not bubble its load: caught on its way down
  box.addEventListener("load", () => col.added(), true)
  box.addEventListener("scroll", () => {
    if (col.closed) return
    if (col.skip) {
      col.skip = false
      return
    }
    let k = 0, page = null
    for (const pg of box.querySelectorAll(".pg")) {
      if (pg.offsetTop - box.scrollTop >= 80) break
      k = Number(pg.closest(".cdoc").dataset.k)
      page = pg._n || null
    }
    setCur(k, col.pdfs[k] ? page || 1 : null)
  })
  box.addEventListener("click", (e) => {
    const pg = e.target.closest(".pg")
    if (!col.closed && pg && !e.target.closest(".bpin")) zoom(Number(pg.closest(".cdoc").dataset.k), pg)
  })
  aside._col = col
  drawn.forEach((x, k) => {
    if (x.ext === "pdf") col.pdfs[k] = openPdf(box.querySelector(`.cdoc[data-k="${k}"]`), fileUrl(run, x.file.name), x.file.name, col, lab(x, k))
  })
}

function closeCol(aside) {
  closeZoom()
  if (aside._col) aside._col.close()
  aside._col = null
}

// ----- the comments' basis boxes on the planning documents (PDF or image) -----

const boxable = (d) => d.ext === "pdf" || IMAGE.has(d.ext)
// the planning document a comment's basis box is on
const basisDocOf = (run, c) => (c.basis ? briefDocs(run).find((x) => x.show.name === c.basis.doc || x.id === c.basis.doc) : null)

// the n of the draft whose basis box is being picked, or null; picking ends
// when that comment is gone, no longer a draft, or cannot be changed
function pickingBasis(run) {
  if (cm.basis !== null && !(canComment(run) && commentsOfRun(run).some((c) => c.n === cm.basis && c.status === "draft"))) cm.basis = null
  return cm.basis
}

const boxStyle = (b) => `left:${b.x * 100}%;top:${b.y * 100}%;width:${b.w * 100}%;height:${b.h * 100}%`

// the boxes of the documents beside the mockup, on their pages in the column
// and on the page shown large; a box asked for is scrolled to and flashed
function paintBoxes(run) {
  const list = run && $("work").classList.contains("left") ? commentsOfRun(run).filter((c) => c.basis) : []
  for (const host of document.querySelectorAll("#side .bxs, #pzoom .bxs")) {
    const page = host.dataset.page ? Number(host.dataset.page) : undefined
    const here = list.filter((c) => c.basis.doc === host.dataset.doc && c.basis.page === page)
    setHTML(host, here.map((c) => {
      const st = c.status === "done" || c.status === "declined" ? c.status : ""
      return `<div class="bbox ${st}${cm.on === c.n ? " on" : ""}" data-bn="${c.n}" style="${boxStyle(c.basis)}">` +
        `<button type="button" class="bpin ${st}" data-bn="${c.n}" title="코멘트 ${c.n}">${c.n}</button></div>`
    }).join(""))
    const f = cm.flash !== null && host.closest("#side") ? host.querySelector(`.bbox[data-bn="${cm.flash}"]`) : null
    if (f) {
      cm.flash = null
      f.scrollIntoView({ block: "center" })
      f.classList.add("flash")
    }
  }
}

// the document of a comment's basis box in the column, scrolled to the box
function showBasis(run, c) {
  const d = basisDocOf(run, c)
  if (!d) return
  cm.flash = c.n
  openSide(d.id, Number.isInteger(c.basis.page) ? c.basis.page : null)
}

// pick the basis box of draft c: the column shows a document a box can be
// drawn on, and a page shown large takes the box
function startBasis(run, c) {
  cm.basis = c.n
  cm.on = c.n
  renderPanel(run)
  const docs = briefDocs(run).filter(boxable)
  if (docs.some((d) => d.id === sel.side)) return renderSide(run)
  const d = basisDocOf(run, c) || docs[0]
  if (d) openSide(d.id, c.basis && Number.isInteger(c.basis.page) ? c.basis.page : null)
}

function stopBasis(run) {
  cm.basis = null
  renderSide(run)
  renderPanel(run)
}

// the text of a PDF page inside box b (fractions of the page), in the
// order pdf.js reads it; "" when there is none
async function textIn(page, b) {
  try {
    const vp = page.getViewport({ scale: 1 })
    const tc = await page.getTextContent()
    let s = ""
    for (const it of tc.items) {
      if (typeof it.str !== "string" || !it.transform) continue
      const [x, y] = vp.convertToViewportPoint(it.transform[4] + it.width / 2, it.transform[5] + it.height / 2)
      const fx = x / vp.width, fy = y / vp.height
      if (fx >= b.x && fx <= b.x + b.w && fy >= b.y && fy <= b.y + b.h) s += it.str + (it.hasEOL ? " " : "")
    }
    return s.replace(/\s+/g, " ").trim().slice(0, 500)
  } catch {
    return ""
  }
}

// a drag on the page shown large draws the basis box of the comment being
// picked; on release the box is saved and the page closes
function drawOn(host, src) {
  const tmp = host.querySelector(".bdraw")
  const clamp = (v) => Math.max(0, Math.min(1, v))
  const at = (e) => {
    const r = host.getBoundingClientRect()
    return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)]
  }
  const rect = (a, b) => ({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) })
  let from = null
  host.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest(".bpin")) return
    e.preventDefault()
    host.setPointerCapture(e.pointerId)
    from = at(e)
  })
  host.addEventListener("pointermove", (e) => {
    if (from) setHTML(tmp, `<div class="bbox tmp" style="${boxStyle(rect(from, at(e)))}"></div>`)
  })
  host.addEventListener("pointerup", async (e) => {
    if (!from) return
    const b = rect(from, at(e))
    from = null
    setHTML(tmp, "")
    // a click, not a drag
    if (b.w < 0.01 || b.h < 0.01) return
    const run = findRun(sel.project, sel.slug)
    const c = run && commentsOfRun(run).find((x) => x.n === pickingBasis(run))
    if (!c) return closeZoom()
    const quote = src.page ? await textIn(src.page, b) : ""
    closeZoom()
    cm.basis = null
    cm.flash = c.n
    renderSide(run)
    postComment(run, { op: "basis", id: c.id, basis: { doc: src.doc, ...(src.page ? { page: src.n } : {}), ...b, quote } })
  })
}

// ----- planning documents drawn by pdf.js (vendor/pdfjs, loaded on first use) -----

let pdfjs = null

function pdfLib() {
  return pdfjs || (pdfjs = new Promise((resolve, reject) => {
    const s = document.createElement("script")
    s.src = "vendor/pdfjs/pdf.min.js"
    s.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdfjs/pdf.worker.min.js"
      resolve(window.pdfjsLib)
    }
    s.onerror = () => {
      pdfjs = null
      reject(new Error("pdf.js"))
    }
    document.head.appendChild(s)
  }))
}

// the PDF at url drawn into its section sec of the column: each page under
// lab's label, painted as it nears the view, at the column's width or at its
// own size (100%: 96 CSS pixels to the inch). The column hears of each page
// added. Returns { total, pages, close() }
function openPdf(sec, url, name, col, lab) {
  const box = sec.closest(".pdfv")
  const st = { total: 0, closed: false, task: null, io: null, ro: null, pages: [] }
  let redraw = null
  st.close = () => {
    st.closed = true
    clearTimeout(redraw)
    if (st.io) st.io.disconnect()
    if (st.ro) st.ro.disconnect()
    if (st.task) st.task.destroy()
  }
  const own = (vp) => (vp.width * 96) / 72
  const paint = (pg) => {
    if (pg._painted) return
    pg._painted = true
    const vp = pg._page.getViewport({ scale: 1 })
    const css = colFit ? box.clientWidth - 28 : own(vp)
    const v = pg._page.getViewport({ scale: Math.min(4, (css * devicePixelRatio) / vp.width) })
    const c = pg.querySelector("canvas")
    if (pg._render) pg._render.cancel()
    c.width = Math.floor(v.width)
    c.height = Math.floor(v.height)
    pg._render = pg._page.render({ canvasContext: c.getContext("2d"), viewport: v })
    pg._render.promise.catch(() => {})
  }
  ;(async () => {
    try {
      const lib = await pdfLib()
      if (st.closed) return
      st.task = lib.getDocument({ url })
      const doc = await st.task.promise
      st.total = doc.numPages
      st.io = new IntersectionObserver((es) => { for (const x of es) if (x.isIntersecting) paint(x.target) }, { root: box, rootMargin: "100% 0px" })
      // a column made wider or narrower draws its pages again at the new
      // width, once the drag rests, so a wider page is not blurred
      let w0 = box.clientWidth
      st.ro = new ResizeObserver(() => {
        if (!colFit || box.clientWidth === w0) return
        clearTimeout(redraw)
        redraw = setTimeout(() => {
          w0 = box.clientWidth
          for (const pg of st.pages) {
            pg._painted = false
            st.io.unobserve(pg)
            st.io.observe(pg)
          }
        }, 200)
      })
      st.ro.observe(box)
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n)
        if (st.closed) return
        const vp = page.getViewport({ scale: 1 })
        const pg = document.createElement("div")
        pg.className = "pg"
        pg.title = "크게 보기"
        pg.innerHTML = lab(` · p.${n} / ${doc.numPages}`) +
          `<div class="pgc"><canvas style="aspect-ratio: ${vp.width} / ${vp.height}${colFit ? "" : `; width: ${own(vp)}px`}"></canvas>` +
          `<div class="bxs" data-doc="${esc(name)}" data-page="${n}"></div></div>`
        pg._page = page
        pg._n = n
        sec.appendChild(pg)
        st.pages.push(pg)
        st.io.observe(pg)
        col.added()
      }
    } catch {
      if (!st.closed) sec.innerHTML = lab("") + `<div class="empty">기획서를 그리지 못했습니다.</div>`
    }
  })()
  return st
}

// one page large over the planning documents and the mockup, with its basis
// boxes; while a basis box is picked, a drag on it draws one. src: { page,
// n, total, doc } for a PDF page, { img, doc } for an image. Esc or a click
// outside the page closes it
function openZoom(src) {
  closeZoom()
  const run = findRun(sel.project, sel.slug)
  const pick = pickingBasis(run)
  const z = document.createElement("div")
  z.id = "pzoom"
  z.className = "pzoom"
  z.style.right = `${$("cpanel").hidden ? 0 : $("cpanel").offsetWidth}px`
  const lab = src.page ? `p.${src.n} / ${src.total}` : esc(baseOf(src.doc))
  z.innerHTML = `<div class="pzbox"><div class="lab"><b>기획서</b> · ${lab}<button type="button" class="evx" title="닫기 (Esc)">×</button></div>` +
    (pick !== null ? `<div class="zhint">끌어서 코멘트 ${pick}의 근거 상자를 그리세요. Esc 취소</div>` : "") +
    `<div class="pgc zpg${pick !== null ? " can" : ""}">${src.page ? "<canvas></canvas>" : `<img src="${esc(src.img)}" alt="">`}` +
    `<div class="bxs" data-doc="${esc(src.doc)}"${src.page ? ` data-page="${src.n}"` : ""}></div><div class="bdraw"></div></div></div>`
  $("work").appendChild(z)
  if (src.page) {
    const vp = src.page.getViewport({ scale: 1 })
    const v = src.page.getViewport({ scale: Math.min(6, ((z.clientWidth - 64) * devicePixelRatio) / vp.width) })
    const c = z.querySelector("canvas")
    c.width = Math.floor(v.width)
    c.height = Math.floor(v.height)
    src.page.render({ canvasContext: c.getContext("2d"), viewport: v })
  }
  if (pick !== null) drawOn(z.querySelector(".zpg"), src)
  paintBoxes(run)
}

function closeZoom() {
  const z = $("pzoom")
  if (z) z.remove()
  return !!z
}

async function sideMd(run, file, aside, sig, keep) {
  let src
  try {
    src = await (await fetch(fileUrl(run, file.name), { cache: "no-store" })).text()
  } catch {
    return
  }
  if (aside._sig !== sig) return
  const box = aside.querySelector(".bview")
  const top = box.scrollTop
  const k = file.name.lastIndexOf("/")
  box.querySelector(".doc").innerHTML = Md.render(src, { href: linkHref(run, file.name.slice(0, k + 1)) })
  if (keep) box.scrollTop = top
}

// ----- land -----

// 6-land.md as [{ repo, message, files }]: under ## 커밋, each "### <repo>"
// heading with its fenced message and its files listed below. Older runs had
// one message under ## 커밋 메시지 for every repository, and ## 스테이징 as
// "- <repo>: <path>, <path>" lines or one file per line under a repository
// line or heading; shared is that message (null in the new form).
function landOf(src) {
  const secs = sectionsOf(src)
  const unq = (t) => t.trim().replace(/^`(.*)`$/, "$1").trim()
  const fenced = (lines) => {
    const at = lines.findIndex((l) => /^\s*(`{3,}|~{3,})/.test(l))
    if (at < 0) return null
    const mark = /^\s*(`{3,}|~{3,})/.exec(lines[at])[1]
    const end = lines.findIndex((l, k) => k > at && l.trim().startsWith(mark))
    return { text: lines.slice(at + 1, end < 0 ? undefined : end).join("\n"), end: end < 0 ? lines.length : end }
  }
  const now = secs.get("커밋")
  if (now) {
    const repos = []
    let cur = null
    let body = []
    const close = () => {
      if (!cur) return
      const f = fenced(body)
      cur.message = f ? f.text.trim() : null
      for (const l of f ? body.slice(f.end + 1) : body) {
        const m = /^\s*[-*+]\s+(.*)$/.exec(l)
        if (m) cur.files.push(unq(m[1]))
      }
    }
    for (const l of now) {
      const h = /^###\s+(.*)$/.exec(l)
      if (h) {
        close()
        repos.push((cur = { repo: unq(h[1].trim().replace(/:$/, "")), message: null, files: [] }))
        body = []
      } else body.push(l)
    }
    close()
    return { repos, shared: null }
  }
  const msg = secs.get("커밋 메시지")
  const f = msg ? fenced(msg) : null
  const shared = f ? f.text : null
  const repos = []
  const lines = (secs.get("스테이징") || []).filter((l) => l.trim())
  let cur = null
  lines.forEach((l, i) => {
    const h = /^#{3,6}\s+(.*)$/.exec(l)
    const m = /^(\s*)[-*+]\s+(.*)$/.exec(l)
    if (h) return repos.push((cur = { repo: unq(h[1]).replace(/:$/, ""), message: shared, files: [] }))
    if (!m) return
    const text = m[2].trim()
    // "- <repo>: <path>, <path>", "- <repo>:", or "- <repo>" with indented files below
    const c = /^(.*?):(?:\s+(.*))?$/.exec(text)
    const nested = i + 1 < lines.length && /^\s+[-*+]\s/.test(lines[i + 1])
    if (!m[1] && (c || nested)) {
      repos.push((cur = { repo: unq(c ? c[1] : text), message: shared, files: c && c[2] ? c[2].split(/,\s*/).map(unq).filter(Boolean) : [] }))
    } else if (cur) cur.files.push(unq(text))
  })
  return { repos, shared }
}

// the repository folder name of a main tree or worktree path
function repoName(p) {
  const parts = p.split(/[\\/]+/).filter(Boolean)
  const k = parts.lastIndexOf("worktrees")
  return k >= 2 && parts[k - 1] === ".claude" ? parts[k - 2] : parts.pop() || p
}

// the design's ## 넘길 것: file name -> what the person does with it
function handoffOf(plan) {
  const out = new Map()
  if (!plan) return out
  let cur = null
  for (const l of sectionsOf(plan).get("넘길 것") || []) {
    const h = /^###\s+(.*)$/.exec(l)
    if (h) {
      const name = baseOf(h[1].replace(/\s*(—\s*새 파일|\(새 파일\))\s*$/, "").trim().replace(/^`(.*)`$/, "$1"))
      out.set(name, (cur = []))
    } else if (cur) cur.push(l)
  }
  return out
}

function drawLand(pane, d) {
  const { run, src } = d
  const parsed = landOf(src)
  const land = run.land
  if (!parsed.repos.length && parsed.shared === null && !land) {
    pane.innerHTML = `<div class="sdoc"><div class="doc">${Md.render(src, { href: linkHref(run) })}</div></div>`
    return
  }
  const trees = (run.summary && run.summary.trees) || []
  // each repository's message from 6-land.md, by folder name: a heading may
  // name the main tree or the worktree.
  const messageOf = (name) => {
    const w = parsed.repos.find((x) => repoName(x.repo) === name)
    return w ? w.message : parsed.shared
  }
  const repos = land
    ? land.repos.map((r) => ({ name: repoName(r.repo), branch: r.branch, files: r.files, left: r.left }))
    : parsed.repos.map((s) => {
      const name = repoName(s.repo)
      const t = trees.find((x) => x.repo === name)
      return { name, branch: t ? t.base : null, files: s.files.map((p) => ({ path: p, status: null, add: null, del: null })), left: null }
    })
  const result = land && land.result
  const files = repos.flatMap((r) => r.files)
  const sum = (fs) => {
    const counted = fs.some((f) => f.add !== null || f.del !== null)
    return counted ? ` <span class="add">+${fs.reduce((n, f) => n + (f.add || 0), 0)}</span> <span class="del">−${fs.reduce((n, f) => n + (f.del || 0), 0)}</span>` : ""
  }
  const left = repos.flatMap((r) => r.left || [])
  const todo = handoffOf(d.plan)
  const hfiles = run.files.filter((f) => f.name.startsWith("handoff/"))
  const hnames = [...new Set([...hfiles.map((f) => f.name.slice(8)), ...todo.keys()])]
  const md = (t) => Md.render(t, { href: linkHref(run) })
  const tree = trees.some((t) => t.branch)

  const where = result
    ? result.map((r) => `<div class="v"><span class="hash" title="${esc(r.commit)}">${esc(r.commit.slice(0, 7))}</span> <span class="s">${esc(r.branch)} ← ${esc(repoName(r.repo))}</span></div>`).join("")
    : repos.map((r) => `<div class="v">${r.branch ? `${esc(r.branch)} <span class="s">← ${esc(r.name)}</span>` : esc(r.name)}</div>`).join("")
  const strip = `<div class="lstrip">` +
    `<div><div class="k">${result ? "커밋함" : "어디로"}</div>${where}</div>` +
    `<div><div class="k">커밋</div><div class="v">${files.length}개${sum(files)}</div></div>` +
    `<div><div class="k">남는 파일</div><div class="v">${land ? left.length : "—"}</div></div>` +
    `<div><div class="k">넘길 파일</div><div class="v">${hnames.length}</div></div></div>`

  const TAG = { A: "추가", M: "수정", D: "삭제" }
  const row = (p, f) => {
    const k = p.lastIndexOf("/")
    const nums = f ? (f.add === null && f.del === null && f.status ? `<span class="s">바이너리</span><span></span>` : `<span class="add">${f.add ? `+${f.add}` : ""}</span><span class="del">${f.del ? `−${f.del}` : ""}</span>`) : "<span></span><span></span>"
    return `<div class="lf"><span class="ltag ${f && f.status ? f.status : "n"}">${f && f.status ? TAG[f.status] || f.status : ""}</span>` +
      `<span class="nm">${esc(p.slice(k + 1))}${k > 0 ? `<span class="dir">${esc(p.slice(0, k + 1))}</span>` : ""}</span>${nums}</div>`
  }

  let h = ""
  if (result) {
    h += `<div class="lres">${result.map((r) => `<div><b>${esc(repoName(r.repo))}</b> · ${esc(r.branch)} · <span class="mono">${esc(r.commit.slice(0, 7))}</span> 커밋함 · ` +
      (r.removed ? "워크트리 정리함" : `워크트리 남음${r.folder ? `: <span class="mono">${esc(r.folder)}</span>` : ""}`) + `</div>`).join("")}</div>`
  }
  for (const x of repos) {
    const message = messageOf(x.name)
    const xl = x.left || []
    h += `<div class="lrepo lcard"><div class="lrh"><span>${esc(x.name)}</span>${x.branch ? `<span class="s">→</span><span class="br">${esc(x.branch)}</span>` : ""}` +
      `<span class="s lsum">파일 ${x.files.length}개${sum(x.files)}${xl.length ? ` · 남는 파일 ${xl.length}` : ""}</span></div>` +
      `<div class="lcbody"><div class="lcmsg"><div class="lh">커밋 메시지${message !== null ? `<button type="button" data-copy>복사</button>` : ""}</div>` +
      (message !== null ? `<pre class="cmsg">${esc(message)}</pre>` : `<div class="lf none">6-land.md에 없음</div>`) + `</div>` +
      `<div class="lcfiles"><div class="lh">커밋할 파일</div><div>${x.files.length ? x.files.map((f) => row(f.path, f)).join("") : `<div class="lf none">없음</div>`}</div>` +
      (xl.length ? `<div class="lh">남는 파일 <span class="s">커밋 안 함${tree ? " · 워크트리와 함께 사라짐" : ""}</span></div><div class="lrepo left">${xl.map((p) => row(p, null)).join("")}</div>` : "") +
      `</div></div></div>`
  }
  if (!repos.length && parsed.shared !== null) {
    h += `<div class="lh">커밋 메시지<button type="button" data-copy>복사</button></div><pre class="cmsg">${esc(parsed.shared)}</pre>`
  }
  if (hnames.length) {
    h += `<div class="lh">넘길 파일 <span class="s">handoff/</span></div><div class="lhand">` + hnames.map((n) => {
      const f = hfiles.find((x) => x.name === "handoff/" + n)
      const what = todo.get(n)
      return `<div class="hcard"><div class="top"><span class="ftag">${esc(extOf(n).toUpperCase() || "FILE")}</span><span class="nm">${esc(n)}</span>` +
        (!f ? `<span class="go s">파일 없음</span>`
          : fileAct(f.name)[0] === "data-open" ? `<a class="go" href="${fileUrl(run, f.name)}" data-open title="이 PC에서 열기">↗</a>`
          : `<a class="go" href="${fileUrl(run, f.name)}" target="_blank" rel="noopener" title="새 탭에서 열기">↗</a>`) + `</div>` +
        (what && what.some((x) => x.trim()) ? `<div class="hb">${md(what.join("\n"))}</div>` : "") + `</div>`
    }).join("") + `</div>`
  }
  pane.innerHTML = `${strip}<div class="lcards">${h}</div>`
}

// ----- retro -----

// an item of 7-retro.md is a "## <title>" section of these fields, each
// running on over the lines after it (agents/retro.md)
const RETRO_FIELD = /^(종류|상태|근거|문제|제안|대상):\s*(.*)$/
// the states learn has not taken yet; the others are done with
const RETRO_OPEN = ["후보", "채택"]
const RETRO_ORDER = ["후보", "채택", "적용됨", "불필요", "기각", "중복"]
const RETRO_TONE = { 후보: "work", 채택: "now", 적용됨: "done" }

function retroItems(src) {
  return [...sectionsOf(src)].map(([title, lines]) => {
    const f = {}
    let cur = null
    let fence = false
    for (const l of lines) {
      const m = !fence && RETRO_FIELD.exec(l)
      if (m) f[(cur = m[1])] = [m[2]]
      else if (cur) f[cur].push(l)
      if (/^\s*(`{3,}|~{3,})/.test(l)) fence = !fence
    }
    const text = (k) => (f[k] ? f[k].join("\n").trim() : "")
    // learn writes what it did after the state: 적용됨 <commit>, 불필요 <why>
    const [status = "", ...tail] = text("상태").split(/\s+/)
    return { title, kind: text("종류"), status, tail: tail.join(" "), why: text("근거"), problem: text("문제"), proposal: text("제안"), target: text("대상") }
  }).filter((x) => x.status)
}

// 7-retro.md as cards: a summary to filter by state, then the items learn
// has not taken, open, and the ones done with, folded
function drawRetro(pane, d) {
  const { run, src } = d
  const md = (t) => Md.render(t, { href: linkHref(run) })
  const items = retroItems(src).map((x, i) => ({ ...x, no: i + 1 }))
  if (!items.length) {
    pane.innerHTML = `<div class="sdoc"><div class="doc">${md(src)}</div></div>`
    return
  }
  ui.ro = ui.ro || {}
  ui.rw = ui.rw || {}
  const open = (x) => RETRO_OPEN.includes(x.status)
  const tone = (s) => RETRO_TONE[s] || "off"
  const count = (p) => items.filter(p).length
  const rank = (s) => (RETRO_ORDER.indexOf(s) + 1) || RETRO_ORDER.length + 1
  const states = [...new Set(items.map((x) => x.status))].sort((a, b) => rank(a) - rank(b))
  const fb = (key, label, n, t) => `<button type="button" class="rtf${(ui.rf || "") === key ? " on" : ""}" data-rf="${esc(key)}" aria-pressed="${(ui.rf || "") === key}">` +
    `<i class="rtdot ${t}"></i>${esc(label)}<b>${n}</b></button>`
  const filters = fb("", "전체", items.length, "all") + states.map((s) => fb(s, s, count((x) => x.status === s), tone(s))).join("")
  const kinds = [...new Set(items.map((x) => x.kind).filter(Boolean))].map((k) => `<span>${esc(k)} <b>${count((x) => x.kind === k)}</b></span>`).join("")

  const field = (k, v) => (v ? `<div class="rtk">${k}</div><div class="rtv">${md(v)}</div>` : "")
  const card = (x) => {
    const on = ui.ro[x.no] ?? open(x)
    const body = !on ? "" : `<div class="rtbd">` +
      (x.tail ? `<div class="rttail">${esc(x.tail)}</div>` : "") +
      `<div class="rtgrid">${field("문제", x.problem)}${field("제안", x.proposal)}` +
      (x.target ? `<div class="rtk">대상</div><div class="rtv"><code class="rttg">${esc(x.target)}</code></div>` : "") + `</div>` +
      (x.why ? `<div class="rtwhy"><button type="button" data-rw="${x.no}" aria-expanded="${!!ui.rw[x.no]}">${ui.rw[x.no] ? "▾" : "▸"} 근거</button>` +
        (ui.rw[x.no] ? `<div class="rtwt">${md(x.why)}</div>` : "") + `</div>` : "") + `</div>`
    return `<div class="rtcard${open(x) ? "" : " past"}"><button type="button" class="rthd" data-ro="${x.no}" aria-expanded="${on}">` +
      `<span class="no">${x.no}</span><span class="tt">${esc(x.title)}</span>` +
      (x.kind ? `<span class="rtkind">${esc(x.kind)}</span>` : "") +
      `<span class="rtst ${tone(x.status)}">${esc(x.status)}</span><span class="cv">${on ? "▾" : "▸"}</span></button>${body}</div>`
  }
  const shown = items.filter((x) => !ui.rf || x.status === ui.rf)
  const sec = (label, note, xs) => (xs.length ? `<div class="rtsec"><h2>${label}</h2><span class="n">${xs.length}</span><span class="s">${note}</span></div>` + xs.map(card).join("") : "")
  pane.innerHTML = `<div class="rtdoc"><h1>회고</h1><p>run이 닫힌 뒤 rein:retro가 남긴 후보 ${items.length}개. 남은 후보는 learn이 하나씩 묻고 반영한다.</p>` +
    `<div class="rtsum"><div class="rtfs" role="group" aria-label="상태로 거르기">${filters}</div>${kinds ? `<div class="rtkinds">종류 ${kinds}</div>` : ""}</div>` +
    sec("남은 후보", "후보·채택: learn이 아직 반영하지 않음", shown.filter(open)) +
    sec("처리됨", "눌러서 펼침", shown.filter((x) => !open(x))) + `</div>`
}

// ---------- 5-checklist.md: who ticked a check, and its evidence ----------

// the mark the hook leaves at the end of a check's title line when it ticks
// it: a link to the evidence (an ego one may be followed by " · 사용한 데이터:
// …"), or plain words in older runs
const TICK = /\s\((?:\[([^\]]+)\]\(([^)\s]+)\)(?: · (.*))?|(ego 통과|aside 통과|이전 통과 유지 — .*|사용자가 기존 동작으로 판단))\)\s*$/

// the checks agent/e2e.md's `## e2e` says failed, by name: { result, judge },
// judge the path of its judge.md, from the check's 증거 폴더 line (or, in a
// run from before that line, the folder its screenshots are in)
let failed = {}

async function failedChecks(run) {
  if (!run.e2eAt) return {}
  let src
  try {
    const res = await fetch(fileUrl(run, "agent/e2e.md"), { cache: "no-store" })
    if (!res.ok) return {}
    src = await res.text()
  } catch {
    return {}
  }
  const lines = src.replace(/\r/g, "").split("\n")
  const out = {}
  const at = lines.findIndex((l) => /^##\s+e2e\s*$/.test(l))
  if (at < 0) return out
  for (let i = at + 1; i < lines.length && !/^##\s/.test(lines[i]); i++) {
    if (!/^###\s+/.test(lines[i])) continue
    const name = lines[i].replace(/^###\s+/, "").trim()
    let result = "", folder = null
    for (let j = i + 1; j < lines.length && !/^#{1,3}\s/.test(lines[j]); j++) {
      const r = /^-\s*결과\s*:\s*(.+)$/.exec(lines[j])
      if (r) result = r[1].trim()
      const f = /^-\s*증거 폴더\s*:\s*(\S+)\s*$/.exec(lines[j])
      if (f) folder = f[1]
      const s = !folder && /^-\s*스크린샷\s*:.*?(agent\/evidence\/[^,\s]+)\/[^/,\s]+/.exec(lines[j])
      if (s) folder = s[1]
    }
    if (/^실패/.test(result) && folder) out[name] = { result, judge: `${folder}/judge.md` }
  }
  return out
}

// Md item hook: a check's title line gets a badge of who passed it, and a
// failed check one that opens its evidence
function checkItem(text, body) {
  if (!/^\*\*/.test(text)) return null
  const m = TICK.exec(text)
  let kind, why = "", link = null
  if (m) {
    why = m[1] || m[4]
    link = m[1] ? m[2] : null
    kind = /^ego 통과/.test(why) ? "ego" : /^aside 통과/.test(why) ? "aside" : /^이전 통과 유지/.test(why) ? "keep" : /^사용자가 기존 동작/.test(why) ? "person" : null
    if (!kind) return null
    text = text.slice(0, m.index)
  } else {
    // no mark and every box checked: the person checked it
    const boxes = body.map((l) => /^\s*[-*+]\s+\[([ xX])\]/.exec(l.s)).filter(Boolean)
    if (boxes.length && !boxes.some((b) => b[1] === " ")) {
      kind = "person"
      why = "사람이 직접 체크함"
    }
  }
  const t = /^\*\*(.+?)\*\*/.exec(text)
  const n = /`([^`]+)`\s*$/.exec(text)
  const title = t ? t[1] : text
  const name = n ? n[1] : title
  const f = !link && failed[name]
  const fail = f
    ? `<button type="button" class="bdg fail" title="${esc(f.result)}" data-ev="${esc(f.judge.split("/").map(encodeURIComponent).join("/"))}" data-title="${esc(title)}" data-name="${esc(name)}">ego 실패 ↗</button>`
    : ""
  if (!kind) return fail ? [text, fail] : null
  const label = kind === "keep" ? `유지 · ${/파일 변경 없음/.test(why) ? "파일 변경 없음" : "영향 없음 판정"}` : kind === "person" ? "사람" : kind
  const attrs = `class="bdg ${kind}" title="${esc(m && m[3] ? `${why} · ${m[3]}` : why)}"`
  const badge = link
    ? `<button type="button" ${attrs} data-ev="${esc(link)}" data-title="${esc(title)}" data-name="${esc(name)}">${esc(label)} ↗</button>`
    : `<span ${attrs}>${esc(label)}</span>`
  return [text, badge + fail]
}

let ev = null // the evidence modal: { kind, lines, i, shot, ... }

const dec = (s) => { try { return decodeURIComponent(s) } catch { return s } }
const SHOT = /[\w.-]+\.(?:png|jpe?g|webp|gif|json|txt|log|mjs)\b/gi

// judge.md's "- <expectation>: <verdict> — <why>" lines
function judgeLines(src) {
  return src.replace(/\r/g, "").split("\n").filter((l) => /^[-*]\s+/.test(l)).map((l) => {
    const t = l.replace(/^[-*]\s+/, "")
    const m = /^(.+?):\s*([^:—]{1,12}?)\s+—\s+(.*)$/.exec(t)
    if (!m) return { expect: t, verdict: "", why: "", files: [] }
    return { expect: m[1], verdict: m[2].trim(), why: m[3], files: [...new Set(m[3].match(SHOT) || [])] }
  })
}

async function openEvidence(run, link, title, name) {
  const k = link.indexOf("#")
  const segs = (k < 0 ? link : link.slice(0, k)).split("/").map(dec)
  const frag = k < 0 ? null : dec(link.slice(k + 1))
  const path = segs.join("/")
  let kind = null
  if (segs[0] === "agent" && segs[1] === "evidence" && segs[segs.length - 1] === "judge.md") kind = "ego"
  else if (path === "agent/e2e.md" && frag) kind = "aside"
  if (!kind) return window.open(fileUrl(run, path), "_blank", "noopener")
  ev = { run, kind, title, name, path, i: 0, shot: null, error: null }
  drawEvidence()
  try {
    const res = await fetch(fileUrl(run, path), { cache: "no-store" })
    if (!res.ok) throw new Error(String(res.status))
    const src = await res.text()
    if (!ev || ev.path !== path) return
    const when = Date.parse(res.headers.get("last-modified"))
    ev.when = isNaN(when) ? null : when
    if (kind === "ego") {
      ev.dir = segs.slice(0, -1).join("/")
      ev.attempt = segs[segs.length - 2]
      ev.lines = judgeLines(src)
      const bad = ev.lines.findIndex((x) => x.verdict === "실패")
      if (bad >= 0) ev.i = bad
      const v = /^판정\s*[:：]\s*(.+)$/m.exec(src)
      ev.verdict = v ? v[1].trim() : ""
    } else {
      // the "### <name>" section of e2e.md
      const lines = src.replace(/\r/g, "").split("\n")
      const at = lines.findIndex((l) => /^###\s+/.test(l) && l.replace(/^###\s+/, "").trim() === frag)
      if (at < 0) throw new Error("no section")
      let end = at + 1
      while (end < lines.length && !/^#{1,3}\s/.test(lines[end])) end++
      ev.section = lines.slice(at + 1, end).join("\n")
      const a = new RegExp(`evidence/${frag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/([^/\\s]+)/`).exec(ev.section)
      ev.attempt = a ? a[1] : null
      ev.dir = a ? `agent/evidence/${frag}/${a[1]}` : null
      const v = /^-\s*결과\s*[:：]\s*(.+)$/m.exec(ev.section)
      ev.verdict = v ? v[1].trim() : ""
    }
  } catch {
    if (ev && ev.path === path) ev.error = "증거 파일을 읽지 못했습니다"
  }
  if (ev && ev.path === path) drawEvidence()
}

function closeEvidence() {
  ev = null
  const m = $("evm")
  if (m) m.remove()
}

const isImg = (n) => IMAGE.has(extOf(n))

function drawEvidence() {
  let m = $("evm")
  if (!m) {
    m = document.createElement("div")
    m.id = "evm"
    m.className = "evm"
    m.addEventListener("click", (e) => {
      if (e.target === m || e.target.closest(".evx")) return closeEvidence()
      const i = e.target.closest("[data-evi]")
      if (i) { ev.i = Number(i.dataset.evi); ev.shot = null; return drawEvidence() }
      const s = e.target.closest("[data-shot]")
      if (s) { ev.shot = s.dataset.shot; drawEvidence() }
    })
    document.body.appendChild(m)
  }
  const { run } = ev
  const meta = [ev.name !== ev.title ? ev.name : "", ev.attempt ? `시도 ${ev.attempt}` : "", ev.when ? fmtDate(ev.when) : ""].filter(Boolean).join(" · ")
  const links = (ev.kind === "ego" ? `<a href="${fileUrl(run, ev.path)}" target="_blank" rel="noopener">judge.md ↗</a>` : `<a href="${fileUrl(run, ev.path)}" target="_blank" rel="noopener">e2e.md ↗</a>`) +
    (ev.dir ? `<a href="${fileUrl(run, ev.dir)}" target="_blank" rel="noopener">증거 폴더 ↗</a>` : "")
  const head = `<div class="evhd"><span class="bdg ${ev.verdict && ev.verdict !== "통과" ? "fail" : ev.kind}">${ev.kind}${ev.verdict ? ` ${esc(ev.verdict)}` : ""}</span><b>${esc(ev.title)}</b>` +
    `<span class="meta">${esc(meta)}</span><span class="sp"></span>${links}<button type="button" class="evx" title="닫기 (Esc)">×</button></div>`
  let body
  if (ev.error) body = `<div class="empty">${esc(ev.error)}</div>`
  else if (ev.kind === "aside" && ev.section !== undefined) {
    body = `<div class="evdoc"><div class="doc">${Md.render(ev.section, { href: linkHref(run, "agent/") })}</div></div>`
  } else if (ev.kind === "ego" && ev.lines) {
    const at = (f) => fileUrl(run, `${ev.dir}/${f}`)
    const mark = (v) => (v === "통과" ? `<span class="v ok">✓</span>` : v === "실패" ? `<span class="v bad">✗</span>` : `<span class="v unk">?</span>`)
    const list = ev.lines.map((x, i) => `<button type="button" class="evi${i === ev.i ? " on" : ""}" data-evi="${i}">${mark(x.verdict)}` +
      `<span class="t">${Md.inline(x.expect, { href: (u) => u })}</span>${x.files.length ? `<span class="f">${x.files.map(esc).join(" · ")}</span>` : ""}</button>`).join("")
    const x = ev.lines[ev.i]
    let right = `<div class="empty">기대 줄이 없습니다</div>`
    if (x) {
      const shots = x.files.filter(isImg)
      const big = ev.shot && x.files.includes(ev.shot) ? ev.shot : shots[0]
      const bigHtml = big
        ? `<a class="evbig" href="${at(big)}" target="_blank" rel="noopener" title="원본 크기로 보기"><img src="${at(big)}" alt="${esc(big)}"></a>`
        : `<div class="evbig"><span class="none">스크린샷 없음</span></div>`
      const thumbs = x.files.map((f) => isImg(f)
        ? `<button type="button" class="th${f === big ? " on" : ""}" data-shot="${esc(f)}" title="${esc(f)}"><img src="${at(f)}" alt="${esc(f)}"></button>`
        : `<a class="th file" href="${at(f)}" target="_blank" rel="noopener" title="${esc(f)}">${esc(f)}</a>`).join("")
      right = `${bigHtml}<div class="evvs"><b>${esc(x.verdict || "판정 없음")}</b>${x.why ? ` — ${Md.inline(x.why, { href: (u) => u })}` : ""}</div>${thumbs ? `<div class="evth">${thumbs}</div>` : ""}`
    }
    body = `<div class="evbd"><div class="evl">${list}</div><div class="evr">${right}</div></div>`
  } else body = `<div class="empty">불러오는 중…</div>`
  const top = m.querySelector(".evl") ? m.querySelector(".evl").scrollTop : 0
  m.innerHTML = `<div class="evbox" role="dialog" aria-modal="true">${head}${body}</div>`
  const l = m.querySelector(".evl")
  if (l) {
    l.scrollTop = top
    const on = l.querySelector(".evi.on")
    if (on) on.scrollIntoView({ block: "nearest" })
  }
}

// keys while the modal is open: ↑↓ move between lines, Esc closes
function evKey(e) {
  if (e.key === "Escape") { closeEvidence(); return true }
  if ((e.key === "ArrowDown" || e.key === "ArrowUp") && ev.lines && ev.lines.length) {
    e.preventDefault()
    ev.i = Math.max(0, Math.min(ev.lines.length - 1, ev.i + (e.key === "ArrowDown" ? 1 : -1)))
    ev.shot = null
    drawEvidence()
    return true
  }
  return false
}

// elapsed times that count up: the current stage and the run's age
function tick() {
  const now = Date.now() + skew
  document.querySelectorAll("[data-from]").forEach((el) => { el.textContent = fmtElapsed(now - Number(el.dataset.from)) })
  document.querySelectorAll("[data-age]").forEach((el) => { el.textContent = fmtAge(now - Number(el.dataset.age)) })
}

$("arail").addEventListener("click", (e) => {
  if (e.target.closest("[data-allruns]")) {
    if (sel.list) return
    if (!sel.reqs && !sel.guide && !sel.settings) lastRun = { ...sel }
    sel = { project: null, slug: null, key: null, view: null, side: null, list: true }
    return render()
  }
  if (e.target.closest("[data-reqs]")) return showReqs()
  if (e.target.closest("[data-guide]")) {
    if (sel.guide && !sel.gs) return
    if (!sel.list && !sel.reqs && !sel.guide && !sel.settings) lastRun = { ...sel }
    sel = { project: null, slug: null, key: null, view: null, side: null, list: false, guide: true, gs: null }
    return render()
  }
  if (e.target.closest("[data-settings]")) {
    if (sel.settings) return
    if (!sel.list && !sel.reqs && !sel.guide) lastRun = { ...sel }
    sel = { project: null, slug: null, key: null, view: null, side: null, list: false, settings: true, part: "hub" }
    return render()
  }
  if (!e.target.closest("[data-mode]") || !(sel.list || sel.reqs || sel.guide || sel.settings)) return
  // the run left for the all-runs page, unless its tab was closed since
  const back = lastRun && rtabs.open.includes(`${lastRun.project}/${lastRun.slug}`)
  sel = back ? { ...lastRun, list: false } : { project: null, slug: null, key: null, view: null, side: null, list: false }
  render()
})

// the 새 요청 page, from its icon or its tab
function showReqs() {
  if (sel.reqs) return
  if (!sel.list && !sel.guide && !sel.settings) lastRun = { ...sel }
  sel = { project: null, slug: null, key: null, view: null, side: null, list: false, reqs: true, rp: null, rid: null }
  render()
}

// the 워크플로우 안내 page (guide.js): its stage links change the hash; the mode and the step picked render here
$("guide").addEventListener("click", (e) => {
  if (Guide.click(e, $("guide"))) render()
})

// ---------- the 설정 page ----------
// This PC's settings, in place of the explorer and editor: the hub server
// (from the run list's hub, with its start and restart button on the hub
// PC), the domain catalog and each repository's verify commands (both from
// /api/settings, settings.js). All read only but the button: /rein:setup
// changes them.

let setInfo = null // /api/settings: { catalog, repos }
let setAt = 0 // when it was last asked for
let setLoading = false
// it is asked for again when the page is drawn after a change, at most this often
const SET_MS = 2000

async function loadSettings() {
  if (setLoading) return
  setLoading = true
  setAt = Date.now()
  try {
    const res = await fetch("/api/settings", { cache: "no-store" })
    if (res.ok) setInfo = await res.json()
  } catch {}
  setLoading = false
  if (sel.settings) renderSettings()
}

// until when the button waits for the hub it started or restarted (ms), and which
let hubStarting = 0
let hubRestarting = false

// the hub as the 설정 page names it: [tone, title]
function hubState() {
  if (Date.now() < hubStarting) return ["now", hubRestarting ? "허브 재시작 중…" : "허브 서버 켜는 중…"]
  if (hub.reachable === false) return ["work", "서버에 닿지 않음"]
  // reached, but the hub refused what waits
  if (hub.unsent > 0 && hub.error && !hub.sending) return ["work", `올리지 못함 ${hub.unsent}건`]
  if (hub.reachable) return ["done", "서버에 연결됨"]
  return ["none", "서버 확인 중"]
}

function setHub() {
  if (!hub) {
    return `<section class="sethub none"><div class="shead"><span class="sic"><span class="d"></span></span><div class="sti"><b>허브 서버를 정하지 않았습니다</b>` +
      `<span>다른 PC와 run·카탈로그를 주고받으려면 <code>/rein:setup</code>에서 허브 서버 주소를 정합니다.</span></div></div></section>`
  }
  const [tone, title] = hubState()
  const off = hub.reachable === false
  const waiting = Date.now() < hubStarting
  // the hub PC's button: shown as the status bar's was, once the uploader knows whether it reaches the hub
  const go = hub.canStart && (off || hub.reachable) ? `<button type="button" class="setbtn${off ? " warn" : ""}" data-hubgo${waiting ? " disabled" : ""}>${ICON.restart}${off ? (waiting ? "허브 서버 켜는 중…" : "허브 서버 켜기") : waiting ? "허브 재시작 중…" : "허브 재시작"}</button>` : ""
  const addr = hub.reachable ? `<a class="mono" href="${esc(hub.server)}" target="_blank" rel="noopener">${esc(hub.server)}</a>` : `<span class="mono">${esc(hub.server)}</span>`
  const warns = [
    ...hub.lost.map((l) => `다른 PC가 가져간 run: ${l.project}/${l.runId} (${l.pc})`),
    ...hub.collisions.map((c) => `이름이 겹친 run: ${c.project}/${c.runId} (${c.pc}의 다른 run)`),
    ...hub.conflicts.map((c) => `충돌: ${c.kind} ${c.path || `${c.project}/${c.runId}`}`),
  ]
  const tile = (label, value, sub) => `<div class="stile"><span>${label}</span><b>${value}</b>${sub ? `<small class="mono">${sub}</small>` : ""}</div>`
  const tiles = tile("마지막 연결", hub.lastOkAt ? `<span class="mono">${fmtDate(hub.lastOkAt)}</span>` : "없음") +
    tile("미전송 파일", `<span class="mono">${hub.unsent}건</span>`, hub.unsent > 0 ? `run ${hub.unsentRuns}개` : "") +
    tile("충돌 · 겹친 run", `<span class="mono">${warns.length}건</span>`) +
    tile("이 PC", hub.canStart ? "허브 PC" : "허브 PC 아님", hub.hubRoot ? `허브 폴더 ${esc(hub.hubRoot)}` : "")
  const issues = warns.length || hub.error
    ? `<ul class="swarn">${hub.error ? `<li>오류: ${esc(hub.error)}</li>` : ""}${warns.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>`
    : ""
  const foot = !hub.canStart
    ? "허브를 켜거나 재시작하는 일은 허브 PC의 프레임 설정에서 합니다."
    : off
      ? "허브 서버 켜기는 이 PC에서 허브를 띄웁니다. 닿으면 미전송 파일이 올라갑니다."
      : "허브 재시작은 허브를 껐다가 지금 플러그인의 코드로 다시 켭니다. 플러그인을 업데이트한 뒤 「올리지 못함」이 나오면 누릅니다. 그동안 다른 PC는 잠시 서버에 닿지 않습니다."
  return `<section class="sethub ${tone}"><div class="shead"><span class="sic"><span class="d"></span></span><div class="sti"><b>${esc(title)}</b>${addr}</div>${go}</div>` +
    `<div class="stiles">${tiles}</div>${issues}<p class="sfoot">${foot}</p></section>`
}

const setPill = (tone, text) => `<span class="spill ${tone}">${esc(text)}</span>`

function setCatalog() {
  const c = setInfo.catalog
  const at = c.at ? `허브와 맞춰 본 때 <span class="mono">${fmtDate(c.at)}</span> · 받은 파일 ${c.updated}` : "허브와 아직 맞춰 보지 않았습니다"
  const out = [`<div class="sethd"><div><h1>도메인 카탈로그</h1><p>허브 서버의 룰·지식 가운데 이 PC가 받은 것입니다. 받거나 빼는 일은 <code>/rein:setup</code>에서 합니다.</p></div><span class="smeta">${at}</span></div>`]
  if (c.conflicts.length) {
    out.push(`<section class="sbox bad"><b>충돌 ${c.conflicts.length}건: 이 PC와 허브가 같은 파일을 따로 고쳤습니다</b>` +
      c.conflicts.map((x) => `<div class="mono">${esc(x.path || x.tree)}</div>${x.copy ? `<div class="ssub">허브 사본: <span class="mono">${esc(x.copy)}</span></div>` : `<div class="ssub">허브에서는 지워졌습니다</div>`}`).join("") +
      `<div class="ssub">풀 때까지 이 파일은 허브와 맞춰지지 않습니다. <code>/rein:setup</code>에서 어느 쪽을 남길지 고릅니다.</div></section>`)
  }
  out.push(`<h2>프로젝트별 도메인</h2>`)
  const rows = c.projects.flatMap((p) => p.domains.map((d) => {
    const st = d.conflicts ? setPill("bad", `충돌 ${d.conflicts}`) : d.pathsChanged ? setPill("work", `paths 다름 ${d.pathsChanged}`) : c.at ? setPill("done", "맞음") : "—"
    return `<tr><th scope="row" class="mono">${esc(p.project)}</th><td class="mono">${esc(d.domain)}</td><td class="mono">${d.rules}</td><td class="mono">${d.knowledge}</td><td>${st}</td></tr>`
  }))
  out.push(rows.length
    ? `<table class="stbl"><thead><tr><th scope="col" style="width: 22%">프로젝트</th><th scope="col" style="width: 26%">도메인</th><th scope="col" style="width: 12%">룰</th><th scope="col" style="width: 12%">지식</th><th scope="col" style="width: 28%">허브와</th></tr></thead><tbody>${rows.join("")}</tbody></table>`
    : `<p class="snone">받은 도메인이 없습니다. <code>/rein:setup</code>에서 고릅니다.</p>`)
  if (c.pathsChanged.length) {
    out.push(`<h2>paths가 허브와 다른 룰</h2><p class="snote">룰 본문은 허브 것을 받고 <code>paths:</code>는 이 PC 것을 남겼습니다. 저장소 구조가 달라서라면 그대로 두면 됩니다.</p>` +
      `<table class="stbl"><thead><tr><th scope="col" style="width: 40%">룰</th><th scope="col" style="width: 30%">이 PC</th><th scope="col" style="width: 30%">허브</th></tr></thead><tbody>` +
      c.pathsChanged.map((x) => `<tr><th scope="row" class="mono">${esc(x.path)}</th><td><pre>${esc(x.local || "없음")}</pre></td><td><pre>${esc(x.hub || "없음")}</pre></td></tr>`).join("") + `</tbody></table>`)
  }
  const chips = (names) => `<div class="schips">${names.map((n) => `<span class="mono">${esc(n)}</span>`).join("")}</div>`
  out.push(`<h2>공용 룰 <span class="mono">${c.shared.length}</span></h2>` + (c.shared.length ? chips(c.shared) : `<p class="snone">없음</p>`))
  if (c.checkouts.length) out.push(`<h2>받아 둔 도메인 사본 <span class="mono">${c.checkouts.length}</span></h2>` + chips(c.checkouts))
  return out.join("")
}

const PROBLEM = {
  missing: "<code>.rein/config.json</code>이 없어 run이 이 저장소에 워크트리를 만들 수 없습니다. 저장소에서 <code>/rein:setup</code>으로 만듭니다.",
  invalid: "<code>.rein/config.json</code>을 JSON으로 읽을 수 없습니다. 저장소에서 <code>/rein:setup</code>으로 고칩니다.",
  gone: "저장소 폴더가 없습니다. 옮겼거나 지운 저장소입니다.",
}

function setRepo(r) {
  const head = `<div class="srhead"><h2>${esc(r.name)}</h2><span class="mono">${esc(r.path)}</span><span class="sproj">${r.projects.map(esc).join(", ")}</span></div>`
  if (r.problem) return `<section class="srepo ${r.problem === "gone" ? "gone" : "work"}">${head}<p>${PROBLEM[r.problem]}</p></section>`
  const c = r.config
  const cmds = (list) => `<div class="scmds">${list.map((x) => `<code>${esc(x)}</code>`).join("")}</div>`
  const row = (label, body) => `<span class="slbl">${label}</span>${body}`
  const rows = [row("qa", c.qa.length ? cmds(c.qa) : `<span class="snone">없음</span>`)]
  if (c.precheck.length) rows.push(row("precheck", cmds(c.precheck)))
  if (c.e2e) {
    const e = c.e2e
    const apps = e.apps.map((a) => `<tr><th scope="row" class="mono">${esc(a.name)}</th><td class="mono">${a.android ? `Android · ${esc(a.android.avd || "?")} · ${esc(a.android.package || "?")}` : esc(a.url || "—")}</td><td>${a.login ? "있음" : "없음"}</td><td class="mono">${esc(a.profile || "—")}</td></tr>`).join("")
    const hosts = (label, list, tone) => `<div class="shosts"><span>${label}</span>${list.length ? list.map((h) => `<span class="mono ${tone}">${esc(h)}</span>`).join("") : `<span class="snone">없음</span>`}</div>`
    rows.push(row("e2e", `<div class="se2e"><table class="stbl"><thead><tr><th scope="col" style="width: 20%">앱</th><th scope="col" style="width: 46%">주소</th><th scope="col" style="width: 14%">로그인</th><th scope="col" style="width: 20%">프로필</th></tr></thead><tbody>${apps}</tbody></table>` +
      hosts("운영 호스트", e.production, "bad") + hosts("백엔드", e.backends, "") + `<div class="snote">check 하나 최대 ${e.timeout || 30}분</div></div>`))
  } else rows.push(row("e2e", `<span class="snone">없음. e2e로 돌릴 앱을 정하지 않았습니다.</span>`))
  if (c.setup.length) rows.push(row("워크트리 준비", cmds(c.setup)))
  return `<section class="srepo">${head}<div class="srows">${rows.join("")}</div></section>`
}

function setConfig() {
  const head = `<div class="sethd"><div><h1>프로젝트 검증 명령</h1><p>run이 작업한 저장소마다 <code>.rein/config.json</code>의 내용입니다. 고치는 일은 그 저장소에서 <code>/rein:setup</code>으로 합니다. 로그인 문장은 보이지 않습니다.</p></div></div>`
  if (!setInfo.repos.length) return head + `<p class="snone">run이 작업한 저장소가 아직 없습니다.</p>`
  return head + setInfo.repos.map(setRepo).join("")
}

function renderSettings() {
  const part = sel.part
  const tail = {
    hub: hub ? `<span class="d ${hubState()[0]}"></span>` : "",
    catalog: setInfo && setInfo.catalog.conflicts.length ? `<span class="sbad">충돌 ${setInfo.catalog.conflicts.length}</span>` : "",
    config: setInfo ? `<span class="n">${setInfo.repos.length}</span>` : "",
  }
  const nav = SET_PARTS.map(([k, name]) => `<a href="#${SET_HASH}/${k}" class="${k === part ? "on" : ""}">${name}${tail[k]}</a>`).join("")
  const body = part === "hub"
    ? `<div class="sethd"><div><h1>허브 서버</h1><p>다른 PC와 run·카탈로그를 주고받는 서버입니다. 주소는 <code>/rein:setup</code>에서 정합니다.</p></div></div>${setHub()}`
    : !setInfo ? `<p class="snone">불러오는 중…</p>` : part === "catalog" ? setCatalog() : setConfig()
  setHTML($("settings"), `<nav class="setnav" aria-label="설정 목차"><div class="sh">설정</div>${nav}</nav><div class="setmain">${body}</div>`)
}

// the hub PC's button: the frame server starts the hub, or stops it and
// starts it again while it runs, and the page turns when the uploader
// reaches it
$("settings").addEventListener("click", async (e) => {
  if (!e.target.closest("[data-hubgo]") || Date.now() < hubStarting) return
  hubRestarting = !!hub && hub.reachable !== false
  hubStarting = Date.now() + 15000
  render()
  setTimeout(render, 15000)
  try {
    const res = await fetch(hubRestarting ? "/api/hub/restart" : "/api/hub/start", { method: "POST" })
    if (!res.ok) throw new Error(String(res.status))
  } catch {
    hubStarting = 0
    render()
  }
})

// ---------- the new-request page ----------
// A request written here before a run exists (view.js "requests written in
// the frame"): the list of requests on the left, the one picked in a form on
// the right. The form is drawn only when the request changes or after a
// save, so the list's refreshes on each change event leave the typing alone.

let rq = null // the request in the form: { project, id, doc, born, dirty, busy, up, err, ferr, del, copied, flash }
let rqLast = null // { project, id } the page showed last, shown again on return
let rqTo = null // "<project>/<id>" being opened
let rqNew = null // the project 「+ 새 요청」 makes a request in; the form's choice moves it
let rqErr = null // why 「+ 새 요청」 made none
let onReqs = false // whether the page was shown at the last render
let dataAt = 0 // when the run list on hand was asked for
let formKey = null // what the form shows: "<project>/<id>", "" for none

const RQ_IMAGE = /^request-\d+\.[a-z]+$/
const RQ_LINE = /^!\[[^\]\n]*\]\(brief\/(request-\d+\.[a-z]+)\)$/
const rqKey = (p, id) => `${p}/${id}`
const rqUrl = (r, name) => `/reqfiles/${[r.project, r.id, name].map(enc).join("/")}`
// a name is given to another image when a save numbers them again or an upload
// takes the name of one a save removed, and the page shows an image it loaded
// before under the same URL whatever no-store says: each figure gets its own URL
let rqFigN = 0
const figHtml = (url, name) => `<figure contenteditable="false" data-name="${esc(name)}"><img src="${esc(`${url}?v=${++rqFigN}`)}" alt="" draggable="false"><figcaption>${esc(name)}</figcaption><button type="button" class="x" data-qrmfig aria-label="이미지 빼기">×</button></figure>`
const rqFig = (r, name) => figHtml(rqUrl(r, name), name)

// the body as the editor shows it: a line per row, an image where its
// reference (line) stands, drawn by fig (the 추가 기록 form's are in followup/)
function bodyHtml(r, body, line = RQ_LINE, fig = rqFig) {
  if (!body.trim()) return ""
  return body.split("\n").map((l) => {
    const m = line.exec(l.trim())
    return m ? fig(r, m[1]) : `<div>${l ? esc(l) : "<br>"}</div>`
  }).join("")
}

// the editor e as the body: each row a line, each image ![](<dir>/<name>) on a line of its own
function editorBody(e = $("qed"), dir = "brief") {
  if (!e) return ""
  const BLOCK = /^(DIV|P|LI|H\d|PRE|BLOCKQUOTE)$/
  const text = (n) => {
    if (n.nodeType === 3) return n.nodeValue
    if (n.nodeName === "BR") return "\n"
    if (n.nodeName === "FIGURE") return `\n![](${dir}/${n.dataset.name})\n`
    let s = ""
    for (const c of n.childNodes) s += (BLOCK.test(c.nodeName) && s && !s.endsWith("\n") ? "\n" : "") + text(c)
    return s
  }
  const lines = []
  let inline = null // text and inline nodes at the top run together as one row
  const flush = () => {
    if (inline !== null) lines.push(inline)
    inline = null
  }
  for (const n of e.childNodes) {
    if (n.nodeName === "FIGURE") {
      flush()
      lines.push(`![](${dir}/${n.dataset.name})`)
    } else if (BLOCK.test(n.nodeName)) {
      flush()
      lines.push(text(n).replace(/\n$/, ""))
    } else inline = (inline || "") + text(n)
  }
  flush()
  return lines.join("\n").replace(/ /g, " ")
}

// the list's title as the server makes it (view.js requestTitle)
const titleOf = (body) => (body.split("\n").map((l) => l.replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, "").trim()).find((l) => l !== "") || "").replace(/^[-*+#>\s]+/, "").slice(0, 80)

async function postReq(body) {
  let res
  try {
    res = await fetch("/api/requests", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  } catch {
    throw new Error("프레임 서버에 닿지 않습니다.")
  }
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.error || `(${res.status})`)
  return j
}

// a file into the request's brief/: an image of the body, named by the server, or a file as named
async function uploadReq(r, file, image) {
  const q = `project=${enc(r.project)}&id=${enc(r.id)}&${image ? "image=1" : `name=${enc(file.name)}`}`
  let res
  try {
    res = await fetch(`/api/requests/upload?${q}`, { method: "POST", headers: { "content-type": file.type || "application/octet-stream" }, body: file })
  } catch {
    throw new Error("프레임 서버에 닿지 않습니다.")
  }
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.error || `(${res.status})`)
  return j
}

function renderRequests() {
  const all = allRequests()
  const has = (k) => all.some((q) => rqKey(q.project, q.id) === k)
  let want = sel.rid && sel.rp ? rqKey(sel.rp, sel.rid) : rqLast ? rqKey(rqLast.project, rqLast.id) : null
  // a request just made is kept until a run list asked for after it names it;
  // any other one missing has left (deleted, or its run opened)
  const young = want && ((rq && rqKey(rq.project, rq.id) === want && rq.born > dataAt) || rqTo === want)
  if (want && !has(want) && !young) want = null
  if (!want && all[0]) want = rqKey(all[0].project, all[0].id)
  const [wp, wid] = want ? [want.slice(0, want.lastIndexOf("/")), want.slice(want.lastIndexOf("/") + 1)] : [null, null]
  sel.rp = wp
  sel.rid = wid
  const names = data.map((p) => p.name)
  // until the person picks one: the project of the run they came from, else of the request shown
  if (!names.includes(rqNew)) rqNew = (lastRun && lastRun.slug && names.includes(lastRun.project) && lastRun.project) || (wp && names.includes(wp) && wp) || names[0] || null
  const groups = data.filter((p) => p.requests.length).map((p) =>
    `<div class="qgh">${esc(p.name)} <span class="c">${p.requests.length}</span></div>` +
    p.requests.map((q) => {
      const sent = q.state === "sent"
      return `<button type="button" class="qitem${rqKey(p.name, q.id) === want ? " on" : ""}" data-p="${esc(p.name)}" data-id="${esc(q.id)}">` +
        `<span class="t">${esc(q.title || "제목 없는 요청")}</span>` +
        `<span class="m">${esc(q.id)} <span class="qpill ${sent ? "sent" : "draft"}">${sent ? "전송됨 · 세션 대기" : "작성 중"}</span></span></button>`
    }).join("")).join("")
  setHTML($("qlist"), `<div class="qnew"><button type="button" class="qnewbtn" data-qnew${rqNew ? "" : " disabled"}>+ 새 요청</button></div>` +
    (rqErr ? `<div class="qerr">${esc(rqErr)}</div>` : "") + groups +
    `<div class="qnote">run이 열리면 요청은 이 목록에서 사라지고 run 탭으로 열립니다.</div>`)
  if (!want) {
    rq = null
    if (formKey !== "") {
      formKey = ""
      $("qform").innerHTML = `<div class="qhd"><h1>보낼 요청이 없습니다</h1><p>왼쪽의 「+ 새 요청」으로 시작하세요.</p></div>`
    }
    return
  }
  if ((!rq || rqKey(rq.project, rq.id) !== want) && rqTo !== want) openRequest(wp, wid)
}

// show a request in the form; the one shown before is saved first when it was changed
async function openRequest(project, id, born = 0) {
  const k = rqKey(project, id)
  rqTo = k
  const prev = rq
  // one gone from the list (its run opened) is not saved: its folder is no more
  const gone = prev && !allRequests().some((q) => q.project === prev.project && q.id === prev.id)
  if (prev && prev.doc && prev.dirty && !gone) {
    await saveRequest(prev)
    // it could not be saved: it stays, with what went wrong
    if (prev.dirty) {
      rqTo = null
      if (rq === prev) {
        sel.rp = prev.project
        sel.rid = prev.id
        if (sel.reqs) render()
      }
      return
    }
  }
  if (rqTo !== k) return
  const r = { project, id, doc: null, born, dirty: false, busy: true, up: 0, err: null, ferr: null, del: false, copied: null, flash: null, focus: born > 0 }
  rq = r
  rqLast = { project, id }
  drawForm()
  try {
    const res = await fetch(`/api/request?project=${enc(project)}&id=${enc(id)}`, { cache: "no-store" })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(res.status === 404 ? "이 요청이 없습니다. 지워졌거나 run이 열렸습니다." : j.error || `(${res.status})`)
    r.doc = { body: typeof j.body === "string" ? j.body : "", ref: typeof j.ref === "string" ? j.ref : "", branch: typeof j.branch === "string" ? j.branch : "", state: j.state === "sent" ? "sent" : "draft", files: Array.isArray(j.files) ? j.files : [] }
  } catch (e) {
    r.err = `요청을 불러오지 못했습니다. ${e.message}`
  }
  r.busy = false
  if (rqTo === k) rqTo = null
  if (rq === r) drawForm()
}

// the whole form, from what the server answered last
function drawForm() {
  const r = rq
  const f = $("qform")
  formKey = rqKey(r.project, r.id)
  if (!r.doc) {
    f.innerHTML = `<div class="qhd"><h1>새 요청 <span class="mono qid">${esc(r.id)}</span></h1><p>${r.err ? esc(r.err) : "불러오는 중…"}</p></div>`
    return
  }
  f.innerHTML = `<div class="qhd"><h1>새 요청 <span class="mono qid">${esc(r.id)}</span></h1>
    <p>spec에 넘길 내용을 채우고 전송하면 Claude Code 세션에 붙여 넣을 명령이 복사됩니다.</p></div>
  <div class="qrow2 qrow3">
    <div class="qf">${projectField(r)}
      <span class="hint">이 프로젝트 저장소에서 연 세션만 받습니다.${projectNames().length > 1 ? " 바꾸면 그 프로젝트의 다음 번호로 옮깁니다." : ""}</span></div>
    <div class="qf"><label for="qref">참조 번호 <span class="opt">선택</span></label>
      <input id="qref" class="mono" maxlength="100" autocomplete="off" placeholder="#42, ISSUE-123" value="${esc(r.doc.ref)}">
      <span class="hint">비우면 spec이 물어봅니다. 커밋 메시지에 들어갑니다.</span></div>
    <div class="qf"><label for="qbr">브랜치 <span class="opt">선택</span></label>
      <input id="qbr" class="mono" maxlength="100" autocomplete="off" spellcheck="false" placeholder="develop" value="${esc(r.doc.branch)}">
      <span class="hint">run이 이 브랜치에서 시작하고 커밋도 여기로 들어갑니다. 저장소에 없으면 그 저장소는 지금 브랜치에서. 비우면 모두 지금 브랜치에서.</span></div>
  </div>
  <div class="qf"><span class="lb" id="qedl">요청 본문 <span class="star">*</span></span>
    <div class="qed" id="qed" contenteditable="true" role="textbox" aria-multiline="true" aria-labelledby="qedl" data-ph="무엇을 바꾸거나 고칠지 적어 주세요. 캡처는 쓰는 도중 그 자리에 Ctrl+V로 붙여 넣습니다.">${bodyHtml(r, r.doc.body)}</div>
    <div class="qtools"><span><kbd>Ctrl</kbd>+<kbd>V</kbd> 커서 자리에 이미지 넣기</span><span>이미지 파일을 본문으로 끌어 놓아도 됩니다</span><span>서식은 빼고 글자만 붙습니다</span></div></div>
  <div class="qf"><span class="lb">기획서·참고 파일 <span class="opt">선택 · run이 열리면 brief/로 옮김</span></span>
    <div class="qdrop" id="qdrop">
      <div class="cta"><button type="button" class="pk" data-qpick>파일 고르기</button><span>또는 여기로 끌어 놓기</span><input type="file" id="qfi" multiple hidden></div>
      <div id="qfiles"></div></div></div>
  <div id="qout"></div>
  <div class="qbar" id="qbar"></div>`
  drawFiles()
  drawOut()
  drawBar()
  if (r.focus) {
    r.focus = false
    $("qed").focus()
  }
}

const projectNames = () => data.map((p) => p.name)

// the project of the request: a choice when there are more than one
function projectField(r) {
  const all = projectNames()
  if (all.length < 2) return `<span class="lb">프로젝트</span><div class="qfix mono">${esc(r.project)}</div>`
  return `<label for="qpj">프로젝트</label><select id="qpj" class="mono">${all.map((n) => `<option${n === r.project ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>`
}

const EXT_CLS = { pdf: "pdf", ppt: "ppt", pptx: "ppt", xls: "xls", xlsx: "xls", csv: "xls" }
function drawFiles() {
  const r = rq
  const el = $("qfiles")
  if (!r || !r.doc || !el) return
  const added = r.doc.files.filter((x) => !RQ_IMAGE.test(x.name))
  setHTML(el, (added.length ? `<div class="files">${added.map((x) => {
    const ext = extOf(x.name)
    return `<div class="file"><span class="ic ${EXT_CLS[ext] || (IMAGE.has(ext) ? "img" : "")}">${esc((ext || "file").toUpperCase().slice(0, 4))}</span>` +
      `<span class="nm">${esc(x.name)}</span><span class="sz">${esc(fmtSize(Number(x.size) || 0))}</span>` +
      `<button type="button" class="x" data-qunfile="${esc(x.name)}" aria-label="${esc(x.name)} 빼기">×</button></div>`
  }).join("")}</div>` : "") + (r.up ? `<div class="hint">올리는 중…</div>` : "") + (r.ferr ? `<div class="qerr">${esc(r.ferr)}</div>` : ""))
}

// the card a sent request shows: the command to paste, and where
function drawOut() {
  const r = rq
  const el = $("qout")
  if (!r || !r.doc || !el) return
  if (r.doc.state !== "sent") return setHTML(el, "")
  const cmd = `/rein:spec ${r.id}`
  setHTML(el, `<div class="qsent">
    <h2>✓ ${esc(r.id)} 전송됨${r.copied === true ? " · 명령을 복사했습니다" : ""}</h2>
    <div class="qcmd"><code>${esc(cmd)}</code><button type="button" class="qbtn" data-qcopy>복사</button></div>
    ${r.copied === false ? `<div class="qerr">클립보드에 넣지 못했습니다. 위 명령을 직접 복사하세요.</div>` : ""}
    <ol><li><b>${esc(r.project)}</b> 저장소에서 연 Claude Code 세션(새 세션도 됨)에 붙여 넣으세요.</li>
      <li>뒤에 말을 덧붙이면 요청 본문 뒤에 이어 붙습니다.</li>
      <li>run이 열릴 때까지는 여기서 고칠 수 있습니다.</li></ol></div>`)
}

function drawBar() {
  const r = rq
  const el = $("qbar")
  if (!r || !r.doc || !el) return
  const ok = editorBody().trim() !== ""
  const wait = r.busy || r.up > 0
  const why = r.err ? `<span class="why bad">${esc(r.err)}</span>` : !ok ? `<span class="why">요청 본문을 쓰면 보낼 수 있습니다.</span>` : `<span class="why"></span>`
  setHTML(el, `<button type="button" class="qbtn del${r.del ? " sure" : ""}" data-qdel${wait ? " disabled" : ""}>${r.del ? "정말 삭제?" : "삭제"}</button>` +
    `<span class="sp"></span>${why}` +
    `<button type="button" class="qbtn" data-qsave${wait ? " disabled" : ""}>${r.flash || "임시 저장"}</button>` +
    `<button type="button" class="qbtn pri" data-qsend${!ok || wait ? " disabled" : ""}>${r.doc.state === "sent" ? "고쳐서 다시 전송" : "Claude에게 전송"}</button>`)
}

// after an edit: the placeholder back on an empty body, the list's title, the send button
function syncRequest() {
  const r = rq
  const e = $("qed")
  if (!r || !r.doc || !e) return
  r.dirty = true
  if (!e.textContent.trim() && !e.querySelector("figure")) e.innerHTML = ""
  const it = $("qlist").querySelector(".qitem.on .t")
  if (it) it.textContent = titleOf(editorBody()) || "제목 없는 요청"
  drawBar()
}

// the editor, 참조, 브랜치 and the project are held while a save is out, so what is typed is not
// drawn over by the answer, whose image names may have changed
function holdForm(on) {
  const e = $("qed")
  const ref = $("qref")
  if (e) e.contentEditable = on ? "false" : "true"
  if (ref) ref.disabled = on
  if ($("qbr")) $("qbr").disabled = on
  if ($("qpj")) $("qpj").disabled = on
}

// save the request in the form (send marks it sent); the form is drawn again
// from the answer, since the server numbers the images again
async function saveRequest(r = rq, send = false) {
  if (!r || !r.doc || r.busy || r.up > 0) return
  const body = editorBody()
  const ref = $("qref") ? $("qref").value : r.doc.ref
  const branch = $("qbr") ? $("qbr").value : r.doc.branch
  r.busy = true
  r.err = null
  holdForm(true)
  drawBar()
  try {
    const j = await postReq({ op: "save", project: r.project, id: r.id, ref, branch, body, ...(send ? { send: true } : {}) })
    r.doc = { ...r.doc, body: j.body, ref: j.ref, branch: typeof j.branch === "string" ? j.branch : "", state: j.state === "sent" ? "sent" : "draft" }
    r.dirty = false
    if (!send) r.flash = "저장됨"
  } catch (e) {
    r.err = `저장하지 못했습니다. ${e.message}`
  }
  r.busy = false
  if (rq === r) {
    if (r.err) {
      holdForm(false)
      drawBar()
    } else drawForm()
    if (r.flash) setTimeout(() => {
      r.flash = null
      if (rq === r) drawBar()
    }, 1200)
  }
  // not after a failure: the run list renders, and leaving the page would save again
  if (!r.err) load()
}

// leaving the page: what was changed is saved
function leaveRequest() {
  if (rq && rq.dirty) saveRequest(rq)
}

// the command goes to the clipboard on the click, while the browser lets it
function copyCmd(r) {
  const done = (ok) => {
    r.copied = ok
    if (rq === r) drawOut()
  }
  try {
    navigator.clipboard.writeText(`/rein:spec ${r.id}`).then(() => done(true), () => done(false))
  } catch {
    done(false)
  }
}

async function newRequest() {
  const project = rqNew
  if (!project) return
  rqErr = null
  let j
  try {
    j = await postReq({ op: "create", project })
  } catch (e) {
    rqErr = `요청을 만들지 못했습니다. ${e.message}`
    return renderRequests()
  }
  // shown in the list at once; the next run list brings it from the server
  const p = data.find((x) => x.name === project)
  if (p && !p.requests.some((q) => q.id === j.id)) p.requests.unshift({ id: j.id, state: "draft", title: "", at: null })
  sel.rp = project
  sel.rid = j.id
  openRequest(project, j.id, Date.now())
  render()
}

// to another project, under its next number; what was changed is saved first
async function moveRequest(r, to) {
  const back = () => { if (rq === r && $("qpj")) $("qpj").value = r.project }
  if (!r.doc || r.busy || r.up > 0 || to === r.project) return back()
  if (r.dirty) {
    await saveRequest(r)
    if (r.dirty || rq !== r) return back()
  }
  r.busy = true
  r.err = null
  holdForm(true)
  drawBar()
  let j
  try {
    j = await postReq({ op: "move", project: r.project, id: r.id, to })
  } catch (e) {
    r.busy = false
    r.err = `프로젝트를 바꾸지 못했습니다. ${e.message}`
    if (rq === r) {
      holdForm(false)
      back()
      drawBar()
    }
    return
  }
  const from = data.find((x) => x.name === r.project)
  const item = from && from.requests.find((q) => q.id === r.id)
  if (from) from.requests = from.requests.filter((q) => q.id !== r.id)
  const dest = data.find((x) => x.name === to)
  if (dest && !dest.requests.some((q) => q.id === j.id)) dest.requests.unshift({ ...(item || { state: r.doc.state, title: "", at: null }), id: j.id })
  r.project = to
  r.id = j.id
  // kept in the list until a run list asked for after the move names it
  r.born = Date.now()
  r.busy = false
  r.copied = null
  rqLast = { project: to, id: j.id }
  rqNew = to
  sel.rp = to
  sel.rid = j.id
  if (rq === r) drawForm()
  render()
  load()
}

async function deleteRequest(r) {
  r.busy = true
  r.del = false
  drawBar()
  try {
    await postReq({ op: "delete", project: r.project, id: r.id })
  } catch (e) {
    r.busy = false
    r.err = `지우지 못했습니다. ${e.message}`
    return drawBar()
  }
  const p = data.find((x) => x.name === r.project)
  if (p) p.requests = p.requests.filter((q) => q.id !== r.id)
  if (rq === r) rq = null
  rqLast = null
  sel.rp = sel.rid = null
  render()
  load()
}

// images into the body at the caret: after the line it is on (an empty line
// takes them in its place), with an empty line after them for the caret
async function insertImages(files, range) {
  const r = rq
  const e = $("qed")
  if (!r || !r.doc || !e || r.busy) return
  const at = imageSlot(e, range)
  r.up++
  r.ferr = null
  drawBar()
  const names = []
  for (const f of files) {
    try {
      names.push((await uploadReq(r, f, true)).name)
    } catch (err) {
      r.err = `이미지를 넣지 못했습니다. ${err.message}`
    }
  }
  r.up--
  if (rq !== r || !$("qed")) return
  if (names.length) {
    putFigs(e, at, names.map((n) => rqFig(r, n)))
    syncRequest()
  } else drawBar()
}

// where images go in the editor e for the caret range: before the node
// answered (null: at the end), after the line the caret is on; an empty
// line is taken in their place
function imageSlot(e, range) {
  let block = range && e.contains(range.startContainer) ? range.startContainer : null
  if (block === e) return e.childNodes[range.startOffset] || null
  if (!block) return null
  while (block.parentNode !== e) block = block.parentNode
  return block.nodeName === "DIV" && !block.textContent.trim() && !block.querySelector("figure") ? block : block.nextSibling
}

// the figures into the editor e before at, with an empty line after them for the caret
function putFigs(e, at, figs) {
  if (at && at.parentNode !== e) at = null
  for (const html of figs) {
    const t = document.createElement("template")
    t.innerHTML = html
    e.insertBefore(t.content.firstChild, at)
  }
  let after = at && at.nodeName === "DIV" && !at.textContent.trim() && !at.querySelector("figure") ? at : null
  if (!after) {
    after = document.createElement("div")
    after.innerHTML = "<br>"
    e.insertBefore(after, at)
  }
  e.focus()
  const rg = document.createRange()
  rg.setStart(after, 0)
  rg.collapse(true)
  const s = getSelection()
  s.removeAllRanges()
  s.addRange(rg)
}

async function addFiles(files) {
  const r = rq
  if (!r || !r.doc || !files.length) return
  r.up++
  r.ferr = null
  drawFiles()
  drawBar()
  const bad = []
  for (const f of files) {
    try {
      const j = await uploadReq(r, f, false)
      r.doc.files.push({ name: j.name, size: j.size })
    } catch (e) {
      bad.push(`${f.name}: ${e.message}`)
    }
  }
  r.up--
  if (bad.length) r.ferr = `올리지 못한 파일 — ${bad.join(" · ")}`
  if (rq === r) {
    drawFiles()
    drawBar()
  }
}

async function unfile(r, name) {
  r.ferr = null
  try {
    await postReq({ op: "unfile", project: r.project, id: r.id, name })
    r.doc.files = r.doc.files.filter((x) => x.name !== name)
  } catch (e) {
    r.ferr = `빼지 못했습니다. ${e.message}`
  }
  if (rq === r) drawFiles()
}

const caretRange = () => {
  const s = getSelection()
  return s.rangeCount ? s.getRangeAt(0) : null
}

$("reqs").addEventListener("click", (e) => {
  const t = e.target.closest("button")
  const r = rq
  // the two-step delete goes back on a click anywhere else
  if (r && r.del && !(t && t.hasAttribute("data-qdel"))) {
    r.del = false
    drawBar()
  }
  if (!t) return
  if (t.hasAttribute("data-qnew")) return newRequest()
  if (t.classList.contains("qitem")) {
    sel.rp = t.dataset.p
    sel.rid = t.dataset.id
    return render()
  }
  if (!r || !r.doc) return
  if (t.hasAttribute("data-qrmfig")) {
    if (r.busy) return
    t.closest("figure").remove()
    return syncRequest()
  }
  if (t.hasAttribute("data-qpick")) return $("qfi").click()
  if (t.dataset.qunfile) return unfile(r, t.dataset.qunfile)
  if (t.hasAttribute("data-qdel")) {
    if (!r.del) {
      r.del = true
      return drawBar()
    }
    return deleteRequest(r)
  }
  if (t.hasAttribute("data-qsave")) return saveRequest(r)
  if (t.hasAttribute("data-qsend")) {
    copyCmd(r)
    return saveRequest(r, true)
  }
  if (t.hasAttribute("data-qcopy")) copyCmd(r)
})

$("reqs").addEventListener("input", (e) => {
  if (e.target.id === "qed") syncRequest()
  else if ((e.target.id === "qref" || e.target.id === "qbr") && rq) rq.dirty = true
})

$("reqs").addEventListener("change", (e) => {
  if (e.target.id === "qpj" && rq) moveRequest(rq, e.target.value)
  else if (e.target.id === "qfi") {
    addFiles([...e.target.files])
    e.target.value = ""
  }
})

// the text nodes of a pasted html, each with whether it is bold there: the
// nearest font-weight set inline decides, before the <b> or <strong> around it
function boldRuns(html) {
  const bold = (el) => {
    for (; el; el = el.parentElement) {
      const w = el.style ? el.style.fontWeight : ""
      if (w) return /^bold/.test(w) || Number(w) >= 600
      if (/^(B|STRONG)$/.test(el.nodeName)) return true
    }
    return false
  }
  const d = new DOMParser().parseFromString(html, "text/html")
  const walk = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT)
  const runs = []
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement
    if (!/^(STYLE|SCRIPT)$/.test(el.nodeName)) runs.push({ s: walk.currentNode.nodeValue, bold: bold(el) })
  }
  return runs
}

// paste and drop into a body editor (#<ed>) and its file box (#<box>) under
// root: an image goes in at the caret, text as text only (pasted bold as
// **bold**), a file into the box. h.ready(edit) says whether the form takes
// files (and, with edit, whether the editor takes them now);
// h.images(files, range), h.files(files).
function wireEditor(root, ed, box, h) {
  root.addEventListener("paste", (e) => {
    if (!e.target.closest || !e.target.closest(`#${ed}`)) return
    e.preventDefault()
    if (!h.ready(true)) return
    const imgs = [...(e.clipboardData ? e.clipboardData.files : [])].filter((f) => f.type.startsWith("image/"))
    if (imgs.length) return h.images(imgs, caretRange())
    const text = e.clipboardData ? e.clipboardData.getData("text/plain") : ""
    const html = text ? e.clipboardData.getData("text/html") : ""
    if (text) document.execCommand("insertText", false, html ? Md.bold(text, boldRuns(html)) : text)
  })
  const zone = (e) => (e.target.closest ? e.target.closest(`#${box}, #${ed}`) : null)
  root.addEventListener("dragover", (e) => {
    const d = zone(e)
    if (!d) return
    e.preventDefault()
    d.classList.add("over")
  })
  root.addEventListener("dragleave", (e) => {
    const d = zone(e)
    if (d && !d.contains(e.relatedTarget)) d.classList.remove("over")
  })
  root.addEventListener("drop", (e) => {
    const d = zone(e)
    if (!d) return
    e.preventDefault()
    d.classList.remove("over")
    if (!h.ready(false)) return
    if (d.id === box) return h.files([...e.dataTransfer.files])
    if (!h.ready(true)) return
    // the drop point becomes the caret, for the image or the text dropped
    const rg = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null
    if (rg) {
      const s = getSelection()
      s.removeAllRanges()
      s.addRange(rg)
    }
    const imgs = [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/"))
    if (imgs.length) return h.images(imgs, rg)
    const text = e.dataTransfer.getData("text/plain")
    if (text && !e.dataTransfer.files.length) document.execCommand("insertText", false, text)
  })
}

wireEditor($("reqs"), "qed", "qdrop", { ready: (edit) => !!rq && !!rq.doc && !(edit && rq.busy), images: insertImages, files: addFiles })

// keepalive carries at most 64 KB, and a save or upload in flight may not
// finish: then the browser asks before the page goes
addEventListener("beforeunload", (e) => {
  const r = rq
  if (!r || !r.doc || !r.dirty) return
  if (r.busy || r.up > 0 || new Blob([editorBody()]).size > 60 * 1024) e.preventDefault()
})

// closing or reloading the page keeps what was typed
addEventListener("pagehide", () => {
  const r = rq
  if (!r || !r.doc || !r.dirty || r.busy || r.up > 0) return
  try {
    fetch("/api/requests", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "save", project: r.project, id: r.id, ref: $("qref") ? $("qref").value : r.doc.ref, branch: $("qbr") ? $("qbr").value : r.doc.branch, body: editorBody() }) })
  } catch {}
})

// ---------- 추가 기록 (followup/): what reached a run after it opened ----------
// The page lists a run's records newest first (view.js "추가 기록"); a record
// is added or changed in a form over the page, whose body is the 새 요청
// editor's. A record to apply is handed to a session by the command
// /rein:followup <slug>, copied here.

let fu = null // the form: { project, state, slug, stage, rec (the record changed, or null), n (its number, or one an upload reserved), kind, files, busy, up, err, ferr, q }
let fuSent = null // { id: "<project>/<slug>", copied } of the run whose command was copied last
let fuDel = null // "<project>/<slug>/<n>" of the record asked once to be deleted

const fuRecords = (run) => (Array.isArray(run.followup) ? run.followup.filter((x) => x && Number.isInteger(x.n)) : [])
const fuWaits = (x) => x.kind === "apply" && x.status === "pending"
const fuOpenRec = (x) => x.kind === "keep" || x.status === "pending"
const FU_LINE = /^!\[[^\]\n]*\]\(followup\/(\d+-image-\d+\.[a-z]+)\)$/
const fuFig = (f, name) => figHtml(fileUrl(f, `followup/${name}`), name)
// a record's file as the person named it: without its "<n>-"
const fuName = (x, name) => name.slice(String(x.n).length + 1)
// a record's title; the first line of its body until the server has titled it, or when it could not
const fuTitle = (x) => {
  if (x.title) return x.title
  const line = String(x.body || "").split("\n").map((l) => l.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/^[\s#>*-]+/, "").replace(/\*\*/g, "").trim()).find(Boolean) || "이미지"
  return line.length > 60 ? `${line.slice(0, 60)}…` : line
}
const FU_STATUS = { pending: ["wait", "반영 대기"], done: ["done", "반영됨"], declined: ["no", "반영 안 함"] }

// the explorer's row of the 추가 기록, under the request
function fuRow(run) {
  const a = run.arts.find((x) => x.fu)
  if (!a) return ""
  return `<button type="button" class="art fu${sel.key === FU_KEY ? " on" : ""}${a.wait ? " w" : ""}" data-fu title="followup/">${ICON.comment}<span class="ko">추가 기록</span>` +
    (a.wait ? `<span class="fwait" title="반영 대기 ${a.wait}건">대기 ${a.wait}</span>` : "") + `<span class="ext">${a.n || ""}</span></button>`
}

function renderFollowup(run, a) {
  const main = $("main")
  const id = [run.project, run.state, run.slug, FU_KEY].join("/")
  if (!shown || shown.id !== id) {
    shown = { id, sig: "" }
    doc = null
    drawn = null
    ui = {}
  }
  const recs = fuRecords(run).sort((x, y) => y.n - x.n)
  const wait = recs.filter(fuWaits).length
  const active = run.state === "active"
  const head = `<div class="fuhd"><h1>추가 기록 <span class="c">${recs.length}</span></h1><span class="sp"></span>` +
    (ro ? "" : `<button type="button" class="qbtn" data-fuadd>+ 기록 추가</button>`) +
    (!ro && active && wait ? `<button type="button" class="qbtn pri" data-fusend>Claude에게 전송 · 대기 ${wait}</button>` : "") + `</div>`
  const lead = `<p class="fulead">run이 열린 뒤 더한 회의·문의·추가 요청입니다. 「반영 필요」는 전송하면 메인 세션이 1-spec에 반영합니다.` +
    (active || ro ? "" : " 닫힌 run에는 「보관」 기록만 더합니다.") + `</p>`
  const sent = fuSent && fuSent.id === runId(run) ? fuSentCard(run) : ""
  const cards = recs.length ? `<div class="futl">${recs.map((x) => fuCard(run, x)).join("")}</div>` : `<div class="fuempty">아직 기록이 없습니다.${ro ? "" : " 회의 내용, 문의, 추가 요청을 「+ 기록 추가」로 남기세요."}</div>`
  setHTML(main, crumb(run, a, "fu") + `<div class="pane"><div class="fupage">${head}${lead}${sent}${cards}</div></div>`)
}

// a record on the timeline: when it was added, its number on the line, its card
function fuCard(run, x) {
  const [cls, label] = x.kind === "keep" ? ["keep", "보관"] : FU_STATUS[x.status] || FU_STATUS.pending
  const href = linkHref(run)
  const files = (x.files || []).map((name) => {
    const [act, how] = fileAct(name)
    return `<a class="fuatt" href="${fileUrl(run, `followup/${name}`)}" ${act} title="${how}">${esc(fuName(x, name))}</a>`
  }).join("")
  const [day, time] = fmtDate(x.at).split(" ")
  const when = `<b>${day}</b>` + [time, x.stage && `${esc(shortOf(x.stage))} 중`, x.by === "session" && "세션이 적음"].filter(Boolean).map((s) => `<span>${s}</span>`).join("")
  const note = x.note ? `<div class="funote"><b>Rein</b> · ${Md.inline(String(x.note), { href })}${x.doneAt ? ` <span class="t">(${fmtDate(x.doneAt)})</span>` : ""}</div>` : ""
  const key = `${runId(run)}/${x.n}`
  const acts = !ro && fuOpenRec(x)
    ? `<div class="fuacts"><button type="button" data-fuedit="${x.n}">고치기</button><button type="button" class="del${fuDel === key ? " sure" : ""}" data-fudel="${x.n}">${fuDel === key ? "정말 지우기?" : "지우기"}</button></div>`
    : ""
  return `<div class="furec"><div class="fuwhen">${when}</div><div class="fuline"><span class="fun ${cls}">#${x.n}</span></div>` +
    `<div class="fucard"><div class="fuch"><b class="t">${esc(fuTitle(x))}</b><span class="fuchip ${cls}">${label}</span></div>` +
    `<div class="fubody doc">${Md.render(String(x.body || ""), { href })}</div>` +
    (files ? `<div class="fufiles">${files}</div>` : "") + note + acts + `</div></div>`
}

// the command to paste into a session, after it was copied
function fuSentCard(run) {
  const cmd = `/rein:followup ${run.slug}`
  return `<div class="qsent fusent"><h2>${fuSent.copied ? "✓ 명령을 복사했습니다" : "전송할 명령"}</h2>
    <div class="qcmd"><code>${esc(cmd)}</code><button type="button" class="qbtn" data-fucopy>복사</button><button type="button" class="qbtn" data-fusentx>닫기</button></div>
    ${fuSent.copied === false ? `<div class="qerr">클립보드에 넣지 못했습니다. 위 명령을 직접 복사하세요.</div>` : ""}
    <ol><li>이 run을 맡은 Claude Code 세션(다른 세션도 됨)에 붙여 넣으세요.</li>
      <li>세션이 반영 대기 기록을 모두 읽고 처리한 뒤, 기록마다 「반영됨」이나 「반영 안 함」과 메모를 남깁니다.</li></ol></div>`
}

// the command goes to the clipboard on the click, while the browser lets it
function copyFu(run) {
  const id = runId(run)
  fuSent = { id, copied: null }
  const done = (ok) => {
    if (!fuSent || fuSent.id !== id) return
    fuSent.copied = ok
    render()
  }
  try {
    navigator.clipboard.writeText(`/rein:followup ${run.slug}`).then(() => done(true), () => done(false))
  } catch {
    done(false)
  }
}

async function postFu(f, body) {
  let res
  try {
    res = await fetch("/api/followup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project: f.project, state: f.state, runId: f.slug, ...body }) })
  } catch {
    throw new Error("프레임 서버에 닿지 않습니다.")
  }
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.error || `(${res.status})`)
  return j
}

// a file into followup/ for the form's record: the first one before a save
// reserves its number. One at a time, so two cannot reserve two numbers.
function fuUpload(f, file, image) {
  const one = async () => {
    const q = `project=${enc(f.project)}&state=${enc(f.state)}&runId=${enc(f.slug)}${f.n ? `&n=${f.n}` : ""}&${image ? "image=1" : `name=${enc(file.name)}`}`
    let res
    try {
      res = await fetch(`/api/followup/upload?${q}`, { method: "POST", headers: { "content-type": file.type || "application/octet-stream" }, body: file })
    } catch {
      throw new Error("프레임 서버에 닿지 않습니다.")
    }
    const j = await res.json().catch(() => ({}))
    if (Number.isInteger(j.n)) f.n = j.n
    if (!res.ok) throw new Error(j.error || `(${res.status})`)
    return j
  }
  const p = (f.q || Promise.resolve()).catch(() => {}).then(one)
  f.q = p
  return p
}

// the form over the page: a new record, or rec changed
function openFu(run, rec = null) {
  fu = {
    project: run.project, state: run.state, slug: run.slug, stage: run.stageShort, rec, n: rec ? rec.n : null,
    kind: rec ? rec.kind : run.state === "active" ? "apply" : "keep", files: rec ? [...(rec.files || [])] : [],
    busy: false, up: 0, err: null, ferr: null, q: null,
  }
  const f = fu
  const d = $("fudlg")
  const closed = f.state !== "active"
  d.innerHTML = `<div class="mbox fubox" role="dialog" aria-modal="true" aria-labelledby="fuh">
  <div class="fuhd2"><h2 id="fuh">${rec ? `추가 기록 고치기 <span class="mono qid">#${rec.n}</span>` : "추가 기록 쓰기"}</h2><span class="mono hint">${esc(f.slug)} · ${closed ? STATUS[f.state === "complete" ? "done" : f.state] : `${esc(f.stage)} 중`}</span></div>
  <div class="qf"><span class="lb">구분</span><div class="fukind" id="fukind"></div></div>
  <div class="qf"><span class="lb" id="fuedl">본문 <span class="star">*</span> <span class="opt">제목은 저장한 뒤 본문을 읽고 자동으로 붙습니다</span></span>
    <div class="qed fued" id="fued" contenteditable="true" role="textbox" aria-multiline="true" aria-labelledby="fuedl" data-ph="회의에서 정한 것, 문의 내용, 더할 요청을 적어 주세요. 캡처는 그 자리에 Ctrl+V로 붙여 넣습니다.">${rec ? bodyHtml(f, rec.body || "", FU_LINE, fuFig) : ""}</div>
    <div class="qtools"><span><kbd>Ctrl</kbd>+<kbd>V</kbd> 커서 자리에 이미지 넣기</span><span>이미지 파일을 본문으로 끌어 놓아도 됩니다</span></div></div>
  <div class="qf"><span class="lb">첨부 파일 <span class="opt">선택 · 회의록, 문의 메일 등</span></span>
    <div class="qdrop" id="fudrop">
      <div class="cta"><button type="button" class="pk" data-fupick>파일 고르기</button><span>또는 여기로 끌어 놓기</span><input type="file" id="fufi" multiple hidden></div>
      <div id="fufiles"></div></div></div>
  <div class="qbar" id="fubar"></div></div>`
  d.hidden = false
  drawFuKind()
  drawFuFiles()
  drawFuBar()
  $("fued").focus()
}

function drawFuKind() {
  const f = fu
  const closed = f.state !== "active"
  setHTML($("fukind"), `<button type="button" class="fuk${f.kind === "apply" ? " on" : ""}" data-fukind="apply"${closed && !(f.rec && f.rec.kind === "apply") ? " disabled" : ""}><b>반영 필요</b><span>전송하면 메인 세션이 1-spec에 반영합니다</span></button>` +
    `<button type="button" class="fuk${f.kind === "keep" ? " on" : ""}" data-fukind="keep"><b>보관</b><span>이력으로만 남깁니다. run의 에이전트는 읽지 않습니다</span></button>` +
    (closed ? `<span class="hint">닫힌 run에는 「보관」 기록만 더합니다.</span>` : ""))
}

function drawFuFiles() {
  const f = fu
  setHTML($("fufiles"), (f.files.length ? `<div class="files">${f.files.map((name) => {
    const ext = extOf(name)
    return `<div class="file"><span class="ic ${EXT_CLS[ext] || (IMAGE.has(ext) ? "img" : "")}">${esc((ext || "file").toUpperCase().slice(0, 4))}</span>` +
      `<span class="nm">${esc(fuName(f, name))}</span><button type="button" class="x" data-fuunfile="${esc(name)}" aria-label="${esc(fuName(f, name))} 빼기">×</button></div>`
  }).join("")}</div>` : "") + (f.up ? `<div class="hint">올리는 중…</div>` : "") + (f.ferr ? `<div class="qerr">${esc(f.ferr)}</div>` : ""))
}

function drawFuBar() {
  const f = fu
  const e = $("fued")
  const ok = editorBody(e, "followup").trim() !== ""
  const wait = f.busy || f.up > 0
  // the session is sent only a record to apply, and only in an active run
  const send = f.kind === "apply" && f.state === "active"
  const why = f.err ? `<span class="why bad">${esc(f.err)}</span>` : !ok ? `<span class="why">본문을 쓰면 저장할 수 있습니다.</span>` : `<span class="why"></span>`
  setHTML($("fubar"), `<button type="button" class="qbtn" data-fucancel${f.busy ? " disabled" : ""}>취소</button><span class="sp"></span>${why}` +
    `<button type="button" class="qbtn${send ? "" : " pri"}" data-fusave${!ok || wait ? " disabled" : ""}>저장</button>` +
    (send ? `<button type="button" class="qbtn pri" data-fusave="send"${!ok || wait ? " disabled" : ""}>저장하고 Claude에게 전송</button>` : ""))
}

function closeFu() {
  fu = null
  $("fudlg").hidden = true
  $("fudlg").innerHTML = ""
}

// 취소: a number reserved for a record never saved gives its files back
async function cancelFu() {
  const f = fu
  if (!f || f.busy) return
  closeFu()
  if (!f.rec && f.n) {
    await (f.q || Promise.resolve()).catch(() => {})
    postFu(f, { op: "discard", n: f.n }).catch(() => {})
  }
}

async function saveFu(send) {
  const f = fu
  if (!f || f.busy || f.up > 0) return
  const run = findRun(f.project, f.slug)
  if (send && run) copyFu(run)
  f.busy = true
  f.err = null
  drawFuBar()
  try {
    await postFu(f, { op: f.rec ? "edit" : "add", ...(f.n ? { n: f.n } : {}), body: editorBody($("fued"), "followup"), kind: f.kind })
  } catch (e) {
    f.busy = false
    f.err = `저장하지 못했습니다. ${e.message}`
    if (send) fuSent = null
    if (fu === f) drawFuBar()
    return
  }
  if (fu === f) closeFu()
  if (shown) shown.sig = ""
  load()
}

async function fuImages(files, range) {
  const f = fu
  const e = $("fued")
  if (!f || !e || f.busy) return
  const at = imageSlot(e, range)
  f.up++
  f.err = null
  drawFuBar()
  const names = []
  for (const file of files) {
    try {
      names.push((await fuUpload(f, file, true)).name)
    } catch (err) {
      f.err = `이미지를 넣지 못했습니다. ${err.message}`
    }
  }
  f.up--
  if (fu !== f) return
  if (names.length) putFigs(e, at, names.map((n) => fuFig(f, n)))
  drawFuBar()
}

async function fuFiles(files) {
  const f = fu
  if (!f || !files.length) return
  f.up++
  f.ferr = null
  drawFuFiles()
  drawFuBar()
  const bad = []
  for (const file of files) {
    try {
      f.files.push((await fuUpload(f, file, false)).name)
    } catch (e) {
      bad.push(`${file.name}: ${e.message}`)
    }
  }
  f.up--
  if (bad.length) f.ferr = `올리지 못한 파일 — ${bad.join(" · ")}`
  if (fu === f) {
    drawFuFiles()
    drawFuBar()
  }
}

async function fuUnfile(f, name) {
  f.ferr = null
  try {
    await postFu(f, { op: "unfile", n: f.n, name })
    f.files = f.files.filter((x) => x !== name)
  } catch (e) {
    f.ferr = `빼지 못했습니다. ${e.message}`
  }
  if (fu === f) drawFuFiles()
}

async function deleteFu(run, n) {
  fuDel = null
  try {
    await postFu({ project: run.project, state: run.state, slug: run.slug }, { op: "delete", n })
  } catch (e) {
    toast(`지우지 못했습니다. ${e.message}`)
  }
  load()
}

// the page's buttons, in the main view
function fuClick(e) {
  const run = findRun(sel.project, sel.slug)
  if (!run || sel.key !== FU_KEY) return false
  const t = e.target.closest("button")
  const del = t && t.dataset.fudel
  // the two-step delete goes back on a click anywhere else
  if (fuDel && !(del && fuDel === `${runId(run)}/${del}`)) {
    fuDel = null
    render()
  }
  if (!t) return false
  if (t.hasAttribute("data-fuadd")) return openFu(run), true
  if (t.dataset.fuedit) {
    const x = fuRecords(run).find((r) => r.n === Number(t.dataset.fuedit))
    if (x) openFu(run, x)
    return true
  }
  if (del) {
    const key = `${runId(run)}/${del}`
    if (fuDel !== key) {
      fuDel = key
      render()
    } else deleteFu(run, Number(del))
    return true
  }
  if (t.hasAttribute("data-fusend") || t.hasAttribute("data-fucopy")) return copyFu(run), render(), true
  if (t.hasAttribute("data-fusentx")) {
    fuSent = null
    render()
    return true
  }
  return false
}

$("fudlg").addEventListener("click", (e) => {
  const f = fu
  const t = e.target.closest("button")
  if (!f || !t) return
  if (t.dataset.fukind && !t.disabled) {
    f.kind = t.dataset.fukind
    drawFuKind()
    return drawFuBar()
  }
  if (t.hasAttribute("data-qrmfig")) {
    if (f.busy) return
    t.closest("figure").remove()
    return drawFuBar()
  }
  if (t.hasAttribute("data-fupick")) return $("fufi").click()
  if (t.dataset.fuunfile) return fuUnfile(f, t.dataset.fuunfile)
  if (t.hasAttribute("data-fucancel")) return cancelFu()
  if (t.hasAttribute("data-fusave")) return saveFu(t.dataset.fusave === "send")
})

$("fudlg").addEventListener("input", (e) => {
  if (!fu) return
  const ed = $("fued")
  if (e.target === ed && !ed.textContent.trim() && !ed.querySelector("figure")) ed.innerHTML = ""
  drawFuBar()
})

$("fudlg").addEventListener("change", (e) => {
  if (e.target.id !== "fufi") return
  fuFiles([...e.target.files])
  e.target.value = ""
})

$("fudlg").addEventListener("keydown", (e) => {
  if (e.key === "Escape") cancelFu()
})

wireEditor($("fudlg"), "fued", "fudrop", { ready: (edit) => !!fu && !(edit && fu.busy), images: fuImages, files: fuFiles })

// ---------- events ----------

function pick(project, slug) {
  sel = { project, slug, key: null, view: null, side: null, list: false }
  render()
}

$("tabs").addEventListener("click", (e) => {
  const x = e.target.closest("[data-rtabx]")
  if (x) return closeRtab(x.dataset.rtabx)
  const t = e.target.closest(".rtab")
  if (t && t.hasAttribute("data-rq")) return showReqs()
  if (t) pick(t.dataset.p, t.dataset.s)
})

// the run tabs scroll sideways under a mouse wheel too
$("tabs").addEventListener("wheel", (e) => {
  const el = $("tabs")
  if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
  el.scrollLeft += e.deltaY
  e.preventDefault()
}, { passive: false })

$("arail").addEventListener("click", (e) => {
  if (!e.target.closest("#theme")) return
  theme = theme === "dark" ? "light" : "dark"
  document.documentElement.dataset.theme = theme
  lsSet("rein.theme", theme)
  renderTop(findRun(sel.project, sel.slug))
})

$("runs").addEventListener("click", (e) => {
  const rm = e.target.closest("[data-rm]")
  if (rm) {
    const again = rop.btn === rm
    closeRunMenu()
    if (!again) openRunMenu(rm)
    return
  }
  const f = e.target.closest("[data-rf]")
  if (f) {
    rv.filter = f.dataset.rf || null
    return renderRuns()
  }
  const p = e.target.closest("[data-rp]")
  if (p) {
    rv.project = p.dataset.rp || null
    return renderRuns()
  }
  const g = e.target.closest("[data-fold]")
  if (g) {
    folded[g.dataset.fold] = !folded[g.dataset.fold]
    return renderRuns()
  }
  const m = e.target.closest("[data-more]")
  if (m) {
    rv.more.add(m.dataset.more)
    return renderRuns()
  }
  const r = e.target.closest(".rcard")
  if (r) pick(r.dataset.p, r.dataset.s)
})

document.addEventListener("click", (e) => {
  $("cmenu").hidden = true
  $("emenu").hidden = true
  // a page shown large closes on a click anywhere but on it
  if (!e.target.closest("#pzoom .zpg, .pdfv .pg, [data-bzoom]")) closeZoom()
  // a basis box's pin picks its comment and scrolls the mockup to it
  const pin = e.target.closest(".bpin[data-bn]")
  const run = pin && findRun(sel.project, sel.slug)
  if (run) {
    cm.on = Number(pin.dataset.bn)
    renderPanel(run)
    paintBoxes(run)
    const c = $("cpanel").querySelector(`.ccard[data-cn="${cm.on}"]`)
    if (c) c.scrollIntoView({ block: "nearest" })
    toMock({ rein: "focus", n: cm.on })
  }
})
document.addEventListener("keydown", (e) => {
  if (ev && evKey(e)) return
  if (e.key === "Escape" && closeZoom()) return
  if (e.key === "Escape" && cm.basis !== null) return stopBasis(findRun(sel.project, sel.slug))
  if (e.key === "Escape") $("cmenu").hidden = $("emenu").hidden = true
  // C: the comment mode, when focus is not in a text field
  const t = e.target
  if ((e.key === "c" || e.key === "C") && !e.ctrlKey && !e.metaKey && !e.altKey && !(t.closest && t.closest("input, textarea, select, [contenteditable]"))) {
    const run = findRun(sel.project, sel.slug)
    if (isMock(run) && canComment(run) && cm.old === false) setMode(run, !cm.mode)
  }
})

// the comment panel: pick a card, write, change, delete or reopen a comment
$("cpanel").addEventListener("click", (e) => {
  const run = findRun(sel.project, sel.slug)
  if (!run) return
  const s = e.target.closest("[data-csrc]")
  if (s) return jumpBrief(run, s.dataset.csrc)
  const card = e.target.closest(".ccard[data-cn]")
  const n = card ? Number(card.dataset.cn) : null
  const c = n !== null ? commentsOfRun(run).find((x) => x.n === n) : null
  if (c && e.target.closest("[data-cbas]")) {
    cm.on = c.n
    renderPanel(run)
    return showBasis(run, c)
  }
  const b = e.target.closest("[data-cact]")
  if (b) {
    const act = b.dataset.cact
    if (act === "cancel") {
      cm.pick = cm.edit = null
      cm.text = ""
      return renderPanel(run)
    }
    if (act === "save-new" || act === "save-edit") return saveInput(run)
    if (!c) return
    if (act === "edit") {
      cm.edit = c.n
      cm.pick = null
      cm.text = c.text || ""
      renderPanel(run)
      const t = $("cpanel").querySelector("[data-cin]")
      if (t) t.focus()
      return
    }
    if (act === "del") {
      if (confirm(`코멘트 ${c.n}을 지울까요?`)) postComment(run, { op: "delete", id: c.id })
      return
    }
    if (act === "reopen") return postComment(run, { op: "reopen", id: c.id })
    if (act === "basis") return startBasis(run, c)
    if (act === "basis-cancel") return stopBasis(run)
    if (act === "basis-clear") return postComment(run, { op: "basis", id: c.id, basis: null })
    return
  }
  if (!c || e.target.closest("textarea")) return
  cm.on = c.n
  renderPanel(run)
  toMock({ rein: "focus", n: c.n })
})

$("cpanel").addEventListener("input", (e) => {
  if (e.target.matches("[data-cin]")) cm.text = e.target.value
})

$("cpanel").addEventListener("compositionstart", (e) => {
  if (e.target.matches("[data-cin]")) composing = true
})

$("cpanel").addEventListener("compositionend", (e) => {
  if (!e.target.matches("[data-cin]")) return
  composing = false
  cm.text = e.target.value
  if (redraw) {
    redraw = false
    renderPanel(findRun(sel.project, sel.slug))
  }
})

$("cpanel").addEventListener("keydown", (e) => {
  if (!e.target.matches("[data-cin]")) return
  const run = findRun(sel.project, sel.slug)
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault()
    saveInput(run)
  } else if (e.key === "Escape") {
    e.stopPropagation()
    cm.pick = cm.edit = null
    cm.text = ""
    renderPanel(run)
  }
})

function saveInput(run) {
  if (!run || cm.busy || !cm.text.trim()) return
  if (cm.pick) postComment(run, { op: "add", screen: cm.pick.screen, el: cm.pick.el, text: cm.text })
  else if (cm.edit !== null) {
    const c = commentsOfRun(run).find((x) => x.n === cm.edit)
    if (c) postComment(run, { op: "edit", id: c.id, text: cm.text })
  }
}

// right-click on an artifact of the timeline: open it in the right tab;
// on an editor tab: close it, the others, or those right of it
document.addEventListener("contextmenu", (e) => {
  $("cmenu").hidden = $("emenu").hidden = true
  const t = e.target.closest("#main .etab [data-etab]")
  const run = t && findRun(sel.project, sel.slug)
  if (run) {
    const keys = tabKeys(run)
    const i = keys.indexOf(t.dataset.etab)
    if (i < 0) return
    const m = $("emenu")
    m.querySelector('[data-ex="one"]').disabled = keys.length < 2
    m.querySelector('[data-ex="others"]').disabled = keys.length < 2
    m.querySelector('[data-ex="right"]').disabled = i === keys.length - 1
    return showMenu(m, e, t.dataset.etab)
  }
  const a = e.target.closest("#left .art[data-key]")
  if (a) showMenu($("cmenu"), e, a.dataset.key)
})

function showMenu(m, e, key) {
  e.preventDefault()
  m.dataset.key = key
  m.hidden = false
  m.style.left = `${Math.min(e.clientX, innerWidth - m.offsetWidth - 8)}px`
  m.style.top = `${Math.min(e.clientY, innerHeight - m.offsetHeight - 8)}px`
}

$("emenu").addEventListener("click", (e) => {
  e.stopPropagation()
  const b = e.target.closest("[data-ex]")
  const run = findRun(sel.project, sel.slug)
  if (!b || b.disabled || !run) return
  const m = $("emenu")
  m.hidden = true
  const k = m.dataset.key
  const keys = tabKeys(run)
  if (b.dataset.ex === "one") return closeTab(run, k)
  if (b.dataset.ex === "others") return keepTabs(run, (x) => x === k, k)
  keepTabs(run, (x) => keys.indexOf(x) <= keys.indexOf(k), k)
})

$("cmenu").addEventListener("click", (e) => {
  e.stopPropagation()
  const m = $("cmenu")
  m.hidden = true
  if (e.target.closest("[data-side]")) openSide(m.dataset.key)
})

$("side").addEventListener("click", (e) => {
  if (e.target.closest("[data-sidex]")) return closeSide()
  const col = $("side")._col
  const c = e.target.closest("[data-bchip]")
  if (c && col) return col.go(Number(c.dataset.bchip), null)
  const z = e.target.closest("[data-bzoom]")
  if (!z) return
  if (z.dataset.bzoom === "big") return col && col.big()
  colFit = z.dataset.bzoom === "fit"
  renderSide(findRun(sel.project, sel.slug))
})

dragWidth($("grip"))

// the mockup's page, each time it loads (a load does not bubble: caught on its way down)
$("main").addEventListener("load", (e) => {
  if (e.target.tagName === "IFRAME" && isMock(findRun(sel.project, sel.slug))) dressMock()
}, true)

$("left").addEventListener("click", (e) => {
  if (document.querySelector(".body.railed")) {
    railFold = false
    return render()
  }
  if (e.target.closest("[data-fold-rail]")) {
    railFold = true
    return render()
  }
  const q = e.target.closest("[data-sumq]")
  if (q) {
    const id = q.dataset.sumq
    if (!openQ.delete(id)) openQ.add(id)
    return render()
  }
  if (e.target.closest("[data-fu]")) {
    sel.key = FU_KEY
    sel.view = null
    return render()
  }
  const m = e.target.closest("[data-sum]")
  if (m) {
    const id = m.dataset.sum
    if (!openSum.delete(id)) openSum.add(id)
    return render()
  }
  const x = e.target.closest("[data-xtab]")
  if (x) {
    xtab = x.dataset.xtab
    return render()
  }
  const a = e.target.closest(".art[data-key]")
  if (!a) return
  sel.key = a.dataset.key
  sel.view = null
  render()
})

$("main").addEventListener("click", (e) => {
  if (fuClick(e)) return
  const tx = e.target.closest("[data-etabx]")
  if (tx) return closeTab(findRun(sel.project, sel.slug), tx.dataset.etabx)
  const tb = e.target.closest("[data-etab]")
  if (tb) {
    if (tb.dataset.etab === sel.key) return
    sel.key = tb.dataset.etab
    sel.view = null
    return render()
  }
  if (e.target.closest("[data-cpt]")) {
    cpOff = !cpOff
    lsSet("rein.cpoff", cpOff ? "1" : "0")
    return render()
  }
  const v = e.target.closest("[data-view]")
  if (v) {
    sel.view = v.dataset.view || null
    return render()
  }
  const s = e.target.closest("[data-show]")
  if (s) {
    mockShow = s.dataset.show
    for (const b of $("main").querySelectorAll("[data-show]")) b.classList.toggle("on", b === s)
    toMock({ rein: "show", show: mockShow })
    return
  }
  if (e.target.closest("[data-cmode]")) {
    const run = findRun(sel.project, sel.slug)
    return setMode(run, !cm.mode)
  }
  const b = e.target.closest(".bdg[data-ev]")
  if (b && doc) return openEvidence(doc.run, b.dataset.ev, b.dataset.title, b.dataset.name)
  const c = e.target.closest("[data-copy]")
  if (c) {
    const pre = (c.closest(".lcard") || $("main")).querySelector(".cmsg")
    if (pre && navigator.clipboard) navigator.clipboard.writeText(pre.textContent).then(() => { c.textContent = "복사됨" }, () => {})
    return
  }
  if (!drawn) return
  const rf = e.target.closest("[data-rf]")
  if (rf) {
    ui.rf = rf.dataset.rf || null
    return paint()
  }
  const ro = e.target.closest("[data-ro]")
  if (ro) {
    ui.ro[ro.dataset.ro] = ro.getAttribute("aria-expanded") !== "true"
    return paint()
  }
  const rw = e.target.closest("[data-rw]")
  if (rw) {
    ui.rw[rw.dataset.rw] = !ui.rw[rw.dataset.rw]
    return paint()
  }
  const t = e.target.closest("[data-tab]")
  if (t) {
    openSide(t.dataset.tab)
    ui.row = null
    return paint()
  }
  const r = e.target.closest("[data-row]")
  if (r) {
    const x = ui.rows[Number(r.dataset.row)]
    openSide(x.tab, x.page, x.req)
    ui.row = Number(r.dataset.row)
    return paint()
  }
  const f = e.target.closest("[data-filter]")
  if (f) {
    ui.filter = f.dataset.filter || null
    return paint()
  }
  if (e.target.closest("[data-why]")) {
    ui.why = !ui.why
    paint()
  }
})

// a checkbox of 5-checklist.md: write it back to the file
$("main").addEventListener("change", async (e) => {
  const cb = e.target.closest("input.cb")
  if (!cb || !doc) return
  const line = Number(cb.dataset.line)
  const parts = doc.src.split(/(\r?\n)/)
  const r = doc.run
  cb.disabled = true
  const d = cb.closest(".doc")
  countChecklist(d)
  try {
    const res = await fetch("/api/checklist", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ project: r.project, state: r.state, slug: r.slug, line, text: parts[(line - 1) * 2], checked: cb.checked }),
    })
    if (!res.ok) throw new Error(String(res.status))
    parts[(line - 1) * 2] = (await res.json()).text
    doc.src = parts.join("")
  } catch {
    cb.checked = !cb.checked
    countChecklist(d)
    if (shown) shown.sig = ""
    load()
  } finally {
    cb.disabled = false
  }
})

// a file the server opens on this PC; when it cannot, the file is downloaded
document.addEventListener("click", async (e) => {
  const a = e.target.closest("a[data-open]")
  if (!a) return
  e.preventDefault()
  try {
    const res = await fetch("/api/open", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file: a.getAttribute("href") }),
    })
    if (!res.ok) throw new Error(String(res.status))
  } catch {
    const d = document.createElement("a")
    d.href = a.href
    d.download = ""
    d.click()
  }
})

window.addEventListener("hashchange", () => {
  sel = readHash()
  if (data) render()
})

let loading = null
let again = false

async function load() {
  if (loading) { again = true; return loading }
  loading = (async () => {
    try {
      const at = Date.now()
      const j = await (await fetch("/api/runs", { cache: "no-store" })).json()
      skew = j.now - Date.now()
      ro = j.readOnly === true
      hub = j.hub && typeof j.hub === "object" ? j.hub : null
      targets = Array.isArray(j.targets) ? j.targets : []
      data =j.projects.map((p) => ({ name: p.name, runs: p.runs.map((r) => decorate(p.name, r)), requests: Array.isArray(p.requests) ? p.requests : [] }))
      dataAt = at
      render()
    } catch {}
  })()
  await loading
  loading = null
  if (again) { again = false; load() }
}

Mascot.start(() => fav)
setInterval(tick, 1000)
load()
const es = new EventSource("/api/events")
es.addEventListener("change", () => load())
es.addEventListener("open", () => { if (data) load() })

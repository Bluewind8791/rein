// What the local page's 설정 shows beside the hub's status: the domain
// catalog this PC took from the hub (catalog.js), and the .rein/config.json
// of each repository this PC's runs worked in. Read only: /rein:setup
// changes both. Not served to the page; server.js answers /api/settings.
//
// Zero dependencies; Node 18 or later.
"use strict"

const fs = require("fs")
const path = require("path")
const { readJson, listDir, STATES } = require("./view.js")
const { NAME_OK } = require("./text.js")

// a folder under root that holds runs, not the hub's or the frame's own (as catalog.js)
const PROJECT_OK = name => NAME_OK(name) && !name.startsWith(".") && name !== "frame" && name !== "rules"
const slash = p => p.split(path.sep).join("/")
// a path under root as root writes it ("<project>/rules/<domain>/a.md")
const relOf = (root, p) => (typeof p === "string" ? slash(path.relative(root, p)) : null)

// the files under dir, as paths relative to it
function filesOf(dir, pre = "") {
  const out = []
  for (const e of listDir(dir)) {
    if (e.isDirectory()) out.push(...filesOf(path.join(dir, e.name), `${pre}${e.name}/`))
    else if (e.isFile()) out.push(pre + e.name)
  }
  return out
}

// the domains each project took, the shared rules and the checkouts, with
// what the last comparison with the hub left (.hub/catalog.json)
function catalogOf(root) {
  const kept = readJson(path.join(root, ".hub", "catalog.json"))
  const conflicts = ((kept && kept.conflicts) || []).map(c => ({ tree: c.tree, path: relOf(root, c.path), copy: relOf(root, c.copy) }))
  const pathsChanged = ((kept && kept.pathsChanged) || []).map(p => ({ path: relOf(root, p.file), local: p.local, hub: p.hub }))
  const under = (p, dir) => p !== null && (p === dir || p.startsWith(`${dir}/`))
  const projects = []
  for (const p of listDir(root)) {
    if (!p.isDirectory() || !PROJECT_OK(p.name)) continue
    const domains = new Map()
    for (const kind of ["rules", "knowledge"]) {
      for (const d of listDir(path.join(root, p.name, kind))) {
        if (!d.isDirectory()) continue
        const row = domains.get(d.name) || { domain: d.name, rules: 0, knowledge: 0, conflicts: 0, pathsChanged: 0 }
        const dir = `${p.name}/${kind}/${d.name}`
        row[kind] = filesOf(path.join(root, p.name, kind, d.name)).length
        row.conflicts += conflicts.filter(c => c.tree === dir).length
        row.pathsChanged += pathsChanged.filter(c => under(c.path, dir)).length
        domains.set(d.name, row)
      }
    }
    if (domains.size) projects.push({ project: p.name, domains: [...domains.values()].sort((a, b) => a.domain.localeCompare(b.domain)) })
  }
  return {
    at: (kept && kept.at) || null,
    updated: ((kept && kept.updated) || []).length,
    conflicts,
    pathsChanged,
    projects,
    shared: filesOf(path.join(root, "rules")).sort(),
    checkouts: listDir(path.join(root, ".hub", "catalog")).filter(d => d.isDirectory()).map(d => d.name).sort(),
  }
}

const strings = v => (Array.isArray(v) ? v.filter(s => typeof s === "string") : [])

// what the page shows of a config: no login or note, which may hold an account
function configView(c) {
  const out = { qa: strings(c.qa), precheck: strings(c.precheck), setup: strings(c.worktree && c.worktree.setup), e2e: null }
  const e = c.e2e
  if (e && typeof e === "object") {
    // an older e2e has one url and an account: one app named app
    const apps = e.apps && typeof e.apps === "object" ? e.apps : typeof e.url === "string" ? { app: { url: e.url, login: e.account } } : {}
    out.e2e = {
      apps: Object.entries(apps).map(([name, a]) => {
        const app = a && typeof a === "object" ? a : {}
        const android = app.platform === "android"
        return {
          name,
          url: !android && typeof app.url === "string" ? app.url : null,
          android: android ? { avd: typeof app.avd === "string" ? app.avd : null, package: typeof app.package === "string" ? app.package : null } : null,
          login: typeof app.login === "string" && app.login.trim() !== "",
          profile: typeof app.profile === "string" ? app.profile : null,
        }
      }),
      production: strings(e.production),
      backends: strings(e.backends),
      timeout: Number.isInteger(e.timeout) ? e.timeout : null,
    }
  }
  return out
}

// the repositories this PC's runs worked in: each run's agent/land.json
// (the repositories land took the change from) and agent/frame.json (the
// trees the hook made for it), with the projects whose runs name each
function reposOf(root) {
  const found = new Map()
  const add = (repo, project) => {
    if (typeof repo !== "string" || !repo) return
    const full = path.resolve(repo)
    const key = process.platform === "win32" ? full.toLowerCase() : full
    const r = found.get(key) || { path: slash(full), projects: new Set() }
    r.projects.add(project)
    found.set(key, r)
  }
  for (const p of listDir(root)) {
    if (!p.isDirectory() || !PROJECT_OK(p.name)) continue
    for (const st of STATES) {
      for (const run of listDir(path.join(root, p.name, st))) {
        if (!run.isDirectory()) continue
        const agent = path.join(root, p.name, st, run.name, "agent")
        const land = readJson(path.join(agent, "land.json"))
        const frame = readJson(path.join(agent, "frame.json"))
        if (land && Array.isArray(land.repos)) for (const r of land.repos) add(r && r.repo, p.name)
        if (frame && Array.isArray(frame.trees)) for (const t of frame.trees) add(t && t.repo, p.name)
      }
    }
  }
  return [...found.values()].map(r => {
    const out = { path: r.path, name: path.basename(r.path), projects: [...r.projects].sort(), config: null, problem: null }
    if (!fs.existsSync(r.path)) return { ...out, problem: "gone" }
    const file = path.join(r.path, ".rein", "config.json")
    let text
    try { text = fs.readFileSync(file, "utf8") } catch { return { ...out, problem: "missing" } }
    try {
      const c = JSON.parse(text)
      if (!c || typeof c !== "object" || Array.isArray(c)) throw new Error()
      return { ...out, config: configView(c) }
    } catch {
      return { ...out, problem: "invalid" }
    }
  }).sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path))
}

module.exports = { catalogOf, reposOf }

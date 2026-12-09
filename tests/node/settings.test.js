"use strict"

const test = require("node:test")
const assert = require("node:assert")
const fs = require("fs")
const os = require("os")
const path = require("path")
const { catalogOf, reposOf } = require("../../frame/settings.js")

const tmp = (t, name) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), name))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

const write = (dir, rel, data) => {
  const full = path.join(dir, ...rel.split("/"))
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, typeof data === "string" ? data : JSON.stringify(data))
}

const slash = p => p.split(path.sep).join("/")

test("catalogOf counts each project's domains and ties the last comparison's conflicts and paths to them", t => {
  const root = tmp(t, "rein-settings-")
  write(root, "shop/rules/order-admin/list.md", "x")
  write(root, "shop/rules/order-admin/sub/form.md", "x")
  write(root, "shop/knowledge/order-admin/order.md", "x")
  write(root, "shop/knowledge/member/signup.md", "x")
  write(root, "shop/active/order0101/1-spec.md", "x")
  write(root, "rules/code-comments.md", "x")
  write(root, ".hub/catalog/billing/rules/a.md", "x")
  write(root, ".hub/catalog.json", {
    at: "2026-12-01T00:00:00.000Z",
    updated: [path.join(root, "shop", "rules", "order-admin", "list.md")],
    pathsChanged: [{ file: path.join(root, "shop", "rules", "order-admin", "list.md"), local: "paths:\n  - src/**", hub: "paths:\n  - app/**" }],
    conflicts: [{ kind: "catalog", tree: "shop/knowledge/member", path: path.join(root, "shop", "knowledge", "member", "signup.md"), copy: path.join(root, ".hub", "conflict", "shop", "knowledge", "member", "signup.md") }],
  })

  const c = catalogOf(root)
  assert.strictEqual(c.at, "2026-12-01T00:00:00.000Z")
  assert.strictEqual(c.updated, 1)
  assert.deepStrictEqual(c.projects, [{
    project: "shop",
    domains: [
      { domain: "member", rules: 0, knowledge: 1, conflicts: 1, pathsChanged: 0 },
      { domain: "order-admin", rules: 2, knowledge: 1, conflicts: 0, pathsChanged: 1 },
    ],
  }])
  assert.deepStrictEqual(c.conflicts, [{ tree: "shop/knowledge/member", path: "shop/knowledge/member/signup.md", copy: ".hub/conflict/shop/knowledge/member/signup.md" }])
  assert.deepStrictEqual(c.pathsChanged, [{ path: "shop/rules/order-admin/list.md", local: "paths:\n  - src/**", hub: "paths:\n  - app/**" }])
  assert.deepStrictEqual(c.shared, ["code-comments.md"])
  assert.deepStrictEqual(c.checkouts, ["billing"])
})

test("catalogOf with nothing taken and no comparison yet", t => {
  const root = tmp(t, "rein-settings-")
  const c = catalogOf(root)
  assert.deepStrictEqual(c, { at: null, updated: 0, conflicts: [], pathsChanged: [], projects: [], shared: [], checkouts: [] })
})

test("reposOf finds the runs' repositories once each and shows their configs without the login", t => {
  const root = tmp(t, "rein-settings-")
  const repos = tmp(t, "rein-repos-")
  const web = path.join(repos, "order-web")
  const api = path.join(repos, "order-api")
  const bare = path.join(repos, "member-app")
  const broken = path.join(repos, "billing")
  write(web, ".rein/config.json", {
    qa: ["npm test"],
    precheck: ["npm run typecheck"],
    e2e: {
      apps: {
        admin: { url: "http://localhost:5173", login: "tester / test-pass", profile: "Tester1" },
        android: { platform: "android", build: "./gradlew installDebug", avd: "Pixel_8", package: "com.example.shop.debug" },
      },
      production: ["shop.example.com"],
      backends: ["localhost:8080"],
      timeout: 20,
    },
    worktree: { setup: ["npm ci"] },
  })
  // an older e2e: one url and an account
  write(api, ".rein/config.json", { qa: ["go test ./..."], e2e: { url: "http://localhost:9000", account: "tester / test-pass", production: [], backends: [] } })
  fs.mkdirSync(bare)
  write(broken, ".rein/config.json", "{ not json")
  // land.json of a closed run, frame.json's trees of an open one; the same repository in both
  write(root, "shop/complete/order0101/agent/land.json", { repos: [{ repo: slash(web), branch: "main", files: [] }, { repo: slash(api), branch: "main", files: [] }] })
  write(root, "shop/active/order0102/agent/frame.json", { trees: [{ repo: slash(web), branch: "rein/order0102" }, { repo: slash(broken) }] })
  write(root, "member/defer/signup01/agent/frame.json", { trees: [{ repo: slash(bare) }, { repo: slash(path.join(repos, "gone")) }, { repo: slash(web) }] })

  const got = reposOf(root)
  assert.deepStrictEqual(got.map(r => [r.name, r.projects, r.problem]), [
    ["billing", ["shop"], "invalid"],
    ["gone", ["member"], "gone"],
    ["member-app", ["member"], "missing"],
    ["order-api", ["shop"], null],
    ["order-web", ["member", "shop"], null],
  ])
  const webView = got.find(r => r.name === "order-web").config
  assert.deepStrictEqual(webView, {
    qa: ["npm test"],
    precheck: ["npm run typecheck"],
    setup: ["npm ci"],
    e2e: {
      apps: [
        { name: "admin", url: "http://localhost:5173", android: null, login: true, profile: "Tester1" },
        { name: "android", url: null, android: { avd: "Pixel_8", package: "com.example.shop.debug" }, login: false, profile: null },
      ],
      production: ["shop.example.com"],
      backends: ["localhost:8080"],
      timeout: 20,
    },
  })
  assert.ok(!JSON.stringify(got).includes("test-pass"))
  assert.deepStrictEqual(got.find(r => r.name === "order-api").config.e2e.apps, [{ name: "app", url: "http://localhost:9000", android: null, login: true, profile: null }])
})

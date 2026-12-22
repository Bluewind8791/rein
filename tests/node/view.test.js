"use strict"

const test = require("node:test")
const assert = require("node:assert")
const http = require("http")
const fs = require("fs")
const os = require("os")
const path = require("path")
const { makeView } = require("../../frame/view.js")

// a local view over a temp root with one active run; opener records what it
// was asked to open instead of starting a program
async function viewOn(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rein-view-"))
  const run = path.join(root, "proj", "active", "order0101")
  fs.mkdirSync(path.join(run, "handoff"), { recursive: true })
  fs.mkdirSync(path.join(run, "agent"))
  for (const f of ["cases.xlsx", "run.bat", "handoff/patch.sql", "agent/frame.json"]) fs.writeFileSync(path.join(run, f), "x")
  const opened = []
  const view = makeView({ root, opener: full => opened.push(full) })
  const server = http.createServer(view.handle)
  await new Promise(r => server.listen(0, "127.0.0.1", r))
  t.after(() => {
    server.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const open = (file, type = "application/json") =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port: server.address().port, method: "POST", path: "/api/open", headers: { "content-type": type } }, res => {
        res.resume()
        res.on("end", () => resolve(res.statusCode))
      })
      req.on("error", reject)
      req.end(JSON.stringify({ file }))
    })
  return { run, opened, open }
}

test("the local page opens a run file of an allowed type on this PC", async t => {
  const v = await viewOn(t)
  assert.strictEqual(await v.open("/files/proj/active/order0101/cases.xlsx"), 200)
  assert.strictEqual(await v.open("/files/proj/active/order0101/handoff/patch.sql"), 200)
  assert.deepStrictEqual(v.opened, [path.join(v.run, "cases.xlsx"), path.join(v.run, "handoff", "patch.sql")])
})

test("the local page does not open other types, files it may not read, or a body that is not JSON", async t => {
  const v = await viewOn(t)
  assert.strictEqual(await v.open("/files/proj/active/order0101/run.bat"), 400)
  assert.strictEqual(await v.open("/files/proj/active/order0101/agent/frame.json"), 404)
  assert.strictEqual(await v.open("/files/proj/active/order0101/none.xlsx"), 404)
  assert.strictEqual(await v.open("/files/proj/active/order0101/../../../proj/active/order0101/cases.xlsx"), 404)
  assert.strictEqual(await v.open("cases.xlsx"), 404)
  assert.strictEqual(await v.open("/files/proj/active/order0101/cases.xlsx", "text/plain"), 415)
  assert.deepStrictEqual(v.opened, [])
})

test("a server that cannot show what it opens says so, and the page downloads the file instead", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rein-view-"))
  const run = path.join(root, "proj", "active", "order0101")
  fs.mkdirSync(path.join(run, "agent"), { recursive: true })
  fs.writeFileSync(path.join(run, "cases.xlsx"), "x")
  const view = makeView({ root, opener: () => false })
  const server = http.createServer(view.handle)
  await new Promise(r => server.listen(0, "127.0.0.1", r))
  t.after(() => {
    server.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const code = await new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: server.address().port, method: "POST", path: "/api/open", headers: { "content-type": "application/json" } }, res => {
      res.resume()
      res.on("end", () => resolve(res.statusCode))
    })
    req.on("error", reject)
    req.end(JSON.stringify({ file: "/files/proj/active/order0101/cases.xlsx" }))
  })
  assert.strictEqual(code, 503)
})

// a view over a temp root with one active run in the given stage
async function commentsOn(t, { stage = "spec", readOnly = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rein-view-"))
  const run = path.join(root, "proj", "active", "order0101")
  fs.mkdirSync(path.join(run, "agent"), { recursive: true })
  fs.writeFileSync(path.join(run, "agent", "frame.json"), JSON.stringify({ stage }))
  const view = makeView({ root, readOnly })
  const server = http.createServer(view.handle)
  await new Promise(r => server.listen(0, "127.0.0.1", r))
  t.after(() => {
    server.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const post = body =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port: server.address().port, method: "POST", path: "/api/comments", headers: { "content-type": "application/json" } }, res => {
        let s = ""
        res.on("data", c => { s += c })
        res.on("end", () => {
          let j = null
          try { j = JSON.parse(s) } catch {}
          resolve({ code: res.statusCode, body: j })
        })
      })
      req.on("error", reject)
      req.end(JSON.stringify({ project: "proj", runId: "order0101", ...body }))
    })
  const file = path.join(run, "agent", "comments.json")
  const stored = () => JSON.parse(fs.readFileSync(file, "utf8")).comments
  return { run, view, post, file, stored }
}

test("a comment is added as a draft, numbered, and shown in the run list", async t => {
  const v = await commentsOn(t)
  const a = await v.post({ op: "add", screen: "order0101", el: "search.status", text: " 상태에 보류 추가 " })
  assert.strictEqual(a.code, 200)
  assert.strictEqual(a.body.comment.id, "c1")
  assert.strictEqual(a.body.comment.n, 1)
  assert.strictEqual(a.body.comment.status, "draft")
  assert.strictEqual(a.body.comment.text, "상태에 보류 추가")
  const b = await v.post({ op: "add", screen: "order0101", el: null, text: "화면 전체" })
  assert.strictEqual(b.body.comment.n, 2)
  assert.strictEqual(b.body.comment.el, null)
  assert.deepStrictEqual(v.stored().map(c => [c.id, c.el, c.status]), [["c1", "search.status", "draft"], ["c2", null, "draft"]])
  const run = v.view.snapshot().projects[0].runs[0]
  assert.deepStrictEqual(run.comments.map(c => c.n), [1, 2])
  assert.deepStrictEqual(fs.readdirSync(path.join(v.run, "agent")).sort(), ["comments.json", "frame.json"])
})

test("a draft is edited and deleted, and its number is not given again", async t => {
  const v = await commentsOn(t)
  await v.post({ op: "add", screen: "order0101", el: "list", text: "a" })
  await v.post({ op: "add", screen: "order0101", el: "list", text: "b" })
  assert.strictEqual((await v.post({ op: "edit", id: "c2", text: "b2" })).body.comment.text, "b2")
  assert.strictEqual((await v.post({ op: "delete", id: "c2" })).code, 200)
  assert.deepStrictEqual(v.stored().map(c => c.id), ["c1"])
  assert.strictEqual((await v.post({ op: "add", screen: "order0101", el: "list", text: "c" })).body.comment.n, 3)
})

test("only a draft is edited or deleted, and only a done or declined comment reopened", async t => {
  const v = await commentsOn(t)
  const base = { screen: "order0101", el: null, text: "x", at: "2026-11-20T10:00:00.000Z" }
  fs.writeFileSync(v.file, JSON.stringify({ comments: [
    { id: "c1", n: 1, ...base, status: "sent" },
    { id: "c2", n: 2, ...base, status: "done", note: "반영함" },
    { id: "c3", n: 3, ...base, status: "declined", note: "범위 밖" },
  ] }))
  assert.strictEqual((await v.post({ op: "edit", id: "c1", text: "y" })).code, 409)
  assert.strictEqual((await v.post({ op: "delete", id: "c2" })).code, 409)
  assert.strictEqual((await v.post({ op: "reopen", id: "c1" })).code, 409)
  assert.strictEqual((await v.post({ op: "reopen", id: "c9" })).code, 404)
  const r = await v.post({ op: "reopen", id: "c2" })
  assert.strictEqual(r.code, 200)
  assert.deepStrictEqual([r.body.comment.status, r.body.comment.note], ["draft", "반영함"])
  assert.strictEqual((await v.post({ op: "reopen", id: "c3" })).body.comment.status, "draft")
  assert.deepStrictEqual(v.stored().map(c => c.status), ["sent", "draft", "draft"])
})

test("a draft's basis box is set, replaced and cleared; a sent one's is not", async t => {
  const v = await commentsOn(t)
  await v.post({ op: "add", screen: "order0101", el: "search.period", text: "기간 기본값" })
  const box = { doc: "brief/order.pdf", page: 4, x: 0.1, y: 0.2, w: 0.30004, h: 0.1, quote: " 조회 기간:\n 기본 7일 " }
  const a = await v.post({ op: "basis", id: "c1", basis: box })
  assert.strictEqual(a.code, 200)
  assert.deepStrictEqual(a.body.comment.basis, { doc: "brief/order.pdf", page: 4, x: 0.1, y: 0.2, w: 0.3, h: 0.1, quote: "조회 기간: 기본 7일" })
  // an image has no page
  const img = { doc: "brief/order.png", x: 0, y: 0, w: 1, h: 0.5, quote: "" }
  assert.deepStrictEqual((await v.post({ op: "basis", id: "c1", basis: img })).body.comment.basis, img)
  assert.deepStrictEqual(v.stored()[0].basis, img)
  const cleared = await v.post({ op: "basis", id: "c1", basis: null })
  assert.strictEqual(cleared.code, 200)
  assert.strictEqual("basis" in cleared.body.comment, false)
  assert.strictEqual("basis" in v.stored()[0], false)
  for (const bad of [
    { ...box, doc: "1-spec.md" },
    { ...box, doc: "brief/../1-spec.md" },
    { ...box, doc: "brief\\a.pdf" },
    { ...box, page: 0 },
    { ...box, page: 1.5 },
    { ...box, x: 0.8, w: 0.3 },
    { ...box, w: 0 },
    { ...box, y: -0.1 },
    { ...box, quote: 3 },
    { ...box, quote: "x".repeat(501) },
    "brief/order.pdf",
  ]) assert.strictEqual((await v.post({ op: "basis", id: "c1", basis: bad })).code, 400, JSON.stringify(bad))
  const c = v.stored()[0]
  fs.writeFileSync(v.file, JSON.stringify({ comments: [{ ...c, status: "sent" }] }))
  assert.strictEqual((await v.post({ op: "basis", id: "c1", basis: box })).code, 409)
  assert.strictEqual((await v.post({ op: "basis", id: "c9", basis: box })).code, 404)
})

test("comments are refused outside spec, on the read-only page, and when malformed", async t => {
  const plan = await commentsOn(t, { stage: "plan" })
  assert.strictEqual((await plan.post({ op: "add", screen: "order0101", el: null, text: "x" })).code, 409)
  assert.strictEqual(fs.existsSync(plan.file), false)
  const ro = await commentsOn(t, { readOnly: true })
  assert.strictEqual((await ro.post({ op: "add", screen: "order0101", el: null, text: "x" })).code, 405)
  const v = await commentsOn(t)
  assert.strictEqual((await v.post({ op: "add", screen: "order0101", el: null, text: "x", runId: "none" })).code, 409)
  assert.strictEqual((await v.post({ op: "add", screen: "order0101", el: null, text: "x", runId: ".." })).code, 400)
  assert.strictEqual((await v.post({ op: "add", screen: "order0101", el: null, text: "  " })).code, 400)
  assert.strictEqual((await v.post({ op: "add", screen: "", el: null, text: "x" })).code, 400)
  assert.strictEqual((await v.post({ op: "add", screen: "order0101", el: 3, text: "x" })).code, 400)
  assert.strictEqual((await v.post({ op: "move", id: "c1" })).code, 400)
  fs.writeFileSync(v.file, "{ not json")
  assert.strictEqual((await v.post({ op: "add", screen: "order0101", el: null, text: "x" })).code, 500)
  assert.strictEqual(fs.readFileSync(v.file, "utf8"), "{ not json")
})

test("a run moved out of the active folder takes no comments", async t => {
  const v = await commentsOn(t)
  const done = path.join(path.dirname(path.dirname(v.run)), "complete", "order0101")
  fs.mkdirSync(path.dirname(done), { recursive: true })
  fs.renameSync(v.run, done)
  assert.strictEqual((await v.post({ op: "add", screen: "order0101", el: null, text: "x" })).code, 409)
})

test("the page loads pdf.js from the plugin, not the internet", async t => {
  const v = await commentsOn(t)
  const server = http.createServer(v.view.handle)
  await new Promise(r => server.listen(0, "127.0.0.1", r))
  t.after(() => server.close())
  for (const p of ["/vendor/pdfjs/pdf.min.js", "/vendor/pdfjs/pdf.worker.min.js"]) {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${p}`)
    assert.strictEqual(res.status, 200)
    assert.match(res.headers.get("content-type"), /^text\/javascript/)
    assert.ok((await res.text()).length > 100000)
  }
})

test("the page loads its Korean font from the plugin, not the internet", async t => {
  const v = await commentsOn(t)
  const server = http.createServer(v.view.handle)
  await new Promise(r => server.listen(0, "127.0.0.1", r))
  t.after(() => server.close())
  const res = await fetch(`http://127.0.0.1:${server.address().port}/vendor/pretendard/PretendardVariable.woff2`)
  assert.strictEqual(res.status, 200)
  assert.strictEqual(res.headers.get("content-type"), "font/woff2")
  assert.ok((await res.arrayBuffer()).byteLength > 1000000)
})

test("a download the client drops does not keep the file open", async t => {
  const { streamFile } = require("../../frame/view.js")
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rein-stream-"))
  const file = path.join(dir, "big.bin")
  fs.writeFileSync(file, Buffer.alloc(32 * 1024 * 1024, 1))
  let closed
  const done = new Promise(r => (closed = r))
  const server = http.createServer((req, res) => {
    res.on("close", () => setTimeout(closed, 100))
    streamFile(res, file, { "content-type": "application/octet-stream" }, () => res.end())
  })
  await new Promise(r => server.listen(0, "127.0.0.1", r))
  t.after(() => {
    server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  await new Promise(resolve => {
    const req = http.get({ host: "127.0.0.1", port: server.address().port, path: "/" }, res => {
      res.once("data", () => {
        req.destroy()
        resolve()
      })
    })
    req.on("error", () => {})
  })
  await done
  // Windows refuses to replace a file another handle still holds open
  const tmp = `${file}.new`
  fs.writeFileSync(tmp, "y")
  fs.renameSync(tmp, file)
  assert.strictEqual(fs.readFileSync(file, "utf8"), "y")
})

// a view over a temp root with project proj (one active run) and the
// request API; call(method, path, body, headers) answers { code, body }
async function requestsOn(t, { readOnly = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rein-view-"))
  fs.mkdirSync(path.join(root, "proj", "active", "order0101", "agent"), { recursive: true })
  const view = makeView({ root, readOnly })
  const server = http.createServer(view.handle)
  await new Promise(r => server.listen(0, "127.0.0.1", r))
  t.after(() => {
    server.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const call = (method, p, body, headers = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port: server.address().port, method, path: p, headers }, res => {
        const chunks = []
        res.on("data", c => chunks.push(c))
        res.on("end", () => {
          const buf = Buffer.concat(chunks)
          let j = null
          try { j = JSON.parse(buf.toString("utf8")) } catch {}
          resolve({ code: res.statusCode, body: j, raw: buf })
        })
      })
      req.on("error", reject)
      req.end(body)
    })
  const op = body => call("POST", "/api/requests", JSON.stringify({ project: "proj", ...body }), { "content-type": "application/json" })
  const up = (id, q, bytes, type = "application/octet-stream") => call("POST", `/api/requests/upload?project=proj&id=${id}&${q}`, bytes, { "content-type": type })
  const dir = id => path.join(root, "proj", "requests", id)
  return { root, view, call, op, up, dir }
}

test("a request is created with a number never given again, and listed in the run list", async t => {
  const v = await requestsOn(t)
  assert.strictEqual((await v.op({ op: "create" })).body.id, "req-1")
  assert.strictEqual((await v.op({ op: "create" })).body.id, "req-2")
  assert.strictEqual((await v.op({ op: "delete", id: "req-2" })).code, 200)
  assert.strictEqual((await v.op({ op: "create" })).body.id, "req-3")
  await v.op({ op: "save", id: "req-1", ref: "#42", body: "주문 목록에 등급 열 추가\n\n- 비회원은 빈칸" })
  const p = v.view.snapshot().projects[0]
  assert.deepStrictEqual(p.requests.map(r => [r.id, r.state, r.title]), [["req-3", "draft", ""], ["req-1", "draft", "주문 목록에 등급 열 추가"]])
  assert.strictEqual(fs.readFileSync(path.join(v.dir("req-1"), "request.md"), "utf8"), '---\n참조: "#42"\n---\n\n주문 목록에 등급 열 추가\n\n- 비회원은 빈칸\n')
  assert.strictEqual((await v.op({ op: "create", project: "nope" })).code, 400)
})

test("a request's branch goes into request.md's 브랜치 without spaces or quotes, and comes back; none writes no line", async t => {
  const v = await requestsOn(t)
  await v.op({ op: "create" })
  const s = await v.op({ op: "save", id: "req-1", ref: "", branch: ' feature/ "x" ', body: "본문" })
  assert.strictEqual(s.body.branch, "feature/x")
  assert.strictEqual(fs.readFileSync(path.join(v.dir("req-1"), "request.md"), "utf8"), '---\n참조: ""\n브랜치: "feature/x"\n---\n\n본문\n')
  const got = await v.call("GET", "/api/request?project=proj&id=req-1")
  assert.strictEqual(got.body.branch, "feature/x")
  await v.op({ op: "save", id: "req-1", ref: "", body: "본문" })
  assert.strictEqual(fs.readFileSync(path.join(v.dir("req-1"), "request.md"), "utf8"), '---\n참조: ""\n---\n\n본문\n')
  assert.strictEqual((await v.op({ op: "save", id: "req-1", ref: "", branch: 3, body: "본문" })).code, 400)
})

test("a request moved to another project takes that project's next number, with its files and state", async t => {
  const v = await requestsOn(t)
  fs.mkdirSync(path.join(v.root, "shop", "active", "member0101"), { recursive: true })
  await v.call("POST", "/api/requests", JSON.stringify({ op: "create", project: "shop" }), { "content-type": "application/json" })
  await v.op({ op: "create" })
  await v.op({ op: "create" })
  await v.up("req-2", "image=1", Buffer.from("A"), "image/png")
  await v.op({ op: "save", id: "req-2", ref: "#7", body: "회원 목록\n![](brief/request-1.png)", send: true })
  const m = await v.op({ op: "move", id: "req-2", to: "shop" })
  assert.deepStrictEqual([m.code, m.body.id], [200, "req-2"])
  assert.ok(!fs.existsSync(v.dir("req-2")))
  const g = await v.call("GET", "/api/request?project=shop&id=req-2")
  assert.deepStrictEqual([g.body.state, g.body.ref, g.body.body, g.body.files.map(f => f.name)], ["sent", "#7", "회원 목록\n![](brief/request-1.png)", ["request-1.png"]])
  // the number it left is not given again, nor the one it took
  assert.strictEqual((await v.op({ op: "create" })).body.id, "req-3")
  assert.strictEqual((await v.call("POST", "/api/requests", JSON.stringify({ op: "create", project: "shop" }), { "content-type": "application/json" })).body.id, "req-3")
  // the same project leaves it as it is; one that is not there is refused
  assert.strictEqual((await v.op({ op: "move", id: "req-1", to: "proj" })).body.id, "req-1")
  assert.strictEqual((await v.op({ op: "move", id: "req-1", to: "nope" })).code, 400)
  assert.strictEqual((await v.op({ op: "move", id: "req-9", to: "shop" })).code, 404)
})

test("images of the body are numbered in the order they stand when saved, and ones it dropped are removed", async t => {
  const v = await requestsOn(t)
  await v.op({ op: "create" })
  const a = await v.up("req-1", "image=1", Buffer.from("A"), "image/png")
  const b = await v.up("req-1", "image=1", Buffer.from("B"), "image/jpeg")
  const c = await v.up("req-1", "image=1", Buffer.from("C"), "image/png")
  assert.deepStrictEqual([a.body.name, b.body.name, c.body.name], ["request-1.png", "request-2.jpg", "request-3.png"])
  const s = await v.op({ op: "save", id: "req-1", ref: "", body: "앞\n![](brief/request-2.jpg)\n중간\n![x](brief/request-1.png)\n![](brief/request-9.png)\n끝", send: true })
  assert.strictEqual(s.body.body, "앞\n![](brief/request-1.jpg)\n중간\n![](brief/request-2.png)\n\n끝")
  assert.strictEqual(s.body.state, "sent")
  const brief = path.join(v.dir("req-1"), "brief")
  assert.deepStrictEqual(fs.readdirSync(brief).sort(), ["request-1.jpg", "request-2.png"])
  assert.strictEqual(fs.readFileSync(path.join(brief, "request-1.jpg"), "utf8"), "B")
  assert.strictEqual(fs.readFileSync(path.join(brief, "request-2.png"), "utf8"), "A")
  const g = await v.call("GET", "/api/request?project=proj&id=req-1")
  assert.deepStrictEqual([g.body.state, g.body.ref, g.body.body], ["sent", "", s.body.body])
  const img = await v.call("GET", "/reqfiles/proj/req-1/request-2.png")
  assert.deepStrictEqual([img.code, img.raw.toString()], [200, "A"])
  // a sent request saved again stays sent
  assert.strictEqual((await v.op({ op: "save", id: "req-1", ref: "", body: "고침" })).body.state, "sent")
})

test("an image renamed onto the name of one the body dropped is kept", async t => {
  const v = await requestsOn(t)
  await v.op({ op: "create" })
  await v.up("req-1", "image=1", Buffer.from("A"), "image/png")
  await v.up("req-1", "image=1", Buffer.from("B"), "image/png")
  const s = await v.op({ op: "save", id: "req-1", ref: "", body: "![](brief/request-2.png)" })
  assert.strictEqual(s.body.body, "![](brief/request-1.png)")
  const brief = path.join(v.dir("req-1"), "brief")
  assert.deepStrictEqual(fs.readdirSync(brief), ["request-1.png"])
  assert.strictEqual(fs.readFileSync(path.join(brief, "request-1.png"), "utf8"), "B")
})

test("a file the person adds keeps its name, but not one kept for images or one already there", async t => {
  const v = await requestsOn(t)
  await v.op({ op: "create" })
  const name = encodeURIComponent("주문관리 기획서.pdf")
  assert.strictEqual((await v.up("req-1", `name=${name}`, Buffer.from("%PDF"))).code, 200)
  assert.strictEqual((await v.up("req-1", `name=${name}`, Buffer.from("%PDF"))).code, 409)
  assert.strictEqual((await v.up("req-1", "name=paste-1.png", Buffer.from("x"))).code, 400)
  assert.strictEqual((await v.up("req-1", "name=request-2.png", Buffer.from("x"))).code, 400)
  assert.strictEqual((await v.up("req-1", `name=${encodeURIComponent("../x.pdf")}`, Buffer.from("x"))).code, 400)
  assert.strictEqual((await v.up("req-1", "image=1", Buffer.from("x"), "text/html")).code, 415)
  // saving keeps an added file whether the body names it or not
  await v.op({ op: "save", id: "req-1", ref: "", body: "본문" })
  assert.deepStrictEqual((await v.call("GET", "/api/request?project=proj&id=req-1")).body.files.map(f => f.name), ["주문관리 기획서.pdf"])
  assert.strictEqual((await v.op({ op: "unfile", id: "req-1", name: "주문관리 기획서.pdf" })).code, 200)
  assert.deepStrictEqual(fs.readdirSync(path.join(v.dir("req-1"), "brief")), [])
})

test("a request that is not there, or a name that climbs, is refused", async t => {
  const v = await requestsOn(t)
  assert.strictEqual((await v.op({ op: "save", id: "req-1", ref: "", body: "x" })).code, 404)
  assert.strictEqual((await v.op({ op: "save", id: "../active", ref: "", body: "x" })).code, 404)
  assert.strictEqual((await v.call("GET", "/api/request?project=proj&id=req-1")).code, 404)
  await v.op({ op: "create" })
  assert.strictEqual((await v.call("GET", "/reqfiles/proj/req-1/..%2Frequest.md")).code, 404)
  assert.strictEqual((await v.call("GET", "/reqfiles/proj/req-1/request.md")).code, 404)
})

test("the hub's page shows no requests and writes none", async t => {
  const v = await requestsOn(t, { readOnly: true })
  fs.mkdirSync(path.join(v.root, "proj", "requests", "req-1"), { recursive: true })
  assert.deepStrictEqual(v.view.snapshot().projects[0].requests, [])
  assert.strictEqual((await v.op({ op: "create" })).code, 405)
  assert.strictEqual((await v.up("req-1", "image=1", Buffer.from("x"), "image/png")).code, 405)
  assert.strictEqual((await v.call("GET", "/api/request?project=proj&id=req-1")).code, 404)
})

test("two images uploaded at once get two names", async t => {
  const v = await requestsOn(t)
  await v.op({ op: "create" })
  const [a, b] = await Promise.all([
    v.up("req-1", "image=1", Buffer.alloc(4 * 1024 * 1024, 1), "image/png"),
    v.up("req-1", "image=1", Buffer.from("small"), "image/png"),
  ])
  assert.notStrictEqual(a.body.name, b.body.name)
  assert.deepStrictEqual(fs.readdirSync(path.join(v.dir("req-1"), "brief")).sort(), ["request-1.png", "request-2.png"])
})

// a local view over a temp root, its runs { "<project>/<state>/<slug>": { rel: text } };
// onRun records what the page moved or deleted
async function runsOn(t, runs, { readOnly = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rein-view-"))
  for (const [run, files] of Object.entries(runs)) {
    for (const [rel, text] of Object.entries(files)) {
      const full = path.join(root, run, ...rel.split("/"))
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, text)
    }
  }
  const heard = []
  const view = makeView({ root, readOnly, onRun: op => heard.push(op) })
  const server = http.createServer(view.handle)
  await new Promise(r => server.listen(0, "127.0.0.1", r))
  t.after(() => {
    server.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const op = body =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port: server.address().port, method: "POST", path: "/api/run", headers: { "content-type": "application/json" } }, res => {
        const chunks = []
        res.on("data", c => chunks.push(c))
        res.on("end", () => {
          let j = null
          try { j = JSON.parse(String(Buffer.concat(chunks))) } catch {}
          resolve({ code: res.statusCode, body: j })
        })
      })
      req.on("error", reject)
      req.end(JSON.stringify(body))
    })
  const run = (p, s, slug) => view.snapshot().projects.find(x => x.name === p).runs.find(r => r.state === s && r.slug === slug)
  return { root, view, heard, op, run }
}

const SPEC = { "1-spec.md": "# Spec\n", "agent/record.json": JSON.stringify({ v: 1, uid: "u1" }) }

test("the run list names every project folder a run may move to, also one with no run yet", async t => {
  const v = await runsOn(t, { "shop/complete/order0101": SPEC, "admin/knowledge/a.md": {}, "notes/x.md": {} })
  fs.mkdirSync(path.join(v.root, "admin", "knowledge"), { recursive: true })
  fs.mkdirSync(path.join(v.root, "notes"), { recursive: true })
  assert.deepStrictEqual(v.view.snapshot().targets, ["admin", "shop"])
  assert.deepStrictEqual(v.view.snapshot().projects.map(p => p.name), ["shop"])
})

test("a completed or dropped run moves to another project folder, and the hub is told", async t => {
  const v = await runsOn(t, { "shop/complete/order0101": SPEC, "shop/drop/member0101": { "1-spec.md": "x" } })
  fs.mkdirSync(path.join(v.root, "admin", "rules"), { recursive: true })
  const r = await v.op({ op: "move", project: "shop", state: "complete", slug: "order0101", to: "admin" })
  assert.strictEqual(r.code, 200)
  assert.strictEqual(fs.readFileSync(path.join(v.root, "admin", "complete", "order0101", "1-spec.md"), "utf8"), "# Spec\n")
  assert.ok(!fs.existsSync(path.join(v.root, "shop", "complete", "order0101")))
  assert.deepStrictEqual(v.heard, [{ op: "move", project: "shop", runId: "order0101", uid: "u1", to: "admin" }])
  assert.strictEqual((await v.op({ op: "move", project: "shop", state: "drop", slug: "member0101", to: "admin" })).code, 200)
  assert.deepStrictEqual(v.heard[1], { op: "move", project: "shop", runId: "member0101", uid: undefined, to: "admin" })
})

test("a completed or dropped run is deleted, and the hub is told", async t => {
  const v = await runsOn(t, { "shop/drop/order0101": SPEC })
  assert.strictEqual((await v.op({ op: "delete", project: "shop", state: "drop", slug: "order0101" })).code, 200)
  assert.ok(!fs.existsSync(path.join(v.root, "shop", "drop", "order0101")))
  assert.deepStrictEqual(v.heard, [{ op: "delete", project: "shop", runId: "order0101", uid: "u1" }])
})

test("an active or deferred run, one with its worktree left, a taken name or an unknown project is refused", async t => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "rein-repo-"))
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }))
  fs.mkdirSync(path.join(repo, ".claude", "worktrees", "tree0101"), { recursive: true })
  const v = await runsOn(t, {
    "shop/active/order0101": SPEC,
    "shop/defer/order0102": SPEC,
    "shop/complete/tree0101": { ...SPEC, "agent/frame.json": JSON.stringify({ trees: [{ repo, branch: "rein/tree0101", start: "main" }] }) },
    "shop/complete/same0101": SPEC,
    "admin/drop/same0101": SPEC,
  })
  const before = v.view.snapshot()
  for (const [state, slug] of [["active", "order0101"], ["defer", "order0102"]]) {
    assert.strictEqual((await v.op({ op: "delete", project: "shop", state, slug })).code, 409)
    assert.strictEqual((await v.op({ op: "move", project: "shop", state, slug, to: "admin" })).code, 409)
  }
  const tree = await v.op({ op: "delete", project: "shop", state: "complete", slug: "tree0101" })
  assert.strictEqual(tree.code, 409)
  assert.match(tree.body.error, /worktrees remain/)
  assert.deepStrictEqual(v.run("shop", "complete", "tree0101").trees, [path.join(repo, ".claude", "worktrees", "tree0101")])
  assert.strictEqual((await v.op({ op: "move", project: "shop", state: "complete", slug: "same0101", to: "admin" })).code, 409)
  for (const to of ["shop", "nope", "../admin", undefined]) assert.strictEqual((await v.op({ op: "move", project: "shop", state: "complete", slug: "same0101", to })).code, 400)
  assert.strictEqual((await v.op({ op: "delete", project: "shop", state: "complete", slug: "none0101" })).code, 404)
  assert.strictEqual((await v.op({ op: "rename", project: "shop", state: "complete", slug: "same0101" })).code, 400)
  assert.deepStrictEqual(v.view.snapshot(), before)
  assert.deepStrictEqual(v.heard, [])
})

test("a closed run tells the page how many retro candidates learn has not taken", async t => {
  const retro = "## 후보 1\n상태: 후보\n\n## 후보 2\n상태: 채택\n\n## 후보 3\n상태: 반영\n"
  const v = await runsOn(t, { "shop/drop/order0101": { ...SPEC, "7-retro.md": retro }, "shop/complete/order0102": SPEC })
  assert.strictEqual(v.run("shop", "drop", "order0101").retroOpen, 2)
  assert.strictEqual(v.run("shop", "complete", "order0102").retroOpen, 0)
})

test("a run's work time is the sum of its trace's work lines, across trace files; none without them", async t => {
  const line = e => JSON.stringify({ t: "2026-12-01T09:00:00.000Z", ...e })
  const v = await runsOn(t, {
    "shop/complete/order0101": {
      ...SPEC,
      "agent/trace.jsonl": [line({ ev: "load" }), line({ ev: "work", stage: "spec", ms: 60000 }), line({ ev: "tool", tool: "Write" })].join("\n") + "\n",
      "agent/trace-2.jsonl": [line({ ev: "work", stage: "land", ms: 30000 }), line({ ev: "stage", from: "land", to: null })].join("\n") + "\n",
    },
    "shop/complete/order0102": { ...SPEC, "agent/trace.jsonl": line({ ev: "load" }) + "\n" },
  })
  assert.strictEqual(v.run("shop", "complete", "order0101").work, 90000)
  assert.strictEqual(v.run("shop", "complete", "order0102").work, null)
})

test("the hub's page moves and deletes nothing", async t => {
  const v = await runsOn(t, { "shop/drop/order0101": SPEC }, { readOnly: true })
  assert.strictEqual((await v.op({ op: "delete", project: "shop", state: "drop", slug: "order0101" })).code, 405)
  assert.strictEqual(v.view.snapshot().targets, undefined)
  assert.ok(fs.existsSync(path.join(v.root, "shop", "drop", "order0101")))
})

// a view over a temp root with an active run proj/order0101 in build and a
// completed one proj/coupon0101, and the 추가 기록 API
async function followupOn(t, { readOnly = false, titler = async () => "" } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rein-view-"))
  for (const run of ["active/order0101", "complete/coupon0101"]) {
    fs.mkdirSync(path.join(root, "proj", run, "agent"), { recursive: true })
    fs.writeFileSync(path.join(root, "proj", run, "agent", "frame.json"), JSON.stringify({ stage: "build" }))
  }
  const view = makeView({ root, readOnly, titler })
  const server = http.createServer(view.handle)
  await new Promise(r => server.listen(0, "127.0.0.1", r))
  t.after(() => {
    server.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const call = (p, body, headers) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port: server.address().port, method: "POST", path: p, headers }, res => {
        const chunks = []
        res.on("data", c => chunks.push(c))
        res.on("end", () => {
          let j = null
          try { j = JSON.parse(String(Buffer.concat(chunks))) } catch {}
          resolve({ code: res.statusCode, body: j })
        })
      })
      req.on("error", reject)
      req.end(body)
    })
  const ACTIVE = { project: "proj", state: "active", runId: "order0101" }
  const op = (body, run = ACTIVE) => call("/api/followup", JSON.stringify({ ...run, ...body }), { "content-type": "application/json" })
  const up = (q, bytes, type = "application/octet-stream", run = ACTIVE) =>
    call(`/api/followup/upload?project=${run.project}&state=${run.state}&runId=${run.runId}&${q}`, bytes, { "content-type": type })
  const dir = (run = ACTIVE) => path.join(root, run.project, run.state, run.runId, "followup")
  const listed = (run = ACTIVE) => view.snapshot().projects[0].runs.find(r => r.slug === run.runId).followup
  return { root, op, up, dir, listed, CLOSED: { project: "proj", state: "complete", runId: "coupon0101" } }
}

const REC = { body: "기본값을 이번 달 1일로", kind: "apply" }

// a titler answered by hand: asked holds each body it was given, with its answer
function heldTitler() {
  const asked = []
  return { asked, titler: text => new Promise((resolve, reject) => asked.push({ text, resolve, reject })) }
}
const settle = () => new Promise(r => setTimeout(r, 20))

test("a 추가 기록 is added with its number, stage and status, and shown in the run list", async t => {
  const v = await followupOn(t)
  const a = await v.op({ op: "add", ...REC })
  assert.strictEqual(a.code, 200)
  assert.deepStrictEqual({ ...a.body.record, at: null }, { n: 1, at: null, stage: "build", by: "frame", title: "", body: REC.body, kind: "apply", status: "pending", files: [] })
  const b = await v.op({ op: "add", body: "다음 run에서", kind: "keep" })
  assert.strictEqual(b.body.record.n, 2)
  assert.strictEqual(b.body.record.status, undefined)
  assert.deepStrictEqual(v.listed().map(r => r.n), [1, 2])
  assert.deepStrictEqual(fs.readdirSync(v.dir()), ["records.json"])
})

test("a 추가 기록 is edited and deleted while open, and its number is not given again", async t => {
  const v = await followupOn(t)
  await v.op({ op: "add", ...REC })
  const e = await v.op({ op: "edit", n: 1, ...REC, body: "  기본값을\r\n30일로  ", kind: "keep" })
  assert.strictEqual(e.body.record.body, "기본값을\n30일로")
  assert.strictEqual(e.body.record.status, undefined)
  assert.strictEqual((await v.op({ op: "delete", n: 1 })).code, 200)
  assert.strictEqual((await v.op({ op: "add", ...REC })).body.record.n, 2)
  assert.strictEqual((await v.op({ op: "delete", n: 1 })).code, 404)
})

test("a saved record is titled from its body once the model answers, and the save does not wait", async t => {
  const h = heldTitler()
  const v = await followupOn(t, h)
  await v.up("image=1", "png", "image/png")
  assert.strictEqual((await v.op({ op: "add", n: 1, kind: "keep", body: "기간 문의\n\n![](followup/1-image-1.png)" }, v.CLOSED)).code, 409)
  assert.strictEqual((await v.op({ op: "add", n: 1, kind: "keep", body: "기간 문의\n\n![](followup/1-image-1.png)" })).body.record.title, "")
  assert.deepStrictEqual(h.asked.map(a => a.text), ["기간 문의"])
  await v.op({ op: "add", ...REC })
  h.asked[0].resolve("  고객 문의:  조회 기간\n설명 한 줄\n")
  await settle()
  assert.deepStrictEqual(v.listed().map(r => r.title), ["고객 문의: 조회 기간", ""])
  // no answer, or one too long for a title, leaves it without one
  h.asked[1].resolve("가".repeat(201))
  await settle()
  assert.strictEqual(v.listed()[1].title, "")
})

test("an edit titles a record anew only when its body changed or it has no title", async t => {
  const h = heldTitler()
  const v = await followupOn(t, h)
  await v.op({ op: "add", ...REC })
  // the body changed while the model read the first one: its answer is dropped
  await v.op({ op: "edit", n: 1, ...REC, body: "기본값을 30일로" })
  h.asked[0].resolve("1일로")
  await settle()
  assert.strictEqual(v.listed()[0].title, "")
  h.asked[1].resolve("30일로")
  await settle()
  assert.strictEqual((await v.op({ op: "edit", n: 1, body: "기본값을 30일로", kind: "keep" })).body.record.title, "30일로")
  assert.strictEqual(h.asked.length, 2)
  assert.strictEqual((await v.op({ op: "edit", n: 1, body: "기본값을 7일로", kind: "keep" })).body.record.title, "")
  h.asked[2].reject(new Error("no claude"))
  await settle()
  await v.op({ op: "edit", n: 1, body: "기본값을 7일로", kind: "keep" })
  assert.strictEqual(h.asked.length, 4)
  // a record deleted meanwhile stays deleted, and a body of images only is not asked about
  await v.op({ op: "delete", n: 1 })
  h.asked[3].resolve("7일로")
  await settle()
  assert.deepStrictEqual(v.listed(), [])
  await v.up("image=1", "png", "image/png")
  await v.op({ op: "add", n: 2, kind: "keep", body: "![](followup/2-image-1.png)" })
  assert.strictEqual(h.asked.length, 4)
})

test("a record to apply is locked once the session took it; a kept one is not", async t => {
  const v = await followupOn(t)
  fs.mkdirSync(v.dir())
  fs.writeFileSync(path.join(v.dir(), "records.json"), JSON.stringify({ next: 3, records: [
    { n: 1, title: "a", body: "a", kind: "apply", status: "done", note: "1-spec에 반영", files: [] },
    { n: 2, title: "b", body: "b", kind: "keep", files: [] },
  ] }))
  assert.strictEqual((await v.op({ op: "edit", n: 1, ...REC })).code, 409)
  assert.strictEqual((await v.op({ op: "delete", n: 1 })).code, 409)
  assert.strictEqual((await v.up("n=1&name=a.txt", "x")).code, 409)
  assert.strictEqual((await v.op({ op: "edit", n: 2, ...REC, kind: "keep" })).code, 200)
  assert.strictEqual((await v.op({ op: "delete", n: 2 })).code, 200)
  assert.deepStrictEqual(v.listed().map(r => [r.n, r.status, r.note]), [[1, "done", "1-spec에 반영"]])
})

test("a closed run takes only records kept as history", async t => {
  const v = await followupOn(t)
  assert.strictEqual((await v.op({ op: "add", ...REC }, v.CLOSED)).code, 409)
  const k = await v.op({ op: "add", ...REC, kind: "keep" }, v.CLOSED)
  assert.strictEqual(k.code, 200)
  assert.strictEqual(k.body.record.stage, "build")
  assert.strictEqual((await v.op({ op: "edit", n: 1, ...REC }, v.CLOSED)).code, 409)
})

test("a malformed 추가 기록 is refused", async t => {
  const v = await followupOn(t)
  assert.strictEqual((await v.op({ op: "add", ...REC, body: "" })).code, 400)
  assert.strictEqual((await v.op({ op: "add", ...REC, kind: "later" })).code, 400)
  assert.strictEqual((await v.op({ op: "add", ...REC, n: 5 })).code, 409)
  assert.strictEqual((await v.op({ op: "add", ...REC }, { project: "proj", state: "active", runId: "none" })).code, 404)
  assert.strictEqual((await v.op({ op: "add", ...REC }, { project: "proj", state: "active", runId: ".." })).code, 400)
  assert.strictEqual((await v.op({ op: "move", n: 1 })).code, 400)
})

test("an upload before the first save reserves a number, which the save then takes", async t => {
  const v = await followupOn(t)
  const img = await v.up("image=1", "png", "image/png")
  assert.deepStrictEqual([img.body.n, img.body.name], [1, "1-image-1.png"])
  const f = await v.up("n=1&name=meeting.docx", "doc")
  assert.strictEqual(f.body.name, "1-meeting.docx")
  assert.strictEqual((await v.up("n=1&name=meeting.docx", "doc")).code, 409)
  assert.strictEqual((await v.up("n=1&name=image-3.png", "png")).code, 400)
  assert.strictEqual((await v.up("n=9&name=a.txt", "x")).code, 409)
  // a record added meanwhile takes the next number, not the reserved one
  assert.strictEqual((await v.op({ op: "add", ...REC, kind: "keep" })).body.record.n, 2)
  const a = await v.op({ op: "add", n: 1, ...REC, body: "본문\n\n![](followup/1-image-1.png)\n\n![](followup/1-image-7.png)" })
  assert.strictEqual(a.code, 200)
  assert.strictEqual(a.body.record.body, "본문\n\n![](followup/1-image-1.png)")
  assert.deepStrictEqual(a.body.record.files, ["1-meeting.docx"])
  assert.strictEqual((await v.op({ op: "add", n: 1, ...REC })).code, 409)
})

test("an image the body no longer shows is removed on save, and a file is taken out", async t => {
  const v = await followupOn(t)
  await v.up("image=1", "a", "image/png")
  await v.up("n=1&image=1", "b", "image/png")
  await v.up("n=1&name=mail.eml", "m")
  await v.op({ op: "add", n: 1, ...REC, body: "x\n![](followup/1-image-2.png)" })
  assert.deepStrictEqual(fs.readdirSync(v.dir()).sort(), ["1-image-2.png", "1-mail.eml", "records.json"])
  assert.strictEqual((await v.op({ op: "unfile", n: 1, name: "1-image-2.png" })).code, 400)
  const u = await v.op({ op: "unfile", n: 1, name: "1-mail.eml" })
  assert.deepStrictEqual(u.body.record.files, [])
  assert.deepStrictEqual(fs.readdirSync(v.dir()).sort(), ["1-image-2.png", "records.json"])
  await v.op({ op: "delete", n: 1 })
  assert.deepStrictEqual(fs.readdirSync(v.dir()), ["records.json"])
})

test("the files of a number reserved and never saved are discarded; a saved record's are not", async t => {
  const v = await followupOn(t)
  await v.up("name=a.txt", "x")
  assert.strictEqual((await v.op({ op: "discard", n: 1 })).code, 200)
  assert.deepStrictEqual(fs.readdirSync(v.dir()), ["records.json"])
  await v.op({ op: "add", ...REC })
  assert.strictEqual((await v.op({ op: "discard", n: 2 })).code, 409)
  assert.strictEqual((await v.op({ op: "discard", n: 7 })).code, 409)
})

test("two uploads at once without a number reserve two numbers", async t => {
  const v = await followupOn(t)
  const [a, b] = await Promise.all([v.up("image=1", Buffer.alloc(2 * 1024 * 1024, 1), "image/png"), v.up("image=1", "small", "image/png")])
  assert.deepStrictEqual([a.body.n, b.body.n].sort(), [1, 2])
})

test("the hub's page shows the 추가 기록 and writes none", async t => {
  const v = await followupOn(t, { readOnly: true })
  fs.mkdirSync(v.dir())
  fs.writeFileSync(path.join(v.dir(), "records.json"), JSON.stringify({ next: 2, records: [{ n: 1, title: "a", body: "a", kind: "keep", files: [] }] }))
  assert.strictEqual((await v.op({ op: "add", ...REC })).code, 405)
  assert.strictEqual((await v.up("image=1", "x", "image/png")).code, 405)
  assert.deepStrictEqual(v.listed().map(r => r.n), [1])
})

import { test } from "node:test"
import assert from "node:assert/strict"
import { createServer } from "./src/server.js"

async function get(path) {
  const server = createServer().listen(0)
  await new Promise(r => server.once("listening", r))
  try {
    const res = await fetch(`http://localhost:${server.address().port}${path}`)
    return { status: res.status, html: await res.text() }
  } finally {
    server.close()
  }
}

const ids = html => [...html.matchAll(/<tr[^>]*data-id="(\d+)"/g)].map(m => Number(m[1]))
const h1 = html => (/<h1>([^<]*)<\/h1>/.exec(html) ?? [])[1]

test("status=paid shows only paid orders", async () => {
  const { status, html } = await get("/orders?status=paid")
  assert.equal(status, 200)
  assert.deepEqual(ids(html), [1001, 1003, 1005, 1007])
})

test("status=cancelled shows only cancelled orders", async () => {
  assert.deepEqual(ids((await get("/orders?status=cancelled")).html), [1004, 1008])
})

test("no status shows every order", async () => {
  assert.deepEqual(ids((await get("/orders")).html), [1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008])
})

// the 추가 기록 added while integration qa waited
test("a filtered list names its status in the title", async () => {
  assert.equal(h1((await get("/orders?status=paid")).html), "주문 목록 (결제 완료)")
  assert.equal(h1((await get("/orders?status=cancelled")).html), "주문 목록 (취소)")
})

test("the list not filtered keeps its title", async () => {
  assert.equal(h1((await get("/orders")).html), "주문 목록")
})

"use strict"

const test = require("node:test")
const assert = require("node:assert")
const fs = require("fs")
const os = require("os")
const path = require("path")
const { execFileSync } = require("child_process")

const SCRIPT = path.join(__dirname, "../../hooks/render-mockup.js")

// a to-be wider than the page: the app's screen scrolls sideways, and its
// rightmost column must still be in the shot.
const HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
  .wrap { max-width: 1200px; margin: 0 auto; }
  .compare { display: flex; flex-direction: column; gap: 12px; }
  .after { border: 1px solid #ccc; padding: 12px; }
  .canvas { overflow-x: auto; background: #fff; border: 1px solid #ccc; }
  .canvas table { min-width: 1500px; border-collapse: collapse; }
  .canvas th { border: 1px solid #999; padding: 4px; }
</style></head><body><div class="wrap">
  <section class="screen" id="wide"><h2>주문 목록</h2>
    <div class="compare"><div class="after"><div class="canvas">
      <table><tr><th>주문번호</th><th>주문일</th><th>회원</th><th>금액</th><th>주문상태</th></tr></table>
    </div></div></div>
  </section>
</div></body></html>`

// the width of a PNG, from its IHDR chunk.
const pngWidth = file => fs.readFileSync(file).readUInt32BE(16)

test("a to-be that scrolls sideways is shot whole, its rightmost column in the picture", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rein-render-test-"))
  try {
    const html = path.join(dir, "1-mockup.html")
    fs.writeFileSync(html, HTML)
    let out
    try {
      out = JSON.parse(execFileSync(process.execPath, [SCRIPT, html, path.join(dir, "shots"), "wide"], { encoding: "utf8" }).trim())
    } catch (e) {
      const said = JSON.parse(String(e.stdout || "{}").trim() || "{}")
      if (/no Chrome or Edge|no WebSocket/.test(said.error || "")) return t.skip(said.error)
      throw e
    }
    assert.deepStrictEqual(out.missing, [])
    const [shot] = out.shots
    const line = fs.readFileSync(shot.boxes, "utf8").split("\n").find(l => l.includes('"주문상태"'))
    assert.ok(line, "the rightmost column is in boxes.txt")
    const [, x, w] = /" (\d+),\d+ (\d+)x\d+$/.exec(line).map(Number)
    assert.ok(x + w <= pngWidth(shot.png), `the rightmost column (${x}+${w}) lies inside the picture (${pngWidth(shot.png)})`)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

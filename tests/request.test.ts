import { describe, expect } from "claude-code/testing"
import { REIN, moves, ran, world, test } from "./world.ts"

// A request the user wrote in the frame (~/.rein/<project>/requests/req-N/):
// status says where it is, and open_run moves it into the run.

const REQ = `${REIN}/requests/req-3`
const MD = '---\n참조: "#42"\n---\n\n주문 목록에 등급 열 추가\n![](brief/request-1.png)\n비회원은 빈칸\n'
const requestFiles = (): Record<string, string> => ({
  [`${REQ}/request.md`]: MD,
  [`${REQ}/meta.json`]: '{"state":"sent"}',
  [`${REQ}/brief/request-1.png`]: "png",
  [`${REQ}/brief/order.pdf`]: "pdf",
})
const STATUS = (request: string) => ({ tool: "mcp__rein__status", request }) as never
const OPEN = (runId: string, request?: string) => ({ tool: "mcp__rein__open_run", runId, ...(request !== undefined ? { request } : {}) }) as never
const refused = (text: string) => expect.objectContaining({ deny: expect.stringContaining(text) })
// node's rmSync of the request folder, done on the files
const removes = (files: Record<string, string>) => (argv: string[], _cwd?: string, _stdin?: string, env?: Record<string, string>) => {
  if (argv.join(" ").includes("rmSync")) for (const f of Object.keys(files)) if (f.startsWith(`${env?.REIN_TO}/`)) delete files[f]
  return { exitCode: 0 }
}
const result = (r: unknown) => (r as { result?: string }).result ?? ""

describe("a request written in the frame", () => {
  test("status names its request.md before the run opens", async ($, on) => {
    world(on, requestFiles(), undefined, null)
    const r = result(await $.tool.call(STATUS("req-3")))
    expect(r).toContain(`The user's request req-3, written in the frame: ${REQ}/request.md.`)
    expect(r).toContain(`open_run and request "req-3"`)
  })

  test("another project's request names that project, and a missing one says so", async ($, on) => {
    const files = { [`C:/Users/u/.rein/admin/requests/req-3/request.md`]: MD, [`${REIN}/active/x/1-spec.md`]: "x" }
    world(on, files, undefined, null)
    expect(result(await $.tool.call(STATUS("req-3")))).toContain("this project (proj) has no request req-3; admin has one of that number. Tell the user: if they wrote it for that project, they type /rein:spec req-3 in a Claude Code session opened in its repository")
    expect(result(await $.tool.call(STATUS("req-4")))).toContain("this project (proj) has no request req-4")
    expect(result(await $.tool.call(STATUS("3")))).toContain("request is a request's number as the frame gave it")
    expect(await $.tool.call(OPEN("order-grade", "req-3"))).toEqual(refused("this project (proj) has no request req-3; admin has one"))
    expect(await $.tool.call(OPEN("order-grade", "req-4"))).toEqual(refused("this project (proj) has no request req-4"))
    expect(Object.keys(files).some(f => f.includes("/active/order-grade/"))).toBe(false)
  })

  test("open_run moves request.md and brief/ into the run and removes the request", async ($, on) => {
    const files = requestFiles()
    world(on, files, undefined, null, { run: removes(files) })
    const r = result(await $.tool.call(OPEN("order-grade", "req-3")))
    const dir = `${REIN}/active/order-grade`
    expect(r).toContain(`It opened on the user's request req-3 from the frame: its text is now ${dir}/request.md`)
    expect(r).not.toContain("could not")
    expect(Object.keys(files).some(f => f.startsWith(`${REQ}/`))).toBe(false)
    expect(files[`${dir}/request.md`]).toBe(MD)
    expect(files[`${dir}/brief/request-1.png`]).toBe("png")
    expect(files[`${dir}/brief/order.pdf`]).toBe("pdf")
    expect(moves).toEqual([expect.objectContaining({ from: `${REQ}/brief`, to: `${dir}/brief` })])
    expect(ran).toContainEqual(expect.objectContaining({ argv: ["node", "-e", expect.stringContaining("rmSync")] }))
    expect(files[`${dir}/agent/trace.jsonl`]).toContain('"ev":"request","id":"req-3"')
  })

  test("a brief/ that cannot move is left for the main session to copy, and the request stays", async ($, on) => {
    const files = requestFiles()
    world(on, files, undefined, null, { move: () => false })
    const r = result(await $.tool.call(OPEN("order-grade", "req-3")))
    const dir = `${REIN}/active/order-grade`
    expect(r).toContain(`but its brief/ could not be moved`)
    expect(r).toContain(`Copy every file of ${REQ}/brief/ into ${dir}/brief/ yourself`)
    expect(files[`${dir}/request.md`]).toBe(MD)
    expect(files[`${REQ}/brief/request-1.png`]).toBe("png")
    expect(ran.some(c => c.argv.join(" ").includes("rmSync"))).toBe(false)
    expect(files[`${dir}/agent/trace.jsonl`]).toContain('"ev":"request","id":"req-3","error"')
  })

  test("a request folder that cannot be removed is named, so the user deletes it in the frame", async ($, on) => {
    world(on, requestFiles(), undefined, null, { run: () => ({ exitCode: 1, stderr: "EBUSY" }) })
    const r = result(await $.tool.call(OPEN("order-grade", "req-3")))
    expect(r).toContain(`The request folder ${REQ} could not be removed: tell the user to delete req-3 in the frame`)
  })

  test("a run cannot take the requests folder's name", async ($, on) => {
    world(on, {}, undefined, null)
    expect(await $.tool.call(OPEN("requests"))).toEqual(refused("D144: requests names a folder"))
  })
})

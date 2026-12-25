import { describe, expect } from "claude-code/testing"
import { DIR, key, SPEC_TEXT, world, test, type Host } from "./world.ts"

// the run's 추가 기록: the frame and the main session add records to
// followup/records.json, the main session marks each record to apply once
// the rein:followup skill took it, and status shows the ones waiting.

const FILE = `${DIR}/followup/records.json`
const TRACE = `${DIR}/agent/trace.jsonl`

type Rec = Record<string, unknown>
const rec = (n: number, kind: "apply" | "keep", more: Rec = {}) => ({ n, title: `기록 ${n}`, body: `본문 ${n}`, kind, ...(kind === "apply" ? { status: "pending" } : {}), at: "2026-12-21T10:00:00.000Z", stage: "spec", by: "frame", files: [], ...more })
const store = (next: number, ...records: Rec[]) => JSON.stringify({ next, records })
const read = (files: Record<string, string>) => JSON.parse(files[FILE]!) as { next: number; records: Rec[] }

// node renames the temp file into place (RENAME_JS) and copies an attached
// file (COPY_JS); a source that is not there fails as node would.
const host = (files: Record<string, string>): Host => ({
  run: (argv, _cwd, _stdin, env) => {
    if (argv[0] !== "node") return { exitCode: 0 }
    if (env?.REIN_FROM !== undefined && env.REIN_TO !== undefined) {
      files[key(env.REIN_TO)] = files[key(env.REIN_FROM)]!
      delete files[key(env.REIN_FROM)]
    } else if (env?.REIN_SRC !== undefined && env.REIN_DEST !== undefined) {
      if (files[key(env.REIN_SRC)] === undefined) return { exitCode: 1, stderr: `ENOENT: no such file or directory, stat '${env.REIN_SRC}'\n` }
      files[key(env.REIN_DEST)] = files[key(env.REIN_SRC)]!
    } else if (env?.REIN_TO !== undefined) delete files[key(env.REIN_TO)]
    return { exitCode: 0 }
  },
})

const call = (input: Rec, agentId?: string) => ({ tool: "mcp__rein__followup", ...input, ...(agentId ? { agentId } : {}) }) as never
const add = (more: Rec = {}) => call({ op: "add", title: "주간 회의", body: "조회 기간 기본값을 30일로 바꾼다", kind: "apply", ...more })
const mark = (n: unknown, status: unknown, note: unknown) => call({ op: "mark", n, status, note })
const refused = (text: string) => expect.objectContaining({ deny: expect.stringContaining(text) })

describe("mcp__rein__followup add", () => {
  test("records what the user asked, with its files copied beside it", async ($, on) => {
    const files: Record<string, string> = { "C:/Users/u/Downloads/minutes.txt": "회의록", "E:/proj/docs/order.pdf": "기획서 2판" }
    world(on, files, () => undefined, { stage: "build", runId: "login-fix" }, host(files))
    const out = await $.tool.call(add({ title: "  주간\n회의 ", body: "조회 기간 기본값을\r\n30일로 바꾼다\n", files: ["C:\\Users\\u\\Downloads\\minutes.txt", "docs/order.pdf"] }))
    expect(out).toEqual(expect.objectContaining({ result: expect.stringContaining("Added 추가 기록 #1, to apply. It waits for the rein:followup skill") }))
    const j = read(files)
    expect(j.next).toBe(2)
    expect(j.records).toEqual([{ n: 1, title: "주간 회의", body: "조회 기간 기본값을\n30일로 바꾼다", kind: "apply", status: "pending", at: new Date(0).toISOString(), stage: "build", by: "session", files: ["1-minutes.txt", "1-order.pdf"] }])
    expect(files[`${DIR}/followup/1-minutes.txt`]).toBe("회의록")
    expect(files[`${DIR}/followup/1-order.pdf`]).toBe("기획서 2판")
    // the source stays where it was
    expect(files["C:/Users/u/Downloads/minutes.txt"]).toBe("회의록")
    expect(Object.keys(files).filter(f => f.includes(".rein-tmp-"))).toEqual([])
    expect(files[TRACE]).toContain(`"ev":"followup","stage":"build","op":"add","n":1,"kind":"apply","files":2`)
  })

  test("takes the number past the frame's, a kept record with no status, and keeps the file's other keys", async ($, on) => {
    const files: Record<string, string> = { [FILE]: JSON.stringify({ v: 1, next: 4, records: [rec(1, "keep"), rec(2, "apply")] }) }
    world(on, files, () => undefined, undefined, host(files))
    expect(await $.tool.call(add({ kind: "keep" }))).toEqual(expect.objectContaining({ result: expect.stringContaining("Added 추가 기록 #4, kept as history. No agent reads it.") }))
    const j = read(files) as { v?: number; next: number; records: Rec[] }
    expect(j.v).toBe(1)
    expect(j.next).toBe(5)
    expect(j.records.map(r => r.n)).toEqual([1, 2, 4])
    expect(j.records[2]).not.toHaveProperty("status")
    expect(j.records[2]!.files).toEqual([])
  })

  test("writes nothing when a file cannot be copied, and removes the ones copied", async ($, on) => {
    const files: Record<string, string> = { "E:/proj/a.txt": "a", [FILE]: store(3) }
    world(on, files, () => undefined, undefined, host(files))
    expect(await $.tool.call(add({ files: ["E:/proj/a.txt", "E:/proj/gone.txt"] }))).toEqual(refused("E:/proj/gone.txt could not be copied: ENOENT"))
    expect(read(files)).toEqual({ next: 3, records: [] })
    expect(files[`${DIR}/followup/3-a.txt`]).toBeUndefined()
  })

  test("is refused for a bad input, a subagent, and no run open", async ($, on) => {
    const files: Record<string, string> = { [FILE]: store(1) }
    world(on, files, () => undefined, undefined, host(files))
    const before = files[FILE]
    expect(await $.tool.call(add({ title: " " }))).toEqual(refused("title is one line of up to 200 characters."))
    expect(await $.tool.call(add({ title: "가".repeat(201) }))).toEqual(refused("title is one line"))
    expect(await $.tool.call(add({ body: "\n " }))).toEqual(refused("body is the record itself"))
    expect(await $.tool.call(add({ kind: "later" }))).toEqual(refused("kind is apply"))
    expect(await $.tool.call(add({ files: "E:/proj/a.txt" }))).toEqual(refused("files is a list of paths"))
    expect(await $.tool.call(add({ files: ["E:/proj/image-1.png"] }))).toEqual(refused("names like image-1.png are kept for the images of a record's body"))
    expect(await $.tool.call(add({ files: ["E:/a/x.txt", "E:/b/x.txt"] }))).toEqual(refused("two of the files have the same name"))
    expect(await $.tool.call(call({ op: "list" }))).toEqual(refused("op is add"))
    expect(await $.tool.call(call({ op: "add", title: "t", body: "b", kind: "keep" }, "agent-x"))).toEqual(refused("mcp__rein__followup is called only by the main session"))
    expect(files[FILE]).toBe(before)
    expect(files[TRACE]).toContain(`"tool":"mcp__rein__followup","decision":"deny"`)
  })

  test("is refused with no run open: a closed run takes records in the frame, kept as history", async ($, on) => {
    world(on, {}, () => undefined, null)
    expect(await $.tool.call(add({ kind: "apply" }))).toEqual(refused("this session has no run open. A run that is closed or put aside takes a 추가 기록 only in the frame, kept as history (보관)"))
  })
})

describe("mcp__rein__followup mark", () => {
  test("marks a record waiting done or declined with its note", async ($, on) => {
    const files: Record<string, string> = { [FILE]: store(4, rec(1, "keep"), rec(2, "apply"), rec(3, "apply")) }
    world(on, files, () => undefined, { stage: "land", runId: "login-fix" }, host(files))
    expect(await $.tool.call(mark(2, "done", "  조회 기간 기본값을 30일로 바꿨다 "))).toEqual(expect.objectContaining({ result: "Marked 추가 기록 #2 done. Still waiting to be applied: #3." }))
    expect(read(files).records[1]).toEqual(expect.objectContaining({ status: "done", note: "조회 기간 기본값을 30일로 바꿨다", doneAt: new Date(0).toISOString() }))
    expect(await $.tool.call(mark(3, "declined", "이미 반영돼 있다"))).toEqual(expect.objectContaining({ result: "Marked 추가 기록 #3 declined. None is left waiting." }))
    expect(read(files).next).toBe(4)
    expect(files[TRACE]).toContain(`"ev":"followup","stage":"land","op":"mark","n":3,"status":"declined","note":"이미 반영돼 있다"`)
  })

  test("is refused for a record kept, marked already or not there, and for a bad input", async ($, on) => {
    const files: Record<string, string> = { [FILE]: store(4, rec(1, "keep"), rec(2, "apply", { status: "done", note: "x" }), rec(3, "apply")) }
    world(on, files, () => undefined, undefined, host(files))
    const before = files[FILE]
    expect(await $.tool.call(mark(1, "done", "x"))).toEqual(refused("추가 기록 #1 is kept as history (보관), not one to apply."))
    expect(await $.tool.call(mark(2, "declined", "x"))).toEqual(refused("추가 기록 #2 is already marked done."))
    expect(await $.tool.call(mark(9, "done", "x"))).toEqual(refused("there is no 추가 기록 #9."))
    expect(await $.tool.call(mark(1.5, "done", "x"))).toEqual(refused("n is the record's number"))
    expect(await $.tool.call(mark(3, "pending", "x"))).toEqual(refused("status is done (applied) or declined (not applied)."))
    expect(await $.tool.call(mark(3, "done", "첫 줄\n둘째 줄"))).toEqual(refused("note is one line"))
    expect(files[FILE]).toBe(before)
  })
})

describe("status with 추가 기록", () => {
  test("shows the records waiting to be applied, and nothing when none waits", async ($, on) => {
    const files: Record<string, string> = { [`${DIR}/1-spec.md`]: SPEC_TEXT, [FILE]: store(5, rec(1, "keep"), rec(2, "apply", { status: "done" }), rec(3, "apply"), rec(4, "apply")) }
    world(on, files, () => undefined, undefined, host(files))
    const status = { tool: "mcp__rein__status" } as never
    expect(((await $.tool.call(status)) as { result: string }).result).toContain(`추가 기록 waiting to be applied: #3, #4 (${FILE}; the rein:followup skill applies them)`)
    expect(((await $.tool.call({ tool: "mcp__rein__status", typed: "followup" } as never)) as { result: string }).result).toMatch(/^This is the run, and it has 추가 기록 to apply \(#3, #4\): go on with the rein:followup skill\./)
    files[FILE] = store(5, rec(1, "keep"))
    expect(((await $.tool.call(status)) as { result: string }).result).not.toContain("추가 기록")
  })
})

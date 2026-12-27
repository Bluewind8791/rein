import { describe, expect } from "claude-code/testing"
import { relay, DIR, grade, PLAN_FILE, SPEC_TEXT, store, world, test } from "./world.ts"

// 1-spec.md as the person approved it and agent/plan.md as build passed
// on it, and the design's files as build handed them on (the seal). The
// main session may change any of them; it is told once what changed, and the
// run stays where it is until it moves the run with goto.

const SPEC = `${DIR}/1-spec.md`
const PLAN = PLAN_FILE
const SRC = "E:/proj/src/login.ts"
const FROZEN_PLAN = "# plan (frozen)\n\n## 상세 설계\n\n### src/login.ts\n- 세 번째 실패에서 잠근다\n"
const WORKER = "worker-1"
// the repository the design's file is in, with its verification commands.
const REPO = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": JSON.stringify({ qa: ["npm test"] }) }
const BUILD_RUN = {
  v: 2, stage: "build", runId: "login-fix", rules: [], planFiles: [SRC], repos: ["E:/proj"],
  writes: [SRC], retries: 1, worker: WORKER, frozen: { spec: SPEC_TEXT, plan: FROZEN_PLAN },
}
// A seal that differs from any real digest, so it is broken as found.
const QA_RUN = { ...BUILD_RUN, stage: "qa", worker: undefined, sealed: { [SRC]: "stale" } }
const record = () => store.get("runs:proj/login-fix") as { stage: string; retries: number; writes: string[]; frozen?: { spec?: string; plan?: string }; sealed?: Record<string, string> }
const context = (r: unknown) => (r as { context?: string[] }).context?.join("\n") ?? ""
const deviations = { tool: "Write", file_path: `${DIR}/agent/deviations.md`, content: "# 이탈 기록\n\n없음\n", agentId: WORKER } as never
const ADVANCE = { tool: "mcp__rein__advance" } as never
const bash = { tool: "Bash", command: "ls" } as never

describe("frozen spec and plan (D160, D176)", () => {
  test("approval freezes 1-spec.md as the person saw it", async ($, on) => {
    world(on, { [SPEC]: SPEC_TEXT }, () => "승인")
    await grade($)
    await relay($, ADVANCE)
    expect(record().frozen).toEqual({ spec: SPEC_TEXT })
  })

  test("a 1-spec.md changed after approval is told to the main session once; the run stays and the worker's file is judged", async ($, on) => {
    const files: Record<string, string> = { ...REPO, [SPEC]: "# spec\n\n## 완료 판정\n\n아무거나\n", [PLAN]: FROZEN_PLAN, [SRC]: "x" }
    world(on, files, undefined, BUILD_RUN)
    const r = await $.tool.call(deviations)
    expect(context(r)).toContain("agent/deviations.md accepted")
    expect(context(r)).not.toContain("changed after the user approved it")
    const told = await $.tool.call(bash)
    expect(context(told)).toContain(`${SPEC} changed after the user approved it`)
    expect(context(told)).toContain("call mcp__rein__goto with stage spec")
    expect(record().stage).toBe("build")
    expect(files[`${DIR}/agent/trace.jsonl`]).toContain(`"ev":"drift"`)
    const passed = await $.tool.call(ADVANCE)
    expect((passed as { result?: string }).result).toContain("Build passed")
    expect(context(passed)).not.toContain("changed after")
    expect(record().stage).toBe("review")
    expect(record().frozen).toEqual({ spec: SPEC_TEXT, plan: FROZEN_PLAN, planSpec: SPEC_TEXT })
    expect(context(await $.tool.call(bash))).not.toContain("changed after")
  })

  test("a deleted 1-spec.md counts as changed", async ($, on) => {
    world(on, { [PLAN]: FROZEN_PLAN }, undefined, { ...BUILD_RUN, stage: "qa" })
    expect(context(await $.tool.call(bash))).toContain(`${SPEC} changed after the user approved it`)
    expect(record().stage).toBe("qa")
  })

  test("an agent/plan.md changed after build passed is told; the run keeps the design it passed with", async ($, on) => {
    const files: Record<string, string> = { [SPEC]: SPEC_TEXT, [PLAN]: "# plan (edited)\n" }
    world(on, files, undefined, { ...BUILD_RUN, stage: "qa" })
    const r = await $.tool.call(bash)
    expect(context(r)).toContain(`${PLAN} changed after build passed`)
    expect(context(r)).toContain("call mcp__rein__goto")
    expect(record()).toMatchObject({ stage: "qa", retries: 1, frozen: { plan: FROZEN_PLAN } })
  })

  test("untouched files are left alone and nothing is said", async ($, on) => {
    const files: Record<string, string> = { ...REPO, [SPEC]: SPEC_TEXT, [PLAN]: FROZEN_PLAN, [SRC]: "x" }
    world(on, files, undefined, BUILD_RUN)
    await $.tool.call(deviations)
    const r = await $.tool.call(ADVANCE)
    expect(context(r)).not.toContain("changed after")
    expect(record().stage).toBe("review")
  })

  test("in build only 1-spec.md counts; agent/plan.md is still being written", async ($, on) => {
    const files: Record<string, string> = { ...REPO, [SPEC]: "changed\n", [PLAN]: "# a new plan\n" }
    world(on, files, undefined, BUILD_RUN)
    const r = (await relay($, ADVANCE)) as { deny?: string }
    expect(r.deny).toContain(`${SPEC} changed after the user approved it`)
    expect(r.deny).not.toContain(`${PLAN} changed`)
    expect(record().stage).toBe("build")
  })

  test("line endings alone are no change: an editor rewrote the CRLF of what was frozen as LF", async ($, on) => {
    const crlf = (s: string) => s.replace(/\n/g, "\r\n")
    const files: Record<string, string> = { ...REPO, [SPEC]: SPEC_TEXT, [PLAN]: FROZEN_PLAN, [SRC]: "x" }
    world(on, files, undefined, { ...BUILD_RUN, stage: "qa", frozen: { spec: crlf(SPEC_TEXT), plan: crlf(FROZEN_PLAN) } })
    expect(context(await $.tool.call(bash))).not.toContain("changed after")
    expect(record().stage).toBe("qa")
  })

  test("approving 1-spec.md again shows what changed since the last approval", async ($, on) => {
    const asked: string[] = []
    const now = SPEC_TEXT.replace("세 번", "다섯 번")
    world(on, { [SPEC]: now }, q => (asked.push(q), "승인"), { stage: "spec", runId: "login-fix", frozen: { spec: SPEC_TEXT } })
    await grade($)
    await relay($, ADVANCE)
    expect(asked[0]).toContain("바뀐 것 (승인된 내용 → 지금)")
    expect(asked[0]).toContain("> - 로그인에 세 번 실패하면 잠긴다\n> + 로그인에 다섯 번 실패하면 잠긴다")
    expect(asked[0]).not.toContain("## 영향 범위")
    expect(record().frozen).toEqual({ spec: now })
  })

  test("a first approval has nothing to compare and shows no changes", async ($, on) => {
    const asked: string[] = []
    world(on, { [SPEC]: SPEC_TEXT }, q => (asked.push(q), "승인"))
    await grade($)
    await relay($, ADVANCE)
    expect(asked[0]).not.toContain("바뀐 것")
  })

  test("a run frozen before D160 is not measured", async ($, on) => {
    const files: Record<string, string> = { [SPEC]: "changed\n", [PLAN]: "changed\n", [SRC]: "x" }
    world(on, files, undefined, { ...BUILD_RUN, stage: "qa", frozen: undefined })
    expect(context(await $.tool.call(bash))).not.toContain("changed after")
    expect(record().stage).toBe("qa")
  })

  test("the main session's own write of 1-spec.md is told at once; the run stays", async ($, on) => {
    const files: Record<string, string> = { [SPEC]: SPEC_TEXT, [PLAN]: FROZEN_PLAN }
    world(on, files, undefined, { ...BUILD_RUN, stage: "qa" })
    const r = await $.tool.call({ tool: "Write", file_path: SPEC, content: `${SPEC_TEXT}\n더함\n` } as never)
    expect(r).not.toHaveProperty("deny")
    expect(context(r)).toContain(`${SPEC} changed after the user approved it`)
    expect(record().stage).toBe("qa")
  })
})

describe("the seal of what build handed on (D176)", () => {
  test("build's pass seals the design's and handoff files", async ($, on) => {
    const plan = `${FROZEN_PLAN}\n## 넘길 것\n\n### 01.sql\n- 운영 DB에 돌린다\n`
    world(on, { ...REPO, [SPEC]: SPEC_TEXT, [PLAN]: plan, [SRC]: "x", [`${DIR}/handoff/01.sql`]: "update t set a = 1;" }, undefined, BUILD_RUN)
    await $.tool.call(deviations)
    await $.tool.call(ADVANCE)
    expect(Object.keys(record().sealed ?? {})).toEqual([SRC, `${DIR}/handoff/01.sql`])
  })

  test("a design's file the main session changes after build is told; goto review has it reviewed again", async ($, on) => {
    const files: Record<string, string> = { [SPEC]: SPEC_TEXT, [PLAN]: FROZEN_PLAN, [SRC]: "x" }
    world(on, files, undefined, { ...QA_RUN, writes: [] })
    const r = await $.tool.call({ tool: "Bash", command: "sed -i s/x/y/ src/login.ts" } as never)
    expect(r).not.toHaveProperty("deny")
    expect(context(r)).toContain(`these files changed after build passed: ${SRC}`)
    expect(context(r)).toContain("mcp__rein__goto with stage review")
    expect(record()).toMatchObject({ stage: "qa", retries: 1, sealed: { [SRC]: "stale" } })
    const moved = await $.tool.call({ tool: "mcp__rein__goto", stage: "review" } as never)
    expect(context(moved)).toContain("rein:review")
    expect(record()).toMatchObject({ stage: "review", retries: 0, writes: [SRC] })
    expect(record().sealed?.[SRC]).not.toBe("stale")
  })

  test("a sealed file changed again is not told again; a change after a new seal is, and so is another file changing after it", async ($, on) => {
    const OTHER = "E:/proj/src/lock.ts"
    const files: Record<string, string> = { [SPEC]: SPEC_TEXT, [PLAN]: FROZEN_PLAN, [SRC]: "x", [OTHER]: "a" }
    world(on, files, undefined, { ...QA_RUN, planFiles: [SRC, OTHER], writes: [], sealed: { [SRC]: "stale", [OTHER]: "stale" } })
    const look = async () => context(await $.tool.call({ tool: "Bash", command: "npm test" } as never))
    // both changed since the seal: told once, with both.
    expect(await look()).toContain(`these files changed after build passed: ${SRC}, ${OTHER}`)
    files[SRC] = "y"
    expect(await look()).not.toContain("these files changed after build passed")
    files[OTHER] = "b"
    expect(await look()).not.toContain("these files changed after build passed")
    // a new seal: a change after it is told.
    await $.tool.call({ tool: "mcp__rein__goto", stage: "review" } as never)
    store.set("runs:proj/login-fix", { ...record(), stage: "qa" })
    files[SRC] = "z"
    expect(await look()).toContain(`these files changed after build passed: ${SRC}`)
    files[SRC] = "w"
    expect(await look()).not.toContain("these files changed after build passed")
    files[OTHER] = "c"
    expect(await look()).toContain(`these files changed after build passed: ${SRC}, ${OTHER}`)
  })

  test("in qa, a change to handoff files alone may be a query's result; one with a code file may not", async ($, on) => {
    const HANDOFF = `${DIR}/handoff/01.sql`
    const files: Record<string, string> = { [SPEC]: SPEC_TEXT, [PLAN]: FROZEN_PLAN, [SRC]: "x", [HANDOFF]: "select 1;" }
    world(on, files, undefined, { ...QA_RUN, stage: "qa-integration", writes: [], sealed: { [HANDOFF]: "stale" } })
    const alone = context(await $.tool.call(bash))
    expect(alone).toContain(`these files changed after build passed: ${HANDOFF}`)
    expect(alone).toContain("When what the person applies stays the same (a result written in, a query that only reads and that they have run since, a comment, wording), no goto is needed: go on, and tell the user it was not reviewed again.")
    expect(alone).toContain("When it differs (a statement that changes data or schema, a value, a step or its order), call goto once the user's edits are done, before the run goes on.")
    store.set("runs:proj/login-fix", { ...record(), sealed: { [SRC]: "stale", [HANDOFF]: "stale" } })
    const both = context(await $.tool.call(bash))
    expect(both).toContain(`these files changed after build passed: ${SRC}, ${HANDOFF}`)
    expect(both).toContain("mcp__rein__goto with stage review")
    expect(both).not.toContain("no goto is needed")
  })

  test("a file off the design is the main session's environment and moves nothing", async ($, on) => {
    world(on, { ...REPO, [SPEC]: SPEC_TEXT, [PLAN]: FROZEN_PLAN, [SRC]: "x" }, undefined, BUILD_RUN)
    await $.tool.call(deviations)
    await $.tool.call(ADVANCE)
    store.set("runs:proj/login-fix", { ...record(), stage: "qa" })
    const r = await $.tool.call({ tool: "Write", file_path: "E:/proj/.rein/tsc-changed.js", content: "//" } as never)
    expect(r).not.toHaveProperty("deny")
    expect(context(r)).not.toContain("D176")
    expect(record().stage).toBe("qa")
  })

  test("advance tells what changed past a judgment along with its own answer", async ($, on) => {
    world(on, { [SPEC]: SPEC_TEXT, [PLAN]: FROZEN_PLAN, [SRC]: "x" }, undefined, QA_RUN)
    const r = (await $.tool.call(ADVANCE)) as { deny?: string }
    expect(r.deny).toContain("D50: E:/proj/.rein/config.json (it does not exist)")
    expect(r.deny).toContain("these files changed after build passed")
    expect(record().stage).toBe("qa")
  })
})

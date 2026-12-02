import { describe, expect } from "claude-code/testing"
import { relay, DIR, grade, PLAN_FILE, REIN, SPEC_TEXT, spawned, store, world, test } from "./world.ts"

// The project rules open_run freezes for the run, which the planner gets
// in build and the agents of build and review may read; and what the main
// session may write in build.

const RULES = `${REIN}/rules`
const BUILD_RUN = { stage: "build", runId: "login-fix" }
const ADVANCE = { tool: "mcp__rein__advance" } as never
const PLANNER = { tool_use_id: "p", prompt: "설계해 줘", description: "design", subagentType: "rein:planner" } as never

const write = (file_path: string, content = "x") => ({ tool: "Write", file_path, content }) as never
const read = (file_path: string) => ({ tool: "Read", input: { file_path } }) as never
const context = (r: unknown) => (r as { context?: string[] }).context?.join("\n") ?? ""

const QA = JSON.stringify({ qa: ["npm test"] })

// A repository at the session root, one nested under it, one outside it;
// the first two have their verification commands.
const REPOS = {
  "E:/proj/.git/HEAD": "",
  "E:/proj/.rein/config.json": QA,
  "E:/proj/api/.git/HEAD": "",
  "E:/proj/api/.rein/config.json": QA,
  "E:/other/.git/HEAD": "",
  [`${DIR}/1-spec.md`]: SPEC_TEXT,
}

const RULE_FILES = {
  [`${RULES}/api.md`]: "---\npaths:\n  - \"src/api/**\"\n  - lib/**/*.ts\n---\n# API\n",
  [`${RULES}/web.md`]: "---\npaths: [\"web/**/*.{ts,tsx}\", 'css/**']\n---\n# Web\n",
  [`${RULES}/all.md`]: "# 모든 파일\n",
  [`${RULES}/notes.txt`]: "not a rule",
}

describe("rules", () => {
  test("open_run freezes the rules and the planner's task lists them", async ($, on) => {
    const files: Record<string, string> = { ...RULE_FILES }
    world(on, files, () => "승인", null)
    expect(await $.tool.call({ tool: "mcp__rein__open_run", runId: "login-fix" } as never)).toEqual(
      expect.objectContaining({ result: expect.stringContaining("Run opened") }),
    )
    const load = files[`${DIR}/agent/trace.jsonl`] ?? ""
    expect(load).toContain(`"name":"all","hash":"`)
    expect(load).toContain(`"paths":null`)
    expect(load).toContain(`"name":"api","hash":"`)
    expect(load).not.toContain("notes")

    await $.tool.call(write(`${DIR}/1-spec.md`, SPEC_TEXT))
    await grade($)
    expect(context(await relay($, ADVANCE))).toContain("Invoke the rein:build skill")
    await $.agent.spawn(PLANNER)
    const task = spawned.at(-1)!.prompt ?? ""
    expect(task).toContain("- Project rules frozen for this run (D115).")
    expect(task).toContain(`- ${RULES}/api.md (paths: src/api/**, lib/**/*.ts)`)
    expect(task).toContain(`- ${RULES}/web.md (paths: web/**/*.{ts,tsx}, css/**)`)
    expect(task).toContain(`- ${RULES}/all.md (no paths: list, always applies)`)
  })

  test("the rule hash is the SHA-256 of the file's bytes", async ($, on) => {
    const files: Record<string, string> = { [`${RULES}/abc.md`]: "abc" }
    world(on, files, undefined, null)
    await $.tool.call({ tool: "mcp__rein__open_run", runId: "login-fix" } as never)
    expect(files[`${DIR}/agent/trace.jsonl`]).toContain("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
  })

  test("no rules folder means no rules", async ($, on) => {
    world(on, {}, () => "승인", null)
    await $.tool.call({ tool: "mcp__rein__open_run", runId: "login-fix" } as never)
    await $.tool.call(write(`${DIR}/1-spec.md`, SPEC_TEXT))
    await grade($)
    expect(context(await relay($, ADVANCE))).toContain("now in the build stage")
    expect((store.get("runs:proj/login-fix") as { rules: unknown[] }).rules).toEqual([])
    await $.agent.spawn(PLANNER)
    expect(spawned.at(-1)!.prompt).not.toContain("Project rules")
  })

  test("frozen rules are readable in build and review, a later one and other stages ask", async ($, on) => {
    const files: Record<string, string> = { ...RULE_FILES }
    world(on, files, () => "승인", null)
    await $.tool.call({ tool: "mcp__rein__open_run", runId: "login-fix" } as never)
    const allow = expect.objectContaining({ decision: "allow" })
    const ask = { decision: "ask" }
    expect(await $.tool.check(read(`${RULES}/api.md`))).toEqual(ask)
    expect(await $.tool.check(read(`${DIR}/1-spec.md`))).toEqual(allow)
    expect(await $.tool.check({ tool: "Grep", input: { pattern: "x", path: DIR } } as never)).toEqual(allow)

    await $.tool.call(write(`${DIR}/1-spec.md`, SPEC_TEXT))
    await grade($)
    await relay($, ADVANCE)
    files[`${RULES}/late.md`] = "# late"
    expect(await $.tool.check(read(`${RULES.replace(/\//g, "\\")}\\api.md`))).toEqual(allow)
    expect(await $.tool.check(read(`${RULES}/late.md`))).toEqual(ask)
    expect(await $.tool.check(read(`${RULES}/../rules/api.md`))).toEqual(ask)
    expect(await $.tool.check({ tool: "Write", input: { file_path: PLAN_FILE, content: "x" } } as never)).toEqual(allow)
    expect(await $.tool.check({ tool: "Write", input: { file_path: "E:/proj/.rein/config.json", content: "x" } } as never)).toEqual(ask)

    const record = store.get("runs:proj/login-fix") as Record<string, unknown>
    store.set("runs:proj/login-fix", { ...record, stage: "review" })
    expect(await $.tool.check(read(`${RULES}/api.md`))).toEqual(allow)
    store.set("runs:proj/login-fix", { ...record, stage: "qa" })
    expect(await $.tool.check(read(`${RULES}/api.md`))).toEqual(ask)
  })
})

describe("the main session in build", () => {
  // the main session writes what it likes; a 1-spec.md it changes after
  // the approval is told, and the run stays until it goes back with goto.
  test("a 1-spec.md written in build is told; the run stays in build", async ($, on) => {
    world(on, { ...REPOS }, undefined, { ...BUILD_RUN, frozen: { spec: SPEC_TEXT } })
    const r = await $.tool.call(write(`${DIR}/1-spec.md`))
    expect(r).toEqual(expect.objectContaining({ result: "ok" }))
    expect((r as { context?: string[] }).context?.[0]).toContain("1-spec.md changed after the user approved it")
    expect((store.get("runs:proj/login-fix") as { stage: string }).stage).toBe("build")
  })

  test("the main session writes config.json and source in build", async ($, on) => {
    world(on, { ...REPOS, "E:/proj/docs/readme.md": "" }, undefined, BUILD_RUN)
    const ok = expect.objectContaining({ result: "ok" })
    for (const p of [".rein/config.json", "E:/proj/docs/.rein/config.json", "E:/other/.rein/config.json", "E:/proj/src/login.ts"]) {
      expect([p, await $.tool.call(write(p))]).toEqual([p, ok])
    }
  })

  test("a failing file system check refuses the write (fail closed)", async ($, on) => {
    let broken = false
    const files = new Proxy<Record<string, string>>({ ...REPOS }, {
      ownKeys: target => {
        if (broken) throw new Error("disk gone")
        return Reflect.ownKeys(target)
      },
    })
    world(on, files, undefined, BUILD_RUN)
    broken = true
    const r = await $.tool.call(write("E:/proj/.rein/config.json"))
    expect(r).toEqual({ deny: expect.stringContaining("Rein: a hook rule failed") })
  })
})

import { describe, expect } from "claude-code/testing"
import { knowledgeDescription, knowledgeDomains, knowledgeIndex } from "../hooks/lib/knowledge.ts"
import { relay, DIR, grade, PLAN_FILE, REIN, SPEC_TEXT, spawned, world, test } from "./world.ts"

// Domain rules in a folder under rules/ and domain knowledge under
// knowledge/<domain>/, listed for the agents that get it.

const RULES = `${REIN}/rules`
const KNOW = `${REIN}/knowledge`
const FILES = ["E:/proj/src/login.ts"]
const OPEN = { tool: "mcp__rein__open_run", runId: "login-fix" } as never
const ADVANCE = { tool: "mcp__rein__advance" } as never
const STATUS = { tool: "mcp__rein__status" } as never
const BUILD_RUN = { v: 2, stage: "build", runId: "login-fix", rules: [], planFiles: FILES, repos: ["E:/proj"], writes: [], retries: 0 }
const REVIEW_RUN = { ...BUILD_RUN, stage: "review", writes: FILES }
// the repository and the design the worker builds from.
const DESIGNED = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": JSON.stringify({ qa: ["npm test"] }), [PLAN_FILE]: "## 상세 설계\n\n### src/login.ts\n- 잠근다\n" }
const KNOWLEDGE = {
  [`${KNOW}/spring/tx.md`]: "---\ndescription: \"트랜잭션 경계\"\n---\n# tx\n",
  [`${KNOW}/spring/plain.md`]: "# no front matter\n",
  [`${KNOW}/flat.md`]: "---\ndescription: not in a domain folder\n---\n",
  [`${KNOW}/spring/pages/SCHEMA.md`]: "---\ndescription: 화면 지식\n---\n",
  [`${KNOW}/spring/pages/order/order0103/index.md`]: "# 주문순번관리\n",
  [`${KNOW}/spring/raw/a.md`]: "no SCHEMA.md",
}
const INDEX = `- ${KNOW}/spring/pages/: 화면 지식\n- ${KNOW}/spring/plain.md\n- ${KNOW}/spring/raw/\n- ${KNOW}/spring/tx.md: 트랜잭션 경계`

const write = (file_path: string, content: string, agentId?: string) => ({ tool: "Write", file_path, content, agentId }) as never
const read = (file_path: string) => ({ tool: "Read", input: { file_path } }) as never
const spawn = (subagentType: string) => ({ tool_use_id: "t", prompt: "reason", description: subagentType, subagentType }) as never
const context = (r: unknown) => (r as { context?: string[] }).context?.join("\n") ?? ""
// the main session's rein:planner in build; the task the hook gave it.
async function plannerTask($: { agent: { spawn: (e: never) => Promise<unknown> } }): Promise<string> {
  await $.agent.spawn(spawn("rein:planner"))
  return spawned.at(-1)!.prompt ?? ""
}

async function status($: { tool: { call: (e: never) => Promise<unknown> } }): Promise<string> {
  return ((await $.tool.call(STATUS)) as { result: string }).result
}

describe("rules in a domain folder (D210)", () => {
  test("open_run freezes rules one folder down, named by their path under rules/", async ($, on) => {
    const files: Record<string, string> = {
      [`${RULES}/api.md`]: "# api\n",
      [`${RULES}/spring/naming.md`]: "---\npaths: src/**\n---\n# naming\n",
      [`${RULES}/web/naming.md`]: "# web naming\n",
      [`${RULES}/spring/deep/x.md`]: "too deep",
      [`${RULES}/spring/notes.txt`]: "not a rule",
    }
    world(on, files, () => "승인", null)
    await $.tool.call(OPEN)
    const load = files[`${DIR}/agent/trace.jsonl`] ?? ""
    expect(load).toContain(`"name":"api","hash":"`)
    expect(load).toContain(`"name":"spring/naming","hash":"`)
    expect(load).toContain(`"name":"web/naming","hash":"`)
    expect(load).not.toContain("deep")
    expect(load).not.toContain("notes")

    await $.tool.call(write(`${DIR}/1-spec.md`, SPEC_TEXT))
    await grade($)
    expect(context(await relay($, ADVANCE))).toContain("now in the build stage")
    expect(await plannerTask($)).toContain(`- ${RULES}/spring/naming.md (paths: src/**)`)
  })

  test("open_run freezes the shared rules of ~/.rein/rules too, named rules:<name>", async ($, on) => {
    const SHARED = "C:/Users/u/.rein/rules"
    const files: Record<string, string> = {
      [`${RULES}/api.md`]: "# api\n",
      [`${SHARED}/api.md`]: "---\npaths: src/**\n---\n# shared api\n",
      [`${SHARED}/common/log.md`]: "# log\n",
    }
    world(on, files, () => "승인", null)
    await $.tool.call(OPEN)
    const load = files[`${DIR}/agent/trace.jsonl`] ?? ""
    expect(load).toContain(`"name":"api","hash":"`)
    expect(load).toContain(`"name":"rules:api","hash":"`)
    expect(load).toContain(`"name":"rules:common/log","hash":"`)

    await $.tool.call(write(`${DIR}/1-spec.md`, SPEC_TEXT))
    await grade($)
    expect(context(await relay($, ADVANCE))).toContain("now in the build stage")
    const task = await plannerTask($)
    expect(task).toContain(`- ${SHARED}/api.md (shared, every repository of the run; paths: src/**)`)
    expect(task).toContain(`- ${RULES}/api.md (no paths: list, always applies)`)
  })

  test("review names a folder rule by its path under rules/", async ($, on) => {
    const rules = [{ name: "spring/naming", path: `${RULES}/spring/naming.md`, hash: "h", paths: null }]
    world(on, {}, undefined, { ...REVIEW_RUN, rules })
    expect(await status($)).toContain(`- spring/naming.md: ${RULES}/spring/naming.md`)
    await $.agent.spawn(spawn("rein:reviewer"))
    expect(spawned[0]!.prompt).toContain("`spring/naming.md`")
    const review = "## 설계 대조\n\n판정: 통과\n\n## 룰 체크\n\n- `spring/naming.md` — 판정: 통과\n\n## 정확성\n\n판정: 통과\n\n## spec 대조\n\n판정: 통과\n"
    await $.tool.call(write(`${DIR}/agent/review.md`, review, "agent-rein:reviewer"))
    expect(await status($)).toContain("stage: qa")
  })
})

describe("domain knowledge (D211)", () => {
  test("the planner's task and status's index file list each domain's files and folders, not loose files or what a folder holds", async ($, on) => {
    const files: Record<string, string> = { ...KNOWLEDGE }
    world(on, files, () => "승인", null)
    await $.tool.call(OPEN)
    await $.tool.call(write(`${DIR}/1-spec.md`, SPEC_TEXT))
    await grade($)
    // the approval gives no index; the planner gets it.
    expect(context(await relay($, ADVANCE))).not.toContain("Domain knowledge")
    const entry = await plannerTask($)
    expect(entry).toContain("Domain knowledge (D211)")
    expect(entry).toContain("Use it for the design: where things go")
    expect(entry).toContain(INDEX)
    expect(entry).not.toContain("flat.md")
    expect(entry).toContain("A path ending in / is a folder (D212)")
    expect(entry).not.toContain("order0103")
    expect(entry).not.toContain("a.md")
    // status names the file that holds the index instead of repeating it.
    const shown = await status($)
    expect(shown).not.toContain(INDEX)
    expect(shown).toContain(`Domain knowledge (D211): 4 files and folders, each with its description, listed in ${DIR}/agent/knowledge.md.`)
    expect(files[`${DIR}/agent/knowledge.md`]).toContain(INDEX)
    expect(files[`${DIR}/agent/knowledge.md`]).toContain("The main session, rein:as-is, rein:planner and rein:worker use it.")
    // a knowledge file added later reaches the index at the next status.
    files[`${KNOW}/spring/new.md`] = "---\ndescription: 새 지식\n---\n"
    expect(await status($)).toContain("5 files and folders")
    expect(files[`${DIR}/agent/knowledge.md`]).toContain(`- ${KNOW}/spring/new.md: 새 지식`)
  })

  test("the worker gets the index", async ($, on) => {
    world(on, { ...KNOWLEDGE, ...DESIGNED }, undefined, BUILD_RUN)
    await $.agent.spawn(spawn("rein:worker"))
    expect(spawned[0]!.prompt).toContain("it never widens the design")
    expect(spawned[0]!.prompt).toContain(INDEX)
  })

  test("the reviewer does not get the index", async ($, on) => {
    world(on, { ...KNOWLEDGE }, undefined, REVIEW_RUN)
    await $.agent.spawn(spawn("rein:reviewer"))
    expect(spawned[0]!.prompt).not.toContain("Domain knowledge")
  })

  test("no knowledge folder, no index", async ($, on) => {
    world(on, { ...DESIGNED }, undefined, BUILD_RUN)
    await $.agent.spawn(spawn("rein:worker"))
    expect(spawned[0]!.prompt).toContain("Write the code of a Rein run")
    expect(spawned[0]!.prompt).not.toContain("Domain knowledge")
    expect(await plannerTask($)).not.toContain("Domain knowledge")
    expect(await status($)).not.toContain("Domain knowledge")
  })

  test("knowledge reads without a prompt while a run is open", async ($, on) => {
    world(on, { ...KNOWLEDGE }, undefined, BUILD_RUN)
    const allow = expect.objectContaining({ decision: "allow" })
    expect(await $.tool.check(read(`${KNOW}/spring/tx.md`))).toEqual(allow)
    expect(await $.tool.check(read(`${KNOW}/spring/pages/order/order0103/index.md`))).toEqual(allow)
    expect(await $.tool.check({ tool: "Grep", input: { pattern: "x", path: KNOW } } as never)).toEqual(allow)
    expect(await $.tool.check(read(`${KNOW}/../rules/api.md`))).toEqual({ decision: "ask" })
    expect(await $.tool.check({ tool: "Write", input: { file_path: `${KNOW}/spring/tx.md`, content: "x" } } as never)).toEqual({ decision: "ask" })
  })

  test("knowledge reads without a prompt when no run is open too; writes and other files still ask", async ($, on) => {
    world(on, { ...KNOWLEDGE }, undefined, null)
    const allow = expect.objectContaining({ decision: "allow" })
    expect(await $.tool.check(read(`${KNOW}/spring/tx.md`))).toEqual(allow)
    expect(await $.tool.check({ tool: "Glob", input: { pattern: "**/*.md", path: `${KNOW}/spring` } } as never)).toEqual(allow)
    expect(await $.tool.check({ tool: "Grep", input: { pattern: "x", path: KNOW } } as never)).toEqual(allow)
    expect(await $.tool.check({ tool: "Glob", input: { pattern: "../../rules/*.md", path: KNOW } } as never)).toEqual({ decision: "ask" })
    expect(await $.tool.check(read(`${KNOW}/../rules/api.md`))).toEqual({ decision: "ask" })
    expect(await $.tool.check(read(`C:/Users/u/.rein/other/knowledge/a/x.md`))).toEqual({ decision: "ask" })
    expect(await $.tool.check({ tool: "Write", input: { file_path: `${KNOW}/spring/tx.md`, content: "x" } } as never)).toEqual({ decision: "ask" })
  })

  test("knowledge is not a slug", async ($, on) => {
    world(on, {}, undefined, null)
    expect(await $.tool.call({ tool: "mcp__rein__open_run", runId: "knowledge" } as never)).toEqual(
      expect.objectContaining({ deny: expect.stringContaining("D144") }),
    )
  })

  test("the description is the front matter's description: line, unquoted", () => {
    expect(knowledgeDescription("---\ndescription: 'a b'\n---\n")).toBe("a b")
    expect(knowledgeDescription("---\ntitle: x\n---\ndescription: body\n")).toBeNull()
    expect(knowledgeDescription("description: no front matter\n")).toBeNull()
    expect(knowledgeIndex([], "use")).toBeUndefined()
  })

  test("the index asks for a line in agent/knowledge-drift.md where the knowledge and the code disagree", () => {
    expect(knowledgeIndex([{ path: "a.md", description: null }], "use")).toContain("add a line to agent/knowledge-drift.md in the run folder")
  })
})

describe("domain knowledge in every session", () => {
  // the engine beneath answers with the context it was given.
  const engine = (on: (event: "prompt.submit", f: (_$: unknown, e: { text: string; context?: string[] }) => Promise<unknown>) => void) =>
    on("prompt.submit", async (_$, e) => ({ text: e.text, context: e.context }))
  const prompt = async ($: { prompt: { submit: (e: never) => Promise<unknown> } }, origin?: string) =>
    ((await $.prompt.submit({ text: "질문", ...(origin ? { origin: { kind: origin } } : {}) } as never)) as { context?: string[] }).context
  const submit = async ($: { prompt: { submit: (e: never) => Promise<unknown> } }, on: never) => {
    engine(on)
    return prompt($)
  }

  test("without a run, the first user prompt carries each domain's folder and how many files and folders it holds", async ($, on) => {
    world(on, { ...KNOWLEDGE }, undefined, null)
    const ctx = await submit($, on as never)
    expect(ctx).toHaveLength(1)
    const text = ctx![0]!
    expect(text).toContain("look in it before you search the code")
    expect(text).toContain(`- ${KNOW}/spring/: 4 files and folders`)
    expect(text).not.toContain("tx.md")
    expect(text).not.toContain("flat.md")
    expect(text).not.toContain("knowledge-drift")
  })

  test("only the first: a later prompt carries nothing", async ($, on) => {
    world(on, { ...KNOWLEDGE }, undefined, null)
    engine(on as never)
    expect(await prompt($)).toHaveLength(1)
    expect(await prompt($)).toBeUndefined()
  })

  test("not with a background agent's notice; the user's prompt after it carries it", async ($, on) => {
    world(on, { ...KNOWLEDGE }, undefined, null)
    engine(on as never)
    expect(await prompt($, "task-notification")).toBeUndefined()
    expect(await prompt($)).toHaveLength(1)
  })

  test("in a run too, pointing at the run's own index", async ($, on) => {
    world(on, { ...KNOWLEDGE }, undefined, BUILD_RUN)
    const text = (await submit($, on as never))?.join("\n") ?? ""

    expect(text).toContain("follow the knowledge index that mcp__rein__status names instead")
  })

  test("no knowledge folder, no context", async ($, on) => {
    world(on, {}, undefined, null)
    expect(await submit($, on as never)).toBeUndefined()
  })

  test("one domain per line, by its folder", () => {
    const text = knowledgeDomains([
      { path: "C:/r/p/knowledge/a/x.md", description: null },
      { path: "C:/r/p/knowledge/b/pages/", description: null },
      { path: "C:/r/p/knowledge/a/y.md", description: "y" },
    ])
    expect(text).toContain("- C:/r/p/knowledge/a/: 2 files and folders")
    expect(text).toContain("- C:/r/p/knowledge/b/: 1 file or folder")
    expect(knowledgeDomains([])).toBeUndefined()
  })
})

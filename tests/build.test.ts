import { describe, expect } from "claude-code/testing"
import { globToRegExp } from "../hooks/lib/glob.ts"
import { parseDeviations, parsePlan } from "../hooks/lib/parse.ts"
import { applicableRules } from "../hooks/lib/rules.ts"
import { normalizeRun } from "../hooks/lib/state.ts"
import { backToBuild, gitWrite, holdRoute, toBuild, workerTask } from "../hooks/stages/build.ts"
import { built, COVER, DIR, gitSub, grade, PLAN_FILE, ran, REIN, relay, SPEC_TEXT, spawned, store, world, test } from "./world.ts"

// The build stage: entered from spec's approval, no worktree made yet,
// rein:planner writing agent/plan.md, rein:worker writing the code from it
// under build's light rules, agent/deviations.md, and advance taking the run
// to review with no one asked. Every later failure comes back here.

const RULES = [
  { name: "api", path: `${REIN}/rules/api.md`, hash: "h", paths: ["src/**"] },
  { name: "web", path: `${REIN}/rules/web.md`, hash: "h", paths: ["web/**/*.{ts,tsx}"] },
  { name: "all", path: `${REIN}/rules/all.md`, hash: "h", paths: null },
]
const QA = JSON.stringify({ qa: ["npm test"] })
const FILES = ["E:/proj/src/login.ts", "E:/proj/tests/login.test.ts"]
const WORKER = "agent-rein:worker"
const DEVIATIONS = `${DIR}/agent/deviations.md`
const NONE = "# 이탈 기록\n\n없음\n"
const PLAN = `# 로그인 재시도

## 변경 요약

세 번 실패하면 잠근다.

## 접근 방법

재시도 횟수를 세션에 둔다.

## 상세 설계

### \`src/login.ts\`
- 재시도 횟수를 센다
- 테스트: tests/login.test.ts

### tests/login.test.ts — 새 파일
- 세 번째 실패에서 잠기는지 본다
- 테스트: tests/login.test.ts
${COVER}`
const REPO = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": QA, [`${DIR}/1-spec.md`]: SPEC_TEXT }
// a run in build with its design read and its worker spawned.
const BUILD_RUN = { v: 2, stage: "build", runId: "login-fix", rules: RULES, planFiles: FILES, repos: ["E:/proj"], writes: [], retries: 0, worker: WORKER }
const ADVANCE = { tool: "mcp__rein__advance" } as never
const STATUS = { tool: "mcp__rein__status" } as never
const SPAWN_WORKER = { tool_use_id: "w", prompt: "just make it pass", description: "build", subagentType: "rein:worker" } as never
const SPAWN_PLANNER = (prompt = "") => ({ tool_use_id: "p", prompt, description: "design", subagentType: "rein:planner" }) as never

const write = (file_path: string, content = "x", agentId = WORKER) => ({ tool: "Write", file_path, content, agentId }) as never
const main = (file_path: string, content = "x") => ({ tool: "Write", file_path, content }) as never
const bash = (command: string, agentId = WORKER) => ({ tool: "Bash", command, agentId }) as never
const context = (r: unknown) => (r as { context?: string[] }).context?.join("\n") ?? ""
const record = () => store.get("runs:proj/login-fix") as Record<string, unknown> | undefined
async function status($: { tool: { call: (e: never) => Promise<unknown> } }): Promise<string> {
  return ((await $.tool.call(STATUS)) as { result: string }).result
}
const denied = (text: string) => expect.objectContaining({ deny: expect.stringContaining(text) })
const ok = expect.objectContaining({ result: "ok" })

describe("entering build", () => {
  // the session root's repository and the one 1-spec.md's 영향 범위 names.
  const spec = SPEC_TEXT.replace("## 영향 범위\n\n없음\n", "## 영향 범위\n\n- `E:/proj/api/a.ts` — 같이 바뀐다\n")
  // a design that changes both.
  const BOTH = PLAN.replace(COVER, `\n### api/a.ts\n- 같이 바꾼다\n- 테스트 면제: 예시\n${COVER}`)
  const repos = (files: Record<string, string>) => ({ ...files, "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": QA, "E:/proj/api/.git/HEAD": "", "E:/proj/api/.rein/config.json": QA })

  test("approving 1-spec.md moves the run to build and makes no worktree: the question names the repositories the design may change, none needing a config yet", async ($, on) => {
    const files: Record<string, string> = repos({})
    delete files["E:/proj/api/.rein/config.json"]
    const questions: string[] = []
    // each main tree on its own branch: the question names them, since land commits into them.
    const branch = (cwd: string | undefined) => (cwd === "E:/proj/api" ? "main" : "dev/feature-x")
    world(on, files, q => (questions.push(q), "승인"), null, { run: (argv, cwd) => (gitSub(argv) === "symbolic-ref" ? { exitCode: 0, stdout: `${branch(cwd)}\n` } : { exitCode: 0 }) })
    await $.tool.call({ tool: "mcp__rein__open_run", runId: "login-fix" } as never)
    await $.tool.call(main(`${DIR}/1-spec.md`, spec))
    await grade($)
    const r = await relay($, ADVANCE)
    expect(questions[0]).toContain("1-spec.md가 승인을 기다립니다. /rein:build를 입력하면 승인하고 build 단계로 넘어갑니다.")
    expect(questions[0]).toContain("승인하면 설계를 먼저 하고, 설계가 고치는 저장소에만 run의 워크트리(.claude/worktrees/login-fix)를 만들어 그 안에서 작업합니다. 괄호 안의 브랜치에서 시작하고, land의 커밋도 그 브랜치로 들어갑니다. 커밋 안 된 변경은 들어가지 않습니다. 설계가 고칠 수 있는 저장소: E:/proj (dev/feature-x), E:/proj/api (main)")
    expect(r).toEqual(expect.objectContaining({ result: "Approved. The run is now in the build stage." }))
    expect(context(r)).toContain("The run is now in the build stage. Invoke the rein:build skill: spawn rein:planner to write agent/plan.md, then rein:worker to write the code (D176)")
    expect(ran.some(x => gitSub(x.argv) === "worktree")).toBe(false)
    expect(record()).toEqual(expect.objectContaining({ stage: "build", retries: 0, frozen: { spec }, trees: [] }))
    expect(files[`${DIR}/agent/trace.jsonl`]).toContain(`"ev":"stage","from":"spec","to":"build","answer":"승인"`)
  })

  test("the worker's spawn makes a worktree of the repository the design changes alone, not of the session root's or another the spec names", async ($, on) => {
    const files: Record<string, string> = repos({ [`${DIR}/1-spec.md`]: spec, [PLAN_FILE]: PLAN.replaceAll("src/login.ts", "api/src/login.ts").replaceAll("tests/login.test.ts", "api/tests/login.test.ts") })
    world(on, files, undefined, { stage: "build", runId: "login-fix", trees: [], frozen: { spec } }, { run: argv => (gitSub(argv) === "symbolic-ref" ? { exitCode: 0, stdout: "main\n" } : { exitCode: 0 }) })
    await $.agent.spawn(SPAWN_WORKER)
    expect(spawned).toHaveLength(1)
    expect(ran.filter(x => gitSub(x.argv) === "worktree").map(x => x.cwd)).toEqual(["E:/proj/api"])
    expect((record()!.trees as { repo: string }[]).map(t => t.repo)).toEqual(["E:/proj/api"])
    expect(files["E:/proj/api/.claude/worktrees/login-fix/.rein/config.json"]).toBe(QA)
  })

  test("a config with ports gives each worktree its own, none another run holds; status shows them", async ($, on) => {
    const PORTS = JSON.stringify({ qa: ["npm test"], ports: { web: 3000, api: 8080 } })
    const files: Record<string, string> = { ...repos({ [`${DIR}/1-spec.md`]: spec }), "E:/proj/.rein/config.json": PORTS, [PLAN_FILE]: BOTH }
    const held: number[][] = []
    const other = { v: 2, stage: "qa", runId: "other", rules: [], writes: [], retries: 0, trees: [{ repo: "D:/shop", path: "D:/shop/.claude/worktrees/other", branch: "rein/other", start: "main", ports: { web: 3001 } }] }
    world(on, files, undefined, { stage: "build", runId: "login-fix", trees: [] }, {
      store: { "runs:shop/other": other },
      run: (argv, _cwd, _stdin, env) => {
        if (gitSub(argv) === "symbolic-ref") return { exitCode: 0, stdout: "main\n" }
        if (env?.REIN_PORTS === undefined) return { exitCode: 0 }
        const asked = JSON.parse(env.REIN_PORTS) as { wants: [string, number][]; held: number[] }
        expect(asked.wants).toEqual([["web", 3000], ["api", 8080]])
        held.push(asked.held)
        return { exitCode: 0, stdout: JSON.stringify({ ports: { web: 3002, api: 8081 }, missing: [] }) }
      },
    })
    await $.agent.spawn(SPAWN_WORKER)
    expect(held).toEqual([[3001]])
    const trees = record()!.trees as { repo: string; ports?: Record<string, number> }[]
    expect(trees.map(t => [t.repo, t.ports])).toEqual([["E:/proj", { web: 3002, api: 8081 }], ["E:/proj/api", undefined]])
    expect(await status($)).toContain("(E:/proj, branch rein/login-fix, from main, ports web 3002, api 8081)")
  })

  test("with no free port for a name the worker is not spawned, and no worktree is made", async ($, on) => {
    const files: Record<string, string> = { ...repos({ [`${DIR}/1-spec.md`]: spec }), "E:/proj/.rein/config.json": JSON.stringify({ qa: ["npm test"], ports: { web: 3000 } }), [PLAN_FILE]: BOTH }
    world(on, files, undefined, { stage: "build", runId: "login-fix", trees: [] }, {
      run: (_argv, _cwd, _stdin, env) => (env?.REIN_PORTS === undefined ? { exitCode: 0 } : { exitCode: 0, stdout: JSON.stringify({ ports: {}, missing: ["web"] }) }),
    })
    expect(await $.agent.spawn(SPAWN_WORKER)).toEqual(denied("no free port for `web` (3001 to 3100) of E:/proj/.rein/config.json's `ports`"))
    expect(spawned).toHaveLength(0)
    expect(record()?.trees).toEqual([])
    expect(ran.some(x => gitSub(x.argv) === "worktree")).toBe(false)
  })

  test("an autopilot run approves 1-spec.md itself", async ($, on) => {
    world(on, { ...REPO }, () => undefined, { stage: "spec", runId: "login-fix", autopilot: true })
    await grade($)
    const r = (await $.tool.call(ADVANCE)) as { result: string }
    expect(r.result).toContain("autopilot run: the user is not asked here")
    expect(r.result).toContain("autopilot이 1-spec.md를 승인하고 build 단계로 넘어갑니다.")
  })
})

describe("the planner", () => {
  test("keeps the main session's words and gets the spec, where to write, the worktrees, the rules and the knowledge from the hook", async ($, on) => {
    const tree = { repo: "E:/proj", path: "E:/proj/.claude/worktrees/login-fix", branch: "rein/login-fix", start: "main" }
    const files: Record<string, string> = { ...REPO, [`${REIN}/knowledge/orders/a.md`]: "---\ndescription: 주문 화면\n---\n" }
    world(on, files, undefined, { ...BUILD_RUN, worker: undefined, planFiles: undefined, trees: [tree] })
    await $.agent.spawn(SPAWN_PLANNER("사용자가 spec 뒤에 덧붙인 말: 버튼은 오른쪽에"))
    const task = spawned[0]!.prompt!
    expect(task).toMatch(/^사용자가 spec 뒤에 덧붙인 말: 버튼은 오른쪽에\n\nThe hook:\n/)
    expect(task).toContain(`- Spec: ${DIR}/1-spec.md. Read it whole`)
    expect(task).toContain(`- Write the design to ${PLAN_FILE}, with Write, in the sections your instructions give (repository by repository when it spans several)`)
    expect(task).toContain("(원래 경로 → 워크트리 경로): E:/proj → E:/proj/.claude/worktrees/login-fix")
    expect(task).toContain(`  - ${REIN}/rules/api.md (paths: src/**)`)
    expect(task).toContain(`  - ${REIN}/rules/all.md (no paths: list, always applies)`)
    expect(task).toContain("orders")
    expect(task).not.toContain("came back from a failure")
    expect(files[`${DIR}/agent/trace.jsonl`]).toContain(`"ev":"spawn","stage":"build","agent":"rein:planner"`)
  })

  test("with no worktree yet it is told the commit each repository's would be made from, and how to read it", async ($, on) => {
    const spec = SPEC_TEXT.replace("## 영향 범위\n\n없음\n", "## 영향 범위\n\n- `api/a.ts` — 같이 바뀐다\n- `web/a.ts` — 같이 바뀐다\n- `app/a.ts` — 같이 바뀐다\n").replace(/^---\n/, "---\n브랜치: \"develop\"\n")
    const files: Record<string, string> = { ...REPO, [`${DIR}/1-spec.md`]: spec, "E:/proj/api/.git/HEAD": "", "E:/proj/web/.git/HEAD": "", "E:/proj/app/.git/HEAD": "" }
    // the session root's main tree is on develop, api's is not, only origin has web's, app has none.
    world(on, files, undefined, { ...BUILD_RUN, worker: undefined, planFiles: undefined, trees: [], frozen: { spec } }, {
      run: (argv, cwd) => {
        if (gitSub(argv) === "symbolic-ref") return { exitCode: 0, stdout: cwd === "E:/proj" ? "develop\n" : "main\n" }
        const ref = argv.find(a => a.startsWith("refs/"))
        if (ref?.startsWith("refs/heads/")) return { exitCode: cwd === "E:/proj" || cwd === "E:/proj/api" ? 0 : 1 }
        if (ref?.startsWith("refs/remotes/")) return { exitCode: cwd === "E:/proj/web" ? 0 : 1 }
        return { exitCode: 0 }
      },
    })
    await $.agent.spawn(SPAWN_PLANNER())
    const task = spawned[0]!.prompt!
    expect(task).toContain("the hook makes one for each repository your `## 상세 설계` has a file in, and only for those")
    expect(task).toContain("  - E:/proj: develop, which its main working tree is on: read the files there")
    expect(task).toContain("  - E:/proj/api: develop, which its main working tree is not on: read with `git -C E:/proj/api show develop:<path>`")
    expect(task).toContain("  - E:/proj/web: origin/develop, which its main working tree is not on")
    expect(task).toContain("  - E:/proj/app: HEAD, which its main working tree is on")
    expect(ran.some(x => gitSub(x.argv) === "worktree" || gitSub(x.argv) === "branch")).toBe(false)
  })

  test("on a retry it gets the failure first and answers whether the design changes", async ($, on) => {
    world(on, { ...REPO, [PLAN_FILE]: PLAN }, undefined, { ...BUILD_RUN, worker: undefined, failFile: `${DIR}/agent/review.md`, retries: 1 })
    await $.agent.spawn(SPAWN_PLANNER())
    const task = spawned[0]!.prompt!
    expect(task).toContain(`- The run came back from a failure (D61): read ${DIR}/agent/review.md, and ${DIR}/agent/fails.md for every failure before it.`)
    expect(task).toContain("answer `설계 수정: 없음` with why")
    expect(task).toContain("(with `## 실패한 시도의 전제`) and answer `설계 수정: <what changed>`")
    expect(task).not.toContain("2-plan.md")
  })

  test("a run an earlier version designed gets its old 2-plan.md as a reference until agent/plan.md exists", async ($, on) => {
    const files: Record<string, string> = { ...REPO, [`${DIR}/2-plan.md`]: "## 접근 방법\n\n옛 설계\n" }
    world(on, files, undefined, { stage: "dev", runId: "login-fix", planFiles: FILES, worker: "agent-old", frozen: { spec: SPEC_TEXT, plan: "옛 설계" } })
    await $.agent.spawn(SPAWN_PLANNER())
    expect(spawned[0]!.prompt).toContain(`${PLAN_FILE} does not exist yet, and ${DIR}/2-plan.md does: this run's design from an earlier version of Rein`)
    files[PLAN_FILE] = PLAN
    await $.agent.spawn(SPAWN_PLANNER())
    expect(spawned[1]!.prompt).not.toContain("2-plan.md")
  })
})

describe("a run from before build", () => {
  test("a run left in plan or dev is read as at the start of build, with nothing of the old stages kept", () => {
    const old = normalizeRun({ v: 2, stage: "plan", runId: "x", rules: [], writes: [], retries: 2, d62: true, back: "s0", waits: { stage: "plan", hash: "h" }, planVerdicts: [{ hash: "h", pass: false }], frozen: { spec: "S", plan: "P", planSpec: "S" } })!
    expect(old).toEqual({ v: 2, stage: "build", runId: "x", rules: [], writes: [], retries: 2, frozen: { spec: "S" } })
    const dev = normalizeRun({ v: 2, stage: "dev", runId: "x", rules: [], writes: ["E:/proj/a.ts"], retries: 0, worker: "w", arbiter: "a", deviation: { verdict: "부당", file: "f" }, planFiles: ["E:/proj/a.ts"], failFile: "F" })!
    expect(dev).toEqual({ v: 2, stage: "build", runId: "x", rules: [], writes: ["E:/proj/a.ts"], retries: 0, planFiles: ["E:/proj/a.ts"], failFile: "F" })
    expect(normalizeRun({ v: 2, stage: "review", runId: "x", rules: [], writes: [], retries: 0, frozen: { plan: "P" } })!.frozen).toEqual({ plan: "P" })
  })

  test("status shows such a run in build", async ($, on) => {
    world(on, { ...REPO }, undefined, { stage: "dev", runId: "login-fix", worker: "agent-old", planFiles: FILES })
    const s = await status($)
    expect(s).toContain("stage: build")
    expect(s).not.toContain("worker:")
  })
})

describe("the worker", () => {
  test("is refused until agent/plan.md exists, and while the hook cannot read the design", async ($, on) => {
    const files: Record<string, string> = { ...REPO }
    world(on, files, undefined, { ...BUILD_RUN, worker: undefined, planFiles: undefined })
    expect(await $.agent.spawn(SPAWN_WORKER)).toEqual(denied(`${PLAN_FILE} does not exist: spawn rein:planner first`))
    files[PLAN_FILE] = `${PLAN}\n## 넘길 것\n\n### 01 주문.sql\n`
    expect(await $.agent.spawn(SPAWN_WORKER)).toEqual(denied("D163: the worker cannot build from agent/plan.md yet: these `## 넘길 것` headings are not one plain file name"))
    files[PLAN_FILE] = PLAN.replace("### `src/login.ts`", "### api/src/login.ts")
    files["E:/proj/api/.git/HEAD"] = ""
    expect(await $.agent.spawn(SPAWN_WORKER)).toEqual(denied("D50: the worker cannot build from agent/plan.md yet: these repositories have no usable .rein/config.json: E:/proj/api/.rein/config.json (it does not exist). Invoke the rein:setup skill"))
    files[PLAN_FILE] = PLAN.replace("### `src/login.ts`", "### E:/loose/a.ts")
    expect(await $.agent.spawn(SPAWN_WORKER)).toEqual(denied("D51: the worker cannot build from agent/plan.md yet: these files of agent/plan.md's `## 상세 설계` are not in a git repository, or lie under"))
    // another project's folder under ~/.rein is refused too, a git repository or not.
    files["C:/Users/u/.rein/other/.git/HEAD"] = ""
    files["C:/Users/u/.rein/other/.rein/config.json"] = QA
    files[PLAN_FILE] = PLAN.replace("### `src/login.ts`", "### C:/Users/u/.rein/other/rules/a.md")
    expect(await $.agent.spawn(SPAWN_WORKER)).toEqual(denied("D51: the worker cannot build from agent/plan.md yet: these files of agent/plan.md's `## 상세 설계` are not in a git repository, or lie under C:/Users/u/.rein: C:/Users/u/.rein/other/rules/a.md"))
    expect(spawned).toEqual([])
  })

  test("is spawned in the foreground on the hook's task, with the design's files, and recorded", async ($, on) => {
    world(on, { ...REPO, [PLAN_FILE]: `${PLAN}\n## 넘길 것\n\n### 01.sql\n- 운영 DB에 돌린다\n` }, undefined, { ...BUILD_RUN, worker: undefined, planFiles: undefined })
    await $.agent.spawn(SPAWN_WORKER)
    expect(spawned).toEqual([expect.objectContaining({ type: "rein:worker", background: false })])
    const task = spawned[0]!.prompt!
    expect(task).toContain("Write the code of a Rein run (D176), as its design says.")
    expect(task).toContain(`Design: ${PLAN_FILE}, every item of its \`## 상세 설계\`.`)
    expect(task).toContain("The design's files:\n- E:/proj/src/login.ts\n- E:/proj/tests/login.test.ts")
    expect(task).toContain("run that test and see it fail for the reason the design gives")
    expect(task).toContain(`write ${DEVIATIONS} last, whole, with Write`)
    expect(task).toContain(`in ${DIR}/handoff/, as agent/plan.md's \`## 넘길 것\` item for it says (D163): 01.sql.`)
    expect(task).toContain("Leave a file whose item says `worker 전에 적용` as it is: the person has applied it. If it must change, stop and report it to the main session.")
    expect(task).not.toContain("just make it pass")
    expect(task).not.toContain("came back from a failure")
    expect(await status($)).toContain(`worker: ${WORKER} (writes the code, then agent/deviations.md)`)
    expect(record()).toEqual(expect.objectContaining({ planFiles: FILES, handoff: ["01.sql"], repos: ["E:/proj"] }))
  })

  test("writes anything but .git, a repository's config.json and 1-spec.md", async ($, on) => {
    world(on, { ...REPO }, undefined, BUILD_RUN)
    expect(await $.tool.call(write(`${DIR}/1-spec.md`))).toEqual(denied("D43"))
    expect(await $.tool.call(write(`${DIR.replace(/\//g, "\\")}\\1-spec.md`))).toEqual(denied("D43"))
    expect(await $.tool.call(write("E:/proj/.rein/config.json"))).toEqual(denied("D46: the worker does not write .rein/config.json"))
    expect(await $.tool.call(write("E:/proj/api/.rein/config.json"))).toEqual(denied("D46"))
    expect(await $.tool.call(write("E:/proj/.git/hooks/pre-commit"))).toEqual(denied("D161: nothing inside .git may be written in build"))
    expect(await $.tool.call(write("E:/proj/src/../.git/config"))).toEqual(denied("D46"))
    for (const p of ["E:/proj/src/login.ts", "E:/proj/src/other.ts", `${DIR}/handoff/01.sql`, `${DIR}/agent/knowledge-drift.md`, `${DIR}/agent/notes.md`]) {
      expect([p, await $.tool.call(write(p))]).toEqual([p, ok])
    }
  })

  test("runs tests and compiles, but no git that writes history or branches", async ($, on) => {
    world(on, { ...REPO }, undefined, BUILD_RUN)
    for (const c of ["npm test", "npx tsc --noEmit -p . && npm test", "git status", "git -C E:/proj diff", "rm -rf build/tmp", "git restore src/login.ts"]) {
      expect([c, await $.tool.call(bash(c))]).toEqual([c, ok])
    }
    expect(await $.tool.call(bash("git commit -m wip"))).toEqual(denied("D161: git commit is refused in build"))
    expect(await $.tool.call(bash("npm test && git -C E:/proj push origin main"))).toEqual(denied("git push is refused"))
    expect(await $.tool.call(bash("git -c user.name=x reset --hard HEAD"))).toEqual(denied("git reset is refused"))
    expect(await $.tool.call(bash("git checkout -b other"))).toEqual(denied("git checkout is refused"))
    expect(await $.tool.call({ tool: "PowerShell", command: "git commit -m wip", agentId: WORKER } as never)).toEqual(denied("D161: in the build stage PowerShell is refused"))
    // the main session runs anything.
    expect(await $.tool.call({ tool: "Bash", command: "git stash" } as never)).toEqual(ok)
  })

  test("agent/deviations.md is checked before it lands", async ($, on) => {
    const files: Record<string, string> = { ...REPO }
    world(on, files, undefined, BUILD_RUN)
    expect(await $.tool.call({ tool: "Edit", file_path: DEVIATIONS, old_string: "a", new_string: "b", agentId: WORKER } as never)).toEqual(denied("write agent/deviations.md whole, with Write"))
    expect(await $.tool.call(write(DEVIATIONS, "# 이탈 기록\n\n"))).toEqual(denied("agent/deviations.md has no line"))
    expect(await $.tool.call(write(DEVIATIONS, "# 이탈 기록\n\n세션 대신 DB에 둠\n"))).toEqual(denied("these lines of agent/deviations.md are not `- <path>: <what differs> — <why>`: 세션 대신 DB에 둠"))
    expect(await $.tool.call(write(DEVIATIONS, "# 이탈 기록\n\n없음\n- src/a.ts: x — y\n"))).toEqual(denied("(`없음` stands alone)"))
    expect(files[DEVIATIONS]).toBeUndefined()
    const r = await $.tool.call(write(DEVIATIONS, "# 이탈 기록\n\n- `src/login.ts`: 세션 대신 쿠키에 셈 — 세션이 없는 화면이 있음\n- E:/proj/src/other.ts: 새 파일 — 공용 함수\n"))
    expect(context(r)).toContain("agent/deviations.md accepted. Answer the main session with the outcome in one line and stop; it calls mcp__rein__advance.")
  })

  test("writes are recorded once each; refused, errored and held ones are not", async ($, on) => {
    const call = (_tool: string, input: Record<string, unknown>) =>
      input.file_path === "E:/proj/src/broken.ts" ? { result: "Error: old_string not found", text: "old_string not found", isError: true }
        : input.file_path === "E:/proj/src/held.ts" ? { result: { staged: true }, text: "held for review" }
          : undefined
    world(on, { ...REPO }, undefined, BUILD_RUN, { call })
    await $.tool.call(write("E:/proj/src/login.ts"))
    await $.tool.call(write("E:\\proj\\src\\login.ts"))
    await $.tool.call(write("src/login.ts"))
    await $.tool.call(write("E:/proj/src/other.ts"))
    await $.tool.call(write("E:/proj/.rein/config.json"))
    await $.tool.call(write("E:/proj/src/broken.ts"))
    await $.tool.call(write("E:/proj/src/held.ts"))
    await $.tool.call(write(DEVIATIONS, NONE))
    expect(record()?.writes).toEqual(["E:/proj/src/login.ts", "E:/proj/src/other.ts"])
  })

  test("the main session's writes count only for the design's files", async ($, on) => {
    world(on, { ...REPO }, undefined, BUILD_RUN)
    await $.tool.call(main("E:/proj/src/login.ts"))
    await $.tool.call(main("E:/proj/scripts/check.js"))
    expect(record()?.writes).toEqual(["E:/proj/src/login.ts"])
  })
})

describe("build's pass", () => {
  const gitDiff = (argv: string[]) =>
    argv.includes("--no-index") ? { exitCode: 1, stdout: "diff --git a/tests/login.test.ts b/tests/login.test.ts\nnew file mode 100644\n+test\n" }
      : gitSub(argv) === "status" ? { exitCode: 0, stdout: "?? tests/login.test.ts\0" }
        : gitSub(argv) === "diff" ? { exitCode: 0, stdout: "diff --git a/src/login.ts b/src/login.ts\n-old\n+new\n" }
          : { exitCode: 0 }

  test("advance waits for agent/plan.md and for deviations.md written in this visit, then moves the run to review with every file written, sealed", async ($, on) => {
    const files: Record<string, string> = { ...REPO }
    world(on, files, undefined, { ...BUILD_RUN, worker: undefined, planFiles: undefined })
    expect(await $.tool.call(ADVANCE)).toEqual(denied(`${PLAN_FILE} does not exist. Spawn rein:planner to write it, then rein:worker to build it`))
    files[PLAN_FILE] = PLAN
    files[DEVIATIONS] = NONE
    expect(await $.tool.call(ADVANCE)).toEqual(denied(`${DEVIATIONS} was not written in this visit to build: rein:worker writes it last`))
    const r = await built($, PLAN, { writes: { "E:/proj/src/login.ts": "a", "E:/proj/src/extra.ts": "b" }, deviations: "# 이탈 기록\n\n- src/extra.ts: 새 파일 — 공용 함수로 뺌\n" })
    expect(r).toContain("Build passed. The run is now in the review stage.")
    expect(r).toContain("The run is now in the review stage. Invoke the rein:review skill.")
    expect(r).toContain("Changed files (D49 ③):\n- E:/proj/src/login.ts\n- E:/proj/src/extra.ts")
    expect(r).toContain(`- api.md: ${REIN}/rules/api.md`)
    expect(r).not.toContain("web.md")
    const run = record()!
    expect(run).toEqual(expect.objectContaining({ stage: "review", planFiles: [...FILES, "E:/proj/src/extra.ts"], repos: ["E:/proj"], checks: [], frozen: expect.objectContaining({ plan: PLAN }) }))
    expect(Object.keys(run.sealed as object)).toEqual([...FILES, "E:/proj/src/extra.ts"])
    expect(run.worker).toBeUndefined()
    expect(run.deviated).toBeUndefined()
    expect(files[`${DIR}/agent/trace.jsonl`]).toContain(`"ev":"stage","from":"build","to":"review"`)
  })

  test("a pass writes dev-diff.md: the changed files against HEAD, a new one whole; fails.md has no failure", async ($, on) => {
    const files: Record<string, string> = { ...REPO }
    world(on, files, undefined, { ...BUILD_RUN, worker: undefined }, { run: gitDiff })
    expect(await built($, PLAN)).toContain("Build passed")
    const page = files[`${DIR}/agent/dev-diff.md`]!
    expect(page).toMatch(/^# dev diff\n\n## 1회차 \(\d{4}-[^,)]+\)\n\n### E:\/proj\n\n```diff\ndiff --git a\/src\/login.ts/)
    expect(page).toContain("+new\ndiff --git a/tests/login.test.ts b/tests/login.test.ts\nnew file mode 100644\n+test\n```\n")
    expect(files[`${DIR}/agent/fails.md`]).toBe("# 읽은 실패\n")
  })

  test("a retry's pass adds the failure it read to fails.md", async ($, on) => {
    const files: Record<string, string> = {
      ...REPO,
      [`${DIR}/agent/dev-diff.md`]: "# dev diff\n\n## 1회차 (t1)\n\n### E:/proj\n\n없음\n",
      [`${DIR}/agent/fails.md`]: "# 읽은 실패\n",
      [`${DIR}/agent/review.md`]: "## 설계 대조\n\n판정: 실패\n\nsrc/login.ts:3 has no lock\n",
    }
    world(on, files, undefined, { ...BUILD_RUN, worker: undefined, retries: 1, failFile: `${DIR}/agent/review.md` }, { run: gitDiff })
    expect(await built($, PLAN)).toContain("Build passed")
    expect(files[`${DIR}/agent/dev-diff.md`]).toMatch(/^# dev diff\n\n## 2회차 \([^,]+, review\.md 이후\)\n/)
    expect(files[`${DIR}/agent/fails.md`]).toMatch(/^# 읽은 실패\n\n## 2회차 \([^,]+, review\.md 이후\)\n\n> ## 설계 대조\n>\n> 판정: 실패\n>\n> src\/login\.ts:3 has no lock\n$/)
    expect(record()).toEqual(expect.objectContaining({ stage: "review", retries: 1 }))
    expect(record()?.failFile).toBeUndefined()
  })

  test("a handoff file the design names is written before build passes (D163)", async ($, on) => {
    const files: Record<string, string> = { ...REPO }
    world(on, files, undefined, { ...BUILD_RUN, worker: undefined })
    const plan = `${PLAN}\n## 넘길 것\n\n### 01.sql\n- 운영 DB에 돌린다\n`
    expect(await built($, plan)).toContain(`D163: these handoff files agent/plan.md names are missing or empty: ${DIR}/handoff/01.sql.`)
    expect(record()?.stage).toBe("build")
    files[`${DIR}/handoff/01.sql`] = "update t set a = 1;"
    expect(await built($, plan)).toContain("Build passed")
  })

  test("a design in a nested repository names that repository", async ($, on) => {
    const files: Record<string, string> = { ...REPO, "E:/proj/api/.git/HEAD": "", "E:/proj/api/.rein/config.json": QA }
    world(on, files, undefined, { ...BUILD_RUN, worker: undefined })
    expect(await built($, PLAN.replace("### tests/login.test.ts — 새 파일", "### api/src/a.ts"))).toContain("Build passed")
    expect(record()?.repos).toEqual(["E:/proj", "E:/proj/api"])
  })

  test("in a worktree, a design file named in the main tree and the worker's write of it are one file", async ($, on) => {
    const TREE = "E:/proj/.claude/worktrees/login-fix"
    const tree = { repo: "E:/proj", path: TREE, branch: "rein/login-fix", start: "main" }
    const files: Record<string, string> = { ...REPO, [`${TREE}/.git`]: "gitdir: E:/proj/.git/worktrees/login-fix", [`${TREE}/.rein/config.json`]: QA }
    world(on, files, undefined, { ...BUILD_RUN, worker: undefined, trees: [tree] })
    expect(await built($, PLAN, { writes: { [`${TREE}/src/login.ts`]: "a", [`${TREE}/src/extra.ts`]: "b" } })).toContain("Build passed")
    expect(record()).toEqual(expect.objectContaining({ planFiles: [`${TREE}/src/login.ts`, `${TREE}/tests/login.test.ts`, `${TREE}/src/extra.ts`], repos: [TREE] }))
  })

  test("a design changed since build passed gives the next worker the changed lines; the first gets none", async ($, on) => {
    world(on, { ...REPO }, undefined, { ...BUILD_RUN, worker: undefined })
    expect(await built($, PLAN)).toContain("Build passed")
    expect(spawned.at(-1)!.prompt).not.toContain("This design was built before")
    await $.tool.call({ tool: "mcp__rein__goto", stage: "build" } as never)
    expect(await built($, PLAN.replace("세 번째", "다섯 번째"))).toContain("Build passed")
    expect(spawned.at(-1)!.prompt).toContain(
      "This design was built before in this run and the files hold that build. These lines of agent/plan.md changed since; change your files for each of them:\n```diff\n- - 세 번째 실패에서 잠기는지 본다\n+ - 다섯 번째 실패에서 잠기는지 본다\n```",
    )
  })

  test("the worker's part ends with build", async ($, on) => {
    world(on, { ...REPO }, undefined, { ...BUILD_RUN, worker: undefined })
    expect(await built($, PLAN)).toContain("Build passed")
    expect(await $.tool.call(write("E:/proj/src/login.ts"))).toEqual(denied("D176: its part in the run is over"))
  })
})

describe("a worker spawned again in the same visit", () => {
  test("gets the main session's note; the first of a visit does not", async ($, on) => {
    world(on, { ...REPO, [PLAN_FILE]: PLAN }, undefined, { ...BUILD_RUN, worker: undefined })
    await $.agent.spawn(SPAWN_WORKER)
    expect(spawned.at(-1)!.prompt).not.toContain("just make it pass")
    expect(spawned.at(-1)!.prompt).not.toContain("An earlier worker of this visit")
    await $.agent.spawn({ ...(SPAWN_WORKER as object), prompt: "src/login.ts는 됨. 테스트가 남음" } as never)
    expect(spawned.at(-1)!.prompt).toContain("An earlier worker of this visit ended before the work was complete; the worktrees hold what it wrote. Go on from there: see `git status` in each worktree first, and do not write again what is done. The main session's note:\nsrc/login.ts는 됨. 테스트가 남음")
    expect(spawned.at(-1)!.prompt).toContain("Write the code of a Rein run (D176), as its design says.")
  })
})

describe("failures go back to build", () => {
  const FAILED = `${DIR}/agent/review.md`
  const inReview = (retries: number) => ({ ...BUILD_RUN, stage: "review", worker: undefined, writes: FILES, retries }) as never

  test("each failure goes to build with the file to read, counted", () => {
    for (const retries of [0, 3]) {
      const back = backToBuild(inReview(retries), FAILED)
      expect(back.run).toEqual(expect.objectContaining({ stage: "build", retries: retries + 1, failFile: FAILED }))
      expect(back.context).toContain(`The run came back from a failure (D61): ${FAILED}. Spawn rein:planner first`)
    }
  })

  test("from the hidden cap on, each failure stops the run where it is", () => {
    for (const retries of [4, 5]) {
      const held = backToBuild(inReview(retries), FAILED)
      expect(held.run).toEqual(expect.objectContaining({ stage: "review", retries: retries + 1 }))
      expect(held.run.halt).toEqual(expect.objectContaining({ rule: "failure-route", file: FAILED }))
    }
  })

  test("holdRoute keeps the stage and toBuild counts nothing", () => {
    const held = holdRoute(inReview(1), FAILED, "a config changed")
    expect(held.run).toEqual(expect.objectContaining({ stage: "review", retries: 1 }))
    const sent = toBuild({ ...(held.run as object), retries: 6, deviated: true } as never, FAILED)
    expect(sent.run).toEqual(expect.objectContaining({ stage: "build", retries: 6, failFile: FAILED, halt: undefined, deviated: undefined }))
  })

  test("at the hidden cap the run stops in review; advance takes build로 보냄", async ($, on) => {
    const files: Record<string, string> = { ...REPO }
    world(on, files, undefined, { ...BUILD_RUN, stage: "review", worker: undefined, writes: FILES, retries: 4, reviewer: "agent-rein:reviewer" })
    const review = "## 설계 대조\n\n판정: 실패\n\nx\n\n## 룰 체크\n\n적용 대상 없음\n\n## 정확성\n\n판정: 통과\n\n## spec 대조\n\n판정: 통과\n"
    const r = await $.tool.call(write(FAILED, review, "agent-rein:reviewer"))
    expect(context(r)).toContain("failure-route: failure 5 since the spec was approved or the run was last moved with goto")
    expect(record()).toEqual(expect.objectContaining({ stage: "review", halt: expect.objectContaining({ rule: "failure-route" }) }))
    const asked = (await $.tool.call(ADVANCE)) as { result: string }
    expect(asked.result).toContain(`"build로 보냄"`)
    expect(asked.result).not.toContain("plan으로")
    const sent = await $.tool.call({ tool: "mcp__rein__advance", answer: "build로 보냄" } as never)
    expect(sent).toEqual(expect.objectContaining({ result: "The run is now in the build stage." }))
    expect(record()).toEqual(expect.objectContaining({ stage: "build", retries: 5, failFile: FAILED }))
    expect(record()?.halt).toBeUndefined()
  })

  test("status shows the file a retry reads", async ($, on) => {
    world(on, {}, undefined, { ...BUILD_RUN, retries: 1, failFile: `${DIR}/agent/review.md` })
    expect(await status($)).toContain(`failFile: ${DIR}/agent/review.md`)
  })
})

describe("the hook's reading of the design", () => {
  test("files come from `## 상세 설계`, a heading that names no single path is left out, and only `## 넘길 것` is judged", () => {
    expect(parsePlan(PLAN, "E:/proj")).toEqual({ ok: true, files: FILES, handoff: [] })
    expect(parsePlan("## 상세 설계\n\n### 로그인 고치기\n\n```\n### src/a.ts\n```\n", "E:/proj")).toEqual({ ok: true, files: [], handoff: [] })
    expect(parsePlan("## 접근 방법\n\nx\n", "E:/proj")).toEqual({ ok: true, files: [], handoff: [] })
    expect(parsePlan(`${PLAN}\n## 넘길 것\n\n### 01.sql\n`, "E:/proj")).toEqual({ ok: false, rule: "D163", reason: expect.stringContaining("do not say what the person does with the file: 01.sql") })
  })

  test("deviations: one `- <path>: <what> — <why>` line each, or 없음 alone", () => {
    expect(parseDeviations("# 이탈 기록\n\n없음\n")).toEqual({ ok: true })
    expect(parseDeviations("없음")).toEqual({ ok: true })
    expect(parseDeviations("# 이탈 기록\n\n- `src/a b.ts`: x — y\n* E:/proj/c.ts: z\n")).toEqual({ ok: true })
    expect(parseDeviations("# 이탈 기록\n")).toEqual({ ok: false, reason: expect.stringContaining("has no line") })
    expect(parseDeviations("- 그냥 바꿈\n")).toEqual({ ok: false, reason: expect.stringContaining("- 그냥 바꿈") })
  })

  test("the git writes build refuses, past git's own options", () => {
    expect(gitWrite("git commit -m x")).toBe("commit")
    expect(gitWrite("npm test && git -C 'E:/my proj' push")).toBe("push")
    expect(gitWrite("git --no-pager -c a=b rebase main")).toBe("rebase")
    expect(gitWrite("(git stash)")).toBe("stash")
    expect(gitWrite("git status")).toBeUndefined()
    expect(gitWrite("git log --oneline")).toBeUndefined()
    expect(gitWrite("echo git commit")).toBeUndefined()
    expect(gitWrite("npm run commit-check")).toBeUndefined()
  })
})

describe("glob", () => {
  const m = (glob: string, path: string, ignoreCase = false) => globToRegExp(glob, ignoreCase).test(path)

  test("** crosses folders, * and ? stay in one", () => {
    expect(m("src/**", "src/a/b.ts")).toBe(true)
    expect(m("src/**/*.ts", "src/a.ts")).toBe(true)
    expect(m("src/**/*.ts", "src/a/b/c.ts")).toBe(true)
    expect(m("src/**/*.ts", "lib/a.ts")).toBe(false)
    expect(m("*.md", "docs/a.md")).toBe(false)
    expect(m("**/*.md", "docs/a.md")).toBe(true)
    expect(m("src/?.ts", "src/a.ts")).toBe(true)
    expect(m("src/?.ts", "src/ab.ts")).toBe(false)
    expect(m("./src/*.ts", "src/a.ts")).toBe(true)
    expect(m("src/**.ts", "src/a.ts")).toBe(true)
    expect(m("src/**.ts", "src/a/b.ts")).toBe(false)
    expect(m("a**/b", "abc/b")).toBe(true)
    expect(m("a**/b", "a/c/b")).toBe(false)
  })

  test("braces, dots and case", () => {
    expect(m("web/**/*.{ts,tsx}", "web/a/b.tsx")).toBe(true)
    expect(m("web/**/*.{ts,tsx}", "web/a/b.js")).toBe(false)
    expect(m("a.ts", "aXts")).toBe(false)
    expect(m("SRC/**", "src/a.ts")).toBe(false)
    expect(m("SRC/**", "src/a.ts", true)).toBe(true)
  })

  test("rules apply by changed files under the root; no paths always applies", () => {
    const names = (files: string[]) => applicableRules(RULES, files, "E:/proj").map(r => r.name)
    expect(names(["E:/proj/src/a.ts"])).toEqual(["api", "all"])
    expect(names(["E:/proj/web/x/y.tsx"])).toEqual(["web", "all"])
    expect(names(["e:/PROJ/Src/a.ts"])).toEqual(["api", "all"])
    expect(names(["E:/other/src/a.ts"])).toEqual(["all"])
  })
})

describe("the worker's task", () => {
  const run = (over: object) => ({ v: 2, stage: "build", runId: "login-fix", rules: [], retries: 0, planFiles: FILES, ...over }) as never

  test("lists the run's frozen rules, so the worker writes to them", () => {
    const task = workerTask(run({ rules: [...RULES, { name: "s", path: `${REIN}/rules/s.md`, hash: "h", paths: ["**/*.sql"], shared: true }] }), DIR, "E:/proj", "")
    expect(task).toContain("Project rules frozen for this run. Read each rule whose paths globs match a file you change, tests included, and write the code to it: the reviewer holds every changed line to them.")
    expect(task).toContain(`  - ${REIN}/rules/api.md (paths: src/**)`)
    expect(task).toContain(`  - ${REIN}/rules/all.md (no paths: list, always applies)`)
    expect(task).toContain(`  - ${REIN}/rules/s.md (shared, every repository of the run; paths: **/*.sql)`)
    expect(workerTask(run({}), DIR, "E:/proj", "")).not.toContain("Project rules")
  })

  test("a design mostly rewritten since build passed is named so, with the files only the old one had, not as a diff", () => {
    const TREE = "E:/proj/.claude/worktrees/login-fix"
    const old = "## 상세 설계\n\n### src/login.ts\n- 센다\n\n### src/old.ts\n- 옛 방법\n"
    const now = "## 상세 설계\n\n### src/login.ts\n- 새로 센다\n- 잠근다\n- 푼다\n- 알린다\n- 적는다\n"
    const trees = [{ repo: "E:/proj", path: TREE, branch: "rein/login-fix", start: "main" }]
    const task = workerTask(run({ frozen: { plan: old }, trees, planFiles: [`${TREE}/src/login.ts`] }), DIR, "E:/proj", now)
    expect(task).toContain("Most of agent/plan.md was rewritten since this run was last built, and the files may hold that earlier build. Compare the files of each item with the design as it is now, and take out what only the earlier design asked for.")
    expect(task).toContain(`Files only the earlier design named:\n- ${TREE}/src/old.ts`)
    expect(task).not.toContain("```diff")
    // a few lines changed: the lines themselves, as before.
    const few = workerTask(run({ frozen: { plan: now }, trees }), DIR, "E:/proj", now.replace("- 푼다", "- 천천히 푼다"))
    expect(few).toContain("```diff\n- - 푼다\n+ - 천천히 푼다\n```")
    expect(few).not.toContain("Most of agent/plan.md was rewritten")
  })

  test("on a retry, the same broken rule is fixed in the tests too", () => {
    expect(workerTask(run({ failFile: `${DIR}/agent/review.md` }), DIR, "E:/proj", "")).toContain("fix every place in the files you changed (tests included) that breaks the same rule in the same way")
  })
})

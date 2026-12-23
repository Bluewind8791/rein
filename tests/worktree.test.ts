import { describe, expect } from "claude-code/testing"
import { applicableRules } from "../hooks/lib/rules.ts"
import type { Land } from "../hooks/lib/pane.ts"
import type { Rule, Run } from "../hooks/lib/state.ts"
import { fromPortable, toPortable } from "../hooks/lib/sync.ts"
import { inTree, landMessages, treeTable } from "../hooks/lib/trees.ts"
import { at, built, COVER, DIR, gitSub, grade, PLAN_FILE, ran, REIN, relay, SPEC_TEXT, spawned, store, world, type Host, test } from "./world.ts"

// Every run works in its own git worktree of each repository it touches,
// <repository>/.claude/worktrees/<runId> on branch rein/<runId>, made from
// HEAD or the spec's 브랜치: when the worker is spawned on a design naming a
// repository that has none yet. The session
// stays in the main tree: in a worktree Claude Code would refuse its writes
// to the run's other worktrees. Land commits in each worktree on the
// person's approval, cherry-picks the commit into the main tree's branch
// and removes the worktree. A run from before worktrees (no trees in its
// record) goes on as it did; one from before spec made them all (the
// session root's made at open_run, marked root) goes on from the main tree.

const TREE = "E:/proj/.claude/worktrees/login-fix"
const BRANCH = "rein/login-fix"
const HOME = { repo: "E:/proj", path: TREE, branch: BRANCH, start: "main" }
const LEGACY = { ...HOME, root: true as const }
const QA = JSON.stringify({ qa: ["npm test"] })
// the .git file git writes in a linked worktree.
const GITFILE = "gitdir: E:/proj/.git/worktrees/login-fix"
const LAND = `${DIR}/6-land.md`
const MESSAGE = "# 로그인\n\n## 커밋\n\n### E:/proj\n\n```text\n[ISSUE-1] 로그인 잠금\n\n세 번 실패하면 잠근다.\n```\n\n- src/login.ts\n"

// A small git per folder: the branch it is on (null: a detached HEAD), the
// paths git status lists, and what the hook's land commands do. `worktree
// add` makes the worktree's .git file and its HEAD's config; `fail` makes
// one subcommand (or `<subcommand> <first argument>`) fail with git's words;
// diff, what `git diff --name-status -z` and `--numstat -z` print; untracked,
// a config HEAD does not hold, so the worktree is made without it; head, what
// `rev-parse` prints (c-<folder> otherwise); ahead, what `rev-list` lists;
// branches, the local branches `rev-parse --verify refs/heads/<name>` finds
// (any, when not given); remote, the branches only origin has; behind, the
// branch moved since the worktree was made (`merge-base --is-ancestor` says
// no); holders, the other worktrees `worktree list` gives, with the branch
// each has checked out.
type Git = { branch: string | null; changed?: string[]; committed?: string[]; fail?: Record<string, string>; diff?: { names: string; counts: string }; untracked?: boolean; head?: string; ahead?: string[]; branches?: string[]; remote?: string[]; behind?: boolean; holders?: Record<string, string> }

function gitHost(files: Record<string, string>, repos: Record<string, Git>, log: string[][], more: Host = {}): Host {
  return {
    run: (argv, cwd, stdin, env) => {
      if (argv[0] !== "git") return more.run?.(argv, cwd, stdin, env) ?? { exitCode: 0 }
      const sub = gitSub(argv)!
      const args = argv.slice(argv.indexOf(sub) + 1)
      log.push([cwd ?? "", sub, ...args])
      const g = repos[cwd ?? ""]
      const failed = g?.fail?.[`${sub} ${args[0]}`] ?? g?.fail?.[sub]
      if (failed !== undefined) return { exitCode: 128, stderr: `${failed}\n` }
      if (sub === "symbolic-ref") return g?.branch ? { exitCode: 0, stdout: `${g.branch}\n` } : { exitCode: 1 }
      if (sub === "rev-parse" && args[0] === "--git-path") return { exitCode: 0, stdout: ".git/info/exclude\n" }
      const ref = sub === "rev-parse" && args[0] === "--verify" ? /^refs\/(heads|remotes\/origin)\/(.+?)(\^\{commit\})?$/.exec(args.at(-1)!) : null
      if (ref?.[1] === "heads" && g?.branches && !g.branches.includes(ref[2]!)) return { exitCode: 1 }
      if (ref && ref[1] !== "heads" && !g?.remote?.includes(ref[2]!)) return { exitCode: 1 }
      if (sub === "merge-base") return { exitCode: g?.behind ? 1 : 0 }
      if (sub === "worktree" && args[0] === "list") return { exitCode: 0, stdout: Object.entries(g?.holders ?? {}).map(([w, b]) => `worktree ${w}\nHEAD c\nbranch refs/heads/${b}\n\n`).join("") }
      if (sub === "rev-parse") return { exitCode: 0, stdout: `${g?.head ?? `c-${cwd}`}\n` }
      if (sub === "rev-list") return { exitCode: 0, stdout: (g?.ahead ?? []).map(c => `${c}\n`).join("") }
      if (sub === "worktree" && args[0] === "add") {
        const path = args[3]!
        files[`${path}/.git`] = `gitdir: ${cwd}/.git/worktrees/login-fix`
        const config = files[`${cwd}/.rein/config.json`]
        if (config !== undefined && !g?.untracked) files[`${path}/.rein/config.json`] = config
        repos[path] ??= { branch: args[2]! }
        return { exitCode: 0 }
      }
      if (sub === "worktree" && args[0] === "remove") {
        for (const f of Object.keys(files)) if (f.startsWith(`${args[2]}/`)) delete files[f]
        return { exitCode: 0 }
      }
      if (sub === "status") return { exitCode: 0, stdout: (g?.changed ?? []).map(p => ` M ${p}\0`).join("") }
      if (sub === "diff-tree") return { exitCode: 0, stdout: (g?.committed ?? []).map(p => `${p}\0`).join("") }
      if (sub === "cherry-pick" && args[0] === "--abort") return { exitCode: 0 }
      if (sub === "diff" && g?.diff) return { exitCode: 0, stdout: args.includes("--numstat") ? g.diff.counts : g.diff.names }
      return { exitCode: 0 }
    },
  }
}

const record = () => store.get("runs:proj/login-fix") as (Run & Record<string, unknown>) | undefined
const context = (r: unknown) => (r as { context?: string[] }).context?.join("\n") ?? ""
const text = (r: unknown) => {
  const o = r as { deny?: string; result?: string; context?: string[] }
  return [o.deny, o.result, ...(o.context ?? [])].filter(x => x !== undefined).join("\n")
}
const OPEN = { tool: "mcp__rein__open_run", runId: "login-fix" } as never
const ADVANCE = { tool: "mcp__rein__advance" } as never
const PARK = { tool: "mcp__rein__park", reason: "사용자가 그만두자고 함" } as never
const write = (file_path: string) => ({ tool: "Write", file_path, content: "x" }) as never

describe("open_run makes no worktree", () => {
  test("the session stays in the main tree, and the run's writes go on from there", async ($, on) => {
    const files: Record<string, string> = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": QA }
    const log: string[][] = []
    world(on, files, undefined, null, gitHost(files, { "E:/proj": { branch: "main" } }, log))
    const r = await $.tool.call(OPEN)
    expect(text(r)).not.toContain("EnterWorktree")
    expect(log).toEqual([])
    expect(record()?.trees).toEqual([])
    expect(await $.tool.call(write(`${DIR}/1-spec.md`))).toEqual(expect.objectContaining({ result: "ok" }))
  })

  test("autopilot: true is kept on the run and said in the result", async ($, on) => {
    const files: Record<string, string> = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": QA }
    world(on, files, undefined, null, gitHost(files, { "E:/proj": { branch: "main" } }, []))
    const r = await $.tool.call({ tool: "mcp__rein__open_run", runId: "login-fix", autopilot: true } as never)
    expect(text(r)).toContain("This is an autopilot run: the spec's questions are asked as usual")
    expect(record()?.autopilot).toBe(true)
  })

  test("a session root's repository without a usable config.json opens no run until rein:setup wrote one", async ($, on) => {
    const files: Record<string, string> = { "E:/proj/.git/HEAD": "" }
    world(on, files, undefined, null, gitHost(files, { "E:/proj": { branch: "main" } }, []))
    expect(await $.tool.call(OPEN)).toEqual({
      deny: "E:/proj/.rein/config.json does not exist, so E:/proj has not been set up for Rein. Invoke the rein:setup skill for E:/proj (it asks the user before it writes), then call open_run again with the same runId.",
    })
    files["E:/proj/.rein/config.json"] = JSON.stringify({ qa: [] })
    expect(await $.tool.call(OPEN)).toEqual({ deny: expect.stringContaining("E:/proj/.rein/config.json is not usable (`qa` must be a non-empty array of command strings)") })
    expect(record()).toBeUndefined()
    files["E:/proj/.rein/config.json"] = QA
    expect(text(await $.tool.call(OPEN))).toContain("Run opened")
  })

  test("the session root's nearest repository is the one checked, and a root in no repository opens as before", async ($, on) => {
    const files: Record<string, string> = { "E:/proj/.git/HEAD": "" }
    world(on, files, undefined, null, gitHost(files, { "E:/proj": { branch: "main" } }, []))
    at.root = "E:/proj/web"
    expect(await $.tool.call(OPEN)).toEqual({ deny: expect.stringContaining("E:/proj/.rein/config.json does not exist, so E:/proj has not") })
    delete files["E:/proj/.git/HEAD"]
    expect(text(await $.tool.call(OPEN))).toContain("Run opened")
  })
})

// a spec naming the branch the run works from.
const ON_DEVELOP = SPEC_TEXT.replace('참조: "없음"\n', '참조: "없음"\n브랜치: "develop"\n')
const PLAN = (file: string) => `# 로그인

## 접근 방법

로그인을 고친다.

## 상세 설계

### ${file}
- 잠금을 더한다
- 테스트 면제: 예시
${COVER}`

describe("worktrees in build", () => {
  test("approval makes no worktree; the worker's spawn gives the session root's repository its own from HEAD, kept out of git status, with the main tree's config and its worktree.setup; build's files move into it", async ($, on) => {
    const config = JSON.stringify({ qa: ["npm test"], worktree: { setup: ["npm ci"] } })
    const files: Record<string, string> = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": config, [`${DIR}/1-spec.md`]: SPEC_TEXT }
    const log: string[][] = []
    world(on, files, () => "승인", { stage: "spec", runId: "login-fix", trees: [] }, gitHost(files, { "E:/proj": { branch: "main", untracked: true } }, log))
    await grade($)
    expect(text(await relay($, ADVANCE))).toContain("Approved. The run is now in the build stage.")
    expect(log.some(l => l[1] === "worktree")).toBe(false)
    expect(record()).toEqual(expect.objectContaining({ stage: "build", trees: [] }))
    expect(await built($, PLAN("src/login.ts"))).toContain("Build passed")
    expect(log).toContainEqual(["E:/proj", "worktree", "add", "-b", BRANCH, TREE, "HEAD"])
    expect(files["E:/proj/.git/info/exclude"]).toBe("/.claude/worktrees/\n")
    expect(files[`${TREE}/.rein/config.json`]).toBe(config)
    expect(ran).toContainEqual({ argv: ["C:/Program Files/Git/bin/bash.exe", "-c", "npm ci"], cwd: TREE })
    expect(spawned.find(s => s.type === "rein:worker")!.prompt).toContain(`(원래 경로 → 워크트리 경로): E:/proj → ${TREE}`)
    expect(record()).toEqual(expect.objectContaining({ planFiles: [`${TREE}/src/login.ts`], repos: [TREE], trees: [HOME] }))
  })

  test("a repository inside the session root's that the design names first gets its own worktree at the worker's spawn: each file goes into the worktree of its innermost repository, and both are written from the main tree", async ($, on) => {
    const WEB = "E:/proj/web"
    const WT = `${WEB}/.claude/worktrees/login-fix`
    const files: Record<string, string> = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": QA, [`${TREE}/.git`]: GITFILE, [`${TREE}/.rein/config.json`]: QA, [`${WEB}/.git/HEAD`]: "", [`${WEB}/.rein/config.json`]: QA, [`${DIR}/1-spec.md`]: SPEC_TEXT }
    const log: string[][] = []
    world(on, files, undefined, { stage: "build", runId: "login-fix", trees: [HOME] }, gitHost(files, { "E:/proj": { branch: "main" }, [WEB]: { branch: "develop" } }, log))
    const plan = `# 로그인\n\n## 접근 방법\n\n로그인을 고친다.\n\n## 상세 설계\n\n### src/login.ts\n- 잠금을 더한다\n- 테스트 면제: 예시\n\n### web/src/a.ts\n- 잠금을 보인다\n- 테스트 면제: 예시\n${COVER}`
    await $.tool.call({ tool: "Write", file_path: PLAN_FILE, content: plan } as never)
    await $.agent.spawn({ tool_use_id: "w", prompt: "구현", description: "build", subagentType: "rein:worker" } as never)
    expect(log.filter(l => l[1] === "worktree")).toEqual([[WEB, "worktree", "add", "-b", BRANCH, WT, "HEAD"]])
    expect(record()).toEqual(expect.objectContaining({ planFiles: [`${TREE}/src/login.ts`, `${WT}/src/a.ts`], trees: [HOME, { repo: WEB, path: WT, branch: BRANCH, start: "develop" }] }))
    expect(files[`${WT}/.rein/config.json`]).toBe(QA)
    expect(await $.tool.call(write(`${TREE}/src/login.ts`))).toEqual(expect.objectContaining({ result: "ok" }))
    expect(await $.tool.call(write(`${WT}/src/a.ts`))).toEqual(expect.objectContaining({ result: "ok" }))
  })

  test("a 브랜치: the repository has: its worktree is made from that branch, which the approval names and land goes into", async ($, on) => {
    const files: Record<string, string> = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": QA, [`${DIR}/1-spec.md`]: ON_DEVELOP }
    const log: string[][] = []
    const questions: string[] = []
    world(on, files, q => (questions.push(q), "승인"), { stage: "spec", runId: "login-fix", trees: [] }, gitHost(files, { "E:/proj": { branch: "main", branches: ["main", "develop"] } }, log))
    await grade($)
    expect(text(await relay($, ADVANCE))).toContain("Approved. The run is now in the build stage.")
    expect(questions[0]).toContain("괄호 안의 브랜치에서 시작하고, land의 커밋도 그 브랜치로 들어갑니다. 커밋 안 된 변경은 들어가지 않습니다. 설계가 고칠 수 있는 저장소: E:/proj (develop)")
    expect(await built($, PLAN("src/login.ts"))).toContain("Build passed")
    expect(log).toContainEqual(["E:/proj", "worktree", "add", "-b", BRANCH, TREE, "refs/heads/develop"])
    expect(record()?.trees).toEqual([{ ...HOME, start: "develop" }])
  })

  test("a 브랜치: only origin has gets a local branch made from origin's first", async ($, on) => {
    const files: Record<string, string> = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": QA, [`${DIR}/1-spec.md`]: ON_DEVELOP }
    const log: string[][] = []
    const questions: string[] = []
    world(on, files, q => (questions.push(q), "승인"), { stage: "spec", runId: "login-fix", trees: [] }, gitHost(files, { "E:/proj": { branch: "main", branches: ["main"], remote: ["develop"] } }, log))
    await grade($)
    expect(text(await relay($, ADVANCE))).toContain("Approved.")
    expect(questions[0]).toContain("E:/proj (develop, origin/develop에서 로컬 브랜치를 만듦)")
    expect(log.some(l => l[1] === "branch")).toBe(false)
    expect(await built($, PLAN("src/login.ts"))).toContain("Build passed")
    expect(log.filter(l => l[1] === "branch" || l[1] === "worktree")).toEqual([
      ["E:/proj", "branch", "--track", "develop", "refs/remotes/origin/develop"],
      ["E:/proj", "worktree", "add", "-b", BRANCH, TREE, "refs/heads/develop"],
    ])
    expect(record()?.trees).toEqual([{ ...HOME, start: "develop" }])
  })

  test("a 브랜치: none of the run's repositories has keeps the run in spec, asked of no one", async ($, on) => {
    const files: Record<string, string> = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": QA, [`${DIR}/1-spec.md`]: ON_DEVELOP }
    const log: string[][] = []
    const questions: string[] = []
    world(on, files, q => (questions.push(q), "승인"), { stage: "spec", runId: "login-fix", trees: [] }, gitHost(files, { "E:/proj": { branch: "main", branches: ["main"] } }, log))
    await grade($)
    expect(text(await relay($, ADVANCE))).toContain(`The branch \`develop\` in 브랜치: of ${DIR}/1-spec.md's front matter is in none of the run's repositories (E:/proj), neither as a local branch nor as origin/develop`)
    expect(questions).toEqual([])
    expect(log.some(l => l[1] === "worktree")).toBe(false)
    expect(record()?.stage).toBe("spec")
  })

  test("a repository the design names first is made from the approved spec's 브랜치 where it has it, else from its HEAD", async ($, on) => {
    const [WEB, API] = ["E:/proj/web", "E:/proj/api"]
    const [WT, AT] = [`${WEB}/.claude/worktrees/login-fix`, `${API}/.claude/worktrees/login-fix`]
    const files: Record<string, string> = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": QA, [`${TREE}/.git`]: GITFILE, [`${TREE}/.rein/config.json`]: QA, [`${WEB}/.git/HEAD`]: "", [`${WEB}/.rein/config.json`]: QA, [`${API}/.git/HEAD`]: "", [`${API}/.rein/config.json`]: QA, [`${DIR}/1-spec.md`]: ON_DEVELOP }
    const log: string[][] = []
    const repos = { "E:/proj": { branch: "develop" }, [WEB]: { branch: "main", branches: ["main", "develop"] }, [API]: { branch: "main", branches: ["main"] } }
    world(on, files, undefined, { stage: "build", runId: "login-fix", trees: [{ ...HOME, start: "develop" }], frozen: { spec: ON_DEVELOP } }, gitHost(files, repos, log))
    const plan = `# 로그인\n\n## 접근 방법\n\n로그인을 고친다.\n\n## 상세 설계\n\n### web/src/a.ts\n- 잠금을 보인다\n- 테스트 면제: 예시\n\n### api/src/b.ts\n- 잠금을 막는다\n- 테스트 면제: 예시\n${COVER}`
    await $.tool.call({ tool: "Write", file_path: PLAN_FILE, content: plan } as never)
    await $.agent.spawn({ tool_use_id: "w", prompt: "구현", description: "build", subagentType: "rein:worker" } as never)
    expect(log.filter(l => l[1] === "worktree")).toEqual([[WEB, "worktree", "add", "-b", BRANCH, WT, "refs/heads/develop"], [API, "worktree", "add", "-b", BRANCH, AT, "HEAD"]])
    expect(record()?.trees?.slice(1)).toEqual([{ repo: WEB, path: WT, branch: BRANCH, start: "develop" }, { repo: API, path: AT, branch: BRANCH, start: "main" }])
  })

  test("a worktree git cannot make keeps the worker from starting", async ($, on) => {
    const files: Record<string, string> = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": QA, [`${DIR}/1-spec.md`]: SPEC_TEXT }
    const repos = { "E:/proj": { branch: "main", fail: { worktree: "fatal: a branch named 'rein/login-fix' already exists" } } }
    world(on, files, () => "승인", { stage: "spec", runId: "login-fix", trees: [] }, gitHost(files, repos, []))
    await grade($)
    expect(text(await relay($, ADVANCE))).toContain("Approved.")
    expect(await built($, PLAN("src/login.ts"))).toContain("the run's git worktree could not be made, so no worker runs: `git worktree add -b rein/login-fix E:/proj/.claude/worktrees/login-fix HEAD` failed in E:/proj: fatal: a branch named 'rein/login-fix' already exists.")
    expect(record()).toEqual(expect.objectContaining({ stage: "build", trees: [] }))
  })

  test("a failed worktree.setup is told and the run goes on", async ($, on) => {
    const files: Record<string, string> = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": JSON.stringify({ qa: ["npm test"], worktree: { setup: ["npm ci"] } }), [`${DIR}/1-spec.md`]: SPEC_TEXT }
    world(on, files, () => "승인", { stage: "spec", runId: "login-fix", trees: [] }, gitHost(files, { "E:/proj": { branch: "main" } }, [], { run: () => ({ exitCode: 1, stderr: "npm ERR! missing lockfile" }) }))
    await grade($)
    await relay($, ADVANCE)
    expect(await built($, PLAN("src/login.ts"))).toContain("Build passed")
    const r = spawned.find(s => s.type === "rein:worker")!.prompt
    expect(r).toContain(`worktree.setup failed, so the worktree may lack what it needs (dependencies, say); the run goes on.`)
    expect(r).toContain(`\`npm ci\` (in ${TREE}) exited 1:`)
  })

  test("a run from before, in the worktree open_run made, goes on from the main tree: build moves a main-tree path into that worktree and makes none", async ($, on) => {
    const files: Record<string, string> = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": QA, [`${TREE}/.git`]: GITFILE, [`${TREE}/.rein/config.json`]: QA, [`${DIR}/1-spec.md`]: SPEC_TEXT }
    const log: string[][] = []
    world(on, files, undefined, { stage: "build", runId: "login-fix", trees: [LEGACY] }, gitHost(files, {}, log))
    expect(await built($, PLAN("src/login.ts"))).toContain("Build passed")
    expect(record()).toEqual(expect.objectContaining({ planFiles: [`${TREE}/src/login.ts`], repos: [TREE], trees: [LEGACY] }))
    expect(log.some(l => l[1] === "worktree")).toBe(false)
  })

  test("with a session root that is no repository, the repository the design names gets its worktree and build's files move into it", async ($, on) => {
    const WEB = "E:/proj/web"
    const WT = `${WEB}/.claude/worktrees/login-fix`
    const spec = SPEC_TEXT.replace("## 영향 범위\n\n없음\n", "## 영향 범위\n\n- `web/src/a.ts` — 잠금을 보인다\n")
    const files: Record<string, string> = { [`${WEB}/.git/HEAD`]: "", [`${WEB}/.rein/config.json`]: QA, [`${DIR}/1-spec.md`]: spec }
    const log: string[][] = []
    world(on, files, () => "승인", { stage: "spec", runId: "login-fix", trees: [] }, gitHost(files, { [WEB]: { branch: "develop" } }, log))
    await grade($)
    expect(text(await relay($, ADVANCE))).toContain("Approved. The run is now in the build stage.")
    expect(await built($, PLAN("web/src/a.ts"))).toContain("Build passed")
    expect(log.filter(l => l[1] === "worktree")).toEqual([[WEB, "worktree", "add", "-b", BRANCH, WT, "HEAD"]])
    expect(files[`${WT}/.rein/config.json`]).toBe(QA)
    expect(spawned.find(s => s.type === "rein:worker")!.prompt).toContain(`(원래 경로 → 워크트리 경로): ${WEB} → ${WT}`)
    expect(record()).toEqual(expect.objectContaining({ planFiles: [`${WT}/src/a.ts`], repos: [WT], trees: [{ repo: WEB, path: WT, branch: BRANCH, start: "develop" }] }))
    expect(Object.keys(record()!.configSeen as object)).toEqual([WT])
  })

  test("a run from before worktrees is approved and passes build as it did", async ($, on) => {
    const files: Record<string, string> = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": QA, [`${DIR}/1-spec.md`]: SPEC_TEXT }
    const log: string[][] = []
    world(on, files, () => "승인", { stage: "spec", runId: "login-fix" }, gitHost(files, {}, log))
    await grade($)
    expect(text(await relay($, ADVANCE))).toContain("Approved. The run is now in the build stage.")
    expect(await built($, PLAN("src/login.ts"))).toContain("Build passed")
    expect(record()).toEqual(expect.objectContaining({ planFiles: ["E:/proj/src/login.ts"], repos: ["E:/proj"] }))
    expect(record()?.trees).toBeUndefined()
    expect(log.some(l => l[1] === "worktree")).toBe(false)
  })
})

const LANDING = { stage: "land", runId: "login-fix", planFiles: [`${TREE}/src/login.ts`], repos: [TREE], landRepos: [TREE], heads: { [TREE]: "h0" }, trees: [HOME], writes: [`${TREE}/src/login.ts`] }

describe("land in worktrees", () => {
  test("on approval: the planned files committed in the worktree, cherry-picked into the start branch, the worktree removed", async ($, on) => {
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE }
    const log: string[][] = []
    const questions: string[] = []
    const repos = { "E:/proj": { branch: "main" }, [TREE]: { branch: BRANCH, changed: ["src/login.ts", "tmp.log"], diff: { names: "M\0src/login.ts\0", counts: "3\t1\tsrc/login.ts\0" } } }
    world(on, files, q => (questions.push(q), "커밋"), LANDING, gitHost(files, repos, log))
    const r = await relay($, ADVANCE)
    // the frame's land: what was asked, then the commit in the main tree, in
    // the agent/land.json that moved with the folder.
    expect(JSON.parse(files[`${REIN}/complete/login-fix/agent/land.json`] ?? "{}") as Land).toEqual({
      repos: [{ repo: "E:/proj", branch: "main", files: [{ path: "src/login.ts", status: "M", add: 3, del: 1 }], left: ["tmp.log"] }],
      result: [{ repo: "E:/proj", branch: "main", commit: "c-E:/proj", removed: true }],
    })
    expect(questions[0]).toContain("E:/proj — main 브랜치에 넣음")
    expect(questions[0]).toContain("  커밋할 파일: src/login.ts")
    expect(questions[0]).toContain("  커밋하지 않고 워크트리와 함께 지워질 파일: tmp.log")
    expect(questions[0]).toContain("> [ISSUE-1] 로그인 잠금")
    const land = log.filter(l => ["add", "commit", "cherry-pick", "worktree", "branch"].includes(l[1]!))
    expect(land).toEqual([
      [TREE, "add", "-A", "--", "src/login.ts"],
      [TREE, "commit", "-q", "-m", "[ISSUE-1] 로그인 잠금\n\n세 번 실패하면 잠근다."],
      ["E:/proj", "cherry-pick", `c-${TREE}`],
      ["E:/proj", "worktree", "remove", "--force", TREE],
      ["E:/proj", "worktree", "prune"],
      ["E:/proj", "branch", "-D", BRANCH],
    ])
    expect(text(r)).toContain("The run is finished.")
    expect(context(r)).toContain("D60: the run's commit is in E:/proj (branch main)")
    expect(record()).toBeUndefined()
  })

  test("in an autopilot run nothing is asked: the main session is told to pass the commit itself", async ($, on) => {
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE }
    const log: string[][] = []
    const questions: string[] = []
    const repos = { "E:/proj": { branch: "main" }, [TREE]: { branch: BRANCH, changed: ["src/login.ts"] } }
    world(on, files, q => (questions.push(q), "커밋"), { ...LANDING, autopilot: true }, gitHost(files, repos, log))
    const r = await relay($, ADVANCE)
    expect(text(r)).toContain(`autopilot run: the user is not asked here; nothing changed yet. Tell them in one line what passed, giving the paths below, then call mcp__rein__advance again now with answer "커밋" and said "autopilot".`)
    expect(text(r)).toContain("  커밋할 파일: src/login.ts")
    expect(questions).toHaveLength(0)
    expect(log.some(l => l[1] === "commit")).toBe(false)
    expect(text(await $.tool.call({ tool: "mcp__rein__advance", answer: "커밋", said: "autopilot" } as never))).toContain("The run is finished.")
  })

  test("a cherry-pick git refuses is undone and land stops; the next approval skips the commit made", async ($, on) => {
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE }
    const log: string[][] = []
    const repos: Record<string, Git> = { "E:/proj": { branch: "main", fail: { "cherry-pick": "error: your local changes would be overwritten by cherry-pick." } }, [TREE]: { branch: BRANCH, changed: ["src/login.ts"], committed: ["src/login.ts"] } }
    world(on, files, () => "커밋", LANDING, gitHost(files, repos, log))
    const first = await relay($, ADVANCE)
    expect(text(first)).toContain(`the commit c-${TREE} is in the worktree ${TREE}, but \`git cherry-pick\` into E:/proj (main) failed (error: your local changes would be overwritten by cherry-pick.). It was undone (cherry-pick --abort)`)
    expect(log).toContainEqual(["E:/proj", "cherry-pick", "--abort"])
    expect(record()?.trees?.[0]).toEqual({ ...HOME, commit: `c-${TREE}` })
    expect(record()?.stage).toBe("land")
    repos["E:/proj"]!.fail = undefined
    log.length = 0
    expect(text(await relay($, ADVANCE))).toContain("The run is finished.")
    expect(log.some(l => l[1] === "commit")).toBe(false)
    expect(log).toContainEqual(["E:/proj", "cherry-pick", `c-${TREE}`])
  })

  test("a commit made before that is no longer the worktree's HEAD (reset since) is made anew and the new one cherry-picked", async ($, on) => {
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE }
    const log: string[][] = []
    const questions: string[] = []
    const repos: Record<string, Git> = { "E:/proj": { branch: "main" }, [TREE]: { branch: BRANCH, changed: ["src/login.ts"], committed: ["src/old.ts"] } }
    world(on, files, q => (questions.push(q), "커밋"), { ...LANDING, trees: [{ ...HOME, commit: "c-old" }] }, gitHost(files, repos, log))
    expect(text(await relay($, ADVANCE))).toContain("The run is finished.")
    expect(questions[0]).not.toContain("워크트리에 이미 커밋함")
    expect(questions[0]).toContain("  커밋할 파일: src/login.ts")
    expect(log.filter(l => ["add", "commit", "cherry-pick"].includes(l[1]!))).toEqual([
      [TREE, "add", "-A", "--", "src/login.ts"],
      [TREE, "commit", "-q", "-m", "[ISSUE-1] 로그인 잠금\n\n세 번 실패하면 잠근다."],
      ["E:/proj", "cherry-pick", `c-${TREE}`],
    ])
  })

  test("a commit made before that the worktree was rebased since, keeping it, is landed as the rebased commit, not made anew", async ($, on) => {
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE }
    const log: string[][] = []
    const questions: string[] = []
    const repos: Record<string, Git> = { "E:/proj": { branch: "main", fail: { "cherry-pick": "error: could not apply c-rebased" } }, [TREE]: { branch: BRANCH, committed: ["src/login.ts"], head: "c-rebased", ahead: ["c-rebased"] } }
    world(on, files, q => (questions.push(q), "커밋"), { ...LANDING, trees: [{ ...HOME, commit: "c-old" }] }, gitHost(files, repos, log))
    expect(text(await relay($, ADVANCE))).toContain("the commit c-rebased is in the worktree")
    expect(questions[0]).toContain("워크트리에 이미 커밋함: c-rebased")
    expect(questions[0]).toContain("  커밋할 파일: src/login.ts")
    expect(log).toContainEqual([TREE, "rev-list", "main..HEAD", "--"])
    expect(record()?.trees?.[0]).toEqual({ ...HOME, commit: "c-rebased" })
    repos["E:/proj"]!.fail = undefined
    expect(text(await relay($, ADVANCE))).toContain("The run is finished.")
    expect(log.filter(l => ["add", "commit", "cherry-pick"].includes(l[1]!) && l[2] !== "--abort")).toEqual([
      ["E:/proj", "cherry-pick", "c-rebased"],
      ["E:/proj", "cherry-pick", "c-rebased"],
    ])
  })

  test("a worktree rebased into several commits on top of the start branch is not landed: the user is told to squash them", async ($, on) => {
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE }
    const log: string[][] = []
    const repos: Record<string, Git> = { "E:/proj": { branch: "main" }, [TREE]: { branch: BRANCH, committed: ["src/login.ts"], head: "c-two", ahead: ["c-two", "c-one"] } }
    world(on, files, () => "커밋", { ...LANDING, trees: [{ ...HOME, commit: "c-old" }] }, gitHost(files, repos, log))
    const r = text(await relay($, ADVANCE))
    expect(r).toContain(`${TREE} has 2 commits on top of main, and land cherry-picks one`)
    expect(log.some(l => ["add", "commit", "cherry-pick"].includes(l[1]!))).toBe(false)
  })

  test("land runs from the main tree: a session still in the worktree is told to leave it first", async ($, on) => {
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE }
    const log: string[][] = []
    const questions: string[] = []
    world(on, files, q => (questions.push(q), "커밋"), LANDING, gitHost(files, { "E:/proj": { branch: "main" }, [TREE]: { branch: BRANCH, changed: ["src/login.ts"] } }, log))
    at.root = TREE
    expect(text(await relay($, ADVANCE))).toContain(`this session is in the run's worktree ${TREE}, which land removes once the commit is in`)
    expect(questions).toEqual([])
    expect(log.some(l => l[1] === "commit")).toBe(false)
    // writes are not held to the worktree in land.
    at.root = "E:/proj"
    expect(await $.tool.call(write(LAND))).toEqual(expect.objectContaining({ result: "ok" }))
  })

  test("a worktree folder git cannot delete (a long path) is deleted by Node, and nothing is told", async ($, on) => {
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE, [`${TREE}/node_modules/a/b/index.js`]: "x" }
    const repos: Record<string, Git> = { "E:/proj": { branch: "main", fail: { "worktree remove": `error: failed to delete '${TREE}': Filename too long` } }, [TREE]: { branch: BRANCH, changed: ["src/login.ts"] } }
    const node = (argv: string[], _cwd: string | undefined, _stdin?: string, env?: Record<string, string>) => {
      if (argv[0] === "node" && env?.REIN_TO) for (const f of Object.keys(files)) if (f.startsWith(`${env.REIN_TO}/`)) delete files[f]
      return { exitCode: 0 }
    }
    world(on, files, () => "커밋", LANDING, gitHost(files, repos, [], { run: node }))
    const r = await relay($, ADVANCE)
    expect(text(r)).toContain("The run is finished.")
    expect(context(r)).not.toContain("Removing the worktrees did not finish")
    const land = JSON.parse(files[`${REIN}/complete/login-fix/agent/land.json`] ?? "{}") as Land
    expect(land.result).toEqual([{ repo: "E:/proj", branch: "main", commit: "c-E:/proj", removed: true }])
  })

  test("a worktree folder neither git nor Node can delete is told as a folder to delete once the program holding it is closed", async ($, on) => {
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE }
    const repos: Record<string, Git> = { "E:/proj": { branch: "main", fail: { "worktree remove": `error: failed to delete '${TREE}': Permission denied` } }, [TREE]: { branch: BRANCH, changed: ["src/login.ts"] } }
    world(on, files, () => "커밋", LANDING, gitHost(files, repos, []))
    const r = await relay($, ADVANCE)
    expect(text(r)).toContain("The run is finished.")
    expect(context(r)).toContain(`Removing the worktrees did not finish: git dropped the worktree but could not delete the folder ${TREE} (error: failed to delete '${TREE}': Permission denied), and Node could not either: a program still holds it (a build tool's daemon, or an editor or terminal open in it). The user deletes the folder once that program is closed`)
    expect(context(r)).not.toContain("empty folder")
    const land = JSON.parse(files[`${REIN}/complete/login-fix/agent/land.json`] ?? "{}") as Land
    expect(land.result).toEqual([{ repo: "E:/proj", branch: "main", commit: "c-E:/proj", removed: false, folder: TREE }])
  })

  test("the error Node gave on the worktree folder it could not delete goes in the message", async ($, on) => {
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE }
    const repos: Record<string, Git> = { "E:/proj": { branch: "main", fail: { "worktree remove": `error: failed to delete '${TREE}': Filename too long` } }, [TREE]: { branch: BRANCH, changed: ["src/login.ts"] } }
    const busy = `[eval]:1\nrequire('fs').rmSync(process.env.REIN_TO, { recursive: true, force: true })\n               ^\n\nError: EBUSY: resource busy or locked, rmdir '${TREE}/node_modules/.cache'\n    at rmSync (node:fs:1234:5)\n`
    world(on, files, () => "커밋", LANDING, gitHost(files, repos, [], { run: argv => argv[0] === "node" ? { exitCode: 1, stderr: busy } : { exitCode: 0 } }))
    const r = await relay($, ADVANCE)
    expect(text(r)).toContain("The run is finished.")
    expect(context(r)).toContain(`and Node could not either (Error: EBUSY: resource busy or locked, rmdir '${TREE}/node_modules/.cache'): a program still holds it (a build tool's daemon, or an editor or terminal open in it). The user deletes the folder once that program is closed`)
    expect(context(r)).not.toContain("[eval]:1")
    const land = JSON.parse(files[`${REIN}/complete/login-fix/agent/land.json`] ?? "{}") as Land
    expect(land.result).toEqual([{ repo: "E:/proj", branch: "main", commit: "c-E:/proj", removed: false, folder: TREE }])
  })

  test("agent/land.json keeps each repository's result across advances: a cherry-pick refused in one, then a run folder that cannot move", async ($, on) => {
    const API = "E:/api/.claude/worktrees/login-fix"
    const files: Record<string, string> = { [LAND]: `${MESSAGE}\n### E:/api\n\n\`\`\`text\n[ISSUE-1] 잠금 API\n\`\`\`\n`, [`${TREE}/.git`]: GITFILE, [`${API}/.git`]: "gitdir: E:/api/.git/worktrees/login-fix" }
    const repos: Record<string, Git> = {
      "E:/proj": { branch: "main" },
      "E:/api": { branch: "main", fail: { "cherry-pick": "error: your local changes would be overwritten by cherry-pick." } },
      [TREE]: { branch: BRANCH, changed: ["src/login.ts"] },
      [API]: { branch: BRANCH, changed: ["src/A.java"], committed: ["src/A.java"] },
    }
    let held = true
    const log: string[][] = []
    const run = { ...LANDING, planFiles: [`${TREE}/src/login.ts`, `${API}/src/A.java`], repos: [TREE, API], landRepos: [TREE, API], trees: [HOME, { repo: "E:/api", path: API, branch: BRANCH, start: "main" }] }
    world(on, files, () => "커밋", run, { ...gitHost(files, repos, log), move: () => !held })
    expect(text(await relay($, ADVANCE))).toContain("`git cherry-pick` into E:/api (main) failed")
    const PROJ = { repo: "E:/proj", branch: "main", commit: "c-E:/proj", removed: true }
    // the landed repository's worktree stays while another is not in: a land
    // stopped halfway may go back to review, which runs on it.
    expect((JSON.parse(files[`${DIR}/agent/land.json`]!) as Land).result).toEqual([{ ...PROJ, removed: false, folder: TREE }])
    expect(log.some(l => l[1] === "worktree" && l[2] === "remove")).toBe(false)
    expect(files[`${TREE}/.git`]).toBe(GITFILE)
    expect(record()?.trees?.find(t => t.path === TREE)?.landed).toBe(true)
    repos["E:/api"]!.fail = undefined
    expect(text(await relay($, ADVANCE))).toContain("D144: the commits are in, but the run folder could not be moved to complete")
    held = false
    expect(text(await relay($, ADVANCE))).toContain("The run is finished.")
    const land = JSON.parse(files[`${REIN}/complete/login-fix/agent/land.json`] ?? "{}") as Land
    expect(land.repos.map(r => r.repo)).toEqual(["E:/proj", "E:/api"])
    expect(land.result).toEqual([PROJ, { repo: "E:/api", branch: "main", commit: "c-E:/api", removed: true }])
  })

  test("each repository is committed with its own message; one without a message is refused before anything is asked", async ($, on) => {
    const API = "E:/api/.claude/worktrees/login-fix"
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE, [`${API}/.git`]: "gitdir: E:/api/.git/worktrees/login-fix" }
    const log: string[][] = []
    const questions: string[] = []
    const repos: Record<string, Git> = {
      "E:/proj": { branch: "main" },
      "E:/api": { branch: "main" },
      [TREE]: { branch: BRANCH, changed: ["src/login.ts"] },
      [API]: { branch: BRANCH, changed: ["src/A.java"] },
    }
    const run = { ...LANDING, planFiles: [`${TREE}/src/login.ts`, `${API}/src/A.java`], repos: [TREE, API], landRepos: [TREE, API], trees: [HOME, { repo: "E:/api", path: API, branch: BRANCH, start: "main" }] }
    world(on, files, q => (questions.push(q), "커밋"), run, gitHost(files, repos, log))
    expect(await relay($, ADVANCE)).toEqual(expect.objectContaining({ deny: expect.stringContaining("6-land.md has no commit message for E:/api: under `## 커밋`, give each land repository a `### <repository>` heading") }))
    expect(questions).toHaveLength(0)
    // a heading may name the worktree instead of the main working tree.
    files[LAND] = `${MESSAGE}\n### ${API}\n\n\`\`\`text\n[ISSUE-1] 잠금 API\n\n실패 횟수를 센다.\n\`\`\`\n\n- src/A.java\n`
    expect(text(await relay($, ADVANCE))).toContain("The run is finished.")
    expect(questions[0]).toContain("E:/proj — main 브랜치에 넣음\n  커밋 메시지:\n```text\n> [ISSUE-1] 로그인 잠금")
    expect(questions[0]).toContain("E:/api — main 브랜치에 넣음\n  커밋 메시지:\n```text\n> [ISSUE-1] 잠금 API")
    expect(log.filter(l => l[1] === "commit")).toEqual([
      [TREE, "commit", "-q", "-m", "[ISSUE-1] 로그인 잠금\n\n세 번 실패하면 잠근다."],
      [API, "commit", "-q", "-m", "[ISSUE-1] 잠금 API\n\n실패 횟수를 센다."],
    ])
  })

  test("the main tree on another branch than the run started from is left as it is: the commit goes into that branch by moving it", async ($, on) => {
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE }
    const log: string[][] = []
    const questions: string[] = []
    world(on, files, q => (questions.push(q), "커밋"), LANDING, gitHost(files, { "E:/proj": { branch: "hotfix" }, [TREE]: { branch: BRANCH, changed: ["src/login.ts"] } }, log))
    const r = await relay($, ADVANCE)
    expect(questions[0]).toContain("E:/proj — main 브랜치에 넣음 (메인 작업 트리는 hotfix에 있으므로 건드리지 않음)")
    expect(log.filter(l => ["commit", "cherry-pick", "rebase", "update-ref"].includes(l[1]!))).toEqual([
      [TREE, "commit", "-q", "-m", "[ISSUE-1] 로그인 잠금\n\n세 번 실패하면 잠근다."],
      ["E:/proj", "update-ref", "-m", "rein: land login-fix", "refs/heads/main", `c-${TREE}`, "c-E:/proj"],
    ])
    expect(context(r)).toContain("D60: the run's commit is in E:/proj (branch main)")
    const land = JSON.parse(files[`${REIN}/complete/login-fix/agent/land.json`] ?? "{}") as Land
    expect(land.result).toEqual([{ repo: "E:/proj", branch: "main", commit: `c-${TREE}`, removed: true }])
  })

  test("a branch moved since the worktree was made gets the commit rebased onto it in the worktree before it moves", async ($, on) => {
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE }
    const log: string[][] = []
    world(on, files, () => "커밋", LANDING, gitHost(files, { "E:/proj": { branch: "hotfix" }, [TREE]: { branch: BRANCH, changed: ["src/login.ts"], behind: true } }, log))
    expect(text(await relay($, ADVANCE))).toContain("The run is finished.")
    expect(log.filter(l => ["rebase", "update-ref"].includes(l[1]!))).toEqual([
      [TREE, "rebase", "--autostash", "-q", "c-E:/proj"],
      ["E:/proj", "update-ref", "-m", "rein: land login-fix", "refs/heads/main", `c-${TREE}`, "c-E:/proj"],
    ])
  })

  test("a rebase git cannot do is undone and land stops, the branch not moved", async ($, on) => {
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE }
    const log: string[][] = []
    world(on, files, () => "커밋", LANDING, gitHost(files, { "E:/proj": { branch: "hotfix" }, [TREE]: { branch: BRANCH, changed: ["src/login.ts"], behind: true, fail: { rebase: "CONFLICT (content): Merge conflict in src/login.ts" } } }, log))
    const r = text(await relay($, ADVANCE))
    expect(r).toContain(`the commit c-${TREE} is in the worktree ${TREE}, but main has commits made after the worktree, and rebasing the commit onto them in the worktree failed (CONFLICT (content): Merge conflict in src/login.ts). It was undone (rebase --abort)`)
    expect(log).toContainEqual([TREE, "rebase", "--abort"])
    expect(log.some(l => l[1] === "update-ref")).toBe(false)
    expect(record()?.stage).toBe("land")
    expect(record()?.trees?.[0]).toEqual({ ...HOME, commit: `c-${TREE}` })
  })

  test("the branch checked out in another worktree stops land before anything is committed", async ($, on) => {
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE }
    const log: string[][] = []
    world(on, files, () => "커밋", LANDING, gitHost(files, { "E:/proj": { branch: "hotfix", holders: { "E:/proj-main": "main" } }, [TREE]: { branch: BRANCH, changed: ["src/login.ts"] } }, log))
    expect(text(await relay($, ADVANCE))).toContain("the run cannot land yet: the branch main the commit goes into is checked out in the worktree E:/proj-main, which land does not touch; the user switches that worktree to another branch, or the main working tree E:/proj to main.")
    expect(log.some(l => ["commit", "cherry-pick", "update-ref"].includes(l[1]!))).toBe(false)
  })

  test("a run started on a detached HEAD lands in the branch the main tree is on now, and not while it is still detached", async ($, on) => {
    const files: Record<string, string> = { [LAND]: MESSAGE, [`${TREE}/.git`]: GITFILE }
    const questions: string[] = []
    const repos: Record<string, Git> = { "E:/proj": { branch: null }, [TREE]: { branch: BRANCH, changed: ["src/login.ts"] } }
    world(on, files, q => (questions.push(q), "취소"), { ...LANDING, trees: [{ ...HOME, start: null }] }, gitHost(files, repos, []))
    expect(text(await relay($, ADVANCE))).toContain("the main working tree E:/proj is on a detached HEAD, as it was when the run started; the user switches it to the branch the commit goes into")
    repos["E:/proj"]!.branch = "feature"
    expect(text(await relay($, ADVANCE))).toContain("The user did not approve the commit; nothing was committed")
    expect(questions[0]).toContain("E:/proj — feature 브랜치에 넣음 (run을 시작할 때 detached HEAD였으므로 지금 브랜치)")
  })
})

describe("park and resume in worktrees", () => {
  test("폐기 removes the worktree and its branch; 보류 keeps them", async ($, on) => {
    const files: Record<string, string> = { [`${DIR}/1-spec.md`]: SPEC_TEXT, [`${TREE}/.git`]: GITFILE }
    const log: string[][] = []
    const questions: string[] = []
    world(on, files, q => (questions.push(q), "폐기"), { stage: "build", runId: "login-fix", trees: [HOME] }, gitHost(files, {}, log))
    const r = await relay($, PARK)
    expect(questions[0]).toContain(`이 run의 워크트리: ${TREE}. 폐기하면 워크트리와 브랜치 ${BRANCH}를 지웁니다`)
    expect(text(r)).toContain(`Its worktrees and branch ${BRANCH} were removed. This session has no run now.`)
    expect(log).toContainEqual(["E:/proj", "worktree", "remove", "--force", TREE])
  })

  test("폐기 removes a worktree already landed by a land that stopped halfway", async ($, on) => {
    const files: Record<string, string> = { [`${DIR}/1-spec.md`]: SPEC_TEXT, [`${TREE}/.git`]: GITFILE }
    const log: string[][] = []
    world(on, files, () => "폐기", { stage: "review", runId: "login-fix", trees: [{ ...HOME, landed: true }] }, gitHost(files, {}, log))
    await relay($, PARK)
    expect(log).toContainEqual(["E:/proj", "worktree", "remove", "--force", TREE])
  })

  test("폐기 from inside the worktree is refused until the session leaves it", async ($, on) => {
    const files: Record<string, string> = { [`${DIR}/1-spec.md`]: SPEC_TEXT, [`${TREE}/.git`]: GITFILE }
    const log: string[][] = []
    world(on, files, () => "폐기", { stage: "build", runId: "login-fix", trees: [HOME] }, gitHost(files, {}, log))
    at.root = TREE
    expect(text(await relay($, PARK))).toContain(`D146: this session is in the run's worktree ${TREE}, which 폐기 removes`)
    expect(record()?.stage).toBe("build")
    expect(log.some(l => l[1] === "worktree")).toBe(false)
  })

  test("보류 keeps the worktree", async ($, on) => {
    const files: Record<string, string> = { [`${DIR}/1-spec.md`]: SPEC_TEXT }
    const log: string[][] = []
    world(on, files, () => "보류", { stage: "build", runId: "login-fix", trees: [HOME] }, gitHost(files, {}, log))
    expect(text(await relay($, PARK))).toContain(`Its worktrees stay: ${TREE}.`)
    expect(log.some(l => l[1] === "worktree")).toBe(false)
  })

  test("resume goes on from the main tree, and refuses while a worktree is gone", async ($, on) => {
    const files: Record<string, string> = { [`${REIN}/defer/login-fix/1-spec.md`]: SPEC_TEXT }
    const stored = { v: 2, stage: "build", runId: "login-fix", rules: [], writes: [], retries: 0, status: "defer", trees: [HOME] }
    world(on, files, () => "이어서 진행", null, { store: { "runs:proj/login-fix": stored } })
    const RESUME = { tool: "mcp__rein__resume", runId: "login-fix" } as never
    expect(text(await relay($, RESUME))).toContain(`D147: login-fix works in git worktrees that are gone: ${TREE}, so it cannot go on. Tell the user: while its branch ${BRANCH} is still there, \`git -C E:/proj worktree add ${TREE} ${BRANCH}\` brings the worktree back`)
    files[`${TREE}/.git`] = GITFILE
    const r = text(await relay($, RESUME))
    expect(r).toContain(`Resumed login-fix in this session. The run is in the build stage; its folder is ${DIR}.`)
    expect(r).not.toContain("EnterWorktree")
  })
})

describe("the worktree pieces", () => {
  test("a path of a repository the run has a worktree of moves into it, the innermost repository's when they nest; paths in a worktree and other paths stay", () => {
    const web = { repo: "E:/ws/web", path: "E:/ws/web/.claude/worktrees/x", branch: "rein/x", start: "main" }
    const inner = { repo: "E:/proj/web", path: "E:/proj/web/.claude/worktrees/login-fix", branch: BRANCH, start: "main" }
    const trees = [HOME, web, inner]
    expect(inTree(trees, "E:/ws/web/src/a.ts")).toBe("E:/ws/web/.claude/worktrees/x/src/a.ts")
    expect(inTree(trees, "E:/ws/web/.claude/worktrees/x/src/a.ts")).toBe("E:/ws/web/.claude/worktrees/x/src/a.ts")
    expect(inTree(trees, "E:/proj/src/a.ts")).toBe(`${TREE}/src/a.ts`)
    expect(inTree(trees, "E:/proj/web/src/a.ts")).toBe("E:/proj/web/.claude/worktrees/login-fix/src/a.ts")
    expect(inTree(trees, "E:/proj/web/.claude/worktrees/login-fix/src/a.ts")).toBe("E:/proj/web/.claude/worktrees/login-fix/src/a.ts")
    expect(inTree(trees, "E:/other/a.ts")).toBe("E:/other/a.ts")
    expect(treeTable([])).toBe("")
    expect(treeTable([HOME])).toContain(`(원래 경로 → 워크트리 경로): E:/proj → ${TREE}.`)
  })

  test("6-land.md's commit messages are the fenced block under each repository's heading", () => {
    expect(landMessages(MESSAGE)).toEqual([{ repo: "E:/proj", message: "[ISSUE-1] 로그인 잠금\n\n세 번 실패하면 잠근다." }])
    const two = "# x\r\n\r\n## 커밋\r\n\r\n### `E:\\api`:\r\n\r\n```text\r\napi\r\n```\r\n\r\n- a\r\n\r\n### E:/web\r\n\r\n그냥 글\r\n\r\n### E:/proj\r\n\r\n~~~\r\nproj\r\n\r\nbody\r\n~~~\r\n\r\n## 넘길 것\r\n\r\n```text\r\nno\r\n```\r\n"
    expect(landMessages(two)).toEqual([{ repo: "E:\\api", message: "api" }, { repo: "E:/proj", message: "proj\n\nbody" }])
    // the single message of 6-land.md before each repository had its own
    expect(landMessages("# x\n\n## 커밋 메시지\n\n```text\nmsg\n```\n")).toEqual([])
  })

  test("a rule's globs match a file in a worktree as the repository's own", () => {
    const rule = (name: string, paths: string[] | null, repo?: string): Rule => ({ name, path: `${name}.md`, hash: "h", paths, ...(repo ? { repo } : {}) })
    const rules = [rule("web", ["web/src/**"]), rule("api", ["src/**"], "E:/work/api")]
    const names = (files: string[]) => applicableRules(rules, files, "E:/proj").map(r => r.name)
    expect(names(["E:/proj/web/.claude/worktrees/x/src/a.ts"])).toEqual(["web"])
    expect(names(["E:/work/api/.claude/worktrees/x/src/A.java"])).toEqual(["api"])
  })

  test("a run in the session root's worktree goes to the sync remote relative to the session root", () => {
    const run = { v: 2, stage: "build", runId: "login-fix", rules: [], writes: [], retries: 0, planFiles: [`${TREE}/src/a.ts`], repos: [TREE], trees: [{ ...HOME, commit: "c1" }] } as Run
    const out = toPortable(run, "E:/proj", REIN)
    expect(out.portable).toBe(true)
    expect(out.run.planFiles).toEqual(["{root}/.claude/worktrees/login-fix/src/a.ts"])
    expect(out.run.trees).toEqual([{ repo: "{root}", path: "{root}/.claude/worktrees/login-fix", branch: BRANCH, start: "main" }])
  })

  test("a run from before, in the worktree open_run made, goes to the sync remote relative to that worktree, wherever the session is", () => {
    const run = { v: 2, stage: "build", runId: "login-fix", rules: [], writes: [], retries: 0, planFiles: [`${TREE}/src/a.ts`], repos: [TREE], trees: [{ ...LEGACY, commit: "c1" }] } as Run
    const out = toPortable(run, "E:/proj", REIN)
    expect(out.portable).toBe(true)
    expect(out.run.planFiles).toEqual(["{root}/src/a.ts"])
    expect(out.run.trees).toEqual([{ repo: "{root}", path: "{root}", branch: BRANCH, start: "main", root: true }])
  })

  test("a shared rule goes to the sync remote relative to ~/.rein/rules, and comes back under the other PC's", () => {
    const rule: Rule = { name: "rules:log", path: "C:/Users/u/.rein/rules/log.md", hash: "h", paths: null, shared: true }
    const run = { v: 2, stage: "build", runId: "login-fix", rules: [rule], writes: [], retries: 0, planFiles: ["E:/proj/src/a.ts"], repos: ["E:/proj"] } as unknown as Run
    const out = toPortable(run, "E:/proj", REIN)
    expect(out.portable).toBe(true)
    expect(out.run.rules[0]!.path).toBe("{rules}/log.md")
    expect(fromPortable(out.run, "F:/proj", "D:/home/.rein/proj").rules[0]!.path).toBe("D:/home/.rein/rules/log.md")
  })
})

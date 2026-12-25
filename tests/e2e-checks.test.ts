import { describe, expect } from "claude-code/testing"
import type { AgentStatus } from "claude-code"
import { readConfig } from "../hooks/lib/config.ts"
import { driverTask } from "../hooks/lib/ego.ts"
import { sha256Text } from "../hooks/lib/hash.ts"
import { checkConfig, parseChecks, parseCover } from "../hooks/lib/parse.ts"
import type { CheckRun } from "../hooks/lib/state.ts"
import { allChecked, carriedTick, egoSection, egoTick, handChecked, parseImpact, tick, unchecked } from "../hooks/stages/qaIntegration.ts"
import { DRIVER, driveCheck, egoHost, folderOf, JUDGE, judgeMd, passCheck, round, runRound, spawn, toEgo } from "./egoKit.ts"
import { built, relay, COVER, DIR, PLAN_FILE, ran, SPEC_TEXT, spawned, store, world, type Host, test } from "./world.ts"

// agent/plan.md's checks and how they cover the completion line, config
// e2e.apps, the checks run in ego, the ## e2e the hook writes, the
// person's choice on a failed check, no handoff question before e2e, the
// checklist the person tests by, and the passes kept across visits.

const SPEC_LINE = "로그인에 세 번 실패하면 잠긴다"
const QAI = `${DIR}/agent/e2e.md`
const APPS = { admin: { url: "http://localhost:8090", login: "tester / test-pass, 아이디·비밀번호로 직접 로그인", profile: "Tester1" }, mobile: { url: "http://localhost:3000", profile: "Tester1" } }
const E2E = { apps: APPS, production: ["app.example.com"], backends: ["localhost:8080"] }
const CHECKS = [
  { name: "detail", app: "admin", page: "회원상세", route: "회원 > 회원관리 > 회원상세", todo: "/member/detail에서 회원 테스트회원A를 검색해 회원유형을 본다", expect: "우수회원만 체크되고 비활성", saves: false },
  { name: "mobile", app: "mobile", todo: "/member에서 같은 회원을 열고 회원유형을 저장한 뒤 되돌린다", expect: "우수회원으로 표시", saves: true, minutes: 25 },
]
const RUN = {
  v: 2, stage: "qa", runId: "login-fix", rules: [], retries: 0,
  planFiles: ["E:/proj/src/login.ts"], repos: ["E:/proj"], writes: ["E:/proj/src/login.ts"], checks: CHECKS,
}
const config = (e2e: object = E2E) => JSON.stringify({ qa: ["npm test"], e2e })
const filesWith = (e2e: object = E2E): Record<string, string> => ({ "E:/proj/.rein/config.json": config(e2e), [`${DIR}/1-spec.md`]: SPEC_TEXT })
// each check's ego space, as the hook names it.
const space = (name: string, n = 1) => `rein-login-fix-${name}-${n}`

const STATUS = { tool: "mcp__rein__status" } as never
const ADVANCE = { tool: "mcp__rein__advance" } as never
const write = (file_path: string, content: string, agentId?: string) => ({ tool: "Write", file_path, content, agentId }) as never
const context = (r: unknown) => (r as { context?: string[] }).context?.join("\n") ?? ""
const refused = (text: string) => expect.objectContaining({ deny: expect.stringContaining(text) })
// a gate called without the user's answer says what to ask; it refuses nothing.
const asks = (text: string) => expect.objectContaining({ result: expect.stringContaining(text) })
const spawnVerifier = { tool_use_id: "t", prompt: "p", description: "d", subagentType: "rein:reviewer" } as never
const VERIFIER = "agent-rein:reviewer"

type Engine = { tool: { call: (e: never) => Promise<unknown> }; agent: { spawn: (e: never) => Promise<unknown> } }

async function status($: { tool: { call: (e: never) => Promise<unknown> } }): Promise<string> {
  return ((await $.tool.call(STATUS)) as { result: string }).result
}

// ego answering, its rounds writing their evidence into files; more for the rest.
const host = (files: Record<string, string> = {}, more: Host = {}): Host => egoHost(files, [], { up: true }, more)
const S1 = space("detail")


describe("agent/plan.md's checks and cover (D168)", () => {
  const PLAN = (extra: string) => `## 접근 방법\n\na\n\n## 상세 설계\n\n### src/login.ts\n- 고친다\n- 테스트: tests/login.test.ts\n\n### tests/login.test.ts\n- 본다\n- 테스트: tests/login.test.ts\n${extra}`
  const CHECK_SECTION = "\n## e2e 확인\n\n### detail\n- 제목: t\n- 구분: 변경\n- 앱: admin\n- 페이지: 회원상세\n- 경로: 회원 > 회원관리 > 회원상세\n- 할 일: /member/detail에서 본다\n- 기대: 우수회원\n- 저장: 없음\n\n### stop-member\n- 제목: t\n- 구분: 변경\n- 앱: admin\n- 페이지: 회원상세\n- 경로: 회원 > 회원관리 > 회원상세\n- 할 일: 회원을 정지했다 되돌린다\n- 기대: 일반, 우수회원\n- 저장: 있음\n- 시간: 40\n"
  const REPO = (e2e?: object) => ({ "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": JSON.stringify({ qa: ["t"], ...(e2e ? { e2e } : {}) }), [`${DIR}/1-spec.md`]: SPEC_TEXT })
  const said = (r: unknown) => context(r)

  test("parseChecks reads the checks, 없음, and names what is wrong", () => {
    expect(parseChecks(CHECK_SECTION)).toEqual({
      checks: [
        { name: "detail", title: "t", app: "admin", page: "회원상세", route: "회원 > 회원관리 > 회원상세", todo: "/member/detail에서 본다", expect: "우수회원", saves: false },
        { name: "stop-member", title: "t", app: "admin", page: "회원상세", route: "회원 > 회원관리 > 회원상세", todo: "회원을 정지했다 되돌린다", expect: "일반, 우수회원", saves: true, minutes: 40 },
      ],
    })
    expect(parseChecks("## e2e 확인\n\n없음\n")).toEqual({ checks: [] })
    expect(parseChecks("## x\n")).toBeUndefined()
    const reason = (text: string) => (parseChecks(text) as { reason?: string }).reason ?? ""
    expect(reason("## e2e 확인\n\n")).toContain("no `### <name>` check and no line `없음`")
    expect(reason("## e2e 확인\n\n### Detail\n- 제목: t\n- 구분: 변경\n- 앱: admin\n")).toContain("not a slug: `### Detail`")
    expect(reason("## e2e 확인\n\n### a\n- 제목: t\n- 구분: 변경\n- 앱: admin\n- 페이지: 회원상세\n- 경로: 회원 > 회원관리 > 회원상세\n- 할 일: x\n- 기대: y\n- 저장: 없음\n\n### a\n- 제목: t\n- 구분: 변경\n- 앱: admin\n")).toContain("more than once: a")
    expect(reason("## e2e 확인\n\n### a\n- 제목: t\n- 구분: 변경\n- 앱: admin\n- 기대: y\n")).toContain("a needs exactly one non-empty line of `- 페이지:`, `- 경로:`, `- 할 일:`, `- 저장:`")
    expect(reason("## e2e 확인\n\n### a\n- 제목: t\n- 구분: 변경\n- 앱: admin\n- 페이지: 회원상세\n- 경로: 회원 > 회원관리 > 회원상세\n- 할 일: x\n- 기대: y\n- 저장: 가끔\n")).toContain("`- 저장: 가끔`, not 없음 or 있음")
    expect(reason("## e2e 확인\n\n### a\n- 제목: t\n- 구분: 변경\n- 앱: admin\n- 페이지: 회원상세\n- 경로: 회원 > 회원관리 > 회원상세\n- 할 일: x\n- 기대: y\n- 저장: 없음\n- 시간: 61\n")).toContain("1 to 60")
  })

  test("a check may name the account it logs in as, on one non-empty line", () => {
    const one = "## e2e 확인\n\n### a\n- 제목: t\n- 구분: 변경\n- 앱: admin\n- 페이지: 회원상세\n- 경로: 회원 > 회원관리 > 회원상세\n- 할 일: x\n- 기대: y\n- 저장: 없음\n"
    expect(parseChecks(`${one}- 계정: tester2\n`)).toEqual({ checks: [{ name: "a", title: "t", app: "admin", page: "회원상세", route: "회원 > 회원관리 > 회원상세", todo: "x", expect: "y", saves: false, account: "tester2" }] })
    const reason = (text: string) => (parseChecks(text) as { reason?: string }).reason ?? ""
    expect(reason(`${one}- 계정: tester2\n- 계정: tester3\n`)).toContain("a needs at most one non-empty `- 계정:` line")
    expect(reason(`${one}- 계정:\n`)).toContain("a needs at most one non-empty `- 계정:` line")
  })

  test("a check gives its steps and expectation as indented items and why its data was chosen; a 구분 line of a plan from before is ignored", () => {
    const listed = "## e2e 확인\n\n### a\n- 제목: 정상 회원\n- 구분: 대조\n- 앱: admin\n- 페이지: 회원상세\n- 경로: 회원 > 회원상세\n- 할 일:\n  1. /member를 연다\n  2. 회원 - 정상을 본다\n- 기대:\n  - 일반\n  - 앱: 그대로\n- 참고: 정상 회원은 1001\n- 저장: 없음\n"
    expect(parseChecks(listed)).toEqual({ checks: [{ name: "a", title: "정상 회원", app: "admin", page: "회원상세", route: "회원 > 회원상세", todo: "/member를 연다\n회원 - 정상을 본다", expect: "일반\n앱: 그대로", reference: "정상 회원은 1001", saves: false }] })
    const reason = (text: string) => (parseChecks(text) as { reason?: string }).reason ?? ""
    expect(parseChecks(listed.replace("- 구분: 대조", "- 구분: 비교"))).toEqual(parseChecks(listed))
    expect(parseChecks(listed.replace("- 구분: 대조\n", ""))).toEqual(parseChecks(listed))
    expect(reason(listed.replace("  1. /member를 연다\n  2. 회원 - 정상을 본다\n", ""))).toContain("a needs exactly one non-empty line of `- 할 일:`")
    expect(reason(listed.replace("- 제목: 정상 회원\n", ""))).toContain("a needs exactly one non-empty line of `- 제목:`")
    expect(reason(listed.replace("- 참고: 정상 회원은 1001", "- 참고:"))).toContain("a needs at most one non-empty `- 참고:` line")
  })

  test("a check may name the files its screen runs on, on one line or more", () => {
    const one = "## e2e 확인\n\n### a\n- 제목: t\n- 구분: 변경\n- 앱: admin\n- 페이지: 회원상세\n- 경로: 회원 > 회원관리 > 회원상세\n- 할 일: x\n- 기대: y\n- 저장: 없음\n"
    expect(parseChecks(`${one}- 파일: \`src/login.ts\`, src/view.ts\n- 파일: fix.sql\n`)).toEqual({ checks: [{ name: "a", title: "t", app: "admin", page: "회원상세", route: "회원 > 회원관리 > 회원상세", todo: "x", expect: "y", saves: false, files: ["src/login.ts", "src/view.ts", "fix.sql"] }] })
    expect((parseChecks(`${one}- 파일: src/login.ts,\n`) as { reason?: string }).reason).toContain("a has an empty file on a `- 파일:` line")
  })

  test("parseCover: parts of the line, each by e2e checks, a test file, or 확인 불가 with a reason", () => {
    const text = `## 완료 판정 덮기\n\n- "세 번 실패하면" — e2e: detail, stop-member\n- “잠긴다” — 테스트: \`tests/login.test.ts\`\n- "로그인에" - 확인 불가: 화면이 없음\n`
    expect(parseCover(text)).toEqual({
      cover: [
        { part: "세 번 실패하면", by: "e2e", checks: ["detail", "stop-member"] },
        { part: "잠긴다", by: "테스트", file: "tests/login.test.ts" },
        { part: "로그인에", by: "확인 불가", reason: "화면이 없음" },
      ],
    })
    expect((parseCover("## 완료 판정 덮기\n\n- 잠긴다 — 확인함\n") as { reason: string }).reason).toContain("not in the form: 잠긴다 — 확인함")
    expect((parseCover("## 완료 판정 덮기\n\n없음\n") as { reason: string }).reason).toContain("has no line")
  })

  test("a config with e2e needs ## e2e 확인, its checks naming its apps; then build passes and keeps them", async ($, on) => {
    const files: Record<string, string> = REPO(E2E)
    world(on, files, undefined, { stage: "build", runId: "login-fix" })
    expect(await built($, PLAN(COVER))).toContain("D168: the worker cannot build from agent/plan.md yet: a repository's config has e2e, so agent/plan.md needs `## e2e 확인`")
    const stray = CHECK_SECTION.replace("- 앱: admin\n- 페이지: 회원상세\n- 경로: 회원 > 회원관리 > 회원상세\n- 할 일: 회원을 정지", "- 앱: shop\n- 페이지: 회원상세\n- 경로: 회원 > 회원관리 > 회원상세\n- 할 일: 회원을 정지")
    expect(await built($, PLAN(stray + COVER))).toContain("these checks name an app no e2e config of the run's repositories has: stop-member (shop). The apps are those of every e2e config of the run's repositories: admin, mobile; add the app with rein:setup to the config of the repository it belongs to.")
    expect(await built($, PLAN(CHECK_SECTION + COVER))).toContain("Build passed")
    const run = store.get("runs:proj/login-fix") as { checks?: { name: string; minutes?: number }[] }
    expect(run.checks?.map(k => [k.name, k.minutes])).toEqual([["detail", undefined], ["stop-member", 40]])
  })

  test("a check may name on - 저장소: a repository the run does not change, an app shell, and use an app of its config", async ($, on) => {
    const SHELL_APP = { platform: "android", build: "./gradlew installDebug", avd: "Pixel_8_API_35", package: "com.example.shop.debug" }
    const files: Record<string, string> = { ...REPO(E2E), "E:/shell/.rein/config.json": JSON.stringify({ qa: ["t"], e2e: { apps: { shell: SHELL_APP }, production: [], backends: [] } }) }
    world(on, files, undefined, { stage: "build", runId: "login-fix" })
    const shell = (repo: string) => `\n## e2e 확인\n\n### pay-window\n- 제목: t\n- 앱: shell\n- 페이지: 결제\n- 경로: 앱 시작 > 결제\n- 할 일: 결제를 누른다\n- 기대: 결제창이 열림\n- 저장: 없음\n${repo}`
    expect(await built($, PLAN(shell("") + COVER))).toContain("these checks name an app no e2e config of the run's repositories has: pay-window (shell). The apps are those of every e2e config of the run's repositories: admin, mobile; add the app with rein:setup to the config of the repository it belongs to. When the app lies in a repository this run does not change, name that repository on the check's `- 저장소:` line.")
    expect(await built($, PLAN(shell("- 저장소: E:/shell\n") + COVER))).toContain("Build passed")
    const run = store.get("runs:proj/login-fix") as { checks?: { name: string; repo?: string }[]; repos?: string[] }
    expect(run.checks?.map(k => [k.name, k.repo])).toEqual([["pay-window", "E:/shell"]])
    expect(run.repos).toEqual(["E:/proj"])
  })

  test("each repository's config may hold its own apps: the checks may name the apps of any of them", async ($, on) => {
    const SHOP = { apps: { shop: { url: "http://localhost:3000", profile: "Tester1" } }, production: [], backends: [] }
    const files: Record<string, string> = { ...REPO(E2E), "E:/shop/.git/HEAD": "", "E:/shop/.rein/config.json": JSON.stringify({ qa: ["t"], e2e: SHOP }) }
    world(on, files, undefined, { stage: "build", runId: "login-fix" })
    const both = CHECK_SECTION.replace("- 앱: admin\n- 페이지: 회원상세\n- 경로: 회원 > 회원관리 > 회원상세\n- 할 일: 회원을 정지", "- 앱: shop\n- 페이지: 회원상세\n- 경로: 회원 > 회원관리 > 회원상세\n- 할 일: 회원을 정지")
    const plan = PLAN(`\n### E:/shop/src/member.ts\n- 고친다\n- 테스트: tests/login.test.ts\n${both}${COVER}`)
    expect(await built($, plan)).toContain("Build passed")
    const run = store.get("runs:proj/login-fix") as { checks?: { name: string; app: string }[] }
    expect(run.checks?.map(k => [k.name, k.app])).toEqual([["detail", "admin"], ["stop-member", "shop"]])
  })

  test("advance reads the checks again: a design that lost them since the worker was spawned does not pass", async ($, on) => {
    world(on, REPO(E2E), undefined, { stage: "build", runId: "login-fix" })
    await $.tool.call(write(PLAN_FILE, PLAN(CHECK_SECTION + COVER)))
    const { agentId } = (await $.agent.spawn({ tool_use_id: "w", prompt: "구현", description: "build", subagentType: "rein:worker" } as never)) as { agentId?: string }
    await $.tool.call(write(PLAN_FILE, PLAN(COVER)))
    await $.tool.call(write(`${DIR}/agent/deviations.md`, "# 이탈 기록\n\n없음\n", agentId))
    expect(await $.tool.call(ADVANCE)).toEqual(refused("a repository's config has e2e, so agent/plan.md needs `## e2e 확인`"))
    expect(store.get("runs:proj/login-fix")).toMatchObject({ stage: "build" })
  })

  test("a check's files are design items or handoff files, kept as the seal names them", async ($, on) => {
    world(on, REPO(E2E), undefined, { stage: "build", runId: "login-fix" })
    const filed = (files: string) => CHECK_SECTION.replace("- 저장: 없음\n", `- 저장: 없음\n- 파일: ${files}\n`)
    const handoff = "\n## 넘길 것\n\n### fix.sql\n- DB에 적용한다\n"
    expect(await built($, PLAN(filed("src/login.ts, src/nowhere.ts") + COVER))).toContain("D168: the worker cannot build from agent/plan.md yet: these checks name a file on `- 파일:` that is neither a `### <path>` item of `## 상세 설계` nor an item of `## 넘길 것`: detail (src/nowhere.ts). A relative path is read from the session root E:/proj, like the `### <path>` headings.")
    expect(await built($, PLAN(filed("src/login.ts, FIX.sql") + handoff + COVER), { writes: { [`${DIR}/handoff/fix.sql`]: "update member set grade = 1;" } })).toContain("Build passed")
    const run = store.get("runs:proj/login-fix") as { planFiles: string[]; checks: { name: string; files?: string[] }[] }
    expect(run.checks.map(k => [k.name, k.files])).toEqual([["detail", [run.planFiles.find(f => f.endsWith("src/login.ts")), `${DIR}/handoff/fix.sql`]], ["stop-member", undefined]])
  })

  test("without e2e in the config: no section, or 없음, passes; checks that would never run do not", async ($, on) => {
    world(on, REPO(), undefined, { stage: "build", runId: "login-fix" })
    const never = await built($, PLAN(CHECK_SECTION + COVER))
    expect(never).toContain("no repository's config has e2e, so these checks would never run: detail, stop-member")
    expect(never).toContain("The design's files lie in E:/proj, a relative path read from the session root E:/proj; when a file belongs to another repository, put that repository's folder in front of its path.")
    expect(await built($, PLAN("\n## e2e 확인\n\n없음\n" + COVER))).toContain("Build passed")
    expect((store.get("runs:proj/login-fix") as { checks?: unknown[] }).checks).toEqual([])
  })

  test("the old config form reads as one app named app; its account is the login (D170)", () => {
    const e2e = readConfig(JSON.stringify({ qa: ["t"], e2e: { url: "http://x", account: "tester", production: [], backends: [] } })).e2e
    expect(e2e?.apps).toEqual({ app: { url: "http://x", login: "tester" } })
  })
})

describe("the checks run in ego", () => {
  test("each check is driven and judged; the hook writes ## e2e from the verdicts, and the reviewer lands", async ($, on) => {
    const files = filesWith()
    world(on, files, undefined, RUN, host(files))
    expect(context(await toEgo($))).toContain("ego path, with 2 checks to run")
    // mobile saves, so it waits for detail.
    expect(await status($)).toContain("e2e drivers to spawn now: 1 rein:ego-driver")
    expect(context(await passCheck($, "detail"))).toContain("check detail: 판정: 통과. Other ego checks are still open")
    // a check closed, the others open: e2e.md holds each as it stands.
    expect(files[QAI]).toContain(`### detail\n\n- 할 일: ${CHECKS[0]!.todo}\n`)
    expect(files[QAI]).toContain(`- 결과: 통과\n- ego 스페이스: ${space("detail")}\n`)
    expect(files[QAI]).toContain("### mobile\n")
    expect(files[QAI]).toContain("- 본 것: (없음)\n- 결과: 진행 중\n")
    expect(files[QAI]).toContain("판정: 미정\n")
    expect(context(await passCheck($, "mobile"))).toContain("Every check passed; the hook wrote ## e2e")
    expect(files[QAI]).toContain(`### mobile\n\n- 할 일: ${CHECKS[1]!.todo}\n- 기대: ${CHECKS[1]!.expect}\n- 계정: 앱 login 설정대로\n`)
    expect(files[QAI]).toMatch(/\n판정: 통과\n$/)
    expect(await status($)).not.toContain("e2e drivers to spawn now")
    expect(await spawn($, DRIVER)).toEqual(refused("drives a check only while the ego checks of qa-integration wait for their verdicts"))
    await $.agent.spawn(spawnVerifier)
    const verifierTask = spawned.find(s => s.type === "rein:reviewer")!.prompt!
    expect(verifierTask).toContain(`the \`## 완료 판정 덮기\` section of ${PLAN_FILE} (D169)`)
    expect(verifierTask).not.toContain("aside")
    expect(verifierTask).toContain(`## 완료 판정 대조\n\n> ${SPEC_LINE}\n\n- "<part>" — 통과 — <what showed it>`)
    const done = await $.tool.call(write(QAI, `${files[QAI]}\n## 완료 판정 대조\n\n> ${SPEC_LINE}\n\n- "${SPEC_LINE}" — 통과 — e2e: detail — 스크린샷에 우수회원만 체크\n\n판정: 통과\n`, VERIFIER))
    expect(context(done)).toContain("now in the land stage")
  })

  test("a driver that ended without its check's verdict frees the check for a new one", async ($, on) => {
    const agents: Record<string, AgentStatus> = {}
    world(on, filesWith(), undefined, { ...RUN, checks: [CHECKS[0]] }, host({}, { agents }))
    await toEgo($)
    const { agentId } = await spawn($, DRIVER)
    expect(await status($)).toContain(`rein:ego-driver ${agentId}`)
    agents[agentId!] = "failed"
    expect(await status($)).toContain("e2e check detail: waiting for a rein:ego-driver")
    expect((await spawn($, DRIVER)).agentId).toBe("agent-rein:ego-driver-2")
  })

  test("each app the checks use is checked against production and probed (D170)", async ($, on) => {
    world(on, filesWith({ ...E2E, apps: { ...APPS, mobile: { url: "https://app.example.com", profile: "Tester1" } } }), undefined, RUN, host())
    expect(context(await toEgo($))).toContain("D100: the run is in the qa-integration stage but halted: https://app.example.com")
    expect(await spawn($, DRIVER)).toEqual(refused("D100: the run is halted"))
  })

  test("an app that does not answer halts with its url", async ($, on) => {
    world(on, filesWith(), undefined, RUN, host({}, { fetch: url => !url.includes("3000") }))
    expect(context(await toEgo($))).toContain("D101: the run is in the qa-integration stage but halted: http://localhost:3000 did not answer")
  })

  test("the design's 없음 runs no browser and writes a passing ## e2e (D168)", async ($, on) => {
    const files = filesWith()
    world(on, files, undefined, { ...RUN, checks: [] }, host())
    expect(context(await relay($, ADVANCE))).toContain("D168: the qa commands passed; the design's `## e2e 확인` checks no screen")
    expect(files[QAI]).toContain("방법: 없음 — 설계에 화면 확인 항목이 없음")
    expect(ran.filter(x => x.argv[0] === "ego-browser")).toHaveLength(0)
  })
})

describe("a failed check asks the user (D173)", () => {
  async function toHalt($: Engine) {
    await toEgo($)
    await passCheck($, "detail")
    return driveCheck($, "mobile", "실패")
  }

  test("실패 항목만 다시 돌리기 keeps what passed and runs the failed check again, counting nothing", async ($, on) => {
    const files = filesWith()
    const questions: string[] = []
    world(on, files, q => (questions.push(q), "실패 항목만 다시 돌리기"), RUN, host(files))
    const r = await toHalt($)
    expect(context(r)).toContain("Every check has a verdict and these ego checks failed: mobile")
    expect(files[QAI]).toContain("판정: 실패\n")
    expect(await $.tool.call(write(QAI, "## e2e\n\n판정: 통과\n"))).toEqual(expect.objectContaining({ result: "ok" }))
    const again = await relay($, ADVANCE)
    expect(questions[0]).toContain("e2e 확인 항목이 실패했습니다 (D173)")
    expect(questions[0]).toContain(`> mobile — 세션 ${space("mobile")} — 판정: 실패`)
    expect(questions[0]).toContain(">   관측: 우수회원만 체크: 실패")
    expect(context(again)).toContain("with 1 check to run")
    const s = await status($)
    expect(s).toContain(`e2e check detail: 판정: 통과, 세션 ${space("detail")}`)
    expect(s).toContain("e2e check mobile: waiting for a rein:ego-driver")
    expect(questions[0]).toContain("사용자가 실패한 항목을 직접 확인했다면 이것을 고르면서 어느 항목인지 말합니다. 에이전트가 그 말대로 5-checklist.md에서 그 항목의 칸을 체크합니다(사용자가 직접 체크해도 됩니다). 칸이 다 체크된 항목은 다시 돌지 않고 사용자 확인으로 통과합니다.")
    expect(store.get("runs:proj/login-fix")).toMatchObject({ retries: 0 })
    expect(files[QAI]).toBe("## 이전 진입\n\n### 1차 진입 — e2e\n\n판정: 통과\n")
    expect(context(await passCheck($, "mobile", 2))).toContain("Every check passed")
    expect(files[QAI]).toContain(`- 결과: 통과\n- ego 스페이스: ${space("detail")}\n`)
    expect(files[QAI]).toContain(`- ego 스페이스: ${space("mobile", 2)}\n- 스크린샷: agent/evidence/mobile/2/round-01-shot-1.png\n`)
    expect(files[QAI]).toContain("판정: 통과\n\n## 이전 진입\n\n### 1차 진입 — e2e\n\n판정: 통과\n")
  })

  test("the question names the parts of the completion line only the failed checks cover", async ($, on) => {
    const files = { ...filesWith(), [PLAN_FILE]: '## 완료 판정 덮기\n\n- "세 번 실패하면" — e2e: mobile\n- "잠긴다" — e2e: detail, mobile\n- "로그인에" — 테스트: tests/login.test.ts\n' }
    const questions: string[] = []
    world(on, files, q => (questions.push(q), "그대로 멈춤"), RUN, host(files))
    await toHalt($)
    await relay($, ADVANCE)
    expect(questions[0]).toContain('이 경우 확인되지 않는 조각: "세 번 실패하면" (mobile로만 확인)')
    expect(questions[0]).not.toContain('"잠긴다" (')
  })

  test("with no part only the failed checks cover, the question says so", async ($, on) => {
    const files = { ...filesWith(), [PLAN_FILE]: '## 완료 판정 덮기\n\n- "세 번 실패하면 잠긴다" — e2e: detail, mobile\n' }
    const questions: string[] = []
    world(on, files, q => (questions.push(q), "그대로 멈춤"), RUN, host(files))
    await toHalt($)
    await relay($, ADVANCE)
    expect(questions[0]).toContain("이 경우 확인되지 않는 조각: 없음")
  })

  test("기존 동작으로 진행 marks the failure as the user's judgment and goes on to the completion check", async ($, on) => {
    const files = filesWith()
    world(on, files, () => "기존 동작으로 진행", RUN, host(files))
    await toHalt($)
    const r = await relay($, ADVANCE)
    expect(context(r)).toContain("D173: the user judged mobile as what the code did before")
    expect(files[QAI]).toContain(`- 결과: 실패 → 사용자가 기존 동작으로 판단\n- ego 스페이스: ${space("mobile")}\n`)
    expect(files[QAI]).toContain("\n판정: 통과\n")
    expect(await status($)).not.toContain("halt:")
    await $.agent.spawn(spawnVerifier)
    expect(spawned.find(s => s.type === "rein:reviewer")!.prompt).toContain("only e2e checks the user passed as 기존 동작 cover it")
    expect(spawned.find(s => s.type === "rein:reviewer")!.prompt).toContain("A check passed as 기존 동작 whose only failed part is 레이아웃 still shows what its 기대 says: count it.")
    const done = await $.tool.call(write(QAI, `${files[QAI]}\n## 완료 판정 대조\n\n> ${SPEC_LINE}\n\n판정: 실패\n`, VERIFIER))
    expect(context(done)).toContain("completion-failed: the completion check in e2e.md failed, so the run is halted in qa-integration")
    expect(await status($)).toContain("halt: completion-failed")
  })

  test("그대로 멈춤 keeps the halt; a dismissed question too", async ($, on) => {
    let answer: string | undefined = "그대로 멈춤"
    const files = filesWith()
    world(on, files, () => answer, RUN, host(files))
    await toHalt($)
    expect(await relay($, ADVANCE)).toEqual(refused("D173: the run stays halted in qa-integration."))
    answer = undefined
    expect(await relay($, ADVANCE)).toEqual(asks("D173: this needs a decision; nothing changed."))
    expect(await status($)).toContain("halt: D173")
  })

})

describe("handoff files before e2e (D178)", () => {
  test("handoff files halt nothing: the checks run at once and the hook asks nothing", async ($, on) => {
    const questions: string[] = []
    world(on, filesWith(), q => (questions.push(q), undefined), { ...RUN, handoff: ["01_config.sql"] }, host())
    expect(context(await toEgo($))).toContain("ego path, with 2 checks to run")
    expect(await status($)).not.toContain("halt:")
    expect(questions).toHaveLength(0)
  })

  test("a run halted on D174 before D178, in Aside, is asked the rerun question, and the entry runs in ego", async ($, on) => {
    const questions: string[] = []
    const halted = { ...RUN, stage: "qa-integration", handoff: ["a.sql"], browser: "aside", e2e: { path: "aside" }, halt: { rule: "D174", reason: "2-plan.md's `## 넘길 것` names files the user applies by hand (a.sql); e2e runs once they say these are applied" } }
    world(on, filesWith(), q => (questions.push(q), "다시 돌리기"), halted, host())
    await relay($, ADVANCE)
    expect(questions[0]).toContain("환경을 고쳤나요? 통합 qa를 다시 돌릴까요? (멈춘 이유: D174:")
    expect(await status($)).toContain("e2e: ego")
    expect(await status($)).toContain("e2e drivers to spawn now: 1")
    expect(await status($)).not.toContain("halt:")
  })
})

describe("agent/plan.md changed after build passed: told once, and goto takes it", () => {
  const PLAN = PLAN_FILE
  const V1 = `## 접근 방법\n\na\n\n## 상세 설계\n\n### src/login.ts\n- 고친다\n- 테스트: tests/login.test.ts\n\n### tests/login.test.ts\n- 본다\n- 테스트: tests/login.test.ts\n\n## e2e 확인\n\n### detail\n- 제목: t\n- 구분: 변경\n- 앱: admin\n- 페이지: 회원상세\n- 경로: 회원 > 회원관리 > 회원상세\n- 할 일: /member/detail에서 본다\n- 기대: 우수회원\n- 저장: 없음\n${COVER}`
  const V2 = V1.replace("에서 본다", "에서 펼침을 체크하고 본다")
  const record = () => store.get("runs:proj/login-fix") as { stage: string; checks?: { todo: string }[]; frozen?: { plan?: string }; e2e?: { path?: string }; halt?: unknown; retries: number }
  const at = (stage: string) => ({ ...RUN, stage, checks: [CHECKS[0]], frozen: { spec: SPEC_TEXT, plan: V1 }, sealed: {}, e2e: stage === "qa-integration" ? { path: "ego", checks: [] } : undefined })
  const edit = (content: string) => ({ tool: "Write", file_path: PLAN, content }) as never
  const goto = (stage: string) => ({ tool: "mcp__rein__goto", stage }) as never
  const repo = { "E:/proj/.git/HEAD": "" }

  test("a changed agent/plan.md is told once; the run and its design stay", async ($, on) => {
    world(on, { ...filesWith(), ...repo, [PLAN]: V1 }, undefined, at("qa-integration"), host())
    const r = await $.tool.call(edit(V2))
    expect(context(r)).toContain(`${PLAN} changed after build passed`)
    expect(context(r)).toContain("call mcp__rein__goto")
    expect(record()).toMatchObject({ stage: "qa-integration", frozen: { plan: V1 } })
    expect(record().checks![0]!.todo).toBe(CHECKS[0]!.todo)
    expect(context(await $.tool.call({ tool: "Bash", command: "ls" } as never))).not.toContain("changed after build passed")
  })

  test("goto qa-integration reads agent/plan.md again and runs the entry, the qa commands skipped", async ($, on) => {
    world(on, { ...filesWith(), ...repo, [PLAN]: V2 }, undefined, { ...at("qa-integration"), retries: 1 }, host())
    const r = await $.tool.call(goto("qa-integration"))
    expect(context(r)).toContain("5-checklist.md")
    expect(record()).toMatchObject({ stage: "qa-integration", frozen: { plan: V2 }, e2e: { path: "wait" }, retries: 0 })
    expect(record().checks![0]!.todo).toBe("/member/detail에서 펼침을 체크하고 본다")
    expect(ran.some(r => r.argv.includes("npm test"))).toBe(false)
  })

  test("goto qa-integration from a failed check's halt, its wording fixed, runs it again in ego at once; the pass that kept its wording stays", async ($, on) => {
    const section = (todo: string) => `\n## e2e 확인\n\n### detail\n- 제목: t\n- 구분: 변경\n- 앱: admin\n- 페이지: 회원상세\n- 경로: 회원 > 회원관리 > 회원상세\n- 할 일: /member/detail에서 본다\n- 기대: 우수회원\n- 저장: 없음\n\n### mobile\n- 제목: m\n- 구분: 변경\n- 앱: mobile\n- 페이지: 회원\n- 경로: 회원\n- 할 일: ${todo}\n- 기대: 우수회원으로 표시\n- 저장: 없음\n`
    const plan = (todo: string) => `## 접근 방법\n\na\n\n## 상세 설계\n\n### src/login.ts\n- 고친다\n- 테스트: tests/login.test.ts\n\n### tests/login.test.ts\n- 본다\n- 테스트: tests/login.test.ts\n${section(todo)}${COVER}`
    const [OLD, NEW] = ["/member에서 회원유형을 본다", "/member에서 회원을 열고 회원유형을 본다"]
    const checks = (parseChecks(section(OLD)) as { checks: object[] }).checks
    const files: Record<string, string> = { ...filesWith(), ...repo, [PLAN]: plan(OLD) }
    world(on, files, undefined, { ...RUN, checks, frozen: { spec: SPEC_TEXT, plan: plan(OLD) }, sealed: {} }, host(files))
    await toEgo($)
    await passCheck($, "detail")
    await driveCheck($, "mobile", "실패")
    expect(await status($)).toContain("halt: D173")
    const tests = () => ran.filter(r => r.argv.includes("npm test")).length
    const before = tests()
    files[PLAN] = plan(NEW)
    const r = await $.tool.call(goto("qa-integration"))
    expect(context(r)).toContain("with 1 check to run")
    expect(record()).toMatchObject({ stage: "qa-integration", frozen: { plan: plan(NEW) }, e2e: { path: "ego" } })
    const s = await status($)
    expect(s).toContain("e2e check detail: 판정: 통과")
    expect(s).toContain("e2e check mobile: waiting for a rein:ego-driver")
    expect(tests()).toBe(before)
    const list = files[`${DIR}/5-checklist.md`]!
    expect(list).toContain(NEW)
    expect(list).not.toContain(OLD)
    expect(list).toContain("`detail` ([ego 통과](agent/evidence/detail/1/judge.md))")
  })

  test("goto qa-integration from a failed check's halt runs a passed check again when its wording changed", async ($, on) => {
    const section = (expect: string) => `\n## e2e 확인\n\n### detail\n- 제목: t\n- 구분: 변경\n- 앱: admin\n- 페이지: 회원상세\n- 경로: 회원 > 회원관리 > 회원상세\n- 할 일: /member/detail에서 본다\n- 기대: ${expect}\n- 저장: 없음\n\n### mobile\n- 제목: m\n- 구분: 변경\n- 앱: mobile\n- 페이지: 회원\n- 경로: 회원\n- 할 일: /member에서 본다\n- 기대: 우수회원으로 표시\n- 저장: 없음\n`
    const plan = (expect: string) => `## 접근 방법\n\na\n\n## 상세 설계\n\n### src/login.ts\n- 고친다\n- 테스트: tests/login.test.ts\n\n### tests/login.test.ts\n- 본다\n- 테스트: tests/login.test.ts\n${section(expect)}${COVER}`
    const checks = (parseChecks(section("우수회원")) as { checks: object[] }).checks
    const files: Record<string, string> = { ...filesWith(), ...repo, [PLAN]: plan("우수회원") }
    world(on, files, undefined, { ...RUN, checks, frozen: { spec: SPEC_TEXT, plan: plan("우수회원") }, sealed: {} }, host(files))
    await toEgo($)
    await passCheck($, "detail")
    await driveCheck($, "mobile", "실패")
    files[PLAN] = plan("우수회원만 체크됨")
    expect(context(await $.tool.call(goto("qa-integration")))).toContain("with 2 checks to run")
    expect(await status($)).toContain("e2e check detail: waiting for a rein:ego-driver")
  })

  test("goto qa-integration is refused while a check is open; goto elsewhere is not", async ($, on) => {
    const running = { ...at("qa-integration"), e2e: { path: "ego", checks: [{ name: "detail", minutes: 30, spent: 0, app: "admin", runner: "agent-r1", ego: { profile: "Profile 1", space: space("detail"), spentMs: 0 } }, { name: "mobile", minutes: 30, spent: 0, app: "admin", verdict: "통과" }] } }
    world(on, { ...filesWith(), ...repo, [PLAN]: V1 }, undefined, running, host())
    expect(await $.tool.call(goto("qa-integration"))).toEqual(refused("integration checks are still open (detail)"))
    expect(record()).toMatchObject({ stage: "qa-integration", e2e: { path: "ego" } })
    expect(context(await $.tool.call(goto("build")))).toContain("The run is now in the build stage.")
  })

  test("goto past build with an agent/plan.md the hook cannot read is refused, and nothing moves", async ($, on) => {
    world(on, { ...filesWith(), ...repo, [PLAN]: V1.replace("- 앱: admin", "- 앱: nope") }, undefined, at("qa-integration"), host())
    expect(await $.tool.call(goto("review"))).toEqual(refused(`${PLAN}, and it cannot read it`))
    expect(record().stage).toBe("qa-integration")
  })
})

describe("evidence a person reads (D208)", () => {
  test("each screenshot is also an image line, its spaces and parentheses escaped", () => {
    const section = egoSection([{ name: "detail", minutes: 30, spent: 0, session: S1, observed: "우수회원", verdict: "통과", evidence: "agent/evidence/detail/1", shots: ["agent/evidence/detail/1/a b (1).png", "agent/evidence/detail/1/c.png"] }])
    expect(section).toContain("- 스크린샷: agent/evidence/detail/1/a b (1).png, agent/evidence/detail/1/c.png\n\n![](evidence/detail/1/a%20b%20%281%29.png)\n![](evidence/detail/1/c.png)\n")
  })

  test("a screenshot of a check from before agent/ is linked from e2e.md in agent/ by its folder", () => {
    const section = egoSection([{ name: "detail", minutes: 30, spent: 0, session: S1, observed: "우수회원", verdict: "통과", evidence: "evidence/detail/1", shots: ["evidence/detail/1/c.png"] }])
    expect(section).toContain("- 스크린샷: evidence/detail/1/c.png\n\n![](../evidence/detail/1/c.png)\n")
  })

  test("steps are numbered and the expectation is listed by part, in ## e2e and in the driver's task with the app's note and why the data was chosen", () => {
    const base = { name: "detail", minutes: 30, spent: 0, session: S1, observed: "우수회원", verdict: "통과" as const, shots: ["a.png"], todo: "회원을 연다\n회원유형을 본다", expect: "우수회원\n비활성" }
    expect(egoSection([base])).toContain("- 할 일:\n  1. 회원을 연다\n  2. 회원유형을 본다\n- 기대:\n  - 우수회원\n  - 비활성\n")
    const check = { ...CHECKS[0]!, todo: base.todo, expect: base.expect, reference: "휴면 회원" }
    const task = driverTask({ ...E2E, apps: { ...APPS, admin: { ...APPS.admin, note: "환영 안내는 [건너뛰기]" } } }, check, base, "F", undefined, 1000)
    expect(task).toContain("- Mind in this app: 환영 안내는 [건너뛰기]\n")
    expect(task).toContain("- Task: \n  1. 회원을 연다\n  2. 회원유형을 본다\n- Expected: \n  - 우수회원\n  - 비활성\n- Why this data and where it was read (background, not to check; start your data queries from it): 휴면 회원\n")
    const config = (app: object) => checkConfig(JSON.stringify({ qa: ["t"], e2e: { apps: { admin: { url: "http://x", ...app } }, production: [], backends: [] } }))
    expect(config({ note: 3 })).toContain("`e2e.apps.admin.note` must be a string")
    const ported = (ports: unknown, url = "http://localhost:{web}", backends = ["localhost:{api}"]) => checkConfig(JSON.stringify({ qa: ["t"], ports, e2e: { apps: { admin: { url } }, production: [], backends } }))
    expect(ported({ web: 3000, api: 8080 })).toBeUndefined()
    expect(ported({ web: "3000", api: 8080 })).toContain("`ports` must map each server's name")
    expect(ported({ web: 3000 })).toContain("`e2e.backends` names {api}, which `ports` does not have")
    expect(ported(undefined, "http://localhost:{web}", [])).toContain("`e2e.apps.admin.url` names {web}, which `ports` does not have")
    const text = JSON.stringify({ qa: ["t"], ports: { web: 3000, api: 8080 }, e2e: { apps: { admin: { url: "http://localhost:{web}/x" } }, production: [], backends: ["localhost:{api}"] } })
    expect(readConfig(text).e2e).toEqual(expect.objectContaining({ apps: { admin: { url: "http://localhost:3000/x" } }, backends: ["localhost:8080"] }))
    expect(readConfig(text, { web: 3005 }).e2e).toEqual(expect.objectContaining({ apps: { admin: { url: "http://localhost:3005/x" } }, backends: ["localhost:8080"] }))
    expect(readConfig(JSON.stringify({ qa: ["t"], e2e: { ...E2E, apps: { admin: { url: "http://x", note: "닫기" } } } })).e2e?.apps.admin).toEqual({ url: "http://x", note: "닫기" })
  })

  test("each check says what it was asked and the account it logged in as, never the app's login", () => {
    const base = { minutes: 30, spent: 0, session: S1, observed: "우수회원", verdict: "통과" as const, shots: ["a.png"] }
    const section = egoSection([
      { ...base, name: "detail", todo: "회원을 연다", expect: "우수회원", account: "tester2" },
      { ...base, name: "mobile", todo: "회원을 저장한다", expect: "저장됨" },
      { ...base, name: "old" },
    ])
    expect(section).toContain("### detail\n\n- 할 일: 회원을 연다\n- 기대: 우수회원\n- 계정: tester2\n")
    expect(section).toContain("### mobile\n\n- 할 일: 회원을 저장한다\n- 기대: 저장됨\n- 계정: 앱 login 설정대로\n")
    expect(section).toContain("### old\n\n- 할 일: (기록 없음)\n- 기대: (기록 없음)\n- 계정: (기록 없음)\n")
    expect(section.match(/^판정:/gm)).toHaveLength(1)
  })
})

describe("the integration test waits for the user (5-checklist.md)", () => {
  const LIST = `${DIR}/5-checklist.md`
  const answer = (text: string) => ({ tool: "mcp__rein__advance", answer: text }) as never

  test("a run in worktrees tells the user to start the apps from them, in the result and atop the checklist", async ($, on) => {
    const files = filesWith(E2E)
    const TREE = "E:/proj/.claude/worktrees/login-fix"
    world(on, files, undefined, { ...RUN, checks: CHECKS, trees: [{ repo: "E:/proj", path: TREE, branch: "rein/login-fix", start: "main" }] }, host())
    const r = await relay($, ADVANCE)
    expect(context(r)).toContain(`Tell them too that the run's code is in its worktrees (${TREE}): an app started from the main working tree does not have it`)
    expect(files[LIST]).toMatch(new RegExp(`^# 통합 테스트 체크리스트 — spec\\n\\n> 이 run의 코드는 워크트리에 있습니다: ${TREE}\\. 메인 작업 트리에서 띄운 앱에는 이 변경이 없으니`))
  })

  test("a worktree with its own ports: the checklist and the checks use them, and the user is told to start its servers on them", async ($, on) => {
    const TREE = "E:/proj/.claude/worktrees/login-fix"
    const ported = { ...E2E, apps: { ...APPS, admin: { ...APPS.admin, url: "http://localhost:{admin}" } }, backends: ["localhost:{api}"] }
    const files: Record<string, string> = { [`${TREE}/.git`]: "gitdir: E:/proj/.git/worktrees/login-fix", [`${TREE}/.rein/config.json`]: JSON.stringify({ qa: ["npm test"], ports: { admin: 8090, api: 8080 }, e2e: ported }), [`${DIR}/1-spec.md`]: SPEC_TEXT }
    const tree = { repo: "E:/proj", path: TREE, branch: "rein/login-fix", start: "main", ports: { admin: 8091, api: 8081 } }
    world(on, files, undefined, { ...RUN, repos: [TREE], checks: CHECKS, trees: [tree] }, host())
    const r = await relay($, ADVANCE)
    expect(context(r)).toContain(`In ${TREE} they start its servers on the run's own ports (admin 8091, api 8081): the checks open those.`)
    expect(files[LIST]).toContain(`${TREE}의 서버는 이 run의 포트(admin 8091, api 8081)로 띄웁니다.`)
    expect(files[LIST]).toContain("http://localhost:8091")
    expect(files[LIST]).not.toContain("{admin}")
  })

  test("in an autopilot run the hook writes the checklist and tells the main session to run the checks in Ego itself", async ($, on) => {
    const files = filesWith(E2E)
    world(on, files, undefined, { ...RUN, checks: CHECKS, autopilot: true }, host())
    const r = await relay($, ADVANCE)
    expect(context(r)).toContain(`the hook wrote the integration test checklist ${LIST}, and nothing ran. This is an autopilot run: the user does not test by hand or type /rein:e2e. First make sure the apps the checks open and their backends are up with the run's code, as the rein:qa skill's "Integration qa runs" says, and start yourself what is not. Then call mcp__rein__advance with answer "e2e 실행 (Ego)" and said "autopilot", and go on as the rein:qa skill says for the ego path.`)
    expect(files[LIST]).toContain("# 통합 테스트 체크리스트")
  })

  test("in an autopilot run in worktrees the main session is told to start the apps from them, on the run's ports", async ($, on) => {
    const TREE = "E:/proj/.claude/worktrees/login-fix"
    const files = filesWith(E2E)
    const tree = { repo: "E:/proj", path: TREE, branch: "rein/login-fix", start: "main", ports: { admin: 8091, api: 8081 } }
    world(on, files, undefined, { ...RUN, checks: CHECKS, autopilot: true, trees: [tree] }, host())
    const r = await relay($, ADVANCE)
    expect(context(r)).toContain(`and start yourself what is not. The run's code is in its worktrees (${TREE}): start the apps from there. In ${TREE}, start its servers on the run's own ports (admin 8091, api 8081). Then call mcp__rein__advance`)
    expect(context(r)).not.toContain("Tell them too")
  })

  test("with checks, passing work qa stops in qa-integration: the hook writes the checklist by page and runs nothing", async ($, on) => {
    const files = filesWith({ ...E2E, apps: { ...APPS, admin: { ...APPS.admin, note: "로그인 뒤 환영 안내는 [건너뛰기]" } } })
    const detail = { ...CHECKS[0]!, title: "휴면 회원의 회원유형", todo: "/member/detail를 연다\n회원 테스트회원A를 검색해 회원유형을 본다", expect: "우수회원만 체크\n네 라디오가 모두 비활성", reference: "테스트회원A는 휴면 회원" }
    world(on, files, undefined, { ...RUN, checks: [detail, { ...detail, name: "detail-control", title: "정상 회원의 회원유형", account: "tester2" }, CHECKS[1]] }, host())
    const r = await relay($, ADVANCE)
    expect(context(r)).toContain(`the hook wrote the integration test checklist ${LIST}, and nothing ran. Tell the user, then stop.`)
    expect(files[LIST]).toBe(
      "# 통합 테스트 체크리스트 — spec\n\n" +
        "항목마다 할 일을 화면에서 해 보고, 기대대로 보이는 줄의 칸을 `[x]`로 체크하세요.\n\n" +
        "- 직접 확인했으면: 모든 칸을 체크한 뒤 `/rein:land`\n" +
        "- 브라우저 에이전트에 맡기려면: `/rein:e2e` — 기대 칸을 모두 체크한 항목은 건너뛰고, 통과한 항목은 훅이 체크합니다\n" +
        "- 문제가 있으면: 메인 세션에 말하세요. build로 되돌릴 수 있습니다\n\n" +
        "## 회원상세\n\n- 접근: 회원 > 회원관리 > 회원상세\n- 앱: admin (http://localhost:8090)\n- 주의: 로그인 뒤 환영 안내는 [건너뛰기]\n\n" +
        "- **휴면 회원의 회원유형** · `detail`\n  - 계정: 따로 없음 — admin 앱의 login 설정대로\n" +
        "  - 할 일:\n    1. /member/detail를 연다\n    2. 회원 테스트회원A를 검색해 회원유형을 본다\n" +
        "  - 기대:\n    - [ ] 우수회원만 체크\n    - [ ] 네 라디오가 모두 비활성\n  - 참고: 테스트회원A는 휴면 회원\n\n" +
        "- **정상 회원의 회원유형** · `detail-control`\n  - 계정: tester2\n" +
        "  - 할 일:\n    1. /member/detail를 연다\n    2. 회원 테스트회원A를 검색해 회원유형을 본다\n" +
        "  - 기대:\n    - [ ] 우수회원만 체크\n    - [ ] 네 라디오가 모두 비활성\n  - 참고: 테스트회원A는 휴면 회원\n\n" +
        "## (페이지 기록 없음)\n\n- 접근: (기록 없음)\n- 앱: mobile (http://localhost:3000)\n- 계정: 따로 없음 — mobile 앱의 login 설정대로\n\n" +
        `- **mobile**\n  - 할 일: ${CHECKS[1]!.todo}\n  - 기대:\n    - [ ] ${CHECKS[1]!.expect}\n  - 저장: 할 일대로 저장합니다. 되돌리기는 할 일에 그 단계가 있을 때만 합니다\n`,
    )
    expect(files[LIST]).not.toContain("test-pass")
    expect(tick(files[LIST]!, "detail-control", "ego 통과")).toContain(
      "- **정상 회원의 회원유형** · `detail-control` (ego 통과)\n  - 계정: tester2\n" +
        "  - 할 일:\n    1. /member/detail를 연다\n    2. 회원 테스트회원A를 검색해 회원유형을 본다\n" +
        "  - 기대:\n    - [x] 우수회원만 체크\n    - [x] 네 라디오가 모두 비활성\n  - 참고: 테스트회원A는 휴면 회원\n\n" +
        "## (페이지 기록 없음)",
    )
    expect(tick(files[LIST]!, "detail-control", "ego 통과")).toContain("- **휴면 회원의 회원유형** · `detail`\n")
    expect(tick(files[LIST]!, "detail-control", "ego 통과")).toContain("    - [ ] 우수회원만 체크\n")
    const ticked = tick(files[LIST]!, "detail-control", "ego 통과")
    expect(tick(ticked, "detail-control", "ego 통과")).toBe(ticked)
    expect(unchecked(ticked)).toEqual(["- [ ] **휴면 회원의 회원유형**: 우수회원만 체크", "- [ ] **휴면 회원의 회원유형**: 네 라디오가 모두 비활성", `- [ ] **mobile**: ${CHECKS[1]!.expect}`])
    expect(files[QAI]).toBe("")
    expect(await status($)).toContain("stage: qa-integration\n")
    expect(await status($)).toContain("e2e: wait (5-checklist.md is out")
    expect(await status($)).not.toContain("e2e drivers to spawn")
    expect(ran.filter(x => x.argv[0] === "ego-browser")).toHaveLength(0)
  })

  test("advance without an answer asks how the user tests; another answer leaves the run waiting", async ($, on) => {
    world(on, filesWith(), undefined, RUN, host())
    await relay($, ADVANCE)
    expect(await $.tool.call(ADVANCE)).toEqual(asks(`this needs a decision; nothing changed.`))
    const question = ((await $.tool.call(ADVANCE)) as { result: string }).result
    expect(question).toContain('"직접 확인 완료", "e2e 실행 (Ego)", "build로 보냄"')
    expect(question).not.toContain("재시도")
    expect(await $.tool.call(answer("나중에"))).toEqual(refused(`answer takes one of "직접 확인 완료", "e2e 실행 (Ego)", "build로 보냄", and "나중에" is none of them, so nothing changed.`))
    expect(await status($)).toContain("e2e: wait")
  })

  test("직접 확인 완료 needs every box checked; then ## e2e says so and the run goes to land with no completion check", async ($, on) => {
    const files = filesWith()
    world(on, files, undefined, RUN, host())
    await relay($, ADVANCE)
    const open = await $.tool.call(answer("직접 확인 완료"))
    expect(open).toEqual(refused(`The run does not go to land: these boxes of ${LIST} are still empty:\n  - [ ] **detail**: ${CHECKS[0]!.expect}`))
    expect(open).toEqual(refused(`- [ ] **mobile**: ${CHECKS[1]!.expect}`))
    expect(await $.tool.call(write(LIST, files[LIST]!.replace(`- [ ] ${CHECKS[0]!.expect}`, `- [x] ${CHECKS[0]!.expect}`)))).toEqual(expect.objectContaining({ result: "ok" }))
    const left = await $.tool.call(answer("직접 확인 완료"))
    expect(left).toEqual(refused(`- [ ] **mobile**: ${CHECKS[1]!.expect}`))
    expect(left).not.toEqual(refused("**detail**"))
    files[LIST] = files[LIST]!.replace(`- [ ] ${CHECKS[1]!.expect}`, `- [x] ${CHECKS[1]!.expect}`)
    const r = await $.tool.call(answer("직접 확인 완료"))
    expect(context(r)).toContain("now in the land stage")
    expect(files[QAI]).toBe("## e2e\n\n방법: 사용자가 5-checklist.md대로 직접 확인함 — 모든 칸 체크\n\n판정: 통과\n")
    expect(spawned).toHaveLength(0)
    expect(await status($)).toContain("stage: land\n")
  })

  test("build로 보냄 sends the run to build with the checklist and counts nothing", async ($, on) => {
    const files = filesWith()
    world(on, files, undefined, RUN, host())
    await relay($, ADVANCE)
    expect(await $.tool.call(write(LIST, `${files[LIST]}\n## 찾은 문제\n\n- detail: 회원유형이 일반으로 보임\n`))).toEqual(expect.objectContaining({ result: "ok" }))
    const r = await $.tool.call(answer("build로 보냄"))
    expect(context(r)).toContain(`The user found a problem in the integration test; ${LIST} holds the checklist and what they found.`)
    expect(store.get("runs:proj/login-fix")).toMatchObject({ stage: "build", retries: 0, failFile: LIST })
  })

  test("e2e 실행 runs the checks in ego; each one that passes checks its box", async ($, on) => {
    const files = filesWith()
    world(on, files, undefined, RUN, host(files))
    await relay($, ADVANCE)
    expect(context(await $.tool.call(answer("e2e 실행 (Ego)")))).toContain("D56: the user asked for e2e. The run is now in the qa-integration stage, ego path, with 2 checks to run")
    await passCheck($, "detail")
    expect(files[LIST]).toContain(`- **detail** ([ego 통과](agent/evidence/detail/1/judge.md))\n`)
    expect(files[LIST]).toContain(`  - 할 일: ${CHECKS[0]!.todo}\n  - 기대:\n    - [x] ${CHECKS[0]!.expect}\n`)
    await driveCheck($, "mobile", "실패")
    expect(files[LIST]).toContain(`- **mobile**\n  - 할 일: ${CHECKS[1]!.todo}\n  - 기대:\n    - [ ] ${CHECKS[1]!.expect}\n`)
    expect(await status($)).toContain("halt: D173")
  })

  test("a failed check the user tested by hand, every box checked, passes as theirs on 실패 항목만 다시 돌리기 and runs nothing", async ($, on) => {
    const files = filesWith()
    world(on, files, undefined, RUN, host(files))
    await relay($, ADVANCE)
    await $.tool.call(answer("e2e 실행 (Ego)"))
    await passCheck($, "detail")
    await driveCheck($, "mobile", "실패")
    expect(await status($)).toContain("halt: D173")
    files[LIST] = files[LIST]!.replace(`    - [ ] ${CHECKS[1]!.expect}`, `    - [x] ${CHECKS[1]!.expect}`)
    expect(context(await $.tool.call(answer("실패 항목만 다시 돌리기")))).toContain("every check already passed")
    expect(files[QAI]).toContain("- 기대: 우수회원으로 표시\n- 계정: 앱 login 설정대로\n- 본 것: (없음)\n- 결과: 통과 (5-checklist.md에서 체크됨, 훅의 증거 없음)\n- ego 스페이스: 없음\n")
    expect(await status($)).not.toContain("halt:")
  })

  test("e2e 실행 skips a check whose every expectation box the user checked; ## e2e says the user checked it", async ($, on) => {
    const files = filesWith()
    world(on, files, undefined, RUN, host(files))
    await relay($, ADVANCE)
    files[LIST] = files[LIST]!.replace(`    - [ ] ${CHECKS[0]!.expect}`, `    - [x] ${CHECKS[0]!.expect}`)
    expect(context(await $.tool.call(answer("e2e 실행 (Ego)")))).toContain("with 1 check to run")
    await passCheck($, "mobile")
    expect(files[QAI]).toContain("### detail\n\n")
    expect(files[QAI]).toContain("- 결과: 통과 (5-checklist.md에서 체크됨, 훅의 증거 없음)\n- ego 스페이스: 없음\n- 스크린샷: 없음\n")
    expect(files[LIST]).toContain(`- **mobile** ([ego 통과](agent/evidence/mobile/1/judge.md))\n`)
  })

  test("e2e 실행 with every check checked by the user runs nothing, even with ego down, and goes to the completion check", async ($, on) => {
    const files = filesWith()
    world(on, files, undefined, RUN, egoHost(files, [], { up: false }))
    await relay($, ADVANCE)
    files[LIST] = files[LIST]!.replaceAll("    - [ ] ", "    - [x] ")
    expect(context(await $.tool.call(answer("e2e 실행 (Ego)")))).toContain("every check already passed")
    expect(files[QAI]).toContain("### mobile\n\n")
    expect(files[QAI]!.match(/5-checklist.md에서 체크됨, 훅의 증거 없음/g)).toHaveLength(2)
  })

  test("a check the hook ticked, or with a box still empty, is not the user's", () => {
    const text = "- **a** · `a`\n  - 기대:\n    - [x] y\n    - [ ] z\n\n- **b** · `b` (사용자가 기존 동작으로 판단)\n  - 기대:\n    - [x] y\n\n- **c**\n  - 기대:\n    - [x] y\n"
    expect(["a", "b", "c", "d"].map(name => handChecked(text, name))).toEqual([false, false, true, false])
  })

  test("the hook's tick links its evidence, each path segment and the fragment encoded; a ticked check is checked, not the user's", () => {
    const ego: CheckRun = { name: "상세 a", minutes: 5, spent: 0, evidence: "agent/evidence/상세 a/2", ego: { profile: "p", space: "s", spentMs: 0 } }
    // a pass from a version that ran e2e in Aside links its section of e2e.md.
    const aside: CheckRun = { name: "b", minutes: 5, spent: 0, runner: "r", session: "s1" }
    expect(egoTick(ego)).toBe("[ego 통과](agent/evidence/%EC%83%81%EC%84%B8%20a/2/judge.md)")
    // a pass kept links the earlier pass's evidence; the plain words when the record cannot tell it.
    expect(carriedTick({ ...ego, carried: true })).toBe("[이전 통과 유지 — 파일 변경 없음](agent/evidence/%EC%83%81%EC%84%B8%20a/2/judge.md)")
    expect(carriedTick({ ...aside, carried: true, cleared: true })).toBe("[이전 통과 유지 — 코드가 바뀌었지만 영향 없다고 판정 (agent/impact.md)](agent/e2e.md#b)")
    expect(carriedTick({ name: "b", minutes: 5, spent: 0, verdict: "통과", checked: true, carried: true })).toBe("이전 통과 유지 — 파일 변경 없음")
    expect(carriedTick({ ...ego, evidence: undefined, carried: true })).toBe("이전 통과 유지 — 파일 변경 없음")
    const text = "- **a** · `a`\n  - 기대:\n    - [ ] y\n    - [ ] z\n\n- **b**\n  - 기대:\n    - [ ] y\n"
    const ticked = tick(tick(text, "a", egoTick({ ...ego, name: "a", evidence: "agent/evidence/a/1" })), "b", egoTick({ ...ego, name: "b", evidence: "agent/evidence/b/1" }))
    expect(ticked).toBe("- **a** · `a` ([ego 통과](agent/evidence/a/1/judge.md))\n  - 기대:\n    - [x] y\n    - [x] z\n\n- **b** ([ego 통과](agent/evidence/b/1/judge.md))\n  - 기대:\n    - [x] y\n")
    expect(["a", "b"].map(name => [handChecked(ticked, name), allChecked(ticked, name)])).toEqual([[false, true], [false, true]])
    expect(tick(ticked, "a", "ego 통과")).toBe(ticked)
    // the person unchecks a box the hook checked: the check runs again.
    const undone = ticked.replace("    - [x] z", "    - [ ] z")
    expect([handChecked(undone, "a"), allChecked(undone, "a")]).toEqual([false, false])
    expect(unchecked(undone)).toEqual(["- [ ] **a**: z"])
  })

  test("while waiting a reviewer's e2e.md moves nothing: integration qa has not run", async ($, on) => {
    const files = filesWith()
    world(on, files, undefined, RUN, host())
    await relay($, ADVANCE)
    await $.agent.spawn(spawnVerifier)
    const own = await $.tool.call(write(QAI, `## 완료 판정 대조\n\n> ${SPEC_LINE}\n\n판정: 통과\n`, VERIFIER))
    expect(context(own)).toContain("integration qa has not run: the user tests by 5-checklist.md, or runs /rein:e2e")
    expect(await status($)).toContain("e2e: wait")
  })

  test("a check needs both 페이지 and 경로", () => {
    const reason = (parseChecks("## e2e 확인\n\n### a\n- 제목: t\n- 구분: 변경\n- 앱: admin\n- 할 일: x\n- 기대: y\n- 저장: 없음\n") as { reason?: string }).reason ?? ""
    expect(reason).toContain("a needs exactly one non-empty line of `- 페이지:`, `- 경로:`")
  })
})

describe("a pass stands while the files its check names are unchanged", () => {
  const SRC = "E:/proj/src/login.ts"
  const VIEW = "E:/proj/src/view.ts"
  const LIST = `${DIR}/5-checklist.md`
  const answer = (text: string) => ({ tool: "mcp__rein__advance", answer: text }) as never
  const hashOf = (text: string) => sha256Text(btoa(String.fromCharCode(...new TextEncoder().encode(text))))
  const FILED = [{ ...CHECKS[0]!, files: [SRC] }, { ...CHECKS[1]!, files: [VIEW] }]
  const record = () => store.get("runs:proj/login-fix") as { stage: string; passed?: { name: string; verdict?: string; files: Record<string, string> }[] }
  const filesNow = (view = "w1"): Record<string, string> => ({ ...filesWith(), [SRC]: "v1", [VIEW]: view })
  // a check's pass from an earlier visit, as the hook kept it.
  const pass = async (k: (typeof FILED)[number], file: string, text: string) => ({
    name: k.name, minutes: 10, spent: 0, todo: k.todo, expect: k.expect, session: space(k.name), observed: "우수회원", verdict: "통과",
    evidence: `agent/evidence/${k.name}/1`, shots: [`agent/evidence/${k.name}/1/round-01-shot-1.png`], ego: { profile: "Profile 1", space: space(k.name), spentMs: 0 }, files: { [file]: await hashOf(text) },
  })
  // the run back in qa after a build retry that left login.ts as it was and
  // left view.ts as `view`; both checks passed before, on w1.
  const retried = async (view: string) => ({
    ...RUN, planFiles: [SRC, VIEW], writes: [SRC, VIEW], checks: FILED, retries: 1,
    sealed: { [SRC]: await hashOf("v1"), [VIEW]: await hashOf(view) },
    passed: [await pass(FILED[0]!, SRC, "v1"), await pass(FILED[1]!, VIEW, "w1")],
  })
  const IMPACT_MD = `${DIR}/agent/impact.md`
  // rein:impact, spawned while work qa waits for it, writes impact.md with
  // these verdicts.
  const judgeImpact = async ($: Engine, verdicts: Record<string, string>) => {
    const { agentId } = (await $.agent.spawn({ tool_use_id: "i", prompt: "judge the impact", description: "impact", subagentType: "rein:impact" } as never)) as { agentId?: string }
    const text = `## 영향 판정\n\n${Object.entries(verdicts).map(([name, v]) => `### ${name}\n- 판정: ${v}\n- 이유: 바뀐 줄이 이 화면에 닿지 않음\n`).join("\n")}`
    return $.tool.call(write(IMPACT_MD, text, agentId))
  }

  test("a check that passes is kept with the seal values of its files; one naming no file rests on every sealed file", async ($, on) => {
    const sealed = { [SRC]: await hashOf("v1"), [VIEW]: await hashOf("w1") }
    const files = filesNow()
    world(on, files, undefined, { ...RUN, planFiles: [SRC, VIEW], checks: [FILED[0], CHECKS[1]], sealed }, host(files))
    await toEgo($)
    await passCheck($, "detail")
    await passCheck($, "mobile")
    expect(record().passed?.map(p => [p.name, p.verdict, p.files])).toEqual([["detail", "통과", { [SRC]: sealed[SRC] }], ["mobile", "통과", sealed]])
  })

  test("a check that fails drops its earlier pass", async ($, on) => {
    const files = filesNow("w2")
    world(on, files, undefined, await retried("w2"), host(files))
    await relay($, ADVANCE)
    await judgeImpact($, { mobile: "영향 있음" })
    await $.tool.call(answer("e2e 실행 (Ego)"))
    await driveCheck($, "mobile", "실패")
    expect(record().passed?.map(p => p.name)).toEqual(["detail"])
  })

  test("back from build, a check whose file changed waits for rein:impact; touched, it runs again, and the other comes checked and says so in ## e2e", async ($, on) => {
    const files = filesNow("w2")
    world(on, files, undefined, await retried("w2"), host(files))
    expect(context(await relay($, ADVANCE))).toContain("files they rest on changed since: mobile. Before the checklist is written, spawn rein:impact")
    expect(files[LIST]).toBeUndefined()
    expect(await status($)).toContain("e2e impact: spawn rein:impact (in the foreground) to judge whether the change since their pass touches mobile")
    expect(await $.tool.call(ADVANCE)).toEqual(refused("wait for rein:impact's judgment. Spawn rein:impact"))
    expect(context(await judgeImpact($, { mobile: "영향 있음" }))).toContain("rein:impact found the change touches every check in question")
    expect(spawned.at(-1)).toMatchObject({ type: "rein:impact", background: false })
    expect(spawned.at(-1)!.prompt).toContain(`### mobile\n- 할 일: ${CHECKS[1]!.todo}\n- 기대: ${CHECKS[1]!.expect}\n- 통과 뒤 바뀐 파일: ${VIEW}`)
    expect(files[LIST]).toContain(`- **detail** ([이전 통과 유지 — 파일 변경 없음](agent/evidence/detail/1/judge.md))\n`)
    expect(files[LIST]).toContain(`  - 할 일: ${CHECKS[0]!.todo}\n  - 기대:\n    - [x] ${CHECKS[0]!.expect}\n`)
    expect(files[LIST]).toContain(`- **mobile**\n  - 할 일: ${CHECKS[1]!.todo}\n`)
    expect(context(await $.tool.call(answer("e2e 실행 (Ego)")))).toContain("with 1 check to run")
    const { agentId } = await spawn($, DRIVER)
    expect(spawned.at(-1)!.prompt).toContain("- App: http://localhost:3000")
    expect(await spawn($, DRIVER)).toEqual(refused("every open ego check already has its driver (mobile)"))
    await $.tool.call(round(agentId!, folderOf("mobile"), "01"))
    await $.tool.call(runRound(agentId!, folderOf("mobile"), "01"))
    const judge = await spawn($, JUDGE)
    const judged = await $.tool.call(write(`${folderOf("mobile")}/judge.md`, judgeMd(["- 우수회원으로 표시: 통과 — round-01-shot-1.png"], "통과"), judge.agentId))
    expect(context(judged)).toContain("Every check passed")
    expect(files[QAI]).toContain(`- 결과: 통과 (이전 통과 유지 — 파일 변경 없음)\n- ego 스페이스: ${space("detail")}\n- 스크린샷: agent/evidence/detail/1/round-01-shot-1.png\n`)
    expect(files[QAI]).toContain(`- 결과: 통과\n- ego 스페이스: ${space("mobile")}\n`)
  })

  test("a check rein:impact finds untouched comes checked and does not run; with none left, straight to the completion check", async ($, on) => {
    const files = filesNow("w2")
    world(on, files, undefined, await retried("w2"), host())
    await relay($, ADVANCE)
    expect(context(await judgeImpact($, { mobile: "영향 없음" }))).toContain("rein:impact found the change does not touch mobile")
    expect(files[LIST]).toBeUndefined()
    expect(ran.filter(x => x.argv[0] === "ego-browser")).toHaveLength(0)
    expect(files[QAI]).toContain("(이전 통과 유지 — 코드가 바뀌었지만 영향 없다고 판정 (agent/impact.md))")
    expect(files[QAI]).toContain("\n판정: 통과\n")
    expect(await status($)).toContain("stage: qa-integration\n")
  })

  test("the diff goes from the copy kept as the check passed to the file now", async ($, on) => {
    const w1 = await hashOf("w1")
    const files = { ...filesNow("w2"), [`${DIR}/agent/sealed/${w1}.txt`]: "w1" }
    world(on, files, undefined, await retried("w2"), host())
    await relay($, ADVANCE)
    expect(ran.some(x => x.argv.join(" ") === `git diff --no-index --no-color -U5 -- ${DIR}/agent/sealed/${w1}.txt ${VIEW}`)).toBe(true)
    expect(files[`${DIR}/agent/impact-diff.md`]).toContain(`## ${VIEW}\n\n통과 당시 버전 ${w1.slice(0, 12)}에서 지금까지 — check: mobile\n\n\`\`\`diff\nabc123\n\`\`\``)
  })

  test("without the copy there is no diff, and rein:impact is told the check is touched", async ($, on) => {
    const files = filesNow("w2")
    world(on, files, undefined, await retried("w2"), host())
    await relay($, ADVANCE)
    expect(files[`${DIR}/agent/impact-diff.md`]).toContain("(통과 당시의 사본이 없어 diff를 만들 수 없음: 이 파일에 걸린 check는 영향 있음)")
  })

  test("rein:impact writes only impact.md", async ($, on) => {
    world(on, filesNow("w2"), undefined, await retried("w2"), host())
    await relay($, ADVANCE)
    const { agentId } = (await $.agent.spawn({ tool_use_id: "i", prompt: "p", description: "impact", subagentType: "rein:impact" } as never)) as { agentId?: string }
    expect(await $.tool.call(write(`${DIR}/5-checklist.md`, "x", agentId))).toEqual(refused("rein:impact writes only"))
  })

  test("rein:impact is refused unless work qa waits for it", async ($, on) => {
    world(on, filesNow(), undefined, await retried("w1"), host())
    expect(await $.agent.spawn({ tool_use_id: "i", prompt: "p", description: "impact", subagentType: "rein:impact" } as never)).toEqual(refused("rein:impact judges only while work qa waits for it"))
  })

  test("a rein:impact that ended without impact.md: advance runs every check in question", async ($, on) => {
    const files = filesNow("w2")
    world(on, files, undefined, await retried("w2"), host())
    await relay($, ADVANCE)
    await $.agent.spawn({ tool_use_id: "i", prompt: "p", description: "impact", subagentType: "rein:impact" } as never)
    expect(context(await $.tool.call(ADVANCE))).toContain("rein:impact ended without writing impact.md, so every check in question runs again")
    expect(files[LIST]).toContain(`- **mobile**\n  - 할 일: ${CHECKS[1]!.todo}\n`)
  })

  test("a carried check runs again when the user unchecks its box", async ($, on) => {
    const files = filesNow("w2")
    world(on, files, undefined, await retried("w2"), host())
    await relay($, ADVANCE)
    await judgeImpact($, { mobile: "영향 있음" })
    files[LIST] = files[LIST]!.replace(`    - [x] ${CHECKS[0]!.expect}`, `    - [ ] ${CHECKS[0]!.expect}`)
    expect(context(await $.tool.call(answer("e2e 실행 (Ego)")))).toContain("with 2 checks to run")
  })

  test("impact.md: a check with no verdict line is touched", () => {
    expect(parseImpact("## 영향 판정\n\n### a\n- 판정: 영향 없음\n- 이유: 다른 탭\n\n### b\n- 판정: 모름\n", ["a", "b", "c"])).toEqual({
      a: { affected: false, why: "다른 탭" },
      b: { affected: true, why: "판정 없음 — impact.md에 이 check의 `- 판정:` 줄이 없음" },
      c: { affected: true, why: "판정 없음 — impact.md에 이 check의 `- 판정:` 줄이 없음" },
    })
  })

  test("a seal keeps a copy of each sealed file by its seal value", async ($, on) => {
    const files: Record<string, string> = { ...filesNow(), "E:/proj/.git/HEAD": "" }
    world(on, files, undefined, { ...(await retried("w1")), stage: "review" }, host())
    await $.tool.call({ tool: "mcp__rein__goto", stage: "qa" } as never)
    expect(files[`${DIR}/agent/sealed/${await hashOf("v1")}.txt`]).toBe("v1")
    expect(files[`${DIR}/agent/sealed/${await hashOf("w1")}.txt`]).toBe("w1")
  })

  test("with every check's files unchanged nothing runs: no checklist, no browser, straight to the completion check", async ($, on) => {
    const files = filesNow()
    world(on, files, undefined, await retried("w1"), host())
    const r = await relay($, ADVANCE)
    expect(context(r)).toContain("every check already passed, in this visit or in an earlier one with none of its files changed since")
    expect(files[LIST]).toBeUndefined()
    expect(ran.filter(x => x.argv[0] === "ego-browser")).toHaveLength(0)
    expect(files[QAI]).toContain("\n판정: 통과\n")
    expect(await status($)).toContain("stage: qa-integration\n")
  })

  test("build로 보냄 on a failed check keeps the passes for the next visit", async ($, on) => {
    const sealed = { [SRC]: await hashOf("v1"), [VIEW]: await hashOf("w1") }
    const files = filesNow()
    world(on, files, () => "build로 보냄", { ...RUN, planFiles: [SRC, VIEW], checks: FILED, sealed }, host(files))
    await toEgo($)
    await passCheck($, "detail")
    await driveCheck($, "mobile", "실패")
    await relay($, ADVANCE)
    expect(record()).toMatchObject({ stage: "build", retries: 0 })
    expect(record().passed?.map(p => p.name)).toEqual(["detail"])
  })

  test("a config whose e2e changed in qa keeps the passes", async ($, on) => {
    const files = filesNow()
    world(on, files, undefined, await retried("w1"), host())
    files["E:/proj/.rein/config.json"] = config({ ...E2E, timeout: 20 })
    await relay($, ADVANCE)
    expect(record().passed?.map(p => p.name)).toEqual(["detail", "mobile"])
  })

  test("a design goto takes again drops the pass of a check it changed", async ($, on) => {
    const PLAN = PLAN_FILE
    const V1 = `## 접근 방법\n\na\n\n## 상세 설계\n\n### src/login.ts\n- 고친다\n- 테스트: tests/login.test.ts\n\n### tests/login.test.ts\n- 본다\n- 테스트: tests/login.test.ts\n\n## e2e 확인\n\n### detail\n- 제목: t\n- 구분: 변경\n- 앱: admin\n- 페이지: 회원상세\n- 경로: 회원 > 회원관리 > 회원상세\n- 할 일: /member/detail에서 본다\n- 기대: 우수회원\n- 저장: 없음\n${COVER}`
    world(on, { ...filesNow(), "E:/proj/.git/HEAD": "", [PLAN]: V1 }, undefined, { ...(await retried("w1")), stage: "review", frozen: { spec: SPEC_TEXT, plan: V1 } }, host())
    await $.tool.call({ tool: "Write", file_path: PLAN, content: V1.replace("에서 본다", "에서 펼치고 본다") } as never)
    expect(record()).toMatchObject({ stage: "review" })
    expect(record().passed).toHaveLength(2)
    await $.tool.call({ tool: "mcp__rein__goto", stage: "qa" } as never)
    expect(record()).toMatchObject({ stage: "qa" })
    expect(record().passed).toBeUndefined()
  })

  // agent/plan.md whose detail check is FILED[0] as it was; `approach` is its 접근 방법.
  const PLAN = PLAN_FILE
  const planWith = (approach: string) => {
    const k = FILED[0]!
    return `## 접근 방법\n\n${approach}\n\n## 상세 설계\n\n### src/login.ts\n- 고친다\n- 테스트: tests/login.test.ts\n\n### tests/login.test.ts\n- 본다\n- 테스트: tests/login.test.ts\n\n## e2e 확인\n\n### ${k.name}\n- 제목: t\n- 구분: 변경\n- 앱: ${k.app}\n- 페이지: ${k.page}\n- 경로: ${k.route}\n- 할 일: ${k.todo}\n- 기대: ${k.expect}\n- 저장: 없음\n- 파일: src/login.ts\n${COVER}`
  }
  // the run in review on planWith("a").
  const reviewed = async () => ({ ...(await retried("w1")), stage: "review", frozen: { spec: SPEC_TEXT, plan: planWith("a") } })
  // agent/plan.md rewritten with another 접근 방법, and goto takes it.
  const redesign = async ($: Engine) => {
    await $.tool.call({ tool: "Write", file_path: PLAN, content: planWith("b") } as never)
    await $.tool.call({ tool: "mcp__rein__goto", stage: "qa" } as never)
    expect(record()).toMatchObject({ stage: "qa" })
  }

  test("a design goto takes again keeps the pass of a check it gives as it was", async ($, on) => {
    world(on, { ...filesNow(), "E:/proj/.git/HEAD": "", [PLAN]: planWith("a") }, undefined, await reviewed(), host())
    await redesign($)
    expect(record().passed?.map(p => p.name)).toEqual(["detail"])
  })

  const CFG = "E:/proj/.rein/config.json"

  test("a design goto takes again with the config's e2e changed keeps the pass of a check it gives as it was", async ($, on) => {
    const files = { ...filesNow(), "E:/proj/.git/HEAD": "", [PLAN]: planWith("a"), [CFG]: config({ ...E2E, timeout: 20 }) }
    world(on, files, undefined, await reviewed(), host())
    await redesign($)
    expect(record().passed?.map(p => p.name)).toEqual(["detail"])
  })

  // a to-be screen of 1-mockup.html and its `## 배치 대조` item; its ego
  // check passed before, resting on every sealed file.
  const OTHER = "E:/proj/src/other.ts"
  const LAYOUT = { anchor: "order0101", page: "주문 등록", route: "주문 > 주문관리 > 주문 등록", look: "검색 영역 아래 탭 2개" }
  const MOCKUP = '<section class="screen" id="order0101"><h2>주문 등록</h2><div class="compare"><div class="before">지금</div><div class="after">탭</div></div></section>'
  const LAID = (look = LAYOUT.look) => `\n## 배치 대조\n\n### ${LAYOUT.anchor}\n- 페이지: ${LAYOUT.page}\n- 경로: ${LAYOUT.route}\n- 볼 곳: ${look}\n`
  const layoutPass = (files: Record<string, string>) => ({
    name: "배치-order0101", minutes: 10, spent: 0, todo: "x", expect: "y", verdict: "통과", evidence: "agent/evidence/배치-order0101/1",
    ego: { profile: "p1", space: "s", spentMs: 0 }, files,
  })

  test("back from build, a layout check whose screen the change does not reach comes checked and does not run", async ($, on) => {
    const files: Record<string, string> = { ...filesNow(), [OTHER]: "o2", [`${DIR}/1-mockup.html`]: MOCKUP }
    const before = await retried("w1")
    const was = { ...before.sealed, [OTHER]: await hashOf("o1") }
    world(on, files, undefined, { ...before, planFiles: [SRC, VIEW, OTHER], writes: [SRC, VIEW, OTHER], layouts: [LAYOUT], sealed: { ...before.sealed, [OTHER]: await hashOf("o2") }, passed: [...before.passed, layoutPass(was)] }, host())
    expect(context(await relay($, ADVANCE))).toContain("files they rest on changed since: 배치-order0101.")
    expect(context(await judgeImpact($, { "배치-order0101": "영향 없음" }))).toContain("rein:impact found the change does not touch 배치-order0101")
    expect(spawned.at(-1)!.prompt).toContain(`### 배치-order0101\n- 페이지: ${LAYOUT.page}\n- 볼 곳: ${LAYOUT.look}\n- 통과 뒤 바뀐 파일: ${OTHER}`)
    expect(spawned.at(-1)!.prompt).toContain("For a `배치-` check, 영향 있음 when a changed line reaches the markup, styles or script of that screen.")
    expect(files[LIST]).toMatch(/- \[x\] \*\*배치 order0101\*\*.*\(\[이전 통과 유지 — 코드가 바뀌었지만 영향 없다고 판정 \(agent\/impact\.md\)\]/)
    expect(files[`${DIR}/agent/trace.jsonl`]).toContain(`"kept":["detail","mobile","배치-order0101"]`)
    expect(ran.filter(x => x.argv[0] === "ego-browser")).toHaveLength(0)
  })

  test("a design goto takes again keeps the pass of a layout check whose item and spec are as they were", async ($, on) => {
    const run = await reviewed()
    world(on, { ...filesNow(), "E:/proj/.git/HEAD": "", [PLAN]: planWith("a") + LAID(), [`${DIR}/1-mockup.html`]: MOCKUP }, undefined, { ...run, layouts: [LAYOUT], frozen: { ...run.frozen, plan: planWith("a") + LAID(), planSpec: SPEC_TEXT }, passed: [...run.passed, layoutPass(run.sealed)] }, host())
    await $.tool.call({ tool: "Write", file_path: PLAN, content: planWith("b") + LAID() } as never)
    await $.tool.call({ tool: "mcp__rein__goto", stage: "qa" } as never)
    expect(record()).toMatchObject({ stage: "qa" })
    expect(record().passed?.map(p => p.name)).toEqual(["detail", "배치-order0101"])
  })

  test("a design goto takes again drops the pass of a layout check whose item changed", async ($, on) => {
    const run = await reviewed()
    world(on, { ...filesNow(), "E:/proj/.git/HEAD": "", [PLAN]: planWith("a") + LAID(), [`${DIR}/1-mockup.html`]: MOCKUP }, undefined, { ...run, layouts: [LAYOUT], frozen: { ...run.frozen, plan: planWith("a") + LAID(), planSpec: SPEC_TEXT }, passed: [...run.passed, layoutPass(run.sealed)] }, host())
    await $.tool.call({ tool: "Write", file_path: PLAN, content: planWith("b") + LAID("검색 영역 아래 탭 3개") } as never)
    await $.tool.call({ tool: "mcp__rein__goto", stage: "qa" } as never)
    expect(record()).toMatchObject({ stage: "qa" })
    expect(record().passed?.map(p => p.name)).toEqual(["detail"])
  })
})

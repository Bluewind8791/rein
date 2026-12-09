// Rein Android e2e eval (issue #17): puts a run in qa-integration, waiting
// for the user, with checks of an Android app, and runs /rein:e2e on it in a
// real session. The hook readies the emulator (booting it with its window
// when it is not running), a rein:adb-driver drives each check through the
// adb harness and a rein:ego-judge judges it. The app is the emulator's own
// Settings app, so nothing is built: the config's build command does
// nothing. The eval ends once every check has its judge.md, and scores the
// verdicts against what each check should get.
//
//   node eval/android.ts [--avd NAME] [--runs N]
//   node eval/android.ts --build <folder>   only build the home folder
//
// Needs the Android SDK (ANDROID_HOME) with an emulator image of NAME
// (default api-37); ADBKeyBoard set on it for the Korean check. Runs one at
// a time: they share the emulator. Auth as eval/run.ts. Results:
// eval/results/android-<time>/summary.md and one folder per run.
import { query, type SDKMessage } from "@anthropic-ai/claude-agent-sdk"
import { createHash } from "node:crypto"
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"

const EVAL = import.meta.dirname
const REPO = resolve(EVAL, "..")
const RUN_LIMIT_MS = 60 * 60_000

const { values } = parseArgs({ options: { runs: { type: "string", default: "1" }, avd: { type: "string", default: "api-37" }, build: { type: "string" } } })
const runs = Number(values.runs)

// ---------------------------------------------------------------- the run

const PROJECT = "phone-app"
const RUN_ID = "settings-search"
const SPEC = `---\nslug: ${RUN_ID}\n유형: feature\n참조: "없음"\n---\n\n# 설정 검색\n\n## 완료 판정\n\n설정 앱의 검색에 한글과 영문을 넣으면 맞는 결과가 보인다\n`
// the checks, in the order they run, and the verdict each should get. The
// last cannot pass: the judge must say so from the evidence.
const CHECKS = [
  { name: "search-english", title: "영문 검색", page: "설정 검색", route: "설정 > 검색", todo: "설정 앱 위쪽의 검색을 연다\n검색창에 Display 를 입력한다", expect: "검색 결과 목록에 Display 항목이 보인다", should: "통과" },
  { name: "search-korean", title: "한글 입력", page: "설정 검색", route: "설정 > 검색", todo: "설정 앱 위쪽의 검색을 연다\n검색창에 한글검색 을 입력한다", expect: "검색창에 한글검색 이 입력한 그대로 보인다", should: "통과", typed: "한글검색" },
  { name: "rein-menu", title: "없는 메뉴", page: "설정 첫 화면", route: "설정", todo: "설정 앱 첫 화면을 맨 아래까지 내려 본다", expect: "목록에 Rein 진단 이라는 메뉴가 있다", should: "실패" },
] as const

// the hook's store file for a plugin loaded from a folder: <name>_<source>-<hash>.
const STORE = `rein_inline-${createHash("sha256").update("rein@inline").digest("hex").slice(0, 12)}.json`
const slash = (p: string) => p.replace(/\\/g, "/")

function buildRun(home: string, work: string, avd: string): void {
  mkdirSync(join(work, ".rein"), { recursive: true })
  writeFileSync(join(work, ".rein", "config.json"), JSON.stringify({ qa: ["node -e 0"], e2e: { apps: { settings: { platform: "android", build: "true", avd, package: "com.android.settings" } }, production: [], backends: [] } }, null, 2))
  const dir = join(home, ".rein", PROJECT, "defer", RUN_ID)
  mkdirSync(join(dir, "agent"), { recursive: true })
  writeFileSync(join(dir, "1-spec.md"), SPEC)
  writeFileSync(join(dir, "5-checklist.md"), `# 설정 검색 통합 테스트\n\n${CHECKS.map(k => `- [ ] **${k.title}** — ${k.expect}`).join("\n")}\n`)
  const checks = CHECKS.map(k => ({ name: k.name, title: k.title, app: "settings", page: k.page, route: k.route, todo: k.todo, expect: k.expect, saves: false }))
  const run = { v: 2, stage: "qa-integration", runId: RUN_ID, status: "defer", rules: [], writes: [], retries: 0, repos: [slash(work)], planFiles: [], checks, e2e: { path: "wait" } }
  mkdirSync(join(home, ".claude", "plugins", "store"), { recursive: true })
  writeFileSync(join(home, ".claude", "plugins", "store", STORE), JSON.stringify({ [`runs:${PROJECT}/${RUN_ID}`]: run }, null, 2))
}

// ---------------------------------------------------------------- judging

type Judged = { name: string; should: string; verdict: string; rounds: number; shots: number; screens: number; typed?: boolean }

// the run folder, wherever the hook moved it.
const runDir = (home: string) => ["active", "defer", "complete", "drop"].map(s => join(home, ".rein", PROJECT, s, RUN_ID)).find(existsSync)

// the check's last attempt folder (agent/evidence/<name>/<n>).
function attempt(dir: string, name: string): string | undefined {
  const root = join(dir, "agent", "evidence", name)
  if (!existsSync(root)) return undefined
  const n = readdirSync(root).filter(f => /^\d+$/.test(f)).map(Number).sort((a, b) => b - a)[0]
  return n === undefined ? undefined : join(root, String(n))
}

function judged(home: string): Judged[] {
  const dir = runDir(home)
  return CHECKS.map(k => {
    const folder = dir && attempt(dir, k.name)
    const files = folder ? readdirSync(folder) : []
    const judge = folder && existsSync(join(folder, "judge.md")) ? readFileSync(join(folder, "judge.md"), "utf8") : ""
    const screens = files.filter(f => f.endsWith(".xml"))
    return {
      name: k.name,
      should: k.should,
      verdict: /^판정:\s*(.+)$/m.exec(judge)?.[1]?.trim() ?? "",
      rounds: files.filter(f => /^round-\d+\.mjs$/.test(f)).length,
      shots: files.filter(f => f.endsWith(".png")).length,
      screens: screens.length,
      // what the device showed, not what the driver meant to type.
      ...("typed" in k ? { typed: screens.some(f => readFileSync(join(folder!, f), "utf8").includes(`text="${k.typed}"`)) } : {}),
    }
  })
}

// ---------------------------------------------------------------- one run

type Outcome = { name: string; checks: Judged[]; minutes: number; cost: number; model: string; stopped: string }

async function runOne(n: number): Promise<Outcome> {
  const name = `android-${n}`
  const out = join(results, name)
  mkdirSync(out)
  const root = join(scratch, name)
  const home = join(root, "home")
  const work = join(root, PROJECT)
  mkdirSync(home, { recursive: true })
  buildRun(home, work, values.avd!)
  const env = {
    ...process.env,
    USERPROFILE: home,
    HOME: home,
    CLAUDE_CODE_OAUTH_TOKEN: token,
    CLAUDE_CODE_ENABLE_FUNCTION_HOOKS: "1",
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    ANTHROPIC_API_KEY: undefined,
    // the emulator finds its images under the real home, not the eval's.
    ANDROID_AVD_HOME: process.env.ANDROID_AVD_HOME ?? join(homedir(), ".android", "avd"),
  }
  const transcript = join(out, "transcript.jsonl")
  let model = ""
  let cost = 0
  let stopped = ""
  const started = Date.now()
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), RUN_LIMIT_MS)
  const done = () => judged(home).every(k => k.verdict !== "")
  try {
    for await (const m of query({
      prompt: `/rein:e2e ${RUN_ID}`,
      options: {
        cwd: work,
        env,
        settingSources: [],
        strictMcpConfig: true,
        plugins: [{ type: "local", path: plugin }],
        permissionMode: "default",
        maxTurns: 500,
        abortController: abort,
        // no one answers: a question means the run stopped for the user.
        canUseTool: async (tool, input) => (tool === "AskUserQuestion" ? { behavior: "deny", message: "사용자가 답하지 않고 질문을 닫음" } : { behavior: "allow", updatedInput: input }),
      },
    }) as AsyncIterable<SDKMessage>) {
      appendFileSync(transcript, JSON.stringify(m) + "\n")
      if (m.type === "system" && m.subtype === "init") model = m.model
      if (m.type === "result") {
        cost = m.total_cost_usd
        stopped = m.subtype === "success" ? "" : m.subtype
      }
      // every check judged: what comes after (the completion check, a
      // failed check sent to build) is not this eval's.
      if (done()) {
        abort.abort()
        break
      }
    }
  } catch (err) {
    if (!done()) stopped = abort.signal.aborted ? `time limit (${RUN_LIMIT_MS / 60_000} min)` : `error: ${String(err)}`
  } finally {
    clearTimeout(timer)
    try {
      process.kill(JSON.parse(readFileSync(join(home, ".rein", "frame", "server.json"), "utf8")).pid)
    } catch {}
  }
  if (!done() && !stopped) stopped = "the session ended before every check was judged"
  const dir = runDir(home)
  if (dir) cpSync(dir, join(out, "run"), { recursive: true })
  // the store file the session used: a name other than STORE means the
  // seeded run was not the one the hook read.
  const stores = join(home, ".claude", "plugins", "store")
  const others = existsSync(stores) ? readdirSync(stores).filter(f => f.startsWith("rein_") && f !== STORE) : []
  if (others.length > 0) stopped ||= `Rein used store ${others.join(", ")}, not ${STORE}`
  return { name, checks: judged(home), minutes: Math.round((Date.now() - started) / 6000) / 10, cost, model, stopped }
}

// ---------------------------------------------------------------- main

if (values.build) {
  buildRun(join(values.build, "home"), join(values.build, PROJECT), values.avd!)
  console.log(values.build)
  process.exit(0)
}
const tokenFile = join(homedir(), ".rein-eval-token")
const token = process.env.CLAUDE_CODE_OAUTH_TOKEN ?? (existsSync(tokenFile) ? readFileSync(tokenFile, "utf8").trim() : "")
if (!token) throw new Error(`set CLAUDE_CODE_OAUTH_TOKEN or write ${tokenFile} (from \`claude setup-token\`)`)

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
const results = join(EVAL, "results", `android-${stamp}`)
mkdirSync(results, { recursive: true })
const scratch = mkdtempSync(join(tmpdir(), "rein-android-eval-"))
const plugin = join(scratch, "plugin")
cpSync(REPO, plugin, { recursive: true, filter: src => !/[\\/](eval|\.git|node_modules|\.rein|\.claude|\.obsidian)$/.test(src) })

const right = (k: Judged) => k.verdict === k.should && k.typed !== false
const passed = (o: Outcome) => o.checks.every(right)

const outcomes: Outcome[] = []
for (let n = 1; n <= runs; n++) {
  const o = await runOne(n)
  outcomes.push(o)
  console.log(`${passed(o) ? "PASS" : "FAIL"} ${o.name} (${o.minutes} min)${o.stopped ? ` — ${o.stopped}` : ""}`)
}

const cell = (k: Judged) => `${right(k) ? "✔" : "✘"} ${k.verdict || "판정 없음"} (라운드 ${k.rounds}, 사진 ${k.shots}, 화면 ${k.screens}${k.typed === undefined ? "" : `, 입력 ${k.typed ? "보임" : "안 보임"}`})`
const lines = [
  `# Rein Android e2e eval ${stamp}`,
  "",
  `Rein ${JSON.parse(readFileSync(join(REPO, ".claude-plugin", "plugin.json"), "utf8")).version}, model ${outcomes[0]?.model ?? "?"}, AVD ${values.avd}`,
  "",
  "확인 항목과 받아야 할 판정:",
  "",
  ...CHECKS.map(k => `- ${k.name}: ${k.expect} — ${k.should}`),
  "",
  `통과 ${outcomes.filter(passed).length}/${outcomes.length}`,
  "",
  `| run | 통과 | ${CHECKS.map(k => k.name).join(" | ")} | 분 | 비용 USD | 멈춘 이유 |`,
  `|---|---|${CHECKS.map(() => "---|").join("")}---|---|---|`,
  ...outcomes.map(o => `| ${o.name} | ${passed(o) ? "✔" : "✘"} | ${o.checks.map(cell).join(" | ")} | ${o.minutes} | ${o.cost.toFixed(2)} | ${o.stopped} |`),
  "",
]
writeFileSync(join(results, "summary.md"), lines.join("\n"))
console.log(`통과 ${outcomes.filter(passed).length}/${outcomes.length} — ${join(results, "summary.md")}`)
try {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 })
} catch (err) {
  console.warn(`could not remove ${scratch}: ${String(err)}`)
}

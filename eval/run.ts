// Rein eval runner (issue #6): runs each case's request through
// /rein:autopilot on a fresh copy of the fixture app, with a user simulator
// answering the spec's questions, then judges the run by its trace and by
// the case's hidden acceptance test. A case with followup.json runs through
// /rein:spec instead, the runner standing in for the user where the run
// waits: at the first wait after approval (integration qa's, or else the
// commit's, answered 취소) it adds the file's record to apply in the frame
// and types /rein:followup (issue #20).
//
//   node eval/run.ts [case ...] [--runs N] [--parallel N]
//
// Auth: CLAUDE_CODE_OAUTH_TOKEN, else ~/.rein-eval-token (from `claude setup-token`).
// Results: eval/results/<time>/summary.md and one folder per run.
import { query, type SDKMessage } from "@anthropic-ai/claude-agent-sdk"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, appendFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import { spawnSync } from "node:child_process"
import { parseArgs } from "node:util"

const EVAL = import.meta.dirname
const REPO = resolve(EVAL, "..")
const SIMULATOR = "claude-haiku-5-5"
const RUN_LIMIT_MS = 120 * 60_000

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { runs: { type: "string", default: "3" }, parallel: { type: "string", default: "3" } },
})
const runs = Number(values.runs)
const parallel = Number(values.parallel)
const allCases = readdirSync(join(EVAL, "cases"))
const cases = positionals.length > 0 ? positionals : allCases
for (const c of cases) if (!allCases.includes(c)) throw new Error(`no case ${c}; cases: ${allCases.join(", ")}`)

const tokenFile = join(homedir(), ".rein-eval-token")
const token = process.env.CLAUDE_CODE_OAUTH_TOKEN ?? (existsSync(tokenFile) ? readFileSync(tokenFile, "utf8").trim() : "")
if (!token) throw new Error(`set CLAUDE_CODE_OAUTH_TOKEN or write ${tokenFile} (from \`claude setup-token\`)`)

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
const results = join(EVAL, "results", stamp)
mkdirSync(results, { recursive: true })
const scratch = mkdtempSync(join(tmpdir(), "rein-eval-"))

// The plugin as the session loads it: the repository without eval/, so the
// model has no way to the hidden acceptance tests.
const plugin = join(scratch, "plugin")
cpSync(REPO, plugin, { recursive: true, filter: src => !/[\\/](eval|\.git|node_modules|\.rein|\.claude|\.obsidian)$/.test(src) })

const git = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8" })

type Outcome = {
  name: string
  closed: boolean // the run folder is in complete/ and the trace has land → closed
  halts: number // not counting the layout waits the runner answered
  layouts: number // layout waits the runner answered for the person
  errors: number
  commits: number // commits on top of the fixture's own
  accept: boolean
  questions: number
  outside: number // questions the intent document did not cover
  minutes: number
  cost: number
  model: string
  stopped: string // why the session ended, when it was not a closed run
  followup?: string // a followup case: the record's status at the end, or why it was never added
  respec?: boolean // a followup case: the spec waited for /rein:build again after the record
}

const envFor = (home: string): Record<string, string | undefined> => ({
  ...process.env,
  USERPROFILE: home,
  HOME: home,
  CLAUDE_CODE_OAUTH_TOKEN: token,
  CLAUDE_CODE_ENABLE_FUNCTION_HOOKS: "1",
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  ANTHROPIC_API_KEY: undefined,
})

type Question = { question: string; header?: string; options?: { label: string; description?: string }[]; multiSelect?: boolean }

// The user simulator: answers one AskUserQuestion call from the case's intent
// document, or "나중에 정하자" for what the document does not settle.
async function simulate(intent: string, questions: Question[], env: Record<string, string | undefined>, cwd: string, log: string) {
  const prompt = [
    "너는 소프트웨어 작업을 요청한 사람이다. 개발 도구가 너에게 질문했다. 아래 「진짜 의도」 문서만 근거로 답한다.",
    "",
    "규칙:",
    "- 문서가 답을 정하면, 그 답에 맞는 선택지의 label을 그대로 쓴다. 맞는 선택지가 없으면 문서에 맞게 짧은 문장으로 답한다.",
    "- 문서가 정하지 않은 것이면 정확히 「나중에 정하자」로 답하고 inIntent를 false로 둔다. 지어내지 않는다.",
    "- 질문이 요청 내용을 확인하는 것이면(예: 결과물 목록이 맞는지) 문서에 비추어 답한다.",
    "",
    "## 진짜 의도",
    intent,
    "",
    "## 질문 (JSON)",
    JSON.stringify(questions, null, 2),
    "",
    '질문마다 하나씩, 같은 순서로 JSON 배열만 출력한다: [{"answer": "<label 또는 문장>", "inIntent": true}]',
  ].join("\n")
  let text = ""
  for await (const m of query({ prompt, options: { model: SIMULATOR, tools: [], maxTurns: 1, settingSources: [], strictMcpConfig: true, env, cwd } })) {
    if (m.type === "result" && m.subtype === "success") text = m.result
  }
  let parsed: { answer: string; inIntent: boolean }[]
  try {
    parsed = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1))
  } catch {
    parsed = questions.map(() => ({ answer: "나중에 정하자", inIntent: false }))
  }
  appendFileSync(log, JSON.stringify({ questions, simulator: text, answers: parsed }) + "\n")
  return questions.map((q, i) => ({ q, answer: parsed[i]?.answer ?? "나중에 정하자", inIntent: parsed[i]?.inIntent ?? false }))
}

function readTrace(dir: string): Record<string, unknown>[] {
  const path = join(dir, "agent", "trace.jsonl")
  return existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l) as Record<string, unknown>) : []
}

// the run's last halt is `layout-unchecked` and nothing moved it since.
function waitsForLayout(trace: Record<string, unknown>[]): boolean {
  const at = trace.findLastIndex(e => e.ev === "halt")
  return at >= 0 && (trace[at]!.halt as { rule?: string } | undefined)?.rule === "layout-unchecked" && !trace.slice(at + 1).some(e => e.ev === "stage" || e.ev === "release")
}

// agent/frame.json: the run's stage and whether it waits for the user (ask)
function readFrame(dir: string): { stage?: string; state?: string } | undefined {
  try {
    return JSON.parse(readFileSync(join(dir, "agent", "frame.json"), "utf8")) as { stage?: string; state?: string }
  } catch {
    return undefined
  }
}

// a record to apply, added as the user adds it in the frame: through the
// frame server the hook started for this home
async function addRecord(home: string, dir: string, fu: { body: string }): Promise<void> {
  const server = JSON.parse(readFileSync(join(home, ".rein", "frame", "server.json"), "utf8")) as { port: number }
  const [state, project] = [basename(join(dir, "..")), basename(join(dir, "..", ".."))]
  const res = await fetch(`http://127.0.0.1:${server.port}/api/followup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ project, state, runId: basename(dir), op: "add", kind: "apply", ...fu }),
  })
  if (!res.ok) throw new Error(`the frame server refused the record: ${res.status} ${await res.text()}`)
}

function recordOf(dir: string, body: string): { kind: string; status?: string } | undefined {
  try {
    const j = JSON.parse(readFileSync(join(dir, "followup", "records.json"), "utf8")) as { records: { body: string; kind: string; status?: string }[] }
    return j.records.find(r => r.body === body)
  } catch {
    return undefined
  }
}

function findRun(home: string): { state: string; dir: string } | undefined {
  const rein = join(home, ".rein")
  if (!existsSync(rein)) return
  for (const project of readdirSync(rein)) {
    for (const state of ["complete", "active", "defer", "drop"]) {
      const at = join(rein, project, state)
      if (!existsSync(at)) continue
      const [runId] = readdirSync(at)
      if (runId) return { state, dir: join(at, runId) }
    }
  }
}

async function runOne(caseName: string, n: number): Promise<Outcome> {
  const name = `${caseName}-${n}`
  const out = join(results, name)
  mkdirSync(out)
  const root = join(scratch, name)
  const home = join(root, "home")
  const work = join(root, "shop-admin")
  // Chrome, which renders the mockup for its checks, does not start in a home without this folder.
  mkdirSync(join(home, "AppData", "Local"), { recursive: true })
  cpSync(join(EVAL, "fixture"), work, { recursive: true })
  git(work, "init", "-q")
  git(work, "config", "user.name", "Rein Eval")
  git(work, "config", "user.email", "eval@example.com")
  git(work, "add", "-A")
  git(work, "commit", "-q", "-m", "fixture")

  const dir = join(EVAL, "cases", caseName)
  const fuFile = join(dir, "followup.json")
  const fu = existsSync(fuFile) ? (JSON.parse(readFileSync(fuFile, "utf8")) as { body: string }) : undefined
  const request = readFileSync(join(dir, "request.md"), "utf8").trim()
  const intent = readFileSync(join(dir, "intent.md"), "utf8")
  const env = envFor(home)
  const transcript = join(out, "transcript.jsonl")
  const simLog = join(out, "simulator.jsonl")
  let questions = 0
  let outside = 0
  let model = ""
  let cost = 0
  let stopped = ""
  const started = Date.now()
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), RUN_LIMIT_MS)

  let session: string | undefined
  // a followup case: the record is added at the first wait after approval,
  // integration qa's or else the commit's (answered 취소, then /rein:followup)
  let added = false
  let cancelled = false
  const drive = async (prompt: string) => {
    for await (const m of query({
      prompt,
      options: {
        cwd: work,
        env,
        settingSources: [],
        strictMcpConfig: true,
        plugins: [{ type: "local", path: plugin }],
        permissionMode: "default",
        maxTurns: 1000,
        abortController: abort,
        ...(session ? { resume: session } : {}),
        canUseTool: async (tool, input) => {
          if (tool !== "AskUserQuestion") return { behavior: "allow", updatedInput: input }
          const qs = (input.questions ?? []) as Question[]
          // the commit a run that is not autopilot asks about: the runner approves it
          if (qs.length > 0 && qs.every(q => q.options?.some(o => o.label === "커밋"))) {
            const run = fu && !added ? findRun(home) : undefined
            if (run) {
              await addRecord(home, run.dir, fu!)
              added = cancelled = true
            }
            const answer = run ? "취소" : "커밋"
            appendFileSync(simLog, JSON.stringify({ questions: qs, runner: answer }) + "\n")
            return { behavior: "allow", updatedInput: { ...input, answers: Object.fromEntries(qs.map(q => [q.question, answer])) } }
          }
          const answered = await simulate(intent, qs, env, root, simLog)
          questions += answered.length
          outside += answered.filter(a => !a.inIntent).length
          return { behavior: "allow", updatedInput: { ...input, answers: Object.fromEntries(answered.map(a => [a.q.question, a.answer])) } }
        },
      },
    }) as AsyncIterable<SDKMessage>) {
      appendFileSync(transcript, JSON.stringify(m) + "\n")
      if (m.type === "system" && m.subtype === "init") {
        model = m.model
        session = m.session_id
      }
      if (m.type === "result") {
        cost = m.total_cost_usd
        stopped = m.subtype === "success" ? m.result.slice(-300) : m.subtype
      }
    }
  }

  // The layout comparison only a person makes (`layout-unchecked`): the
  // runner stands in for them, checks the layout boxes of 5-checklist.md and
  // types /rein:land, as the run tells them to. Whether the layout really
  // matches is not what the eval judges.
  let layouts = 0
  let followup: string | undefined
  let respec: boolean | undefined
  try {
    if (fu) {
      followup = "기록 넣을 때가 오지 않음"
      respec = false
      await drive(`/rein:spec ${request}`)
      // the runner types what the run waits for, a few times at most
      for (let turn = 0; turn < 8; turn++) {
        const run = findRun(home)
        if (run?.state !== "active") break
        const frame = readFrame(run.dir)
        if (cancelled) {
          cancelled = false
          await drive(`/rein:followup ${basename(run.dir)}`)
        } else if (frame?.stage === "spec" && frame.state === "ask") {
          if (added) respec = true
          await drive(`/rein:build ${basename(run.dir)}`)
        } else if (frame?.stage === "qa-integration" && (frame.state === "ask" || waitsForLayout(readTrace(run.dir))) && !added) {
          await addRecord(home, run.dir, fu)
          added = true
          await drive(`/rein:followup ${basename(run.dir)}`)
        } else if (frame?.stage === "qa-integration" && (frame.state === "ask" || waitsForLayout(readTrace(run.dir)))) {
          const list = join(run.dir, "5-checklist.md")
          if (existsSync(list)) writeFileSync(list, readFileSync(list, "utf8").replace(/^(\s*- )\[ \]/gm, "$1[x]"))
          if (waitsForLayout(readTrace(run.dir))) layouts++
          await drive(`/rein:land ${basename(run.dir)}`)
        } else break
      }
      const run = findRun(home)
      const rec = run && recordOf(run.dir, fu.body)
      if (rec) followup = rec.status ?? rec.kind
    } else {
      await drive(`/rein:autopilot ${request}`)
      for (let run = findRun(home); run?.state === "active" && waitsForLayout(readTrace(run.dir)) && layouts < 3; run = findRun(home)) {
        const list = join(run.dir, "5-checklist.md")
        if (existsSync(list)) writeFileSync(list, readFileSync(list, "utf8").replace(/^(\s*- )\[ \](\s*\*\*배치 )/gm, "$1[x]$2"))
        layouts++
        await drive("/rein:land")
      }
    }
  } catch (err) {
    stopped = abort.signal.aborted ? `time limit (${RUN_LIMIT_MS / 60_000} min)` : `error: ${String(err)}`
  } finally {
    clearTimeout(timer)
    // Rein's frame server for this home outlives the session (it idles out
    // after 30 minutes) and holds the run's folders until then.
    try {
      process.kill(JSON.parse(readFileSync(join(home, ".rein", "frame", "server.json"), "utf8")).pid)
    } catch {}
  }

  const run = findRun(home)
  const trace = run ? readTrace(run.dir) : []
  if (run) cpSync(run.dir, join(out, "run"), { recursive: true })
  const closed = run?.state === "complete" && trace.some(e => e.ev === "stage" && e.from === "land" && e.to === null)
  const halts = trace.filter(e => e.ev === "halt" && (e.halt as { rule?: string } | undefined)?.rule !== "layout-unchecked").length
  const errors = trace.filter(e => e.ev === "error").length
  const commits = Number(git(work, "rev-list", "--count", "HEAD").stdout.trim() || "1") - 1

  // The hidden acceptance test, on the main tree as land left it.
  cpSync(join(dir, "accept.test.js"), join(work, "accept.test.js"))
  const accepted = spawnSync("node", ["--test", "accept.test.js"], { cwd: work, encoding: "utf8" })
  writeFileSync(join(out, "accept.txt"), accepted.stdout + accepted.stderr)
  rmSync(join(work, "accept.test.js"))
  writeFileSync(join(out, "diff.patch"), git(work, "diff", "HEAD~" + commits).stdout)

  return {
    name,
    closed,
    halts,
    layouts,
    errors,
    commits,
    accept: accepted.status === 0,
    questions,
    outside,
    minutes: Math.round((Date.now() - started) / 6000) / 10,
    cost,
    model,
    stopped: closed ? "" : stopped || (run ? `run left in ${run.state}/` : "no run opened"),
    ...(fu ? { followup, respec } : {}),
  }
}

const passed = (o: Outcome) => o.closed && o.halts === 0 && o.errors === 0 && o.commits > 0 && o.accept && (o.followup === undefined || o.followup === "done")

const jobs = cases.flatMap(c => Array.from({ length: runs }, (_, i) => () => runOne(c, i + 1)))
const outcomes: Outcome[] = []
let next = 0
await Promise.all(Array.from({ length: Math.min(parallel, jobs.length) }, async () => {
  while (next < jobs.length) {
    const o = await jobs[next++]!()
    outcomes.push(o)
    console.log(`${passed(o) ? "PASS" : "FAIL"} ${o.name} (${o.minutes} min)${o.stopped ? ` — ${o.stopped.split("\n").pop()}` : ""}`)
  }
}))
outcomes.sort((a, b) => a.name.localeCompare(b.name))

const yes = (b: boolean) => (b ? "✔" : "✘")
const lines = [
  `# Rein eval ${stamp}`,
  "",
  `Rein ${JSON.parse(readFileSync(join(REPO, ".claude-plugin", "plugin.json"), "utf8")).version}, commit ${git(REPO, "rev-parse", "--short", "HEAD").stdout.trim()}${git(REPO, "status", "--porcelain").stdout.trim() ? " (uncommitted changes)" : ""}, model ${outcomes[0]?.model ?? "?"}, simulator ${SIMULATOR}`,
  "",
  `통과 ${outcomes.filter(passed).length}/${outcomes.length}`,
  "",
  "| run | 통과 | land 닫힘 | halt | 배치 대답 | error | 커밋 | 인수 | 질문 (의도 밖) | 분 | 비용 USD | 멈춘 이유 |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|",
  ...outcomes.map(o => `| ${o.name} | ${yes(passed(o))} | ${yes(o.closed)} | ${o.halts} | ${o.layouts} | ${o.errors} | ${o.commits} | ${yes(o.accept)} | ${o.questions} (${o.outside}) | ${o.minutes} | ${o.cost.toFixed(2)} | ${o.stopped.replace(/\s+/g, " ").replace(/\|/g, "\\|").slice(0, 120)} |`),
  "",
  ...(outcomes.some(o => o.followup !== undefined)
    ? [
        "추가 기록 case: 승인 뒤 처음 기다릴 때(통합 qa, 없으면 land의 커밋 질문에 「취소」) 반영 필요 기록 하나를 넣고 `/rein:followup`. 기록이 done이어야 통과. 재승인은 기록 뒤에 spec이 `/rein:build`를 다시 기다렸는지(작은 변경이면 ✘가 맞음).",
        "",
        "| run | 기록 | 재승인 |",
        "|---|---|---|",
        ...outcomes.filter(o => o.followup !== undefined).map(o => `| ${o.name} | ${o.followup} | ${yes(!!o.respec)} |`),
        "",
      ]
    : []),
]
writeFileSync(join(results, "summary.md"), lines.join("\n"))
console.log(`통과 ${outcomes.filter(passed).length}/${outcomes.length} — ${join(results, "summary.md")}`)
// A process the run left (a git or node child on Windows) can hold a file a
// while: retry, then leave the folder to the OS's temp cleanup.
try {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 })
} catch (err) {
  console.warn(`could not remove ${scratch}: ${String(err)}`)
}

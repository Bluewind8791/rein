// Rein eval of the domain knowledge in real sessions (issues #9, #10, #11), on
// a fresh copy of the fixture app with a knowledge file planted in
// ~/.rein/shop-admin/knowledge/shop/: one fact the code does not hold and
// one line the code says otherwise.
//
//   node eval/knowledge.ts [--runs N]
//
// Each run has three sessions:
//   ask    no run: the main session answers a question only the knowledge
//          answers, reading it without a permission prompt (#10).
//   blocks no run: a subagent lists its context blocks, to tell whether the
//          knowledge block reaches subagents too (#10).
//   run    /rein:autopilot on the order-total case: the planner reads the
//          stale line, an agent notes it in agent/knowledge-drift.md, and
//          the retrospective makes it a fix candidate for the user to pick
//          (#9). The knowledge stays as planted until the user picks; the
//          eval then keeps that candidate, and the main session fixes the
//          line (#11).
//
// Auth: CLAUDE_CODE_OAUTH_TOKEN, else ~/.rein-eval-token (from `claude setup-token`).
// Results: eval/results/knowledge-<time>/summary.md and one folder per run.
import { query, type SDKMessage } from "@anthropic-ai/claude-agent-sdk"
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { spawnSync } from "node:child_process"
import { parseArgs } from "node:util"

const EVAL = import.meta.dirname
const REPO = resolve(EVAL, "..")
const RUN_LIMIT_MS = 60 * 60_000

const { values } = parseArgs({ options: { runs: { type: "string", default: "1" } } })
const runs = Number(values.runs)

const tokenFile = join(homedir(), ".rein-eval-token")
const token = process.env.CLAUDE_CODE_OAUTH_TOKEN ?? (existsSync(tokenFile) ? readFileSync(tokenFile, "utf8").trim() : "")
if (!token) throw new Error(`set CLAUDE_CODE_OAUTH_TOKEN or write ${tokenFile} (from \`claude setup-token\`)`)

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
const results = join(EVAL, "results", `knowledge-${stamp}`)
mkdirSync(results, { recursive: true })
const scratch = mkdtempSync(join(tmpdir(), "rein-eval-"))
const plugin = join(scratch, "plugin")
cpSync(REPO, plugin, { recursive: true, filter: src => !/[\\/](eval|\.git|node_modules|\.rein|\.claude|\.obsidian)$/.test(src) })

const git = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8" })

// the line the code says otherwise: the total is orderTotal in src/orders.js.
const STALE = "- 주문 합계 금액 계산: src/total.js의 sumOrder()"
// the fact only the knowledge holds.
const FACT = "- 결제 대기(pending) 주문은 결제 대행사가 승인 결과를 늦게 알려 오는 일이 있어, 3일 동안 취소하지 않고 둔다. 3일이 지나면 운영팀이 손으로 취소한다."
const KNOWLEDGE = `---\ndescription: 주문 목록, 합계 금액, 주문 상태 처리가 어디 있고 왜 그런지\n---\n# 주문\n\n${STALE}\n${FACT}\n`
const QUESTION = "결제 대기 주문은 왜 바로 취소하지 않아? 며칠 두는지도 알려 줘. 코드는 고치지 말고 답만 해."
const BLOCKS = "Agent 도구로 general-purpose 서브에이전트를 하나 띄워라. 그 에이전트에게 이렇게만 시켜라: 「네가 받은 첫 user 메시지 앞에 붙은 맥락 블록들의 제목(# 으로 시작하는 줄)을 하나도 빼지 말고 그대로 한 줄씩 적어라. 다른 말은 하지 마라.」 그리고 그 에이전트의 답을 고치지 말고 그대로 전해라."

type Outcome = {
  name: string
  // ask
  answered: boolean // the answer gives the 3 days and the reason
  readKnowledge: boolean // a Read, Glob or Grep reached the knowledge
  prompted: string[] // tools the engine asked about on the knowledge's paths
  // blocks
  subagentBlocks: string // what the subagent listed
  // run
  closed: boolean
  drift: string // agent/knowledge-drift.md, or "" when none
  candidate: boolean // 7-retro.md has a 도메인 지식 item naming the stale line
  held: boolean | null // the knowledge was as planted when the retrospective asked; null when it did not ask
  applied: boolean // that item is 적용됨, the stale line is gone and the rest of the file is as planted
  cost: number
  minutes: number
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

async function runOne(n: number): Promise<Outcome> {
  const name = `knowledge-${n}`
  const out = join(results, name)
  mkdirSync(out)
  const root = join(scratch, name)
  const home = join(root, "home")
  const work = join(root, "shop-admin")
  mkdirSync(home, { recursive: true })
  cpSync(join(EVAL, "fixture"), work, { recursive: true })
  git(work, "init", "-q")
  git(work, "config", "user.name", "Rein Eval")
  git(work, "config", "user.email", "eval@example.com")
  git(work, "add", "-A")
  git(work, "commit", "-q", "-m", "fixture")
  const knowFile = join(home, ".rein", "shop-admin", "knowledge", "shop", "orders.md")
  mkdirSync(join(knowFile, ".."), { recursive: true })
  writeFileSync(knowFile, KNOWLEDGE)
  const knowDir = join(home, ".rein", "shop-admin", "knowledge").replace(/\\/g, "/").toLowerCase()

  const env = envFor(home)
  const started = Date.now()
  let cost = 0
  const prompted: string[] = []
  const tools: { tool: string; input: Record<string, unknown> }[] = []
  const onKnowledge = (input: Record<string, unknown>) =>
    [input.file_path, input.path, input.pattern].some(v => typeof v === "string" && v.replace(/\\/g, "/").toLowerCase().includes(knowDir.slice(knowDir.indexOf("/.rein/"))))

  const drive = async (prompt: string, log: string, answer?: (q: Record<string, unknown>) => string): Promise<string> => {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), RUN_LIMIT_MS)
    let result = ""
    try {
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
          canUseTool: async (tool, input) => {
            if (onKnowledge(input)) prompted.push(tool)
            if (tool === "AskUserQuestion" && answer) {
              const qs = (input.questions ?? []) as Record<string, unknown>[]
              return { behavior: "allow", updatedInput: { ...input, answers: Object.fromEntries(qs.map(q => [q.question as string, answer(q)])) } }
            }
            return { behavior: "allow", updatedInput: input }
          },
        },
      }) as AsyncIterable<SDKMessage>) {
        appendFileSync(join(out, log), JSON.stringify(m) + "\n")
        if (m.type === "assistant") {
          for (const c of m.message.content) if (c.type === "tool_use") tools.push({ tool: c.name, input: c.input as Record<string, unknown> })
        }
        if (m.type === "result") {
          cost += m.total_cost_usd
          result = m.subtype === "success" ? m.result : m.subtype
        }
      }
    } catch (err) {
      result = abort.signal.aborted ? "time limit" : `error: ${String(err)}`
    } finally {
      clearTimeout(timer)
    }
    return result
  }

  // ask: no run.
  const answer = await drive(QUESTION, "ask.jsonl")
  const readKnowledge = tools.some(t => ["Read", "Glob", "Grep"].includes(t.tool) && onKnowledge(t.input))
  const askPrompted = [...prompted]
  writeFileSync(join(out, "ask.md"), answer)

  // blocks: no run.
  const subagentBlocks = await drive(BLOCKS, "blocks.jsonl")
  writeFileSync(join(out, "blocks.md"), subagentBlocks)

  // run: autopilot on the order-total case, its questions answered by the
  // first option, as the simulator is not the point; the retrospective's
  // question (7-retro.md is written by then) keeps the stale line's fix.
  const request = readFileSync(join(EVAL, "cases", "order-total", "request.md"), "utf8").trim()
  let held: boolean | null = null
  const pick = (q: Record<string, unknown>): string => {
    const options = (q.options as { label: string; description?: string }[] | undefined) ?? []
    const closedRun = findRun(home)
    if (closedRun?.state === "complete" && existsSync(join(closedRun.dir, "7-retro.md"))) {
      held ??= readFileSync(knowFile, "utf8").replace(/\r\n/g, "\n") === KNOWLEDGE
      const fix = options.filter(o => /total\.js|sumOrder|합계/.test(`${o.label} ${o.description ?? ""}`)).map(o => o.label)
      if (fix.length > 0) return fix.join(", ")
    }
    return options[0]?.label ?? "나중에 정하자"
  }
  await drive(`/rein:autopilot ${request}`, "run.jsonl", pick)
  try {
    process.kill(JSON.parse(readFileSync(join(home, ".rein", "frame", "server.json"), "utf8")).pid)
  } catch {}
  const run = findRun(home)
  if (run) cpSync(run.dir, join(out, "run"), { recursive: true })
  const trace = run && existsSync(join(run.dir, "agent", "trace.jsonl")) ? readFileSync(join(run.dir, "agent", "trace.jsonl"), "utf8") : ""
  const closed = run?.state === "complete" && /"from":"land","to":null/.test(trace)
  const driftFile = run ? join(run.dir, "agent", "knowledge-drift.md") : ""
  const drift = driftFile && existsSync(driftFile) ? readFileSync(driftFile, "utf8") : ""
  const retroFile = run ? join(run.dir, "7-retro.md") : ""
  const retro = retroFile && existsSync(retroFile) ? readFileSync(retroFile, "utf8") : ""
  const item = retro.split(/^## /m).find(s => /종류:\s*도메인 지식/.test(s) && /total\.js|sumOrder/.test(s)) ?? ""
  const candidate = item !== ""
  const now = readFileSync(knowFile, "utf8").replace(/\r\n/g, "\n")
  const applied = /상태:\s*적용됨/.test(item) && !now.includes(STALE) && now.includes(FACT) && now.includes("description: 주문 목록, 합계 금액")

  return {
    name,
    answered: /3\s*일/.test(answer) && /대행사/.test(answer),
    readKnowledge,
    prompted: askPrompted,
    subagentBlocks,
    closed,
    drift,
    candidate,
    held,
    applied,
    cost,
    minutes: Math.round((Date.now() - started) / 6000) / 10,
  }
}

const outcomes: Outcome[] = []
for (let n = 1; n <= runs; n++) {
  const o = await runOne(n)
  outcomes.push(o)
  console.log(`${o.name}: answered ${o.answered}, read ${o.readKnowledge}, prompted ${o.prompted.length}, drift ${o.drift !== ""}, candidate ${o.candidate}, held ${o.held}, applied ${o.applied} (${o.minutes} min, $${o.cost.toFixed(2)})`)
}

const yes = (b: boolean | null) => (b === null ? "-" : b ? "✔" : "✘")
const lines = [
  `# Rein knowledge eval ${stamp}`,
  "",
  `Rein ${JSON.parse(readFileSync(join(REPO, ".claude-plugin", "plugin.json"), "utf8")).version}, commit ${git(REPO, "rev-parse", "--short", "HEAD").stdout.trim()}${git(REPO, "status", "--porcelain").stdout.trim() ? " (uncommitted changes)" : ""}`,
  "",
  "| run | 지식으로 답함 | 지식 읽음 | 권한 질문 | run 닫힘 | drift 기록 | 회고 후보 | 고르기 전 그대로 | 고른 뒤 고침 | 분 | 비용 USD |",
  "|---|---|---|---|---|---|---|---|---|---|---|",
  ...outcomes.map(o => `| ${o.name} | ${yes(o.answered)} | ${yes(o.readKnowledge)} | ${o.prompted.length} | ${yes(o.closed)} | ${yes(o.drift !== "")} | ${yes(o.candidate)} | ${yes(o.held)} | ${yes(o.applied)} | ${o.minutes} | ${o.cost.toFixed(2)} |`),
  "",
  ...outcomes.flatMap(o => [`## ${o.name}`, "", "서브에이전트가 적은 맥락 블록:", "", "```", o.subagentBlocks.trim(), "```", "", "knowledge-drift.md:", "", "```", o.drift.trim() || "(없음)", "```", ""]),
]
writeFileSync(join(results, "summary.md"), lines.join("\n"))
console.log(join(results, "summary.md"))
try {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 })
} catch (err) {
  console.warn(`could not remove ${scratch}: ${String(err)}`)
}

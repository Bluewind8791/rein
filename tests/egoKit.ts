import { MARK, PROBE_SCRIPT, SHOT_PROBE_SCRIPT } from "../hooks/lib/ego.ts"
import { importLine } from "../hooks/lib/egoHarness.ts"
import { DIR, gitSub, relay, type Host } from "./world.ts"

// What a test needs to run integration checks in ego: a host where ego
// answers, the driver's round and its run, the judge's file, and a check
// driven to its verdict in one round.

export const PROFILES = [{ id: "Default", name: "Your ego" }, { id: "Profile 1", name: "Tester1" }, { id: "Profile 2", name: "Tester2" }]
export const DRIVER = "rein:ego-driver"
export const JUDGE = "rein:ego-judge"

type Engine = { tool: { call: (e: never) => Promise<unknown> }; agent: { spawn: (e: never) => Promise<unknown> } }

// a check's evidence folder, as the hook names it.
export const folderOf = (name: string, n = 1) => `${DIR}/agent/evidence/${name}/${n}`
export const spawn = async ($: Engine, type: string) => (await $.agent.spawn({ tool_use_id: "s", prompt: "run the next e2e check", description: "e2e", subagentType: type } as never)) as { agentId?: string; deny?: string }
export const round = (agentId: string, folder: string, nn: string, body = "await page.goto(\"/\")") => ({ tool: "Write", file_path: `${folder}/round-${nn}.mjs`, content: `${importLine(folder)}\n${body}\n`, agentId }) as never
export const runRound = (agentId: string, folder: string, nn: string, more: object = {}) => ({ tool: "Bash", command: `ego-browser nodejs < ${folder}/round-${nn}.mjs`, timeout: 600_000, agentId, ...more }) as never
export const judgeMd = (lines: string[], verdict: string) => `## 기대 대조\n\n${lines.join("\n")}\n\n판정: ${verdict}\n`

// what the round does inside ego, by the files it leaves: the hook reads them.
export type Effect = (folder: string, nn: string) => void

// ego answering with PROFILES (or not), git and npm passing; each round's
// Bash call plays the next effect, writing what the harness would. With no
// effect left, a round leaves done() with a shot and a measurement in files.
export function egoHost(files: Record<string, string>, effects: Effect[] = [], ego: { up: boolean; shot?: string } = { up: true }, more: Host = {}): Host {
  return {
    run: (argv, _cwd, stdin) => {
      if (argv[0] === "ego-browser" && argv[1] === "skill") return ego.up ? { exitCode: 0, stdout: "# ego-browser guide\n" } : { exitCode: 1 }
      if (argv[0] === "ego-browser") {
        if (!ego.up) return { exitCode: 1, stderr: "ego is not running" }
        // a script's console.log goes to stderr (measured, ego-browser 0.6.1.11)
        if (stdin === PROBE_SCRIPT) return { exitCode: 0, stderr: `${MARK}${JSON.stringify(PROFILES)}\n` }
        if (stdin === SHOT_PROBE_SCRIPT) return { exitCode: 0, stderr: `${MARK}${JSON.stringify(ego.shot ? { ok: false, error: ego.shot } : { ok: true })}\n` }
        return { exitCode: 0, stderr: `${MARK}[]\n` }
      }
      if (argv[0] === "git" && gitSub(argv) === "status") return { exitCode: 0, stdout: " M src/login.ts\0" }
      if (argv[0] === "git") return { exitCode: 0, stdout: "abc123\n" }
      return { exitCode: 0, stdout: "ok\n" }
    },
    bash: c => {
      const m = /^ego-browser nodejs < (.+)\/round-(\d{2})\.mjs$/.exec(c)
      if (!m) return undefined
      ;(effects.shift() ?? doneRound(files))(m[1]!, m[2]!)
      return { result: { stdout: "[rein] ok\n", stderr: "" }, text: "[rein] ok" }
    },
    ...more,
  }
}

// a round that saves a shot and a measurement, then calls done().
export const doneRound = (files: Record<string, string>): Effect => (folder, nn) => {
  files[`${folder}/round-${nn}.log`] = "{}\n"
  files[`${folder}/round-${nn}-shot-1.png`] = ""
  files[`${folder}/round-${nn}-measure-1.json`] = "{}"
  files[`${folder}/round-${nn}-done.json`] = JSON.stringify({ summary: "우수회원만 체크, disabled 3" })
}

// the work qa passes and the run waits; the user picks Ego.
export async function toEgo($: Engine): Promise<unknown> {
  await relay($, { tool: "mcp__rein__advance" } as never)
  return $.tool.call({ tool: "mcp__rein__advance", answer: "e2e 실행 (Ego)" } as never)
}

// a driver drives check `name` to done() in one round (attempt n); the judge
// gives `verdict`, each part citing the round's shot.
export async function driveCheck($: Engine, name: string, verdict: "통과" | "실패", n = 1): Promise<unknown> {
  const { agentId } = await spawn($, DRIVER)
  const folder = folderOf(name, n)
  await $.tool.call(round(agentId!, folder, "01"))
  await $.tool.call(runRound(agentId!, folder, "01"))
  const judge = await spawn($, JUDGE)
  const lines = verdict === "통과"
    ? ["- 우수회원만 체크: 통과 — round-01-shot-1.png", "- 비활성: 통과 — round-01-measure-1.json 의 disabled 3"]
    : ["- 우수회원만 체크: 실패 — round-01-shot-1.png 에 전체 회원이 체크됨"]
  return $.tool.call({ tool: "Write", file_path: `${folder}/judge.md`, content: judgeMd(lines, verdict), agentId: judge.agentId } as never)
}

// a driver drives check `name` to done() and the judge passes it.
export const passCheck = ($: Engine, name: string, n = 1) => driveCheck($, name, "통과", n)

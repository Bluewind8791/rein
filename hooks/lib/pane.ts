import { isOpen } from "./aside.ts"
import type { Run, Stage } from "./state.ts"

// what the frame shows of a run's progress. The frame is a page the local
// frame server (frame/server.js) serves; the hook cannot reach it, so it
// writes the run's status to agent/frame.json in the run folder and the
// server reads that. Everything that decides what is shown is here, where it
// is tested; the page only lays it out.

const CHAIN: Stage[] = ["spec", "build", "review", "qa", "qa-integration", "land"]
const SHORT: Partial<Record<Stage, string>> = { "qa-integration": "e2e" }

// a stage as the chain shows it: passed, the one the run is in, the one it is
// in while halted, or still to come.
export type Tone = "done" | "now" | "bad" | "wait"

// one agent's pill: the role, and whether it is alive. Every pill written now
// is; a frame.json written before also held the main session's pill, not
// alive, which the page leaves out.
export type Pill = { id: string; name: string; pulse: boolean }

export type ProgressView = { runId: string; stages: { name: string; tone: Tone }[]; pills: Pill[] }

// the run's state as the frame's dot and icon show it: halted, waiting for
// the person, or going on.
export type FrameState = "run" | "ask" | "halt"

// where the run works: each worktree's repository (its main working tree),
// the run's branch and the branch it was made from (null: a detached HEAD).
export type FrameTree = { repo: string; branch: string; start: string | null }

// what agent/land.json holds, for the frame: what land commits, as the hook
// found it in git before asking (or, in a run without worktrees, in the
// staging): per repository (its main working tree) the branch the commit goes
// into, each file with its status and line counts (null for a binary file),
// and the changed files left out of the commit; paths relative to the
// repository root, with `/`. result, once the commits are in: per repository
// its commit in the main tree, and whether the worktree is gone (folder, where
// it is when not). The file moves with the run folder and goes to the sync
// remote with it.
export type LandFile = { path: string; status: "A" | "M" | "D"; add: number | null; del: number | null }
export type LandRepo = { repo: string; branch: string; files: LandFile[]; left: string[] }
export type LandResult = { repo: string; branch: string; commit: string; removed: boolean; folder?: string }
export type Land = { repos: LandRepo[]; result?: LandResult[] }

// what the server reads from agent/frame.json: the run, its stage as the run
// records it, its state, what to show, its worktrees, and when the hook wrote
// it (ms epoch). The file moves with the run folder, so the trees stay
// readable once the run is closed.
export type FrameStatus = { runId: string; stage: Stage; state: FrameState; view: ProgressView; trees: FrameTree[]; updated: number }

// G3: the agents the stage the run is in counts on.
function agentsOf(run: Run): { role: string; id: string }[] {
  const rows: [string, string | undefined][] = [
    ["rein:grader", run.grader],
    ["rein:worker", run.worker],
    ["rein:reviewer", run.reviewer ?? run.verifier],
  ]
  return rows.flatMap(([role, id]) => (id === undefined ? [] : [{ role, id }]))
}

// the run's name, its chain of stages and a pill per agent.
export function progressView(run: Run): ProgressView {
  const now = CHAIN.indexOf(run.stage as Stage)
  const trouble = run.halt !== undefined
  const tone = (i: number): Tone => (now < 0 || i > now ? "wait" : i < now ? "done" : trouble ? "bad" : "now")
  return {
    runId: run.runId,
    stages: CHAIN.map((s, i) => ({ name: SHORT[s] ?? s, tone: tone(i) })),
    pills: agentsOf(run).map(a => ({ id: a.id, name: a.role.replace("rein:", ""), pulse: true })),
  }
}

// halted while the run says so; waiting for the person while spec
// stopped for their approval (the file's hash is the hook's to check),
// integration qa waits for their hand test or /rein:e2e, an ego check is in
// their hands, or the main session's question to them is open (asking); else
// going on.
export function frameState(run: Run, asking: boolean): FrameState {
  if (run.halt !== undefined) return "halt"
  if (run.waits !== undefined && run.waits.stage === run.stage) return "ask"
  if (run.stage === "qa-integration" && run.e2e?.path === "wait") return "ask"
  if (run.stage === "qa-integration" && run.e2e?.checks?.some(k => isOpen(k) && k.ego?.handoff !== undefined && !k.ego.resumed)) return "ask"
  return asking ? "ask" : "run"
}

// what agent/frame.json holds, written `updated`.
export function frameStatus(run: Run, asking: boolean, updated: number): FrameStatus {
  const trees = (run.trees ?? []).map(t => ({ repo: t.repo, branch: t.branch, start: t.start }))
  return { runId: run.runId, stage: run.stage, state: frameState(run, asking), view: progressView(run), trees, updated }
}

import { eol, lineDiff } from "../lib/diff.ts"
import { parseDeviations, parsePlan } from "../lib/parse.ts"
import { same, under } from "../lib/paths.ts"
import type { Run, StageSpec } from "../lib/state.ts"
import { inTree, treeTable } from "../lib/trees.ts"
import { fenced } from "./land.ts"

// build: rein:planner writes the design note, rein:worker writes the code
// and tests from it, and the main session calls advance once the worker
// wrote its deviations. No person approves the design; the reviewer judges
// the change against it and the spec.
export const PLAN_FILE = "agent/plan.md"
export const DEVIATIONS_FILE = "agent/deviations.md"

// the hidden cap: the failures sent back to build since spec's approval or
// goto last moved the run (Run.retries), shown nowhere. From the FAIL_CAP-th
// on, each stops the run for the main session's decision.
export const FAIL_CAP = 5

// the folders a file's repository root may be, nearest first, from
// the file's folder up to the drive or file system root, the session root
// or not.
export function repoCandidates(file: string): string[] {
  const dirs: string[] = []
  for (let dir = file.slice(0, file.lastIndexOf("/")); dir !== "" && !/^[A-Za-z]:$/.test(dir); dir = dir.slice(0, dir.lastIndexOf("/"))) {
    dirs.push(dir)
  }
  return dirs
}

// a repository of the run outside the session root.
export const outside = (repo: string, root: string) => !same(repo, root) && !under(repo, root)

// a path inside a repository's git directory (config, hooks, a
// worktree's .git file), where a write would plant what git runs.
const inGit = (path: string) => /\/\.git(\/|$)/i.test(path)
const GIT_DIR = "D161: nothing inside .git may be written in build; git runs what its config and hooks there name."

// a git command that writes history or moves a branch, past git's own
// options; the subcommand, or undefined. Commits are land's.
const GIT_WRITES = /(?:^|[;&|(\n`]|\$\()\s*git(?:\s+-[Cc]\s+(?:"[^"]*"|'[^']*'|\S+)|\s+--?[\w-]+(?:=\S+)?)*\s+(commit|push|reset|rebase|merge|pull|cherry-pick|revert|am|tag|branch|checkout|switch|stash|worktree|update-ref)(?![\w-])/
export const gitWrite = (command: string): string | undefined => GIT_WRITES.exec(command)?.[1]

// the rein:worker's row: it writes anything but what one slip would spread
// from (.git, a repository's .rein/config.json, the approved 1-spec.md), and
// runs any command but git's that write history or branches. Files off the
// design are allowed; build records them and the diff view marks them.
export const build: StageSpec = {
  write(path, c) {
    if (path === undefined) return { deny: "D46: the path is spelled in a way the hook cannot check (~, //, .., a trailing dot or space, a colon past the drive); write it as a plain path." }
    if (same(path, `${c.dir}/1-spec.md`)) return { deny: "D43: 1-spec.md was approved and is frozen; no stage after spec may write it." }
    if (/\/\.rein\/config\.json$/i.test(path)) return { deny: "D46: the worker does not write .rein/config.json; report what it needs to the main session (D176)." }
    if (inGit(path)) return { deny: GIT_DIR }
    return { allow: true }
  },

  bash(command) {
    const sub = gitWrite(command)
    return sub === undefined ? undefined : `D161: git ${sub} is refused in build. Change files and run tests and compiles as you need; git's history and branches are land's, which commits once the user approves.`
  },
  toolRule: "D161",
  runnersOnly: true,

  // deviations.md is checked before it lands, so a malformed one never does.
  preWrite(tool, input, path, c) {
    if (!same(path, `${c.dir}/${DEVIATIONS_FILE}`)) return undefined
    if (tool !== "Write") return `write ${DEVIATIONS_FILE} whole, with Write; on a retry keep the lines of the earlier rounds.`
    const parsed = parseDeviations(typeof input.content === "string" ? input.content : "")
    return parsed.ok ? undefined : `${parsed.reason} Form: \`# 이탈 기록\`, then one \`- <path>: <what differs from the design> — <why>\` line per deviation, or the one line \`없음\`.`
  },
  artifacts: [DEVIATIONS_FILE],
}

// What the main session reads on entering build: on a retry, the failure.
export function buildEntry(run: Run): string {
  const head = "The run is now in the build stage. Invoke the rein:build skill: spawn rein:planner to write agent/plan.md, then rein:worker to write the code (D176); the hook adds what each needs to its task."
  if (!run.failFile) return head
  return `${head} The run came back from a failure (D61): ${run.failFile}. Spawn rein:planner first: it answers \`설계 수정: 없음\` or revises agent/plan.md; then spawn rein:worker, which fixes the failure.`
}

// a repository the design may change that has no worktree yet: ref, the
// commit its worktree would be made from; here, its main working tree is on it.
export type PlanBase = { repo: string; ref: string; here: boolean }

// what the hook adds to the main session's prompt for a rein:planner: the
// spec, where the code is, the rules, the failure on a retry, and the old
// 2-plan.md of a run an earlier version designed. The planner reads
// 1-spec.md alone of the run's talk; what the user said after it is the main
// session's to put in its prompt.
export function plannerNote(run: Run, dir: string, bases: PlanBase[], oldPlan?: string): string {
  const lines = [
    "The hook:",
    `- Spec: ${dir}/1-spec.md. Read it whole; with what the prompt above adds, it is the whole requirement.`,
    `- Write the design to ${dir}/${PLAN_FILE}, with Write, in the sections your instructions give (repository by repository when it spans several). Change no file of a repository.`,
  ]
  const trees = treeTable(run.trees ?? [])
  if (trees) lines.push(`- The code:${trees}`)
  if (bases.length > 0) {
    lines.push("- These repositories have no worktree of the run yet. When the worker starts, the hook makes one for each repository your `## 상세 설계` has a file in, and only for those, from the commit named here. Design to the code as it is in that commit: the main working tree may hold uncommitted changes the worktree will not have.")
    lines.push(...bases.map(b => `  - ${b.repo}: ${b.ref}${b.here ? ", which its main working tree is on: read the files there" : `, which its main working tree is not on: read with \`git -C ${b.repo} show ${b.ref}:<path>\` and search with \`git -C ${b.repo} grep -n <pattern> ${b.ref}\`, never the files there`}`))
    if (bases.some(b => b.here)) lines.push("  - Where you read the main working tree, run `git -C <repository> status --short` first: read a file it lists with `git -C <repository> show HEAD:<path>` instead, and leave out one it marks `??`.")
  }
  if (run.rules.length > 0) {
    lines.push("- Project rules frozen for this run (D115). Read each rule whose paths globs match a file of your design, globs relative to the session root (for a shared rule, relative to the repository the file is in), and design to it (D118):")
    lines.push(...run.rules.map(r => `  - ${r.path} (${r.shared ? "shared, every repository of the run; " : ""}${r.paths === null ? "no paths: list, always applies" : `paths: ${r.paths.join(", ")}`})`))
  }
  if (run.failFile) {
    lines.push(`- The run came back from a failure (D61): read ${run.failFile}, and ${dir}/agent/fails.md for every failure before it. If the design needs no change for it, write nothing and answer \`설계 수정: 없음\` with why. Otherwise revise ${dir}/${PLAN_FILE} (with \`## 실패한 시도의 전제\`) and answer \`설계 수정: <what changed>\`.`)
  }
  if (oldPlan !== undefined) {
    lines.push(`- ${dir}/${PLAN_FILE} does not exist yet, and ${oldPlan} does: this run's design from an earlier version of Rein, whose code may already be written in the worktrees. Take both as references, and write ${PLAN_FILE} in the form your instructions give.`)
  }
  return lines.join("\n")
}

// the worker's whole task, built by the hook at agent.spawn: the design and
// its files, where the code is, the screens to build, on a retry the failure,
// and agent/deviations.md last. note: the main session's word on what an
// earlier worker of this visit left, for the one that goes on from it.
export function workerTask(run: Run, dir: string, root: string, plan: string, shots: Record<string, string> = {}, note?: string): string {
  const items = (run.planFiles ?? []).map(f => `- ${f}`)
  // the to-be screens of 1-mockup.html (`## 배치 대조`): the target the
  // screen as built is compared with in integration qa.
  const screens = (run.layouts ?? []).map(l => `- #${l.anchor} (${l.page}): ${dir}/1-mockup.html#${l.anchor}${shots[l.anchor] ? `, rendered as ${dir}/${shots[l.anchor]}` : ""}; compare: ${l.look}`)
  // a design changed since build last passed on it: the files hold that
  // build, so the worker changes them for what changed.
  const before = run.frozen?.plan
  const changed = before !== undefined ? lineDiff(before, plan) : []
  // half of it or more is new: the changed lines would be the design over
  // again, in a task every worker of the visit reads.
  const rewritten = changed.filter(l => l.startsWith("+ ")).length * 2 >= eol(plan).split("\n").length
  const designed = (text: string) => {
    const parsed = parsePlan(text, root)
    return parsed.ok ? parsed.files.map(f => inTree(run.trees ?? [], f)) : []
  }
  const dropped = rewritten && before !== undefined ? designed(before).filter(f => !designed(plan).some(x => same(x, f))) : []
  return [
    "Write the code of a Rein run (D176), as its design says.",
    "",
    ...(note ? [`An earlier worker of this visit ended before the work was complete; the worktrees hold what it wrote. Go on from there: see \`git status\` in each worktree first, and do not write again what is done. The main session's note:\n${note}`, ""] : []),
    `Session root: ${root} (your working folder). Design: ${dir}/${PLAN_FILE}, every item of its \`## 상세 설계\`. Spec: ${dir}/1-spec.md.`,
    ...(items.length > 0 ? ["The design's files:", ...items] : ["The design names no file."]),
    ...(run.rules.length > 0 ? ["", "Project rules frozen for this run. Read each rule whose paths globs match a file you change, tests included, and write the code to it: the reviewer holds every changed line to them.", ...run.rules.map(r => `  - ${r.path} (${r.shared ? "shared, every repository of the run; " : ""}${r.paths === null ? "no paths: list, always applies" : `paths: ${r.paths.join(", ")}`})`)] : []),
    ...(treeTable(run.trees ?? []) ? ["", treeTable(run.trees ?? []).trim()] : []),
    ...(screens.length > 0 ? ["", "Screens to build as drawn. The to-be of each in 1-mockup.html is the target: build the screen so that it looks like it, region by region (their order, their sizes next to each other, the columns of each table, where each chart, tab and button sits). Open the rendered picture with Read; the notes in 1-mockup.html are rules of 1-spec.md. Integration qa compares the screen as built with this to-be.", ...screens] : []),
    ...(rewritten ? ["", "Most of agent/plan.md was rewritten since this run was last built, and the files may hold that earlier build. Compare the files of each item with the design as it is now, and take out what only the earlier design asked for.", ...(dropped.length > 0 ? ["Files only the earlier design named:", ...dropped.map(f => `- ${f}`)] : [])] : []),
    ...(!rewritten && changed.length > 0 ? ["", `This design was built before in this run and the files hold that build. These lines of agent/plan.md changed since; change your files for each of them:\n\`\`\`diff\n${changed.join("\n")}\n\`\`\``] : []),
    ...(run.failFile ? ["", `The run came back from a failure (D61): read ${run.failFile} and fix what it reports. When it names places that break a rule, they may not be all: fix every place in the files you changed (tests included) that breaks the same rule in the same way, not only the lines named.`] : []),
    ...(run.handoff?.length ? ["", `Also write these handoff files, each whole, in ${dir}/handoff/, as agent/plan.md's \`## 넘길 것\` item for it says (D163): ${run.handoff.join(", ")}. Leave a file whose item says \`worker 전에 적용\` as it is: the person has applied it. If it must change, stop and report it to the main session.`] : []),
    "",
    "Change the files as the design says, and their tests (D67). A file the design deletes, delete with `rm` in Bash: that is the design, not a deviation, and land commits the deletion. Before you change the code a test is for, run that test and see it fail for the reason the design gives; then make it pass. Run the tests and the compile the repository uses. Bash runs any command but git's that write history or branches (commit, push, reset, checkout, …): land commits once the user approves.",
    "Where you must do otherwise than the design (another file, another approach, a step that does not work as written), do it, and record it below. When a repository the run has no worktree of must change, or the spec's completion line itself turns out wrong, stop and report it to the main session instead.",
    "",
    `When done, write ${dir}/${DEVIATIONS_FILE} last, whole, with Write: the heading, then one line per file you did otherwise than the design, its path alone before the colon, or the one line \`없음\`. On a retry keep the lines already there and add this round's.`,
    "",
    "# 이탈 기록",
    "",
    "- <path>: <what you did otherwise than the design> — <why>",
    "",
    "When the hook accepts it, answer with the outcome in one line and stop.",
  ].join("\n")
}

// The heading of the round each time build passes: one past the last round
// dev-diff.md names. A file in another form (a dev-diff.md from when the
// worker wrote its checklist there) starts over.
export function devRound(before: string, at: string, why: string | undefined): string {
  const last = before.startsWith("# dev diff\n") ? Math.max(0, ...[...before.matchAll(/^## (\d+)회차/gm)].map(m => Number(m[1]))) : 0
  return `## ${last + 1}회차 (${at}${why ? `, ${why}` : ""})`
}

// fails.md: the failure each retry read, which the next review or qa
// overwrites, so build, review and qa can see every failed try. A round that
// read none adds nothing. A run from before fails.md (before undefined) kept
// them in dev-diff.md's rounds under `### 읽은 실패`: they are carried over.
export function devFails(before: string | undefined, oldDiff: string, heading: string, failure?: string): string {
  const carried = oldDiff.startsWith("# dev diff\n")
    ? oldDiff.split(/^(?=## \d+회차)/m).slice(1).flatMap(round => {
        const lines = round.trimEnd().split("\n")
        const at = lines.indexOf("### 읽은 실패")
        if (at < 0) return []
        const end = lines.findIndex((l, i) => i > at && l.startsWith("### "))
        return ["", [lines[0], "", ...lines.slice(at + 2, end < 0 ? undefined : end)].join("\n").trimEnd()]
      })
    : []
  const parts = before !== undefined ? [before.trimEnd()] : ["# 읽은 실패", ...carried]
  const quoted = failure === undefined ? undefined : failedOnly(failure)
  if (quoted?.trim()) parts.push("", heading, "", ...quoted.trim().split(/\r?\n/).map(l => (l ? `> ${l}` : ">")))
  return `${parts.join("\n")}\n`
}

// An e2e.md is quoted without `## 이전 진입`, which an earlier round already
// quoted, and without the checks that did not fail. A `### ` block runs to
// the next heading or `판정:` line; one with no `- 결과:` line stays.
function failedOnly(text: string): string {
  const lines = text.split(/\r?\n/)
  const out: string[] = []
  for (let i = 0; i < lines.length; ) {
    const line = lines[i]!
    const history = line.trim() === "## 이전 진입"
    if (!history && !/^###\s/.test(line)) {
      out.push(line)
      i++
      continue
    }
    let end = lines.findIndex((l, j) => j > i && (history ? /^##\s/.test(l) : /^#{1,3}\s|^판정:/.test(l)))
    if (end < 0) end = lines.length
    const block = lines.slice(i, end)
    const result = block.find(l => l.startsWith("- 결과:"))
    if (!history && (result === undefined || /^- 결과:\s*실패/.test(result))) out.push(...block)
    i = end
  }
  return out.join("\n")
}

// dev-diff.md, what build changed: the last round only, each repository's
// changed files against HEAD, new files included (undefined: git could not
// give it). Nothing judges it.
export function devDiff(heading: string, diffs: Record<string, string | undefined>): string {
  const parts = ["# dev diff", "", heading]
  for (const [root, diff] of Object.entries(diffs)) {
    const text = diff?.trimEnd()
    parts.push("", `### ${root}`, "", text === undefined ? "git diff를 읽지 못함" : text === "" ? "없음" : fenced(text, "diff"))
  }
  return `${parts.join("\n")}\n`
}

// a failed review, qa or qa-integration leaving its stage drops what that
// visit held: a halt, the e2e state and the qa visit (a halt must not
// outlive the commands that passed before it). Later stages call these.
const leave = (run: Run): Run => ({ ...run, halt: undefined, e2e: undefined, qaVisit: undefined })

// back to build with the file to read; nothing is counted.
export function toBuild(run: Run, failFile: string): { run: Run; context: string } {
  const next: Run = { ...leave(run), stage: "build", failFile, worker: undefined, deviated: undefined }
  return { run: next, context: buildEntry(next) }
}

// the run stops where it is, and the main session sends it to build
// through advance, with the user when it is not plain.
export function holdRoute(run: Run, failFile: string, why: string): { run: Run; context: string } {
  const halt = { rule: "failure-route" as const, reason: `${why}; the failure is in ${failFile}`, file: failFile }
  return {
    run: { ...run, halt },
    context: `failure-route: ${halt.reason}. The run stops in the ${run.stage} stage. Read ${failFile} and decide with the user, when it is not plain, whether build tries again; then call mcp__rein__advance: it says what it takes. mcp__rein__goto moves the run to any stage (spec, when the spec itself is wrong).`,
  }
}

// a failure of review, qa or qa-integration: back to build, counted; from
// the hidden cap on each one stops the run for the main session.
export function backToBuild(run: Run, failFile: string): { run: Run; context: string } {
  const counted: Run = { ...run, retries: run.retries + 1 }
  if (counted.retries >= FAIL_CAP) return holdRoute(counted, failFile, `failure ${counted.retries} since the spec was approved or the run was last moved with goto`)
  return toBuild(counted, failFile)
}

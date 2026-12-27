import { readOnly } from "../lib/bash.ts"
import { isAndroid } from "../lib/config.ts"
import { itemPath, parseReview } from "../lib/parse.ts"
import { resolve, same } from "../lib/paths.ts"
import { applicableRules, ruleFile, ruleLines } from "../lib/rules.ts"
import { hasPrecheck, type ReviewGroup, type Run, type Seal, type StageSpec } from "../lib/state.ts"

// the rule files review checks, by file name relative to rules/
// (`api.md`, `spring/naming.md`): the frozen rules the changed files
// bring in. build's hand-off, the status tool
// and the review.md check all use this one list.
export function reviewRules(run: Run, root: string): { file: string; path: string }[] {
  return applicableRules(run.rules, run.writes, root, run.outside).map(r => ({ file: ruleFile(r), path: r.path }))
}

// The changed files and rules, as the build→review result and status show
// them. changedRules: the rule files whose text changed since the run
// opened, marked in the list.
export function reviewLists(run: Run, root: string, changedRules: string[] = []): string {
  const rules = reviewRules(run, root)
  return [
    "Changed files (D49 ③):", ...(run.writes.length > 0 ? run.writes.map(w => `- ${w}`) : ["- none"]),
    rules.length > 0
      ? "Rules to check (D115), by file name:"
      : "Rules to check (D115): none. The rule check section says `적용 대상 없음`.",
    ...ruleLines(rules, changedRules),
  ].join("\n")
}

// from SPLIT_AT changed files on, review is split: a rein:review-splitter
// groups the files that belong together in review-groups.md, and one
// rein:reviewer per group writes review-<n>.md, which the hook joins into
// review.md. Fewer files keep one reviewer and review.md.
export const SPLIT_AT = 10
export const GROUPS_FILE = "agent/review-groups.md"
export const groupFile = (n: number) => `agent/review-${n}.md`
export const splits = (run: Run) => run.writes.length >= SPLIT_AT

// what the groups must hold, each exactly once: the changed files and the
// handoff files.
export const groupItems = (run: Run, dir: string) => [...run.writes, ...(run.handoff ?? []).map(h => `${dir}/handoff/${h}`)]

// whether every changed and handoff file is in a group; a build retry that
// wrote a file none holds voids them, and the files are grouped anew.
export const groupsCover = (run: Run, dir: string) =>
  run.reviewGroups !== undefined && groupItems(run, dir).every(f => run.reviewGroups!.some(g => g.files.some(x => same(x, f))))

// the groups a reviewer still has to judge in this visit to review: one
// with no verdict, and a passed one whose file changed since, as build sealed
// it. A failed verdict stands for the visit; entering review from build drops it.
export function pendingGroups(run: Run): number[] {
  const out: number[] = []
  for (const [i, g] of (run.reviewGroups ?? []).entries()) {
    const v = g.verdict
    const changed = v !== undefined && g.files.some(f => sealOf(run.sealed, f) !== sealOf(v.seal, f))
    if (v === undefined || (v.pass && changed)) out.push(i + 1)
  }
  return out
}

// the groups a new visit to review keeps, measured against the run's seal:
// a failed verdict goes and a passed one stays; a file no group holds voids
// them all (the files are grouped anew); with no group left to review (no
// file changed since every group passed), every group is reviewed again.
export function keptGroups(run: Run, dir: string): ReviewGroup[] | undefined {
  if (!run.reviewGroups) return undefined
  const next = { ...run, reviewGroups: run.reviewGroups.map(g => ({ ...g, reviewer: undefined, verdict: g.verdict?.pass ? g.verdict : undefined })) }
  if (!groupsCover(next, dir)) return undefined
  return pendingGroups(next).length > 0 ? next.reviewGroups : next.reviewGroups.map(g => ({ ...g, verdict: undefined }))
}

const sealOf = (seal: Seal | undefined, file: string) => Object.entries(seal ?? {}).find(([f]) => same(f, file))?.[1]

// review-groups.md: `## 묶음 <n>: <title>` headings numbered from 1, each with
// its files as `- <path>` lines; every changed and handoff file in exactly one.
export function parseGroups(text: string, items: string[], root: string): { ok: true; groups: ReviewGroup[] } | { ok: false; reason: string } {
  const groups: ReviewGroup[] = []
  const unknown: string[] = []
  const twice: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const head = /^##\s+묶음\s+(\d+)\s*:\s*(\S.*?)\s*$/.exec(line)
    if (head) {
      if (Number(head[1]) !== groups.length + 1) return { ok: false, reason: `the groups are numbered from 1 in order; \`${line.trim()}\` should be 묶음 ${groups.length + 1}.` }
      groups.push({ title: head[2]!, files: [] })
      continue
    }
    if (/^##\s/.test(line)) return { ok: false, reason: `\`${line.trim()}\` is not a \`## 묶음 <n>: <title>\` heading.` }
    const item = /^\s*[-*]\s+`?([^`]+?)`?\s*$/.exec(line)?.[1]
    const group = groups.at(-1)
    if (item === undefined || group === undefined) continue
    const path = resolve(item, root)
    const known = items.find(f => same(f, path))
    if (known === undefined) unknown.push(item)
    else if (groups.some(g => g.files.some(f => same(f, known)))) twice.push(item)
    else group.files.push(known)
  }
  if (groups.length === 0) return { ok: false, reason: "it has no `## 묶음 1: <title>` heading." }
  const empty = groups.flatMap((g, i) => (g.files.length === 0 ? [`묶음 ${i + 1}`] : []))
  const missing = items.filter(f => !groups.some(g => g.files.some(x => same(x, f))))
  const problems = [
    ...(unknown.length > 0 ? [`these are not changed or handoff files of the run: ${unknown.join(", ")}`] : []),
    ...(twice.length > 0 ? [`these are in more than one group: ${twice.join(", ")}`] : []),
    ...(missing.length > 0 ? [`these are in no group: ${missing.join(", ")}`] : []),
    ...(empty.length > 0 ? [`these groups have no file: ${empty.join(", ")}`] : []),
  ]
  return problems.length > 0 ? { ok: false, reason: `${problems.join("; ")}.` } : { ok: true, groups }
}

// where each file's `###` item of `## 상세 설계` lies in the design, as 1-based
// line numbers, and the line range of `## 영향 범위`.
export function planRanges(plan: string, root: string): { items: { path: string; from: number; to: number }[]; impact?: { from: number; to: number } } {
  const lines = plan.split(/\r?\n/)
  const items: { path: string; from: number; to: number }[] = []
  let section = ""
  let fenced = false
  let impact: { from: number; to: number } | undefined
  const close = (i: number) => {
    const last = items.at(-1)
    if (last && last.to === 0) last.to = i
    if (impact && impact.to === 0) impact.to = i
  }
  for (const [i, line] of lines.entries()) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    if (fenced) continue
    const h2 = /^##\s+(.*?)\s*$/.exec(line)
    if (h2) {
      close(i)
      section = h2[1]!
      if (section === "영향 범위") impact = { from: i + 1, to: 0 }
      continue
    }
    const h3 = section === "상세 설계" ? /^###\s+(.*)$/.exec(line) : null
    if (!h3) continue
    close(i)
    const path = itemPath(h3[1]!)
    if (path !== undefined) items.push({ path: resolve(path, root), from: i + 1, to: 0 })
  }
  close(lines.length)
  return { items, ...(impact ? { impact } : {}) }
}

// what one reviewer judges: the whole change, or one group of it; spec,
// whether it also judges the whole change against 1-spec.md.
type Scope = {
  handoff: string[]
  rules: { file: string; path: string }[]
  out: string
  intro: string[]
  design: string
  spec: boolean
}

// the reviewer's whole task, built by the hook at agent.spawn in place
// of whatever the main session (the author) wrote. design: the design
// note's path (agent/plan.md; 2-plan.md for a run designed before build).
export function reviewTask(run: Run, root: string, dir: string, design: string, changedRules: string[] = []): string {
  return scopedTask(run, dir, design, {
    handoff: (run.handoff ?? []).map(h => `${dir}/handoff/${h}`),
    rules: reviewRules(run, root),
    out: "agent/review.md",
    intro: [reviewLists(run, root, changedRules)],
    design: `Design: the \`## 상세 설계\` and \`## 영향 범위\` sections of ${design}.`,
    spec: true,
  })
}

// the rules a group's files bring in.
export const groupRules = (run: Run, n: number, root: string) =>
  applicableRules(run.rules, (run.reviewGroups?.[n - 1]?.files ?? []).filter(f => run.writes.some(w => same(w, f))), root, run.outside).map(r => ({ file: ruleFile(r), path: r.path }))

// one group's reviewer task: its files, the rules they bring in and where
// their items lie in the design; group 1 also judges the whole change
// against 1-spec.md.
export function groupTask(run: Run, root: string, dir: string, n: number, design: string, plan: string, changedRules: string[] = []): string {
  const group = run.reviewGroups![n - 1]!
  const of = run.reviewGroups!.length
  const handoff = group.files.filter(f => !run.writes.some(w => same(w, f)))
  const files = group.files.filter(f => run.writes.some(w => same(w, f)))
  const rules = groupRules(run, n, root)
  const ranges = planRanges(plan, root)
  const at = (f: string) => {
    const item = ranges.items.find(x => same(x.path, f))
    return item ? `lines ${item.from}–${item.to}` : "no item of its own"
  }
  const impact = ranges.impact ? `, at lines ${ranges.impact.from}–${ranges.impact.to}` : ""
  return scopedTask(run, dir, design, {
    handoff,
    rules,
    out: groupFile(n),
    intro: [
      `This is group ${n} of ${of} (${group.title}): other reviewers judge the other groups at the same time. Judge only this group's files. Read a file outside it only where a change of yours relies on it.`,
      "",
      `Changed files of this group, with where their item of \`## 상세 설계\` lies in ${design} (read those lines, not the whole file):`,
      ...files.map(f => `- ${f} (${at(f)})`),
      rules.length > 0 ? "Rules to check, by file name:" : "Rules to check: none. The rule check section says `적용 대상 없음`.",
      ...ruleLines(rules, changedRules),
    ],
    design: `Design: those items of ${design}, and its \`## 영향 범위\`${impact}: judge the lines about this group's files.`,
    spec: n === 1,
  })
}

// the Android apps of the configs build last read, by name.
const androidApps = (run: Run) => [...new Set(Object.values(run.configSeen ?? {}).flatMap(v => Object.entries(v.e2e?.apps ?? {}).filter(([, app]) => isAndroid(app)).map(([name]) => name)))]

// the spec check, once per review: the whole change against 1-spec.md, as
// the design review before build used to judge the design. android, the
// Android apps of the run's configs, whose native code is checked on the
// emulator, not only by tests.
const specCheck = (dir: string, design: string, split: boolean, android: string[]) => [
  `${split ? "You are group 1, so you also judge the whole change, every group's files, against the spec, under `## spec 대조`" : "Then judge the change against the spec, under `## spec 대조`"}; read ${dir}/1-spec.md, and the design's \`## 결정 사항\`, \`## 영향 범위\` and \`## 완료 판정 덮기\` in ${design}:`,
  "1. Every path of 1-spec.md's `## 영향 범위`, each path of a line that names several, has its answer in the design's `## 영향 범위`, and the change bears it out for that path: `변경` for a path the change changes, `테스트: <test file>` with a test the change has, `유지: <reason>` with the code that shows the reason as path:line, or `넘김: <file>`; an item that is no file (a DB sequence, another system) may be answered in words. A missing answer, or one the change does not bear out, is 실패.",
  "2. Every requirement of 1-spec.md is carried out by the change, for every target it names it for (a screen, a platform, a kind of account). A target left out or narrowed without the user's words in `## 결정 사항` is 실패. Every line under 1-spec.md's `## 미해결 질문`, and every `[?]` left in another of its sections, has a row of `## 결정 사항` whose 근거 starts with `가정:`, and the change follows it; one without is 실패. `## 결정 트리` of 1-spec.md is the record of the spec's questions, not requirements: judge the decisions where the other sections state them.",
  "3. Hold each line of `## 완료 판정 덮기` against what it names: the `기대` of each e2e check, the assertions of each test. A part of the completion line is covered only when they assert every clause of it, on every screen the part names, and a clause that says a value goes in, shows or changes is asserted by that one value: a `기대` that two different results both satisfy (「a date or 「없음」」) covers neither. A part no line covers, or not covered so, is 실패: name the part and the clause. Whether the line comes true is qa's to show.",
  ...(android.length > 0
    ? [`4. The config names Android apps, checked on the emulator: ${android.join(", ")}. When the change touches such an app's native code (Kotlin or Java, AndroidManifest.xml, resources, the bridge between the native code and a WebView), what that code does on the device must be shown by an e2e check of that app, not only by a test. A part of the completion line about it covered by a test with \`화면 불가\` or by \`확인 불가\`, or such a change with no check of that app at all, is 실패: name the native file and what no check shows.`]
    : []),
].join("\n")

function scopedTask(run: Run, dir: string, design: string, s: Scope): string {
  const lines = s.rules.length > 0 ? s.rules.map(r => `- \`${r.file}\` — 판정: 통과`).join("\n") : "적용 대상 없음"
  return [
    "Review the changes of a Rein run (D116). You did not write them. Do not fix anything.",
    "",
    s.design,
    ...s.intro,
    `Repositories, for \`git -C <root> diff\`: ${(run.repos ?? []).join(", ") || "none recorded"}. These are the only repositories this run can change: a path in any other repository is unchanged, so do not run git there; for its \`유지\` line, read the code its reason names. New files do not show in git diff; read them with Read.`,
    ...(s.handoff.length
      ? [`Handoff files (D163), outside every repository, for the person to apply: ${s.handoff.join(", ")}. Read each whole; it is part of the change. It must do what the design's \`## 넘길 것\` item for it says, and fit the code changes; a mismatch is 실패 under \`## 설계 대조\`. A statement in it that only reads data (a SELECT the person runs to look something up) is run and thrown away: judge whether it answers what its item asks and answers it correctly, and do not fail it for how it is written (layout, naming, hints), even where a listed rule or the item asks for that. A statement that changes data or schema keeps every listed rule.`]
      : []),
    "",
    `Check that every change follows the design, and that it keeps every listed rule; read each rule file. A change may differ from the design where ${dir}/agent/deviations.md records it with why: judge such a change by the spec and the rules, and fail it only when its reason does not hold. A \`## 영향 범위\` line that says \`유지\` gives a reason the path stays safe: if the diff breaks that reason, that is 실패 (D155). A rule that clashes with the design is still 실패. When a rule is broken, read all the changed lines you judge for it and list every place that breaks it, each as path:line: build fixes only what you list. Do not flag taste no rule states.`,
    "",
    "When a listed rule asks for shared code over new code, collect what the change newly defines: a JS function, a private or static Java helper, a CSS class, an SQL insert, update or sequence select written as a string, a plain Exception thrown, JSON.stringify or Gson on rows. For each, look for shared code that does the same: in the domain knowledge (its index of shared code and the places it says to look, when status lists any) and with Grep in the repositories. When one exists, that rule is 실패 under `## 룰 체크`, with the new code and the shared code, each as path:line, unless the design's `## 결정 사항` records that the user chose new code. Under the rule's line, say where you looked, so that none found differs from not looked for.",
    "",
    "Then look for bugs and security holes in what the change added or changed: an empty input, null, a boundary or off-by-one, a swallowed error, concurrent access, a repeat that is not idempotent, a guard or retry that hides a broken invariant; user input reaching SQL, a shell or HTML unescaped, a missing authentication or authorization check. Flag one only when you can show it happens: trace from a caller as path:line to the input that reaches the code and what goes wrong there. Leave out what could go wrong only if some caller passed a value none passes, a nit, and what you would just write differently; they are not 실패. A problem in code the change does not touch is not this run's. A flagged problem makes `## 정확성` 실패; when the design itself asks for the faulty code, say so on its line.",
    ...(s.spec ? ["", specCheck(dir, design, s.out !== "agent/review.md", androidApps(run))] : []),
    "",
    `Write ${dir}/${s.out}, whole, once, with Write, in exactly this form:`,
    "",
    "## 설계 대조",
    "",
    "판정: 통과",
    "",
    "(on 실패: what differs from the design, as path:line and the design item)",
    "",
    "## 룰 체크",
    "",
    lines,
    "",
    "(on 실패: which rule was broken where, as path:line and the rule sentence)",
    "",
    "## 정확성",
    "",
    "판정: 통과",
    "",
    "(on 실패: one line per problem: where, as path:line, the caller path that reaches it, and what goes wrong)",
    "",
    ...(s.spec ? ["## spec 대조", "", "판정: 통과", "", "(on 실패: one line per problem: the spec item, requirement or completion-line part, and what the change lacks)", ""] : []),
    `Each verdict is exactly 통과 or 실패. \`## 룰 체크\` has one line per listed rule file and no others; with no rules listed it holds only \`적용 대상 없음\`. What you write on a failure is all build gets to fix it, so be specific. When the hook accepts the file, answer with the outcome in one line and stop.`,
  ].join("\n")
}

export function reviewEntry(run: Run, root: string, dir: string, changedRules: string[] = []): string {
  return `The run is now in the review stage. Invoke the rein:review skill.\n${reviewLists(run, root, changedRules)}${reviewNext(run, dir)}`
}

// the config's precheck commands (a compile, a typecheck) run before any
// reviewer; precheck.md holds the output of a failed run, which build reads.
export const PRECHECK_FILE = "agent/precheck.md"
export const precheckPending = (run: Run) => hasPrecheck(run) && !run.prechecked
export const PRECHECK_FIRST = "this repository's .rein/config.json has precheck commands, and they have not passed for this code yet: the hook runs them before any reviewer, so that a compile or type error goes back to build without a review. Call mcp__rein__advance."

// what the main session does next in review: the precheck first, when the
// config has one; then, in a split review, the splitter and the groups. ""
// when the change is small enough for one reviewer.
export function reviewNext(run: Run, dir: string): string {
  if (precheckPending(run)) return "\nThe config has precheck commands: call mcp__rein__advance before spawning any reviewer; the hook runs them in each worktree. All pass: spawn the reviewers. One fails: the run goes back to build."
  if (!splits(run)) return ""
  if (!groupsCover(run, dir)) {
    return `\nThis change has ${run.writes.length} changed files (${SPLIT_AT} or more), so its review is split: spawn rein:review-splitter first, once; the hook writes its task. It groups the files that belong together in ${GROUPS_FILE}. Do not spawn rein:reviewer before that.`
  }
  const groups = run.reviewGroups!
  const running = groups.flatMap((g, i) => (g.reviewer ? [i + 1] : []))
  const todo = pendingGroups(run).filter(n => !running.includes(n))
  const lines = [`\nThe review is split into ${groups.length} groups (${GROUPS_FILE}).`]
  if (todo.length > 0) lines.push(`Groups to review: ${todo.join(", ")}. Spawn one rein:reviewer per group, all in one message, each with the prompt \`묶음 <n>\`; the hook writes each task. A group that passed with none of its files changed since is not reviewed again.`)
  if (running.length > 0) lines.push(`Groups a reviewer is on: ${running.join(", ")}.`)
  return lines.join(" ")
}

// the splitter's whole task: the files to group, where each one's item
// lies in the design, and the form of review-groups.md.
export function splitterTask(run: Run, root: string, dir: string, design: string, plan: string): string {
  const ranges = planRanges(plan, root)
  const lines = plan.split(/\r?\n/)
  const at = (f: string) => {
    const item = ranges.items.find(x => same(x.path, f))
    return item ? ` (design lines ${item.from}–${item.to}: ${lines[item.from - 1]?.trim()})` : ""
  }
  const handoff = (run.handoff ?? []).map(h => `${dir}/handoff/${h}`)
  return [
    `Group the changed files of a Rein run for review. The change has ${run.writes.length} changed files, too many for one reviewer to read with their design; one rein:reviewer per group will judge them at the same time, each seeing only its own group. A problem that spans two groups is seen by neither, so the grouping is what keeps it in view. Do not review or fix anything.`,
    "",
    `The files, each with where its item of \`## 상세 설계\` lies in ${design}:`,
    ...run.writes.map(f => `- ${f}${at(f)}`),
    ...(handoff.length > 0 ? ["Handoff files (D163), part of the change, outside every repository:", ...handoff.map(h => `- ${h}`)] : []),
    "",
    `Read ${design}: \`## 접근 방법\`, the \`###\` headings and first lines of each item, and \`## 영향 범위\`. Read no item whole. Repositories, for \`git -C <root> diff --stat\` and other read-only git: ${(run.repos ?? []).join(", ") || "none recorded"}. Use Grep to see which file calls, includes or shares a name, key or column with which; open a file only where that does not tell.`,
    "",
    "Put in one group the files a reviewer must read together to judge any of them: a caller and what it calls where the change touches both, a screen and the controller, service, mapper or query behind it, files that change the same key, column, message or setting, a test and the code it tests, a handoff file and the code it goes with. Split where files share nothing the change touches. Make as many groups as the change splits into, each small enough for one reviewer to read its files and their items whole.",
    "",
    `Write ${dir}/${GROUPS_FILE}, whole, once, with Write, in exactly this form: one heading per group, numbered from 1, and its files as listed above, each once. A line under a heading that is not \`- <path>\` is ignored, so a short reason may follow the files.`,
    "",
    "## 묶음 1: <a few words for what the group changes>",
    "",
    "- <path>",
    "- <path>",
    "",
    "## 묶음 2: <...>",
    "",
    "- <path>",
    "",
    "Every changed and handoff file is in exactly one group. When the hook accepts the file, answer with the number of groups in one line and stop.",
  ].join("\n")
}

// review.md and nothing else, and only by the rein:reviewer agent the
// hook recorded, so the main session cannot pass its own code. A split
// review has review-groups.md by the recorded splitter and review-<n>.md
// by group n's recorded reviewer instead.
// Bash is read-only git, unchained, for every loop.
export const review: StageSpec = {
  write(path, c) {
    if (path !== undefined && same(path, `${c.dir}/agent/review.md`)) {
      return c.agentId !== undefined && c.agentId === c.run.reviewer
        ? { allow: true }
        : { deny: "D116: only the rein:reviewer agent spawned in this review stage may write review.md." }
    }
    if (path !== undefined && same(path, `${c.dir}/${GROUPS_FILE}`)) {
      return c.agentId !== undefined && c.agentId === c.run.splitter
        ? { allow: true }
        : { deny: `D116: only the rein:review-splitter spawned in this review stage may write ${GROUPS_FILE}.` }
    }
    const n = groupOf(path, c.dir)
    if (n !== undefined) {
      return c.agentId !== undefined && c.run.reviewGroups?.[n - 1]?.reviewer === c.agentId
        ? { allow: true }
        : { deny: `D116: only the rein:reviewer spawned for group ${n} may write ${groupFile(n)}.` }
    }
    return { deny: `D117: in the review stage only ${c.dir}/agent/review.md may be written, by the rein:reviewer agent.` }
  },

  // the form is checked before the write lands; a refusal carries the
  // hook's rule list so the reviewer can fix it.
  preWrite(tool, input, path, c) {
    const content = typeof input.content === "string" ? input.content : ""
    if (same(path, `${c.dir}/${GROUPS_FILE}`)) {
      if (tool !== "Write") return `D116: write the whole ${GROUPS_FILE} with Write.`
      const parsed = parseGroups(content, groupItems(c.run, c.dir), c.root)
      return parsed.ok ? undefined : `D116: ${GROUPS_FILE}: ${parsed.reason}`
    }
    const n = groupOf(path, c.dir)
    const name = n === undefined ? "agent/review.md" : groupFile(n)
    if (n === undefined && !same(path, `${c.dir}/agent/review.md`)) return undefined
    if (tool !== "Write") return `D116: write the whole ${name} with Write.`
    // the spec check is the whole review's, or group 1's in a split one.
    const parsed = parseReview(content, n === undefined || n === 1)
    return parsed.ok ? undefined : `D116: ${parsed.reason}`
  },

  bash: (command, c) => readOnly(command, c.run.repos ?? [], c.root),

  toolRule: "D117",

  artifacts: run => ["agent/review.md", GROUPS_FILE, ...(run.reviewGroups ?? []).map((_, i) => groupFile(i + 1))],
}

// the group a path is the review file of, if any.
function groupOf(path: string | undefined, dir: string): number | undefined {
  if (path === undefined) return undefined
  const name = /\/review-(\d+)\.md$/.exec(path)?.[1]
  return name !== undefined && same(path, `${dir}/${groupFile(Number(name))}`) ? Number(name) : undefined
}

// review.md of a split review, as the hook writes it once every group has
// its verdict: one line per group, then the whole file of each that failed.
export function joinedReview(run: Run, failed: Record<number, string>): string {
  const groups = run.reviewGroups ?? []
  const rows = groups.map((g, i) => `- 묶음 ${i + 1} (${g.title}): ${g.verdict?.pass ? "통과" : "실패"} — ${groupFile(i + 1)}`)
  const bodies = Object.entries(failed).map(([n, text]) => `# 묶음 ${n}: ${groups[Number(n) - 1]?.title ?? ""}\n\n${text.trim()}\n`)
  return ["# 리뷰 묶음 판정", "", ...rows, "", ...bodies].join("\n")
}

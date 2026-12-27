import { parseGrade, parseImpacts, type GradeDim } from "../lib/parse.ts"
import { BREAK_VERDICT, SPEC_VERDICT } from "../lib/layout.ts"
import { ASIS_FILE, TOBE_FILE } from "../lib/mockup.ts"
import { DRIFT_FILE } from "../lib/knowledge.ts"
import { same } from "../lib/paths.ts"
import { quoted } from "../lib/quote.ts"
import type { Grade, StageSpec } from "../lib/state.ts"
import { completionLine, sectionText } from "./qaIntegration.ts"

// the Rein agents' row in spec: grade.md only, by the rein:grader the hook
// recorded for the current 1-spec.md; agent/tobe.html only, by the
// rein:sketcher it recorded last, and agent/asis.html only, by the rein:as-is
// it recorded last, with agent/knowledge-drift.md (register.ts refuses their
// every other tool, and joins the two into 1-mockup.html). The main session writes 1-spec.md as it
// likes; the run leaves spec through advance.
export const spec: StageSpec = {
  write(path, c) {
    if (c.agentId !== undefined && c.agentId === c.run.sketcher) {
      return path !== undefined && same(path, `${c.dir}/${TOBE_FILE}`) ? { allow: true } : { deny: `the sketcher writes ${c.dir}/${TOBE_FILE} and nothing else; the hook makes 1-mockup.html from it.` }
    }
    if (c.agentId !== undefined && c.agentId === c.run.asIs) {
      return path !== undefined && (same(path, `${c.dir}/${ASIS_FILE}`) || same(path, `${c.dir}/${DRIFT_FILE}`)) ? { allow: true } : { deny: `rein:as-is writes ${c.dir}/${ASIS_FILE} and nothing else.` }
    }
    if (c.agentId !== undefined && c.agentId === c.run.sketchCheck?.agent) {
      return path !== undefined && same(path, `${c.dir}/${SPEC_VERDICT}`) ? { allow: true } : { deny: `the layout verifier writes ${c.dir}/${SPEC_VERDICT} and nothing else.` }
    }
    if (c.agentId !== undefined && c.agentId === c.run.breakCheck?.agent) {
      return path !== undefined && same(path, `${c.dir}/${BREAK_VERDICT}`) ? { allow: true } : { deny: `the mockup checker writes ${c.dir}/${BREAK_VERDICT} and nothing else.` }
    }
    if (path !== undefined && same(path, `${c.dir}/agent/grade.md`)) {
      return c.agentId !== undefined && c.agentId === c.run.grader
        ? { allow: true }
        : { deny: "D175: only the rein:grader agent spawned for the current 1-spec.md may write grade.md." }
    }
    return { deny: `D175: the grader writes ${c.dir}/agent/grade.md and nothing else.` }
  },

  // the form is checked before the write lands.
  preWrite(tool, input, path, c) {
    if (!same(path, `${c.dir}/agent/grade.md`)) return undefined
    if (tool !== "Write") return "D175: write the whole grade.md with Write."
    const parsed = parseGrade(typeof input.content === "string" ? input.content : "", DIMENSIONS.map(d => d.name))
    return parsed.ok ? undefined : `D175: ${parsed.reason}`
  },

  artifacts: ["agent/grade.md", TOBE_FILE, ASIS_FILE, SPEC_VERDICT, BREAK_VERDICT],
}

// the sketcher's whole task, built by the hook at agent.spawn in place of
// whatever the main session wrote, so nothing of the conversation reaches it.
// Every drawing is the same: the to-be of each screen, redrawn as answers
// come in, on the as-is rein:as-is drew once.
export function sketcherTask(dir: string, redraw: string[] = [], last = false): string {
  return [
    `Draw the to-be of ${dir}/1-mockup.html. You did not see the conversation that produced the spec: draw only what ${dir}/1-spec.md says, what the planning document's pictures it names show, and the as-is in ${dir}/${ASIS_FILE}. You read no code.`,
    "",
    `Read ${dir}/1-spec.md first, then ${dir}/${ASIS_FILE} when it exists: the as-is of each screen of \`## 화면\`, drawn already, with the service's look in its <style>.`,
    "Write the page whole: the to-be of each screen of `## 화면`, with `<!-- rein:as-is <id> -->` where its as-is goes (for a new screen, the id of the screen it follows); the hook puts the as-is there. Each [?] of 1-spec.md is a yellow pin on the to-be where it belongs, and each line of ## 미해결 질문 a red pin. Where `## 요구사항` names a picture of the screen (its `원본:` line, a file in the run folder), open it with Read and draw the to-be's layout as the picture lays it out, with `<!-- to-be source: <its path relative to the run folder> (<page>) -->` inside that screen's section. Read cannot open a `.pptx`: for one, open the PDF of the same name beside it (`<name>.pdf`) and name that PDF in the comment. When there is no such PDF, draw from `## 요구사항` and say on the `spec에 없음:` line that the picture could not be opened.",
    "Each line of `## 요구사항` ends with the element it is about, `[<data-id>]` (`[<screen id>/<data-id>]` when `## 화면` has several screens; `-` is the whole screen): give that element this data-id.",
    "What the to-be needs and none of these says (a label, a value, a rule), leave as it is in the as-is and name it on the `spec에 없음:` line of your answer; never make it up.",
    ...(last ? [`Your last drawing is ${dir}/${TOBE_FILE}, already checked. Read it before you draw and start from it: change what 1-spec.md or the as-is now says differently (a screen whose as-is it does not place yet is drawn again on that as-is), and keep the rest as it is; what the checks had you fix stays fixed.`] : []),
    ...redraw,
    "",
    `Write ${dir}/${TOBE_FILE}, whole, with Write; the hook refuses every other write and every tool but Read and Write, and makes ${dir}/1-mockup.html from it and the as-is. Then answer in the form your instructions give, and stop.`,
  ].join("\n")
}

// one row of 1-spec.md's `## 화면`: `| id | 이름 | URL | 진입 파일 | 종류 |`.
// follows: the screen a new screen follows (`새 화면, 따를 화면 <id>`).
export type ScreenRow = { id: string; kind: string; follows?: string }

// the rows of `## 화면`, its header and separator left out.
export function screenRows(text: string): ScreenRow[] {
  return (sectionText(text, "화면")?.split(/\r?\n/) ?? [])
    .filter(l => l.trim().startsWith("|"))
    .map(l => l.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim()))
    .filter(cells => !cells.every(c => /^:?-+:?$/.test(c)))
    .slice(1)
    .filter(cells => (cells[0] ?? "") !== "")
    .map(cells => {
      const kind = cells[4] ?? ""
      const follows = /따를\s*화면\s*`?#?([^\s`,)]+)/.exec(kind)?.[1]
      return { id: cells[0]!.replace(/^`?#?|`$/g, ""), kind, ...(follows ? { follows } : {}) }
    })
}

// the screens whose as-is the mockup shows: each changed screen, and the
// screen each new screen follows. A new screen that follows none has no as-is.
export function asIsWanted(rows: ScreenRow[]): string[] {
  return [...new Set(rows.flatMap(r => (r.follows ? [r.follows] : r.kind.startsWith("변경") ? [r.id] : [])))]
}

// rein:as-is's whole task, built by the hook at agent.spawn: `## 화면` cut
// out of 1-spec.md, never the rest of it. draw: the screens agent/asis.html
// lacks; none means the user said a drawn one differs from the real screen,
// and the main session's words (note) name it.
export function asIsTask(dir: string, specText: string, draw: string[], drawn: string[], note: string): string {
  const what = draw.length > 0
    ? [`Draw the as-is of ${draw.map(id => `#${id}`).join(", ")}: each screen as the code shows it now, whole.`]
    : ["The user says the as-is of a screen differs from the real one. The main session's words, which name the screen and what differs:", quoted(note), "Draw again the screens they name, and only those, from the code."]
  return [
    `Draw the as-is screens of ${dir}/1-mockup.html into ${dir}/${ASIS_FILE}. You see neither 1-spec.md nor the conversation, only the screens of the run below; never read 1-spec.md.`,
    "",
    ...what,
    "",
    "The screens of the run, as the main session listed them (`## 화면` of 1-spec.md):",
    "",
    sectionText(specText, "화면") ?? "",
    "",
    ...(drawn.length > 0 ? [`${dir}/${ASIS_FILE} has the as-is of ${drawn.map(id => `#${id}`).join(", ")} already. Keep every section you are not asked to draw as it is: change the file with Edit, one section at a time.`, ""] : []),
    `Write ${dir}/${ASIS_FILE} with Write, or change it with Edit; the hook refuses every other write and every tool but Read, Grep, Glob, Write and Edit. Then answer in the form your instructions give, and stop.`,
  ].join("\n")
}

// the kinds of work a spec is, from `유형:` in its front matter; each
// weighs the dimensions and words their anchors its own way.
export const TYPES = ["feature", "bugfix", "improvement"] as const
export type SpecType = (typeof TYPES)[number]

// `유형:` of 1-spec.md's front matter, or undefined when it is none of TYPES.
export function specType(text: string): SpecType | undefined {
  const value = frontValue(text, "유형")
  return TYPES.find(t => t === value)
}

// what a score of 0.2, 0.6 and 1.0 looks like.
type Anchors = readonly [string, string, string]
type Dimension = { name: string; fact: boolean; asks: string; weight: Record<SpecType, number>; anchors: Record<SpecType, Anchors> }
const same3 = (a: Anchors): Record<SpecType, Anchors> => ({ feature: a, bugfix: a, improvement: a })

// what the grader scores, the weights of each type summing to 1. A fact is
// filled from the code, official documents or data, never decided by the user.
export const DIMENSIONS: Dimension[] = [
  {
    name: "문제", fact: false, asks: "what is wrong, for whom, and why it matters, with one reading only",
    weight: { feature: 0.2, bugfix: 0.3, improvement: 0.2 },
    anchors: {
      feature: ["only a wish (\"add X\"), with no user or reason", "who needs it and what they get, but the reason or the user reads more than one way", "who needs it, what they cannot do today and why it matters, with one reading only"],
      bugfix: ["a symptom with no screen, entry point or steps", "the symptom and where it shows, but the input data or the steps to reproduce it are unclear", "the entry point, the input and the steps, so a third party reproduces it as written, and the actual result as concrete values, messages or screen states"],
      improvement: ["\"improve X\" with no current pain", "a direction (faster, simpler) but not what is wrong today in observable terms", "what is wrong today as observable behaviour, for whom, and why it matters"],
    },
  },
  {
    name: "완료 판정", fact: false, asks: "the `## 완료 판정` line states behaviour someone can observe and check, with nothing left to choose, for every result `## 문제` lists under `결과물` but those marked 제외 (a result the line leaves out is a gap)",
    weight: { feature: 0.3, bugfix: 0.25, improvement: 0.25 },
    anchors: {
      feature: ["no line, or \"works correctly\"", "the behaviour is named, but a value, a message or a condition is left open", "one line of observable behaviour: what a person does and what they see, with its values, nothing left to choose"],
      bugfix: ["no line, or only \"fixed\" or \"no error\"", "the expected result is named, but in words that do not compare (\"shows correctly\")", "under the reproduction's conditions, the expected screen, values or data state, concrete enough to compare with the actual result"],
      improvement: ["no line, or \"improved\"", "a direction (\"faster\", \"clearer\") with no measure or observable change", "the behaviour or layout after the change, observable, with its measure when it is about speed or size"],
    },
  },
  {
    name: "경계 조건", fact: false, asks: "which edge cases (empty or missing input, boundary values, failure paths, concurrent use, where the change applies and where it does not, what a new action that saves or links data needs before it runs and does when its value is empty or 0) must hold when the work is done: named in the completion line in words about what changes, or plainly outside the request. What the change does not touch is not an edge case of the completion line: its look or behaviour as it is today stays out of it",
    weight: { feature: 0.2, bugfix: 0.15, improvement: 0.15 },
    anchors: {
      ...same3(["no edge case named or ruled out", "some edge cases named, but the failure paths or where the change does not apply are not settled", "every edge case that matters is named in the completion line or plainly outside the request"]),
      bugfix: ["no word on when it happens", "the screen only, not the conditions", "the conditions it happens under (permission, data state, always or sometimes) and the cases the fix does not apply to, in the completion line or plainly outside the request"],
    },
  },
  {
    name: "현행 동작", fact: true, asks: "how it works today, the places involved as path:line, and the edge cases found with whether the code handles them",
    weight: { feature: 0.1, bugfix: 0.2, improvement: 0.2 },
    anchors: {
      feature: ["nothing about today", "the screens or code the feature joins described, without path:line", "the screens or code the feature joins or follows, as path:line, and the edge cases found with whether the code handles them"],
      bugfix: ["nothing about today", "the code path described without path:line, or not traced to where it goes wrong", "the code path the symptom goes through as path:line, where it goes wrong, and the edge cases found with whether the code handles them"],
      improvement: ["nothing about today", "described without path:line", "how it works today, the places involved as path:line, and the edge cases found with whether the code handles them"],
    },
  },
  {
    name: "영향 범위", fact: true, asks: "what relies on the code to change, one path per line, or a plain 없음",
    weight: { feature: 0.2, bugfix: 0.1, improvement: 0.2 },
    anchors: same3(["missing", "module names only, or paths without what relies on them", "one `path — what relies on it` line per path (a dependent made of several files gets a line for each), or a plain 없음"]),
  },
]

// the rows `## 범위` always has: the parts of a system a change can reach
// beyond the code it touches. A domain's knowledge may add rows.
export const SCOPE_ROWS = ["화면·UI", "API·엔드포인트", "데이터 스키마·마이그레이션", "배치·예약 작업", "권한·설정", "내보내기·보고서", "외부 연동"]

export const THRESHOLD = 0.25 // the highest ambiguity that passes
export const EVERY = 3 // lines of `## 결정 트리` the user closes between grades
const CITED = 0.4 // the most a dimension scores without a quote found in 1-spec.md

// the grader's whole task, built by the hook at agent.spawn in place of
// whatever the main session wrote, so nothing of the conversation reaches it.
export function graderTask(dir: string, type: SpecType): string {
  return [
    "Grade how ambiguous a Rein spec is (D175). You did not see the conversation that produced it, and you judge only what the file says: what 1-spec.md does not say does not exist.",
    "",
    `Read ${dir}/1-spec.md, and nothing else; the hook refuses every other read and every other tool.`,
    "",
    `The spec is a ${type} (\`유형:\` in its front matter); score it by the anchors for that type below.`,
    "Score each dimension from 0 to 1, with at most two decimals. 1: a reader of the file alone finds a single reading and nothing to ask. Each dimension has three anchors, for 0.2, 0.6 and 1.0; a spec between two anchors scores between them. When unsure, score lower.",
    ...DIMENSIONS.flatMap(d => [`- ${d.name}: ${d.asks}.`, ...d.anchors[type].map((a, i) => `  - ${["0.2", "0.6", "1.0"][i]}: ${a}.`)]),
    "",
    `Cite the words of 1-spec.md that support each score in \`근거:\` lines, one quote per line, copied exactly. A dimension with no quote the hook finds in 1-spec.md word for word counts at most ${CITED}. \`[?]\` marks something undecided: count it as a blank, and never quote a line holding \`[?]\`. \`## 결정 트리\` is the record of the questions asked: score and quote only the other sections. \`빈칸:\` is the dimension's first gap, as one sentence a question could answer: what is missing or can be read more than one way; \`없음\` when nothing is. Do not add the scores up; the hook does.`,
    "",
    `Write ${dir}/agent/grade.md, whole, once, with Write, in exactly this form, one section per dimension:`,
    "",
    ...DIMENSIONS.flatMap(d => [`## ${d.name}`, "", "점수: <0 to 1>", '근거: "<words copied from 1-spec.md>"', "빈칸: <its first gap, or 없음>", ""]),
    "When the hook accepts the file, answer with the hook's summary, word for word, and stop.",
  ].join("\n")
}

// the `- ...` lines of `## 미해결 질문`: questions the user left open, shown
// at approval; plan writes an assumption for each.
export function openQuestions(text: string): string[] {
  const section = sectionText(text, "미해결 질문")
  return (section?.split(/\r?\n/) ?? []).filter(l => /^\s*[-*]\s+\S/.test(l)).map(l => l.trim())
}

// the lines of `## 결정 트리` still 열림: decisions not asked yet. The user
// puts one off with 미룸; until then the spec is not approved.
export function undecided(text: string): string[] {
  const section = sectionText(text, "결정 트리")
  return (section?.split(/\r?\n/) ?? []).filter(l => /^\s*[-*]\s+\S.*—\s*열림\s*$/.test(l)).map(l => l.trim())
}

// how many lines of `## 결정 트리` the user closed: 결정 or 미룸. A line an
// answer made unneeded (정리됨) was not asked, and follow-ups on one line
// close nothing until it is settled; the grade comes every EVERY of these.
export function closedDecisions(text: string): number {
  const section = sectionText(text, "결정 트리")
  return (section?.split(/\r?\n/) ?? []).filter(l => /^\s*[-*]\s+\S.*—\s*(결정\s*:|미룸(\s|\(|$))/.test(l)).length
}

// what keeps `## 범위` from deciding the scope: no table, a row of
// SCOPE_ROWS left out, or a row whose 상태 is neither 대상 nor 제외 ([?],
// 미확정, empty). Empty when it decides it.
export function scopeGaps(text: string): string[] {
  const rows = (sectionText(text, "범위")?.split(/\r?\n/) ?? [])
    .filter(l => l.trim().startsWith("|"))
    .map(l => l.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim()))
    .filter(cells => !cells.every(c => /^:?-+:?$/.test(c)))
    .slice(1)
  if (rows.length === 0) return ["`## 범위` has no table"]
  return [
    ...SCOPE_ROWS.filter(name => !rows.some(r => r[0] === name)).map(name => `\`## 범위\` has no row ${name}`),
    ...rows.filter(r => !/^(대상|제외)/.test(r[1] ?? "")).map(r => `\`## 범위\` row ${r[0]} is neither 대상 nor 제외`),
  ]
}

const flat = (text: string) => text.replace(/\s+/g, " ").trim()

// the grade as the hook scores it from grade.md and 1-spec.md as it is:
// a dimension whose quotes are missing, not in 1-spec.md word for word, or
// holding [?] is capped; ambiguity = 1 - Σ(score × the type's weight).
export function scoreGrade(dims: GradeDim[], specText: string, type: SpecType, hash: string, asked: number): Grade {
  const text = flat(specText)
  let sum = 0
  const scored = DIMENSIONS.map(d => {
    const g = dims.find(x => x.name === d.name)!
    const cited = g.quotes.length > 0 && g.quotes.every(q => !q.includes("[?]") && flat(q) !== "" && text.includes(flat(q)))
    const score = cited ? g.score : Math.min(g.score, CITED)
    sum += score * d.weight[type]
    return { name: d.name, score, ...(cited ? {} : { capped: true as const }), ...(g.gap ? { gap: g.gap } : {}) }
  })
  // weights summing to 1 in floating point may overshoot it by a hair.
  return { hash, asked, ambiguity: Math.max(0, Math.round((1 - sum) * 1000) / 1000), dims: scored }
}

// under the threshold with no hard gate: `## 범위` decides every row.
export const passes = (grade: Grade, specText: string) => grade.ambiguity <= THRESHOLD && scopeGaps(specText).length === 0

const isFact = (name: string) => DIMENSIONS.some(d => d.name === name && d.fact)

// the grade and what the main session does next. Each grader starts afresh and
// finds the same gaps again, so a failing grade hands over every one, and the
// first that passes after one that did not hands over what is left, once.
export function gradeSummary(grades: Grade[], specText: string): string {
  const grade = grades.at(-1)!
  const scope = scopeGaps(specText)
  const scores = grade.dims.map(d => `${d.name} ${d.score}${d.capped ? " (capped: no quote found)" : ""}`).join(", ")
  const head = `D175: 1-spec.md graded: ambiguity ${grade.ambiguity} (passes at ${THRESHOLD} or less). Scores: ${scores}.`
  const listed = (dims: typeof grade.dims) => [...dims].sort((a, b) => a.score - b.score).map(d => `${d.name}: ${d.gap}`).join("; ")
  if (passes(grade, specText)) {
    const before = grades.at(-2)
    const left = before === undefined || before.ambiguity > THRESHOLD ? grade.dims.filter(d => d.gap) : []
    const gaps = left.length > 0 ? ` The grader still left these gaps: ${listed(left)}. Settle each first; they are handed over only this once. A fact: fill it from where it lives. What another section of 1-spec.md already decides: carry it into the \`## 완료 판정\` line. Only what no one decided: add it to \`## 결정 트리\` and ask the user.` : ""
    const open = undecided(specText)
    if (open.length > 0) return `${head} It passes, but ${open.length} line(s) of \`## 결정 트리\` are still 열림. Ask them from the frontier, up to three lines in one call when none rests on another, before approval; advance refuses until each is decided or put off (미룸).${gaps}`
    return `${head} It passes.${gaps} Tell the user, then follow \`## 마무리\` of the rein:spec skill from its first step (the collator and the drawing again when 1-spec.md changed since) before you call mcp__rein__advance.`
  }
  const facts = grade.dims.filter(d => isFact(d.name) && d.gap)
  const asked = grade.dims.filter(d => !isFact(d.name) && d.gap)
  const steps = [
    ...(scope.length > 0 ? [`Hard gate: ${scope.join("; ")}. Give every row 대상 or 제외 (<why>): from the code where the work plainly does not reach that part, by asking the user where the request leaves it open.`] : []),
    ...(facts.length > 0 ? [`Fill these facts from where they live (this system's code, an outside service's official documents, the data), never by asking the user to decide them: ${facts.map(d => `${d.name}: ${d.gap}`).join("; ")}.`] : []),
    ...(asked.length > 0 ? [`Add each gap below that no line of \`## 결정 트리\` holds yet to it, with the decisions it rests on, then ask the user from the tree's frontier (an 열림 line whose every 선행 is 결정), up to three lines in one call when none rests on another, the weakest dimension first. The gaps: ${listed(asked)}.`] : []),
    `Grade again once the user closed ${EVERY} lines of \`## 결정 트리\` (결정 or 미룸); follow-ups on one line close nothing until it is settled. Write each answer into 1-spec.md before the next question.`,
  ]
  return `${head} ${steps.join(" ")}`
}

// the grade line of the approval question.
export function gradeLine(grade: Grade, specText: string): string {
  if (passes(grade, specText)) return `모호도 ${grade.ambiguity} (기준 ${THRESHOLD} 이하).`
  const weak = [...grade.dims].sort((a, b) => a.score - b.score).slice(0, 2).map(d => `${d.name} ${d.score}`).join(", ")
  const scope = scopeGaps(specText).length
  const over = grade.ambiguity > THRESHOLD ? `모호도 ${grade.ambiguity}, 기준 ${THRESHOLD} 초과` : `모호도 ${grade.ambiguity}`
  return `주의: ${over}. 약한 차원: ${weak}.${scope > 0 ? ` 범위 표에서 정하지 않은 곳 ${scope}개.` : ""}`
}

// the value of `<key>:` in 1-spec.md's front matter, the `---` block
// that opens the file, without the quotes around it; undefined when absent.
export function frontValue(text: string, key: string): string | undefined {
  const lines = text.split(/\r?\n/)
  if (lines[0]?.trim() !== "---") return undefined
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---")
  if (end < 0) return undefined
  const line = lines.slice(1, end).find(l => l.startsWith(`${key}:`))
  return line?.slice(key.length + 1).trim().replace(/^(["'])(.*)\1$/, "$2")
}

// the branch of `브랜치:` in the front matter, which the run's worktrees
// start from and land goes into, where a repository has it; undefined when
// absent, empty or 없음 (each repository's HEAD, as before).
export function specBranch(text: string): string | undefined {
  const v = frontValue(text, "브랜치")
  return v && v !== "없음" ? v : undefined
}

// a `참조:` in the front matter with a value (the reference, or 없음).
export function referenced(text: string): boolean {
  return (frontValue(text, "참조") ?? "") !== ""
}

// what the person is not asked to approve without: a line
// under `## 완료 판정` (qa checks against it), a `참조:` in the front matter
// with the reference or 없음 (land's commit title), and a `## 영향 범위` section with
// a `- <path> — <what relies on it>` line per affected path or 없음 (plan
// answers each). undefined when all are there.
export function specProblem(text: string): string | undefined {
  const missing: string[] = []
  if (completionLine(text) === undefined) missing.push("a line under `## 완료 판정` (D36)")
  if (!referenced(text)) missing.push("a `참조:` line in the front matter with the issue or ticket number, or 없음 (D96, D215)")
  const impacts = parseImpacts(text)
  if (impacts === undefined || (impacts.items.length === 0 && !impacts.none)) {
    missing.push("a `## 영향 범위` section with a `- <path> — <what relies on the code to change>` line per affected path, or 없음 (D155)")
  }
  return missing.length > 0 ? `1-spec.md is missing ${missing.slice(0, -1).join(", ")}${missing.length > 1 ? " and " : ""}${missing.at(-1)}` : undefined
}

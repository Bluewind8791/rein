import { resolve, same } from "./paths.ts"

export type PlanParse = { ok: true; files: string[]; handoff: string[] } | { ok: false; rule: string; reason: string }

// the files of agent/plan.md's `## 상세 설계`, one per `### <path>` item
// (a heading that names no single path is left out), and the names of its
// `## 넘길 것`. Only `## 넘길 것` is judged, since build writes what it
// names; the rest of the design is the reviewer's to judge. Fenced code is
// skipped. Item paths resolve against root.
export function parsePlan(text: string, root: string): PlanParse {
  const lines = unfenced(text)
  const start = lines.findIndex(l => /^##\s+상세 설계\s*$/.test(l))
  const end = start < 0 ? -1 : lines.findIndex((l, i) => i > start && /^##\s/.test(l))
  const files: string[] = []
  for (const line of start < 0 ? [] : lines.slice(start + 1, end < 0 ? undefined : end)) {
    const head = /^###\s+(.*)$/.exec(line)
    const named = head ? itemPath(head[1]!) : undefined
    if (named === undefined) continue
    const path = resolve(named, root)
    if (!files.some(f => same(f, path))) files.push(path)
  }
  const handoff = parseHandoff(lines)
  if ("reason" in handoff) return { ok: false, rule: "D163", reason: handoff.reason }
  return { ok: true, files, handoff: handoff.names }
}

// a handoff file is one plain file name in the run's handoff/ folder.
export const handoffName = (name: string) => /^[^\\/:*?"<>|\s.][^\\/:*?"<>|\r\n]*$/.test(name) && !/[. ]$/.test(name)

// the optional `## 넘길 것` section, what build writes for the person to
// apply outside the repositories (a DB script, say): `### <file name>`
// items, each with a line saying what the person does with it.
function parseHandoff(lines: string[]): { names: string[] } | { reason: string } {
  const start = lines.findIndex(l => /^##\s+넘길 것\s*$/.test(l))
  if (start < 0) return { names: [] }
  const end = lines.findIndex((l, i) => i > start && /^##\s/.test(l))
  const items: { heading: string; name: string | undefined; said: boolean }[] = []
  for (const line of lines.slice(start + 1, end < 0 ? undefined : end)) {
    const head = /^###\s+(.*)$/.exec(line)
    if (head) {
      const name = /^\s*(?:`([^`]+)`|(\S+))\s*$/.exec(head[1]!)
      const named = (name?.[1] ?? name?.[2])?.trim()
      items.push({ heading: head[1]!.trim(), name: named !== undefined && handoffName(named) ? named : undefined, said: false })
    } else if (line.trim() !== "" && items.length > 0) items.at(-1)!.said = true
  }
  if (items.length === 0) return { reason: "`## 넘길 것` has no `### <file name>` item; drop the section or add one." }
  const bad = items.filter(i => i.name === undefined).map(i => `\`### ${i.heading}\``)
  if (bad.length > 0) return { reason: `these \`## 넘길 것\` headings are not one plain file name (no folder, none of / \\ : * ? " < > |, not starting with a dot or space): ${bad.join(", ")}.` }
  const silent = items.filter(i => !i.said).map(i => i.name)
  if (silent.length > 0) return { reason: `these \`## 넘길 것\` items do not say what the person does with the file: ${silent.join(", ")}.` }
  const names: string[] = []
  for (const i of items) if (!names.some(n => n.toLowerCase() === i.name!.toLowerCase())) names.push(i.name!)
  return { names }
}

export type Impacts = { items: { path: string; rest: string }[]; none: boolean }

// the `## 영향 범위` section of 1-spec.md or agent/plan.md. Each bullet is
// `- <path> — <text>`, the path backticked or the first token, a `:line`
// suffix dropped; none when a line says 없음. undefined when the section is
// absent.
export function parseImpacts(text: string): Impacts | undefined {
  const lines = unfenced(text)
  const start = lines.findIndex(l => /^##\s+영향 범위\s*$/.test(l))
  if (start < 0) return undefined
  const end = lines.findIndex((l, i) => i > start && /^##\s/.test(l))
  const impacts: Impacts = { items: [], none: false }
  for (const line of lines.slice(start + 1, end < 0 ? undefined : end)) {
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line)?.[1]?.trim()
    if (bullet === undefined) {
      if (/^없음(?:\s|[.—–-]|$)/.test(line.trim())) impacts.none = true
      continue
    }
    const m = /^(?:`([^`]+)`|(\S+))(.*)$/.exec(bullet)
    const path = (m?.[1] ?? m?.[2] ?? "").trim().replace(/:(?:\d+(?:-\d+)?)?$/, "")
    if (path === "없음") impacts.none = true
    else if (path !== "") impacts.items.push({ path, rest: (m?.[3] ?? "").replace(/^\s*(?:[—–]+|-+|:)?\s*/, "").trim() })
  }
  return impacts
}

// one check of the design's `## e2e 확인`, as it runs: its title and
// kind for the person (absent in a plan from before they were asked for),
// the app of config `e2e.apps` it opens, the page it looks at and the menus
// that reach it (absent in a plan from before they were asked for), what to
// do there and what must show (one item per line), why the data was chosen,
// when it says, whether it saves, its own time limit in minutes, when it
// sets one, the account it logs in as, when it names one (the app's
// login says how, a shared password, say), and the design and handoff files
// its screen runs on, when it names them: a pass of the check stands while
// none of them changes. evidence, the `- 증거:` lines: what a screenshot
// cannot show, each with its kind, for the ego driver.
// data, the `- 데이터 조건:` lines (one item per line): what the data of
// 할 일 must be for the check to show its 기대; the ego driver checks it
// and finds or makes other data when it no longer holds.
export type Check = { name: string; title?: string; app: string; page?: string; route?: string; todo: string; expect: string; data?: string; reference?: string; saves: boolean; minutes?: number; account?: string; files?: string[]; evidence?: Evidence[]; repo?: string }

// a check's steps or expectation as its items, one per line; a check from
// before they were lists is one item.
export const itemsOf = (text: string) => text.split("\n")

// steps or an expectation after `- <label>: ` on a markdown line: one item
// as it is, more each on its own line under it, numbered or not.
export function listed(text: string, numbered: boolean, indent = "  "): string {
  const items = itemsOf(text)
  return items.length === 1 ? items[0]! : items.map((x, i) => `\n${indent}${numbered ? `${i + 1}.` : "-"} ${x}`).join("")
}

// the kinds a `- 증거:` line may name.
export const EVIDENCE_KINDS = ["측정", "앱 상태", "서버 응답", "네트워크", "콘솔", "다운로드", "snapshot"] as const
export type Evidence = { kind: (typeof EVIDENCE_KINDS)[number]; text: string }

// a check name is a slug, the name of its evidence folder.
const checkName = (name: string) => name.length <= 40 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)

// the `## e2e 확인` section: `### <name>` items (a slug, at most 40
// characters), each with one line of `- 제목:`,
// `- 앱:`, `- 페이지:`, `- 경로:`, `- 할 일:`, `- 기대:` (each of these two
// with its value, or empty with indented `- ` or `1.` items under it) and
// `- 저장: 없음|있음`, and optionally `- 데이터 조건:` (in the same two
// forms), `- 참고: <why this data>`,
// `- 시간: <minutes, 1 to 60>`,
// `- 계정: <account>`, `- 파일: <file>[, <file>...]` (on one line or
// more, the files as the design names them) and `- 증거: <kind> — <what>` (on
// any number of lines); or the line `없음` alone, nothing to check. undefined when the section is absent.
export function parseChecks(text: string): { checks: Check[] } | { reason: string } | undefined {
  const lines = unfenced(text)
  const start = lines.findIndex(l => /^##\s+e2e 확인\s*$/.test(l))
  if (start < 0) return undefined
  const end = lines.findIndex((l, i) => i > start && /^##\s/.test(l))
  const items: { name: string; fields: Record<string, string[]>; lists: Record<string, string[]> }[] = []
  let none = false
  // the items of the `- 할 일:`, `- 기대:` or `- 데이터 조건:` line just
  // above, while its indented items go on.
  let open: string[] | undefined
  for (const line of lines.slice(start + 1, end < 0 ? undefined : end)) {
    const item = open && /^\s+(?:[-*]|\d+[.)])\s+(.*?)\s*$/.exec(line)
    if (item) {
      if (item[1] !== "") open!.push(item[1]!)
      continue
    }
    open = undefined
    const head = /^###\s+(.*)$/.exec(line)
    if (head) {
      items.push({ name: head[1]!.replace(/`/g, "").trim(), fields: {}, lists: {} })
      continue
    }
    // 구분 (변경 or 대조) is read so that a plan from before it went is not
    // refused, and nothing uses it.
    const field = /^\s*[-*]\s+(제목|구분|앱|페이지|경로|할 일|기대|데이터 조건|참고|저장|시간|계정|파일|증거|저장소)\s*:\s*(.*?)\s*$/.exec(line)
    if (field && items.length > 0) {
      const { fields, lists } = items.at(-1)!
      const key = field[1]!
      fields[key] = [...(fields[key] ?? []), field[2]!]
      if ((key === "할 일" || key === "기대" || key === "데이터 조건") && field[2] === "") open = lists[key] = []
    } else if (items.length === 0 && /^없음(?:\s|[.—–-]|$)/.test(line.trim())) none = true
  }
  const form = `Each check is \`### <name>\` (lowercase letters, digits and single hyphens, at most 40 characters) with one line each of \`- 제목: <what it looks at, in a few words>\`, \`- 앱: <an app of config e2e.apps>\`, \`- 페이지: <the page it looks at>\`, \`- 경로: <the menus that reach it, as A > B > C>\`, \`- 할 일:\` (the steps, each on its own indented \`1.\` line under it), \`- 기대:\` (what must show, each part on its own indented \`- \` line under it) and \`- 저장: 없음\` or \`- 저장: 있음\`, and optionally \`- 데이터 조건:\` (what the data of 할 일 must be for the check to show its 기대, each condition on its own indented \`- \` line under it), \`- 참고: <why this data, what the screen does not show>\`, \`- 시간: <minutes, 1 to 60>\`, \`- 계정: <the account to log in as>\`, \`- 파일: <file>[, <file>...]\` (the design or handoff files the screen runs on), \`- 저장소: <repository>\` (the repository of the app when the run does not change it, an app shell) and \`- 증거: <kind> — <what to record>\` lines, the kind one of ${EVIDENCE_KINDS.join(", ")}. With no screen to check, the section holds only the line \`없음\`.`
  if (items.length === 0) return none ? { checks: [] } : { reason: `\`## e2e 확인\` has no \`### <name>\` check and no line \`없음\`. ${form}` }
  const bad = items.filter(i => !checkName(i.name)).map(i => `\`### ${i.name}\``)
  if (bad.length > 0) return { reason: `these check names are not a slug: ${bad.join(", ")}. ${form}` }
  const twice = items.map(i => i.name).filter((n, i, all) => all.indexOf(n) !== i)
  if (twice.length > 0) return { reason: `these check names appear more than once: ${[...new Set(twice)].join(", ")}.` }
  const wrong: string[] = []
  const checks: Check[] = []
  for (const { name, fields, lists } of items) {
    // a value on its line, or the items under an empty `- 할 일:`,
    // `- 기대:` or `- 데이터 조건:`, one per line.
    const one = (key: string) => (fields[key]?.length !== 1 ? undefined : fields[key]![0] !== "" ? fields[key]![0] : lists[key]?.length ? lists[key]!.join("\n") : undefined)
    const missing = ["제목", "앱", "페이지", "경로", "할 일", "기대", "저장"].filter(k => one(k) === undefined)
    if (missing.length > 0) wrong.push(`${name} needs exactly one non-empty line of ${missing.map(k => `\`- ${k}:\``).join(", ")}`)
    const data = one("데이터 조건")
    if (fields["데이터 조건"] !== undefined && data === undefined) wrong.push(`${name} needs at most one \`- 데이터 조건:\` line, with its conditions`)
    const reference = one("참고")
    if (fields["참고"] !== undefined && reference === undefined) wrong.push(`${name} needs at most one non-empty \`- 참고:\` line`)
    const saves = one("저장")
    if (saves !== undefined && saves !== "없음" && saves !== "있음") wrong.push(`${name} says \`- 저장: ${saves}\`, not 없음 or 있음`)
    const time = fields["시간"]
    const minutes = time === undefined ? undefined : Number(time[0])
    if (time !== undefined && !(time.length === 1 && /^\d+$/.test(time[0]!) && minutes! >= 1 && minutes! <= 60)) wrong.push(`${name} needs at most one \`- 시간:\` line, a whole number of minutes from 1 to 60`)
    const account = one("계정")
    if (fields["계정"] !== undefined && account === undefined) wrong.push(`${name} needs at most one non-empty \`- 계정:\` line`)
    const repo = one("저장소")?.replace(/`/g, "").trim()
    if (fields["저장소"] !== undefined && !repo) wrong.push(`${name} needs at most one non-empty \`- 저장소:\` line`)
    const files = fields["파일"]?.flatMap(v => v.split(",")).map(f => f.replace(/`/g, "").trim())
    if (files?.some(f => f === "")) wrong.push(`${name} has an empty file on a \`- 파일:\` line`)
    const evidence = fields["증거"]?.map(evidenceOf)
    for (const [i, e] of (evidence ?? []).entries()) if (e === undefined) wrong.push(`${name} has \`- 증거: ${fields["증거"]![i]}\`, not \`<kind> — <what>\` with a kind of ${EVIDENCE_KINDS.join(", ")}`)
    const named = evidence?.filter((e): e is Evidence => e !== undefined)
    checks.push({ name, title: one("제목") ?? "", app: one("앱") ?? "", page: one("페이지") ?? "", route: one("경로") ?? "", todo: one("할 일") ?? "", expect: one("기대") ?? "", ...(data !== undefined ? { data } : {}), ...(reference !== undefined ? { reference } : {}), saves: saves === "있음",...(minutes !== undefined ? { minutes } : {}), ...(account !== undefined ? { account } : {}), ...(files !== undefined ? { files } : {}), ...(named?.length ? { evidence: named } : {}), ...(repo ? { repo } : {}) })
  }
  if (wrong.length > 0) return { reason: `in \`## e2e 확인\`: ${wrong.join("; ")}. ${form}` }
  return { checks }
}

// one `- 증거:` value, `<kind> — <what>` (an en dash or a hyphen too).
function evidenceOf(value: string): Evidence | undefined {
  const m = /^(.+?)\s+[—–-]\s+(.+)$/.exec(value)
  const kind = EVIDENCE_KINDS.find(k => k === m?.[1]?.trim())
  return kind && m ? { kind, text: m[2]!.trim() } : undefined
}

// one screen of the design's `## 배치 대조`: the `.screen` id of its to-be
// in 1-mockup.html, the page and the menus that reach it, and what in it to
// compare. The person compares it by hand in integration qa. saves, when
// the to-be shows only with saved data: 경로 makes that data and puts it back.
// app, when the item names it: the app of e2e.apps the screen is shown in.
export type Layout = { anchor: string; app?: string; page: string; route: string; look: string; saves?: true }

// the `## 배치 대조` section: `### <anchor>` items, each with one line of
// `- 페이지:`, `- 경로:` and `- 볼 곳:`, and optionally `- 앱:` and
// `- 저장: 있음|없음` (no line is 없음); or the line `없음` alone. undefined
// when the section is absent.
export function parseLayouts(text: string): { layouts: Layout[] } | { reason: string } | undefined {
  const lines = unfenced(text)
  const start = lines.findIndex(l => /^##\s+배치 대조\s*$/.test(l))
  if (start < 0) return undefined
  const end = lines.findIndex((l, i) => i > start && /^##\s/.test(l))
  const items: { anchor: string; fields: Record<string, string[]> }[] = []
  let none = false
  for (const line of lines.slice(start + 1, end < 0 ? undefined : end)) {
    const head = /^###\s+(.*)$/.exec(line)
    if (head) {
      items.push({ anchor: head[1]!.replace(/`/g, "").replace(/^#/, "").trim(), fields: {} })
      continue
    }
    const field = /^\s*[-*]\s+(앱|페이지|경로|볼 곳|저장)\s*:\s*(.*?)\s*$/.exec(line)
    if (field && items.length > 0) (items.at(-1)!.fields[field[1]!] ??= []).push(field[2]!)
    else if (items.length === 0 && /^없음(?:\s|[.—–-]|$)/.test(line.trim())) none = true
  }
  const form = "Each screen is `### <its .screen id in 1-mockup.html>` with an optional `- 앱: <the app of config e2e.apps that shows the screen>`, one line each of `- 페이지: <the page>`, `- 경로: <the menus that reach it, as A > B > C>` and `- 볼 곳: <what of its layout to compare>`, and `- 저장: 있음` when the to-be shows only with saved data (경로 then saves it and puts it back, or says what data it leaves behind). With no to-be screen in 1-mockup.html, the section holds only the line `없음`, or is left out."
  if (items.length === 0) return none ? { layouts: [] } : { reason: `\`## 배치 대조\` has no \`### <anchor>\` screen and no line \`없음\`. ${form}` }
  const twice = items.map(i => i.anchor).filter((a, i, all) => all.indexOf(a) !== i)
  if (twice.length > 0) return { reason: `these screens appear more than once in \`## 배치 대조\`: ${[...new Set(twice)].join(", ")}.` }
  const wrong: string[] = []
  const layouts: Layout[] = []
  for (const { anchor, fields } of items) {
    const one = (key: string) => (fields[key]?.length === 1 && fields[key]![0] !== "" ? fields[key]![0] : undefined)
    const missing = ["페이지", "경로", "볼 곳"].filter(k => one(k) === undefined)
    if (missing.length > 0) wrong.push(`${anchor} needs exactly one non-empty line of ${missing.map(k => `\`- ${k}:\``).join(", ")}`)
    const saves = one("저장")
    if (fields["저장"] !== undefined && saves !== "있음" && saves !== "없음") wrong.push(`${anchor} needs at most one \`- 저장:\` line, 있음 or 없음`)
    const app = one("앱")
    layouts.push({ anchor, ...(app !== undefined ? { app } : {}), page: one("페이지") ?? "", route: one("경로") ?? "", look: one("볼 곳") ?? "", ...(saves === "있음" ? { saves: true as const } : {}) })
  }
  if (wrong.length > 0) return { reason: `in \`## 배치 대조\`: ${wrong.join("; ")}. ${form}` }
  return { layouts }
}

// the ids of 1-mockup.html's `.screen` sections that draw a to-be: an
// element of class `after` inside them, as rein:sketcher draws it.
export function toBeScreens(html: string): string[] {
  const ids: string[] = []
  for (const part of html.replace(/<!--[\s\S]*?-->/g, "").split(/<section\b/i).slice(1)) {
    const tag = part.slice(0, part.indexOf(">"))
    const id = /\bid\s*=\s*"([^"]+)"/i.exec(tag)?.[1]
    const screen = /\bclass\s*=\s*"(?:[^"]*\s)?screen(?:\s[^"]*)?"/i.test(tag)
    const close = part.search(/<\/section>/i)
    const body = close < 0 ? part : part.slice(0, close)
    if (id && screen && /\bclass\s*=\s*"(?:[^"]*\s)?after(?:\s[^"]*)?"/i.test(body)) ids.push(id)
  }
  return ids
}

// the width of each .screen section's `.phone` frame (its inline
// `width: Npx`, else the template's 390), by the section's id; a section
// with no frame is a desktop screen and is not there.
export function phoneWidths(html: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const part of html.replace(/<!--[\s\S]*?-->/g, "").split(/<section\b/i).slice(1)) {
    const id = /\bid\s*=\s*"([^"]+)"/i.exec(part.slice(0, part.indexOf(">")))?.[1]
    const close = part.search(/<\/section>/i)
    const frame = /<[a-z]+\b[^>]*\bclass\s*=\s*"(?:[^"]*\s)?phone(?:\s[^"]*)?"[^>]*>/i.exec(close < 0 ? part : part.slice(0, close))?.[0]
    if (!id || !frame) continue
    const width = /\bstyle\s*=\s*"[^"]*\bwidth\s*:\s*(\d+)px/i.exec(frame)?.[1]
    out[id] = width ? Number(width) : 390
  }
  return out
}

// one line of `## 완료 판정 덮기`: a part of the spec's completion line
// and how it is checked: by e2e checks, by a test file, or not at all.
export type Cover = { part: string } & ({ by: "e2e"; checks: string[] } | { by: "테스트"; file: string } | { by: "확인 불가"; reason: string })

// the `## 완료 판정 덮기` section, one bullet per part:
// `- "<part>" — e2e: <check>[, <check>...]`, `- "<part>" — 테스트: <file>` or
// `- "<part>" — 확인 불가: <reason>`. undefined when the section is absent.
export function parseCover(text: string): { cover: Cover[] } | { reason: string } | undefined {
  const lines = unfenced(text)
  const start = lines.findIndex(l => /^##\s+완료 판정 덮기\s*$/.test(l))
  if (start < 0) return undefined
  const end = lines.findIndex((l, i) => i > start && /^##\s/.test(l))
  const cover: Cover[] = []
  const wrong: string[] = []
  for (const line of lines.slice(start + 1, end < 0 ? undefined : end)) {
    const bullet = /^\s*[-*]\s+(.*?)\s*$/.exec(line)?.[1]
    if (bullet === undefined) continue
    const m = /^["“](.+?)["”]\s*(?:[—–]+|-+)\s*(e2e|테스트|확인 불가)\s*:\s*(.*)$/.exec(bullet)
    if (!m) {
      wrong.push(bullet)
      continue
    }
    const [part, by, value] = [m[1]!, m[2]!, m[3]!.trim()]
    if (by === "e2e") cover.push({ part, by: "e2e", checks: value.split(",").map(s => s.replace(/`/g, "").trim()).filter(s => s !== "") })
    else if (by === "테스트") cover.push({ part, by: "테스트", file: itemPath(value) ?? value.replace(/`/g, "").split(/\s+/)[0]! })
    else cover.push({ part, by: "확인 불가", reason: value })
  }
  const form = "Each line is `- \"<part of the completion line>\" — e2e: <check>[, <check>...]`, `- \"<part>\" — 테스트: <test file>` or `- \"<part>\" — 확인 불가: <reason>`."
  if (wrong.length > 0) return { reason: `these \`## 완료 판정 덮기\` lines are not in the form: ${wrong.join(" | ")}. ${form}` }
  if (cover.length === 0) return { reason: `\`## 완료 판정 덮기\` has no line. ${form}` }
  return { cover }
}

// The path an item names: the backticked span if there is one, else the
// first token without spaces. Only a new-file note may follow it
// (`— 새 파일` or `(새 파일)`); anything else leaves no path.
export function itemPath(text: string): string | undefined {
  const m = /^\s*(?:`([^`]+)`|([^\s`]+))\s*(.*)$/.exec(text)
  const path = (m?.[1] ?? m?.[2])?.trim()
  const rest = m?.[3]?.trim() ?? ""
  if (!path) return undefined
  return rest === "" || /^(?:[—–-]+\s*새 파일|\(새 파일\))$/.test(rest) ? path : undefined
}

// Lines outside fenced code. A fence closes only on its own marker, at least
// as long as the one that opened it, with nothing after it.
function unfenced(text: string): string[] {
  let open: { ch: string; len: number } | undefined
  return text.split(/\r?\n/).filter(line => {
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!open) {
      if (m) open = { ch: m[1]![0]!, len: m[1]!.length }
      return !m
    }
    if (m && m[1]![0] === open.ch && m[1]!.length >= open.len && m[2]!.trim() === "") open = undefined
    return false
  })
}

// agent/deviations.md, which the worker writes last: a `# 이탈 기록`
// heading, then one `- <path>: <what differs from the design> — <why>` line
// per deviation, or the one line `없음`. Lines in a fence do not count;
// blank lines and the heading are free.
export function parseDeviations(text: string): { ok: true } | { ok: false; reason: string } {
  const lines = unfenced(text).map(l => l.trim()).filter(l => l !== "" && !/^#\s/.test(l))
  if (lines.length === 1 && lines[0] === "없음") return { ok: true }
  if (lines.length === 0) return { ok: false, reason: "agent/deviations.md has no line; write `없음` when the code follows the design." }
  const wrong = lines.filter(l => !/^[-*]\s+(?:`[^`]+`|[^\s:`]+(?::\d+)?)\s*:\s*\S/.test(l))
  if (wrong.length > 0) return { ok: false, reason: `these lines of agent/deviations.md are not \`- <path>: <what differs> — <why>\`${lines.includes("없음") ? " (`없음` stands alone)" : ""}: ${wrong.join(" | ")}` }
  return { ok: true }
}

// G9: what qa needs from <repository root>/.rein/config.json: a JSON
// object whose `qa` is a non-empty list of commands; `qa-integration`, when
// there, a list of commands too (it may be empty). undefined when usable.
export function checkConfig(text: string): string | undefined {
  let data: unknown
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ""))
  } catch {
    return "it is not valid JSON"
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return "it is not a JSON object"
  const cfg = data as Record<string, unknown>
  const commands = (v: unknown) => Array.isArray(v) && v.every(x => typeof x === "string" && x.trim() !== "")
  if (!commands(cfg.qa) || (cfg.qa as unknown[]).length === 0) return "`qa` must be a non-empty array of command strings"
  if (cfg.precheck !== undefined && !commands(cfg.precheck)) return "`precheck` must be an array of command strings"
  // `worktree.setup`, when there: the commands run in a worktree just made.
  const worktree = cfg.worktree as Record<string, unknown> | undefined
  if (worktree !== undefined && (!worktree || typeof worktree !== "object" || Array.isArray(worktree) || (worktree.setup !== undefined && !commands(worktree.setup)))) {
    return "`worktree` must be an object whose `setup` is an array of command strings"
  }
  // `ports`, when there: the port of each named server as the main working
  // tree runs it. An app's url and the backends name one as `{<name>}`.
  const ports = cfg.ports as Record<string, unknown> | undefined
  if (ports !== undefined && (!ports || typeof ports !== "object" || Array.isArray(ports) || !Object.entries(ports).every(([n, p]) => /^[A-Za-z][\w-]*$/.test(n) && typeof p === "number" && Number.isInteger(p) && p >= 1 && p <= 65535))) {
    return "`ports` must map each server's name (a letter, then letters, digits, `_` or `-`) to its port, `{\"web\": 3000}`"
  }
  const named = (ports ?? {}) as Record<string, number>
  const SLOT = /\{([A-Za-z][\w-]*)\}/g
  const unnamed = (s: unknown) => (typeof s === "string" ? [...s.matchAll(SLOT)].map(m => m[1]!).filter(n => named[n] === undefined) : [])
  const fill = (s: unknown) => (typeof s === "string" ? s.replace(SLOT, (slot, n: string) => (named[n] !== undefined ? String(named[n]) : slot)) : s)
  const noPort = (where: string, names: string[]) => `${where} names ${names.map(n => `{${n}}`).join(", ")}, which \`ports\` does not have`
  // `e2e`, when there, has apps (each an http(s) url, or an Android app's
  // build command, emulator and package name, and, optionally, a login sentence, a note, the ego profiles and a screen size; the form before it, one `url` and an
  // `account`, still reads), a production list (required, may be empty), a
  // backends list and a timeout of at most 60 whole minutes.
  const e2e = cfg.e2e as Record<string, unknown> | undefined
  if (e2e !== undefined) {
    if (!e2e || typeof e2e !== "object" || Array.isArray(e2e)) return "`e2e` must be an object"
    const http = (url: unknown) => {
      try {
        const protocol = new URL(String(url)).protocol
        return protocol === "http:" || protocol === "https:"
      } catch {
        return false
      }
    }
    if (e2e.apps !== undefined) {
      const apps = e2e.apps as Record<string, unknown>
      if (!apps || typeof apps !== "object" || Array.isArray(apps) || Object.keys(apps).length === 0) {
        return "`e2e.apps` must be an object of apps, `{\"<name>\": {\"url\": \"...\", \"login\": \"...\"}}`, with at least one"
      }
      for (const [name, v] of Object.entries(apps)) {
        const app = v as Record<string, unknown>
        if (!app || typeof app !== "object" || Array.isArray(app)) return `\`e2e.apps.${name}\` must be an object`
        if (app.platform !== undefined) {
          if (app.platform !== "android") return `\`e2e.apps.${name}.platform\` must be "android", or left out for a web app`
          if (typeof app.build !== "string" || app.build.trim() === "") return `\`e2e.apps.${name}.build\` must be the command that builds the Android app and installs it on the emulator`
          if (typeof app.avd !== "string" || app.avd.trim() === "") return `\`e2e.apps.${name}.avd\` must be the name of the emulator (Android Virtual Device) the app runs in`
          if (typeof app.package !== "string" || !/^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/.test(app.package)) return `\`e2e.apps.${name}.package\` must be the package name the build installs (its applicationId, with any suffix of the build variant), \`com.example.app.debug\``
        } else if (unnamed(app.url).length > 0) return noPort(`\`e2e.apps.${name}.url\``, unnamed(app.url))
        else if (!http(fill(app.url))) return `\`e2e.apps.${name}.url\` must be an http or https url`
        if (app.login !== undefined && typeof app.login !== "string") return `\`e2e.apps.${name}.login\` must be a string`
        if (app.note !== undefined && typeof app.note !== "string") return `\`e2e.apps.${name}.note\` must be a string`
        if (app.profile !== undefined && (typeof app.profile !== "string" || app.profile.trim() === "")) return `\`e2e.apps.${name}.profile\` must be an ego profile name`
        const profiles = app.profiles as Record<string, unknown> | undefined
        if (profiles !== undefined && (!profiles || typeof profiles !== "object" || Array.isArray(profiles) || !Object.values(profiles).every(p => typeof p === "string" && p.trim() !== ""))) {
          return `\`e2e.apps.${name}.profiles\` must map each account to an ego profile name, \`{"<account>": "<profile>"}\``
        }
        const vp = app.viewport as Record<string, unknown> | undefined
        const px = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n > 0
        if (vp !== undefined && (!vp || typeof vp !== "object" || Array.isArray(vp) || !px(vp.width) || !px(vp.height) || (vp.mobile !== undefined && typeof vp.mobile !== "boolean"))) {
          return `\`e2e.apps.${name}.viewport\` must be a screen size in whole pixels, \`{"width": 1280, "height": 720}\`, with \`"mobile": true\` for a phone`
        }
      }
    } else if (unnamed(e2e.url).length > 0) return noPort("`e2e.url`", unnamed(e2e.url))
    else if (!http(fill(e2e.url))) return "`e2e.apps` must name the apps the e2e checks drive, each with an http or https `url`"
    if (!Array.isArray(e2e.production) || !e2e.production.every(p => typeof p === "string")) {
      return "`e2e.production` must be an array of hosts (it may be empty)"
    }
    // the hosts the app sends requests to, checked against production
    // like the url; [] only when the app calls no backend.
    if (!Array.isArray(e2e.backends) || !e2e.backends.every(b => typeof b === "string" && b.trim() !== "")) {
      return "`e2e.backends` must be an array of the hosts the app sends requests to (empty only when it calls no backend)"
    }
    const strays = (e2e.backends as string[]).flatMap(unnamed)
    if (strays.length > 0) return noPort("`e2e.backends`", [...new Set(strays)])
    const t = e2e.timeout
    if (t !== undefined && !(typeof t === "number" && Number.isInteger(t) && t >= 1 && t <= 60)) {
      return "`e2e.timeout` must be a whole number of minutes from 1 to 60"
    }
  }
  return undefined
}

export type ReviewParse = { ok: true; pass: boolean } | { ok: false; reason: string }

// review.md has `## 설계 대조` and `## 정확성`, each with one `판정:`
// line that is exactly 통과 or 실패, and `## 룰 체크`; with spec, also
// `## spec 대조` with its `판정:` line (the whole change's reviewer, or a
// split review's group 1). Each section heading appears once. The hook reads
// `## 룰 체크` only for a failed rule (a line with 판정 실패); its rule list
// and line form are the reviewer's task. pass is true when no verdict is 실패.
export function parseReview(text: string, spec = false): ReviewParse {
  const lines = unfenced(text)
  const heads = lines.map(l => /^##\s+(.+?)\s*$/.exec(l)?.[1]).filter((h): h is string => h !== undefined)
  const twice = heads.find((h, i) => heads.indexOf(h) !== i)
  if (twice !== undefined) return { ok: false, reason: `review.md has \`## ${twice}\` more than once.` }
  const section = (title: string) => {
    const at = lines.findIndex(l => new RegExp(`^##\\s+${title}\\s*$`).test(l))
    if (at < 0) return undefined
    const end = lines.findIndex((l, i) => i > at && /^##?\s/.test(l))
    return lines.slice(at + 1, end < 0 ? undefined : end)
  }
  const design = section("설계 대조")
  const check = section("룰 체크")
  const correct = section("정확성")
  const against = section("spec 대조")
  if (!design || !check || !correct) return { ok: false, reason: "review.md needs `## 설계 대조`, `## 룰 체크` and `## 정확성`." }
  if (spec && !against) return { ok: false, reason: "review.md needs `## spec 대조` too." }

  const verdictish = (l: string) => /^\s*(?:[-*]\s+)?판정/.test(l)
  const verdicts: string[] = []
  const judged: [string, string[]][] = [["설계 대조", design], ["정확성", correct], ...(against ? [["spec 대조", against] as [string, string[]]] : [])]
  for (const [title, body] of judged) {
    const said = body.filter(verdictish)
    const verdict = said.length === 1 ? /^\s*판정:\s*(통과|실패)\s*$/.exec(said[0]!)?.[1] : undefined
    if (!verdict) return { ok: false, reason: `\`## ${title}\` needs exactly one line \`판정: 통과\` or \`판정: 실패\`, and no other line starting with 판정.` }
    verdicts.push(verdict)
  }

  if (check.some(l => /판정\s*:?\s*실패/.test(l))) verdicts.push("실패")
  return { ok: true, pass: verdicts.every(v => v === "통과") }
}

// one dimension of the grader's grade.md: its score, the quotes it
// cites from 1-spec.md, and its first gap (undefined for 없음).
export type GradeDim = { name: string; score: number; quotes: string[]; gap?: string }

export type GradeParse = { ok: true; dims: GradeDim[] } | { ok: false; reason: string }

// grade.md has a `## <dimension>` section for each name and no other,
// each with one `점수: <0..1>` line, one or more `근거: "<quote>"` lines (or
// one `근거: 없음`) and one `빈칸: <gap or 없음>` line. Other lines are ignored.
export function parseGrade(text: string, names: string[]): GradeParse {
  const lines = unfenced(text)
  const heads = lines.map(l => /^##\s+(.+?)\s*$/.exec(l)?.[1]).filter((h): h is string => h !== undefined)
  const sorted = (list: string[]) => [...list].sort().join(", ")
  if (sorted(heads) !== sorted(names) || new Set(heads).size !== heads.length) {
    return { ok: false, reason: `grade.md must have one \`## <dimension>\` section for each of these and no others: ${names.join(", ")}.` }
  }
  const dims: GradeDim[] = []
  for (const name of names) {
    const at = lines.findIndex(l => /^##\s+(.+?)\s*$/.exec(l)?.[1] === name)
    const end = lines.findIndex((l, i) => i > at && /^##?\s/.test(l))
    const body = lines.slice(at + 1, end < 0 ? undefined : end).map(l => l.trim())
    const scores = body.filter(l => l.startsWith("점수"))
    const score = scores.length === 1 ? /^점수:\s*(0(?:\.\d{1,2})?|1(?:\.0{1,2})?)$/.exec(scores[0]!)?.[1] : undefined
    if (score === undefined) return { ok: false, reason: `\`## ${name}\` needs exactly one line \`점수: <0 to 1, at most two decimals>\`.` }
    const cited = body.filter(l => l.startsWith("근거"))
    const quotes = cited.map(l => /^근거:\s*"(.+)"$/.exec(l)?.[1])
    const none = cited.length === 1 && /^근거:\s*없음$/.test(cited[0]!)
    if (!none && (cited.length === 0 || quotes.some(q => q === undefined))) {
      return { ok: false, reason: `\`## ${name}\` needs one or more lines \`근거: "<words copied from 1-spec.md>"\`, or one line \`근거: 없음\`.` }
    }
    const gaps = body.filter(l => l.startsWith("빈칸"))
    const gap = gaps.length === 1 ? /^빈칸:\s*(.+)$/.exec(gaps[0]!)?.[1] : undefined
    if (gap === undefined) return { ok: false, reason: `\`## ${name}\` needs exactly one line \`빈칸: <its first gap>\` or \`빈칸: 없음\`.` }
    dims.push({ name, score: Number(score), quotes: none ? [] : (quotes as string[]), ...(gap === "없음" ? {} : { gap }) })
  }
  return { ok: true, dims }
}

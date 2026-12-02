import { describe, expect } from "claude-code/testing"
import { buildViewData, buildViewHtml, parseBuildNote, parseDeviationLines } from "../hooks/lib/buildView.ts"
import { built, DIR, gitSub, SPEC_TEXT, world, test } from "./world.ts"

// 2-build.html: each file build changed, at HEAD beside as it is now, with
// what the design note says of it and the worker's deviations; a file the
// design does not name is marked 설계 밖.

const NOTE = `# 로그인 재시도

## 변경 요약

| 파일 | 종류 | 무엇이 어떻게 |
|---|---|---|
| \`src/login.ts\` | 수정 | 횟수를 세지 않던 것 → 세 번째 실패에서 잠근다 |

## 결정 사항

| 결정 | 채택 | 근거 |
|---|---|---|
| 잠글 횟수 | 3 | 사용자: 「세 번」 |

## 접근 방법

재시도 횟수를 세션에 둔다.

## 상세 설계

### \`src/login.ts\`
- 재시도 횟수를 센다
  세션에 둔다
- 테스트: tests/login.test.ts

\`\`\`ts
### src/not-an-item.ts
export function lock(id: string): void
\`\`\`

### src/lock.ts — 새 파일
- 잠금을 둔다
- 테스트 면제: 상태만 둔다
`

describe("the design note as the page reads it", () => {
  test("title, approach, summary, decisions and items with their bullets; fenced code is left out", () => {
    const note = parseBuildNote(NOTE)
    expect(note.title).toBe("로그인 재시도")
    expect(note.approach).toBe("재시도 횟수를 세션에 둔다.")
    expect(note.summary).toEqual([{ file: "src/login.ts", kind: "수정", what: "횟수를 세지 않던 것 → 세 번째 실패에서 잠근다" }])
    expect(note.decisions).toEqual([{ title: "잠글 횟수", pick: "3", why: "사용자: 「세 번」" }])
    expect(note.items).toEqual([
      { path: "src/login.ts", isNew: false, notes: ["재시도 횟수를 센다\n세션에 둔다"], tests: ["테스트: tests/login.test.ts"] },
      { path: "src/lock.ts", isNew: true, notes: ["잠금을 둔다"], tests: ["테스트 면제: 상태만 둔다"] },
    ])
  })

  test("deviation lines, a backticked path or a bare one; 없음 gives none", () => {
    expect(parseDeviationLines("# 이탈 기록\n\n- `src/a b.ts`: 쿠키에 셈 — 세션이 없음\n* E:/proj/src/c.ts: 새 파일 — 공용 함수\n")).toEqual([
      { path: "src/a b.ts", text: "쿠키에 셈 — 세션이 없음" },
      { path: "E:/proj/src/c.ts", text: "새 파일 — 공용 함수" },
    ])
    expect(parseDeviationLines("# 이탈 기록\n\n없음\n")).toEqual([])
  })
})

describe("the page's data", () => {
  const at = (p: string) => (p.startsWith("E:/") ? p : `E:/proj/${p}`)

  test("each changed file with its status, its design notes, its deviations, and 설계 밖 for one the design does not name", () => {
    const data = buildViewData(parseBuildNote(NOTE), parseDeviationLines("- src/extra.ts: 새 파일 — 공용 함수로 뺌\n- src/login.ts: 쿠키에 셈 — 세션이 없음\n"), [
      { path: "E:/proj/src/login.ts", repo: "E:/proj", asis: "a\r\nb\r\n", tobe: "a\nc\n" },
      { path: "E:/proj/src/lock.ts", repo: "E:/proj", asis: "", tobe: "x\n" },
      { path: "E:/proj/src/extra.ts", repo: "E:/proj", asis: "", tobe: "y\n" },
      { path: "E:/proj/src/old.ts", repo: "E:/proj", asis: "z\n", tobe: "" },
      { path: "E:/proj/img/logo.png", repo: "E:/proj", asis: "\0a", tobe: "\0b", binary: true },
    ], at)
    expect(data.files.map(f => [f.shown, f.status, f.outside])).toEqual([
      ["src/login.ts", "M", false], ["src/lock.ts", "A", false], ["src/extra.ts", "A", true], ["src/old.ts", "D", true], ["img/logo.png", "M", true],
    ])
    const [login, lock, extra, , logo] = data.files
    expect(login).toEqual(expect.objectContaining({ asis: "a\nb\n", tobe: "a\nc\n", summary: { kind: "수정", what: "횟수를 세지 않던 것 → 세 번째 실패에서 잠근다" }, notes: ["재시도 횟수를 센다\n세션에 둔다"], tests: ["테스트: tests/login.test.ts"], deviations: ["쿠키에 셈 — 세션이 없음"] }))
    expect(lock!.notes).toEqual(["잠금을 둔다"])
    expect(extra).toEqual(expect.objectContaining({ notes: [], deviations: ["새 파일 — 공용 함수로 뺌"] }))
    expect(logo).toEqual(expect.objectContaining({ binary: true, asis: "", tobe: "" }))
    expect(data.deviations).toHaveLength(2)
  })

  test("with several repositories each path shows its repository's folder", () => {
    const data = buildViewData(parseBuildNote(NOTE), [], [
      { path: "E:/proj/src/login.ts", repo: "E:/proj", asis: "a", tobe: "b" },
      { path: "E:/api/src/x.ts", repo: "E:/api", asis: "a", tobe: "b" },
    ], at)
    expect(data.files.map(f => f.shown)).toEqual(["proj/src/login.ts", "api/src/x.ts"])
  })

  test("the page carries the data, `<` escaped so no code closes its script", () => {
    const html = buildViewHtml(buildViewData(parseBuildNote(NOTE), [], [{ path: "E:/proj/src/login.ts", repo: "E:/proj", asis: "</script>", tobe: "x" }], at))
    expect(html).toContain("<title>로그인 재시도</title>")
    expect(html).not.toContain("\"asis\":\"</script>\"")
    expect(html).toContain("\\u003c/script>")
    expect(html).toContain("요약·결정·이탈")
  })
})

describe("build writes it", () => {
  const QA = JSON.stringify({ qa: ["npm test"] })
  const REPO = { "E:/proj/.git/HEAD": "", "E:/proj/.rein/config.json": QA, [`${DIR}/1-spec.md`]: SPEC_TEXT }
  const PLAN = `# 로그인\n\n## 변경 요약\n\n| 파일 | 종류 | 무엇이 어떻게 |\n|---|---|---|\n| \`src/login.ts\` | 수정 | 잠근다 |\n\n## 접근 방법\n\n세션에 센다.\n\n## 상세 설계\n\n### src/login.ts\n- 잠근다\n- 테스트 면제: 예시\n`
  const RUN = { v: 2, stage: "build", runId: "login-fix", rules: [], planFiles: ["E:/proj/src/login.ts"], repos: ["E:/proj"], writes: [], retries: 0 }

  test("each time build passes, with the files at HEAD from git; advance gives its path", async ($, on) => {
    const files: Record<string, string> = { ...REPO, "E:/proj/src/login.ts": "old\n" }
    const host = { run: (argv: string[]) => (gitSub(argv) === "show" ? (argv.at(-1) === "HEAD:src/login.ts" ? { exitCode: 0, stdout: "old\n" } : { exitCode: 128, stderr: "fatal: path does not exist" }) : { exitCode: 0 }) }
    world(on, files, undefined, RUN, host)
    const r = await built($, PLAN, { writes: { "E:/proj/src/login.ts": "new\n", "E:/proj/src/extra.ts": "added\n" }, deviations: "# 이탈 기록\n\n- src/extra.ts: 새 파일 — 공용 함수\n" })
    expect(r).toContain(`Build passed. The run is now in the review stage. The page of what build changed, each file at HEAD beside it now with the design's notes and the deviations: ${DIR}/2-build.html.`)
    const page = files[`${DIR}/2-build.html`] ?? ""
    expect(page).toContain(`"shown":"src/login.ts","status":"M","asis":"old\\n","tobe":"new\\n"`)
    expect(page).toContain(`"shown":"src/extra.ts","status":"A","asis":"","tobe":"added\\n","outside":true`)
    expect(page).toContain(`"deviations":["새 파일 — 공용 함수"]`)
  })
})

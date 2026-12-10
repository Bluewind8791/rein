import { same, under } from "./paths.ts"
import type { Tree } from "./state.ts"

// Where a run's git worktrees go and what they are called. Nothing here
// touches $; register.ts runs git.

export const WORKTREES = ".claude/worktrees"

export const treeBranch = (runId: string) => `rein/${runId}`

export const treePath = (repo: string, runId: string) => `${repo}/${WORKTREES}/${runId}`

// the repository a session root in some run's worktree belongs to
// (<repo>/.claude/worktrees/<name>), else undefined. Only runs from before
// Rein made every worktree itself had the session in one.
export const treeOwner = (root: string) => /^(.+)\/\.claude\/worktrees\/[^/]+$/.exec(root)?.[1]

const inside = (path: string, dir: string) => same(path, dir) || under(path, dir)

// a path in a repository the run has a worktree of, as it is in that
// worktree; a path already in a worktree and any other path as they are.
// Of nested repositories the innermost holds the path.
export function inTree(trees: Tree[], path: string): string {
  if (trees.some(x => inside(path, x.path))) return path
  const t = trees.filter(x => inside(path, x.repo)).sort((a, b) => b.repo.length - a.repo.length)[0]
  return t ? `${t.path}${path.slice(t.repo.length)}` : path
}

// the table of the repositories the run works on in its own worktrees,
// for the planner and the worker; "" for none.
export function treeTable(trees: Tree[]): string {
  if (trees.length === 0) return ""
  return ` the run works in its own worktree of each of these repositories, made from the branch it lands in: a file the design names in the main working tree is read and written at its path in the worktree (원래 경로 → 워크트리 경로): ${trees.map(t => `${t.repo} → ${t.path}`).join(", ")}.`
}

// the commit messages of 6-land.md: under `## 커밋`, each `### <repository>`
// heading with the first fenced block below it, trimmed. repo is the heading
// as written, without backticks or a closing colon; a heading with no
// message, or an empty one, is left out.
export function landMessages(text: string): { repo: string; message: string }[] {
  const section = /^## 커밋[ \t]*\r?\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(text)?.[1]
  if (section === undefined) return []
  const out: { repo: string; message: string }[] = []
  for (const part of section.split(/^### /m).slice(1)) {
    const [head = "", ...rest] = part.split(/\r?\n/)
    const repo = head.trim().replace(/:$/, "").replace(/^`(.*)`$/, "$1").trim()
    const fence = /^(`{3,}|~{3,})[^\n]*\r?\n([\s\S]*?)\r?\n\1[ \t]*$/m.exec(rest.join("\n"))
    const message = fence?.[2]?.trim()
    if (repo && message) out.push({ repo, message })
  }
  return out
}

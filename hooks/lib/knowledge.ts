import { frontMatter, unquote } from "./rules.ts"

// one domain knowledge file, or a folder of them (path ending in /): where it is and its `description:` line.
export type Knowledge = { path: string; description: string | null }

// The `description:` of a knowledge file's front matter; null without one.
export function knowledgeDescription(text: string): string | null {
  const line = frontMatter(text)?.find(l => /^description[ \t]*:/.test(l))
  return (line && unquote(line.replace(/^description[ \t]*:/, ""))) || null
}

// what each agent that gets the index may use it for. The reviewer
// and the grader get none: they judge by rules and design.
export const PLAN_USE = "Use it for the design, and give this list to rein:test-planner with its task."
export const WORKER_USE = "Use it for how to write what the design asks for; it never widens the design."
export const ARBITER_USE = "Use it to weigh a claim about what the domain (a framework, a library) allows."
export const AS_IS_USE = "Look in it first for the screen's files and for how to read its current layout."
export const STATUS_USE = "The main session, rein:as-is, rein:worker, rein:arbiter and rein:test-planner use it."

// where status keeps the index, in the run directory: status names the
// file instead of repeating the index on every call.
export const KNOWLEDGE_FILE = "agent/knowledge.md"

// where an agent notes, in the run directory, a knowledge line the code
// says otherwise; the retrospective reads it for fixes of the knowledge.
export const DRIFT_FILE = "agent/knowledge-drift.md"

// the block the main session gets with its first message, and again after a
// compaction or /clear, in a run or not: each domain's folder and how many
// files and folders it holds, not the index, since it goes into every
// session; undefined when there is no knowledge.
export function knowledgeDomains(items: Knowledge[]): string | undefined {
  const counts = new Map<string, number>()
  for (const k of items) {
    const domain = /^(.*\/knowledge\/[^/]+\/)/.exec(k.path)?.[1]
    if (domain) counts.set(domain, (counts.get(domain) ?? 0) + 1)
  }
  if (counts.size === 0) return undefined
  return [
    "This project has domain knowledge: what the team knows that the code does not say, such as where a screen or feature lives, why something is so, and how to handle it. When a question or a change touches the project's domain, look in it before you search the code: Glob a domain folder, read the `description:` line at the top of each file (a subfolder's is in its SCHEMA.md), and Read the files that bear on it. It is reference, not rules. Where it disagrees with the code, the code is how things are now. In a Rein run, follow the knowledge index that mcp__rein__status names instead.",
    ...[...counts].map(([dir, n]) => `- ${dir}: ${n} ${n === 1 ? "file or folder" : "files and folders"}`),
  ].join("\n")
}

// status's line for the index it wrote to path.
export const knowledgePointer = (items: Knowledge[], path: string) =>
  `Domain knowledge (D211): ${items.length} files and folders, each with its description, listed in ${path}. ${STATUS_USE} Read it when your work needs it.`

// the knowledge index for an agent's instructions, led by what the
// agent may use it for; undefined when there is no knowledge.
export function knowledgeIndex(items: Knowledge[], use: string): string | undefined {
  if (items.length === 0) return undefined
  const folders = items.some(k => k.path.endsWith("/"))
    ? " A path ending in / is a folder (D212): find what you need in it with Glob and Grep, starting from its SCHEMA.md."
    : ""
  return [
    `Domain knowledge (D211): reference, not rules. ${use} Read a file with Read only when it bears on your work. Where it disagrees with the code, the code is how things are now: follow the code, and add a line to ${DRIFT_FILE} in the run folder, keeping the lines already there, with the knowledge file and what it says, then what the code does and its path:line. The retrospective takes the knowledge fixes from it.${folders}`,
    ...items.map(k => (k.description ? `- ${k.path}: ${k.description}` : `- ${k.path}`)),
  ].join("\n")
}

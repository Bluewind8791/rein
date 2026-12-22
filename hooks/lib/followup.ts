// the 추가 기록 of a run: meeting notes, inquiries and requests that came
// after the run opened, kept in the run folder's followup/records.json with
// their files beside it as <n>-<name>. The frame adds, edits and deletes
// them (frame/view.js); the main session adds one the user asked it to keep,
// and marks each record to apply done or declined once the rein:followup
// skill took it.

export const FOLLOWUP_DIR = "followup"
export const FOLLOWUP_FILE = `${FOLLOWUP_DIR}/records.json`
export const TITLE_MAX = 200

export type FollowupKind = "apply" | "keep"
export type FollowupStatus = "pending" | "done" | "declined"

export type FollowupRecord = {
  n: number
  title: string // "" on a frame's record the frame server has not titled (yet)
  body: string
  kind: FollowupKind
  status?: FollowupStatus // a record to apply only
  at: string
  stage: string
  by: "frame" | "session"
  files: string[]
  note?: string
  doneAt?: string
}

// the file as read: the number the next record takes, the records, and the
// file's other keys, kept as they are.
export type Followups = { next: number; records: FollowupRecord[]; rest: Record<string, unknown> }

// the records of a records.json; throws when it is not that shape.
export function parseFollowups(text: string): Followups {
  const data = JSON.parse(text) as { next?: unknown; records?: unknown }
  if (data === null || typeof data !== "object" || !Array.isArray(data.records)) throw new Error("it has no records list")
  for (const r of data.records as FollowupRecord[]) {
    if (r === null || typeof r !== "object" || !Number.isInteger(r.n) || !["apply", "keep"].includes(r.kind)) throw new Error("a record in it lacks its number or kind")
  }
  const { next, records, ...rest } = data
  const list = records as FollowupRecord[]
  // past every number given, and one only reserved by an upload of the frame
  const n = Math.max(Number.isInteger(next) ? (next as number) : 1, ...list.map(r => r.n + 1))
  return { next: n, records: list, rest }
}

export const followupsJson = (f: Followups) => `${JSON.stringify({ ...f.rest, next: f.next, records: f.records }, null, 2)}\n`

// the records to apply the main session has not taken yet.
export const awaiting = (records: FollowupRecord[]) => records.filter(r => r.kind === "apply" && r.status === "pending")

// why a file the main session attaches cannot keep its name, or undefined.
// The frame takes <n>-image-<k>.<ext> for the images of a body.
export function badName(name: string): string | undefined {
  if (name === "" || name.startsWith(".") || /[\\/:\0]/.test(name) || name.includes(".rein-tmp-") || name.length > 200) return `${name} is not a file name a record keeps.`
  if (/^image-\d+\.[^.]+$/i.test(name)) return `names like ${name} are kept for the images of a record's body; copy the file under another name first.`
  return undefined
}

// the record numbered n marked done or declined, or why not.
export function markRecord(records: FollowupRecord[], n: number, status: "done" | "declined", note: string, at: string): { ok: true; records: FollowupRecord[] } | { ok: false; reason: string } {
  const r = records.find(x => x.n === n)
  if (!r) return { ok: false, reason: `there is no 추가 기록 #${n}.` }
  if (r.kind !== "apply") return { ok: false, reason: `추가 기록 #${n} is kept as history (보관), not one to apply.` }
  if (r.status !== "pending") return { ok: false, reason: `추가 기록 #${n} is already marked ${r.status}.` }
  return { ok: true, records: records.map(x => (x.n === n ? { ...x, status, note, doneAt: at } : x)) }
}

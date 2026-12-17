// the images the user pasted into a run's main sessions, which spec keeps in
// the run folder's brief/ as paste-1.png, paste-2.png, … in paste order. They
// are only in the sessions' transcripts (<session>.jsonl), as base64 image
// blocks of the user's messages; the hook picks them out of the lines a
// transcript holds of the user (register.ts reads them).

// one pasted image: its media type and bytes as base64.
export type Pasted = { mediaType: string; data: string }

// what one transcript line is to the user's pastes: a prompt the person
// gave (a turn of theirs, not a tool's result), its text, and the images it
// carries (a slash command's images ride the line its skill expands into,
// right after the prompt). undefined: a line of no user message.
function userLine(line: string): { t: number; prompt: boolean; text: string; images: Pasted[] } | undefined {
  let e: { type?: unknown; isSidechain?: unknown; isMeta?: unknown; timestamp?: unknown; message?: { content?: unknown } }
  try {
    e = JSON.parse(line) as typeof e
  } catch {
    return undefined
  }
  if (e === null || typeof e !== "object" || e.type !== "user" || e.isSidechain === true || typeof e.timestamp !== "string") return undefined
  const t = Date.parse(e.timestamp)
  const content = e.message?.content
  if (Number.isNaN(t) || (typeof content !== "string" && !Array.isArray(content))) return undefined
  const blocks = (Array.isArray(content) ? content : []) as { type?: unknown; source?: { type?: unknown; media_type?: unknown; data?: unknown } }[]
  if (blocks.some(b => b?.type === "tool_result")) return undefined
  const images = blocks.flatMap(b =>
    b?.type === "image" && b.source?.type === "base64" && typeof b.source.media_type === "string" && typeof b.source.data === "string" ? [{ mediaType: b.source.media_type, data: b.source.data }] : [],
  )
  const text = typeof content === "string" ? content : blocks.flatMap(b => (b?.type === "text" && typeof (b as { text?: unknown }).text === "string" ? [(b as { text: string }).text] : [])).join("\n")
  return { t, prompt: e.isMeta !== true, text, images }
}

// the images pasted into the sessions that held the run, in paste order,
// each with when it was pasted (`t`, ms epoch): each transcript's lines
// from the prompt that was current when its session took the run (`since`;
// the prompt that opened it, with its images, included) on.
export function pastedImages(transcripts: { lines: string[]; since: number }[]): (Pasted & { t: number })[] {
  const found: { t: number; image: Pasted }[] = []
  for (const { lines, since } of transcripts) {
    const entries = lines.flatMap(l => userLine(l) ?? [])
    let start = entries.findLastIndex(e => e.prompt && e.t <= since)
    if (start < 0) start = entries.findIndex(e => e.t >= since)
    if (start < 0) continue
    for (const e of entries.slice(start)) found.push(...e.images.map(image => ({ t: e.t, image })))
  }
  return found.sort((a, b) => a.t - b.t).map(f => ({ ...f.image, t: f.t }))
}

const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/bmp": "bmp" }

// the n-th pasted image's name in brief/, its extension by its type.
export function pasteName(n: number, mediaType: string): string {
  const ext = EXTENSIONS[mediaType.toLowerCase()] ?? (/^image\/([a-z0-9]+)$/i.exec(mediaType)?.[1]?.toLowerCase() ?? "png")
  return `paste-${n}.${ext}`
}

// the request the user typed to open the run, as request.md's body: the
// words of the prompt that was current when the session took the run (what
// follows /rein:spec or /rein:autopilot), each [Image #n] in it, in order,
// as the brief/ image that prompt's paste was saved as (paste-1, paste-2,
// …, as pastedImages counts them). undefined when that prompt has no words.
export function typedRequest(lines: string[], since: number): string | undefined {
  const entries = lines.flatMap(l => userLine(l) ?? [])
  const start = entries.findLastIndex(e => e.prompt && e.t <= since)
  if (start < 0) return undefined
  const end = entries.findIndex((e, i) => i > start && e.prompt)
  const images = entries.slice(start, end < 0 ? undefined : end).flatMap(e => e.images)
  const text = (entries[start]?.text ?? "").replace(/\r\n/g, "\n")
  const args = /<command-args>([\s\S]*)<\/command-args>/.exec(text)
  const body = (args ? (args[1] ?? "") : /<command-name>/.test(text) ? "" : text).trim()
  if (body === "") return undefined
  let k = 0
  return body.replace(/\[Image #\d+\]/g, m => {
    const image = images[k]
    if (!image) return m
    k++
    return `![](brief/${pasteName(k, image.mediaType)})`
  })
}

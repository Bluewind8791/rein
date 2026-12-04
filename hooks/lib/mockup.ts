// 1-mockup.html in two parts: rein:as-is draws each screen as it is now in
// agent/asis.html, once; rein:sketcher draws the to-be in agent/tobe.html,
// again as the answers come in, with `<!-- rein:as-is <id> -->` where each
// screen's as-is goes. The hook joins the two into 1-mockup.html.
export const AS_IS = "rein:as-is"
export const ASIS_FILE = "agent/asis.html"
export const TOBE_FILE = "agent/tobe.html"

// the sections of an HTML page by id, each up to its `</section>`.
function sections(html: string): { id: string; body: string }[] {
  return html.split(/<section\b/i).slice(1).flatMap(part => {
    const id = /\bid\s*=\s*"([^"]+)"/i.exec(part.slice(0, part.indexOf(">")))?.[1]
    const close = part.search(/<\/section>/i)
    return id === undefined ? [] : [{ id, body: close < 0 ? part : part.slice(0, close) }]
  })
}

const BEFORE = /<div\b[^>]*\bclass\s*=\s*"(?:[^"]*\s)?before(?:\s[^"]*)?"/i
const COMPARE = /\bclass\s*=\s*"(?:[^"]*\s)?compare(?:\s[^"]*)?"/i
const MARKER = /<!--\s*rein:as-is\s+(\S+?)\s*-->/gi

// each screen of agent/asis.html: its `.before` block, from the div to the
// end of its section, by id.
export function asIsBlocks(html: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const s of sections(html)) {
    const at = s.body.search(BEFORE)
    if (at >= 0) out[s.id] = s.body.slice(at).trim()
  }
  return out
}

const styles = (html: string) => html.match(/<style\b[^>]*>[\s\S]*?<\/style>/gi) ?? []

// An app's sample, from knowledge/<domain>/samples/ (the /rein:sample
// skill): its kit, the app's real CSS under .canvas, and its shell when its
// screens open inside one: the page around them, with an empty
// `<div id="rein-slot">` where a screen goes.
export type Sample = { css: string; shell?: string }

const CANVAS = /<div\b[^>]*\bclass\s*=\s*"(?:[^"]*\s)?canvas(?:\s[^"]*)?"[^>]*>/gi
const attr = (tag: string, name: string) => new RegExp(`\\s${name}(?:\\s*=\\s*"([^"]*)")?(?=[\\s>/])`, "i").exec(tag)

// the apps a page's canvases name with data-sample.
export function sampleApps(html: string): string[] {
  return [...new Set([...html.matchAll(CANVAS)].flatMap(m => attr(m[0], "data-sample")?.[1] ?? []))]
}

// where the div opening at `at` closes, just past its `</div>`.
function divEnd(html: string, at: number): number {
  const tags = /<div\b|<\/div>/gi
  tags.lastIndex = at
  let depth = 0
  for (let m = tags.exec(html); m; m = tags.exec(html)) {
    depth += m[0].startsWith("</") ? -1 : 1
    if (depth === 0) return m.index + m[0].length
  }
  return html.length
}

// on load, grows each shell's slot to the whole screen it holds, and with it
// every part of the shell whose bottom is the shell's (a side panel, the
// shell itself), so the screen shows whole and not in a scrolling box; then,
// on load and on resize, shrinks each shell wider than its place on the page
// to fit it. Without a script the shell keeps the real height and scrolls
// sideways.
const FIT = `<script>(function () {
  function grow(s) {
    var slot = s.querySelector("#rein-slot")
    if (!slot || s.dataset.grown) return
    s.dataset.grown = "1"
    // the screen's canvas took the body's rules (height: 100%): let it be as tall as it is
    var c = slot.firstElementChild
    if (c) { c.style.height = "auto"; c.style.overflow = "visible" }
    var d = slot.scrollHeight - slot.clientHeight
    if (d <= 0) return
    var bottom = s.getBoundingClientRect().bottom
    s.querySelectorAll("*").forEach(function (el) {
      if (slot.contains(el) || !el.style.height || Math.abs(el.getBoundingClientRect().bottom - bottom) > 3) return
      el.style.setProperty("height", parseFloat(el.style.height) + d + "px", el.style.getPropertyPriority("height"))
    })
    slot.style.height = slot.offsetHeight + d + "px"
    slot.style.overflowY = "hidden"
    s.style.setProperty("height", s.offsetHeight + d + "px", "important")
  }
  function fit() {
    document.querySelectorAll(".rein-shell-fit").forEach(function (w) {
      var s = w.firstElementChild
      if (!s) return
      s.style.zoom = ""
      grow(s)
      var r = w.clientWidth / s.offsetWidth
      if (r < 1) s.style.zoom = String(r)
    })
  }
  addEventListener("load", fit)
  addEventListener("resize", fit)
})()</script>`

// an app's kit on a page that may name several apps (a customer app and the
// back office): its rules reach only the canvases naming the app, and its
// image properties, which every kit numbers from 0, carry the app's name, so
// one kit does not restyle another app's screens. :where keeps the kit's
// specificity, so the as-is's own rules after it still win as before.
// Its viewport units in declarations become container units, so that 40vw
// is 40% of the phone frame or the shell (the containers of the kit's block,
// as wide as the app's screen), not of the page the mockup is open in.
function scopedKit(app: string, css: string): string {
  return css
    .replace(/(?<![\w-])\.canvas(?![\w-])/g, `.canvas:where([data-sample="${app}"])`)
    .replace(/--rein-img-(?=\d)/g, `--rein-img-${app.replace(/[^\w-]/g, "_")}-`)
    .replace(/\{[^{}]*\}/g, block => block.replace(/(url\("[^"]*"\))|(?<=\d)[sld]?v(w|h|i|b|min|max)(?![\w-])/g, (m, url: string | undefined, unit: string) => url ?? `cq${unit}`))
}

// the kit's block: an app's kit, its canvases the box of its position: fixed
// parts, and the phone frame or the shell around them the container its
// container units measure.
function kitBlock(app: string, sample: Sample): string {
  const containers = [`.phone:has(> .canvas[data-sample="${app}"])`, ...(sample.shell === undefined ? [] : [".shell-canvas"])]
  return `<style>/* sample: ${app} */\n${scopedKit(app, sample.css)}\n.canvas[data-sample="${app}"] { contain: layout; }\n${containers.join(", ")} { container-type: inline-size; }\n</style>`
}

// each canvas marked data-shell, set in its app's shell where the screen
// goes, the shell shrunk to fit the page (FIT).
function inShells(html: string, samples: Record<string, Sample>): string {
  let out = ""
  let from = 0
  for (const m of html.matchAll(CANVAS)) {
    const shell = attr(m[0], "data-shell") ? samples[attr(m[0], "data-sample")?.[1] ?? ""]?.shell : undefined
    if (shell === undefined || m.index < from) continue
    const end = divEnd(html, m.index)
    const slot = /<div\b[^>]*\bid\s*=\s*"rein-slot"[^>]*>/i.exec(shell)
    if (!slot) continue
    const at = slot.index + slot[0].length
    out += `${html.slice(from, m.index)}<div class="rein-shell-fit" style="overflow-x: auto;">${shell.slice(0, at)}${html.slice(m.index, end)}${shell.slice(at)}</div>`
    from = end
  }
  return out + html.slice(from)
}

// 1-mockup.html: the to-be with each marker replaced by the same id's
// `.before` of the as-is, and the as-is's `<style>` right before the
// to-be's last one, after the kit of each app a canvas names (its canvases
// made the box of its fixed parts); a canvas
// marked data-shell sits in its app's shell, shrunk to fit. Or why not: a `.compare` with
// no marker, or a marker whose id the as-is does not draw.
export function joinMockup(tobe: string, asis: string, samples: Record<string, Sample> = {}): { html: string } | { problem: string } {
  const blocks = asIsBlocks(asis)
  const bare = sections(tobe).filter(s => COMPARE.test(s.body) && !new RegExp(MARKER.source, "i").test(s.body)).map(s => `#${s.id}`)
  const unknown = [...new Set([...tobe.matchAll(MARKER)].map(m => m[1]!).filter(id => blocks[id] === undefined))].map(id => `#${id}`)
  const why = [
    ...(bare.length > 0 ? [`the .compare of ${bare.join(", ")} has no \`<!-- rein:as-is <id> -->\` where the as-is goes`] : []),
    ...(unknown.length > 0 ? [`${ASIS_FILE} has no as-is of ${unknown.join(", ")}, which agent/tobe.html places`] : []),
  ]
  if (why.length > 0) return { problem: why.join("; ") }
  const marked = tobe.replace(MARKER, (_, id: string) => blocks[id]!)
  const shelled = inShells(marked, samples)
  const body = shelled.search(/<\/body>/i)
  const joined = shelled === marked ? marked : body >= 0 ? `${shelled.slice(0, body)}${FIT}\n${shelled.slice(body)}` : `${shelled}\n${FIT}`
  // the app's position: fixed parts (a header, a bottom tab bar) stay in their canvas, not the page
  const kits = sampleApps(marked).flatMap(app => (samples[app] ? [kitBlock(app, samples[app])] : []))
  const css = [...kits, ...styles(asis)].join("\n")
  if (css === "") return { html: joined }
  const last = [...joined.matchAll(/<style\b/gi)].at(-1)?.index
  if (last !== undefined) return { html: `${joined.slice(0, last)}${css}\n${joined.slice(last)}` }
  const head = joined.search(/<\/head>/i)
  return { html: head >= 0 ? `${joined.slice(0, head)}${css}\n${joined.slice(head)}` : `${css}\n${joined}` }
}

// The browser half of /rein:sample: imported by the ego-browser rounds the
// skill writes. It opens nothing itself; each function takes the round's Page.
//
//   prepare(page, viewport)   first in every round (a round's browser session
//                             forgets it): no alert or confirm stops a
//                             load, and the app's screen size
//   capture(page, file)       the screen now open: its sheets (every frame),
//                             and when the screen sits in a content iframe,
//                             the page around it (the shell); one entry
//                             appended to the JSON file
//   build(page, file, dir)    from the captures: kit-raw.css, shell.html,
//                             assets/ and meta.json in dir, for finish.py
//   preview(page, dir, css)   the shell drawn from the finished kit alone,
//                             as preview.png in dir, to set beside the real page
//
// The CSS is parsed by the page's own engine (CSSStyleSheet), so the
// selectors are rewritten by rule, never by matching text.

const fs = await import("node:fs/promises")
const path = await import("node:path")

// ---------- selectors (also run in the page, so no closures) ----------

// a selector list split at its top-level commas
export function splitSelectors(list) {
  const out = []
  let depth = 0, cur = ""
  for (const ch of list) {
    if (ch === "(" || ch === "[") depth++
    if (ch === ")" || ch === "]") depth--
    if (ch === "," && depth === 0) { out.push(cur.trim()); cur = "" } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

// a screen's selector under .canvas: html, :root and body become .canvas
export function prefixSelector(s) {
  s = s.replace(/^(html|:root)(?![\w-])/i, ".canvas")
  if (s.startsWith(".canvas")) return s.replace(/^\.canvas\s*>?\s*body(?![\w-])/i, ".canvas")
  if (/^body(?![\w-])/i.test(s)) return s.replace(/^body/i, ".canvas")
  return ".canvas " + s
}

// a shell's selector inside @scope (.shell-canvas): html, :root and body become :scope
export function scopeSelector(s) {
  return s.replace(/^(html|:root)(?![\w-])\s*>?\s*body(?![\w-])/i, ":scope").replace(/^(html|:root|body)(?![\w-])/i, ":scope")
}

// ---------- prepare ----------

export async function prepare(page, viewport) {
  await page.cdp("Page.addScriptToEvaluateOnNewDocument", {
    source: "window.alert = function () {}; window.confirm = function () { return false }; window.prompt = function () { return null };",
  })
  if (viewport) {
    await page.cdp("Emulation.setDeviceMetricsOverride", { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: !!viewport.mobile })
    if (viewport.mobile) await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 })
  }
}

// ---------- capture ----------

// runs in the page: self-contained
async function collect() {
  const sheetsOf = (doc) => {
    const out = []
    const walk = (sheet) => {
      let rules
      try { rules = sheet.cssRules } catch { out.push({ href: sheet.href, blocked: true }); return }
      const parts = []
      for (const r of rules) {
        if (r instanceof CSSImportRule) { if (r.styleSheet) walk(r.styleSheet); continue }
        parts.push(r.cssText)
      }
      out.push({ href: sheet.href, base: sheet.href || doc.location.href, text: parts.join("\n") })
    }
    for (const s of doc.styleSheets) walk(s)
    for (const s of doc.adoptedStyleSheets || []) walk(s)
    return out
  }
  // the content frame: the largest visible same-origin iframe, at least 40% of the viewport
  const area = innerWidth * innerHeight
  let frame = null
  for (const f of document.querySelectorAll("iframe")) {
    const r = f.getBoundingClientRect()
    let doc = null
    try { doc = f.contentDocument } catch {}
    if (!doc || r.width * r.height < area * 0.4) continue
    if (!frame || r.width * r.height > frame.r.width * frame.r.height) frame = { f, r, doc }
  }
  const entry = { url: location.href, viewport: { width: innerWidth, height: innerHeight }, top: sheetsOf(document), frame: null, shell: null }
  if (!frame) return entry
  entry.frame = { url: frame.doc.location.href, sheets: sheetsOf(frame.doc) }
  const body = document.body.cloneNode(true)
  body.querySelectorAll("script, noscript, link, style, template").forEach(n => n.remove())
  const live = [...document.querySelectorAll("iframe")].indexOf(frame.f)
  const slot = document.createElement("div")
  slot.id = "rein-slot"
  slot.setAttribute("style", `width: ${frame.r.width}px; height: ${frame.r.height}px; overflow: auto; background: #fff;`)
  body.querySelectorAll("iframe")[live].replaceWith(slot)
  for (const img of body.querySelectorAll("img[src]")) {
    try {
      const blob = await (await fetch(img.src)).blob()
      img.setAttribute("src", await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob) }))
    } catch { img.removeAttribute("src") }
  }
  entry.shell = { html: body.innerHTML, attrs: [...document.body.attributes].map(a => [a.name, a.value]) }
  return entry
}

export async function capture(page, file) {
  const entry = await page.evaluate(collect)
  let all = []
  try { all = JSON.parse(await fs.readFile(file, "utf8")) } catch {}
  all.push(entry)
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, JSON.stringify(all))
  const blocked = [...entry.top, ...(entry.frame?.sheets ?? [])].filter(s => s.blocked).map(s => s.href)
  return { url: entry.url, frame: entry.frame?.url ?? null, sheets: (entry.frame ?? entry).sheets?.length ?? entry.top.length, blocked, captures: all.length }
}

// ---------- build ----------

// runs in the page (as a string, with the selector helpers passed in)
function transform(arg, splitSelectors, prefixSelector, scopeSelector) {
  const parse = (t) => { const s = new CSSStyleSheet(); s.replaceSync(t); return s.cssRules }
  const top = [], fonts = new Set()
  const emit = (rules, map) => {
    const out = []
    for (const r of rules) {
      if (r instanceof CSSStyleRule) out.push(`${splitSelectors(r.selectorText).map(map).join(", ")} { ${r.style.cssText} }`)
      else if (r instanceof CSSMediaRule || r instanceof CSSSupportsRule) {
        const inner = emit(r.cssRules, map)
        if (inner) out.push(`${r.cssText.slice(0, r.cssText.indexOf("{")).trim()} { ${inner} }`)
      } else if (r instanceof CSSFontFaceRule) { if (!fonts.has(r.cssText)) { fonts.add(r.cssText); top.push(r.cssText) } }
      else if (!(r instanceof CSSImportRule)) top.push(r.cssText)
    }
    return out.join("\n")
  }
  const screen = emit(parse(arg.screen), prefixSelector)
  const shell = arg.shell === null ? "" : `@scope (.shell-canvas) to (#rein-slot) {\n${emit(parse(arg.shell), scopeSelector)}\n}`
  const css = [...top, screen, shell].join("\n")
  const check = new CSSStyleSheet()
  check.replaceSync(css)
  return { css, rules: check.cssRules.length }
}

const key = (href) => (href || "").split("?")[0]
const absolute = (s) => s.text.replace(/url\("([^"]+)"\)/g, (m, u) => (u.startsWith("data:") ? m : `url("${new URL(u, s.base).href}")`))

export async function build(page, file, dir) {
  const all = JSON.parse(await fs.readFile(file, "utf8"))
  const framed = all.filter(e => e.frame)
  let screen, specific = []
  if (framed.length > 0) {
    // the sheets every screen loads; a screen's own sheet stays in the repository
    const lists = framed.map(e => e.frame.sheets.filter(s => s.href && !s.blocked))
    screen = lists[0].filter(s => lists.every(l => l.some(x => key(x.href) === key(s.href))))
    specific = [...new Set(lists.flat().filter(s => !screen.some(c => key(c.href) === key(s.href))).map(s => key(s.href)))]
  } else {
    // one document: every sheet any capture saw, once (CSS-in-JS adds a sheet per component shown)
    const seen = new Set()
    screen = all.flatMap(e => e.top).filter(s => !s.blocked && !seen.has(s.text) && seen.add(s.text))
  }
  const shellEntry = framed[0] ?? null
  const arg = {
    screen: screen.map(absolute).join("\n"),
    shell: shellEntry ? shellEntry.top.filter(s => !s.blocked).map(absolute).join("\n") : null,
  }
  const call = `(${transform})(${JSON.stringify(arg)}, ${splitSelectors}, ${prefixSelector}, ${scopeSelector})`
  const out = await page.evaluate(call)
  await fs.mkdir(path.join(dir, "assets"), { recursive: true })
  await fs.writeFile(path.join(dir, "kit-raw.css"), out.css)

  const urls = [...new Set([...out.css.matchAll(/url\("(https?:[^"]+)"\)/g)].map(m => m[1]))]
  const assets = []
  for (const [i, u] of urls.entries()) {
    const ext = (key(u).match(/\.(\w+)$/) || [, "bin"])[1].toLowerCase()
    const target = path.join(dir, "assets", `${i}.${ext}`).replace(/\\/g, "/")
    try {
      const r = await page.fetch(u, { saveAs: target, timeout: 30000 })
      assets.push({ url: u, file: target, ext, ok: r.ok, size: (await fs.stat(target)).size })
    } catch (e) { assets.push({ url: u, error: String(e.message).slice(0, 120) }) }
  }
  await fs.writeFile(path.join(dir, "assets.json"), JSON.stringify(assets, null, 1))

  if (shellEntry) {
    const v = shellEntry.viewport
    const attrs = shellEntry.shell.attrs.filter(([k]) => k !== "class").map(([k, val]) => ` ${k}="${val.replace(/"/g, "&quot;")}"`).join("")
    const cls = (shellEntry.shell.attrs.find(([k]) => k === "class") || [, ""])[1]
    await fs.writeFile(path.join(dir, "shell.html"),
      `<div class="shell-canvas ${cls}"${attrs} style="position: relative; width: ${v.width}px; height: ${v.height}px !important; overflow: hidden;">${shellEntry.shell.html}</div>\n`)
  }
  const meta = {
    captured: all.map(e => e.frame?.url ?? e.url),
    viewport: all[0].viewport,
    shell: !!shellEntry,
    sheets: screen.map(s => key(s.href) || "(inline)"),
    specific,
    assets: assets.length,
    failed: assets.filter(a => a.error || !a.ok).map(a => a.url),
  }
  await fs.writeFile(path.join(dir, "meta.json"), JSON.stringify(meta, null, 1))
  return { rules: out.rules, length: out.css.length, ...meta }
}

// ---------- preview ----------

export async function preview(page, dir, css) {
  const shell = await fs.readFile(path.join(dir, "shell.html"), "utf8")
  const kit = await fs.readFile(css, "utf8")
  const file = path.join(dir, "preview.html").replace(/\\/g, "/")
  await fs.writeFile(file, `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body { margin: 0; }</style><style>\n${kit}\n</style></head><body>${shell}</body></html>`)
  await page.goto(`file:///${file.replace(/^\//, "")}`, { timeout: 30000 })
  await page.waitForTimeout(800)
  return await page.screenshot({ path: path.join(dir, "preview.png").replace(/\\/g, "/") })
}

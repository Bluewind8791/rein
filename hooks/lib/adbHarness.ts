import { doneFile, fileUrl, handoffFile, HARNESS_FILE, lostFile } from "./egoHarness.ts"

// The module a rein:adb-driver's round imports on its first line, as
// egoHarness is for an ego driver: the hook writes it into each attempt's
// evidence folder as harness.mjs, its settings baked in, and the round runs
// as `node <folder>/round-NN.mjs`. It drives the emulator with adb alone:
// uiautomator's screen tree for what is on the screen (about 3 s a dump,
// measured on API 37), input for taps, keys and swipes, screencap for
// screenshots, logcat for the app's log. Text goes through ADBKeyBoard when
// it is the input method (ADB_INPUT_B64, so Korean too), else through
// `input text`, which takes ASCII only. The first round of an attempt
// force-stops the app and starts it again in a cleared task, so each check
// starts from the app's start, not from a screen of another package an
// earlier check left in the app's task; its data stays, so a login does. Every action goes to
// round-NN.log, each evidence file is named after the round, and the round's
// end leaves the same handoff, done and lost files as an ego round: lost
// when the emulator does not answer.

export type AdbHarnessConfig = {
  folder: string // the attempt's evidence folder, forward slashes
  adb: string // the adb program
  serial: string // the emulator's adb serial
  package: string // the app's package name
}

export function adbImportLine(folder: string): string {
  return `import { screen, find, tap, type, clear, key, swipe, wait, shot, logcat, handOff, done } from "${fileUrl(`${folder}/${HARNESS_FILE}`)}"`
}

export function adbHarnessSource(cfg: AdbHarnessConfig): string {
  return `const CFG = ${JSON.stringify(cfg)}\nconst HANDOFF = ${JSON.stringify(handoffFile("NN"))}\nconst DONE = ${JSON.stringify(doneFile("NN"))}\nconst LOST = ${JSON.stringify(lostFile("NN"))}\n${HARNESS}`
}

const HARNESS = String.raw`const fs = await import("node:fs/promises")
const { execFileSync } = await import("node:child_process")
const folder = CFG.folder
const files = await fs.readdir(folder)
const rounds = files.map(f => /^round-(\d+)\.mjs$/.exec(f)).filter(Boolean).map(m => m[1]).sort()
const round = rounds.at(-1) ?? "01"
const at = name => folder + "/" + name
const counts = {}
const next = kind => { counts[kind] = (counts[kind] ?? 0) + 1; return "round-" + round + "-" + kind + "-" + counts[kind] }
const clip = (v, n = 300) => { const s = typeof v === "string" ? v : JSON.stringify(v); return s === undefined ? "" : s.length > n ? s.slice(0, n) + "…" : s }
const log = async line => fs.appendFile(at("round-" + round + ".log"), JSON.stringify({ t: new Date().toISOString(), ...line }) + "\n")
const saved = name => console.log("[rein] saved " + name)
const exists = async name => fs.access(at(name)).then(() => true, () => false)
const pause = ms => new Promise(r => setTimeout(r, ms))

const adb = (args, timeout = 60000) => execFileSync(CFG.adb, ["-s", CFG.serial, ...args], { maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "pipe"], timeout, windowsHide: true })
const sh = (...args) => adb(["shell", ...args]).toString().replace(/\r/g, "")

try {
  sh("true")
} catch (e) {
  await fs.writeFile(at(LOST.replace("NN", round)), JSON.stringify({ serial: CFG.serial }))
  await log({ action: "emulator", result: "lost" })
  console.log("[rein] the emulator " + CFG.serial + " does not answer (closed?). Stop this round; the hook says what follows.")
  process.exit(0)
}

// a check handed to the user goes on only once the hook says they are done.
if (await exists("handed")) {
  if (!(await exists("takeover"))) {
    console.log("[rein] the emulator is still handed to the user. Stop this round and report it.")
    process.exit(0)
  }
  await fs.rm(at("handed"), { force: true })
  await fs.rm(at("takeover"), { force: true })
  await log({ action: "takeOver", result: "ok" })
}

// the first round of an attempt starts the app anew.
if (!files.some(f => /^round-\d+\.log$/.test(f))) {
  sh("am", "force-stop", CFG.package)
  const found = sh("cmd", "package", "resolve-activity", "--brief", CFG.package).trim().split("\n").at(-1)?.trim() ?? ""
  if (!found.includes("/")) {
    await log({ action: "launch", target: CFG.package, result: "no launcher activity" })
    throw new Error("[rein] " + CFG.package + " has no launcher activity on the emulator: the app is not installed. Stop and report it.")
  }
  sh("am", "start", "-W", "--activity-clear-task", "-n", found)
  await log({ action: "launch", target: found, result: "ok" })
}

const XML = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
const unxml = s => s.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : XML[e] ?? m)
function dump() {
  sh("uiautomator", "dump", "/sdcard/rein-screen.xml")
  return adb(["exec-out", "cat", "/sdcard/rein-screen.xml"]).toString("utf8")
}
function nodesOf(xml) {
  return [...xml.matchAll(/<node ([^>]*?)\/?>/g)].map(m => {
    const a = Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(x => [x[1], unxml(x[2])]))
    const b = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(a.bounds ?? "")?.slice(1).map(Number) ?? [0, 0, 0, 0]
    return { text: a.text ?? "", id: a["resource-id"] ?? "", desc: a["content-desc"] ?? "", cls: a.class ?? "", hint: a.hint ?? "", clickable: a.clickable === "true", enabled: a.enabled === "true", checked: a.checked === "true", selected: a.selected === "true", focused: a.focused === "true", bounds: b, x: (b[0] + b[2]) >> 1, y: (b[1] + b[3]) >> 1 }
  })
}
const matches = (n, sel) =>
  (sel.text === undefined || n.text === sel.text) &&
  (sel.contains === undefined || n.text.includes(sel.contains) || n.desc.includes(sel.contains)) &&
  (sel.id === undefined || n.id === sel.id || n.id.endsWith(":id/" + sel.id)) &&
  (sel.desc === undefined || n.desc === sel.desc) &&
  (sel.cls === undefined || n.cls === sel.cls || n.cls.endsWith("." + sel.cls))

// every node of the screen now; with a note, the tree is kept as evidence.
export async function screen(note) {
  const xml = dump()
  const nodes = nodesOf(xml)
  if (note !== undefined) {
    const name = next("screen") + ".xml"
    await fs.writeFile(at(name), "<!-- " + String(note).replace(/--/g, "- -") + " -->\n" + xml)
    await log({ action: "screen", target: clip(note), result: name })
    saved(name)
  }
  return nodes
}
// the first node (or the index-th) that matches sel, waiting for it up to
// timeout ms; undefined when none shows.
export async function find(sel, opts = {}) {
  const until = Date.now() + (opts.timeout ?? 10000)
  while (true) {
    const found = nodesOf(dump()).filter(n => matches(n, sel))
    const n = found[opts.index ?? 0]
    if (n || Date.now() >= until) {
      await log({ action: "find", target: clip(sel), result: n ? n.text || n.id || n.desc || n.cls : "none" })
      return n
    }
    await pause(500)
  }
}
export async function tap(target, opts = {}) {
  const n = typeof target?.x === "number" ? target : await find(target, opts)
  if (!n) throw new Error("[rein] nothing on the screen matches " + JSON.stringify(target))
  sh("input", "tap", String(n.x), String(n.y))
  await log({ action: "tap", target: clip(n.text || n.id || n.desc || [n.x, n.y]), result: "ok" })
  await pause(opts.settle ?? 800)
}
const viaKeyboard = () => sh("settings", "get", "secure", "default_input_method").trim() === "com.android.adbkeyboard/.AdbIME"
// text into the field that has the focus, once one has it: a tap that opens
// a screen leaves no field focused for a while (measured: text sent then is lost).
export async function type(text, opts = {}) {
  const until = Date.now() + (opts.timeout ?? 10000)
  while (!nodesOf(dump()).some(n => n.focused && /EditText|AutoCompleteTextView/.test(n.cls))) {
    if (Date.now() >= until) throw new Error("[rein] no text field has the focus: tap the field first.")
    await pause(300)
  }
  if (viaKeyboard()) sh("am", "broadcast", "-a", "ADB_INPUT_B64", "--es", "msg", Buffer.from(String(text), "utf8").toString("base64"))
  else if (/^[\x20-\x7e]*$/.test(text)) sh("input", "text", "'" + String(text).replace(/ /g, "%s").replace(/'/g, "'\\''") + "'")
  else throw new Error("[rein] ADBKeyBoard is not the emulator's input method, and adb types ASCII only: hand this step to the user (handOff).")
  await log({ action: "type", target: clip(text), result: "ok" })
  await pause(500)
}
// empties the field that has the focus.
export async function clear() {
  if (!viaKeyboard()) throw new Error("[rein] clearing a field takes ADBKeyBoard as the emulator's input method: hand this step to the user (handOff).")
  sh("am", "broadcast", "-a", "ADB_CLEAR_TEXT")
  await log({ action: "clear", result: "ok" })
  await pause(300)
}
// a key by its KEYCODE_ name without the prefix: back, enter, home, tab.
export async function key(name) {
  sh("input", "keyevent", "KEYCODE_" + String(name).toUpperCase())
  await log({ action: "key", target: String(name), result: "ok" })
  await pause(500)
}
export async function swipe(x1, y1, x2, y2, ms = 300) {
  sh("input", "swipe", String(x1), String(y1), String(x2), String(y2), String(ms))
  await log({ action: "swipe", target: [x1, y1, x2, y2, ms].join(","), result: "ok" })
  await pause(500)
}
export async function wait(ms) {
  await pause(ms)
  await log({ action: "wait", target: String(ms), result: "ok" })
}
export async function shot(note) {
  const name = next("shot") + ".png"
  await fs.writeFile(at(name), adb(["exec-out", "screencap", "-p"]))
  await fs.appendFile(at("round-" + round + "-shots.txt"), name + ": " + note + "\n")
  await log({ action: "shot", target: clip(note), result: name })
  saved(name)
  return name
}
// the app's log since it started (its process's lines), the last lines
// lines of it; the whole device's when the app is not running.
export async function logcat(note, opts = {}) {
  const pid = sh("pidof", CFG.package).trim().split(/\s+/)[0]
  const text = sh("logcat", "-d", "-v", "time", ...(pid ? ["--pid=" + pid] : []), "-t", String(opts.lines ?? 2000))
  const name = next("logcat") + ".txt"
  await fs.writeFile(at(name), "# " + note + "\n# " + (pid ? "pid " + pid + " of " + CFG.package : "the whole device: " + CFG.package + " is not running") + "\n\n" + text)
  await log({ action: "logcat", target: clip(note), result: name })
  saved(name)
  return text
}
export async function handOff(what) {
  await fs.writeFile(at("handed"), "")
  await fs.writeFile(at(HANDOFF.replace("NN", round)), JSON.stringify({ what, serial: CFG.serial }))
  await log({ action: "handOff", target: clip(what), result: "ok" })
  console.log("[rein] handed the emulator " + CFG.serial + " to the user: " + what)
  process.exit(0)
}
export async function done(summary) {
  await fs.writeFile(at(DONE.replace("NN", round)), JSON.stringify({ summary }))
  await log({ action: "done", target: clip(summary), result: "ok" })
  console.log("[rein] done: " + summary)
  process.exit(0)
}
`

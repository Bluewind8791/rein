// Gets the emulator an Android app's e2e checks run in ready, for the hook.
// The hook runs it as
//   node emulator.js ready <avd>
// and reads one JSON line from stdout:
//   {"serial","adb","keyboard"}  exit 0
//   {"error":"<why>"}            exit 2
// It finds the running emulator of that AVD (each `emulator-NNNN` adb lists,
// by `adb emu avd name`), or starts it with its window, so the person sees
// what the driver does and can take a step over, and waits until it has
// booted. When ADBKeyBoard is installed there it makes it the input method:
// `adb shell input text` types no Korean (measured: a NullPointerException
// on API 37), ADBKeyBoard's ADB_INPUT_B64 broadcast does. keyboard says
// whether it is. adb is the adb the driver's harness runs.
const fs = require("fs")
const path = require("path")
const { spawn, execFileSync } = require("child_process")

const KEYBOARD = "com.android.adbkeyboard/.AdbIME"
const BOOT_MS = 300_000

// adb and emulator of the SDK ANDROID_HOME (or ANDROID_SDK_ROOT) names, else
// the names alone, for the PATH.
function tools(env = process.env) {
  const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT
  const exe = process.platform === "win32" ? ".exe" : ""
  const inSdk = (dir, name) => {
    if (!sdk) return name
    const p = path.join(sdk, dir, name + exe)
    return fs.existsSync(p) ? p : name
  }
  return { adb: inSdk("platform-tools", "adb"), emulator: inSdk("emulator", "emulator") }
}

// exec(file, args) runs a program and gives its stdout, throwing when it
// fails; start(file, args) starts one that outlives this script.
function system() {
  return {
    exec: (file, args, timeout = 30_000) => execFileSync(file, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout, windowsHide: true }),
    start: (file, args) => spawn(file, args, { detached: true, stdio: "ignore", windowsHide: false }).unref(),
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    now: () => Date.now(),
  }
}

// the serial of the running emulator of avd, if one is.
function serialOf(sys, adb, avd) {
  const listed = sys.exec(adb, ["devices"]).split(/\r?\n/).map(l => /^(emulator-\d+)\s+device$/.exec(l.trim())?.[1]).filter(Boolean)
  for (const serial of listed) {
    try {
      if (sys.exec(adb, ["-s", serial, "emu", "avd", "name"]).split(/\r?\n/)[0].trim() === avd) return serial
    } catch {}
  }
  return undefined
}

const booted = (sys, adb, serial) => {
  try {
    return sys.exec(adb, ["-s", serial, "shell", "getprop", "sys.boot_completed"]).trim() === "1"
  } catch {
    return false
  }
}

async function ready(avd, sys = system(), tool = tools()) {
  let serial
  try {
    serial = serialOf(sys, tool.adb, avd)
  } catch (e) {
    return { error: `adb did not run (${tool.adb}): ${String(e.message).split("\n")[0]}. Install the Android SDK platform-tools, or set ANDROID_HOME to the SDK.` }
  }
  if (!serial) {
    try {
      const avds = sys.exec(tool.emulator, ["-list-avds"]).split(/\r?\n/).map(l => l.trim()).filter(Boolean)
      if (!avds.includes(avd)) return { error: `the emulator has no AVD named ${avd}; it has ${avds.join(", ") || "none"}` }
    } catch (e) {
      return { error: `the emulator did not run (${tool.emulator}): ${String(e.message).split("\n")[0]}. Install the Android Emulator, or set ANDROID_HOME to the SDK.` }
    }
    sys.start(tool.emulator, ["-avd", avd])
  }
  const until = sys.now() + BOOT_MS
  while (true) {
    serial = serial ?? serialOf(sys, tool.adb, avd)
    if (serial && booted(sys, tool.adb, serial)) break
    if (sys.now() >= until) return { error: `the emulator ${avd} did not boot within ${BOOT_MS / 60_000} minutes` }
    await sys.sleep(2000)
  }
  let keyboard = false
  try {
    if (sys.exec(tool.adb, ["-s", serial, "shell", "pm", "list", "packages", "com.android.adbkeyboard"]).includes("package:com.android.adbkeyboard")) {
      sys.exec(tool.adb, ["-s", serial, "shell", "ime", "enable", KEYBOARD])
      sys.exec(tool.adb, ["-s", serial, "shell", "ime", "set", KEYBOARD])
      keyboard = true
    }
  } catch {}
  return { serial, adb: tool.adb, keyboard }
}

module.exports = { ready, tools, serialOf }

if (require.main === module) {
  const [, , cmd, avd] = process.argv
  if (cmd !== "ready" || !avd) {
    process.stdout.write(JSON.stringify({ error: "usage: node emulator.js ready <avd>" }) + "\n")
    process.exit(2)
  }
  ready(avd).then(r => {
    process.stdout.write(JSON.stringify(r) + "\n")
    process.exit(r.error ? 2 : 0)
  })
}

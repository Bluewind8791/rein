"use strict"

const test = require("node:test")
const assert = require("node:assert")
const { ready } = require("../../hooks/emulator.js")

const TOOLS = { adb: "adb", emulator: "emulator" }

// a fake machine: emulators, by serial, each with its AVD, whether it has
// booted and its packages; avds, what `emulator -list-avds` lists. start
// boots the AVD as emulator-5556 after `boots` polls.
function machine({ running = {}, avds = ["api-37"], boots = 2, broken } = {}) {
  const calls = []
  let polls = 0
  let starting
  const sys = {
    exec(file, args) {
      calls.push([file, ...args].join(" "))
      if (broken === file) throw new Error(`spawn ${file} ENOENT`)
      if (file === "emulator") return avds.join("\n") + "\n"
      if (args[0] === "devices") return "List of devices attached\n" + Object.keys(running).map(s => `${s}\tdevice\n`).join("")
      const one = running[args[1]]
      if (!one) throw new Error("device not found")
      const rest = args.slice(2).join(" ")
      if (rest === "emu avd name") return `${one.avd}\r\nOK\r\n`
      if (rest === "shell getprop sys.boot_completed") return one.booted ? "1\r\n" : "\r\n"
      if (rest.startsWith("shell pm list packages")) return (one.packages ?? []).map(p => `package:${p}\n`).join("")
      return ""
    },
    start(file, args) {
      calls.push(`start ${file} ${args.join(" ")}`)
      starting = args[1]
    },
    async sleep() {
      polls++
      if (starting && polls >= boots) running["emulator-5556"] = { avd: starting, booted: polls > boots }
    },
    now: () => polls * 2000,
  }
  return { sys, calls }
}

test("an emulator of the AVD already running is the one, with ADBKeyBoard made the input method", async () => {
  const { sys, calls } = machine({ running: { "emulator-5554": { avd: "other", booted: true }, "emulator-5556": { avd: "api-37", booted: true, packages: ["com.android.adbkeyboard"] } } })
  assert.deepStrictEqual(await ready("api-37", sys, TOOLS), { serial: "emulator-5556", adb: "adb", keyboard: true })
  assert.ok(calls.includes("adb -s emulator-5556 shell ime set com.android.adbkeyboard/.AdbIME"))
  assert.ok(!calls.some(c => c.startsWith("start")))
})

test("with none running, the AVD starts with its window and the hook waits for its boot", async () => {
  const { sys, calls } = machine()
  assert.deepStrictEqual(await ready("api-37", sys, TOOLS), { serial: "emulator-5556", adb: "adb", keyboard: false })
  assert.ok(calls.includes("start emulator -avd api-37"))
  assert.ok(!calls.some(c => c.includes("ime set")))
})

test("an AVD the emulator does not have, a missing adb and a boot that never ends are errors", async () => {
  assert.deepStrictEqual(await ready("nope", machine().sys, TOOLS), { error: "the emulator has no AVD named nope; it has api-37" })
  assert.match((await ready("api-37", machine({ broken: "adb" }).sys, TOOLS)).error, /^adb did not run \(adb\): spawn adb ENOENT\. Install the Android SDK platform-tools/)
  assert.match((await ready("api-37", machine({ broken: "emulator" }).sys, TOOLS)).error, /^the emulator did not run/)
  assert.deepStrictEqual(await ready("api-37", machine({ boots: 1e9 }).sys, TOOLS), { error: "the emulator api-37 did not boot within 5 minutes" })
})

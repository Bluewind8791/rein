import { checkConfig } from "./parse.ts"

// a repository's .rein/config.json, as qa reads it. plan made
// sure `qa` is there (checkConfig); the rest is optional.

// one app the e2e checks drive: where it opens, and how to log in (free
// text: the account, its password, the way to log in). note, what every
// check of the app must mind (a dialog after login, say), free text the
// person reads too, so no password. On the ego path, profile, the ego
// profile the app's checks run in, and profiles, the profile of each
// account a check's `- 계정:` names, both by profile name. viewport, the
// screen size the ego checks set on every page of the app, so its
// screenshots come out at that size; with mobile, as a phone with touch. An Android app (platform "android")
// has no url: build, the command that builds the app and installs it on
// the emulator, avd, the emulator (Android Virtual Device) it runs in, and
// package, the installed app's package name (its applicationId).
export type App = { url?: string; platform?: "android"; build?: string; avd?: string; package?: string; login?: string; note?: string; profile?: string; profiles?: Record<string, string>; viewport?: { width: number; height: number; mobile?: boolean } }

// whether an app is an Android app, tested on an emulator, not in a browser.
export const isAndroid = (app: App | undefined) => app?.platform === "android"

export type E2e = {
  apps: Record<string, App>
  production: string[]
  backends: string[] // the hosts the apps send their requests to
  timeout?: number // minutes per check, default 30, max 60
}

// setup: `worktree.setup`, what the hook runs in a worktree it just made
// (installing dependencies, say); [] for none. precheck: quick commands
// (a compile, a typecheck) the hook runs before review; [] for none.
// ports: the port of each named server of the repository as the main
// working tree runs it; an app's url and the backends name one as
// `{<name>}`. A run's worktree gets its own port for each name, so runs
// side by side do not test each other's servers.
export type Config = { qa: string[]; precheck: string[]; e2e?: E2e; setup: string[]; ports: Record<string, number> }

// `{<name>}` in an url or a host: the port of that name.
export const PORT_SLOT = /\{([A-Za-z][\w-]*)\}/g
const withPort = (s: string, ports: Record<string, number>) => s.replace(PORT_SLOT, (slot, name: string) => (ports[name] !== undefined ? String(ports[name]) : slot))

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [])
const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : undefined)

// `apps`, or the form before it (`url`, `account`), read as one app
// named `app` whose login is the account.
function appsOf(e2e: Record<string, unknown>): Record<string, App> | undefined {
  const apps = e2e.apps
  if (apps && typeof apps === "object" && !Array.isArray(apps)) {
    const out: Record<string, App> = {}
    for (const [name, v] of Object.entries(apps as Record<string, unknown>)) {
      const app = (v && typeof v === "object" ? v : {}) as Record<string, unknown>
      const url = text(app.url)
      const profiles = app.profiles && typeof app.profiles === "object" && !Array.isArray(app.profiles)
        ? Object.fromEntries(Object.entries(app.profiles as Record<string, unknown>).flatMap(([account, p]) => (text(p) ? [[account, text(p)!]] : [])))
        : undefined
      const vp = app.viewport as Record<string, unknown> | undefined
      const android = app.platform === "android" && text(app.build) && text(app.avd) && text(app.package)
      if (url || android) {
        out[name] = {
          ...(url ? { url } : {}),
          ...(android ? { platform: "android" as const, build: text(app.build), avd: text(app.avd), package: text(app.package) } : {}),
          ...(text(app.login) ? { login: text(app.login) } : {}),
          ...(text(app.note) ? { note: text(app.note) } : {}),
          ...(text(app.profile) ? { profile: text(app.profile) } : {}),
          ...(profiles && Object.keys(profiles).length > 0 ? { profiles } : {}),
          ...(vp && typeof vp.width === "number" && typeof vp.height === "number" ? { viewport: { width: vp.width, height: vp.height, ...(vp.mobile === true ? { mobile: true } : {}) } } : {}),
        }
      }
    }
    return Object.keys(out).length > 0 ? out : undefined
  }
  const url = text(e2e.url)
  return url ? { app: { url, ...(text(e2e.account) ? { login: text(e2e.account) } : {}) } } : undefined
}

// the config, each `{<name>}` of the apps' urls, Android builds and the backends filled
// with the run's own port of that name (own, from its worktree), else the
// config's `ports`.
export function readConfig(raw: string, own: Record<string, number> = {}): Config {
  const data = JSON.parse(raw.replace(/^﻿/, "")) as Record<string, unknown>
  const e2e = data.e2e as Record<string, unknown> | undefined
  const apps = e2e ? appsOf(e2e) : undefined
  const worktree = data.worktree as Record<string, unknown> | undefined
  const listed = data.ports && typeof data.ports === "object" && !Array.isArray(data.ports) ? (data.ports as Record<string, unknown>) : {}
  const ports = Object.fromEntries(Object.entries(listed).filter((e): e is [string, number] => typeof e[1] === "number"))
  const filled = { ...ports, ...own }
  return {
    qa: strings(data.qa),
    precheck: strings(data.precheck),
    setup: worktree && typeof worktree === "object" ? strings(worktree.setup) : [],
    ports,
    e2e:
      e2e && apps
        ? {
            apps: Object.fromEntries(Object.entries(apps).map(([name, app]) => [name, { ...app, ...(app.url !== undefined ? { url: withPort(app.url, filled) } : {}), ...(app.build !== undefined ? { build: withPort(app.build, filled) } : {}) }])),
            production: strings(e2e.production),
            backends: strings(e2e.backends).map(b => withPort(b, filled)),
            timeout: typeof e2e.timeout === "number" ? e2e.timeout : undefined,
          }
        : undefined,
  }
}

// the e2e of a run: the apps of every repository's config with e2e, in the
// repositories' order, each app from the first config that names it, with
// the repository it came from; the hosts of all of them; the longest
// timeout. undefined when no config has e2e.
export function runE2e(repos: string[], configs: Record<string, { e2e?: E2e } | undefined>): { e2e: E2e; repoOf: Record<string, string> } | undefined {
  const apps: Record<string, App> = {}
  const repoOf: Record<string, string> = {}
  const production = new Set<string>()
  const backends = new Set<string>()
  let timeout: number | undefined
  let any = false
  for (const repo of repos) {
    const e2e = configs[repo]?.e2e
    if (!e2e) continue
    any = true
    for (const [name, app] of Object.entries(e2e.apps)) {
      if (apps[name] !== undefined) continue
      apps[name] = app
      repoOf[name] = repo
    }
    for (const h of e2e.production) production.add(h)
    for (const h of e2e.backends) backends.add(h)
    if (e2e.timeout !== undefined) timeout = Math.max(timeout ?? 0, e2e.timeout)
  }
  if (!any) return undefined
  return { e2e: { apps, production: [...production], backends: [...backends], ...(timeout !== undefined ? { timeout } : {}) }, repoOf }
}

// a config as the run keeps it: the commands and every e2e field (where
// e2e may go, as whom, how long). precheck is there only when the config
// has any; review runs it from here.
export type ConfigView = {
  qa: string[]
  precheck?: string[]
  e2e?: { apps: Record<string, App>; production: string[]; backends: string[]; timeout?: number }
}

export function viewOf(config: Config): ConfigView {
  const e2e = config.e2e
  const head = { qa: config.qa, ...(config.precheck.length > 0 ? { precheck: config.precheck } : {}) }
  if (!e2e) return head
  const { apps, production, backends, timeout } = e2e
  return { ...head, e2e: { apps, production, backends, timeout } }
}


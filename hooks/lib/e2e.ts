import type { E2e } from "./config.ts"
import type { Check } from "./parse.ts"
import type { CheckRun } from "./state.ts"

// What the integration qa's checks share, whatever drives them.

// a check's time limit in minutes: its own `- 시간:`, else config
// `e2e.timeout`, default 30, at most 60.
export function checkMinutes(e2e: E2e, check: Check): number {
  const t = check.minutes ?? e2e.timeout
  return typeof t === "number" && t >= 1 ? Math.min(Math.floor(t), 60) : 30
}

// The host alone: lowercase, no userinfo, port or trailing dot.
const hostOf = (s: string) => {
  try {
    return new URL(s.includes("://") ? s : `http://${s}`).hostname.toLowerCase().replace(/\.+$/, "")
  } catch {
    return undefined
  }
}

// whether an url or host is a production host. An entry matches its
// exact host; `*.example.com` matches every host under example.com. One the
// hook cannot read counts as production, since it cannot tell.
export function isProduction(target: string, production: string[]): boolean {
  const host = hostOf(target)
  if (host === undefined) return true
  return production.some(p => {
    const entry = p.trim()
    if (entry.startsWith("*.")) {
      const base = hostOf(entry.slice(2))
      return base !== undefined && host.endsWith(`.${base}`)
    }
    return hostOf(entry) === host
  })
}

// what of the urls of the apps the checks use and of the
// backends is production, in the words the halt reason uses; empty when e2e
// may run.
export function productionTargets(e2e: E2e, apps: string[]): string[] {
  const hits = apps.map(a => e2e.apps[a]?.url).filter((u): u is string => u !== undefined && isProduction(u, e2e.production))
  for (const b of e2e.backends) if (isProduction(b, e2e.production)) hits.push(`the app's backend ${b}`)
  return hits
}

// at most this many checks run at once.
export const AT_ONCE = 5

// whether a check still waits for its verdict: none yet, and its time did
// not run out.
export const isOpen = (k: CheckRun) => !k.verdict && !k.over && !k.ego?.human

// the check's account line in a driver's task. The app's login
// may name an account of its own (one password that opens every
// account): the check's account wins over it.
export const accountLine = (check: Check): string[] =>
  check.account ? [`- Account: ${check.account} (log in as this account, even where the login above names another; the rest of the login still applies)`] : []

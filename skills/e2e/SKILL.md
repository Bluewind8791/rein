---
name: e2e
description: Runs a Rein run's integration test in the ego browser, while integration qa waits for the user after the work qa passed. Use only when the user typed /rein:e2e.
disable-model-invocation: true
argument-hint: "[slug]"
---

# e2e

The user typed `/rein:e2e`: they want a browser agent to run the integration test of the open Rein run, instead of testing `5-checklist.md` by hand. Typing it is their answer to run it; you do not ask them again whether to run it.

## Finding the run

The user may type it in this session or in a new one, with the run's slug (its runId) as the argument or with none. The argument: `$ARGUMENTS`.

Call `mcp__rein__status` with `typed` set to `e2e`, and `runId` set to the slug when there is one. The start of its answer says which run this is and what to do. Do it, and go on below only once it says to go on with this skill.

## Running it

When a check's `참고` in `5-checklist.md` starts with `선행:`, first ask the user with `AskUserQuestion` whether it is done, showing what it waits for (`준비됨, 실행` / `나중에`). On `나중에`, stop: the run still waits for `/rein:e2e`. In an autopilot run, ask no one. A check whose `참고` starts with `선행(나중):` is not asked now: it fails on its `데이터 조건` with the others. At `D173`, tell the user to make the change it names then, and answer `실패 항목만 다시 돌리기`; once it passed, remind them to switch it back.

The checks run in the ego browser, and the checks of an Android app on its emulator (the hook starts it with its window when it is not running, and builds and installs the app with the config's `build`; a `rein:adb-driver` drives them, one at a time): a `rein:ego-driver` drives each browser check and records evidence beyond screenshots (measurements, the app's state, server responses, network, console, downloads), and a `rein:ego-judge` decides each check from that evidence alone. Each check runs in the ego profile of its account (`e2e.apps.<app>.profile` and `profiles`, set by `/rein:setup`).

First make sure the apps the checks open and their backends are up with the change in them, as the `rein:qa` skill's "Integration qa runs" says: the hook probes the apps as soon as you answer.

Call `mcp__rein__advance` with `answer` set to `e2e 실행 (Ego)`, and the user's words in `said`. The hook runs the integration qa entry in ego.

- The ego path: invoke the `rein:qa` skill and follow its layer 2.
- A halt (`halt:` in status), `ego-unavailable` and `ego-profile-missing` included: invoke the `rein:qa` skill; its "When the run is halted" says what to ask.
- `D50` (a config missing or unusable): fix it with the user, then call advance again.

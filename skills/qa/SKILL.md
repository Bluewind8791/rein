---
name: qa
description: The qa stage of a Rein run, both layers (work qa and integration qa). Use when a Rein hook says the run is now in the qa or qa-integration stage and to invoke the rein:qa skill.
---

# qa stage

Two layers, each with its own stage and file:

| Stage | Runs | Checks | File |
|---|---|---|---|
| `qa` | the config's `qa` commands, run by the hook | exit codes only | `qa.md` |
| `qa-integration` | the user by hand, or e2e | the checklist, or the spec's completion line | `5-checklist.md`, `e2e.md` |

The files are in the run directory, next to `1-spec.md`. Call `mcp__rein__status` first; its `stage` says which layer you are in.

You do not fix the code here unless the user asks you to. A code failure goes back to `build` through `qa.md`. The hook does not refuse your writes or commands. A design file you change after build is not reviewed: the hook tells you once and the run stays where it is; `mcp__rein__goto` with `review` has it reviewed again. One change needs no `review`: writing into a handoff file what the user found out (the result of a query they ran), or changing a handoff query that only reads and that they have run since. Do it before the completion check and go on. A handoff file that changes data or a setting is reviewed again like code. When you change a design file at the user's word, first add one line per file to `agent/deviations.md`, keeping the lines there (a lone `없음` goes): `- <path>: <what you changed> — 사용자 결정: <their words>`. The reviewer then judges the change by the spec and the rules instead of failing it as off the design. A decision that changes what `1-spec.md` asks goes to `spec` instead. What you may fix is the environment: files off the design (a helper script the qa commands call, a local setting) are not reviewed or committed, and a `.rein/config.json` you change is used as it is from the next advance.

**At a gate you decide, with the user; the hook asks no one**. Call `mcp__rein__advance` without `answer`: at a gate it changes nothing and says what is decided, with the labels it takes and what it knows (the failure, the changed config, what a check saw). Show the user that and ask with `AskUserQuestion`, or decide on your own when the choice is plain. Then call `mcp__rein__advance` again with `answer` set to the label of the decision, and the user's own words, when they answered, in `said`. An answer that is no label changes nothing. Below, "ask" means this.

## Layer 1: work qa (`stage: qa`)

### 1. The hook runs the commands

The commands are the `qa` array of `.rein/config.json` in each repository the run changed. **You do not run them; the hook does**, so only one run decides and it runs one way.

Call `mcp__rein__advance`. With no failed run in this qa visit, the hook runs every `qa` command at once without asking anyone. It can take as long as the commands do.

Before you call advance, tell the user not to edit `.rein/config.json` while the commands run: the hook checks the config again after them, and any change, by the code or by hand, fails the run, and the run stops for your decision (`failure-route`).

The result says what happened:

- All pass: the hook wrote `qa.md` from its results and moved the run on. Go on as "The hook decides" below says.
- One fails: the run stays in `qa`. The result shows the failing command and the tail of its output; the whole output of every failing command is in `agent/qa-output.log` in the run directory. Have `rein:triage` decide whose failure it is (step 2). The log can run to hundreds of KiB, so the triage reads it outside your context.

### 2. Triage the failure

Spawn `rein:triage`. In its prompt give it the result's report of the failed run as it is, the absolute path of `qa-output.log` and the path of `qa.md` (`<run directory>/agent/qa.md`). It reads the log and the code, and:

- **the code's**: it writes `qa.md` and answers `코드: ...`. The write sends the run to `build`, or at the hook's limit stops it for your decision. The hook does not run the commands again, since nothing in `qa` can change the code they ran against. Go on as step 3 says.
- **the environment's**: it writes nothing and answers `환경:`, `줄:` and `고칠 것:`. See below.

`qa.md` is judged only after a hook run failed in this qa visit; before that the hook leaves it unjudged.

### When a failure is the environment's

Some failures have nothing to do with the code: the wrong toolchain (for example a JDK older than the build needs), a service the tests need that is not running (a database, a container, Docker itself), no network. Then nobody writes `qa.md`. Writing it sends the run to `build`, which cannot fix the environment.

Tell the user what the triage found (the command that failed, the decisive line of output, what to start or change), keeping its `추측:` mark. Fix what you can with them: a `qa` command that cannot pass for reasons older than this run (errors HEAD already had, say) can be narrowed in `.rein/config.json`, with a helper script beside it if needed; the next advance runs the config as it is then. A helper git does not track is missing from the next run's worktree, which holds only what git tracks: add a command that copies it from the main working tree to the same config's `worktree.setup` (see `/rein:setup`), and tell the user. When it is fixed, call `mcp__rein__advance`. After a failed run, ask them `다시 돌림` or `취소`; on `다시 돌림` it reruns the `qa` commands, with the same outcomes as above.

If the user finds with you that the failure is the code's after all, spawn `rein:triage` again with what they found.

### 3. The hook decides

The result of advance, or the triage's answer and `mcp__rein__status`, tells you where the run went:

- still `qa`, status shows `e2e impact:`: the commands passed, but checks that passed in an earlier visit rest on files changed since. Spawn `rein:impact` in the foreground, prompt `judge the impact`; the hook writes its task (the checks and the diff since each passed). It writes `agent/impact.md`, and the hook then writes `5-checklist.md`: a check it found untouched comes checked and does not run again; the others run. Call `mcp__rein__status` when it is done and go on as below. If it ended without writing `impact.md`, call `mcp__rein__advance`: every check in question then runs again.
- `qa-integration` with `e2e: wait` in status: the design has e2e checks, so the run stops for the user. See "Waiting for the user" below.
- `qa-integration` otherwise: go on to layer 2 below.
- `build`: the triage found the failure the code's (`qa.md`). Invoke the `rein:build` skill.
- still `qa`, `halt: failure-route`: the run stopped for your decision. See "When the run is halted" below.
- still `qa`, `halt: D141`: a halt for Aside from an older version. Rein no longer uses Aside: call `mcp__rein__advance`, which drops the halt, then call it again to run the qa commands.
- still `qa`, `D50`: a `.rein/config.json` is missing or unusable. That is not a code problem. Tell the user which repository and why, fix the file with them, then call `mcp__rein__advance` again. A config from before `D142` lacks `e2e.backends`; the user adds it.

## Layer 2: integration qa (`stage: qa-integration`)

### Waiting for the user (`e2e: wait`)

When the design has e2e checks, the work qa passing does not start integration qa. The hook writes `5-checklist.md` in the run directory and nothing runs: a checklist by page, each page with the menus that reach it (`접근`) and its app, each check with what to do, what must show and the account to log in as. When a check's `참고` starts with `선행:`, list those checks with what each waits for, so the user prepares it first: a check run before it fails for want of data. List the checks whose `참고` starts with `선행(나중):` apart, with what the user switches: they make that change only after the other checks have passed, and switch it back once the check passed. Tell the user, giving its absolute path, that they choose how to test:

- by hand: they test the screens by the checklist and check every box (`- [x]`), the `배치 <id>` boxes of `## 화면 배치 대조` too, then type `/rein:land`;
- by a browser agent: they type `/rein:e2e`, which runs them in ego; a check whose every expectation box they checked already does not run (it passes as theirs), and the hook checks the boxes of each check that passes;
- checks of an Android app (its page names an emulator and a `먼저 빌드·설치` command): by hand, the user builds and installs the app with that command and tests them on the emulator; at `/rein:e2e` the hook does that build itself and a `rein:adb-driver` runs them on the emulator;
- or they tell you a problem they found.

In a run in worktrees, tell them on which ports to start the worktree's servers, as "Integration qa runs" below says.

They may type `/rein:land` or `/rein:e2e` here, or in a new session with this run's slug (its runId) as the argument.

In an autopilot run (status shows `autopilot: on`) the run does not wait here: the hook's result says to call `mcp__rein__advance` with `e2e 실행 (Ego)` and `said` set to `autopilot`. Do that, then go on as below for the ego path.

Then stop until the user chooses, and do not run ego or the checks yourself. Without an answer advance only says what it takes (`직접 확인 완료`, `e2e 실행 (Ego)`, `build로 보냄`).

### Comparing the layout (`halt: layout-unchecked`)

When the design has `## 배치 대조` (`1-mockup.html` draws a to-be), `5-checklist.md` ends with `## 화면 배치 대조`: one `배치 <id>` box per to-be screen, with the menus that reach it and what to compare. The hook writes these boxes whenever work qa passes, e2e or not, and once integration qa has passed the run does not go to land while one is empty: it halts with `layout-unchecked`.

On the ego path the hook compares them for the person. Each screen whose box is empty is an ego check of its own, `배치-<id>`: a `rein:ego-driver` opens the screen as built and screenshots it, and `rein:layout-verifier`, not `rein:ego-judge`, judges it against the to-be the hook rendered (`mcp__rein__status` says which to spawn: `e2e layout judges to spawn now`). A pass checks the screen's box. When every check has its verdict and only layout checks failed, the run goes back to build on its own with `agent/layout-fails.md` (counted as a failure, so the hidden cap applies); invoke the rein:build skill. A layout check failing beside another failed check halts with D173 as any failed check does. A person testing by hand compares each screen as built with its to-be.

Tell the user, giving the absolute paths of `5-checklist.md` and `1-mockup.html`: they open each screen beside its to-be (`1-mockup.html#<id>`), check its box when the layout matches, then type `/rein:land`; or they tell you a layout that differs. Then stop. Without an answer advance says what it takes (`직접 확인 완료`, `build로 보냄`).

- `/rein:land`: call `mcp__rein__advance` with `직접 확인 완료`. With a layout box still empty it refuses and names it; show the user, and if they say it matches, check it (`- [ ]` to `- [x]`) and call again. With every box checked the run goes on to land as integration qa left it.
- a layout that differs: write it under `## 찾은 문제` of `5-checklist.md` as in "When the user found a problem", and call advance with `build로 보냄`.

A box the user checked before integration qa passed counts: the run then goes to land with no halt.

### When the user found a problem

While the run waits, the user may tell you a screen does not work. Talk it through with them until it is clear what is wrong. Then write it at the end of `5-checklist.md`, under `## 찾은 문제`: each problem with the check it came from, what they did and what they saw. Once they agree it is a problem of the change, call `mcp__rein__advance` with `build로 보냄`. The run goes to `build` with `5-checklist.md` as what to fix, and its planner judges whether the design must change. Invoke the `rein:build` skill. After build, the next work qa writes a fresh checklist. When what they want differs from `1-spec.md` rather than being a fault of the change, do as the `rein:land` skill's "When the user asks for a change" says instead of `build로 보냄`.

If what they found is the environment or the data, not the code, there is nothing to send: once it is fixed they test again.

### Integration qa runs

The user typed `/rein:e2e` (the `rein:e2e` skill passes `e2e 실행 (Ego)`), or integration qa runs on its own: a plan with no e2e checks, or one from an older version. The hook has already picked the e2e path. Call `mcp__rein__status` and read `e2e:`. Do not choose or change the path.

On the ego path, spawn the `rein:ego-driver` and `rein:ego-judge` agents status asks for, as below.

On the ego path, each time the checks start after the run came from qa (from the wait, through `/rein:e2e`), make sure before you spawn the first agent that the change is in the app the checks open: restarted, redeployed or rebuilt as that app needs. Coming from qa means build wrote code. If you started or restarted that app yourself in this conversation after dev last wrote code, from the tree that has the code, it has the change: do not ask. Otherwise ask the user with `AskUserQuestion`. Do not ask either when the checks run again with the code unchanged (`실패 항목만 다시 돌리기`, or `다시 돌리기` on a halted run). If it is not in the app yet, wait until they say it is: the checks would look at the old code. In a run in worktrees (status shows `worktrees:`), the code is only in the worktree: an app started from the main working tree does not have it. Then an app you started counts only if you started it from the worktree, and the question says the app must be started from the worktree, giving its path. An Android app is not one of these: the hook builds it from the run's tree and installs it on the emulator at each entry, so do not ask about it.

When the app's port is held by a server from another tree, never stop it or offer to. When the worktree's line in status shows `ports` (the run's own port for each name of the config's `ports`, held for this run alone), start the worktree's servers on those ports, never on the config's base ports, which belong to the main working tree; the checks open the app's `url` and probe the `backends` with those ports filled in. How a server takes its port (`--port`, `PORT=`, a proxy setting pointing the app at its backend) is the app's own: find it in the repository, and when you cannot, ask the user. A worktree without `ports`, whose config named none when it was made: before you start its app, check whether the port in the app's `url` is already listening. If an app from another tree holds it, start the worktree's app on a free port, and change that app's `url` and the matching `backends` entry in the worktree's `.rein/config.json` to that port, before the first spawn (the checks read the config as it is when they start). Each build pass writes the main tree's config into the worktree again, so check it again when the run comes back from build; to stop doing this, add `ports` to the config with `/rein:setup` for the next runs.

Before the first spawn, also check that every host in the app's `backends` answers (a port that listens is enough). If one does not, tell the user which, and wait until they say it is up: a screen whose backend is down shows errors or no data, and a layout check judged on it fails for the environment, not the code.

If the design has `## 넘길 것` (files the user applies by hand), ask in that same question whether they applied them, naming each file under `<run dir>/handoff/` and what to do with it as the design says. Ask about them once in this conversation; do not ask again after the run comes back to qa-integration unless a handoff file changed. If they have not applied them, wait until they say so: e2e would fail on them.

In a run in worktrees, before the first spawn also check whether the branch the run started from moved on. Status lists each worktree as `<worktree> (<repository>, branch rein/<slug>, from <branch>)`; for each, run `git -C <repository> log --oneline rein/<slug>..<branch> -- <planned files of that repository>`. If it lists commits, that branch got commits since the worktree was made that change the same files, and land's cherry-pick (or its rebase, when the main working tree is on another branch) would conflict. Tell the user, and with their consent bring the worktree onto that branch: `git -C <worktree> rebase --autostash <branch>` (the run's changes are not committed in the worktree; git puts them back on top, with conflict markers where they clash), resolve the conflicts, then `git -C <worktree> reset` so the run's changes stay uncommitted, as land expects, and drop the `autostash` entry git kept in `git stash list`. Then call `mcp__rein__goto` with stage `review`: the merged code is reviewed and qa'd, and e2e then runs once, on it.

### e2e: ego

Each check of the design's `## e2e 확인` runs in the ego browser, in its own TaskSpace and in the ego profile of its account. A `rein:ego-driver` drives it in rounds through the Rein harness, which records the evidence; when the driver calls `done()`, a `rein:ego-judge` decides the check from the evidence alone. On every check, the driver also measures the layout and the judge decides one more part, `레이아웃`: a select or input wider than its widest content plus 60px, a grid whose columns do not fill its container, or overflow it with no sideways scroll, or fields that share a row or a column out of line by more than 3px fail the check, among the elements the expectation says appear or change on the screen (an element the task only uses is noted, not failed; a check that expects only a printed or downloaded file passes it). Up to five drivers run at once; judges only read files. Other runs and people test on the same data, so a check with `데이터 조건` may run on other data than its task names: its driver checks the task's data against the conditions with the MCP tools it has (read only; the hook records each call in the check's folder), and finds other data that fits or makes it through the app and puts it back. Its judge decides the conditions before the expectation. When no data fits and none can be made, the judge says `데이터 없음`: the check fails, and the `D173` question marks it so the user prepares data and picks the rerun of the failed checks. Status lists every check and what to do now:

- `e2e drivers to spawn now: <n>`: spawn that many `rein:ego-driver` agents, in the background, all in one message, each with the short prompt `run the next e2e check`. The hook picks each one's check, writes its task and drops your prompt, so a hint written there never reaches the driver. To pass a driver what an earlier attempt learned about reaching the screen (a URL parameter the page needs, a modal to close first), send it with `SendMessage` to its agent id once it is spawned; never what the check should show. A check that saves runs alone, and checks in one ego profile run together only as one account.
- `e2e emulator drivers to spawn now: <n>`: a check of an Android app waits for its driver. Spawn that many `rein:adb-driver` agents the same way, prompt `run the next e2e check`. It drives the check on the emulator the hook readied (started with its window, the app built and installed by the config's `build`); one runs at a time, and its evidence goes to the same `rein:ego-judge`.
- `e2e judges to spawn now: <n>`: spawn that many `rein:ego-judge` agents the same way, prompt `judge the next e2e check`.
- `e2e hand-off: ...`: a driver handed its space, or the emulator, to the user (a login, a second factor, a captcha, a file picker, a browser prompt, a system dialog, Korean text without ADBKeyBoard, an app or server that does not answer). Tell the user at once what to do in which ego space or on the emulator, then call `mcp__rein__advance`; it asks `끝냈음, 이어서` or `이 check는 사람이 확인`. Ask the user with `AskUserQuestion` and pass their answer. On `끝냈음, 이어서`, resume that check's driver with `SendMessage` (to its agent id, as advance says): the user finished, write the next round. On `이 check는 사람이 확인`, the check closes with no verdict and stays in `5-checklist.md` for the user. The other checks keep running meanwhile, and the check's time stops while the space is the user's. When it is the environment, find and fix it with the user as `e2e missing evidence` says, then answer `끝냈음, 이어서`: the check's one return to its driver stays unused.
- `e2e missing evidence: ...`: the judge found evidence missing the first time. Send that driver what is missing with `SendMessage` (to its agent id); it collects only that and calls `done()` again, and a new judge is asked for. Missing a second time is 실패. When it is missing because the app answered with an error (an error response, an error dialog, an empty screen), and more so when several checks stop at the same request, find the cause first, with the user when it is the environment or the data (a server log, a missing column, a backend). Send the driver back only once that same request answers without the error: a second miss fails the check. If the code is at fault, send it as it is; the failed check reaches D173, where `build로 보냄` takes it. When what is missing is the state before a step the task already did (the value before a save, a cancel or a delete), the driver cannot record it again: say so in the message, so it records what it still can, and expect 실패 and the user's call at D173.

Each time an agent finishes, call `mcp__rein__status` and act on it the same way. A driver that ended in the middle of its work frees its check for a new driver. When no check is open:

- every check passed: the hook wrote `## e2e` in `e2e.md`. Go on to the completion check below.
- `halt:`: see "When the run is halted". The run halts only once no check is open: a failed check halts it with `D173`, and its ego space stays open for the user to look at.
- `e2e: wait` again: some check went to the user by `이 check는 사람이 확인`. `5-checklist.md` has the passed checks ticked; tell the user to test the rest by hand and check them, then type `/rein:land`, or type `/rein:e2e` again.

Do not drive a check or write a round, a result or `## e2e` yourself: only the agents' work counts. The hook closes a check's space when its time runs out (the check closes with no verdict, `D101`), closes a passed check's space, and closes every space of the run when it leaves integration qa, is put aside or dropped.

A run that status shows as `e2e: aside`, with open checks, ran them in Aside under an older version. Rein no longer uses Aside: call `mcp__rein__goto` with `qa-integration`; the run then waits for the user's integration test again (see "Waiting for the user"), where `/rein:e2e` runs the checks in ego.

### e2e: none

There was no e2e to run, and the hook wrote a passing `## e2e` into `e2e.md`. Do not change that section.

### The completion check

When `## e2e` says `판정: 통과`, spawn `rein:reviewer` and wait for it. The hook replaces your prompt with the task below and runs it in the foreground. For reference, the task says:

> Check a Rein run's completion line. Do not fix anything.
>
> The line, from `<run dir>/1-spec.md` under `## 완료 판정`: `<the line, copied exactly>`.
> What e2e checked: the `## e2e` section of `<run dir>/agent/e2e.md`. What changed: `git -C <repository root> diff`, and new files read with `Read`. How each part of the line is checked: `## 완료 판정 덮기` of `<run dir>/agent/plan.md`; a part nothing shows, or only checks the user passed as 기존 동작 cover, makes it 실패. A check passed as 기존 동작 whose only failed part is 레이아웃 still shows what its 기대 says: count it.
>
> Decide only whether that line is now true. Do not ask for anything the line does not say.
>
> Keep `## e2e` exactly as it is and add after it, by `Edit`, or `Write` of the whole file with `## e2e` unchanged, this form, the <...> filled in:
>
> ```markdown
> ## 완료 판정 대조
>
> > <the line, quoted character for character>
>
> - "<part>" — 통과 — <what showed it>
> - "<part>" — 실패 — <why it is not shown>
>
> 판정: <통과 or 실패>
> ```
>
> The verdict is exactly `통과` or `실패`. The quote must equal the spec's line exactly, or the hook does not accept it.

That form, and the form of `## e2e`, come from one template, `hooks/stages/qaTemplate.ts` in the plugin.

If `## e2e` says `판정: 실패`, do not spawn the reviewer: the run is halted for the user.

### The hook decides

After each `e2e.md` write by the reviewer the hook checks both sections, the verdicts, the quote, and the e2e evidence. Call `mcp__rein__status` when the reviewer is done and act on the stage:

- `land`: invoke the `rein:land` skill.
- `build`: e2e failed (the user sent the run to build, or only layout checks failed and the hook sent it). Invoke the `rein:build` skill.
- `spec`: `1-spec.md` has no completion line, so integration qa has nothing to check it against. Tell the user, and invoke the `rein:spec` skill, skipping its step 0: the line is added with them and `1-spec.md` approved again.
- still `qa-integration`, `halt: completion-failed`: the completion check failed. The run stays here; advance does not move it. Show the user each part the reviewer marked `실패` and why, as `e2e.md` says, decide with them where the run goes, and call `mcp__rein__goto`: `build` to fix the code or the design, `spec` when the completion line itself is wrong, `land` to accept the evidence as it is, or `qa-integration` to run the entry again (the checks that passed stay passed) and then the completion check, after you fixed a check's wording, say.
- still `qa-integration`: the result named what is missing; fix that. If status shows `halt:`, tell the user and stop.
- still `qa-integration`, `halt: layout-unchecked`: integration qa passed, but a `배치 <id>` box of `5-checklist.md` is still empty. See "Comparing the layout" below.
- still `qa-integration`, `D95` (nothing to commit): the checks passed, but git shows no planned file changed, for example because the user committed it during the run. Tell the user, then ask them through `mcp__rein__advance`: `build로 보냄` (back to build, then invoke the `rein:build` skill) or `run 종료` (the run ends without a commit; tell the user it is closed).

## Fixing a check's wording

If an e2e check of the design names a wrong path, a missing step, a filter that hides the row or a screenshot that cannot show what it must, or expects what the change does not make (a part it does not touch, or a look the app never had: the user says the screen as it is now is right), you may fix `## e2e 확인` (and `## 완료 판정 덮기` to match) in `agent/plan.md`. A line about what the change does not make comes out of `기대`; do not write today's look in its place. The hook tells you it changed and keeps the run where it is. When only the checks changed, call `mcp__rein__goto` with `qa-integration`: the hook reads `agent/plan.md` again (it must pass), skips the qa commands and runs the integration entry with the new checks; build, review and qa do not run again. For a change to the design itself, go to `build` instead. Fix a check as soon as the user says its 기대 is wrong: a check left as it was fails again in every later entry, after a move back to spec or build too. The checks still start together: a check you fix or add must not rest on data another check makes; put the steps that make it in its own `할 일`.

## When the run is halted

Status shows `halt:` with the reason. Advance moves nothing while it stands, until the halt is released; `mcp__rein__goto` moves the run anywhere. Tell the user the reason, and call `mcp__rein__advance` once it is fixed. If the fix is in `.rein/config.json` (for example `e2e`), fix it with them; they approve the change through advance. What to ask depends on the halt:

- `D100` (a production url or a production backend of the app) or `D101` (an app that did not answer, or a check whose time ran out): ask whether to run integration qa again (`다시 돌리기` or `그대로 멈춤`); `다시 돌리기` redoes the entry from the start. If `.rein/config.json` changed since it was frozen, advance first gives the change: ask `새 config 승인` or `그대로`; after an approval, ask the release question. If the config is still unusable, the run stays halted and advance says why.
- `D173` (a check failed): before you ask, find the cause of each failed check from its evidence folder (the round code and logs, the network and server records), and when that is not enough, from the app's server log. When you say a failure is not the code's, give the record that shows it, not a guess. When the driver's steps caused it (a value read before the search answered, a click that sent no request), say so, and after `실패 항목만 다시 돌리기` send the new driver how to do that step with `SendMessage`. Then show the user each failed check and what the judge saw, as advance gives them, and tell them its screenshots open from the check's `ego 실패` badge in `5-checklist.md` in the frame (a path under `agent/` alone they cannot open there), and ask `build로 보냄` (a problem of the change: back to build, where the planner judges first whether the design must change), `실패 항목만 다시 돌리기` (they fixed the environment or the data: the checks that passed keep their result, the failed ones run again; or the user tested a failed check by hand: its boxes in `5-checklist.md` are checked first (by them, or by you on their word), and it passes as theirs without running), `기존 동작으로 진행` (not this change: the hook marks it in `## e2e` and the completion check follows; a part of the completion line only that check covers is not shown; advance names those parts on its `이 경우 확인되지 않는 조각:` line, so pass that line on) or `그대로 멈춤`. The user may answer each failed check differently. A check whose 기대 they say is wrong (the screen was always like that): fix it as "Fixing a check's wording" says; it must run again and never passes by a checked box. A check they say they tested by hand: check its boxes on their word, as for a layout box. Then, if you fixed any check, call `mcp__rein__goto` with `qa-integration` (the checks that passed and the checked ones stay passed, the fixed one runs); otherwise advance with `실패 항목만 다시 돌리기`. Check no box the user did not say they tested. `/rein:land` does not take a `D173` halt; do not offer it here.
- `ego-unavailable` (ego did not answer: ego lite is not running, or `ego-browser` was not on the PATH when Claude Code started): ask `Ego를 켰음, 다시 확인` (the entry runs again in ego) or `e2e 없이 진행`.
- `emulator-unavailable` (an Android app's emulator could not be readied: no such AVD, the SDK not found, no boot within 5 minutes) or `android-build-failed` (the app's `build` command failed; the halt names its output under `agent/evidence/`): read the reason, and the build's output for a build failure. When the build failed on the run's code, send the run to build with the user (`mcp__rein__goto` with `build`); otherwise the user fixes the environment, and you ask `다시 돌리기` or `그대로 멈춤` as for `D101`.
- `ego-profile-missing` (a check has no ego profile: `e2e.apps.<app>.profile` is not set, an account of `- 계정:` is not in `e2e.apps.<app>.profiles`, or ego has no profile by that name): the user fixes it with `/rein:setup`; ask `rein:setup으로 채웠음, 다시 확인` or `e2e 없이 진행`.
- `D141` (Aside unavailable, from an older version): Rein no longer uses Aside. Call `mcp__rein__advance`: it drops the halt, and the run waits for the user's integration test again (see "Waiting for the user").
- `completion-failed` (the completion check failed): advance does not release it; see "The hook decides" above.
- `layout-unchecked` (integration qa passed, and a layout box is still empty): see "Comparing the layout" below.
- `failure-route` (in review, qa or qa-integration: a command rewriting `.rein/config.json` during qa, or failures at the hook's limit): read the reason and the failure file status and advance give, and decide with the user, when it is not plain, whether build tries again (`mcp__rein__advance` with `build로 보냄`), the spec itself must change (`mcp__rein__goto` with `spec`), or the run stops (`mcp__rein__park`). Then invoke the skill of the stage the run went to.

Every entry into integration qa starts `e2e.md` over: empty on the ego path until a check closes (from then on the hook rewrites `## e2e` with each check so far, open ones `결과: 진행 중`, the section `판정: 미정`, until every check has its verdict), only the hook's `## e2e` on the other paths. What the file held moves to `## 이전 진입` at its end, headings one level down; leave that section as it is. `goto qa-integration` is refused while a check is still open: wait for its agents. A rerun in the same visit (`다시 돌리기`, `실패 항목만 다시 돌리기`) keeps the checks that passed and runs only the others. After a move back to build or review, a check that passed keeps its pass while none of the files it rests on changed (those on its `- 파일:`, or every changed file when it names none), or when `rein:impact` found the change does not touch it: its box in `5-checklist.md` comes checked, and with every check's pass kept the run goes straight to the completion check. A box the user unchecks again has that check run at `/rein:e2e`.

## Moving the run

`mcp__rein__goto` moves the run to any stage, on your judgment or the user's: back to `build` to fix the code or the design, `spec` when the requirement itself must change, on to `land` to accept the evidence as it is, `qa-integration` to run the integration entry again. The hook sets the stage up as entering it would and says what to do next; pass the user's words in `said` when they asked for it. The commit in land still needs the user's approval.

## Stopping the run

If the user wants to stop, put aside or abandon the run, call `mcp__rein__park` with their reason. Call it first without `answer`: it changes nothing and says what it takes: `보류` (resume later), `폐기` (drop it), `완료 (Rein 밖에서 반영함)` (the change already went in outside Rein, by the user's own commits) or `계속 진행`. Decide with the user, then call `mcp__rein__park` again with the same reason, `answer` set to that label and the user's own words in `said`. Repository files and the staging stay as they are. `폐기` also removes the run's worktrees and their branch, and what was not committed in them; `보류` and `완료` keep them. Park is refused while the hook is running commands; call it again once that is done.

## Do not

- Fix the code unless the user asks you to. A code failure goes to `build` through the triage's `qa.md`; a fix of yours is reviewed only once `mcp__rein__goto` with `review` has it reviewed. Record a fix the user asked for in `agent/deviations.md` first, as above.
- Run the qa commands in place of the hook, or an ego check in place of its agents: only their runs count.
- Judge the completion line yourself, or write `## 완료 판정 대조`. Only the reviewer's write is a verdict; to go on past a failed one, use `mcp__rein__goto`.

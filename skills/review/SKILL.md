---
name: review
description: The review stage of a Rein run. Use when a Rein hook says the run is now in the review stage and to invoke the rein:review skill.
---

# review stage

The changed code is read and checked on three things: does it follow the design in `agent/plan.md` (or do the deviations `agent/deviations.md` records hold), does it keep the project rules that apply, and does it carry out `1-spec.md`: its `## 영향 범위`, its requirements, and every part of the completion line covered by the tests and checks. No person approved the design, so this is where it is held to the spec. You run nothing here; testing belongs to `qa`. Only when the repository's `.rein/config.json` has `precheck` commands (a quick compile or typecheck) does the hook run them first, so that code that does not compile goes back to build without a review.

You do not judge. The `rein:reviewer` agent does, because the session that wrote the code must not grade it. Only that agent's `review.md` counts; the hook lets your writes through, but they move nothing.

## 0. The precheck, when status shows it

Call `mcp__rein__status`. When it shows `precheck: pending`, call `mcp__rein__advance` before spawning any reviewer; the hook refuses a reviewer until then. The hook runs the config's precheck commands in each worktree:

- all pass: status shows `precheck: passed`. Go on with step 1.
- one fails: the hook writes the report to `agent/precheck.md` and the run goes to `build` with it as `failFile`, counted like a reviewer's failure. Invoke the `rein:build` skill. When the failures reached the hook's limit, the run stops in review with `halt: failure-route` instead: see step 3.

Without a `precheck:` line, skip this step.

## 1. Get the lists from the hook

Call `mcp__rein__status`. In review it shows:

1. the changed files: what the hook recorded during build, under `Changed files`
2. the rules to check, by file name with their absolute paths, or none

Use these lists as they are. Do not work out the rules yourself, and do not take the changed files from `git diff --name-only`: new files would be missing.

When the change has 10 or more changed files, status also says the review is split: too much for one reviewer to read. Then go to step 2a instead of step 2.

## 2a. A split review

1. When status says to spawn `rein:review-splitter`, spawn it and wait for it. The hook writes its task, so a one-line prompt will do. It groups the files that a reviewer must read together in `review-groups.md` and answers with the number of groups.
2. Call `mcp__rein__status`. It names the groups to review. Spawn one `rein:reviewer` per group, all in one message so they run at the same time, each with the prompt `묶음 <n>` and nothing else: the hook writes each group's task, with its files, its rules and where its design lies in `agent/plan.md`; group 1 also judges the whole change against the spec. Each writes `review-<n>.md` in the form below.
3. When they are done, go on to step 3. Once every group has its verdict the hook decides as for one review: all 통과 is qa, any 실패 goes to build with a `review.md` the hook wrote from the failed groups. A group a reviewer wrote nothing for that passed the hook is still to review: spawn its reviewer again.

After a retry through build, status names only the groups to review again: those that failed, and those that passed but whose files changed since. A retry that wrote a file no group holds has the change grouped anew, from 1.

## 2. Spawn the reviewer

Spawn `rein:reviewer` and wait for it. The hook replaces your prompt with the task below, filled in from its own record, and runs it in the foreground, so a one-line prompt will do. For reference, the task says:

> Review a Rein run's changes. Do not fix anything.
>
> Design: the `## 상세 설계` and `## 영향 범위` sections of `<run dir>/agent/plan.md`.
> Changed files: `<the list from status>`. See existing files with `git -C <repository root> diff`; read new files with `Read`.
> Rules: `<each rule file name and absolute path from status, or "none">`.
>
> Check that every change follows the design, and that it keeps every listed rule. A change may differ from the design where `agent/deviations.md` records it with why: judge it by the spec and the rules, and fail it only when its reason does not hold. A rule that clashes with the design is still `실패`.
>
> Then look for bugs and security holes in what the change added or changed (empty input, null, boundaries, swallowed errors, concurrency, idempotency, guards that hide a broken invariant; unescaped user input into SQL, a shell or HTML, missing authentication or authorization). Flag one only when you can trace it from a caller, as path:line, to what goes wrong; leave out hypotheticals, nits and what you would just write differently. A flagged problem makes `## 정확성` `실패`.
>
> Then judge the change against `1-spec.md`: every item of its `## 영향 범위` answered in the design and borne out by the change, every requirement carried out for every target it names, every open question and `[?]` given an assumption under `## 결정 사항`, and every part of the completion line covered by what `## 완료 판정 덮기` names. A gap makes `## spec 대조` `실패`.
>
> Write `<run dir>/agent/review.md` in exactly this form:
>
> ```markdown
> ## 설계 대조
>
> 판정: 통과
>
> (on 실패: what differs from the design, as path:line and the design item)
>
> ## 룰 체크
>
> - `api.md` — 판정: 통과
>
> (on 실패: which rule was broken where, as path:line and the rule sentence)
>
> ## 정확성
>
> 판정: 통과
>
> (on 실패: one line per problem: where, as path:line, the caller path that reaches it, and what goes wrong)
>
> ## spec 대조
>
> 판정: 통과
>
> (on 실패: one line per problem: the spec item, requirement or completion-line part, and what the change lacks)
> ```
>
> Each verdict is exactly `통과` or `실패`. `## 룰 체크` has one line per listed rule file, by file name, and no others. With no rules listed, it holds only the line `적용 대상 없음`. What you write on a failure is all build gets to fix it, so be specific.

## 3. Follow the outcome

When the reviewer is done, call `mcp__rein__status` and act on the stage:

- `qa`: the review passed. Invoke the `rein:qa` skill.
- `build`: the review failed; `failFile` is `review.md`. Invoke the `rein:build` skill: its planner judges first whether the design must change.
- still `review`, `halt: failure-route`: the failures since the spec was approved or the run was last moved with `goto` (the reviewer's, or a failed precheck) reached the hook's limit, so the run stopped. Read the file the halt names (`review.md` or `precheck.md`) and decide with the user, when it is not plain, whether build tries again (`mcp__rein__advance` with `build로 보냄`), the spec itself must change (`mcp__rein__goto` with `spec`), or the run stops (`mcp__rein__park`). Then invoke the skill of the stage the run went to. Do not spawn the reviewer again during this halt.
- still `review`: the reviewer wrote nothing that passed the hook. Spawn it again with the same task. In a split review, status names the groups still to review; spawn a reviewer for each of them.

## Moving the run

`mcp__rein__goto` moves the run to any stage, on your judgment or the user's: back to `build` to fix the code or the design, `spec` when the requirement itself must change, on to `land` to accept the evidence as it is, `qa-integration` to run the integration entry again. The hook sets the stage up as entering it would and says what to do next; pass the user's words in `said` when they asked for it. The commit in land still needs the user's approval.

## Stopping the run

If the user wants to stop, put aside or abandon the run, call `mcp__rein__park` with their reason. Call it first without `answer`: it changes nothing and says what it takes: `보류` (resume later), `폐기` (drop it), `완료 (Rein 밖에서 반영함)` (the change already went in outside Rein, by the user's own commits) or `계속 진행`. Decide with the user, then call `mcp__rein__park` again with the same reason, `answer` set to that label and the user's own words in `said`. Repository files and the staging stay as they are. `폐기` also removes the run's worktrees and their branch, and what was not committed in them; `보류` and `완료` keep them. Park is refused while the hook is running commands; call it again once that is done.

## Do not

- Write `review.md`, `review-groups.md` or `review-<n>.md`. Only the reviewer's and the splitter's writes count; yours moves nothing.
- Fix code unless the user asks you to. A failure goes back to `build`; a design file you change now is reviewed with the rest, and one you change after review is told to you (`mcp__rein__goto` with `review` has it reviewed again). Record a fix the user asked for in `agent/deviations.md` first, one line per file: `- <path>: <what you changed> — 사용자 결정: <their words>`, so the reviewer judges it by the spec and the rules instead of failing it as off the design.

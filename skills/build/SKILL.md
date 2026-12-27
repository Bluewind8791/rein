---
name: build
description: The build stage of a Rein run, where the change is designed and written. Use when a Rein hook says the run is now in the build stage and to invoke the rein:build skill, or when the user typed /rein:build to approve 1-spec.md. It does not start a run.
argument-hint: "[slug]"
---

# build stage

Have the approved spec designed and written. The `rein:planner` agent designs **how** the work is done in `agent/plan.md`, with its tests, e2e checks and how the completion line is covered; the `rein:worker` agent writes the code and the tests from it and records where it did otherwise in `agent/deviations.md`. You run the stage. Designing and writing are the heaviest work of a run, so both happen outside your context.

No person approves the design: when the worker is done you call `mcp__rein__advance`, the hook reads `agent/plan.md` and moves the run to review, where an independent `rein:reviewer` judges the change against the design, the rules and `1-spec.md`. The person sees the change itself, as a diff page the hook writes each time build passes.

## The user typed `/rein:build`

Typing it approves the run's `1-spec.md`, which waits for it once spec is done. When the hook sent you here (the run is already in build), skip this section.

The user may type it in this session or in a new one, with the run's slug (its runId) as the argument or with none. The argument: `$ARGUMENTS`.

Call `mcp__rein__status` with `typed` set to `build`, and `runId` set to the slug when there is one. The start of its answer says which run this is and what to do. Do it, and go on below only once it says to go on with this skill.

Call `mcp__rein__advance` with `answer` set to `승인` and the user's words in `said`. The run is now in build: go on with the steps below. If it refuses, tell the user what it says and stop.

## Your writes

The planner writes `agent/plan.md` and any handoff file the user must apply before the worker, and the worker the code, its tests, the other handoff files and `agent/deviations.md`. `<repository root>/.rein/config.json` is written only through the `rein:setup` skill, after the user confirms it. The hook does not refuse your writes or commands. A file outside the design (a local setting, a helper script, a fixture outside the change) is not reviewed and not committed. A file of the design you change yourself is recorded as a change of the run, and the reviewer sees it. `1-spec.md` is approved and frozen: if it changes, the run goes back to spec and the user approves it again.

When you are unsure where the run stands (its stage, the frozen rules, the worktrees, a failure to fix), call `mcp__rein__status`. It only reads.

## Steps

### 1. Planner

Call `mcp__rein__status`. When it shows `failFile`, the run came back from a failure: see Coming back, below.

Spawn `rein:planner` in the foreground. Its prompt is yours to write, and it is all the planner learns of this conversation besides `1-spec.md`: put in it what the user said after `1-spec.md` was approved that bears on the design, in their words, and nothing else. With nothing to add, the prompt is `첫 호출`. The hook adds the rest to it: the spec's path, where to write, where to read the code, the rules and the domain knowledge. Keep the planner's agent ID. It writes `agent/plan.md` and answers:

```
설계: <path>
config 없음: <repository roots> | 없음
사람에게: <question> | 없음
```

### 2. What needs you

- For each repository under `config 없음`, invoke the `rein:setup` skill for that repository root. It asks the user to confirm the commands before it writes anything.
- For each `사람에게` line, ask the user with `AskUserQuestion`. A question that starts with `spec 빈칸:` is one the spec should have settled: ask it all the same.
- When it asks the user to apply a handoff file before the worker, give them the file's absolute path under `<run dir>/handoff/`, and spawn the worker only once they say it is applied. A change they ask for in that file you make there; continue the planner only when the design changes with it.
- A `완료 판정 문제:` line: the completion line itself cannot hold. Tell the user why, and call `mcp__rein__goto` with stage `spec`: the spec is fixed with them and approved again. Build goes no further.

Then continue the same planner with `SendMessage`: the user's answers, or that the configs are written. It fixes `agent/plan.md` and answers as before. Handle its answer the same way until it has nothing for you. If it can no longer be continued (the session was resumed, say), spawn `rein:planner` anew with the same message; it reads `agent/plan.md` as it stands.

### 3. Worker

Spawn `rein:worker` in the foreground. The first worker's prompt does not matter: the hook reads `agent/plan.md`, makes the run's worktree of each repository the design changes, and writes the worker's whole task (the design's files, the worktrees, the screens to build, the handoff files, the failure to fix on a retry) and records it.

- When the hook refuses the spawn, it says what it cannot read in `agent/plan.md`. A missing or unusable `.rein/config.json` is yours: invoke `rein:setup` for it. A worktree git could not make is the user's: tell them what it says, and spawn the worker again once they fixed it. Anything else: continue the planner with the refusal (step 2), then spawn the worker again.
- When the worker returns, call `mcp__rein__status`. `agent/deviations.md: written` means it finished: go on to step 4. When it stopped instead and reported that a repository the run has no worktree of must change, continue the planner with that, so the design names its files (the hook makes the worktree when you spawn the worker again). When it reported that a handoff file the user already applied must change, continue the planner with that. When it reported that the spec's completion line itself is wrong, tell the user and call `mcp__rein__goto` with stage `spec`. When it stopped early (its context ran out, say), spawn `rein:worker` again with a short note as its prompt: the last thing it said, which repositories and files of the design are done and which are left (`mcp__rein__status` and `git status` in the worktrees show them). The hook puts the note into the new worker's task.

### 4. Build passes

Call `mcp__rein__advance` without `answer`.

- When it refuses, it says why: a design it cannot read (continue the planner, then spawn the worker again), a handoff file the design names that is missing or empty (spawn the worker again), or `agent/deviations.md` not written in this visit (the worker has not finished).
- When it passes, the run is in review and no one was asked. Tell the user in one line that build passed, with the path of the diff page the result names, if any, and go on with the `rein:review` skill as the result says.

## Coming back

The run comes back to build from review, qa or integration qa, every failure the same way. Status shows `failFile`: the file that says what failed. Spawn a new `rein:planner`, as in step 1, with what the user said about the failure, if anything, in its prompt; never continue the planner of an earlier visit, even when its agent ID still answers. The hook gives it the failure. It answers one more line:

- `설계 수정: 없음 — <why>`: the design holds. Spawn `rein:worker` (step 3); the hook tells it to fix the failure.
- `설계 수정: <what changed>`: it revised `agent/plan.md`. Handle its other lines (step 2), then spawn the worker.

From the fifth failure since the spec was approved or the run was last moved with `goto`, the hook stops the run where it failed instead (`failure-route`); `mcp__rein__advance` then asks whether build tries again.

## Judgments that stand on files

`1-spec.md` is frozen once approved, and `agent/plan.md` and the changed files once build passes. If one of them changes after that, the hook tells you once and the run stays where it is. To have the change judged, move the run with `mcp__rein__goto`: `spec` (approved again; a change the user asked for themselves goes as the `rein:land` skill's "When the user asks for a change" says, and one they left as a 추가 기록 through the `rein:followup` skill), `build` (built again), or `review` (the changed files reviewed again).

## Moving and stopping the run

To move the run to another stage, on your judgment or the user's, call `mcp__rein__goto`. When the user wants to stop, put aside or abandon it, call `mcp__rein__park`, and decide its answer with them. The tools' descriptions and answers say how.

## Do not

- Design, write `agent/plan.md` or write the code yourself unless the user asks you to.
- Pass the planner the conversation, or more of it than what the user said after the spec that bears on the design.
- Decide tests, exemptions or e2e checks yourself.
- Ask the user to approve the design: no one does. The reviewer judges the change.
- Touch `1-spec.md` unless the user asks you to; a wrong completion line goes back to spec.
- Write `.rein/config.json` outside the `rein:setup` skill.

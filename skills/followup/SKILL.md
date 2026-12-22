---
name: followup
description: Applies the 추가 기록 of a Rein run that wait to be applied (반영 필요): meeting notes, inquiries and requests that came after the run opened, kept in its followup/ folder. Use when the user typed /rein:followup, asked you to apply the run's 추가 기록, or asked you to record something for the run.
argument-hint: "[slug]"
---

# 추가 기록

A run keeps what came after it opened (a meeting, an inquiry, a further request) as 추가 기록 in its `followup/` folder: `followup/records.json` lists them, and each record's files sit beside it as `<n>-<name>`. The user adds them in the frame, or asks you in the chat to record one; you record it with `mcp__rein__followup` (`op: add`). Each record is one of two kinds:

- `apply` (반영 필요): the run takes it into `1-spec.md`. It waits (`status: pending`) until this skill applies it, then is marked `done` or `declined` with a note the user reads on it.
- `keep` (보관): history for the user. No agent reads it, and this skill leaves it alone.

Typing `/rein:followup` hands you every record of the run that waits to be applied. Typing it is the user's instruction to apply them: do not ask them to confirm it.

## Finding the run

The user may type it in this session or in a new one, with the run's slug (its runId) as the argument or with none; the frame's 「Claude에게 전송」 button copies it with the slug. The argument: `$ARGUMENTS`.

1. Call `mcp__rein__status`, and pick the run:
   - This session has a run open. No slug, or its slug: that run. Another slug: this session holds one run, so ask the user with `AskUserQuestion` whether to put the open run aside (`보류`) or drop it (`폐기`), and call `mcp__rein__park` with the reason and their answer (it says what it takes); then the slug's run is the one. If they keep the open run, stop.
   - No run open: a slug names the run. No slug: ask the user which run, showing the resumable runs status lists.
2. When the run is not this session's, call `mcp__rein__resume` with its runId, `answer` set to `이어서 진행` and the user's command in `said`. If the result says another session held the run, tell the user. If resume refuses because the run is closed (complete or dropped), tell the user a closed run takes nothing more to apply: its records stay as they are, and a new run (`/rein:spec`) takes what they ask for. Otherwise, if it refuses, tell the user what it says and stop.
3. Call `mcp__rein__status`. Its line `추가 기록 waiting to be applied:` names the records and the file. No such line: tell the user nothing waits, and carry on where the run stands.

## Reading the records

Read `followup/records.json` and take every record with `kind: apply` and `status: pending`. For each, read its `title` and `body`, each image the body shows (`![](followup/<n>-image-<k>.png)`, a path relative to the run folder), and each file in its `files` (in `followup/`). The title of a record added in the frame is a model's, written from the body, and may be empty: the body is what the user said. The `stage` is where the run stood when it was added.

A file that is a new edition of a planning document `1-spec.md` already names on an `원본:` line: copy it into `brief/` under a name of its own (keep the old copy), add an `원본:` block for it in `## 요구사항` as the `rein:spec` skill says, and write the lines its changes bring under it. A planning document the run did not have before is handled the same way. Other files (minutes, mail) are read, not copied.

When a record's meaning is unclear, or it contradicts the spec or another record, ask the user with `AskUserQuestion` before you change anything for it.

## Applying them

Take all the waiting records in one pass. How depends on the run's stage:

- **spec** (also while it waits for `/rein:build`): change `1-spec.md` as the `rein:spec` skill says for a change the user asked for: rewrite the `## 요구사항` line it touches, ending `변경: <what instead> (사용자, YYYY-MM-DD)`, or add a line for a new requirement, and the completion line where it names it. Ask what it leaves open as that skill asks its questions. Then carry on with the spec: have `rein:sketcher` draw again when a screen changes, and call `mcp__rein__advance` when the spec is done again, so the user approves the spec as it now stands.
- **After approval** (build, review, qa, qa-integration, land): as the `rein:land` skill's "When the user asks for a change" says. A small change (a label, a message, a column name): `mcp__rein__goto` with stage `spec` and the records in `said` (`추가 기록 #3, #4`), change only the lines they touch, then `mcp__rein__goto` with stage `build` and the same `said`, and give the planner the records' words. A change that adds, removes or moves a part of a screen: go to `spec`, have `rein:sketcher` draw it again, and have the spec approved again.
- **Not applied**: a record already in `1-spec.md`, one outside the run's scope, one the user tells you to leave. Tell the user which and why.

## Marking them

Mark each record you took with `mcp__rein__followup` (`op: mark`, its number as `n`): `done` with one line on what changed (`조회 기간 기본값을 30일로 바꿈 (## 요구사항)`), or `declined` with one line on why not. The user reads the line on the record in the frame. Mark a record once its change is in `1-spec.md`, before the run moves on to build. Then tell the user in a few lines what you applied, what you did not and why, and where the run goes next.

## Recording what the user says

When the user asks you in the chat to record something for the run (「기록해 줘」, 「회의 내용 남겨 줘」), call `mcp__rein__followup` with `op: add`: a title, the body in their words where you have them, `kind` (`apply` when they want it in the spec, `keep` when it is for the record only; ask when they did not say), and the absolute paths of the files they give in `files` (copied into `followup/`). A record to apply waits for this skill: apply it now when they asked for that too. With no run open in this session the tool refuses: a closed or deferred run takes records in the frame, kept as history.

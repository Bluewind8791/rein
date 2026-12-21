---
name: land
description: The land stage of a Rein run. Use when a Rein hook says the run is now in the land stage and to invoke the rein:land skill, or when the user typed /rein:land after testing the integration checklist by hand.
argument-hint: "[slug]"
---

# land stage

Bring the finished work into one commit per repository, each with its own message in `6-land.md`. No PR, no push. Call `mcp__rein__status` to see the land repositories (`land repositories:`), the run's worktrees (`worktrees:`) and the project's Rein rules (`rules:`).

How depends on the run:

- **A run in worktrees** (status shows `worktrees:`, or the land repositories are under `.claude/worktrees/`): the hook commits. Skip step 1. Write `6-land.md` (step 2), then advance asks the user to approve the commit (step 3, "In worktrees"). You do not stage or commit yourself.
- **A run without worktrees** (opened before Rein made them): leave the work staged; the user commits it themselves, and nothing is asked. Do steps 1, 2 and 3.

## 0. The user tested by hand

When the user typed `/rein:land`, they tested the screens by `5-checklist.md` themselves: the run waits for it in `qa-integration`, with `e2e: wait` or `halt: layout-unchecked` (with the halt, they compared the layout of each to-be screen). When the hook sent you here (the run is already in land), skip this section.

The user may type it in this session or in a new one, with the run's slug (its runId) as the argument or with none. The argument: `$ARGUMENTS`.

1. Call `mcp__rein__status`, and pick the run:
   - This session has a run open. No slug, or its slug: that run. Another slug: this session holds one run, so ask the user with `AskUserQuestion` whether to put the open run aside (`보류`) or drop it (`폐기`), and call `mcp__rein__park` with the reason and their answer (it says what it takes); then the slug's run is the one. If they keep the open run, stop.
   - No run open: status lists the resumable runs of this project, each with the skills it `waits for`. A slug: that run, whatever it waits for. No slug: the runs that wait for `/rein:land`. One: that run. Several: ask the user with `AskUserQuestion` which, one option per run (its runId and title). None: tell the user no run waits for `/rein:land`, show them the resumable runs, and stop.
2. When the run is not this session's, call `mcp__rein__resume` with its runId, `answer` set to `이어서 진행` and the user's command in `said`. Typing the skill is their answer: do not ask them to confirm. If the result says another session held the run, tell the user. If resume refuses, tell the user what it says and stop.
3. Call `mcp__rein__status`. When it does not show `waits for the user: they type` with `/rein:land`, approve nothing: tell the user where the run stands and carry on there with the skill of its stage (the one resume named, if it ran). When it does show it, go on below, whatever skill resume named.
4. Typing it is their answer: call `mcp__rein__advance` with `answer` set to `직접 확인 완료`.

- The run moved to land: go on with step 1.
- Refused because boxes are still empty: show the user the boxes the refusal lists. If they say those passed, check them in `5-checklist.md` (`- [ ]` to `- [x]`) and call advance again with the same answer. If one failed, see "When the user found a problem" in the `rein:qa` skill.
- `D95` (nothing to commit): follow what the result says.

## 1. Stage (a run without worktrees)

For each land repository, see which files of the run (the files `mcp__rein__status` counts under planFiles: the design's and every file written in build) changed: `git -C <repository> status --porcelain`. Stage exactly those, by name: `git -C <repository> add -- <path>...`. No `-A`, no `.`, no `-u`, no globs, no directories, no other files. Unstage a file the user staged before only with their consent.

## 2. Write 6-land.md

Write `6-land.md` in the run directory with `Write`. It is the page the user reads to approve the commits (or, without worktrees, to commit), in Korean. Under `## 커밋`, give each land repository a `### <repository>` heading: its main working tree's path (in `worktrees:`, the path in parentheses; in a run without worktrees, the land repository as status names it). Below it put that repository's message in a fenced block, then the planned files that changed in it (`git -C <repository> status --porcelain`), one per line, each path relative to the repository. The hook commits each repository with the fenced block under its heading, as it is, and refuses while a land repository has none.

````
# <the title of 1-spec.md>

## 커밋

### <repository>

```text
<the message>
```

- <staged path>
- <staged path>
````

Each message tells what changed in its own repository, and follows the commit convention that holds there: the project's Rein rules (a rule outranks the repository's documents), else that repository's `CLAUDE.md`, `.claude/CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md` or `.github/CONTRIBUTING.md`. Otherwise use the default form:

```
[<reference>] <summary of the change>

<why it changed>

<behaviour before. behaviour after.>
```

- One title line, then a blank line. In the default form, ideally within 50 characters and never over 72, and no `feat:` or `fix:` prefixes.
- The reference is the `참조:` line in the front matter of `1-spec.md`, copied as it is without its quotes. Under a convention it goes where the convention puts it, else in a last body line `Refs: <reference>`. When it says `없음`, write no reference (in the default form, no brackets). Never invent one.
- The message is read by developers who never see the run: name no run file or folder (`handoff/`, `1-spec.md`, `6-land.md`). Something left to do outside the commit (a SQL to run, an app release) is told to the user at the end, as below; it is not in the message.

## 3. Finish

Before you ask (or, without worktrees, before you hand the staging over), read `## 완료 판정 덮기` in the design (`agent/plan.md`). The parts whose line names no e2e check (a test file only, or `확인 불가`) were never run on a screen: a mobile app shell, a camera, a batch, say. Tell the user those parts and what covered each, in the commit question itself, so they can try them by hand before the commit. In an autopilot run, name them in the one line you tell the user.

### In worktrees

Land runs from the main working tree: the hook removes the worktree once the commit is in, and on Windows a folder the session is in cannot be removed. When the session is in the run's worktree (the session root is under `.claude/worktrees/`), call `ExitWorktree` with `action: "keep"` first. Advance refuses until you do. Before you call `mcp__rein__advance` with `커밋`, stop every app you started from the run's worktree (a dev server, a watcher) and check that its port no longer listens: on Windows, stopping the background shell can leave the server's own process running, and it holds the folder land deletes. If the port still listens, end the process that holds it (`netstat -ano` for its PID, then `taskkill /PID <pid> /T /F`).

Call `mcp__rein__advance` without `answer`. It changes nothing: it checks that `6-land.md` has a message for each repository and that each branch the run started from can take the commit, and says what the user approves. For each repository: the branch the commit goes into, its message, the files committed, and the files left in the worktree that are not planned, which go with the worktree uncommitted. Ask the user with `AskUserQuestion`, showing all of it. Then call `mcp__rein__advance` with `answer` set to `커밋` or `취소` and their own words in `said`. Never pass an answer the user did not give. In an autopilot run, the result says `autopilot run` instead: ask no one, tell the user in one line what is committed where, and call `mcp__rein__advance` with `커밋` and `said` set to `autopilot`.

On `커밋` the hook, per repository, commits the planned files that changed in the worktree, by name, with the repository's git hooks off. It then puts the commit into the branch the run started from: when the main working tree is on that branch, it cherry-picks the commit there; otherwise it leaves the main working tree as it is and moves the branch alone to the commit (rebasing the commit onto the branch in the worktree first when the branch has moved since). Then it removes the worktree and its branch `rein/<slug>`.

- Refused before anything was committed because the branch the run started from is checked out in another worktree, or is gone, or a run started on a detached HEAD still has its main working tree on one: tell the user. Once they have fixed it, call advance again; it asks again.
- Refused because the rebase onto a branch that moved failed: the hook undid it (`rebase --abort`), and the branch, the main working tree and the worktree are as they were. Tell the user, and go on as for commits on the branch that change the same files (below).
- Refused because the cherry-pick failed: git refuses while the main working tree has anything staged, or changes of its own to the same files. The hook undid it (`cherry-pick --abort`): the main working tree is as it was, and the commit stays in the worktree. Tell the user what the refusal says. Once they have committed, stashed or unstaged those changes, call advance again. It asks again and skips the commit already made while it is still the worktree's HEAD (if the worktree was reset since, it commits anew; if it was rebased keeping the commit, it lands the rebased commit, which must be the only commit on top of the branch: with several it stops and asks to squash them), and any repository already landed.
  Or the branch has commits made after the worktree that change the same files (`git -C <repository> log --oneline rein/<slug>..<branch>` lists them). Then tell the user; with their consent, in the worktree run `git -C <worktree> rebase <branch>`, resolve the conflicts and continue the rebase, then `git -C <worktree> reset <branch>`: the run's changes stand uncommitted on top of the branch, and land commits them anew. Call `mcp__rein__goto` with stage `review`, as the drift line says: the merged code is reviewed and qa'd before it lands.
- `취소`: nothing was committed. Do what the user said (a changed message in `6-land.md`, say), then call advance again.
- `The run is finished.`: the commit is in each main working tree, and the run is closed. Tell the user, giving the absolute path of `6-land.md` the result names. If it says removing a worktree did not finish (its folder could not be deleted), tell the user what is left: the folder to delete, or the command to run again. Handoff files and the retrospective are as below.

### Without worktrees

Call `mcp__rein__advance` without `answer`. The hook checks that `6-land.md` exists and that the staging of each land repository is exactly its planned files that changed.

- Refused because a planned file that changed is not staged: stage it (step 1) and call advance again.
- Refused because files are staged that are not planned-and-changed (the user staged them before): tell the user, and with their consent run the `git -C <repository> restore --staged -- <path>...` the refusal names (or they run it), then call advance again.
- `The run is finished.`: the run is closed and its folder moved to `complete/`. Tell the user the staging is ready in each repository and give them the absolute path of `6-land.md` there, which the result names: they commit each repository with the message under its heading. If the result names handoff files, tell the user each file and what the design's `## 넘길 것` (`agent/plan.md`) says to do with it: they are not in any commit. Then invoke the `rein:retro` skill, as the result says.
- `D144`: the run folder could not be moved (on Windows a file in it may be open in another program). Tell the user; once they have closed it, call `mcp__rein__advance` again.

## When the user asks for a change

When the user, seeing the result, asks for a change (a label, a message, a column name), their words are the decision: do not ask them to approve the spec again. If it differs from what `1-spec.md` says, call `mcp__rein__goto` with stage `spec` and their words in `said`, change only the lines it touches (the `## 요구사항` line, ending `변경: <what instead> (사용자, YYYY-MM-DD)`, and the completion line where it names it), then call `mcp__rein__goto` with stage `build` and the same `said`, and give their words to the planner. Otherwise `goto build` alone. Review, qa and integration qa then run on it as usual, and the commit is asked again here. A change that adds, removes or moves a part of a screen is not one of these: the to-be of `1-mockup.html` must be drawn again, so go to `spec` and have it approved again. Offer the user this way beside fixing it outside the run.

A request the user left in the frame as a 추가 기록 to apply (status shows `추가 기록 waiting to be applied:`) goes the same way, through the `rein:followup` skill.

## Moving the run

`mcp__rein__goto` moves the run to any stage, on your judgment or the user's: back to `build` to fix the code or the design, `spec` when the requirement itself must change, on to `land` to accept the evidence as it is, `qa-integration` to run the integration entry again. The hook sets the stage up as entering it would and says what to do next; pass the user's words in `said` when they asked for it.

## Stopping the run

If the user wants to stop, put aside or abandon the run, call `mcp__rein__park` with their reason. Call it first without `answer`: it changes nothing and says what it takes: `보류` (resume later), `폐기` (drop it), `완료 (Rein 밖에서 반영함)` (the change already went in outside Rein, by the user's own commits) or `계속 진행`. Decide with the user, then call `mcp__rein__park` again with the same reason, `answer` set to that label and the user's own words in `said`. Repository files and the staging stay as they are. `폐기` also removes the run's worktrees and their branch, and what was not committed in them; `보류` and `완료` keep them. Park is refused while the hook is running commands; call it again once that is done.

## Do not

- Run `git commit` yourself: the hook commits a run in worktrees on the user's approval, and the user commits one without. If they ask you to, the hook refuses your `git commit` until they approve it: its refusal gives the message and the command. Ask the user with `AskUserQuestion`, showing both, pass their answer to `mcp__rein__advance` (`커밋` or `취소`; advance takes it before anything else), and on `커밋` run the same command again, unchanged.
- Undo a commit, or run `git reset`, `git stash`, `git checkout` or `git push`, unless the user asks.

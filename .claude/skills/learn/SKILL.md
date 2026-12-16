---
name: learn
description: 닫힌 Rein run의 회고 후보(이 PC와 허브 서버의 모든 retro.md)를 후보마다 리뷰 에이전트로 병렬 검토해, 이미 반영됐거나 중복이거나 적용할 가치가 없는 후보는 기록만 하고, 나머지는 한 번에 하나씩 문제와 고칠 방법을 쉽게 설명한 뒤 적용할지 사용자에게 묻고, 고른 후보 가운데 하네스·저장소 변경은 이 저장소에 적용해 커밋하고, 도메인 룰·지식 변경은 로컬 카탈로그 사본에 적용해 허브 서버로 보낸다(커밋하지 않음). 사용자가 Rein 회고를 반영·적용·정리해 달라고 할 때(회고 반영, 회고 적용, 회고 정리, learn) 사용.
---

# learn

When a Rein run closes, the `rein:retro` skill writes `7-retro.md` in its run folder (`agent/retro.md` in the runs that closed while it lived in `agent/`, `retro.md` in the folder itself before that, and `7-retro.md` before that too), and the user marks each candidate `채택` or `기각`, or leaves it `후보`. This skill sorts the candidates of every run, asks about the rest one at a time, and takes the approved ones in. A harness or repository change goes into this repository, the source of the plugin, and users get it only after a release. A domain rule or knowledge change goes into this PC's copy of the domain catalog and to the hub server that `~/.rein/sync.json` names; it is not committed, and every PC gets it at its next session start.

Run the steps in order.

## 1. Collect

First bring this PC's catalog copies and shared rules up to date:

```bash
node frame/sync.js refresh
```

Its last line is JSON. `offline: true` means the hub did not answer: tell the user and go on. An error saying `sync.json` names no hub server means domain changes reach only this PC's copies: tell the user. Each `conflict<TAB><local file><TAB><hub copy>` line before it is a file changed here and on the hub since they last agreed; resolve it as in "Conflicts" below, with `node frame/sync.js catalog resolve <local file> --take-hub|--keep-mine`.

The run folders are `~/.rein/<project>/{complete,drop}/<runId>/` (`~` is `USERPROFILE` on Windows). The hub also holds the runs closed on other PCs. Collect them all:

```bash
node .claude/skills/learn/retro-sync.mjs pull
```

It prints one line per run: `<project>/<runId>`, a tab, and the file to read and edit. A run this PC holds has its own run folder's file. A run held by another PC is downloaded, when it has open candidates, under `~/.rein/.hub/learn/`. Where this PC and the hub changed only `상태:` lines, it merges them (a closed status beats an open one, `채택` beats `후보`). When the hub cannot be read, it says so and lists this PC's files only; tell the user.

Then come `conflict<TAB><project>/<runId><TAB><file><TAB><hub copy>` lines, one per retro whose other text differs too. Resolve each as in "Conflicts", with `node .claude/skills/learn/retro-sync.mjs resolve <file> --take-hub|--keep-mine`, before step 2.

After steps 2, 3 and 5, and before you stop, send the `상태:` lines you set:

```bash
node .claude/skills/learn/retro-sync.mjs push
```

It sends each changed file to the hub, so another PC's `/learn` does not ask about it again. It prints one line per file:

- `sent`: the hub has it.
- `offline`: kept here; the next push sends it, and for a run this PC holds also the local frame server. Tell the user.
- `conflict`: the hub's copy changed meanwhile in more than `상태:` lines. Resolve it as in "Conflicts", then push again.
- `failed` with the reason: tell the user; the next push tries again.

### Conflicts

Show the user the difference (`diff <hub copy> <local file>`) and ask with `AskUserQuestion`:

- `서버 것 받기`: `resolve … --take-hub`
- `내 것으로 덮기`: `resolve … --keep-mine`
- `직접 합치기`: edit the local file into the merge with the user, then `resolve … --keep-mine`

A catalog file's hub copy of `-` means the hub deleted it. A retro resolved `--keep-mine` reaches the hub at the next push.

Then list the open candidates, those with `상태: 후보` or `상태: 채택`:

```bash
node .claude/skills/learn/retro-sync.mjs list
```

It prints one line per open candidate: `open<TAB><project>/<runId><TAB><file><TAB><n><TAB><종류><TAB><상태><TAB><title>`, where `n` is the candidate's number in its file. The other statuses (`기각`, `적용됨 …`, `중복 …`, `불필요 …`) are closed; never ask about a closed one.

Do not read the retro files: they grow with every closed run. The reviewers read their own candidate and `learn-integrator` the rest. Set a `상태:` line with the script, not `Edit`:

```bash
node .claude/skills/learn/retro-sync.mjs status <file> <n> <상태>
```

If no candidate is open, run `push`, tell the user and stop.

## 2. Review

Empty the reviewers' folder; `node .claude/skills/learn/retro-sync.mjs review` prints its path, `<review>`.

Start one `learn-reviewer` agent per open candidate, all in one message so they run at once. Give each one the retro file's path, the candidate's number and title, the run's date (the date in its runId, or the retro file's), and its answer file, `<review>/<project>/<runId>/<n>.md`. Each agent finds the root cause of its candidate's trouble, judges whether the candidate is still worth applying and plans a change that fixes that cause; it writes `판정:`, `이유:`, `원인:`, `계획:`, `훅 없이:`, `뺀 것:` and `바뀌는 것:` lines in its answer file, replies with the `판정:` line, and edits nothing else.

Record each verdict other than `열림` at once, without asking, by setting the candidate's `상태:` line:

- `적용됨 …`: `상태: 적용됨 <short commit hash>`, or `상태: 적용됨 이미 반영` when no commit is named.
- `이미 있는 지침 <path>`: `상태: 불필요 이미 있는 지침 <path>`
- `불필요 <reason>`: `상태: 불필요 <reason>`

When any verdict is `열림`, start one `learn-integrator` agent and give it `<review>`. It reads the open answers together: it finds duplicates, conflicts and plans to merge, checks each plan against the files as they are now and fixes the wrong ones, counts how many runs each candidate comes from, and writes one question per file in `<review>/queue/`, numbered in the order to ask. It replies with `queue<TAB><NN><TAB><title>` lines and, per duplicate, `중복<TAB><project>/<runId><TAB><n><TAB><representative's project>/<runId><TAB><representative's title>`. Set each duplicate `상태: 중복 <representative's project>/<runId> <representative's title>`.

Then tell the user, in one message, what you recorded: per candidate its project, runId, title and new `상태:`, with the reason in a line (the `이유:` line of its answer file; for a duplicate, its representative).

## 3. Ask one by one

Take the queue files in order, one at a time. A queue file lists the candidates it covers (`후보:` lines, and `중복:` lines for the duplicates it stands for), then the message between two `---` lines, then its `선택지:` lines, then one `계획: <label>` per choice. Read only the file you are about to ask about. Show its message to the user as it is, then ask with `AskUserQuestion`, one question about this queue file alone. Its options are the file's `선택지:` lines in their order, each with its label and its description (the recommended one comes first and its label ends in `(추천)`), then:

- `보류`: decide another time.
- `기각`: do not make it.

When the user changes a choice (through `Other` or the next message), restate the changed plan in a line.

Do not edit anything before the answer. Record each answer before the next question: `기각` sets `상태: 기각` on each `후보:` candidate of the file; `보류` leaves the lines as they are; a choice, as chosen or changed, waits for step 4.

When every queue file is asked, list what is to be applied.

## 4. Apply and verify

Make the approved edits, each from the `계획:` of the choice the user took, as they changed it. Read the files it names first.

- For a hook change, write the failing test in `tests/` first.
- A domain candidate (`도메인 지식`, `도메인 룰`) changes this PC's copy: `~/.rein/<project>/knowledge/<domain>/...` or `~/.rein/<project>/rules/<domain>/...`. When this PC has no project with that domain, run `node frame/sync.js catalog checkout <domain>` and edit under the `dir` it answers (`~/.rein/.hub/catalog/<domain>/`). Leave a rule's `paths:` as it is: it was fitted to this PC's repository, and the hub keeps its own.
- After the domain edits, send them with `node frame/sync.js catalog push`. `sent` lists the files the hub took. Resolve its `conflict` lines as in "Conflicts". `offline: true` keeps them here; the local frame server sends them when it next reaches the hub. Tell the user.
- A domain rule reaches each PC at its next session start, and applies from the next run there: a run checks the rules it froze when it opened.

Then:

```bash
CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1 claude plugin test   # when hooks/ or tests/ changed
claude plugin validate .                                  # when skills/, agents/ or .claude-plugin/ changed
```

A failure stops here: show the failing line and fix it with the user before going on.

## 5. Commit

Domain candidates are not committed. Set each one's line once its files are sent or kept for sending: `상태: 적용됨 <YYYY-MM-DD>`, today's date.

Commit each harness or repository candidate on its own, so each change traces back to its run. Follow the style of `git log`: a `feat:`, `fix:` or `docs:` prefix. Name the run in the body (`Retro: <project>/<runId>`), one line per run when duplicates came from several. Stage only that candidate's hunks, since the user may have other changes in the tree, and commit without asking: the user approved the change in step 3.

A queue file that covers several candidates is one change: commit it once, with a `Retro:` line for the run of each of its `후보:` and `중복:` lines.

Then set the line of each `후보:` candidate of a committed queue file: `상태: 적용됨 <short commit hash>`.

## 6. Release

Tell the user what was committed, what was sent to the hub, and what was recorded. Committed changes reach users only after a release: offer the `release` skill. Domain changes need no release.

## Do not

- Ask about, or apply, a closed candidate.
- Apply a candidate the user did not answer with one of its file's choices.
- Ask about several queue files in one question.
- Read a retro file, except to merge a conflict by hand, or set a `상태:` line any way but `retro-sync.mjs status`.
- Edit anything under `~/.rein/` except, for an approved domain candidate, the catalog copies (`~/.rein/<project>/rules/<domain>/`, `~/.rein/<project>/knowledge/<domain>/`, `~/.rein/.hub/catalog/<domain>/`).
- Push or release without the user asking.

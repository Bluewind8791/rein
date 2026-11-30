---
name: retro
description: The retrospective of a Rein run that just closed. Use when a Rein hook says the run is closed and to invoke the rein:retro skill.
---

# retro

The run is closed: finished in land, ended without a commit, or closed by park (`폐기` or `완료`). This looks back on it for what should go into the Rein plugin or the domain knowledge. Everything it finds is a candidate for the user to pick. The domain knowledge the user picks goes into the knowledge and to the hub at once; nothing goes there before the user picks it, since the hub hands it to every PC. The harness trouble and the domain rules picked wait for the `learn` skill of the Rein repository, which works out and applies the fix later.

The hook's message gave the run folder and the main session's transcripts. Until a new run opens, the hook lets reading them and the project's domain rules and knowledge, writing `7-retro.md` and the files in `agent/retro-read/` in the run folder, and writing the project's domain knowledge through without a permission prompt.

A long run's trace, `e2e.md`, `fails.md` and transcripts are far more than one agent reads to the end. So readers read them first, each about 300 KB of them, and the retro agent works from their notes.

Give each agent only what its step names. Do not add what you remember of the run, its trouble, or what to look for: in a long run you remember its last days, and an agent pointed at them looks no further.

## 1. Cut the records into parts

Run with `Bash`:

```
node ${CLAUDE_PLUGIN_ROOT}/frame/retro-parts.js "<run folder>" "<transcript>" …
```

with the run folder and each transcript's path from the hook's message (no transcript when none was found). It writes the trace without the tool calls it let through, and what the user said in the transcripts, into `<run folder>/agent/retro-read/`, and cuts those and `agent/e2e.md` and `agent/fails.md` into parts. Its last output line is JSON: `{"parts":[{"out":"<notes file>","read":[{"file":"<file>","lines":"<from>-<to>"}, …]}, …]}`, or `{"error":"..."}`.

On an error, tell the user what it said and go on to step 3 without notes.

## 2. The readers

Spawn one `rein:retro-reader` per part, all in one message so they run at once, and wait for them all. Give each only its part: each `file` with its `lines`, and its `out` as the file to write.

When a reader answers without having written its `out`, spawn it once more for the same part.

## 3. The retro agent

Spawn `rein:retro` and wait for it. Give it the run folder and the transcripts' paths exactly as the hook's message gave them, or say that none was found, and today's date. Nothing else.

It writes `<run folder>/7-retro.md`, every item a candidate, and answers with one line per item, or `제안 없음`. It changes no domain knowledge.

## 4. The user picks

The candidates are the items with `상태: 후보`. When there are none, skip to step 7; on `제안 없음`, tell the user the retrospective found nothing first.

Otherwise read `7-retro.md` and show each candidate: its title, `종류:`, a short `근거:`, and for a 하네스 candidate its `문제:`, for the others its `제안:` and `대상:`. Show a 도메인 지식 candidate's `제안:` whole, its `~~~` blocks as they are: that text is what goes into the knowledge and to every PC, so the user checks it word for word. Give the path of `7-retro.md` too. Then ask with `AskUserQuestion` which to keep, with `multiSelect`: one option per candidate, its title as the label and its `문제:` or `제안:` cut short as the description. With more than four candidates, number them in the text and ask the user to name the ones to keep instead.

A user may change a candidate while answering (its text, its 대상). Change it in `7-retro.md` with `Edit` before anything else; a 도메인 지식 candidate then goes into the knowledge as the user changed it.

If the user dismisses the question, write nothing: leave every `상태: 후보`, tell them the candidates stay in `7-retro.md` undecided and that the `learn` skill can take them later, and go on to step 7.

## 5. Apply the domain knowledge kept

For each 도메인 지식 candidate the user kept, with a `대상:` file, change that file as its `제안:` says, with `Edit`, or `Write` for a new file:

- `다음 줄을 더함`: add the block's text to the file, where it fits the file's own order. Change no word of it.
- `새 파일`: write the block as the whole file.
- `다음 줄을 고침`: replace the first block's line with the second block's.
- `다음 줄을 지움`: remove the block's line.

When the line to fix or remove is no longer in the file, leave the file as it is and tell the user.

Then, with `Edit`, set the `상태:` line of each candidate in `7-retro.md`:

- `적용됨 <today's date>`: a 도메인 지식 candidate you applied.
- `채택`: any other candidate the user kept, for `learn`. A kept 도메인 지식 candidate you could not apply (`대상: 모름`, or its line gone) is one.
- `기각`: a candidate the user did not keep.

## 6. Send the domain knowledge

When step 5 applied nothing, skip to the last paragraph of this step.

Send it to the hub with `node ${CLAUDE_PLUGIN_ROOT}/frame/sync.js catalog push`, run with `Bash`. Its last output line is JSON:

- `sent` lists the files the hub took.
- `offline: true`: the hub did not answer. The files stay here, and the local frame server sends them when it next reaches the hub.
- An error saying `sync.json` names no hub server: the facts reach only this PC's copy.
- Each `conflict<TAB><local file><TAB><hub copy>` line before it is a file changed here and on the hub since they last agreed. Show the user the difference (`diff <hub copy> <local file>`; a hub copy of `-` means the hub deleted the file) and ask with `AskUserQuestion`:
  - 서버 것 받기: `catalog resolve <local file> --take-hub`; the fact added there is lost, so say so.
  - 내 것으로 덮기: `catalog resolve <local file> --keep-mine`
  - 직접 합치기: edit the local file into the merge with the user, then `catalog resolve <local file> --keep-mine`

Tell the user what went into the domain knowledge (per candidate, its title and `대상:` file) and how it was sent, and how many other candidates were kept: the Rein repository's `learn` skill works out the fix for them and applies it.

## 7. Close

End your answer with one line saying, in Korean, that the run is over, from what the hook's message that closed the run said. Name where its change went: the repositories (and branches) the commit went into; staged in the repositories, for the user to commit; or no commit (ended without one, `폐기`, `완료`). Name its record folder, the run folder above. The user reads this line to know the work is done.

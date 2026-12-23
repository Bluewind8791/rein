---
name: spec
description: 요구사항이나 버그 보고로 Rein run을 시작하고 spec 단계를 진행한다. 사용자가 작업할 요구사항이나 버그 보고와 함께 /rein:spec을 입력했을 때 사용.
effort: xhigh
---

# spec stage

Take the user's request and write down **what is to be solved** and **how things are now**. Do not work out how to solve it.

## 0. Open the run first

This skill turns the run on. Do this before writing anything.

If `mcp__rein__status` is not available, not even as a deferred tool, the hook module did not load. Stop and write nothing. Tell the user to run `/rein:setup`, which finds the cause (most often a Claude Code older than 2.1.287), then start a new session and run `/rein:spec` again.

1. Call `mcp__rein__status`.
   - If this session already has a run open and the user wants something else, do not open a second one. Ask the user with `AskUserQuestion` whether to put the run aside (`보류`) or drop it (`폐기`), and call `mcp__rein__park` with the reason and their answer. If they keep it, stop and carry on with that run.
   - With no run open, status lists the runs of this project that can be resumed (deferred, or left active in another session). If the user asks to continue earlier work, or the request matches one of them, ask the user with `AskUserQuestion` whether to resume it. If yes, call `mcp__rein__resume` with its runId and `answer: "이어서 진행"` instead of opening a run. Then invoke the skill the result names and stop here. If what a judgment stood on changed while it was parked (an approved `1-spec.md`, the design note after build passed, a file build sealed), the result says so: the run stays in its stage, and the result says which `mcp__rein__goto` has that judgment made again. Tell the user and invoke the skill the result names.
   - If the user's words begin with `req-<n>` (they typed `/rein:spec req-3`), the request was written in the frame. Call `mcp__rein__status` with `{ "request": "req-<n>" }`. When it says where its `request.md` is, read it, and read each image its body references where the body references it: that body, followed by any words the user wrote after `req-<n>`, is the user's request from here on, and its `참조` is the reference when it is not empty. Its `브랜치`, when there, goes into `브랜치:` of the front matter as is. When status says this project has no such request, tell the user what it says and stop.
2. Spawn the `rein:slug` agent with the user's request. It returns one slug.
3. Call `mcp__rein__open_run` with `{ "runId": "<slug>" }`, and with `"request": "req-<n>"` too when the request was written in the frame; the hook then moves `request.md` and its `brief/` into the run folder.
   - If it refuses because the session already has a run, **stop here**. Tell the user which run and stage are open. Do not open a second one.
   - If it refuses because the slug is taken or malformed, ask `rein:slug` again with the refusal text and retry.
   - If it refuses because the session root's repository has not been set up for Rein, invoke the `rein:setup` skill for the repository it names, then call `open_run` again with the same runId.
   - If the result lists deferred runs and the request continues one of them, ask the user. To resume it, call `mcp__rein__park` for the new run with their `폐기`, then `mcp__rein__resume` with their `이어서 진행`.
4. The run gets its own git worktree of each repository the design changes, made in build once the design is written: `<repository>/.claude/worktrees/<slug>`, made on branch `rein/<slug>` from the branch `브랜치:` names where the repository has it (a local branch made from origin's when only origin has it), else from HEAD. Changes in the main working tree that are not committed will not be in it; when the request is about them, tell the user. The approval question names the branch each repository the design may change (the session root's and those of `## 영향 범위`) starts from, and land commits into that branch: when one is not where the work belongs (one repository on main while the others are on a feature branch, say), tell the user, who switches it or names the branch in `브랜치:` before they approve. The session stays in the main working tree: never call `EnterWorktree` for a run, since Claude Code then refuses writes to the run's other worktrees.
5. The result gives the absolute path of `1-spec.md`. In this stage write only that file, and for a printed or generated document the page that compares it (see Visuals); `rein:as-is` and `rein:sketcher` draw `1-mockup.html` beside it (see Visuals). The hook does not refuse other writes or commands, but the stage's work is the spec; the code comes in build. Investigate with `Read`, `Grep`, `Glob`, read-only git and other tools (an issue tracker, for one). If `mcp__rein__status` names a domain knowledge list, read it and look there first for the files of a screen or a feature, and for which DB or schema a query reads, before you search the code or query a DB. Every question to the user in this stage, from the first premise question on, goes through `AskUserQuestion`, except a question that needs explaining first and the one you ask again after answering a question of the user's, both asked as text (see Grading and questions), with up to three questions per call when they are frontier lines of `## 결정 트리` none of which rests on another in the call; the premise and results questions go alone. When you have several that depend on each other, ask the one the others depend on first.

## A run picked back up

When this session resumed the run in spec, the facts of `1-spec.md` are as of its `작성일`. Before your next question, or End if none is left, run `git log --since=<작성일>` in each repository on the paths of `## 현행 동작` and `## 영향 범위`, and search the `1-spec.md` of this project's other runs (`~/.rein/<project>/active/` and `complete/`) for this runId: another run may have changed that code, or left a decision for this one. Rewrite each fact that no longer holds; a `## 결정 트리` line it undoes goes back to `열림` and is asked as in Grading and questions.

## Output

One file, `1-spec.md`, at the path `open_run` returned.

It opens with a front matter block, before the title:

- `slug`: the runId `open_run` took.
- `유형`: `feature` (something new), `bugfix` (something broken) or `improvement` (something that works, changed). The grader weighs and scores the spec by it, and the hook refuses the grader without it. When the request could be read as two, ask the user.
- `목표`: in one line, what the user gets when this is done. Not the completion check: that says how to see it is done.
- `작성일`: today, as `YYYY-MM-DD`.
- `참조`: the reference (below), in double quotes.
- `브랜치`: only when the user named the branch the run works from (the request's `브랜치`, or their own words), in double quotes; leave the line out otherwise. Each worktree starts from that branch in each repository that has it, and land commits into it.

1. **Problem**: what is wrong and why. When the request asks for two or more results that can each be done or fail on its own (a screen change, an export, a notification), list them below it under `결과물 (사용자 확인, YYYY-MM-DD):`, one per line, so that a result told in detail does not hide the ones told in a few words. With one result, leave the list out. See Results.
2. **Premise check**: what you checked of the request's own claims, and what the code says (see Doubt the request).
3. **Screens** (`## 화면`): when the change alters the layout of a screen or adds one, the screens it shows, one row each, filled while you check the premise; leave the section out otherwise. `id` is the screen's code (a popup's too, `order0101p01`), the anchor of its picture, and stays the same. `URL` and `진입 파일` say where the screen is, `-` where there is none. `종류` is `변경` for a screen that exists, `새 화면` for a new one, and `새 화면, 따를 화면 <id>` for a new one built in the look of an existing screen, whose as-is is then drawn for reference. `rein:as-is` draws the as-is from this table, the domain knowledge and the code, never from the rest of `1-spec.md`.
4. **Current behaviour**: how it works today and which files and places are involved, as `path:line`. Include the edge cases you found while investigating: empty or missing input, boundary values, failure paths, concurrent use, and behaviour around the change that must stay as it is. Say whether the code handles each one today, with `path:line`. Write only what applies. These are facts, not requirements.
5. **Completion check**: what being done looks like, in **one line**. `qa` checks against this line and nothing else, so write observable behaviour. "Works correctly" cannot be checked; do not write that. Write only what the change makes, and where it applies and where it does not, in words about what changes ("... and the popup header gets no cart"). What the change does not touch stays out of this line, its look or behaviour as it is today too ("the chips stay as they are"): `## 영향 범위` keeps it safe, and a line that describes today's look from a picture fails when the picture is wrong. If an edge case must hold when the work is done, name it in this line, for example "... also when the list is empty". Edge cases left out of this line are checked by no one after the user approves it. When the request adds an action that saves data or links one record to another (a button, a save), settle what it needs before it can be done and what it does when the value it acts on is empty or 0. When the request and the planning document do not say, mark that requirement line `[?]` and ask; name the answer in this line, for example "... and [Confirm] is refused while the amount is 0".
6. **Impact**: what depends on the code the change will touch, outside that code: callers, contracts others rely on (an API, a type, a schema, an event), configuration values, and documents that describe the behaviour. A symbol search misses much of it; look also for what reaches the code by name or by data: a DB table or column other queries read or write (SQL in a query or ORM mapping file, another service, a batch job), a field of a response that a page template, a script or another system reads, a name in a string (a name the framework resolves at run time, such as an injected component or a template expression, a key in a configuration file, a reflective call), and a flag or setting that switches the behaviour. One line per path, `- <path> — <what relies on it and how>`, `:line` allowed. The path is relative to the session root, or absolute: when the repository is a folder under the session root, start with that folder (`shop-web/src/order/list.jsp`, not `src/order/list.jsp`). The run's worktrees are made from these paths, and a path that is not there counts as the session root's own repository. Write `없음` when nothing does. These are facts, not decisions: build's design (`agent/plan.md`) must answer every path you list (change it, test it, or say why it stays safe), and the reviewer fails a design that leaves one out. One exception: when a path shows that the change as asked also changes what people see beyond the results (a shared style, component or setting other screens use), whether to take that is the user's. Add it to `## 결정 트리` and ask it, instead of leaving it to build. A dependent that must not break when the work is done belongs here, not in the completion check line.

7. **Scope** (`## 범위`): which parts of the system the work reaches, beyond the code it touches. A request that names one screen in detail easily hides the API, the batch job or the permission setting it also needs. The table has one row per part, the rows of `template.md` always, and the rows a domain's knowledge adds (see below). Each row's 상태 is `대상` or `제외 (<why>)`, with its ground in `근거`: a `path:line`, or what you searched. Settle a row from the code where the work plainly does not reach that part; where the request leaves it open, mark it `[?]` and ask the user. A row not yet `대상` or `제외` fails the grade.
   - When the domain knowledge list `mcp__rein__status` names has a scope catalog for `## 범위`, read it and add its rows below the template's.

A file the user applies by hand outside the repositories (a DB script, a manual setting) is not a repository file: the build stage's design names it under `## 넘길 것` and its worker writes it in the run folder's `handoff/`. When the completion check or the impact names such a file, say it lives in the run's `handoff/`; never give it a repository path such as `sql/`.

And the **reference**: the external issue or ticket number, which goes into the commit message in `land`. It goes in `참조:` of the front matter, in double quotes (`#42` unquoted is a YAML comment).

- If the request has a number, copy it as is, for example `ISSUE-123` or `#42`.
- If not, ask the user for it with `AskUserQuestion` before the run stops for approval (End). Never make one up.
- If the user has none, write `없음`.

And, only when there are any, the **open questions**: what the user chose to leave open, when they answer a question with "later" or say it is enough while gaps are left. One line each under `## 미해결 질문`: `- <question>`. Never put a gap there yourself: a gap the user decides is asked (see Grading and questions). The user sees these lines when they approve the spec, and build writes an assumption for each under `## 결정 사항` of `agent/plan.md`. Anything undecided inside another section is marked there with `[?]`.

And, when the user has decisions to make, the **decision tree** (`## 결정 트리`): the record of those decisions and what each rests on, from which you pick each question (see Decision tree).

Write the file in Korean, in the form of `template.md` in this skill's directory. Read it with `Read` before you write `1-spec.md`, and keep its front matter keys and headings exactly as they are.

Leave out `## 미해결 질문` when nothing is open.

## Doubt the request (`## 전제 확인`)

The request is a claim, not a fact. A planning document says a screen is new; a user says something is broken. Either can be wrong: the screen was built in an earlier round, the bug cannot happen the way it was told. Check each claim against the code before you build the spec on it, and write what you checked under `## 전제 확인`, one line per claim.

- **A bug report**: follow the code path the report describes and see whether the symptom can happen. Write the condition under which it happens and where, as `path:line`: `- <reported symptom> — 재현: <condition>, <path:line>`. If the code cannot produce it, write `재현 안 됨: <why>, <path:line>`.
- **A new screen, popup or feature**, from a planning document or from the user: search whether it already exists anywhere: not only under the menu or folder where it would go, and not only on the checked-out branch, but on the repository's other branches too (`git branch -r`, then `git grep <name> <branch>`), where work not merged yet may have built it. Search its name as the request words it, the planning document's section number (code comments cite it, for example `§2.9.4`), and the `title:` of the domain knowledge's pages in every domain. Write what you searched and what you found: `- <what the request calls new> — 검색: <names, section numbers, places and branches> → 없음` or `→ 있음: <path:line>`.
- **What the request points at** (a screen, menu, tab, column or value): the request's words may not name the thing the requester sees. A relayed request (`~라고 함`, a Q&A or ticket) loses the original words, the same name can mean several places, and a value is often made in one place and shown in others. Search where the named thing appears (screen titles, menus, column headers, the knowledge's `title:`) and what else shows the same value. When more than one place fits, or the request is relayed and its words do not match one place exactly, ask the user with `AskUserQuestion`, before working out any formula, which one the requester means, with their original words if the user has them. Write it as `- 대상 — <screen / column> (<who>, YYYY-MM-DD)`.
- Never write that something does not exist from a look at one menu, one folder or one branch.

When a check contradicts the request (the bug does not happen as reported, or the new thing already exists), ask the user with `AskUserQuestion` at once, before any other question: show what you found, and ask whether to go on as asked, change the request, or drop the run. Write their answer on that line. When checks contradict more than one part of the request, ask about one part per question, each opening with how that part works now; never settle them all in one question.

When the request only suspects a bug (found by reading code, or it asks you to reproduce it first) and it does happen, the user has not seen it yet. Before any other question (the out-of-date copy below too, unless the missing commits change the code the bug is in), tell them in text what should happen, what happens instead, step by step on one real record, and why you take it for a bug and not intended. End by asking whether to fix it as a bug, and stop the turn.

When a check finds this PC's copy of a repository is behind its remote (commits on the remote that are not here), that is not a contradiction of the request but the copy being out of date. Commits made here and not pushed are no reason to ask: the run's worktree starts from them. Ask it alone, after a reproduced bug is told (above) and before the other premise questions, saying in one plain sentence what it means for this work (for example, "the form you want changed is not in this PC's copy yet"), with "bring it up to date and go on" as the first option. Check the request again on the updated copy before you ask anything that depends on it.

## Results (`결과물` in `## 문제`)

A request often tells one result in detail and the others in a few words, and the questions then follow the detailed one. Before the first grade, read the request for the results it asks for, each one something that can be done or fail on its own. Do not count the steps or fields of one result as results.

When there are two or more, confirm the list with the user with `AskUserQuestion` before the first grade: the first question, after any premise question (see Doubt the request). Show the list and ask whether a result is missing, or should be merged, split or left out of this run. Put no assumption of your own in that question, such as a note on what stays as it is: the user answers the list, not the note. Ask such an assumption on its own. Write the confirmed list into `## 문제`. A result the user leaves out stays on the list as `- <result> — 제외 (사용자, YYYY-MM-DD: <why>)`.

The grader checks that the completion line covers every result on the list not marked `제외`.

## Requirements (`## 요구사항`)

`## 요구사항` lists the requirements this run adds, changes, puts off or drops, one line each. Write it always, with or without a planning document: a request told in words has requirements too.

- Only this run's lines: what the request adds, changes or drops.
- Each line ends with the element it is about, `[<data-id>]`: the `data-id` of that element in the to-be, a dot-separated path in lowercase Latin (`search.period`, `list.col.amount`, `toolbar.excel`), or `[-]` for a rule of the whole screen. You name the key, and `rein:sketcher` gives the element that `data-id`. When `## 화면` has two or more screens, put the screen id first: `[order0101/search.period]`, `[order0101p01/-]`. A run with no `## 화면` writes its lines without an element.
- The lines of the request itself come first, above any `원본:` line: `- <the requirement> — <status> [<element>]`.
- The status is one of:
  - `포함`: done as asked, or as the document says.
  - `변경: <what instead> (사용자, YYYY-MM-DD)`: the user changed it. When the document says two things about the requirement, the line also quotes the words it does not follow, with the page: `변경: <what instead>, 문서 「…」 (p.12 그림 메모) 아님 (사용자, YYYY-MM-DD)`.
  - `보류 (사용자, YYYY-MM-DD: <why>)`: the user put it off to a later run.
  - `제외 (사용자, YYYY-MM-DD: <why>)`: the user dropped it for good.
  - `[?] <what is undecided>`: the request or the document leaves it open or contradicts itself, or it is not settled yet.
- Only the user changes, puts off or leaves out a requirement. When you think one should change, ask; never write `변경`, `보류` or `제외` on your own.
- When the user settles something about a requirement during the questions, rewrite its line at once.
- For each part of a new or changed screen that a person uses or reads (a search condition, a button, a table, a card), the lines say how it behaves, not only that it is there: an input's kind (dropdown, text, date), its choices and its default; what it filters or changes on the screen; a table's first order, its row count and its alignment; and for a part that moves or changes by itself while the screen is open (a scan line, a loading mark, a banner that slides on its own), whether it moves and how. A picture is one still frame: it shows where a part sits, not how it behaves or moves. Where the request, the document and the as-is do not say, write the line `[?]` and add it to `## 결정 트리`.
- These lines are the requirements of the screens. Do not copy them into other sections; `## 문제` says why the work is needed.

### Planning document

When the request comes with a planning document (a PDF, slides, an HTML page, a drawing of the screens, an image pasted into the conversation), its requirements go under `## 요구사항` too, one block per document.

The run keeps its own copy of each document, in the run folder's `brief/` (the folder of `1-spec.md`), since the original may move or go:

- Copy each document file the user gives into `brief/` as soon as the run is open, keeping its file name: `mkdir -p "<run folder>/brief" && cp "<document>" "<run folder>/brief/"`.
- For a `.pptx`, also make its PDF next to the copy: `powershell -NoProfile -ExecutionPolicy Bypass -File "${CLAUDE_PLUGIN_ROOT}/scripts/pptx-to-pdf.ps1" "<run folder>/brief/<name>.pptx"`. It writes `<name>.pdf` beside it, keeping what lies off the slides. When it fails (exit 2: PowerPoint is not installed), keep the `.pptx` alone and go on.
- A request written in the frame brought its own `brief/`: the images of its body (`brief/request-1.png`, `brief/request-2.png`, …) and the files the user added are documents the user gave, and `open_run` moved them there; do not copy them again (a `.pptx` still gets its PDF). When its result says they could not be moved, do what it says. The run folder's `request.md` is the request itself, not a document.
- The images the user pasted with the request are there already: the hook saves them as `brief/paste-1.png`, `brief/paste-2.png`, … in paste order (the extension follows the image type). An image pasted later in the spec talk is saved with the next number as `rein:collator` starts, and when `1-spec.md` is approved.

Then write the section:

- Read the whole document in scope, every page: the text and the pictures. A callout, an arrow or a numbered note on a screenshot is a requirement too.
- One block per document: a line ``원본: `brief/<file>` (<pages>)`` naming the copy in `brief/` (for slides, the `.pptx`), then that document's lines right below it, until the next `원본:` line.
- `(<pages>)` maps the page numbers printed on the document, which the lines use, to the file's own pages (a PDF's pages, a deck's slides, counted from 1), and so gives the pages in scope: `(p.3~p.5 = 1~3쪽)`, `(p.7 = 2쪽)`. When the document prints no page numbers, the lines use the file's pages: `(p.1~p.<N> = 1~<N>쪽)`. An image has no pages: no parentheses, and its lines have no `p.<n>`.
- Go through each document page by page, in its order, one line per requirement: `- p.<n> <the requirement> — <status> [<element>]` (for an image, `- <the requirement> — <status> [<element>]`), with the statuses above. One line holds one thing: a table's columns, a click and what it opens, a default value, a button and where it sits, a rule. The layout of a new or changed screen goes here too: how many columns each table has, the order of the fields, which cells are clickable. Keep the document's words where you can; do not summarize several requirements into one line.

`rein:collator` checks the section against the document, only when there is a planning document. It reads `1-spec.md` and the documents its `원본:` lines name, never the conversation, so give it the path of `1-spec.md` alone. It answers with the requirements that have no line and the `포함` lines that say something else than the document; it does not report `변경`, `보류`, `제외` or `[?]` lines.

1. Once the first `1-spec.md` is written, before the first picture and the first grade, spawn `rein:collator`. Add each missing requirement as a `포함` line, or `[?]` when the document leaves it open, and correct each line it reports. When it could not read part of a document, tell the user.
2. In End, before you call `mcp__rein__advance`, spawn it again if `1-spec.md` changed since it last ran, and do the same with its answer.

## Visuals (`1-mockup.html`)

`1-mockup.html` sits next to `1-spec.md`, only when a picture makes the change easier to understand. You decide whether it does:

- The change alters the layout of a screen, or adds a screen: draw it. This is required.
- The change alters what a printed or generated document shows (a report form, a PDF, a mail body): show it before and after, side by side, in an `.html` page next to `1-spec.md`, rendered from the real generator with real data where you can, and point at it when you ask about it. `rein:as-is` and `rein:sketcher` draw screens only; make this page yourself.
- The change alters a flow, states, a structure or how data moves, and a diagram helps: draw it, in End only.
- Anything else, such as a wording fix or a one-line bug: no picture. Do not spawn the agents below.

Two agents draw it, and the hook joins their files into `1-mockup.html`:

- `rein:as-is` draws each screen of `## 화면` as it is now, whole, from that table, the domain knowledge and the code, into `agent/asis.html`. The code does not change during spec, so it draws each screen once. When the domain has a sample of the screen's app (`/rein:sample`), it draws with the app's real CSS, and a screen opened from the app's menu sits in the app's page around it. When its answer says `샘플 없음` for a screen, tell the user in one line, once per run: that app has no sample, and `/rein:sample` makes the mockup closer to the real screen.
- `rein:sketcher` draws the target of each screen in the as-is's look, with pins on it, into `agent/tobe.html`: a yellow pin marks each `[?]` where it applies, a red pin each line of `## 미해결 질문`, a gray pin a rule the spec settles. It reads `1-spec.md`, the planning documents its `원본:` lines name and the as-is, never the code or the conversation. The user reads the target as the planning document of the work, so it is drawn from the start and kept up with the answers.

1. **First**, once the first `1-spec.md` with its `## 화면` is written, with `[?]` where something is undecided, and before the first grade: spawn `rein:as-is`, then `rein:sketcher` in the foreground. The hook refuses the sketcher while a screen of `## 화면` has no as-is. A `[?]` part is drawn as the planning document's picture shows it, or as the screen is now. Tell the user the path in one line: keep it open while answering; the yellow pins are what you will ask about.
2. **After each answer** you write into `1-spec.md` that changes what a screen shows (a `[?]` settled, a requirement changed or left out), spawn `rein:sketcher` again with `run_in_background: true`, and ask your next question without waiting for it. Its answer comes back later, often while a question waits for the user: it is for you, not news for them. Do not report the drawing to the user; handle its `spec에 없음:` lines as below, and when your last question has no answer yet, your reply is that question again, not a list of what is left. Only the last one spawned writes, so a drawing still under way when you spawn the next is dropped. Before you ask about a screen that `## 화면` does not list yet (an answer, the user's message or your own search brought it in), add it to `## 화면` with `[?]` where the question applies, then spawn `rein:as-is` and `rein:sketcher`, both in the foreground, and ask only once its yellow pin is drawn. as-is draws only the screens not drawn yet.
3. **In End**, before you call `mcp__rein__advance`, if `1-spec.md` changed since the last drawing, spawn `rein:sketcher` in the foreground. When the user asks for changes, revise and grade again, then draw again.

How to work with them:

- The hook writes both agents' tasks and drops your prompt, so a short prompt does. The one exception: when the user says the as-is of a screen differs from the real one, spawn `rein:as-is` with the screen's id and what the user said as the prompt. With every screen of `## 화면` drawn, the hook passes that prompt on, and it draws that screen again; the hook then joins it into `1-mockup.html` with the target as it is. The as-is is checked by no one else.
- Anything the target must show has to be in `1-spec.md` first. When the sketcher's answer lists gaps under `spec에 없음:`, the target needed something `1-spec.md` does not say, and the sketcher did not make it up. Fill each: a fact (how the screen works today) from the code, a decision by asking the user, as in Grading and questions. Then spawn `rein:sketcher` again.
- When the request comes with a planning document, the layout of each new or changed screen is in `## 요구사항` (see Planning document) and in the document's own picture of it. The sketcher lays the target out as that picture does, in the look of the as-is; without a picture, it follows `## 요구사항`, and without that, the as-is's layout.
- A target drawn from a picture is checked against it twice: after the first drawing, and in End, when advance finds the drawing not compared yet. The hook renders each such screen and tells you to spawn `rein:layout-verifier` (a short prompt does; the hook writes its task). It compares the rendered target with the picture, screen by screen. When one differs, the hook's answer tells you to spawn `rein:sketcher` again in the foreground, and it draws with what differs; do so until the verifier says every screen matches. When a drawing gets no closer to the picture, the hook stops the loop: tell the user what still differs. When the hook could not render the mockup (no Chrome or Edge), it says so: tell the user and go on. Approval names the result. A drawing redone for an answer is not compared.
- Every target is also looked at for breakage, at the same two times, picture or not: the hook renders each target screen and tells you to spawn `rein:mockup-checker` (a short prompt does), at once with `rein:layout-verifier` when both are asked for. It says per screen whether the drawing came out broken: parts on top of each other, text out of its box, the background showing through, or a look a line of `## 요구사항` sets not shown. When one is broken, the hook's answer tells you to spawn `rein:sketcher` again in the foreground, after both have answered; it fixes its drawing, or keeps a look `1-spec.md` asks for and marks it so the checker does not count it again, or names on `spec에 없음:` a breakage that comes from a part `1-spec.md` puts where the design does not draw it, which you then ask the user. When a drawing stays broken, the hook stops the loop: tell the user what is still broken.
- The sketcher's answer lists the anchors, `#<id>` per screen. When a question is about a region of a screen, cite its anchor, for example `1-mockup.html#order0101`, and point at what is there instead of describing it in code terms. When the run draws no picture (see above: a wording fix, a one-line bug) or an agent failed, name the screen, the region and the label in words.
- The picture never blocks the spec. If an agent fails or answers `not drawn`, go on, and tell the user what is missing.
- Do not write `1-mockup.html`, `agent/asis.html` or `agent/tobe.html` yourself. The hook does not refuse it, but advance then tells the user the picture is older than `1-spec.md`.
- `1-spec.md` stays the spec. The hook checks only `1-spec.md`, build designs from it, and `qa` checks only the completion line. A picture adds no requirement: if the target shows something that must hold when the work is done, say it in the completion line.

### The user's comments

While the run is in spec, the user can pin comments on the to-be in the frame, each on an element or on a whole screen. The hook hands the ones they saved to you with their next message, in a block that lists each one's number, screen, element and words, and for one they reopened, your last note on it. For each comment handed over:

1. When its meaning is unclear, or it can be read two ways, ask the user in the chat before you write anything.
2. Write it into `1-spec.md` at once, as you would an answer. A requirement it adds, changes, puts off or leaves out becomes a line of `## 요구사항` ending with the element the comment is on: `포함`, `변경: <what instead> (사용자, YYYY-MM-DD)`, `보류 (사용자, YYYY-MM-DD: <why>)` or `제외 (사용자, YYYY-MM-DD: <why>)`; anything else, rewrite the part of `1-spec.md` it is about.
3. Spawn `rein:sketcher` again as after an answer (see Visuals), once for all the comments of one message.
4. Mark it with `mcp__rein__comment`: `status: "done"` and a one-line `note` on what changed, or `status: "declined"` and a one-line `note` on why not (it contradicts what the user settled before, say). The user reads the note on the comment's card. When you are unsure whether to decline, ask the user first.

A comment the user reopens comes again with their next message; handle it the same way.

## Decision tree (`## 결정 트리`)

The user's decisions often rest on one another: whether a limit on rows matters depends on whether the export takes the current page or the whole search result. A question asked before the decision it rests on gets an answer built on a guess, and the answer is thrown away later. `## 결정 트리` lists the user's decisions with what each rests on, so that you ask only those whose ground is settled.

- Write it with the first `1-spec.md`, one line per decision the user has to make: each `[?]` of any section (`## 범위` and `## 요구사항` too), and later each gap a grade names. A fact the code fills never goes in it. The questions on the premise and on the results come first, outside the tree. With nothing to ask, leave the section out.
- One line per decision: `- Q<n> <the decision> — 선행: <the Q numbers it rests on, or 없음> — 위치: <the section its answer goes in> — <status>`. Number the lines in the order you add them. A number never changes; it never starts with `D`.
- The status is one of:
  - `열림`: not answered yet.
  - `결정: <the answer> (사용자, YYYY-MM-DD)`.
  - `정리됨: <why>`: an answer made it unneeded.
  - `미룸 (사용자, YYYY-MM-DD)`: the user left it open.
- Keep a closed line: change its status, never delete it.
- The tree only records. Write each answer into the section `위치:` names, as before (the `[?]` there settled). The grader does not score the tree, and build designs from the other sections.
- **The frontier** is the set of `열림` lines whose every `선행` line is `결정`. Ask only from it, the line on the weakest dimension of the last grade first.
- After each answer, update the tree before the next question: mark the line answered, mark `정리됨` each line the answer made unneeded, add each decision the answer opened with its `선행`, then take the frontier again.
- When a line becomes `정리됨`, look at each line that rests on it: mark it `정리됨` too, or, when it still needs an answer, take the number out of its `선행` (`없음` when none is left). Otherwise it never reaches the frontier.
- When the user leaves a question open, mark its line `미룸`, and with it every `열림` line that rests on it, directly or through other lines. Write the question under `## 미해결 질문` as well.
- When the user points out a dependence the tree missed, fix that line's `선행`, and set back to `열림` the lines answered before the decision they rest on.

## Grading and questions

A grader that sees only `1-spec.md` scores it, and you close its gaps from the frontier, up to three questions at a time. The hook keeps the pace. Start once `1-spec.md` is written and, when a screen changes, its first picture is drawn (see Visuals).

1. Spawn the `rein:grader` agent. The hook writes its task and drops your prompt, so a short one does. It runs in the foreground, reads only `1-spec.md` and writes `grade.md`. Its answer is the hook's summary: the ambiguity, each dimension's score, and what to do next. `mcp__rein__status` shows the same.
   - The dimensions: 문제, 완료 판정 and 경계 조건, which the user decides; 현행 동작 and 영향 범위, which are facts. Each `유형` weighs them its own way, and the grader scores each against anchors for 0.2, 0.6 and 1.0 written for that `유형`.
   - Ambiguity = 1 − Σ(score × weight). It passes at 0.25 or less, unless a hard gate holds: a `## 범위` that is missing, lacks a row of the template, or has a row neither `대상` nor `제외`.
   - The grader cannot be spawned again until `1-spec.md` changes.
2. If the grade passes and `## 결정 트리` has no `열림` line, go to End. A line still `열림` is asked from the frontier, as in step 3, even when the grade passes (tell the user, as step 3 says): advance refuses while one is left, until the user decides it or puts it off (`미룸`).
3. Otherwise do what the summary says:
   - A fact with a gap (현행 동작, 영향 범위): find it where it lives and fill it in; never ask the user to decide a fact. What this system does is in the code. What an outside service can do (a payment or delivery API, say) is in its official documents, not in how this code calls it. How many and which rows a change reaches is in the data: query it, or, when no tool here reaches that DB, give the user the query and ask them to run it, before you ask a decision that rests on it.
   - Add the gap of the weakest dimension the summary names to `## 결정 트리`, with the decisions it rests on, unless a line holds it already. Then ask the user the frontier lines, up to three in one `AskUserQuestion` call, the weakest dimension first (see Decision tree).
   - Open the question with one line on which requirement it comes from, so the user sees why it is asked: the planning document's or the request's own words in 「…」 with where they stand (`p.3`, `기획서 둘째 줄`), or, when no requirement says it, `기획서에 없음:` and the one thing that makes it a decision (a state the document does not draw, a part of the system it does not name). When those words already answer the question, recommend that reading and quote them in the option's description. Leave the grade out of the question (scores, the ambiguity, how many decisions are left): it does not help the user choose.
   - Put the option you recommend first, with `(추천)` at the end of its label, and word the question so that choosing it is a plain yes: the user never has to say no to something first to take it. Recommend only what the code, the planning document or another screen's precedent supports, and say which in the option's description. When nothing supports one option over the others, recommend none.
   - When the planning document says two things about one requirement (its text and a note on its picture, the body and a Q&A answer), each option quotes the words of its source with the page: `「…」 (p.12 본문)`.
   - These rules hold for every question of this stage, the premise and results questions too. Write the question for someone who knows the screens, not the code. Its first sentence says how it works now and what would change, in the words the screen shows; when it says something is missing, has no rows, or an outside service cannot do it, it says where you looked (the branches, the DB and schema, the service's documents), so the user can tell a search from a fact; leave out column, table and class names. A word the screen does not show (a status code such as `01`, a term from the code or the data), and a term of the business the user may not know even when the screen shows it (an accounting or legal term, say), gets its meaning in the same sentence, with a small example in numbers. Break the question into lines: for a question about a screen, `1-mockup.html#<id>` of the screen and the element whose yellow pin it is (draw it first, see Visuals, when the screen is not drawn yet); how it works now; a blank line; each option or item on its own line (①②③); a blank line; then the one sentence you ask.
   - When the user can choose only after learning something they have not been told (records whose two values disagree, options that give different numbers or rows), do not pack it into a question window. Explain it in text first: how such a case comes about on the screen, how common it is, whether the ordinary cases come out the same under every option, and a small table of what each option does to one or two real records. Then give the option you recommend and why, and end with the one question, as text in the same reply. Ask it alone and stop the turn.
   - When the question settles how a screen behaves in a state the planning document does not draw (no data for the period, a failed lookup, a missing value), first find how other screens of the same app show that state, in the same menu first. Offer those as the options, each with its `path:line`. If the user picks a way no screen uses, say so on the spec line: `(선례 없음)`.
   - Write the answer into `1-spec.md` at once, and update `## 결정 트리`, before the next question.
   - The user may answer with a question of their own instead: what a word or an option means, how it works today, whether the planning document says so, how another screen does it, or a request to explain it more simply. That is not an answer, even when it leans one way ("X만 빼면 되는 거 아니야?"). Do not write it into `1-spec.md` as a decision, and do not move on to another gap. Investigate if it needs the code or the data, then answer it in text, in the screen's words. End with your question again, reworded with what you just explained, as text in the same reply, not through `AskUserQuestion`: a question window would cover the answer they asked for. Then stop the turn. Their next message answers it; write that into `1-spec.md`. When they ask for simpler words, keep to them for every question after, not only this one.
   - Once the user has closed 3 lines of `## 결정 트리` since the last grade (`결정` or `미룸`; a line made `정리됨` does not count), spawn the grader again. The hook refuses the next question until a grade comes in. Follow-up questions on a line still being discussed close nothing, and the premise and results questions outside the tree are not counted.
   - If the summary says the last three grades barely moved, the questions are going in circles. Ask from another angle, one of these, each at most once per run:
     - **The opposite**: question the assumption under the gap. "If this condition did not hold, would the answer change?" It shows whether the condition is a real requirement or a habit.
     - **The smallest version**: ask what the smallest result is that would still be worth having. When the user narrows the request, rewrite the completion line to match; whatever they leave for later goes to `## 미해결 질문` only when they say so.
     - **The core**: when the words for the thing keep shifting between answers (a screen, a list and a report for the same thing), ask which one screen, value or record the request is about, before any detail.
4. If the user says it is enough (`충분`, or the like), move each gap still open to `## 미해결 질문`, mark each `열림` line of `## 결정 트리` `미룸`, then go to End. Show them the ambiguity left, as advance gives it, when the run stops for their approval.

## Moving the run

`mcp__rein__goto` moves the run to any stage, on your judgment or the user's: back to `build` to fix the code or the design, `spec` when the requirement itself must change, on to `land` to accept the evidence as it is, `qa-integration` to run the integration entry again. The hook sets the stage up as entering it would and says what to do next; pass the user's words in `said` when they asked for it. The commit in land still needs the user's approval.

## Stopping the run

If the user wants to stop, put aside or abandon the run, at any point, call `mcp__rein__park` with their reason. Call it first without `answer`: it changes nothing and says what it takes: `보류` (resume later), `폐기` (drop it), `완료 (Rein 밖에서 반영함)` (the change already went in outside Rein, by the user's own commits) or `계속 진행`. Decide with the user, then call `mcp__rein__park` again with the same reason, `answer` set to that label and the user's own words in `said`. Repository files and the staging stay as they are.

## Do not

- Propose or design a solution unless the user asks you to. That is build's job.
- Split scope into "in / out" lists. Three exceptions: the rows of `## 범위`, one per part of the system, the `보류` and `제외` lines of `## 요구사항`, the user's own decisions about a requirement, and the `제외` lines of the results in `## 문제`, the user's own decisions about the request.
- Turn the completion check into a list of acceptance criteria. It is one line, even when it names edge cases.
- Edit source code unless the user asks you to. The worker writes it in build.

Keep this stage light. Investigate first, then write the problem and the completion check on top of what you found.

## End

**Human approval is required**. The run stops once `1-spec.md` is ready, and the user approves it by typing `/rein:build`: the `rein:build` skill passes their answer to `mcp__rein__advance`. It is the only approval before the code is written: build designs and writes the change with no one asked, and the reviewer holds it to this spec. You do not ask for the approval, and you never pass `승인` yourself; the hook cannot tell. (`mcp__rein__goto` can move the run past spec without it; use it only when the user asks for that.) The one exception is an autopilot run (`/rein:autopilot`, status shows `autopilot: on`): when advance's result in step 3 says `autopilot run`, pass `승인` with `said` set to `autopilot` as it says, tell the user in one line, and go on with the skill the result names instead of steps 4 and 5.

1. Make sure the reference is filled in (see above). With a planning document, spawn `rein:collator` again if `1-spec.md` changed since it last ran (see Planning document).
2. Make sure the last grade is of `1-spec.md` as it is now. If you changed it after the grade, spawn `rein:grader` again; advance refuses otherwise. If the change gets a picture and `1-spec.md` changed since the last drawing, draw it again now, in the foreground (see Visuals).
3. Call `mcp__rein__advance` without `answer`. The hook first checks that `1-spec.md` has a line under `## 완료 판정`, a filled `참조:` in the front matter and a `## 영향 범위` section with at least one `- <path> — ...` line or `없음`; if one is missing it refuses, so add it and call again. While a comment of the user on `1-mockup.html` is not marked, it refuses too, handing over the ones they saved since their last message: handle them (see The user's comments), grade again and call again. When the drawing was not compared with its planning-document picture yet, it refuses too and says what to spawn: do it, then call again (see Visuals). Then it answers that the run waits for the user, with what it knows: the ambiguity, `1-mockup.html` if there is one, with a warning when it is older than `1-spec.md`, the lines of `## 미해결 질문` if any, and, when the run came back to spec, what changed since the user approved it. If `1-mockup.html` is older, spawn `rein:sketcher` in the foreground and call advance again; if that fails, keep the warning for the user.
4. Tell the user in a few lines what the spec says, with the absolute path of `1-spec.md`, and of `1-mockup.html` if there is one, and everything step 3 gave. List apart, under `문서와 다르게 정한 것`, each `변경` line of `## 요구사항`: the document's own words beside what the user chose, and say that approving takes these too. Tell them how to go on: they type `/rein:build` to approve it, here or in a new session (`/rein:build <slug>` there, the slug being this run's runId); or they tell you what to change; when the grade does not pass, they may also want more questions. Then stop.
5. When the user tells you what to change, revise `1-spec.md` as they said, grade it again and come back to step 3. When they want more questions, go back to Grading and questions.

---
name: sample
description: 실행 중인 서비스 앱을 ego 브라우저로 열어, 그 앱의 실제 CSS를 목업용 스타일 키트로 뜨고(폰트 서브셋·아이콘 포함), 화면이 iframe 안에서 열리는 앱이면 화면을 감싸는 틀(셸)도 떠서, 도메인 카탈로그의 knowledge/<domain>/samples/에 두고 허브로 보낸다. rein:as-is가 1-mockup.html을 실제 화면과 같은 모양으로 그릴 때 쓰는 샘플이다. 사용자가 /rein:sample을 입력했을 때 사용. 서비스의 CSS가 바뀌어 다시 뜰 때도 같다.
disable-model-invocation: true
---

# sample

A sample is what `rein:as-is` borrows to draw a screen in the service's own look: the app's real CSS, captured from the running app, every selector under `.canvas` (the **kit**, `<app>.css`), and for an app whose screens open inside an iframe, the page around that iframe with the iframe emptied into a slot (the **shell**, `<app>-shell.html`). The as-is draws only the screen's body from the code, with the code's real class names, and the kit's CSS applies to them as in the app.

The kit holds the sheets every captured screen loads. A sheet only one screen loads stays out: the as-is reads it from the repository. A component library that injects its CSS per component shown (CSS-in-JS) adds only the components the captured screens showed, so capture screens that show the common parts.

## 1. The app and the domain

1. Find the configs: `.rein/config.json` at the session root and in the repositories under it (`Glob` `**/.rein/config.json`, leaving out `.claude/worktrees`). Each `e2e.apps.<app>` is an app; entries with the same `url` are one app. With none, tell the user that a sample needs an app in `e2e.apps` and that `/rein:setup` sets it; stop.
2. Ask with `AskUserQuestion` which app, unless there is one. Note the repositories whose config names it: the SCHEMA's `코드 위치`.
3. The domain: the folders of `~/.rein/<project>/knowledge/` (`<project>` as `/rein:setup` names it: the session root's folder name, or the main repository's for a linked worktree). One: that one. Several: ask. None: tell the user to take a domain with `/rein:setup` first; stop.
4. Before anything opens, make sure the server at the app's `url` runs the main branch's code: the kit copies the look that server shows now, so a branch or a run's worktree on it would put a look not yet released into the sample. Ask with `AskUserQuestion`, in plain words, the url filled in: 「샘플은 `<url>`에 떠 있는 화면 모양을 그대로 베낍니다. 이 서버가 메인 브랜치 코드로 떠 있어야 지금 실제 화면과 같은 샘플이 됩니다. 지금 메인 코드로 떠 있나요?」, with `예, 메인 코드예요` and `아니요`. On `아니요`, tell the user to start the server on the main branch's code and run `/rein:sample` again; stop.

## 2. Tools

- `python -c "import fontTools, brotli"`. When it fails, ask with `AskUserQuestion` whether to install them with `python -m pip install --user fonttools brotli`; without them, stop.
- Run `ego-browser skill` and follow its guide for every browser step. Rounds are files: write each round whole as `<work>/round-NN.mjs` with `Write` and run it with `ego-browser nodejs < <work>/round-NN.mjs`.
- The work folder `<work>` is `~/.rein/.sample/<app>/` (a dot folder: the hub never syncs it). Empty it first (`rm -rf` that folder only).
- Each round starts with `const kit = await import("file:///<plugin root>/skills/sample/kit.mjs")`, the plugin root being `${CLAUDE_PLUGIN_ROOT}` with forward slashes, and calls `await kit.prepare(page, viewport)` before anything else on the page: each round is a new browser session, which forgets the last one's.

## 3. Capture

1. The first round opens a new task space in the ego profile `e2e.apps.<app>.profile` names (`profiles()` gives its id), and opens the app's `url`. `viewport` is the screen size the app's `note` names (a phone WebView: `{ width: 390, height: 844, mobile: true }` or what the note says); `null` for a desktop app. `prepare` turns `alert` and `confirm` into no-ops for the loads that follow, so a message box never stops a screen; one already open stops the round: `page.acceptDialog()` it.
2. Log in as the app's `login` and `note` say, as an e2e check does. A login you cannot pass (a second factor, a captcha): `handOff()`, tell the user what to do, and go on in the same space when they say so.
3. Ask the user which screens to capture: two or three ordinary screens the app shows often (a list with a search area, a form), opened from the menu as a person opens them. Never press a button that saves, sends or deletes. A screen the account may not open shows a message box (now silent) and stays blank: take another screen or account.
4. On each screen, once it has loaded (wait for its content, then about a second): `console.log(await kit.capture(page, "<work>/captures.json"))`, and take a screenshot to `<work>/real-<n>.png`. `capture` answers the screen's URL, the content frame's URL when the screen sits in one (`null` for a single-document app), and the sheets it could not read (`blocked`: a sheet from another origin; tell the user, the kit lacks it).

## 4. Build

1. A round: `console.log(await kit.build(page, "<work>/captures.json", "<work>"))`. It writes `kit-raw.css`, `assets/`, `meta.json`, and `shell.html` when the screens sat in a content frame (the shell is the first capture's page). Its answer: the rules, `sheets` (in the kit), `specific` (sheets some screen loaded but not every one: they stay out of the kit) and `failed` (assets it could not fetch).
2. `python "${CLAUDE_PLUGIN_ROOT}/skills/sample/finish.py" "<work>" "<work>/kit.css"`, with a Bash timeout of 600000: subsetting a large Korean font takes minutes. Its last line is JSON: the fonts with their sizes, the images, `dropped` (fonts it found no file for, images over 40 KB) and `kit_bytes`.
3. With a shell: a round `console.log(await kit.preview(page, "<work>", "<work>/kit.css"))`, then `Read` `preview.png` and the first `real-<n>.png`. The shell's menus and panels should sit where the real page has them, the content area blank. A blank or broken shell is a fault of the capture: tell the user what differs and stop before step 5. Then take out of `shell.html` what only a development server shows (a badge naming the server, the database or the account's number, an environment strip): it is not on the real screen and may carry an account's values. Delete that element and only it, show the user what you deleted, and run the preview again. The user's name and the menus stay: they are part of how the screen looks.
4. End the browser work with `finish({ keep: [] })`.

## 5. Into the catalog

Into `~/.rein/<project>/knowledge/<domain>/samples/`:

- `<work>/kit.css` as `<app>.css`, and with a shell `<work>/shell.html` as `<app>-shell.html` (`cp`). An earlier sample of the app is replaced; a shell no longer captured is removed.
- `SCHEMA.md`, written whole each time, one row per app, keeping the other apps' rows:

```markdown
---
description: 앱별 목업 샘플 — 실제 CSS 키트(<app>.css)와 셸(<app>-shell.html). rein:as-is가 화면의 앱 것을 가져다 1-mockup.html을 그린다
---
# 목업 샘플

| 앱 | 키트 | 셸 | 코드 위치 | 화면 크기 | 뜬 날 | 뜬 화면 |
|---|---|---|---|---|---|---|
| <app> | <app>.css | <app>-shell.html 또는 - | <repositories, from the session root> | <width>×<height> | <YYYY-MM-DD> | <the captured URLs' paths> |

## <app>

- 키트에 없는 화면 전용 시트: <build's specific, or 없음>
- 빠진 것: <finish's dropped and build's failed, or 없음>
```

Then send it with `node "${CLAUDE_PLUGIN_ROOT}/frame/sync.js" catalog push`; its last line is JSON. An `error` (no hub, or it does not answer) leaves the files here: the next session start sends them.

Tell the user, in a few lines: the app, the screens captured, the kit's size, the shell or none, what stayed out (specific sheets, dropped, failed, blocked), and the folder.

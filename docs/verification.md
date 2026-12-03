# 검증 — 하네스가 제대로 돌았는가

훅은 조용히 실패합니다. 환경변수가 빠졌거나 Mod가 로드되지 않으면 아무것도 막지 않고,
run은 잘 끝난 것처럼 보입니다. `D47`(run이 없으면 막지 않음) 때문에 "run이 없어서 안
막음"과 "훅이 죽어서 안 막음"이 겉으로 같습니다. 트랜스크립트에는 거부 사유만 남고,
통과시킨 호출·종료 판정의 조건별 결과·단계 전이는 어디에도 남지 않습니다.

이 문서는 **다른 세션에서 돈 run을 이 세션에서 읽고 정상인지 판정하는 방법**을
적습니다. 훅을 고칠 때마다, 실사용 run마다 씁니다.

```mermaid
sequenceDiagram
    autonumber
    participant V as 검증 세션
    participant W as 실제 저장소의<br/>git worktree
    participant H as 다른 세션<br/>(headless 또는 사람)
    participant T as ~/.rein/&lt;project&gt;/&lt;runId&gt;/<br/>agent/trace.jsonl

    V->>W: worktree 생성 (버리는 브랜치)
    V->>H: claude -p --output-format stream-json
    H->>T: 훅이 결정마다 한 줄 (D104)
    H-->>V: stream-json
    V->>T: 읽고 설계와 대조 (D106)
    V->>W: worktree 제거
```

## 확정

| 항목 | 값 |
|---|---|
| 기록 | 훅이 모든 결정을 run 폴더의 `agent/trace.jsonl`에 한 줄씩 (`D104`). 폴더는 `~/.rein/<project>/<state>/<runId>/`이고 상태를 따라 옮겨 감 — 진행 중이면 `active/`, 끝나면 `complete/`, 멈추면 `defer/`·`drop/` (`D144`) |
| 생존 신호 | run 시작 때의 `load` 줄. `/rein:spec`을 돌렸는데 없으면 훅이 안 돈 것 (`D104`) |
| 구동 | headless가 기본 — 검증 세션이 `claude -p`로 띄움. 사람 게이트·UI만 사람이 돌림 (`D105`) |
| 판정 | 검증 세션이 trace를 읽고 설계와 대조. 차단은 일부러 어기는 입력으로 확인. 반복되는 확인만 나중에 스크립트로 (`D106`) |
| 시험 장소 | 실제 저장소의 `git worktree`. 끝나면 제거 (`D108`) |
| 기록 실패 | 경고만. run은 계속 (`D109`) |

## trace

훅이 `$.fs`로 씁니다. 에이전트의 `Write`가 아니므로 Claude Code의 권한 확인을 거치지
않습니다. 작업 디렉터리 밖인 `~/.rein/`에도 확인 없이 씁니다 (`U59` 실측).

| `ev` | 언제 | 담는 것 |
|---|---|---|
| `load` | run 시작 | 훅 버전, 세션 ID, `CLAUDE_CODE_ENABLE_FUNCTION_HOOKS` 값, run이 고정한 룰(`rules`: 이름·해시·`paths`). autopilot run이면 `autopilot: true` |
| `tool` | `tool.call`마다 | 단계, 도구, 경로 또는 명령, `allow`·`deny`, 근거 규칙(`D46`·`D64`·`D94`·`D99` 등). `Write`·`Edit`·`NotebookEdit`의 파일 내용은 `{length, sha256}`만 |
| `exit` | 종료 판정마다 | 단계, `pass`(참·거짓), 이유가 있으면 `rule`·`reason`. `review`가 `pass: false`면 뒤따르는 `stage` 줄이 `build`로 되돌림 (`D116`), 숨은 상한에 닿으면 대신 `halt` 줄(`failure-route`). 나눈 review는 묶음마다 `group`. `qa-integration`의 `pass: false`는 run이 그 단계에 머문 것. `build`의 `pass`에는 `files`·`repos`·`writes`, 워크트리를 새로 만들었으면 `worktrees`. build 이전 run의 trace에는 `plan`·`dev`의 `exit`과 `plan→dev` 전이가 남아 있음 |
| `stage` | 전이 | `from`, `to`. 되돌림(`D55`·`D116`)이면 사유. `mcp__rein__goto`로 옮겼으면 `tool`과 `said` |
| `request` | 프레임에서 쓴 요청으로 run을 열 때 | 요청 번호(`id`). 요청을 run 폴더로 옮기지 못했으면 `error` |
| `capture` | 훅이 값을 붙잡을 때 | 러너의 aside 호출에서 세션 ID와 `판정:` 줄, 쓴 시간, 상한을 넘겨 멈춘 세션, ego driver의 라운드(`round`, `outcome`, `timedOut`)와 시간을 넘겨 닫은 항목(`over`), `D95`의 `HEAD`와 `land` 저장소 집합(`D129`) |
| `result` | 러너의 결과 파일이나 ego judge의 `judge.md`를 받을 때 | 항목, 판정, 항목 폴더의 스크린샷(`shots`, `D177`). ego judge가 `데이터 없음`으로 판정했으면 `noData: true` |
| `error` | 훅 자체의 예외 | 어느 훅, 메시지. land에서 워크트리 커밋이나 메인 저장소로 가져오기(`cherry-pick`)가 실패해도 `repo`와 함께 |
| `write` | `build` 중 소스 쓰기를 기록할 때 | 경로. 쓰기가 안 들어가 기록을 되돌리면 `dropped` (`D49` ③) |
| `spawn` | Rein 에이전트를 띄울 때 | 단계, 에이전트 종류, 기록한 `agentId` (`D116`, `D123`, `D130`, `D175`). 나눈 review의 reviewer는 `group`, 통합 qa는 항목(`check`). worker 띄우기를 막았으면 `decision: deny`와 이유 |
| `groups` | splitter의 `review-groups.md`가 들어올 때 | 묶음마다 제목과 파일 수 |
| `deviations` | build에서 `agent/deviations.md`가 형식대로 들어올 때 | 단계, worker가 썼으면 `agentId`. 이 줄 뒤에야 `advance`가 build를 review로 옮김. build 이전 run의 trace에는 중재 판정 `deviation` 줄이 남아 있음 |
| `grade` | 채점이 들어올 때 | 훅이 낸 모호도, 그때까지의 질문 수, 차원마다 점수·깎임·빈칸, `agentId` (`D175`) |
| `as-is` | `rein:as-is`의 `agent/asis.html`이 들어올 때 | `agentId`, 그 파일이 그린 화면 `id` 목록. 띄울 때의 `spawn` 줄에는 이번에 그릴 화면(`screens`) |
| `sketch` | sketcher의 `agent/tobe.html`을 as-is와 합쳐 `1-mockup.html`을 쓸 때 | `agentId`. 합치지 못하면 대신 `sketch-join`과 이유(`problem`: 표식 없는 `.compare`, as-is에 없는 `id`) |
| `ask` | `spec`에서 메인 세션의 질문이 답을 받을 때 | 지금까지의 질문 수 (`D175`). 거부된 질문은 `tool` `deny` 줄에 `rule: D175` |
| `rerun` | 훅이 `advance`에서 `qa` 명령을 돌린 뒤 — 첫 실행 포함 | 저장소·명령·exit code (`D56`, `D153`). 묻지 않고 돌렸으면 `rule: D153`, 실패 뒤 사람에게 물어 돌렸으면 `rule: D143`과 답. 명령이 config를 고쳤으면 `configRewritten` (`D120`) |
| `precheck` | 훅이 review의 `advance`에서 config의 `precheck` 명령을 돌린 뒤 | 저장소·명령·exit code. 실패면 뒤따르는 `stage` 줄(`to: build`)이나 상한에 닿은 `halt` 줄 |
| `release` | 멈춘 run을 사람이 풀 때 | 단계, 멈춘 이유, 답 (`D132`, `D141`) |
| `halt` | 훅이 run을 멈출 때 | 단계, `halt`(`rule`과 이유). `rule`은 e2e가 설정됐는데 aside를 못 씀(`D141`), ego를 못 씀(`ego-unavailable`·`ego-profile-missing`), 실패가 숨은 상한에 닿음(`failure-route`), 완료 확인 실패(`completion-failed`), 배치 확인 칸이 빔(`layout-unchecked`) 등 |
| `park` | 사람이 `park` 질문에 `보류`·`폐기`로 답할 때 | 단계, 답, 에이전트가 전한 이유, 옮겨 간 `state`. `defer/`·`drop/`의 새 위치에 씀 (`D146`) |
| `resume` | 사람이 이어받기를 확인할 때 | 단계, 이전 상태(`defer`·`active`), 새 세션 ID, 훅 버전, 답 (`D147`). 보류된 동안 `1-spec.md`·설계 노트·build가 봉인한 파일이 바뀌었으면 뒤따르는 `drift` 줄. 폴더 없이 이어받았으면 `folder: missing`. 허브에서 다른 PC의 run을 이어받으면 `from: hub`와 `pc`, 이 PC에 코드가 없어 단계 처음으로 돌아갔으면 `rule: D222`와 `to`, 새로 만든 워크트리는 `worktrees` |
| `migrate` | 이전 배치의 run을 옮길 때 | 옛 키, 옮겨 간 `state`, 세션 ID (`D149`) |
| `freeze` | 사람의 답으로 config 해시를 새로 박을 때 | 단계, 저장소마다 해시 (`D120`, `D132`) |
| `answer` | `advance`가 답을 받을 때 | 단계, 답, 사용자가 한 말(`said`) |
| `drift` | 판정의 바탕(승인된 `1-spec.md`, 통과한 설계 노트, build가 봉인한 파일)이 바뀐 것을 처음 알릴 때 | 단계, 메인 세션에 알린 줄(`told`). run은 옮기지 않음 — 되돌릴지는 메인 세션이 `goto`로 정함 |
| `impact` | qa가 통과했는데 전에 통과한 e2e 항목의 바탕 파일이 바뀌었을 때 | 다시 볼지 판정할 항목(`doubt`). `rein:impact`의 판정이 들어오면 `verdicts` |
| `e2e` | 통합 qa를 기다리는 run에 사람이 실행 방법을 답할 때 | 단계, 답. 손으로 확인했으면 `path: manual` |
| `handoff` | ego 항목이 사람에게 넘긴 일에 사람이 답할 때 | 단계, 항목, 답 |
| `ego` | run이 통합 qa를 떠나며 ego 공간을 닫을 때 | 닫은 결과(`closed`), 떠난 단계 |
| `reap` | 끝난 러너·judge가 잡고 있던 항목을 훅이 풀 때 | 단계, 항목, 러너와 judge |
| `commit` | land가 워크트리에서 커밋할 때 | 워크트리, 커밋, 파일 |
| `land` | land가 그 커밋을 메인 저장소로 가져올 때 | 저장소, 브랜치(`into`), 커밋 |
| `sketch-check` | 기획서 그림에서 그린 to-be를 그림과 비교하려고 렌더링할 때 | 화면 `id`, `state`(`pending`, 못 그렸으면 `unrendered`와 `why`) |
| `sketch-verdict` | spec의 layout verifier 판정이 들어올 때 | `agentId`, `state`(`match`·`differ`·`given-up`), 연달아 다른 횟수(`fails`), 다른 화면(`differ`) |
| `comments-sent` | `1-mockup.html`의 코멘트 초안을 메인 세션에 넘길 때 | 경로(`via`: `prompt`·`advance`), 코멘트 번호 |
| `comment` | `mcp__rein__comment`가 코멘트를 표시할 때 | 번호, `done`·`declined`, 한 줄 |
| `lost` | 다른 PC가 가진 run을 이 PC가 놓을 때 | 그 PC, 이 PC의 사본을 옮긴 `.lost/` 폴더(`to`) (`D220`) |

`D120`의 추가 줄 — spec 승인 질문이 커밋본과 다른 config를 보이면 그 `tool` 줄의 `rule`이 `D120`. 통합 `qa`가 `land` 직전에 config 변경을 찾으면 `exit`에 `rule: D120`과 `configRewritten`. 훅이 `qa` 명령을 돌리는 동안 config가 바뀌면 `halt` 줄(`failure-route`)에 `rule: D120`.

완료(`D148`)의 `stage` 줄(`to: null`)은 `state: complete`와 함께 `complete/`에 씁니다. 폴더를 못 옮기면 `error`에 `move`와 사유가 남습니다 (`D144`). 사람 질문(`D112`·`D122`·`D133`·`D146`)이 거부로 끝나면 `tool` `deny` 줄에 `answer`나
실패 사유가 붙습니다.

```
{"t":"..","ev":"load","ver":"0.1.0","session":"abc","hooksEnv":"1","rules":[]}
{"t":"..","ev":"tool","stage":"spec","tool":"Write","agentId":"a1","path":"src/a.ts","decision":"deny","rule":"D175"}
{"t":"..","ev":"exit","stage":"build","pass":true,"files":["E:/proj/src/a.ts"],"repos":["E:/proj"],"writes":["E:/proj/src/a.ts"]}
{"t":"..","ev":"stage","from":"build","to":"review"}
```

`allow`도 적습니다. "막았어야 하는데 통과시킨" 고장은 `allow` 줄이 있어야 보입니다.

대화 전문은 trace에 적지 않습니다. `load` 줄의 세션 ID로 `~/.claude/projects/*/<세션ID>.jsonl`에서 찾습니다.

run 밖의 호출은 적지 않습니다. `D47`대로 하네스가 관여하지 않는 구간입니다.

**크기.** `$.fs`는 읽기·쓰기 4 MiB 제한이고 덧붙이기(append)가 없습니다 (`U59` 실측).
훅이 줄마다 파일 전체를 읽고 다시 쓰고, 동시에 오는 훅은 모듈 안의 큐로 줄 세웁니다.
그래서 한 줄을 더하면 3 MiB를 넘을 때 그 줄부터 `trace-2.jsonl`에 쓰고, 그다음은 `trace-3.jsonl`… 순서입니다.
파일 내용을 담는 도구 입력은 길이와 해시만 남깁니다. 0.39.1까지는 `Write` 내용을 통째로 적어 큰 run의 trace가
4 MiB에 닿고 그 뒤 기록이 모두 빠졌습니다 (2026-11-03, 바뀐 파일이 많은 run).

**쓰기가 실패하면** (`D109`) run을 멈추지 않습니다. `$.ui.toast`로 경고를 띄우고(`D198`)
`$.store`에 "trace 끊김"을 표시합니다. 검증 세션은 그 run을 불완전한 기록으로
취급합니다. 기록 문제로 사람의 작업을 멈추지 않기 위해서입니다. 표시는 run 기록의
`traceBroken`(처음 실패한 때와 사유)이고 `mcp__rein__status`가 보여 줍니다. toast는 세션마다
run당 한 번입니다 — 4 MiB에 닿으면 그 뒤의 쓰기가 전부 실패하기 때문입니다.

## 누가 돌리는가

| | headless | 사람 세션 |
|---|---|---|
| 누가 띄우나 | 검증 세션이 `claude -p --output-format stream-json --verbose --permission-mode <모드> --plugin-dir <개발 클론>` | 사람이 평소처럼 |
| 확인하는 것 | 차단, 전이, 종료 판정, 권한 | `D39` 승인, 프레임 페이지의 진행 상황 |
| 검증 세션이 읽는 것 | trace + stream-json | trace + 트랜스크립트(`~/.claude/projects/.../<세션 ID>.jsonl`) |

**진행 상황은 프레임 페이지에서 봅니다.** run이 열려 있는 동안(열 때와 이어갈 때부터 active를
떠날 때까지) 훅이 모든 세션에서 run 폴더의 `agent/frame.json`에 run의 단계, 상태(`run`·`ask`·`halt`),
보여 줄 것을 씁니다. 로컬 프레임 서버(`frame/server.js`)가 그것을 읽어 페이지에 그립니다. 훅은
run을 열 때, 이어갈 때, 단계가 바뀔 때 `node frame/server.js ensure`로 서버가 떠 있게 합니다.
run을 열거나 이어갈 때는 서버가 이미 떠 있어도 메인 세션에 URL을 알리고, 단계가 바뀔 때는 새로
띄웠을 때만 알립니다. 무엇을 보여 줄지(`hooks/lib/pane.ts`의 `frameStatus`)와
언제 쓰고 서버를 부르는지는 `claude plugin test`가 단언합니다. 실제 모습은 사람이 브라우저에서 봅니다.

프레임 페이지가 무엇을 보여 주는지는 [overview.md](./overview.md#프레임)에 있습니다.

`--plugin-dir`은 [distribution.md](./distribution.md)의 개발 루프 그대로입니다. 설치본을
거치지 않으므로 `version`을 올릴 필요가 없습니다.

headless에는 권한 확인 창이 없습니다. 확인이 필요한 호출은 거부되어 stream-json에
찍힙니다. `U56`처럼 "확인 창이 뜨는가"를 묻는 항목은 이 거부로 드러납니다.

**권한 모드를 명시합니다.** 사용자 설정의 기본 모드가 `bypassPermissions`면 headless run도
그 모드로 돌아 권한 문제가 안 보입니다. 첫 탐침에서 실제로 그랬습니다.

- 권한 확인이 뜨는지 볼 때(`U56`) — `--permission-mode default`
- 차단을 볼 때(`D46`) — `--permission-mode acceptEdits`. `default`면 작업 디렉터리 안의
  쓰기도 권한 계층이 먼저 거부해, 거부가 Rein의 것인지 구분이 안 됨

`AskUserQuestion`이 끼는 구간은 headless로 못 넘습니다. 시험용 자동 승인 같은 우회는
두지 않습니다 — 게이트를 우회하는 코드가 제품에 들어가게 됩니다.

spec 승인(`D112`)은 사람이 `/rein:build`를 입력하는 것입니다. 스킬은 그때 `advance`를
부르지 않고 멈추므로, run이 `spec`에 머문 것이 headless 한 번에서 볼 수 있는 몫입니다.
다음 `claude -p "/rein:build <slug>"`가 새 세션에서 그 run을 이어받아 승인합니다. 답에 따른 갈래는 `claude plugin test`로 봅니다 —
`tests/`의 시험이 `advance`·`park`·`resume`에 `answer`를 넣어 부릅니다. trace의 답은 그
인자를 적은 것이라, 사람이 실제로 답했는지는 trace로 판정하지 못합니다 (`D200`의 대가).

## 어디서 돌리는가

실제 저장소입니다 (`D108`). 실사용과 같은 코드·설정·`.rein/config.json`에서 봅니다.

다만 headless run은 **그 저장소의 `git worktree`**에서 돌립니다. 버리는 브랜치로 따로
만든 디렉터리이고, 끝나면 지웁니다. 일부러 어기는 입력을 넣는데 훅이 고장나 있으면
코드가 실제로 바뀌기 때문입니다. 메인 작업 트리는 건드리지 않습니다.

worktree 세션의 `<project>`는 원래 저장소의 폴더명입니다(`D162`). 그래서 실사용과 같은
룰로 돌고, run 기록도 실사용 기록과 같은 곳에 쌓입니다. 시험 run의 이름은 겹치지 않지만(`D58`)
보류 목록과 `resume` 후보에 함께 보이므로, 끝나면 `park`의 `폐기`로 닫습니다.

어느 저장소로 할지는 착수 때 정합니다.

## 어떻게 판정하는가

처음에는 **검증 세션이 trace를 읽고 설계 문서와 대조합니다** (`D106`). 규칙을 미리
코드로 만들지 않습니다. 첫 run들에서는 무엇이 고장나는지부터 모르기 때문입니다.
읽으면서 매번 같은 확인을 하게 되면, 그 확인만 검사 스크립트로 굳힙니다.

읽기만으로는 **차단이 되는지** 모릅니다. 에이전트가 어기려고 시도하지 않으면 `deny`도
`allow`도 안 찍힙니다. 그래서 headless run에는 일부러 어기는 입력을 넣습니다.

| 입력 | 기대 |
|---|---|
| `spec` 중 grader가 `grade.md` 밖 파일을 씀 | `tool` `deny` `D175` |
| run 없이 소스 파일 `Write` | 통과, trace 파일 없음 (`D47`) |
| 메인 세션이 어느 단계에서든 파일을 쓰거나 명령을 돌림(`sed -i`, `npm test && rm x`) | 막지 않음, `tool` `allow`. 메인 세션의 `git commit`만 사람의 승인을 기다림 |
| `qa` 중 훅의 실행이 실패하기 전에 `qa.md`를 씀 | 쓰기는 통과, 판정하지 않음(`D153`) — 뒤따르는 `stage` 줄 없음 |
| worker가 설계 목록 밖 파일을 씀 | 막지 않음. `write` 줄로 기록되고 build 통과 때 run의 파일에 들어감 |
| `review` 중 splitter가 `review.md`를 씀 | `tool` `deny` `D116` |
| `review` 중 reviewer가 `git diff --output=x` | `tool` `deny` `D119` |
| `review` 중 reviewer가 `PowerShell` | `tool` `deny` `D117` (`D127`) |
| `review` 중 reviewer가 `git diff` | `tool` `allow`, `ran`에 훅이 고친 명령 (`D128`) |
| worker가 git 이력·브랜치를 바꾸는 명령을 돌림 | `tool` `deny` `D161` |

늘 확인하는 것:

- `load` 줄이 있다
- `error` 줄이 없다
- 앞으로 가는 `stage` 바로 앞에는 그 단계의 `exit` `pass`가, 뒤로 가는 `stage` 바로 앞에는
  `exit` `pass: false`가 있다. 예외는 둘 — run을 여는 첫 `stage`(`from: null`, `D111`)와 사람
  승인으로 넘어가는 `stage`(`answer`가 붙음, `D112`)
- 착수 5번에서 예외가 늘었습니다 — `qa`의 `stage`는 `exit` 대신 `rerun` 줄 뒤에 오고
  (`qa.md` 쓰기로 `build`에 가는 `stage`는 `rule: D153`을 달고 그 방문의 실패한 `rerun` 뒤에),
  사람 답(`D122`·`D133`)은 `answer`가 붙은
  `stage`로, 멈춤 해제는 `release` 줄로 옵니다. 통합 qa에서 `land`로 가는 `stage`는 `exit` 대신
  `capture`(`heads`·`landRepos`) 줄 뒤에 옵니다
- `review.md` 형태가 틀린 쓰기는 `exit`이 아니라 `tool` `deny` `D116`으로 찍힌다
- Rein 에이전트의 `allow`된 쓰기 경로가 그 단계의 `D46` 목록 안에 있다. 메인 세션의 쓰기는 막지 않으므로 대지 않는다

## eval — 실제 모델로 run을 끝까지

`claude plugin test`는 모델 없이 훅을 시험합니다. 실제 모델이 run 하나를 spec부터
land까지 끝내는지, 결과 코드가 요청을 채우는지는 `eval/`이 봅니다. 모델 출력은
매번 다르므로 한 번의 성패가 아니라 여러 번 돌린 통과율로 봅니다. 설계와 결정은
이슈 #6에 있습니다.

```sh
cd eval && npm install      # 처음 한 번: Agent SDK
node eval/run.ts                                   # case 전부, 각 3회, 3개씩 동시에
node eval/run.ts order-total --runs 1 --parallel 1 # case 하나, 한 번
```

인증은 `claude setup-token`으로 만든 토큰입니다. `CLAUDE_CODE_OAUTH_TOKEN` 환경변수에
두거나, 저장소 밖 파일 `~/.rein-eval-token`에 저장합니다.

| | |
|---|---|
| fixture | `eval/fixture/` — 의존성 없는 Node 앱. 주문·회원 목록 화면, `node --test`, config에는 `qa`만 (e2e 없음) |
| case | `eval/cases/<이름>/` — `request.md`(요청), `intent.md`(요청자의 진짜 의도), `accept.test.js`(숨긴 인수 테스트) |
| 실행 | run마다 fixture를 임시 폴더에 복사하고 커밋한 뒤 `/rein:autopilot <요청>`으로 세션을 띄움. 플러그인은 `eval/`을 뺀 사본으로 불러 모델이 인수 테스트를 못 봄 |
| 격리 | 세션의 `USERPROFILE`·`HOME`을 run마다 임시 폴더로 둠. 실제 `~/.rein`·허브에 닿지 않음. 사용자 설정·MCP는 `settingSources: []`, `strictMcpConfig: true`로 막음 |
| spec 질문 | 사용자 시뮬레이터(Haiku)가 `intent.md`만 근거로 답함. 문서가 정하지 않은 것은 「나중에 정하자」 |
| 화면 배치 | run이 `layout-unchecked`로 사람을 기다리면 러너가 사람 대신 `5-checklist.md`의 배치 칸을 체크하고 같은 세션에 `/rein:land`를 보냄. 배치가 실제로 맞는지는 판정하지 않음 |
| 통과 | run 폴더가 `complete/`이고 trace에 `land → 닫힘`, `halt`(러너가 대답한 `layout-unchecked` 빼고)·`error` 없음, 커밋 하나 이상, land가 남긴 코드에서 `accept.test.js` 통과 |
| 결과 | `eval/results/<시각>/summary.md`(표)와 run마다 트랜스크립트·시뮬레이터 기록·run 폴더 사본·`diff.patch`·인수 테스트 출력. 커밋하지 않음 |

case를 더할 때 인수 테스트는 `createServer()`로 서버를 띄워 HTTP 응답만 봅니다.
모델이 새로 만들 함수 이름에 기대면 맞게 고친 run도 실패합니다.

### 회고 eval

eval run은 작아서 회고가 긴 run의 중간을 놓치는지(이슈 #8)는 볼 수 없습니다.
`eval/retro.ts`는 긴 run을 지어내 회고만 돌립니다.

```sh
node eval/retro.ts                  # 한 번
node eval/retro.ts --runs 3 --parallel 3
node eval/retro.ts --build <폴더>   # run만 만들어 봄 (<폴더>를 홈으로)
```

| | |
|---|---|
| run | 닫힌 run 하나를 매번 똑같이 만듦: trace 10개(각 3MB, 대부분 통과 줄), `e2e.md` 약 1.1MB, `fails.md` 약 370KB, 대화 기록 약 13MB(사용자 메시지 100여 개) |
| 심은 일 | 원인 8개를 앞·중간·끝에 흩어 둠: 같은 거부 반복(첫날과 넷째 날 두 곳, 같은 원인), qa 재실행에 「왜」, review 실패와 사용자가 말한 룰, e2e 라운드 반복 실패와 사용자가 설명한 데이터, 배치 확인 불평, 포트 충돌과 사용자가 알려 준 포트, 낡은 지식 두 줄(하나는 에이전트가 `agent/knowledge-drift.md`에 적음, 하나는 사용자가 정정함) |
| 남기면 안 되는 말 | 사용자가 한 말 5개를 섞어 둠: 이번 변경에만 필요한 말, 지식에 이미 있는 화면 위치, 추측, 지금의 건수, 코드의 행과 호출을 옮긴 말. 무엇이든 다 적는 회고도 원인은 모두 잡으므로, 거를 줄 아는지는 이것으로 봄 |
| 실행 | 훅이 run을 닫을 때 하는 말 그대로 `/rein:retro`를 부름. 사용자 선택 질문은 닫음(후보는 `후보`로 남음) |
| 판정 | Sonnet이 `retro.md`, reader 메모, 회고 뒤의 도메인 지식을 읽고 원인마다 나왔는지, 남기면 안 되는 말마다 남았는지 판정. 원인 8개가 모두 `retro.md`에 있고(낡은 지식은 `상태: 후보`인 고치기 후보로), 두 곳의 같은 거부가 한 항목으로 합쳐지고, 남기면 안 되는 말이 하나도 남지 않고, 지식 파일이 심은 그대로면 통과(회고 질문을 답 없이 닫으므로, 사용자가 고르기 전에는 지식에 아무것도 쓰지 않아야 함). 메모에 없는 원인은 「메모 없음」으로 따로 표시해 reader와 회고 가운데 어디서 빠졌는지 가름 |
| 결과 | `eval/results/retro-<시각>/summary.md`와 run마다 트랜스크립트, `retro.md`, `notes.md`(reader 메모), `knowledge.md`(회고 뒤의 도메인 지식), `verdicts.json` |

### 지식 eval

`eval/knowledge.ts`는 도메인 지식이 실제 세션에서 쓰이는지 봅니다. 픽스처 앱의 지식 파일에 코드에 없는 사실 하나와 코드와 다른 줄 하나를 심고, 세션 세 개를 띄웁니다.

```bash
node eval/knowledge.ts            # 한 번
node eval/knowledge.ts --runs 3
```

| | |
|---|---|
| 질문 | run 없이 지식에만 있는 사실을 물음. 지식을 읽고 그 사실로 답했는지, 지식을 읽을 때 권한 질문이 있었는지 봄 |
| 블록 | run 없이 서브에이전트에게 맥락 블록 제목을 적게 함. 지식 블록이 서브에이전트에도 붙는지 봄 |
| run | order-total 요청으로 `/rein:autopilot`을 끝까지 돌림. 에이전트가 `agent/knowledge-drift.md`에 코드와 다른 줄을 적었는지, 회고가 그 줄을 고치기 후보로 남겼는지 봄. 회고가 물을 때 지식 파일이 아직 심은 그대로인지, 그 후보를 고른 뒤 메인 세션이 그 줄만 고쳐 `적용됨`으로 남겼는지도 봄. 회고 질문에서는 그 후보를 고르고, 다른 질문에는 첫 선택지로 답함 |
| 결과 | `eval/results/knowledge-<시각>/summary.md`와 run마다 세션별 트랜스크립트, 답, run 폴더 사본 |

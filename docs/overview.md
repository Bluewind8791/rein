# 개요

Rein은 Claude Code 작업을 정해진 단계로 진행시키는 플러그인입니다.
단계마다 누가 무엇을 쓸 수 있는지 훅이 강제하고, 산출물을 판정해 run을 다음 단계로 옮깁니다.

## 단계

```mermaid
flowchart LR
    S["spec"] -->|"/rein:build"| B["build"]
    B --> R["review"] --> Q["qa"]
    Q --> I["qa-integration"]
    I --> L["land"]
    L --> X["retro"]

    R -.->|"실패"| B
    Q -.->|"실패"| B
    I -.->|"실패"| B
    I -.->|"완료 판정 줄 없음"| S
```

| 단계 | 하는 일 | 문서 |
|---|---|---|
| `spec` | 문제·현행 동작·완료 판정 정리. 채점과 질문 | [1-spec.md](./stages/1-spec.md) |
| `build` | 설계 노트(`agent/plan.md`)와 코드·테스트 작성. 설계 승인 관문 없음 | [2-build.md](./stages/2-build.md) |
| `review` | 설계·룰·정확성·spec 대조 판정 | [4-review.md](./stages/4-review.md) |
| `qa` / `qa-integration` | 검증 명령, e2e, 완료 판정 대조 | [5-qa.md](./stages/5-qa.md) |
| `land` | 승인받고 워크트리에서 커밋해 메인 작업 트리로 가져옴. 회고 | [6-land.md](./stages/6-land.md) |

사람이 멈춰 세우는 곳은 두 곳입니다.

- `1-spec.md` 승인 — `/rein:build`. 코드를 쓰기 전에 사람이 승인하는 기준은 spec 하나입니다. 설계는 승인받지 않고, 독립 reviewer가 변경을 설계·룰·spec에 대어 봅니다.
- 커밋 승인 — land에서 `커밋`

e2e 확인 항목이 있으면 통합 qa 앞에서도 멈춥니다. 사용자가 직접 테스트하거나 `/rein:e2e`로 맡깁니다.
멈춘 run은 새 세션에서 `/rein:<단계> <slug>`로 이어 갈 수 있습니다.

`/rein:autopilot <요청>`으로 연 run은 spec 승인, e2e 실행(Ego), 커밋에서 멈추지 않습니다. 훅이 그 자리에서 메인 세션에 답을 직접 넘기라고 안내하고, 메인 세션은 `said: "autopilot"`으로 넘깁니다. spec 질문, HEAD와 다른 config, 사람만 확인할 수 있는 항목(화면 배치 대조, ego 핸드오프), 판단이 서지 않는 halt에서는 여느 run처럼 사용자를 기다립니다. push는 하지 않습니다.

## 누가 무엇을 하나

- **메인 세션** — 사용자와 대화하며 run을 진행합니다. 도구 제한을 받지 않지만, 판정 파일을 써도 판정으로 치지 않습니다.
- **Rein 서브에이전트** — 설계·코드·판정을 맡습니다. 프롬프트는 대부분 훅이 run 상태로 직접 쓰고, 쓰기·Bash는 역할마다 좁게 허용합니다.
- **훅** — 단계 전이, 산출물 형식 검사, 검증 명령 실행, 워크트리 커밋, 기록을 맡습니다.

자세한 것은 [agents.md](./agents.md).

## 워크트리

run마다 자기 git 워크트리에서 작업합니다. 같은 저장소에서 run 여러 개를 병렬로 돌려도 변경이 섞이지 않습니다.

- **위치** — `<저장소>/.claude/worktrees/<slug>`, 브랜치 `rein/<slug>`, 만들 때의 로컬 HEAD 기준. 메인 작업 트리의 커밋 안 된 변경은 들어가지 않습니다. 단, HEAD에 `.rein/config.json`이 없으면 메인 작업 트리의 것을 복사하고, 그 뒤 준비 명령을 실행합니다. `.claude/worktrees/`는 그 저장소의 `.git/info/exclude`에 넣어 `git status`에 나오지 않게 합니다.
- **언제** — spec 승인으로 build에 들어갈 때 세션 루트의 저장소와 spec `## 영향 범위`의 경로가 든 저장소마다 만들고, 설계(`agent/plan.md`)가 새 저장소를 말하면 worker를 띄울 때 더 만듭니다. 세션 루트 안에 든 다른 저장소도, 세션 루트 밖 저장소도 같습니다. 세션은 워크트리에 들어가지 않고 메인 작업 트리에 머뭅니다. 세션이 워크트리에 들어가면 Claude Code가 그 밖의 워크트리 쓰기를 막아, 저장소 여러 개를 고치는 run이 막히기 때문입니다.
- **경로** — `agent/plan.md` 본문은 원래 경로 그대로 두고, run 기록의 파일 목록만 워크트리 경로로 바꿉니다. planner와 worker에 "원래 경로 → 워크트리 경로" 대응표를 줍니다.
- **준비 명령** — `.rein/config.json`의 `worktree.setup`(예: `npm ci`)을 워크트리를 만든 뒤 한 번 실행합니다. 실패해도 run은 진행하고 사용자에게 알립니다.
- **e2e** — 확인할 앱은 워크트리에서 띄워야 합니다. 메인 작업 트리에서 띄운 앱에는 run의 변경이 없습니다. 훅은 앱이 어디서 떠 있는지 알 수 없으므로, 통합 qa에 들어갈 때 이렇게 안내하고 `5-checklist.md` 맨 위에도 적습니다. 주소의 포트를 다른 트리의 앱이 쓰고 있으면, 워크트리 앱을 빈 포트로 띄우고 워크트리 `.rein/config.json`의 주소를 그 포트로 바꿔 승인받습니다.
- **land** — [6-land.md](./stages/6-land.md). `park`의 `폐기`는 워크트리와 브랜치를 지우고, `보류`·`완료`는 남깁니다.
- **이어가기** — 새 세션에서 resume해도 세션은 메인 작업 트리에 머뭅니다. 다른 PC에서 허브 서버를 거쳐 이어받으면 그 PC의 HEAD에서 워크트리를 새로 만듭니다.
- 워크트리 도입 전에 열린 run은 예전처럼 메인 작업 트리에서 진행하고, land는 스테이징까지만 합니다. `open_run`이 세션 루트의 워크트리를 만들던 때 열린 run은 그 워크트리를 그대로 쓰되, 세션은 메인 작업 트리에서 이어갑니다.

## 프레임

run의 산출물과 진행 상황은 로컬 프레임 페이지에서 봅니다. 훅이 run을 열거나 이어갈 때 주소를 알립니다. 훅이 페이지에 무엇을 넘기고 어떻게 시험하는지는 [verification.md](./verification.md)의 「누가 돌리는가」에 있습니다.

페이지 맨 위에는 run이 브라우저 탭처럼 놓입니다. 진행 중인 run은 처음 보일 때 저절로 탭이 되고, 작업 기록 페이지에서 고른 run도 탭이 됩니다. 탭은 ×로 닫을 때까지 남고, run이 끝나도 남습니다. 지금 보던 탭을 닫으면 옆 탭으로, 남은 탭이 없으면 작업 기록 페이지로 갑니다. 닫은 진행 중 run은 질문이나 멈춤에 들어설 때 다시 탭이 되고, 닫힌 뒤 이어가면 새로 탭이 됩니다. 탭이 많으면 폭이 줄고, 그래도 넘치면 가로로 스크롤됩니다. 왼쪽에는 아이콘 막대(run·작업 기록·새 요청·워크플로우 안내)와 탐색기가 있고, 탐색기는 상태 카드, 단계별 산출물 트리, 저장소를 보여 줍니다. 상태 카드의 게 그림(`frame/crab.js`, Pixel HQ의 Claude 게를 옮긴 것)은 run 상태마다 동작이 다릅니다: 진행 중은 타이핑, 질문 대기는 손 흔들기, 멈춤은 급하게 흔들기, 완료는 환호, 보류·버림은 커피 휴식. 단계는 처음에 모두 펼쳐져 있고, 탐색기는 목업을 볼 때도 열려 있습니다(«로 접음). 가운데는 편집기 탭으로 연 산출물입니다. 맨 아래 상태 줄은 단계, 경과 시간, 시작 시각, 허브 연결을 보여 줍니다. 아이콘 막대의 작업 기록은 탐색기와 편집기 자리에 작업 기록 페이지(`#~runs`)를 엽니다. run마다 카드 한 장이고, 진행 중·완료·보류·버림으로 묶입니다. 여러 프로젝트에 run이 있으면 왼쪽에 프로젝트 목록이 놓이고, 하나를 고르면 그 프로젝트의 run만 보입니다. 상태 칩과 함께 걸리며, 칩의 개수도 고른 프로젝트 기준입니다. 카드는 spec의 제목과 목표, 참조를 보여 줍니다. 참조가 `없음`이면 참조 줄은 비워 둡니다. 진행 중 run은 단계 막대, 지금 단계에서 보낸 시간, 미해결 질문·돌고 있는 에이전트·가정 수를, 닫힌 run은 `agent/land.json`의 파일 수·더하고 뺀 줄 수·커밋과 기간을 보여 줍니다. 묶음마다 6장까지 보이고 나머지는 더 보기로 펼칩니다. 카드를 누르면 그 run이 열리고, 아이콘 막대의 run을 누르면 작업 기록 페이지를 열기 전에 보던 run으로 돌아갑니다. 카드에 마우스를 올리면 오른쪽 위에 ⋯ 메뉴가 나오고, 완료·버림 run을 다른 프로젝트로 옮기거나 지웁니다. 대상 프로젝트는 `~/.rein` 아래의 프로젝트 폴더 전부입니다(run 없이 knowledge·rules·requests만 있는 폴더도). 대상 프로젝트에 같은 이름의 run이 있으면 고를 수 없습니다. 진행 중·보류 run과 워크트리가 남은 run은 메뉴 항목이 꺼지고 그 이유가 보입니다. 보류 run은 이어가기가 원래 프로젝트에서 찾기 때문입니다. 삭제는 확인 대화상자에서 한 번 더 누르며, learn이 아직 반영하지 않은 회고 후보(`상태: 후보`·`채택`)가 있으면 그 수를 경고합니다. 프로젝트 폴더는 마지막 run을 지워도 남습니다. 허브를 쓰는 PC에서는 허브의 사본도 함께 옮기거나 지웁니다([distribution.md](./distribution.md)의 허브 서버). 허브 페이지에는 메뉴가 없습니다. 아이콘 막대의 새 요청은 run을 열 요청을 쓰고 `/rein:spec req-N`을 복사하는 페이지(`#~requests`)를 엽니다. 허브 페이지에는 없습니다 — [stages/1-spec.md](./stages/1-spec.md). 아이콘 막대의 워크플로우 안내는 run 하나가 거치는 단계를 보여 주는 페이지(`#~guide`)를 엽니다. 단계마다 사람이 멈춰 세우는 곳과 할 일을 `/rein:spec` 기본과 `/rein:autopilot`으로 바꿔 보고, 단계를 누르면 그 단계 안의 걸음(`#~guide/<단계>`)이 누가 하는지(나·메인 세션·서브에이전트·훅)와 함께 나옵니다. 내용은 `frame/guide.js`에 적혀 있어 run을 읽지 않고, 허브 페이지에도 있습니다. 같은 파일을 `docs/workflow.html`이 그려 GitHub Pages(저장소 루트를 내보냄, `.nojekyll`)로 공개하고, `docs/README.md`가 그 주소를 가리킵니다. 단계 흐름이 바뀌면 `docs/stages/`와 함께 고칩니다. 아이콘 막대 맨 아래 버튼으로 다크·라이트를 바꿉니다. 테마, run 탭, run마다 열어 둔 편집기 탭은 브라우저가 기억합니다.

## 파일 위치

| 위치 | 내용 |
|---|---|
| `~/.rein/<project>/active/<runId>/` | 진행 중 run의 산출물. 보류는 `defer/`, 완료는 `complete/`, 폐기는 `drop/` |
| `~/.rein/<project>/rules/` | 프로젝트 룰. `paths:` glob으로 적용 대상을 정함. run을 열 때 동결 |
| `~/.rein/rules/` | 공용 룰. 모든 프로젝트의 run이 프로젝트 룰과 함께 동결하고, run이 고치는 모든 저장소에 적용. review에서는 `rules:<이름>`으로 부름 |
| `~/.rein/<project>/requests/` | 프레임에서 쓴, 아직 run이 열리지 않은 요청 (`req-N/request.md`, `req-N/brief/`). run이 열리면 그 run 폴더로 옮겨짐. 허브로 올리지 않음 |
| `~/.rein/<project>/knowledge/` | 도메인 지식. 에이전트가 화면·기능의 파일을 찾을 때 먼저 봄 |
| `<repository>/.rein/config.json` | 저장소의 검증 명령 (`qa`, `e2e`), review 전에 훅이 돌리는 컴파일·타입 검사 (`precheck`, 선택)와 워크트리 준비 명령 (`worktree.setup`) |
| `<repository>/.claude/worktrees/<runId>/` | run의 워크트리. land나 `폐기`에서 지움 |
| `~/.claude/plugins/store/rein_*.json` | run 상태 (`$.store`) |

run 폴더 바로 아래에는 사람이 읽거나 쓰는 파일만 둡니다. 읽는 파일은 만들어지는 단계 번호를 앞에 붙여 위쪽에 모입니다. 에이전트와 훅만 읽는 파일은 `agent/`에 모읍니다.

| 단계 | run 폴더 | `agent/` |
|---|---|---|
| spec | `1-spec.md`, `1-mockup.html`, `brief/`(기획서 사본), `request.md`(프레임에서 쓴 요청으로 열었을 때) | `grade.md`, `asis.html`·`tobe.html`(목업의 두 부분, 훅이 합침), `comments.json`(사용자 코멘트), `layout-verify.md`, `layout/`(렌더링한 to-be) |
| build | `2-build.html`(바뀐 코드의 diff 화면), `handoff/` | `plan.md`(설계 노트), `deviations.md`(이탈 기록), `dev-diff.md`(마지막 회차 diff), `fails.md`(회차별 읽은 실패) |
| review | | `precheck.md`(precheck 명령이 실패했을 때), `review.md`, `review-groups.md`, `review-<n>.md` |
| qa | `5-checklist.md` | `qa.md`, `qa-output.log`, `impact.md`(이전에 통과한 e2e 항목의 영향 판정), `e2e.md`, `evidence/`(e2e 확인별 스크린샷·증거), `layout-fails.md`(배치 체크 실패) |
| land | `6-land.md`(커밋 메시지, 저장소별 파일 목록) | `land.json`(커밋한 파일·줄 수·커밋, 프레임이 읽음) |
| retro | `7-retro.md`(회고 후보와 사용자의 채택·기각) | `retro-read/`(reader가 읽은 몫과 메모) |

`agent/`가 생기기 전에 만든 run은 재개할 때 옛 파일을 `agent/`로 복사합니다. 옛 파일은 지우지 않고, 이미 찍은 스크린샷은 원래 자리에 둡니다.

build가 생기기 전의 run에는 plan·dev 단계의 파일(`2-plan.md`, `2-plan.html`, `agent/test-plan.md`, `agent/dev-items.md`, `agent/deviation.md`)이 남아 있습니다. 프레임 뷰어와 회고는 이 파일도 읽습니다. plan이나 dev에 있던 run은 읽을 때 build의 처음으로 옮깁니다 — [stages/2-build.md](./stages/2-build.md).

훅의 모든 결정은 run 폴더의 `agent/trace.jsonl`에 남습니다 — [verification.md](./verification.md).

도메인 지식 목록(파일마다 경로와 `description:`)은 `mcp__rein__status`가 `agent/knowledge.md`에 쓰고, status에는 그 경로만 보여 줍니다. 지식이 바뀌면 다음 status가 다시 씁니다.

run이 있든 없든, 프로젝트에 지식이 있으면 메인 세션에서 사용자가 처음 보낸 메시지에 도메인 폴더마다 경로와 파일·폴더 수가 붙습니다. 질문이나 수정이 그 도메인에 닿으면 코드를 뒤지기 전에 지식부터 보라는 안내도 함께 붙습니다. 한 세션에 한 번만 붙고, 압축이나 `/clear` 뒤에는 다시 붙지 않습니다. 조직 PC에 앉는 내장 `sec-default`가 플러그인의 `prompt.context`·`session.compact` 훅을 건너뛰게 해서, 남은 길인 `prompt.submit`으로 보냅니다. 프로젝트는 run과 같이 세션 루트로 정합니다. run 안에서는 status가 가리키는 목록을 따릅니다. 그 프로젝트의 `knowledge/` 아래를 Read·Glob·Grep으로 읽을 때는 run이 없어도 권한을 묻지 않습니다. 쓰기는 묻습니다.

지식을 읽는 에이전트(메인 세션, planner, as-is, worker)는 지식과 코드가 다른 것을 보면 코드를 따르고, `agent/knowledge-drift.md`에 한 줄을 더합니다. 그 줄에는 지식 파일과 그 내용, 코드가 하는 일과 그 `path:line`을 적습니다. 회고가 이 파일을 읽고 지식 고치기 후보로 남깁니다 — [stages/6-land.md](./stages/6-land.md).

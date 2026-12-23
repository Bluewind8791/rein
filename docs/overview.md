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
```

| 단계 | 하는 일 | 문서 |
|---|---|---|
| `spec` | 문제·현행 동작·완료 판정 정리. 채점과 질문 | [1-spec.md](./stages/1-spec.md) |
| `build` | 설계 노트와 코드·테스트 작성 | [2-build.md](./stages/2-build.md) |
| `review` | 설계·룰·정확성·spec 대조 판정 | [4-review.md](./stages/4-review.md) |
| `qa` / `qa-integration` | 검증 명령, e2e, 완료 판정 대조 | [5-qa.md](./stages/5-qa.md) |
| `land` | 승인받고 워크트리에서 커밋해 메인 작업 트리로 가져옴. 회고 | [6-land.md](./stages/6-land.md) |

사람이 멈춰 세우는 곳은 두 곳입니다.

- `1-spec.md` 승인 — `/rein:build`. 코드를 쓰기 전에 사람이 승인하는 기준은 spec 하나입니다. 설계는 승인받지 않고, 독립 reviewer가 변경을 설계·룰·spec에 대어 봅니다.
- 커밋 승인 — land에서.

e2e 확인 항목이 있으면 통합 qa 앞에서도 멈춥니다. 사용자가 직접 테스트하고 `/rein:land`를 입력하거나, `/rein:e2e`로 맡깁니다.
멈춘 run은 새 세션에서 `/rein:build`·`/rein:e2e`·`/rein:land`에 `<slug>`를 붙여 이어 갈 수 있습니다.

`/rein:autopilot <요청>`으로 연 run은 spec 승인, e2e 실행, 커밋에서 멈추지 않습니다. spec 질문과 사람만 확인할 수 있는 항목에서는 여느 run처럼 사용자를 기다립니다.

단계마다 사람이 할 일은 프레임의 워크플로우 안내(`frame/guide.js`)에도 걸음별로 나옵니다.

## 누가 무엇을 하나

- **메인 세션** — 사용자와 대화하며 run을 진행합니다. 도구 제한을 받지 않지만, 판정 파일을 써도 판정으로 치지 않습니다.
- **Rein 서브에이전트** — 설계·코드·판정을 맡습니다. 코드를 쓴 쪽이 자기 결과를 채점하지 않도록 역할을 나눕니다.
- **훅** — 단계 전이, 산출물 형식 검사, 검증 명령 실행, 워크트리 커밋, 기록을 맡습니다. 검증 명령은 에이전트의 보고를 믿지 않고 훅이 직접 돌립니다.

자세한 것은 [agents.md](./agents.md).

## 워크트리

run마다 자기 git 워크트리(`<저장소>/.claude/worktrees/<slug>`, 브랜치 `rein/<slug>`)에서 작업합니다. 같은 저장소에서 run 여러 개를 돌리거나 사용자가 메인 트리에서 따로 작업해도 변경이 섞이지 않습니다.

- build에서 설계가 나온 뒤 worker를 띄울 때, 설계가 고치는 저장소마다 로컬 HEAD를 기준으로 만듭니다. spec이 브랜치를 정했으면 그 브랜치가 있는 저장소는 그 브랜치를 기준으로 합니다. 메인 작업 트리의 커밋 안 된 변경은 들어가지 않습니다.
- 세션은 워크트리에 들어가지 않고 메인 작업 트리에 머뭅니다. 세션이 워크트리에 들어가면 Claude Code가 그 밖의 쓰기를 막아, 저장소 여러 개를 고치는 run이 막히기 때문입니다.
- e2e로 확인할 앱은 워크트리에서 띄워야 합니다. 메인 작업 트리의 앱에는 run의 변경이 없습니다.
- config가 `ports`로 서버 포트에 이름을 붙였으면, 워크트리를 만들 때 훅이 run마다 다른 run이 쓰지 않는 빈 포트를 정해 run이 끝날 때까지 잡아 둡니다. 나란히 도는 run이 같은 포트에 앱을 띄워 서로의 앱을 검사하는 일을 막으려는 것입니다. 훅은 포트만 정하고, 그 포트로 서버를 띄우는 일은 사람이나 메인 세션이 합니다.
- land가 워크트리에서 커밋해 메인 저장소로 가져오고 워크트리를 지웁니다 — [6-land.md](./stages/6-land.md).

## 프레임

run의 산출물과 진행 상황은 로컬 프레임 페이지(`frame/server.js`)에서 봅니다. 훅이 run을 열거나 이어갈 때 주소를 알립니다.
훅은 run의 단계와 상태를 run 폴더의 `agent/frame.json`에 쓰고, 서버가 그것을 읽어 그립니다.

- run은 페이지 맨 위에 브라우저 탭처럼 놓이고, 왼쪽 탐색기에 상태와 단계별 산출물이, 가운데에 연 산출물이 보입니다. 받은 자료, 넘길 파일, 저장소는 단계 문서와 섞이지 않게 탐색기의 다른 탭에 둡니다.
- 아이콘 막대에서 작업 기록(`#~runs`, 모든 run의 카드), 새 요청(`#~requests`, run을 열 요청 쓰기), 워크플로우 안내(`#~guide`), 설정(`#~settings`)을 엽니다.
- 설정은 이 PC의 허브 서버 상태(허브 PC면 켜기·재시작 버튼), 받은 도메인 카탈로그, run이 작업한 저장소의 검증 명령을 보여 줍니다. 바꾸는 일은 `/rein:setup`이 맡고, 페이지는 보여 주기만 합니다.
- 워크플로우 안내는 `frame/guide.js`에 문장으로 적혀 있어 run을 읽지 않습니다. 같은 파일을 `docs/workflow.html`이 그려 공개합니다. 단계 흐름이 바뀌면 함께 고칩니다.

## 파일 위치

| 위치 | 내용 |
|---|---|
| `~/.rein/<project>/active/<runId>/` | 진행 중 run의 폴더. 보류는 `defer/`, 완료는 `complete/`, 폐기는 `drop/` |
| `~/.rein/<project>/rules/`, `~/.rein/rules/` | 프로젝트 룰과 공용 룰. run을 열 때 동결 |
| `~/.rein/<project>/knowledge/` | 도메인 지식 |
| `~/.rein/<project>/requests/` | 프레임에서 쓴, 아직 run이 열리지 않은 요청 |
| `<repository>/.rein/config.json` | 저장소의 검증 명령과 워크트리 준비 명령 |
| `~/.claude/plugins/store/rein_*.json` | run 상태 |

run 폴더 바로 아래에는 사람이 읽거나 쓰는 파일만 두고, 만들어지는 단계 번호를 앞에 붙입니다(`1-spec.md`, `1-mockup.html`, `2-build.html`, `5-checklist.md`, `6-land.md`, `7-retro.md`). 에이전트와 훅만 읽는 파일(설계 노트 `plan.md`, 판정 파일, trace 등)은 `agent/`에 모읍니다.
run이 열린 뒤 들어온 회의·문의·추가 요청은 프레임의 「추가 기록」이나 세션에서 `followup/`에 남기고, 반영할 것은 `/rein:followup`으로 spec에 반영합니다([stages/1-spec.md](./stages/1-spec.md#run-중에-들어온-추가-기록)). 첫 요청을 담은 `request.md`·`brief/`와 나눠 두어, 무엇이 나중에 들어왔는지가 보입니다.

훅의 모든 결정은 `agent/trace.jsonl`에 남습니다 — [verification.md](./verification.md).

지식을 읽는 에이전트는 지식과 코드가 다르면 코드를 따르고 `agent/knowledge-drift.md`에 적습니다. 회고가 그것을 지식 고치기 후보로 남깁니다.

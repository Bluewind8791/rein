# 실행 주체

단계를 **누가** 실행하는지 다룹니다. 단계별 흐름은 [stages/](./stages/)에 있습니다.

## 메인 세션

사용자와 대화하는 세션입니다. run을 진행하고, 결정하고, 서브에이전트를 띄웁니다.

- 쓰기·Bash·다른 도구를 Rein이 막지 않습니다. 환경(로컬 설정, 보조 스크립트)을 고칠 수 있어야 run이 막히지 않기 때문입니다.
- 대신 **자기 채점은 못 합니다.** 메인 세션이 판정 파일을 써도 판정으로 치지 않습니다. 메인 세션이 띄운 일반 에이전트(`Explore` 등)도 메인 세션으로 봅니다.

## Rein 서브에이전트

설계·코드·판정을 역할마다 다른 에이전트가 맡습니다. 코드를 쓴 쪽이 그 코드를 채점하지 않고, 판정하는 쪽은 판정에 필요한 것만 보게 하기 위해서입니다(예: grader는 `1-spec.md`만, sketcher는 코드를 보지 않음).
그래서 대부분의 에이전트는 훅이 run 상태로 프롬프트를 직접 쓰고, 쓰기·Bash도 역할에 맞게 좁힙니다. 판정 파일은 그 단계에 기록된 에이전트가 쓴 것만 유효합니다.

| 에이전트 | 단계 | 하는 일 |
|---|---|---|
| `rein:slug` | spec | 요청을 보고 run 이름(slug)을 만듦 |
| `rein:grader` | spec | `1-spec.md`만 읽고 모호도 채점 |
| `rein:as-is` | spec | 목업의 현행(as-is) 화면을 코드와 지식으로 그림 |
| `rein:sketcher` | spec | 목업의 바뀐(to-be) 화면을 spec과 기획서 그림으로 그림. 코드는 보지 않음 |
| `rein:layout-verifier` | spec, qa-integration | 화면 그림끼리 배치를 비교 |
| `rein:mockup-checker` | spec | 렌더링한 to-be 화면이 깨졌는지(겹침, 넘친 글자, 비치는 바탕) 판정 |
| `rein:collator` | spec | 기획서 원본과 spec 요구사항을 대조 |
| `rein:planner` | build | 설계 노트(`agent/plan.md`)와 worker 전에 적용할 넘길 파일. 코드는 쓰지 않음 |
| `rein:worker` | build | 설계 노트대로 코드·테스트 작성, 설계와 다르게 한 것을 기록 |
| `rein:review-splitter` | review | 바뀐 파일이 많을 때 함께 볼 파일끼리 묶음 |
| `rein:reviewer` | review, qa-integration | 변경 판정, 완료 판정 대조 |
| `rein:triage` | qa | qa 명령 실패가 코드 탓인지 환경 탓인지 |
| `rein:impact` | qa | 전에 통과한 e2e 항목이 그 뒤의 변경에 영향을 받는지 |
| `rein:ego-driver` | qa-integration | ego 브라우저로 e2e 항목 하나 실행, 증거 기록 |
| `rein:adb-driver` | qa-integration | Android 앱의 e2e 항목 하나를 에뮬레이터에서 adb로 실행, 증거 기록 |
| `rein:ego-judge` | qa-integration | 증거만 보고 e2e 항목 판정 |
| `rein:retro-reader` | run 종료 후 | run의 큰 기록 한 몫을 끝까지 읽고 메모 |
| `rein:retro` | run 종료 후 | 메모를 모아 하네스·룰·지식 고치기 후보를 `7-retro.md`에 |

각 에이전트의 지시와 모델·effort는 `agents/*.md`에 있습니다. planner·reviewer·collator는 세션보다 높은 effort로 생각합니다.

worker는 강제를 최소로 둡니다. git 이력·브랜치를 바꾸는 명령 같은 몇 가지만 막고, 설계와 다르게 한 것은 기록으로 남겨 reviewer가 판단합니다.

## 결정 — `advance`

훅은 사람에게 묻지 않습니다. 메인 세션이 사용자에게 묻거나 스스로 정해서 `advance`로 라벨을 넘기고, 사용자가 한 말은 `said`에 담겨 trace에 남습니다.
`answer` 없이 부르면 아무것도 바꾸지 않고, 받는 라벨과 훅만 아는 사실(실패, 바뀐 config 등)을 알려 줍니다.

spec 승인과 커밋 승인은 반드시 사용자의 답이어야 합니다. autopilot run에서는 훅이 그렇다고 할 때 메인 세션이 대신 넘깁니다.

## 이동 — `goto`

메인 세션은 `goto`로 run을 아무 단계로 옮길 수 있습니다. 판정은 기본 경로일 뿐입니다.
예: 완료 판정 대조가 실패했지만 증거가 충분하면 `land`로, e2e 확인 문구만 고쳤으면 `qa-integration`으로.
훅은 그 단계에 들어갈 때처럼 상태를 맞추고 뒤 단계의 결과를 지웁니다. `land`로 가도 커밋은 사용자 승인이 필요합니다.

판정 뒤에 spec·설계·변경 파일이 바뀌면 훅은 한 번 알리기만 하고 run은 옮기지 않습니다. 다시 판정받을지는 메인 세션이 `goto`로 정합니다.

서브에이전트는 `advance`·`goto`·`park`·`resume`을 부르지 못합니다.

## Rein 밖의 프로그램

통합 qa의 ego 브라우저는 Claude Code 서브에이전트가 아닌 별도 프로그램입니다.
사용자의 실제 브라우저 프로필과 로그인을 쓰므로, config의 운영 호스트에는 돌리지 않습니다.

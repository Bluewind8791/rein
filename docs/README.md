# Rein — Claude Code 워크플로우 하네스

요구사항부터 커밋까지의 작업을 정해진 단계로 진행시키는 Claude Code 플러그인입니다.
`/rein:spec <요청>`으로 시작합니다. 작은 작업은 `/rein:autopilot <요청>`으로 시작하면 spec 질문 말고는 멈추지 않고 land까지 갑니다.

남은 일은 GitHub Issues에서 관리합니다.

## 설치

Claude Code **2.1.287 이상**이 필요합니다.

```
/plugin marketplace add Bluewind8791/rein
/plugin install rein@rein
```

설치 후 작업할 저장소마다 `/rein:setup`을 돌립니다. 설정·업데이트·제거는 [distribution.md](./distribution.md)에 있습니다.

## 명령

**run 시작**

| 명령 | 하는 일 |
|---|---|
| `/rein:spec <요청>` | 요구사항이나 버그 보고로 run을 열고 spec 단계를 진행합니다. |
| `/rein:autopilot <요청>` | 작은 작업용. spec 질문 말고는 멈추지 않고 land까지 갑니다. |

**승인·이어가기** — run이 사용자를 기다릴 때 입력합니다. 뒤에 `<slug>`를 붙이면 새 세션에서 그 run을 이어 갑니다.

| 명령 | 언제 | 하는 일 |
|---|---|---|
| `/rein:build [slug]` | spec이 끝났을 때 | `1-spec.md`를 승인하고 build로 넘어갑니다. 설계와 구현은 승인 없이 이어서 진행합니다. |
| `/rein:e2e [slug]` | 작업 qa 통과 뒤 통합 qa가 기다릴 때 | 통합 테스트를 ego 브라우저에 맡깁니다. |
| `/rein:land [slug]` | 체크리스트를 직접 테스트했을 때 | 모든 칸이 체크됐는지 확인하고 land로 넘어갑니다. |
| `/rein:followup [slug]` | 프레임에 「반영 필요」 추가 기록을 남겼을 때 | 기다리는 추가 기록을 모두 읽고 `1-spec.md`에 반영합니다. 프레임의 「Claude에게 전송」이 복사해 줍니다. |

**관리**

| 명령 | 하는 일 |
|---|---|
| `/rein:setup` | 저장소의 검증 명령(`.rein/config.json`), 도메인 룰·지식, 허브 서버 주소를 정합니다. |
| `/rein:sample` | 실행 중인 앱에서 실제 CSS와 화면 틀을 떠서 목업 샘플로 둡니다. 목업이 실제 화면과 같은 모양으로 그려집니다. 뜨는 PC에 Python `fonttools`가 필요합니다. |
| `/rein:update` | 플러그인을 최신 릴리스로 올립니다. |
| `/rein:uninstall` | 플러그인을 지우기 전에 Rein이 이 PC에 남긴 것을 정리합니다. |

review, qa, retro 단계는 훅이 알아서 진행하므로 입력할 명령이 없습니다.

## 워크플로우

run이 거치는 단계와, 단계마다 누가 무엇을 하고 내가 언제 무엇을 하는지는 **[워크플로우 안내](https://bluewind8791.github.io/rein/docs/workflow.html)** 에서 봅니다. 단계를 누르면 그 단계 안의 흐름이 열립니다. 같은 페이지가 프레임의 아이콘 막대 「워크플로우 안내」에도 있습니다.

Rein을 고치거나 run이 왜 그렇게 움직였는지 찾을 때는 [overview.md](./overview.md)부터 읽습니다. 에이전트는 [agents.md](./agents.md), 설치·릴리스는 [distribution.md](./distribution.md), trace 확인은 [verification.md](./verification.md), 지침과 문서에 쓰는 이름은 [terms.md](./terms.md)에 있습니다.

# 5. qa

두 층입니다. 둘 다 코드를 고치지 않습니다. 코드 문제는 build로 돌려보냅니다.

| 단계 | 누가 확인하나 | 파일 |
|---|---|---|
| `qa` (작업 qa) | 훅이 config의 `qa` 명령을 돌림 | `qa.md`, `qa-output.log` |
| `qa-integration` (통합 qa) | 사람, 또는 브라우저 에이전트와 reviewer | `5-checklist.md`, `e2e.md` |

에이전트 지시: [skills/qa/SKILL.md](../../skills/qa/SKILL.md) · [skills/e2e/SKILL.md](../../skills/e2e/SKILL.md) · [agents/triage.md](../../agents/triage.md) · [agents/impact.md](../../agents/impact.md)

## 작업 qa

`advance`를 부르면 **훅이** 바뀐 저장소마다 `.rein/config.json`의 `qa` 명령을 모두 돌립니다. 에이전트가 돌린 결과는 믿지 않습니다.

- 모두 통과하면 통합 qa로 갑니다.
- 실패하면 `rein:triage`가 로그와 코드를 읽고 가립니다. 코드 탓이면 `qa.md`를 들고 build로, 환경 탓(DB·Docker 미기동, JDK 버전 등)이면 사용자에게 알리고 고친 뒤 다시 돌립니다.
- config는 돌릴 때의 내용을 그대로 씁니다. 사람이 run 중에 config를 고쳐도(계정·프로필 추가 등) 다시 승인받지 않고, 이전 e2e 통과도 지우지 않습니다. 다시 돌려야 할 check는 사람이 `5-checklist.md`에서 칸을 풉니다.
- `precheck`는 review 전에 이미 통과했습니다([4-review.md](./4-review.md#기계-검사-precheck)). 테스트처럼 오래 걸리는 검사는 `qa`에만 둡니다.

## 통합 qa

1. **사용자 대기** — 설계에 e2e 확인이 있으면 훅이 `5-checklist.md`(화면별 할 일과 기대)를 쓰고 멈춥니다. 프레임에서 칸을 눌러 체크할 수 있습니다. 사용자는 셋 중 하나를 고릅니다.
   - 직접 테스트하고 모든 칸을 체크한 뒤 `/rein:land`
   - `/rein:e2e`로 ego 브라우저에 맡김
   - 찾은 문제를 말해 build로 보냄

   화면으로 만들 수 없는 데이터(다른 시스템이 넣거나 배치·날짜가 지나야 생기는 것)에 기대는 항목은 planner가 `선행:`으로 적고, 메인 세션이 체크리스트를 알릴 때와 `/rein:e2e`를 받을 때 그 준비를 먼저 묻습니다. 준비 전에 돌리면 데이터가 없어 실패한 결과만 쌓이기 때문입니다.

   autopilot run은 여기서 기다리지 않고 바로 Ego로 돌립니다.

   Android 앱(config에서 `platform: "android"`)의 항목도 같습니다. 손으로 확인하면 사람이 체크리스트에 적힌 빌드·설치 명령으로 에뮬레이터에 앱을 올려 확인합니다. native 코드가 하는 일은 테스트로는 기기에서 보이지 않기 때문에, planner는 native 파일이 바뀌면 그 앱의 항목을 반드시 쓰고 reviewer가 빠뜨림을 잡습니다.
2. **e2e 실행** — ego에서 `rein:ego-driver`가 항목을 돌리며 증거를 남기고, `rein:ego-judge`가 증거만 보고 판정합니다. 돌린 쪽이 채점하지 않게 나눈 것입니다. Android 앱의 항목은 `rein:adb-driver`가 에뮬레이터에서 돌리고 판정은 같은 judge가 합니다. 그 전에 훅이 에뮬레이터를 창을 띄워 켜고(이미 켜져 있으면 그대로) config의 빌드 명령으로 run의 코드를 빌드·설치합니다. 앱에 변경이 들어갔는지 사람에게 묻지 않아도 되게 하려는 것입니다. 에뮬레이터는 하나라 Android 항목은 하나씩 돌고, 사람이 드라이버가 하는 일을 보고 로그인 같은 넘김을 바로 받을 수 있게 창을 띄웁니다. 한글은 adb로 입력할 수 없어 AVD에 ADBKeyBoard를 둡니다(`/rein:setup`이 설치를 묻습니다). 화면을 바꾸는 항목은 judge가 레이아웃도 판정합니다. 결과는 훅이 `e2e.md`에 모읍니다.
3. **완료 판정 대조** — e2e가 통과하면(e2e 확인이 없으면 바로) `rein:reviewer`가 spec의 완료 판정 줄이 이제 참인지 증거를 대어 판정합니다. 통과하면 land, 실패하면 멈추고 사용자와 정해 `goto`로 옮깁니다.

몇 가지 설계 이유:

- 다른 run이나 사람의 손 테스트가 같은 데이터를 바꿀 수 있어서, `데이터 조건`이 있는 항목은 driver가 맞는 데이터를 스스로 찾거나 만들고 되돌립니다. DB 같은 MCP 도구로는 조회만 합니다.
- build를 다녀와도 이전에 통과한 항목은 다시 돌지 않을 수 있습니다. 항목이 걸린 파일이 바뀌었으면 `rein:impact`가 diff를 보고 그 변경이 항목이 본 것을 바꿀 수 있는지 판정합니다. 파일 해시만으로는 무관한 변경에도 모두 다시 돌아야 하기 때문입니다.
- 운영 URL·운영 백엔드면 돌리지 않고 멈춥니다. 로그인·2단계 인증·캡차는 Ego가 사용자에게 넘길 수 있습니다.

### 화면 배치 대조

설계에 `## 배치 대조`가 있으면(spec이 `1-mockup.html`에 to-be를 그렸으면) `5-checklist.md` 끝에 화면마다 `배치 <id>` 칸이 생기고, 칸이 비어 있으면 land로 가지 않습니다.
`/rein:e2e`로 돌리면 `rein:ego-driver`가 구현된 화면을 찍고 `rein:layout-verifier`가 to-be와 비교해 칸을 체크합니다. 배치만 다르면 사람에게 묻지 않고 build로 돌아갑니다. 손 테스트에서는 사람이 to-be와 비교해 체크합니다.

## 멈춤

멈춘 동안 `advance`는 사유가 풀릴 때까지 run을 옮기지 않습니다. `goto`는 언제든 됩니다. e2e 항목 실패, 앱 무응답, Ego가 꺼짐, 완료 판정 실패 같은 멈춤마다 메인 세션이 사용자에게 무엇을 묻는지는 [skills/qa/SKILL.md](../../skills/qa/SKILL.md)의 「When the run is halted」에 있습니다.

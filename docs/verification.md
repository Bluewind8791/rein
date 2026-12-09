# 검증 — 하네스가 제대로 돌았는가

훅은 조용히 실패합니다. 훅이 로드되지 않으면 아무것도 막지 않고, run은 잘 끝난 것처럼 보입니다.
run이 없을 때도 훅은 막지 않으므로, "run이 없어서 안 막음"과 "훅이 죽어서 안 막음"이 겉으로 같습니다.
그래서 훅은 모든 결정을 기록으로 남기고, 다른 세션에서 돈 run을 이 기록으로 읽어 판정합니다.

## trace

훅은 결정마다 run 폴더의 `agent/trace.jsonl`에 한 줄씩 씁니다.
run 폴더는 `~/.rein/<project>/<상태>/<runId>/`이고 상태(`active`·`complete`·`defer`·`drop`)를 따라 옮겨 갑니다.
파일이 커지면 `trace-2.jsonl`, `trace-3.jsonl`… 로 이어 씁니다.

- **생존 신호** — run을 열 때의 `load` 줄. `/rein:spec`을 돌렸는데 없으면 훅이 안 돈 것입니다.
- **통과도 적습니다.** "막았어야 하는데 통과시킨" 고장은 `allow` 줄이 있어야 보입니다.
- **run 밖의 호출은 적지 않습니다.** 하네스가 관여하지 않는 구간입니다.
- **대화 전문은 적지 않습니다.** `load` 줄의 세션 ID로 `~/.claude/projects/*/<세션 ID>.jsonl`에서 찾습니다.
- **쓰기가 실패해도 run은 멈추지 않습니다.** 기록 문제로 사람의 작업을 멈추지 않기 위해서입니다. 경고를 띄우고 run에 표시해 두며, `mcp__rein__status`가 "trace broken"으로 보여 줍니다. 그 run은 불완전한 기록으로 취급합니다.

주로 보는 줄은 이렇습니다. 줄마다 담는 필드는 `hooks/register.ts`의 `trace` 호출이 정본입니다.

- `load` — run 시작, 훅 버전·세션 ID·고정한 룰
- `tool` — 도구 호출마다 `allow`·`deny`와 이유
- `spawn` — Rein 에이전트를 띄움
- `exit` — 단계 종료 판정(`pass`)
- `stage` — 단계 전이(`from`, `to`). `goto`로 옮겼으면 그렇다고 적힘
- `answer` — `advance`가 받은 답과 사용자가 한 말(`said`)
- `rerun`·`precheck` — 훅이 직접 돌린 검증 명령과 exit code
- `halt` — 훅이 run을 멈춤, 그 이유
- `error` — 훅 자체의 예외

늘 확인하는 것: `load` 줄이 있고, `error` 줄이 없고, 단계 전이 앞에 그 근거(판정, 사람의 답, 명령 결과)가 있다.

## 누가 어디서 돌리는가

**headless가 기본입니다.** 검증 세션이 `claude -p --output-format stream-json --verbose --permission-mode <모드> --plugin-dir <개발 클론>`으로 다른 세션을 띄우고, trace와 stream-json을 읽습니다.
`--plugin-dir`은 [distribution.md](./distribution.md)의 개발 루프 그대로라 `version`을 올릴 필요가 없습니다.

- **권한 모드를 명시합니다.** 사용자 기본 모드가 `bypassPermissions`면 headless run도 그 모드로 돌아 권한 문제가 안 보입니다. 차단을 볼 때는 `acceptEdits`를 씁니다 — `default`면 권한 계층이 먼저 거부해 Rein의 거부인지 구분이 안 됩니다.
- **사람의 답이 필요한 곳은 headless로 못 넘습니다.** spec 승인은 사람이 `/rein:build`를 입력하는 것이라, 다음 `claude -p "/rein:build <slug>"`가 새 세션에서 이어받습니다. 시험용 자동 승인 같은 우회는 두지 않습니다 — 게이트를 우회하는 코드가 제품에 들어가게 됩니다. 답에 따른 갈래는 `claude plugin test`(`tests/`)가 봅니다.
- **사람 세션**은 승인과 프레임 페이지의 모습을 볼 때만 씁니다. 프레임 페이지가 무엇을 보여 주는지는 [overview.md](./overview.md#프레임)에 있습니다.

**실제 저장소의 `git worktree`에서 돌립니다.** 실사용과 같은 코드·설정·`.rein/config.json`으로 보되, 일부러 어기는 입력을 넣었는데 훅이 고장나 있으면 코드가 실제로 바뀌므로 버리는 브랜치에서 돌리고 끝나면 지웁니다.
시험 run은 실사용 run과 같은 곳에 쌓여 보류 목록에 함께 보이므로, 끝나면 `park`의 `폐기`로 닫습니다.

## 어떻게 판정하는가

검증 세션이 trace를 읽고 설계와 대조합니다. 규칙을 미리 스크립트로 만들지 않고, 매번 같은 확인을 하게 되면 그것만 스크립트로 굳힙니다.

읽기만으로는 차단이 되는지 모릅니다. 에이전트가 어기려고 하지 않으면 `deny`도 `allow`도 찍히지 않습니다.
그래서 headless run에는 일부러 어기는 입력(예: reviewer가 판정 파일 밖을 쓰거나, worker가 git 이력을 바꾸는 명령을 돌림)을 넣고 `tool` `deny` 줄을 확인합니다.

## eval — 실제 모델로 run을 끝까지

`claude plugin test`는 모델 없이 훅을 시험합니다. 실제 모델이 run을 끝까지 해내는지는 `eval/`이 봅니다.
모델 출력은 매번 다르므로 한 번의 성패가 아니라 여러 번 돌린 통과율로 봅니다. 설계와 결정은 이슈 #6에 있습니다.

```sh
cd eval && npm install                             # 처음 한 번
node eval/run.ts                                   # case 전부, 각 3회
node eval/run.ts order-total --runs 1 --parallel 1 # case 하나, 한 번
node eval/retro.ts                                 # 회고 eval
node eval/knowledge.ts                             # 지식 eval
node eval/android.ts                               # Android e2e eval (에뮬레이터 필요)
```

인증은 `claude setup-token`으로 만든 토큰을 `CLAUDE_CODE_OAUTH_TOKEN`이나 `~/.rein-eval-token`에 둡니다.

- **run eval**(`run.ts`) — `eval/fixture/` 앱을 임시 폴더에 복사해 `eval/cases/<이름>/request.md`로 `/rein:autopilot`을 돌립니다. spec 질문에는 사용자 시뮬레이터가 `intent.md`만 근거로 답합니다. 사람만 하는 화면 배치 확인은 러너가 대신 체크합니다. run이 끝까지 닫히고, 그 밖의 `halt`와 `error`가 없고, 커밋이 있고, 남긴 코드가 숨긴 인수 테스트(`accept.test.js`)를 통과하면 통과입니다. 세션의 홈을 임시 폴더로 두어 실제 `~/.rein`·허브에 닿지 않고, 모델이 인수 테스트를 보지 못하게 `eval/`을 뺀 플러그인 사본을 씁니다. 인수 테스트는 HTTP 응답만 봅니다 — 모델이 새로 만들 함수 이름에 기대면 맞게 고친 run도 실패합니다.
- **회고 eval**(`retro.ts`) — eval run은 작아서 회고가 긴 run의 중간을 놓치는지(이슈 #8) 볼 수 없습니다. 원인과 남기면 안 되는 말을 심은 긴 run을 지어내 회고만 돌리고, 심은 원인을 모두 잡고 남기면 안 되는 말은 거르는지 봅니다.
- **지식 eval**(`knowledge.ts`) — 도메인 지식이 실제 세션에서 읽히는지, 지식과 코드가 다를 때 회고가 고치기 후보로 남기는지 봅니다.
- **Android e2e eval**(`android.ts`) — 통합 qa에서 `/rein:e2e`를 기다리는 run을 지어내, Android 앱 확인 항목을 에뮬레이터에서 실제로 돌립니다. 훅이 에뮬레이터를 준비하고, `rein:adb-driver`가 하네스로 조작하고, `rein:ego-judge`가 증거로 판정합니다. 앱은 에뮬레이터에 처음부터 있는 설정 앱이라 빌드가 없습니다. 항목마다 받아야 할 판정(통과할 수 없는 항목은 실패)이 나오고, 한글 입력이 화면 트리에 보이면 통과입니다. 에뮬레이터를 같이 쓰므로 한 번에 하나씩 돕니다.

결과는 `eval/results/` 아래 실행마다의 폴더(`summary.md`와 run마다의 기록)이고, 커밋하지 않습니다. 세부 판정 조건은 각 스크립트에 있습니다.

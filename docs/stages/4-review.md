# 4. review — 리뷰

바뀐 코드를 읽기만 하고 판정합니다. 테스트는 qa의 일이라 reviewer는 읽기 명령과 읽기 전용 git 말고는 실행하지 않습니다.
코드를 쓴 세션이 채점하지 않도록 판정은 `rein:reviewer`만 합니다. 메인 세션이 판정 파일을 써도 run은 옮겨지지 않습니다.
설계는 사람이 승인하지 않으므로, 설계가 룰·영향 범위·spec에 맞는지도 여기서 봅니다.

에이전트 지시: [skills/review/SKILL.md](../../skills/review/SKILL.md) · [agents/reviewer.md](../../agents/reviewer.md) · [agents/review-splitter.md](../../agents/review-splitter.md)

## 흐름

1. 훅이 기록에서 reviewer의 프롬프트를 씁니다. 바뀐 파일(build 동안 훅이 기록한 쓰기), 그 파일에 걸리는 룰, 설계(`agent/plan.md`, `agent/deviations.md`), `1-spec.md`가 들어갑니다.
2. reviewer가 `review.md`에 설계 대조, 룰 체크, 정확성, spec 대조를 판정합니다. 완료 판정 줄이 실제로 참인지는 보지 않고, 테스트와 e2e 확인이 그것을 덮는지만 봅니다. 참인지는 통합 qa가 봅니다.
3. 훅이 `review.md`를 읽고 run을 옮깁니다. 모두 통과면 qa, 실패면 build(planner가 설계를 고칠지 먼저 정하고 worker가 고침)입니다. 실패가 숨은 상한에 닿으면 review에 멈추고 메인 세션이 사용자와 정합니다.

## 기계 검사 (precheck)

`.rein/config.json`에 `precheck`(수십 초 안에 끝나는 컴파일·타입 검사)가 있으면, reviewer를 띄우기 전에 훅이 그 명령을 각 워크트리에서 돌립니다. 실패하면 리뷰 없이 `agent/precheck.md`를 들고 build로 돌아갑니다.
컴파일 오류가 리뷰를 한 바퀴 다 돈 뒤 qa에서야 드러나 build·review·qa를 여러 번 오가는 일을 막으려는 것입니다.

## 나눈 리뷰

바뀐 파일이 10개 이상이면 reviewer 하나가 읽기에 너무 커서 나눕니다(바뀐 파일 122개인 run에서 reviewer 하나가 컨텍스트 43만 토큰을 쓴 일이 있었습니다).
`rein:review-splitter`가 함께 읽어야 판정할 수 있는 파일끼리(호출하는 쪽과 불리는 쪽, 화면과 그 뒤의 서버 코드, 테스트와 대상) 묶고, 묶음마다 reviewer가 동시에 판정합니다. 묶음 사이에 걸친 문제는 묶음 구성으로만 막습니다. 따로 보는 reviewer는 없습니다.
build를 다녀온 재리뷰는 실패한 묶음과 그 뒤 파일이 바뀐 묶음만 다시 봅니다.

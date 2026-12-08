# 2. build — 설계와 구현

승인된 spec을 설계하고 코드로 옮깁니다. 설계는 `rein:planner`가 `agent/plan.md`에 쓰고, 코드와 테스트는 `rein:worker`가 씁니다. 메인 세션은 진행만 합니다. 설계와 구현은 run에서 가장 무거운 일이라 둘 다 메인 세션의 맥락 밖에서 합니다.

설계를 사람이 승인하는 관문은 없습니다. 사람이 승인하는 기준은 spec 하나이고, 독립 `rein:reviewer`가 review 단계에서 변경을 설계·룰·spec에 대어 봅니다. 사람은 build가 통과할 때마다 훅이 쓰는 diff 화면(`2-build.html`)으로 변경 자체를 봅니다.

에이전트 지시: [skills/build/SKILL.md](../../skills/build/SKILL.md) · [agents/planner.md](../../agents/planner.md) · [agents/worker.md](../../agents/worker.md)

## 흐름

1. 사용자의 `/rein:build`가 `1-spec.md` 승인입니다. 훅이 세션 루트 저장소와 spec `## 영향 범위`가 가리키는 저장소마다 run의 워크트리를 만듭니다(spec의 `브랜치:`가 있는 저장소는 그 브랜치에서, 나머지는 지금 HEAD에서). 세션은 메인 작업 트리에 머뭅니다.
2. 메인 세션이 `rein:planner`를 띄웁니다. planner는 대화를 보지 않습니다. 메인 세션은 spec 승인 뒤 사용자가 덧붙인 말만 프롬프트에 적고, spec·워크트리·동결된 룰·도메인 지식은 훅이 붙입니다. planner가 config가 없는 저장소나 사람에게 물을 것을 돌려주면, 메인 세션이 `rein:setup`이나 사용자 질문으로 풀고 planner를 이어 갑니다.
3. 메인 세션이 `rein:worker`를 띄웁니다. worker의 과제는 훅이 `agent/plan.md`에서 통째로 씁니다. worker가 코드와 테스트를 쓰고 돌린 뒤 `agent/deviations.md`(설계와 다르게 한 것, 없으면 `없음`)를 쓰면 build가 끝난 것입니다.
4. 메인 세션이 `advance`를 부르면 훅이 설계를 다시 읽고, run의 변경을 봉인하고, `2-build.html`을 쓰고, run을 review로 옮깁니다. 아무에게도 묻지 않습니다.

planner나 worker가 완료 판정 줄 자체가 틀렸다고 알리면, 메인 세션은 `goto spec`으로 되돌려 사용자에게 다시 승인받습니다.

## agent/plan.md

에이전트가 읽는 설계 노트입니다. 예상 diff와 함수 본문은 넣지 않고, 여러 파일이 같이 쓰는 접점만 짧은 코드 조각으로 적습니다. 테스트, e2e 확인, 완료 판정을 무엇으로 덮을지도 planner가 정합니다. e2e 확인은 변경이 만드는 것만 봅니다. 변경 전과 같아야 하는 화면을 따로 확인하는 항목(대조 검사)은 두지 않습니다. 그 기대는 지금 모습을 글로 옮겨야 해서 틀리기 쉽고, 변경이 건드리지 않는 곳은 영향 범위와 reviewer가 지키기 때문입니다. 무엇을 어떤 절에 쓰는지는 [agents/planner.md](../../agents/planner.md)에 있습니다.

훅은 worker를 띄울 때와 build가 통과할 때 이 파일을 읽어, run이 다룰 파일과 저장소, 넘길 파일, e2e 확인, 배치 대조를 얻습니다. 읽을 수 없으면 거부합니다. 설계가 좋은지(테스트, 영향 범위, 룰, spec 요구)는 훅이 아니라 reviewer가 판단합니다.

## worker가 묶이는 것

worker는 무엇이든 쓰고 Bash로 테스트·컴파일 등 어떤 명령이든 돌릴 수 있습니다(다른 명령 실행 도구는 막습니다). 설계 밖 파일도 막지 않고, run의 변경으로 기록해 diff 화면에 표시합니다.
막는 것은 한 번 잘못 쓰면 번지는 것뿐입니다: `.git` 안, `.rein/config.json`, 승인된 `1-spec.md`, git의 이력·브랜치 쓰기. 커밋은 사용자가 승인한 뒤 land가 합니다.

메인 세션은 환경(로컬 설정, 보조 스크립트, 설계 밖 fixture)을 고쳐도 됩니다. 리뷰·커밋 대상이 아닙니다. 설계 파일을 메인 세션이 고치면 run의 변경으로 기록되어 리뷰에 들어갑니다.

## 실패가 돌아오는 경우

review·qa·통합 qa의 실패는 모두 build로 돌아옵니다. 실패 원인을 구현·설계로 나누지 않습니다.

메인 세션이 새 planner를 띄우면 훅이 실패 파일을 알려 줍니다. planner는 설계를 고칠지 먼저 판단해, 그대로면 `설계 수정: 없음`, 고치면 바뀌는 줄만 고칩니다. 그 뒤 worker가 실패를 고칩니다. 재시도마다 실패가 `fails.md`에 쌓여 planner·review·qa가 앞선 시도를 모두 봅니다.

끝없이 돌지 않게 숨은 상한이 있습니다. spec 승인이나 `goto` 뒤 다섯 번째 실패부터 훅은 실패한 단계에서 run을 멈추고(`failure-route`), 메인 세션이 사용자와 build를 다시 시도할지 정합니다.

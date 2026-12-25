# 용어

Rein의 지침(스킬·에이전트·훅 문구)과 문서를 고치거나 번역할 때 쓰는 이름입니다. 같은 것은 늘 같은 이름으로 부릅니다.
실행 중인 에이전트에는 넣지 않습니다. 에이전트가 알아야 할 뜻은 쓰는 자리에 적습니다.

도구·에이전트 이름, 파일 이름, 상태값과 답 라벨(`열림`, `보류`, `승인`), `1-spec.md`의 절 제목은 어느 언어로 쓰든 그대로 둡니다.

| 한국어 | 영어 | 뜻 |
|---|---|---|
| 완료 판정 | completion line | `1-spec.md`의 `## 완료 판정` 한 줄. 끝난 상태를 말한다 |
| 완료 판정 대조 | completion check | 통합 qa에서 변경과 증거를 완료 판정에 대어 보는 일. 그 줄 자체가 아니다 |
| 차원 | dimension | 채점이 점수를 매기는 갈래(문제, 완료 판정, 경계 조건, 현행 동작, 영향 범위). 「항목」이라고 하지 않는다 |
| 모호도 | ambiguity | 채점 결과. 낮을수록 좋다 |
| 프런티어 | frontier | `## 결정 트리`에서 지금 물을 수 있는 줄 |
| 기획서 | planning document | 요청과 함께 온 문서나 그림 |
| as-is / to-be | as-is / to-be | 화면의 지금 모습 / 바뀐 뒤 모습 |
| 핀 | pin | to-be 위에 붙는 표시. 물을 것, 미해결 질문, 정한 규칙 |
| 설계, 설계 노트 | the design, design note | 설계는 어떻게 만들지 정한 내용, 설계 노트는 그것을 적은 `agent/plan.md` |
| 설계와 다르게 한 것 | deviation | worker가 설계와 달리 만들어 `agent/deviations.md`에 남긴 것 |
| 넘길 것 | handoff | 사용자가 저장소 밖에서 손으로 적용하는 파일. `handoff/`에 둔다 |
| 판정, 판정 파일 | verdict, verdict file | 에이전트가 내린 결론과 그것을 적은 파일 |
| 작업 qa | work qa | config의 `qa` 명령을 훅이 돌리는 층 |
| 통합 qa | integration qa | e2e 항목, 배치 대조, 완료 판정 대조를 하는 층(`qa-integration`) |
| e2e 항목 | e2e check | 설계가 정한 화면 확인 하나. ego 브라우저로 돌리면 영어로 ego check라고도 한다 |
| 배치 대조 | layout check | 만든 화면의 배치를 to-be와 비교하는 일 |
| 증거 | evidence | e2e 항목을 돌리며 남긴 기록. 판정은 이것만 보고 한다 |
| 멈춤 | halt | 훅이 run을 세운 상태. 사용자가 미루는 `보류`와 다르다 |
| 워크트리 | worktree | run이 코드를 고치는 git worktree |
| 메인 작업 트리 | main working tree | 저장소의 원래 작업 트리. 세션은 여기에 머문다 |
| run 폴더 | run folder | run의 산출물이 있는 `~/.rein/<project>/<state>/<slug>/` |
| 메인 세션 | main session | 사용자와 대화하며 run을 진행하는 세션 |
| 프레임 | the frame | 산출물을 보는 로컬 뷰어 |
| 도메인 지식 / 룰 | domain knowledge / rules | 허브 카탈로그에서 받은 사실 / review가 지켰는지 보는 규칙 |
| 추가 기록 | followup record | run이 열린 뒤 들어온 회의·문의·요청 |

// The 워크플로우 안내 page of the frame: an overview of the stages a run goes
// through (#~guide) and, for each stage, the steps inside it with who takes
// each one (#~guide/<stage>). The text follows the skills and hooks; it reads no run.
// docs/workflow.html draws the same page for GitHub Pages.
"use strict"

const Guide = (() => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c])
  // `code` in the text is set in the mono face
  const fmt = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>")

  const WHO = { me: "나", rein: "Rein 메인 세션", agent: "서브에이전트", hook: "훅 검사" }
  const br = (text) => ({ loop: false, text })
  const lp = (text) => ({ loop: true, text })
  // a way back inside the stage: from this step to step `to` (0-based; the same step when it repeats itself)
  const ring = (to, text) => ({ loop: true, to, text })

  // wait / waitAuto: where the run waits for the person, in a /rein:spec run and an autopilot run
  // you / youAuto: what the person does there
  const STAGES = [
    {
      id: "spec", ko: "명세", wait: "질문 · /rein:build", waitAuto: "질문만",
      does: "무엇을 해결할지와 지금 동작을 1-spec.md에 정리합니다.",
      you: "질문에 답하고 /rein:build로 승인", youAuto: "질문에만 답",
      lead: "요청을 「무엇을 해결할지」와 「지금 어떻게 동작하는지」로 `1-spec.md`에 정리합니다. 해결 방법은 다음 단계 build의 몫입니다.",
      auto: "질문은 그대로 옵니다. 승인은 건너뛰고 build로 갑니다.",
      steps: [
        { who: "me", title: "/rein:spec <요청> 입력", sub: "작은 작업이면 /rein:autopilot <요청>", side: [br("프레임 「새 요청」에서 썼다면 「Claude에게 전송」이 복사한 명령을 붙여 넣기")],
          what: "run을 여는 명령입니다. 기획서나 캡처가 많은 요청은 프레임의 「새 요청」 페이지에서 쓰고 전송하면 명령이 복사됩니다. 그 페이지에서 작업할 브랜치도 정할 수 있습니다.",
          todo: "요청 한 줄을 입력하거나, 복사된 명령을 붙여 넣습니다.", see: "터미널에 run 시작 안내", files: "request.md" },
        { who: "rein", title: "run 열기", sub: "rein:slug가 이름을 짓고, run 폴더를 만들고, 룰을 지금 상태로 고정", side: [br("저장소가 Rein 설정 전이면 /rein:setup으로 검증 명령을 정한 뒤 다시 엶")],
          what: "slug를 만든 뒤 run을 엽니다. 프로젝트 룰과 공용 룰을 이때 고정하므로, run 도중 룰 파일이 바뀌어도 이 run에는 영향이 없습니다.",
          todo: "setup이 검증 명령을 물으면 확인합니다.", see: "프레임 위에 run 탭이 생기고 상태는 「진행 중」", files: "~/.rein/<project>/active/<slug>/", note: "한 세션은 run 하나만 쥡니다." },
        { who: "rein", title: "코드를 읽고 1-spec.md 초안", sub: "전제 확인 · 현행 동작 · 완료 판정 · 영향 범위 · 범위 · 요구사항", side: [br("요청이 코드와 다르면 다른 질문보다 먼저 물음")],
          what: "요청의 주장을 코드로 확인합니다. 버그면 실제로 나는지, 새 기능이면 이미 있는지 봅니다. 지금 동작은 `path:line`과 함께 적고, 완료 판정은 관찰할 수 있는 한 줄로 씁니다.",
          todo: "전제가 어긋난다는 질문이 오면 그것부터 답합니다.", see: "프레임 탐색기에 1-spec.md", files: "1-spec.md" },
        { who: "agent", title: "rein:collator 기획서 대조", sub: "기획서가 있을 때만. 빠지거나 틀린 요구사항을 찾음", side: [],
          what: "대화를 보지 않고 `1-spec.md`와 기획서만 읽습니다. 줄이 없는 요구사항과 기획서와 다른 줄을 답하고, 메인 세션이 `## 요구사항`에 반영합니다.",
          todo: "없음", see: "1-spec.md의 ## 요구사항에 기획서 줄이 채워짐", files: "brief/ (기획서 사본)" },
        { who: "agent", title: "첫 그림 1-mockup.html", sub: "화면 배치가 바뀔 때만. rein:as-is가 지금 화면, rein:sketcher가 바뀐 화면", side: [br("기획서 그림이 있으면 rein:layout-verifier가 배치를 비교"), ring(4, "rein:mockup-checker가 to-be 화면이 깨졌는지 봄. 깨졌으면 다시 그림"), br("출력물(인쇄 양식·PDF·메일)이 바뀌면 메인 세션이 전후 비교 페이지를 따로 만듦")],
          what: "as-is는 코드와 도메인 지식으로 지금 화면 전체를, sketcher는 `1-spec.md`와 기획서 그림으로 바뀐 화면 전체를 그립니다. 훅이 둘을 합쳐 `1-mockup.html`을 씁니다. 도메인에 그 앱의 샘플(`/rein:sample`)이 있으면 실제 CSS와 화면 틀로 그려지고, 없으면 메인 세션이 한 줄 알립니다. 아직 정하지 않은 곳에는 ? 핀이 붙습니다.",
          todo: "지금 화면이 실제와 다르면 말하고, 고칠 곳에는 코멘트를 답니다.", see: "프레임에서 1-mockup.html이 열림. 화면의 원본 보기를 누르면 기획서가 옆에 열림", files: "1-mockup.html" },
        { who: "agent", title: "rein:grader 채점", sub: "1-spec.md만 읽고 모호도를 계산", side: [br("모호도 0.25 이하이고 범위 표가 다 차고 묻지 않은 결정이 없으면 「승인 전 확인」으로")],
          what: "문제, 완료 판정, 경계 조건, 현행 동작, 영향 범위를 차원마다 매기고 작업 유형별 가중치로 모호도를 냅니다.",
          todo: "없음", see: "—", files: "agent/grade.md", note: "채점자는 대화를 보지 않습니다. 답은 1-spec.md에 적혀야 점수에 들어갑니다." },
        { who: "me", title: "질문에 답하기(서로 기대지 않는 것은 최대 셋씩 함께)", sub: "앞선 결정이 정해진 질문부터. 추천안이 첫 선택지", side: [ring(5, "결정 3개가 닫힐 때마다 다시 채점"), br("「충분」이면 남은 빈칸을 미해결 질문으로 넘김"), br("「나중에」라고 한 질문은 미해결 질문으로")],
          what: "질문은 화면에 보이는 말로, 지금 동작과 바뀔 점을 먼저 적습니다. 배경을 알아야 고를 수 있는 질문은 질문 창 대신 글로 설명한 뒤 묻습니다. 아직 그리지 않은 화면을 물을 때는 그 화면을 먼저 목업에 그리고 노란 핀을 가리켜 묻습니다. 답은 바로 `1-spec.md`에 들어가고, 화면이 바뀌는 답이면 sketcher가 목업을 다시 그립니다.",
          todo: "선택지를 고르거나 직접 답합니다. 목업 코멘트도 이때 답니다.", see: "터미널의 질문, 프레임에서 다시 그려지는 목업", files: "1-spec.md, 1-mockup.html 갱신", note: "질문 수에는 상한이 없습니다." },
        { who: "hook", title: "승인 전 확인", sub: "완료 판정 · 참조 · 영향 범위, 최신 채점, 코멘트 반영", side: [ring(7, "빠진 것이 있으면 메인 세션이 채우고 다시 확인"), br("정한 브랜치가 어느 저장소에도 없으면 멈춤")],
          what: "훅이 완료 판정 줄, 참조, 영향 범위가 있는지, 마지막 채점이 지금 파일에 대한 것인지, 보낸 코멘트가 모두 반영됐는지 봅니다.",
          todo: "없음", see: "통과하면 승인 요청 메시지. 「문서와 다르게 정한 것」과 미해결 질문이 함께 나옴", files: "—" },
        { who: "me", title: "읽고 /rein:build로 승인", sub: "run이 나를 기다림. 새 세션이면 /rein:build <slug>", side: [ring(5, "고칠 곳을 말하면 1-spec.md를 고치고 다시 채점")],
          what: "`/rein:build` 입력이 곧 승인입니다. 에이전트는 스스로 승인할 수 없습니다. 코드를 쓰기 전에 사람이 승인하는 것은 이 spec 하나이고, 승인된 `1-spec.md`는 고정됩니다.",
          todo: "1-spec.md와 1-mockup.html을 읽고 /rein:build를 입력합니다. 고칠 점은 말로 합니다.", see: "프레임 run 탭에 「질문」 표시", files: "—", note: "승인 뒤 1-spec.md가 바뀌면 다시 승인받습니다. 결과를 보고 사용자가 직접 바꿔 달라고 한 것은 그 줄만 고쳐 build로 갑니다(화면 배치가 바뀌면 다시 승인)." },
      ],
    },
    {
      id: "build", ko: "설계·구현", wait: "", waitAuto: "",
      does: "agent/plan.md에 설계하고, 워크트리에서 코드와 테스트를 씁니다.",
      you: "", youAuto: "",
      lead: "승인된 spec을 설계하고 코드로 옮깁니다. 설계를 사람이 승인하는 관문은 없습니다. 독립 reviewer가 다음 단계에서 변경을 설계·룰·spec에 대어 봅니다.",
      auto: "build는 어느 run에서도 사람을 기다리지 않습니다. planner가 사람에게 묻는 질문만 옵니다.",
      steps: [
        { who: "agent", title: "rein:planner 설계", sub: "변경 요약 · 결정 사항 · 상세 설계 · 영향 범위 · e2e 확인 · 완료 판정 덮기", side: [br("config 없는 저장소는 rein:setup이 확인받고 만듦"), br("spec이 정했어야 할 것은 사용자에게 물음"), br("완료 판정 줄이 틀렸으면 spec으로 돌아가 다시 승인")],
          what: "planner는 대화를 보지 않고 spec, 고정된 룰, 도메인 지식, 코드만 읽습니다. 파일마다 할 일과 테스트, 통합 확인에서 볼 e2e 항목, 완료 판정을 무엇으로 보일지도 여기서 정합니다.",
          todo: "질문이 오면 답합니다. 먼저 적용할 파일을 알려 주면 실행하고 답합니다. 그 밖에는 없습니다.", see: "—", files: "agent/plan.md, 먼저 적용할 파일은 handoff/", note: "설계는 사람이 승인하지 않습니다." },
        { who: "hook", title: "worker를 띄우기 전 설계 읽기", sub: "파일이 저장소 안인지, config, e2e 앱, 배치 대조", side: [br("설계가 고치는 저장소마다 쓸 수 있는 .rein/config.json이 있어야 함")],
          what: "훅이 `agent/plan.md`를 읽고, 읽을 수 없으면 worker를 띄우지 않습니다. 읽으면 worker의 지시를 통째로 씁니다.",
          todo: "없음", see: "—", files: "—" },
        { who: "hook", title: "워크트리 만들기", sub: "설계가 고치는 저장소에만, spec이 정한 브랜치에서(없으면 지금 HEAD에서)", side: [],
          what: "run은 자기 git 워크트리에서 작업합니다. 메인 작업 트리의 커밋 안 된 변경은 들어가지 않고, 같은 저장소에서 run 여러 개를 돌려도 변경이 섞이지 않습니다. 만든 뒤 config의 `worktree.setup`을 한 번 돌립니다. config에 `ports`가 있으면 이 run만 쓸 빈 포트도 여기서 정합니다.",
          todo: "setup이 실패하면 알림이 옵니다. run은 그대로 진행합니다.", see: "—", files: "<저장소>/.claude/worktrees/<slug>, 브랜치 rein/<slug>", note: "세션은 워크트리에 들어가지 않고 메인 작업 트리에 머뭅니다." },
        { who: "agent", title: "rein:worker 코드·테스트", sub: "바꾸기 전에 테스트가 실패하는지 먼저 확인", side: [],
          what: "worker가 워크트리에서 코드와 테스트를 쓰고 직접 돌립니다. 설계와 다르게 한 것은 이유와 함께 `agent/deviations.md`에 적고, 이 파일을 쓰는 것이 끝났다는 신호입니다.",
          todo: "없음", see: "—", files: "워크트리의 코드, agent/deviations.md", note: "git commit·push 같은 이력 쓰기는 막혀 있습니다. 커밋은 land가 합니다." },
        { who: "hook", title: "변경 봉인과 2-build.html", sub: "아무에게도 묻지 않고 review로", side: [ring(0, "설계를 읽을 수 없으면 planner로")],
          what: "훅이 설계를 다시 읽고, 바뀐 파일을 봉인하고, 바뀐 코드를 HEAD와 나란히 보는 `2-build.html`을 씁니다. 그리고 run을 review로 옮깁니다.",
          todo: "원하면 2-build.html로 변경을 봅니다. run은 기다리지 않습니다.", see: "프레임 탐색기의 2-build.html. 설계 밖 파일과 이탈이 표시됨", files: "2-build.html, agent/dev-diff.md" },
      ],
      back: "review · qa · 통합 확인이 실패하면 build로 돌아옵니다. 새 planner가 설계를 고칠지 먼저 정하고(「설계 수정: 없음」이면 그대로), worker가 실패 파일을 읽고 고칩니다. 다섯 번째 실패부터는 실패한 단계에서 멈추고 메인 세션이 판단합니다.",
    },
    {
      id: "review", ko: "리뷰", wait: "", waitAuto: "",
      does: "바뀐 코드를 설계·룰·정확성·spec에 대어 판정합니다.",
      you: "", youAuto: "",
      lead: "바뀐 코드를 읽기만 하고 판정합니다. 코드를 쓴 세션이 채점하지 않도록 판정은 `rein:reviewer`만 합니다. 테스트는 qa의 일입니다.",
      auto: "autopilot에서도 같습니다. review에는 사람 차례가 없습니다.",
      steps: [
        { who: "hook", title: "precheck 명령", sub: "config에 precheck(컴파일·타입 검사)가 있을 때만", side: [lp("실패하면 reviewer 없이 build로")],
          what: "훅이 워크트리마다 precheck 명령을 돌립니다. 컴파일 오류가 리뷰를 다 돈 뒤 qa에서야 드러나 여러 번 오가는 일을 막습니다.",
          todo: "없음", see: "—", files: "agent/precheck.md (실패했을 때)" },
        { who: "agent", title: "rein:review-splitter 묶기", sub: "바뀐 파일이 10개 이상일 때만", side: [],
          what: "함께 읽어야 판정할 수 있는 파일끼리(호출하는 쪽과 불리는 쪽, 화면과 서버 코드, 테스트와 대상) 묶습니다. 묶음마다 reviewer가 동시에 봅니다.",
          todo: "없음", see: "—", files: "agent/review-groups.md" },
        { who: "agent", title: "rein:reviewer 판정", sub: "설계 대조 · 룰 체크 · 정확성 · spec 대조", side: [],
          what: "변경이 상세 설계를 따르는지, 고정된 룰을 지키는지, 추가된 코드에 버그나 보안 문제가 있는지, spec의 영향 범위와 요구가 빠짐없이 수행되는지 봅니다. reviewer는 아무것도 실행하지 않습니다.",
          todo: "없음", see: "—", files: "agent/review.md (나눈 리뷰는 review-<n>.md)" },
        { who: "hook", title: "판정을 읽고 옮기기", sub: "통과면 qa, 실패면 build", side: [lp("실패하면 build로"), ring(2, "형식이 틀리면 reviewer를 다시 띄움"), br("다섯 번째 실패부터는 멈추고 메인 세션이 build로 보냄 · goto spec · park 가운데 고름")],
          what: "`review.md`가 써지는 즉시 훅이 형식과 판정을 읽고 run을 옮깁니다. 형식이 틀리면 review에 머물고 reviewer를 다시 띄웁니다.",
          todo: "멈췄을 때 메인 세션이 판단하지 못하면 묻습니다.", see: "—", files: "—" },
      ],
    },
    {
      id: "qa", ko: "검증", wait: "", waitAuto: "",
      does: "config의 qa 명령을 훅이 돌려 종료 코드로 판정합니다.",
      you: "환경 탓 실패일 때만 「다시 돌림」", youAuto: "환경 탓 실패일 때만 「다시 돌림」",
      lead: "작업 qa입니다. 바뀐 저장소마다 `.rein/config.json`의 `qa` 명령을 훅이 돌립니다. 에이전트는 명령을 돌리지 않고 코드도 고치지 않습니다.",
      auto: "autopilot에서도 같습니다. 환경 탓 실패면 사용자를 기다립니다.",
      steps: [
        { who: "hook", title: "qa 명령 실행", sub: "바뀐 저장소마다 config의 qa 명령을 모두", side: [br("config는 돌릴 때의 내용 그대로. 없거나 쓸 수 없으면 고칠 때까지 멈춤")],
          what: "모두 통과하면 훅이 `qa.md`를 쓰고 통합 확인으로 옮깁니다. 전에 통과한 확인의 파일이 그 뒤 바뀌었으면 rein:impact 판정을 받은 뒤에 옮깁니다. 실패하면 qa에 머물고 전체 출력을 남깁니다.",
          todo: "config 질문이 오면 고릅니다.", see: "—", files: "agent/qa-output.log, agent/qa.md" },
        { who: "agent", title: "rein:triage 실패 가리기", sub: "실패했을 때만. 코드 탓인지 환경 탓인지", side: [lp("코드 탓이면 qa.md를 쓰고 build로")],
          what: "로그와 코드를 읽고 가립니다. 코드 탓이면 실패 내용을 `qa.md`에 쓰고 run은 build로 갑니다.",
          todo: "없음", see: "—", files: "agent/qa.md" },
        { who: "me", title: "환경을 고치고 「다시 돌림」", sub: "환경 탓일 때만. JDK 버전, DB·Docker 미기동, 네트워크 등", side: [ring(0, "고친 뒤 훅이 qa 명령을 다시 돌림")],
          what: "메인 세션이 무엇이 문제인지 알립니다. 고친 뒤 「다시 돌림」을 고르면 훅이 명령을 다시 돌립니다.",
          todo: "환경을 고치고 「다시 돌림」을 고릅니다.", see: "터미널의 질문", files: "—" },
        { who: "agent", title: "rein:impact 영향 판정", sub: "명령이 통과했고, 전에 통과한 확인의 파일이 그 뒤 바뀌었을 때만", side: [],
          what: "build를 다녀와도 전에 통과한 확인은 통과가 유지됩니다. 걸린 파일이 바뀌었으면 run은 qa에 머물고, impact가 diff를 보고 확인마다 영향이 있는지 판정합니다. 판정이 나오면 훅이 체크리스트를 쓰고 통합 확인으로 옮깁니다. 영향이 없으면 체크된 채로 나옵니다.",
          todo: "없음. 다시 보고 싶은 확인은 체크를 풀면 됩니다.", see: "—", files: "agent/impact.md" },
      ],
    },
    {
      id: "e2e", ko: "통합 확인", wait: "체크리스트", waitAuto: "사람 확인 항목만",
      does: "실제 화면에서 확인 항목을 돌리고, 완료 판정 줄이 참인지 대조합니다.",
      you: "직접 테스트 후 /rein:land, 또는 /rein:e2e", youAuto: "사람만 볼 수 있는 항목만 확인",
      lead: "통합 qa(`qa-integration`)입니다. 설계의 e2e 확인 항목을 실제 앱에서 보고, spec의 완료 판정 줄이 이제 참인지 판정합니다.",
      auto: "체크리스트에서 기다리지 않고, 메인 세션이 앱을 띄운 뒤 Ego로 돌립니다. 목업과 대조할 배치 칸, 사람에게 넘긴 로그인, 손으로 볼 항목이 있거나, 메인 세션이 띄울 수 없는 앱이 있으면 멈추고 알립니다.",
      steps: [
        { who: "hook", title: "5-checklist.md 쓰고 멈춤", sub: "설계에 e2e 확인이 있을 때. 페이지별 메뉴 · 할 일 · 기대 결과 · 계정", side: [br("e2e 확인이 없으면 바로 완료 판정 대조로"), br("목업에 바뀐 화면이 있으면 끝에 「배치 <id>」 칸"), br("Android 앱 항목은 그 페이지에 에뮬레이터와 빌드·설치 명령")],
          what: "아무것도 자동으로 돌지 않고 run이 기다립니다. 확인할 앱은 워크트리에서 띄워야 run의 변경이 보입니다. run에 정해진 포트가 있으면 워크트리의 서버를 그 포트로 띄웁니다. 이 안내는 체크리스트 맨 위에도 적힙니다.",
          todo: "체크리스트를 읽습니다.", see: "프레임의 체크리스트 카드. 칸을 누르면 파일에 바로 씀", files: "5-checklist.md" },
        { who: "me", title: "길 고르기", sub: "직접 테스트 후 /rein:land · /rein:e2e로 맡기기 · 문제 말하기", side: [lp("문제를 말하면 「찾은 문제」에 적고 build로")],
          what: "직접 테스트했다면 모든 칸을 체크하고 `/rein:land`를 입력합니다. Android 앱 항목은 빌드·설치 명령으로 에뮬레이터에 올려 확인합니다. `/rein:e2e`는 ego와 에뮬레이터로 돌리고, 이미 체크한 항목은 돌리지 않습니다.",
          todo: "셋 가운데 하나를 합니다. 새 세션이면 명령 뒤에 slug를 붙입니다.", see: "run 탭에 「질문」 표시", files: "5-checklist.md 체크" },
        { who: "agent", title: "e2e 실행", sub: "rein:ego-driver가 ego에서, rein:adb-driver가 에뮬레이터에서 돌리고 rein:ego-judge가 증거로 판정", side: [br("돌리기 전에 앱에 이번 변경이 들어갔는지(워크트리에서 띄웠는지) 메인 세션이 물음"), br("「선행:」이 적힌 항목(배치·다음 날 적재 같은 준비)이 있으면 준비됐는지 먼저 물음"), br("다른 항목과 부딪히는 준비(「선행(나중):」)는 나머지가 끝난 뒤 실패 항목만 다시 돌릴 때"),br("로그인 · 2단계 인증 · 캡차는 사용자에게 넘김"), br("운영 주소면 돌리지 않고 멈춤"), br("배치 칸은 rein:layout-verifier가 목업과 비교"), br("Android 앱 항목은 훅이 에뮬레이터를 켜고 빌드·설치한 뒤 하나씩"), br("에뮬레이터를 켜지 못하거나 빌드가 실패하면 멈춤")],
          what: "driver가 ego 브라우저나 에뮬레이터에서 항목을 돌리며 스크린샷과 증거를 남기고, judge는 증거만 보고 판정합니다. 항목마다 레이아웃도 판정합니다.",
          todo: "앱을 워크트리에서 띄웠는지 물으면 답합니다. 로그인을 넘겨받으면 브라우저나 에뮬레이터에서 합니다.", see: "—", files: "agent/e2e.md, agent/evidence/" },
        { who: "me", title: "실패하면 고르기", sub: "build로 보냄 · 실패 항목만 다시 돌리기 · 기존 동작으로 진행 · 그대로 멈춤", side: [br("배치 체크만 다르면 묻지 않고 build로"), ring(2, "「실패 항목만 다시 돌리기」. 직접 확인한 칸은 체크하고, 기대 문장이 틀렸다면 고쳐서 다시 돌림")],
          what: "어느 항목이 왜 실패했는지 보입니다. 「기존 동작으로 진행」을 고르면 그 때문에 확인되지 않는 완료 판정 조각도 함께 보입니다.",
          todo: "넷 가운데 하나를 고릅니다.", see: "터미널의 질문, 프레임의 증거", files: "—" },
        { who: "agent", title: "rein:reviewer 완료 판정 대조", sub: "spec의 완료 판정 줄이 이제 참인지만", side: [lp("실패하면 멈추고, 사용자와 정해 build · spec · land로 이동")],
          what: "설계의 `## 완료 판정 덮기`를 따라 부분마다 증거를 대고 판정합니다. 통과하면 land로 갑니다.",
          todo: "멈추면 어디로 갈지 정합니다.", see: "—", files: "agent/e2e.md의 ## 완료 판정 대조" },
      ],
    },
    {
      id: "land", ko: "반영", wait: "커밋 승인", waitAuto: "",
      does: "승인받고 워크트리에서 커밋해 메인 작업 트리로 가져옵니다.",
      you: "6-land.md 보고 「커밋」", youAuto: "",
      lead: "끝난 작업을 저장소마다 커밋 하나로 남깁니다. PR과 push는 하지 않습니다.",
      auto: "「커밋」을 묻지 않고 넘기고, 무엇이 어디에 커밋되는지 한 줄로 알립니다.",
      steps: [
        { who: "rein", title: "6-land.md 쓰기", sub: "저장소마다 커밋 메시지와 커밋할 파일", side: [br("세션이 워크트리 안에 있으면 먼저 나옴")],
          what: "메시지는 저장소마다 따로 씁니다. 프로젝트 룰이나 그 저장소 문서에 커밋 규칙이 있으면 따르고, 없으면 기본 형식(참조, 변경 요약, 이유, 변경 전후 동작)으로 씁니다.",
          todo: "없음", see: "프레임 탐색기에 6-land.md", files: "6-land.md" },
        { who: "hook", title: "승인받을 내용 확인", sub: "run을 시작한 브랜치에 넣을 수 있는지", side: [],
          what: "훅이 아무것도 바꾸지 않고, 저장소마다 넣을 브랜치와 커밋 메시지, 커밋할 파일, 커밋하지 않고 워크트리와 함께 지워질 파일을 돌려줍니다.",
          todo: "없음", see: "—", files: "—" },
        { who: "me", title: "「커밋」 또는 「취소」", sub: "run이 나를 기다림. 새 세션이면 /rein:land <slug>", side: [ring(0, "「취소」면 아무것도 커밋하지 않음. 말한 대로 고치고(메시지 등) 다시 물음")],
          what: "메인 세션이 위 내용을 모두 보여 주고 묻습니다. 질문에 2-build.html 경로도 붙어 변경을 한 번 더 볼 수 있습니다.",
          todo: "6-land.md와 파일 목록을 보고 고릅니다.", see: "터미널의 질문", files: "—", note: "Rein 밖에서 이미 커밋했다면 run을 「완료 (Rein 밖에서 반영함)」로 닫아 달라고 말합니다." },
        { who: "hook", title: "커밋하고 가져오기", sub: "워크트리에서 커밋 · run을 시작한 브랜치에 넣기 · 워크트리와 브랜치 지우기", side: [ring(2, "멈추면 메인 작업 트리는 원래대로. 정리한 뒤 다시 물음")],
          what: "저장소마다 차례로 합니다. 메인 작업 트리가 그 브랜치에 있으면 cherry-pick하고, 아니면 메인 작업 트리는 그대로 두고 브랜치만 옮깁니다. 검증은 qa가 했으므로 저장소의 git hook은 끈 채로 돌립니다. 다 들어가면 run이 닫힙니다. 워크트리와 브랜치는 모든 저장소가 들어간 뒤에 지웁니다. 중간에 멈춰 review로 돌아가도 이미 넣은 저장소의 워크트리는 남습니다.",
          todo: "멈추면 안내대로 정리합니다(다른 워크트리가 그 브랜치를 쓰는 중, 같은 파일의 커밋 안 된 변경 등).", see: "run 탭이 「완료」로 바뀜", files: "~/.rein/<project>/complete/<slug>/" },
      ],
    },
    {
      id: "retro", ko: "회고", wait: "후보 고르기", waitAuto: "후보 고르기",
      does: "run의 기록을 읽고 다음에 남길 것을 후보로 씁니다.",
      you: "남길 후보를 고름", youAuto: "남길 후보를 고름",
      lead: "run이 닫히면(land 통과, 커밋할 것 없이 종료, 폐기·완료로 정리) 회고가 run 폴더와 세션 기록을 읽습니다.",
      auto: "autopilot에서도 후보 고르기는 사용자를 기다립니다.",
      steps: [
        { who: "rein", title: "기록 모으기", sub: "실패한 도구 호출과 사용자가 한 말을 몫으로 나눔", side: [],
          what: "trace에서 통과한 호출을 뺀 줄과, 세션 기록에서 사용자가 친 메시지·고른 답·거절하며 한 말을 모아 약 300KB씩 나눕니다. 메인 세션은 자기가 기억하는 문제를 붙이지 않습니다.",
          todo: "없음", see: "—", files: "agent/retro-read/" },
        { who: "agent", title: "rein:retro-reader 읽기", sub: "몫마다 하나씩 동시에", side: [],
          what: "각 reader가 자기 몫을 끝까지 읽고 거부, 실패, 되돌아감, 사용자의 질문과 정정처럼 순탄하지 않았던 일을 시각·위치와 함께 적습니다.",
          todo: "없음", see: "—", files: "agent/retro-read/<n>.md" },
        { who: "agent", title: "rein:retro 후보 쓰기", sub: "도메인 지식 · 하네스 · 도메인 룰", side: [],
          what: "reader 메모를 모두 보고 같은 원인은 후보 하나로 합칩니다. 지식이나 룰을 직접 고치지 않습니다.",
          todo: "없음", see: "프레임에서 land 단계 파일로 7-retro.md", files: "7-retro.md" },
        { who: "me", title: "남길 후보 고르기", sub: "한 번에 여럿. 지식 후보는 넣을 글이 그대로 보임", side: [br("고르지 않은 후보는 「기각」"), br("질문을 닫으면 모두 「후보」로 남음")],
          what: "고른 도메인 지식은 메인 세션이 그 자리에서 넣고 허브로 보냅니다. 고른 하네스·룰 후보는 「채택」이 되어 Rein 저장소의 learn이 나중에 처리합니다.",
          todo: "남길 후보를 고릅니다.", see: "터미널의 질문", files: "7-retro.md 갱신", note: "허브로 간 지식은 모든 PC가 받고 다음 run이 믿습니다. 넣을 글을 끝까지 읽고 고릅니다." },
      ],
    },
  ]

  // the ways back drawn on the overview map: the track build..e2e runs around when a check fails,
  // the stages that repeat a step of their own, and the ways back to spec
  const MAP = {
    track: ["build", "e2e"],
    drops: { review: "판정 실패", qa: "코드 탓 실패", e2e: "문제 · 실패" },
    lane: "↺ 고칠 때까지 도는 고리: 실패하면 build로 돌아가 다시 · 다섯 번째 실패부터는 그 단계에서 멈춤",
    self: { spec: "질문 ↔ 채점", qa: "환경 탓이면 다시", e2e: "실패 항목만 다시", land: "취소하면 다시 물음" },
    spec: [["build", "완료 판정 줄이 틀리면 다시 승인"], ["e2e", "완료 판정 대조가 실패하면 사용자와 정해 spec으로"]],
  }

  const ids = STAGES.map((s) => s.id)
  let auto = false // the overview shows an autopilot run
  const picked = {} // stage id -> the step shown in the panel

  const has = (id) => ids.includes(id)
  const href = (id) => "#~guide" + (id ? "/" + id : "")

  function overview() {
    const tog = (a, label) => `<button type="button" data-gauto="${a ? 1 : 0}" class="${auto === a ? "on" : ""}" aria-pressed="${auto === a}">${label}</button>`
    const map = STAGES.map((s, i) => {
      const w = auto ? s.waitAuto : s.wait
      return `<div class="gcol"><a class="gnode${w ? " wait" : ""}" href="${href(s.id)}"><span class="num">${i + 1}</span><span class="id">${s.id}</span><span class="ko">${s.ko}</span></a>` +
        (w ? `<span class="gwait"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>${esc(w)}</span>` : `<span class="gauto">자동</span>`) + `</div>`
    }).join("")
    const cards = STAGES.map((s, i) => {
      const y = auto ? s.youAuto : s.you
      return `<a class="gcard" href="${href(s.id)}"><span class="h"><span class="id">${i + 1} ${s.id}</span><b>${s.ko}</b></span>` +
        `<span class="does">${fmt(s.does)}</span><span class="you${y ? "" : " none"}">${y ? "내 차례: " + esc(y) : "내 차례 없음 · 자동"}</span><span class="go">흐름 보기 →</span></a>`
    }).join("")
    return `<div class="gpage">` +
      `<div class="ghead"><div><h1>Rein 워크플로우</h1><p>run 하나가 요청에서 커밋까지 가는 길입니다. 단계를 누르면 그 단계 안의 흐름이 열립니다.</p></div>` +
      `<div class="gtog" role="group" aria-label="진행 방식">${tog(false, "/rein:spec 기본")}${tog(true, "/rein:autopilot")}</div></div>` +
      `<section class="gmap" aria-label="단계 흐름"><div class="gmapin"><div class="grow">${map}</div></div>` +
      `<div class="glegend"><span><i class="sw wait"></i>run이 나를 기다리는 곳</span><span><i class="sw back"></i>실패해서 되돌아가는 길</span><span><i class="sw tospec"></i>spec으로 돌아가 다시 승인</span><span class="lp">↺ 단계 안에서 되풀이</span><span>워크트리는 spec 승인 때 생기고, land에서 메인 작업 트리로 들어옵니다</span></div></section>` +
      `<section class="gcards" aria-label="단계 요약">${cards}</section>` +
      `<section class="gany" aria-label="언제든">` +
      `<div><b>새 세션에서 이어 가기</b><span>기다리는 단계의 명령 뒤에 slug를 붙입니다. <code>/rein:build order-list-filter</code></span></div>` +
      `<div><b>추가 기록</b><span>run이 열린 뒤 들어온 회의 · 문의 · 추가 요청은 프레임의 「추가 기록」에 남기거나, 세션에 기록해 달라고 말합니다. 반영 필요 기록은 <code>/rein:followup order-list-filter</code>를 입력하면 메인 세션이 spec에 반영합니다. 승인 뒤라면 글자 · 메시지 같은 작은 변경은 그 줄만 고쳐 build로 보내고, 화면 부품이 바뀌면 spec에서 다시 승인받습니다.</span></div>` +
      `<div><b>보류 · 폐기 · 완료</b><span>멈추거나 그만두고 싶다고 말하면 메인 세션이 보류, 폐기, 완료(Rein 밖에서 반영함) 가운데 묻고 run을 정리합니다. 폐기는 워크트리와 브랜치도 지웁니다. 보류한 run은 새 세션에서 이어 갈 수 있습니다.</span></div>` +
      `</section></div>`
  }

  function stagePage(id) {
    const at = ids.indexOf(id)
    const s = STAGES[at]
    const sides = loopsOf(s)
    const sel = Math.min(picked[id] || 0, s.steps.length - 1)
    const chain = STAGES.map((c) => `<a href="${href(c.id)}" class="${c.id === id ? "on" : ""}"${c.id === id ? ' aria-current="page"' : ""}>${c.id}</a>`).join("")
    const steps = s.steps.map((n, i) => `<div class="gstep">` +
      `<button type="button" class="gnodeb w-${n.who}${i === sel ? " on" : ""}" data-gstep="${i}" aria-pressed="${i === sel}"><span class="k">${i + 1}</span>` +
      `<span class="t"><span class="who">${WHO[n.who]}</span><b>${esc(n.title)}</b><span class="sub">${esc(n.sub)}</span></span></button>` +
      (n.side.length ? `<div class="gside">${n.side.map((b) => `<span class="${b.loop ? "lp" : "br"}">${b.to != null ? "↺" : b.loop ? "↩" : "↳"} ${esc(b.text)}</span>`).join("")}</div>` : "") +
      `</div>`).join(`<div class="glink"></div>`)
    const next = STAGES[at + 1]
    const end = next
      ? `<a class="gnext" href="${href(next.id)}"><span><code>${at + 2} ${next.id}</code> ${next.ko}로 넘어감</span><span>다음 단계 →</span></a>`
      : `<a class="gnext" href="${href("")}"><span>run이 끝남</span><span>개요로 →</span></a>`
    const c = s.steps[sel]
    const row = (label, v, cls) => `<div class="${cls || ""}"><span class="l">${label}</span><span>${fmt(v)}</span></div>`
    const panel = `<aside class="gpanel" aria-label="고른 걸음"><div class="top"><span class="k">${sel + 1}</span><span class="who w-${c.who}">${WHO[c.who]}</span></div>` +
      `<h2>${esc(c.title)}</h2><p>${fmt(c.what)}</p>` +
      `<div class="rows">${row("내가 할 일", c.todo, "todo")}${row("화면에 보이는 것", c.see)}${row("파일", c.files, "files")}` +
      (c.note ? `<div class="note">${fmt(c.note)}</div>` : "") + `</div>` +
      `<div class="auto"><b>autopilot에서는</b> ${fmt(s.auto)}</div>` +
      `<div class="nav"><button type="button" data-gmove="-1"${sel === 0 ? " disabled" : ""}>◀ 이전 걸음</button><button type="button" class="pri" data-gmove="1"${sel === s.steps.length - 1 ? " disabled" : ""}>다음 걸음 ▶</button></div></aside>`
    return `<div class="gpage">` +
      `<div class="gbar"><nav class="gcrumb" aria-label="위치"><a href="${href("")}">← 워크플로우</a><span>/</span><span>${at + 1} ${s.id} ${s.ko}</span></nav><nav class="gchain" aria-label="단계">${chain}</nav></div>` +
      `<div class="gtitle"><h1>${s.id} · ${s.ko}</h1><p>${fmt(s.lead)}</p></div>` +
      `<div class="gwho"><span><i class="sw w-me"></i>내가 하는 일</span><span><i class="sw w-rein"></i>Rein 메인 세션</span><span><i class="sw w-agent"></i>서브에이전트</span><span><i class="sw w-hook"></i>훅 검사</span><span class="lp">↺ 이 단계 안에서 되풀이</span><span class="lp">↩ 다른 단계로 돌아감</span></div>` +
      `<div class="gflow"><section class="gsteps${sides.some((l) => l.right) ? " rl" : ""}${sides.some((l) => !l.right) ? " ll" : ""}" aria-label="${s.id} 흐름">${steps}<div class="glink"></div>${end}` +
      (s.back ? `<div class="gbackn"><b>↩ 실패가 돌아오면</b> ${fmt(s.back)}</div>` : "") + `</section>${panel}</div></div>`
  }

  // the in-stage loops of a stage, each with the side of the steps it is drawn on:
  // the shortest on the right, one that would meet a loop already there on the left
  function loopsOf(s) {
    const all = []
    s.steps.forEach((n, from) => n.side.forEach((b) => { if (b.to != null) all.push({ from, to: b.to }) }))
    all.sort((a, b) => (a.from - a.to) - (b.from - b.to))
    const right = []
    for (const l of all) {
      l.right = !right.some((r) => l.to <= r.from && r.to <= l.from)
      if (l.right) right.push(l)
    }
    return all
  }

  // svg pieces; the colors come from app.css so the dark theme follows
  const MARK = `<defs><marker id="gmk-b" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="mb" d="M0 0L10 5L0 10z"/></marker>` +
    `<marker id="gmk-s" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="ms" d="M0 0L10 5L0 10z"/></marker>` +
    `<marker id="gmk-f" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="mf" d="M0 0L10 5L0 10z"/></marker></defs>`
  const P = (d, cls, mark) => `<path class="${cls}" d="${d}"${mark ? ` marker-end="url(#gmk-${mark})"` : ""}/>`
  const T = (x, y, text, cls, anchor) => `<text class="${cls}" x="${x}" y="${y}" text-anchor="${anchor || "middle"}">${esc(text)}</text>`
  const n1 = (v) => Math.round(v * 10) / 10
  // a path through points with rounded corners
  function bend(pts, r = 10) {
    let d = `M${n1(pts[0][0])} ${n1(pts[0][1])}`
    for (let i = 1; i < pts.length - 1; i++) {
      const [px, py] = pts[i - 1], [x, y] = pts[i], [nx, ny] = pts[i + 1]
      const a = Math.min(r, Math.abs(x - px) + Math.abs(y - py) - 1), b = Math.min(r, Math.abs(nx - x) + Math.abs(ny - y) - 1)
      d += ` L${n1(x - Math.sign(x - px) * a)} ${n1(y - Math.sign(y - py) * a)} Q${n1(x)} ${n1(y)} ${n1(x + Math.sign(nx - x) * b)} ${n1(y + Math.sign(ny - y) * b)}`
    }
    const [lx, ly] = pts[pts.length - 1]
    return d + ` L${n1(lx)} ${n1(ly)}`
  }
  // a little loop that leaves the edge of a box and comes back into it; up: above the edge, else below
  const curl = (x, y, up) => { const h = up ? -34 : 34; return `M${n1(x - 10)} ${n1(y)} C${n1(x - 30)} ${n1(y + h)} ${n1(x + 30)} ${n1(y + h)} ${n1(x + 12)} ${n1(y + (up ? -3 : 3))}` }
  const layer = (box, w, h, body) => {
    const old = box.querySelector(":scope > .gloops")
    if (old) old.remove()
    box.insertAdjacentHTML("afterbegin", `<svg class="gloops" width="${Math.ceil(w)}" height="${Math.ceil(h)}" aria-hidden="true">${MARK}${body}</svg>`)
  }

  // the overview: the track build..e2e and the other ways back, laid over the stage boxes
  function drawMap(box) {
    const b = box.getBoundingClientRect()
    const ox = box.scrollLeft - b.left, oy = box.scrollTop - b.top
    const at = {}
    box.querySelectorAll(".gcol").forEach((c, i) => {
      const n = c.firstElementChild.getBoundingClientRect(), e = c.lastElementChild.getBoundingClientRect()
      at[ids[i]] = { l: n.left + ox, r: n.right + ox, t: n.top + oy, b: n.bottom + oy, cx: (n.left + n.right) / 2 + ox, cy: (n.top + n.bottom) / 2 + oy, cb: e.bottom + oy }
    })
    if (!at.retro) return
    let o = ""
    for (let i = 0; i < ids.length - 1; i++) { const a = at[ids[i]], c = at[ids[i + 1]]; o += P(`M${n1(a.r + 2)} ${n1(a.cy)}H${n1(c.l - 3)}`, "fw", "f") }
    // the track: its top runs through the boxes, the way back below them
    const [B, E] = MAP.track.map((id) => at[id])
    const inTrack = ids.slice(ids.indexOf(MAP.track[0]), ids.indexOf(MAP.track[1]) + 1)
    const top = Math.max(...inTrack.map((id) => at[id].cb)), lane = top + 46
    const r = (lane - B.cy) / 2, ccy = B.cy + r
    const off = (c) => { const y = c.cb + 4; return [Math.sqrt(Math.max(r * r - (y - ccy) ** 2, 0)), y] }
    const [de, ye] = off(E), [db, yb] = off(B)
    o = `<rect class="tf" x="${n1(B.cx - r)}" y="${n1(B.cy)}" width="${n1(E.cx - B.cx + 2 * r)}" height="${n1(2 * r)}" rx="${n1(r)}"/>` + o
    o += P(`M${n1(E.cx + de)} ${n1(ye)} A${n1(r)} ${n1(r)} 0 0 1 ${n1(E.cx)} ${n1(lane)} L${n1(B.cx)} ${n1(lane)} A${n1(r)} ${n1(r)} 0 0 1 ${n1(B.cx - db)} ${n1(yb)}`, "bk", "b")
    for (const [id, text] of Object.entries(MAP.drops)) {
      const c = at[id]
      if (c === E) { o += T(n1(E.cx - 4), n1((top + lane) / 2 + 4), text, "tb", "end"); continue }
      o += P(`M${n1(c.cx)} ${n1(c.cb + 4)}V${n1(lane)}`, "bk") + `<circle class="dot" cx="${n1(c.cx)}" cy="${n1(lane)}" r="3.5"/>` + T(n1(c.cx + 6), n1((top + lane) / 2 + 4), text, "tb", "start")
    }
    o += T(n1((B.cx + E.cx) / 2), n1(lane + 18), MAP.lane, "tb")
    // a stage that repeats a step of its own; spec's goes below, where nothing comes in
    for (const [id, text] of Object.entries(MAP.self)) {
      const c = at[id]
      if (id === "spec") o += P(curl(c.cx, c.cb + 3, false), "bk", "b") + T(n1(c.cx), n1(c.cb + 50), text, "tb")
      else o += P(curl(c.cx + 8, c.t - 1, true), "bk", "b") + T(n1(c.cx + 8), n1(c.t - 36), text, "tb")
    }
    // back to spec, above the boxes: the nearer stage lower
    const S = at.spec
    MAP.spec.forEach(([id, text], k) => {
      const c = at[id], h = k ? 80 : 28, x0 = k ? c.l + 16 : c.l + 18, x1 = k ? S.l + 18 : S.r - 18
      o += P(bend([[x0, c.t - 1], [x0, c.t - h], [x1, c.t - h], [x1, S.t - 3]]), "sp", "s") + T(n1((x0 + x1) / 2), n1(c.t - h - 6), text, "ts")
    })
    layer(box, box.scrollWidth, box.scrollHeight, o)
  }

  // a stage page: each in-stage loop is a half ring that leaves the side of one step and comes back into another
  function drawSteps(box, s) {
    const b = box.getBoundingClientRect()
    const at = [...box.querySelectorAll(".gnodeb")].map((e) => { const r = e.getBoundingClientRect(); return { l: r.left - b.left, r: r.right - b.left, m: (r.top + r.bottom) / 2 - b.top } })
    let o = ""
    for (const l of loopsOf(s)) {
      const f = at[l.from], t = at[l.to]
      if (!f || !t) continue
      const self = l.from === l.to
      const y1 = self ? f.m + 12 : f.m, y2 = self ? f.m - 12 : t.m
      const ry = (y1 - y2) / 2, rx = self ? 22 : Math.min(54, ry)
      const x = l.right ? f.r : f.l, d = l.right ? 1 : -1, sw = l.right ? 0 : 1
      o += `<path class="tf" d="M${n1(x)} ${n1(y1)} A${n1(rx)} ${n1(ry)} 0 0 ${sw} ${n1(x)} ${n1(y2)}Z"/>`
      o += P(`M${n1(x + d)} ${n1(y1)} A${n1(rx)} ${n1(ry)} 0 0 ${sw} ${n1(x + 3 * d)} ${n1(y2)}`, "bk", "b")
    }
    layer(box, box.scrollWidth, box.scrollHeight, o)
  }

  function draw(el) {
    if (!el.clientWidth) return // hidden: drawn when it is shown
    const st = el._stage && has(el._stage) ? el._stage : null
    const box = el.querySelector(st ? ".gsteps" : ".gmapin")
    if (!box) return
    if (st) drawSteps(box, STAGES[ids.indexOf(st)])
    else drawMap(box)
  }

  // el: the page's container; stage: the stage id from the hash, or null for the overview
  function render(el, stage) {
    const html = stage && has(stage) ? stagePage(stage) : overview()
    if (el._html === html) return
    const keep = el._stage === stage
    el.innerHTML = html
    el._html = html
    el._stage = stage
    if (!keep) el.scrollTop = 0
    draw(el)
    // the loops follow the boxes: draw them again when the page changes size, or is first shown
    if (!el._ro && typeof ResizeObserver !== "undefined") { el._ro = new ResizeObserver(() => draw(el)); el._ro.observe(el) }
  }

  // clicks inside the page that change only what it shows: the mode and the step picked
  function click(e, el) {
    const a = e.target.closest("[data-gauto]")
    if (a) { auto = a.dataset.gauto === "1"; return true }
    const st = el._stage
    if (!st || !has(st)) return false
    const n = STAGES[ids.indexOf(st)].steps.length
    const b = e.target.closest("[data-gstep]")
    if (b) { picked[st] = Number(b.dataset.gstep); return true }
    const m = e.target.closest("[data-gmove]")
    if (m) { picked[st] = Math.max(0, Math.min(n - 1, (picked[st] || 0) + Number(m.dataset.gmove))); return true }
    return false
  }

  return { render, click, has }
})()

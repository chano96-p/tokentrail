# tokentrail

@AGENTS.md

로컬 Claude Code 세션 로그로 토큰 사용량 대시보드와 세션 타임라인을 보여주는 개인용 대시보드.

- 설계서: `docs/specs/2026-10-12-session-dashboard-design.md`
- 구현 계획: `docs/plans/2026-10-12-session-dashboard-plan.md`
- repo 문서가 기준이고, 아티팩트(계획 https://claude.ai/artifact/FZ1RXJbHEc71FVKZhie6wn, 설계서 https://claude.ai/artifact/9wDtE4U2m15RfTZosxuzC2)는 공유용 사본이다.

## 2026-12-10 에이전트 운영 확장

- 설계서: `docs/specs/2026-12-10-agent-ops-design.md`
- 구현 계획: `docs/plans/2026-12-10-agent-ops-plan.md`
- 결정 과정: `docs/devlog/2026-12-10.md`
- **분담: 이 계획의 모든 Task는 Claude가 구현하고 사용자가 리뷰한다.** 아래 "실행 방식 C"의 "사용자가 직접 구현" 규칙은 이 계획에 적용하지 않는다.
- **실행 방식(섞기):** PR 0(문서)과 PR 3(agent-bot 실행 기록)은 Claude Code 세션이 하고, 나머지 PR(1·2·4·5·6·7)은 Discord 봇(agent-bot)이 PR 단위로 한다. 봇은 PR 하나에 스레드 하나, 메시지 하나("PR N 시작해줘")를 받는다.
- Step이 끝날 때마다 계획서의 체크박스를 `- [x]`로 바꾸고, 검증 명령(`pnpm test && pnpm typecheck && pnpm lint && pnpm format:check`)이 통과하는 단위로 커밋한다.
- main에 직접 커밋하지 않는다. 브랜치와 PR로 진행한다.
- 테스트 픽스처는 지어낸 내용으로 만든다. `~/.claude/projects` 아래 실제 세션 로그는 읽거나 복사하지 않는다. 실제 데이터로 하는 확인("사람이 확인" Step)은 사용자나 Claude Code 세션이 한다.
- PR마다 `docs/devlog/<작업한 날짜>.md`에 무엇을 했나, 왜, 막힌 점을 짧게 남긴다.

### 봇(agent-bot)이 PR을 맡을 때

"PR N 시작해줘"만 받아도 아래대로 끝까지 진행한다. 사람이 끼어드는 곳을 push 승인, 머지, 실제 데이터 확인으로 줄이기 위해서다.

- 계획서에서 그 PR의 Task를 순서대로 모두 한다. Task마다 멈추고 묻지 않는다.
- **커밋하지 않는다.** 봇은 커밋하지 않은 변경을 자동 리뷰하고, 커밋은 `!pr`이 한 번에 한다. Task의 "커밋" Step은 커밋 대신 검증 명령을 통과시킨 뒤 `- [x]`로 바꾸고 끝에 "(!pr에서 커밋)"을 붙인다.
- 하지 않고 `- [ ]`로 남기는 Step:
  - "사람이 확인" Step (실제 로그·실제 봇이 필요하다)
  - `demo:push` Step (공개 데모 DB를 바꾼다)
- devlog는 봇이 직접 쓴다. 남겨 둔 Step이 있으면 목록으로 적는다.
- 마지막 응답에 한 일, 검증 명령 결과, 남겨 둔 Step을 짧게 적는다.
- 남겨 둔 Step은 사용자가 Claude Code 세션에 맡긴다. 세션이 확인한 뒤 체크박스와 devlog 반영은 같은 스레드에 다시 요청한다.

## 실행 방식: C (하이브리드) — 2026-10-12 계획에만 적용

- **Task 1~8 (core, 쿼리, API):** 사용자가 직접 구현한다. Claude는 코드를 대신 쓰지 않고 태스크 요약, 요청 시 힌트, 디버깅, 리뷰만 한다. 리뷰는 코드 수정 없이 파일·라인 단위로 지적한다. 예외로 Task 5의 `importFile`과 custom-title 처리는 Claude가 구현하고 설명한다(B 방식).
- **Task 9~13 (화면, 데모 스크립트, 배포):** Claude가 계획대로 구현하고 사용자가 리뷰한다. 예외로 Task 9a의 쿼리·시간 헬퍼(Step 1~5)는 사용자가 구현하고 Claude는 힌트·리뷰만 한다.
- "Task N 시작" → Claude는 해당 태스크의 목표, 인터페이스, 주의점을 짧게 정리한다. "리뷰해줘" → 현재 diff를 계획과 비교해 리뷰한다.
- Step이 끝날 때마다 `docs/plans/2026-10-12-session-dashboard-plan.md`의 해당 체크박스를 `- [x]`로 바꾼다. 커밋은 테스트가 통과하는 의미 단위마다 한다(실패 테스트만 있는 상태는 커밋하지 않는다). 각 태스크의 마지막 "Commit" Step은 남은 변경을 커밋하는 단계로 본다.
- 새 세션이나 다른 컴퓨터에서 시작할 때: 이 파일과 위의 계획·설계서를 읽는다.

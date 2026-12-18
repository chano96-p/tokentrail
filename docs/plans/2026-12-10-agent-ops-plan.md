# 에이전트 운영 대시보드 확장 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** agent-bot이 실행마다 결과를 `jobs.jsonl`에 남기고, tokentrail이 그 기록과 세션 JSONL을 이어 `/jobs` 화면에서 "어느 실행이, 왜, 무엇을 하다가 멈췄나"를 보여 준다. 세션 정규화는 DB와 분리된 순수 모듈과 JSON CLI로 재사용할 수 있게 한다.

**Architecture:**
- **agent-bot:** `JobLog` 하나가 boot·start·end 줄을 동기 append한다. abort에 이유(`timeout`·`stop`·`thread_deleted`·`shutdown`)를 실어 outcome을 정한다.
- **tokentrail:**
  - `core/normalize`가 줄 → 레코드 변환을 맡고, `core/importer`는 저장만 맡는다.
  - `jobs.jsonl`은 세션 로그와 같은 byte offset 방식으로 `JobRun`·`AgentBoot`에 들어간다.
  - 화면은 기존 패턴(Route Handler + TanStack Query)을 따른다.

**Tech Stack:**
- tokentrail: Next.js 16.4, Prisma 6 + libsql(SQLite), TanStack Query 5, Vitest
- agent-bot: Node 22 + tsx, `node:test`, Claude Agent SDK

**Spec:** `docs/specs/2026-12-10-agent-ops-design.md`

## 실행 방식: 섞기

| PR | 저장소 | Task | 누가 |
|---|---|---|---|
| PR 0 | tokentrail | Task 0 | Claude Code 세션 |
| PR 3 | agent-bot | Task 1~2 | Claude Code 세션 |
| PR 1 | tokentrail | Task 3~4 | 봇 |
| PR 2 | tokentrail | Task 5~6 | 봇 |
| PR 4 | tokentrail | Task 7~9 | 봇 |
| PR 5 | tokentrail | Task 10 | 봇 |
| PR 6 | tokentrail | Task 11 | 봇 |
| PR 7 | tokentrail | Task 12 | 봇 |

**봇에게 맡기는 방법**
- PR마다 Discord 채널에 `@tokentrail`로 새 스레드를 하나 엽니다.
- 그 PR에 속한 Task마다 메시지를 하나 보냅니다.
  > `docs/plans/2026-12-10-agent-ops-plan.md`의 Task N을 계획서의 Step 순서대로 구현해줘. Step마다 체크박스를 `- [x]`로 바꾸고, 검증 명령이 모두 통과하면 커밋해.
- 타임아웃은 기본값 900초를 그대로 둡니다.
  - 시간이 초과되면 같은 스레드에 "이어서 해줘"를 보냅니다. 같은 세션이 resume됩니다.
  - 초과된 기록은 그 자체로 job 화면 검증 데이터가 됩니다.
- 자동 리뷰 루프가 끝나면 `!pr`로 draft PR을 만듭니다.
- 사용자가 PR을 리뷰하고 머지한 뒤 다음 PR의 스레드를 엽니다.

**PR 순서와 의존**
- PR 0이 main에 머지되어야 봇 worktree에 이 계획서가 보입니다.
- PR 3은 Claude Code 세션이 먼저 합니다. 그래야 이후 봇 작업이 처음부터 기록됩니다.
- 그 뒤 순서: PR 1 → PR 2 → PR 4 → PR 5 → PR 6 → PR 7. PR 7은 PR 1·2에만 의존합니다.

**검수:** 각 PR의 "사람이 확인" 항목은 실제 로그와 실제 봇을 쓰므로 사용자 또는 Claude Code 세션이 확인합니다. 봇은 실제 로그를 읽지 않습니다.

## Global Constraints

**저장소와 브랜치**
- main에 직접 커밋하지 않는다. 저장소마다 브랜치를 만들고 PR로 진행한다.

**의존성과 프레임워크**
- 새 의존성을 추가하지 않는다. 필요해 보이면 멈추고 사용자에게 묻는다.
- Next.js 16.4 화면·라우트 코드를 쓰기 전에 `node_modules/next/dist/docs/`의 해당 가이드를 읽는다(AGENTS.md).

**원문 보호**
- 테스트 픽스처는 지어낸 내용으로 만든다. `~/.claude/projects` 아래 실제 로그를 읽거나 복사하지 않는다.
- `jobs.jsonl`에는 오류 메시지 원문을 쓰지 않는다. outcome 코드와 `sdkSubtype`만 쓴다.
- 기록 쓰기 실패가 봇 job을 실패시키면 안 된다. `console.error`만 남긴다.
- demo 모드에서는 job 메뉴·페이지·API를 감추고, 데모 스냅샷에 `JobRun`·`AgentBoot`를 내보내지 않는다.
- 스키마를 바꾸는 PR(PR 2, PR 4)은 머지 전에 사람이 `demo:push`로 데모 Turso에 새 마이그레이션을 적용한다. 데모 DB 스키마는 `demo:push`가 테이블을 지우고 마이그레이션을 다시 적용할 때만 바뀌어서, 그대로 머지하면 데모의 Prisma 조회가 없는 컬럼을 찾다 실패한다. 컬럼·테이블이 늘기만 하므로 push를 먼저 해도 기존 배포는 동작한다.

**기존 기능**
- 기존 대시보드·세션 목록·세션 상세의 숫자를 바꾸지 않는다. 예외는 PR 2에서 API 오류 이벤트 수가 느는 것뿐이다.

**`jobs.jsonl` 형식 v1 (설계서 5.1 그대로)**
- 줄의 `event`: `boot` | `start` | `session` | `end` (`session`은 2026-12-11 추가, 설계서 5.1)
- `kind`: `work` | `review` | `e2e` | `pr`
- `outcome`: `ok` | `api_error` | `sdk_error` | `timeout` | `stopped` | `thread_deleted` | `cancelled` | `prep_failed` | `exception` | `shutdown`
- 조회 시점에 덧붙는 상태: `running` | `interrupted`

**검증 명령**
- tokentrail: `pnpm test && pnpm typecheck && pnpm lint && pnpm format:check`
- agent-bot: `pnpm test && pnpm typecheck`

**마이그레이션**
- 생성: `DATABASE_URL=file:/tmp/tokentrail-migrate.db pnpm prisma migrate dev --name <이름>`
- 테스트는 `createTestDb()`가 `prisma/migrations`를 적용하므로 migration SQL을 커밋한다.

**devlog**
- PR마다 `docs/devlog/<작업한 날짜>.md`에 짧게 남긴다: 무엇을 했나, 왜, 막힌 점.
- 봇이 작업한 PR은 봇이 겪은 일(타임아웃, 재시도)도 적는다.

## Review Focus

| 상황 | 기대 동작 | 테스트를 담당하는 Task |
|---|---|---|
| sync가 읽는 순간 봇이 `jobs.jsonl` 마지막 줄을 쓰는 중이다 | 그 줄은 이번에 들어오지 않고 다음 sync에 들어온다 | Task 8 |
| `AGENT_JOBS_FILE`이 설정됐지만 파일이 아직 없다(봇이 한 번도 안 돎) | sync가 실패하지 않고 job 0개로 끝난다 | Task 8 |
| 실행의 `sessionId`가 가리키는 세션이 아직 sync되지 않았다 | 상세가 깨지지 않고 "세션 기록 없음(sync 필요)"으로 보인다 | Task 9 |
| 모르는 `v`(예: 2)나 모르는 outcome 값이 들어온다 | 건너뛴 줄로 세고 나머지는 계속 가져온다 | Task 7 |
| 봇의 기록 파일을 쓸 수 없다(폴더 없음, 권한) | job은 평소대로 끝나고 오류 로그만 남는다 | Task 1 |

---

## PR 0 — 문서 (Claude Code 세션, tokentrail)

### Task 0: CLAUDE.md에 이번 계획의 분담과 실행 방식 추가

**Files:**
- Modify: `CLAUDE.md`
- Create: `docs/specs/2026-12-10-agent-ops-design.md`, `docs/plans/2026-12-10-agent-ops-plan.md` (이 문서), `docs/devlog/2026-12-10.md`

- [x] **Step 1:** `CLAUDE.md`에 "## 2026-12-10 에이전트 운영 확장" 절을 추가한다.
  - 설계서·계획서 경로
  - 분담: 전부 Claude가 구현하고 사용자가 리뷰한다
  - 실행 방식: "섞기", 위 표 요약
  - 기존 "실행 방식 C"는 2026-10-12 계획에만 적용된다는 한 줄
- [x] **Step 2:** `pnpm format:check` 통과를 확인한다.
- [x] **Step 3:** 커밋하고 `docs/agent-ops-design` 브랜치를 push해 PR을 연다. 사용자가 머지한다.

---

## PR 3 — 봇 실행 기록 (Claude Code 세션, agent-bot)

브랜치: `feat/job-log` (agent-bot 저장소)

### Task 1: `JobLog`와 outcome 판정

**Files:**
- Create: `src/jobs.ts`
- Create: `src/jobLog.ts` (구현에서 추가: `export const jobLog = new JobLog(path.join(config.root, "jobs.jsonl"))`)
- Test: `src/jobs.test.ts`

**Interfaces:**
- Produces:

```ts
export type RunKind = "work" | "review" | "e2e" | "pr";
export type Outcome =
  | "ok" | "api_error" | "sdk_error" | "timeout" | "stopped" | "thread_deleted"
  | "cancelled" | "prep_failed" | "exception" | "shutdown";
export type AbortReason = "timeout" | "stop" | "thread_deleted" | "shutdown";

export type RunStart = { threadId: string; threadName?: string; kind: RunKind; queuedAt?: Date };
export type RunEnd = {
  outcome: Outcome;
  workspace?: Workspace; // jobId·workspace(kind)·tag·cwd를 여기서 꺼낸다
  sessionId?: string;
  sdkSubtype?: string | null;
  costUsd?: number | null;
};

export class JobLog {
  constructor(file: string, now?: () => Date);
  boot(): void;
  start(s: RunStart): string; // runId(crypto.randomUUID())
  note(runId: string, info: Omit<RunEnd, "outcome">): void; // 구현에서 추가. 실행 중 알게 된 값을 모아 둔다
  end(runId: string, e: RunEnd): void; // 이미 끝났거나 모르는 runId면 아무것도 안 함. 넘기지 않은 값은 note 값을 쓴다
  endAllRunning(outcome: "shutdown"): void; // 이후의 start는 바로 shutdown으로 끝낸다(구현에서 추가)
}

export function outcomeFromAbort(reason: unknown): Outcome;
// "timeout"→timeout, "stop"→stopped, "thread_deleted"→thread_deleted, "shutdown"→shutdown, 그 밖→exception

export function outcomeFromResult(m: SDKResultMessage): { outcome: Outcome; sdkSubtype: string | null };
// subtype≠success → sdk_error + subtype, success && is_error → api_error, 그 밖 → ok

```

**구현에서 달라진 점** (리뷰 반영 포함, chano96-p/discord-agent-bot#1)

- `jobLog` 인스턴스는 `src/jobs.ts`가 아니라 `src/jobLog.ts`에 둔다. `config.ts`가 import 시점에 봇 토큰을 요구해서 같은 파일에 두면 테스트가 돌지 않는다.
- `note`를 추가했다. 종료 핸들러는 runId만 알아서, `shutdown` 끝 줄에 작업 공간·세션 id를 채우려면 실행 도중 알게 된 값을 모아 둬야 한다(실제 봇 확인에서 발견).
- 열린 run은 `Map<runId, RunNote>`로 기억한다.
- `endAllRunning` 뒤에 시작된 실행(종료 중 대기열에서 꺼낸 job)은 바로 `shutdown`으로 끝낸다.
- 대기열 취소의 kind는 `work` 고정이 아니라 `enqueue`가 받은 실제 kind다.
- 루프 단계 사이 취소는 다음 단계 함수가 불리지 않아서, `loopStoppedBefore`가 다음 단계 kind로 `start`·`end(cancelled)`를 직접 쓴다.
- E2E dev 서버 기동 중 `!stop`·삭제는 `stopped`가 아니라 `cancelled`다(Claude 실행 전).
- `outcome`은 SDK 결과 기준이다. 결과 형식(JSON 스키마)을 읽지 못해도 SDK가 성공이면 `ok`다(`review`·`e2e`·`pr` 모두).
- 형식의 기준은 agent-bot README "실행 기록(jobs.jsonl)" 절이다. 필수 필드 규칙이 그곳에 있다.

- [x] **Step 1: 실패하는 테스트 작성** (`src/jobs.test.ts`, `node:test`, 임시 폴더 파일)
  - `boot 줄`: `{"v":1,"event":"boot","at":<now ISO>}` 한 줄
  - `start 줄`: 반환한 runId, threadId, kind, `queuedAt`·`at`이 ISO로 들어감
  - `end 줄`: worktree 작업 공간이면 `jobId`·`workspace:"worktree"`·`tag`·`cwd`가 있음. job 모드면 `tag`가 없음
  - `end 두 번`: 같은 runId로 두 번 불러도 끝 줄은 하나
  - `endAllRunning`: 끝나지 않은 run 2개만 `shutdown` 끝 줄을 받음
  - `쓰기 실패`: 존재하지 않는 폴더 경로(`/nonexistent/dir/jobs.jsonl`)에서 `boot`·`start`·`end`가 throw하지 않음 (Review Focus)
  - `outcomeFromAbort`: 네 이유와 `undefined` → exception
  - `outcomeFromResult`: 세 경우(기존 `result.test.ts`의 `msg` 헬퍼 방식)
  - (구현에서 추가) note 값이 shutdown 끝 줄에 들어감 · end 값이 note보다 우선 · `endAllRunning` 뒤 start는 바로 shutdown · 모르는 runId의 note·end는 무시
- [x] **Step 2:** `pnpm test`를 실행해 실패하는지 확인한다(모듈 없음).
- [x] **Step 3:** `src/jobs.ts`를 구현한다.
  - 줄마다 `appendFileSync(file, JSON.stringify(obj) + "\n")`를 쓴다.
  - 열린 run은 `Map<runId, RunNote>`로 기억한다(위 "구현에서 달라진 점").
  - 쓰기 예외는 `console.error`로만 남긴다.
  - `null`·`undefined` 필드는 줄에서 뺀다. 단 `sdkSubtype`·`costUsd`는 `null`로 남긴다(설계서 예시와 같게).
- [x] **Step 4:** `pnpm test && pnpm typecheck`가 통과하는지 확인한다.
- [x] **Step 5:** 커밋한다: `feat: 실행 기록(jobs.jsonl) 쓰기와 outcome 판정`

### Task 2: 봇 흐름에 기록 연결

**Files:**
- Modify: `src/runner.ts` (타이머 abort 이유, RunResult에 outcome)
- Modify: `src/index.ts` (enqueue의 queuedAt, workOnce·reviewOnce·runE2E의 start/end, `!stop`·삭제·종료 abort 이유, boot, 종료 핸들러)
- Modify: `src/pr.ts` (`describeChanges`의 start/end, kind `pr`)
- Modify: `README.md` ("실행 기록(jobs.jsonl)" 절: 형식 v1 전체 표. tokentrail 설계서가 이 절을 기준으로 삼는다)

**Interfaces:**
- Consumes: Task 1의 `jobLog`, `outcomeFromAbort`, `outcomeFromResult`
- Produces: `RunResult`에 `outcome: Outcome; sdkSubtype: string | null` 추가. (구현에서 추가) `runClaude` 옵션 `onSession?: (sessionId: string) => void`, `describeChanges`에 `thread` 인자

- [x] **Step 1: abort 이유를 넘긴다.**
  - `runner.ts` 타이머: `abort.abort("timeout")`
  - `!stop`: `ctrl?.abort("stop")`
  - `onThreadDelete`: `abort("thread_deleted")`
  - 종료 핸들러: `abort("shutdown")`
  - `runClaude`의 catch는 `abort.signal.aborted`일 때 `outcomeFromAbort(abort.signal.reason)`, 아니면 `exception`으로 정한다. result 메시지를 받았으면 `outcomeFromResult`를 쓴다.
  - `describeChanges`의 타이머도 `"timeout"`을 넘긴다.
- [x] **Step 2: 실행마다 start/end를 쓴다.**
  - `enqueue`가 `queuedAt`을 `Map<threadId, Date>`에 두고, 작업이 시작될 때 꺼낸다.
  - `workOnce`는 함수 시작(작업 공간 준비 전)에 `start({kind:"work"})`를 쓴다.
    - `prepareWorkspace` 예외 → `prep_failed`
    - 준비 중 `!stop` → `cancelled`
    - 실행 후 → `result.outcome`
  - `reviewOnce` → `kind:"review"`, `runE2E` → `kind:"e2e"`. dev 서버 기동 실패는 `prep_failed`.
  - 대기열에서 취소된 경우(`enqueue`의 `stopIfRequested`): `start`와 `end(cancelled)`를 연달아 쓴다. kind는 `enqueue`가 받은 실제 kind다.
  - 자동 리뷰 루프는 단계마다 `workOnce`·`reviewOnce`를 부른다. 단계 사이 `!stop`이면 다음 단계 함수가 불리지 않으므로, `loopStoppedBefore(thread, next)`가 다음 단계 kind로 `start`와 `end(cancelled)`를 연달아 쓴다(구현에서 추가).
  - 모든 경로에서 `end`가 정확히 한 번 불리도록 `try/finally`로 감싼다.
- [x] **Step 3: boot와 종료를 처리한다.**
  - `jobLog.boot()`은 `client.login` 직전에 부른다.
  - 종료 핸들러는 `jobLog.endAllRunning("shutdown")`를 abort보다 먼저 부른다.
  - 이후 `runClaude`의 늦은 `end`는 `JobLog`가 무시한다(Task 1의 "end 두 번" 동작).
- [x] **Step 4: README에 "실행 기록(jobs.jsonl)" 절을 추가한다.**
  - 위치와 세 줄 종류
  - 필드 표와 outcome 표(설계서 5.1과 같은 값)
  - "오류 원문은 쓰지 않는다"
  - "끝 줄 없는 실행의 판정은 읽는 쪽이 boot로 한다"
- [x] **Step 5:** `pnpm test && pnpm typecheck`를 통과시킨다.
- [x] **Step 6: 사람이 확인 (Claude Code 세션)**
  1. launchd 봇을 이 브랜치로 재시작하고, 테스트 채널에서 아래 세 가지를 돌린다.
     - 정상 job 1회
     - `!stop` 1회
     - `.env`에 `JOB_TIMEOUT_SEC=30`을 넣고 오래 걸리는 job 1회
  2. `~/.agent/jobs.jsonl`의 outcome이 각각 `ok`·`stopped`·`timeout`인지 본다.
  3. 실행 중 `launchctl kickstart -k gui/$(id -u)/com.agent-bot`을 하면 `shutdown` 끝 줄과 새 `boot` 줄이 생기는지 본다.
  4. 실행 중 봇 프로세스에 `kill -9`를 하면 시작 줄만 남는지 본다.
  5. 끝나면 `JOB_TIMEOUT_SEC`를 원래대로 돌린다.
- [x] **Step 7:** 커밋하고 PR을 연다. devlog에 확인 결과를 남긴다.
- [x] **Step 8:** chano96-p/discord-agent-bot#1 머지 후 봇을 main으로 재시작하고, `jobs.jsonl`에 새 `boot` 줄이 생겼는지 확인한다(PR 1 스레드를 열기 전).

---

## PR 1 — 정규화 분리 (봇, tokentrail)

### Task 3: import 결과 스냅샷 테스트 (분리 전 안전망)

**Files:**
- Create: `tests/core/importSnapshot.test.ts`
- Modify: `tests/helpers/fixtures.ts` (필요한 줄 생성 헬퍼만 추가)

- [x] **Step 1: 테스트를 작성한다.** 지어낸 내용의 JSONL 두 파일을 `tmpTree`로 만든다.
  - **파일 1(세션 s1):**
    - 같은 `message.id`가 블록마다 세 줄로 나뉨
    - `ai-title` 뒤에 `custom-title`, 그 뒤에 다시 `ai-title`
    - `isMeta` user 줄
    - 깨진 JSON 한 줄
    - tool_use/tool_result 한 쌍(`is_error: true`)
  - **파일 2(세션 s2):** 서브에이전트 `agentId` 줄들
  - `runSync`를 돌린 뒤 아래 값과 `skippedLines`를 `toMatchInlineSnapshot()`으로 고정한다. `sourceFile`은 임시 폴더 경로가 실행마다 달라 파일 이름만 남긴다.
    - `Session`: id·project(cwd·name)·gitBranch·cliVersion·title·titleSource·startedAt·endedAt·토큰 다섯 컬럼·subagentCount
    - `ApiCall`(sessionId·messageId 정렬 목록): sessionId·messageId·agentId·cacheWrite5mTokens·cacheWrite1hTokens·sourceFile
    - `TimelineEvent`(sessionId·uuid 정렬 목록): sessionId·uuid·kind·isError·toolName·agentId·parentUuid·apiCallId·sourceFile
  - 같은 파일에 줄을 덧붙이고 다시 `runSync`한 뒤의 결과도 하나 고정한다.
- [x] **Step 2:** `pnpm test tests/core/importSnapshot.test.ts`를 실행해 스냅샷이 기록되고 통과하는지 확인한다. 현재 코드가 기준이다.
- [x] **Step 3:** 커밋한다: `test: import 결과 스냅샷으로 정규화 분리 안전망` (봇은 !pr에서 커밋하므로 Task 3·4를 커밋 하나로 합침)

### Task 4: `collectDrafts`를 `core/normalize`로 옮기기 (동작 변경 없음)

**Files:**
- Create: `src/core/normalize/sessions.ts`
- Modify: `src/core/importer/importFile.ts` (정규화 코드 제거, `normalizeSessionLines` 호출)
- Test: `tests/core/normalize.test.ts`

**Interfaces:**
- Produces:

```ts
// src/core/normalize/sessions.ts
export type SessionDraft = {
  context: LineContext | null;
  gitBranch: string | null;
  cliVersion: string | null;
  startedAt: Date | null;
  endedAt: Date | null;
  title: string | null;
  titleSource: TitleSource | null;
  apiCalls: Map<string, ApiCallRecord>;
  events: Map<string, TimelineEventRecord>;
};
export function normalizeSessionLines(lines: string[]): {
  sessions: Map<string, SessionDraft>;
  skippedLines: number;
};
export function shouldReplaceTitle(current: TitleSource | null, incoming: TitleSource): boolean;
```

- [x] **Step 1: 실패하는 테스트를 작성한다** (`tests/core/normalize.test.ts`, DB 없이)
  - 블록 세 줄로 나뉜 같은 `message.id` → `apiCalls.size === 1`
  - custom-title 뒤 ai-title → `titleSource === "custom"`
  - 깨진 줄 1개 → `skippedLines === 1`
  - 두 세션이 섞인 줄 → `sessions.size === 2`, 각 `startedAt`·`endedAt`이 그 세션 줄의 최소·최대
- [x] **Step 2:** 실행해 실패하는지 확인한다(모듈 없음).
- [x] **Step 3:** `importFile.ts`의 `SessionDraft`·`emptyDraft`·`shouldReplaceTitle`·`collectDrafts`를 옮기고 이름을 `normalizeSessionLines`로 바꾼다.
  - `importFile`은 `normalizeSessionLines`와 `shouldReplaceTitle`을 import한다.
  - 기존 주석("세션 도중 cwd가 바뀌어도…" 등)은 옮긴 코드와 함께 둔다.
- [x] **Step 4:** tokentrail 검증 명령 전체를 통과시킨다. Task 3 스냅샷이 **수정 없이** 통과해야 한다.
- [x] **Step 5:** 커밋하고 devlog를 쓴다: `refactor: 세션 정규화를 core/normalize로 분리` (봇은 !pr에서 커밋하므로 Task 3·4를 커밋 하나로 합침)
- [x] **Step 6: 사람이 확인 (Claude Code 세션)**
  - main과 이 브랜치에서 각각 빈 DB에 `pnpm run sync`를 한다.
  - 두 DB의 `Session`·`ApiCall`·`TimelineEvent` 수와 `Session.totalTokens` 합이 같은지 비교한다.
  - 비교 스크립트는 scratchpad에 두고 커밋하지 않는다.

---

## PR 2 — 새 필드와 전체 다시 읽기 (봇, tokentrail)

### Task 5: `Session.entrypoint`와 API 오류 이벤트

**Files:**
- Modify: `src/core/parser/types.ts` (`LineContext.entrypoint: string | null`)
- Modify: `src/core/parser/parseLine.ts`
- Modify: `src/core/normalize/sessions.ts` (`SessionDraft.entrypoint`, 처음 본 값)
- Modify: `src/core/importer/importFile.ts` (create 때 저장, update 때 `existing.entrypoint ?? draft.entrypoint`)
- Modify: `prisma/schema.prisma` (`Session.entrypoint String?`) + 마이그레이션 `add_entrypoint`
- Test: `tests/core/parser.test.ts`, `tests/core/normalize.test.ts`, `tests/core/importer.test.ts`

- [x] **Step 1: 실패하는 테스트를 작성한다.**
  - `parseLine`: `entrypoint: "sdk-ts"` 줄 → `context.entrypoint === "sdk-ts"`. 필드가 없으면 `null`.
  - `parseLine`: `isApiErrorMessage: true`인 assistant 줄 → 그 줄의 모든 이벤트가 `isError === true`
  - `runSync` 후 `Session.entrypoint === "sdk-ts"`
- [x] **Step 2:** 실패를 확인한다.
- [x] **Step 3:** 구현하고 마이그레이션을 만든다.
- [x] **Step 4:** 검증 명령을 통과시킨다. Task 3 스냅샷은 Session 컬럼을 골라 쓰므로 **수정 없이** 통과해야 한다.
- [x] **Step 5:** 커밋한다: `feat: 세션 entrypoint와 API 오류 이벤트 저장` (!pr에서 커밋)

### Task 6: `sync --full`

**Files:**
- Modify: `src/core/importer/sync.ts`
- Modify: `scripts/sync.ts` (`process.argv`에 `--full`이 있으면 `{ full: true }`)
- Modify: `README.md` (개발 절에 `pnpm run sync -- --full` 한 줄과 용도)
- Test: `tests/core/importer.test.ts`

**Interfaces:**
- Produces: `runSync(db: PrismaClient, claudeDir: string, opts?: { full?: boolean; jobsFile?: string }): Promise<SyncSummary>`
  - `jobsFile`은 Task 8에서 쓴다. 이 Task에서는 타입만 둔다.
  - `full`이면 한 트랜잭션에서 `ImportedFile`(cascade로 ApiCall·TimelineEvent)·`Session`·`Project`를 지운 뒤 평소처럼 읽는다.

- [x] **Step 1: 실패하는 테스트를 작성한다.**
  - parser가 무시하던 필드가 들어 있는 줄을 import한다.
  - 이어 읽기로는 이미 저장된 행이 바뀌지 않는다.
  - `full: true`로 다시 돌리면 세션 수·API 호출 수가 첫 import와 같고 새 필드가 채워진다(Task 5의 `entrypoint`로 확인).
- [x] **Step 2:** 실패를 확인한다.
- [x] **Step 3:** 구현한다. API `/api/sync`는 바꾸지 않는다(화면 Sync는 이어 읽기만).
- [x] **Step 4:** 검증 명령을 통과시킨다.
- [x] **Step 5:** 커밋하고 devlog를 쓴다: `feat: sync --full로 전체 다시 읽기` (!pr에서 커밋)
- [x] **Step 6: 사람이 확인** (Claude Code 세션이 확인)
  - 실제 DB에 `pnpm run sync -- --full`을 한다.
  - 대시보드 숫자가 PR 1 확인 때와 같은지 본다(API 오류 이벤트 수만 증가).
  - `Session`에서 `entrypoint = 'sdk-ts'`인 세션 수가 0단계 조사(12개 + 그 뒤 봇 작업)와 맞는지 본다.
- [x] **Step 7: 데모 스키마 갱신 (사람, 머지 직전)** (Claude Code 세션이 확인)
  - 이 브랜치에서 `pnpm run demo:export` → `demo-snapshot.json`을 열어 남은 정보가 없는지 확인 → `pnpm run demo:push`.
  - push를 마친 뒤 PR을 머지한다.

---

## PR 4 — 봇 기록 가져오기 (봇, tokentrail)

### Task 7: `jobs.jsonl` 줄 해석과 실행 상태 판정

**Files:**
- Create: `src/core/normalize/jobs.ts`
- Test: `tests/core/jobs.test.ts`

**Interfaces:**
- Produces:

```ts
export const OUTCOMES = ["ok","api_error","sdk_error","timeout","stopped","thread_deleted",
  "cancelled","prep_failed","exception","shutdown"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export type RunStatus = Outcome | "running" | "interrupted";

export type JobLine =
  | { event: "boot"; at: Date }
  | { event: "start"; runId: string; threadId: string; threadName: string | null;
      kind: string; queuedAt: Date | null; at: Date }
  | { event: "end"; runId: string; at: Date; outcome: Outcome; jobId: string | null;
      workspace: string | null; tag: string | null; cwd: string | null;
      sessionId: string | null; sdkSubtype: string | null; costUsd: number | null };

export function parseJobLine(line: string):
  | { status: "ok"; line: JobLine } | { status: "malformed" };

export function runStatus(run: { outcome: string | null; startedAt: Date }, lastBootAt: Date | null): RunStatus;
// outcome 있으면 그대로, 없으면 lastBootAt이 있고 startedAt < lastBootAt → interrupted, 아니면 running

export type CostInput = { runId: string; kind: string; startedAt: Date; costUsd: number | null };
export function runCosts(threadRuns: CostInput[]): Map<string, number | null>;
// 한 스레드의 실행들을 받아 실행별 비용을 낸다. 규칙은 설계서 5.1 "costUsd는 누적값"
```

- **`runCosts` 규칙** (`startedAt` 순으로 훑는다)
  - `base` = 지금까지 `costUsd`가 있었던 마지막 `work` 실행의 값. 처음엔 없음.
  - `work`: `costUsd - base`. `base`가 없거나 `costUsd < base`(세션이 새로 열림)면 `costUsd` 그대로. 그 뒤 `base = costUsd`.
  - `pr`: 작업 세션을 분기하므로 `costUsd - base`(같은 예외). `base`는 바꾸지 않는다.
  - 그 밖(`review`·`e2e`): 새 세션이라 `costUsd` 그대로.
  - `costUsd`가 null이면 결과도 null이고 `base`도 그대로다.

- [x] **Step 1: 실패하는 테스트를 작성한다.**
  - 세 종류 줄이 각각 해석된다.
  - `v: 2` → malformed (Review Focus)
  - 모르는 outcome `"exploded"` → malformed (Review Focus)
  - 필수 필드 없음 → malformed (agent-bot README 기준: 모든 줄 `v`·`event`·`at`, start `runId`·`threadId`·`kind`, end `runId`·`outcome`)
  - 깨진 JSON → malformed
  - `runStatus`
    - outcome `"timeout"` → `"timeout"`
    - outcome null, boot 이전 시작 → `"interrupted"`
    - outcome null, boot 이후 시작 → `"running"`
    - outcome null, boot 없음 → `"running"`
  - `runCosts` (실제 기록에서 본 모양을 지어낸 값으로)
    - work 1.0 → review 0.2 → work 1.5 → pr 2.3 → work 1.8 : 1.0, 0.2, 0.5, 0.8, 0.3
    - 순서가 섞여 들어와도 `startedAt` 순으로 계산한다
    - work 3.0 → work 0.4(새 세션) : 3.0, 0.4
    - work 1.0 → work null(timeout) → work 1.6 : 1.0, null, 0.6
- [x] **Step 2:** 실패를 확인한다.
- [x] **Step 3:** 구현한다. parseLine의 `asString`·`asRecord` 방식을 따른다.
- [x] **Step 4:** 검증 명령을 통과시킨다.
- [x] **Step 5:** 커밋한다: `feat: jobs.jsonl 줄 해석과 실행 상태 판정`

### Task 8: `JobRun`·`AgentBoot` 스키마와 가져오기

**Files:**
- Modify: `prisma/schema.prisma`
  - 설계서 5.4의 `JobRun`(`queuedAt` 포함)·`AgentBoot`
  - 둘 다 `sourceFile ImportedFile @relation(..., onDelete: Cascade)`를 둔다. 재import 때 함께 지우기 위해서다.
  - 마이그레이션 `add_job_runs`
- Create: `src/core/importer/importJobs.ts`
- Modify: `src/core/importer/sync.ts`
  - `getAgentJobsFile(): string | undefined`(env `AGENT_JOBS_FILE`, 빈 문자열은 undefined)
  - `runSync`가 `opts.jobsFile`을 세션 파일들 다음에 가져온다.
  - `full`이면 `JobRun`·`AgentBoot`도 지운다.
  - `SyncSummary.newJobRuns: number`
- Modify: `scripts/sync.ts`, `src/app/api/sync/route.ts` (`jobsFile: getAgentJobsFile()` 전달, 출력에 실행 수)
- Modify: `.env.example`, `README.md` (`AGENT_JOBS_FILE`: agent-bot의 `~/.agent/jobs.jsonl` 절대 경로, 비우면 건너뜀)
- Test: `tests/core/importJobs.test.ts`

**Interfaces:**
- Consumes: Task 7 `parseJobLine`. 기존 `readCompleteLines`, `ScannedFile`
- Produces: `importJobsFile(db: PrismaClient, file: ScannedFile): Promise<{ newRuns: number; skippedLines: number }>`
  - offset 규칙은 `importFile`과 같다: 새 파일 / 이어 읽기 / 크기가 줄면 이 파일 출처 행을 지우고 처음부터
  - start → create
  - session → 같은 runId의 sessionId update. start 없는 session은 skippedLines (2026-12-11 추가)
  - end → 같은 runId update. start 없는 end는 skippedLines
    - 끝 줄 sessionId가 null이면 기존 값을 유지한다
  - boot → `AgentBoot` upsert

- [x] **Step 1: 실패하는 테스트를 작성한다** (`tmpFile` 사용)
  - boot·start·end 세 줄 → 실행 1개, 끝 줄 필드가 모두 채워짐, `AgentBoot` 1개
  - start만 쓴 뒤 sync, end를 덧붙이고 sync → 같은 실행이 갱신됨(`newRuns`는 처음에만 1)
  - 마지막 줄이 개행 없이 반쯤 써진 상태 → 그 줄은 다음 sync에서 들어옴 (Review Focus)
  - start 없는 end → `skippedLines === 1`
  - 파일 크기가 줄면 다시 읽어 중복 없이 들어옴
  - `runSync(db, dir, { jobsFile: "/없는/경로/jobs.jsonl" })` → throw하지 않고 `newJobRuns === 0` (Review Focus)
- [x] **Step 2:** 실패를 확인한다.
- [x] **Step 3:** 구현하고 마이그레이션을 만든다. 파일이 없으면 `stat`의 `ENOENT`를 잡아 건너뛴다.
- [x] **Step 4:** 검증 명령을 통과시킨다.
- [x] **Step 5:** 커밋한다: `feat: 봇 실행 기록(jobs.jsonl) 가져오기`

### Task 9: job 조회 쿼리와 API

**Files:**
- Create: `src/server/queries/jobs.ts`
- Modify: `src/server/params.ts` (`parseJobListParams`)
- Create: `src/app/api/jobs/route.ts`, `src/app/api/jobs/[threadId]/route.ts`
- Modify: `src/lib/api.ts` (`queryKeys.jobs`, `queryKeys.job`, `api.jobs`, `api.job`)
- Test: `tests/server/jobs.test.ts`, `tests/server/routes.test.ts`

**Interfaces:**
- Consumes: Task 7 `runStatus`·`RunStatus`. 기존 `TimelineEventView`(sessionDetail.ts)
- Produces:

```ts
export type JobListParams = { from: Date; to: Date; failedOnly: boolean };
export type JobListItem = {
  threadId: string; threadName: string | null; target: string | null; // tag가 있는 가장 최근 실행의 tag, 없으면 null("job 폴더")
  runCount: number; lastStatus: RunStatus; lastActivityAt: string; costUsd: number; // runCosts 합(null은 0)
};
export function listJobs(db: PrismaClient, p: JobListParams): Promise<JobListItem[]>;

export type JobRunView = {
  runId: string; kind: string; status: RunStatus;
  queuedAt: string | null; startedAt: string; endedAt: string | null;
  sessionId: string | null; sessionSynced: boolean; sdkSubtype: string | null;
  costUsd: number | null; // runCosts로 낸 이 실행의 비용. 기록된 누적값이 아니다
  lastEvents: TimelineEventView[]; // status가 ok·running이 아닐 때만 채움, 최대 LAST_EVENTS_LIMIT
};
export type JobDetail = {
  threadId: string; threadName: string | null; target: string | null; costUsd: number; runs: JobRunView[];
};
export const LAST_EVENTS_LIMIT = 5;
export function getJobDetail(db: PrismaClient, threadId: string): Promise<JobDetail | null>;
```

- **계산 규칙**
  - `lastActivityAt` = 스레드 실행들의 `max(endedAt ?? startedAt)`
  - 목록은 `lastActivityAt`이 `[from, to]` 안인 스레드를 최신순으로 낸다.
  - `failedOnly`이면 `lastStatus`가 `ok`·`running`이 아닌 것만 낸다.
  - `threadName`은 가장 최근 실행의 값을 쓴다. `target`은 tag가 있는 가장 최근 실행의 값을 쓴다(tag는 끝 줄에만 있어 끝 줄 없이 죽은 실행에는 없다. PR 6에서 고침).
- **lastEvents**: 그 세션의 `TimelineEvent` 중 `timestamp`가 `[startedAt, 구간 끝]` 안인 것을 최신순으로 `LAST_EVENTS_LIMIT`개 가져와 오래된 순으로 뒤집는다.
  - 구간 끝 = `endedAt` → 없고 interrupted면 `startedAt` 뒤의 첫 `AgentBoot.at` → 그것도 없으면 now
  - 같은 스레드의 work 실행은 resume으로 같은 세션을 쓴다. 그래서 끝이 없는 실행의 구간을 now까지 잡으면 봇 재시작 뒤 이어진 다음 실행의 이벤트가 섞인다.
- **API**
  - `GET /api/jobs?range=7d&failed=1` → `{ items: JobListItem[]; configured: boolean }`. `configured`는 `getAgentJobsFile()`이 값을 주는지다. 목록 화면이 빈 상태 문구를 고르는 데 쓴다.
  - `GET /api/jobs/[threadId]` → `JobDetail`
  - demo 모드면 둘 다 404 `{ error: "데모에서는 job 기록을 볼 수 없습니다." }`
  - 없는 스레드는 404

- [x] **Step 1: 실패하는 테스트를 작성한다** (`createTestDb`로 행을 직접 넣음)
  - 스레드 2개(하나는 마지막 실행이 timeout) → `failedOnly`에서 1개만 나옴
  - 실행 3개인 스레드(work 1.0, review 0.2, work 1.5) → `runCount === 3`, 목록 `costUsd === 1.7`, 상세 실행별 `costUsd`가 1.0·0.2·0.5 (누적값을 그대로 더하면 2.7)
  - boot 이전에 시작해 끝 줄이 없는 실행 → `status === "interrupted"`
  - timeout 실행의 `lastEvents`: 구간 밖 이벤트는 빠지고, 구간 안 7개 중 마지막 5개가 오래된 순으로 나옴
  - 같은 sessionId에서 interrupted 실행 → boot → 다음 실행 순서일 때, interrupted 실행의 `lastEvents`에 boot 이후 이벤트가 없음
  - 기간 시작 전에 시작해 기간 안에 끝난 실행의 스레드가 목록에 나옴
  - `sessionId`가 있지만 `Session` 행이 없는 실행 → `sessionSynced === false`, `lastEvents === []`, throw 없음 (Review Focus)
  - routes: demo 모드에서 `/api/jobs`와 `/api/jobs/x`가 404, `AGENT_JOBS_FILE`이 비어 있으면 `/api/jobs`의 `configured === false`
- [x] **Step 2:** 실패를 확인한다.
- [x] **Step 3:** 구현한다. 먼저 `startedAt` 또는 `endedAt`이 `[from, to]` 안인 실행의 `threadId`를 고르고, 그 스레드들의 실행을 전부 가져와 메모리에서 묶는다. 개인용 규모라 groupBy 최적화는 하지 않는다.
- [x] **Step 4:** 검증 명령을 통과시킨다.
- [x] **Step 5:** 커밋하고 devlog를 쓴다: `feat: job 목록·상세 쿼리와 API`
- [x] **Step 6: 사람이 확인** (Claude Code 세션이 확인, devlog 2026-12-11)
  - `.env`에 `AGENT_JOBS_FILE`을 넣고 `pnpm run sync`를 한다.
  - `jobs.jsonl`의 start 줄 수와 `JobRun` 수가 같은지 본다.
  - PR 3에서 `kill -9`한 실행이 `/api/jobs/<threadId>`에서 `interrupted`로 나오는지 본다.
- [x] **Step 7: 데모 스키마 갱신 (사람, PR 4 머지 직전)**: Task 6 Step 7과 같은 순서로 `demo:export` → 검토 → `demo:push`를 하고 머지한다. (머지 전 push는 건너뜀. 데모는 job API·화면이 404라 영향 없고, 공개 DB의 job 테이블은 다음 `demo:push` 때 맞춘다. devlog 2026-12-11)
- [ ] **Step 8: 미룬 데모 스키마 반영 (사람, 다음 `demo:push` 때)**: Step 7을 건너뛰어 공개 DB에 `JobRun`·`AgentBoot` 테이블이 아직 없다. 다음 `demo:push` 뒤 데모 Turso에 두 테이블이 생겼는지 확인한다.

---

## PR 5 — job 목록 화면 (봇, tokentrail)

### Task 10: `/jobs` 목록과 사이드바

**Files:**
- Create: `src/app/(dashboard)/jobs/page.tsx`
- Create: `src/components/jobs/JobTable.tsx`, `src/components/jobs/StatusBadge.tsx`
- Modify: `src/components/AppShell.tsx`
  - `NAV_ITEMS`에 `{ href: "/jobs", label: "Jobs" }`를 추가하고 demo 모드에서 숨긴다.
  - `pageTitle("/jobs") === "Jobs"`
- Modify: `src/components/icons.tsx` (Jobs 아이콘 하나)
- Test: `tests/lib/format.test.ts` (아래 라벨 함수를 `src/lib/format.ts`에 둘 경우)

**Interfaces:**
- Consumes: Task 9 `api.jobs`, `JobListItem`, `RunStatus`
- Produces: `StatusBadge({ status }: { status: RunStatus })`, `statusLabel(status: RunStatus): string`. Task 11이 재사용한다.

- **라벨**(`statusLabel`):

  | status | 라벨 |
  |---|---|
  | ok | 완료 |
  | api_error | API 오류 |
  | sdk_error | 비정상 종료 |
  | timeout | 시간 초과 |
  | stopped | !stop |
  | thread_deleted | 스레드 삭제 |
  | cancelled | 시작 전 취소 |
  | prep_failed | 준비 실패 |
  | exception | 오류 |
  | shutdown | 봇 종료 |
  | interrupted | 봇 중단 |
  | running | 실행 중 |

  ok는 기본색, running은 강조색, 나머지는 `text-warn`이다.

- [x] **Step 1:** `statusLabel` 테스트를 작성한다. 12개 값이 모두 위 라벨과 같은지 확인한다. 실패를 확인한다.
- [x] **Step 2:** `node_modules/next/dist/docs/`의 App Router 페이지·`notFound` 가이드를 읽는다.
- [x] **Step 3:** 목록 화면을 구현한다.
  - 페이지가 demo 모드면 `notFound()`를 부른다.
  - 열: 스레드 · 대상(`target ?? "job 폴더"`) · 실행 · 마지막 결과(`StatusBadge`) · 마지막 활동(`formatRelative`)
  - 행을 누르면 `/jobs/[threadId]`로 간다.
  - 위에 기간 선택(기존 `FilterBar`의 기간 부분 재사용)과 "실패만" 체크박스를 둔다(URL `failed=1`).
  - 빈 상태:
    - `configured`가 false면 "봇 기록 파일이 설정되지 않았습니다(.env의 AGENT_JOBS_FILE)"를 보여 준다.
    - 설정은 됐는데 기록이 없으면 "기간 안에 실행 기록이 없습니다."를 보여 준다.
    - "실패만"이 켜져 있으면 "기간 안에 실패한 실행이 없습니다."를 보여 준다(리뷰 반영, 실행이 아예 없는 것으로 읽히지 않게).
  - 스타일은 `SessionTable`의 카드·표를 따른다.
- [x] **Step 4:** 검증 명령을 통과시킨다.
- [x] **Step 5:** 커밋하고 devlog를 쓴다: `feat: job 목록 화면` (!pr에서 커밋)
- [x] **Step 6: 사람이 확인** (Claude Code 세션이 확인, devlog 2026-12-18)
  - 브라우저에서 PR 3의 세 실행이 보이는지 본다.
  - "실패만"을 켜면 ok 스레드가 사라지는지 본다.
  - `APP_MODE=demo`로 띄우면 메뉴가 없고 `/jobs`가 404인지 본다.

---

## PR 6 — job 상세 화면 (봇, tokentrail)

### Task 11: `/jobs/[threadId]` 상세와 마지막 동작

**Files:**
- Create: `src/app/(dashboard)/jobs/[threadId]/page.tsx`
- Create: `src/components/jobs/JobDetailView.tsx`, `src/components/jobs/RunRow.tsx`
- Modify: `src/components/AppShell.tsx` (`pageTitle`이 `/jobs/`로 시작하면 "Jobs")

**Interfaces:**
- Consumes: Task 9 `api.job`, `JobDetail`, `JobRunView`. Task 10 `StatusBadge`. 기존 `EventRow`(`src/components/session/EventRow.tsx`)

- [x] **Step 1:** `RunRow`의 표시용 순수 함수 `runDurationLabel(run: JobRunView, now: Date): string`을 테스트로 먼저 고정한다. 실패를 확인한다.
  - 끝난 실행: `startedAt`~`endedAt`(예: "15분")
  - running: "진행 중 · 3분"
  - `queuedAt`이 있고 대기가 1분 이상이면 뒤에 " (대기 2분)"을 붙인다.
  - 끝 줄 없이 멈춘 실행(interrupted): "끝 기록 없음". 멈춘 시각이 없어 길이를 지어내지 않는다.
  - 함수는 `src/lib/jobRuns.ts`, 테스트는 `tests/lib/jobRuns.test.ts`에 둔다.
- [x] **Step 2:** 상세 화면을 구현한다.
  - 머리말: 스레드 이름 · 대상 · 실행 수 · 비용
  - 실행을 시간순으로 나열한다. 한 줄 = `StatusBadge` · kind · 시작–끝 · `runDurationLabel` · 세션 링크(`/sessions/[id]`)
  - ok·running이 아닌 실행은 기본으로 펼친다. 펼친 영역에 "멈추기 전 마지막 동작" 제목과 `lastEvents`를 `EventRow`로 그린다.
  - `sessionId`가 없으면 "Claude 세션이 열리기 전에 멈춤"을 보여 준다.
  - `sessionSynced`가 false면 "세션 기록 없음(sync 필요)"을 보여 준다.
  - pr 실행이 분기 세션 id를 알기 전에 죽으면 `sessionId`가 부모 작업 세션으로 남는다. 분기 세션은 늘 새 id라, pr 실행의 `sessionId`가 같은 스레드의 pr 아닌 실행과 같으면 부모 세션으로 본다(`sessionIsParentOfFork`). 이때 링크 문구는 "작업 세션 …"이고, 펼친 영역은 이벤트 대신 "분기한 세션을 기록하기 전에 멈춰 이 실행의 동작을 찾을 수 없음(링크는 분기하려던 작업 세션)"을 보여 준다.
  - 404면 세션 상세의 not-found 처리와 같은 문구 패턴을 쓴다.
- [x] **Step 3:** 검증 명령을 통과시킨다.
- [ ] **Step 4:** 커밋하고 devlog를 쓴다: `feat: job 상세 화면과 멈추기 전 마지막 동작`
- [x] **Step 5: 사람이 확인** (Claude Code 세션이 확인, devlog 2026-12-18)
  - PR 3의 timeout 실행을 펼치고, 마지막 도구 호출이 같은 세션의 `/sessions/[id]` 타임라인 끝부분과 같은지 본다.
  - 대기열 취소 실행에 "세션이 열리기 전" 문구가 나오는지 본다.

---

## PR 7 — JSON CLI (봇, tokentrail)

### Task 12: `pnpm run export`

**Files:**
- Create: `src/core/export/exportSessions.ts`
- Create: `scripts/export.ts`
- Modify: `package.json` (`"export": "tsx --env-file=.env scripts/export.ts"`)
- Modify: `README.md` ("다른 도구에서 쓰기" 절: 명령, 출력 형식, 본문 미포함)
- Test: `tests/core/export.test.ts`

**Interfaces:**
- Consumes: Task 4 `normalizeSessionLines`, 기존 `scanLogFiles`, `totalTokens`
- Produces:

```ts
export type ExportSession = {
  id: string; cwd: string; entrypoint: string | null; title: string | null;
  firstActivityAt: string; lastActivityAt: string;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
  apiCalls: number; userRequests: number; toolCalls: Record<string, number>; errors: number;
};
export type ExportResult = { v: 1; since: string; until: string; sessions: ExportSession[] };
export function exportSessions(claudeDir: string, range: { since: Date; until: Date }): Promise<ExportResult>;
```

- **기간 규칙(설계서 5.6)**
  - 파일은 `mtimeMs >= since`만 읽는다.
  - 세션은 기간 안에 API 호출이나 이벤트가 하나라도 있으면 낸다.
  - 모든 숫자는 기간 안의 호출·이벤트만 센다.
- **세는 규칙**
  - `userRequests`: `kind === "user"`이고 `agentId === null`인 이벤트의 줄 uuid(`#n` 앞부분) 개수
  - `toolCalls`: `tool_use` 이벤트의 `toolName`별 개수
  - `errors`: `isError` 이벤트 수
- **출력에 본문(preview·inputSummary)을 넣지 않는다.**
- **CLI**
  - `--since YYYY-MM-DD --until YYYY-MM-DD`를 `dashboard.config.ts`의 timezone 하루 시작·끝으로 바꾼다(`startOfDayInZone`·`endOfDayInZone`).
  - 결과를 stdout에 `JSON.stringify(result, null, 2)`로 낸다.
  - 인자가 잘못되면 stderr에 사용법을 내고 `exitCode = 1`로 끝낸다.

- [ ] **Step 1: 실패하는 테스트를 작성한다** (`tmpTree`, 지어낸 JSONL)
  - 이틀에 걸친 세션(1일 23:50 호출, 2일 00:10 호출)
    - 1일 범위 → 그 세션 1개, `apiCalls === 1`, 토큰은 23:50 호출분만
    - 2일 범위 → 같은 세션, 00:10 호출분만
  - `toolCalls`가 `{ Bash: 2, Read: 1 }`로 센다.
  - 블록 두 개로 나뉜 user 줄 하나 → `userRequests === 1`
  - 출력 JSON 문자열에 픽스처의 user 본문 문자열이 들어 있지 않다.
- [ ] **Step 2:** 실패를 확인한다.
- [ ] **Step 3:** 구현한다.
- [ ] **Step 4:** 검증 명령을 통과시킨다.
- [ ] **Step 5:** 커밋하고 devlog를 쓴다: `feat: 세션 JSON export CLI`
- [ ] **Step 6: 사람이 확인**
  - 어제 하루치 `pnpm run export -- --since <어제> --until <어제>`의 `tokens.total` 합을 본다.
  - 대시보드에서 같은 날짜 범위의 총 토큰과 같은지 비교한다.

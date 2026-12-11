# 에이전트 운영 대시보드 확장 설계서

- 날짜: 2026-12-10
- 대상 저장소: tokentrail(화면 이름 "씀씀이"), agent-bot(`~/Developer/agent-bot`)
- 기존 설계서: `docs/specs/2026-10-12-session-dashboard-design.md`
- 결정 과정: `docs/devlog/2026-12-10.md`

## 1. 왜 하는가

회사 맥북에 상시 에이전트(agent-bot: Discord 봇 + Claude Agent SDK)를 띄워 두고 작업을 맡긴다. 그런데 **"어젯밤 job이 왜 멈췄는지"를 확인하기 어렵다.** 이번 확장의 목적은 이 질문에 대시보드가 답하게 하는 것이다.

이 질문은 세션 JSONL만으로는 답할 수 없다(0단계 조사).

- JSONL에 남은 에이전트 세션 12개는 모두 정상 종료 모양(`end_turn` → stop hook → `cost-state`)으로 끝난다. 중단 표시는 없다.
- job을 멈추는 쪽은 봇이다. 타임아웃(`JOB_TIMEOUT_SEC`, 기본 900초), `!stop`, 스레드 삭제 모두 같은 `AbortController`로 끊는다. 결과는 Discord 문구로만 남고, 이 문구로는 타임아웃과 `!stop`도 구분되지 않는다.
- Claude 세션이 열리기 전에 멈춘 job(작업 공간 준비 실패, 대기열 취소)은 JSONL이 아예 없다.

그래서 **봇이 실행 결과를 기록하고, 대시보드가 그 기록과 세션 JSONL을 잇는다.**

이 과정은 블로그에 연재하고 포트폴리오로 쓴다. 그래서 결정과 시행착오를 `docs/devlog/YYYY-MM-DD.md`에 남긴다.

## 2. 목표 · 비목표 · 반목표

**목표**
- 스레드(job) 목록에서 멈춘 job을 찾고, 상세에서 "어느 실행이, 왜, 무엇을 하다가" 멈췄는지 본다.
- 세션 JSONL 정규화를 DB와 화면에서 분리된 순수 모듈로 만들고, JSON CLI로 다른 도구(daily-log 등)가 재사용할 수 있게 한다.
- 기존 토큰 사용량 기능(대시보드, 세션 목록, 세션 상세)은 그대로 둔다.

**비목표 (이번에 하지 않음, 순서만 정해 둠)**
- 기존 세션 목록·상세 보강: 요청 수·도구 호출 수·오류 수 열, 에이전트·대화형 구분
- 프로젝트별 추이. 선행 조건으로 job worktree를 repo 단위로 묶는 프로젝트 정규화가 필요하다.
- 에이전트 실시간 상태("지금 실행 중")
- daily-log(`~/bin/daily-log.sh`) 수정. CLI는 만들어 두기만 한다.
- 데모(Vercel)에 job 화면 노출

**반목표 (기술적으로 돌아가도 실패로 본다)**
- 세션 JSONL이나 봇 기록의 원문(회사 코드, 대화 내용, 오류 메시지)이 저장소·데모·외부 서비스로 나가는 것
- 기존 대시보드 숫자(토큰, 비용, 세션 수)가 정규화 분리 때문에 바뀌는 것
- 봇 기록 때문에 봇의 job 실행이 실패하는 것. 기록 쓰기 실패는 job 결과에 영향을 주지 않아야 한다.

## 3. 제약

- 기존 스택과 컨벤션을 따른다. **새 의존성은 추가 전에 사용자에게 묻는다.**
- Next.js 16.4는 학습 데이터와 다를 수 있다. 화면 코드를 쓰기 전에 `node_modules/next/dist/docs/`의 해당 가이드를 읽는다(AGENTS.md).
- main에 직접 커밋하지 않는다. 저장소마다 브랜치를 만들고 PR로 진행한다.
- 테스트 픽스처는 실제 로그 구조를 본떠 내용을 익명화해서 만든다. 실제 로그는 커밋하지 않는다.
- 검증 명령: tokentrail은 `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`. agent-bot은 `pnpm test`, `pnpm typecheck`.
- **구현 분담: 이번 확장은 전부 Claude가 구현하고 사용자가 리뷰한다.** 사용자의 목적이 에이전트를 더 활용해 보는 것이다. 기존 `CLAUDE.md`의 "실행 방식 C"는 2026-10-12 계획에만 적용되므로, 이번 계획의 분담을 `CLAUDE.md`에 함께 적는다.
- **실행 방식: 섞기.** PR 0(문서)과 PR 3(봇 기록)은 Claude Code 세션에서 직접 한다. 나머지 PR(1·2·4·5·6·7)은 Discord 봇에게 PR 단위로 맡긴다.
  - PR 3을 먼저 하는 이유: 이후 봇 작업이 처음부터 `jobs.jsonl`에 기록되게 하기 위해서다.
  - PR 3을 봇에게 맡기지 않는 이유: 봇이 자기 코드를 고치고 재시작하면 자기 job이 끊긴다.
  - 봇의 실패·중단은 그대로 job 화면을 검증하는 실제 데이터로 쓴다.
  - 봇에게 줄 작업 지시의 단위, 타임아웃(현재 15분) 조정 여부, 봇 결과를 검수하는 방법은 계획서에서 정한다.

## 4. 접근 (사용자가 고른 것)

| 결정 | 고른 것 | 고르지 않은 것과 이유 |
|---|---|---|
| 멈춘 이유를 어디서 얻나 | **봇이 실행 결과를 기록** | JSONL만으로 추정: 타임아웃과 `!stop`을 구분할 수 없고, 세션 전에 멈춘 job은 보이지 않는다 |
| 기록·화면 단위 | **기록은 실행 1회, 화면은 스레드** | 스레드 하나 = 이어 쓰는(resume) 작업 세션 1개 + 리뷰·E2E마다 새 세션. 세션 단위로 보면 중간에 끊긴 실행이 묻힌다 |
| 화면 순서 | **job 목록 → job 상세가 1순위** | 원래 순서(세션 목록 → 상세 → 추이)의 앞 두 화면은 이미 있다 |
| 봇 기록 전달 | **봇이 `jobs.jsonl`에 쓰고 tokentrail sync가 읽음** | 봇이 SQLite에 직접 쓰기: 스키마 결합, 잠금 충돌, DB 재생성 시 기록 소실. 봇 HTTP API: 재시작하면 과거가 사라진다(실시간 상태 화면에서 재검토) |
| 데이터 레이어 | **순수 정규화 모듈 + JSON CLI** | DB 조회 CLI만 추가: 정규화가 저장과 섞인 채 남는다. 별도 패키지: 모노레포 비용(나중에 옮길 수 있음). daily-log의 SQLite 직접 읽기: 스키마가 외부 약속이 된다 |

## 5. 설계

### 5.1 봇 실행 기록 `jobs.jsonl` (agent-bot)

**위치:** `config.root`(기본 `~/.agent`) 아래 `jobs.jsonl`, `sessions.json` 옆. *(Claude 판단)*

**쓰는 방식:** 줄은 네 종류다. *(Claude 판단, `session`은 2026-12-11 추가)*

- **`boot`:** 봇 프로세스가 뜰 때 한 줄을 쓴다. 마지막 boot보다 먼저 시작했는데 끝 줄이 없는 실행은 봇이 죽은 것이다(`interrupted`). 마지막 boot 이후 시작해서 끝 줄이 없는 실행은 아직 실행 중이다(`running`). 시간 기준으로 추측하지 않아도 된다.
- **`start`:** 실행이 대기열에서 나와 실제로 시작될 때 쓴다(`enqueue`에 넘긴 작업이 시작되는 시점). 대기열에 들어간 시각은 `queuedAt`에 담는다. 자동 리뷰 루프는 단계(work·review)마다 따로 실행으로 친다.
- **`session`:** 실행 중 세션 id를 처음 알게 되거나 바뀔 때 바로 쓴다(`runId`, `sessionId`). 끝 줄 없이 죽은 실행(`kill -9`)도 멈추기 전 마지막 동작을 찾을 수 있게 하려는 줄이다. PR 4 실제 기록 확인에서, 세션 id가 끝 줄에만 있으면 `interrupted` 실행의 마지막 동작이 비는 것을 보고 추가했다.
- **`end`:** 결과가 정해질 때 쓴다. 대기 중 취소처럼 시작하지 못하고 끝난 실행은 start와 end를 함께 쓴다.

```jsonc
{"v":1,"event":"boot","at":"2026-12-09T09:00:00.000Z"}
{"v":1,"event":"start","runId":"<uuid>","threadId":"…","threadName":"…","kind":"work","queuedAt":"2026-12-09T14:01:50.000Z","at":"2026-12-09T14:02:11.000Z"}
{"v":1,"event":"session","runId":"<uuid>","sessionId":"…","at":"2026-12-09T14:02:12.000Z"}
// 시작 시점에 몰랐던 값을 끝 줄에 담는다
{"v":1,"event":"end","runId":"<uuid>","at":"…","outcome":"timeout","jobId":"job-20261209-ab12","workspace":"worktree","tag":"tokentrail","cwd":"/Users/…/.agent/worktrees/tokentrail/job-…","sessionId":"…","sdkSubtype":null,"costUsd":0.42}
```

**봇 종료(SIGINT/SIGTERM)는 `shutdown`으로 남긴다.** 지금 종료 핸들러는 실행 중인 작업을 이유 없이 abort하고 곧바로 `process.exit(0)`한다. 그래서 `runClaude`의 비동기 끝 줄 쓰기와 경쟁한다. 바꾸는 방식은 이렇다. *(Claude 판단)*

- 종료 핸들러가 실행 중인 run마다 `outcome: "shutdown"` 끝 줄을 동기(`appendFileSync`)로 쓰고 나서 exit한다.
- 같은 run에 끝 줄이 두 번 써지지 않게 한다.
- 끝 줄에는 그때까지 알게 된 `jobId`·`workspace`·`tag`·`cwd`·`sessionId`를 채운다. 상세 화면이 이 값으로 멈추기 전 마지막 동작을 찾는다.
- 종료 중에 대기열에서 시작된 실행도 바로 `shutdown`으로 끝낸다.
- 크래시처럼 핸들러가 돌지 못한 경우만 시작 줄만 남아 `interrupted`가 된다. 의도한 재시작과 사고를 구분할 수 있다.

| 필드 | 설명 |
|---|---|
| `v` | 형식 버전. 지금은 1. tokentrail은 모르는 버전·모르는 event 줄을 건너뛴 줄로 센다. 새 event 추가는 버전을 올리지 않는다 |
| `runId` | 실행마다 새 UUID. 시작 줄과 끝 줄을 잇는다 |
| `threadId`, `threadName` | Discord 스레드. 화면의 job 단위 |
| `kind` | `work` · `review`(`!review`, 자동 리뷰 루프 단계) · `e2e` · `pr`(커밋 메시지 작성) |
| `jobId`, `workspace`, `tag`, `cwd` | `Workspace` 값. `job` 모드는 `tag`가 없다 |
| `sessionId` | SDK가 알려 준 세션 id. 세션이 열리기 전에 끝났으면 없다 |
| `outcome` | 아래 표 |
| `sdkSubtype` | SDK result의 subtype(예: `error_max_turns`). 그 밖에는 null |
| `costUsd` | SDK가 준 `total_cost_usd`. 없으면 null. **세션 누적값이다**(아래) |

| outcome | 판정 |
|---|---|
| `ok` | SDK result가 success이고 `is_error`가 아님 |
| `api_error` | success인데 `is_error` (인증 만료 등) |
| `sdk_error` | result subtype이 success가 아님 |
| `timeout` | `abort.abort("timeout")` |
| `stopped` | `!stop`, `abort.abort("stop")` |
| `thread_deleted` | 스레드 삭제, `abort.abort("thread_deleted")` |
| `cancelled` | Claude 실행 전에 `!stop`·삭제로 멈춤(대기열, 작업 공간 준비 중, 루프 단계 사이). 루프 단계 사이 취소는 다음 단계의 실행으로 기록한다 |
| `shutdown` | 실행 중에 봇이 SIGINT/SIGTERM으로 종료됨 |
| `prep_failed` | 작업 공간 준비, dev 서버 기동 등 Claude 실행 전 단계의 예외 |
| `exception` | 그 밖의 예외 |

- **봇 코드 변경점:** 지금은 타임아웃과 `!stop`이 같은 `abort.abort()`를 부른다. `abort.abort(reason)`으로 이유를 넘기고, `runClaude`가 `abort.signal.reason`으로 outcome을 정한다.
- **오류 메시지 원문은 쓰지 않는다.** 오류 텍스트에 회사 코드와 대화 내용이 섞일 수 있다(반목표).
- **기록 쓰기는 job을 실패시키지 않는다.** 쓰기 예외는 `console.error`로 남기고 넘어간다(반목표).
- 형식의 기준 문서는 agent-bot README의 한 절에 둔다. tokentrail 설계서는 그 절을 가리킨다.

**`costUsd`는 누적값이다.** *(PR 1 실행 기록에서 발견, 2026-12-10 추가)*

- SDK의 `total_cost_usd`는 `query()` 한 번의 누적값이다. resume하거나 분기한 세션은 transcript에 저장된 합계에서 이어 센다(SDK 타입 주석).
- 그래서 같은 스레드의 `work` 실행은 실행마다 커지는 값을 남긴다(PR 1 스레드: 0.72 → 0.88 → 1.22 → … → 3.62). `pr`은 작업 세션을 분기하므로 그 시점 작업 세션 합계에서 이어진다. `review`·`e2e`는 새 세션이라 그 실행만의 값이다.
- 봇은 SDK 값을 그대로 남기고(형식 v1 유지), tokentrail이 실행별 비용을 계산한다. 규칙은 계획서 Task 7 `runCosts`. 스레드 비용은 실행별 비용의 합이다.
- 한계: 끝 줄에 `costUsd`가 없는 실행(timeout·중단)의 비용은 다음 `work` 실행의 차이에 섞여 들어갈 수 있다.

### 5.2 정규화 모듈 분리 (tokentrail `src/core/normalize`)

지금 `src/core/importer/importFile.ts`의 `collectDrafts`가 정규화를 한다(세션별 묶기, `message.id` 중복 제거, custom-title 우선, 시작·끝 시각). 이 부분을 DB 없이 쓸 수 있게 옮긴다.

```
src/core/
  parser/       parseLine (그대로)
  normalize/    normalizeSessionLines(lines) → { sessions, skippedLines }   ← collectDrafts 이동
                parseJobLine(line) → { ok, line: JobLine } | malformed          ← 새로 추가
  importer/     저장만: offset, 트랜잭션, upsert, 합계 재계산
  export/       CLI가 쓰는 읽기 경로: 파일 고르기 + normalize + JSON 직렬화
```

- **PR 순서:** 분리 PR은 동작 변경 없이 옮기기만 한다. 먼저 익명화 픽스처로 "import 후 DB 결과" 스냅샷 테스트를 깐 뒤 옮기고, 같은 테스트가 통과하는지 본다.
- **실제 데이터로 회귀 확인:** 분리 전후 브랜치에서 각각 새 DB에 전체 sync를 하고, 세션 수·API 호출 수·이벤트 수·토큰 합계가 같은지 비교한다(비교 스크립트는 scratchpad에 두고 커밋하지 않는다).

### 5.3 새 필드와 전체 다시 읽기 (tokentrail)

- `pnpm run sync -- --full`: 가져온 테이블과 `ImportedFile`을 비우고 처음부터 다시 읽는다. 새 필드가 이미 읽은 줄에 반영되게 하는 경로다. 화면 Sync 버튼은 지금처럼 이어 읽기만 한다. *(Claude 판단)*
- 이번 범위의 세션 필드 추가는 job 화면에 필요한 것만 한다.
  - `Session.entrypoint`(`sdk-ts` = 봇, `sdk-cli` = daily-log, `claude-desktop`·`cli`·`claude-vscode`)
  - assistant 줄의 `isApiErrorMessage` → 해당 이벤트 `isError`
- 나머지 후보(`pr-link`, `cost-state`, 권한 거부, `continued-in`)는 "세션 보강" 단계에서 다룬다.

### 5.4 봇 기록 가져오기 (tokentrail)

```prisma
model JobRun {
  runId        String    @id
  threadId     String
  threadName   String?
  kind         String
  queuedAt     DateTime?
  startedAt    DateTime
  endedAt      DateTime?
  outcome      String?   // null이면 아직 끝 줄이 없음
  jobId        String?
  workspace    String?
  tag          String?
  cwd          String?
  sessionId    String?   // Session과 FK를 걸지 않는다: 세션 JSONL이 아직 sync되지 않았을 수 있다
  sdkSubtype   String?
  costUsd      Float?
  sourceFileId String

  @@index([threadId, startedAt])
  @@index([startedAt])
}

model AgentBoot {
  at           DateTime @id
  sourceFileId String
}
```

- 스레드는 별도 테이블 없이 `JobRun`을 `threadId`로 묶어 조회한다. 스레드 이름은 마지막 실행 값을 쓴다. *(Claude 판단)*
- `.env`에 `AGENT_JOBS_FILE`(예: `/Users/…/.agent/jobs.jsonl`)을 둔다. 비어 있으면 job 가져오기를 건너뛴다.
- `runSync`가 세션 JSONL 다음에 이 파일을 같은 byte offset 방식(`ImportedFile`)으로 읽는다. 끝 줄이 시작 줄보다 먼저 들어올 일은 없지만, 같은 sync 안에서 순서대로 처리한다.
- **시작만 있는 실행은 조회 시점에 판정한다.** `outcome == null`인 실행이 가장 최근 `AgentBoot.at`보다 먼저 시작했으면 `interrupted`(봇 크래시), 그 뒤에 시작했으면 `running`이다. 대기·설치·dev 서버 준비 시간이 길어도 잘못 판정하지 않는다. *(Claude 판단)*
  - 알려진 한계: 봇이 크래시한 뒤 다시 뜨지 않으면 새 boot 줄이 없어서, 그 실행은 계속 `running`으로 보인다.
- 화면의 "소요"는 `startedAt`부터 잰다. 대기 시간(`startedAt - queuedAt`)은 상세에만 따로 보여 준다.

### 5.5 화면 (tokentrail)

사이드바에 "Jobs"(`/jobs`)를 추가한다. demo 모드에서는 메뉴와 라우트를 숨긴다. 데모 스냅샷 export도 `JobRun`을 내보내지 않는다.

**job 목록 `/jobs`**

```
Jobs                                   [최근 7일 ▾] [실패만 ☐]
───────────────────────────────────────────────────────────────
스레드                      대상          실행  마지막 결과     마지막 활동
대시보드 필터 버그 고쳐줘    tokentrail    4    ⏱ timeout      어제 23:41
CSV 정리해서 차트로          job 폴더      1    ✓ ok           어제 18:02
리뷰 루프 테스트             agent-bot     6    ⟳ interrupted  12/08 02:13
```

- 정렬: 마지막 활동 최신순
- 필터: 기간(실행 시작·끝이 기간 안에 있는 스레드), "실패만"(마지막 결과가 ok도 running도 아님)
- 대상: `tag`가 있으면 tag, 없으면 "job 폴더"

**job 상세 `/jobs/[threadId]`**

```
대시보드 필터 버그 고쳐줘 · tokentrail · 실행 4 · $1.20
───────────────────────────────────────────────────────────────
✓ work    12/09 22:10–22:18  8분   ok          세션 a1b2… →
✓ review  12/09 22:18–22:21  3분   ok          세션 c3d4… →
✓ work    12/09 23:20–23:26  6분   ok          세션 a1b2… →
⏱ work    12/09 23:26–23:41  15분  timeout     세션 a1b2… →
   └ 멈추기 전 마지막 동작 (이 실행 구간의 이벤트)
     23:40  Bash   pnpm test --watch            ← 마지막 도구 호출
     23:38  ✗ 결과 오류  (Edit)
     23:37  응답   "테스트를 다시 돌려 보겠습니다…"
```

- 실행마다 종류, 시작–끝, 소요, outcome, 세션 링크를 보여 준다. 세션 링크는 기존 `/sessions/[id]`로 간다.
- 실패한 실행(ok도 running도 아닌 것)은 펼쳐서 **그 세션의 이벤트 중 실행 구간에 든 마지막 몇 개**를 보여 준다. 구간은 `[startedAt, endedAt]`이고, 끝 줄이 없는 interrupted 실행은 `startedAt` 뒤의 첫 boot까지다. resume으로 같은 세션을 이어 쓴 다음 실행의 이벤트가 섞이지 않게 하기 위해서다. 기존 `EventRow` 컴포넌트를 재사용한다. 이벤트 개수는 빌더가 정한다.
- 세션이 없는 실행(cancelled, prep_failed)은 "Claude 세션이 열리기 전에 멈춤"으로 표시한다.
- 세션 JSONL이 아직 sync되지 않았으면 "세션 기록 없음(sync 필요)"으로 표시한다.

### 5.6 JSON CLI (tokentrail)

```bash
pnpm run export -- --since 2026-12-09 --until 2026-12-10   # stdout에 JSON
```

- DB를 거치지 않는다. 흐름은 `scanLogFiles` → `normalizeSessionLines` → 기간 필터 → JSON 출력이다.
  - 파일은 mtime이 `--since` 이후인 것만 읽는다. 그보다 먼저 마지막으로 수정된 파일에는 기간 안의 줄이 없다.
- **기간은 대시보드와 같은 기준으로 자른다.** *(Claude 판단)*
  - 세션: 기간 안에 활동(API 호출이나 이벤트)이 하나라도 있는 세션을 낸다.
  - 숫자: 토큰·요청 수·도구 호출 수는 기간 안의 호출·이벤트만 센다. 대시보드 overview가 `ApiCall.timestamp`로 자르는 것과 같아서, 며칠에 걸쳐 resume되는 봇 세션도 하루치만 잡힌다.
  - 그래서 normalize 결과는 세션 합계가 아니라 호출·이벤트 단위 레코드(타임스탬프 포함)를 유지하고, 합계는 export가 기간에 맞춰 낸다.
- 출력: `{ "v": 1, "since", "until", "sessions": [{ id, cwd, entrypoint, title, firstActivityAt, lastActivityAt, tokens, apiCalls, userRequests, toolCalls: {name: count}, errors }] }`. 시각은 기간 안의 첫·마지막 활동이다.
- **본문(미리보기 텍스트)은 기본 출력에서 뺀다.** 원문 노출을 줄이기 위해서다. 플래그로 켤지는 실제로 쓸 때 정한다. *(Claude 판단)*
- daily-log는 수정하지 않는다.

## 6. PR 단위와 확인 방법

PR마다 해당 날짜 devlog에 무엇을 했는지, 왜 그렇게 했는지, 막힌 점을 남긴다.

| # | 저장소 | 내용 | 확인 방법 |
|---|---|---|---|
| 0 | tokentrail | 이 설계서, 계획서, `CLAUDE.md`에 이번 분담 추가, devlog | 문서 리뷰 |
| 1 | tokentrail | 익명화 픽스처 스냅샷 테스트 → `core/normalize` 분리(동작 변경 없음) | 검증 명령 통과, 실제 데이터 분리 전후 합계 동일 |
| 2 | tokentrail | `sync --full`, `Session.entrypoint`, API 오류 이벤트 | 전체 다시 읽기 후 기존 대시보드 숫자 동일(API 오류 이벤트 수만 증가), `sdk-ts` 세션 수가 0단계 조사와 일치 |
| 3 | agent-bot | `jobs.jsonl` 기록(boot·start·end), abort 이유 구분, 종료 시 shutdown 기록 | 테스트 + 실제로 정상 job 1회, `!stop` 1회, `JOB_TIMEOUT_SEC=30` 타임아웃 1회 → outcome이 각각 ok·stopped·timeout. 실행 중 `launchctl kickstart -k`(SIGTERM) → shutdown 끝 줄과 새 boot 줄. 실행 중 `kill -9` → 시작 줄만 남음 |
| 4 | tokentrail | `JobRun`·`AgentBoot` 스키마, `AGENT_JOBS_FILE` 가져오기, 조회 쿼리 | 테스트 + 실제 파일의 run 수와 DB 실행 수 일치, PR 3의 `kill -9` 실행이 interrupted로 판정 |
| 5 | tokentrail | `/jobs` 목록, 사이드바, demo 숨김 | 브라우저에서 PR 3의 세 실행이 보이고 "실패만" 필터가 동작, demo 모드에서 메뉴 없음 |
| 6 | tokentrail | `/jobs/[threadId]` 상세, 마지막 동작 | 타임아웃 실행을 펼쳐 마지막 도구 호출이 JSONL과 맞음, 세션 없는 실행 표시 |
| 7 | tokentrail | export CLI | 하루치 출력의 토큰 합계가 대시보드의 같은 기간 토큰과 일치(같은 기준으로 자르므로), resume으로 이틀에 걸친 세션이 이틀 모두에 나오되 토큰은 나뉨 |

실행 순서는 PR 0 → PR 3(Claude Code 세션) → PR 1·2·4·5·6·7(봇)이다. PR 3은 PR 1·2와 독립이라 먼저 해도 된다.

## 7. 빌더에게 맡기는 것

- 컴포넌트 구조, 스타일 세부(기존 카드 스타일을 따른다)
- 실패 실행에서 보여 줄 마지막 이벤트 개수
- 픽스처의 구체 내용(구조는 실제 로그를 따르고 내용은 지어낸다)
- export CLI 출력 필드의 세부 이름
- agent-bot에서 기록 함수를 둘 파일(`src/jobs.ts` 등)과 테스트 방식(기존 `tsx --test`)

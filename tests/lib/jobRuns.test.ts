import { runDurationLabel, sessionIsParentOfFork } from "@/lib/jobRuns";
import type { JobRunView } from "@/server/queries/jobs";
import { expect, test } from "vitest";

function at(time: string): string {
  return `2026-10-12T${time}:00Z`;
}

function run(overrides: Partial<JobRunView>): JobRunView {
  return {
    runId: "r1",
    kind: "work",
    status: "ok",
    queuedAt: null,
    startedAt: at("01:00"),
    endedAt: at("01:15"),
    sessionId: "s1",
    sessionSynced: true,
    sdkSubtype: null,
    costUsd: null,
    lastEvents: [],
    ...overrides,
  };
}

const NOW = new Date(at("02:00"));

test("끝난 실행은 시작~끝 길이를 보여 준다", () => {
  expect(runDurationLabel(run({}), NOW)).toBe("15분");
  expect(runDurationLabel(run({ endedAt: "2026-10-12T01:00:30Z" }), NOW)).toBe(
    "1분 미만",
  );
  expect(runDurationLabel(run({ endedAt: at("02:05") }), NOW)).toBe(
    "1시간 5분",
  );
  expect(runDurationLabel(run({ endedAt: at("03:00") }), NOW)).toBe("2시간");
});

test("running은 지금까지의 길이를 진행 중으로 보여 준다", () => {
  expect(
    runDurationLabel(
      run({ status: "running", startedAt: at("01:57"), endedAt: null }),
      NOW,
    ),
  ).toBe("진행 중 · 3분");
});

test("끝 줄 없이 멈춘 실행은 길이를 지어내지 않는다", () => {
  expect(
    runDurationLabel(run({ status: "interrupted", endedAt: null }), NOW),
  ).toBe("끝 기록 없음");
});

test("대기가 1분 이상이면 대기 시간을 붙인다", () => {
  expect(runDurationLabel(run({ queuedAt: "2026-10-12T00:58:00Z" }), NOW)).toBe(
    "15분 (대기 2분)",
  );
  expect(runDurationLabel(run({ queuedAt: "2026-10-12T00:59:30Z" }), NOW)).toBe(
    "15분",
  );
});

test("pr 실행의 세션이 같은 스레드 작업 세션과 같으면 분기 전 부모 세션이다", () => {
  const work = run({ runId: "w", kind: "work", sessionId: "work-s" });
  const review = run({ runId: "rv", kind: "review", sessionId: "review-s" });
  const diedEarly = run({
    runId: "p1",
    kind: "pr",
    status: "interrupted",
    sessionId: "work-s",
  });
  const forked = run({ runId: "p2", kind: "pr", sessionId: "fork-s" });
  const runs = [work, review, diedEarly, forked];

  expect(sessionIsParentOfFork(diedEarly, runs)).toBe(true);
  expect(sessionIsParentOfFork(forked, runs)).toBe(false);
  expect(sessionIsParentOfFork(work, runs)).toBe(false);
  expect(
    sessionIsParentOfFork(run({ kind: "pr", sessionId: null }), runs),
  ).toBe(false);
});

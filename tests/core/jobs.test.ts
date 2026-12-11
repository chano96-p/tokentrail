import {
  type CostInput,
  parseJobLine,
  runCosts,
  runStatus,
} from "@/core/normalize/jobs";
import { describe, expect, test } from "vitest";

const START = {
  v: 1,
  event: "start",
  runId: "r1",
  threadId: "t1",
  threadName: "작업 스레드",
  kind: "work",
  queuedAt: "2026-12-09T14:01:50.000Z",
  at: "2026-12-09T14:02:11.000Z",
};

const END = {
  v: 1,
  event: "end",
  runId: "r1",
  at: "2026-12-09T14:10:00.000Z",
  outcome: "timeout",
  jobId: "job-20261209-ab12",
  workspace: "worktree",
  tag: "tokentrail",
  cwd: "/tmp/worktrees/tokentrail/job-20261209-ab12",
  sessionId: "s1",
  sdkSubtype: null,
  costUsd: 0.42,
};

function line(o: Record<string, unknown>): string {
  return JSON.stringify(o);
}

describe("parseJobLine", () => {
  test("boot 줄", () => {
    expect(
      parseJobLine(line({ v: 1, event: "boot", at: "2026-12-09T09:00:00Z" })),
    ).toEqual({
      status: "ok",
      line: { event: "boot", at: new Date("2026-12-09T09:00:00Z") },
    });
  });

  test("start 줄", () => {
    expect(parseJobLine(line(START))).toEqual({
      status: "ok",
      line: {
        event: "start",
        runId: "r1",
        threadId: "t1",
        threadName: "작업 스레드",
        kind: "work",
        queuedAt: new Date("2026-12-09T14:01:50.000Z"),
        at: new Date("2026-12-09T14:02:11.000Z"),
      },
    });
  });

  test("start 줄의 선택 필드가 없으면 null", () => {
    const r = parseJobLine(
      line({ ...START, threadName: undefined, queuedAt: undefined }),
    );
    expect(r.status).toBe("ok");
    expect(r.status === "ok" && r.line).toMatchObject({
      threadName: null,
      queuedAt: null,
    });
  });

  test("end 줄", () => {
    expect(parseJobLine(line(END))).toEqual({
      status: "ok",
      line: {
        event: "end",
        runId: "r1",
        at: new Date("2026-12-09T14:10:00.000Z"),
        outcome: "timeout",
        jobId: "job-20261209-ab12",
        workspace: "worktree",
        tag: "tokentrail",
        cwd: "/tmp/worktrees/tokentrail/job-20261209-ab12",
        sessionId: "s1",
        sdkSubtype: null,
        costUsd: 0.42,
      },
    });
  });

  test("end 줄의 선택 필드가 없으면 null", () => {
    const r = parseJobLine(
      line({ v: 1, event: "end", runId: "r1", at: END.at, outcome: "ok" }),
    );
    expect(r).toEqual({
      status: "ok",
      line: {
        event: "end",
        runId: "r1",
        at: new Date(END.at),
        outcome: "ok",
        jobId: null,
        workspace: null,
        tag: null,
        cwd: null,
        sessionId: null,
        sdkSubtype: null,
        costUsd: null,
      },
    });
  });

  test("모르는 버전(v: 2)은 malformed", () => {
    expect(parseJobLine(line({ ...START, v: 2 }))).toEqual({
      status: "malformed",
    });
  });

  test("모르는 outcome은 malformed", () => {
    expect(parseJobLine(line({ ...END, outcome: "exploded" }))).toEqual({
      status: "malformed",
    });
  });

  test("session 줄", () => {
    expect(
      parseJobLine(
        line({
          v: 1,
          event: "session",
          runId: "r1",
          sessionId: "s1",
          at: "2026-12-09T14:02:12Z",
        }),
      ),
    ).toEqual({
      status: "ok",
      line: {
        event: "session",
        runId: "r1",
        sessionId: "s1",
        at: new Date("2026-12-09T14:02:12Z"),
      },
    });
  });

  test("모르는 event는 malformed", () => {
    expect(parseJobLine(line({ ...START, event: "pause" }))).toEqual({
      status: "malformed",
    });
  });

  test.each([
    ["boot", { v: 1, event: "boot" }],
    ["모든 줄 v", { ...START, v: undefined }],
    ["모든 줄 at", { ...START, at: undefined }],
    ["start runId", { ...START, runId: undefined }],
    ["start threadId", { ...START, threadId: undefined }],
    ["start kind", { ...START, kind: undefined }],
    [
      "session runId",
      { v: 1, event: "session", sessionId: "s1", at: "2026-12-09T14:02:12Z" },
    ],
    [
      "session sessionId",
      { v: 1, event: "session", runId: "r1", at: "2026-12-09T14:02:12Z" },
    ],
    ["end runId", { ...END, runId: undefined }],
    ["end outcome", { ...END, outcome: undefined }],
    ["end at", { ...END, at: undefined }],
  ])("필수 필드 없음(%s) → malformed", (_name, o) => {
    expect(parseJobLine(line(o))).toEqual({ status: "malformed" });
  });

  test("날짜로 읽을 수 없는 at은 malformed", () => {
    expect(parseJobLine(line({ ...START, at: "어제" }))).toEqual({
      status: "malformed",
    });
  });

  test("깨진 JSON은 malformed", () => {
    expect(parseJobLine('{"v":1,"event":"bo')).toEqual({
      status: "malformed",
    });
    expect(parseJobLine("null")).toEqual({ status: "malformed" });
  });
});

describe("runStatus", () => {
  const boot = new Date("2026-12-09T12:00:00Z");

  test("outcome이 있으면 그대로", () => {
    expect(
      runStatus(
        { outcome: "timeout", startedAt: new Date("2026-12-09T11:00:00Z") },
        boot,
      ),
    ).toBe("timeout");
  });

  test("끝 줄 없이 마지막 boot 이전에 시작 → interrupted", () => {
    expect(
      runStatus(
        { outcome: null, startedAt: new Date("2026-12-09T11:00:00Z") },
        boot,
      ),
    ).toBe("interrupted");
  });

  test("끝 줄 없이 마지막 boot 이후에 시작 → running", () => {
    expect(
      runStatus(
        { outcome: null, startedAt: new Date("2026-12-09T13:00:00Z") },
        boot,
      ),
    ).toBe("running");
  });

  test("boot 기록이 없으면 running", () => {
    expect(
      runStatus(
        { outcome: null, startedAt: new Date("2026-12-09T11:00:00Z") },
        null,
      ),
    ).toBe("running");
  });
});

describe("runCosts", () => {
  function runs(items: [kind: string, costUsd: number | null][]): CostInput[] {
    return items.map(([kind, costUsd], i) => ({
      runId: `r${i}`,
      kind,
      startedAt: new Date(Date.UTC(2026, 11, 9, 10, i)),
      costUsd,
    }));
  }

  function costs(input: CostInput[]): (number | null)[] {
    const result = runCosts(input);
    return [...input]
      .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())
      .map((r) => {
        const cost = result.get(r.runId) ?? null;
        // 0.5 - 0.3 같은 부동소수 오차를 비교에서 없앤다.
        return cost === null ? null : Math.round(cost * 1000) / 1000;
      });
  }

  test("work는 직전 work와의 차이, review는 그대로, pr은 차이지만 base를 바꾸지 않는다", () => {
    expect(
      costs(
        runs([
          ["work", 1.0],
          ["review", 0.2],
          ["work", 1.5],
          ["pr", 2.3],
          ["work", 1.8],
        ]),
      ),
    ).toEqual([1.0, 0.2, 0.5, 0.8, 0.3]);
  });

  test("순서가 섞여 들어와도 startedAt 순으로 계산한다", () => {
    const input = runs([
      ["work", 1.0],
      ["review", 0.2],
      ["work", 1.5],
      ["pr", 2.3],
      ["work", 1.8],
    ]);
    const shuffled = [input[4], input[2], input[0], input[3], input[1]];
    expect(costs(shuffled)).toEqual([1.0, 0.2, 0.5, 0.8, 0.3]);
  });

  test("누적값이 줄면 새 세션으로 보고 그대로 쓴다", () => {
    expect(
      costs(
        runs([
          ["work", 3.0],
          ["work", 0.4],
        ]),
      ),
    ).toEqual([3.0, 0.4]);
  });

  test("costUsd가 null이면 결과도 null이고 base는 그대로", () => {
    expect(
      costs(
        runs([
          ["work", 1.0],
          ["work", null],
          ["work", 1.6],
        ]),
      ),
    ).toEqual([1.0, null, 0.6]);
  });

  test("e2e는 새 세션이라 그대로", () => {
    expect(
      costs(
        runs([
          ["work", 1.0],
          ["e2e", 0.3],
          ["work", 1.2],
        ]),
      ),
    ).toEqual([1.0, 0.3, 0.2]);
  });
});

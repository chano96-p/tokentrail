// agent-bot이 남기는 jobs.jsonl 형식 v1. 기준 문서는 agent-bot README의 실행 기록 절이다.

export const OUTCOMES = [
  "ok",
  "api_error",
  "sdk_error",
  "timeout",
  "stopped",
  "thread_deleted",
  "cancelled",
  "prep_failed",
  "exception",
  "shutdown",
] as const;
export type Outcome = (typeof OUTCOMES)[number];
export type RunStatus = Outcome | "running" | "interrupted";

export type JobLine =
  | { event: "boot"; at: Date }
  | {
      event: "start";
      runId: string;
      threadId: string;
      threadName: string | null;
      kind: string;
      queuedAt: Date | null;
      at: Date;
    }
  // 봇이 세션 id를 알게 된 즉시 쓰는 줄. 끝 줄 없이 죽은 실행도 세션을 찾을 수 있다
  | { event: "session"; runId: string; sessionId: string; at: Date }
  | {
      event: "end";
      runId: string;
      at: Date;
      outcome: Outcome;
      jobId: string | null;
      workspace: string | null;
      tag: string | null;
      cwd: string | null;
      sessionId: string | null;
      sdkSubtype: string | null;
      costUsd: number | null;
    };

const FORMAT_VERSION = 1;

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asDate(value: unknown): Date | null {
  const text = asString(value);
  if (text === null) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

function asOutcome(value: unknown): Outcome | null {
  return OUTCOMES.find((o) => o === value) ?? null;
}

export function parseJobLine(
  line: string,
): { status: "ok"; line: JobLine } | { status: "malformed" } {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return { status: "malformed" };
  }
  const entry = asRecord(raw);

  // 모르는 버전은 필드 의미가 달라졌을 수 있어 추측해서 읽지 않는다.
  if (entry.v !== FORMAT_VERSION) return { status: "malformed" };
  const at = asDate(entry.at);
  if (!at) return { status: "malformed" };

  if (entry.event === "boot") {
    return { status: "ok", line: { event: "boot", at } };
  }

  const runId = asString(entry.runId);
  if (!runId) return { status: "malformed" };

  if (entry.event === "start") {
    const threadId = asString(entry.threadId);
    const kind = asString(entry.kind);
    if (!threadId || !kind) return { status: "malformed" };
    return {
      status: "ok",
      line: {
        event: "start",
        runId,
        threadId,
        threadName: asString(entry.threadName),
        kind,
        queuedAt: asDate(entry.queuedAt),
        at,
      },
    };
  }

  if (entry.event === "session") {
    const sessionId = asString(entry.sessionId);
    if (!sessionId) return { status: "malformed" };
    return { status: "ok", line: { event: "session", runId, sessionId, at } };
  }

  if (entry.event === "end") {
    const outcome = asOutcome(entry.outcome);
    if (!outcome) return { status: "malformed" };
    return {
      status: "ok",
      line: {
        event: "end",
        runId,
        at,
        outcome,
        jobId: asString(entry.jobId),
        workspace: asString(entry.workspace),
        tag: asString(entry.tag),
        cwd: asString(entry.cwd),
        sessionId: asString(entry.sessionId),
        sdkSubtype: asString(entry.sdkSubtype),
        costUsd: asNumber(entry.costUsd),
      },
    };
  }

  return { status: "malformed" };
}

// 끝 줄이 없는 실행은 시간으로 추측하지 않고 마지막 boot와 비교한다. 봇이 다시 떴다면 그 전에 시작한 실행은 죽은 것이다.
export function runStatus(
  run: { outcome: string | null; startedAt: Date },
  lastBootAt: Date | null,
): RunStatus {
  if (run.outcome !== null) return run.outcome as Outcome;
  if (lastBootAt && run.startedAt < lastBootAt) return "interrupted";
  return "running";
}

export type CostInput = {
  runId: string;
  kind: string;
  startedAt: Date;
  costUsd: number | null;
};

// costUsd는 SDK가 준 세션 누적값이라 실행별 비용으로 바꾼다(설계서 5.1).
// work는 같은 세션을 resume하고, pr은 그 세션을 분기하며, review·e2e는 새 세션이다.
export function runCosts(threadRuns: CostInput[]): Map<string, number | null> {
  const sorted = [...threadRuns].sort(
    (a, b) => a.startedAt.getTime() - b.startedAt.getTime(),
  );
  const costs = new Map<string, number | null>();
  let base: number | null = null;

  const diff = (cost: number): number =>
    base === null || cost < base ? cost : cost - base;

  for (const run of sorted) {
    if (run.costUsd === null) {
      costs.set(run.runId, null);
    } else if (run.kind === "work") {
      costs.set(run.runId, diff(run.costUsd));
      base = run.costUsd;
    } else if (run.kind === "pr") {
      costs.set(run.runId, diff(run.costUsd));
    } else {
      costs.set(run.runId, run.costUsd);
    }
  }
  return costs;
}

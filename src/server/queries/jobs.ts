import { type RunStatus, runCosts, runStatus } from "@/core/normalize/jobs";
import type { EventKind } from "@/core/parser/types";
import type { JobRun, PrismaClient } from "@prisma/client";
import type { TimelineEventView } from "./sessionDetail";

export type JobListParams = { from: Date; to: Date; failedOnly: boolean };

export type JobListItem = {
  threadId: string;
  threadName: string | null;
  target: string | null; // tag가 있는 가장 최근 실행의 tag, 없으면 null("job 폴더")
  runCount: number;
  lastStatus: RunStatus;
  lastActivityAt: string;
  costUsd: number; // runCosts 합(null은 0)
};

export type JobRunView = {
  runId: string;
  kind: string;
  status: RunStatus;
  queuedAt: string | null;
  startedAt: string;
  endedAt: string | null;
  sessionId: string | null;
  sessionSynced: boolean;
  sdkSubtype: string | null;
  costUsd: number | null; // runCosts로 낸 이 실행의 비용. 기록된 누적값이 아니다
  lastEvents: TimelineEventView[]; // status가 ok·running이 아닐 때만 채움, 최대 LAST_EVENTS_LIMIT
};

export type JobDetail = {
  threadId: string;
  threadName: string | null;
  target: string | null;
  costUsd: number;
  runs: JobRunView[];
};

export const LAST_EVENTS_LIMIT = 5;

export const DEMO_JOBS_ERROR = "데모에서는 job 기록을 볼 수 없습니다.";

function byStartedAt(a: JobRun, b: JobRun): number {
  return a.startedAt.getTime() - b.startedAt.getTime();
}

function lastActivity(run: JobRun): Date {
  return run.endedAt ?? run.startedAt;
}

// tag는 끝 줄에만 있어서 끝 줄 없이 죽은 실행에는 없다. 그런 실행이 마지막이어도 대상이 "job 폴더"로 보이지 않게
// tag가 있는 가장 최근 실행의 값을 쓴다. runs는 startedAt 오름차순이다.
function latestTag(runs: JobRun[]): string | null {
  return runs.findLast((r) => r.tag !== null)?.tag ?? null;
}

function threadCosts(runs: JobRun[]): {
  perRun: Map<string, number | null>;
  total: number;
} {
  const perRun = runCosts(runs);
  let total = 0;
  for (const cost of perRun.values()) total += cost ?? 0;
  return { perRun, total };
}

async function bootTimes(db: PrismaClient): Promise<Date[]> {
  const boots = await db.agentBoot.findMany({
    select: { at: true },
    orderBy: { at: "asc" },
  });
  return boots.map((b) => b.at);
}

export async function listJobs(
  db: PrismaClient,
  p: JobListParams,
): Promise<JobListItem[]> {
  const inRange = { gte: p.from, lte: p.to };
  const touched = await db.jobRun.groupBy({
    by: ["threadId"],
    where: { OR: [{ startedAt: inRange }, { endedAt: inRange }] },
  });
  if (touched.length === 0) return [];

  const [runs, boots] = await Promise.all([
    db.jobRun.findMany({
      where: { threadId: { in: touched.map((t) => t.threadId) } },
    }),
    bootTimes(db),
  ]);
  const lastBootAt = boots.at(-1) ?? null;

  const byThread = new Map<string, JobRun[]>();
  for (const run of runs) {
    const list = byThread.get(run.threadId) ?? [];
    list.push(run);
    byThread.set(run.threadId, list);
  }

  const items: { item: JobListItem; activity: Date }[] = [];
  for (const [threadId, threadRuns] of byThread) {
    threadRuns.sort(byStartedAt);
    const latest = threadRuns[threadRuns.length - 1];
    const activity = new Date(
      Math.max(...threadRuns.map((r) => lastActivity(r).getTime())),
    );
    // 기간 안에서 시작했어도 기간 뒤에 또 실행됐다면 그 스레드는 더 나중 기간에 속한다.
    if (activity < p.from || activity > p.to) continue;

    const lastStatus = runStatus(latest, lastBootAt);
    if (p.failedOnly && (lastStatus === "ok" || lastStatus === "running")) {
      continue;
    }

    items.push({
      item: {
        threadId,
        threadName: latest.threadName,
        target: latestTag(threadRuns),
        runCount: threadRuns.length,
        lastStatus,
        lastActivityAt: activity.toISOString(),
        costUsd: threadCosts(threadRuns).total,
      },
      activity,
    });
  }

  return items
    .sort((a, b) => b.activity.getTime() - a.activity.getTime())
    .map(({ item }) => item);
}

// 같은 스레드의 work 실행은 resume으로 같은 세션을 쓴다. 끝 줄이 없는 실행의 구간을 now까지 잡으면
// 봇 재시작 뒤 이어진 다음 실행의 이벤트가 섞이므로, interrupted는 다음 boot에서 끊는다.
function windowEnd(
  run: JobRun,
  status: RunStatus,
  boots: Date[],
  now: Date,
): Date {
  if (run.endedAt) return run.endedAt;
  if (status === "interrupted") {
    const nextBoot = boots.find((b) => b > run.startedAt);
    if (nextBoot) return nextBoot;
  }
  return now;
}

async function lastEventsOf(
  db: PrismaClient,
  sessionId: string,
  from: Date,
  to: Date,
): Promise<TimelineEventView[]> {
  const events = await db.timelineEvent.findMany({
    where: { sessionId, timestamp: { gte: from, lte: to } },
    omit: { sourceFileId: true },
    orderBy: [{ timestamp: "desc" }, { uuid: "desc" }],
    take: LAST_EVENTS_LIMIT,
  });
  return events.reverse().map((event) => ({
    ...event,
    kind: event.kind as EventKind,
    timestamp: event.timestamp.toISOString(),
    tokens: null,
  }));
}

export async function getJobDetail(
  db: PrismaClient,
  threadId: string,
): Promise<JobDetail | null> {
  const [runs, boots] = await Promise.all([
    db.jobRun.findMany({ where: { threadId } }),
    bootTimes(db),
  ]);
  if (runs.length === 0) return null;
  runs.sort(byStartedAt);

  const lastBootAt = boots.at(-1) ?? null;
  const now = new Date();
  const { perRun, total } = threadCosts(runs);

  const sessionIds = [
    ...new Set(runs.flatMap((r) => (r.sessionId ? [r.sessionId] : []))),
  ];
  const synced = new Set(
    (
      await db.session.findMany({
        where: { id: { in: sessionIds } },
        select: { id: true },
      })
    ).map((s) => s.id),
  );

  const views: JobRunView[] = [];
  for (const run of runs) {
    const status = runStatus(run, lastBootAt);
    const sessionSynced = run.sessionId !== null && synced.has(run.sessionId);
    const failed = status !== "ok" && status !== "running";

    views.push({
      runId: run.runId,
      kind: run.kind,
      status,
      queuedAt: run.queuedAt?.toISOString() ?? null,
      startedAt: run.startedAt.toISOString(),
      endedAt: run.endedAt?.toISOString() ?? null,
      sessionId: run.sessionId,
      sessionSynced,
      sdkSubtype: run.sdkSubtype,
      costUsd: perRun.get(run.runId) ?? null,
      lastEvents:
        failed && sessionSynced && run.sessionId
          ? await lastEventsOf(
              db,
              run.sessionId,
              run.startedAt,
              windowEnd(run, status, boots, now),
            )
          : [],
    });
  }

  const latest = runs[runs.length - 1];
  return {
    threadId,
    threadName: latest.threadName,
    target: latestTag(runs),
    costUsd: total,
    runs: views,
  };
}

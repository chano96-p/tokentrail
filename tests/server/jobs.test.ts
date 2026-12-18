import { getJobDetail, listJobs } from "@/server/queries/jobs";
import type { PrismaClient } from "@prisma/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ev, seedTimeline } from "../helpers/seed";
import { createTestDb } from "../helpers/testDb";

let db: PrismaClient;
let cleanup: () => Promise<void>;

beforeEach(async () => {
  const testDb = await createTestDb();
  db = testDb.db;
  cleanup = testDb.cleanup;
});

afterEach(async () => {
  await cleanup();
});

// time은 "HH:MM" (2026-10-12 UTC). seed의 ev()와 같은 날이다.
function at(time: string): Date {
  return new Date(`2026-10-12T${time}:00Z`);
}

type RunSeed = {
  runId: string;
  threadId?: string;
  kind?: string;
  start: string;
  end?: string;
  outcome?: string;
  sessionId?: string;
  costUsd?: number;
  tag?: string;
  threadName?: string;
};

async function jobsFile() {
  return db.importedFile.upsert({
    where: { path: "jobs" },
    create: { path: "jobs", size: 0, mtimeMs: 0, byteOffset: 0 },
    update: {},
  });
}

async function seedRuns(runs: RunSeed[]) {
  const file = await jobsFile();
  await db.jobRun.createMany({
    data: runs.map((r) => ({
      runId: r.runId,
      threadId: r.threadId ?? "t1",
      threadName: r.threadName ?? null,
      kind: r.kind ?? "work",
      startedAt: at(r.start),
      endedAt: r.end ? at(r.end) : null,
      outcome: r.outcome ?? (r.end ? "ok" : null),
      sessionId: r.sessionId ?? null,
      costUsd: r.costUsd ?? null,
      tag: r.tag ?? null,
      sourceFileId: file.id,
    })),
  });
}

async function seedBoot(time: string) {
  const file = await jobsFile();
  await db.agentBoot.create({
    data: { at: at(time), sourceFileId: file.id },
  });
}

const DAY = { from: at("00:00"), to: at("23:59") };

test("failedOnly면 마지막 실행이 ok·running이 아닌 스레드만 나온다", async () => {
  await seedRuns([
    { runId: "a1", threadId: "ok", start: "01:00", end: "01:10" },
    {
      runId: "b1",
      threadId: "bad",
      start: "02:00",
      end: "02:15",
      outcome: "timeout",
    },
  ]);

  const all = await listJobs(db, { ...DAY, failedOnly: false });
  expect(all.map((j) => j.threadId)).toEqual(["bad", "ok"]);

  const failed = await listJobs(db, { ...DAY, failedOnly: true });
  expect(failed.map((j) => [j.threadId, j.lastStatus])).toEqual([
    ["bad", "timeout"],
  ]);
});

test("누적 costUsd를 실행별 비용으로 바꿔 더한다", async () => {
  await seedRuns([
    {
      runId: "r1",
      kind: "work",
      start: "01:00",
      end: "01:10",
      costUsd: 1.0,
      threadName: "옛 이름",
    },
    { runId: "r2", kind: "review", start: "01:11", end: "01:12", costUsd: 0.2 },
    {
      runId: "r3",
      kind: "work",
      start: "01:20",
      end: "01:30",
      costUsd: 1.5,
      threadName: "새 이름",
      tag: "tokentrail",
    },
  ]);

  const [item] = await listJobs(db, { ...DAY, failedOnly: false });
  expect(item).toMatchObject({
    threadId: "t1",
    threadName: "새 이름",
    target: "tokentrail",
    runCount: 3,
    lastStatus: "ok",
    lastActivityAt: at("01:30").toISOString(),
  });
  expect(item.costUsd).toBeCloseTo(1.7);

  const detail = await getJobDetail(db, "t1");
  expect(detail!.costUsd).toBeCloseTo(1.7);
  expect(detail!.runs.map((r) => r.runId)).toEqual(["r1", "r2", "r3"]);
  const costs = detail!.runs.map((r) => r.costUsd!);
  expect(costs[0]).toBeCloseTo(1.0);
  expect(costs[1]).toBeCloseTo(0.2);
  expect(costs[2]).toBeCloseTo(0.5);
});

test("마지막 실행이 interrupted라 tag가 없으면 tag가 있는 가장 최근 실행의 값을 target으로 쓴다", async () => {
  await seedRuns([
    { runId: "r1", start: "01:00", end: "01:10", tag: "옛 대상" },
    { runId: "r2", start: "01:20", end: "01:30", tag: "tokentrail" },
    { runId: "r3", start: "01:40" },
  ]);
  await seedBoot("02:00");

  const [item] = await listJobs(db, { ...DAY, failedOnly: false });
  expect(item).toMatchObject({
    lastStatus: "interrupted",
    target: "tokentrail",
  });
  expect((await getJobDetail(db, "t1"))!.target).toBe("tokentrail");
});

test("boot 이전에 시작해 끝 줄이 없는 실행은 interrupted, 이후면 running", async () => {
  await seedRuns([
    { runId: "old", threadId: "t1", start: "01:00" },
    { runId: "new", threadId: "t2", start: "03:00" },
  ]);
  await seedBoot("02:00");

  expect((await getJobDetail(db, "t1"))!.runs[0].status).toBe("interrupted");
  expect((await getJobDetail(db, "t2"))!.runs[0].status).toBe("running");
});

test("timeout 실행의 lastEvents는 구간 안의 마지막 5개를 오래된 순으로 낸다", async () => {
  await seedTimeline(
    db,
    "s1",
    [
      ev("before", "user", "00:59"),
      ...[1, 2, 3, 4, 5, 6, 7].map((i) => ev(`e${i}`, "tool_use", `01:0${i}`)),
      ev("after", "assistant_text", "01:30"),
    ],
    [],
  );
  await seedRuns([
    {
      runId: "r1",
      start: "01:00",
      end: "01:15",
      outcome: "timeout",
      sessionId: "s1",
    },
  ]);

  const [run] = (await getJobDetail(db, "t1"))!.runs;
  expect(run.sessionSynced).toBe(true);
  expect(run.lastEvents.map((e) => e.uuid)).toEqual([
    "e3",
    "e4",
    "e5",
    "e6",
    "e7",
  ]);
});

test("ok 실행은 lastEvents를 채우지 않는다", async () => {
  await seedTimeline(db, "s1", [ev("e1", "user", "01:01")], []);
  await seedRuns([
    { runId: "r1", start: "01:00", end: "01:15", sessionId: "s1" },
  ]);

  expect((await getJobDetail(db, "t1"))!.runs[0].lastEvents).toEqual([]);
});

test("interrupted 실행의 구간은 다음 boot에서 끝나 이어진 실행의 이벤트가 섞이지 않는다", async () => {
  await seedTimeline(
    db,
    "s1",
    [ev("e1", "tool_use", "01:05"), ev("e2", "tool_use", "02:05")],
    [],
  );
  await seedRuns([
    { runId: "r1", start: "01:00", sessionId: "s1" },
    { runId: "r2", start: "02:01", sessionId: "s1" },
  ]);
  await seedBoot("02:00");

  const detail = await getJobDetail(db, "t1");
  const r1 = detail!.runs.find((r) => r.runId === "r1")!;
  expect(r1.status).toBe("interrupted");
  expect(r1.lastEvents.map((e) => e.uuid)).toEqual(["e1"]);
});

test("기간 시작 전에 시작해 기간 안에 끝난 실행의 스레드도 나온다", async () => {
  await seedRuns([{ runId: "r1", start: "00:30", end: "02:00" }]);

  const items = await listJobs(db, {
    from: at("01:00"),
    to: at("03:00"),
    failedOnly: false,
  });
  expect(items.map((j) => j.threadId)).toEqual(["t1"]);
});

test("기간 밖 스레드는 나오지 않는다", async () => {
  await seedRuns([{ runId: "r1", start: "00:30", end: "00:40" }]);

  expect(
    await listJobs(db, {
      from: at("01:00"),
      to: at("03:00"),
      failedOnly: false,
    }),
  ).toEqual([]);
});

test("sessionId의 세션이 아직 sync되지 않았으면 sessionSynced가 false이고 lastEvents는 비어 있다", async () => {
  await seedRuns([
    {
      runId: "r1",
      start: "01:00",
      end: "01:10",
      outcome: "timeout",
      sessionId: "없는-세션",
    },
  ]);

  const [run] = (await getJobDetail(db, "t1"))!.runs;
  expect(run.sessionSynced).toBe(false);
  expect(run.lastEvents).toEqual([]);
});

test("없는 스레드는 null", async () => {
  expect(await getJobDetail(db, "없음")).toBeNull();
});

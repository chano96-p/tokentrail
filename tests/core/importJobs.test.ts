import { appendFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { importJobsFile } from "@/core/importer/importJobs";
import type { ScannedFile } from "@/core/importer/scan";
import { runSync } from "@/core/importer/sync";
import type { PrismaClient } from "@prisma/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { tmpFile, tmpTree } from "../helpers/fs";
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

const BOOT = { v: 1, event: "boot", at: "2026-12-09T09:00:00.000Z" };
const START = {
  v: 1,
  event: "start",
  runId: "r1",
  threadId: "t1",
  threadName: "PR 4",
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
  sdkSubtype: "error_max_turns",
  costUsd: 0.42,
};

function toJsonl(lines: unknown[]): string {
  return lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
}

async function scanned(filePath: string): Promise<ScannedFile> {
  const { size, mtimeMs } = await stat(filePath);
  return { path: filePath, size, mtimeMs };
}

async function importJobs(filePath: string) {
  return importJobsFile(db, await scanned(filePath));
}

test("boot·start·end 세 줄 → 실행 1개와 boot 1개", async () => {
  const file = await tmpFile(toJsonl([BOOT, START, END]));

  expect(await importJobs(file)).toEqual({ newRuns: 1, skippedLines: 0 });

  const runs = await db.jobRun.findMany({ omit: { sourceFileId: true } });
  expect(runs).toEqual([
    {
      runId: "r1",
      threadId: "t1",
      threadName: "PR 4",
      kind: "work",
      queuedAt: new Date(START.queuedAt),
      startedAt: new Date(START.at),
      endedAt: new Date(END.at),
      outcome: "timeout",
      jobId: "job-20261209-ab12",
      workspace: "worktree",
      tag: "tokentrail",
      cwd: "/tmp/worktrees/tokentrail/job-20261209-ab12",
      sessionId: "s1",
      sdkSubtype: "error_max_turns",
      costUsd: 0.42,
    },
  ]);
  expect(await db.agentBoot.findMany({ select: { at: true } })).toEqual([
    { at: new Date(BOOT.at) },
  ]);
});

test("start만 있을 때 sync하고 end를 덧붙여 sync하면 같은 실행이 갱신된다", async () => {
  const file = await tmpFile(toJsonl([START]));

  expect(await importJobs(file)).toEqual({ newRuns: 1, skippedLines: 0 });
  expect(
    await db.jobRun.findUniqueOrThrow({ where: { runId: "r1" } }),
  ).toMatchObject({ outcome: null, endedAt: null });

  await appendFile(file, toJsonl([END]));
  expect(await importJobs(file)).toEqual({ newRuns: 0, skippedLines: 0 });

  expect(await db.jobRun.count()).toBe(1);
  expect(
    await db.jobRun.findUniqueOrThrow({ where: { runId: "r1" } }),
  ).toMatchObject({ outcome: "timeout", endedAt: new Date(END.at) });
});

test("끝 줄 없이 죽은 실행도 session 줄로 세션 id가 남는다 (끝 줄이 세션 id 없이 와도 지우지 않음)", async () => {
  const session = (sessionId: string) => ({
    v: 1,
    event: "session",
    runId: "r1",
    sessionId,
    at: "2026-12-09T14:02:12.000Z",
  });
  const file = await tmpFile(toJsonl([START, session("s0"), session("s1")]));

  expect(await importJobs(file)).toEqual({ newRuns: 1, skippedLines: 0 });
  expect(
    await db.jobRun.findUniqueOrThrow({ where: { runId: "r1" } }),
  ).toMatchObject({ sessionId: "s1", outcome: null });

  await appendFile(file, toJsonl([{ ...END, sessionId: undefined }]));
  await importJobs(file);
  expect(
    await db.jobRun.findUniqueOrThrow({ where: { runId: "r1" } }),
  ).toMatchObject({ sessionId: "s1", outcome: "timeout" });
});

test("session 줄이 start와 다른 sync에 와도 반영되고, 끝 줄의 세션 id가 있으면 그 값이 이긴다", async () => {
  const file = await tmpFile(toJsonl([START]));
  await importJobs(file);

  await appendFile(
    file,
    toJsonl([
      { v: 1, event: "session", runId: "r1", sessionId: "s0", at: START.at },
    ]),
  );
  expect(await importJobs(file)).toEqual({ newRuns: 0, skippedLines: 0 });
  expect(
    (await db.jobRun.findUniqueOrThrow({ where: { runId: "r1" } })).sessionId,
  ).toBe("s0");

  await appendFile(file, toJsonl([END]));
  await importJobs(file);
  expect(
    (await db.jobRun.findUniqueOrThrow({ where: { runId: "r1" } })).sessionId,
  ).toBe("s1");
});

test("시작 줄이 없는 실행의 session 줄은 건너뛴 줄로 센다", async () => {
  const file = await tmpFile(
    toJsonl([
      { v: 1, event: "session", runId: "nope", sessionId: "s1", at: START.at },
    ]),
  );
  expect(await importJobs(file)).toEqual({ newRuns: 0, skippedLines: 1 });
});

test("개행 없이 반쯤 써진 마지막 줄은 다음 sync에서 들어온다", async () => {
  const endLine = JSON.stringify(END);
  const half = endLine.slice(0, 40);
  const file = await tmpFile(toJsonl([START]) + half);

  expect(await importJobs(file)).toEqual({ newRuns: 1, skippedLines: 0 });
  expect(
    (await db.jobRun.findUniqueOrThrow({ where: { runId: "r1" } })).outcome,
  ).toBeNull();

  await appendFile(file, endLine.slice(40) + "\n");
  expect(await importJobs(file)).toEqual({ newRuns: 0, skippedLines: 0 });
  expect(
    (await db.jobRun.findUniqueOrThrow({ where: { runId: "r1" } })).outcome,
  ).toBe("timeout");
});

test("start 없는 end는 건너뛴 줄로 센다", async () => {
  const file = await tmpFile(toJsonl([{ ...END, runId: "없음" }]));

  expect(await importJobs(file)).toEqual({ newRuns: 0, skippedLines: 1 });
  expect(await db.jobRun.count()).toBe(0);
});

test("모르는 버전 줄은 건너뛰고 나머지는 가져온다", async () => {
  const file = await tmpFile(
    toJsonl([{ ...START, runId: "r0", v: 2 }, START, END]),
  );

  expect(await importJobs(file)).toEqual({ newRuns: 1, skippedLines: 1 });
});

test("파일 크기가 줄면 처음부터 다시 읽어 중복 없이 들어온다", async () => {
  const file = await tmpFile(toJsonl([BOOT, START, END]));
  await importJobs(file);

  const second = { ...START, runId: "r2", at: "2026-12-09T15:00:00.000Z" };
  await writeFile(file, toJsonl([BOOT, second]));
  expect(await importJobs(file)).toEqual({ newRuns: 1, skippedLines: 0 });

  expect(
    (await db.jobRun.findMany({ select: { runId: true } })).map((r) => r.runId),
  ).toEqual(["r2"]);
  expect(await db.agentBoot.count()).toBe(1);
});

test("runSync가 jobsFile을 가져와 newJobRuns를 센다", async () => {
  const dir = await tmpTree({ "projects/.keep": "" });
  const jobsFile = path.join(dir, "jobs.jsonl");
  await writeFile(jobsFile, toJsonl([BOOT, START, END]));

  const summary = await runSync(db, dir, { jobsFile });
  expect(summary.newJobRuns).toBe(1);

  expect((await runSync(db, dir, { jobsFile })).newJobRuns).toBe(0);
});

test("jobsFile이 아직 없으면 실패하지 않고 실행 0개로 끝난다", async () => {
  const dir = await tmpTree({ "projects/.keep": "" });

  const summary = await runSync(db, dir, {
    jobsFile: "/없는/경로/jobs.jsonl",
  });
  expect(summary.newJobRuns).toBe(0);
});

test("full이면 실행 기록도 처음부터 다시 읽는다", async () => {
  const dir = await tmpTree({ "projects/.keep": "" });
  const jobsFile = path.join(dir, "jobs.jsonl");
  await writeFile(jobsFile, toJsonl([BOOT, START, END]));
  await runSync(db, dir, { jobsFile });
  await db.jobRun.update({ where: { runId: "r1" }, data: { tag: null } });

  const summary = await runSync(db, dir, { jobsFile, full: true });

  expect(summary.newJobRuns).toBe(1);
  expect(
    await db.jobRun.findUniqueOrThrow({ where: { runId: "r1" } }),
  ).toMatchObject({ tag: "tokentrail" });
  expect(await db.agentBoot.count()).toBe(1);
});

import { GET as rawGET } from "@/app/api/sessions/[id]/events/[uuid]/raw/route";
import { GET as jobGET } from "@/app/api/jobs/[threadId]/route";
import { GET as jobsGET } from "@/app/api/jobs/route";
import { POST as syncPOST } from "@/app/api/sync/route";
import type { PrismaClient } from "@prisma/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createTestDb } from "../helpers/testDb";

let db: PrismaClient;
let cleanup: () => Promise<void>;

vi.mock("@/server/db", () => ({ getDb: () => db }));

beforeEach(async () => {
  const testDb = await createTestDb();
  db = testDb.db;
  cleanup = testDb.cleanup;
});

afterEach(async () => {
  await cleanup();
});

test("demo 모드에서 sync와 raw는 403", async () => {
  vi.stubEnv("APP_MODE", "demo");
  expect((await syncPOST()).status).toBe(403);
  expect(
    (
      await rawGET(new Request("http://x"), {
        params: Promise.resolve({ id: "s1", uuid: "u1" }),
      })
    ).status,
  ).toBe(403);
});

test("demo 모드에서 job 목록과 상세는 404", async () => {
  vi.stubEnv("APP_MODE", "demo");
  expect((await jobsGET(new Request("http://x/api/jobs"))).status).toBe(404);
  expect(
    (
      await jobGET(new Request("http://x/api/jobs/x"), {
        params: Promise.resolve({ threadId: "x" }),
      })
    ).status,
  ).toBe(404);
});

test("AGENT_JOBS_FILE이 비어 있으면 configured가 false", async () => {
  vi.stubEnv("APP_MODE", "local");
  vi.stubEnv("AGENT_JOBS_FILE", "");
  const response = await jobsGET(new Request("http://x/api/jobs?range=7d"));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ items: [], configured: false });
});

test("AGENT_JOBS_FILE이 있으면 configured가 true", async () => {
  vi.stubEnv("APP_MODE", "local");
  vi.stubEnv("AGENT_JOBS_FILE", "/tmp/jobs.jsonl");
  const response = await jobsGET(new Request("http://x/api/jobs"));
  expect((await response.json()).configured).toBe(true);
});

test("없는 스레드는 404", async () => {
  vi.stubEnv("APP_MODE", "local");
  const response = await jobGET(new Request("http://x/api/jobs/none"), {
    params: Promise.resolve({ threadId: "none" }),
  });
  expect(response.status).toBe(404);
});

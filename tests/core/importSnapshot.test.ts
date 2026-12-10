import { appendFile } from "node:fs/promises";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { runSync } from "@/core/importer/sync";
import {
  assistantLine,
  titleLine,
  userText,
  userToolResult,
} from "../helpers/fixtures";
import { tmpTree } from "../helpers/fs";
import { createTestDb } from "../helpers/testDb";

// 정규화 코드를 옮길 때(Task 4) 결과가 바뀌지 않았는지 보는 안전망이다. 현재 코드의 결과가 기준이다.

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

function toJsonl(lines: unknown[]): string {
  return (
    lines
      .map((l) => (typeof l === "string" ? l : JSON.stringify(l)))
      .join("\n") + "\n"
  );
}

function at<T extends object>(
  line: T,
  time: string,
  sessionId = "s1",
  parentUuid: string | null = null,
) {
  return {
    ...line,
    sessionId,
    parentUuid,
    timestamp: `2026-10-12T${time}:00Z`,
  };
}

const s1Lines = [
  at(userText("작업 시작", "s1-u1"), "01:00"),
  at(
    assistantLine({
      id: "m1",
      uuid: "s1-a1",
      blocks: [{ type: "thinking", thinking: "생각" }],
    }),
    "01:01",
    "s1",
    "s1-u1",
  ),
  at(
    assistantLine({
      id: "m1",
      uuid: "s1-a2",
      blocks: [{ type: "text", text: "확인할게요" }],
    }),
    "01:01",
    "s1",
    "s1-a1",
  ),
  at(
    assistantLine({
      id: "m1",
      uuid: "s1-a3",
      blocks: [
        { type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } },
      ],
    }),
    "01:01",
    "s1",
    "s1-a2",
  ),
  titleLine("ai", "AI 제목 1"),
  titleLine("custom", "내 제목"),
  titleLine("ai", "AI 제목 2"),
  { ...at(userText("메타 줄", "s1-meta"), "01:02"), isMeta: true },
  '{"type":"user","sessionId":"s1",',
  at(
    userToolResult({ uuid: "s1-r1", content: "없음", is_error: true }),
    "01:03",
    "s1",
    "s1-a3",
  ),
];

const s2Lines = [
  at(userText("서브에이전트 띄우기", "s2-u1"), "02:00", "s2"),
  at(
    assistantLine({
      id: "m2",
      uuid: "s2-a1",
      blocks: [
        { type: "thinking", thinking: "나눠서 맡기자" },
        { type: "text", text: "서브에이전트 둘을 띄웁니다" },
        { type: "tool_use", id: "t2", name: "Task", input: {} },
      ],
    }),
    "02:01",
    "s2",
    "s2-u1",
  ),
  {
    ...at(assistantLine({ id: "m3", uuid: "s2-x1" }), "02:02", "s2", "s2-a1"),
    agentId: "agent-x",
  },
  {
    ...at(userText("x 결과", "s2-x2"), "02:03", "s2", "s2-x1"),
    agentId: "agent-x",
  },
  {
    ...at(assistantLine({ id: "m4", uuid: "s2-y1" }), "02:04", "s2", "s2-a1"),
    agentId: "agent-y",
  },
];

async function snapshot(skippedLines: number) {
  const sessions = await db.session.findMany({
    orderBy: { id: "asc" },
    select: {
      id: true,
      project: { select: { cwd: true, name: true } },
      gitBranch: true,
      cliVersion: true,
      title: true,
      titleSource: true,
      startedAt: true,
      endedAt: true,
      inputTokens: true,
      outputTokens: true,
      cacheReadTokens: true,
      cacheWriteTokens: true,
      totalTokens: true,
      subagentCount: true,
    },
  });
  const apiCalls = await db.apiCall.findMany({
    orderBy: [{ sessionId: "asc" }, { messageId: "asc" }],
    select: {
      sessionId: true,
      messageId: true,
      agentId: true,
      cacheWrite5mTokens: true,
      cacheWrite1hTokens: true,
      sourceFile: { select: { path: true } },
    },
  });
  const events = await db.timelineEvent.findMany({
    orderBy: [{ sessionId: "asc" }, { uuid: "asc" }],
    select: {
      sessionId: true,
      uuid: true,
      kind: true,
      isError: true,
      toolName: true,
      agentId: true,
      parentUuid: true,
      apiCallId: true,
      sourceFile: { select: { path: true } },
    },
  });
  // 임시 폴더 경로는 실행마다 달라서 파일 이름만 남긴다.
  const fileName = <T extends { sourceFile: { path: string } }>(row: T) => ({
    ...row,
    sourceFile: path.basename(row.sourceFile.path),
  });
  return {
    sessions,
    apiCalls: apiCalls.map(fileName),
    events: events.map(fileName),
    skippedLines,
  };
}

test("import 결과가 정규화 분리 전후로 같다", async () => {
  const dir = await tmpTree({
    "projects/p/s1.jsonl": toJsonl(s1Lines),
    "projects/p/s2.jsonl": toJsonl(s2Lines),
  });

  const first = await runSync(db, dir);
  expect(await snapshot(first.skippedLines)).toMatchInlineSnapshot(`
    {
      "apiCalls": [
        {
          "agentId": null,
          "cacheWrite1hTokens": 5,
          "cacheWrite5mTokens": 15,
          "messageId": "m1",
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
        },
        {
          "agentId": null,
          "cacheWrite1hTokens": 5,
          "cacheWrite5mTokens": 15,
          "messageId": "m2",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
        },
        {
          "agentId": "agent-x",
          "cacheWrite1hTokens": 5,
          "cacheWrite5mTokens": 15,
          "messageId": "m3",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
        },
        {
          "agentId": "agent-y",
          "cacheWrite1hTokens": 5,
          "cacheWrite5mTokens": 15,
          "messageId": "m4",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
        },
      ],
      "events": [
        {
          "agentId": null,
          "apiCallId": "m1",
          "isError": false,
          "kind": "thinking",
          "parentUuid": "s1-u1",
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
          "toolName": null,
          "uuid": "s1-a1",
        },
        {
          "agentId": null,
          "apiCallId": "m1",
          "isError": false,
          "kind": "assistant_text",
          "parentUuid": "s1-a1",
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
          "toolName": null,
          "uuid": "s1-a2",
        },
        {
          "agentId": null,
          "apiCallId": "m1",
          "isError": false,
          "kind": "tool_use",
          "parentUuid": "s1-a2",
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
          "toolName": "Bash",
          "uuid": "s1-a3",
        },
        {
          "agentId": null,
          "apiCallId": null,
          "isError": true,
          "kind": "tool_result",
          "parentUuid": "s1-a3",
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
          "toolName": null,
          "uuid": "s1-r1",
        },
        {
          "agentId": null,
          "apiCallId": null,
          "isError": false,
          "kind": "user",
          "parentUuid": null,
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
          "toolName": null,
          "uuid": "s1-u1",
        },
        {
          "agentId": null,
          "apiCallId": "m2",
          "isError": false,
          "kind": "thinking",
          "parentUuid": "s2-u1",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
          "toolName": null,
          "uuid": "s2-a1",
        },
        {
          "agentId": null,
          "apiCallId": "m2",
          "isError": false,
          "kind": "assistant_text",
          "parentUuid": "s2-u1",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
          "toolName": null,
          "uuid": "s2-a1#1",
        },
        {
          "agentId": null,
          "apiCallId": "m2",
          "isError": false,
          "kind": "tool_use",
          "parentUuid": "s2-u1",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
          "toolName": "Task",
          "uuid": "s2-a1#2",
        },
        {
          "agentId": null,
          "apiCallId": null,
          "isError": false,
          "kind": "user",
          "parentUuid": null,
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
          "toolName": null,
          "uuid": "s2-u1",
        },
        {
          "agentId": "agent-x",
          "apiCallId": "m3",
          "isError": false,
          "kind": "assistant_text",
          "parentUuid": "s2-a1",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
          "toolName": null,
          "uuid": "s2-x1",
        },
        {
          "agentId": "agent-x",
          "apiCallId": null,
          "isError": false,
          "kind": "user",
          "parentUuid": "s2-x1",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
          "toolName": null,
          "uuid": "s2-x2",
        },
        {
          "agentId": "agent-y",
          "apiCallId": "m4",
          "isError": false,
          "kind": "assistant_text",
          "parentUuid": "s2-a1",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
          "toolName": null,
          "uuid": "s2-y1",
        },
      ],
      "sessions": [
        {
          "cacheReadTokens": 100,
          "cacheWriteTokens": 20,
          "cliVersion": "2.0.0",
          "endedAt": 2026-10-12T01:03:00.000Z,
          "gitBranch": "main",
          "id": "s1",
          "inputTokens": 10,
          "outputTokens": 5,
          "project": {
            "cwd": "/Users/me/proj",
            "name": "proj",
          },
          "startedAt": 2026-10-12T01:00:00.000Z,
          "subagentCount": 0,
          "title": "내 제목",
          "titleSource": "custom",
          "totalTokens": 135,
        },
        {
          "cacheReadTokens": 300,
          "cacheWriteTokens": 60,
          "cliVersion": "2.0.0",
          "endedAt": 2026-10-12T02:04:00.000Z,
          "gitBranch": "main",
          "id": "s2",
          "inputTokens": 30,
          "outputTokens": 15,
          "project": {
            "cwd": "/Users/me/proj",
            "name": "proj",
          },
          "startedAt": 2026-10-12T02:00:00.000Z,
          "subagentCount": 2,
          "title": null,
          "titleSource": null,
          "totalTokens": 405,
        },
      ],
      "skippedLines": 1,
    }
  `);

  await appendFile(
    path.join(dir, "projects/p/s1.jsonl"),
    toJsonl([
      at(
        assistantLine({
          id: "m1",
          uuid: "s1-a4",
          blocks: [{ type: "text", text: "이어진 블록" }],
        }),
        "01:01",
        "s1",
        "s1-a3",
      ),
      at(userText("다음 요청", "s1-u2"), "01:10", "s1", "s1-r1"),
      at(assistantLine({ id: "m5", uuid: "s1-a5" }), "01:11", "s1", "s1-u2"),
      titleLine("ai", "AI 제목 3"),
    ]),
  );

  const second = await runSync(db, dir);
  expect(await snapshot(second.skippedLines)).toMatchInlineSnapshot(`
    {
      "apiCalls": [
        {
          "agentId": null,
          "cacheWrite1hTokens": 5,
          "cacheWrite5mTokens": 15,
          "messageId": "m1",
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
        },
        {
          "agentId": null,
          "cacheWrite1hTokens": 5,
          "cacheWrite5mTokens": 15,
          "messageId": "m5",
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
        },
        {
          "agentId": null,
          "cacheWrite1hTokens": 5,
          "cacheWrite5mTokens": 15,
          "messageId": "m2",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
        },
        {
          "agentId": "agent-x",
          "cacheWrite1hTokens": 5,
          "cacheWrite5mTokens": 15,
          "messageId": "m3",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
        },
        {
          "agentId": "agent-y",
          "cacheWrite1hTokens": 5,
          "cacheWrite5mTokens": 15,
          "messageId": "m4",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
        },
      ],
      "events": [
        {
          "agentId": null,
          "apiCallId": "m1",
          "isError": false,
          "kind": "thinking",
          "parentUuid": "s1-u1",
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
          "toolName": null,
          "uuid": "s1-a1",
        },
        {
          "agentId": null,
          "apiCallId": "m1",
          "isError": false,
          "kind": "assistant_text",
          "parentUuid": "s1-a1",
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
          "toolName": null,
          "uuid": "s1-a2",
        },
        {
          "agentId": null,
          "apiCallId": "m1",
          "isError": false,
          "kind": "tool_use",
          "parentUuid": "s1-a2",
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
          "toolName": "Bash",
          "uuid": "s1-a3",
        },
        {
          "agentId": null,
          "apiCallId": "m1",
          "isError": false,
          "kind": "assistant_text",
          "parentUuid": "s1-a3",
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
          "toolName": null,
          "uuid": "s1-a4",
        },
        {
          "agentId": null,
          "apiCallId": "m5",
          "isError": false,
          "kind": "assistant_text",
          "parentUuid": "s1-u2",
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
          "toolName": null,
          "uuid": "s1-a5",
        },
        {
          "agentId": null,
          "apiCallId": null,
          "isError": true,
          "kind": "tool_result",
          "parentUuid": "s1-a3",
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
          "toolName": null,
          "uuid": "s1-r1",
        },
        {
          "agentId": null,
          "apiCallId": null,
          "isError": false,
          "kind": "user",
          "parentUuid": null,
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
          "toolName": null,
          "uuid": "s1-u1",
        },
        {
          "agentId": null,
          "apiCallId": null,
          "isError": false,
          "kind": "user",
          "parentUuid": "s1-r1",
          "sessionId": "s1",
          "sourceFile": "s1.jsonl",
          "toolName": null,
          "uuid": "s1-u2",
        },
        {
          "agentId": null,
          "apiCallId": "m2",
          "isError": false,
          "kind": "thinking",
          "parentUuid": "s2-u1",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
          "toolName": null,
          "uuid": "s2-a1",
        },
        {
          "agentId": null,
          "apiCallId": "m2",
          "isError": false,
          "kind": "assistant_text",
          "parentUuid": "s2-u1",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
          "toolName": null,
          "uuid": "s2-a1#1",
        },
        {
          "agentId": null,
          "apiCallId": "m2",
          "isError": false,
          "kind": "tool_use",
          "parentUuid": "s2-u1",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
          "toolName": "Task",
          "uuid": "s2-a1#2",
        },
        {
          "agentId": null,
          "apiCallId": null,
          "isError": false,
          "kind": "user",
          "parentUuid": null,
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
          "toolName": null,
          "uuid": "s2-u1",
        },
        {
          "agentId": "agent-x",
          "apiCallId": "m3",
          "isError": false,
          "kind": "assistant_text",
          "parentUuid": "s2-a1",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
          "toolName": null,
          "uuid": "s2-x1",
        },
        {
          "agentId": "agent-x",
          "apiCallId": null,
          "isError": false,
          "kind": "user",
          "parentUuid": "s2-x1",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
          "toolName": null,
          "uuid": "s2-x2",
        },
        {
          "agentId": "agent-y",
          "apiCallId": "m4",
          "isError": false,
          "kind": "assistant_text",
          "parentUuid": "s2-a1",
          "sessionId": "s2",
          "sourceFile": "s2.jsonl",
          "toolName": null,
          "uuid": "s2-y1",
        },
      ],
      "sessions": [
        {
          "cacheReadTokens": 200,
          "cacheWriteTokens": 40,
          "cliVersion": "2.0.0",
          "endedAt": 2026-10-12T01:11:00.000Z,
          "gitBranch": "main",
          "id": "s1",
          "inputTokens": 20,
          "outputTokens": 10,
          "project": {
            "cwd": "/Users/me/proj",
            "name": "proj",
          },
          "startedAt": 2026-10-12T01:00:00.000Z,
          "subagentCount": 0,
          "title": "내 제목",
          "titleSource": "custom",
          "totalTokens": 270,
        },
        {
          "cacheReadTokens": 300,
          "cacheWriteTokens": 60,
          "cliVersion": "2.0.0",
          "endedAt": 2026-10-12T02:04:00.000Z,
          "gitBranch": "main",
          "id": "s2",
          "inputTokens": 30,
          "outputTokens": 15,
          "project": {
            "cwd": "/Users/me/proj",
            "name": "proj",
          },
          "startedAt": 2026-10-12T02:00:00.000Z,
          "subagentCount": 2,
          "title": null,
          "titleSource": null,
          "totalTokens": 405,
        },
      ],
      "skippedLines": 0,
    }
  `);
});

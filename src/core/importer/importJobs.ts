import type { PrismaClient } from "@prisma/client";
import { parseJobLine } from "../normalize/jobs";
import { TRANSACTION_TIMEOUT_MS } from "./importFile";
import { readCompleteLines } from "./readLines";
import type { ScannedFile } from "./scan";

export type JobsImportResult = { newRuns: number; skippedLines: number };

export async function importJobsFile(
  db: PrismaClient,
  file: ScannedFile,
): Promise<JobsImportResult> {
  const existing = await db.importedFile.findUnique({
    where: { path: file.path },
  });

  if (existing && file.size === existing.byteOffset) {
    return { newRuns: 0, skippedLines: 0 };
  }
  // 크기가 줄었다면 파일이 새로 쓰인 것이라 이 파일에서 가져온 행을 지우고 처음부터 읽는다.
  const reimport = existing !== null && file.size < existing.byteOffset;
  const fromOffset = existing && !reimport ? existing.byteOffset : 0;

  const { lines, nextOffset } = await readCompleteLines(file.path, fromOffset);
  if (existing && !reimport && lines.length === 0) {
    return { newRuns: 0, skippedLines: 0 };
  }

  // jobs.jsonl은 지우지 않고 계속 커져, 처음 읽기·다시 읽기·full에서는 파일 전체를 이 트랜잭션에서 줄마다 쿼리한다.
  return db.$transaction(
    async (tx) => {
      if (reimport && existing) {
        const where = { sourceFileId: existing.id };
        await tx.jobRun.deleteMany({ where });
        await tx.agentBoot.deleteMany({ where });
      }

      const importedFile = await tx.importedFile.upsert({
        where: { path: file.path },
        create: {
          path: file.path,
          size: file.size,
          mtimeMs: file.mtimeMs,
          byteOffset: nextOffset,
        },
        update: {
          size: file.size,
          mtimeMs: file.mtimeMs,
          byteOffset: nextOffset,
        },
      });
      const sourceFileId = importedFile.id;

      let newRuns = 0;
      let skippedLines = 0;
      for (const raw of lines) {
        const parsed = parseJobLine(raw);
        if (parsed.status === "malformed") {
          skippedLines += 1;
          continue;
        }
        const line = parsed.line;

        if (line.event === "boot") {
          await tx.agentBoot.upsert({
            where: { at: line.at },
            create: { at: line.at, sourceFileId },
            update: {},
          });
        } else if (line.event === "start") {
          const found = await tx.jobRun.findUnique({
            where: { runId: line.runId },
            select: { runId: true },
          });
          if (found) {
            skippedLines += 1;
            continue;
          }
          await tx.jobRun.create({
            data: {
              runId: line.runId,
              threadId: line.threadId,
              threadName: line.threadName,
              kind: line.kind,
              queuedAt: line.queuedAt,
              startedAt: line.at,
              sourceFileId,
            },
          });
          newRuns += 1;
        } else if (line.event === "session") {
          const { count } = await tx.jobRun.updateMany({
            where: { runId: line.runId },
            data: { sessionId: line.sessionId },
          });
          if (count === 0) skippedLines += 1;
        } else {
          const { count } = await tx.jobRun.updateMany({
            where: { runId: line.runId },
            data: {
              endedAt: line.at,
              outcome: line.outcome,
              jobId: line.jobId,
              workspace: line.workspace,
              tag: line.tag,
              cwd: line.cwd,
              // session 줄로 이미 받은 값을 세션 id 없는 끝 줄이 지우지 않게 한다
              sessionId: line.sessionId ?? undefined,
              sdkSubtype: line.sdkSubtype,
              costUsd: line.costUsd,
            },
          });
          if (count === 0) skippedLines += 1;
        }
      }

      return { newRuns, skippedLines };
    },
    { timeout: TRANSACTION_TIMEOUT_MS },
  );
}

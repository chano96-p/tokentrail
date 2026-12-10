import type { PrismaClient } from "@prisma/client";
import { importFile } from "./importFile";
import { scanLogFiles } from "./scan";

export type SyncSummary = {
  filesScanned: number;
  filesImported: number;
  newApiCalls: number;
  newEvents: number;
  skippedLines: number;
};

// sync 스크립트와 API가 같은 기본값을 쓰도록 한 곳에 둔다.
export function getClaudeDir(): string {
  return process.env.CLAUDE_DIR || "~/.claude";
}

export type SyncOptions = {
  // 이미 읽은 줄은 이어 읽기에서 다시 보지 않으므로, parser가 새로 읽는 필드를 기존 행에 채우려면 전부 다시 읽어야 한다.
  full?: boolean;
  jobsFile?: string;
};

export async function runSync(
  db: PrismaClient,
  claudeDir: string,
  opts: SyncOptions = {},
): Promise<SyncSummary> {
  // 로그 폴더를 못 읽는 경우(CLAUDE_DIR 오타 등) DB가 비워진 채로 끝나지 않도록 스캔이 성공한 뒤에 지운다.
  const files = await scanLogFiles(claudeDir);

  if (opts.full) {
    // ApiCall·TimelineEvent는 ImportedFile·Session 삭제에 cascade로 함께 지워진다.
    await db.$transaction([
      db.importedFile.deleteMany(),
      db.session.deleteMany(),
      db.project.deleteMany(),
    ]);
  }

  const summary: SyncSummary = {
    filesScanned: files.length,
    filesImported: 0,
    newApiCalls: 0,
    newEvents: 0,
    skippedLines: 0,
  };

  for (const file of files) {
    const result = await importFile(db, file);
    if (result.status !== "unchanged") {
      summary.filesImported += 1;
    }
    summary.newApiCalls += result.newApiCalls;
    summary.newEvents += result.newEvents;
    summary.skippedLines += result.skippedLines;
  }

  return summary;
}

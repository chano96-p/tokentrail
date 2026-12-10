-- CreateTable
CREATE TABLE "JobRun" (
    "runId" TEXT NOT NULL PRIMARY KEY,
    "threadId" TEXT NOT NULL,
    "threadName" TEXT,
    "kind" TEXT NOT NULL,
    "queuedAt" DATETIME,
    "startedAt" DATETIME NOT NULL,
    "endedAt" DATETIME,
    "outcome" TEXT,
    "jobId" TEXT,
    "workspace" TEXT,
    "tag" TEXT,
    "cwd" TEXT,
    "sessionId" TEXT,
    "sdkSubtype" TEXT,
    "costUsd" REAL,
    "sourceFileId" TEXT NOT NULL,
    CONSTRAINT "JobRun_sourceFileId_fkey" FOREIGN KEY ("sourceFileId") REFERENCES "ImportedFile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AgentBoot" (
    "at" DATETIME NOT NULL PRIMARY KEY,
    "sourceFileId" TEXT NOT NULL,
    CONSTRAINT "AgentBoot_sourceFileId_fkey" FOREIGN KEY ("sourceFileId") REFERENCES "ImportedFile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "JobRun_threadId_startedAt_idx" ON "JobRun"("threadId", "startedAt");

-- CreateIndex
CREATE INDEX "JobRun_startedAt_idx" ON "JobRun"("startedAt");

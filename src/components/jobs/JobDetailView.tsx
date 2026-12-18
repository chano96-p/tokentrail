"use client";

import { LoadError, StaleNotice } from "@/components/StatusMessages";
import { api, ApiError, queryKeys, retryUnlessClientError } from "@/lib/api";
import { formatUsd } from "@/lib/format";
import type { JobDetail } from "@/server/queries/jobs";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { RunRow } from "./RunRow";

export function JobDetailSkeleton() {
  return (
    <div className="grid animate-pulse gap-4" aria-busy="true">
      <div className="h-5 w-24 rounded bg-line/60" />
      <div className="h-32 rounded-2xl bg-line/60" />
      <div className="h-96 rounded-2xl bg-line/60" />
    </div>
  );
}

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="min-w-0 truncate text-sm font-medium tabular-nums">
        {value}
      </dd>
    </div>
  );
}

function JobHeader({ job }: { job: JobDetail }) {
  return (
    <div className="grid gap-4">
      <Link href="/jobs" className="w-fit text-sm text-muted hover:text-fg">
        ← job 목록
      </Link>
      <header className="grid gap-6 rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <h2 className="min-w-0 truncate text-lg font-semibold tracking-tight">
          {job.threadName ?? (
            <span className="font-mono text-base text-muted">
              {job.threadId}
            </span>
          )}
        </h2>
        <dl className="grid grid-cols-3 gap-4">
          <Stat label="대상" value={job.target ?? "job 폴더"} />
          <Stat label="실행" value={job.runs.length} />
          <Stat label="비용" value={formatUsd(job.costUsd)} />
        </dl>
      </header>
    </div>
  );
}

export function JobDetailView({ threadId }: { threadId: string }) {
  const detail = useQuery({
    queryKey: queryKeys.job(threadId),
    queryFn: () => api.job(threadId),
    retry: retryUnlessClientError,
  });

  if (detail.isPending) return <JobDetailSkeleton />;
  if (isNotFound(detail.error)) {
    return (
      <div className="rounded-2xl border border-dashed border-line bg-surface p-8 text-center text-sm">
        <p>job을 찾을 수 없습니다</p>
        <Link
          href="/jobs"
          className="mt-3 inline-block underline underline-offset-2"
        >
          job 목록으로
        </Link>
      </div>
    );
  }
  if (!detail.data) {
    return <LoadError error={detail.error} onRetry={() => detail.refetch()} />;
  }

  const job = detail.data;
  const now = new Date();

  return (
    <div className="grid gap-4">
      {detail.isError && <StaleNotice />}
      <JobHeader job={job} />
      <ol className="divide-y divide-line rounded-2xl border border-line bg-surface">
        {job.runs.map((run) => (
          <RunRow key={run.runId} run={run} threadRuns={job.runs} now={now} />
        ))}
      </ol>
    </div>
  );
}

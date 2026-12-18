"use client";

import { LoadError, StaleNotice } from "@/components/StatusMessages";
import { api, queryKeys } from "@/lib/api";
import { formatRelative } from "@/lib/format";
import { useUrlFilters } from "@/lib/useUrlFilters";
import type { JobListItem } from "@/server/queries/jobs";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { StatusBadge } from "./StatusBadge";

export function JobTableSkeleton() {
  return (
    <div
      className="h-112 animate-pulse rounded-2xl bg-line/60"
      aria-busy="true"
    />
  );
}

export function FailedOnlyToggle() {
  const { values, set } = useUrlFilters();
  return (
    <label className="inline-flex h-8 cursor-pointer items-center gap-2 px-1 text-sm text-muted hover:text-fg">
      <input
        type="checkbox"
        checked={values.failed === "1"}
        onChange={(e) => set({ failed: e.target.checked ? "1" : null })}
        className="size-4 accent-fg"
      />
      실패만
    </label>
  );
}

function JobRow({ job, now }: { job: JobListItem; now: Date }) {
  return (
    // 행 전체를 누를 수 있게 스레드 링크의 클릭 영역을 행 크기로 넓힌다(SessionTable과 같은 방식).
    <tr className="relative border-b border-line last:border-0 hover:bg-fill/60">
      <td className="px-5 py-3">
        <Link
          href={`/jobs/${encodeURIComponent(job.threadId)}`}
          className="block max-w-80 truncate font-medium after:absolute after:inset-0"
        >
          {job.threadName ?? (
            <span className="font-mono text-xs text-muted">{job.threadId}</span>
          )}
        </Link>
      </td>
      <td className="px-3 py-3 text-muted">
        <div className="max-w-40 truncate">{job.target ?? "job 폴더"}</div>
      </td>
      <td className="px-3 py-3 text-right text-muted tabular-nums">
        {job.runCount}
      </td>
      <td className="px-3 py-3">
        <StatusBadge status={job.lastStatus} />
      </td>
      <td className="px-5 py-3 text-right whitespace-nowrap text-muted tabular-nums">
        {formatRelative(job.lastActivityAt, now)}
      </td>
    </tr>
  );
}

function JobsEmpty({
  configured,
  failedOnly,
}: {
  configured: boolean;
  failedOnly: boolean;
}) {
  let message: React.ReactNode;
  if (!configured) {
    message = (
      <>
        봇 기록 파일이 설정되지 않았습니다(.env의{" "}
        <code className="rounded bg-fill px-1 font-mono">AGENT_JOBS_FILE</code>)
      </>
    );
  } else if (failedOnly) {
    message = "기간 안에 실패한 실행이 없습니다.";
  } else {
    message = "기간 안에 실행 기록이 없습니다.";
  }
  return (
    <div className="rounded-lg border border-dashed border-line bg-surface p-8 text-center text-sm text-muted">
      {message}
    </div>
  );
}

export function JobTable() {
  const { values } = useUrlFilters();
  const jobs = useQuery({
    queryKey: queryKeys.jobs(values),
    queryFn: () => api.jobs(values),
    placeholderData: keepPreviousData,
  });

  if (jobs.isPending) return <JobTableSkeleton />;
  if (!jobs.data) {
    return <LoadError error={jobs.error} onRetry={() => jobs.refetch()} />;
  }

  const { items, configured } = jobs.data;
  const now = new Date();

  return (
    <div className="grid gap-4">
      {jobs.isError && <StaleNotice />}
      {items.length === 0 ? (
        <JobsEmpty configured={configured} failedOnly={values.failed === "1"} />
      ) : (
        <div
          className={`overflow-x-auto rounded-2xl border border-line bg-surface transition-opacity ${jobs.isPlaceholderData ? "opacity-60" : ""}`}
        >
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr className="border-b border-line">
                <th className="px-5 py-3 font-normal">스레드</th>
                <th className="px-3 py-3 font-normal">대상</th>
                <th className="px-3 py-3 text-right font-normal">실행</th>
                <th className="px-3 py-3 font-normal">마지막 결과</th>
                <th className="px-5 py-3 text-right font-normal">
                  마지막 활동
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((job) => (
                <JobRow key={job.threadId} job={job} now={now} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

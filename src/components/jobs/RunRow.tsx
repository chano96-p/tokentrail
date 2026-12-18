"use client";

import { useTimeZone } from "@/app/providers";
import { EventRow } from "@/components/session/EventRow";
import { formatDateTime } from "@/lib/format";
import { runDurationLabel, sessionIsParentOfFork } from "@/lib/jobRuns";
import type { JobRunView } from "@/server/queries/jobs";
import Link from "next/link";
import { StatusBadge } from "./StatusBadge";

function timeRange(run: JobRunView, timeZone: string): string {
  const start = formatDateTime(run.startedAt, timeZone);
  if (!run.endedAt) return `${start}–`;
  const end = formatDateTime(run.endedAt, timeZone);
  // 같은 날이면 끝은 시각만 적는다. "MM.DD HH:MM"의 앞 5자가 날짜다.
  return end.slice(0, 5) === start.slice(0, 5)
    ? `${start}–${end.slice(6)}`
    : `${start}–${end}`;
}

function SessionLink({
  run,
  isParent,
}: {
  run: JobRunView;
  isParent: boolean;
}) {
  if (!run.sessionId) return null;
  // 분기 전에 멈춘 pr 실행은 이 실행의 세션이 아니라 분기하려던 작업 세션을 가리킨다.
  const label = `${isParent ? "작업 세션" : "세션"} ${run.sessionId.slice(0, 8)}…`;
  if (!run.sessionSynced) {
    return <span className="font-mono text-xs text-muted">{label}</span>;
  }
  return (
    <Link
      href={`/sessions/${encodeURIComponent(run.sessionId)}`}
      className="font-mono text-xs text-muted underline-offset-2 hover:text-fg hover:underline"
    >
      {label} →
    </Link>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="px-2 py-1.5 text-sm text-muted">{children}</p>;
}

function LastEvents({ run, isParent }: { run: JobRunView; isParent: boolean }) {
  if (!run.sessionId) return <Note>Claude 세션이 열리기 전에 멈춤</Note>;
  if (isParent) {
    return (
      <Note>
        분기한 세션을 기록하기 전에 멈춰 이 실행의 동작을 찾을 수 없음(링크는
        분기하려던 작업 세션)
      </Note>
    );
  }
  if (!run.sessionSynced) return <Note>세션 기록 없음(sync 필요)</Note>;
  if (run.lastEvents.length === 0) {
    return <Note>이 실행 구간에 기록된 이벤트 없음</Note>;
  }
  return (
    <div className="grid gap-1">
      <h3 className="px-2 text-xs text-muted">멈추기 전 마지막 동작</h3>
      <ul className="grid gap-0.5">
        {run.lastEvents.map((event) => (
          <EventRow key={event.uuid} sessionId={run.sessionId!} event={event} />
        ))}
      </ul>
    </div>
  );
}

export function RunRow({
  run,
  threadRuns,
  now,
}: {
  run: JobRunView;
  threadRuns: JobRunView[];
  now: Date;
}) {
  const timeZone = useTimeZone();
  const isParent = sessionIsParentOfFork(run, threadRuns);
  const failed = run.status !== "ok" && run.status !== "running";

  const line = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <StatusBadge status={run.status} />
      <span className="w-14 font-medium">{run.kind}</span>
      <span className="text-muted tabular-nums">
        {timeRange(run, timeZone)}
      </span>
      <span className="text-muted tabular-nums">
        {runDurationLabel(run, now)}
      </span>
      <span className="ml-auto">
        <SessionLink run={run} isParent={isParent} />
      </span>
    </div>
  );

  if (!failed) {
    return <li className="px-5 py-3">{line}</li>;
  }
  return (
    <li className="px-5 py-3">
      <details open className="group">
        <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
          {line}
        </summary>
        <div className="mt-2 rounded-lg bg-fill/50 py-1">
          <LastEvents run={run} isParent={isParent} />
        </div>
      </details>
    </li>
  );
}

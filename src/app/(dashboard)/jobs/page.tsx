import { RangeFilter } from "@/components/FilterBar";
import {
  FailedOnlyToggle,
  JobTable,
  JobTableSkeleton,
} from "@/components/jobs/JobTable";
import { getAppMode } from "@/server/mode";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

export const metadata: Metadata = { title: "Jobs · 씀씀이" };

// 봇 실행 기록은 데모 스냅샷에 없어서 API처럼 화면도 404로 숨긴다.
export default function JobsPage() {
  if (getAppMode() === "demo") notFound();
  return (
    <Suspense fallback={<JobTableSkeleton />}>
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <RangeFilter />
          <FailedOnlyToggle />
        </div>
        <JobTable />
      </div>
    </Suspense>
  );
}

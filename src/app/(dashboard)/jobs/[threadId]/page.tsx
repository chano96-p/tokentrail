import {
  JobDetailSkeleton,
  JobDetailView,
} from "@/components/jobs/JobDetailView";
import { getAppMode } from "@/server/mode";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

export const metadata: Metadata = { title: "Job 상세 · 씀씀이" };

type JobParams = PageProps<"/jobs/[threadId]">["params"];

async function JobContent({ params }: { params: JobParams }) {
  const { threadId } = await params;
  return <JobDetailView threadId={threadId} />;
}

// 봇 실행 기록은 데모 스냅샷에 없어서 목록처럼 상세도 404로 숨긴다.
export default function JobPage({ params }: PageProps<"/jobs/[threadId]">) {
  if (getAppMode() === "demo") notFound();
  return (
    <Suspense fallback={<JobDetailSkeleton />}>
      <JobContent params={params} />
    </Suspense>
  );
}

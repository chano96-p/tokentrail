import { loadConfig } from "@/core/config";
import { getAgentJobsFile } from "@/core/importer/sync";
import { getDb } from "@/server/db";
import { getAppMode } from "@/server/mode";
import { parseJobListParams } from "@/server/params";
import { DEMO_JOBS_ERROR, listJobs } from "@/server/queries/jobs";

export async function GET(request: Request) {
  // 봇 실행 기록은 데모 스냅샷에 넣지 않는다. 화면이 없는 데이터를 찾지 않도록 404로 숨긴다.
  if (getAppMode() === "demo") {
    return Response.json({ error: DEMO_JOBS_ERROR }, { status: 404 });
  }
  const sp = new URL(request.url).searchParams;
  const params = parseJobListParams(sp, new Date(), loadConfig().timezone);
  return Response.json({
    items: await listJobs(getDb(), params),
    configured: getAgentJobsFile() !== undefined,
  });
}

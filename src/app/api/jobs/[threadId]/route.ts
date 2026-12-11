import { getDb } from "@/server/db";
import { getAppMode } from "@/server/mode";
import { DEMO_JOBS_ERROR, getJobDetail } from "@/server/queries/jobs";

export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/jobs/[threadId]">,
) {
  if (getAppMode() === "demo") {
    return Response.json({ error: DEMO_JOBS_ERROR }, { status: 404 });
  }
  const { threadId } = await ctx.params;
  const detail = await getJobDetail(getDb(), threadId);
  if (!detail) {
    return Response.json({ error: "job을 찾을 수 없습니다." }, { status: 404 });
  }
  return Response.json(detail);
}

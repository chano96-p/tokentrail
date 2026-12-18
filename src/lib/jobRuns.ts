import type { JobRunView } from "@/server/queries/jobs";

const MINUTE_MS = 60_000;

// "1분 미만", "15분", "1시간 5분", "2시간"
function minutesLabel(ms: number): string {
  const minutes = Math.floor(ms / MINUTE_MS);
  if (minutes < 1) return "1분 미만";
  if (minutes < 60) return `${minutes}분`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours}시간` : `${hours}시간 ${rest}분`;
}

function msBetween(fromIso: string, to: Date): number {
  return to.getTime() - new Date(fromIso).getTime();
}

export function runDurationLabel(run: JobRunView, now: Date): string {
  let label: string;
  if (run.endedAt) {
    label = minutesLabel(msBetween(run.startedAt, new Date(run.endedAt)));
  } else if (run.status === "running") {
    label = `진행 중 · ${minutesLabel(msBetween(run.startedAt, now))}`;
  } else {
    // 끝 줄 없이 죽은 실행은 언제 멈췄는지 기록이 없다.
    label = "끝 기록 없음";
  }

  if (run.queuedAt) {
    const waitMs = msBetween(run.queuedAt, new Date(run.startedAt));
    if (waitMs >= MINUTE_MS) label += ` (대기 ${minutesLabel(waitMs)})`;
  }
  return label;
}

// pr 실행은 작업 세션을 분기한 새 세션을 쓴다. 봇이 분기 세션 id를 알기 전에 죽으면
// 기록된 sessionId가 부모 작업 세션으로 남는다. 분기 세션은 늘 새 id라 같은 스레드의
// 다른 종류 실행과 id가 같으면 부모 세션이다.
export function sessionIsParentOfFork(
  run: JobRunView,
  threadRuns: JobRunView[],
): boolean {
  if (run.kind !== "pr" || run.sessionId === null) return false;
  return threadRuns.some(
    (other) => other.kind !== "pr" && other.sessionId === run.sessionId,
  );
}

import type { RunStatus } from "@/core/normalize/jobs";
import { statusLabel } from "@/lib/format";

function statusColor(status: RunStatus): string {
  if (status === "ok") return "text-fg";
  if (status === "running") return "text-tok-cw";
  return "text-warn";
}

export function StatusBadge({ status }: { status: RunStatus }) {
  return (
    <span
      className={`inline-flex h-6 items-center rounded-md bg-fill px-2 text-xs font-medium whitespace-nowrap ${statusColor(status)}`}
    >
      {statusLabel(status)}
    </span>
  );
}

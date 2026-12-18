import type { RunStatus } from "@/core/normalize/jobs";
import { formatDateTime, formatDuration, statusLabel } from "@/lib/format";
import { expect, test } from "vitest";

test("formatDuration은 분·시간 경계를 나눠 표시한다", () => {
  const start = "2026-10-12T00:00:00Z";
  expect(formatDuration(start, "2026-10-12T00:00:30Z")).toBe("<1m");
  expect(formatDuration(start, "2026-10-12T00:59:59Z")).toBe("59m");
  expect(formatDuration(start, "2026-10-12T01:00:00Z")).toBe("1h 00m");
  expect(formatDuration(start, "2026-10-13T01:05:00Z")).toBe("25h 05m");
});

test("formatDateTime은 지정 timezone 기준으로 날짜가 넘어간다", () => {
  // UTC로는 10/11 23:30, 서울은 10/12 08:30
  expect(formatDateTime("2026-10-11T23:30:00Z", "Asia/Seoul")).toBe(
    "10.12 08:30",
  );
  // 자정은 "24"가 아니라 "00"
  expect(formatDateTime("2026-10-11T15:00:00Z", "Asia/Seoul")).toBe(
    "10.12 00:00",
  );
});

test("statusLabel은 실행 상태 12개를 화면 라벨로 바꾼다", () => {
  const expected: Record<RunStatus, string> = {
    ok: "완료",
    api_error: "API 오류",
    sdk_error: "비정상 종료",
    timeout: "시간 초과",
    stopped: "!stop",
    thread_deleted: "스레드 삭제",
    cancelled: "시작 전 취소",
    prep_failed: "준비 실패",
    exception: "오류",
    shutdown: "봇 종료",
    interrupted: "봇 중단",
    running: "실행 중",
  };
  for (const [status, label] of Object.entries(expected)) {
    expect(statusLabel(status as RunStatus)).toBe(label);
  }
});

import { expect, test } from "vitest";
import { normalizeSessionLines } from "@/core/normalize/sessions";
import { assistantLine, titleLine, userText } from "../helpers/fixtures";

function at<T extends object>(line: T, time: string, sessionId = "s1") {
  return { ...line, sessionId, timestamp: `2026-10-12T${time}:00Z` };
}

const toLines = (lines: unknown[]) =>
  lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l)));

test("블록마다 나뉜 같은 message.id는 API 호출 하나로 모인다", () => {
  const { sessions } = normalizeSessionLines(
    toLines([
      at(
        assistantLine({
          id: "m1",
          uuid: "a1",
          blocks: [{ type: "thinking", thinking: "x" }],
        }),
        "01:00",
      ),
      at(
        assistantLine({
          id: "m1",
          uuid: "a2",
          blocks: [{ type: "text", text: "y" }],
        }),
        "01:01",
      ),
      at(
        assistantLine({
          id: "m1",
          uuid: "a3",
          blocks: [{ type: "tool_use", id: "t1", name: "Bash", input: {} }],
        }),
        "01:02",
      ),
    ]),
  );
  expect(sessions.get("s1")?.apiCalls.size).toBe(1);
  expect(sessions.get("s1")?.apiCalls.get("m1")?.timestamp).toEqual(
    new Date("2026-10-12T01:00:00Z"),
  );
});

test("custom-title 뒤에 온 ai-title은 제목을 바꾸지 않는다", () => {
  const { sessions } = normalizeSessionLines(
    toLines([titleLine("custom", "내 제목"), titleLine("ai", "AI 제목")]),
  );
  expect(sessions.get("s1")).toMatchObject({
    title: "내 제목",
    titleSource: "custom",
  });
});

test("깨진 줄은 건너뛴 줄로 센다", () => {
  const { skippedLines } = normalizeSessionLines([
    JSON.stringify(userText("hi")),
    '{"type":"user",',
  ]);
  expect(skippedLines).toBe(1);
});

test("섞인 두 세션을 나누고 각 세션 줄의 최소·최대 시각을 잡는다", () => {
  const { sessions } = normalizeSessionLines(
    toLines([
      at(userText("a", "s1-u1"), "01:05"),
      at(userText("b", "s2-u1"), "02:00", "s2"),
      at(userText("c", "s1-u2"), "01:00"),
      at(userText("d", "s2-u2"), "02:30", "s2"),
      at(userText("e", "s1-u3"), "01:10"),
    ]),
  );
  expect(sessions.size).toBe(2);
  expect(sessions.get("s1")).toMatchObject({
    startedAt: new Date("2026-10-12T01:00:00Z"),
    endedAt: new Date("2026-10-12T01:10:00Z"),
  });
  expect(sessions.get("s2")).toMatchObject({
    startedAt: new Date("2026-10-12T02:00:00Z"),
    endedAt: new Date("2026-10-12T02:30:00Z"),
  });
});

test("entrypoint는 세션에서 처음 본 값을 남긴다", () => {
  const { sessions } = normalizeSessionLines(
    toLines([
      { ...at(userText("a", "u1"), "01:00"), entrypoint: "sdk-ts" },
      { ...at(userText("b", "u2"), "01:01"), entrypoint: "cli" },
    ]),
  );
  expect(sessions.get("s1")?.entrypoint).toBe("sdk-ts");
});

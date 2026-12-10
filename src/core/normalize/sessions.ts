import { parseLine } from "../parser/parseLine";
import type {
  ApiCallRecord,
  LineContext,
  TimelineEventRecord,
  TitleSource,
} from "../parser/types";

export type SessionDraft = {
  context: LineContext | null;
  gitBranch: string | null;
  cliVersion: string | null;
  entrypoint: string | null;
  startedAt: Date | null;
  endedAt: Date | null;
  title: string | null;
  titleSource: TitleSource | null;
  apiCalls: Map<string, ApiCallRecord>;
  events: Map<string, TimelineEventRecord>;
};

function emptyDraft(): SessionDraft {
  return {
    context: null,
    gitBranch: null,
    cliVersion: null,
    entrypoint: null,
    startedAt: null,
    endedAt: null,
    title: null,
    titleSource: null,
    apiCalls: new Map(),
    events: new Map(),
  };
}

// custom-title은 사용자가 직접 붙인 제목이라 ai-title이 덮어쓰지 못한다.
export function shouldReplaceTitle(
  current: TitleSource | null,
  incoming: TitleSource,
): boolean {
  return incoming === "custom" || current !== "custom";
}

export function normalizeSessionLines(lines: string[]): {
  sessions: Map<string, SessionDraft>;
  skippedLines: number;
} {
  const sessions = new Map<string, SessionDraft>();
  let skippedLines = 0;

  for (const line of lines) {
    const parsed = parseLine(line);
    if (parsed.status === "malformed") {
      skippedLines++;
      continue;
    }
    if (parsed.status === "ignored") continue;

    let draft = sessions.get(parsed.sessionId);
    if (!draft) {
      draft = emptyDraft();
      sessions.set(parsed.sessionId, draft);
    }

    const { context } = parsed;
    if (context) {
      // 세션 도중 cwd가 바뀌어도 처음 본 프로젝트에 남긴다.
      draft.context ??= context;
      draft.gitBranch ??= context.gitBranch;
      draft.cliVersion ??= context.cliVersion;
      draft.entrypoint ??= context.entrypoint;
      if (!draft.startedAt || context.timestamp < draft.startedAt) {
        draft.startedAt = context.timestamp;
      }
      if (!draft.endedAt || context.timestamp > draft.endedAt) {
        draft.endedAt = context.timestamp;
      }
    }

    if (
      parsed.title !== null &&
      parsed.titleSource !== null &&
      shouldReplaceTitle(draft.titleSource, parsed.titleSource)
    ) {
      draft.title = parsed.title;
      draft.titleSource = parsed.titleSource;
    }

    // 같은 message.id가 블록마다 여러 줄로 나뉘어 있어 처음 들어온 값만 남긴다.
    if (parsed.apiCall && !draft.apiCalls.has(parsed.apiCall.messageId)) {
      draft.apiCalls.set(parsed.apiCall.messageId, parsed.apiCall);
    }
    for (const event of parsed.events) {
      if (!draft.events.has(event.uuid)) draft.events.set(event.uuid, event);
    }
  }

  return { sessions, skippedLines };
}

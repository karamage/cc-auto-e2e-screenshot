/** claude -p --output-format stream-json の 1 行 */
export interface StreamEvent {
  type?: unknown;
  message?: { content?: unknown };
  is_error?: unknown;
  result?: unknown;
  total_cost_usd?: unknown;
}

interface ContentBlock {
  type?: unknown;
  text?: unknown;
  name?: unknown;
  input?: unknown;
}

const MAX_LINE = 300;

function clip(text: string): string {
  return text.length > MAX_LINE ? `${text.slice(0, MAX_LINE)}…` : text;
}

/** ツールの入力のうち、何をしているかが分かる値 */
function toolTarget(input: unknown): string {
  if (typeof input !== "object" || input === null) return "";
  const record = input as Record<string, unknown>;
  for (const key of ["file_path", "pattern", "path"]) {
    const value = record[key];
    if (typeof value === "string" && value !== "") return value;
  }
  return "";
}

export interface ClaudeLine {
  kind: "say" | "tool";
  text: string;
}

/**
 * 人が流し読みできる行に変える。ツールの結果は長いうえに中身はファイルそのものなので出さない。
 * 最後に出す JSON の塊も、画面の別の場所に整えて出すので省く
 */
export function summarizeEvent(event: StreamEvent): ClaudeLine[] {
  if (event.type !== "assistant" || !Array.isArray(event.message?.content)) return [];
  return (event.message.content as ContentBlock[]).flatMap((block): ClaudeLine[] => {
    if (block.type === "tool_use") {
      return [
        { kind: "tool", text: clip(`${String(block.name)} ${toolTarget(block.input)}`.trimEnd()) },
      ];
    }
    if (block.type !== "text" || typeof block.text !== "string") return [];
    const text = block.text.trim();
    if (text === "" || text.startsWith("{") || text.startsWith("```")) return [];
    return text
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => ({ kind: "say", text: clip(line) }));
  });
}

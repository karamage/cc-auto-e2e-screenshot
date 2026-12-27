import type { LogEntry, LogKind } from "../shared/types.ts";

/** 続けて出た同じ種類のログを、1 つにまとめたもの */
export interface LogBlock {
  /** 先頭のログの通し番号。画面では描画の key に使う */
  seq: number;
  kind: LogKind;
  at: string;
  lines: string[];
}

/** 進行の行は 1 つずつ意味があるのでまとめない。コマンドは、新しいコマンド（$ で始まる行）で区切る */
export function groupLog(entries: LogEntry[]): LogBlock[] {
  const blocks: LogBlock[] = [];
  for (const { seq, kind, at, text } of entries) {
    const last = blocks.at(-1);
    const joins =
      last !== undefined &&
      last.kind === kind &&
      kind !== "note" &&
      !(kind === "output" && text.startsWith("$ "));
    if (joins) last.lines.push(text);
    else blocks.push({ seq, kind, at, lines: [text] });
  }
  return blocks;
}

/** "Read src/app.ts" を、操作の名前と対象に分ける */
export function splitTool(text: string): { name: string; target: string } {
  const at = text.indexOf(" ");
  return at === -1
    ? { name: text, target: "" }
    : { name: text.slice(0, at), target: text.slice(at + 1) };
}

/** サーバは、テスト 1 件の結果を "✓ 名前 (1.2s)" の形の進行として書く */
export function testResult(text: string): { passed: boolean; title: string } | null {
  if (!text.startsWith("✓ ") && !text.startsWith("✗ ")) return null;
  return { passed: text.startsWith("✓"), title: text.slice(2) };
}

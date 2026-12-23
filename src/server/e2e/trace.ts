import type { CommandRunner } from "../exec.ts";

const MAX_MESSAGE = 500;
const MAX_ERRORS = 20;
/** エラーより後ろに並べ、件数の上限で先に削られるようにする */
const VUE_WARN = "vueWarn: ";

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function clip(text: string): string {
  return text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE)}…` : text;
}

/** 例外のスタックから、アプリ自身のコードの最初の行を返す。メッセージだけでは場所が分からない */
function firstAppFrame(stack: string): string | null {
  for (const raw of stack.split("\n").slice(1)) {
    const line = raw.trim();
    if (!line.startsWith("at ") || line.includes("/node_modules/")) continue;
    // 開発サーバのオリジンは場所を読むのに要らない
    return line.replace(/https?:\/\/[^/\s)]+/g, "");
  }
  return null;
}

/** 警告の 1 行目と、出たコンポーネント（"at <Header project=undefined >"）だけを残す */
function summarizeVueWarn(text: string): string {
  const lines = text.split("\n").map((l) => l.trim());
  return [lines[0], lines.find((l) => l.startsWith("at <"))].filter(Boolean).join(" ");
}

/** trace の 1 行ずつの JSON から、コンソールの error と、捕まらなかった例外と、Vue の警告を拾う */
export function extractBrowserErrors(trace: string): string[] {
  const errors: string[] = [];
  for (const line of trace.split("\n")) {
    let event: Record<string, unknown> | null;
    try {
      event = record(JSON.parse(line));
    } catch {
      continue;
    }
    if (event?.type === "console") {
      const text = String(event.text ?? "");
      const url = String(record(event.location)?.url ?? "");
      if (event.messageType === "error") {
        errors.push(clip(`console.error: ${text}${url === "" ? "" : ` (${url})`}`));
      } else if (event.messageType === "warning" && text.startsWith("[Vue warn]")) {
        errors.push(clip(`${VUE_WARN}${summarizeVueWarn(text)}`));
      }
    } else if (event?.type === "event" && event.method === "pageError") {
      const error = record(record(record(event.params)?.error)?.error);
      const frame = firstAppFrame(String(error?.stack ?? ""));
      errors.push(
        clip(`pageError: ${String(error?.message ?? "")}${frame === null ? "" : ` (${frame})`}`),
      );
    }
  }
  return errors;
}

/**
 * 失敗したテストの trace.zip から、ブラウザのエラーを重複を除いて読む。
 * 配布するアプリのランタイムには展開の機能が無いので、unzip に頼む。読めない trace は飛ばす
 */
export async function readBrowserErrors(
  runner: CommandRunner,
  traceZips: readonly string[],
): Promise<string[]> {
  const found = new Set<string>();
  for (const zip of traceZips) {
    // ブラウザの出来事は <n>-trace.trace にある（test.trace はテストの手順の記録）
    // eslint-disable-next-line no-await-in-loop -- 数件なので順に読む
    const result = await runner.run(["unzip", "-p", zip, "[0-9]*-trace.trace"]);
    if (result.exitCode !== 0) continue;
    for (const error of extractBrowserErrors(result.stdout)) found.add(error);
  }
  const all = [...found];
  return [
    ...all.filter((e) => !e.startsWith(VUE_WARN)),
    ...all.filter((e) => e.startsWith(VUE_WARN)),
  ].slice(0, MAX_ERRORS);
}

/**
 * Vite の開発サーバは、開いた画面で初めて見つけた依存を事前バンドルし直す。その間に読み込み中だった
 * モジュールは 504 (Outdated Optimize Dep) で落ちる。新しい worktree の初回の実行で起き、流し直せば通る
 */
export function hasStaleViteDeps(browserErrors: readonly string[]): boolean {
  return browserErrors.some((e) => e.includes("Outdated Optimize Dep"));
}

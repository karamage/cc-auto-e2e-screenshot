import { AppError, ExternalCommandError, ValidationError } from "../errors.ts";
import type { CommandRunner } from "../exec.ts";
import { extractJsonObject } from "../validate.ts";
import { type ClaudeLine, type StreamEvent, summarizeEvent } from "./events.ts";

export interface ClaudeRequest {
  /** claude の作業ディレクトリ。テストの置き場所にする。PR の worktree にすると、PR の CLAUDE.md が指示として読まれる */
  cwd: string;
  /** cwd のほかに読ませるディレクトリ */
  addDirs: string[];
  prompt: string;
  allowedTools: string[];
  model: string | null;
  /** 発話とツールの呼び出しを、1 行ずつ渡す */
  onLine?: (line: ClaudeLine) => void;
  /** 1 回呼ぶごとにかかった金額 */
  onCost?: (usd: number) => void;
}

const TIMEOUT_MS = 30 * 60 * 1000;

/**
 * PR に紛れた指示で手元のファイルを読み書きさせないための引数。
 * - restricted: 利用者とリポジトリの settings やフックを読まず、ファイルの操作を作業ディレクトリの中に限る
 * - dontAsk: 許可リストに無い操作は、聞かずに拒否する
 * - settings の 2 つのキー: 許可の有無によらず、作業ディレクトリの外を拒否する
 */
export const LOCKDOWN_ARGS: readonly string[] = [
  "--restricted",
  "--strict-mcp-config",
  "--permission-mode",
  "dontAsk",
  "--settings",
  JSON.stringify({
    permissions: {
      blockReadsOutsideWorkingDirectories: true,
      blockWritesOutsideWorkingDirectories: true,
    },
  }),
];

/** "Edit(//path/**)" のような許可の指定から、ツール名だけを取り出す */
export function baseToolNames(allowedTools: readonly string[]): string[] {
  return [...new Set(allowedTools.map((tool) => tool.replace(/\(.*$/s, "").trim()))];
}

function parseEvents(stdout: string): StreamEvent[] {
  return stdout.split("\n").flatMap((line) => {
    if (!line.startsWith("{")) return [];
    try {
      return [JSON.parse(line) as StreamEvent];
    } catch {
      // 途中で切れた行は読み飛ばす
      return [];
    }
  });
}

/** 利用者のローカルの claude を -p で呼び、最後に出す JSON を受け取る */
export class ClaudeClient {
  constructor(
    private readonly runner: CommandRunner,
    private readonly timeoutMs = TIMEOUT_MS,
  ) {}

  /** やり直して直る見込みがあるのは「出力の形が崩れた」ときだけ。何が悪かったかを添えて 1 回だけやり直す */
  async runJson<T>(req: ClaudeRequest, parse: (value: unknown) => T): Promise<T> {
    let prompt = req.prompt;
    for (let attempt = 0; ; attempt += 1) {
      // eslint-disable-next-line no-await-in-loop -- 前の回の結果を見てからやり直す
      const text = await this.run({ ...req, prompt });
      try {
        return parse(JSON.parse(extractJsonObject(text)));
      } catch (error) {
        const malformed = error instanceof ValidationError || error instanceof SyntaxError;
        if (!malformed) throw error;
        const reason = error instanceof AppError ? error.localized("en") : error.message;
        if (attempt > 0) {
          throw new ValidationError(
            {
              ja: `claude の出力を読み取れませんでした: ${error.message}`,
              en: `Could not read Claude's output: ${reason}`,
            },
            text.slice(-2000),
          );
        }
        req.onLine?.({ kind: "say", text: reason });
        prompt = `${req.prompt}\n\nYour previous attempt at this task ended with output that could not be used: ${reason}\nFiles you already wrote are still there. Check them, finish the task, and output valid JSON this time.`;
      }
    }
  }

  private async run(req: ClaudeRequest): Promise<string> {
    let pending = "";
    const onStdout = (text: string): void => {
      const lines = (pending + text).split("\n");
      pending = lines.pop() ?? "";
      for (const event of parseEvents(lines.join("\n"))) {
        for (const line of summarizeEvent(event)) req.onLine?.(line);
      }
    };
    const result = await this.runner.run(
      [
        "claude",
        "-p",
        // 途中経過を出すため、イベントの流れで受け取る（-p では --verbose が要る）
        "--output-format",
        "stream-json",
        "--verbose",
        ...LOCKDOWN_ARGS,
        // --allowedTools は承認を省くだけで、使えるツールは絞らない。使えるツール自体を --tools で限る
        "--tools",
        baseToolNames(req.allowedTools).join(","),
        "--allowedTools",
        req.allowedTools.join(","),
        ...req.addDirs.flatMap((dir) => ["--add-dir", dir]),
        ...(req.model === null ? [] : ["--model", req.model]),
      ],
      // 差分を載せるので、引数の長さの上限を避けて stdin で渡す
      { cwd: req.cwd, timeoutMs: this.timeoutMs, stdin: req.prompt, onStdout },
    );
    const last = parseEvents(result.stdout).findLast((event) => event.type === "result");
    // 失敗した回も費用はかかっている
    if (typeof last?.total_cost_usd === "number") req.onCost?.(last.total_cost_usd);

    const tail = [result.stderr, typeof last?.result === "string" ? last.result : ""]
      .join("\n")
      .trim()
      .slice(-3000);
    if (result.timedOut) {
      const minutes = Math.round(this.timeoutMs / 60_000);
      throw new ExternalCommandError(
        {
          ja: `claude が ${minutes} 分で終わらなかったため止めました`,
          en: `Claude was stopped because it did not finish within ${minutes} minutes`,
        },
        tail,
      );
    }
    if (result.exitCode !== 0 || last?.is_error === true || typeof last?.result !== "string") {
      throw new ExternalCommandError(
        {
          ja: `claude の実行に失敗しました（終了コード ${result.exitCode}）`,
          en: `Claude failed (exit code ${result.exitCode})`,
        },
        tail || result.stdout.slice(-2000),
      );
    }
    return last.result;
  }
}

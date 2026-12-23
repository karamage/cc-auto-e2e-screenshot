import { CanceledError } from "./errors.ts";

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut: boolean;
}

export type StopSignal = "SIGINT" | "SIGTERM" | "SIGKILL";

export interface RunOptions {
  cwd?: string;
  timeoutMs?: number;
  stdin?: string;
  /** 追加する環境変数。親プロセスの環境変数に上書きで足す */
  env?: Record<string, string>;
  /** 中断されたら、子孫のプロセスまで止めて CanceledError を投げる */
  signal?: AbortSignal;
  /**
   * 止めるときに最初に送るシグナル。既定は SIGTERM。
   * Playwright は SIGINT なら対象アプリとブラウザを片付けてから終わるが、SIGTERM ではそのまま終わる
   */
  stopSignal?: "SIGINT" | "SIGTERM";
  /** 標準出力を読めた分ずつ渡す。長く動くコマンドの途中経過を出すのに使う */
  onStdout?: (text: string) => void;
  onStderr?: (text: string) => void;
}

export interface CommandRunner {
  run(cmd: string[], opts?: RunOptions): Promise<CommandResult>;
}

/** テストで期待値を書きやすくするためのヘルパ */
export function ok(stdout: string): CommandResult {
  return { stdout, stderr: "", exitCode: 0, timedOut: false };
}

/** 動いている子プロセス。ランタイム（Bun / txiki.js）ごとの違いをここで吸収する */
export interface SpawnedProcess {
  readonly pid: number;
  readonly stdout: ReadableStream<Uint8Array>;
  readonly stderr: ReadableStream<Uint8Array>;
  /** 終了コード。シグナルで止められたら 0 以外 */
  readonly exited: Promise<number>;
  /** 一時ファイルなどの後始末 */
  cleanup(): Promise<void>;
}

export interface ProcessHost {
  /** 実行ファイルが無ければ throw する */
  spawn(
    cmd: string[],
    opts: { cwd?: string; stdin?: string; env: Record<string, string> },
  ): Promise<SpawnedProcess>;
  /** 相手がもう居なければ throw してよい */
  kill(pid: number, signal: StopSignal): void;
}

/** 止めるように頼んでから、残っている子孫に SIGKILL を送るまでの猶予 */
const KILL_GRACE_MS = 5000;
/** SIGKILL のあと、パイプが閉じるのを待つ猶予 */
const PIPE_GRACE_MS = 1000;

/** 子に渡さない環境変数。API の合言葉を、対象アプリや claude から読めないようにする */
export const PRIVATE_ENV = "CC_AUTO_E2E_TOKEN";

interface ProcessInfo {
  pid: number;
  ppid: number;
  /** 番号が別のプロセスに使い回されていないかを見分けるための起動時刻 */
  started: string;
}

/** `ps -A -o pid= -o ppid= -o lstart=` の出力 */
export function parseProcessList(stdout: string): ProcessInfo[] {
  return stdout.split("\n").flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
    if (match === null) return [];
    return [{ pid: Number(match[1]), ppid: Number(match[2]), started: match[3] as string }];
  });
}

/** root 自身と、その子孫すべて */
export function processTree(list: readonly ProcessInfo[], root: number): ProcessInfo[] {
  const tree = list.filter((p) => p.pid === root);
  for (let i = 0; i < tree.length; i += 1) {
    const parent = tree[i] as ProcessInfo;
    tree.push(...list.filter((p) => p.ppid === parent.pid && !tree.includes(p)));
  }
  return tree;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function collect(
  stream: ReadableStream<Uint8Array>,
  sink: { text: string },
  onText?: (text: string) => void,
): Promise<void> {
  const decoder = new TextDecoder();
  const reader = stream.getReader();
  for (;;) {
    // eslint-disable-next-line no-await-in-loop -- 届いた順に読む
    const { done, value } = await reader.read();
    if (done) return;
    const text = decoder.decode(value, { stream: true });
    sink.text += text;
    onText?.(text);
  }
}

/**
 * 外部コマンドを動かす。時間切れと中断では、対象アプリの開発サーバやブラウザのような孫まで止める。
 * 止め終わるまで戻らないので、戻ったあとは同じポートや worktree をすぐ使える
 */
export class ProcessRunner implements CommandRunner {
  constructor(private readonly host: ProcessHost) {}

  async run(cmd: string[], opts: RunOptions = {}): Promise<CommandResult> {
    if (opts.signal?.aborted === true) throw new CanceledError();
    // 起動後に PATH を補うことがあるので、毎回いまの環境変数を渡す
    const env = { ...(process.env as Record<string, string>), ...opts.env };
    delete env[PRIVATE_ENV];

    let proc: SpawnedProcess;
    try {
      proc = await this.host.spawn(cmd, { cwd: opts.cwd, stdin: opts.stdin, env });
    } catch (error) {
      // 呼び出し側が終了コードだけを見られるよう、実行ファイルが無いときは 127 に正規化する
      return {
        stdout: "",
        stderr: error instanceof Error ? error.message : String(error),
        exitCode: 127,
        timedOut: false,
      };
    }

    let reason: "timeout" | "abort" | null = null;
    let onStopped: () => void = () => {};
    const stopped = new Promise<"stopped">((resolve) => {
      onStopped = () => resolve("stopped");
    });
    const stop = (why: "timeout" | "abort"): void => {
      if (reason !== null) return;
      reason = why;
      void this.stopTree(proc.pid, opts.stopSignal ?? "SIGTERM")
        .catch(() => {})
        .then(() => sleep(PIPE_GRACE_MS))
        .then(onStopped);
    };
    const onAbort = (): void => stop("abort");
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    const timer =
      opts.timeoutMs === undefined ? undefined : setTimeout(() => stop("timeout"), opts.timeoutMs);

    const out = { text: "" };
    const err = { text: "" };
    try {
      const finished = Promise.all([
        proc.exited,
        collect(proc.stdout, out, opts.onStdout),
        collect(proc.stderr, err, opts.onStderr),
      ]);
      // 孫がパイプを握ったまま閉じないことがあるので、止め終わったら読めた分で返す
      const outcome = await Promise.race([finished, stopped]);
      if (reason !== null) await stopped;
      if (reason === "abort") throw new CanceledError();
      return {
        stdout: out.text,
        stderr: err.text,
        exitCode: outcome === "stopped" ? 1 : outcome[0],
        timedOut: reason === "timeout",
      };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      await proc.cleanup();
    }
  }

  /** 先に子孫を控えておく。親が終わると、孫は親を失って辿れなくなる */
  private async stopTree(pid: number, signal: StopSignal): Promise<void> {
    const tree = processTree(await this.processes(), pid);
    this.kill(pid, signal);
    const survivors = async (): Promise<ProcessInfo[]> => {
      const now = await this.processes();
      return tree.filter((p) => now.some((q) => q.pid === p.pid && q.started === p.started));
    };
    const deadline = Date.now() + KILL_GRACE_MS;
    while (Date.now() < deadline) {
      /* eslint-disable no-await-in-loop -- 終わるまで間を置いて確かめる */
      await sleep(200);
      if ((await survivors()).length === 0) return;
      /* eslint-enable no-await-in-loop */
    }
    for (const p of await survivors()) this.kill(p.pid, "SIGKILL");
  }

  private kill(pid: number, signal: StopSignal): void {
    try {
      this.host.kill(pid, signal);
    } catch {
      // もう終わっている
    }
  }

  private async processes(): Promise<ProcessInfo[]> {
    const cmd = ["ps", "-A", "-o", "pid=", "-o", "ppid=", "-o", "lstart="];
    return parseProcessList((await this.run(cmd)).stdout);
  }
}

/** 実行 1 件の中のコマンドすべてに、中断の合図を付ける */
export function withSignal(runner: CommandRunner, signal: AbortSignal): CommandRunner {
  return { run: (cmd, opts = {}) => runner.run(cmd, { ...opts, signal }) };
}

type FakeResponse =
  | Partial<CommandResult>
  | ((cmd: string[], opts: RunOptions) => Partial<CommandResult> | Promise<Partial<CommandResult>>);

/**
 * テスト用。コマンド行をスペース結合したものの前方一致で応答を引く（長く一致するものを優先）。
 * 登録していないコマンドは throw する
 */
export class FakeCommandRunner implements CommandRunner {
  readonly calls: { cmd: string[]; opts: RunOptions }[] = [];

  constructor(readonly responses: Record<string, FakeResponse> = {}) {}

  /** 実行したコマンド行。順番どおり */
  get lines(): string[] {
    return this.calls.map((call) => call.cmd.join(" "));
  }

  async run(cmd: string[], opts: RunOptions = {}): Promise<CommandResult> {
    if (opts.signal?.aborted === true) throw new CanceledError();
    this.calls.push({ cmd, opts });
    const line = cmd.join(" ");
    const key = Object.keys(this.responses)
      .filter((k) => line === k || line.startsWith(`${k} `))
      .toSorted((a, b) => b.length - a.length)[0];
    if (key === undefined) throw new Error(`FakeCommandRunner: unregistered command: ${line}`);
    const response = this.responses[key] as FakeResponse;
    const result = typeof response === "function" ? await response(cmd, opts) : response;
    return { stdout: "", stderr: "", exitCode: 0, timedOut: false, ...result };
  }
}

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { RepoRef } from "../../shared/types.ts";
import { ExternalCommandError } from "../errors.ts";
import type { CommandRunner } from "../exec.ts";
import { repoKey, serialize } from "../git/git.ts";
import { lineReader } from "../lines.ts";
import { CONFIG_FILE } from "./files.ts";
import { isProgressLine, type ProgressEvent, parseProgressLine } from "./progress.ts";
import { type PlaywrightReport, parsePlaywrightReport, stripAnsi } from "./report.ts";

/** 使う Playwright の版。対象のリポジトリに Playwright が無くても動くよう、ツールが自分で持つ */
export const PLAYWRIGHT_VERSION = "1.64.1";

const MAX_OUTPUT = 12_000;
const INSTALL_TIMEOUT_MS = 15 * 60 * 1000;
const TEST_TIMEOUT_MS = 30 * 60 * 1000;

export interface PlaywrightRun {
  exitCode: number;
  timedOut: boolean;
  /** 標準出力と標準エラーを届いた順に並べたものの末尾。対象アプリの出力も含む */
  output: string;
  /** 結果のファイルが書かれなかった（Playwright 自体が起動しなかった）ら null */
  report: PlaywrightReport | null;
}

/**
 * Playwright はアプリに同梱せず、初めて使うときにデータのディレクトリへ npm で入れる。
 * テストをその下に置くので、spec の import "@playwright/test" はここの node_modules から見つかる
 */
export class Playwright {
  private readonly root: string;

  constructor(home: string) {
    this.root = join(home, "playwright");
  }

  /** PR 1 件分のテストの置き場所。実行をまたいで残し、次の実行で直して使う */
  testDir(repo: RepoRef, prNumber: number): string {
    return join(this.root, "tests", repoKey(repo), `pr-${prNumber}`);
  }

  private get cli(): string {
    return join(this.root, "node_modules", "@playwright", "test", "cli.js");
  }

  /** 同時に走る実行が重ねて入れないよう、1 つずつ確かめる。入れるときだけ onStart を呼ぶ */
  ensureInstalled(runner: CommandRunner, onStart: () => void): Promise<void> {
    return serialize(this.root, async () => {
      if ((await this.installedVersion()) === PLAYWRIGHT_VERSION) return;
      onStart();
      await mkdir(this.root, { recursive: true });
      const manifest = {
        name: "cc-auto-e2e-screenshot-tests",
        private: true,
        dependencies: { "@playwright/test": PLAYWRIGHT_VERSION },
      };
      await writeFile(join(this.root, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
      await this.install(runner, ["npm", "install", "--no-audit", "--no-fund"], "Playwright");
      await this.install(runner, ["node", this.cli, "install", "chromium"], "Chromium");
      await writeFile(join(this.root, "installed"), PLAYWRIGHT_VERSION);
    });
  }

  /** ブラウザまで入れ終えた版。途中で止まったら、次に最初からやり直す */
  private async installedVersion(): Promise<string | null> {
    try {
      return await readFile(join(this.root, "installed"), "utf8");
    } catch {
      return null;
    }
  }

  private async install(runner: CommandRunner, cmd: string[], what: string): Promise<void> {
    const result = await runner.run(cmd, { cwd: this.root, timeoutMs: INSTALL_TIMEOUT_MS });
    if (result.exitCode === 0 && !result.timedOut) return;
    throw new ExternalCommandError(
      { ja: `${what} を入れられませんでした`, en: `Could not install ${what}` },
      [result.stdout, result.stderr].join("\n").trim().slice(-MAX_OUTPUT),
    );
  }

  async test(
    runner: CommandRunner,
    input: {
      testDir: string;
      reportFile: string;
      screenshotDir: string;
      onProgress: (event: ProgressEvent) => void;
      /** 対象アプリと Playwright の出力を 1 行ずつ */
      onOutput: (line: string) => void;
    },
  ): Promise<PlaywrightRun> {
    // 前の回の結果が残っていると、今回書かれなかったことに気づけない
    await rm(input.reportFile, { force: true });
    const output: string[] = [];
    const onLine = (raw: string): void => {
      if (isProgressLine(raw)) {
        const event = parseProgressLine(raw);
        if (event !== null) input.onProgress(event);
        return;
      }
      const line = stripAnsi(raw).trimEnd();
      if (line === "" || line === "[WebServer]") return;
      output.push(line);
      input.onOutput(line);
    };
    // 2 つの流れを 1 つの読み手に渡すと、行の途中で混ざる
    const out = lineReader(onLine);
    const err = lineReader(onLine);
    const result = await runner.run(
      ["node", this.cli, "test", "--config", join(input.testDir, CONFIG_FILE)],
      {
        cwd: this.root,
        timeoutMs: TEST_TIMEOUT_MS,
        stopSignal: "SIGINT",
        env: { E2E_SCREENSHOT_DIR: input.screenshotDir, FORCE_COLOR: "0" },
        onStdout: out.write,
        onStderr: err.write,
      },
    );
    out.end();
    err.end();
    let report: PlaywrightReport | null = null;
    try {
      report = parsePlaywrightReport(JSON.parse(await readFile(input.reportFile, "utf8")));
    } catch {
      // 結果が無いことは report が null であることで伝える
    }
    return {
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      output: output.join("\n").slice(-MAX_OUTPUT),
      report,
    };
  }
}

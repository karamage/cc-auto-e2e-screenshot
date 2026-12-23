import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  type FailedTest,
  type LaunchConfig,
  type Repo,
  type RepoSettings,
  type Run,
  type RunStep,
  type TestPlan,
  type TestRound,
} from "../../shared/types.ts";
import { ClaudeClient, type ClaudeRequest } from "../claude/client.ts";
import { buildPlaywrightConfig, reportPath } from "../e2e/config.ts";
import {
  CONFIG_FILE,
  fingerprint,
  listNames,
  missingSpecs,
  readPlan,
  readTestsHead,
  resetDir,
  writePlan,
  writeTestsHead,
} from "../e2e/files.ts";
import { assertShotLimit, effectiveVariants, expectedShots, parsePlan } from "../e2e/plan.ts";
import type { Playwright, PlaywrightRun } from "../e2e/playwright.ts";
import { findFixedPort, readScripts } from "../e2e/port.ts";
import {
  buildJudgePrompt,
  buildLaunchPrompt,
  buildReviewPrompt,
  buildRevisePrompt,
  buildWritePrompt,
  formatFailedTest,
  parseJudgement,
  parseReviewOutput,
  type PromptContext,
  READ_TOOLS,
  writeTools,
} from "../e2e/prompt.ts";
import { isServerFailure } from "../e2e/report.ts";
import { findDirectScreenshots, writeShotHelper } from "../e2e/shot.ts";
import { hasStaleViteDeps, readBrowserErrors } from "../e2e/trace.ts";
import { ConflictError, ExternalCommandError, isNotFound, ValidationError } from "../errors.ts";
import type { CommandRunner } from "../exec.ts";
import { GitWorkspace, setupMarker } from "../git/git.ts";
import { GitHubClient, type PullView } from "../github/client.ts";
import { parseLaunch } from "../repo-settings.ts";
import { readOrNull } from "../store/files.ts";
import type { RunStore } from "../store/runs.ts";
import type { PortPool } from "./ports.ts";
import { postEvidence } from "./post.ts";

const SETUP_TIMEOUT_MS = 30 * 60 * 1000;
/** テストを直して流し直す回数の上限 */
const MAX_FIXES = 2;
/** 対象アプリが起動しないとき、起動のしかたを調べ直す回数の上限 */
const MAX_LAUNCH_RETRIES = 2;

export interface PipelineDeps {
  /** 中断の合図が付いた、この実行だけの runner */
  runner: CommandRunner;
  home: string;
  runs: RunStore;
  playwright: Playwright;
  ports: PortPool;
  /** 調べた起動のしかたを、リポジトリの設定に保存する */
  saveLaunch: (repo: Repo, launch: LaunchConfig) => Promise<void>;
}

/** 失敗ではないが、人が見て決めることがある終わり方 */
export class NeedsAttentionError extends Error {
  constructor(
    message: string,
    readonly detail: string,
  ) {
    super(message);
    this.name = "NeedsAttentionError";
  }
}

/** 対象アプリか、依存を入れるコマンドが動かなかった。起動のしかたを調べ直せば直ることがある */
class LaunchFailure extends ExternalCommandError {}

/**
 * 1 件の PR に対する実行。worktree の用意からスクリーンショットを PR に貼るまでを順に進める。
 * claude が書けるのはテストのディレクトリだけで、PR の worktree は読ませるだけにする
 */
export class Pipeline {
  private readonly git: GitWorkspace;
  private readonly github: GitHubClient;
  private readonly claude: ClaudeClient;
  private readonly settings: RepoSettings;
  private readonly testDir: string;
  private launch: LaunchConfig | null;
  private launchRetries = 0;

  constructor(
    private readonly deps: PipelineDeps,
    private readonly repo: Repo,
    private readonly run: Run,
  ) {
    this.git = new GitWorkspace(deps.runner, deps.home);
    this.github = new GitHubClient(deps.runner);
    this.claude = new ClaudeClient(deps.runner);
    this.settings = repo.settings;
    this.launch = repo.settings.launch;
    this.testDir = deps.playwright.testDir(repo, run.prNumber);
  }

  async execute(): Promise<void> {
    const { run, deps } = this;
    const variants = effectiveVariants(this.settings.variants);
    deps.runs.update(run, { variants });

    const { pull, dir, headSha } = await this.step("prepare", () => this.prepare());
    let launch = await this.step("launch", () => this.resolveLaunch(dir));
    launch = await this.step("setup", () => this.setup(dir, launch));

    const context = async (current: LaunchConfig): Promise<PromptContext> => ({
      repo: this.repo,
      prNumber: run.prNumber,
      prTitle: pull.title,
      prBody: pull.body,
      testDir: this.testDir,
      worktree: dir,
      diff: await this.git.diff(dir, run.prNumber),
      server: current.server,
      settings: this.settings,
      variants,
      lang: run.lang,
    });

    const written = await this.step("write", async () =>
      this.writeTests(await context(launch), headSha),
    );
    if (written.plan.shots.length === 0) {
      deps.runs.update(run, { status: "skipped", message: written.plan.skipReason });
      return;
    }
    if (this.settings.reviewTests && written.changed) {
      await this.step("review", async () => this.reviewTests(await context(launch), headSha));
    }
    await this.step("test", () => this.test(dir, headSha, launch, context));
    const { suspectedBug } = run.plan as TestPlan;
    if (suspectedBug !== "") {
      throw new NeedsAttentionError(
        this.say(
          "撮影はできましたが、PR に不具合があるかもしれません。確かめてから貼ってください",
          "The screenshots are ready, but the PR may have a bug. Check it before posting",
        ),
        suspectedBug,
      );
    }
    if (this.settings.autoPost) {
      await this.step("post", () => postEvidence(this.github, deps.runs, this.repo, run));
    }
  }

  private async step<T>(step: RunStep, work: () => Promise<T>): Promise<T> {
    this.deps.runs.update(this.run, { step });
    const result = await work();
    this.deps.runs.update(this.run, { doneSteps: [...this.run.doneSteps, step] });
    return result;
  }

  private say(ja: string, en: string): string {
    return this.run.lang === "ja" ? ja : en;
  }

  private note(ja: string, en: string): void {
    this.deps.runs.log(this.run, `# ${this.say(ja, en)}`);
  }

  private async prepare(): Promise<{ pull: PullView; dir: string; headSha: string }> {
    const { run, repo } = this;
    const pull = await this.github.viewPull(repo, run.prNumber);
    if (pull.state !== "OPEN") {
      throw new ConflictError({
        ja: `PR #${run.prNumber} は開いていません（${pull.state}）`,
        en: `PR #${run.prNumber} is not open (${pull.state})`,
      });
    }
    if (await this.git.ensureClone(repo)) {
      this.note("リポジトリを clone しました", "Cloned the repository");
    }
    const dir = await this.git.checkout(repo, run.prNumber, pull.baseRef);
    const headSha = await this.git.headSha(dir);
    this.deps.runs.update(run, { headSha, prTitle: pull.title });
    this.note(
      `PR の先端 ${headSha.slice(0, 7)} を worktree に用意しました: ${dir}`,
      `Checked out ${headSha.slice(0, 7)} into a worktree: ${dir}`,
    );
    if (await this.deps.playwright.ensureInstalled(this.deps.runner)) {
      this.note("Playwright と Chromium を入れました", "Installed Playwright and Chromium");
    }
    return { pull, dir, headSha };
  }

  /** 保存してあればそれを使い、無ければ claude に調べさせて保存する */
  private async resolveLaunch(dir: string): Promise<LaunchConfig> {
    return this.launch ?? (await this.detectLaunch(dir, null));
  }

  private async detectLaunch(
    dir: string,
    failure: { launch: LaunchConfig; output: string } | null,
  ): Promise<LaunchConfig> {
    this.note("アプリの起動のしかたを調べます", "Finding out how to run the app");
    const { repo, settings } = this;
    const launch = await this.ask(
      dir,
      {
        prompt: buildLaunchPrompt({
          repo,
          worktree: dir,
          instructions: settings.instructions,
          failure,
        }),
        allowedTools: READ_TOOLS,
      },
      parseLaunch,
    );
    this.launch = launch;
    await this.deps.saveLaunch(repo, launch);
    this.note(
      `準備: ${launch.setup ?? "（なし）"} / 起動: ${launch.server.command}`,
      `Setup: ${launch.setup ?? "(none)"} / Start: ${launch.server.command}`,
    );
    return launch;
  }

  /** 起動のしかたを人が決めたか、もう十分に調べ直したなら、失敗をそのまま投げる */
  private async relaunch(
    dir: string,
    launch: LaunchConfig,
    error: LaunchFailure,
  ): Promise<LaunchConfig> {
    if (this.settings.launchSource === "manual" || this.launchRetries >= MAX_LAUNCH_RETRIES) {
      throw error;
    }
    this.launchRetries += 1;
    this.note(
      `${error.localized("ja")}。起動のしかたを調べ直します`,
      `${error.localized("en")}. Looking for another way to run the app`,
    );
    return await this.detectLaunch(dir, { launch, output: error.detail ?? "" });
  }

  /** 依存を入れる。動かなければ起動のしかたを調べ直す。実際に使った起動のしかたを返す */
  private async setup(dir: string, launch: LaunchConfig): Promise<LaunchConfig> {
    try {
      await this.runSetup(dir, launch);
      return launch;
    } catch (error) {
      if (!(error instanceof LaunchFailure)) throw error;
      return await this.setup(dir, await this.relaunch(dir, launch, error));
    }
  }

  private async runSetup(dir: string, launch: LaunchConfig): Promise<void> {
    await this.copyFiles(dir, launch.server.copyFiles);
    if (launch.setup === null) return;
    // 前の実行と同じ依存なら、入れたものが worktree に残っている
    const marker = setupMarker(dir);
    const state = `${launch.setup}\n${await this.git.dependencyState(dir)}`;
    if ((await readOrNull(marker)) === state) {
      this.note(
        "依存は前の実行から変わっていないので、入れ直しません",
        "Dependencies are unchanged since the last run",
      );
      return;
    }
    this.deps.runs.log(this.run, `$ ${launch.setup}`);
    const result = await this.deps.runner.run(["sh", "-c", launch.setup], {
      cwd: dir,
      timeoutMs: SETUP_TIMEOUT_MS,
      env: { ...launch.server.env, CI: "1" },
    });
    if (result.exitCode !== 0 || result.timedOut) {
      throw new LaunchFailure(
        {
          ja: `準備のコマンド（${launch.setup}）が失敗しました`,
          en: `The setup command (${launch.setup}) failed`,
        },
        [result.stdout, result.stderr].join("\n").trim().slice(-8000),
      );
    }
    await writeFile(marker, state);
  }

  /** 証明書や .env のように、起動に要るのに git の管理下に無いものを clone から持ってくる */
  private async copyFiles(dir: string, paths: string[]): Promise<void> {
    const from = this.git.cloneDir(this.repo);
    for (const path of paths) {
      /* eslint-disable no-await-in-loop -- 数件なので順にコピーする */
      const source = join(from, path);
      const target = join(dir, path);
      try {
        await stat(source);
      } catch (error) {
        if (!isNotFound(error)) throw error;
        this.note(
          `コピーするファイルが clone にありません。無いまま続けます: ${source}`,
          `A file to copy does not exist in the clone. Continuing without it: ${source}`,
        );
        continue;
      }
      await mkdir(dirname(target), { recursive: true });
      // ディレクトリの中身をコピーする。target が既にあっても入れ子にしない
      const isDirectory = (await stat(source)).isDirectory();
      if (isDirectory) await mkdir(target, { recursive: true });
      const cmd = ["cp", "-R", isDirectory ? `${source}/.` : source, target];
      const result = await this.deps.runner.run(cmd);
      if (result.exitCode !== 0) {
        throw new ExternalCommandError(
          { ja: `${path} をコピーできませんでした`, en: `Could not copy ${path}` },
          result.stderr.trim(),
        );
      }
      /* eslint-enable no-await-in-loop */
    }
  }

  /**
   * 前のテストがあれば、PR の変更と人の指示に合わせて直す。無ければ書く。
   * 前と同じ先端で指示も無ければ、そのまま使う
   */
  private async writeTests(
    ctx: PromptContext,
    headSha: string,
  ): Promise<{ plan: TestPlan; changed: boolean }> {
    const { run, testDir } = this;
    const previous = run.fresh ? null : await readPlan(testDir);
    const reusable = previous !== null && previous.shots.length > 0 ? previous : null;
    if (reusable === null) {
      await resetDir(testDir);
      const request = {
        prompt: buildWritePrompt({ ...ctx, instruction: run.instruction }),
        allowedTools: writeTools(testDir),
      };
      const plan = await this.ask(ctx.worktree, request, (v) => this.checkPlan(parsePlan(v)));
      return { plan: await this.savePlan(plan, headSha), changed: true };
    }

    const from = await readTestsHead(testDir);
    // 条件の設定を変えたあとは、同じ先端でもテストを直さないと新しい条件の分が撮れない
    const sameVariants = JSON.stringify(ctx.variants) === (await this.previousVariants());
    if (from === headSha && run.instruction === "" && sameVariants) {
      this.note(
        "PR は前の実行から変わっていないので、前のテストをそのまま使います",
        "The PR has not changed since the last run, so its tests are used as they are",
      );
      this.deps.runs.update(run, { plan: reusable });
      return { plan: reusable, changed: false };
    }
    this.note(
      "前の実行で書いたテストを、いまの PR に合わせて直します",
      "Updating the tests from the last run to match the PR",
    );
    const sinceDiff = from === null ? null : await this.git.diffSince(ctx.worktree, from);
    const request = {
      prompt: buildRevisePrompt({
        ...ctx,
        plan: reusable,
        instruction: run.instruction,
        sinceDiff,
      }),
      allowedTools: writeTools(testDir),
    };
    const plan = await this.ask(ctx.worktree, request, (v) => this.checkPlan(parsePlan(v)));
    return { plan: await this.savePlan(plan, headSha), changed: true };
  }

  private async previousVariants(): Promise<string> {
    const { repo, prNumber, id } = this.run;
    const last = this.deps.runs.list({ repo, prNumber }).find((r) => r.id !== id && r.plan);
    return JSON.stringify(last?.variants ?? null);
  }

  private async reviewTests(ctx: PromptContext, headSha: string): Promise<void> {
    const plan = this.run.plan as TestPlan;
    const review = await this.ask(
      ctx.worktree,
      { prompt: buildReviewPrompt({ ...ctx, plan }), allowedTools: writeTools(this.testDir) },
      (value) => {
        const result = parseReviewOutput(value);
        this.checkPlan(result.plan);
        return result;
      },
    );
    if (review.plan.shots.length === 0) {
      // 書いた側は撮る場面があると判断している。見直しで全部消すのは行きすぎなので、元の plan を使う
      this.note(
        "見直しが撮る場面をすべて外したため、元の場面のまま進みます",
        "The review removed every shot, so the original shots are kept",
      );
      return;
    }
    await this.savePlan(review.plan, headSha);
    this.note(
      review.changes === "" ? "見直しで直すところはありませんでした" : `見直し: ${review.changes}`,
      review.changes === "" ? "The review found nothing to fix" : `Review: ${review.changes}`,
    );
  }

  private checkPlan(plan: TestPlan): TestPlan {
    assertShotLimit(plan, this.run.variants);
    return plan;
  }

  private async savePlan(plan: TestPlan, headSha: string): Promise<TestPlan> {
    const missing = await missingSpecs(this.testDir, plan);
    if (missing.length > 0) {
      throw new ValidationError({
        ja: `claude が書くと言った spec がありません: ${missing.join(", ")}`,
        en: `Claude did not write these specs: ${missing.join(", ")}`,
      });
    }
    await writePlan(this.testDir, plan);
    await writeTestsHead(this.testDir, headSha);
    this.deps.runs.update(this.run, { plan });
    return plan;
  }

  /** テストを流し、落ちたら claude に原因を見させる。テストの不備なら直させて流し直す */
  private async test(
    dir: string,
    headSha: string,
    initial: LaunchConfig,
    context: (launch: LaunchConfig) => Promise<PromptContext>,
  ): Promise<void> {
    const { run, deps, testDir } = this;
    const plan = run.plan as TestPlan;
    const expected = expectedShots(plan, run.variants);
    const rounds: TestRound[] = [];
    const record = (round: TestRound): void => {
      rounds.push(round);
      deps.runs.update(run, { rounds: [...rounds] });
    };
    let launch = initial;
    let retriedForVite = false;

    /* eslint-disable no-await-in-loop -- 各回は前の回の判定と修正を見てから流すので順に実行する */
    for (let round = 1; ; ) {
      const result = await this.playwright(dir, launch, round);
      if (result.timedOut) {
        throw new ExternalCommandError(
          { ja: "テストが時間内に終わりませんでした", en: "The tests did not finish in time" },
          result.output,
        );
      }
      if (isServerFailure(result.report)) {
        const failure = new LaunchFailure(
          { ja: "対象アプリを起動できませんでした", en: "Could not start the app" },
          [...(result.report?.errors ?? []), result.output].join("\n\n"),
        );
        launch = await this.setup(dir, await this.relaunch(dir, launch, failure));
        continue;
      }
      const report = result.report as NonNullable<PlaywrightRun["report"]>;
      const saved = new Set(await listNames(this.screenshotDir));
      const missingShots = expected.filter((s) => !saved.has(s.file)).map((s) => s.file);
      const failed = await this.collectFailures(report);

      // 事前バンドルし直したあとはキャッシュに依存がそろうので、判定に回さず 1 度だけ流し直す
      if (!retriedForVite && failed.some((f) => hasStaleViteDeps(f.browserErrors))) {
        retriedForVite = true;
        this.note(
          "Vite が依存を事前バンドルし直していたため、もう一度流します",
          "Vite was re-optimizing dependencies, so the tests run once more",
        );
        continue;
      }
      if (result.exitCode === 0 && failed.length === 0 && missingShots.length === 0) {
        record({ round, passed: report.passed, failed, missingShots, judgement: null });
        await writeTestsHead(testDir, headSha);
        deps.runs.update(run, { shots: expected, shotCount: expected.length });
        this.note(
          `スクリーンショットを ${expected.length} 枚撮りました`,
          `Captured ${expected.length} screenshots`,
        );
        return;
      }
      this.note(
        `${round} 回目: 失敗 ${failed.length} 件、足りないスクリーンショット ${missingShots.length} 枚`,
        `Round ${round}: ${failed.length} failed, ${missingShots.length} screenshots missing`,
      );
      if (round > MAX_FIXES) {
        record({ round, passed: report.passed, failed, missingShots, judgement: null });
        throw new NeedsAttentionError(
          this.say(
            `テストを ${MAX_FIXES} 回直しても通りませんでした`,
            `The tests still fail after ${MAX_FIXES} fixes`,
          ),
          failed.map(formatFailedTest).join("\n\n"),
        );
      }

      const before = await fingerprint(testDir);
      const judgement = await this.ask(
        dir,
        {
          prompt: buildJudgePrompt({
            ...(await context(launch)),
            plan,
            failed,
            missingShots,
            output: result.output,
          }),
          allowedTools: writeTools(testDir),
          // 失敗したときのスクリーンショットを見せる
          addDirs: [this.runDir],
        },
        parseJudgement,
      );
      record({ round, passed: report.passed, failed, missingShots, judgement });
      if (judgement.cause === "product") {
        throw new NeedsAttentionError(
          this.say(
            `PR の実装の不具合かもしれません。${judgement.reason}`,
            `The PR itself may have a bug. ${judgement.reason}`,
          ),
          [judgement.evidence, ...failed.map(formatFailedTest)].filter(Boolean).join("\n\n"),
        );
      }
      if (judgement.cause === "env") {
        throw new ExternalCommandError(
          {
            ja: `実行する環境に問題があります: ${judgement.reason}`,
            en: `The environment has a problem: ${judgement.reason}`,
          },
          result.output,
        );
      }
      if ((await fingerprint(testDir)) === before) {
        throw new NeedsAttentionError(
          this.say(
            `テストの不備と判定しましたが、直せませんでした。${judgement.reason}`,
            `The tests were judged to be wrong but were not fixed. ${judgement.reason}`,
          ),
          failed.map(formatFailedTest).join("\n\n"),
        );
      }
      this.note(`テストを直しました: ${judgement.reason}`, `Fixed the tests: ${judgement.reason}`);
      round += 1;
    }
    /* eslint-enable no-await-in-loop */
  }

  private get runDir(): string {
    return this.deps.runs.dir(this.run.id);
  }

  private get screenshotDir(): string {
    return join(this.runDir, "screenshots");
  }

  private async playwright(
    dir: string,
    launch: LaunchConfig,
    round: number,
  ): Promise<PlaywrightRun> {
    const { testDir, settings, deps } = this;
    // 起動コマンドのポートが待つポートと違うと、起動の時間切れまで待ち続けることになる
    const fixed =
      launch.server.port ?? findFixedPort(launch.server.command, await readScripts(dir));
    await resetDir(this.screenshotDir);
    await writeShotHelper(testDir);
    return await deps.ports.use(fixed, async (port) => {
      const outputDir = join(this.runDir, "results", `round-${round}`);
      const reportFile = reportPath(this.runDir);
      const { server } = launch;
      await writeFile(
        join(testDir, CONFIG_FILE),
        buildPlaywrightConfig({
          ...{ testDir, outputDir, reportFile, worktree: dir, port, server },
          viewport: settings.viewport,
        }),
      );
      this.note(
        `アプリを ${port} 番ポートで起動してテストを流します`,
        `Starting the app on port ${port} and running the tests`,
      );
      const { screenshotDir } = this;
      return await deps.playwright.test(deps.runner, { testDir, reportFile, screenshotDir });
    });
  }

  private async collectFailures(
    report: NonNullable<PlaywrightRun["report"]>,
  ): Promise<FailedTest[]> {
    const failed = await Promise.all(
      report.failed.map(async ({ traces, ...f }) => ({
        ...f,
        browserErrors: await readBrowserErrors(this.deps.runner, traces),
      })),
    );
    const outside = report.errors.map((error) => ({
      title: this.say("（テストの外のエラー）", "(error outside the tests)"),
      error,
    }));
    const direct = await findDirectScreenshots(this.testDir);
    if (direct.length > 0) {
      outside.push({
        title: this.say("（スクリーンショットの撮り方）", "(how screenshots are taken)"),
        error: `These files call page.screenshot or locator.screenshot directly: ${direct.join(", ")}. Use takeShot from ./shot instead.`,
      });
    }
    return [...failed, ...outside.map((f) => ({ ...f, attachments: [], browserErrors: [] }))];
  }

  /** claude をテストのディレクトリで呼ぶ。読むだけと決めた worktree を変えていたら失敗にする */
  private async ask<T>(
    worktree: string,
    request: Pick<ClaudeRequest, "prompt" | "allowedTools"> & { addDirs?: string[] },
    parse: (value: unknown) => T,
  ): Promise<T> {
    const { deps, run, testDir } = this;
    await mkdir(testDir, { recursive: true });
    // spec が import する takeShot を、claude が読めるよう先に置く
    await writeShotHelper(testDir);
    const before = await this.git.status(worktree);
    const value = await this.claude.runJson(
      {
        cwd: testDir,
        prompt: request.prompt,
        allowedTools: request.allowedTools,
        addDirs: [worktree, ...(request.addDirs ?? [])],
        model: this.settings.model,
        onLine: (line) => deps.runs.log(run, line),
        onCost: (usd) => deps.runs.update(run, { costUsd: run.costUsd + usd }),
      },
      parse,
    );
    if ((await this.git.status(worktree)) !== before) {
      throw new ConflictError({
        ja: `claude が PR の worktree を変更しました。撮影する対象が PR と食い違うため止めます: ${worktree}`,
        en: `Claude changed the worktree of the PR. Stopped because the screenshots would not match the PR: ${worktree}`,
      });
    }
    return value;
  }
}

import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  effectiveVariants,
  type FailedTest,
  type LaunchConfig,
  type LogKind,
  type Repo,
  type RepoSettings,
  type Run,
  type RunStep,
  type StepRecord,
  type TestPlan,
  type TestRound,
} from "../../shared/types.ts";
import { ClaudeClient, type ClaudeRequest } from "../claude/client.ts";
import { buildPlaywrightConfig, reportPath } from "../e2e/config.ts";
import {
  CONFIG_FILE,
  fingerprint,
  listNames,
  keepOnFailure,
  missingSpecs,
  readSuite,
  resetDir,
  restoreInterrupted,
  writeTests,
} from "../e2e/files.ts";
import { assertShotLimit, expectedShots, parsePlan } from "../e2e/plan.ts";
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
import { advance, type ProgressEvent, writeReporter } from "../e2e/progress.ts";
import { isServerFailure, stripAnsi } from "../e2e/report.ts";
import { findDirectScreenshots, writeShotHelper } from "../e2e/shot.ts";
import { hasStaleViteDeps, readBrowserErrors } from "../e2e/trace.ts";
import { ConflictError, ExternalCommandError, isNotFound, ValidationError } from "../errors.ts";
import type { CommandRunner } from "../exec.ts";
import { lineReader } from "../lines.ts";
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

export function noTests(): ConflictError {
  return new ConflictError({
    ja: "実行できるテストがまだありません。先にテストを作ってください",
    en: "There are no tests to run yet. Create them first",
  });
}

/** 対象アプリか、依存を入れるコマンドが動かなかった。起動のしかたを調べ直せば直ることがある */
class LaunchFailure extends ExternalCommandError {}

/**
 * 1 件の PR に対する実行。worktree の用意からスクリーンショットを撮るまで、頼まれていれば PR に貼るまでを順に進める。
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
    await restoreInterrupted(this.testDir);
    const { pull, dir, headSha } = await this.step("prepare", () => this.prepare());
    const launch = await this.step("launch", () => this.resolveLaunch(dir));

    const context = async (server: LaunchConfig["server"]): Promise<PromptContext> => ({
      repo: this.repo,
      prNumber: run.prNumber,
      prTitle: pull.title,
      prBody: pull.body,
      testDir: this.testDir,
      worktree: dir,
      diff: await this.git.diff(dir, run.prNumber),
      server,
      settings: this.settings,
      variants: run.variants,
      lang: run.lang,
    });

    if (run.kind === "test") {
      await this.useWrittenTests(headSha);
    } else {
      deps.runs.update(run, { variants: effectiveVariants(this.settings.variants) });
      const written = await this.step("write", async () =>
        this.updateTests(await context(launch.server), headSha),
      );
      if (written.plan.shots.length === 0) {
        deps.runs.update(run, { status: "skipped", message: written.plan.skipReason });
        return;
      }
      if (this.settings.reviewTests && written.changed) {
        await this.step("review", async () =>
          this.reviewTests(await context(launch.server), headSha),
        );
      }
      if (run.kind === "write") return;
    }

    const used = await this.step("setup", async () => {
      await deps.playwright.ensureInstalled(deps.runner, () =>
        this.note("Playwright と Chromium を入れます", "Installing Playwright and Chromium"),
      );
      return await this.setup(dir, launch);
    });
    await this.step("test", () => this.test(dir, used, (l) => context(l.server)));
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
    if (run.planned.includes("post")) {
      await this.step("post", () => postEvidence(this.github, deps.runs, this.repo, run));
    }
  }

  /** 段階の始まりと終わりを記録する。途中で止まった段階は、終わりが無いまま残る */
  private async step<T>(step: RunStep, work: () => Promise<T>): Promise<T> {
    const { run, deps } = this;
    const record: StepRecord = { step, startedAt: new Date().toISOString(), finishedAt: null };
    const before = run.steps;
    deps.runs.update(run, { step, activity: null, steps: [...before, record] });
    const result = await work();
    const finished = { ...record, finishedAt: new Date().toISOString() };
    deps.runs.update(run, { steps: [...before, finished] });
    return result;
  }

  private log(kind: LogKind, text: string): void {
    this.deps.runs.log(this.run, kind, text);
  }

  /** いましていること。ログの流れとは別に、画面の決まった場所に 1 行で出す */
  private activity(text: string): void {
    this.deps.runs.update(this.run, { activity: text });
  }

  /** 書いてあるテストをそのまま使う。PR がそのあと変わっていても、直すかは人が決める */
  private async useWrittenTests(headSha: string): Promise<void> {
    const suite = await readSuite(this.testDir);
    if (suite === null || suite.plan.shots.length === 0) throw noTests();
    this.deps.runs.update(this.run, { plan: suite.plan, variants: suite.variants });
    if (suite.headSha !== headSha) {
      this.note(
        `テストは ${suite.headSha.slice(0, 7)} のときに書いたものです。そのあとの変更には合わせていません`,
        `The tests were written for ${suite.headSha.slice(0, 7)} and not updated for later changes`,
      );
    }
  }

  private say(ja: string, en: string): string {
    return this.run.lang === "ja" ? ja : en;
  }

  private note(ja: string, en: string): void {
    const text = this.say(ja, en);
    this.log("note", text);
    this.activity(text);
  }

  private async prepare(): Promise<{ pull: PullView; dir: string; headSha: string }> {
    const { run, repo } = this;
    this.note("PR を取り出します", "Fetching the PR");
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
    this.log("output", `$ ${launch.setup}`);
    this.activity(launch.setup);
    const out = lineReader((line) => this.output(line));
    const err = lineReader((line) => this.output(line));
    const result = await this.deps.runner.run(["sh", "-c", launch.setup], {
      cwd: dir,
      timeoutMs: SETUP_TIMEOUT_MS,
      env: { ...launch.server.env, CI: "1" },
      onStdout: out.write,
      onStderr: err.write,
    });
    out.end();
    err.end();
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

  private output(line: string): void {
    const text = stripAnsi(line).trimEnd();
    if (text !== "") this.log("output", text);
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
  private async updateTests(
    ctx: PromptContext,
    headSha: string,
  ): Promise<{ plan: TestPlan; changed: boolean }> {
    const { run, testDir } = this;
    const suite = await readSuite(testDir);
    const previous = run.fresh || suite === null || suite.plan.shots.length === 0 ? null : suite;
    if (previous === null) {
      this.note("テストを書きます", "Writing the tests");
      const prompt = buildWritePrompt({ ...ctx, instruction: run.instruction });
      return await this.rewrite(ctx.worktree, prompt, headSha, true);
    }
    // 条件の設定を変えたあとは、同じ先端でもテストを直さないと新しい条件の分が撮れない
    const sameVariants = JSON.stringify(ctx.variants) === JSON.stringify(previous.variants);
    if (previous.headSha === headSha && run.instruction === "" && sameVariants) {
      this.note(
        "PR は前にテストを書いたときから変わっていないので、そのまま使います",
        "The PR has not changed since the tests were written, so they are used as they are",
      );
      this.deps.runs.update(run, { plan: previous.plan });
      return { plan: previous.plan, changed: false };
    }
    this.note(
      "書いてあるテストを、いまの PR に合わせて直します",
      "Updating the existing tests to match the PR",
    );
    const prompt = buildRevisePrompt({
      ...ctx,
      plan: previous.plan,
      instruction: run.instruction,
      sinceDiff: await this.git.diffSince(ctx.worktree, previous.headSha),
    });
    return await this.rewrite(ctx.worktree, prompt, headSha, false);
  }

  /** 失敗か中止なら、書き換える前のテストに戻す */
  private async rewrite(
    worktree: string,
    prompt: string,
    headSha: string,
    empty: boolean,
  ): Promise<{ plan: TestPlan; changed: boolean }> {
    const { testDir } = this;
    const plan = await keepOnFailure(testDir, async () => {
      if (empty) await resetDir(testDir);
      const request = { prompt, allowedTools: writeTools(testDir) };
      const parse = (value: unknown): TestPlan => this.checkPlan(parsePlan(value));
      return await this.savePlan(await this.ask(worktree, request, parse), headSha);
    });
    return { plan, changed: true };
  }

  private async reviewTests(ctx: PromptContext, headSha: string): Promise<void> {
    this.note("別の AI がテストを見直します", "A second AI reviews the tests");
    const plan = this.run.plan as TestPlan;
    await keepOnFailure(this.testDir, () => this.applyReview(ctx, plan, headSha));
  }

  private async applyReview(ctx: PromptContext, plan: TestPlan, headSha: string): Promise<void> {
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
    const { variants } = this.run;
    const writtenAt = new Date().toISOString();
    await writeTests(this.testDir, plan, { headSha, variants, writtenAt });
    this.deps.runs.update(this.run, { plan });
    return plan;
  }

  /** テストを流し、落ちたら claude に原因を見させる。テストの不備なら直させて流し直す */
  private async test(
    dir: string,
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
    await writeReporter(testDir);
    deps.runs.update(this.run, { progress: null });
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
      return await deps.playwright.test(deps.runner, {
        ...{ testDir, reportFile, screenshotDir },
        onProgress: (event) => this.showProgress(event),
        onOutput: (line) => this.output(line),
      });
    });
  }

  private showProgress(event: ProgressEvent): void {
    const { run, deps } = this;
    const progress = advance(run.progress, event);
    if (event.type === "step") {
      deps.runs.update(run, { activity: event.title });
      return;
    }
    if (event.type === "begin") {
      deps.runs.update(run, { progress });
      return;
    }
    const title = progress?.tests.find((t) => t.id === event.id)?.title ?? event.id;
    deps.runs.update(run, { progress, activity: title });
    if (event.type === "end") {
      const seconds = (event.ms / 1000).toFixed(1);
      this.log("note", `${event.passed ? "✓" : "✗"} ${title} (${seconds}s)`);
    }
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
        onLine: ({ kind, text }) => {
          // パスは長く、どれも同じところから始まるので縮める
          const short = text.replaceAll(`${worktree}/`, "").replaceAll(`${testDir}/`, "tests/");
          this.log(kind, short);
          this.activity(short);
        },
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

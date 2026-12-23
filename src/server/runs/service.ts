import type { Lang } from "../../shared/i18n.ts";
import {
  canFix,
  fullName,
  isActive,
  type LaunchConfig,
  plannedSteps,
  type Repo,
  type RepoRef,
  type Run,
  type StartRunInput,
} from "../../shared/types.ts";
import { readSuite } from "../e2e/files.ts";
import type { Playwright } from "../e2e/playwright.ts";
import { AppError, ConflictError } from "../errors.ts";
import { type CommandRunner, withSignal } from "../exec.ts";
import { GitHubClient } from "../github/client.ts";
import type { RepoStore } from "../store/repos.ts";
import type { RunStore } from "../store/runs.ts";
import type { SystemActions } from "../system.ts";
import { NeedsAttentionError, noTests, Pipeline } from "./pipeline.ts";
import type { PortPool } from "./ports.ts";
import { postEvidence } from "./post.ts";

/** 同時に動かす実行の数。claude も対象アプリも重いので絞る */
const CONCURRENCY = 2;

export interface RunServiceDeps {
  runner: CommandRunner;
  home: string;
  repos: RepoStore;
  runs: RunStore;
  playwright: Playwright;
  ports: PortPool;
  system: SystemActions;
}

/** 実行の受け付けと順番待ち。状態は RunStore に書き、画面はポーリングで見る */
export class RunService {
  private readonly queue: Run[] = [];
  /** 動いている実行。止めるときに合図を送る */
  private readonly active = new Map<string, { abort: AbortController; done: Promise<void> }>();
  private readonly posting = new Set<string>();
  /** 受け付けている途中の PR。同じ PR を続けて押されても、二重に積まない */
  private readonly starting = new Set<string>();

  constructor(private readonly deps: RunServiceDeps) {}

  /** failed は、AI に直させる失敗したジョブ */
  async start(
    ref: RepoRef,
    prNumber: number,
    input: StartRunInput,
    lang: Lang,
    failed: Run | null = null,
  ): Promise<Run> {
    const repo = this.deps.repos.get(ref);
    const key = `${fullName(repo)}#${prNumber}`;
    if (this.starting.has(key) || this.hasActive(repo, prNumber)) {
      throw new ConflictError({
        ja: `PR #${prNumber} は実行中です`,
        en: `PR #${prNumber} is already running`,
      });
    }
    this.starting.add(key);
    try {
      if (input.kind === "test") {
        const suite = await readSuite(this.deps.playwright.testDir(repo, prNumber));
        if (suite === null || suite.plan.shots.length === 0) throw noTests();
      }
      const pull = await new GitHubClient(this.deps.runner).viewPull(repo, prNumber);
      // 失敗したジョブと同じ先端なら、始めるときに確かめてある
      const checked = input.allowFork || (failed !== null && failed.headSha === pull.headSha);
      if (pull.isFork && !checked) {
        throw new ConflictError({
          ja: "fork からの PR です。書いた人のコードをこの PC で動かすことになるので、差分を確かめてから実行してください",
          en: "This PR comes from a fork. Running it executes its author's code on your computer, so check the diff first",
        });
      }
      const run = await this.deps.runs.create({
        kind: input.kind,
        planned: plannedSteps(input.kind, {
          reviewTests: repo.settings.reviewTests,
          post: input.post,
          fix: failed !== null,
        }),
        repo: fullName(repo),
        prNumber,
        prTitle: pull.title,
        lang,
        instruction: input.instruction.trim(),
        fresh: input.fresh,
        fixOf: failed?.id ?? null,
      });
      this.queue.push(run);
      this.pump();
      return run;
    } finally {
      this.starting.delete(key);
    }
  }

  hasActive(repo: RepoRef, prNumber?: number): boolean {
    return this.deps.runs
      .list({ repo: fullName(repo), prNumber })
      .some((run) => isActive(run.status) || this.posting.has(run.id));
  }

  /** 同じ内容でもう一度行う。fork の PR は、中身が変わっていることがあるので PR の画面から確かめ直す */
  async rerun(id: string, lang: Lang): Promise<Run> {
    const { repo, prNumber, kind, instruction, fresh, planned } = this.deps.runs.get(id);
    const [owner = "", name = ""] = repo.split("/");
    const post = planned.includes("post");
    const input = { kind, instruction, fresh, post, allowFork: false };
    return await this.start({ owner, name }, prNumber, input, lang);
  }

  /** 失敗したジョブのログを AI に見せて直させ、失敗した段階からやり直す */
  async fix(id: string, lang: Lang): Promise<Run> {
    const { runs } = this.deps;
    const run = runs.get(id);
    if (!canFix(run)) {
      throw new ConflictError({
        ja: "AI で修正できるのは、テストの作成か実行に失敗したジョブだけです",
        en: "Only jobs that failed while creating or running tests can be fixed with AI",
      });
    }
    // 直す段階で止まったジョブのログには、もとの失敗が無い
    const failed = run.step === "fix" && run.fixOf !== null ? runs.get(run.fixOf) : run;
    const written = failed.step === "setup" || failed.step === "test";
    const [owner = "", name = ""] = failed.repo.split("/");
    const input: StartRunInput = {
      // 書いてあるテストを直す。書き直しからは始めない
      kind: written ? "test" : failed.kind,
      instruction: written ? "" : failed.instruction,
      // 見直しで失敗したなら、テストは書き直してある
      fresh: failed.step !== "review" && failed.fresh,
      post: failed.planned.includes("post"),
      allowFork: false,
    };
    return await this.start({ owner, name }, failed.prNumber, input, lang, failed);
  }

  async remove(id: string): Promise<void> {
    const run = this.deps.runs.get(id);
    if (isActive(run.status) || this.posting.has(id)) {
      throw new ConflictError({
        ja: "実行中のジョブは消せません。先に止めてください",
        en: "A running job cannot be deleted. Stop it first",
      });
    }
    await this.deps.runs.remove(id);
  }

  /** 終わっている実行なら何もしない */
  cancel(id: string): void {
    const run = this.deps.runs.get(id);
    const index = this.queue.indexOf(run);
    if (index !== -1) {
      this.queue.splice(index, 1);
      this.finish(run, { status: "canceled" });
    }
    this.active.get(id)?.abort.abort();
  }

  /** 撮ったものを PR に貼る。人が画像を確かめてから呼ぶ */
  async post(id: string): Promise<Run> {
    const { runs, repos, runner } = this.deps;
    const run = runs.get(id);
    if (isActive(run.status) || this.posting.has(id)) {
      throw new ConflictError({ ja: "まだ実行中です", en: "The run is still in progress" });
    }
    const [owner = "", name = ""] = run.repo.split("/");
    this.posting.add(id);
    try {
      // 終わった直後は、実行の側がまだログを閉じていない
      await this.active.get(id)?.done;
      await runs.openLog(id);
      await postEvidence(new GitHubClient(runner), runs, repos.get({ owner, name }), run);
      runs.update(run, { status: "succeeded", message: null, detail: null });
      return run;
    } finally {
      await runs.closeLog(id);
      this.posting.delete(id);
    }
  }

  /** アプリを閉じるとき。claude と対象アプリを残さないよう、止まるまで待つ */
  async shutdown(): Promise<void> {
    for (const run of [...this.queue]) this.cancel(run.id);
    const running = [...this.active.values()];
    for (const { abort } of running) abort.abort();
    await Promise.all(running.map(({ done }) => done));
    await this.deps.runs.flush();
  }

  private pump(): void {
    while (this.active.size < CONCURRENCY) {
      const run = this.queue.shift();
      if (run === undefined) return;
      const abort = new AbortController();
      const done = this.execute(run, abort.signal).finally(() => {
        this.active.delete(run.id);
        this.pump();
      });
      this.active.set(run.id, { abort, done });
    }
  }

  /** reject しない */
  private async execute(run: Run, signal: AbortSignal): Promise<void> {
    const { runs, repos, home, playwright, ports } = this.deps;
    runs.update(run, { status: "running", startedAt: new Date().toISOString() });
    try {
      await runs.openLog(run.id);
      const [owner = "", name = ""] = run.repo.split("/");
      const repo = repos.get({ owner, name });
      const runner = withSignal(this.deps.runner, signal);
      const saveLaunch = (target: Repo, launch: LaunchConfig) => this.saveLaunch(target, launch);
      const deps = { runner, home, runs, playwright, ports, saveLaunch };
      await new Pipeline(deps, repo, run).execute();
      // 撮る場面が無かったときは、Pipeline が skipped にしている
      this.finish(run, run.status === "running" ? { status: "succeeded" } : {});
    } catch (error) {
      if (signal.aborted) {
        this.finish(run, { status: "canceled" });
      } else if (error instanceof NeedsAttentionError) {
        const { message, detail } = error;
        this.finish(run, { status: "needs_attention", message, detail });
      } else if (error instanceof AppError) {
        const message = error.localized(run.lang);
        this.finish(run, { status: "failed", message, detail: error.detail ?? null });
      } else {
        console.error(error);
        const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
        const message = run.lang === "ja" ? "予期しないエラーです" : "An unexpected error occurred";
        this.finish(run, { status: "failed", message, detail });
      }
    }
    if (run.message !== null) runs.log(run, "note", run.message);
    await runs.closeLog(run.id);
    await this.notify(run);
  }

  /** 実行の間に人が設定を変えていることがあるので、起動のしかただけを書き換える */
  private async saveLaunch(target: Repo, launch: LaunchConfig): Promise<void> {
    const { settings } = this.deps.repos.get(target);
    if (settings.launchSource === "manual" && settings.launch !== null) return;
    await this.deps.repos.update(target, { ...settings, launch, launchSource: "auto" });
  }

  private finish(run: Run, patch: Partial<Run>): void {
    this.deps.runs.update(run, { activity: null, ...patch, finishedAt: new Date().toISOString() });
  }

  private async notify(run: Run): Promise<void> {
    if (run.status === "canceled") return;
    const ja = run.lang === "ja";
    const outcome = {
      succeeded:
        run.kind === "write"
          ? ja
            ? "テストを作りました。内容を確かめて実行できます"
            : "The tests are ready to check and run"
          : run.postedAt
            ? ja
              ? "スクリーンショットを PR に貼りました"
              : "Screenshots posted to the PR"
            : ja
              ? "スクリーンショットを撮りました。確かめて PR に貼れます"
              : "The screenshots are ready to check and post",
      skipped: ja ? "画面に影響する変更はありませんでした" : "Nothing visible changed",
      needs_attention: ja ? "確認が必要です" : "Needs your attention",
      failed: ja ? "失敗しました" : "Failed",
    }[run.status as string];
    try {
      await this.deps.system.notify(
        `${run.repo}#${run.prNumber}: ${outcome ?? run.status}`,
        run.message ?? run.prTitle,
      );
    } catch {
      // 通知を出せなくても、画面で分かる
    }
  }
}

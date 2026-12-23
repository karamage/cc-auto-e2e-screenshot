import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Lang } from "../../shared/i18n.ts";
import { isActive, type Run, type RunSummary } from "../../shared/types.ts";
import { isNotFound, NotFoundError } from "../errors.ts";
import { FileWriter, readOrNull } from "./files.ts";

const MAX_LOG_LINES = 2000;
/** 残す実行の数。スクリーンショットと trace も持つので、古いものから消す */
const MAX_RUNS = 100;

export function toSummary(run: Run): RunSummary {
  const { id, repo, prNumber, prTitle, status, step, message, headSha, costUsd } = run;
  const { createdAt, startedAt, finishedAt, postedAt, shotCount } = run;
  return {
    ...{ id, repo, prNumber, prTitle, status, step, message, headSha, costUsd },
    ...{ createdAt, startedAt, finishedAt, postedAt, shotCount },
  };
}

export interface NewRun {
  repo: string;
  prNumber: number;
  prTitle: string;
  lang: Lang;
  instruction: string;
  fresh: boolean;
}

/**
 * 実行の記録。1 件ごとに runs/<id>/ を作り、run.json とスクリーンショットを置く。
 * 動いている間はメモリのものを直し、ファイルへの書き込みはまとめる
 */
export class RunStore {
  private readonly runs = new Map<string, Run>();
  private readonly writers = new Map<string, FileWriter>();
  private lastId = 0;

  constructor(private readonly root: string) {}

  dir(id: string): string {
    return join(this.root, id);
  }

  /** 前のプロセスで動いていた実行は続けられないので、失敗にする */
  async load(): Promise<void> {
    let ids: string[];
    try {
      ids = await readdir(this.root);
    } catch (error) {
      if (isNotFound(error)) return;
      throw error;
    }
    for (const id of ids.filter((name) => /^\d+$/.test(name)).toSorted()) {
      // eslint-disable-next-line no-await-in-loop -- id の順に並べるため順に読む
      const text = await readOrNull(join(this.dir(id), "run.json"));
      if (text === null) continue;
      try {
        const run = JSON.parse(text) as Run;
        this.runs.set(id, run);
        this.lastId = Math.max(this.lastId, Number(id));
        if (isActive(run.status)) {
          this.update(run, {
            status: "failed",
            finishedAt: new Date().toISOString(),
            message:
              run.lang === "ja"
                ? "アプリが終了したため中断しました"
                : "Interrupted because the app was closed",
          });
        }
      } catch {
        console.error(`Skipped a broken run record: ${this.dir(id)}`);
      }
    }
  }

  async create(input: NewRun): Promise<Run> {
    // 時刻から作るので、名前の順が新しさの順になる
    const id = String(Math.max(Date.now(), this.lastId + 1));
    this.lastId = Number(id);
    const run: Run = {
      ...input,
      id,
      status: "queued",
      step: null,
      message: null,
      detail: null,
      headSha: null,
      costUsd: 0,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      postedAt: null,
      shotCount: 0,
      doneSteps: [],
      plan: null,
      variants: [],
      rounds: [],
      shots: [],
      log: [],
    };
    this.runs.set(id, run);
    await mkdir(this.dir(id), { recursive: true });
    this.persist(run);
    await this.prune();
    return run;
  }

  /** run はメモリにある実体。書き換えて保存する */
  update(run: Run, patch: Partial<Run>): void {
    Object.assign(run, patch);
    this.persist(run);
  }

  log(run: Run, line: string): void {
    run.log.push(line);
    if (run.log.length > MAX_LOG_LINES) run.log.splice(0, run.log.length - MAX_LOG_LINES);
    this.persist(run);
  }

  get(id: string): Run {
    const run = this.runs.get(id);
    if (run === undefined) {
      throw new NotFoundError({ ja: "実行が見つかりません", en: "The run was not found" });
    }
    return run;
  }

  /** 新しい順 */
  list(filter: { repo?: string; prNumber?: number } = {}): Run[] {
    return [...this.runs.values()]
      .filter(
        (run) =>
          (filter.repo === undefined || run.repo.toLowerCase() === filter.repo.toLowerCase()) &&
          (filter.prNumber === undefined || run.prNumber === filter.prNumber),
      )
      .toReversed();
  }

  async flush(): Promise<void> {
    await Promise.all([...this.runs.values()].map((run) => this.save(run)));
  }

  private persist(run: Run): void {
    void this.save(run).catch((error: unknown) => {
      console.error(`Could not save the run ${run.id}`, error);
    });
  }

  private save(run: Run): Promise<void> {
    let writer = this.writers.get(run.id);
    if (writer === undefined) {
      writer = new FileWriter(join(this.dir(run.id), "run.json"));
      this.writers.set(run.id, writer);
    }
    return writer.save(() => JSON.stringify(run));
  }

  private async prune(): Promise<void> {
    const old = this.list()
      .slice(MAX_RUNS)
      .filter((run) => !isActive(run.status));
    for (const run of old) {
      this.runs.delete(run.id);
      this.writers.delete(run.id);
      // eslint-disable-next-line no-await-in-loop -- 普段は 1 件だけ
      await rm(this.dir(run.id), { recursive: true, force: true });
    }
  }
}

import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Lang } from "../../shared/i18n.ts";
import {
  isActive,
  type LogEntry,
  type LogKind,
  type Run,
  type RunKind,
  type RunStep,
  type RunSummary,
} from "../../shared/types.ts";
import { isNotFound, NotFoundError } from "../errors.ts";
import { FileWriter, readOrNull } from "./files.ts";

const MAX_LOG_ENTRIES = 5000;
const MAX_LOG_TEXT = 1000;
const WRITE_INTERVAL_MS = 300;
/** 残す実行の数。スクリーンショットと trace も持つので、古いものから消す */
const MAX_RUNS = 100;

export function toSummary(run: Run): RunSummary {
  const { id, kind, repo, prNumber, prTitle, status, step, activity, message, headSha } = run;
  const { costUsd, createdAt, startedAt, finishedAt, postedAt, shotCount, fixOf } = run;
  return {
    ...{ id, kind, repo, prNumber, prTitle, status, step, activity, message, headSha },
    ...{ costUsd, createdAt, startedAt, finishedAt, postedAt, shotCount, fixOf },
  };
}

export interface NewRun {
  kind: RunKind;
  planned: RunStep[];
  repo: string;
  prNumber: number;
  prTitle: string;
  lang: Lang;
  instruction: string;
  fresh: boolean;
  fixOf: string | null;
}

/**
 * 実行の記録。1 件ごとに runs/<id>/ を作り、run.json、log.json、スクリーンショットを置く。
 * 動いている間はメモリのものを直し、ファイルへの書き込みはまとめる
 */
export class RunStore {
  private readonly runs = new Map<string, Run>();
  private readonly writers = new Map<string, FileWriter>();
  /** 動いている実行のログ。大きいので、終わったらメモリから外してファイルから読む */
  private readonly logs = new Map<string, { entries: LogEntry[]; writer: FileWriter }>();
  private lastId = 0;

  constructor(
    private readonly root: string,
    private readonly writeIntervalMs = WRITE_INTERVAL_MS,
  ) {}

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
        // fixOf は 0.2.0 の記録に無い
        const run = { fixOf: null, ...JSON.parse(text) } as Run;
        // 0.1.0 の記録は形が違い、画面に出せない
        if (!Array.isArray(run.steps)) continue;
        this.runs.set(id, run);
        this.lastId = Math.max(this.lastId, Number(id));
        if (isActive(run.status)) {
          this.update(run, {
            status: "failed",
            activity: null,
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
      activity: null,
      message: null,
      detail: null,
      headSha: null,
      costUsd: 0,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      postedAt: null,
      shotCount: 0,
      steps: [],
      progress: null,
      plan: null,
      variants: [],
      rounds: [],
      shots: [],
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

  /** 先に openLog を呼んでおく */
  log(run: Run, kind: LogKind, text: string): void {
    const log = this.logs.get(run.id);
    if (log === undefined) throw new Error(`The log of the run ${run.id} is not open`);
    const seq = (log.entries.at(-1)?.seq ?? 0) + 1;
    const clipped = text.length > MAX_LOG_TEXT ? `${text.slice(0, MAX_LOG_TEXT)}…` : text;
    log.entries.push({ seq, at: new Date().toISOString(), kind, text: clipped });
    if (log.entries.length > MAX_LOG_ENTRIES) log.entries.shift();
    void log.writer
      .save(() => JSON.stringify(log.entries))
      .catch((error: unknown) => console.error(`Could not save the log of ${run.id}`, error));
  }

  async openLog(id: string): Promise<void> {
    if (this.logs.has(id)) return;
    const entries = await this.readLogFile(id);
    this.logs.set(id, { entries, writer: new FileWriter(this.logPath(id), this.writeIntervalMs) });
  }

  async closeLog(id: string): Promise<void> {
    const log = this.logs.get(id);
    if (log === undefined) return;
    await log.writer.save(() => JSON.stringify(log.entries));
    this.logs.delete(id);
  }

  /** after より後ろのログ */
  async readLog(id: string, after: number): Promise<LogEntry[]> {
    this.get(id);
    const entries = this.logs.get(id)?.entries ?? (await this.readLogFile(id));
    return entries.filter((entry) => entry.seq > after);
  }

  private logPath(id: string): string {
    return join(this.dir(id), "log.json");
  }

  private async readLogFile(id: string): Promise<LogEntry[]> {
    try {
      return JSON.parse((await readOrNull(this.logPath(id))) ?? "[]") as LogEntry[];
    } catch {
      return [];
    }
  }

  async remove(id: string): Promise<void> {
    // 書き込みが残っていると、消したディレクトリを作り直してしまう
    await this.closeLog(id);
    await this.save(this.get(id));
    this.runs.delete(id);
    this.writers.delete(id);
    await rm(this.dir(id), { recursive: true, force: true });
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
      writer = new FileWriter(join(this.dir(run.id), "run.json"), this.writeIntervalMs);
      this.writers.set(run.id, writer);
    }
    return writer.save(() => JSON.stringify(run));
  }

  private async prune(): Promise<void> {
    const old = this.list()
      .slice(MAX_RUNS)
      .filter((run) => !isActive(run.status));
    for (const run of old) {
      // eslint-disable-next-line no-await-in-loop -- 普段は 1 件だけ
      await this.remove(run.id);
    }
  }
}

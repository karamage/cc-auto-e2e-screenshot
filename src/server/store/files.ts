import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { isNotFound } from "../errors.ts";

/** 設定、実行の記録、worktree を置くディレクトリを指す環境変数。無ければ ~/.config/cc-auto-e2e-screenshot */
export const ENV_HOME = "CC_AUTO_E2E_HOME";

export function dataDir(env: Record<string, string | undefined> = process.env): string {
  return env[ENV_HOME] || join(homedir(), ".config", "cc-auto-e2e-screenshot");
}

/** 書きかけのファイルが残らないよう、隣に書いてから置き換える。起動コマンドの環境変数を含むので、本人だけが読める */
export async function writeAtomic(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  await writeFile(temp, content, { mode: 0o600 });
  await rename(temp, path);
}

export async function readOrNull(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

/** 同じファイルへの書き込みを 1 つずつにし、待っている間の変更は最後のものだけを書く */
export class FileWriter {
  private pending: (() => string) | null = null;
  private writing: Promise<void> | null = null;

  /** intervalMs は、書き続けるときに空ける間隔。実行中は 1 秒に何度も変わるので、まとめて書く */
  constructor(
    private readonly path: string,
    private readonly intervalMs = 0,
  ) {}

  save(serialize: () => string): Promise<void> {
    this.pending = serialize;
    this.writing ??= this.drain().finally(() => {
      this.writing = null;
    });
    return this.writing;
  }

  private async drain(): Promise<void> {
    while (this.pending !== null) {
      const serialize = this.pending;
      this.pending = null;
      /* eslint-disable no-await-in-loop -- 順に 1 つずつ書く */
      await writeAtomic(this.path, serialize());
      if (this.intervalMs > 0) await new Promise((r) => setTimeout(r, this.intervalMs));
      /* eslint-enable no-await-in-loop */
    }
  }
}

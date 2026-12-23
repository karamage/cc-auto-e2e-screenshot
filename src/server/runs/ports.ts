import { ConflictError } from "../errors.ts";

/** ツール自身のポート（4721〜）とぶつからないところから探す */
const FIRST_PORT = 4900;
const LAST_PORT = 5899;

/**
 * 対象アプリに使うポート。空きを調べて閉じるだけでは、同時に走る別の実行が同じポートを選びうるので、
 * 使っている間は控えておく
 */
export class PortPool {
  private readonly reserved = new Set<number>();

  constructor(private readonly isFree: (port: number) => Promise<boolean>) {}

  async use<T>(fixed: number | null, work: (port: number) => Promise<T>): Promise<T> {
    const port = fixed === null ? await this.findFree() : await this.claim(fixed);
    try {
      return await work(port);
    } finally {
      this.reserved.delete(port);
    }
  }

  private async claim(port: number): Promise<number> {
    // 控えてから確かめる。逆にすると、確かめている間に別の実行が同じポートを取れる
    const taken = this.reserved.has(port);
    if (!taken) this.reserved.add(port);
    if (taken || !(await this.isFree(port))) {
      if (!taken) this.reserved.delete(port);
      throw new ConflictError({
        ja: `このアプリは ${port} 番ポートでしか起動できませんが、使用中です。使っているプロセスか、ほかの実行が終わってからやり直してください`,
        en: `This app only runs on port ${port}, which is in use. Try again after the process or the other run that uses it has finished`,
      });
    }
    return port;
  }

  private async findFree(): Promise<number> {
    for (let port = FIRST_PORT; port <= LAST_PORT; port += 1) {
      if (this.reserved.has(port)) continue;
      this.reserved.add(port);
      // eslint-disable-next-line no-await-in-loop -- 前から順に確かめる
      if (await this.isFree(port)) return port;
      this.reserved.delete(port);
    }
    throw new ConflictError({
      ja: "対象アプリに使う空きポートがありません",
      en: "There is no free port for the app",
    });
  }
}

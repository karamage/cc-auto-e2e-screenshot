import { type ProcessHost, ProcessRunner } from "../exec.ts";
import { join } from "./tjs-node/path.ts";
import type { Runtime } from "./types.ts";

const tjsProcessHost: ProcessHost = {
  async spawn(cmd, { cwd, stdin, env }) {
    // txiki.js 26.6 の tjs.spawn は、stdin のパイプに書くと書き終わらずに止まる（saghul/txiki.js#1027）。
    // 一時ファイルに書いて、sh のリダイレクトで渡す。exec するので pid は変わらない
    let argv = cmd;
    let dir: string | null = null;
    if (stdin !== undefined) {
      dir = await tjs.makeTempDir(join(tjs.tmpDir, "cc-auto-e2e-stdin-XXXXXX"));
      const file = join(dir, "stdin");
      await tjs.writeFile(file, stdin, { mode: 0o600 });
      argv = ["/bin/sh", "-c", 'exec "$@" < "$0"', file, ...cmd];
    }
    const cleanup = async (): Promise<void> => {
      if (dir !== null) await tjs.remove(dir);
    };
    let proc: tjs.Process;
    try {
      proc = tjs.spawn(argv, { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    } catch (error) {
      await cleanup();
      throw error;
    }
    return {
      pid: proc.pid,
      stdout: proc.stdout as ReadableStream<Uint8Array>,
      stderr: proc.stderr as ReadableStream<Uint8Array>,
      // シグナルで止められたときの exit_status は 0 なので、失敗として 1 を返す
      exited: proc.wait().then((s) => (s.term_signal === null ? s.exit_status : 1)),
      cleanup,
    };
  },
  kill: (pid, signal) => tjs.kill(pid, signal),
};

export function tjsRuntime(): Runtime {
  return {
    runner: new ProcessRunner(tjsProcessHost),
    staticFiles: {
      async read(path) {
        try {
          return await tjs.readFile(path);
        } catch {
          return null;
        }
      },
      async isDirectory(path) {
        try {
          return (await tjs.stat(path)).isDirectory;
        } catch {
          return false;
        }
      },
    },
    // tjs.serve は使用中のポートでも失敗しない（SO_REUSEPORT で重ねて待ち受ける）ので、
    // 先に繋いでみて、繋がったら使用中とみなす
    async isPortFree(port) {
      try {
        (await tjs.connect("tcp", "127.0.0.1", port)).close();
        return false;
      } catch {
        return true;
      }
    },
    serve(port, fetch) {
      // tjs は 2 つ目の引数に接続の情報を渡す。Hono が環境変数と取り違えないよう、request だけを渡す
      const server = tjs.serve({ port, listenIp: "127.0.0.1", fetch: (request) => fetch(request) });
      return { port: server.port, stop: () => server.close() };
    },
  };
}

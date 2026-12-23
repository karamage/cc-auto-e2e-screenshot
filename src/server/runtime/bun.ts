import { stat } from "node:fs/promises";
import { type ProcessHost, ProcessRunner } from "../exec.ts";
import type { Runtime, StaticFiles } from "./types.ts";

export const bunStaticFiles: StaticFiles = {
  async read(path) {
    const file = Bun.file(path);
    return (await file.exists()) ? new Uint8Array(await file.arrayBuffer()) : null;
  },
  async isDirectory(path) {
    try {
      return (await stat(path)).isDirectory();
    } catch {
      return false;
    }
  },
};

export const bunProcessHost: ProcessHost = {
  async spawn(cmd, { cwd, stdin, env }) {
    const proc = Bun.spawn(cmd, {
      cwd,
      env,
      stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin),
      stdout: "pipe",
      stderr: "pipe",
    });
    return {
      pid: proc.pid,
      stdout: proc.stdout,
      stderr: proc.stderr,
      exited: proc.exited,
      cleanup: async () => {},
    };
  },
  kill: (pid, signal) => void process.kill(pid, signal),
};

export function bunRuntime(): Runtime {
  return {
    runner: new ProcessRunner(bunProcessHost),
    staticFiles: bunStaticFiles,
    async isPortFree(port) {
      try {
        const server = Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response("") });
        await server.stop(true);
        return true;
      } catch {
        return false;
      }
    },
    serve(port, fetch) {
      const server = Bun.serve({ hostname: "127.0.0.1", port, fetch, idleTimeout: 120 });
      return { port: server.port ?? port, stop: () => server.stop(true) };
    },
  };
}

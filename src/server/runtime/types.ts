import type { CommandRunner } from "../exec.ts";

export interface StaticFiles {
  /** ファイルの中身。無ければ null */
  read(path: string): Promise<Uint8Array<ArrayBuffer> | null>;
  isDirectory(path: string): Promise<boolean>;
}

export interface HttpServer {
  readonly port: number;
  stop(): Promise<void>;
}

/**
 * サーバを動かすランタイムごとに違う部分。
 * 開発とテストは Bun で、配布するアプリは txiki.js（小さな JS ランタイム）で動かす
 */
export interface Runtime {
  runner: CommandRunner;
  staticFiles: StaticFiles;
  isPortFree(port: number): Promise<boolean>;
  /** 127.0.0.1 で待ち受ける。port が 0 なら空いているポートを OS に選ばせる */
  serve(port: number, fetch: (request: Request) => Response | Promise<Response>): HttpServer;
}

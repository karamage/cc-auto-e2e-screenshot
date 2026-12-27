import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_LANG, isLang, type Lang } from "../shared/i18n.ts";
import { parseUiPrefs } from "../shared/ui.ts";
import { createApp } from "./app.ts";
import { ENV_LANG, parseCliArgs, type RunOptions, usage } from "./cli.ts";
import { Playwright } from "./e2e/playwright.ts";
import { loginShellPath } from "./env.ts";
import { AppError } from "./errors.ts";
import { PRIVATE_ENV } from "./exec.ts";
import { findAvailablePort, runPreflight } from "./preflight.ts";
import { PortPool } from "./runs/ports.ts";
import { RunService } from "./runs/service.ts";
import type { Runtime } from "./runtime/types.ts";
import { dataDir, readOrNull, writeAtomic } from "./store/files.ts";
import { RepoStore } from "./store/repos.ts";
import { RunStore } from "./store/runs.ts";
import { OsSystemActions } from "./system.ts";

const DEFAULT_PORT = 4721;

/** デスクトップアプリがこの行を読んで、画面を開く URL を知る */
const READY_PREFIX = "CC_AUTO_E2E_READY ";

/** 開発時の画面の置き場所。デスクトップアプリは --client-dir で渡す */
const DEV_CLIENT_DIR = decodeURIComponent(new URL("../../dist/client", import.meta.url).pathname);

async function main(runtime: Runtime, options: RunOptions, lang: Lang): Promise<void> {
  const say = (ja: string, en: string): string => (lang === "ja" ? ja : en);
  const { runner } = runtime;

  // Finder から起動するとログインシェルの PATH が無く、gh も claude も node も見つからない
  process.env.PATH = await loginShellPath(runner);

  const problems = await runPreflight(runner, lang);
  if (problems.length > 0) {
    console.error(say("起動できませんでした:\n", "Could not start:\n"));
    for (const message of problems) console.error(`  - ${message}`);
    process.exit(1);
  }

  const home = dataDir();
  await mkdir(home, { recursive: true });
  const repos = new RepoStore(join(home, "repos.json"));
  const runs = new RunStore(join(home, "runs"));
  await repos.load();
  await runs.load();

  const system = new OsSystemActions(runner);
  const playwright = new Playwright(home);
  const ports = new PortPool((port) => runtime.isPortFree(port));
  const service = new RunService({ runner, home, repos, runs, playwright, ports, system });
  const langFile = join(home, "lang");
  const uiFile = join(home, "ui.json");

  const app = createApp({
    ...{ runner, home, repos, runs, service, playwright, system },
    lang: { load: () => readOrNull(langFile), save: (value) => writeAtomic(langFile, value) },
    ui: {
      load: async () => {
        try {
          return parseUiPrefs(JSON.parse((await readOrNull(uiFile)) ?? "null"));
        } catch {
          return parseUiPrefs(null);
        }
      },
      save: (prefs) => writeAtomic(uiFile, `${JSON.stringify(prefs, null, 2)}\n`),
    },
    clientDir: options.clientDir ?? DEV_CLIENT_DIR,
    staticFiles: runtime.staticFiles,
    token: process.env[PRIVATE_ENV] ?? null,
  });

  const port =
    options.port === 0
      ? 0
      : await findAvailablePort(options.port ?? DEFAULT_PORT, (p) => runtime.isPortFree(p));
  const server = runtime.serve(port, (request) => app.fetch(request));
  const url = `http://127.0.0.1:${server.port}`;

  let stopping = false;
  const shutdown = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    try {
      await service.shutdown();
      await server.stop();
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  if (options.desktop) {
    console.log(`${READY_PREFIX}${url}`);
    return;
  }
  console.log(
    say(
      `cc-auto-e2e-screenshot を起動しました: ${url}`,
      `cc-auto-e2e-screenshot is running: ${url}`,
    ),
  );
  await system.openUrl(url);
}

/** サーバの入口。Bun なら index.ts、txiki.js なら index.tjs.ts から、そのランタイムを渡して呼ぶ */
export async function start(runtime: Runtime): Promise<void> {
  const envLang = process.env[ENV_LANG];
  const defaultLang: Lang = isLang(envLang) ? envLang : DEFAULT_LANG;
  const options = parseCliArgs(process.argv.slice(2), defaultLang);
  if (options.kind === "help") {
    console.log(usage(options.lang ?? defaultLang));
    process.exit(0);
  }
  if (options.kind === "error") {
    console.error(`${options.message}\n\n${usage(defaultLang)}`);
    process.exit(1);
  }

  const lang = options.lang ?? defaultLang;
  try {
    await main(runtime, options, lang);
  } catch (error) {
    // ここまで来る失敗はすべて起動時のもの。スタックトレースではなく対処法を出す
    const failed = lang === "ja" ? "起動できませんでした" : "Could not start";
    if (error instanceof AppError) {
      console.error(`${failed}: ${error.localized(lang)}`);
      if (error.detail !== undefined) console.error(`\n${error.detail}`);
    } else {
      console.error(`${failed}:`);
      console.error(error);
    }
    process.exit(1);
  }
}

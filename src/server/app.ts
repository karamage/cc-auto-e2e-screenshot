import { homedir } from "node:os";
import { join } from "node:path";
import { type Context, Hono } from "hono";
import { serveStatic } from "hono/serve-static";
import { isLang, type Lang } from "../shared/i18n.ts";
import {
  fullName,
  type PullDetailResponse,
  type RepoRef,
  RUN_KINDS,
  type RunKind,
  type RunLogResponse,
  type StartRunInput,
} from "../shared/types.ts";
import { parseUiPrefs, type UiPrefs } from "../shared/ui.ts";
import { readSuite } from "./e2e/files.ts";
import type { Playwright } from "./e2e/playwright.ts";
import { AppError, ConflictError, NotFoundError, ValidationError } from "./errors.ts";
import type { CommandRunner } from "./exec.ts";
import { GitWorkspace, inspectClone, parseRepoInput } from "./git/git.ts";
import { GitHubClient, PULL_LIMIT } from "./github/client.ts";
import { requestLang } from "./lang.ts";
import { parseSettings } from "./repo-settings.ts";
import type { RunService } from "./runs/service.ts";
import type { StaticFiles } from "./runtime/types.ts";
import type { RepoStore } from "./store/repos.ts";
import { type RunStore, toSummary } from "./store/runs.ts";
import type { SystemActions } from "./system.ts";
import { obj, str } from "./validate.ts";

export interface AppDeps {
  runner: CommandRunner;
  home: string;
  repos: RepoStore;
  runs: RunStore;
  service: RunService;
  playwright: Playwright;
  system: SystemActions;
  /** 画面で選んだ言語。選んでいなければ null */
  lang: { load(): Promise<string | null>; save(lang: Lang): Promise<void> };
  /** テーマや枠の幅など、画面の見た目の好み */
  ui: { load(): Promise<UiPrefs>; save(prefs: UiPrefs): Promise<void> };
  clientDir: string;
  staticFiles: StaticFiles;
  /**
   * API を呼ぶのに要る合言葉。localhost で待ち受けるので、ほかのアプリから API を叩かせない。
   * null なら確かめない（画面を Vite で動かす開発時）
   */
  token: string | null;
}

/** 合言葉を載せるヘッダ */
export const TOKEN_HEADER = "x-cc-auto-e2e-token";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

function isLocal(url: string): boolean {
  try {
    return LOCAL_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** 開いてよい外部の URL。file: やカスタムスキームでアプリを起動させない */
export function isOpenableUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    return ["https:", "http:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function repoParam(c: Context): RepoRef {
  return { owner: c.req.param("owner") ?? "", name: c.req.param("name") ?? "" };
}

function numberParam(c: Context): number {
  const text = c.req.param("number") ?? "";
  if (!/^[1-9]\d{0,9}$/.test(text)) {
    throw new ValidationError({ ja: "PR の番号が正しくありません", en: "Invalid PR number" });
  }
  return Number(text);
}

async function jsonBody(c: Context): Promise<Record<string, unknown>> {
  return obj(await c.req.json().catch(() => null), "body");
}

const REPO = "/api/repos/:owner/:name";
const PULL = `${REPO}/pulls/:number`;

export function createApp(deps: AppDeps): Hono {
  const { repos, runs, service, runner } = deps;
  const github = new GitHubClient(runner);
  const git = new GitWorkspace(runner, deps.home);
  const app = new Hono();

  app.onError((error, c) => {
    const lang = requestLang(c);
    if (error instanceof AppError) {
      return c.json({ message: error.localized(lang), detail: error.detail ?? null }, error.status);
    }
    console.error(error);
    const message =
      lang === "ja" ? "予期しないエラーが発生しました" : "An unexpected error occurred";
    return c.json({ message, detail: error.message }, 500);
  });

  // 開いた Web ページから、この API を通してコマンドを動かさせない。
  // Host の確認は、外のドメインを 127.0.0.1 に向ける DNS リバインディングを防ぐ
  app.use("/api/*", async (c, next) => {
    const host = c.req.header("host") ?? "";
    const origins = (c.req.header("origin") ?? "").split(",").map((o) => o.trim());
    const local = isLocal(`http://${host}`) && origins.every((o) => o === "" || isLocal(o));
    if (!local || (deps.token !== null && c.req.header(TOKEN_HEADER) !== deps.token)) {
      return c.json({ message: "Forbidden", detail: null }, 403);
    }
    await next();
  });

  app.get("/api/repos", (c) => c.json(repos.list()));

  app.post("/api/repos", async (c) => {
    const input = parseRepoInput(str((await jsonBody(c)).input, "input"), homedir());
    const ref = input.kind === "path" ? await inspectClone(runner, input.path) : input.repo;
    const { owner, name, defaultBranch } = await github.viewRepo(ref);
    const clonePath = input.kind === "path" ? input.path : null;
    return c.json(await repos.add({ owner, name }, clonePath, defaultBranch), 201);
  });

  // 送られた項目だけを変える。画面を開いている間に claude が調べた起動のしかたを、古い値で消さない
  app.put(`${REPO}/settings`, async (c) => {
    const repo = repos.get(repoParam(c));
    const settings = parseSettings({ ...repo.settings, ...(await jsonBody(c)) });
    return c.json(await repos.update(repo, settings));
  });

  // 登録だけを消す。clone と実行の記録は残す
  app.delete(REPO, async (c) => {
    const repo = repos.get(repoParam(c));
    if (service.hasActive(repo)) {
      throw new ConflictError({
        ja: "実行中の PR があります。終わってから登録を消してください",
        en: "A PR of this repository is running. Remove it after the run has finished",
      });
    }
    await git.prune(repo, () => false);
    await repos.remove(repo);
    return c.body(null, 204);
  });

  app.get(`${REPO}/pulls`, async (c) => {
    const repo = repos.get(repoParam(c));
    const pulls = await github.listPulls(repo);
    if (pulls.length < PULL_LIMIT) {
      const open = new Set(pulls.map((pull) => pull.number));
      const keep = (n: number): boolean => open.has(n) || service.hasActive(repo, n);
      // 一覧を待たせない。片付けに失敗しても、次に一覧を開いたときにやり直す
      void git.prune(repo, keep).catch((error: unknown) => console.error(error));
    }
    return c.json(pulls);
  });

  app.get(PULL, async (c) => {
    const repo = repos.get(repoParam(c));
    const prNumber = numberParam(c);
    return c.json({
      runs: runs.list({ repo: fullName(repo), prNumber }).map(toSummary),
      tests: await readSuite(deps.playwright.testDir(repo, prNumber)),
    } satisfies PullDetailResponse);
  });

  app.post(`${PULL}/runs`, async (c) => {
    const body = await jsonBody(c);
    if (!RUN_KINDS.includes(body.kind as RunKind)) {
      throw new ValidationError({ ja: "実行の種類が正しくありません", en: "Invalid run kind" });
    }
    const input: StartRunInput = {
      kind: body.kind as RunKind,
      instruction: str(body.instruction ?? "", "instruction"),
      fresh: body.fresh === true,
      post: body.post === true,
      allowFork: body.allowFork === true,
    };
    return c.json(await service.start(repoParam(c), numberParam(c), input, requestLang(c)), 201);
  });

  app.get("/api/runs", (c) => c.json(runs.list().map(toSummary)));

  app.get("/api/runs/:id", (c) => c.json(runs.get(c.req.param("id"))));

  // 途中から読めるよう、after より後ろだけを返す
  app.get("/api/runs/:id/log", async (c) => {
    const after = Number(c.req.query("after") ?? 0) || 0;
    const entries = await runs.readLog(c.req.param("id"), after);
    return c.json({ entries } satisfies RunLogResponse);
  });

  app.delete("/api/runs/:id", async (c) => {
    await service.remove(c.req.param("id"));
    return c.body(null, 204);
  });

  app.post("/api/runs/:id/rerun", async (c) =>
    c.json(await service.rerun(c.req.param("id"), requestLang(c)), 201),
  );

  app.post("/api/runs/:id/fix", async (c) =>
    c.json(await service.fix(c.req.param("id"), requestLang(c)), 201),
  );

  app.post("/api/runs/:id/cancel", (c) => {
    service.cancel(c.req.param("id"));
    return c.body(null, 204);
  });

  app.post("/api/runs/:id/post", async (c) => c.json(await service.post(c.req.param("id"))));

  // 実行の記録にある名前のファイルだけを返し、ほかのファイルは読ませない
  app.get("/api/runs/:id/screenshots/:file", async (c) => {
    const run = runs.get(c.req.param("id"));
    const file = c.req.param("file");
    const found = run.shots.some((shot) => shot.file === file)
      ? await deps.staticFiles.read(join(runs.dir(run.id), "screenshots", file))
      : null;
    if (found === null) {
      throw new NotFoundError({
        ja: "スクリーンショットが見つかりません",
        en: "The screenshot was not found",
      });
    }
    return c.body(found, 200, { "content-type": "image/png", "cache-control": "no-store" });
  });

  app.get("/api/lang", async (c) => c.json({ lang: await deps.lang.load() }));

  app.put("/api/lang", async (c) => {
    const { lang } = await jsonBody(c);
    if (!isLang(lang))
      throw new ValidationError({ ja: "言語が正しくありません", en: "Invalid language" });
    await deps.lang.save(lang);
    return c.body(null, 204);
  });

  app.get("/api/ui", async (c) => c.json(await deps.ui.load()));

  app.put("/api/ui", async (c) => {
    await deps.ui.save(parseUiPrefs(await jsonBody(c)));
    return c.body(null, 204);
  });

  // webview は新しいウィンドウを開けないので、外へのリンクは OS のブラウザに頼む
  app.post("/api/system/open", async (c) => {
    const { url } = await jsonBody(c);
    if (!isOpenableUrl(url))
      throw new ValidationError({ ja: "URL が正しくありません", en: "Invalid URL" });
    await deps.system.openUrl(url);
    return c.body(null, 204);
  });

  app.all("/api/*", () => {
    throw new NotFoundError("Not found");
  });

  // API 以外はビルド済みの画面を返す
  const files = {
    getContent: (path: string) => deps.staticFiles.read(path),
    isDir: (path: string) => deps.staticFiles.isDirectory(path),
    join,
  };
  app.use("/*", serveStatic({ ...files, root: deps.clientDir }));
  app.get("/*", serveStatic({ ...files, root: deps.clientDir, path: "index.html" }));

  return app;
}

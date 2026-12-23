import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  isActive,
  type RepoSettings,
  type Run,
  type StartRunInput,
  type TestPlan,
} from "../../shared/types.ts";
import { readSuite } from "../e2e/files.ts";
import { Playwright, PLAYWRIGHT_VERSION } from "../e2e/playwright.ts";
import { FakeCommandRunner, type RunOptions } from "../exec.ts";
import { RepoStore } from "../store/repos.ts";
import { RunStore } from "../store/runs.ts";
import { PortPool } from "./ports.ts";
import { RunService } from "./service.ts";

/* eslint-disable no-await-in-loop -- 状態が変わるのを待つ */

/** gh、git、claude、Playwright を偽物にして、受け付けから PR に貼るまでを通しで確かめる */

const HEAD = "a".repeat(40);
const repo = { owner: "acme", name: "demo" };
const launch = {
  setup: "npm ci",
  server: {
    ...{ command: "npm run dev", scheme: "http" as const, host: "localhost", readyPath: "/" },
    ...{ port: null, env: {}, copyFiles: [] },
  },
};
const plan: TestPlan = {
  shots: [
    {
      ...{ id: "list", title: "一覧", path: "/", specFile: "list.spec.ts" },
      ...{ steps: ["開く"], checks: ["一覧が出ている"], data: "" },
    },
  ],
  ...{ notes: "", skipReason: "", suspectedBug: "" },
};

let home: string;
let runs: RunStore;
let repos: RepoStore;
let service: RunService;
let runner: FakeCommandRunner;
/** claude が返す JSON。前から順に使う */
let answers: (object | ((cwd: string) => Promise<object>))[];
/** Playwright の 1 回ごとの結果。前から順に使う */
let results: ("pass" | "fail" | "no-server")[];
let pull: Record<string, unknown>;
let worktreeStatus: string;

async function claude(_cmd: string[], opts: RunOptions) {
  const next = answers.shift();
  if (next === undefined) throw new Error("claude was called more often than expected");
  const answer = typeof next === "function" ? await next(opts.cwd ?? "") : next;
  return {
    stdout: JSON.stringify({ type: "result", result: JSON.stringify(answer), total_cost_usd: 1 }),
  };
}

/** spec を書いてから plan を返す claude */
function writes(value: object, content = "test") {
  return async (cwd: string) => {
    await writeFile(join(cwd, "list.spec.ts"), content);
    return value;
  };
}

async function playwright(cmd: string[], opts: RunOptions) {
  const result = results.shift();
  const config = await readFile(cmd.at(-1) as string, "utf8");
  const report = JSON.parse(/outputFile: (".*?") }/.exec(config)?.[1] ?? "") as string;
  const title = { file: "list.spec.ts", title: "一覧" };
  const failure = { errors: [{ message: "not visible" }], attachments: [] };
  opts.onStdout?.('@@cc-auto-e2e {"type":"begin","tests":[{"id":"1","title":"一覧"}]}\n');
  opts.onStdout?.("[WebServer] ready\n");
  opts.onStdout?.(`@@cc-auto-e2e {"type":"end","id":"1","passed":${result === "pass"},"ms":5}\n`);
  if (result === "pass") {
    await writeFile(join(opts.env?.E2E_SCREENSHOT_DIR ?? "", "list__default.png"), "png");
  }
  await writeFile(
    report,
    JSON.stringify({
      suites:
        result === "no-server"
          ? []
          : [{ specs: [{ ...title, ok: result === "pass", tests: [{ results: [failure] }] }] }],
      errors: result === "no-server" ? [{ message: "Process from config.webServer exited" }] : [],
    }),
  );
  return { exitCode: result === "pass" ? 0 : 1 };
}

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "cc-auto-e2e-"));
  await mkdir(join(home, "playwright"));
  await writeFile(join(home, "playwright", "installed"), PLAYWRIGHT_VERSION);
  await mkdir(join(home, "repos", "acme__demo"), { recursive: true });
  answers = [];
  results = [];
  worktreeStatus = "";
  pull = {
    ...{
      number: 1,
      title: "T",
      author: { login: "a" },
      url: "https://github.com/acme/demo/pull/1",
    },
    ...{ headRefName: "h", baseRefName: "main", headRefOid: HEAD, isDraft: false },
    ...{ isCrossRepository: false, updatedAt: "2026-01-01T00:00:00Z", state: "OPEN", body: "本文" },
  };
  const clone = join(home, "repos", "acme__demo");
  const dir = join(home, "worktrees", "acme__demo", "pr-1");
  const git = "-c core.hooksPath=/dev/null -c core.quotepath=off";
  runner = new FakeCommandRunner({
    "gh pr view": () => ({ stdout: JSON.stringify(pull) }),
    "gh pr edit": {},
    [`git -C ${clone} ${git}`]: async (cmd) => {
      if (cmd.includes("add")) await mkdir(dir, { recursive: true });
      return {};
    },
    [`git -C ${dir} ${git}`]: {},
    [`git -C ${dir} ${git} rev-parse HEAD`]: { stdout: `${HEAD}\n` },
    [`git -C ${dir} ${git} status --porcelain`]: () => ({ stdout: worktreeStatus }),
    [`git -C ${dir} merge-base`]: {},
    "sh -c npm ci": {},
    claude,
    node: playwright,
  });
  repos = new RepoStore(join(home, "repos.json"));
  runs = new RunStore(join(home, "runs"), 0);
  await repos.add(repo, null, "main");
  service = new RunService({
    ...{ runner, home, repos, runs, playwright: new Playwright(home) },
    ports: new PortPool(() => Promise.resolve(true)),
    system: { openUrl: async () => {}, notify: async () => {} },
  });
});

afterEach(async () => {
  await service.shutdown();
  await rm(home, { recursive: true, force: true });
});

async function configure(settings: Partial<RepoSettings> = {}): Promise<void> {
  const base = repos.get(repo).settings;
  await repos.update(repo, { ...base, launch, reviewTests: false, ...settings });
}

const input: StartRunInput = {
  ...{ kind: "all", instruction: "", fresh: false, post: true, allowFork: false },
};

async function finish(patch: Partial<StartRunInput> = {}): Promise<Run> {
  const start = { ...input, ...patch };
  const run = await service.start(repo, 1, start, "ja");
  while (isActive(run.status)) await Bun.sleep(2);
  return run;
}

const posted = (): boolean => runner.lines.some((line) => line.startsWith("gh pr edit"));

test("起動方法を調べ、テストを書き、見直し、撮って、PR の本文に貼る", async () => {
  answers = [launch, writes(plan), { ...plan, changes: "" }];
  results = ["pass"];
  const run = await finish();
  expect(run.message).toBeNull();
  expect(run.status).toBe("succeeded");
  expect(run.steps.map((r) => r.step)).toEqual(run.planned);
  expect(run.planned).toEqual(["prepare", "launch", "write", "review", "setup", "test", "post"]);
  expect(run.steps.every((r) => r.finishedAt !== null)).toBe(true);
  expect(run.activity).toBeNull();
  expect(run.costUsd).toBe(3);
  expect(repos.get(repo).settings.launch).toEqual(launch);
  const edit = runner.calls.find((call) => call.cmd.slice(0, 3).join(" ") === "gh pr edit");
  expect(edit?.cmd).toContain("./screenshots/list__default.png");
  const body = await readFile(join(edit?.opts.cwd ?? "", "pr-body.md"), "utf8");
  expect(body).toStartWith("本文\n");
  expect(body).toContain("](./screenshots/list__default.png)");
});

test("PR が前の実行から変わっていなければ、claude を呼ばずに同じテストを流す", async () => {
  await configure();
  answers = [writes(plan)];
  results = ["pass", "pass"];
  await finish();
  expect((await finish()).status).toBe("succeeded");
  // 指示があれば直す
  answers = [writes(plan, "revised")];
  results = ["pass"];
  await finish({ instruction: "エラーも撮る" });
  const prompts = runner.calls.filter((c) => c.cmd[0] === "claude").map((c) => c.opts.stdin);
  expect(prompts).toHaveLength(2);
  expect(prompts[1]).toContain("エラーも撮る");
});

test("画面に影響しない PR は、理由を残して撮らずに終える", async () => {
  await configure();
  answers = [{ shots: [], skipReason: "README だけの変更" }];
  const run = await finish();
  expect([run.status, run.message]).toEqual(["skipped", "README だけの変更"]);
  expect(posted()).toBe(false);
});

test("テストの不備なら、claude に直させて流し直す", async () => {
  await configure();
  answers = [writes(plan), writes({ cause: "test", reason: "セレクタの誤り" }, "fixed")];
  results = ["fail", "pass"];
  const run = await finish();
  expect(run.status).toBe("succeeded");
  expect(run.rounds.map((r) => r.judgement?.cause ?? null)).toEqual(["test", null]);
});

test("PR の不具合と判定したら、貼らずに人に知らせる", async () => {
  await configure();
  answers = [writes(plan), { cause: "product", reason: "落ちる", evidence: "src/a.ts:1" }];
  results = ["fail"];
  const run = await finish();
  expect(run.status).toBe("needs_attention");
  expect(run.detail).toContain("src/a.ts:1");
  expect(posted()).toBe(false);
});

test("claude が PR の不具合に気づいたら、撮るところで止め、人が確かめてから貼れる", async () => {
  await configure();
  answers = [writes({ ...plan, suspectedBug: "src/a.ts:3 の綴りが違う" })];
  results = ["pass"];
  const run = await finish();
  expect([run.status, run.detail]).toEqual(["needs_attention", "src/a.ts:3 の綴りが違う"]);
  expect(posted()).toBe(false);
  await service.post(run.id);
  expect(run.status).toBe("succeeded");
  expect(posted()).toBe(true);
});

test("テストの不備と言いながら直していなければ、流し直さない", async () => {
  await configure();
  answers = [writes(plan), { cause: "test", reason: "不明" }];
  results = ["fail"];
  expect((await finish()).status).toBe("needs_attention");
});

test("2 回直しても通らなければ、人に知らせる", async () => {
  await configure();
  const fix = (n: number) => writes({ cause: "test", reason: "x" }, `fix ${n}`);
  answers = [writes(plan), fix(1), fix(2)];
  results = ["fail", "fail", "fail"];
  const run = await finish();
  expect(run.status).toBe("needs_attention");
  expect(run.rounds).toHaveLength(3);
});

test("アプリが起動しなければ、起動方法を調べ直す。人が決めた起動方法は変えない", async () => {
  const other = { ...launch, server: { ...launch.server, command: "npm start" } };
  await configure();
  answers = [writes(plan), other];
  results = ["no-server", "pass"];
  expect((await finish()).status).toBe("succeeded");
  expect(repos.get(repo).settings.launch?.server.command).toBe("npm start");

  await configure({ launchSource: "manual" });
  results = ["no-server"];
  const run = await finish();
  expect([run.status, run.message]).toEqual(["failed", "対象アプリを起動できませんでした"]);
});

test("claude が PR の worktree を変えたら止める", async () => {
  await configure();
  answers = [
    async (cwd) => {
      worktreeStatus = " M src/a.ts";
      return await writes(plan)(cwd);
    },
  ];
  const run = await finish();
  expect(run.status).toBe("failed");
  expect(run.message).toContain("worktree を変更しました");
});

test("撮っている間に push されたら、古い画像を貼らない", async () => {
  await configure();
  answers = [
    async (cwd) => {
      pull.headRefOid = "b".repeat(40);
      return await writes(plan)(cwd);
    },
  ];
  results = ["pass"];
  const run = await finish();
  expect(run.status).toBe("failed");
  expect(run.message).toContain("push されました");
  expect(posted()).toBe(false);
});

test("fork の PR は、確かめたと伝えるまで実行しない", async () => {
  pull.isCrossRepository = true;
  await expect(finish()).rejects.toThrow("fork");
  expect(runs.list()).toHaveLength(0);
});

test("実行中の PR は二重に実行せず、中止すると止まる", async () => {
  await configure();
  answers = [
    async () => {
      await Bun.sleep(30);
      return plan;
    },
  ];
  const run = await service.start(repo, 1, input, "ja");
  await expect(service.start(repo, 1, input, "ja")).rejects.toThrow("実行中");
  while (!runner.lines.some((line) => line.startsWith("claude"))) await Bun.sleep(1);
  service.cancel(run.id);
  while (isActive(run.status)) await Bun.sleep(2);
  expect(run.status).toBe("canceled");
});

test("前のプロセスで動いていた実行は、読み込んだときに失敗にする", async () => {
  const run = await runs.create({
    ...{ kind: "all", planned: [], repo: "acme/demo", prNumber: 1, prTitle: "T", lang: "ja" },
    ...{ instruction: "", fresh: false },
  });
  runs.update(run, { status: "running" });
  await runs.flush();
  const reloaded = new RunStore(join(home, "runs"), 0);
  await reloaded.load();
  expect(reloaded.get(run.id).status).toBe("failed");
  await reloaded.flush();
});

const testDir = (): string => join(home, "playwright", "tests", "acme__demo", "pr-1");

test("作成だけを行うと、アプリを起動せずに終わり、何をするテストかを読める", async () => {
  await configure();
  answers = [writes(plan, 'test("一覧", () => {})')];
  const run = await finish({ kind: "write" });
  expect(run.status).toBe("succeeded");
  expect(run.steps.map((r) => r.step)).toEqual(["prepare", "launch", "write"]);
  expect(runner.lines).not.toContain("sh -c npm ci");
  const suite = await readSuite(testDir());
  expect(suite?.plan.shots[0]?.checks).toEqual(["一覧が出ている"]);
  expect(suite?.headSha).toBe(HEAD);
  expect(suite?.files.map((f) => f.path)).toEqual(["list.spec.ts"]);
});

test("実行だけを行うと、claude を呼ばずに、書いてあるテストを流して撮る。貼るのは人が確かめてから", async () => {
  await configure();
  await expect(finish({ kind: "test" })).rejects.toThrow("先にテストを作ってください");
  answers = [writes(plan)];
  await finish({ kind: "write" });
  results = ["pass"];
  const run = await finish({ kind: "test", post: false });
  expect(run.status).toBe("succeeded");
  expect(run.steps.map((r) => r.step)).toEqual(["prepare", "launch", "setup", "test"]);
  expect(run.progress?.tests).toEqual([{ id: "1", title: "一覧", status: "passed", ms: 5 }]);
  expect([posted(), run.postedAt]).toEqual([false, null]);
  await service.post(run.id);
  expect(posted()).toBe(true);
  expect(run.postedAt).not.toBeNull();
});

test("続けて貼るよう頼んだ実行は、もう一度行うときも続けて貼る", async () => {
  await configure();
  answers = [writes(plan)];
  await finish({ kind: "write" });
  for (const post of [true, false]) {
    results = ["pass", "pass"];
    const first = await finish({ kind: "test", post });
    const again = await service.rerun(first.id, "ja");
    while (isActive(again.status)) await Bun.sleep(2);
    expect([first.postedAt !== null, again.postedAt !== null]).toEqual([post, post]);
  }
});

test("作り直しに失敗したら、前のテストに戻す", async () => {
  await configure();
  answers = [writes(plan, "good")];
  await finish({ kind: "write" });
  answers = [
    async (cwd) => {
      await writeFile(join(cwd, "half.spec.ts"), "half");
      worktreeStatus = " M src/a.ts";
      return plan;
    },
  ];
  expect((await finish({ kind: "write", fresh: true })).status).toBe("failed");
  const suite = await readSuite(testDir());
  expect(suite?.files).toEqual([{ path: "list.spec.ts", content: "good" }]);
});

test("書き換えの途中でアプリが落ちても、前のテストを見せて、それを実行する", async () => {
  await configure();
  answers = [writes(plan, "good")];
  await finish({ kind: "write" });
  await rename(testDir(), `${testDir()}.before`);
  await mkdir(testDir());
  await writeFile(join(testDir(), "half.spec.ts"), "half");
  const good = [{ path: "list.spec.ts", content: "good" }];
  expect((await readSuite(testDir()))?.files).toEqual(good);
  results = ["pass"];
  expect((await finish({ kind: "test" })).status).toBe("succeeded");
  expect(await readdir(join(testDir(), ".."))).toEqual(["pr-1"]);
  expect((await readSuite(testDir()))?.files).toEqual(good);
});

test("ログは終わったあとも、途中からでも読める", async () => {
  await configure();
  answers = [writes(plan)];
  results = ["pass"];
  const run = await finish();
  await service.shutdown();
  const log = await runs.readLog(run.id, 0);
  expect(log.map((e) => e.seq)).toEqual(log.map((_, i) => i + 1));
  expect(log.find((e) => e.kind === "output" && e.text === "$ npm ci")).toBeDefined();
  expect(log.find((e) => e.text === "[WebServer] ready")?.kind).toBe("output");
  expect(log.some((e) => e.text.includes("@@cc-auto-e2e"))).toBe(false);
  expect(await runs.readLog(run.id, log.length - 1)).toHaveLength(1);
});

test("終わったジョブは消せて、同じ内容でもう一度行える", async () => {
  await configure();
  answers = [writes(plan)];
  const first = await finish({ kind: "write", instruction: "x" });
  await service.shutdown();
  answers = [writes(plan)];
  const again = await service.rerun(first.id, "ja");
  await expect(service.remove(again.id)).rejects.toThrow("先に止めてください");
  while (isActive(again.status)) await Bun.sleep(2);
  expect([again.kind, again.instruction]).toEqual(["write", "x"]);
  await service.remove(first.id);
  expect(runs.list().map((r) => r.id)).toEqual([again.id]);
});

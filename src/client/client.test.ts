import { expect, test } from "bun:test";
import type { LaunchConfig, LogEntry, PullRequest, Run, TestSuite } from "../shared/types.ts";
import { choices, matches, NO_FILTER, type PullFilter } from "./components/PullList.tsx";
import { nextAction } from "./flow.ts";
import { formatAgo, formatElapsed, formatEnv, parseEnv, splitLines } from "./format.ts";
import { highlight } from "./highlight.ts";
import { launchPatch } from "./pages/SettingsPage.tsx";
import { type Command, searchCommands } from "./palette.ts";
import { resolveTheme } from "./prefs.ts";
import { parseRoute } from "./route.ts";
import { testTitles } from "./spec.ts";
import { groupLog, splitTool, testResult } from "./transcript.ts";

test("URL の # から画面を決める", () => {
  const repo = { owner: "acme", name: "demo" };
  expect(parseRoute("")).toEqual({ page: "home" });
  expect(parseRoute("#/add")).toEqual({ page: "add" });
  expect(parseRoute("#/acme/demo")).toEqual({ page: "repo", repo });
  expect(parseRoute("#/acme/demo/settings")).toEqual({ page: "settings", repo });
  expect(parseRoute("#/acme/demo/12")).toEqual({ page: "pull", repo, prNumber: 12 });
  expect(parseRoute("#/acme/demo/0x1")).toEqual({ page: "repo", repo });
  expect(parseRoute("#/jobs")).toEqual({ page: "jobs" });
  expect(parseRoute("#/jobs/1798005756291")).toEqual({ page: "job", id: "1798005756291" });
  // add という名前の owner のリポジトリも開ける
  expect(parseRoute("#/add/demo").page).toBe("repo");
});

test("経過時間", () => {
  const from = "2026-01-01T00:00:00Z";
  expect(formatElapsed(from, "2026-01-01T00:02:05Z")).toBe("2:05");
  expect(formatElapsed(from, "2026-01-01T01:02:05Z")).toBe("1:02:05");
});

test("環境変数の欄は、値に = があっても往復できる", () => {
  const env = { A: "1=2", B: "" };
  expect(parseEnv(formatEnv(env))).toEqual({ env, invalid: null });
  expect(parseEnv("A=1\nbroken").invalid).toBe("broken");
  expect(splitLines(" a \n\nb")).toEqual(["a", "b"]);
});

function shows(filter: Partial<PullFilter>, patch: Partial<PullRequest> = {}): boolean {
  const pull = {
    ...{ number: 12, title: "Fix header", author: "alex", labels: ["ui", "bug"], isDraft: false },
    ...patch,
  } as PullRequest;
  return matches(pull, { ...NO_FILTER, ...filter });
}

test("PR は番号、タイトル、作成者で絞り込める", () => {
  expect(shows({})).toBe(true);
  expect(shows({ query: "header ALEX" })).toBe(true);
  expect(shows({ query: "#12" })).toBe(true);
  expect(shows({ query: "footer" })).toBe(false);
});

test("PR はラベル、作成者、下書きかどうかで絞り込める", () => {
  expect(shows({ label: "ui", author: "alex" })).toBe(true);
  expect(shows({ label: "u" })).toBe(false);
  expect(shows({ author: "al" })).toBe(false);
  // 条件はすべて満たす必要がある
  expect(shows({ label: "ui", author: "sam" })).toBe(false);
  expect(shows({ hideDrafts: true })).toBe(true);
  expect(shows({ hideDrafts: true }, { isDraft: true })).toBe(false);
  expect(shows({}, { isDraft: true })).toBe(true);
});

test("絞り込みの選択肢は重複を除いて並べ、選んだ値を残す", () => {
  expect(choices(["ui", "bug", "ui", ""], "")).toEqual(["bug", "ui"]);
  expect(choices(["ui"], "gone")).toEqual(["gone", "ui"]);
});

const launch: LaunchConfig = {
  setup: null,
  server: {
    ...{ command: "npm run dev", scheme: "http", host: "localhost", readyPath: "/" },
    ...{ port: null, env: {}, copyFiles: [] },
  },
};
const form = {
  ...{ setup: "", command: "npm run dev", scheme: "http" as const, host: "localhost" },
  ...{ readyPath: "/", port: "", env: "", copyFiles: "" },
};

test("起動方法は、触ったときだけ手動の設定として送る", () => {
  expect(launchPatch(form, launch)).toEqual({});
  expect(launchPatch({ ...form, port: "3000" }, launch)).toMatchObject({
    launchSource: "manual",
    launch: { setup: null, server: { port: 3000 } },
  });
  expect(launchPatch({ ...form, command: "" }, launch)).toEqual({
    launch: null,
    launchSource: "auto",
  });
  expect(() => launchPatch({ ...form, env: "X" }, launch)).toThrow("NAME=value");
});

test("spec からテストの名前だけを拾う", () => {
  const source = `
import { test } from "@playwright/test";
test.describe("一覧", () => {
  test.beforeEach("準備", async () => {});
  test("it's \\"ok\\"", async () => {});
  for (const v of ["a"]) test(\`list \${v}\`, async () => {});
});
latest("ちがう");`;
  expect(testTitles(source)).toEqual(['it\'s "ok"', "list ${v}"]);
});

test("新しさは、いちばん大きい単位だけで出す", () => {
  const now = Date.parse("2026-01-10T12:00:00Z");
  expect(formatAgo("2026-01-10T11:18:00Z", "ja", now)).toMatch(/^42\s?分前$/);
  expect(formatAgo("2026-01-10T08:59:00Z", "ja", now)).toMatch(/^3\s?時間前$/);
  expect(formatAgo("2026-01-05T08:59:00Z", "en", now)).toBe("5 days ago");
});

test("テストのコードに色を付けても、つなぐと元に戻る", () => {
  const source = 'import { a } from "b"; // メモ\nawait page.goto(`/x\n${id}`, { type: 12 });\n';
  const lines = highlight(source);
  expect(lines.map((line) => line.map((token) => token.text).join("")).join("\n")).toBe(source);
  const kinds = new Map(lines.flat().map((token) => [token.text, token.kind]));
  expect(kinds.get("import")).toBe("keyword");
  expect(kinds.get('"b"')).toBe("string");
  expect(kinds.get("// メモ")).toBe("comment");
  expect(kinds.get("goto")).toBe("call");
  expect(kinds.get("12")).toBe("number");
  // オブジェクトのキーは予約語にしない
  expect(kinds.get("type")).toBeUndefined();
});

test("ログは続けて出た同じ種類をまとめ、進行とコマンドは分ける", () => {
  const entries = (
    [
      ["note", "始めます"],
      ["note", "✓ 一覧 (1.2s)"],
      ["tool", "Read a.ts"],
      ["tool", "Grep x y"],
      ["output", "$ npm ci"],
      ["output", "done"],
      ["output", "$ npm run dev"],
    ] as const
  ).map(([kind, text], i): LogEntry => ({ seq: i + 1, at: "", kind, text }));
  expect(groupLog(entries).map((block) => [block.seq, block.lines])).toEqual([
    [1, ["始めます"]],
    [2, ["✓ 一覧 (1.2s)"]],
    [3, ["Read a.ts", "Grep x y"]],
    [5, ["$ npm ci", "done"]],
    [7, ["$ npm run dev"]],
  ]);
  expect(splitTool("Grep x y")).toEqual({ name: "Grep", target: "x y" });
  expect(testResult("✗ 一覧 (1.2s)")).toEqual({ passed: false, title: "一覧 (1.2s)" });
  expect(testResult("始めます")).toBeNull();
});

test("⌘K の検索は、すべての言葉を含むものだけを残し、見出しの順を保つ", () => {
  const command = (group: string, label: string, hint = ""): Command => ({
    ...{ id: label, group, icon: "jobs", label, hint },
    run: () => {},
  });
  const commands = [
    command("PR", "Fix the header", "#12 alex"),
    command("PR", "Header colors", "#13 sam"),
    command("ジョブ", "Run: Header colors"),
  ];
  const labels = (query: string): string[] =>
    searchCommands(commands, query).map(({ label }) => label);
  expect(labels("")).toHaveLength(3);
  expect(labels("header")).toEqual(["Header colors", "Fix the header", "Run: Header colors"]);
  expect(labels("header alex")).toEqual(["Fix the header"]);
  expect(labels("footer")).toEqual([]);
});

test("次にすることを 1 つだけ選ぶ", () => {
  const suite = (writtenAt: string, shots = 1): TestSuite =>
    ({ plan: { shots: Array.from({ length: shots }) }, writtenAt }) as TestSuite;
  const run = (patch: Partial<Run>): Run =>
    ({
      ...{ status: "succeeded", step: "test", finishedAt: "2026-01-02", postedAt: null },
      shots: [{}],
      ...patch,
    }) as Run;
  const tests = suite("2026-01-01");
  const base = { tests, outdated: false, latest: run({}), result: run({}) };
  expect(nextAction({ tests: null, outdated: false, latest: null, result: null })).toBe("write");
  expect(nextAction({ ...base, outdated: true })).toBe("write");
  expect(nextAction({ ...base, result: null })).toBe("run");
  // 撮ったあとでテストを直した
  expect(nextAction({ ...base, tests: suite("2026-01-03") })).toBe("run");
  expect(nextAction(base)).toBe("post");
  expect(nextAction({ ...base, result: run({ postedAt: "2026-01-02" }) })).toBeNull();
  expect(nextAction({ ...base, latest: run({ status: "failed" }) })).toBe("fix");
  expect(nextAction({ ...base, latest: run({ status: "needs_attention" }) })).toBeNull();
  expect(nextAction({ ...base, latest: run({ status: "running" }) })).toBeNull();
  // 撮る画面が無い PR
  expect(nextAction({ ...base, tests: suite("2026-01-01", 0) })).toBeNull();
});

test("テーマは、選んでいなければ OS に合わせる", () => {
  expect(resolveTheme("system", true)).toBe("dark");
  expect(resolveTheme("system", false)).toBe("light");
  expect(resolveTheme("light", true)).toBe("light");
});

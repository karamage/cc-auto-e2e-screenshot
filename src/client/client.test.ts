import { expect, test } from "bun:test";
import type { LaunchConfig, PullRequest } from "../shared/types.ts";
import { choices, matches, NO_FILTER, type PullFilter } from "./components/PullList.tsx";
import { formatElapsed, formatEnv, parseEnv, splitLines } from "./format.ts";
import { launchPatch } from "./pages/SettingsPage.tsx";
import { parseRoute } from "./route.ts";
import { testTitles } from "./spec.ts";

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

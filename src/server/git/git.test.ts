import { expect, test } from "bun:test";
import { FakeCommandRunner } from "../exec.ts";
import { inspectClone, parseGitHubUrl, parseRepoInput } from "./git.ts";

test("登録の入力を、パスとリモートに分ける", () => {
  const repo = { owner: "acme", name: "demo.js" };
  for (const input of [
    "acme/demo.js",
    "https://github.com/acme/demo.js",
    "https://github.com/acme/demo.js/pull/3",
    "https://token@github.com/acme/demo.js.git",
    "git@github.com:acme/demo.js.git",
  ]) {
    expect(parseRepoInput(input, "/home/me")).toEqual({ kind: "remote", repo });
  }
  expect(parseRepoInput("/work/demo/", "/home/me")).toEqual({ kind: "path", path: "/work/demo" });
  expect(parseRepoInput("~/demo", "/home/me")).toEqual({ kind: "path", path: "/home/me/demo" });
});

test("リポジトリとして読めない入力は断る", () => {
  for (const input of [
    "",
    "demo",
    "a/b/c",
    "--upload-pack/x",
    "../demo",
    "https://example.com/a/b",
  ]) {
    expect(() => parseRepoInput(input, "/home/me")).toThrow();
  }
  expect(parseGitHubUrl("https://github.com.evil.example/a/b")).toBeNull();
});

test("GitHub 以外の origin は断る", async () => {
  const runner = new FakeCommandRunner({ git: { stdout: "git@example.com:a/b.git\n" } });
  await expect(inspectClone(runner, "/work/demo")).rejects.toThrow(
    "GitHub のリポジトリではありません",
  );
});

import { expect, test } from "bun:test";
import { FakeCommandRunner } from "../exec.ts";
import { GitHubClient } from "./client.ts";

test("PR の一覧から、ラベルの名前を読む", async () => {
  const pull = {
    ...{
      number: 1,
      title: "T",
      author: { login: "a" },
      url: "https://github.com/acme/demo/pull/1",
    },
    ...{ headRefName: "h", baseRefName: "main", headRefOid: "0", isDraft: true },
    ...{ updatedAt: "2026-01-01T00:00:00Z" },
  };
  const labeled = {
    ...pull,
    labels: [{ name: "ui", color: "ffffff" }, { name: "good first issue" }],
  };
  const runner = new FakeCommandRunner({
    "gh pr list": { stdout: JSON.stringify([labeled, { ...pull, labels: [] }]) },
  });
  const pulls = await new GitHubClient(runner).listPulls({ owner: "acme", name: "demo" });
  expect(pulls.map((p) => p.labels)).toEqual([["ui", "good first issue"], []]);
});

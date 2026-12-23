import { expect, test } from "bun:test";
import { FakeCommandRunner } from "../exec.ts";
import { arr, obj } from "../validate.ts";
import { baseToolNames, ClaudeClient } from "./client.ts";
import { summarizeEvent } from "./events.ts";

const request = {
  cwd: "/tests",
  addDirs: ["/worktree"],
  prompt: "P",
  allowedTools: ["Read", "Edit(//tests/**)", "Write(//tests/**)"],
  model: null,
};

function output(result: string, extra: object = {}): string {
  return [
    { type: "assistant", message: { content: [{ type: "text", text: "調べます" }] } },
    { type: "result", result, total_cost_usd: 0.5, ...extra },
  ]
    .map((e) => JSON.stringify(e))
    .join("\n");
}

const parse = (value: unknown): unknown[] => arr(obj(value, "o").items, "items");

test("ファイルの操作を限り、許したツールだけを渡し、prompt は stdin で渡す", async () => {
  const runner = new FakeCommandRunner({ claude: { stdout: output('{"items":[1]}') } });
  const costs: number[] = [];
  const client = new ClaudeClient(runner);
  expect(await client.runJson({ ...request, onCost: (c) => costs.push(c) }, parse)).toEqual([1]);
  const { cmd, opts } = runner.calls[0] ?? { cmd: [], opts: {} };
  expect(cmd).toContain("--restricted");
  expect(cmd).toContain("--strict-mcp-config");
  expect(cmd[cmd.indexOf("--tools") + 1]).toBe("Read,Edit,Write");
  expect(cmd[cmd.indexOf("--add-dir") + 1]).toBe("/worktree");
  expect(cmd).not.toContain("--model");
  expect(opts.stdin).toBe("P");
  expect(opts.cwd).toBe("/tests");
  expect(costs).toEqual([0.5]);
});

test("選んだモデルを --model で渡す", async () => {
  const runner = new FakeCommandRunner({ claude: { stdout: output('{"items":[]}') } });
  await new ClaudeClient(runner).runJson({ ...request, model: "opus" }, parse);
  const cmd = runner.calls[0]?.cmd ?? [];
  expect(cmd[cmd.indexOf("--model") + 1]).toBe("opus");
});

test("出力の形が崩れたら、理由を添えて 1 回だけやり直す", async () => {
  let calls = 0;
  const runner = new FakeCommandRunner({
    claude: () => ({ stdout: output((calls += 1) === 1 ? '{"items":1}' : '{"items":[2]}') }),
  });
  expect(await new ClaudeClient(runner).runJson(request, parse)).toEqual([2]);
  expect(runner.calls[1]?.opts.stdin).toContain("could not be used");

  const broken = new FakeCommandRunner({ claude: { stdout: output("JSON ではない") } });
  await expect(new ClaudeClient(broken).runJson(request, parse)).rejects.toThrow("claude の出力");
  expect(broken.calls).toHaveLength(2);
});

test("claude が失敗したらやり直さず、理由を detail に入れる", async () => {
  const stdout = output("usage limit reached", { is_error: true });
  const runner = new FakeCommandRunner({ claude: { exitCode: 1, stdout } });
  await expect(new ClaudeClient(runner).runJson(request, parse)).rejects.toMatchObject({
    detail: expect.stringContaining("usage limit reached"),
  });
  expect(runner.calls).toHaveLength(1);
});

test("許可の指定からツール名だけを取り出す", () => {
  expect(baseToolNames(["Read", "Edit(//a/**)", "Edit(//b/**)"])).toEqual(["Read", "Edit"]);
});

test("ログには発話とツールの対象を出し、最後の JSON は省く", () => {
  const content = [
    { type: "text", text: "1 行目\n\n2 行目" },
    { type: "tool_use", name: "Read", input: { file_path: "/a.ts" } },
    { type: "text", text: '{"shots":[]}' },
  ];
  expect(summarizeEvent({ type: "assistant", message: { content } })).toEqual([
    { kind: "say", text: "1 行目" },
    { kind: "say", text: "2 行目" },
    { kind: "tool", text: "Read /a.ts" },
  ]);
  expect(summarizeEvent({ type: "user", message: { content } })).toEqual([]);
});

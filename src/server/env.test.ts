import { expect, test } from "bun:test";
import { loginShellPath, mergePath } from "./env.ts";
import { FakeCommandRunner } from "./exec.ts";

test("PATH は前にあるものを優先し、重複と空を除いてつなぐ", () => {
  expect(mergePath("/a:/b", "/b:/c", "", "/a:/d")).toBe("/a:/b:/c:/d");
});

test("ログインシェルの PATH を先頭に、いまの PATH とよく使われる場所を後ろに足す", async () => {
  const runner = new FakeCommandRunner({
    "/bin/zsh -ilc printf '__CC_AUTO_E2E_PATH__%s__CC_AUTO_E2E_PATH__' \"$PATH\"": {
      stdout: "motd\n__CC_AUTO_E2E_PATH__/opt/homebrew/bin:/login/bin__CC_AUTO_E2E_PATH__",
    },
  });
  const path = await loginShellPath(runner, { SHELL: "/bin/zsh", PATH: "/usr/bin" });
  expect(path.startsWith("/opt/homebrew/bin:/login/bin:/usr/bin")).toBe(true);
  expect(path).toContain("/usr/local/bin");
});

test("ログインシェルに聞けなくても、よく使われる場所を足す", async () => {
  const runner = new FakeCommandRunner({
    "/bin/sh -ilc printf '__CC_AUTO_E2E_PATH__%s__CC_AUTO_E2E_PATH__' \"$PATH\"": {
      exitCode: 1,
    },
  });
  const path = await loginShellPath(runner, { SHELL: "/bin/sh", PATH: "/usr/bin" });
  expect(path.split(":")[0]).toBe("/usr/bin");
  expect(path).toContain("/opt/homebrew/bin");
});

test("SHELL が無いときの既定は、macOS で zsh、それ以外で sh", async () => {
  const printf = "-ilc printf '__CC_AUTO_E2E_PATH__%s__CC_AUTO_E2E_PATH__' \"$PATH\"";
  const linux = new FakeCommandRunner({ [`/bin/sh ${printf}`]: {} });
  await loginShellPath(linux, { PATH: "/usr/bin" }, "linux");
  expect(linux.calls[0]?.cmd[0]).toBe("/bin/sh");
  const mac = new FakeCommandRunner({ [`/bin/zsh ${printf}`]: {} });
  await loginShellPath(mac, { PATH: "/usr/bin" }, "darwin");
  expect(mac.calls[0]?.cmd[0]).toBe("/bin/zsh");
});

import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fullName, type Repo, type RepoRef } from "../../shared/types.ts";
import { ExternalCommandError, isNotFound, ValidationError } from "../errors.ts";
import type { CommandRunner } from "../exec.ts";

const CLONE_TIMEOUT_MS = 30 * 60 * 1000;

/** SSH（git@ / ssh://）と HTTPS（トークン付きを含む）の GitHub の URL */
const GITHUB_URL =
  /^(?:git@github\.com:|ssh:\/\/git@github\.com\/|https:\/\/(?:[^@/]+@)?github\.com\/)([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/.*)?$/i;
const SHORT_NAME = /^([\w.-]+)\/([\w.-]+)$/;

function validName(name: string): boolean {
  return /^[\w.-]+$/.test(name) && !name.startsWith("-") && name !== "." && name !== "..";
}

export function parseGitHubUrl(text: string): RepoRef | null {
  const match = GITHUB_URL.exec(text.trim());
  if (match === null) return null;
  const [, owner = "", name = ""] = match;
  return validName(owner) && validName(name) ? { owner, name } : null;
}

/** 登録の入力。手元の clone のパスか、owner/repo か、GitHub の URL */
export function parseRepoInput(
  input: string,
  home: string,
): { kind: "path"; path: string } | { kind: "remote"; repo: RepoRef } {
  const text = input.trim();
  if (text.startsWith("/")) return { kind: "path", path: text.replace(/(.)\/+$/, "$1") };
  if (text === "~" || text.startsWith("~/")) {
    return { kind: "path", path: join(home, text.slice(1)) };
  }
  const url = parseGitHubUrl(text);
  if (url !== null) return { kind: "remote", repo: url };
  const [, owner = "", name = ""] = SHORT_NAME.exec(text) ?? [];
  if (validName(owner) && validName(name)) return { kind: "remote", repo: { owner, name } };
  throw new ValidationError({
    ja: "owner/repo、GitHub の URL、手元の clone の絶対パスのどれかを入れてください",
    en: "Enter owner/repo, a GitHub URL, or the absolute path of a local clone",
  });
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
}

/** 手元の clone の origin から owner/name を読む */
export async function inspectClone(runner: CommandRunner, path: string): Promise<RepoRef> {
  const remote = await runner.run(["git", "-C", path, "remote", "get-url", "origin"]);
  if (remote.exitCode !== 0) {
    throw new ValidationError(
      {
        ja: `${path} は git の clone ではないか、origin がありません`,
        en: `${path} is not a git clone, or it has no origin`,
      },
      remote.stderr.trim(),
    );
  }
  const repo = parseGitHubUrl(remote.stdout);
  if (repo === null) {
    throw new ValidationError({
      ja: `${path} の origin は GitHub のリポジトリではありません`,
      en: `The origin of ${path} is not a GitHub repository`,
    });
  }
  return repo;
}

/** 差分に載せても画面の変更を読む助けにならず、長さだけを食うファイル */
const DIFF_EXCLUDES = [
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "Gemfile.lock",
  "composer.lock",
  "poetry.lock",
  "uv.lock",
  "Cargo.lock",
  "go.sum",
  "*.min.js",
  "*.min.css",
  "*.map",
  "*.snap",
].map((name) => `:(exclude,glob)**/${name}`);

/** 依存を入れ直すかを決めるファイル */
const DEPENDENCY_FILES = [
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
  "Gemfile.lock",
  "composer.lock",
  "requirements*.txt",
  "poetry.lock",
  "uv.lock",
  "Cargo.lock",
  "go.sum",
].map((name) => `:(glob)**/${name}`);

/** 同じ clone への fetch と worktree の操作は、ref や config のロックを取り合うので一列にする */
const chains = new Map<string, Promise<unknown>>();

export function serialize<T>(key: string, task: () => Promise<T>): Promise<T> {
  const result = (chains.get(key) ?? Promise.resolve()).then(task, task);
  const tail = result.catch(() => {});
  chains.set(key, tail);
  void tail.then(() => {
    if (chains.get(key) === tail) chains.delete(key);
  });
  return result;
}

export function repoKey(repo: RepoRef): string {
  return `${repo.owner}__${repo.name}`.toLowerCase();
}

/** worktree に入れた依存が、どの定義のものかを控えておくファイル。worktree の隣に置き、一緒に消す */
export function setupMarker(worktree: string): string {
  return `${worktree}.setup`;
}

/**
 * PR の先端を、ツール専用の worktree に切り出す。
 * 人の作業ツリーにもブランチにも触らない。取り込んだ ref は refs/cc-auto-e2e/ の下だけに置く
 */
export class GitWorkspace {
  constructor(
    private readonly runner: CommandRunner,
    private readonly home: string,
  ) {}

  /** ツールが自分で clone したときの置き場所 */
  managedClone(repo: RepoRef): string {
    return join(this.home, "repos", repoKey(repo));
  }

  cloneDir(repo: Repo): string {
    return repo.clonePath ?? this.managedClone(repo);
  }

  worktreeDir(repo: RepoRef, prNumber: number): string {
    return join(this.home, "worktrees", repoKey(repo), `pr-${prNumber}`);
  }

  /** 手元の clone があればそれを、無ければツール専用の clone を使う。clone したら true */
  ensureClone(repo: Repo): Promise<boolean> {
    const dir = this.cloneDir(repo);
    return serialize(dir, async () => {
      if (await pathExists(dir)) return false;
      if (repo.clonePath !== null) {
        throw new ValidationError({
          ja: `登録した clone が見つかりません: ${dir}`,
          en: `The registered clone was not found: ${dir}`,
        });
      }
      await mkdir(dirname(dir), { recursive: true });
      // 途中で止まった clone を本物と取り違えないよう、済んでから名前を付ける
      const partial = `${dir}.partial`;
      await rm(partial, { recursive: true, force: true });
      await this.exec(
        ["gh", "repo", "clone", fullName(repo), partial, "--", "--no-checkout"],
        CLONE_TIMEOUT_MS,
      );
      // 以降の fetch でも gh のログインを使う。空の値は、引き継いだ helper を外す git の書き方
      const helper = "credential.https://github.com.helper";
      await this.git(partial, ["config", "--add", helper, ""]);
      await this.git(partial, ["config", "--add", helper, "!gh auth git-credential"]);
      await rename(partial, dir);
      return true;
    });
  }

  /** worktree を PR の先端にそろえる。無ければ作る。ツール専用なので、前の実行の残りは捨てる */
  checkout(repo: Repo, prNumber: number, baseRef: string): Promise<string> {
    const clone = this.cloneDir(repo);
    const dir = this.worktreeDir(repo, prNumber);
    const head = `refs/cc-auto-e2e/pr/${prNumber}`;
    return serialize(clone, async () => {
      await this.git(
        clone,
        [
          "fetch",
          "--no-tags",
          "origin",
          `+refs/pull/${prNumber}/head:${head}`,
          `+refs/heads/${baseRef}:${this.baseName(prNumber)}`,
        ],
        CLONE_TIMEOUT_MS,
      );
      const usable =
        (await pathExists(join(dir, ".git"))) &&
        (await this.runner.run(["git", "-C", dir, "rev-parse", "HEAD"])).exitCode === 0;
      if (usable) {
        await this.git(dir, ["reset", "--hard", "--quiet"]);
        // .gitignore されたもの（入れた依存など）は残し、次の実行で使い回す
        await this.git(dir, ["clean", "-fd", "--quiet"]);
        await this.git(dir, ["checkout", "--detach", "--quiet", head]);
      } else {
        await rm(dir, { recursive: true, force: true });
        await rm(setupMarker(dir), { force: true });
        await mkdir(dirname(dir), { recursive: true });
        await this.git(clone, ["worktree", "prune"]);
        await this.git(clone, ["worktree", "add", "--force", "--detach", dir, head]);
      }
      if (await pathExists(join(dir, ".gitmodules"))) {
        await this.git(
          dir,
          ["submodule", "update", "--init", "--recursive", "--quiet"],
          CLONE_TIMEOUT_MS,
        );
      }
      return dir;
    });
  }

  /** base と分かれてから PR が変えた分だけの差分 */
  diff(dir: string, prNumber: number): Promise<string> {
    return this.diffText(dir, `${this.baseName(prNumber)}...HEAD`);
  }

  /** from から HEAD までの差分。from が HEAD の履歴に無い（force push など）なら null */
  async diffSince(dir: string, from: string): Promise<string | null> {
    const cmd = ["git", "-C", dir, "merge-base", "--is-ancestor", from, "HEAD"];
    if ((await this.runner.run(cmd)).exitCode !== 0) return null;
    return await this.diffText(dir, `${from}..HEAD`);
  }

  private diffText(dir: string, range: string): Promise<string> {
    return this.git(dir, [
      "diff",
      "--no-color",
      "--no-ext-diff",
      range,
      "--",
      ".",
      ...DIFF_EXCLUDES,
    ]);
  }

  async headSha(dir: string): Promise<string> {
    return (await this.git(dir, ["rev-parse", "HEAD"])).trim();
  }

  /** claude に読むだけと決めた worktree を、変えていないかを比べるのに使う */
  status(dir: string): Promise<string> {
    return this.git(dir, ["status", "--porcelain"]);
  }

  /** 依存の定義の中身を表す文字列。前と同じなら依存を入れ直さなくてよい */
  dependencyState(dir: string): Promise<string> {
    return this.git(dir, ["ls-files", "-s", "--", ...DEPENDENCY_FILES]);
  }

  /** 開いていない PR の worktree を消す。依存を入れた worktree は大きいので、残しておかない */
  async prune(repo: Repo, keep: (prNumber: number) => boolean): Promise<void> {
    const root = join(this.home, "worktrees", repoKey(repo));
    let names: string[];
    try {
      names = await readdir(root);
    } catch (error) {
      if (isNotFound(error)) return;
      throw error;
    }
    const clone = this.cloneDir(repo);
    for (const name of names) {
      const number = Number(/^pr-(\d+)$/.exec(name)?.[1]);
      if (!Number.isInteger(number) || keep(number)) continue;
      // eslint-disable-next-line no-await-in-loop -- 同じ clone の操作なので 1 つずつ
      await serialize(clone, async () => {
        await rm(join(root, name), { recursive: true, force: true });
        await rm(setupMarker(join(root, name)), { force: true });
        await this.runner.run(["git", "-C", clone, "worktree", "prune"]);
      });
    }
  }

  private baseName(prNumber: number): string {
    return `refs/cc-auto-e2e/base/${prNumber}`;
  }

  /** 人が clone に入れたフック（checkout のたびに依存を入れる、など）は動かさない */
  private git(dir: string, args: string[], timeoutMs?: number): Promise<string> {
    const config = ["-c", "core.hooksPath=/dev/null", "-c", "core.quotepath=off"];
    return this.exec(["git", "-C", dir, ...config, ...args], timeoutMs, args[0]);
  }

  private async exec(cmd: string[], timeoutMs = 5 * 60 * 1000, name?: string): Promise<string> {
    const label = name === undefined ? cmd.slice(0, 3).join(" ") : `git ${name}`;
    // 端末が無いので、認証を聞かれたら待たずに失敗させる
    const env = { GIT_TERMINAL_PROMPT: "0" };
    const result = await this.runner.run(cmd, { timeoutMs, env });
    if (result.exitCode !== 0 || result.timedOut) {
      throw new ExternalCommandError(
        { ja: `${label} に失敗しました`, en: `${label} failed` },
        result.stderr.trim() || result.stdout.trim(),
      );
    }
    return result.stdout;
  }
}

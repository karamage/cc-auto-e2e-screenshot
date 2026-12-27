import { fullName, type PullRequest, type RepoRef } from "../../shared/types.ts";
import { ExternalCommandError } from "../errors.ts";
import type { CommandRunner } from "../exec.ts";
import { arr, obj, str } from "../validate.ts";

const LIST_FIELDS =
  "number,title,author,labels,url,headRefName,baseRefName,headRefOid,isDraft,isCrossRepository,updatedAt,additions,deletions,changedFiles";

/** 1 回で取る PR の上限。これより少なければ、開いている PR を全部取れている */
export const PULL_LIMIT = 100;

export interface PullView extends PullRequest {
  state: string;
  body: string;
}

function parsePull(value: unknown): PullRequest {
  const o = obj(value, "pull request");
  const author = o.author as { login?: unknown } | null;
  const labels = arr(o.labels ?? [], "labels");
  return {
    number: Number(o.number),
    title: str(o.title, "title"),
    author: typeof author?.login === "string" ? author.login : "",
    labels: labels.map((label) => str(obj(label, "label").name, "label.name")),
    url: str(o.url, "url"),
    headRef: str(o.headRefName, "headRefName"),
    baseRef: str(o.baseRefName, "baseRefName"),
    headSha: str(o.headRefOid, "headRefOid"),
    isDraft: o.isDraft === true,
    isFork: o.isCrossRepository === true,
    updatedAt: str(o.updatedAt, "updatedAt"),
    additions: Number(o.additions ?? 0),
    deletions: Number(o.deletions ?? 0),
    changedFiles: Number(o.changedFiles ?? 0),
  };
}

/** GitHub の操作はすべて、利用者がログイン済みの gh で行う */
export class GitHubClient {
  constructor(private readonly runner: CommandRunner) {}

  /** 正しい大文字小文字の名前と、既定のブランチを読む。見えないリポジトリなら失敗する */
  async viewRepo(repo: RepoRef): Promise<RepoRef & { defaultBranch: string }> {
    const args = ["repo", "view", fullName(repo), "--json", "nameWithOwner,defaultBranchRef"];
    const o = obj(JSON.parse(await this.gh(args)), "gh repo view");
    const [owner = repo.owner, name = repo.name] = str(o.nameWithOwner, "nameWithOwner").split("/");
    const branch = (o.defaultBranchRef as { name?: unknown } | null)?.name;
    return { owner, name, defaultBranch: typeof branch === "string" && branch ? branch : "main" };
  }

  async listPulls(repo: RepoRef): Promise<PullRequest[]> {
    const out = await this.gh([
      "pr",
      "list",
      "--repo",
      fullName(repo),
      "--state",
      "open",
      "--limit",
      String(PULL_LIMIT),
      "--json",
      LIST_FIELDS,
    ]);
    return arr(JSON.parse(out), "gh pr list").map(parsePull);
  }

  async viewPull(repo: RepoRef, number: number): Promise<PullView> {
    const out = await this.gh([
      "pr",
      "view",
      String(number),
      "--repo",
      fullName(repo),
      "--json",
      `${LIST_FIELDS},state,body`,
    ]);
    const value = JSON.parse(out) as { state?: unknown; body?: unknown };
    return {
      ...parsePull(value),
      state: String(value.state),
      body: typeof value.body === "string" ? value.body : "",
    };
  }

  /**
   * 本文を差し替える。gh は bodyFile の中の相対パスを、--attach でアップロードした URL に書き換える。
   * 本文が参照していない添付は末尾に足されるので、attachments は本文に書いたパスと同じ文字列にする
   */
  async editBody(repo: RepoRef, number: number, upload: Upload): Promise<void> {
    await this.gh(["pr", "edit", ...this.uploadArgs(repo, number, upload)], upload.dir);
  }

  async comment(repo: RepoRef, number: number, upload: Upload): Promise<void> {
    await this.gh(["pr", "comment", ...this.uploadArgs(repo, number, upload)], upload.dir);
  }

  /** 自分が書いた、marker を含むコメントの id。古い順 */
  async ownComments(repo: RepoRef, number: number, marker: string): Promise<number[]> {
    const viewer = (await this.gh(["api", "user", "--jq", ".login"])).trim();
    const filter = `.[] | select(.user.login == ${JSON.stringify(viewer)}) | select(.body | contains(${JSON.stringify(marker)})) | .id`;
    const path = `repos/${fullName(repo)}/issues/${number}/comments?per_page=100`;
    const out = await this.gh(["api", "--paginate", path, "--jq", filter]);
    return out
      .split("\n")
      .filter((line) => /^\d+$/.test(line))
      .map(Number);
  }

  async deleteComment(repo: RepoRef, id: number): Promise<void> {
    await this.gh(["api", "-X", "DELETE", `repos/${fullName(repo)}/issues/comments/${id}`]);
  }

  private uploadArgs(repo: RepoRef, number: number, upload: Upload): string[] {
    return [
      String(number),
      "--repo",
      fullName(repo),
      "--body-file",
      upload.bodyFile,
      ...upload.attachments.flatMap((path) => ["--attach", path]),
    ];
  }

  private async gh(args: string[], cwd?: string): Promise<string> {
    const env = { GH_PROMPT_DISABLED: "1", NO_COLOR: "1" };
    const result = await this.runner.run(["gh", ...args], { cwd, env, timeoutMs: 5 * 60 * 1000 });
    if (result.exitCode !== 0) {
      const name = `gh ${args[0]} ${args[1]}`;
      throw new ExternalCommandError(
        { ja: `${name} に失敗しました`, en: `${name} failed` },
        result.stderr.trim() || result.stdout.trim(),
      );
    }
    return result.stdout;
  }
}

/** dir の中のファイルを、dir からの相対パスで渡す。空白などを含むホームディレクトリでも本文のリンクが壊れない */
export interface Upload {
  dir: string;
  bodyFile: string;
  attachments: string[];
}

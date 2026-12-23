import type { Lang, LocalizedText } from "../shared/i18n.ts";
import { AppError } from "./errors.ts";
import type { CommandRunner } from "./exec.ts";

interface Check {
  cmd: string[];
  /** 出力がこれを含まなければ、版が古い */
  includes?: string;
  problem: LocalizedText;
}

/** 前から順に確かめる。同じ group では最初の問題だけを出す（入っていないのに「古い」とは言わない） */
const CHECKS: Check[][] = [
  [
    {
      cmd: ["git", "--version"],
      problem: {
        ja: "git コマンドが見つかりません。git をインストールしてください。",
        en: "The git command was not found. Install git.",
      },
    },
  ],
  [
    {
      cmd: ["gh", "--version"],
      problem: {
        ja: "gh コマンドが見つかりません。GitHub CLI をインストールしてください（https://cli.github.com）。",
        en: "The gh command was not found. Install the GitHub CLI (https://cli.github.com).",
      },
    },
    {
      cmd: ["gh", "pr", "edit", "--help"],
      includes: "--attach",
      problem: {
        ja: "gh が古く、PR に画像を貼れません（--attach に対応していません）。gh を更新してください（例: brew upgrade gh）。",
        en: "This version of gh cannot attach images to a PR (no --attach option). Update gh (for example: brew upgrade gh).",
      },
    },
    {
      cmd: ["gh", "auth", "status", "--hostname", "github.com"],
      problem: {
        ja: "gh が GitHub にログインしていません。gh auth login を実行してください。",
        en: "gh is not signed in to GitHub. Run gh auth login.",
      },
    },
  ],
  [
    {
      cmd: ["claude", "--version"],
      problem: {
        ja: "claude コマンドが見つかりません。Claude Code をインストールしてください（https://claude.com/claude-code）。",
        en: "The claude command was not found. Install Claude Code (https://claude.com/claude-code).",
      },
    },
    {
      cmd: ["claude", "--help"],
      includes: "--restricted",
      problem: {
        ja: "Claude Code が古く、ファイルへのアクセスを制限できません（--restricted に対応していません）。claude update を実行してください。",
        en: "This version of Claude Code cannot restrict file access (no --restricted option). Run claude update.",
      },
    },
  ],
  [
    {
      cmd: ["node", "--version"],
      problem: {
        ja: "node コマンドが見つかりません。Playwright を動かすのに使います。Node.js をインストールしてください（https://nodejs.org）。",
        en: "The node command was not found. It runs Playwright. Install Node.js (https://nodejs.org).",
      },
    },
    {
      cmd: ["npm", "--version"],
      problem: {
        ja: "npm コマンドが見つかりません。Playwright を入れるのに使います。",
        en: "The npm command was not found. It installs Playwright.",
      },
    },
  ],
];

/** 使う外部コマンドがそろっているかを確かめる。足りないものは全部まとめて返す */
export async function runPreflight(runner: CommandRunner, lang: Lang = "en"): Promise<string[]> {
  const problems = await Promise.all(
    CHECKS.map(async (group) => {
      for (const { cmd, includes, problem } of group) {
        // eslint-disable-next-line no-await-in-loop -- 前の確認が通ってから次を見る
        const result = await runner.run(cmd, { timeoutMs: 30_000 });
        const passed =
          result.exitCode === 0 && (includes === undefined || result.stdout.includes(includes));
        if (!passed) return problem[lang];
      }
      return null;
    }),
  );
  return problems.filter((problem) => problem !== null);
}

/** start から順に、isFree が true を返す最初のポートを探す */
export async function findAvailablePort(
  start: number,
  isFree: (port: number) => Promise<boolean>,
): Promise<number> {
  for (let port = start; port < start + 100; port += 1) {
    // eslint-disable-next-line no-await-in-loop -- 前から順に 1 つずつ確かめる
    if (await isFree(port)) return port;
  }
  throw new AppError({
    ja: `${start} から ${start + 99} までのポートがすべて使用中です。使っていないポートを空けてください。`,
    en: `All ports from ${start} to ${start + 99} are in use. Free up a port and try again.`,
  });
}

import type { Lang } from "./i18n.ts";

export interface RepoRef {
  owner: string;
  name: string;
}

export function fullName(repo: RepoRef): string {
  return `${repo.owner}/${repo.name}`;
}

/**
 * 同じ場面を条件を変えて撮るときの、条件 1 つ。言語、画面の幅、テーマ、権限など、何にでも使える。
 * 場面 × 条件の数だけスクリーンショットを撮り、PR では列に並べる
 */
export interface Variant {
  /** 英小文字・数字・ハイフン・アンダースコア。スクリーンショットのファイル名に使う */
  id: string;
  /** PR に貼る表の見出し */
  label: string;
  /** 切り替え方の説明。テストを書く claude に渡す */
  how: string;
}

export const SERVER_SCHEMES = ["http", "https"] as const;
export type ServerScheme = (typeof SERVER_SCHEMES)[number];

/** 対象アプリの起動のしかた。Playwright の webServer として、PR の worktree の中で実行する */
export interface AppServer {
  command: string;
  scheme: ServerScheme;
  /** 対象アプリが応答する URL のホスト。ポートは含めない */
  host: string;
  /** 起動を待つパス。/ で始める */
  readyPath: string;
  /** null ならツールが空いているポートを選び、環境変数 PORT で渡す */
  port: number | null;
  /** 起動コマンドに足す環境変数 */
  env: Record<string, string>;
  /** 起動の前に clone から worktree へコピーする、.gitignore されたファイルかディレクトリ */
  copyFiles: string[];
}

export interface LaunchConfig {
  /** 依存を入れるコマンド。要らなければ null */
  setup: string | null;
  server: AppServer;
}

export const POST_TARGETS = ["body", "comment"] as const;
/** スクリーンショットを PR のどこに貼るか。本文の決まった区間か、コメント */
export type PostTarget = (typeof POST_TARGETS)[number];

export interface RepoSettings {
  /** null なら、次の実行で claude に調べさせて保存する */
  launch: LaunchConfig | null;
  /** 人が直した起動のしかたは、起動に失敗しても claude に書き換えさせない */
  launchSource: "auto" | "manual";
  /** 空なら条件を分けずに 1 枚ずつ撮る */
  variants: Variant[];
  viewport: { width: number; height: number };
  /** テストを書く claude への、このリポジトリに固有の指示（ログインのしかたなど） */
  instructions: string;
  postTo: PostTarget;
  /** false なら撮影までで止め、人が画面で確かめてから貼る */
  autoPost: boolean;
  /** 書いたテストを、別の claude に見直させる */
  reviewTests: boolean;
  /** null なら claude の設定に任せる */
  model: string | null;
}

export interface Repo extends RepoRef {
  /** 手元の clone の絶対パス。null ならツールが自分で clone する */
  clonePath: string | null;
  defaultBranch: string;
  addedAt: string;
  settings: RepoSettings;
}

export interface PullRequest {
  number: number;
  title: string;
  author: string;
  url: string;
  headRef: string;
  baseRef: string;
  headSha: string;
  isDraft: boolean;
  /** fork からの PR。書き込み権限の無い人のコードを手元で動かすことになるので、実行の前に確かめる */
  isFork: boolean;
  updatedAt: string;
  additions: number;
  deletions: number;
  changedFiles: number;
}

/** 撮る場面。条件ごとに 1 枚ずつ撮る */
export interface Shot {
  /** 英小文字・数字・ハイフン。スクリーンショットのファイル名に使う */
  id: string;
  title: string;
  /** 開く URL のパス */
  path: string;
  /** 撮るまでの操作 */
  steps: string;
  specFile: string;
}

export interface TestPlan {
  /** 空なら、画面に影響する変更が無い */
  shots: Shot[];
  notes: string;
  /** 撮る場面が無い理由。shots があれば空文字 */
  skipReason: string;
  /** claude がコードを読んで気づいた、PR の不具合。空でなければ、撮るところまでで止めて人に確かめてもらう */
  suspectedBug: string;
}

export interface ShotFile {
  shotId: string;
  variantId: string;
  /** screenshots/ の中のファイル名 */
  file: string;
}

/** テストが落ちた原因。test は直して流し直し、product は人に知らせ、env は失敗にする */
export const CAUSES = ["test", "product", "env"] as const;
export type Cause = (typeof CAUSES)[number];

export interface Judgement {
  cause: Cause;
  reason: string;
  /** product の根拠（ファイルと行など）。無ければ空文字 */
  evidence: string;
}

export interface FailedTest {
  title: string;
  error: string;
  /** 失敗したときのスクリーンショットの絶対パス */
  attachments: string[];
  /** ブラウザのコンソールの error と、捕まらなかった例外 */
  browserErrors: string[];
}

/** テストの 1 回の実行 */
export interface TestRound {
  round: number;
  passed: string[];
  failed: FailedTest[];
  missingShots: string[];
  /** 通った回と、判定しなかった最後の回は null */
  judgement: Judgement | null;
}

export const RUN_STEPS = ["prepare", "launch", "setup", "write", "review", "test", "post"] as const;
export type RunStep = (typeof RUN_STEPS)[number];

export const RUN_STATUSES = [
  "queued",
  "running",
  /** 撮影まで済んだ。貼ったかどうかは posted で見る */
  "succeeded",
  /** 画面に影響する変更が無く、撮らなかった */
  "skipped",
  /** PR の実装の不具合らしいか、テストを直しても通らない */
  "needs_attention",
  "failed",
  "canceled",
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export function isActive(status: RunStatus): boolean {
  return status === "queued" || status === "running";
}

export interface RunSummary {
  id: string;
  repo: string;
  prNumber: number;
  prTitle: string;
  status: RunStatus;
  /** いま動いているか、止まった段階 */
  step: RunStep | null;
  /** 失敗か要対応の理由、撮らなかった理由 */
  message: string | null;
  headSha: string | null;
  costUsd: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  /** PR に貼った日時。貼っていなければ null */
  postedAt: string | null;
  shotCount: number;
}

export interface Run extends RunSummary {
  lang: Lang;
  /** 人がこの実行に付けた指示 */
  instruction: string;
  /** 前のテストを使わずに書き直す */
  fresh: boolean;
  /** 失敗の詳細（コマンドの出力など） */
  detail: string | null;
  doneSteps: RunStep[];
  plan: TestPlan | null;
  variants: Variant[];
  rounds: TestRound[];
  shots: ShotFile[];
  log: string[];
}

export interface StartRunInput {
  instruction: string;
  fresh: boolean;
  allowFork: boolean;
}

/** claude が書いた spec やモック */
export interface TestFile {
  path: string;
  /** 大きすぎて出さないときは null */
  content: string | null;
}

export interface PullListResponse {
  pulls: PullRequest[];
  /** PR の番号ごとの、いちばん新しい実行 */
  latestRuns: Record<number, RunSummary>;
}

export interface PullDetailResponse {
  runs: RunSummary[];
  testFiles: TestFile[];
}

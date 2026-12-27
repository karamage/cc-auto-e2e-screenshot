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

/** 条件を分けないときに使う、ただ 1 つの条件 */
export const DEFAULT_VARIANT: Variant = { id: "default", label: "Screenshot", how: "" };

export function effectiveVariants(variants: Variant[]): Variant[] {
  return variants.length === 0 ? [DEFAULT_VARIANT] : variants;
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
  /** 書いたテストを、別の claude に見直させる */
  reviewTests: boolean;
  /** claude --model に渡す別名か ID。null なら渡さない */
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
  labels: string[];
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
  /** 撮るまでの操作。1 つずつ順に並べる */
  steps: string[];
  /** 撮る前に、画面に出ていることを確かめる内容 */
  checks: string[];
  /** 画面に出すデータと、その用意のしかた（どの API をどうモックするか） */
  data: string;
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

/** PR のために書いたテスト一式。実行とは別に残し、直しながら使う */
export interface TestSuite {
  plan: TestPlan;
  /** 書いたときの PR の先端 */
  headSha: string;
  /** 書いたときの条件。設定をあとから変えても、直すまではこの条件で撮る */
  variants: Variant[];
  writtenAt: string;
  files: TestFile[];
}

export interface ShotFile {
  shotId: string;
  variantId: string;
  /** screenshots/ の中のファイル名 */
  file: string;
}

/** テストが落ちた原因。AI に直させるとき、test ならテストを、env なら起動のしかたを直す。product は人に知らせる */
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

/** テストの 1 回の実行。AI に直させるジョブでは、直すもとになった失敗が最初に入る */
export interface TestRound {
  round: number;
  passed: string[];
  failed: FailedTest[];
  missingShots: string[];
  /** AI に原因を調べさせていなければ null */
  judgement: Judgement | null;
}

export const RUN_STEPS = [
  "prepare",
  "launch",
  "write",
  "review",
  /** 前のジョブの失敗を AI に直させる */
  "fix",
  "setup",
  "test",
  "post",
] as const;
export type RunStep = (typeof RUN_STEPS)[number];

/** write はテストを書くところまで、test は書いてあるテストを流して撮るところまで、all は両方を続けて行う */
export const RUN_KINDS = ["write", "test", "all"] as const;
export type RunKind = (typeof RUN_KINDS)[number];

const STEPS_BY_KIND: Record<RunKind, readonly RunStep[]> = {
  write: ["prepare", "launch", "write", "review"],
  test: ["prepare", "launch", "fix", "setup", "test", "post"],
  all: ["prepare", "launch", "write", "review", "setup", "test", "post"],
};

/** この実行で通る段階。PR に貼るのは、続けて貼るよう頼まれたときだけ */
export function plannedSteps(
  kind: RunKind,
  options: { reviewTests: boolean; post: boolean; fix: boolean },
): RunStep[] {
  return STEPS_BY_KIND[kind].filter(
    (step) =>
      (step !== "review" || options.reviewTests) &&
      (step !== "post" || options.post) &&
      (step !== "fix" || options.fix),
  );
}

export interface StepRecord {
  step: RunStep;
  startedAt: string;
  /** 動いているか、その段階で止まったなら null */
  finishedAt: string | null;
}

/** Playwright が流しているテストの、いまの状態 */
export interface TestProgress {
  tests: {
    id: string;
    title: string;
    status: "waiting" | "running" | "passed" | "failed";
    ms: number | null;
  }[];
}

export const LOG_KINDS = ["note", "say", "tool", "output"] as const;
/** note は進行、say は claude の発話、tool は claude の操作、output はコマンドと対象アプリの出力 */
export type LogKind = (typeof LOG_KINDS)[number];

export interface LogEntry {
  /** 1 から始まる通し番号。続きだけを読むのに使う */
  seq: number;
  at: string;
  kind: LogKind;
  text: string;
}

export const RUN_STATUSES = [
  "queued",
  "running",
  /** 最後まで済んだ。PR に貼ったかどうかは postedAt で見る */
  "succeeded",
  /** 画面に影響する変更が無く、撮らなかった */
  "skipped",
  /** PR の実装の不具合らしい */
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
  kind: RunKind;
  repo: string;
  prNumber: number;
  prTitle: string;
  status: RunStatus;
  /** いま動いているか、止まった段階 */
  step: RunStep | null;
  /** いま何をしているか。終わっていれば null */
  activity: string | null;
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
  /** 失敗を AI に直させるジョブなら、その失敗したジョブの id */
  fixOf: string | null;
}

/** PR の取得と貼り付けの失敗は、テストや起動のしかたを直しても変わらない */
const FIXABLE_STEPS: readonly (RunStep | null)[] = [
  ...(["launch", "write", "review", "fix", "setup", "test"] as const),
];

/** 「AI で修正」を出すか */
export function canFix(run: RunSummary): boolean {
  return run.status === "failed" && FIXABLE_STEPS.includes(run.step);
}

export interface Run extends RunSummary {
  lang: Lang;
  /** 人がこの実行に付けた指示 */
  instruction: string;
  /** 前のテストを使わずに書き直す */
  fresh: boolean;
  /** 失敗の詳細（コマンドの出力など） */
  detail: string | null;
  /** 通った段階と、かかった時間 */
  steps: StepRecord[];
  /** これから通る段階も含めた予定 */
  planned: RunStep[];
  /** テストを流すまでは null */
  progress: TestProgress | null;
  plan: TestPlan | null;
  variants: Variant[];
  rounds: TestRound[];
  shots: ShotFile[];
}

export interface StartRunInput {
  kind: RunKind;
  instruction: string;
  fresh: boolean;
  /** 撮れたら、続けて PR に貼る。false なら、人が画像を確かめてから貼る */
  post: boolean;
  allowFork: boolean;
}

/** claude が書いた spec やモック */
export interface TestFile {
  path: string;
  /** 大きすぎて出さないときは null */
  content: string | null;
}

export interface PullDetailResponse {
  /** 新しい順 */
  runs: RunSummary[];
  /** まだ書いていなければ null */
  tests: TestSuite | null;
}

export interface RunLogResponse {
  entries: LogEntry[];
}

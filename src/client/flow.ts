import { canFix, isActive, type Run, type RunSummary, type TestSuite } from "../shared/types.ts";

export function hasShots(tests: TestSuite | null): boolean {
  return tests !== null && tests.plan.shots.length > 0;
}

/** 人が次にすること。この操作のボタンだけを目立たせる */
export type NextAction = "write" | "fix" | "run" | "post";

/**
 * テストを作る、実行して撮る、PR に貼る、のうち次にすること。
 * ジョブが動いているときや、すべて済んだときは null
 */
export function nextAction({
  tests,
  outdated,
  latest,
  result,
}: {
  tests: TestSuite | null;
  /** テストを書いたあとで、PR か撮り分ける条件が変わった */
  outdated: boolean;
  /** いちばん新しいジョブ */
  latest: RunSummary | null;
  /** 画像を撮れた、いちばん新しいジョブ */
  result: Run | null;
}): NextAction | null {
  if (latest !== null && isActive(latest.status)) return null;
  if (latest !== null && canFix(latest)) return "fix";
  if (tests === null || (hasShots(tests) && outdated)) return "write";
  // 撮る画面が無いと AI が判断した PR
  if (!hasShots(tests)) return null;
  if (result === null || result.shots.length === 0) return "run";
  // 撮ったあとでテストを直した
  if (result.finishedAt !== null && result.finishedAt < tests.writtenAt) return "run";
  // 不具合かもしれないときは、貼ることを勧めない
  if (latest?.status === "needs_attention") return null;
  return result.postedAt === null ? "post" : null;
}

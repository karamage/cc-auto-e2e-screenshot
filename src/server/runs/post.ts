import { stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Repo, Run } from "../../shared/types.ts";
import { buildEvidence, EVIDENCE_START, mergeEvidence } from "../e2e/evidence.ts";
import { ConflictError, ExternalCommandError, isNotFound } from "../errors.ts";
import type { GitHubClient, Upload } from "../github/client.ts";
import type { RunStore } from "../store/runs.ts";

const BODY_FILE = "pr-body.md";

/** 撮ったスクリーンショットを PR に貼る。前に貼ったものがあれば差し替える */
export async function postEvidence(
  github: GitHubClient,
  runs: RunStore,
  repo: Repo,
  run: Run,
): Promise<void> {
  const { plan, headSha, variants, lang } = run;
  if (plan === null || headSha === null || run.shots.length === 0) {
    throw new ConflictError({
      ja: "貼るスクリーンショットがありません",
      en: "There are no screenshots to post",
    });
  }
  const dir = runs.dir(run.id);
  try {
    await Promise.all(run.shots.map((shot) => stat(join(dir, "screenshots", shot.file))));
  } catch (error) {
    if (!isNotFound(error)) throw error;
    throw new ConflictError({
      ja: "スクリーンショットのファイルが見つかりません。もう一度実行してください",
      en: "The screenshot files are missing. Run it again",
    });
  }

  const pull = await github.viewPull(repo, run.prNumber);
  if (pull.headSha !== headSha) {
    throw new ConflictError({
      ja: `撮影したあとに PR に push されました（${headSha.slice(0, 7)} → ${pull.headSha.slice(0, 7)}）。もう一度実行してください`,
      en: `The PR was pushed to after the capture (${headSha.slice(0, 7)} → ${pull.headSha.slice(0, 7)}). Run it again`,
    });
  }

  const { section, attachments } = buildEvidence({ plan, variants, headSha, lang });
  const upload: Upload = { dir, bodyFile: BODY_FILE, attachments };
  if (repo.settings.postTo === "comment") {
    const previous = await github.ownComments(repo, run.prNumber, EVIDENCE_START);
    await writeFile(join(dir, BODY_FILE), `${section}\n`);
    await github.comment(repo, run.prNumber, upload);
    // 新しいものを貼れてから、前に自分が貼ったものを消す
    for (const id of previous) {
      // eslint-disable-next-line no-await-in-loop -- 普段は 1 件だけ
      await github.deleteComment(repo, id);
    }
  } else {
    await writeFile(join(dir, BODY_FILE), mergeEvidence(pull.body, section));
    try {
      await github.editBody(repo, run.prNumber, upload);
    } catch (error) {
      if (!(error instanceof ExternalCommandError)) throw error;
      // gh は一部のアップロードに失敗しても、成功した分で本文を更新して異常終了することがある
      throw new ExternalCommandError(
        {
          ja: "PR の本文を更新できませんでした。途中まで更新されていることがあるので、PR を確かめてください",
          en: "Could not update the PR description. It may be partly updated, so check the PR",
        },
        error.detail,
      );
    }
  }
  runs.update(run, { postedAt: new Date().toISOString() });
  runs.log(
    run,
    "note",
    lang === "ja"
      ? `PR #${run.prNumber} にスクリーンショットを ${attachments.length} 枚貼りました`
      : `Posted ${attachments.length} screenshots to PR #${run.prNumber}`,
  );
}

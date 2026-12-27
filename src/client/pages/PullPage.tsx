import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import {
  effectiveVariants,
  fullName,
  isActive,
  type PullRequest,
  type Repo,
  type Run,
  type TestSuite,
} from "../../shared/types.ts";
import { AGENT_RANGE } from "../../shared/ui.ts";
import { api } from "../api.ts";
import { AgentPanel } from "../components/AgentPanel.tsx";
import { CodeView } from "../components/CodeView.tsx";
import { Composer, type Start } from "../components/Composer.tsx";
import { ContactSheet, useScreenshots } from "../components/ContactSheet.tsx";
import { useConfirm } from "../components/Dialogs.tsx";
import { ErrorBox } from "../components/ErrorBox.tsx";
import { Glyph, type GlyphState, Mark } from "../components/Glyph.tsx";
import { Icon } from "../components/Icon.tsx";
import { JobTable } from "../components/JobTable.tsx";
import { ResizeHandle } from "../components/ResizeHandle.tsx";
import { Scenes } from "../components/Scenes.tsx";
import { Tabs } from "../components/Tabs.tsx";
import { shortcut } from "../desktop.ts";
import { hasShots, nextAction } from "../flow.ts";
import { formatWhen } from "../format.ts";
import { useAction, useLoad, useRun } from "../hooks.ts";
import { getLang, t } from "../i18n.ts";
import { setPrefs, usePrefs } from "../prefs.ts";

type TabId = "shots" | "tests" | "code" | "jobs";

/** PR 1 件。中央で画像とテストを確かめ、右で AI に頼む。上の 3 つの段で、作る、撮る、貼るを進める */
export function PullPage({
  repo,
  prNumber,
  pull,
  composer,
  onRunChanged,
}: {
  repo: Repo;
  prNumber: number;
  /** 一覧をまだ読んでいないか、閉じた PR なら undefined */
  pull: PullRequest | undefined;
  composer: RefObject<HTMLTextAreaElement | null>;
  onRunChanged: () => void;
}) {
  const { agentWidth } = usePrefs();
  // null なら、いま見るべきものを選んで出す
  const [chosenTab, setChosenTab] = useState<TabId | null>(null);
  const detail = useLoad(
    `${fullName(repo)}#${prNumber}`,
    () => api.pull(repo, prNumber),
    () => null,
  );
  const runs = detail.data?.runs ?? [];
  const latest = useRun(runs[0]?.id ?? null);
  // 画像を出すのは、撮れている実行のうちいちばん新しいもの。テストを作り直している間も前の画像を見られる
  const capturedId = runs.find((run) => run.shotCount > 0)?.id ?? null;
  const captured = useRun(capturedId === runs[0]?.id ? null : capturedId);
  const result = capturedId === runs[0]?.id ? latest : captured;
  const images = useScreenshots(result.data);

  const status = latest.data?.status;
  const previous = useRef(status);
  const { reload } = detail;
  useEffect(() => {
    if (previous.current !== undefined && status !== undefined && previous.current !== status) {
      reload();
      onRunChanged();
      // 終わったら、できたものを見せる
      if (!isActive(status)) setChosenTab(null);
    }
    if (status !== undefined) previous.current = status;
  }, [status, reload, onRunChanged]);

  const action = useAction();
  const { ask, dialog } = useConfirm();
  const busy =
    action.busy || (runs[0] !== undefined && isActive(latest.data?.status ?? runs[0].status));
  const isFork = pull?.isFork ?? false;
  const start: Start = (input, onStarted) => {
    const send = (): void =>
      void action
        .run(async () => {
          const defaults = { instruction: "", fresh: false, post: false, allowFork: isFork };
          await api.start(repo, prNumber, { ...defaults, ...input });
          reload();
          onRunChanged();
        })
        .then((ok) => ok && onStarted?.());
    if (!isFork) return send();
    ask({ message: t().start.forkMessage, confirmLabel: t().start.forkConfirm, onConfirm: send });
  };
  const post = useAction();
  const postShots = (run: Run): void =>
    void post
      .run(() => api.post(run.id))
      .then(() => {
        result.reload();
        // ジョブの一覧にも、貼ったことを出す
        showNew();
      });
  const showNew = (): void => {
    reload();
    onRunChanged();
  };

  const tests = detail.data?.tests ?? null;
  const ready = hasShots(tests);
  const stale = tests !== null && pull !== undefined && pull.headSha !== tests.headSha;
  const variantsChanged =
    tests !== null &&
    JSON.stringify(tests.variants) !== JSON.stringify(effectiveVariants(repo.settings.variants));
  const outdated = ready && (stale || variantsChanged);
  const next =
    detail.data === null
      ? null
      : nextAction({
          tests,
          outdated,
          latest: latest.data ?? runs[0] ?? null,
          result: result.data,
        });
  const shotCount = result.data?.shots.length ?? 0;
  const tab = chosenTab ?? (shotCount > 0 && next !== "run" ? "shots" : "tests");
  const thumbnail = (shotId: string): ReactNode => {
    const file = result.data?.shots.find((shot) => shot.shotId === shotId)?.file;
    const url = file === undefined ? null : images[file];
    return url ? <img src={url} alt="" /> : null;
  };

  return (
    <div className="workspace">
      <div className="editor">
        <PullHeader {...{ repo, prNumber, pull }} title={pull?.title ?? runs[0]?.prTitle}>
          {ready && <RunButton {...{ busy, start }} primary={next === "run"} />}
          {result.data !== null && shotCount > 0 && (
            <button
              type="button"
              data-variant={next === "post" ? "primary" : undefined}
              disabled={post.busy || isActive(result.data.status)}
              title={
                result.data.postedAt === null
                  ? t().post.about[repo.settings.postTo]
                  : t().post.replace
              }
              onClick={() => result.data !== null && postShots(result.data)}
            >
              <Icon name="up" size={14} />
              {post.busy
                ? t().post.submitting
                : result.data.postedAt === null
                  ? t().post.submit
                  : t().post.again}
            </button>
          )}
        </PullHeader>
        {detail.data !== null && (
          <Stages
            {...{ repo, tests, outdated }}
            posting={post.busy}
            latest={latest.data}
            result={result.data}
            onSelect={setChosenTab}
          />
        )}
        {post.error !== null && <ErrorBox error={post.error} />}
        {detail.error !== null && <ErrorBox error={detail.error} onRetry={reload} />}
        {action.error !== null && <ErrorBox error={action.error} />}
        {detail.data !== null && (
          <>
            <Tabs<TabId>
              tabs={[
                { id: "shots", label: t().run.shots, count: shotCount },
                { id: "tests", label: t().tests.title, count: tests?.plan.shots.length },
                { id: "code", label: t().tests.code, count: tests?.files.length },
                { id: "jobs", label: t().jobs.title, count: runs.length },
              ]}
              selected={tab}
              onSelect={setChosenTab}
            />
            <div
              className="editor-body"
              role="tabpanel"
              aria-labelledby={`tab-${tab}`}
              data-tab={tab}
            >
              {tab === "shots" &&
                (result.data !== null && shotCount > 0 ? (
                  <ContactSheet run={result.data} images={images} />
                ) : (
                  <Empty>{ready ? t().start.about : t().tests.none}</Empty>
                ))}
              {tab === "tests" && (
                <Tests {...{ tests, stale, variantsChanged, thumbnail }} busy={busy} />
              )}
              {tab === "code" &&
                (tests !== null && tests.files.length > 0 ? (
                  <CodeView files={tests.files} />
                ) : (
                  <Empty>{t().tests.none}</Empty>
                ))}
              {tab === "jobs" &&
                (runs.length > 0 ? (
                  <JobTable runs={runs} showPull={false} onFix={showNew} />
                ) : (
                  <Empty>{t().jobs.empty}</Empty>
                ))}
            </div>
          </>
        )}
      </div>

      <ResizeHandle
        label={t().shell.resizeAgent}
        side="right"
        width={agentWidth}
        range={AGENT_RANGE}
        onChange={(width) => setPrefs({ agentWidth: width })}
      />
      <AgentPanel
        run={latest.data}
        loading={detail.data === null || runs.length > 0}
        onChanged={latest.reload}
        onFix={showNew}
      >
        <Composer
          inputRef={composer}
          existing={ready}
          primary={next === "write"}
          {...{ outdated, busy, start }}
        />
      </AgentPanel>
      {dialog}
    </div>
  );
}

function PullHeader({
  repo,
  prNumber,
  pull,
  title,
  children,
}: {
  repo: Repo;
  prNumber: number;
  pull: PullRequest | undefined;
  title: string | undefined;
  /** 右端に置くボタン */
  children: ReactNode;
}) {
  const url = pull?.url ?? `https://github.com/${fullName(repo)}/pull/${prNumber}`;
  return (
    <header className="editor-head">
      <div className="editor-title">
        <h1>{title ?? `#${prNumber}`}</h1>
        <div className="toolbar">{children}</div>
      </div>
      <p className="editor-meta">
        <a className="external tabular" href={url} title={t().run.openPr}>
          #{prNumber}
          <Icon name="external" size={12} />
          <span className="visually-hidden">{t().run.openPr}</span>
        </a>
        {pull !== undefined && (
          <>
            <span>{pull.author}</span>
            <span className="branch" title={`${pull.baseRef} ← ${pull.headRef}`}>
              <Icon name="branch" size={14} />
              <code>{pull.headRef}</code>
            </span>
            <span>{t().pulls.files(pull.changedFiles)}</span>
            <span className="diffstat tabular">
              <ins>+{pull.additions}</ins> <del>−{pull.deletions}</del>
            </span>
          </>
        )}
      </p>
    </header>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <Mark size={48} />
      <p>{children}</p>
      <p className="faint">
        {t().agent.hint} <kbd>{shortcut("L")}</kbd>
      </p>
    </div>
  );
}

function Tests({
  tests,
  stale,
  variantsChanged,
  thumbnail,
  busy,
}: {
  tests: TestSuite | null;
  stale: boolean;
  variantsChanged: boolean;
  thumbnail: (shotId: string) => ReactNode;
  busy: boolean;
}) {
  const text = t().tests;
  if (tests === null) return <Empty>{busy ? text.writing : text.none}</Empty>;
  if (!hasShots(tests)) {
    return (
      <div className="notice">
        <p>
          <strong>{text.skipped}</strong>
        </p>
        <p>{tests.plan.skipReason}</p>
      </div>
    );
  }
  return (
    <>
      {(stale || variantsChanged) && (
        <div className="notice" data-tone="warn">
          {stale && <p>{text.stale}</p>}
          {variantsChanged && <p>{text.variantsChanged}</p>}
        </div>
      )}
      {tests.plan.suspectedBug !== "" && (
        <div className="notice" data-tone="warn">
          <p>
            <strong>{text.bug}</strong>
          </p>
          <p>{tests.plan.suspectedBug}</p>
        </div>
      )}
      <Scenes suite={tests} thumbnail={thumbnail} />
    </>
  );
}

/** 書いてあるテストを流す。続けて貼るかどうかを、ボタンに付けて選ぶ */
function RunButton({ busy, primary, start }: { busy: boolean; primary: boolean; start: Start }) {
  const [thenPost, setThenPost] = useState(false);
  const text = t().start;
  return (
    <>
      <label className="chip" title={text.thenPost}>
        <input type="checkbox" checked={thenPost} onChange={(e) => setThenPost(e.target.checked)} />
        <Icon name={thenPost ? "check" : "plus"} size={12} />
        {t().tests.postShort}
      </label>
      <button
        type="button"
        data-variant={primary ? "primary" : undefined}
        disabled={busy}
        title={busy ? text.running : text.about}
        onClick={() => start({ kind: "test", post: thenPost })}
      >
        <Icon name="play" size={14} />
        {text.submit}
      </button>
    </>
  );
}

function Stage({
  title,
  detail,
  state,
  onSelect,
}: {
  title: string;
  detail: string;
  state: GlyphState;
  /** 押すと、その段の中身を下に出す */
  onSelect: () => void;
}) {
  return (
    <li data-state={state}>
      <button type="button" title={detail} onClick={onSelect}>
        <Glyph state={state} size={18} />
        <span className="stage-title">{title}</span>
        <span className="stage-detail clip">{detail}</span>
      </button>
    </li>
  );
}

/** 作る、撮る、貼る。それぞれがどこまで済んだか */
function Stages({
  repo,
  tests,
  outdated,
  posting,
  latest,
  result,
  onSelect,
}: {
  repo: Repo;
  tests: TestSuite | null;
  outdated: boolean;
  posting: boolean;
  latest: Run | null;
  /** 画像を撮れた実行。無ければ null */
  result: Run | null;
  onSelect: (tab: TabId) => void;
}) {
  const text = t();
  const lang = getLang();
  const ready = hasShots(tests);
  const step = latest !== null && latest.status === "running" ? latest.step : null;
  const writing = step === "write" || step === "review";
  const testing = step === "setup" || step === "test";
  const captured = result !== null && result.shots.length > 0;
  const failedToRun = latest?.status === "failed" && latest.kind === "test";

  const testsStage = (): { state: GlyphState; detail: string } => {
    if (writing) return { state: "running", detail: text.step[step] };
    if (tests === null) return { state: "empty", detail: text.tests.notYet };
    if (!ready) return { state: "skipped", detail: text.status.skipped };
    if (outdated) return { state: "needs_attention", detail: text.tests.outdated };
    const when = formatWhen(tests.writtenAt, lang);
    return { state: "succeeded", detail: text.tests.writtenFor(tests.headSha.slice(0, 7), when) };
  };
  const shotsStage = (): { state: GlyphState; detail: string } => {
    if (testing) return { state: "running", detail: text.step[step] };
    const detail = captured
      ? text.start.captured(
          result.shots.length,
          formatWhen(result.finishedAt ?? result.createdAt, lang),
        )
      : ready
        ? text.start.notYet
        : text.start.needTests;
    return { state: failedToRun ? "failed" : captured ? "succeeded" : "empty", detail };
  };
  const postStage = (): { state: GlyphState; detail: string } => {
    if (posting || step === "post") return { state: "running", detail: text.post.submitting };
    if (!captured) return { state: "empty", detail: text.post.needShots };
    if (result.postedAt === null) {
      return { state: "empty", detail: text.post.about[repo.settings.postTo] };
    }
    return { state: "posted", detail: text.post.posted(formatWhen(result.postedAt, lang)) };
  };
  return (
    <ol className="stages">
      <Stage title={text.tests.title} {...testsStage()} onSelect={() => onSelect("tests")} />
      <Stage title={text.start.title} {...shotsStage()} onSelect={() => onSelect("shots")} />
      <Stage title={text.post.title} {...postStage()} onSelect={() => onSelect("shots")} />
    </ol>
  );
}

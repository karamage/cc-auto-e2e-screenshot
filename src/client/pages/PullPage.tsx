import { useEffect, useRef, useState } from "react";
import {
  effectiveVariants,
  fullName,
  isActive,
  type PullRequest,
  type Repo,
  type Run,
  type StartRunInput,
  type TestSuite,
} from "../../shared/types.ts";
import { api } from "../api.ts";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { ContactSheet } from "../components/ContactSheet.tsx";
import { ErrorBox } from "../components/ErrorBox.tsx";
import { JobTable } from "../components/JobTable.tsx";
import { RunStatus } from "../components/RunStatus.tsx";
import { TestSuiteView } from "../components/TestSuiteView.tsx";
import { formatWhen } from "../format.ts";
import { useAction, useLoad, useRun } from "../hooks.ts";
import { t, useLang } from "../i18n.ts";
import { jobHref } from "../route.ts";

type Start = (input: Pick<StartRunInput, "kind"> & Partial<StartRunInput>) => Promise<boolean>;

/** PR 1 件。テストを作って中身を確かめ、実行して画像を確かめ、PR に貼るまでを、上から順に並べる */
export function PullPage({
  repo,
  prNumber,
  pull,
  onRunChanged,
}: {
  repo: Repo;
  prNumber: number;
  /** 一覧をまだ読んでいないか、閉じた PR なら undefined */
  pull: PullRequest | undefined;
  onRunChanged: () => void;
}) {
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

  const status = latest.data?.status;
  const previous = useRef(status);
  const { reload } = detail;
  useEffect(() => {
    if (previous.current !== undefined && status !== undefined && previous.current !== status) {
      reload();
      onRunChanged();
    }
    if (status !== undefined) previous.current = status;
  }, [status, reload, onRunChanged]);

  const action = useAction();
  const busy =
    action.busy || (runs[0] !== undefined && isActive(latest.data?.status ?? runs[0].status));
  const isFork = pull?.isFork ?? false;
  // fork の PR は、ボタンの側で確かめてから呼ぶ
  const start: Start = (input) =>
    action.run(async () => {
      const defaults = { instruction: "", fresh: false, post: false, allowFork: isFork };
      await api.start(repo, prNumber, { ...defaults, ...input });
      reload();
      onRunChanged();
    });
  const showNew = (): void => {
    reload();
    onRunChanged();
  };
  const url = pull?.url ?? `https://github.com/${fullName(repo)}/pull/${prNumber}`;
  const tests = detail.data?.tests ?? null;

  return (
    <div className="page">
      <header className="page-head">
        <h1>{pull?.title ?? runs[0]?.prTitle ?? `#${prNumber}`}</h1>
        <p className="pull-meta">
          <a className="mono" href={url}>
            #{prNumber}
          </a>
          {pull !== undefined && (
            <>
              <span>{pull.author}</span>
              <code>
                {pull.baseRef} ← {pull.headRef}
              </code>
              <span>
                {t().pulls.files(pull.changedFiles)} +{pull.additions} −{pull.deletions}
              </span>
            </>
          )}
          <a href={url}>{t().run.openPr}</a>
        </p>
      </header>

      {detail.error !== null && <ErrorBox error={detail.error} onRetry={reload} />}
      {action.error !== null && <ErrorBox error={action.error} />}
      {latest.data !== null && (
        <RunStatus run={latest.data} onChanged={latest.reload} onFix={showNew}>
          <a className="button" href={jobHref(latest.data.id)}>
            {t().jobs.open}
          </a>
        </RunStatus>
      )}
      {detail.data !== null && (
        <>
          <Tests {...{ repo, pull, tests, isFork, busy, start }} />
          <Execute {...{ isFork, busy, start }} ready={hasShots(tests)} result={result.data} />
          <Post
            // 別の実行の画像に替わったら、前の失敗を残さない
            key={capturedId}
            repo={repo}
            run={result.data}
            onChanged={() => {
              result.reload();
              // ジョブの一覧にも、貼ったことを出す
              reload();
              onRunChanged();
            }}
          />
        </>
      )}
      {runs.length > 0 && (
        <section>
          <h2>{t().jobs.ofPull}</h2>
          <JobTable runs={runs} showPull={false} onFix={showNew} />
        </section>
      )}
    </div>
  );
}

function hasShots(tests: TestSuite | null): boolean {
  return tests !== null && tests.plan.shots.length > 0;
}

function StartButton({
  isFork,
  busy,
  primary,
  label,
  onStart,
}: {
  isFork: boolean;
  busy: boolean;
  primary: boolean;
  label: string;
  onStart: () => void;
}) {
  return (
    <ConfirmButton
      message={t().start.forkMessage}
      confirmLabel={t().start.forkConfirm}
      required={isFork}
      disabled={busy}
      variant={primary ? "primary" : undefined}
      onConfirm={onStart}
    >
      {label}
    </ConfirmButton>
  );
}

function Tests({
  repo,
  pull,
  tests,
  isFork,
  busy,
  start,
}: {
  repo: Repo;
  pull: PullRequest | undefined;
  tests: TestSuite | null;
  isFork: boolean;
  busy: boolean;
  start: Start;
}) {
  const lang = useLang();
  const text = t().tests;
  const ready = hasShots(tests);
  const stale = tests !== null && pull !== undefined && pull.headSha !== tests.headSha;
  const variantsChanged =
    tests !== null &&
    JSON.stringify(tests.variants) !== JSON.stringify(effectiveVariants(repo.settings.variants));
  return (
    <section className="stage" aria-labelledby="tests-heading">
      <h2 id="tests-heading">{text.title}</h2>
      {tests === null && <p>{text.none}</p>}
      {tests !== null && !ready && (
        <div className="notice">
          <p>{text.skipped}</p>
          <p>{tests.plan.skipReason}</p>
        </div>
      )}
      {tests !== null && ready && (
        <>
          <p className="muted">
            {text.writtenFor(tests.headSha.slice(0, 7), formatWhen(tests.writtenAt, lang))}
          </p>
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
          <TestSuiteView suite={tests} />
        </>
      )}
      {ready ? (
        <details className="edit-tests" open={stale || variantsChanged}>
          <summary>{text.edit}</summary>
          <WriteForm
            {...{ isFork, busy, start }}
            // 直すところが何も無いのに押せると、何もせずに終わるジョブができる
            existing
            outdated={stale || variantsChanged}
          />
        </details>
      ) : (
        <WriteForm {...{ isFork, busy, start }} existing={false} outdated={false} />
      )}
    </section>
  );
}

function WriteForm({
  isFork,
  busy,
  start,
  existing,
  outdated,
}: {
  isFork: boolean;
  busy: boolean;
  start: Start;
  existing: boolean;
  outdated: boolean;
}) {
  const [instruction, setInstruction] = useState("");
  const [fresh, setFresh] = useState(false);
  const [thenRun, setThenRun] = useState(false);
  const [thenPost, setThenPost] = useState(false);
  const text = t().tests;
  const label = !existing
    ? text.create
    : fresh
      ? text.recreate
      : instruction.trim() === ""
        ? text.sync
        : text.revise;
  const nothingToDo = existing && !fresh && !outdated && instruction.trim() === "";
  return (
    <div className="write-form">
      <label className="field">
        <span>{existing ? text.reviseInstruction : text.instruction}</span>
        <textarea
          rows={2}
          value={instruction}
          placeholder={text.placeholder}
          onChange={(e) => setInstruction(e.target.value)}
        />
      </label>
      {existing && (
        <label className="check">
          <input type="checkbox" checked={fresh} onChange={(e) => setFresh(e.target.checked)} />
          {text.fresh}
        </label>
      )}
      <label className="check">
        <input type="checkbox" checked={thenRun} onChange={(e) => setThenRun(e.target.checked)} />
        {text.thenRun}
      </label>
      {thenRun && <ThenPost checked={thenPost} onChange={setThenPost} />}
      <div className="actions">
        <StartButton
          {...{ isFork, label }}
          busy={busy || nothingToDo}
          primary={!existing || outdated}
          onStart={() =>
            void start({
              kind: thenRun ? "all" : "write",
              post: thenRun && thenPost,
              ...{ instruction, fresh },
            }).then((ok) => {
              if (!ok) return;
              setInstruction("");
              setFresh(false);
            })
          }
        />
      </div>
    </div>
  );
}

function ThenPost({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {t().start.thenPost}
    </label>
  );
}

function Execute({
  isFork,
  busy,
  start,
  ready,
  result,
}: {
  isFork: boolean;
  busy: boolean;
  start: Start;
  ready: boolean;
  result: Run | null;
}) {
  const [thenPost, setThenPost] = useState(false);
  const text = t().start;
  return (
    <section className="stage" aria-labelledby="run-heading">
      <h2 id="run-heading">{text.title}</h2>
      <p>{ready ? text.about : text.needTests}</p>
      {ready && (
        <>
          <ThenPost checked={thenPost} onChange={setThenPost} />
          <div className="actions">
            <StartButton
              {...{ isFork, busy }}
              primary
              label={text.submit}
              onStart={() => void start({ kind: "test", post: thenPost })}
            />
            {busy && <span className="muted">{text.running}</span>}
          </div>
        </>
      )}
      {result !== null && result.shots.length > 0 && <ContactSheet run={result} />}
    </section>
  );
}

/** 撮れた画像を確かめたあとに、PR に貼る */
function Post({
  repo,
  run,
  onChanged,
}: {
  repo: Repo;
  /** 画像を撮れた実行。無ければ null */
  run: Run | null;
  onChanged: () => void;
}) {
  const lang = useLang();
  const post = useAction();
  const text = t().post;
  const ready = run !== null && run.shots.length > 0;
  return (
    <section className="stage" aria-labelledby="post-heading">
      <h2 id="post-heading">{text.title}</h2>
      <p>{ready ? text.about[repo.settings.postTo] : text.needShots}</p>
      {ready && run.postedAt !== null && <p className="muted">{text.replace}</p>}
      {post.error !== null && <ErrorBox error={post.error} />}
      {ready && (
        <div className="actions">
          <button
            type="button"
            data-variant={run.postedAt === null ? "primary" : undefined}
            disabled={post.busy || isActive(run.status)}
            onClick={() => void post.run(() => api.post(run.id)).then(onChanged)}
          >
            {post.busy ? text.submitting : run.postedAt === null ? text.submit : text.again}
          </button>
          {run.postedAt !== null && (
            <span className="muted">{text.posted(formatWhen(run.postedAt, lang))}</span>
          )}
        </div>
      )}
    </section>
  );
}

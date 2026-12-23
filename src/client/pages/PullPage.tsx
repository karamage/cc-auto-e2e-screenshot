import { useEffect, useRef, useState } from "react";
import {
  fullName,
  isActive,
  type PullRequest,
  type Repo,
  type Run,
  RUN_STEPS,
  type TestFile,
  type TestRound,
} from "../../shared/types.ts";
import { api } from "../api.ts";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { ContactSheet } from "../components/ContactSheet.tsx";
import { ErrorBox } from "../components/ErrorBox.tsx";
import { StatusMark } from "../components/StatusMark.tsx";
import { formatElapsed, formatWhen } from "../format.ts";
import { useAction, useLoad } from "../hooks.ts";
import { t, useLang } from "../i18n.ts";

const POLL_MS = 1000;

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
  const lang = useLang();
  const detail = useLoad(
    `${fullName(repo)}#${prNumber}`,
    () => api.pull(repo, prNumber),
    () => null,
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const runs = detail.data?.runs ?? [];
  const runId = chosen ?? runs[0]?.id ?? null;
  const run = useLoad(
    `run:${runId}`,
    () => (runId === null ? Promise.resolve(null) : api.run(runId)),
    (data) => (data !== null && isActive(data.status) ? POLL_MS : null),
  );
  const status = run.data?.status;
  // 状態が変わったら、履歴とテストのコードと左の一覧も読み直す
  const previous = useRef(status);
  const { reload } = detail;
  useEffect(() => {
    if (previous.current !== undefined && status !== undefined && previous.current !== status) {
      reload();
      onRunChanged();
    }
    if (status !== undefined) previous.current = status;
  }, [status, reload, onRunChanged]);

  const busy = runs.some((r) => isActive(r.status)) || (status !== undefined && isActive(status));
  const url = pull?.url ?? `https://github.com/${fullName(repo)}/pull/${prNumber}`;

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

      <StartForm
        repo={repo}
        prNumber={prNumber}
        isFork={pull?.isFork ?? false}
        hasRuns={runs.length > 0}
        busy={busy}
        onStarted={(started) => {
          setChosen(started.id);
          detail.reload();
          onRunChanged();
        }}
      />

      {detail.error !== null && <ErrorBox error={detail.error} onRetry={detail.reload} />}
      {run.error !== null && <ErrorBox error={run.error} onRetry={run.reload} />}
      {runs.length > 1 && (
        <label className="history">
          <span>{t().run.history}</span>
          <select value={runId ?? ""} onChange={(e) => setChosen(e.target.value)}>
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                {formatWhen(r.createdAt, lang)} {t().status[r.status]}
              </option>
            ))}
          </select>
        </label>
      )}
      {run.data !== null && (
        <RunView key={run.data.id} repo={repo} run={run.data} onChanged={run.reload} />
      )}
      {detail.data !== null && detail.data.testFiles.length > 0 && (
        <TestFiles files={detail.data.testFiles} />
      )}
    </div>
  );
}

function StartForm({
  repo,
  prNumber,
  isFork,
  hasRuns,
  busy,
  onStarted,
}: {
  repo: Repo;
  prNumber: number;
  isFork: boolean;
  hasRuns: boolean;
  busy: boolean;
  onStarted: (run: Run) => void;
}) {
  const [instruction, setInstruction] = useState("");
  const [fresh, setFresh] = useState(false);
  const action = useAction();
  const text = t().start;
  const start = (): void => {
    void action.run(async () => {
      onStarted(await api.start(repo, prNumber, { instruction, fresh, allowFork: isFork }));
      setInstruction("");
      setFresh(false);
    });
  };
  return (
    <section className="start" aria-labelledby="start-heading">
      <h2 id="start-heading">{text.title}</h2>
      <p>{repo.settings.autoPost ? text.auto : text.manual}</p>
      <label className="field">
        <span>{text.instruction}</span>
        <textarea
          rows={2}
          value={instruction}
          placeholder={text.placeholder}
          onChange={(e) => setInstruction(e.target.value)}
        />
      </label>
      {hasRuns && (
        <label className="check">
          <input type="checkbox" checked={fresh} onChange={(e) => setFresh(e.target.checked)} />
          {text.fresh}
        </label>
      )}
      {action.error !== null && <ErrorBox error={action.error} />}
      <div className="actions">
        <ConfirmButton
          message={text.forkMessage}
          confirmLabel={text.forkConfirm}
          required={isFork}
          disabled={busy || action.busy}
          variant="primary"
          onConfirm={start}
        >
          {hasRuns ? text.again : text.submit}
        </ConfirmButton>
        {busy && <span className="muted">{text.running}</span>}
      </div>
    </section>
  );
}

/** 動いている間、経過時間を進める */
function Elapsed({ run }: { run: Run }) {
  const [now, setNow] = useState(Date.now());
  const active = run.finishedAt === null;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return <>{formatElapsed(run.startedAt ?? run.createdAt, run.finishedAt, now)}</>;
}

function Steps({ repo, run }: { repo: Repo; run: Run }) {
  // 動いている間は、設定で省く段階を出さない
  const steps = RUN_STEPS.filter(
    (step) =>
      run.doneSteps.includes(step) ||
      run.step === step ||
      (isActive(run.status) &&
        (step !== "review" || repo.settings.reviewTests) &&
        (step !== "post" || repo.settings.autoPost)),
  );
  return (
    <ol className="steps">
      {steps.map((step) => {
        const state = run.doneSteps.includes(step)
          ? "done"
          : run.step !== step
            ? "todo"
            : run.status === "running"
              ? "now"
              : "stopped";
        return (
          <li key={step} data-state={state} aria-current={state === "now" ? "step" : undefined}>
            {t().step[step]}
          </li>
        );
      })}
    </ol>
  );
}

function RunView({ repo, run, onChanged }: { repo: Repo; run: Run; onChanged: () => void }) {
  const lang = useLang();
  const cancel = useAction();
  const post = useAction();
  const [stopping, setStopping] = useState(false);
  const text = t().run;
  const active = isActive(run.status);
  const tone =
    run.status === "failed" ? "bad" : run.status === "needs_attention" ? "warn" : undefined;
  const actionError = cancel.error ?? post.error;

  return (
    <article className="run">
      <header className="run-head">
        <StatusMark run={run} />
        <dl>
          <div>
            <dt>{text.elapsed}</dt>
            <dd>
              <Elapsed run={run} />
            </dd>
          </div>
          <div>
            <dt>{text.cost}</dt>
            <dd>${run.costUsd.toFixed(2)}</dd>
          </div>
          {run.headSha !== null && (
            <div>
              <dt>{text.commit}</dt>
              <dd>{run.headSha.slice(0, 7)}</dd>
            </div>
          )}
        </dl>
        {active && (
          <button
            type="button"
            disabled={stopping}
            onClick={() => {
              setStopping(true);
              void cancel
                .run(() => api.cancel(run.id))
                .then((ok) => {
                  if (!ok) setStopping(false);
                  onChanged();
                });
            }}
          >
            {stopping ? text.stopping : text.stop}
          </button>
        )}
        {!active && run.shots.length > 0 && (
          <button
            type="button"
            data-variant={run.postedAt === null ? "primary" : undefined}
            disabled={post.busy}
            onClick={() => void post.run(() => api.post(run.id)).then(onChanged)}
          >
            {post.busy ? text.posting : run.postedAt === null ? text.post : text.repost}
          </button>
        )}
      </header>

      <Steps repo={repo} run={run} />

      {actionError !== null && <ErrorBox error={actionError} />}
      {run.message !== null && (
        <div className="notice" data-tone={tone}>
          <p>{run.message}</p>
          {run.detail && (
            <details open={run.status === "needs_attention"}>
              <summary>{t().detail}</summary>
              <pre>{run.detail}</pre>
            </details>
          )}
        </div>
      )}
      {run.postedAt !== null && (
        <p className="muted">{text.posted(formatWhen(run.postedAt, lang))}</p>
      )}
      {run.instruction !== "" && (
        <p>
          <strong>{text.instruction}</strong> {run.instruction}
        </p>
      )}

      {run.shots.length > 0 && <ContactSheet run={run} />}
      {run.plan !== null && run.plan.notes !== "" && (
        <section>
          <h2>{text.notes}</h2>
          <p className="prose">{run.plan.notes}</p>
        </section>
      )}
      {run.rounds.length > 0 && <Rounds rounds={run.rounds} />}
      <Log lines={run.log} open={active || run.shots.length === 0} />
    </article>
  );
}

function Rounds({ rounds }: { rounds: TestRound[] }) {
  const text = t().run;
  return (
    <section>
      <h2>{text.rounds}</h2>
      <ol className="rounds">
        {rounds.map((round) => (
          <li key={round.round}>
            <p>
              <strong>{text.round(round.round)}</strong> {text.passed(round.passed.length)}
              {round.failed.length > 0 && `, ${text.failed(round.failed.length)}`}
              {round.missingShots.length > 0 && `, ${text.missing(round.missingShots.length)}`}
            </p>
            {round.judgement !== null && (
              <p>
                {t().cause[round.judgement.cause]}: {round.judgement.reason}
              </p>
            )}
            {round.failed.length > 0 && (
              <details>
                <summary>{t().detail}</summary>
                <pre>
                  {round.failed
                    .map((f) => [f.title, f.error, ...f.browserErrors].join("\n"))
                    .join("\n\n")}
                </pre>
              </details>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Log({ lines, open }: { lines: string[]; open: boolean }) {
  const ref = useRef<HTMLPreElement>(null);
  const follow = useRef(true);
  // 下端を見ている間だけ、新しい行に合わせて送る。上を読んでいる人の位置は動かさない
  useEffect(() => {
    if (follow.current && ref.current !== null) ref.current.scrollTop = ref.current.scrollHeight;
  }, [lines.length]);
  return (
    <details className="log" open={open}>
      <summary>{t().run.log}</summary>
      <pre
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {lines.length === 0 ? t().run.emptyLog : lines.join("\n")}
      </pre>
    </details>
  );
}

function TestFiles({ files }: { files: TestFile[] }) {
  return (
    <section>
      <h2>{t().run.tests}</h2>
      {files.map((file) => (
        <details key={file.path} className="test-file">
          <summary className="mono">{file.path}</summary>
          <pre>{file.content ?? t().run.tooLarge}</pre>
        </details>
      ))}
    </section>
  );
}

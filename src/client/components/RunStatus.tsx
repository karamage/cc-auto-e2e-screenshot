import { type ReactNode, useState } from "react";
import { canFix, isActive, type Run } from "../../shared/types.ts";
import { api } from "../api.ts";
import { useAction } from "../hooks.ts";
import { t } from "../i18n.ts";
import { jobTitle } from "../format.ts";
import { Elapsed } from "./Elapsed.tsx";
import { ErrorBox } from "./ErrorBox.tsx";
import { FixButton } from "./FixButton.tsx";
import { StatusMark } from "./StatusMark.tsx";

/** 1 件のジョブの状態。どの段階にいて、いま何をしていて、テストがどこまで進んだかを出す */
export function RunStatus({
  run,
  onChanged,
  onFix,
  children,
}: {
  run: Run;
  onChanged: () => void;
  /** 直すジョブが始まったあとに呼ぶ */
  onFix: (next: Run) => void;
  /** 見出しの右端に足すボタン */
  children?: ReactNode;
}) {
  const text = t().run;
  const active = isActive(run.status);
  const title = jobTitle(run);
  const tone =
    run.status === "failed" ? "bad" : run.status === "needs_attention" ? "warn" : undefined;
  return (
    <section className="run-status" aria-label={title}>
      <header className="run-head">
        <h2>{title}</h2>
        <StatusMark run={run} />
        <dl>
          <div>
            <dt>{text.elapsed}</dt>
            <dd>
              <Elapsed from={run.startedAt ?? run.createdAt} to={run.finishedAt} />
            </dd>
          </div>
          <div>
            <dt>{text.cost}</dt>
            <dd className="mono">${run.costUsd.toFixed(2)}</dd>
          </div>
          {run.headSha !== null && (
            <div>
              <dt>{text.commit}</dt>
              <dd className="mono">{run.headSha.slice(0, 7)}</dd>
            </div>
          )}
        </dl>
        {children}
        {active && <StopButton run={run} onChanged={onChanged} />}
      </header>

      <Steps run={run} />

      {active && (
        <p className="activity" role="status">
          <strong>{text.now}</strong>
          <span className="mono">
            {run.status === "queued" ? text.waiting : (run.activity ?? "…")}
          </span>
        </p>
      )}
      {run.progress !== null && <Progress progress={run.progress} />}

      {run.message !== null && (
        <div className="notice" data-tone={tone}>
          <div className="notice-head">
            <p>{run.message}</p>
            {canFix(run) && <FixButton key={run.id} run={run} primary onFix={onFix} />}
          </div>
          {run.detail && (
            <details open={run.status === "needs_attention"}>
              <summary>{t().detail}</summary>
              <pre>{run.detail}</pre>
            </details>
          )}
        </div>
      )}
    </section>
  );
}

export function StopButton({ run, onChanged }: { run: { id: string }; onChanged: () => void }) {
  const { busy, error, run: act } = useAction();
  // 止めるように頼んでから、動いているコマンドが終わるまでは数秒かかる
  const [stopping, setStopping] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={busy || stopping}
        onClick={() =>
          void act(() => api.cancel(run.id)).then((ok) => {
            setStopping(ok);
            onChanged();
          })
        }
      >
        {busy || stopping ? t().run.stopping : t().run.stop}
      </button>
      {error !== null && <ErrorBox error={error} />}
    </>
  );
}

function Steps({ run }: { run: Run }) {
  const active = isActive(run.status);
  // 終わったあとは、通った段階だけを出す
  const steps = active ? run.planned : run.steps.map((record) => record.step);
  return (
    <ol className="steps">
      {steps.map((step) => {
        const record = run.steps.find((r) => r.step === step);
        const state =
          record === undefined
            ? "todo"
            : record.finishedAt !== null
              ? "done"
              : active
                ? "now"
                : "stopped";
        return (
          <li key={step} data-state={state} aria-current={state === "now" ? "step" : undefined}>
            {t().step[step]}
            {record !== undefined && (
              <Elapsed from={record.startedAt} to={record.finishedAt ?? run.finishedAt} />
            )}
          </li>
        );
      })}
    </ol>
  );
}

function Progress({ progress }: { progress: NonNullable<Run["progress"]> }) {
  const text = t().run;
  const done = progress.tests.filter((x) => x.ms !== null).length;
  return (
    <div className="test-progress">
      <p>{text.progress(done, progress.tests.length)}</p>
      <ul>
        {progress.tests.map((test) => (
          <li key={test.id} data-status={test.status}>
            <span className="test-status">{text.testStatus[test.status]}</span>
            <span>{test.title}</span>
            {test.ms !== null && <span className="mono muted">{(test.ms / 1000).toFixed(1)}s</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

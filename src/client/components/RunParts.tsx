import { canFix, isActive, type Run, type RunStep } from "../../shared/types.ts";
import { t } from "../i18n.ts";
import { Elapsed } from "./Elapsed.tsx";
import { FixButton } from "./FixButton.tsx";

type StepState = "todo" | "now" | "done" | "stopped";

function stepsOf(run: Run) {
  const active = isActive(run.status);
  // 終わったあとは、通った段階だけを出す
  const steps: RunStep[] = active ? run.planned : run.steps.map((record) => record.step);
  return steps.map((step) => {
    const record = run.steps.find((r) => r.step === step);
    const state: StepState =
      record === undefined
        ? "todo"
        : record.finishedAt !== null
          ? "done"
          : active
            ? "now"
            : "stopped";
    return { step, record, state };
  });
}

/** どの段階にいるかを 1 本の帯で出す。文字で出すのは、いまの段階だけ */
export function StepBar({ run }: { run: Run }) {
  const steps = stepsOf(run);
  const now = steps.findIndex(({ state }) => state === "now" || state === "stopped");
  const current = steps[now];
  return (
    <div className="step-bar" data-status={run.status}>
      <ol>
        {steps.map(({ step, state }) => (
          <li
            key={step}
            data-state={state}
            title={t().step[step]}
            aria-current={state === "now" ? "step" : undefined}
          >
            <span className="visually-hidden">{t().step[step]}</span>
          </li>
        ))}
      </ol>
      {current?.record !== undefined && (
        <p data-state={current.state}>
          <span>{t().step[current.step]}</span>
          <span className="faint tabular">
            {now + 1} / {steps.length}
          </span>
          <Elapsed from={current.record.startedAt} to={run.finishedAt} />
        </p>
      )}
    </div>
  );
}

/** 段階ごとの時間 */
export function StepList({ run }: { run: Run }) {
  return (
    <ol className="step-list" data-status={run.status}>
      {stepsOf(run).map(({ step, record, state }) => (
        <li key={step} data-state={state} aria-current={state === "now" ? "step" : undefined}>
          <span>{t().step[step]}</span>
          {record !== undefined && (
            <Elapsed from={record.startedAt} to={record.finishedAt ?? run.finishedAt} />
          )}
        </li>
      ))}
    </ol>
  );
}

/** テスト 1 件ずつの状態。1 件を 1 つの目盛りにする */
export function TestBar({ progress }: { progress: NonNullable<Run["progress"]> }) {
  const text = t().run;
  const done = progress.tests.filter((test) => test.ms !== null).length;
  const now = progress.tests.find((test) => test.status === "running");
  return (
    <div className="test-bar">
      <p>
        <span className="tabular">{text.progress(done, progress.tests.length)}</span>
        {now !== undefined && <span className="clip muted">{now.title}</span>}
      </p>
      <ul aria-hidden="true">
        {progress.tests.map((test) => (
          <li key={test.id} data-status={test.status} title={test.title} />
        ))}
      </ul>
    </div>
  );
}

export function TestList({ progress }: { progress: NonNullable<Run["progress"]> }) {
  const text = t().run;
  return (
    <ul className="test-list">
      {progress.tests.map((test) => (
        <li key={test.id} data-status={test.status}>
          <span className="test-status">{text.testStatus[test.status]}</span>
          <span className="test-title">{test.title}</span>
          {test.ms !== null && (
            <span className="tabular faint">{(test.ms / 1000).toFixed(1)}s</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** 失敗や要対応の理由と、その先の手段 */
export function RunMessage({ run, onFix }: { run: Run; onFix: (next: Run) => void }) {
  if (run.message === null) return null;
  const tone =
    run.status === "failed" ? "bad" : run.status === "needs_attention" ? "warn" : undefined;
  return (
    <div className="notice" data-tone={tone}>
      <p>{run.message}</p>
      {run.detail && (
        <details open={run.status === "needs_attention"}>
          <summary>{t().detail}</summary>
          <pre>{run.detail}</pre>
        </details>
      )}
      {canFix(run) && <FixButton key={run.id} run={run} primary onFix={onFix} />}
    </div>
  );
}

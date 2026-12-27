import type { ReactNode } from "react";
import { isActive, type Run } from "../../shared/types.ts";
import { jobTitle } from "../format.ts";
import { t } from "../i18n.ts";
import { jobHref } from "../route.ts";
import { Elapsed } from "./Elapsed.tsx";
import { Icon } from "./Icon.tsx";
import { RunMessage, StepBar, TestBar } from "./RunParts.tsx";
import { StatusMark } from "./StatusMark.tsx";
import { StopButton } from "./StopButton.tsx";
import { Transcript } from "./Transcript.tsx";

/** PR の画面の右側。いちばん新しいジョブの経過を見ながら、次の指示を書く */
export function AgentPanel({
  run,
  loading,
  onChanged,
  onFix,
  children,
}: {
  run: Run | null;
  loading: boolean;
  onChanged: () => void;
  onFix: (next: Run) => void;
  /** 下端に置く、指示を書く欄 */
  children: ReactNode;
}) {
  const text = t().run;
  const active = run !== null && isActive(run.status);
  return (
    <section className="agent" aria-label={t().agent.title}>
      {run === null ? (
        <div className="agent-empty">
          {!loading && (
            <>
              <h2>{t().agent.emptyTitle}</h2>
              <p className="muted">{t().agent.empty}</p>
            </>
          )}
        </div>
      ) : (
        <>
          <header className="agent-head">
            <div className="agent-title">
              <h2>{jobTitle(run)}</h2>
              <StatusMark run={run} />
              <span className="spacer" />
              {active && <StopButton key={run.id} run={run} onChanged={onChanged} />}
              <a
                className="icon-button"
                href={jobHref(run.id)}
                title={t().jobs.open}
                aria-label={t().jobs.open}
              >
                <Icon name="external" />
              </a>
            </div>
            <StepBar run={run} />
          </header>
          <Transcript key={run.id} runId={run.id} active={active} omit={run.message}>
            {run.instruction !== "" && <p className="log-user">{run.instruction}</p>}
            {run.status === "queued" && <p className="muted">{text.waiting}</p>}
          </Transcript>
          <div className="agent-state">
            {active && run.progress !== null && <TestBar progress={run.progress} />}
            {active && run.progress === null && run.activity !== null && (
              <p className="activity" role="status">
                <span className="clip">{run.activity}</span>
              </p>
            )}
            <RunMessage run={run} onFix={onFix} />
            <p className="agent-meta">
              <span>
                {text.elapsed} <Elapsed from={run.startedAt ?? run.createdAt} to={run.finishedAt} />
              </span>
              <span title={text.cost}>
                {t().jobs.cost} <span className="tabular">${run.costUsd.toFixed(2)}</span>
              </span>
              {run.headSha !== null && (
                <span>
                  {text.commit} <code>{run.headSha.slice(0, 7)}</code>
                </span>
              )}
            </p>
          </div>
        </>
      )}
      {children}
    </section>
  );
}

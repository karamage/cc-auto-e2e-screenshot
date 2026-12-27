import { useState } from "react";
import { isActive, LOG_KINDS, type LogKind, type Run } from "../../shared/types.ts";
import { api } from "../api.ts";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { ContactSheet, useScreenshots } from "../components/ContactSheet.tsx";
import { Elapsed } from "../components/Elapsed.tsx";
import { ErrorBox } from "../components/ErrorBox.tsx";
import { Icon } from "../components/Icon.tsx";
import { Rounds } from "../components/Rounds.tsx";
import { RunMessage, StepList, TestList } from "../components/RunParts.tsx";
import { StatusMark } from "../components/StatusMark.tsx";
import { StopButton } from "../components/StopButton.tsx";
import { Tabs } from "../components/Tabs.tsx";
import { Transcript } from "../components/Transcript.tsx";
import { formatWhen, jobTitle } from "../format.ts";
import { useAction, useRun } from "../hooks.ts";
import { t, useLang } from "../i18n.ts";
import { jobHref } from "../route.ts";

type TabId = "log" | "shots" | "rounds";

/** ジョブ 1 件の状態、結果、ログ */
export function JobPage({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { data: run, error, reload } = useRun(id);
  const lang = useLang();
  const images = useScreenshots(run);
  const [tab, setTab] = useState<TabId>("log");
  const [hidden, setHidden] = useState<LogKind[]>([]);
  if (run === null) {
    return error === null ? null : (
      <div className="page">
        <ErrorBox error={error} onRetry={reload} />
      </div>
    );
  }
  const text = t().run;
  const active = isActive(run.status);
  const open = (next: Run): void => {
    onChanged();
    window.location.hash = jobHref(next.id);
  };
  return (
    <div className="workspace" data-page="job">
      <div className="editor">
        <header className="editor-head">
          <div className="editor-title">
            <h1>{run.prTitle}</h1>
          </div>
          <p className="editor-meta">
            <a href={`#/${run.repo}/${run.prNumber}`}>
              {run.repo} #{run.prNumber}
            </a>
            <span>{jobTitle(run)}</span>
            <span>{formatWhen(run.createdAt, lang)}</span>
          </p>
        </header>
        <Tabs<TabId>
          tabs={[
            { id: "log", label: text.log },
            { id: "shots", label: text.shots, count: run.shots.length },
            { id: "rounds", label: text.rounds },
          ]}
          selected={tab}
          onSelect={setTab}
        >
          {tab === "log" && (
            <div className="log-filter">
              {LOG_KINDS.map((kind) => (
                <label key={kind} className="chip">
                  <input
                    type="checkbox"
                    checked={!hidden.includes(kind)}
                    onChange={(e) =>
                      setHidden(
                        e.target.checked ? hidden.filter((k) => k !== kind) : [...hidden, kind],
                      )
                    }
                  />
                  {text.logKinds[kind]}
                </label>
              ))}
            </div>
          )}
        </Tabs>
        {tab === "log" ? (
          <Transcript key={run.id} runId={run.id} active={active} hidden={hidden}>
            {run.instruction !== "" && <p className="log-user">{run.instruction}</p>}
          </Transcript>
        ) : (
          <div className="editor-body" role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === "shots" &&
              (run.shots.length > 0 ? (
                <ContactSheet run={run} images={images} />
              ) : (
                <p className="muted">{text.noShots}</p>
              ))}
            {tab === "rounds" &&
              (run.rounds.length > 0 ? (
                <Rounds rounds={run.rounds} />
              ) : (
                <p className="muted">{text.noRounds}</p>
              ))}
          </div>
        )}
      </div>

      <section className="agent job-side" aria-label={t().jobs.about}>
        <JobSide {...{ run, active, open }} reload={reload} onChanged={onChanged} />
      </section>
    </div>
  );
}

function JobSide({
  run,
  active,
  open,
  reload,
  onChanged,
}: {
  run: Run;
  active: boolean;
  open: (next: Run) => void;
  reload: () => void;
  onChanged: () => void;
}) {
  const action = useAction();
  const text = t().jobs;
  return (
    <>
      <div className="agent-title">
        <StatusMark run={run} />
        <span className="spacer" />
        {active && (
          <StopButton
            run={run}
            onChanged={() => {
              reload();
              onChanged();
            }}
          />
        )}
      </div>
      <RunMessage run={run} onFix={open} />
      <dl className="facts">
        <div>
          <dt>{t().run.elapsed}</dt>
          <dd>
            <Elapsed from={run.startedAt ?? run.createdAt} to={run.finishedAt} />
          </dd>
        </div>
        <div>
          <dt>{t().run.cost}</dt>
          <dd className="tabular">${run.costUsd.toFixed(2)}</dd>
        </div>
        {run.headSha !== null && (
          <div>
            <dt>{t().run.commit}</dt>
            <dd>
              <code>{run.headSha.slice(0, 7)}</code>
            </dd>
          </div>
        )}
      </dl>
      <section>
        <h2>{text.steps}</h2>
        <StepList run={run} />
      </section>
      {run.progress !== null && (
        <section>
          <h2>
            {t().run.progress(
              run.progress.tests.filter((test) => test.ms !== null).length,
              run.progress.tests.length,
            )}
          </h2>
          <TestList progress={run.progress} />
        </section>
      )}
      {!active && (
        <div className="actions">
          <button
            type="button"
            disabled={action.busy}
            onClick={() => void action.run(async () => open(await api.rerun(run.id)))}
          >
            <Icon name="refresh" size={14} />
            {text.rerun}
          </button>
          <ConfirmButton
            message={text.removeMessage}
            confirmLabel={text.removeConfirm}
            disabled={action.busy}
            onConfirm={() =>
              void action.run(async () => {
                await api.removeRun(run.id);
                onChanged();
                window.location.hash = "#/jobs";
              })
            }
          >
            <Icon name="trash" size={14} />
            {text.remove}
          </ConfirmButton>
        </div>
      )}
      {action.error !== null && <ErrorBox error={action.error} />}
    </>
  );
}

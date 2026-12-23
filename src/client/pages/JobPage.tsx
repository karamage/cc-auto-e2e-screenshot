import { isActive } from "../../shared/types.ts";
import { api } from "../api.ts";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { ContactSheet } from "../components/ContactSheet.tsx";
import { ErrorBox } from "../components/ErrorBox.tsx";
import { LogView } from "../components/LogView.tsx";
import { Rounds } from "../components/Rounds.tsx";
import { RunStatus } from "../components/RunStatus.tsx";
import { useAction, useRun } from "../hooks.ts";
import { t } from "../i18n.ts";
import { jobHref } from "../route.ts";

/** ジョブ 1 件の状態、結果、ログ */
export function JobPage({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { data: run, error, reload } = useRun(id);
  const action = useAction();
  const text = t().jobs;
  if (run === null) {
    return error === null ? (
      <p className="placeholder">{t().loading}</p>
    ) : (
      <div className="page">
        <ErrorBox error={error} onRetry={reload} />
      </div>
    );
  }
  const active = isActive(run.status);
  return (
    <div className="page">
      <header className="page-head">
        <p>
          <a href="#/jobs">{text.title}</a>
        </p>
        <h1>{run.prTitle}</h1>
        <p>
          <a href={`#/${run.repo}/${run.prNumber}`}>
            {run.repo}#{run.prNumber}
          </a>
        </p>
      </header>
      <RunStatus
        run={run}
        onChanged={() => {
          reload();
          onChanged();
        }}
      />
      {run.instruction !== "" && (
        <p className="prose">
          <strong>{t().run.instruction}</strong> {run.instruction}
        </p>
      )}
      <LogView key={run.id} runId={run.id} active={active} />
      {run.rounds.length > 0 && <Rounds rounds={run.rounds} />}
      {run.shots.length > 0 && <ContactSheet run={run} />}
      {!active && (
        <div className="actions">
          <button
            type="button"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                const next = await api.rerun(run.id);
                onChanged();
                window.location.hash = jobHref(next.id);
              })
            }
          >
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
            {text.remove}
          </ConfirmButton>
        </div>
      )}
      {action.error !== null && <ErrorBox error={action.error} />}
    </div>
  );
}

import type { Run, RunSummary } from "../../shared/types.ts";
import { api } from "../api.ts";
import { useAction } from "../hooks.ts";
import { t } from "../i18n.ts";
import { ErrorBox } from "./ErrorBox.tsx";

/** 失敗したジョブのログを AI に見せ、直してやり直すジョブを始める */
export function FixButton({
  run,
  primary = false,
  onFix,
}: {
  run: RunSummary;
  primary?: boolean;
  onFix: (next: Run) => void;
}) {
  const action = useAction();
  return (
    <>
      <button
        type="button"
        className="fix"
        data-variant={primary ? "primary" : undefined}
        title={t().jobs.fixHelp}
        disabled={action.busy}
        onClick={() => void action.run(async () => onFix(await api.fix(run.id)))}
      >
        {t().jobs.fix}
      </button>
      {action.error !== null && <ErrorBox error={action.error} />}
    </>
  );
}

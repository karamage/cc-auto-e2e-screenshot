import type { RunSummary } from "../../shared/types.ts";
import { t } from "../i18n.ts";

/** 実行の状態。色だけに頼らず、必ず言葉でも出す */
export function StatusMark({ run }: { run: RunSummary }) {
  const posted = run.status === "succeeded" && run.postedAt !== null;
  const label = posted
    ? t().postedStatus
    : run.status !== "succeeded"
      ? t().status[run.status]
      : run.kind === "write"
        ? t().writtenStatus
        : t().capturedStatus;
  return (
    <span className="status" data-status={posted ? "posted" : run.status}>
      {label}
    </span>
  );
}

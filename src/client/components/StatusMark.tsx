import type { RunSummary } from "../../shared/types.ts";
import { t } from "../i18n.ts";
import { Glyph, type GlyphState } from "./Glyph.tsx";

export function glyphState(run: RunSummary): GlyphState {
  return run.status === "succeeded" && run.postedAt !== null ? "posted" : run.status;
}

export function statusLabel(run: RunSummary): string {
  if (glyphState(run) === "posted") return t().postedStatus;
  if (run.status !== "succeeded") return t().status[run.status];
  return run.kind === "write" ? t().writtenStatus : t().capturedStatus;
}

/** 実行の状態。色だけに頼らず、必ず形と言葉でも出す */
export function StatusMark({ run }: { run: RunSummary }) {
  const state = glyphState(run);
  return (
    <span className="status" data-state={state}>
      <Glyph state={state} size={14} />
      {statusLabel(run)}
    </span>
  );
}

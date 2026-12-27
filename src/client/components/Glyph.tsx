import type { RunStatus } from "../../shared/types.ts";

/**
 * このアプリの目印。撮影する範囲を示す枠の四隅のうち、右下が 45 度回ってチェックになる。
 * ジョブの状態も同じ枠で描き、枠の中か右下の形で見分ける
 */
export type GlyphState = RunStatus | "posted" | "empty";

const CORNERS = [
  "M2 5.4V3.7A1.7 1.7 0 0 1 3.7 2h1.7",
  "M10.6 2h1.7A1.7 1.7 0 0 1 14 3.7v1.7",
  "M5.4 14H3.7A1.7 1.7 0 0 1 2 12.3v-1.7",
];
const LAST_CORNER = "M14 10.6v1.7a1.7 1.7 0 0 1-1.7 1.7h-1.7";
const CHECK = "m7.6 10.6 3 3L15 8.9";

const INNER: Partial<Record<GlyphState, string>> = {
  failed: "m6 6 4 4M10 6l-4 4",
  needs_attention: "M8 5v3.6M8 10.9v.1",
  skipped: "M5.8 8h4.4",
  canceled: "M6 10l4-4",
  queued: "M8 8v.01",
};

export function Glyph({ state, size = 16 }: { state: GlyphState; size?: number }) {
  const checked = state === "succeeded" || state === "posted";
  return (
    <svg
      className="glyph"
      data-state={state}
      viewBox="0 0 16 16"
      width={size}
      height={size}
      aria-hidden="true"
    >
      {state === "posted" ? (
        <>
          <rect className="glyph-fill" x="1.3" y="1.3" width="13.4" height="13.4" rx="3.4" />
          <path className="glyph-knockout" d="m4.6 8.4 2.4 2.4 4.4-5" />
        </>
      ) : (
        <>
          <g className="glyph-corners">
            {CORNERS.map((d) => (
              <path key={d} d={d} />
            ))}
            {!checked && <path d={LAST_CORNER} />}
          </g>
          {checked && <path className="glyph-check" d={CHECK} pathLength={1} />}
          {INNER[state] !== undefined && <path className="glyph-inner" d={INNER[state]} />}
        </>
      )}
    </svg>
  );
}

/** ロゴ。枠は文字の色、チェックだけをアクセントの色にする */
export function Mark({ size = 18 }: { size?: number }) {
  return (
    <svg className="mark" viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      {CORNERS.map((d) => (
        <path key={d} d={d} />
      ))}
      <path className="mark-check" d={CHECK} pathLength={1} />
    </svg>
  );
}

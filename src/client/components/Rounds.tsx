import type { TestRound } from "../../shared/types.ts";
import { t } from "../i18n.ts";
import { Glyph } from "./Glyph.tsx";

/** テストを流した結果。落ちたテストは、理由まで開かずに見えるようにする */
export function Rounds({ rounds }: { rounds: TestRound[] }) {
  const text = t().run;
  return (
    <ol className="rounds">
      {rounds.map((round) => {
        const bad = round.failed.length > 0 || round.missingShots.length > 0;
        return (
          <li key={round.round}>
            <header>
              <Glyph state={bad ? "failed" : "succeeded"} />
              <h3>{text.round(round.round)}</h3>
              <span className="muted">
                {text.passed(round.passed.length)}
                {round.failed.length > 0 && `, ${text.failed(round.failed.length)}`}
                {round.missingShots.length > 0 && `, ${text.missing(round.missingShots.length)}`}
              </span>
            </header>
            {round.judgement !== null && (
              <p>
                <strong>{t().cause[round.judgement.cause]}</strong>: {round.judgement.reason}
              </p>
            )}
            {round.failed.map((failed) => (
              <pre key={failed.title}>
                {[failed.title, failed.error, ...failed.browserErrors].join("\n")}
              </pre>
            ))}
          </li>
        );
      })}
    </ol>
  );
}

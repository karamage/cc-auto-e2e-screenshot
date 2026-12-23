import type { TestRound } from "../../shared/types.ts";
import { t } from "../i18n.ts";

export function Rounds({ rounds }: { rounds: TestRound[] }) {
  const text = t().run;
  return (
    <section>
      <h2>{text.rounds}</h2>
      <ol className="rounds">
        {rounds.map((round) => (
          <li key={round.round}>
            <p>
              <strong>{text.round(round.round)}</strong> {text.passed(round.passed.length)}
              {round.failed.length > 0 && `, ${text.failed(round.failed.length)}`}
              {round.missingShots.length > 0 && `, ${text.missing(round.missingShots.length)}`}
            </p>
            {round.judgement !== null && (
              <p>
                {t().cause[round.judgement.cause]}: {round.judgement.reason}
              </p>
            )}
            {round.failed.length > 0 && (
              <details>
                <summary>{t().detail}</summary>
                <pre>
                  {round.failed
                    .map((f) => [f.title, f.error, ...f.browserErrors].join("\n"))
                    .join("\n\n")}
                </pre>
              </details>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

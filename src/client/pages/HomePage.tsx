import type { RunSummary } from "../../shared/types.ts";
import { Mark } from "../components/Glyph.tsx";
import { StatusMark } from "../components/StatusMark.tsx";
import { shortcut } from "../desktop.ts";
import { formatAgo } from "../format.ts";
import { t, useLang } from "../i18n.ts";

const RECENT = 5;

/** PR を選ぶ前の画面。続きに戻れるよう、最近ジョブを動かした PR を並べる */
export function HomePage({ runs }: { runs: RunSummary[] }) {
  const lang = useLang();
  const text = t().home;
  const recent = runs
    .filter(
      (run, i) => runs.findIndex((r) => r.repo === run.repo && r.prNumber === run.prNumber) === i,
    )
    .slice(0, RECENT);
  return (
    <div className="home">
      <Mark size={72} />
      <p>{text.lead}</p>
      <dl className="keys">
        {[
          { label: t().palette.open, key: shortcut("K") },
          { label: text.composer, key: shortcut("L") },
          { label: t().shell.toggleSidebar, key: shortcut("B") },
        ].map(({ label, key }) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>
              <kbd>{key}</kbd>
            </dd>
          </div>
        ))}
      </dl>
      {recent.length > 0 && (
        <section>
          <h2>{text.recent}</h2>
          <ul>
            {recent.map((run) => (
              <li key={run.id}>
                <a href={`#/${run.repo}/${run.prNumber}`}>
                  <span className="clip">{run.prTitle}</span>
                  <StatusMark run={run} />
                  <span className="faint nowrap">{formatAgo(run.createdAt, lang)}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

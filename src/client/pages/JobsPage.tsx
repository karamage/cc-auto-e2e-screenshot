import { useState } from "react";
import { isActive, type RunSummary } from "../../shared/types.ts";
import { Elapsed } from "../components/Elapsed.tsx";
import { JobTable } from "../components/JobTable.tsx";
import { StatusMark } from "../components/StatusMark.tsx";
import { StopButton } from "../components/StopButton.tsx";
import { jobTitle } from "../format.ts";
import { t } from "../i18n.ts";
import { jobHref } from "../route.ts";

const FILTERS = ["all", "succeeded", "attention"] as const;
type Filter = (typeof FILTERS)[number];

function matchesFilter(run: RunSummary, filter: Filter): boolean {
  if (filter === "all") return true;
  const attention = run.status === "failed" || run.status === "needs_attention";
  return filter === "attention" ? attention : run.status === "succeeded";
}

/** すべてのリポジトリのジョブ */
export function JobsPage({ runs, onChanged }: { runs: RunSummary[]; onChanged: () => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const text = t().jobs;
  // 動いているものを先に、待っているものは始まる順に
  const active = runs
    .filter((run) => isActive(run.status))
    .toSorted(
      (a, b) =>
        Number(b.status === "running") - Number(a.status === "running") || a.id.localeCompare(b.id),
    );
  const running = active.filter((run) => run.status === "running").length;
  const finished = runs.filter((run) => !isActive(run.status) && matchesFilter(run, filter));

  return (
    <div className="page">
      <h1>{text.title}</h1>
      <section>
        <h2>{text.now}</h2>
        {active.length === 0 && <p className="muted">{text.none}</p>}
        <ul className="active-jobs">
          {active.map((run, i) => (
            <li key={run.id} data-status={run.status}>
              <div>
                <p className="active-job-title">
                  <a href={jobHref(run.id)}>{run.prTitle}</a>
                  <a className="faint" href={`#/${run.repo}/${run.prNumber}`}>
                    {run.repo} #{run.prNumber}
                  </a>
                </p>
                <p className="active-job-now">
                  <StatusMark run={run} />
                  <span>{jobTitle(run)}</span>
                  {run.status === "queued" ? (
                    <span className="muted">{text.position(i - running + 1)}</span>
                  ) : (
                    <>
                      <Elapsed from={run.startedAt ?? run.createdAt} to={null} />
                      {run.step !== null && <span>{t().step[run.step]}</span>}
                      <span className="muted clip">{run.activity}</span>
                    </>
                  )}
                </p>
              </div>
              <StopButton run={run} onChanged={onChanged} />
            </li>
          ))}
        </ul>
      </section>
      <section>
        <div className="section-head">
          <h2>{text.done}</h2>
          <div className="segmented" role="group" aria-label={text.filter}>
            {FILTERS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={filter === option}
                onClick={() => setFilter(option)}
              >
                {text.filters[option]}
              </button>
            ))}
          </div>
        </div>
        {finished.length === 0 ? (
          <p className="muted">{text.empty}</p>
        ) : (
          <JobTable
            runs={finished}
            showPull
            onFix={(next) => {
              onChanged();
              window.location.hash = jobHref(next.id);
            }}
          />
        )}
      </section>
    </div>
  );
}

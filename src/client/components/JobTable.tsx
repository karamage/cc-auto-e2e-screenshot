import { canFix, type Run, type RunSummary } from "../../shared/types.ts";
import { formatWhen, jobTitle } from "../format.ts";
import { getLang, t } from "../i18n.ts";
import { jobHref } from "../route.ts";
import { Elapsed } from "./Elapsed.tsx";
import { FixButton } from "./FixButton.tsx";
import { StatusMark } from "./StatusMark.tsx";

/** 終わったものも含めたジョブの一覧。行の中の種類から、ログの画面に移る */
export function JobTable({
  runs,
  showPull,
  onFix,
}: {
  runs: RunSummary[];
  showPull: boolean;
  onFix: (next: Run) => void;
}) {
  const text = t().jobs;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{text.started}</th>
            <th>{text.kind}</th>
            {showPull && <th>{text.pull}</th>}
            <th>{text.status}</th>
            <th className="num">{text.elapsed}</th>
            <th className="num">{text.cost}</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.id}>
              <td className="nowrap">{formatWhen(run.createdAt, getLang())}</td>
              <td className="nowrap">
                <a href={jobHref(run.id)}>{jobTitle(run)}</a>
              </td>
              {showPull && (
                <td>
                  <a href={`#/${run.repo}/${run.prNumber}`}>
                    {run.repo}#{run.prNumber}
                  </a>{" "}
                  {run.prTitle}
                </td>
              )}
              <td>
                <StatusMark run={run} />
                {canFix(run) && <FixButton run={run} onFix={onFix} />}
                {run.message !== null && <span className="job-message">{run.message}</span>}
              </td>
              <td className="num">
                <Elapsed from={run.startedAt ?? run.createdAt} to={run.finishedAt} />
              </td>
              <td className="num mono">${run.costUsd.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

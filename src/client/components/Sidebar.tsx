import {
  fullName,
  type PullRequest,
  type Repo,
  type RepoRef,
  type RunSummary,
} from "../../shared/types.ts";
import type { Loaded } from "../hooks.ts";
import { t } from "../i18n.ts";
import { href, type Route } from "../route.ts";
import { ErrorBox } from "./ErrorBox.tsx";
import { Icon } from "./Icon.tsx";
import { PullList } from "./PullList.tsx";

export function Sidebar({
  repos,
  repo,
  pulls,
  runs,
  route,
}: {
  repos: Loaded<Repo[]>;
  repo: RepoRef | undefined;
  pulls: Loaded<PullRequest[] | null>;
  runs: RunSummary[];
  route: Route;
}) {
  const text = t().repos;
  const list = repos.data ?? [];
  const repoName = repo === undefined ? "" : fullName(repo);
  return (
    <aside className="sidebar">
      <section aria-labelledby="repos-heading">
        <div className="side-head">
          <h2 id="repos-heading">{text.title}</h2>
          <span className="spacer" />
          <a
            className="icon-button"
            href="#/add"
            aria-label={text.add}
            title={text.add}
            aria-current={route.page === "add" ? "page" : undefined}
          >
            <Icon name="plus" />
          </a>
        </div>
        {repos.error !== null && <ErrorBox error={repos.error} onRetry={repos.reload} />}
        {repos.data !== null && list.length === 0 && <p className="side-note">{text.empty}</p>}
        <ul className="repo-list">
          {list.map((r) => {
            const selected = r === repo;
            return (
              <li key={fullName(r)} data-selected={selected || undefined}>
                <a href={href(r)} aria-current={selected ? "true" : undefined}>
                  <Icon name="repo" />
                  <span className="clip" title={fullName(r)}>
                    <span className="repo-owner">{r.owner}/</span>
                    {r.name}
                  </span>
                </a>
                <a
                  className="icon-button"
                  href={href(r, "settings")}
                  aria-label={`${text.settings}: ${fullName(r)}`}
                  title={text.settings}
                  aria-current={selected && route.page === "settings" ? "page" : undefined}
                >
                  <Icon name="settings" />
                </a>
              </li>
            );
          })}
        </ul>
      </section>
      {repo !== undefined && (
        <PullList
          key={repoName}
          repo={repo}
          loaded={pulls}
          runs={runs.filter((run) => run.repo === repoName)}
          selected={route.page === "pull" ? route.prNumber : null}
        />
      )}
    </aside>
  );
}

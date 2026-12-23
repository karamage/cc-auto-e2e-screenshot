import { fullName, isActive, type RepoRef } from "../shared/types.ts";
import { api } from "./api.ts";
import { ErrorBox } from "./components/ErrorBox.tsx";
import { LanguageSwitch } from "./components/LanguageSwitch.tsx";
import { PullList } from "./components/PullList.tsx";
import { useLoad } from "./hooks.ts";
import { t, useLang } from "./i18n.ts";
import { AddRepoPage } from "./pages/AddRepoPage.tsx";
import { JobPage } from "./pages/JobPage.tsx";
import { JobsPage } from "./pages/JobsPage.tsx";
import { PullPage } from "./pages/PullPage.tsx";
import { SettingsPage } from "./pages/SettingsPage.tsx";
import { href, useRoute } from "./route.ts";

const PULLS_INTERVAL_MS = 60_000;
/** ジョブの一覧は、動いているものがあれば短い間隔で読む */
const RUNS_ACTIVE_MS = 1500;
const RUNS_IDLE_MS = 10_000;

function same(a: RepoRef, b: RepoRef): boolean {
  return fullName(a).toLowerCase() === fullName(b).toLowerCase();
}

export function App() {
  useLang();
  const route = useRoute();
  const repos = useLoad("repos", api.repos, () => null);
  const list = repos.data ?? [];
  // 登録が 1 つなら、選ぶ手間を省く
  const wanted =
    "repo" in route ? route.repo : route.page === "home" && list.length === 1 ? list[0] : undefined;
  const repo = wanted && list.find((r) => same(r, wanted));
  const repoName = repo === undefined ? "" : fullName(repo);
  const pulls = useLoad(
    `pulls:${repoName}`,
    () => (repo === undefined ? Promise.resolve(null) : api.pulls(repo)),
    () => (repo === undefined ? null : PULLS_INTERVAL_MS),
  );
  const runs = useLoad("runs", api.runs, (data) =>
    data?.some((run) => isActive(run.status)) ? RUNS_ACTIVE_MS : RUNS_IDLE_MS,
  );
  const jobs = runs.data ?? [];
  const running = jobs.filter((run) => run.status === "running").length;
  const queued = jobs.filter((run) => run.status === "queued").length;
  const pull =
    route.page === "pull" ? pulls.data?.find((p) => p.number === route.prNumber) : undefined;
  const text = t();

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#/">
          <span className="brand-mark" aria-hidden="true" />
          CC Auto E2E Screenshot
        </a>
        <nav>
          <a
            href="#/jobs"
            aria-current={route.page === "jobs" || route.page === "job" ? "page" : undefined}
          >
            {text.jobs.nav}
            {running + queued > 0 && (
              <span className="job-count">{text.jobs.active(running, queued)}</span>
            )}
          </a>
          <LanguageSwitch />
        </nav>
      </header>

      <aside className="sidebar">
        <section aria-labelledby="repos-heading">
          <div className="section-head">
            <h2 id="repos-heading">{text.repos.title}</h2>
            <a className="button" data-variant="small" href="#/add">
              {text.repos.add}
            </a>
          </div>
          {repos.error !== null && <ErrorBox error={repos.error} onRetry={repos.reload} />}
          {repos.data !== null && list.length === 0 && <p className="muted">{text.repos.empty}</p>}
          <ul className="repo-list">
            {list.map((r) => {
              const selected = r === repo;
              return (
                <li key={fullName(r)} data-selected={selected || undefined}>
                  <a href={href(r)} aria-current={selected ? "true" : undefined}>
                    <span className="repo-owner">{r.owner}/</span>
                    {r.name}
                  </a>
                  {selected && (
                    <a
                      className="repo-settings"
                      href={href(r, "settings")}
                      aria-current={route.page === "settings" ? "page" : undefined}
                    >
                      {text.repos.settings}
                    </a>
                  )}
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
            runs={jobs.filter((run) => run.repo === repoName)}
            selected={route.page === "pull" ? route.prNumber : null}
          />
        )}
      </aside>

      <main className="main">
        {route.page === "jobs" ? (
          <JobsPage runs={jobs} onChanged={runs.reload} />
        ) : route.page === "job" ? (
          <JobPage key={route.id} id={route.id} onChanged={runs.reload} />
        ) : route.page === "add" || (repos.data !== null && list.length === 0) ? (
          <AddRepoPage
            onAdded={(added) => {
              repos.reload();
              window.location.hash = href(added);
            }}
          />
        ) : repo !== undefined && route.page === "settings" ? (
          <SettingsPage
            key={repoName}
            repo={repo}
            onChanged={repos.reload}
            onRemoved={() => {
              window.location.hash = "#/";
              repos.reload();
            }}
          />
        ) : repo !== undefined && route.page === "pull" ? (
          <PullPage
            key={`${repoName}#${route.prNumber}`}
            repo={repo}
            prNumber={route.prNumber}
            pull={pull}
            onRunChanged={() => {
              runs.reload();
              // 最初の実行で調べた起動のしかたが、設定に入っている
              repos.reload();
            }}
          />
        ) : (
          <p className="placeholder">{repos.data === null ? text.loading : text.pulls.choose}</p>
        )}
      </main>
    </div>
  );
}

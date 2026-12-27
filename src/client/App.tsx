import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import {
  fullName,
  isActive,
  type PullRequest,
  type Repo,
  type RepoRef,
  type RunSummary,
} from "../shared/types.ts";
import { SIDEBAR_RANGE, THEMES } from "../shared/ui.ts";
import { api } from "./api.ts";
import { CommandPalette } from "./components/CommandPalette.tsx";
import { ErrorBox } from "./components/ErrorBox.tsx";
import { ResizeHandle } from "./components/ResizeHandle.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { StatusBar } from "./components/StatusBar.tsx";
import { statusLabel } from "./components/StatusMark.tsx";
import { Titlebar } from "./components/Titlebar.tsx";
import { shortcut } from "./desktop.ts";
import { jobTitle } from "./format.ts";
import { useLoad, useMediaQuery } from "./hooks.ts";
import { t, useLang } from "./i18n.ts";
import { AddRepoPage } from "./pages/AddRepoPage.tsx";
import { HomePage } from "./pages/HomePage.tsx";
import { JobPage } from "./pages/JobPage.tsx";
import { JobsPage } from "./pages/JobsPage.tsx";
import { PullPage } from "./pages/PullPage.tsx";
import { SettingsPage } from "./pages/SettingsPage.tsx";
import type { Command } from "./palette.ts";
import { getPrefs, setPrefs, usePrefs } from "./prefs.ts";
import { href, jobHref, type Route, useRoute } from "./route.ts";

const PULLS_INTERVAL_MS = 60_000;
/** ジョブの一覧は、動いているものがあれば短い間隔で読む */
const RUNS_ACTIVE_MS = 1500;
const RUNS_IDLE_MS = 10_000;
/** ⌘K に出すジョブの数。古いものはジョブの画面で探す */
const PALETTE_JOBS = 8;

function same(a: RepoRef, b: RepoRef): boolean {
  return fullName(a).toLowerCase() === fullName(b).toLowerCase();
}

/** これより狭いと、サイドバー、中身、エージェントの 3 つは並ばない。styles/editor.css と同じ値にする */
const NARROW = "(max-width: 1120px)";

/** サイドバーの出し方。狭いウィンドウで PR かジョブを見ている間は、中身の上に引き出す */
function useSidebar(route: Route): { mode: "open" | "closed" | "drawer"; toggle: () => void } {
  const { sidebarOpen } = usePrefs();
  const floats = useMediaQuery(NARROW) && (route.page === "pull" || route.page === "job");
  const [drawerOpen, setDrawerOpen] = useState(false);
  // 引き出しから PR を選んだら、しまう
  const hash = window.location.hash;
  useEffect(() => setDrawerOpen(false), [hash, floats]);
  return {
    mode: (floats ? drawerOpen : sidebarOpen) ? (floats ? "drawer" : "open") : "closed",
    toggle: () => {
      if (floats) setDrawerOpen(!drawerOpen);
      else setPrefs({ sidebarOpen: !getPrefs().sidebarOpen });
    },
  };
}

function buildCommands(
  repos: Repo[],
  repo: Repo | undefined,
  pulls: PullRequest[],
  jobs: RunSummary[],
  toggleSidebar: () => void,
): Command[] {
  const text = t();
  const go = (hash: string) => () => {
    window.location.hash = hash;
  };
  return [
    ...(repo === undefined ? [] : pulls).map(
      (pull): Command => ({
        id: `pull-${pull.number}`,
        group: text.pulls.title,
        icon: "branch",
        label: pull.title,
        hint: `#${pull.number} ${pull.author}`,
        run: go(href(repo as Repo, pull.number)),
      }),
    ),
    ...repos.map(
      (r): Command => ({
        id: `repo-${fullName(r)}`,
        group: text.repos.title,
        icon: "repo",
        label: fullName(r),
        hint: "",
        run: go(href(r)),
      }),
    ),
    ...jobs.slice(0, PALETTE_JOBS).map(
      (run): Command => ({
        id: `job-${run.id}`,
        group: text.jobs.title,
        icon: "jobs",
        label: `${jobTitle(run)}: ${run.prTitle}`,
        hint: statusLabel(run),
        run: go(jobHref(run.id)),
      }),
    ),
    ...(repo === undefined
      ? []
      : [
          {
            id: "settings",
            group: text.palette.actions,
            icon: "settings",
            label: text.settings.title,
            hint: fullName(repo),
            run: go(href(repo, "settings")),
          } satisfies Command,
        ]),
    {
      id: "jobs",
      group: text.palette.actions,
      icon: "jobs",
      label: text.palette.showJobs,
      hint: "",
      run: go("#/jobs"),
    },
    {
      id: "add",
      group: text.palette.actions,
      icon: "plus",
      label: text.repos.add,
      hint: "",
      run: go("#/add"),
    },
    {
      id: "sidebar",
      group: text.palette.actions,
      icon: "sidebar",
      label: text.shell.toggleSidebar,
      hint: shortcut("B"),
      run: toggleSidebar,
    },
    ...THEMES.map(
      (theme): Command => ({
        id: `theme-${theme}`,
        group: text.palette.actions,
        icon: theme === "light" ? "sun" : "moon",
        label: `${text.theme.title}: ${text.theme.names[theme]}`,
        hint: "",
        run: () => setPrefs({ theme }),
      }),
    ),
  ];
}

/** ⌘ か Ctrl と一緒に押すキー。入力欄にいても効く */
function useShortcuts(keys: Record<string, () => void>): void {
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      const act = latest.current[e.key.toLowerCase()];
      if (act === undefined) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export function App() {
  useLang();
  const prefs = usePrefs();
  const route = useRoute();
  const sidebar = useSidebar(route);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const repos = useLoad("repos", api.repos, () => null);
  const list = repos.data ?? [];
  const runs = useLoad("runs", api.runs, (data) =>
    data?.some((run) => isActive(run.status)) ? RUNS_ACTIVE_MS : RUNS_IDLE_MS,
  );
  const jobs = runs.data ?? [];
  // ジョブの画面などに移っても、見ていたリポジトリの PR は並べたままにする。
  // まだ何も開いていなければ、最近ジョブを動かしたリポジトリを選んでおく
  const lastRepo = useRef<RepoRef | undefined>(undefined);
  if ("repo" in route) lastRepo.current = route.repo;
  const wanted =
    lastRepo.current ??
    (runs.data === null && runs.error === null
      ? undefined
      : (list.find((r) => fullName(r) === jobs[0]?.repo) ?? list[0]));
  const repo = wanted && list.find((r) => same(r, wanted));
  const repoName = repo === undefined ? "" : fullName(repo);
  const pulls = useLoad(
    `pulls:${repoName}`,
    () => (repo === undefined ? Promise.resolve(null) : api.pulls(repo)),
    () => (repo === undefined ? null : PULLS_INTERVAL_MS),
  );
  const pull =
    route.page === "pull" ? pulls.data?.find((p) => p.number === route.prNumber) : undefined;
  const text = t();

  useShortcuts({
    k: () => setPaletteOpen((open) => !open),
    b: sidebar.toggle,
    l: () => composer.current?.focus(),
  });

  const { reload: reloadRuns } = runs;
  const { reload: reloadRepos } = repos;
  const onRunChanged = useCallback(() => {
    reloadRuns();
    // 最初の実行で調べた起動のしかたが、設定に入っている
    reloadRepos();
  }, [reloadRuns, reloadRepos]);

  return (
    <div
      className="app"
      data-sidebar={sidebar.mode}
      style={
        {
          "--sidebar-width": `${prefs.sidebarWidth}px`,
          "--agent-width": `${prefs.agentWidth}px`,
        } as CSSProperties
      }
    >
      <Titlebar
        sidebarOpen={sidebar.mode !== "closed"}
        onToggleSidebar={sidebar.toggle}
        onSearch={() => setPaletteOpen(true)}
        jobsSelected={route.page === "jobs" || route.page === "job"}
      />
      {sidebar.mode !== "closed" && <Sidebar {...{ repos, repo, pulls, route }} runs={jobs} />}
      {sidebar.mode === "open" && (
        <ResizeHandle
          label={text.shell.resizeSidebar}
          side="left"
          width={prefs.sidebarWidth}
          range={SIDEBAR_RANGE}
          onChange={(sidebarWidth) => setPrefs({ sidebarWidth })}
        />
      )}

      <main className="main" onPointerDown={() => sidebar.mode === "drawer" && sidebar.toggle()}>
        {route.page === "jobs" ? (
          <JobsPage runs={jobs} onChanged={runs.reload} />
        ) : route.page === "job" ? (
          <JobPage key={route.id} id={route.id} onChanged={runs.reload} />
        ) : route.page === "add" || (repos.data !== null && list.length === 0) ? (
          <AddRepoPage
            first={list.length === 0}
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
            {...{ repo, pull, composer, onRunChanged }}
            prNumber={route.prNumber}
          />
        ) : repos.error !== null && repos.data === null ? (
          <div className="page">
            <ErrorBox error={repos.error} onRetry={repos.reload} />
          </div>
        ) : (
          repos.data !== null && <HomePage runs={jobs} />
        )}
      </main>
      <StatusBar runs={jobs} />

      <CommandPalette
        open={paletteOpen}
        commands={
          paletteOpen ? buildCommands(list, repo, pulls.data ?? [], jobs, sidebar.toggle) : []
        }
        onClose={() => setPaletteOpen(false)}
      />
    </div>
  );
}

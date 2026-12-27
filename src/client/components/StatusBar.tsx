import { isLang, LANGS } from "../../shared/i18n.ts";
import type { RunSummary } from "../../shared/types.ts";
import { THEMES, type Theme } from "../../shared/ui.ts";
import { getLang, setLang, t } from "../i18n.ts";
import { setPrefs, usePrefs } from "../prefs.ts";
import { jobHref } from "../route.ts";
import { Elapsed } from "./Elapsed.tsx";
import { Glyph } from "./Glyph.tsx";
import { Icon } from "./Icon.tsx";

/** 画面の下端。どの画面にいても、動いているジョブが見える */
export function StatusBar({ runs }: { runs: RunSummary[] }) {
  const { theme } = usePrefs();
  const text = t();
  const running = runs.filter((run) => run.status === "running");
  const queued = runs.filter((run) => run.status === "queued").length;
  return (
    <footer className="statusbar">
      {running.length + queued === 0 ? (
        <span className="faint">{text.jobs.none}</span>
      ) : (
        <a href="#/jobs">{text.jobs.active(running.length, queued)}</a>
      )}
      {running.map((run) => (
        <a key={run.id} href={jobHref(run.id)} className="statusbar-job" title={run.prTitle}>
          <Glyph state="running" size={12} />
          <span className="tabular">#{run.prNumber}</span>
          {run.step !== null && <span>{text.step[run.step]}</span>}
          <Elapsed from={run.startedAt ?? run.createdAt} to={null} />
        </a>
      ))}
      <span className="spacer" />
      <label title={text.theme.title}>
        <Icon name={theme === "light" ? "sun" : "moon"} size={12} />
        <select
          aria-label={text.theme.title}
          value={theme}
          onChange={(e) => setPrefs({ theme: e.target.value as Theme })}
        >
          {THEMES.map((option) => (
            <option key={option} value={option}>
              {text.theme.names[option]}
            </option>
          ))}
        </select>
      </label>
      <label title={text.languageSwitch}>
        <Icon name="globe" size={12} />
        {/* 言語の名前は、それぞれの言語自身の表記で出す */}
        <select
          aria-label={text.languageSwitch}
          value={getLang()}
          onChange={(e) => {
            if (isLang(e.target.value)) setLang(e.target.value);
          }}
        >
          {LANGS.map((option) => (
            <option key={option} value={option} lang={option}>
              {text.languageName[option]}
            </option>
          ))}
        </select>
      </label>
    </footer>
  );
}

import { useState } from "react";
import type { PullRequest, RepoRef, RunSummary } from "../../shared/types.ts";
import type { Loaded } from "../hooks.ts";
import { t } from "../i18n.ts";
import { href } from "../route.ts";
import { ErrorBox } from "./ErrorBox.tsx";
import { StatusMark } from "./StatusMark.tsx";

export function matches(pull: PullRequest, query: string): boolean {
  const text = `#${pull.number} ${pull.title} ${pull.author}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export function PullList({
  repo,
  loaded,
  runs,
  selected,
}: {
  repo: RepoRef;
  loaded: Loaded<PullRequest[] | null>;
  /** このリポジトリの実行。新しい順 */
  runs: RunSummary[];
  selected: number | null;
}) {
  const [query, setQuery] = useState("");
  const text = t().pulls;
  const { data, error, reload } = loaded;
  const shown = data?.filter((pull) => matches(pull, query)) ?? [];
  return (
    <section className="pulls" aria-labelledby="pulls-heading">
      <div className="section-head">
        <h2 id="pulls-heading">{text.title}</h2>
        <button type="button" data-variant="small" onClick={reload}>
          {text.refresh}
        </button>
      </div>
      {error !== null && <ErrorBox error={error} />}
      {data === null && error === null && <p className="muted">{t().loading}</p>}
      {data !== null && data.length === 0 && <p className="muted">{text.empty}</p>}
      {data !== null && data.length > 0 && (
        <input
          type="search"
          value={query}
          placeholder={text.filter}
          aria-label={text.filter}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {data !== null && data.length > 0 && shown.length === 0 && (
        <p className="muted">{text.noMatch}</p>
      )}
      <ul className="pull-list">
        {shown.map((pull) => {
          const run = runs.find((r) => r.prNumber === pull.number);
          return (
            <li key={pull.number}>
              <a
                href={href(repo, pull.number)}
                aria-current={pull.number === selected ? "page" : undefined}
              >
                <span className="pull-title">{pull.title}</span>
                <span className="pull-meta">
                  <span className="mono">#{pull.number}</span>
                  <span>{pull.author}</span>
                  {pull.isDraft && <span>{text.draft}</span>}
                  {pull.isFork && <span>{text.fork}</span>}
                </span>
                {run !== undefined && <StatusMark run={run} />}
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

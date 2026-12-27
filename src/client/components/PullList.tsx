import { useState } from "react";
import type { PullRequest, RepoRef, RunSummary } from "../../shared/types.ts";
import type { Loaded } from "../hooks.ts";
import { t } from "../i18n.ts";
import { href } from "../route.ts";
import { ErrorBox } from "./ErrorBox.tsx";
import { StatusMark } from "./StatusMark.tsx";

export interface PullFilter {
  query: string;
  /** 空なら絞り込まない */
  label: string;
  /** 空なら絞り込まない */
  author: string;
  hideDrafts: boolean;
}

export const NO_FILTER: PullFilter = { query: "", label: "", author: "", hideDrafts: false };

export function matches(pull: PullRequest, filter: PullFilter): boolean {
  if (filter.hideDrafts && pull.isDraft) return false;
  if (filter.label !== "" && !pull.labels.includes(filter.label)) return false;
  if (filter.author !== "" && pull.author !== filter.author) return false;
  const text = `#${pull.number} ${pull.title} ${pull.author}`.toLowerCase();
  return filter.query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** 選択肢に出す値。選んだ値は、一覧の更新で該当する PR が無くなっても残す */
export function choices(values: string[], selected: string): string[] {
  const unique = new Set([...values, selected].filter((value) => value !== ""));
  return [...unique].sort((a, b) => a.localeCompare(b));
}

function FilterSelect({
  label,
  any,
  options,
  value,
  onChange,
}: {
  label: string;
  /** 絞り込まないときの選択肢 */
  any: string;
  options: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{any}</option>
      {options.map((option) => (
        <option key={option} value={option}>
          {option}
        </option>
      ))}
    </select>
  );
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
  const [filter, setFilter] = useState(NO_FILTER);
  const change = (patch: Partial<PullFilter>): void => setFilter((f) => ({ ...f, ...patch }));
  const text = t().pulls;
  const { data, error, reload } = loaded;
  const shown = data?.filter((pull) => matches(pull, filter)) ?? [];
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
        <div className="pull-filter">
          <input
            type="search"
            value={filter.query}
            placeholder={text.filter}
            aria-label={text.filter}
            onChange={(e) => change({ query: e.target.value })}
          />
          <FilterSelect
            label={text.label}
            any={text.anyLabel}
            options={choices(
              data.flatMap((pull) => pull.labels),
              filter.label,
            )}
            value={filter.label}
            onChange={(label) => change({ label })}
          />
          <FilterSelect
            label={text.author}
            any={text.anyAuthor}
            options={choices(
              data.map((pull) => pull.author),
              filter.author,
            )}
            value={filter.author}
            onChange={(author) => change({ author })}
          />
          <label className="check">
            <input
              type="checkbox"
              checked={filter.hideDrafts}
              onChange={(e) => change({ hideDrafts: e.target.checked })}
            />
            {text.hideDrafts}
          </label>
        </div>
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
                  {pull.labels.map((label) => (
                    <span key={label} className="pull-label">
                      {label}
                    </span>
                  ))}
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

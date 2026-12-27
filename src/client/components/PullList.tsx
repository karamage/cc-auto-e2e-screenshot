import { useState } from "react";
import type { PullRequest, RepoRef, RunSummary } from "../../shared/types.ts";
import type { Loaded } from "../hooks.ts";
import { formatAgo } from "../format.ts";
import { t, useLang } from "../i18n.ts";
import { href } from "../route.ts";
import { ErrorBox } from "./ErrorBox.tsx";
import { Glyph } from "./Glyph.tsx";
import { Icon } from "./Icon.tsx";
import { glyphState, statusLabel } from "./StatusMark.tsx";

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

/** 検索の欄に出ない条件のうち、効いているものの数 */
function hiddenConditions(filter: PullFilter): number {
  return Number(filter.label !== "") + Number(filter.author !== "") + Number(filter.hideDrafts);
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
  const [filtersOpen, setFiltersOpen] = useState(false);
  const change = (patch: Partial<PullFilter>): void => setFilter((f) => ({ ...f, ...patch }));
  const lang = useLang();
  const text = t().pulls;
  const { data, error, reload } = loaded;
  const shown = data?.filter((pull) => matches(pull, filter)) ?? [];
  const conditions = hiddenConditions(filter);
  return (
    <section className="pulls" aria-labelledby="pulls-heading">
      <div className="side-head">
        <h2 id="pulls-heading">{text.title}</h2>
        {data !== null && data.length > 0 && <span className="faint tabular">{shown.length}</span>}
        <span className="spacer" />
        <button
          type="button"
          className="icon-button"
          aria-label={text.refresh}
          title={text.refresh}
          onClick={reload}
        >
          <Icon name="refresh" />
        </button>
      </div>
      {error !== null && <ErrorBox error={error} />}
      {data === null && error === null && <p className="side-note">{t().loading}</p>}
      {data !== null && data.length === 0 && <p className="side-note">{text.empty}</p>}
      {data !== null && data.length > 0 && (
        <div className="pull-filter">
          <div className="search">
            <Icon name="search" size={14} />
            <input
              type="search"
              value={filter.query}
              placeholder={text.filterShort}
              aria-label={text.filter}
              title={text.filter}
              onChange={(e) => change({ query: e.target.value })}
            />
            <button
              type="button"
              className="icon-button"
              aria-expanded={filtersOpen}
              aria-label={text.conditions}
              title={text.conditions}
              data-active={conditions > 0 || undefined}
              onClick={() => setFiltersOpen(!filtersOpen)}
            >
              <Icon name="filter" />
            </button>
          </div>
          {filtersOpen && (
            <div className="pull-conditions">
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
        </div>
      )}
      {data !== null && data.length > 0 && shown.length === 0 && (
        <p className="side-note">{text.noMatch}</p>
      )}
      <ul className="pull-list">
        {shown.map((pull) => {
          const run = runs.find((r) => r.prNumber === pull.number);
          return (
            <li key={pull.number}>
              <a
                href={href(repo, pull.number)}
                aria-current={pull.number === selected ? "page" : undefined}
                data-draft={pull.isDraft || undefined}
              >
                <Glyph state={run === undefined ? "empty" : glyphState(run)} />
                <span className="pull-title">{pull.title}</span>
                <span className="pull-meta">
                  <span className="tabular">#{pull.number}</span>
                  <span className="clip">{pull.author}</span>
                  <span className="nowrap">{formatAgo(pull.updatedAt, lang)}</span>
                  {run !== undefined && (
                    <span className="pull-status" data-state={glyphState(run)}>
                      {statusLabel(run)}
                    </span>
                  )}
                </span>
                {(pull.isDraft || pull.isFork || pull.labels.length > 0) && (
                  <span className="pull-labels">
                    {pull.isDraft && <span data-kind="state">{text.draft}</span>}
                    {pull.isFork && <span data-kind="state">{text.fork}</span>}
                    {pull.labels.map((label) => (
                      <span key={label}>{label}</span>
                    ))}
                  </span>
                )}
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

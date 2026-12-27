import { useMemo, useState } from "react";
import type { TestFile } from "../../shared/types.ts";
import { highlight } from "../highlight.ts";
import { t } from "../i18n.ts";
import { testTitles } from "../spec.ts";
import { Icon } from "./Icon.tsx";

function Source({ source }: { source: string }) {
  const lines = useMemo(() => highlight(source.replace(/\n$/, "")), [source]);
  return (
    <ol className="code" tabIndex={0}>
      {lines.map((tokens, i) => (
        // eslint-disable-next-line react/no-array-index-key -- 行番号そのものが key
        <li key={i}>
          <code>
            {tokens.map((token, j) => (
              // eslint-disable-next-line react/no-array-index-key -- 中身が変わればまとめて描き直す
              <span key={j} data-token={token.kind}>
                {token.text}
              </span>
            ))}
          </code>
        </li>
      ))}
    </ol>
  );
}

/** AI が書いたテストのファイルと、その中身 */
export function CodeView({ files }: { files: TestFile[] }) {
  const [path, setPath] = useState<string | null>(null);
  const file = files.find((f) => f.path === path) ?? files[0];
  if (file === undefined) return null;
  return (
    <div className="code-view">
      <ul className="code-files" aria-label={t().tests.code}>
        {files.map((f) => {
          const count = testTitles(f.content ?? "").length;
          return (
            <li key={f.path}>
              <button
                type="button"
                aria-current={f === file ? "true" : undefined}
                title={f.path}
                onClick={() => setPath(f.path)}
              >
                <Icon name="file" size={14} />
                <span className="clip">{f.path}</span>
                {count > 0 && (
                  <span className="faint tabular" title={t().tests.testCount(count)}>
                    {count}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {file.content === null ? (
        <p className="empty">{t().run.tooLarge}</p>
      ) : (
        <Source key={file.path} source={file.content} />
      )}
    </div>
  );
}

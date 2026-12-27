import { type ReactNode, useEffect, useRef, useState } from "react";
import type { LogEntry, LogKind } from "../../shared/types.ts";
import { api } from "../api.ts";
import { formatClock } from "../format.ts";
import { t } from "../i18n.ts";
import { groupLog, type LogBlock, splitTool, testResult } from "../transcript.ts";
import { Icon, type IconName } from "./Icon.tsx";

const POLL_MS = 1000;
const NONE: LogKind[] = [];
/** これより多い操作は畳む */
const TOOLS_SHOWN = 4;

/** 続きだけを読み足していく。動いている間は 1 秒ごとに読む */
function useLog(runId: string, active: boolean): LogEntry[] | null {
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const last = useRef(0);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async (): Promise<void> => {
      try {
        const { entries: more } = await api.log(runId, last.current);
        if (!alive) return;
        last.current = more.at(-1)?.seq ?? last.current;
        setEntries((now) => (now !== null && more.length === 0 ? now : [...(now ?? []), ...more]));
      } catch {
        // 次に読めたときに、抜けた分も届く
      }
      if (alive && active) timer = setTimeout(() => void read(), POLL_MS);
    };
    void read();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [runId, active]);
  return entries;
}

const TOOL_ICONS: Record<string, IconName> = {
  Read: "read",
  Write: "file",
  Edit: "edit",
  Grep: "search",
  Glob: "search",
};

function Tools({ lines, open }: { lines: string[]; open: boolean }) {
  const list = (
    <ul className="log-tools">
      {lines.map((line, i) => {
        const { name, target } = splitTool(line);
        return (
          // eslint-disable-next-line react/no-array-index-key -- 足されるだけで、並びは変わらない
          <li key={i} title={target}>
            <Icon name={TOOL_ICONS[name] ?? "terminal"} size={14} />
            <span>{name}</span>
            <code>{target}</code>
          </li>
        );
      })}
    </ul>
  );
  if (lines.length <= TOOLS_SHOWN || open) return list;
  const names = [...new Set(lines.map((line) => splitTool(line).name))];
  return (
    <details className="log-fold">
      <summary>
        {t().run.toolCount(lines.length)} <span className="faint">{names.join(", ")}</span>
      </summary>
      {list}
    </details>
  );
}

function Output({ lines, open }: { lines: string[]; open: boolean }) {
  const [first = "", ...rest] = lines;
  const command = first.startsWith("$ ");
  return (
    <details className="log-output" open={open || !command}>
      <summary>
        <Icon name="terminal" size={14} />
        <code>{command ? first.slice(2) : t().run.logKinds.output}</code>
      </summary>
      {(command ? rest : lines).length > 0 && <pre>{(command ? rest : lines).join("\n")}</pre>}
    </details>
  );
}

function Block({ block, last }: { block: LogBlock; last: boolean }) {
  const [text = ""] = block.lines;
  switch (block.kind) {
    case "say":
      return (
        <div className="log-say">
          {block.lines.map((line, i) => (
            // eslint-disable-next-line react/no-array-index-key -- 足されるだけで、並びは変わらない
            <p key={i}>{line}</p>
          ))}
        </div>
      );
    case "tool":
      return <Tools lines={block.lines} open={last} />;
    case "output":
      return <Output lines={block.lines} open={last} />;
    case "note": {
      const result = testResult(text);
      return (
        <p className="log-note" data-result={result && (result.passed ? "passed" : "failed")}>
          {result !== null && <Icon name={result.passed ? "check" : "close"} size={14} />}
          <span>{result === null ? text : result.title}</span>
          <time dateTime={block.at}>{formatClock(block.at)}</time>
        </p>
      );
    }
  }
}

/** ジョブの経過を、AI との対話のように読める形で出す */
export function Transcript({
  runId,
  active,
  hidden = NONE,
  omit = null,
  children,
}: {
  runId: string;
  active: boolean;
  hidden?: LogKind[];
  /** 画面の別の場所に出しているので、ここでは省く行 */
  omit?: string | null;
  /** 先頭に出すもの */
  children?: ReactNode;
}) {
  const entries = useLog(runId, active);
  const box = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const text = t().run;
  const blocks = groupLog(
    (entries ?? []).filter((entry) => !hidden.includes(entry.kind) && entry.text !== omit),
  );
  const lastSeq = entries?.at(-1)?.seq;

  // 下端を見ている間だけ、新しい行に合わせて送る。上を読んでいる人の位置は動かさない
  useEffect(() => {
    if (follow.current && box.current !== null) box.current.scrollTop = box.current.scrollHeight;
  }, [lastSeq]);

  return (
    <div
      ref={box}
      className="transcript"
      tabIndex={0}
      role="log"
      aria-label={text.log}
      aria-live="off"
      onScroll={(e) => {
        const el = e.currentTarget;
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
    >
      <div className="transcript-lines">
        {children}
        {entries !== null && blocks.length === 0 && <p className="muted">{text.emptyLog}</p>}
        {blocks.map((block, i) => (
          <Block key={block.seq} block={block} last={active && i === blocks.length - 1} />
        ))}
      </div>
    </div>
  );
}

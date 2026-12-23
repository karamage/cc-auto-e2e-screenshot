import { useEffect, useRef, useState } from "react";
import { LOG_KINDS, type LogEntry, type LogKind } from "../../shared/types.ts";
import { api } from "../api.ts";
import { formatClock } from "../format.ts";
import { t } from "../i18n.ts";

const POLL_MS = 1000;

/** 続きだけを読み足していく。動いている間は 1 秒ごとに読む */
function useLog(runId: string, active: boolean): LogEntry[] {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const last = useRef(0);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async (): Promise<void> => {
      try {
        const { entries: more } = await api.log(runId, last.current);
        if (!alive) return;
        if (more.length > 0) {
          last.current = more.at(-1)?.seq ?? last.current;
          setEntries((now) => [...now, ...more]);
        }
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

export function LogView({ runId, active }: { runId: string; active: boolean }) {
  const entries = useLog(runId, active);
  const [hidden, setHidden] = useState<LogKind[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const text = t().run;
  const shown = entries.filter((entry) => !hidden.includes(entry.kind));
  const lastSeq = shown.at(-1)?.seq;

  // 下端を見ている間だけ、新しい行に合わせて送る。上を読んでいる人の位置は動かさない
  useEffect(() => {
    if (follow.current && box.current !== null) box.current.scrollTop = box.current.scrollHeight;
  }, [lastSeq]);

  return (
    <section className="log" aria-labelledby="log-heading">
      <div className="section-head">
        <h2 id="log-heading">{text.log}</h2>
        <div className="log-filter">
          {LOG_KINDS.map((kind) => (
            <label key={kind} className="check">
              <input
                type="checkbox"
                checked={!hidden.includes(kind)}
                onChange={(e) =>
                  setHidden(e.target.checked ? hidden.filter((k) => k !== kind) : [...hidden, kind])
                }
              />
              {text.logKinds[kind]}
            </label>
          ))}
        </div>
      </div>
      <div
        ref={box}
        className="log-lines"
        tabIndex={0}
        role="log"
        aria-labelledby="log-heading"
        aria-live="off"
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {shown.length === 0 && <p>{text.emptyLog}</p>}
        {shown.map((entry) => (
          <div key={entry.seq} data-kind={entry.kind}>
            <time dateTime={entry.at}>{formatClock(entry.at)}</time>
            <span>{entry.text}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

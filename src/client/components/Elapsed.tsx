import { useEffect, useState } from "react";
import { formatElapsed } from "../format.ts";

/** 経過時間。to が無い間は 1 秒ごとに進める */
export function Elapsed({ from, to }: { from: string; to: string | null }) {
  const [now, setNow] = useState(Date.now());
  const active = to === null;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return <span className="tabular">{formatElapsed(from, to, now)}</span>;
}

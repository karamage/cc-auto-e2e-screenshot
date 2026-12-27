import type { Lang } from "../shared/i18n.ts";
import type { RunSummary } from "../shared/types.ts";
import { t } from "./i18n.ts";

/** ジョブの種類。失敗を直すジョブなら、そのことも添える */
export function jobTitle(run: RunSummary): string {
  const kind = t().kind[run.kind];
  return run.fixOf === null ? kind : t().jobs.fixing(kind);
}

export function formatWhen(iso: string, lang: Lang): string {
  return new Date(iso).toLocaleString(lang === "ja" ? "ja-JP" : "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** ログの時刻。15:04:05 */
export function formatClock(iso: string): string {
  const at = new Date(iso);
  return [at.getHours(), at.getMinutes(), at.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

/** 125 秒なら 2:05、1 時間を超えたら 1:02:05 */
export function formatElapsed(from: string, to: string | null, now = Date.now()): string {
  const end = to === null ? now : Date.parse(to);
  const total = Math.max(0, Math.floor((end - Date.parse(from)) / 1000));
  const pad = (n: number): string => String(n).padStart(2, "0");
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes}:${pad(total % 60)}`;
  return `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${pad(total % 60)}`;
}

/** 環境変数の欄。1 行に 1 つの NAME=value */
export function formatEnv(env: Record<string, string>): string {
  return Object.entries(env)
    .map(([name, value]) => `${name}=${value}`)
    .join("\n");
}

/** 読めない行があれば、その行を invalid で返す */
export function parseEnv(text: string): { env: Record<string, string>; invalid: string | null } {
  const env: Record<string, string> = {};
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const at = line.indexOf("=");
    if (at <= 0) return { env, invalid: line };
    env[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return { env, invalid: null };
}

export function splitLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

const AGO_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400],
  ["hour", 3600],
  ["minute", 60],
];

/** 「3 時間前」。一覧で新しさを見比べるためのもので、正確な時刻は formatWhen で出す */
export function formatAgo(iso: string, lang: Lang, now = Date.now()): string {
  const seconds = Math.max(0, (now - Date.parse(iso)) / 1000);
  const format = new Intl.RelativeTimeFormat(lang, { numeric: "auto", style: "short" });
  for (const [unit, size] of AGO_UNITS) {
    if (seconds >= size) return format.format(-Math.floor(seconds / size), unit);
  }
  return format.format(0, "second");
}

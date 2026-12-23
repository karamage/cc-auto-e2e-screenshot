import { arr, obj } from "../validate.ts";

export interface ReportedFailure {
  /** <spec のファイル> › <テスト名> */
  title: string;
  error: string;
  /** 失敗時のスクリーンショットの絶対パス */
  attachments: string[];
  /** trace.zip の絶対パス。ブラウザのエラーを読むのに使う */
  traces: string[];
}

export interface PlaywrightReport {
  passed: string[];
  failed: ReportedFailure[];
  /** テストの外のエラー（対象アプリが起動しない、spec の構文エラーなど） */
  errors: string[];
}

const MAX_ERROR = 4000;
// 制御文字を正規表現のリテラルに書くと lint に掛かるので組み立てる
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

export function stripAnsi(text: string): string {
  return text.replace(ANSI, "");
}

function clean(message: unknown): string {
  return stripAnsi(String(message ?? "")).trim();
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Playwright の json reporter の出力。suites は入れ子になり、specs がテスト 1 件ずつ */
export function parsePlaywrightReport(value: unknown): PlaywrightReport {
  const report = obj(value, "report");
  const passed: string[] = [];
  const failed: ReportedFailure[] = [];
  const visit = (raw: unknown): void => {
    const suite = obj(raw, "suite");
    for (const rawSpec of list(suite.specs)) {
      const spec = obj(rawSpec, "spec");
      const title = `${String(spec.file ?? "")} › ${String(spec.title ?? "")}`;
      if (spec.ok === true) {
        passed.push(title);
        continue;
      }
      const results = list(spec.tests)
        .flatMap((t) => list(obj(t, "test").results))
        .map((r) => obj(r, "result"));
      const attachments = results
        .flatMap((r) => list(r.attachments))
        .map((a) => obj(a, "attachment"));
      const paths = (contentType: string): string[] =>
        attachments.flatMap((a) =>
          a.contentType === contentType && typeof a.path === "string" ? [a.path] : [],
        );
      failed.push({
        title,
        error: results
          .flatMap((r) => list(r.errors).map((e) => clean(obj(e, "error").message)))
          .join("\n\n")
          .slice(0, MAX_ERROR),
        attachments: paths("image/png"),
        traces: paths("application/zip"),
      });
    }
    for (const child of list(suite.suites)) visit(child);
  };
  for (const suite of arr(report.suites ?? [], "suites")) visit(suite);
  return {
    passed,
    failed,
    errors: list(report.errors).map((e) => clean(obj(e, "error").message)),
  };
}

/** 対象アプリが起動しなかった。テストを直しても通らないので、テストの判定には回さない */
export function isServerFailure(report: PlaywrightReport | null): boolean {
  return report === null || report.errors.some((e) => e.includes("config.webServer"));
}

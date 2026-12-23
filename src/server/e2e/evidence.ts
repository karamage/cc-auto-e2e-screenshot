import type { Lang } from "../../shared/i18n.ts";
import { DEFAULT_VARIANT, type TestPlan, type Variant } from "../../shared/types.ts";
import { shotFileName } from "./plan.ts";

/** この印の間だけをツールが書き換える。人が書いた本文には触らない */
export const EVIDENCE_START = "<!-- cc-auto-e2e-screenshot:start -->";
export const EVIDENCE_END = "<!-- cc-auto-e2e-screenshot:end -->";

export const PROJECT_URL = "https://github.com/karamage/cc-auto-e2e-screenshot";

export interface Evidence {
  section: string;
  /** gh の --attach に渡すパス。section に書いたパスと同じ文字列 */
  attachments: string[];
}

/** 表のセルや代替テキストを壊す文字を逃がす。claude が書いた文なので、HTML としても読ませない */
function escape(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replace(/[\\|[\]`*_@#]/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** 場面ごとに 1 行、条件ごとに 1 列の表。画像は実行のディレクトリからの相対パスで書く */
export function buildEvidence(input: {
  plan: TestPlan;
  variants: Variant[];
  headSha: string;
  lang: Lang;
}): Evidence {
  const { plan, variants, lang } = input;
  const attachments: string[] = [];
  const rows = plan.shots.map((shot) => {
    const images = variants.map((variant) => {
      const path = `./screenshots/${shotFileName(shot.id, variant.id)}`;
      attachments.push(path);
      return `![${shot.id} ${variant.id}](${path})`;
    });
    return `| ${escape(shot.title)} | ${images.join(" | ")} |`;
  });
  const heading = lang === "ja" ? "スクリーンショット" : "Screenshot";
  const labels = variants.map((v) => (v.id === DEFAULT_VARIANT.id ? heading : escape(v.label)));
  const sha = input.headSha.slice(0, 7);
  const link = `[CC Auto E2E Screenshot](${PROJECT_URL})`;
  const section = [
    EVIDENCE_START,
    lang === "ja" ? "## スクリーンショット" : "## Screenshots",
    "",
    `| ${lang === "ja" ? "画面" : "Screen"} | ${labels.join(" | ")} |`,
    `| --- | ${variants.map(() => "---").join(" | ")} |`,
    ...rows,
    "",
    lang === "ja"
      ? `<sub>🤖 ${link} が \`${sha}\` をローカルで起動し、AI が書いた E2E テスト（Playwright）で撮影しました。API の応答はモックのことがあります。</sub>`
      : `<sub>🤖 ${link} ran \`${sha}\` locally and captured these with AI-written E2E tests (Playwright). API responses may be mocked.</sub>`,
    EVIDENCE_END,
  ].join("\n");
  return { section, attachments };
}

function removeMarkers(text: string): string {
  return text.replaceAll(EVIDENCE_START, "").replaceAll(EVIDENCE_END, "");
}

/**
 * 前に貼った区間があれば差し替え、無ければ末尾に足す。
 * 人が片方の印だけを消していることがあるので、一番後ろの END とそれより前の START を組にし、
 * 組にならなかった印は印の文字列だけを消す
 */
export function mergeEvidence(body: string, section: string): string {
  const lastEnd = body.lastIndexOf(EVIDENCE_END);
  const start = lastEnd === -1 ? -1 : body.lastIndexOf(EVIDENCE_START, lastEnd);
  if (start === -1) {
    const rest = removeMarkers(body).trimEnd();
    return rest === "" ? `${section}\n` : `${rest}\n\n${section}\n`;
  }
  // START より前の END は組の外にあるので、START から後ろで最初の END を取る
  const end = body.indexOf(EVIDENCE_END, start) + EVIDENCE_END.length;
  return removeMarkers(body.slice(0, start)) + section + removeMarkers(body.slice(end));
}

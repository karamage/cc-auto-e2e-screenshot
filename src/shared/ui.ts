/**
 * 画面の見た目の好み。デスクトップアプリは起動のたびにポートが変わり、
 * ブラウザの localStorage が引き継がれないので、サーバに置く
 */
export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

export interface UiPrefs {
  theme: Theme;
  sidebarOpen: boolean;
  sidebarWidth: number;
  agentWidth: number;
}

export const SIDEBAR_RANGE = { min: 220, max: 440 } as const;
export const AGENT_RANGE = { min: 320, max: 640 } as const;

export const DEFAULT_UI: UiPrefs = {
  theme: "system",
  sidebarOpen: true,
  sidebarWidth: 288,
  agentWidth: 400,
};

export function clampTo(range: { min: number; max: number }, value: number): number {
  return Math.round(Math.min(range.max, Math.max(range.min, value)));
}

/** 読めない項目は既定に戻す。好みが壊れていても、画面は開けるようにする */
export function parseUiPrefs(raw: unknown): UiPrefs {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const width = (value: unknown, range: { min: number; max: number }, fallback: number): number =>
    typeof value === "number" && Number.isFinite(value) ? clampTo(range, value) : fallback;
  return {
    theme: THEMES.find((theme) => theme === o.theme) ?? DEFAULT_UI.theme,
    sidebarOpen: typeof o.sidebarOpen === "boolean" ? o.sidebarOpen : DEFAULT_UI.sidebarOpen,
    sidebarWidth: width(o.sidebarWidth, SIDEBAR_RANGE, DEFAULT_UI.sidebarWidth),
    agentWidth: width(o.agentWidth, AGENT_RANGE, DEFAULT_UI.agentWidth),
  };
}

import { useSyncExternalStore } from "react";
import { DEFAULT_UI, type Theme, type UiPrefs } from "../shared/ui.ts";

/** 画面の見た目の好み。変えるとすぐに画面に出し、サーバへの保存は main.tsx がまとめて行う */
let current: UiPrefs = DEFAULT_UI;
const listeners = new Set<() => void>();

export function getPrefs(): UiPrefs {
  return current;
}

export function setPrefs(patch: Partial<UiPrefs>): void {
  current = { ...current, ...patch };
  for (const listener of listeners) listener();
}

export function subscribePrefs(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePrefs(): UiPrefs {
  return useSyncExternalStore(subscribePrefs, getPrefs);
}

/** system なら OS に合わせる */
export function resolveTheme(theme: Theme, osIsDark: boolean): "light" | "dark" {
  if (theme !== "system") return theme;
  return osIsDark ? "dark" : "light";
}

/** <html data-theme> にテーマを出し、好みか OS の設定が変わったら付け替える */
export function applyTheme(): void {
  const os = window.matchMedia("(prefers-color-scheme: dark)");
  const apply = (): void => {
    document.documentElement.dataset.theme = resolveTheme(current.theme, os.matches);
  };
  apply();
  subscribePrefs(apply);
  os.addEventListener("change", apply);
}

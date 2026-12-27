import { expect, test } from "bun:test";
import { DEFAULT_UI, parseUiPrefs } from "./ui.ts";

test("画面の好みは、読めない項目だけを既定に戻す", () => {
  expect(parseUiPrefs(null)).toEqual(DEFAULT_UI);
  expect(parseUiPrefs({ theme: "dark", sidebarOpen: false, sidebarWidth: 300 })).toEqual({
    ...DEFAULT_UI,
    ...{ theme: "dark", sidebarOpen: false, sidebarWidth: 300 },
  });
  expect(parseUiPrefs({ theme: "sepia", agentWidth: "400" })).toEqual(DEFAULT_UI);
  // 画面に収まる幅にそろえる
  expect(parseUiPrefs({ sidebarWidth: 9999, agentWidth: 1 })).toMatchObject({
    sidebarWidth: 440,
    agentWidth: 320,
  });
});

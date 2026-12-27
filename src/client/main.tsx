import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { isLang, langFromLocale } from "../shared/i18n.ts";
import { parseUiPrefs } from "../shared/ui.ts";
import { App } from "./App.tsx";
import { api } from "./api.ts";
import { markPlatform, routeExternalLinks } from "./desktop.ts";
import { getLang, setLang, subscribeLang } from "./i18n.ts";
import { applyTheme, getPrefs, setPrefs, subscribePrefs } from "./prefs.ts";
import "./styles/index.css";

/** 枠の幅は引きずる間に何度も変わるので、落ち着いてから保存する */
const SAVE_PREFS_MS = 400;

function savePrefsLater(): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  subscribePrefs(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      void api.saveUi(getPrefs()).catch(() => {
        // 覚えられなくても、この画面では選んだ見た目で動く
      });
    }, SAVE_PREFS_MS);
  });
}

async function bootstrap(): Promise<void> {
  const container = document.getElementById("root");
  if (container === null) throw new Error("#root not found");

  // 画面で選んだ言語。選んだことが無ければ OS の言語に合わせる
  const [saved, ui] = await Promise.all([
    api.lang().catch(() => ({ lang: null })),
    api.ui().catch(() => null),
  ]);
  setLang(isLang(saved.lang) ? saved.lang : langFromLocale(navigator.language));
  document.documentElement.lang = getLang();
  subscribeLang(() => {
    document.documentElement.lang = getLang();
    void api.saveLang(getLang()).catch(() => {
      // 覚えられなくても、この画面では選んだ言語で動く
    });
  });
  setPrefs(parseUiPrefs(ui));
  applyTheme();
  savePrefsLater();
  markPlatform();

  routeExternalLinks(api.postJson);
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void bootstrap();

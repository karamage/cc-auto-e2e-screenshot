import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { isLang, langFromLocale } from "../shared/i18n.ts";
import { App } from "./App.tsx";
import { api } from "./api.ts";
import { routeExternalLinks } from "./desktop.ts";
import { getLang, setLang, subscribeLang } from "./i18n.ts";
import "./styles.css";

async function bootstrap(): Promise<void> {
  const container = document.getElementById("root");
  if (container === null) throw new Error("#root not found");

  // 画面で選んだ言語。選んだことが無ければ OS の言語に合わせる
  const saved = await api.lang().catch(() => ({ lang: null }));
  setLang(isLang(saved.lang) ? saved.lang : langFromLocale(navigator.language));
  document.documentElement.lang = getLang();
  subscribeLang(() => {
    document.documentElement.lang = getLang();
    void api.saveLang(getLang()).catch(() => {
      // 覚えられなくても、この画面では選んだ言語で動く
    });
  });

  routeExternalLinks(api.postJson);
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void bootstrap();

/**
 * デスクトップアプリとして動くための部品。
 * webview では新しいウィンドウを開けないので、サーバ経由で OS に頼む
 */

const TOKEN_KEY = "cc-auto-e2e-screenshot:token";

/** API の合言葉。デスクトップアプリが URL の ?token= で渡す。再読み込みしても使えるよう覚えておく */
export function apiToken(): string | null {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("token");
    if (fromUrl !== null) {
      sessionStorage.setItem(TOKEN_KEY, fromUrl);
      return fromUrl;
    }
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

type Post = (path: string, body: unknown) => Promise<unknown>;

/** 外部の URL を既定のブラウザで開く */
export function openExternal(post: Post, url: string): void {
  void post("/api/system/open", { url }).catch(() => {
    // サーバに頼めなければ、webview に任せる
    window.open(url, "_blank", "noopener,noreferrer");
  });
}

/**
 * 画面の外へのリンクを、webview の中ではなく既定のブラウザで開く。
 * リンクごとに書き換えずに済むよう、文書全体のクリックで拾う。
 * デスクトップアプリでは tauri-plugin-shell が body で target="_blank" のリンクを横取りし、
 * 権限の無い IPC を呼んで何もしない。キャプチャ段階で先に拾い、そこへ伝えない
 */
export function routeExternalLinks(post: Post): void {
  window.addEventListener(
    "click",
    (event) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as
        | HTMLAnchorElement
        | null
        | undefined;
      if (anchor === null || anchor === undefined) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin === window.location.origin) return;
      if (url.protocol !== "https:" && url.protocol !== "http:") return;
      event.preventDefault();
      event.stopPropagation();
      openExternal(post, url.href);
    },
    true,
  );
}

/** ⌘ を使う OS か */
export function isMac(): boolean {
  return typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
}

/** ショートカットの表記。macOS なら ⌘K、ほかは Ctrl+K */
export function shortcut(key: string): string {
  return isMac() ? `⌘${key}` : `Ctrl+${key}`;
}

/**
 * macOS のデスクトップアプリは、閉じるなどの 3 つのボタンを画面の上に重ねて出す（tauri.conf.json の titleBarStyle）。
 * その場所を空けられるよう、<html> に印を付ける。合言葉があるのはデスクトップアプリのときだけ
 */
export function markPlatform(): void {
  if (!isMac() || apiToken() === null) return;
  const root = document.documentElement;
  const mark = (): void => {
    // 全画面のときは、ボタンが隠れる
    if (window.innerHeight >= window.screen.height) delete root.dataset.titlebar;
    else root.dataset.titlebar = "overlay";
  };
  mark();
  window.addEventListener("resize", mark);
}

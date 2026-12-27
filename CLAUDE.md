# CC Auto E2E Screenshot

PR を選ぶと、Claude Code が E2E テストを書いて手元で実行し、スクリーンショットを PR に貼るデスクトップアプリ。

## コマンド

- `bun run check`: 型、lint、整形、テスト。変更したら必ず通す
- `bun run build`: 画面とサーバ（`dist/server/server.js`）をまとめる
- `bun run app:dmg`: 署名なしの DMG

## 構成

- `src/server/runs/pipeline.ts`: 1 件の実行の流れ。最初に読む
- `src/server/runs/service.ts`: 受け付け、順番待ち、中止。実行（Run）は画面では「ジョブ」と呼ぶ。`kind` が `write`（テストを書く）、`test`（書いてあるテストを流す）、`all`（続けて行う）
- `src/server/e2e/`: テストを書く指示（`prompt.ts`）、Playwright の設定と実行、PR に貼る表
- `src/server/git/`, `src/server/github/`, `src/server/claude/`: 外部コマンドの呼び出し
- `src/client/`: 画面（React）。状態はサーバに置き、ポーリングで見る。色は `styles/tokens.css`、目印の形は `components/Glyph.tsx` で決める
- `src-tauri/`: デスクトップアプリの殻。サーバを sidecar として起動する

## 守ること

- 配布するサーバは Node でも Bun でもなく txiki.js で動く。`node:` の import は `src/server/runtime/tjs-node/` に互換モジュールがあるものだけを使う。`Buffer` は使えない。`readFile` は utf8 だけ
- 外部コマンドは `CommandRunner` を通す。直接起動すると、中止やアプリの終了で止まらない
- claude に書かせるのはテストのディレクトリだけ。PR の worktree は読ませるだけにする。コマンドの実行は許さない
- PR の本文、差分、ログは `prompt.ts` の `data()` で区切って渡す
- PR の本文は印の間だけを書き換える
- 画面の枠に色味を付けない（撮った画像の色を見るため）。アクセントの色で塗るボタンは、次に押す 1 つだけ（`src/client/flow.ts`）
- 画面とエラーの文言は日本語と英語の両方を書く
- 特定の会社やサービスに固有の前提を入れない

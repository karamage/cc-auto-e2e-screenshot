<div align="center">
  <img src="assets/icon.png" alt="CC Auto E2E Screenshot のロゴ" width="120" height="120">

  <h1>CC Auto E2E Screenshot</h1>

  <p>PR を選ぶと、変わった画面の E2E テストを AI が書いて手元で実行し、撮ったスクリーンショットを PR に貼ります。</p>

  <p><a href="README.md">English README</a></p>
</div>

CC Auto E2E Screenshot は、macOS と Linux で動くデスクトップアプリです。手元の [Claude Code](https://claude.com/claude-code) と [GitHub CLI](https://cli.github.com) を使います。Web アプリのリポジトリなら種類を問わず使え、リポジトリ側の準備は要りません。

> [!WARNING]
> PR を実行すると、その PR のコードが、あなたの PC であなたのユーザーの権限で動きます。サンドボックスはありません。作成者を信頼できる PR か、差分を読んで確かめた PR だけを実行してください。詳しくは [SECURITY.md](SECURITY.md) にあります。

> [!NOTE]
> Anthropic とは関係のない個人のプロジェクトです。スクリーンショットは**あなたの** GitHub アカウントから投稿し、Claude の利用は**あなたの**プランか API キーから消費します。

## 仕組み

テストの作成、実行、PR への貼り付けは、別々に行います。何をするテストかを読んでから実行し、画像を確かめてから貼れます。チェックを入れれば、続けて行うこともできます。

**テストを作る**

1. **PR を取得**: このアプリ専用の git worktree に取り出します。あなたの作業中のファイルやブランチには触りません。
2. **起動方法を調べる**: 最初の実行で、Claude がリポジトリを読み、準備と起動のコマンドを調べます。結果は保存され、書き換えられます。
3. **テストを書く**: Claude が差分を読み、レビューする人が見るべき画面を決めて、Playwright のテストを書きます。アプリの外の API への通信はモックします。
4. **テストを見直す**: 別の Claude が、撮り漏らした画面や誤ったモックを探して直します。設定で省けます。

作り終えると、PR の画面に、場面ごとの操作、確かめること、使うデータが並びます。コードも開けます。直したいところは言葉で伝えられ、PR が更新されたら最新に合わせられます。

**実行する**

1. **依存を入れる**: worktree に依存を入れます。前の実行から変わっていなければ省きます。
2. **実行して撮る**: テストが落ちたら、テスト、PR、環境のどれが原因かを Claude が判定します。テストの不備なら直して流し直します（2 回まで）。

撮り終えると、PR の画面に画像が並びます。

**PR に貼る**

PR の本文かコメントに貼ります。もう一度貼ると前の分だけを差し替え、本文のほかの部分は変えません。

テストが通らないときや、撮ったあとで PR に push されたときは、貼らずに理由を知らせます。PR に不具合がありそうなときは、続けて貼るようにしていても、貼る前に止めて知らせます。画面に影響する変更が無い PR では、テストを書きません。

## インストール

次のものが要ります。

- macOS 11 以降、または x86_64 の Linux
- [git](https://git-scm.com) と [Node.js](https://nodejs.org)（npm を含む）
- [GitHub CLI](https://cli.github.com)。`gh auth login` でログインしておきます。`gh pr edit --attach` に対応した版が必要です
- [Claude Code](https://claude.com/claude-code)。ログインしておきます。`--restricted` に対応した版が必要です

アプリは[最新のリリース](https://github.com/karamage/cc-auto-e2e-screenshot/releases/latest)からダウンロードできます。macOS では DMG を開き、アプリを「アプリケーション」に入れてください。

Playwright と Chromium は、最初の実行でアプリのデータの置き場所に入ります。

## 使い方

1. **リポジトリを追加**を押し、`owner/repo`、GitHub の URL、手元の clone のパスのどれかを入れます。いくつでも登録できます。`.env.local` のように git に入っていないファイルが起動に要るなら、パスで登録してください。
2. PR を選び、**テストを作る**を押します。「エラー表示も撮る」のような指示も添えられます。
3. テストの内容を読んで、**実行して撮る**を押します。
4. 画像を確かめて、**PR に貼る**を押します。

### ジョブ

動いている間は、いまの段階、していること、テスト 1 件ずつの状態が見えます。画面上の**ジョブ**には、すべてのリポジトリのジョブが並びます。開くとログを読め、進行、AI の発話、AI の操作、コマンドの出力で絞り込めます。ジョブは止める、もう一度行う、記録を消すことができます。同時に動くのは 2 件までで、残りは順番を待ちます。終わると通知が出ます。

### リポジトリの設定

| 設定 | 内容 |
| --- | --- |
| アプリの起動 | 準備と起動のコマンド、URL、ポート、環境変数、clone からコピーするファイル |
| 画面の大きさ | ブラウザの幅と高さ |
| 撮り分ける条件 | ライトとダーク、2 つの言語、PC とスマートフォンなど、同じ画面を条件を変えて撮ります。PR では横に並びます |
| このリポジトリでの指示 | ログインの方法など、Claude に伝えておくこと |
| テストの見直し | 別の Claude による見直しをするか |
| モデル | 使う Claude のモデル。Opus、Sonnet、Haiku、Fable から選ぶか、ID で指定します |
| 貼る場所 | PR の本文かコメント |

## データの置き場所

すべて `~/.config/cc-auto-e2e-screenshot/` に置きます。環境変数 `CC_AUTO_E2E_HOME` で変えられます。

| パス | 中身 |
| --- | --- |
| `repos.json` | 登録したリポジトリと設定。入力した環境変数も含みます |
| `repos/` | アプリが clone したもの |
| `worktrees/` | PR ごとの worktree。PR が閉じたら消します |
| `playwright/` | Playwright と、PR ごとに書いたテスト |
| `runs/` | 直近 100 回分のログとスクリーンショット |

## 開発

[Bun](https://bun.sh) が要ります。デスクトップアプリを作るには Rust も要ります。

```sh
bun install
bun run start          # 画面をビルドして、ブラウザで開く
bun run check          # 型、lint、整形、テスト
bun run app:dev        # デスクトップアプリとして動かす
bun run app:dmg        # 署名なしの DMG を作る
bun run release:mac    # 署名と公証をした DMG を作る（Developer ID が必要）
```

画面を直すときは、`bun run dev:server` と `bun run dev:client` を並べて動かします。

デスクトップアプリは [Tauri](https://tauri.app) の殻で、小さなサーバを sidecar として起動します。サーバは [Hono](https://hono.dev) で書き、1 つのファイルにまとめて [txiki.js](https://github.com/saghul/txiki.js) で動かします。ランタイムが小さいので、アプリも小さく済みます。開発中は同じサーバを Bun で動かします。

## ライセンス

[MIT](LICENSE)

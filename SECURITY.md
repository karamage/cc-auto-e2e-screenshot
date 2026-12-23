# Security Policy

## Reporting a vulnerability

Please report vulnerabilities privately through [GitHub's vulnerability reporting](https://github.com/karamage/cc-auto-e2e-screenshot/security/advisories/new). Do not open a public issue.

## Supported versions

Only the [latest release](https://github.com/karamage/cc-auto-e2e-screenshot/releases/latest) receives security fixes.

## What the app does and does not protect against

Running a pull request executes its code: the setup command, the app itself and the tests written by the AI all run with your user's permissions, without a sandbox. Only run pull requests whose authors you trust, or whose diff you have read.

Claude itself is confined. It can read the worktree of the pull request, its own test directory, and the log and screenshots of the job, write only to the test directory, and cannot run commands. This limits what hidden instructions in a pull request can make Claude do directly, but the tests it writes and the setup and start commands it chooses are executed. The commands are saved in the repository settings and used for later pull requests too.

---

## 脆弱性の報告

脆弱性は [GitHub の非公開の報告機能](https://github.com/karamage/cc-auto-e2e-screenshot/security/advisories/new)から報告してください。公開の Issue には書かないでください。

## サポートするバージョン

セキュリティの修正を行うのは[最新のリリース](https://github.com/karamage/cc-auto-e2e-screenshot/releases/latest)だけです。

## このアプリが守ることと、守らないこと

PR を実行すると、その PR のコードが動きます。準備のコマンド、対象のアプリ、AI が書いたテストは、どれもサンドボックスなしで、あなたのユーザーの権限で動きます。作成者を信頼できる PR か、差分を読んで確かめた PR だけを実行してください。

Claude 自身の操作は限定しています。読めるのは PR の worktree、テストの置き場所、ジョブのログと画像、書けるのはテストの置き場所だけで、コマンドは実行できません。PR に紛れた指示で Claude に直接させられることは限られますが、Claude が書いたテストと、Claude が決めた準備と起動のコマンドは実行されます。コマンドはリポジトリの設定に保存し、ほかの PR でも使います。

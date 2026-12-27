<div align="center">
  <img src="assets/icon.png" alt="CC Auto E2E Screenshot logo" width="120" height="120">

  <h1>CC Auto E2E Screenshot</h1>

  <p>Select a pull request, and AI generates Playwright E2E tests for the changed screens, runs them locally, and posts the screenshots to the PR.</p>

  <p>
    <a href="https://karamage.github.io/cc-auto-e2e-screenshot/">Website</a> ·
    <a href="https://github.com/karamage/cc-auto-e2e-screenshot/releases/latest">Download</a> ·
    <a href="README.ja.md">日本語の README</a>
  </p>

  <img src="assets/screenshot.png" alt="Pull request view in the app showing light and dark screenshots in the center and AI activity on the right">
</div>

CC Auto E2E Screenshot is an open-source desktop app for macOS and Linux that automates visual verification for pull requests. Using your local [Claude Code](https://claude.com/claude-code) and [GitHub CLI](https://cli.github.com), it writes and runs Playwright E2E tests for any repository containing a web app, with no repository setup required.

> [!WARNING]
> Running a pull request executes its code on your machine with your user permissions and without a sandbox. Only run pull requests from authors you trust or whose diff you have reviewed. See [SECURITY.md](SECURITY.md) for details.

> [!NOTE]
> This is an independent project and is not affiliated with or endorsed by Anthropic. Screenshots are posted from your GitHub account, and Claude usage counts against your own plan or API key.

## Requirements and Installation

Make sure you have the following installed:

- macOS 11 or later, or x86_64 Linux
- [git](https://git-scm.com) and [Node.js](https://nodejs.org) (including npm)
- [GitHub CLI](https://cli.github.com) signed in with `gh auth login` (must support `gh pr edit --attach`)
- [Claude Code](https://claude.com/claude-code) signed in (must support `--restricted`)

Download the app from the [latest release](https://github.com/karamage/cc-auto-e2e-screenshot/releases/latest). On macOS, open the DMG and drag the app into Applications. Playwright and Chromium are installed automatically into the app's data directory on the first run.

## Quick Start

1. Click **Add repository** and enter `owner/repo`, a GitHub URL, or the path to a local clone. You can register multiple repositories. Use a local path if the app needs git-ignored files such as `.env.local`.
2. Select a pull request and click **Create tests**. You can filter the PR list by label or author, hide drafts, and add custom instructions such as "also capture the error state".
3. Review the generated tests and click **Run and capture**.
4. Inspect the captured screenshots and click **Post to PR**.

Once tests are created, the PR page lists each screen's steps, checks, and test data, with the test code in the adjacent tab. You can request changes in plain language from the right panel or update the tests after new commits are pushed.

After capture, click any screenshot to enlarge it. Use the arrow keys to move between screens and variants, and press `C` to compare variants side by side.

## How It Works

Creating tests, running them, and posting to the PR are independent steps. You can inspect the test plan before running anything and verify the screenshots before posting, or chain multiple steps together when needed.

### 1. Create Tests

The app checks out the pull request into a dedicated git worktree, leaving your working files and branches untouched. On the first run, Claude inspects the repository to determine the setup and start commands and saves them. You can edit these commands at any time, and Claude never overwrites manual edits.

Next, Claude reads the PR diff, selects the screens reviewers need to see, and generates Playwright tests with external API calls mocked. A second Claude session then reviews the tests for missed screens and incorrect mocks and fixes them as needed; you can disable this review step in settings. No tests are generated for PRs without visible UI changes.

### 2. Run and Capture

The app installs dependencies in the worktree, starts the web app, executes the Playwright tests, and captures screenshots. Dependency installation is skipped when nothing has changed since the last run.

### 3. Post to PR

Screenshots are posted either to the PR description or as a comment. Posting again updates only the existing screenshot section and leaves the rest of the PR description intact.

As a safeguard, nothing is posted if tests are still failing or if new commits were pushed after capture; the app reports why instead. If the PR appears to contain a bug, the app stops and notifies you before posting even when steps are chained.

### 4. Fix with AI on Failure

When a job fails, a **Fix with AI** button appears next to it. The AI takes no action until you click the button. When triggered, Claude reads the failure log, diagnoses the cause, applies one fix, and retries the job. If it fails again, you can trigger another pass.

If test creation failed, Claude rewrites the tests based on the failure reason. If dependency installation, app startup, or a test run failed, Claude determines whether the cause lies in the tests, the PR, or the environment, then updates either the tests or the launch settings (setup/start commands, environment variables, and so on). If the PR itself appears to have a bug or changing launch settings would not resolve the failure, Claude makes no changes and explains why.

## Features and Configuration

### Job Management

While a job runs, you can monitor its current step, active task, and per-test status in real time. Opening **Jobs** in the top bar lists jobs across all repositories, and opening a job lets you filter its log by progress, AI messages, AI actions, or command output.

From the list or detail view, you can stop a running job, re-run it, or delete its record. Up to two jobs run concurrently while the rest wait in a queue, and you receive a notification when a job finishes.

### Keyboard Shortcuts and Appearance

| Key | Action |
| --- | --- |
| ⌘K | Search pull requests, repositories, jobs, and actions |
| ⌘L | Focus the AI instruction field on a pull request |
| ⌘Enter | Send the instruction |
| ⌘B | Toggle the sidebar |

On Linux, use `Ctrl` instead of `⌘`. You can switch the theme (light, dark, or match system) and interface language from the bottom-right corner.

### Repository Settings

| Setting | Description |
| --- | --- |
| Running the app | Setup command, start command, URL, port, environment variables, and files to copy from a local clone |
| Viewport | Browser window width and height |
| Variants | Capture each screen under multiple conditions (such as light/dark themes, locales, or desktop/mobile widths), displayed side by side in the PR |
| Instructions | Repository-specific guidance for Claude, such as how to sign in |
| Review the tests | Enable or disable the second Claude review session |
| Model | Claude model to use: choose Opus, Sonnet, Haiku, or Fable, or enter a custom model ID |
| Where to post | PR description or comment |

## Data Storage

All application data is stored in `~/.config/cc-auto-e2e-screenshot/`. Set the `CC_AUTO_E2E_HOME` environment variable to use a different directory.

| Path | Contents |
| --- | --- |
| `ui.json` | Theme and panel widths |
| `repos.json` | Registered repositories and settings, including configured environment variables |
| `repos/` | Git clones managed by the app |
| `worktrees/` | One worktree per PR, removed once the PR is closed |
| `playwright/` | Playwright installation and tests generated per PR |
| `runs/` | Logs and screenshots for the last 100 runs |

## Development

Development requires [Bun](https://bun.sh). Building the desktop app also requires Rust.

```sh
bun install
bun run start          # build the UI and open the app in your browser
bun run check          # typecheck, lint, format check, and tests
bun run app:dev        # run as a desktop app
bun run app:dmg        # build an unsigned DMG
bun run release:mac    # build signed and notarized DMGs (requires a Developer ID)
```

When developing the UI, run `bun run dev:server` and `bun run dev:client` side by side.

The desktop app uses a [Tauri](https://tauri.app) shell that launches a lightweight server as a sidecar. The server is built with [Hono](https://hono.dev), bundled into a single file, and executed on [txiki.js](https://github.com/saghul/txiki.js) to keep the binary small. During development, the same server runs on Bun.

## License

[MIT](LICENSE)

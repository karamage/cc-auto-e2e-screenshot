<div align="center">
  <img src="assets/icon.png" alt="CC Auto E2E Screenshot logo" width="120" height="120">

  <h1>CC Auto E2E Screenshot</h1>

  <p>Pick a pull request. AI writes Playwright E2E tests for the screens it changes, runs them on your machine, and posts the screenshots to the PR.</p>

  <p>
    <a href="https://karamage.github.io/cc-auto-e2e-screenshot/">Website</a> ·
    <a href="https://github.com/karamage/cc-auto-e2e-screenshot/releases/latest">Download</a> ·
    <a href="README.ja.md">日本語の README</a>
  </p>

  <img src="assets/screenshot.png" alt="A pull request in the app: the screenshots in light and dark in the center, and what the AI did on the right">
</div>

CC Auto E2E Screenshot is an open-source desktop app for macOS and Linux that automates pull request visual verification with Playwright. It uses the [Claude Code](https://claude.com/claude-code) and [GitHub CLI](https://cli.github.com) you already have on your machine. It works with any repository that contains a web app, and the repository itself needs no setup.

> [!WARNING]
> Running a pull request executes its code on your computer with your user's permissions, without a sandbox. Only run pull requests whose authors you trust, or whose diff you have read. See [SECURITY.md](SECURITY.md).

> [!NOTE]
> This is an independent project, not affiliated with or endorsed by Anthropic. Screenshots are posted from **your** GitHub account, and Claude usage counts against **your** plan or API key.

## How it works

Writing the tests, running them, and posting to the PR are separate steps, so you can read what the tests do before anything runs and check the screenshots before anything is posted. You can also chain the steps.

**Create tests**

1. **Fetch the PR** into a git worktree that only this app uses. Your own working files and branches are not touched.
2. **Find out how to run the app.** On the first run, Claude reads the repository and works out the setup and start commands. They are saved, and you can edit them. Claude never changes the ones you edited.
3. **Write the tests.** Claude reads the diff, decides which screens a reviewer needs to see, and writes Playwright tests for them. API calls to servers outside the app are mocked.
4. **Review the tests.** A second Claude session looks for missing screens and wrong mocks. You can turn this off.

The PR page then lists every screen with the steps, the checks, and the data it uses. The code is in the next tab. Ask for changes in your own words in the panel on the right, or update the tests after a new push.

**Run**

1. **Install dependencies** in the worktree. This is skipped when they have not changed since the last run.
2. **Run and capture.** The app is started, and the tests take the screenshots.

The PR page then shows the screenshots. Click one to enlarge it, move between screens and variants with the arrow keys, and press C to see the variants side by side.

**When something fails**

A **Fix with AI** button appears next to the failed job. The AI does nothing until you press it. Claude then reads the log of the failed job, finds the cause, fixes it once, and tries again. If it fails again, you can press the button again.

- If writing the tests failed, Claude writes them again, taking the reason into account.
- If the dependencies cannot be installed, the app does not start, or a test fails, Claude decides whether the tests, the PR or the environment is to blame. It fixes the tests, or the way the app is run (setup and start commands, environment variables, and so on).
- If the PR seems to have a bug, or no change to the way the app is run would help, it changes nothing and tells you why.

**Post to PR**

The screenshots go into the PR description or a comment. Posting again replaces the previous section and leaves the rest of the description as it is.

Nothing is posted if the tests still fail, or if someone pushed to the PR after the capture. The app tells you why instead. If the PR seems to have a bug, the app stops and tells you before posting, even if you chained the steps. If the PR changes nothing visible, no tests are written.

## Install

You need:

- macOS 11 or later, or x86_64 Linux
- [git](https://git-scm.com) and [Node.js](https://nodejs.org) (including npm)
- [GitHub CLI](https://cli.github.com), signed in with `gh auth login`. It must support `gh pr edit --attach`
- [Claude Code](https://claude.com/claude-code), signed in. It must support `--restricted`

Download the app from the [latest release](https://github.com/karamage/cc-auto-e2e-screenshot/releases/latest). On macOS, open the DMG and drag the app to Applications.

Playwright and Chromium are installed into the app's data directory on the first run.

## Use

1. Press **Add repository** and enter `owner/repo`, a GitHub URL, or the path of a local clone. You can add as many as you like. Use a path if the app needs git-ignored files such as `.env.local` from your clone.
2. Choose a pull request (you can filter the list by label or author, and hide drafts) and press **Create tests**. You can add instructions, such as "also capture the error state".
3. Read what the tests do, then press **Run and capture**.
4. Check the screenshots, then press **Post to PR**.

### Jobs

While a job is in progress you can see its current step, what it is doing right now, and the state of each test. **Jobs** in the top bar lists the jobs of all repositories. Open one to read its log, filtered by progress, AI messages, AI actions, or command output. You can stop a job, run it again, or delete its record. Two jobs run at a time, and the rest wait in line. You get a notification when a job finishes.

### Keyboard and appearance

| Key | What it does |
| --- | --- |
| ⌘K | Find a pull request, repository, job or action |
| ⌘L | Write to the AI, on a pull request |
| ⌘Enter | Send what you wrote |
| ⌘B | Show or hide the sidebar |

On Linux, use Ctrl instead of ⌘. Choose the theme (light, dark, or match system) and the language at the bottom right.

### Repository settings

| Setting | What it does |
| --- | --- |
| Running the app | Setup command, start command, URL, port, environment variables, and files to copy from your clone |
| Viewport | Size of the browser window |
| Variants | Capture every screen under several conditions, such as light and dark, two languages, or desktop and mobile. They appear side by side in the PR |
| Instructions | Anything Claude should know about this repository, such as how to sign in |
| Review the tests | Turn the second Claude session on or off |
| Model | The Claude model to use. Choose Opus, Sonnet, Haiku or Fable, or enter a model ID |
| Where to post | PR description or comment |

## Where data is kept

Everything is in `~/.config/cc-auto-e2e-screenshot/`. Set `CC_AUTO_E2E_HOME` to move it.

| Path | Contents |
| --- | --- |
| `ui.json` | Theme and panel sizes |
| `repos.json` | Repositories and their settings, including the environment variables you enter |
| `repos/` | Clones made by the app |
| `worktrees/` | One worktree per PR, removed after the PR is closed |
| `playwright/` | Playwright, and the tests written for each PR |
| `runs/` | Logs and screenshots of the last 100 runs |

## Develop

You need [Bun](https://bun.sh), and Rust to build the desktop app.

```sh
bun install
bun run start          # build the UI and open the app in your browser
bun run check          # types, lint, format, tests
bun run app:dev        # run as a desktop app
bun run app:dmg        # build an unsigned DMG
bun run release:mac    # build signed and notarized DMGs (needs a Developer ID)
```

To work on the UI, run `bun run dev:server` and `bun run dev:client` side by side.

The desktop app is a [Tauri](https://tauri.app) shell that starts a small server as a sidecar. The server is a [Hono](https://hono.dev) app bundled into one file and run by [txiki.js](https://github.com/saghul/txiki.js), so the app stays small. The same server runs on Bun during development.

## License

[MIT](LICENSE)

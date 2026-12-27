import type { Lang } from "../shared/i18n.ts";
import {
  fullName,
  type PullDetailResponse,
  type PullRequest,
  type Repo,
  type RepoRef,
  type RepoSettings,
  type Run,
  type RunLogResponse,
  type RunSummary,
  type StartRunInput,
} from "../shared/types.ts";
import type { UiPrefs } from "../shared/ui.ts";
import { apiToken } from "./desktop.ts";
import { getLang, t } from "./i18n.ts";

/** 合言葉を載せるヘッダ。サーバの app.ts と同じ名前にする */
const TOKEN_HEADER = "x-cc-auto-e2e-token";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly detail: string | null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request(method: string, path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { "accept-language": getLang() };
  const token = apiToken();
  if (token !== null) headers[TOKEN_HEADER] = token;
  if (body !== undefined) headers["content-type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: JSON.stringify(body) });
  } catch (error) {
    throw new ApiError(t().offline, error instanceof Error ? error.message : null);
  }
  if (res.ok) return res;
  const failure = (await res.json().catch(() => ({}))) as { message?: string; detail?: string };
  throw new ApiError(failure.message ?? `HTTP ${res.status}`, failure.detail ?? null);
}

async function json<T>(method: string, path: string, body?: unknown): Promise<T> {
  return (await (await request(method, path, body)).json()) as T;
}

function pullPath(repo: RepoRef, prNumber: number): string {
  return `/api/repos/${fullName(repo)}/pulls/${prNumber}`;
}

export const api = {
  repos: () => json<Repo[]>("GET", "/api/repos"),
  addRepo: (input: string) => json<Repo>("POST", "/api/repos", { input }),
  removeRepo: (repo: RepoRef) => request("DELETE", `/api/repos/${fullName(repo)}`),
  /** 送った項目だけを変える */
  saveSettings: (repo: RepoRef, settings: Partial<RepoSettings>) =>
    json<Repo>("PUT", `/api/repos/${fullName(repo)}/settings`, settings),
  pulls: (repo: RepoRef) => json<PullRequest[]>("GET", `/api/repos/${fullName(repo)}/pulls`),
  pull: (repo: RepoRef, prNumber: number) =>
    json<PullDetailResponse>("GET", pullPath(repo, prNumber)),
  start: (repo: RepoRef, prNumber: number, input: StartRunInput) =>
    json<Run>("POST", `${pullPath(repo, prNumber)}/runs`, input),
  runs: () => json<RunSummary[]>("GET", "/api/runs"),
  log: (id: string, after: number) =>
    json<RunLogResponse>("GET", `/api/runs/${id}/log?after=${after}`),
  rerun: (id: string) => json<Run>("POST", `/api/runs/${id}/rerun`),
  fix: (id: string) => json<Run>("POST", `/api/runs/${id}/fix`),
  removeRun: (id: string) => request("DELETE", `/api/runs/${id}`),
  run: (id: string) => json<Run>("GET", `/api/runs/${id}`),
  cancel: (id: string) => request("POST", `/api/runs/${id}/cancel`),
  post: (id: string) => json<Run>("POST", `/api/runs/${id}/post`),
  /** <img> は合言葉のヘッダを送れないので、画像も fetch で取る */
  screenshot: async (id: string, file: string) =>
    (await request("GET", `/api/runs/${id}/screenshots/${file}`)).blob(),
  lang: () => json<{ lang: string | null }>("GET", "/api/lang"),
  saveLang: (lang: Lang) => request("PUT", "/api/lang", { lang }),
  ui: () => json<unknown>("GET", "/api/ui"),
  saveUi: (prefs: UiPrefs) => request("PUT", "/api/ui", prefs),
  postJson: (path: string, body: unknown) => request("POST", path, body),
};

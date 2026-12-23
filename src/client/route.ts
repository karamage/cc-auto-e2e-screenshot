import { useSyncExternalStore } from "react";
import type { RepoRef } from "../shared/types.ts";

export type Route =
  | { page: "home" }
  | { page: "add" }
  | { page: "jobs" }
  | { page: "job"; id: string }
  | { page: "repo"; repo: RepoRef }
  | { page: "settings"; repo: RepoRef }
  | { page: "pull"; repo: RepoRef; prNumber: number };

/** #/add、#/jobs、#/jobs/<id>、#/owner/name、#/owner/name/settings、#/owner/name/12 */
export function parseRoute(hash: string): Route {
  const [owner, name, rest] = hash.replace(/^#?\/?/, "").split("/");
  if (owner === "add" && !name) return { page: "add" };
  if (owner === "jobs" && !name) return { page: "jobs" };
  // ジョブの番号は 13 桁以上の時刻なので、jobs という owner のリポジトリと紛れない
  if (owner === "jobs" && name !== undefined && /^\d{13,}$/.test(name)) {
    return { page: "job", id: name };
  }
  if (!owner || !name) return { page: "home" };
  const repo = { owner, name };
  if (rest === "settings") return { page: "settings", repo };
  if (rest !== undefined && /^[1-9]\d*$/.test(rest)) {
    return { page: "pull", repo, prNumber: Number(rest) };
  }
  return { page: "repo", repo };
}

export function href(repo: RepoRef, rest?: string | number): string {
  return `#/${repo.owner}/${repo.name}${rest === undefined ? "" : `/${rest}`}`;
}

export function jobHref(id: string): string {
  return `#/jobs/${id}`;
}

function subscribe(listener: () => void): () => void {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

export function useRoute(): Route {
  return parseRoute(useSyncExternalStore(subscribe, () => window.location.hash));
}

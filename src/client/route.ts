import { useSyncExternalStore } from "react";
import type { RepoRef } from "../shared/types.ts";

export type Route =
  | { page: "home" }
  | { page: "add" }
  | { page: "repo"; repo: RepoRef }
  | { page: "settings"; repo: RepoRef }
  | { page: "pull"; repo: RepoRef; prNumber: number };

/** #/add、#/owner/name、#/owner/name/settings、#/owner/name/12 */
export function parseRoute(hash: string): Route {
  const [owner, name, rest] = hash.replace(/^#?\/?/, "").split("/");
  if (owner === "add" && !name) return { page: "add" };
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

function subscribe(listener: () => void): () => void {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

export function useRoute(): Route {
  return parseRoute(useSyncExternalStore(subscribe, () => window.location.hash));
}

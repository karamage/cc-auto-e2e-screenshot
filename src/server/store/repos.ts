import { rename } from "node:fs/promises";
import type { Repo, RepoRef, RepoSettings } from "../../shared/types.ts";
import { fullName } from "../../shared/types.ts";
import { ConflictError, NotFoundError } from "../errors.ts";
import { defaultSettings, parseSettings } from "../repo-settings.ts";
import { arr, nonEmpty, obj, strOrNull } from "../validate.ts";
import { FileWriter, readOrNull } from "./files.ts";

function parseRepo(raw: unknown): Repo {
  const o = obj(raw, "repo");
  return {
    owner: nonEmpty(o.owner, "owner"),
    name: nonEmpty(o.name, "name"),
    clonePath: strOrNull(o.clonePath, "clonePath"),
    defaultBranch: nonEmpty(o.defaultBranch, "defaultBranch"),
    addedAt: nonEmpty(o.addedAt, "addedAt"),
    settings: parseSettings(o.settings),
  };
}

function same(a: RepoRef, b: RepoRef): boolean {
  return fullName(a).toLowerCase() === fullName(b).toLowerCase();
}

/** 登録したリポジトリと、その設定。1 つの JSON に置く */
export class RepoStore {
  private repos: Repo[] = [];
  private readonly writer: FileWriter;

  constructor(private readonly path: string) {
    this.writer = new FileWriter(path);
  }

  /** 読めないファイルは .broken に移して残し、空から始める */
  async load(): Promise<void> {
    const text = await readOrNull(this.path);
    if (text === null) return;
    try {
      this.repos = arr(JSON.parse(text), "repos").map(parseRepo);
    } catch (error) {
      console.error(`Could not read ${this.path}. Moved it to ${this.path}.broken.`, error);
      await rename(this.path, `${this.path}.broken`);
    }
  }

  list(): Repo[] {
    return this.repos;
  }

  get(ref: RepoRef): Repo {
    const repo = this.repos.find((r) => same(r, ref));
    if (repo === undefined) {
      throw new NotFoundError({
        ja: `${fullName(ref)} は登録されていません`,
        en: `${fullName(ref)} is not registered`,
      });
    }
    return repo;
  }

  async add(ref: RepoRef, clonePath: string | null, defaultBranch: string): Promise<Repo> {
    if (this.repos.some((r) => same(r, ref))) {
      throw new ConflictError({
        ja: `${fullName(ref)} は登録済みです`,
        en: `${fullName(ref)} is already registered`,
      });
    }
    const repo: Repo = {
      owner: ref.owner,
      name: ref.name,
      clonePath,
      defaultBranch,
      addedAt: new Date().toISOString(),
      settings: defaultSettings(),
    };
    this.repos = [...this.repos, repo];
    await this.save();
    return repo;
  }

  async update(ref: RepoRef, settings: RepoSettings): Promise<Repo> {
    const repo = { ...this.get(ref), settings };
    this.repos = this.repos.map((r) => (same(r, ref) ? repo : r));
    await this.save();
    return repo;
  }

  async remove(ref: RepoRef): Promise<void> {
    this.repos = this.repos.filter((r) => !same(r, ref));
    await this.save();
  }

  private save(): Promise<void> {
    return this.writer.save(() => `${JSON.stringify(this.repos, null, 2)}\n`);
  }
}

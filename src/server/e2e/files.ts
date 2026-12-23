import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TestFile, TestPlan } from "../../shared/types.ts";
import { isNotFound } from "../errors.ts";
import { parsePlan } from "./plan.ts";

const PLAN_FILE = "plan.json";
export const CONFIG_FILE = "playwright.config.ts";
/** テストを最後に書いたときの PR の先端。そのあとに PR がどう変わったかを見るのに使う */
const HEAD_FILE = "tests-head.txt";

/** spec が import するスクリーンショットの撮り方（takeShot）。中身は shot.ts にある */
export const SHOT_HELPER_FILE = "shot.ts";

/** ツールが書くもの。claude がテストを直したかの判定や、画面に出すテストの一覧から外す */
const GENERATED = new Set([PLAN_FILE, CONFIG_FILE, HEAD_FILE, SHOT_HELPER_FILE]);

/** 画面に出すテストのファイルの上限 */
const MAX_FILE_BYTES = 200_000;

export async function resetDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
}

/** 無ければ null */
async function readOrNull(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

/** 無いか、壊れていれば null。null なら書き直すところから始めるので、壊れた plan で止まらない */
export async function readPlan(testDir: string): Promise<TestPlan | null> {
  const text = await readOrNull(join(testDir, PLAN_FILE));
  if (text === null) return null;
  try {
    return parsePlan(JSON.parse(text));
  } catch {
    return null;
  }
}

export async function writePlan(testDir: string, plan: TestPlan): Promise<void> {
  await writeFile(join(testDir, PLAN_FILE), `${JSON.stringify(plan, null, 2)}\n`);
}

export async function readTestsHead(testDir: string): Promise<string | null> {
  const sha = (await readOrNull(join(testDir, HEAD_FILE)))?.trim() ?? "";
  return /^[0-9a-f]{7,64}$/.test(sha) ? sha : null;
}

export async function writeTestsHead(testDir: string, sha: string): Promise<void> {
  await writeFile(join(testDir, HEAD_FILE), `${sha}\n`);
}

/** ディレクトリ直下の名前。ディレクトリが無ければ空 */
export async function listNames(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir)).toSorted();
  } catch (error) {
    if (isNotFound(error)) return [];
    throw error;
  }
}

/** claude が書いたファイル。testDir からの相対パスを名前順で返す */
export async function sourceFiles(testDir: string, rel = ""): Promise<string[]> {
  const files: string[] = [];
  for (const name of await listNames(join(testDir, rel))) {
    if (rel === "" && GENERATED.has(name)) continue;
    const path = rel === "" ? name : `${rel}/${name}`;
    /* eslint-disable no-await-in-loop -- 名前順を保つため順に読む */
    if ((await stat(join(testDir, path))).isDirectory()) {
      files.push(...(await sourceFiles(testDir, path)));
    } else {
      files.push(path);
    }
    /* eslint-enable no-await-in-loop */
  }
  return files;
}

/** plan の specFile のうち、claude が書かなかったもの */
export async function missingSpecs(testDir: string, plan: TestPlan): Promise<string[]> {
  const names = new Set(await listNames(testDir));
  return [...new Set(plan.shots.map((shot) => shot.specFile))].filter((file) => !names.has(file));
}

/** claude がテストを直したかを見るための指紋 */
export async function fingerprint(testDir: string): Promise<string> {
  const hash = createHash("sha256");
  for (const path of await sourceFiles(testDir)) {
    // eslint-disable-next-line no-await-in-loop -- 指紋は順序に依存するので順に読む
    hash.update(`${path}\n${await readFile(join(testDir, path), "utf8")}\n`);
  }
  return hash.digest("hex");
}

export async function readTestFiles(testDir: string): Promise<TestFile[]> {
  return await Promise.all(
    (await sourceFiles(testDir)).map(async (path) => {
      const full = join(testDir, path);
      const { size } = await stat(full);
      return { path, content: size > MAX_FILE_BYTES ? null : await readFile(full, "utf8") };
    }),
  );
}

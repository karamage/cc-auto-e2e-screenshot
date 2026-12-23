import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TestFile, TestPlan, TestSuite, Variant } from "../../shared/types.ts";
import { isNotFound } from "../errors.ts";
import { parsePlan } from "./plan.ts";

const PLAN_FILE = "plan.json";
export const CONFIG_FILE = "playwright.config.ts";
/** テストを最後に書いたときの PR の先端と条件。そのあとに何が変わったかを見るのに使う */
const META_FILE = "tests.json";

/** spec が import するスクリーンショットの撮り方（takeShot）。中身は shot.ts にある */
export const SHOT_HELPER_FILE = "shot.ts";

/** 進み具合を知らせる Playwright の reporter。中身は progress.ts にある */
export const REPORTER_FILE = "progress-reporter.ts";

/** ツールが書くもの。claude がテストを直したかの判定や、画面に出すテストの一覧から外す */
const GENERATED = new Set([PLAN_FILE, CONFIG_FILE, META_FILE, SHOT_HELPER_FILE, REPORTER_FILE]);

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
async function readPlan(testDir: string): Promise<TestPlan | null> {
  const text = await readOrNull(join(testDir, PLAN_FILE));
  if (text === null) return null;
  try {
    return parsePlan(JSON.parse(text));
  } catch {
    return null;
  }
}

export interface TestMeta {
  headSha: string;
  variants: Variant[];
  writtenAt: string;
}

export async function writeTests(testDir: string, plan: TestPlan, meta: TestMeta): Promise<void> {
  await writeFile(join(testDir, PLAN_FILE), `${JSON.stringify(plan, null, 2)}\n`);
  await writeFile(join(testDir, META_FILE), `${JSON.stringify(meta, null, 2)}\n`);
}

async function readMeta(testDir: string): Promise<TestMeta | null> {
  const text = await readOrNull(join(testDir, META_FILE));
  if (text === null) return null;
  try {
    return JSON.parse(text) as TestMeta;
  } catch {
    return null;
  }
}

/** 書いてあるテスト。書いていないか、途中で止まって読めなければ null */
export async function readSuite(dir: string): Promise<TestSuite | null> {
  // 書き換えている間は、書きかけのものではなく前のテストを見せる
  const testDir = (await listNames(backupOf(dir))).length > 0 ? backupOf(dir) : dir;
  const [plan, meta] = await Promise.all([readPlan(testDir), readMeta(testDir)]);
  if (plan === null || meta === null) return null;
  return { plan, ...meta, files: await readTestFiles(testDir) };
}

function backupOf(testDir: string): string {
  return `${testDir}.before`;
}

/** 書いている途中でアプリが落ちていたら、前のテストに戻す。書き換えている間は呼ばない */
export async function restoreInterrupted(testDir: string): Promise<void> {
  if ((await listNames(backupOf(testDir))).length === 0) return;
  await rm(testDir, { recursive: true, force: true });
  await rename(backupOf(testDir), testDir);
}

/**
 * テストを書き換える処理を、失敗か中止なら元に戻す。
 * 前のテストは隣に控えておく
 */
export async function keepOnFailure<T>(testDir: string, work: () => Promise<T>): Promise<T> {
  const backup = backupOf(testDir);
  await restoreInterrupted(testDir);
  await mkdir(testDir, { recursive: true });
  await copyDir(testDir, `${backup}.partial`);
  await rename(`${backup}.partial`, backup);
  try {
    const result = await work();
    await rm(backup, { recursive: true, force: true });
    return result;
  } catch (error) {
    await rm(testDir, { recursive: true, force: true });
    await rename(backup, testDir);
    throw error;
  }
}

/** テストのディレクトリは spec とモックだけなので、utf8 として読んで書く */
async function copyDir(from: string, to: string): Promise<void> {
  await resetDir(to);
  for (const name of await listNames(from)) {
    /* eslint-disable no-await-in-loop -- 数件なので順にコピーする */
    const source = join(from, name);
    if ((await stat(source)).isDirectory()) await copyDir(source, join(to, name));
    else await writeFile(join(to, name), await readFile(source, "utf8"));
    /* eslint-enable no-await-in-loop */
  }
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

async function readTestFiles(testDir: string): Promise<TestFile[]> {
  return await Promise.all(
    (await sourceFiles(testDir)).map(async (path) => {
      const full = join(testDir, path);
      const { size } = await stat(full);
      return { path, content: size > MAX_FILE_BYTES ? null : await readFile(full, "utf8") };
    }),
  );
}

import type { Shot, ShotFile, TestPlan, Variant } from "../../shared/types.ts";
import { ValidationError } from "../errors.ts";
import { arr, nonEmpty, obj, str } from "../validate.ts";

const SHOT_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** spec はテストのディレクトリの直下に置く。../ で外に出させない */
const SPEC_FILE = /^\w[\w.-]*\.spec\.ts$/;

/** 条件を分けないときに使う、ただ 1 つの条件 */
export const DEFAULT_VARIANT: Variant = { id: "default", label: "Screenshot", how: "" };

export function effectiveVariants(variants: Variant[]): Variant[] {
  return variants.length === 0 ? [DEFAULT_VARIANT] : variants;
}

function parseShot(raw: unknown, where: string): Shot {
  const o = obj(raw, where);
  const id = nonEmpty(o.id, `${where}.id`);
  if (!SHOT_ID.test(id)) {
    throw new ValidationError({
      ja: `${where}.id は英小文字・数字・ハイフンだけにしてください: ${id}`,
      en: `${where}.id may only contain lowercase letters, digits and hyphens: ${id}`,
    });
  }
  const specFile = nonEmpty(o.specFile, `${where}.specFile`);
  if (!SPEC_FILE.test(specFile)) {
    throw new ValidationError({
      ja: `${where}.specFile はディレクトリを含まない *.spec.ts にしてください: ${specFile}`,
      en: `${where}.specFile must be a *.spec.ts file name without a directory: ${specFile}`,
    });
  }
  return {
    id,
    title: nonEmpty(o.title, `${where}.title`),
    path: str(o.path ?? "/", `${where}.path`) || "/",
    steps: str(o.steps ?? "", `${where}.steps`),
    specFile,
  };
}

/** claude が書いた plan。撮る場面が無いなら、その理由が要る */
export function parsePlan(value: unknown): TestPlan {
  const o = obj(value, "plan");
  const shots = arr(o.shots, "shots").map((raw, i) => parseShot(raw, `shots[${i}]`));
  const seen = new Set<string>();
  for (const shot of shots) {
    if (seen.has(shot.id)) {
      throw new ValidationError({
        ja: `shots の id が重複しています: ${shot.id}`,
        en: `Duplicate shot id: ${shot.id}`,
      });
    }
    seen.add(shot.id);
  }
  const skipReason = str(o.skipReason ?? "", "skipReason");
  if (shots.length === 0 && skipReason === "") {
    throw new ValidationError({
      ja: "shots が空なら、skipReason に理由を書いてください",
      en: "skipReason must explain why shots is empty",
    });
  }
  return {
    shots,
    notes: str(o.notes ?? "", "notes"),
    skipReason: shots.length === 0 ? skipReason : "",
    suspectedBug: str(o.suspectedBug ?? "", "suspectedBug"),
  };
}

export function shotFileName(shotId: string, variantId: string): string {
  return `${shotId}__${variantId}.png`;
}

/** 撮れているはずのスクリーンショット。PR の表もこの順に並べる */
export function expectedShots(plan: TestPlan, variants: Variant[]): ShotFile[] {
  return plan.shots.flatMap((shot) =>
    variants.map((v) => ({ shotId: shot.id, variantId: v.id, file: shotFileName(shot.id, v.id) })),
  );
}

/** gh の --attach が 1 回のコマンドで受け付ける添付の上限 */
export const MAX_ATTACHMENTS = 50;

/** 条件の数に合わせて、決めてよい場面の数 */
export function maxShots(variants: Variant[]): number {
  return Math.floor(MAX_ATTACHMENTS / variants.length);
}

export function assertShotLimit(plan: TestPlan, variants: Variant[]): void {
  const max = maxShots(variants);
  if (plan.shots.length > max) {
    throw new ValidationError({
      ja: `撮る場面が ${plan.shots.length} 件あります。gh で一度に添付できるのは ${MAX_ATTACHMENTS} 枚なので、${max} 件までにしてください`,
      en: `There are ${plan.shots.length} shots. gh can attach ${MAX_ATTACHMENTS} files at once, so keep it to ${max}`,
    });
  }
}

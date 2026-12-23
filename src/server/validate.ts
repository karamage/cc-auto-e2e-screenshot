import { ValidationError } from "./errors.ts";

/**
 * claude の出力や画面からの入力（unknown）を型に落とすヘルパ。
 * where には「shots[2].title」のように場所を渡し、エラーメッセージに使う
 */
export function obj(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ValidationError({
      ja: `${where} はオブジェクトである必要があります`,
      en: `${where} must be an object`,
    });
  }
  return value as Record<string, unknown>;
}

export function arr(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new ValidationError({
      ja: `${where} は配列である必要があります`,
      en: `${where} must be an array`,
    });
  }
  return value;
}

export function str(value: unknown, where: string): string {
  if (typeof value !== "string") {
    throw new ValidationError({
      ja: `${where} は文字列である必要があります`,
      en: `${where} must be a string`,
    });
  }
  return value.trim();
}

export function nonEmpty(value: unknown, where: string): string {
  const s = str(value, where);
  if (s === "") throw new ValidationError({ ja: `${where} が空です`, en: `${where} is empty` });
  return s;
}

export function strOrNull(value: unknown, where: string): string | null {
  if (value === undefined || value === null) return null;
  const s = str(value, where);
  return s === "" ? null : s;
}

export function strArray(value: unknown, where: string): string[] {
  return arr(value, where)
    .map((item, i) => str(item, `${where}[${i}]`))
    .filter((s) => s !== "");
}

/** "opus" のような別名か、"claude-opus-5-5" のような ID */
const MODEL = /^[A-Za-z0-9][\w.:-]*(?:\[\w+\])?$/;

/** 引数にそのまま渡すので、- で始まる値（オプション扱いになる）や空白は受け付けない */
export function modelOrNull(value: unknown, where: string): string | null {
  const model = strOrNull(value, where);
  if (model !== null && !MODEL.test(model)) {
    throw new ValidationError({
      ja: `${where} の形が正しくありません: ${model}`,
      en: `${where} is malformed: ${model}`,
    });
  }
  return model;
}

const FENCE = /```(?:json)?\s*\n([\s\S]*?)\n```/;

/**
 * 前後の地の文やコードフェンスを除いて JSON 本体を取り出す。
 * フェンスがあればその中を優先する。地の文に波括弧が混ざっていても壊れないようにするため
 */
export function extractJsonObject(text: string): string {
  const fenced = FENCE.exec(text);
  const target = fenced === null ? text : (fenced[1] as string);
  const start = target.indexOf("{");
  const end = target.lastIndexOf("}");
  if (start === -1 || end < start) {
    throw new ValidationError(
      {
        ja: "claude の出力に JSON が見つかりませんでした",
        en: "No JSON was found in Claude's output",
      },
      text.slice(0, 2000),
    );
  }
  return target.slice(start, end + 1);
}

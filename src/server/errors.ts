import type { Lang, LocalizedText } from "../shared/i18n.ts";

export type ErrorStatus = 400 | 403 | 404 | 409 | 500;

/**
 * ユーザーにそのまま見せてよいメッセージを持つエラー。
 * 投げる時点では相手の言語が分からないので、日本語と英語の両方を持たせ、応答を返すときに選ぶ。
 * message は日本語（ログやテストで読む既定の言語）
 */
export class AppError extends Error {
  readonly text: LocalizedText;

  constructor(
    message: string | LocalizedText,
    readonly detail?: string,
    readonly status: ErrorStatus = 500,
  ) {
    const text = typeof message === "string" ? { ja: message, en: message } : message;
    super(text.ja);
    this.text = text;
    this.name = "AppError";
  }

  localized(lang: Lang): string {
    return this.text[lang];
  }
}

/** 入力（画面からの値や claude の出力）の形が正しくない */
export class ValidationError extends AppError {
  constructor(message: string | LocalizedText, detail?: string) {
    super(message, detail, 400);
    this.name = "ValidationError";
  }
}

export class NotFoundError extends AppError {
  constructor(message: string | LocalizedText) {
    super(message, undefined, 404);
    this.name = "NotFoundError";
  }
}

/** いまの状態ではできない操作（実行中の PR をもう一度実行する、など） */
export class ConflictError extends AppError {
  constructor(message: string | LocalizedText, detail?: string) {
    super(message, detail, 409);
    this.name = "ConflictError";
  }
}

/** 外部コマンド（gh / git / claude / playwright）が失敗したときのエラー */
export class ExternalCommandError extends AppError {
  constructor(message: string | LocalizedText, detail?: string) {
    super(message, detail, 500);
    this.name = "ExternalCommandError";
  }
}

/** 人が実行を止めた。これを受けたら後続の処理はせずに抜ける */
export class CanceledError extends AppError {
  constructor() {
    super({ ja: "実行を止めました", en: "The run was stopped" }, undefined, 409);
    this.name = "CanceledError";
  }
}

export function isNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

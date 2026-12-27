/** テストのコードに色を付ける。書かれるのは TypeScript だけなので、大きなライブラリは入れない */
export type TokenKind = "comment" | "string" | "number" | "keyword" | "type" | "call" | "plain";

export interface Token {
  kind: TokenKind;
  text: string;
}

const KEYWORDS =
  "as|async|await|break|case|catch|class|const|continue|default|delete|do|else|enum|export|extends|false|finally|for|from|function|if|import|in|instanceof|interface|let|new|null|of|return|satisfies|static|switch|this|throw|true|try|type|typeof|undefined|var|void|while|yield";

const PATTERN = new RegExp(
  [
    String.raw`(?<comment>\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))`,
    String.raw`(?<string>"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|` +
      "`(?:\\\\[\\s\\S]|[^`\\\\])*`?)",
    String.raw`(?<number>\b\d[\d_]*(?:\.\d+)?\b)`,
    String.raw`(?<keyword>(?<![.\w$])(?:${KEYWORDS})\b(?!\s*:))`,
    String.raw`(?<type>\b[A-Z][\w$]*)`,
    String.raw`(?<call>[a-zA-Z_$][\w$]*(?=\s*\())`,
    String.raw`(?<plain>[a-zA-Z_$][\w$]*)`,
  ].join("|"),
  "g",
);

/** 行ごとの、色の種類を付けた断片。つなぐと元のコードに戻る */
export function highlight(source: string): Token[][] {
  const lines: Token[][] = [[]];
  const push = (kind: TokenKind, text: string): void => {
    for (const [i, part] of text.split("\n").entries()) {
      if (i > 0) lines.push([]);
      if (part === "") continue;
      const line = lines.at(-1) as Token[];
      const last = line.at(-1);
      if (last?.kind === kind) last.text += part;
      else line.push({ kind, text: part });
    }
  };
  let end = 0;
  for (const match of source.matchAll(PATTERN)) {
    push("plain", source.slice(end, match.index));
    const kind = Object.entries(match.groups ?? {}).find(([, text]) => text !== undefined)?.[0];
    push((kind ?? "plain") as TokenKind, match[0]);
    end = match.index + match[0].length;
  }
  push("plain", source.slice(end));
  return lines;
}

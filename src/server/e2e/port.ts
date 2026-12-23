import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** `-p 2000`・`--port=2000`・`PORT=2000` のように、数字で書かれたポート */
const FIXED_PORT = /(?:^|\s)(?:(?:-p|--port)(?:\s+|=)|PORT=)(\d+)(?=\s|$|;|&|\|)/;
/** `npm run dev`・`pnpm dev`・`yarn run dev`・`bun run dev` の dev */
const RUN_SCRIPT = /(?:^|[\s;&|])(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([\w:.-]+)/g;
/** 起動コマンドの後ろに足した `-- --port $PORT` は、scripts の中の数字より優先される */
const PORT_VARIABLE = /\$\{?PORT\b/;

/**
 * 起動コマンドが、ツールの渡す PORT を無視してポートを固定していれば、そのポートを返す。
 * `npm run dev` のように package.json の scripts を呼ぶなら、その中身もたどる
 */
export function findFixedPort(command: string, scripts: Record<string, string>): number | null {
  const seen = new Set<string>();
  const visit = (text: string): number | null => {
    if (PORT_VARIABLE.test(text)) return null;
    const found = FIXED_PORT.exec(text);
    if (found !== null) return Number(found[1]);
    for (const match of text.matchAll(RUN_SCRIPT)) {
      const name = match[1] as string;
      const body = scripts[name];
      if (body === undefined || seen.has(name)) continue;
      seen.add(name);
      const nested = visit(body);
      if (nested !== null) return nested;
    }
    return null;
  };
  return visit(command);
}

/** package.json の scripts。無いか読めなければ空 */
export async function readScripts(dir: string): Promise<Record<string, string>> {
  try {
    const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8")) as {
      scripts?: Record<string, unknown>;
    };
    return Object.fromEntries(
      Object.entries(pkg.scripts ?? {}).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

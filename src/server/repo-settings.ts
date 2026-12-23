import {
  type AppServer,
  type LaunchConfig,
  POST_TARGETS,
  type PostTarget,
  type RepoSettings,
  SERVER_SCHEMES,
  type ServerScheme,
  type Variant,
} from "../shared/types.ts";
import { ValidationError } from "./errors.ts";
import { arr, modelOrNull, nonEmpty, obj, str, strArray, strOrNull } from "./validate.ts";

export function defaultSettings(): RepoSettings {
  return {
    launch: null,
    launchSource: "auto",
    variants: [],
    viewport: { width: 1280, height: 800 },
    instructions: "",
    postTo: "body",
    autoPost: true,
    reviewTests: true,
    model: null,
  };
}

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** ホスト名か IPv4。ポートやパスは書かせない */
const HOST = /^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/;
/** ファイル名に使うので、/ や .. を含むものは受け付けない */
const VARIANT_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/;

function parseServer(value: unknown): AppServer {
  const o = obj(value, "server");
  const command = nonEmpty(o.command, "server.command");
  const scheme = strOrNull(o.scheme, "server.scheme") ?? "http";
  if (!(SERVER_SCHEMES as readonly string[]).includes(scheme)) {
    throw new ValidationError({
      ja: `server.scheme は http か https にしてください: ${scheme}`,
      en: `server.scheme must be http or https: ${scheme}`,
    });
  }
  const host = strOrNull(o.host, "server.host") ?? "localhost";
  if (!HOST.test(host)) {
    throw new ValidationError({
      ja: `server.host はホスト名だけを書いてください（ポートやパスは含めない）: ${host}`,
      en: `server.host must be a host name without a port or path: ${host}`,
    });
  }
  const readyPath = strOrNull(o.readyPath, "server.readyPath") ?? "/";
  if (!readyPath.startsWith("/")) {
    throw new ValidationError({
      ja: `server.readyPath は / で始めてください: ${readyPath}`,
      en: `server.readyPath must start with /: ${readyPath}`,
    });
  }
  const port = o.port ?? null;
  if (port !== null && !(Number.isInteger(port) && Number(port) >= 1 && Number(port) <= 65535)) {
    throw new ValidationError({
      ja: `server.port は 1〜65535 の整数にしてください: ${String(port)}`,
      en: `server.port must be an integer from 1 to 65535: ${String(port)}`,
    });
  }
  const env: Record<string, string> = {};
  for (const [name, raw] of Object.entries(obj(o.env ?? {}, "server.env"))) {
    if (!ENV_NAME.test(name) || name === "PORT") {
      throw new ValidationError({
        ja: `server.env にこの名前は使えません（ポートは server.port に書いてください）: ${name}`,
        en: `server.env cannot use this name (set the port in server.port): ${name}`,
      });
    }
    env[name] = str(raw, `server.env.${name}`);
  }
  return {
    command,
    scheme: scheme as ServerScheme,
    host,
    readyPath,
    port: port as number | null,
    env,
    copyFiles: [...new Set(strArray(o.copyFiles ?? [], "server.copyFiles").map(parseCopyPath))],
  };
}

/** clone の中を指す相対パス。外を指すと、clone の外のファイルを worktree に持ち込めてしまう */
function parseCopyPath(path: string): string {
  const normalized = path.replace(/^\.\//, "").replace(/\/+$/, "");
  const parts = normalized.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..") || parts[0] === ".git") {
    throw new ValidationError({
      ja: `server.copyFiles はリポジトリのルートからの相対パスで、.. や .git を含めずに書いてください: ${path}`,
      en: `server.copyFiles must be paths relative to the repository root without .. or .git: ${path}`,
    });
  }
  return normalized;
}

/** claude が調べた結果と、画面で人が直した値の両方に使う */
export function parseLaunch(value: unknown): LaunchConfig {
  const o = obj(value, "launch");
  return { setup: strOrNull(o.setup, "launch.setup"), server: parseServer(o.server) };
}

function parseVariants(value: unknown): Variant[] {
  const seen = new Set<string>();
  return arr(value, "variants").map((raw, i) => {
    const where = `variants[${i}]`;
    const o = obj(raw, where);
    const id = nonEmpty(o.id, `${where}.id`);
    if (!VARIANT_ID.test(id)) {
      throw new ValidationError({
        ja: `${where}.id は英数字・ハイフン・アンダースコアだけにしてください: ${id}`,
        en: `${where}.id may only contain letters, digits, hyphens and underscores: ${id}`,
      });
    }
    if (seen.has(id)) {
      throw new ValidationError({
        ja: `variants の id が重複しています: ${id}`,
        en: `Duplicate variant id: ${id}`,
      });
    }
    seen.add(id);
    return {
      id,
      label: strOrNull(o.label, `${where}.label`) ?? id,
      how: str(o.how ?? "", `${where}.how`),
    };
  });
}

function size(value: unknown, where: string, fallback: number): number {
  const n = value ?? fallback;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 200 || n > 5000) {
    throw new ValidationError({
      ja: `${where} は 200〜5000 の整数にしてください`,
      en: `${where} must be an integer from 200 to 5000`,
    });
  }
  return n;
}

export function parseSettings(value: unknown): RepoSettings {
  const o = obj(value, "settings");
  const base = defaultSettings();
  const viewport = obj(o.viewport ?? {}, "viewport");
  const postTo = o.postTo ?? base.postTo;
  if (!(POST_TARGETS as readonly unknown[]).includes(postTo)) {
    throw new ValidationError({
      ja: `postTo は ${POST_TARGETS.join(" か ")} にしてください`,
      en: `postTo must be ${POST_TARGETS.join(" or ")}`,
    });
  }
  return {
    launch: o.launch === undefined || o.launch === null ? null : parseLaunch(o.launch),
    launchSource: o.launchSource === "manual" ? "manual" : "auto",
    variants: parseVariants(o.variants ?? []),
    viewport: {
      width: size(viewport.width, "viewport.width", base.viewport.width),
      height: size(viewport.height, "viewport.height", base.viewport.height),
    },
    instructions: str(o.instructions ?? "", "instructions"),
    postTo: postTo as PostTarget,
    autoPost: o.autoPost !== false,
    reviewTests: o.reviewTests !== false,
    model: modelOrNull(o.model, "model"),
  };
}

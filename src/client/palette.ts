import type { IconName } from "./components/Icon.tsx";

export interface Command {
  id: string;
  group: string;
  icon: IconName;
  label: string;
  /** 右端に薄く出す補足。検索の対象にもする */
  hint: string;
  run: () => void;
}

/** 空白で区切った言葉をすべて含むものを残す。名前の先頭から合うものを前に出す */
export function searchCommands(commands: Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return commands;
  const rank = ({ label }: Command): number =>
    label.toLowerCase().startsWith(words[0] as string) ? 0 : 1;
  const found = commands.filter(({ label, hint }) => {
    const text = `${label} ${hint}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  // 見出しごとにまとめて出すので、見出しの順は変えない
  const groups = [...new Set(found.map((command) => command.group))];
  return groups.flatMap((group) =>
    found.filter((command) => command.group === group).toSorted((a, b) => rank(a) - rank(b)),
  );
}

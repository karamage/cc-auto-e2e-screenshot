import { expect, test } from "bun:test";
import { lineReader } from "./lines.ts";

test("届き方によらず、行がそろうたびに渡す", () => {
  const lines: string[] = [];
  const reader = lineReader((line) => lines.push(line));
  for (const chunk of ["a", "b\nc\r", "\nd\re", "\n", "last"]) reader.write(chunk);
  expect(lines).toEqual(["ab", "c", "d", "e"]);
  reader.end();
  expect(lines.at(-1)).toBe("last");
});

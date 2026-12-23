/** test("…") と test.describe("…") の見出し。test.beforeEach などは拾わない */
const TITLE = /\btest(?:\.(?:only|describe(?:\.\w+)?))?\s*\(\s*(["'`])((?:\\.|(?!\1).)*)\1/gs;

/** spec に書いてあるテストの名前。コードを読まなくても、何のテストが入っているかが分かるように出す */
export function testTitles(source: string): string[] {
  return [...source.matchAll(TITLE)]
    .filter((match) => !match[0].includes("describe"))
    .map((match) => (match[2] as string).replace(/\\(.)/g, "$1"));
}

/** 切れ目の定まらない出力を、行がそろうたびに渡す。進捗の表示が使う \r も行の区切りとみなす */
export function lineReader(onLine: (line: string) => void): {
  write: (text: string) => void;
  end: () => void;
} {
  let pending = "";
  return {
    write: (text) => {
      const lines = (pending + text).split(/\r?\n|\r(?!$)/);
      pending = lines.pop() ?? "";
      for (const line of lines) onLine(line);
    },
    end: () => {
      if (pending !== "") onLine(pending);
      pending = "";
    },
  };
}

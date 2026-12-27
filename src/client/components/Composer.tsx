import { type RefObject, useRef, useState } from "react";
import type { StartRunInput } from "../../shared/types.ts";
import { shortcut } from "../desktop.ts";
import { t } from "../i18n.ts";
import { Icon } from "./Icon.tsx";

/** ジョブを始める。fork の PR なら、確かめてから始める */
export type Start = (
  input: Pick<StartRunInput, "kind"> & Partial<StartRunInput>,
  onStarted?: () => void,
) => void;

function Chip({
  label,
  help,
  checked,
  onChange,
}: {
  label: string;
  help: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="chip" title={help}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <Icon name={checked ? "check" : "plus"} size={12} />
      {label}
    </label>
  );
}

/** AI に頼む欄。テストを作るのも直すのも、ここから言葉で頼む */
export function Composer({
  inputRef,
  existing,
  outdated,
  busy,
  primary,
  start,
}: {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** 書いてあるテストを直す */
  existing: boolean;
  outdated: boolean;
  busy: boolean;
  primary: boolean;
  start: Start;
}) {
  const [instruction, setInstruction] = useState("");
  const [fresh, setFresh] = useState(false);
  const [thenRun, setThenRun] = useState(false);
  const [thenPost, setThenPost] = useState(false);
  const submit = useRef<HTMLButtonElement>(null);
  const text = t().tests;
  const label = !existing
    ? text.create
    : fresh
      ? text.recreate
      : instruction.trim() === "" && outdated
        ? text.sync
        : text.revise;
  // 直すところが何も無いのに押せると、何もせずに終わるジョブができる
  const nothingToDo = existing && !fresh && !outdated && instruction.trim() === "";
  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        start(
          {
            kind: thenRun ? "all" : "write",
            post: thenRun && thenPost,
            ...{ instruction, fresh },
          },
          () => {
            setInstruction("");
            setFresh(false);
          },
        );
      }}
    >
      {!existing && !busy && instruction === "" && (
        <ul className="suggestions">
          {text.suggestions.map((suggestion) => (
            <li key={suggestion}>
              <button
                type="button"
                data-variant="ghost"
                onClick={() => {
                  setInstruction(suggestion);
                  inputRef.current?.focus();
                }}
              >
                <Icon name="plus" size={14} />
                {suggestion}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="composer-box">
        <textarea
          ref={inputRef}
          rows={2}
          value={instruction}
          aria-label={existing ? text.reviseInstruction : text.instruction}
          placeholder={existing ? text.revisePlaceholder : text.placeholder}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => {
            // 日本語の変換を確定する Enter では送らない
            if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || e.nativeEvent.isComposing) return;
            e.preventDefault();
            submit.current?.click();
          }}
        />
        <div className="composer-foot">
          {existing && (
            <Chip label={text.freshShort} help={text.fresh} checked={fresh} onChange={setFresh} />
          )}
          <Chip label={text.runShort} help={text.thenRun} checked={thenRun} onChange={setThenRun} />
          {thenRun && (
            <Chip
              label={text.postShort}
              help={t().start.thenPost}
              checked={thenPost}
              onChange={setThenPost}
            />
          )}
          <button
            ref={submit}
            type="submit"
            data-variant={primary ? "primary" : undefined}
            title={`${label} (${shortcut("↵")})`}
            disabled={busy || nothingToDo}
          >
            {label}
            <Icon name="up" size={14} />
          </button>
        </div>
      </div>
    </form>
  );
}

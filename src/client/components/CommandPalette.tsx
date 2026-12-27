import { useEffect, useRef, useState } from "react";
import { t } from "../i18n.ts";
import { type Command, searchCommands } from "../palette.ts";
import { Modal } from "./Dialogs.tsx";
import { Icon } from "./Icon.tsx";

const LIST_ID = "palette-list";

function Palette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const found = searchCommands(commands, query);
  const selected = found[Math.min(at, found.length - 1)];
  const run = (command: Command | undefined): void => {
    if (command === undefined) return;
    onClose();
    command.run();
  };
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [selected?.id]);

  return (
    <>
      <div className="palette-input">
        <Icon name="search" />
        <input
          data-autofocus
          role="combobox"
          aria-expanded="true"
          aria-controls={LIST_ID}
          aria-activedescendant={selected && `palette-${selected.id}`}
          value={query}
          placeholder={t().palette.placeholder}
          aria-label={t().palette.placeholder}
          spellCheck={false}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || found.length === 0) return;
            const now = Math.min(at, found.length - 1);
            if (e.key === "ArrowDown") setAt((now + 1) % found.length);
            else if (e.key === "ArrowUp") setAt((now - 1 + found.length) % found.length);
            else if (e.key === "Enter") run(selected);
            else return;
            e.preventDefault();
          }}
        />
      </div>
      <ul ref={list} id={LIST_ID} role="listbox" aria-label={t().palette.open}>
        {found.length === 0 && <li className="palette-none">{t().palette.none}</li>}
        {found.map((command, i) => (
          <li key={command.id} role="presentation">
            {command.group !== found[i - 1]?.group && <h3>{command.group}</h3>}
            {/* キー操作は入力欄が受ける */}
            <div
              id={`palette-${command.id}`}
              role="option"
              tabIndex={-1}
              aria-selected={command === selected}
              onMouseMove={() => setAt(i)}
              onClick={() => run(command)}
            >
              <Icon name={command.icon} />
              <span className="clip">{command.label}</span>
              <span className="faint">{command.hint}</span>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

/** ⌘K で開く。PR、リポジトリ、画面の移動を、キーボードだけで行う */
export function CommandPalette({
  open,
  commands,
  onClose,
}: {
  open: boolean;
  commands: Command[];
  onClose: () => void;
}) {
  return (
    <Modal open={open} className="palette" label={t().palette.open} onClose={onClose}>
      <Palette commands={commands} onClose={onClose} />
    </Modal>
  );
}

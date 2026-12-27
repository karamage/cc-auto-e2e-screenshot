import { useState } from "react";
import type { Repo } from "../../shared/types.ts";
import { api } from "../api.ts";
import { ErrorBox } from "../components/ErrorBox.tsx";
import { Mark } from "../components/Glyph.tsx";
import { useAction } from "../hooks.ts";
import { t } from "../i18n.ts";

export function AddRepoPage({
  first,
  onAdded,
}: {
  /** まだ 1 つも登録していない。アプリが何をするのかも出す */
  first: boolean;
  onAdded: (repo: Repo) => void;
}) {
  const [input, setInput] = useState("");
  const { busy, error, run } = useAction();
  const text = t().add;
  return (
    <form
      className="add-repo"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => onAdded(await api.addRepo(input)));
      }}
    >
      {first && <Mark size={64} />}
      <h1>{first ? text.welcome : text.title}</h1>
      {first && <p className="muted">{text.lead}</p>}
      <div className="add-repo-input">
        <input
          // この画面ですることは入力だけ
          autoFocus
          className="mono"
          aria-label={text.label}
          aria-describedby="add-help"
          value={input}
          placeholder={text.placeholder}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => setInput(e.target.value)}
        />
        <button type="submit" data-variant="primary" disabled={busy || input.trim() === ""}>
          {busy ? text.submitting : text.submit}
        </button>
      </div>
      {error !== null && <ErrorBox error={error} />}
      <dl id="add-help" className="add-help">
        {text.kinds.map(({ example, help }) => (
          <div key={example}>
            <dt>
              <code>{example}</code>
            </dt>
            <dd>{help}</dd>
          </div>
        ))}
      </dl>
    </form>
  );
}

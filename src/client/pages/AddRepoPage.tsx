import { useState } from "react";
import type { Repo } from "../../shared/types.ts";
import { api } from "../api.ts";
import { ErrorBox } from "../components/ErrorBox.tsx";
import { useAction } from "../hooks.ts";
import { t } from "../i18n.ts";

export function AddRepoPage({ onAdded }: { onAdded: (repo: Repo) => void }) {
  const [input, setInput] = useState("");
  const { busy, error, run } = useAction();
  const text = t().add;
  return (
    <form
      className="page narrow"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => onAdded(await api.addRepo(input)));
      }}
    >
      <h1>{text.title}</h1>
      <label className="field">
        <span>{text.label}</span>
        <input
          // eslint-disable-next-line jsx-a11y/no-autofocus -- この画面ですることは入力だけ
          autoFocus
          className="mono"
          value={input}
          placeholder={text.placeholder}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => setInput(e.target.value)}
        />
        <small>{text.help}</small>
      </label>
      {error !== null && <ErrorBox error={error} />}
      <div className="actions">
        <button type="submit" data-variant="primary" disabled={busy || input.trim() === ""}>
          {busy ? text.submitting : text.submit}
        </button>
      </div>
    </form>
  );
}

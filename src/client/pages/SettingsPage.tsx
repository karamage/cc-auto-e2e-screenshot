import { type ReactNode, useState } from "react";
import {
  fullName,
  type LaunchConfig,
  type PostTarget,
  type Repo,
  type RepoSettings,
  type ServerScheme,
  type Variant,
} from "../../shared/types.ts";
import { api } from "../api.ts";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { ErrorBox } from "../components/ErrorBox.tsx";
import { formatEnv, parseEnv, splitLines } from "../format.ts";
import { useAction } from "../hooks.ts";
import { t } from "../i18n.ts";

/** 起動のしかたの入力欄。すべて文字列で持ち、保存するときに直す */
interface LaunchForm {
  setup: string;
  command: string;
  scheme: ServerScheme;
  host: string;
  readyPath: string;
  port: string;
  env: string;
  copyFiles: string;
}

function toForm(launch: LaunchConfig | null): LaunchForm {
  const server = launch?.server;
  return {
    setup: launch?.setup ?? "",
    command: server?.command ?? "",
    scheme: server?.scheme ?? "http",
    host: server?.host ?? "localhost",
    readyPath: server?.readyPath ?? "/",
    port: server?.port == null ? "" : String(server.port),
    env: formatEnv(server?.env ?? {}),
    copyFiles: server?.copyFiles.join("\n") ?? "",
  };
}

/** 触っていなければ undefined（送らない）。起動コマンドを空にしたら、AI に調べさせる状態に戻す */
export function launchPatch(form: LaunchForm, before: LaunchConfig | null): Partial<RepoSettings> {
  if (JSON.stringify(form) === JSON.stringify(toForm(before))) return {};
  if (form.command.trim() === "") return { launch: null, launchSource: "auto" };
  const { env, invalid } = parseEnv(form.env);
  if (invalid !== null) throw new Error(t().settings.envInvalid(invalid));
  return {
    launchSource: "manual",
    launch: {
      setup: form.setup.trim() || null,
      server: {
        command: form.command.trim(),
        scheme: form.scheme,
        host: form.host.trim(),
        readyPath: form.readyPath.trim(),
        port: form.port.trim() === "" ? null : Number(form.port),
        env,
        copyFiles: splitLines(form.copyFiles),
      },
    },
  };
}

function Field({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {help !== undefined && <small>{help}</small>}
    </label>
  );
}

/** claude --model が受け付ける別名。それぞれの系統の新しいモデルを指すので、版が上がっても直さなくてよい */
const MODEL_ALIASES = [
  { id: "opus", label: "Opus" },
  { id: "sonnet", label: "Sonnet" },
  { id: "haiku", label: "Haiku" },
  { id: "fable", label: "Fable" },
];
const OTHER_MODEL = "other";

function ModelFields({
  model,
  onChange,
}: {
  model: string | null;
  onChange: (model: string | null) => void;
}) {
  // ID を入れている途中に空や別名になっても、入力欄を消さない
  const [other, setOther] = useState(
    model !== null && !MODEL_ALIASES.some((alias) => alias.id === model),
  );
  const text = t().settings;
  return (
    <>
      <Field label={text.model} help={text.modelHelp}>
        <select
          value={other ? OTHER_MODEL : (model ?? "")}
          onChange={(e) => {
            const { value } = e.target;
            setOther(value === OTHER_MODEL);
            onChange(value === OTHER_MODEL ? null : value || null);
          }}
        >
          <option value="">{text.modelDefault}</option>
          {MODEL_ALIASES.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
          <option value={OTHER_MODEL}>{text.modelOther}</option>
        </select>
      </Field>
      {other && (
        <Field label={text.modelId} help={text.modelIdHelp}>
          <input
            className="mono"
            required
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={model ?? ""}
            onChange={(e) => onChange(e.target.value.trim() || null)}
          />
        </Field>
      )}
    </>
  );
}

export function SettingsPage({
  repo,
  onChanged,
  onRemoved,
}: {
  repo: Repo;
  onChanged: () => void;
  onRemoved: () => void;
}) {
  const { settings } = repo;
  // 開いている間に claude が起動のしかたを保存することがある。触っていないかは、開いたときの値と比べる
  const [loadedLaunch, setLoadedLaunch] = useState(settings.launch);
  const [launch, setLaunch] = useState(() => toForm(settings.launch));
  const [variants, setVariants] = useState(() =>
    settings.variants.map((variant) => ({ key: crypto.randomUUID() as string, variant })),
  );
  const [rest, setRest] = useState(settings);
  const save = useAction();
  const remove = useAction();
  const [saved, setSaved] = useState(false);
  const text = t().settings;

  const editLaunch = (patch: Partial<LaunchForm>): void => {
    setSaved(false);
    setLaunch({ ...launch, ...patch });
  };
  const edit = (patch: Partial<RepoSettings>): void => {
    setSaved(false);
    setRest({ ...rest, ...patch });
  };
  const editVariant = (key: string, patch: Partial<Variant>): void => {
    setSaved(false);
    setVariants(
      variants.map((v) => (v.key === key ? { key, variant: { ...v.variant, ...patch } } : v)),
    );
  };
  const store = async (patch: Partial<RepoSettings>): Promise<void> => {
    const { settings: stored } = await api.saveSettings(repo, patch);
    setLoadedLaunch(stored.launch);
    setLaunch(toForm(stored.launch));
    setSaved(true);
    onChanged();
  };
  const submit = async (): Promise<void> => {
    const { viewport, instructions, postTo, autoPost, reviewTests, model } = rest;
    await store({
      ...{ viewport, instructions, postTo, autoPost, reviewTests, model },
      variants: variants.map((v) => v.variant),
      ...launchPatch(launch, loadedLaunch),
    });
  };

  return (
    <form
      className="page narrow"
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        void save.run(submit);
      }}
    >
      <header className="page-head">
        <h1>{text.title}</h1>
        <p className="mono">{fullName(repo)}</p>
        {repo.clonePath !== null && <p className="mono muted">{repo.clonePath}</p>}
      </header>

      <fieldset>
        <legend>{text.launch}</legend>
        <p className="muted">
          {settings.launch === null
            ? text.launchNone
            : settings.launchSource === "manual"
              ? text.launchManual
              : text.launchAuto}
        </p>
        <Field label={text.setup} help={text.setupHelp}>
          <input
            className="mono"
            value={launch.setup}
            onChange={(e) => editLaunch({ setup: e.target.value })}
          />
        </Field>
        <Field label={text.command} help={text.commandHelp}>
          <input
            className="mono"
            value={launch.command}
            onChange={(e) => editLaunch({ command: e.target.value })}
          />
        </Field>
        <div className="row">
          <div className="field grow">
            <span id="url-label">{text.url}</span>
            <div className="url-fields" role="group" aria-labelledby="url-label">
              <select
                aria-label="scheme"
                value={launch.scheme}
                onChange={(e) => editLaunch({ scheme: e.target.value as ServerScheme })}
              >
                <option value="http">http://</option>
                <option value="https">https://</option>
              </select>
              <input
                className="mono"
                aria-label="host"
                value={launch.host}
                onChange={(e) => editLaunch({ host: e.target.value })}
              />
              <input
                className="mono"
                aria-label="path"
                value={launch.readyPath}
                onChange={(e) => editLaunch({ readyPath: e.target.value })}
              />
            </div>
          </div>
          <Field label={text.port} help={text.portHelp}>
            <input
              className="mono number"
              inputMode="numeric"
              pattern="[0-9]*"
              value={launch.port}
              onChange={(e) => editLaunch({ port: e.target.value })}
            />
          </Field>
        </div>
        <Field label={text.env} help={text.envHelp}>
          <textarea
            className="mono"
            rows={3}
            value={launch.env}
            onChange={(e) => editLaunch({ env: e.target.value })}
          />
        </Field>
        <Field label={text.copyFiles} help={text.copyHelp}>
          <textarea
            className="mono"
            rows={2}
            value={launch.copyFiles}
            onChange={(e) => editLaunch({ copyFiles: e.target.value })}
          />
        </Field>
        {settings.launch !== null && (
          <button
            type="button"
            onClick={() => void save.run(() => store({ launch: null, launchSource: "auto" }))}
          >
            {text.detect}
          </button>
        )}
      </fieldset>

      <fieldset>
        <legend>{text.capture}</legend>
        <div className="row">
          <Field label={`${text.viewport} (${text.width})`}>
            <input
              className="mono number"
              type="number"
              min={200}
              max={5000}
              value={rest.viewport.width}
              onChange={(e) =>
                edit({ viewport: { ...rest.viewport, width: Number(e.target.value) } })
              }
            />
          </Field>
          <Field label={`${text.viewport} (${text.height})`}>
            <input
              className="mono number"
              type="number"
              min={200}
              max={5000}
              value={rest.viewport.height}
              onChange={(e) =>
                edit({ viewport: { ...rest.viewport, height: Number(e.target.value) } })
              }
            />
          </Field>
        </div>
        <h3>{text.variants}</h3>
        <p className="muted">{text.variantsHelp}</p>
        {variants.map(({ key, variant }) => (
          <div key={key} className="row variant">
            <Field label={text.variantId}>
              <input
                className="mono"
                value={variant.id}
                onChange={(e) => editVariant(key, { id: e.target.value })}
              />
            </Field>
            <Field label={text.variantLabel}>
              <input
                value={variant.label}
                onChange={(e) => editVariant(key, { label: e.target.value })}
              />
            </Field>
            <Field label={text.variantHow}>
              <input
                value={variant.how}
                onChange={(e) => editVariant(key, { how: e.target.value })}
              />
            </Field>
            <button
              type="button"
              onClick={() => {
                setSaved(false);
                setVariants(variants.filter((v) => v.key !== key));
              }}
            >
              {text.removeVariant}
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            setVariants([
              ...variants,
              { key: crypto.randomUUID(), variant: { id: "", label: "", how: "" } },
            ])
          }
        >
          {text.addVariant}
        </button>
      </fieldset>

      <fieldset>
        <legend>{text.ai}</legend>
        <Field label={text.instructions} help={text.instructionsHelp}>
          <textarea
            rows={5}
            value={rest.instructions}
            onChange={(e) => edit({ instructions: e.target.value })}
          />
        </Field>
        <label className="check">
          <input
            type="checkbox"
            checked={rest.reviewTests}
            onChange={(e) => edit({ reviewTests: e.target.checked })}
          />
          {text.reviewTests}
        </label>
        <ModelFields model={rest.model} onChange={(model) => edit({ model })} />
      </fieldset>

      <fieldset>
        <legend>{text.posting}</legend>
        <label className="check">
          <input
            type="checkbox"
            checked={rest.autoPost}
            onChange={(e) => edit({ autoPost: e.target.checked })}
          />
          {text.autoPost}
        </label>
        <Field label={text.postTo}>
          <select
            value={rest.postTo}
            onChange={(e) => edit({ postTo: e.target.value as PostTarget })}
          >
            <option value="body">{text.body}</option>
            <option value="comment">{text.comment}</option>
          </select>
        </Field>
      </fieldset>

      {save.error !== null && <ErrorBox error={save.error} />}
      <div className="actions sticky">
        <button type="submit" data-variant="primary" disabled={save.busy}>
          {save.busy ? text.saving : text.save}
        </button>
        {saved && <span role="status">{text.saved}</span>}
      </div>

      <div className="danger">
        {remove.error !== null && <ErrorBox error={remove.error} />}
        <ConfirmButton
          message={text.removeMessage}
          confirmLabel={text.removeConfirm}
          disabled={remove.busy}
          onConfirm={() =>
            void remove.run(() => api.removeRepo(repo)).then((ok) => ok && onRemoved())
          }
        >
          {text.remove}
        </ConfirmButton>
      </div>
    </form>
  );
}

import { useState } from "react";
import { api } from "../api.ts";
import { useAction } from "../hooks.ts";
import { t } from "../i18n.ts";
import { ErrorBox } from "./ErrorBox.tsx";
import { Icon } from "./Icon.tsx";

export function StopButton({ run, onChanged }: { run: { id: string }; onChanged: () => void }) {
  const { busy, error, run: act } = useAction();
  // 止めるように頼んでから、動いているコマンドが終わるまでは数秒かかる
  const [stopping, setStopping] = useState(false);
  return (
    <>
      <button
        type="button"
        data-size="small"
        disabled={busy || stopping}
        onClick={() =>
          void act(() => api.cancel(run.id)).then((ok) => {
            setStopping(ok);
            onChanged();
          })
        }
      >
        <Icon name="stop" size={14} />
        {busy || stopping ? t().run.stopping : t().run.stop}
      </button>
      {error !== null && <ErrorBox error={error} />}
    </>
  );
}

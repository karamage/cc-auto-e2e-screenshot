import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Run, Shot } from "../../shared/types.ts";
import { api } from "../api.ts";
import { t } from "../i18n.ts";

/** 画像を読んで、<img> に渡せる URL にする。使い終わったら解放する */
function useScreenshot(runId: string, file: string): { url: string | null; failed: boolean } {
  const [state, setState] = useState<{ url: string | null; failed: boolean }>({
    url: null,
    failed: false,
  });
  useEffect(() => {
    let alive = true;
    let url: string | null = null;
    api.screenshot(runId, file).then(
      (blob) => {
        if (!alive) return;
        url = URL.createObjectURL(blob);
        setState({ url, failed: false });
      },
      () => alive && setState({ url: null, failed: true }),
    );
    return () => {
      alive = false;
      if (url !== null) URL.revokeObjectURL(url);
    };
  }, [runId, file]);
  return state;
}

function Frame({
  runId,
  file,
  title,
  caption,
  number,
  onOpen,
}: {
  runId: string;
  file: string;
  title: string;
  caption: string;
  number: string;
  onOpen: (url: string) => void;
}) {
  const { url, failed } = useScreenshot(runId, file);
  return (
    <figure className="frame">
      <button
        type="button"
        disabled={url === null}
        aria-label={t().run.zoom(title)}
        onClick={() => url !== null && onOpen(url)}
      >
        {url !== null && <img src={url} alt="" />}
        {failed && <span>{t().run.imageError}</span>}
      </button>
      <figcaption>
        <span className="frame-number">{number}</span>
        {caption}
      </figcaption>
    </figure>
  );
}

/** 撮った画像を並べる。条件が複数あれば場面ごとに 1 本のフィルムにし、無ければ 1 枚のシートにまとめる */
export function ContactSheet({ run }: { run: Run }) {
  const [open, setOpen] = useState<{ url: string; title: string } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open !== null) dialog.current?.showModal();
  }, [open]);
  const text = t().run;
  const several = run.variants.length > 1;
  const shots = run.plan?.shots ?? [];
  const frame = (shot: Shot, variantId: string, number: string, caption: string): ReactNode => {
    const file = run.shots.find((s) => s.shotId === shot.id && s.variantId === variantId)?.file;
    if (file === undefined) return null;
    const title = several ? `${shot.title} (${caption})` : shot.title;
    return (
      <Frame
        key={file}
        runId={run.id}
        {...{ file, title, caption, number }}
        onOpen={(url) => setOpen({ url, title })}
      />
    );
  };

  return (
    <section aria-labelledby="shots-heading">
      <div className="section-head">
        <h2 id="shots-heading">{text.shots}</h2>
        <span className="muted">{text.shotCount(run.shots.length)}</span>
      </div>
      {several ? (
        <div className="contact-sheet">
          {shots.map((shot, i) => (
            <article key={shot.id} className="strip">
              <header>
                <h3>{shot.title}</h3>
                <code>{shot.path}</code>
              </header>
              <div className="film">
                {run.variants.map((variant, j) =>
                  frame(
                    shot,
                    variant.id,
                    `${i + 1}${String.fromCharCode(65 + (j % 26))}`,
                    variant.label,
                  ),
                )}
              </div>
              {shot.steps !== "" && <p className="muted">{shot.steps}</p>}
            </article>
          ))}
        </div>
      ) : (
        <div className="film" data-wrap>
          {shots.map((shot, i) =>
            run.variants.map((variant) => frame(shot, variant.id, `${i + 1}`, shot.title)),
          )}
        </div>
      )}
      <dialog ref={dialog} className="viewer" onClose={() => setOpen(null)}>
        {open !== null && (
          <>
            <header>
              <h3>{open.title}</h3>
              <button type="button" onClick={() => dialog.current?.close()}>
                {text.close}
              </button>
            </header>
            <div className="viewer-image">
              <img src={open.url} alt={open.title} />
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}

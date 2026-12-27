import { useEffect, useMemo, useState } from "react";
import type { Run, Shot, Variant } from "../../shared/types.ts";
import { api } from "../api.ts";
import { t } from "../i18n.ts";
import { Viewer } from "./Viewer.tsx";

/** 読んでいる間は undefined、読めなければ null */
export type Images = Record<string, string | null>;

/** 撮った画像をまとめて読み、<img> に渡せる URL にする。使い終わったら解放する */
export function useScreenshots(run: Run | null): Images {
  const [images, setImages] = useState<Images>({});
  const id = run?.id;
  const files = run?.shots.map((shot) => shot.file).join("\n") ?? "";
  useEffect(() => {
    if (id === undefined || files === "") return;
    let alive = true;
    const urls: string[] = [];
    const put = (file: string, url: string | null): void =>
      setImages((now) => ({ ...now, [file]: url }));
    for (const file of files.split("\n")) {
      api.screenshot(id, file).then(
        (blob) => {
          if (!alive) return;
          const url = URL.createObjectURL(blob);
          urls.push(url);
          put(file, url);
        },
        () => alive && put(file, null),
      );
    }
    return () => {
      alive = false;
      for (const url of urls) URL.revokeObjectURL(url);
      setImages({});
    };
  }, [id, files]);
  return images;
}

export interface FrameInfo {
  shot: Shot;
  variant: Variant;
  file: string;
}

/** 場面の順、その中で条件の順に並べる。撮れなかったものは飛ばす */
export function framesOf(run: Run): FrameInfo[] {
  return (run.plan?.shots ?? []).flatMap((shot) =>
    run.variants.flatMap((variant) => {
      const file = run.shots.find((s) => s.shotId === shot.id && s.variantId === variant.id)?.file;
      return file === undefined ? [] : [{ shot, variant, file }];
    }),
  );
}

function Frame({
  title,
  caption,
  url,
  onOpen,
}: {
  title: string;
  caption: string;
  url: string | null | undefined;
  onOpen: () => void;
}) {
  return (
    <figure className="frame">
      <button
        type="button"
        disabled={!url}
        data-loading={url === undefined || undefined}
        aria-label={t().run.zoom(title)}
        onClick={onOpen}
      >
        {url && <img src={url} alt="" />}
        {url === null && <span>{t().run.imageError}</span>}
      </button>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

/** 撮った画像を並べる。条件が複数あれば、場面を行、条件を列にして見比べられるようにする */
export function ContactSheet({ run, images }: { run: Run; images: Images }) {
  const [open, setOpen] = useState<number | null>(null);
  const frames = useMemo(() => framesOf(run), [run]);
  const several = run.variants.length > 1;
  const frame = (info: FrameInfo, caption: string) => (
    <Frame
      key={info.file}
      title={several ? `${info.shot.title} (${info.variant.label})` : info.shot.title}
      caption={caption}
      url={images[info.file]}
      onOpen={() => setOpen(frames.indexOf(info))}
    />
  );
  const shots = [...new Set(frames.map((info) => info.shot))];
  return (
    <>
      {several ? (
        <div className="sheet">
          {shots.map((shot) => (
            <article key={shot.id}>
              <header>
                <h3>{shot.title}</h3>
                <code>{shot.path}</code>
              </header>
              <div className="sheet-row">
                {frames
                  .filter((info) => info.shot === shot)
                  .map((info) => frame(info, info.variant.label))}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="sheet-grid">{frames.map((info) => frame(info, info.shot.title))}</div>
      )}
      <Viewer {...{ frames, images, several }} index={open} onChange={setOpen} />
    </>
  );
}

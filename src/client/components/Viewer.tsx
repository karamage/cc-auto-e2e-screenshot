import { useEffect, useRef, useState } from "react";
import { t } from "../i18n.ts";
import type { FrameInfo, Images } from "./ContactSheet.tsx";
import { Modal } from "./Dialogs.tsx";
import { Icon } from "./Icon.tsx";

/** 画像を大きく見る。左右で場面を、上下で条件を替え、同じ場面の条件違いを横に並べて比べる */
export function Viewer({
  frames,
  images,
  several,
  index,
  onChange,
}: {
  frames: FrameInfo[];
  images: Images;
  /** 条件が 2 つ以上ある */
  several: boolean;
  /** 開いている画像。閉じていれば null */
  index: number | null;
  onChange: (index: number | null) => void;
}) {
  const [compare, setCompare] = useState(false);
  const [actual, setActual] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  const text = t().viewer;
  const current = index === null ? undefined : frames[index];

  useEffect(() => {
    strip.current?.querySelector("[aria-current]")?.scrollIntoView({ inline: "center" });
  }, [index]);

  const shots = [...new Set(frames.map((frame) => frame.shot))];
  const siblings = frames.filter((frame) => frame.shot === current?.shot);
  const open = (frame: FrameInfo | undefined): void => {
    if (frame !== undefined) onChange(frames.indexOf(frame));
  };
  /** 条件を保ったまま、前後の場面に移る */
  const moveShot = (by: number): void => {
    if (current === undefined) return;
    const shot = shots[(shots.indexOf(current.shot) + by + shots.length) % shots.length];
    const same = frames.filter((frame) => frame.shot === shot);
    open(same.find((frame) => frame.variant.id === current.variant.id) ?? same[0]);
  };
  const moveVariant = (by: number): void => {
    if (current === undefined) return;
    open(siblings[(siblings.indexOf(current) + by + siblings.length) % siblings.length]);
  };
  const keys: Record<string, () => void> = {
    ArrowLeft: () => moveShot(-1),
    ArrowRight: () => moveShot(1),
    ArrowUp: () => moveVariant(-1),
    ArrowDown: () => moveVariant(1),
    c: () => several && setCompare(!compare),
    z: () => setActual(!actual),
  };

  return (
    <Modal
      open={current !== undefined}
      className="viewer"
      label={current?.shot.title ?? ""}
      onClose={() => onChange(null)}
    >
      {current !== undefined && (
        // 矢印キーなどの操作は、中のボタンでも同じことができる
        <div
          className="viewer-body"
          // 開いてすぐ矢印キーで動かせるようにする
          data-autofocus
          tabIndex={-1}
          onKeyDown={(e) => {
            const act = e.metaKey || e.ctrlKey ? undefined : keys[e.key];
            if (act === undefined) return;
            e.preventDefault();
            act();
          }}
        >
          <header>
            <div className="viewer-title">
              <h2>{current.shot.title}</h2>
              <code>{current.shot.path}</code>
            </div>
            {several && !compare && (
              <div className="segmented">
                {siblings.map((frame) => (
                  <button
                    key={frame.variant.id}
                    type="button"
                    aria-pressed={frame === current}
                    onClick={() => open(frame)}
                  >
                    {frame.variant.label}
                  </button>
                ))}
              </div>
            )}
            {several && (
              <button
                type="button"
                data-variant="ghost"
                aria-pressed={compare}
                onClick={keys.c}
                title={`${text.compare} (C)`}
              >
                <Icon name="compare" />
                {text.compare}
              </button>
            )}
            <button
              type="button"
              data-variant="ghost"
              aria-pressed={actual}
              onClick={keys.z}
              title={`${text.actual} (Z)`}
            >
              <Icon name="zoom" />
              {text.actual}
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={t().run.close}
              title={`${t().run.close} (Esc)`}
              onClick={() => onChange(null)}
            >
              <Icon name="close" />
            </button>
          </header>

          <div className="viewer-stage" data-actual={actual || undefined}>
            {(compare ? siblings : [current]).map((frame) => (
              <figure key={frame.file}>
                <img
                  src={images[frame.file] ?? undefined}
                  alt={`${frame.shot.title} (${frame.variant.label})`}
                />
                {compare && <figcaption>{frame.variant.label}</figcaption>}
              </figure>
            ))}
          </div>
          {shots.length > 1 && (
            <>
              <button
                type="button"
                className="viewer-move"
                data-side="left"
                aria-label={text.previous}
                title={`${text.previous} (←)`}
                onClick={() => moveShot(-1)}
              >
                <Icon name="left" size={20} />
              </button>
              <button
                type="button"
                className="viewer-move"
                data-side="right"
                aria-label={text.next}
                title={`${text.next} (→)`}
                onClick={() => moveShot(1)}
              >
                <Icon name="right" size={20} />
              </button>
              <div className="viewer-strip" ref={strip}>
                {shots.map((shot) => {
                  const same = frames.filter((frame) => frame.shot === shot);
                  const frame =
                    same.find((f) => f.variant.id === current.variant.id) ?? (same[0] as FrameInfo);
                  return (
                    <button
                      key={shot.id}
                      type="button"
                      aria-current={shot === current.shot ? "true" : undefined}
                      aria-label={shot.title}
                      title={shot.title}
                      onClick={() => open(frame)}
                    >
                      <img src={images[frame.file] ?? undefined} alt="" />
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

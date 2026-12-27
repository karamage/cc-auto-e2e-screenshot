import { clampTo } from "../../shared/ui.ts";

const KEY_STEP = 16;

/** 枠の境目。引きずるか、矢印キーで幅を変える */
export function ResizeHandle({
  label,
  side,
  width,
  range,
  onChange,
}: {
  label: string;
  /** 幅を変える枠が、画面のどちらの端に付いているか */
  side: "left" | "right";
  width: number;
  range: { min: number; max: number };
  onChange: (width: number) => void;
}) {
  const change = (next: number): void => onChange(clampTo(range, next));
  return (
    <div
      className="resize-handle"
      data-side={side}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuenow={width}
      aria-valuemin={range.min}
      aria-valuemax={range.max}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        change(side === "left" ? e.clientX : window.innerWidth - e.clientX);
      }}
      onKeyDown={(e) => {
        const direction = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (direction === 0) return;
        e.preventDefault();
        change(width + direction * KEY_STEP * (side === "left" ? 1 : -1));
      }}
    />
  );
}

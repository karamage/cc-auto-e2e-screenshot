import type { ReactNode } from "react";
import { useConfirm } from "./Dialogs.tsx";

/** 押すと確認を求めるボタン */
export function ConfirmButton({
  message,
  confirmLabel,
  onConfirm,
  disabled = false,
  children,
}: {
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const { ask, dialog } = useConfirm();
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => ask({ message, confirmLabel, onConfirm })}
      >
        {children}
      </button>
      {dialog}
    </>
  );
}

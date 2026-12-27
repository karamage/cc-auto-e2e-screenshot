import { type ReactNode, useEffect, useRef, useState } from "react";
import { t } from "../i18n.ts";

/** 開いている間だけ中身を描くダイアログ。data-autofocus の要素に焦点を置き、外側を押すか Esc で閉じる */
export function Modal({
  open,
  className,
  label,
  onClose,
  children,
}: {
  open: boolean;
  className: string;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return dialog.current?.close();
    dialog.current?.showModal();
    dialog.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      className={className}
      aria-label={label}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialog.current) onClose();
      }}
    >
      {open && children}
    </dialog>
  );
}

interface Question {
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
}

/**
 * 実行の前に確かめるダイアログ。
 * デスクトップアプリの WebView は window.confirm にダイアログを出さず false を返すため、画面の中に出す
 */
export function useConfirm(): { ask: (question: Question) => void; dialog: ReactNode } {
  const [question, setQuestion] = useState<Question | null>(null);
  const close = (): void => setQuestion(null);
  return {
    ask: setQuestion,
    dialog: (
      <Modal
        open={question !== null}
        className="confirm"
        label={question?.message ?? ""}
        onClose={close}
      >
        <p>{question?.message}</p>
        <div className="actions">
          <button type="button" onClick={close}>
            {t().confirm.cancel}
          </button>
          <button
            type="button"
            data-variant="danger"
            onClick={() => {
              close();
              question?.onConfirm();
            }}
          >
            {question?.confirmLabel}
          </button>
        </div>
      </Modal>
    ),
  };
}

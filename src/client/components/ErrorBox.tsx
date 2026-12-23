import { ApiError } from "../api.ts";
import { t } from "../i18n.ts";

export function ErrorBox({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  const detail = error instanceof ApiError ? error.detail : null;
  return (
    <div className="notice" data-tone="bad" role="alert">
      <p>{error.message}</p>
      {detail && (
        <details>
          <summary>{t().detail}</summary>
          <pre>{detail}</pre>
        </details>
      )}
      {onRetry && (
        <button type="button" onClick={onRetry}>
          {t().retry}
        </button>
      )}
    </div>
  );
}

import { useTranslation } from "react-i18next";
import { ErrorState } from "@/design-system/components/ErrorState";

interface BoundaryFallbackProps {
  errorMessage: string | null;
  isChunkError: boolean;
  reloadBlocked: boolean;
  onRetry: () => void;
}

/**
 * Functional fallback component using useTranslation() so toggling EN (LTR) <-> AR (RTL)
 * immediately updates the error card copy and direction without remounting.
 */
export function BoundaryFallback({
  errorMessage,
  isChunkError,
  reloadBlocked,
  onRetry,
}: BoundaryFallbackProps) {
  const { t } = useTranslation();

  const title = isChunkError
    ? t("states.chunkErrorTitle")
    : t("states.boundaryTitle");

  const description = reloadBlocked
    ? t("states.chunkReloadBlocked")
    : isChunkError
      ? t("states.chunkErrorDescription")
      : errorMessage || t("states.errorDescription");

  return (
    <div className="p-5">
      <ErrorState
        title={title}
        description={description}
        onRetry={reloadBlocked ? undefined : onRetry}
      />
    </div>
  );
}

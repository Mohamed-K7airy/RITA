import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

export function BillingResultPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const success =
    params.get("success") === "true" || params.get("txn_response_code") === "APPROVED";

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-6 text-foreground">
      <div className="w-full max-w-md rounded-3xl border border-border bg-surface p-7 text-center shadow-xl">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-secondary">
          {success ? (
            <CheckCircle2 className="size-6 text-emerald-500" />
          ) : (
            <XCircle className="size-6 text-rose-500" />
          )}
        </div>
        <h1 className="text-lg font-bold">{t("settings.billingResultTitle")}</h1>
        <p className="mt-1 text-xs text-muted-foreground">
          {success
            ? "Payment confirmed. Your organization entitlements are updating."
            : "Payment was not completed or cancelled."}
        </p>
        <Link to="/app/settings?tab=billing" className="mt-6 block">
          <Button size="pill" className="w-full">
            {t("settings.tabs.billing")}
          </Button>
        </Link>
      </div>
    </div>
  );
}

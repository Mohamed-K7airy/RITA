import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, Loader2, Lock, Mail, UserPlus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/api/http";
import { authApi, businessApi, teamApi } from "@/api/services";
import type { SupportedCurrency, SupportedLocale } from "@/api/types";
import { ErrorAlert } from "@/components/common/FeedbackStates";
import { LanguageToggle } from "@/components/common/LanguageToggle";
import { RitaAvatar } from "@/components/common/RitaAvatar";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { SUPPORTED_CURRENCIES } from "@/lib/taxonomy";
import { isValidEmail } from "@/lib/validation";
import { useAuthStore } from "@/stores/authStore";

function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between px-6 py-4">
        <Link to="/" className="flex items-center gap-2 text-xs font-semibold">
          <RitaAvatar size="xs" />
          <span>{t("app.name")}</span>
        </Link>
        <div className="flex items-center gap-1.5">
          <ThemeToggle compact />
          <LanguageToggle />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 pb-14">
        <div className="animate-rita-enter rounded-3xl border border-border bg-surface p-7 text-start shadow-xl">
          <div className="mb-6 flex items-center gap-3">
            <RitaAvatar size="md" className="rounded-2xl" />
            <div>
              <h1 className="text-lg font-bold tracking-tight text-foreground">
                {title}
              </h1>
              <p className="text-xs text-muted-foreground">{subtitle}</p>
            </div>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

export function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const applySession = useAuthStore((s) => s.applySession);
  const enterDemoMode = useAuthStore((s) => s.enterDemoMode);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email) || !password) {
      setError("Please enter a valid email and password.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const data = await authApi.login({ email: email.trim(), password });
      await applySession(data);
      navigate("/app/chat", { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError(t("auth.lockoutHint"));
      } else {
        setError(err instanceof Error ? err.message : "Sign in failed");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell title={t("auth.loginTitle")} subtitle={t("auth.loginSubtitle")}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error && <ErrorAlert message={error} />}

        <label className="block space-y-1.5 text-xs font-medium">
          <span>{t("auth.email")}</span>
          <div className="relative">
            <Mail className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="email"
              dir="ltr"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="founder@company.com"
              className="ps-9"
              required
            />
          </div>
        </label>

        <label className="block space-y-1.5 text-xs font-medium">
          <span>{t("auth.password")}</span>
          <div className="relative">
            <Lock className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="password"
              dir="ltr"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="ps-9"
              required
            />
          </div>
        </label>

        <Button
          type="submit"
          disabled={submitting}
          className="h-10 w-full rounded-full font-semibold"
        >
          {submitting ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <span>{t("auth.signInButton")}</span>
          )}
        </Button>

        <Button
          type="button"
          variant="outline"
          onClick={() => {
            enterDemoMode();
            navigate("/app/chat");
          }}
          className="h-9 w-full rounded-full text-xs"
        >
          {t("auth.tryDemo")}
        </Button>

        <p className="pt-2 text-center text-xs text-muted-foreground">
          {t("auth.noAccount")}{" "}
          <Link
            to="/get-started"
            className="font-semibold text-foreground hover:text-accent-blue"
          >
            {t("auth.createOne")}
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const draft = useAuthStore((s) => s.getStartedDraft);
  const applySession = useAuthStore((s) => s.applySession);
  const refreshBusinesses = useAuthStore((s) => s.refreshBusinesses);
  const enterDemoMode = useAuthStore((s) => s.enterDemoMode);

  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
  const [fullName, setFullName] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [currency, setCurrency] = useState<SupportedCurrency>(
    draft?.currency ?? "EGP",
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !organizationName.trim() || !isValidEmail(email)) {
      setError("Please fill all required fields with a valid email.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const data = await authApi.register({
        fullName: fullName.trim(),
        organizationName: organizationName.trim(),
        email: email.trim(),
        password,
        preferredLocale: locale,
        defaultCurrency: currency,
        timezone: "Africa/Cairo",
        weekStartsOn: 6,
      });
      await applySession(data);

      // Automatically provision the user's first business from Get Started draft
      try {
        await businessApi.create({
          name: organizationName.trim(),
          niche: draft?.niche ?? "ecommerce",
          country: currency === "SAR" ? "SA" : currency === "AED" ? "AE" : "EG",
          baseCurrency: currency,
          locale,
          stage: draft?.stage ?? "growth",
          bottleneck:
            draft?.goal === "cut_cod" ? "high_return_rate" : "low_net_margin",
          channelsUsed: ["acquisition", "retargeting", "whatsapp_reactivation"],
        });
        await refreshBusinesses();
      } catch {
        // User can also create business inside Studio if skipped
      }

      navigate("/app/chat", { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.details?.length) {
        setError(err.details.map((d) => `${d.path}: ${d.message}`).join(" · "));
      } else {
        setError(err instanceof Error ? err.message : "Registration failed");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title={t("auth.registerTitle")}
      subtitle={t("auth.registerSubtitle")}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
        {error && <ErrorAlert message={error} />}

        <label className="block space-y-1 text-xs font-medium">
          <span>{t("auth.fullName")}</span>
          <Input
            dir="auto"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Karim Mansour"
            required
          />
        </label>

        <label className="block space-y-1 text-xs font-medium">
          <span>{t("auth.organizationName")}</span>
          <Input
            dir="auto"
            value={organizationName}
            onChange={(e) => setOrganizationName(e.target.value)}
            placeholder="Nile Apparel Co."
            required
          />
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-xs font-medium">
            <span>{t("auth.email")}</span>
            <Input
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="founder@company.com"
              required
            />
          </label>

          <label className="block space-y-1 text-xs font-medium">
            <span>{t("auth.currency")}</span>
            <NativeSelect
              value={currency}
              onChange={(e) =>
                setCurrency(e.target.value as SupportedCurrency)
              }
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </NativeSelect>
          </label>
        </div>

        <label className="block space-y-1 text-xs font-medium">
          <span>{t("auth.password")}</span>
          <Input
            type="password"
            dir="ltr"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password123!"
            minLength={8}
            required
          />
        </label>

        <Button
          type="submit"
          disabled={submitting}
          className="mt-1 h-10 w-full rounded-full font-semibold"
        >
          {submitting ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <>
              <UserPlus className="size-4" />
              <span>{t("auth.registerButton")}</span>
            </>
          )}
        </Button>

        <Button
          type="button"
          variant="outline"
          onClick={() => {
            enterDemoMode(draft ?? undefined);
            navigate("/app/chat");
          }}
          className="h-9 w-full rounded-full text-xs"
        >
          {t("auth.tryDemo")}
        </Button>

        <p className="pt-1 text-center text-xs text-muted-foreground">
          {t("auth.hasAccount")}{" "}
          <Link
            to="/login"
            className="font-semibold text-foreground hover:text-accent-blue"
          >
            {t("auth.signInLink")}
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function AcceptInvitePage() {
  const { t } = useTranslation();
  const { token } = useParams();
  const navigate = useNavigate();
  const hydrate = useAuthStore((s) => s.hydrate);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAccept = async () => {
    if (!token) return;
    setSubmitting(true);
    setError(null);
    try {
      await teamApi.acceptInvitation(token);
      setDone(true);
      await hydrate();
      window.setTimeout(() => navigate("/app/chat", { replace: true }), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not accept invite");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell title={t("auth.inviteTitle")} subtitle={t("auth.inviteSubtitle")}>
      <div className="space-y-4">
        {error && <ErrorAlert message={error} />}
        {done ? (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-500">
            <CheckCircle2 className="size-4" />
            <span>{t("auth.inviteSuccess")}</span>
          </div>
        ) : (
          <Button
            onClick={() => void handleAccept()}
            disabled={submitting || !token}
            className="w-full rounded-full"
          >
            {submitting ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <>
                <span>{t("auth.acceptInvite")}</span>
                <ArrowRight className="size-4 rtl:rotate-180" />
              </>
            )}
          </Button>
        )}
      </div>
    </AuthShell>
  );
}

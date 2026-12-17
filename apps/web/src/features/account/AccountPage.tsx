import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, KeyRound, Loader2, LogOut, Shield, User } from "lucide-react";
import { useTranslation } from "react-i18next";
import { authApi, userApi } from "@/api/services";
import type { SupportedLocale } from "@/api/types";
import { ErrorAlert } from "@/components/common/FeedbackStates";
import { LanguageToggle } from "@/components/common/LanguageToggle";
import { RitaAvatar } from "@/components/common/RitaAvatar";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect } from "@/components/ui/input";
import { useAuthStore } from "@/stores/authStore";
import { useStreamStore } from "@/stream/streamStore";

export function AccountPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();

  const user = useAuthStore((s) => s.user);
  const role = useAuthStore((s) => s.role);
  const isDemo = useAuthStore((s) => s.isDemo);
  const hydrate = useAuthStore((s) => s.hydrate);
  const logout = useAuthStore((s) => s.logout);
  const resetStream = useStreamStore((s) => s.resetAll);

  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [preferredLocale, setPreferredLocale] = useState<SupportedLocale>(
    user?.preferredLocale ?? (i18n.language === "ar" ? "ar" : "en"),
  );
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSavingProfile(true);
    try {
      if (!isDemo) {
        await userApi.updateMe({
          fullName: fullName.trim(),
          phone: phone.trim() || undefined,
          preferredLocale,
        });
        await hydrate();
      }
      void i18n.changeLanguage(preferredLocale);
      setNotice(t("account.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update profile");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    setError(null);
    setNotice(null);
    setSavingPassword(true);
    try {
      if (!isDemo) {
        await authApi.changePassword({ currentPassword, newPassword });
      }
      setCurrentPassword("");
      setNewPassword("");
      setNotice(t("account.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to change password");
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLogout = async (allSessions: boolean) => {
    resetStream();
    await logout(allSessions);
    navigate("/login", { replace: true });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 text-start sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <RitaAvatar size="md" />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight">
                {t("account.title")}
              </h1>
              {role && (
                <Badge variant="accent" className="uppercase">
                  {role}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {t("account.subtitle")}
            </p>
          </div>
        </div>
      </div>

      {error && <ErrorAlert message={error} />}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-500">
          <CheckCircle2 className="size-4" />
          <span>{notice}</span>
        </div>
      )}

      {/* 1. Personal Profile */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <User className="size-4 text-accent-blue" />
            <span>{t("account.profileCard")}</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium">
                <span className="text-muted-foreground">{t("auth.fullName")}</span>
                <Input
                  dir="auto"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span className="text-muted-foreground">{t("auth.email")}</span>
                <Input dir="ltr" value={user?.email ?? ""} disabled />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span className="text-muted-foreground">{t("account.phone")}</span>
                <Input
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+2010..."
                />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span className="text-muted-foreground">
                  {t("account.preferredLocale")}
                </span>
                <NativeSelect
                  value={preferredLocale}
                  onChange={(e) =>
                    setPreferredLocale(e.target.value as SupportedLocale)
                  }
                >
                  <option value="en">English (LTR)</option>
                  <option value="ar">العربية (RTL)</option>
                </NativeSelect>
              </label>
            </div>
            <Button type="submit" size="pill" disabled={savingProfile}>
              {savingProfile ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <span>{t("common.save")}</span>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* 2. Appearance & Language */}
      <Card>
        <CardHeader>
          <CardTitle>{t("account.appearanceCard")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <ThemeToggle className="border border-border" />
          <LanguageToggle className="border border-border" />
        </CardContent>
      </Card>

      {/* 3. Password Security */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="size-4 text-accent-blue" />
            <span>{t("account.securityCard")}</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => void handleChangePassword(e)}
            className="grid grid-cols-1 gap-3 sm:grid-cols-3"
          >
            <Input
              type="password"
              dir="ltr"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder={t("account.currentPassword")}
              required
            />
            <Input
              type="password"
              dir="ltr"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={t("account.newPassword")}
              minLength={8}
              required
            />
            <Button type="submit" size="sm" disabled={savingPassword}>
              {savingPassword ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <span>{t("account.updatePassword")}</span>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* 4. Active Sessions */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="size-4 text-accent-blue" />
            <span>{t("account.sessionsCard")}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleLogout(false)}
          >
            <LogOut className="size-3.5" />
            <span>{t("account.signOutCurrent")}</span>
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => void handleLogout(true)}
          >
            <LogOut className="size-3.5" />
            <span>{t("account.signOutAll")}</span>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Activity,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Loader2,
  Lock,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { billingApi, governanceApi, orgApi, teamApi } from "@/api/services";
import type {
  ActivityLogRecord,
  BillingSummary,
  DataRequestRecord,
  InvitationRecord,
  MemberRecord,
  OrgRole,
  SupportedCurrency,
  SupportedLocale,
} from "@/api/types";
import { ErrorAlert } from "@/components/common/FeedbackStates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatSafeDate } from "@/lib/formatters";
import { SUPPORTED_CURRENCIES } from "@/lib/taxonomy";
import { useAuthStore } from "@/stores/authStore";

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") || "org";

  const org = useAuthStore((s) => s.organization);
  const isDemo = useAuthStore((s) => s.isDemo);
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const hydrate = useAuthStore((s) => s.hydrate);

  // Org state
  const [orgName, setOrgName] = useState(org?.name ?? "");
  const [countryCode, setCountryCode] = useState(org?.countryCode ?? "EG");
  const [defaultCurrency, setDefaultCurrency] = useState<SupportedCurrency>(
    org?.defaultCurrency ?? "EGP",
  );
  const [timezone, setTimezone] = useState(org?.timezone ?? "Africa/Cairo");

  // Team state
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [invitations, setInvitations] = useState<InvitationRecord[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Exclude<OrgRole, "owner">>("analyst");
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);

  // Billing, Privacy & Audit
  const [billing, setBilling] = useState<BillingSummary | null>(null);
  const [dataRequests, setDataRequests] = useState<DataRequestRecord[]>([]);
  const [logs, setLogs] = useState<ActivityLogRecord[]>([]);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) {
      setBilling({
        defaultProvider: "paymob",
        providers: ["paymob", "manual"],
        plans: [
          {
            planCode: "founding_package",
            amount: "299.00",
            currency: "EGP",
            interval: "one_time",
            durationDays: 90,
            entitlements: {
              maxBusinesses: 1,
              maxMembers: 5,
              reportsPerMonth: 30,
              aiMessagesPerMonth: 500,
            },
          },
          {
            planCode: "weekly_followup",
            amount: "79.00",
            currency: "EGP",
            interval: "monthly",
            durationDays: 30,
            entitlements: {
              maxBusinesses: 2,
              maxMembers: 10,
              reportsPerMonth: 60,
              aiMessagesPerMonth: 1500,
            },
          },
        ],
        subscriptions: [],
        payments: [],
      });
      return;
    }

    if (activeTab === "team") {
      Promise.all([teamApi.listMembers(), teamApi.listInvitations()])
        .then(([m, inv]) => {
          setMembers(m.members ?? []);
          setInvitations(inv.invitations ?? []);
        })
        .catch(() => undefined);
    } else if (activeTab === "billing" && hasPermission("billing.read")) {
      billingApi
        .getSummary()
        .then(setBilling)
        .catch(() => undefined);
    } else if (activeTab === "privacy" && hasPermission("data_request.read")) {
      governanceApi
        .listDataRequests()
        .then((r) => setDataRequests(r.requests ?? r.dataRequests ?? []))
        .catch(() => undefined);
    } else if (activeTab === "audit" && hasPermission("audit.read")) {
      governanceApi
        .listActivityLogs({ limit: 30 })
        .then((r) => setLogs(r.logs ?? []))
        .catch(() => undefined);
    }
  }, [activeTab, isDemo, hasPermission]);

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (!isDemo) {
        await orgApi.updateCurrent({
          name: orgName.trim(),
          countryCode: countryCode.trim().toUpperCase(),
          defaultCurrency,
          timezone: timezone.trim(),
        });
        await hydrate();
      }
      setNotice(t("account.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update organization");
    } finally {
      setBusy(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setError(null);
    setBusy(true);
    try {
      if (!isDemo) {
        const created = await teamApi.createInvitation({
          email: inviteEmail.trim(),
          role: inviteRole,
        });
        setInvitations((prev) => [created, ...prev]);
      }
      setInviteEmail("");
      setNotice(t("account.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create invitation");
    } finally {
      setBusy(false);
    }
  };

  const handleCheckout = async (planCode: string) => {
    setError(null);
    setBusy(true);
    try {
      if (isDemo) {
        setNotice(`Demo checkout initiated for ${planCode}.`);
        return;
      }
      const res = await billingApi.checkout({
        planCode,
        provider: billing?.defaultProvider || "paymob",
        currency: "EGP",
        redirectionUrl: `${window.location.origin}/billing/result`,
      });
      if (res.url) {
        window.location.href = res.url;
      } else {
        setNotice(`Checkout created: ${res.reference}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout failed");
    } finally {
      setBusy(false);
    }
  };

  const handleDataRequest = async (type: "export" | "deletion") => {
    setError(null);
    setBusy(true);
    try {
      if (!isDemo) {
        const created = await governanceApi.createDataRequest({
          type,
          scope: "organization",
        });
        setDataRequests((prev) => [created, ...prev]);
      }
      setNotice(t("account.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Data request failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 text-start sm:p-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight">{t("settings.title")}</h1>
        <p className="text-xs text-muted-foreground">{t("settings.subtitle")}</p>
      </div>

      {error && <ErrorAlert message={error} />}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-500">
          <CheckCircle2 className="size-4" />
          <span>{notice}</span>
        </div>
      )}

      <Tabs
        value={activeTab}
        onValueChange={(val) => setSearchParams({ tab: val })}
        dir={locale === "ar" ? "rtl" : "ltr"}
      >
        <TabsList className="w-full justify-start overflow-x-auto">
          <TabsTrigger value="org">
            <Building2 className="size-3.5" />
            <span>{t("settings.tabs.org")}</span>
          </TabsTrigger>
          <TabsTrigger value="team">
            <Users className="size-3.5" />
            <span>{t("settings.tabs.team")}</span>
          </TabsTrigger>
          <TabsTrigger value="billing">
            <CreditCard className="size-3.5" />
            <span>{t("settings.tabs.billing")}</span>
          </TabsTrigger>
          <TabsTrigger value="privacy">
            <Lock className="size-3.5" />
            <span>{t("settings.tabs.privacy")}</span>
          </TabsTrigger>
          <TabsTrigger value="audit">
            <Activity className="size-3.5" />
            <span>{t("settings.tabs.audit")}</span>
          </TabsTrigger>
        </TabsList>

        {/* 1. Organization */}
        <TabsContent value="org">
          <Card>
            <CardHeader>
              <CardTitle>{t("settings.tabs.org")}</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleSaveOrg(e)} className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-xs font-medium">
                    <span className="text-muted-foreground">
                      {t("settings.orgName")}
                    </span>
                    <Input
                      dir="auto"
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      disabled={!hasPermission("org.update")}
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium">
                    <span className="text-muted-foreground">
                      {t("settings.country")}
                    </span>
                    <Input
                      dir="ltr"
                      maxLength={2}
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                      disabled={!hasPermission("org.update")}
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium">
                    <span className="text-muted-foreground">
                      {t("auth.currency")}
                    </span>
                    <NativeSelect
                      value={defaultCurrency}
                      onChange={(e) =>
                        setDefaultCurrency(e.target.value as SupportedCurrency)
                      }
                      disabled={!hasPermission("org.update")}
                    >
                      {SUPPORTED_CURRENCIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </NativeSelect>
                  </label>
                  <label className="space-y-1 text-xs font-medium">
                    <span className="text-muted-foreground">
                      {t("settings.timezone")}
                    </span>
                    <Input
                      dir="ltr"
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      disabled={!hasPermission("org.update")}
                    />
                  </label>
                </div>
                {hasPermission("org.update") ? (
                  <Button type="submit" size="pill" disabled={busy}>
                    {busy ? <Loader2 className="size-3.5 animate-spin" /> : t("common.save")}
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {t("settings.noPermission")}
                  </p>
                )}
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 2. Team & Invitations */}
        <TabsContent value="team" className="space-y-4">
          {hasPermission("members.invite") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("settings.sendInvite")}</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => void handleInvite(e)}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                >
                  <Input
                    type="email"
                    dir="ltr"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder={t("settings.inviteEmail")}
                    required
                  />
                  <NativeSelect
                    value={inviteRole}
                    onChange={(e) =>
                      setInviteRole(e.target.value as Exclude<OrgRole, "owner">)
                    }
                  >
                    <option value="admin">admin</option>
                    <option value="analyst">analyst</option>
                    <option value="viewer">viewer</option>
                  </NativeSelect>
                  <Button type="submit" size="sm" disabled={busy}>
                    <UserPlus className="size-3.5" />
                    <span>{t("settings.sendInvite")}</span>
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          <div className="space-y-2">
            {members.map((m) => {
              const u = typeof m.userId === "object" ? m.userId : null;
              return (
                <div
                  key={m._id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-foreground">
                      {u?.fullName || u?.email || String(m.userId)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">{u?.email}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="accent">{m.role}</Badge>
                    <Badge variant="secondary">{m.status}</Badge>
                  </div>
                </div>
              );
            })}

            {invitations.map((inv) => (
              <div
                key={inv._id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border-strong bg-surface px-4 py-3 text-xs"
              >
                <div>
                  <p className="font-medium text-foreground">{inv.email}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {inv.role} · {inv.status}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {inv.inviteToken && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        const url = `${window.location.origin}/invite/${inv.inviteToken}`;
                        await navigator.clipboard.writeText(url);
                        setCopiedInviteId(inv._id);
                        window.setTimeout(() => setCopiedInviteId(null), 1600);
                      }}
                    >
                      {copiedInviteId === inv._id ? (
                        <Check className="size-3 text-emerald-500" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                      <span>{t("common.copy")}</span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={async () => {
                      if (!isDemo) await teamApi.revokeInvitation(inv._id);
                      setInvitations((prev) => prev.filter((x) => x._id !== inv._id));
                    }}
                  >
                    <Trash2 className="size-3.5 text-muted-foreground hover:text-rose-500" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </TabsContent>

        {/* 3. Billing & Paymob */}
        <TabsContent value="billing" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {(billing?.plans ?? []).map((plan) => (
              <Card key={plan.planCode}>
                <CardHeader className="flex-row items-center justify-between">
                  <CardTitle className="font-mono">{plan.planCode}</CardTitle>
                  <Badge variant="accent">
                    {plan.amount} {plan.currency}
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-3 text-xs text-muted-foreground">
                  <p>
                    {plan.entitlements.maxBusinesses} businesses ·{" "}
                    {plan.entitlements.maxMembers} members ·{" "}
                    {plan.entitlements.aiMessagesPerMonth} AI msg/mo
                  </p>
                  {hasPermission("billing.manage") && (
                    <Button
                      size="pill"
                      disabled={busy}
                      onClick={() => void handleCheckout(plan.planCode)}
                      className="w-full"
                    >
                      {t("settings.checkoutBtn")}
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* 4. Data & Privacy */}
        <TabsContent value="privacy" className="space-y-4">
          <Card>
            <CardContent className="flex flex-wrap gap-3 pt-5">
              <Button
                variant="outline"
                size="sm"
                disabled={busy || !hasPermission("data_request.create")}
                onClick={() => void handleDataRequest("export")}
              >
                {t("settings.requestExport")}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                disabled={busy || !hasPermission("data_request.create")}
                onClick={() => void handleDataRequest("deletion")}
              >
                {t("settings.requestDeletion")}
              </Button>
            </CardContent>
          </Card>

          <div className="space-y-2">
            {dataRequests.map((req) => (
              <div
                key={req._id}
                className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-3 text-xs"
              >
                <span className="font-mono">
                  {req.type} · {req.scope}
                </span>
                <Badge variant="secondary">{req.status}</Badge>
              </div>
            ))}
          </div>
        </TabsContent>

        {/* 5. Activity Logs */}
        <TabsContent value="audit" className="space-y-2">
          {logs.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("common.none")}</p>
          ) : (
            logs.map((log) => (
              <div
                key={log._id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-xs"
              >
                <span className="font-mono font-medium text-foreground">
                  {log.action}
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {formatSafeDate(log.createdAt, locale, {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </span>
              </div>
            ))
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

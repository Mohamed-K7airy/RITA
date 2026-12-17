import { lazy, Suspense, useEffect } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
} from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  AcceptInvitePage,
  LoginPage,
  RegisterPage,
} from "@/features/auth/AuthPages";
import { LandingPage } from "@/features/landing/LandingPage";
import { GetStartedPage } from "@/features/onboarding/GetStartedPage";
import { SharedReportPage } from "@/features/reports/SharedReportPage";
import { BillingResultPage } from "@/features/settings/BillingResultPage";
import { StudioShell } from "@/layout/StudioShell";
import { useAuthStore } from "@/stores/authStore";

const StudioChatPage = lazy(() =>
  import("@/features/workspace/StudioChatPage").then((m) => ({
    default: m.StudioChatPage,
  })),
);
const BusinessProfilePage = lazy(() =>
  import("@/features/profile/BusinessProfilePage").then((m) => ({
    default: m.BusinessProfilePage,
  })),
);
const SimulatorOrPage = lazy(() =>
  import("@/features/simulator-or/SimulatorOrPage").then((m) => ({
    default: m.SimulatorOrPage,
  })),
);
const ActionPlanPage = lazy(() =>
  import("@/features/action-plan/ActionPlanPage").then((m) => ({
    default: m.ActionPlanPage,
  })),
);
const ReportsPage = lazy(() =>
  import("@/features/reports/ReportsPage").then((m) => ({
    default: m.ReportsPage,
  })),
);
const TrackingPage = lazy(() =>
  import("@/features/checkins/TrackingPage").then((m) => ({
    default: m.TrackingPage,
  })),
);
const AccountPage = lazy(() =>
  import("@/features/account/AccountPage").then((m) => ({
    default: m.AccountPage,
  })),
);
const SettingsPage = lazy(() =>
  import("@/features/settings/SettingsPage").then((m) => ({
    default: m.SettingsPage,
  })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1 },
  },
});

function PageLoader() {
  return (
    <div className="flex h-full min-h-[240px] items-center justify-center">
      <Loader2 className="size-5 animate-spin text-accent-blue" />
    </div>
  );
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const status = useAuthStore((s) => s.status);
  if (status === "idle" || status === "loading") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <Loader2 className="size-6 animate-spin text-accent-blue" />
      </div>
    );
  }
  if (status !== "authenticated") {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

export function App() {
  const hydrate = useAuthStore((s) => s.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={200}>
        <ErrorBoundary>
          <BrowserRouter>
            <Routes>
              {/* Public Marketing, Pre-Signup Intro, Auth & Shared Report */}
              <Route path="/" element={<LandingPage />} />
              <Route path="/get-started" element={<GetStartedPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/invite/:token" element={<AcceptInvitePage />} />
              <Route path="/shared/reports/:token" element={<SharedReportPage />} />
              <Route path="/billing/result" element={<BillingResultPage />} />

              {/* Authenticated Rita Studio Shell */}
              <Route
                path="/app"
                element={
                  <RequireAuth>
                    <StudioShell />
                  </RequireAuth>
                }
              >
                <Route index element={<Navigate to="/app/chat" replace />} />
                <Route
                  path="chat"
                  element={
                    <Suspense fallback={<PageLoader />}>
                      <StudioChatPage />
                    </Suspense>
                  }
                />
                <Route
                  path="profile"
                  element={
                    <Suspense fallback={<PageLoader />}>
                      <BusinessProfilePage />
                    </Suspense>
                  }
                />
                <Route
                  path="simulator"
                  element={
                    <Suspense fallback={<PageLoader />}>
                      <SimulatorOrPage />
                    </Suspense>
                  }
                />
                <Route
                  path="plan"
                  element={
                    <Suspense fallback={<PageLoader />}>
                      <ActionPlanPage />
                    </Suspense>
                  }
                />
                <Route
                  path="reports"
                  element={
                    <Suspense fallback={<PageLoader />}>
                      <ReportsPage />
                    </Suspense>
                  }
                />
                <Route
                  path="tracking"
                  element={
                    <Suspense fallback={<PageLoader />}>
                      <TrackingPage />
                    </Suspense>
                  }
                />
                <Route
                  path="account"
                  element={
                    <Suspense fallback={<PageLoader />}>
                      <AccountPage />
                    </Suspense>
                  }
                />
                <Route
                  path="settings"
                  element={
                    <Suspense fallback={<PageLoader />}>
                      <SettingsPage />
                    </Suspense>
                  }
                />
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </ErrorBoundary>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;

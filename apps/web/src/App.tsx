import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppErrorBoundary } from "@/design-system/components/AppErrorBoundary";
import { ConsentBanner } from "@/design-system/components/ConsentBanner";
import { WorkbenchSkeletonGrid } from "@/design-system/components/SkeletonLoaders";
import { AppHeader } from "@/design-system/layout/AppHeader";
import { SplitWorkbench } from "@/design-system/layout/SplitWorkbench";
import { BetaFeedbackDialog } from "@/features/feedback/BetaFeedbackDialog";
import { OnboardingModal } from "@/features/onboarding/OnboardingModal";
import { LivingBusinessProfile } from "@/features/profile/LivingBusinessProfile";
import { StreamingChatWorkspace } from "@/features/workspace/StreamingChatWorkspace";
import { useProfileStore } from "@/stores/profileStore";
import { useUiStore } from "@/stores/uiStore";

const DesignSystemGallery = lazy(() =>
  import("@/design-system/showcase/DesignSystemGallery").then((m) => ({
    default: m.DesignSystemGallery,
  })),
);

const FinancialOrWorkbench = lazy(() =>
  import("@/features/simulator-or/FinancialOrWorkbench").then((m) => ({
    default: m.FinancialOrWorkbench,
  })),
);

const ThreeStepActionPlanView = lazy(() =>
  import("@/features/action-plan/ThreeStepActionPlanView").then((m) => ({
    default: m.ThreeStepActionPlanView,
  })),
);

const ReportsExportView = lazy(() =>
  import("@/features/reports/ReportsExportView").then((m) => ({
    default: m.ReportsExportView,
  })),
);

const TrackingAndCompetitorsView = lazy(() =>
  import("@/features/checkins/TrackingAndCompetitorsView").then((m) => ({
    default: m.TrackingAndCompetitorsView,
  })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

export function App() {
  const showDesignSystem = useUiStore((s) => s.showDesignSystem);
  const businessName = useProfileStore((s) => s.profile.overview.name);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={200}>
        <div className="min-h-dvh bg-background text-foreground">
          <AppHeader businessName={businessName} />

          <AppErrorBoundary>
            {showDesignSystem ? (
              <main className="min-h-[calc(100dvh-3.5rem)]">
                <Suspense
                  fallback={
                    <div className="mx-auto max-w-6xl p-6">
                      <WorkbenchSkeletonGrid />
                    </div>
                  }
                >
                  <DesignSystemGallery />
                </Suspense>
              </main>
            ) : (
              <main>
                <SplitWorkbench
                  chatPane={
                    <AppErrorBoundary>
                      <StreamingChatWorkspace />
                    </AppErrorBoundary>
                  }
                  profilePane={
                    <AppErrorBoundary>
                      <LivingBusinessProfile />
                    </AppErrorBoundary>
                  }
                  simulatorPane={
                    <AppErrorBoundary>
                      <Suspense fallback={<WorkbenchSkeletonGrid />}>
                        <FinancialOrWorkbench />
                      </Suspense>
                    </AppErrorBoundary>
                  }
                  planPane={
                    <AppErrorBoundary>
                      <Suspense fallback={<WorkbenchSkeletonGrid />}>
                        <ThreeStepActionPlanView />
                      </Suspense>
                    </AppErrorBoundary>
                  }
                  reportsPane={
                    <AppErrorBoundary>
                      <Suspense fallback={<WorkbenchSkeletonGrid />}>
                        <ReportsExportView />
                      </Suspense>
                    </AppErrorBoundary>
                  }
                  trackingPane={
                    <AppErrorBoundary>
                      <Suspense fallback={<WorkbenchSkeletonGrid />}>
                        <TrackingAndCompetitorsView />
                      </Suspense>
                    </AppErrorBoundary>
                  }
                />
              </main>
            )}
          </AppErrorBoundary>

          <AppErrorBoundary>
            <OnboardingModal />
          </AppErrorBoundary>
          <AppErrorBoundary>
            <BetaFeedbackDialog />
          </AppErrorBoundary>
          <AppErrorBoundary>
            <ConsentBanner />
          </AppErrorBoundary>
        </div>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;

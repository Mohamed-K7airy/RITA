import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import i18n from "@/i18n";
import { chatApi } from "@/api/services";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LandingPage } from "@/features/landing/LandingPage";
import { GetStartedPage } from "@/features/onboarding/GetStartedPage";
import { StudioChatPage } from "@/features/workspace/StudioChatPage";
import { useAuthStore } from "@/stores/authStore";
import { useThemeStore } from "@/stores/themeStore";
import { useStreamStore } from "@/stream/streamStore";

function wrap(ui: React.ReactNode, initialEntries = ["/"]) {
  return render(
    <TooltipProvider>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </TooltipProvider>,
  );
}

describe("Rita Studio UI & Streaming Integration", () => {
  beforeEach(async () => {
    useThemeStore.getState().setTheme("dark");
    await i18n.changeLanguage("en");
    useAuthStore.getState().exitSession();
    useStreamStore.getState().resetAll();
  });

  it("renders Landing Page in Dark Obsidian, switches to Cool Gray Light and Arabic RTL", async () => {
    wrap(<LandingPage />);

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(screen.getByText(/The fastest path from raw business numbers/i)).toBeInTheDocument();

    // Toggle theme to Cool Gray Light
    const themeBtn = screen.getByRole("button", { name: /Switch to Cool Gray light theme/i });
    fireEvent.click(themeBtn);
    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    // Toggle language to Arabic RTL
    const langBtn = screen.getByRole("button", { name: /Switch language/i });
    fireEvent.click(langBtn);
    await waitFor(() => {
      expect(document.documentElement.dir).toBe("rtl");
      expect(document.documentElement.lang).toBe("ar");
    });
  });

  it("navigates through the 3-step Get Started intro flow", () => {
    wrap(
      <Routes>
        <Route path="/get-started" element={<GetStartedPage />} />
        <Route path="/register" element={<div>Register Target</div>} />
      </Routes>,
      ["/get-started"],
    );

    expect(screen.getByText(/What brings you to Rita/i)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Reduce COD return rates/i));
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    expect(screen.getByText(/Tell Rita about your business/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    expect(screen.getByText(/Every number verified before it reaches you/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Create your Studio account/i }));
    expect(screen.getByText("Register Target")).toBeInTheDocument();
  });

  it("streams a verified response via live API and never duplicates user messages on retry", async () => {
    useAuthStore.setState({
      status: "authenticated",
      user: {
        _id: "usr_live_1",
        email: "founder@example.com",
        fullName: "Test Founder",
        preferredLocale: "en",
      },
      organization: {
        _id: "org_live_1",
        name: "Test Co",
        countryCode: "EG",
        defaultCurrency: "EGP",
        defaultLocale: "en",
        timezone: "Africa/Cairo",
        weekStartsOn: 6,
        planCode: "founding_package",
        planLimits: {
          maxBusinesses: 2,
          maxMembers: 10,
          reportsPerMonth: 60,
          aiMessagesPerMonth: 1500,
        },
      },
      role: "owner",
      permissions: ["*"],
      organizations: [],
      businesses: [
        {
          _id: "biz_live_1",
          organizationId: "org_live_1",
          name: "Test Store",
          niche: "ecommerce",
          country: "EG",
          baseCurrency: "EGP",
          locale: "en",
          stage: "growth",
          bottleneck: "high_return_rate",
          channelsUsed: ["acquisition"],
          profileVersion: 1,
        },
      ],
      activeBusinessId: "biz_live_1",
    });

    vi.spyOn(chatApi, "createConversation").mockResolvedValue({
      _id: "conv_live_1",
      businessId: "biz_live_1",
      title: "Optimize ad budget",
      locale: "en",
      status: "active",
      lastMessageAt: new Date().toISOString(),
    });
    vi.spyOn(chatApi, "sendMessage").mockResolvedValue({
      userMessage: {
        _id: "msg_u1",
        conversationId: "conv_live_1",
        role: "user",
        content: "Optimize ad budget",
        status: "completed",
        createdAt: new Date().toISOString(),
      },
      assistantMessage: {
        _id: "msg_a1",
        conversationId: "conv_live_1",
        role: "assistant",
        content: "Optimal allocation verified.",
        status: "completed",
        trust: {
          state: "verified",
          verifiedNumbers: 3,
          unverifiedNumbers: 0,
          passed: true,
        },
        usage: { model: "openai/gpt-oss-120b", latencyMs: 420 },
        createdAt: new Date().toISOString(),
      },
    });

    wrap(<StudioChatPage />);

    expect(screen.getByText(/Decide & grow with Rita/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Optimize ad budget/i }));

    await waitFor(
      () => {
        expect(screen.getByText(/3 verified/i)).toBeInTheDocument();
      },
      { timeout: 8000 },
    );

    const activeId = useStreamStore.getState().activeConversationId!;
    const msgsBefore = useStreamStore.getState().messagesByConversation[activeId] ?? [];
    expect(msgsBefore.filter((m) => m.role === "user")).toHaveLength(1);
    expect(msgsBefore.filter((m) => m.role === "assistant")).toHaveLength(1);

    // Simulate a failed assistant message and call retryLastFailed
    await act(async () => {
      useStreamStore.setState((s) => ({
        messagesByConversation: {
          ...s.messagesByConversation,
          [activeId]: [
            msgsBefore[0]!,
            { ...msgsBefore[1]!, status: "failed", content: "" },
          ],
        },
      }));
      await useStreamStore.getState().retryLastFailed("biz_live_1", "en");
    });
    const msgsAfter = useStreamStore.getState().messagesByConversation[activeId] ?? [];
    expect(msgsAfter.filter((m) => m.role === "user")).toHaveLength(1);
    expect(msgsAfter.filter((m) => m.role === "assistant")).toHaveLength(1);
    expect(msgsAfter[1]?.status).toBe("completed");
  }, 15_000);
});

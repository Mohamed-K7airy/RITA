import type { SupportedLocale } from "@/api/contracts";

export type FeedbackArea =
  | "chat"
  | "profile"
  | "simulator"
  | "plan"
  | "reports"
  | "tracking";

export interface BetaFeedbackEntry {
  id: string;
  area: FeedbackArea;
  rating: number;
  comment: string;
  locale: SupportedLocale;
  submitted_at: string;
}

const FEEDBACK_STORAGE_KEY = "rita.beta.feedback.v1";

export async function submitBetaFeedback(
  entry: Omit<BetaFeedbackEntry, "id" | "submitted_at">,
): Promise<BetaFeedbackEntry> {
  await new Promise((resolve) => window.setTimeout(resolve, 180));
  const saved: BetaFeedbackEntry = {
    ...entry,
    id: `fb_${Date.now().toString(36)}`,
    submitted_at: new Date().toISOString(),
  };

  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(FEEDBACK_STORAGE_KEY);
      const existing = raw ? (JSON.parse(raw) as BetaFeedbackEntry[]) : [];
      const next = [saved, ...(Array.isArray(existing) ? existing : [])].slice(
        0,
        25,
      );
      window.localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }

  return saved;
}

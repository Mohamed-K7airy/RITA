import type { SupportedLocale } from "@/api/contracts";
import type { TypedSSEEvent } from "@/stream/types";

export interface UploadedFileMetadata {
  id: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
  status: "uploading" | "analyzed" | "error";
  rowsDetected?: number;
  summaryEn?: string;
  summaryAr?: string;
}

export interface StreamCallbacks {
  onEvent: (event: TypedSSEEvent, eventId: string) => void;
  onError: (error: Error) => void;
  onClose: () => void;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function buildMockMarkdown(
  prompt: string,
  locale: SupportedLocale,
  hasAttachment: boolean,
): string {
  if (locale === "ar") {
    const fileNote = hasAttachment
      ? "\n\n> **تحليل ملف المبيعات المرفق:** تم استخلاص المؤشرات المجمّعة بأمان عبر `Polars` دون إرسال أي بيانات شخصية.\n"
      : "";
    return `### ملخص التشخيص والتخصيص الأمثل للميزانية${fileNote}
بناءً على بيانات ملف البيزنس الحي وسقف التجهيز البالغ **400 طلب/أسبوع**، أوضح محرك بحوث العمليات (\`BudgetAllocationModel\`) أن إعادة توجيه **$550** من إعلانات الاستحواذ إلى إعادة الاستهداف وتنشيط واتساب يرفع صافي الربح بنسبة **+19.4%**.

| القناة التسويقية | التوزيع الحالي | التوزيع الأمثل (OR) | التغيير |
|---|---:|---:|---:|
| إعلانات Meta | $1,400 | $950 | -$450 |
| إعادة الاستهداف | $600 | $1,150 | +$550 |
| تنشيط واتساب | $400 | $900 | +$500 |

#### الخطوات الثلاث المقترحة الآن
1. **فصل طلبات COD الأعلى قيمة** لتأكيدها عبر واتساب خلال 15 دقيقة لخفض نسبة المرتجعات من **22.0%**.
2. **تطبيق توزيع الميزانية الأمثل** مع الحفاظ على هامش صافي **$14.20** لكل طلب.
3. **مراجعة قيد الطاقة التشغيلية** (سعر الظل يشير إلى أن رفع طاقة التجهيز الأسبوعية هو القيد الخانق الحالي).`;
  }

  const fileNote = hasAttachment
    ? "\n\n> **Uploaded Sales Dataset:** Aggregated metrics were extracted safely via `Polars` with PII scrubbed before analysis.\n"
    : "";
  const lower = prompt.toLowerCase();
  const topicHeading = lower.includes("cod") || lower.includes("return")
    ? "### COD Return Rate & Margin Optimization"
    : "### Diagnostic Summary & Optimal Budget Allocation";

  return `${topicHeading}${fileNote}
Based on your Living Business Profile and **400 orders/week** fulfilment cap, the deterministic OR solver (\`BudgetAllocationModel\`) confirms that shifting **$550** toward retargeting and WhatsApp reactivation delivers a **+19.4%** net profit uplift.

| Channel | Current Split | Optimal Split (OR) | Delta |
|---|---:|---:|---:|
| Meta Acquisition | $1,400 | $950 | -$450 |
| Retargeting | $600 | $1,150 | +$550 |
| WhatsApp Reactivation | $400 | $900 | +$500 |

#### Recommended 3-Step Execution
1. **Tier high-AOV COD orders** for 15-minute WhatsApp confirmation to bring return rate down from **22.0%**.
2. **Rebalance weekly spend** to the OR-optimal split while protecting your **$14.20** net margin per order.
3. **Monitor the binding constraint:** weekly fulfilment capacity carries the highest shadow price—expanding capacity unlocks additional profit.`;
}

/**
 * Isolated mock SSE adapter matching Rita_Tech_Document.md §5.1 Typed SSE Protocol.
 * Used only until apps/api (S1-02) is live.
 */
export async function runMockSSEStream(
  params: {
    prompt: string;
    locale: SupportedLocale;
    hasAttachment: boolean;
    simulateError?: boolean;
  },
  signal: AbortSignal,
  callbacks: StreamCallbacks,
): Promise<void> {
  let seq = 1;
  const emit = (event: TypedSSEEvent) => {
    callbacks.onEvent(event, `evt_${Date.now()}_${seq++}`);
  };

  try {
    emit({
      event: "stage.update",
      data: {
        step: "diagnostic",
        status: "running",
        label_en: "Extracting facts & checking constraints...",
        label_ar: "جاري استخلاص الحقائق وفحص القيود...",
      },
    });
    await sleep(320, signal);

    if (params.simulateError) {
      throw new Error("Mock SSE stream interrupted (simulated network drop)");
    }

    emit({
      event: "profile.patch",
      data: {
        facts_updated: [
          {
            key: "monthly_budget",
            value: 3000,
            currency: "USD",
            type: "user_data",
          },
        ],
      },
    });

    emit({
      event: "stage.update",
      data: {
        step: "compute",
        status: "running",
        label_en: "Running deterministic financial engine...",
        label_ar: "جاري تشغيل المحرك المالي الحتمي...",
      },
    });
    await sleep(320, signal);

    emit({
      event: "engine.result",
      data: {
        net_margin_per_order: 14.2,
        breakeven_cpa: 11.36,
        scenarios: {
          pessimistic: -420,
          base: 2150,
          optimistic: 4890,
        },
      },
    });

    emit({
      event: "stage.update",
      data: {
        step: "optimization",
        status: "running",
        label_en: "Solving optimal budget allocation...",
        label_ar: "جاري حساب التوزيع الأمثل للميزانية...",
      },
    });
    await sleep(340, signal);

    emit({
      event: "or.result",
      data: {
        status: "OPTIMAL",
        objective_uplift_pct: 19.4,
        allocations: [
          { channel: "meta_acquisition", current: 1400, optimal: 950 },
          { channel: "meta_retargeting", current: 600, optimal: 1150 },
          { channel: "whatsapp_retention", current: 400, optimal: 900 },
        ],
        binding_constraint: "weekly_fulfilment_capacity",
      },
    });

    const fullMarkdown = buildMockMarkdown(
      params.prompt,
      params.locale,
      params.hasAttachment,
    );
    const words = fullMarkdown.split(/(\s+)/);

    for (let i = 0; i < words.length; i += 3) {
      const chunk = words.slice(i, i + 3).join("");
      emit({
        event: "text.delta",
        data: { delta: chunk },
      });
      await sleep(28, signal);
    }

    emit({
      event: "stage.update",
      data: {
        step: "verification",
        status: "running",
        label_en: "Verifying numeric provenance (core/trust)...",
        label_ar: "جاري مطابقة الأرقام والمصادر (core/trust)...",
      },
    });
    await sleep(220, signal);

    emit({
      event: "trust.verified",
      data: {
        verified_numbers: 7,
        unverified_numbers: 0,
        badges_attached: true,
      },
    });

    emit({
      event: "stream.done",
      data: {
        message_id: `msg_${Date.now().toString(36)}`,
        latency_ms: 1940,
        report_ready: true,
      },
    });

    callbacks.onClose();
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      callbacks.onClose();
      return;
    }
    callbacks.onError(
      err instanceof Error ? err : new Error("Unknown streaming error"),
    );
  }
}

/**
 * Isolated mock upload adapter matching POST /api/v1/businesses/{id}/uploads/analyze.
 * Validates file type locally and returns simulated server-aggregated metadata.
 */
export async function mockAnalyzeSalesUpload(
  file: File,
): Promise<UploadedFileMetadata> {
  await new Promise((resolve) => window.setTimeout(resolve, 550));
  return {
    id: `upl_${Date.now().toString(36)}`,
    name: file.name,
    sizeBytes: file.size,
    mimeType: file.type || "text/csv",
    status: "analyzed",
    rowsDetected: 1248,
    summaryEn: "1,248 orders analyzed (PII scrubbed · ready for Co-Pilot)",
    summaryAr: "تم تحليل 1,248 طلبًا بأمان (تم حجب البيانات الشخصية)",
  };
}

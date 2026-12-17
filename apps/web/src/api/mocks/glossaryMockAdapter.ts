import type { GlossaryTerm } from "@/api/contracts";

/**
 * Isolated bilingual business & financial glossary dataset (S1-08 / content/glossary/).
 */
export const MOCK_GLOSSARY_TERMS: readonly GlossaryTerm[] = [
  {
    id: "roas",
    acronym: "ROAS",
    category: "marketing",
    term: {
      en: "Return on Ad Spend",
      ar: "العائد على الإنفاق الإعلاني",
    },
    definition: {
      en: "Gross revenue generated for every dollar spent on paid advertising. Compare against Break-even ROAS to confirm true profitability.",
      ar: "إجمالي الإيرادات المحققة مقابل كل وحدة نقدية تُنفق على الإعلانات المدفوعة. يجب مقارنته بـ ROAS التعادل للتأكد من الربحية الفعلية.",
    },
    example: {
      en: "Spending $1,000 on Meta Ads that generates $3,400 in delivered revenue equals 3.4x ROAS.",
      ar: "إنفاق $1,000 على إعلانات Meta وتحقيق $3,400 من الطلبات المُسلّمة يعني عائد ROAS يساوي 3.4x.",
    },
  },
  {
    id: "cac",
    acronym: "CAC",
    category: "marketing",
    term: {
      en: "Customer Acquisition Cost",
      ar: "تكلفة اكتساب العميل",
    },
    definition: {
      en: "Total marketing and sales spend required to acquire one paying customer, including ad spend and campaign creative costs.",
      ar: "إجمالي تكلفة التسويق والمبيعات اللازمة لاكتساب عميل واحد فعلي، شاملة الإنفاق الإعلاني وتكاليف الحملات.",
    },
    example: {
      en: "If $980 in ad spend acquires 100 delivered orders from new buyers, your CAC is $9.80.",
      ar: "إذا حقق إنفاق $980 عدد 100 عميل جديد، فإن تكلفة اكتساب العميل CAC تساوي $9.80.",
    },
  },
  {
    id: "aov",
    acronym: "AOV",
    category: "finance",
    term: {
      en: "Average Order Value",
      ar: "متوسط قيمة الطلب",
    },
    definition: {
      en: "Average revenue earned per completed customer order. Raising AOV via bundles spreads fixed shipping and ad costs across higher revenue.",
      ar: "متوسط الإيراد المحقق لكل طلب مكتمل. رفع متوسط قيمة الطلب عبر الباقات يوزع تكلفة الشحن والإعلان على عائد أكبر.",
    },
    example: {
      en: "48,500 in revenue across 1,043 orders gives an AOV of $46.50.",
      ar: "تحقيق إيرادات $48,500 من 1,043 طلبًا يعني أن متوسط قيمة الطلب AOV هو $46.50.",
    },
  },
  {
    id: "cod",
    acronym: "COD",
    category: "operations",
    term: {
      en: "Cash on Delivery (and Return Rate)",
      ar: "الدفع عند الاستلام ونسبة المرتجعات",
    },
    definition: {
      en: "Payment method where buyers pay the courier upon parcel delivery. High COD return rates create double shipping losses and delayed cashflow.",
      ar: "طريقة دفع يسدد فيها العميل المبلغ لشركة الشحن عند الاستلام. ارتفاع نسبة مرتجعات COD يسبب خسائر شحن مزدوجة ويؤخر السيولة.",
    },
    example: {
      en: "A 22% COD return rate means 22 out of every 100 dispatched parcels return unpaid.",
      ar: "نسبة مرتجعات COD البالغة 22% تعني عودة 22 طردًا من كل 100 شحنة دون تحصيل.",
    },
  },
  {
    id: "roi",
    acronym: "ROI",
    category: "finance",
    term: {
      en: "Return on Investment",
      ar: "العائد على الاستثمار",
    },
    definition: {
      en: "Net profit gained relative to the total cost invested in an initiative, campaign, or operational upgrade.",
      ar: "صافي الربح المحقق مقارنة بإجمالي التكلفة المستثمرة في حملة أو مشروع أو تحسين تشغيلي.",
    },
    example: {
      en: "Investing $2,000 in automation that saves $5,000 in net operating costs yields +150% ROI.",
      ar: "استثمار $2,000 في تحسين تشغيلي يحقق وفرًا صافيًا بقيمة $5,000 يعطي عائد استثمار ROI قدره +150%.",
    },
  },
  {
    id: "net_profit",
    acronym: "Net Profit",
    category: "finance",
    term: {
      en: "Net Profit (Bottom Line)",
      ar: "صافي الربح",
    },
    definition: {
      en: "Actual profit remaining after deducting COGS, shipping, COD fees, return losses, ad spend, and fixed operating expenses.",
      ar: "الربح الفعلي المتبقي بعد خصم تكلفة البضاعة، الشحن، رسوم التحصيل، خسائر المرتجعات، الإعلانات، والمصروفات التشغيلية الثابتة.",
    },
    example: {
      en: "A healthy Net Margin per order ($14.20) ensures growth campaigns generate real cash rather than vanity revenue.",
      ar: "الحفاظ على صافي هامش $14.20 لكل طلب يضمن أن النمو يحقق سيولة حقيقية وليس مجرد مبيعات ورقية.",
    },
  },
  {
    id: "gross_margin",
    acronym: "Gross Margin",
    category: "finance",
    term: {
      en: "Gross Profit Margin",
      ar: "هامش الربح الإجمالي",
    },
    definition: {
      en: "Percentage of revenue retained after direct product cost (COGS) and direct fulfilment costs, before fixed overhead and marketing.",
      ar: "نسبة الإيرادات المتبقية بعد خصم التكلفة المباشرة للمنتج والتغليف، قبل خصم المصروفات الثابتة والتسويق.",
    },
    example: {
      en: "Selling a $50 item with $20 direct COGS gives a 60% gross margin.",
      ar: "بيع منتج بسعر $50 وتكلفة مباشرة $20 يعني هامش ربح إجمالي قدره 60%.",
    },
  },
  {
    id: "breakeven",
    acronym: "Break-even",
    category: "finance",
    term: {
      en: "Break-even Point",
      ar: "نقطة التعادل",
    },
    definition: {
      en: "The minimum sales volume, CPA, or ROAS where total revenue equals total costs—resulting in zero profit and zero loss.",
      ar: "الحد الأدنى لحجم المبيعات أو تكلفة الاكتساب أو العائد الإعلاني الذي تتساوى عنده الإيرادات مع التكاليف (صفر ربح وصفر خسارة).",
    },
    example: {
      en: "With a $11.36 break-even CPA, any campaign acquiring orders above $11.36 loses money per order.",
      ar: "عندما تكون تكلفة الاكتساب التعادلية $11.36، فإن أي حملة تتجاوز هذا الرقم تحقق خسارة على كل طلب.",
    },
  },
  {
    id: "shadow_price",
    acronym: "Shadow Price",
    category: "operations",
    term: {
      en: "Shadow Price (OR Dual Value)",
      ar: "سعر الظل (القيمة الثنائية للقيد)",
    },
    definition: {
      en: "Exact extra net profit gained by relaxing a binding operational constraint (such as weekly fulfilment capacity or cash ceiling) by one unit.",
      ar: "الزيادة الدقيقة في صافي الربح الناتجة عن رفع قيد تشغيلي خانق (مثل طاقة التجهيز الأسبوعية أو سقف السيولة) بمقدار وحدة واحدة.",
    },
    example: {
      en: "If packing capacity has a high shadow price, adding 50 weekly packing slots increases profit more than adding ad spend.",
      ar: "عندما يكون لطاقة التغليف سعر ظل مرتفع، فإن رفع الطاقة بمقدار 50 طلبًا أسبوعيًا يرفع الربح أكثر من زيادة ميزانية الإعلانات.",
    },
  },
];

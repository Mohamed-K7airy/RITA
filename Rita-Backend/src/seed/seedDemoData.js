import path from "path";
import { fileURLToPath } from "url";
import bcrypt from "bcrypt";
import env from "../config/env.js";
import User from "../models/modelUser.js";
import Organization from "../models/modelOrganization.js";
import Membership from "../models/modelMembership.js";
import Invitation from "../models/modelInvitation.js";
import Business from "../models/modelBusiness.js";
import Fact from "../models/modelFact.js";
import Product from "../models/modelProduct.js";
import MarketingChannel from "../models/modelMarketingChannel.js";
import CostItem from "../models/modelCostItem.js";
import Computation from "../models/modelComputation.js";
import Conversation from "../models/modelConversation.js";
import Message from "../models/modelMessage.js";
import ActionPlan from "../models/modelActionPlan.js";
import CheckIn from "../models/modelCheckIn.js";
import DecisionLog from "../models/modelDecisionLog.js";
import MarketSignal from "../models/modelMarketSignal.js";
import Subscription from "../models/modelSubscription.js";
import Payment from "../models/modelPayment.js";
import Notification from "../models/modelNotification.js";
import ActivityLog from "../models/modelActivityLog.js";
import { syncPlaybooksFromDir } from "../services/playbookService.js";
import * as factService from "../services/factService.js";
import * as computeService from "../services/computeService.js";
import * as conversationService from "../services/conversationService.js";
import { computeSaturationIndex } from "../core/research/saturationScorer.js";
import { toDecimal128 } from "../utils/money.js";
import { generateRandomToken, sha256 } from "../utils/hash.js";
import { getWeekStart } from "../utils/timezone.js";
import { ORG_ROLES, PLATFORM_ROLES } from "../utils/userRoles.js";
import { ACTIONS } from "../utils/logActivity.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLAYBOOKS_DIR = path.resolve(__dirname, "../../content/playbooks");

export const DEMO_PASSWORD = "Password123!";

const ensureUser = async ({
  email,
  fullName,
  preferredLocale = "en",
  platformRole = PLATFORM_ROLES.USER,
  passwordHash,
}) => {
  let user = await User.findOne({ email });
  if (!user) {
    user = await User.create({
      email,
      fullName,
      passwordHash,
      preferredLocale,
      platformRole,
      status: "active",
    });
  }
  return user;
};

const ensureOrganization = async ({
  slug,
  name,
  ownerId,
  countryCode,
  defaultCurrency,
  defaultLocale,
  timezone,
  weekStartsOn,
  planLimits,
}) => {
  let org = await Organization.findOne({ slug });
  if (!org) {
    org = await Organization.create({
      slug,
      name,
      ownerId,
      countryCode,
      defaultCurrency,
      defaultLocale,
      timezone,
      weekStartsOn,
      status: "active",
      planLimits,
    });
  }
  return org;
};

const ensureMembership = async ({ organizationId, userId, role, invitedBy = null }) => {
  let membership = await Membership.forTenant(organizationId).findOne({ userId });
  if (!membership) {
    membership = await Membership.forTenant(organizationId).create({
      userId,
      role,
      status: "active",
      invitedBy,
    });
  }
  return membership;
};

/**
 * Idempotent demo data seeder for local exploration and testing.
 * Safe to run multiple times without creating duplicate records.
 */
export const seedDemoData = async () => {
  const summary = {
    playbooksSynced: 0,
    organizations: [],
    demoPassword: DEMO_PASSWORD,
    accounts: [],
  };

  // 1) Sync Playbooks YAML -> playbooks collection
  const pbRes = await syncPlaybooksFromDir(PLAYBOOKS_DIR);
  summary.playbooksSynced = pbRes.upserted;

  // 2) Create Demo Users (all roles + 2nd tenant owner for isolation testing)
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, env.BCRYPT_ROUNDS);

  const [
    nileOwner,
    nileAdmin,
    nileAnalyst,
    nileViewer,
    platformReviewer,
    platformAdmin,
    oasisOwner,
  ] = await Promise.all([
    ensureUser({
      email: "owner@rita.demo",
      fullName: "Karim Mansour",
      preferredLocale: "ar",
      passwordHash,
    }),
    ensureUser({
      email: "admin@rita.demo",
      fullName: "Salma El-Sayed",
      preferredLocale: "en",
      passwordHash,
    }),
    ensureUser({
      email: "analyst@rita.demo",
      fullName: "Omar Tarek",
      preferredLocale: "ar",
      passwordHash,
    }),
    ensureUser({
      email: "viewer@rita.demo",
      fullName: "Hana Nabil",
      preferredLocale: "en",
      passwordHash,
    }),
    ensureUser({
      email: "reviewer@rita.demo",
      fullName: "Mina Quality Reviewer",
      preferredLocale: "en",
      platformRole: PLATFORM_ROLES.REVIEWER,
      passwordHash,
    }),
    ensureUser({
      email: "platform.admin@rita.demo",
      fullName: "Rita Platform Admin",
      preferredLocale: "en",
      platformRole: PLATFORM_ROLES.PLATFORM_ADMIN,
      passwordHash,
    }),
    ensureUser({
      email: "owner@oasis.demo",
      fullName: "Fahad Al-Harbi",
      preferredLocale: "ar",
      passwordHash,
    }),
  ]);

  summary.accounts = [
    { email: nileOwner.email, role: "owner (Nile Apparel)" },
    { email: nileAdmin.email, role: "admin (Nile Apparel)" },
    { email: nileAnalyst.email, role: "analyst (Nile Apparel)" },
    { email: nileViewer.email, role: "viewer (Nile Apparel)" },
    { email: platformReviewer.email, role: "platform: reviewer" },
    { email: platformAdmin.email, role: "platform: platform_admin" },
    { email: oasisOwner.email, role: "owner (Oasis Pharmacy — 2nd Tenant)" },
  ];

  // 3) Create 2 Organizations + Memberships
  const nileOrg = await ensureOrganization({
    slug: "nile-apparel",
    name: "Nile Apparel Co.",
    ownerId: nileOwner._id,
    countryCode: "EG",
    defaultCurrency: "EGP",
    defaultLocale: "ar",
    timezone: "Africa/Cairo",
    weekStartsOn: 6, // Saturday
    planLimits: {
      maxBusinesses: 2,
      maxMembers: 10,
      reportsPerMonth: 60,
      aiMessagesPerMonth: 1500,
    },
  });

  const oasisOrg = await ensureOrganization({
    slug: "oasis-pharmacy",
    name: "Oasis Pharmacy Group",
    ownerId: oasisOwner._id,
    countryCode: "SA",
    defaultCurrency: "SAR",
    defaultLocale: "ar",
    timezone: "Asia/Riyadh",
    weekStartsOn: 0, // Sunday
    planLimits: {
      maxBusinesses: 1,
      maxMembers: 5,
      reportsPerMonth: 30,
      aiMessagesPerMonth: 500,
    },
  });

  await Promise.all([
    ensureMembership({
      organizationId: nileOrg._id,
      userId: nileOwner._id,
      role: ORG_ROLES.OWNER,
    }),
    ensureMembership({
      organizationId: nileOrg._id,
      userId: nileAdmin._id,
      role: ORG_ROLES.ADMIN,
      invitedBy: nileOwner._id,
    }),
    ensureMembership({
      organizationId: nileOrg._id,
      userId: nileAnalyst._id,
      role: ORG_ROLES.ANALYST,
      invitedBy: nileOwner._id,
    }),
    ensureMembership({
      organizationId: nileOrg._id,
      userId: nileViewer._id,
      role: ORG_ROLES.VIEWER,
      invitedBy: nileAdmin._id,
    }),
    ensureMembership({
      organizationId: oasisOrg._id,
      userId: oasisOwner._id,
      role: ORG_ROLES.OWNER,
    }),
  ]);

  summary.organizations.push(
    { id: String(nileOrg._id), name: nileOrg.name, slug: nileOrg.slug },
    { id: String(oasisOrg._id), name: oasisOrg.name, slug: oasisOrg.slug },
  );

  // 4) Pending Invitation in Nile Apparel
  const pendingInviteEmail = "new.analyst@rita.demo";
  const inviteExists = await Invitation.forTenant(nileOrg._id).exists({
    email: pendingInviteEmail,
    isPending: true,
  });
  if (!inviteExists) {
    await Invitation.forTenant(nileOrg._id).create({
      email: pendingInviteEmail,
      role: ORG_ROLES.ANALYST,
      tokenHash: sha256(generateRandomToken(32)),
      invitedBy: nileOwner._id,
      status: "pending",
      isPending: true,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });
  }

  // 5) Businesses (one in each tenant)
  let nileBiz = await Business.forTenant(nileOrg._id).findOne({
    name: "Nile Apparel Storefront",
    isDeleted: false,
  });
  if (!nileBiz) {
    nileBiz = await Business.forTenant(nileOrg._id).create({
      name: "Nile Apparel Storefront",
      niche: "ecommerce",
      country: "EG",
      baseCurrency: "EGP",
      locale: "ar",
      stage: "growth",
      bottleneck: "high_return_rate",
      channelsUsed: ["acquisition", "retargeting", "whatsapp_reactivation"],
    });
  }

  let oasisBiz = await Business.forTenant(oasisOrg._id).findOne({
    name: "Oasis Care Pharmacy",
    isDeleted: false,
  });
  if (!oasisBiz) {
    oasisBiz = await Business.forTenant(oasisOrg._id).create({
      name: "Oasis Care Pharmacy",
      niche: "pharmacy",
      country: "SA",
      baseCurrency: "SAR",
      locale: "ar",
      stage: "scaling",
      bottleneck: "inventory_stockout",
      channelsUsed: ["search", "whatsapp_reactivation"],
    });
  }

  // 6) Versioned Facts for Nile Apparel (including v1 -> v2 history on avg_order_value)
  const existingFactsCount = await Fact.forTenant(nileOrg._id).countDocuments({
    businessId: nileBiz._id,
  });
  if (existingFactsCount === 0) {
    await factService.upsertFacts({
      organizationId: nileOrg._id,
      businessId: nileBiz._id,
      createdBy: nileOwner._id,
      facts: [
        {
          key: "avg_order_value",
          valueNumber: "450.00",
          unit: "currency",
          currency: "EGP",
          provenanceType: "user_data",
          sourceRef: "Initial onboarding questionnaire",
          confidence: 0.9,
        },
        {
          key: "return_rate",
          valueNumber: "0.22",
          unit: "ratio",
          provenanceType: "estimated",
          sourceRef: "Owner initial COD estimate",
          confidence: 0.65,
        },
        {
          key: "shipping_cost_per_order",
          valueNumber: "55.00",
          unit: "currency",
          currency: "EGP",
          provenanceType: "user_data",
          sourceRef: "Courier rate card Q1",
          confidence: 1,
        },
        {
          key: "monthly_ad_budget",
          valueNumber: "25000.00",
          unit: "currency",
          currency: "EGP",
          provenanceType: "user_data",
          sourceRef: "Marketing budget plan",
          confidence: 1,
        },
        {
          key: "available_working_capital",
          valueNumber: "180000.00",
          unit: "currency",
          currency: "EGP",
          provenanceType: "user_data",
          sourceRef: "Cash balance review",
          confidence: 0.95,
        },
        {
          key: "monthly_fixed_costs",
          valueNumber: "65000.00",
          unit: "currency",
          currency: "EGP",
          provenanceType: "user_data",
          sourceRef: "Rent & payroll schedule",
          confidence: 1,
        },
      ],
    });

    // Create v2 for avg_order_value so /facts/avg_order_value/history shows version history
    await factService.upsertFacts({
      organizationId: nileOrg._id,
      businessId: nileBiz._id,
      createdBy: nileAnalyst._id,
      facts: [
        {
          key: "avg_order_value",
          valueNumber: "520.00",
          unit: "currency",
          currency: "EGP",
          provenanceType: "user_data",
          sourceRef: "Verified from last 30 days Shopify export",
          confidence: 1,
        },
      ],
    });
  }

  // 7) Products with Embedded Inventory & Supplier
  const demoProducts = [
    {
      sku: "TEE-EG-001",
      name: { en: "Cotton Oversized Tee", ar: "تيشيرت قطن أوفر سايز" },
      category: "Tops",
      price: "420.00",
      unitCost: "145.00",
      currency: "EGP",
      expectedReturnRate: "0.15",
      inventory: {
        onHand: 210,
        reorderPoint: 50,
        supplierMoq: 80,
        leadTimeDays: 7,
      },
      supplier: { name: "Delta Cotton Mills", paymentTermsDays: 30 },
    },
    {
      sku: "HOD-EG-002",
      name: { en: "Heavyweight Winter Hoodie", ar: "هودي شتوي تقيل" },
      category: "Outerwear",
      price: "780.00",
      unitCost: "290.00",
      currency: "EGP",
      expectedReturnRate: "0.24",
      inventory: {
        onHand: 65,
        reorderPoint: 30,
        supplierMoq: 50,
        leadTimeDays: 12,
      },
      supplier: { name: "Alexandria Knitwear", paymentTermsDays: 15 },
    },
    {
      sku: "JOG-EG-003",
      name: { en: "Relaxed Fleece Joggers", ar: "بنطلون سويت بانتس ميلتون" },
      category: "Bottoms",
      price: "560.00",
      unitCost: "210.00",
      currency: "EGP",
      expectedReturnRate: "0.18",
      inventory: {
        onHand: 130,
        reorderPoint: 40,
        supplierMoq: 60,
        leadTimeDays: 9,
      },
      supplier: { name: "Delta Cotton Mills", paymentTermsDays: 30 },
    },
  ];

  for (const prod of demoProducts) {
    const exists = await Product.forTenant(nileOrg._id).exists({
      businessId: nileBiz._id,
      sku: prod.sku,
      isDeleted: false,
    });
    if (!exists) {
      await Product.forTenant(nileOrg._id).create({
        businessId: nileBiz._id,
        sku: prod.sku,
        name: prod.name,
        category: prod.category,
        price: toDecimal128(prod.price),
        unitCost: toDecimal128(prod.unitCost),
        currency: prod.currency,
        expectedReturnRate: toDecimal128(prod.expectedReturnRate),
        inventory: prod.inventory,
        supplier: prod.supplier,
      });
    }
  }

  // 8) Marketing Channels with Concave Response Curves
  const demoChannels = [
    {
      key: "meta_retargeting",
      label: { en: "Meta Retargeting", ar: "إعادة استهداف ميتا" },
      type: "retargeting",
      currentSpend: "7000.00",
      minSpend: "3000.00",
      maxSpend: "14000.00",
      responseCurve: {
        model: "piecewise_linear_concave",
        fittedFrom: "estimated",
        version: 1,
        segments: [
          { upTo: toDecimal128("8000.00"), marginalReturn: toDecimal128("4.4") },
          { upTo: toDecimal128("14000.00"), marginalReturn: toDecimal128("2.9") },
        ],
      },
    },
    {
      key: "meta_acquisition",
      label: { en: "Meta Cold Acquisition", ar: "استحواذ ميتا البارد" },
      type: "acquisition",
      currentSpend: "15000.00",
      minSpend: "5000.00",
      maxSpend: "20000.00",
      responseCurve: {
        model: "piecewise_linear_concave",
        fittedFrom: "estimated",
        version: 1,
        segments: [
          { upTo: toDecimal128("10000.00"), marginalReturn: toDecimal128("2.8") },
          { upTo: toDecimal128("20000.00"), marginalReturn: toDecimal128("1.5") },
        ],
      },
    },
    {
      key: "whatsapp_reactivation",
      label: { en: "WhatsApp VIP Reactivation", ar: "إعادة تفعيل العملاء عبر واتساب" },
      type: "whatsapp_reactivation",
      currentSpend: "3000.00",
      minSpend: "1000.00",
      maxSpend: "6000.00",
      responseCurve: {
        model: "piecewise_linear_concave",
        fittedFrom: "estimated",
        version: 1,
        segments: [
          { upTo: toDecimal128("4000.00"), marginalReturn: toDecimal128("5.1") },
          { upTo: toDecimal128("6000.00"), marginalReturn: toDecimal128("3.2") },
        ],
      },
    },
  ];

  const channelMap = new Map();
  for (const ch of demoChannels) {
    let doc = await MarketingChannel.forTenant(nileOrg._id).findOne({
      businessId: nileBiz._id,
      key: ch.key,
    });
    if (!doc) {
      doc = await MarketingChannel.forTenant(nileOrg._id).create({
        businessId: nileBiz._id,
        key: ch.key,
        label: ch.label,
        type: ch.type,
        currentSpend: toDecimal128(ch.currentSpend),
        minSpend: toDecimal128(ch.minSpend),
        maxSpend: toDecimal128(ch.maxSpend),
        responseCurve: ch.responseCurve,
      });
    }
    channelMap.set(ch.key, doc);
  }

  // 9) Cost Items
  const existingCosts = await CostItem.forTenant(nileOrg._id).countDocuments({
    businessId: nileBiz._id,
  });
  if (existingCosts === 0) {
    const startOfYear = new Date("2026-01-01T00:00:00Z");
    await CostItem.forTenant(nileOrg._id).create([
      {
        businessId: nileBiz._id,
        name: "Warehouse & Studio Rent",
        category: "fixed",
        amount: toDecimal128("25000.00"),
        currency: "EGP",
        period: "monthly",
        provenanceType: "user_data",
        effectiveFrom: startOfYear,
      },
      {
        businessId: nileBiz._id,
        name: "Operations & Support Payroll",
        category: "payroll",
        amount: toDecimal128("40000.00"),
        currency: "EGP",
        period: "monthly",
        provenanceType: "user_data",
        effectiveFrom: startOfYear,
      },
      {
        businessId: nileBiz._id,
        name: "Meta Retargeting Monthly Spend",
        category: "advertising",
        amount: toDecimal128("7000.00"),
        currency: "EGP",
        period: "monthly",
        channelId: channelMap.get("meta_retargeting")._id,
        provenanceType: "user_data",
        effectiveFrom: startOfYear,
      },
    ]);
  }

  // 10) Financial Engine Computation (creates real computed Facts atomically)
  const { computation } = await computeService.runEngineComputation({
    organizationId: nileOrg._id,
    businessId: nileBiz._id,
    model: "unit_economics_scenarios",
    inputs: {
      avgOrderValue: "520.00",
      cogsPerOrder: "195.00",
      shippingCostPerOrder: "55.00",
      returnShippingCostPerOrder: "55.00",
      returnRate: "0.22",
      paymentFeeRate: "0.02",
      cac: "48.00",
      monthlyOrders: "950",
      monthlyFixedCosts: "65000.00",
      currency: "EGP",
    },
    useCache: true,
    persistDerivedFacts: true,
    userId: nileOwner._id,
  });

  // 11) Active 3-Step Action Plan + Weekly Check-in + Decision Log
  let activePlan = await ActionPlan.forTenant(nileOrg._id).findOne({
    businessId: nileBiz._id,
    isActive: true,
  });
  if (!activePlan) {
    activePlan = await ActionPlan.forTenant(nileOrg._id).create({
      businessId: nileBiz._id,
      version: 1,
      status: "active",
      isActive: true,
      sourceComputationIds: [computation._id],
      createdBy: nileOwner._id,
      steps: [
        {
          stepId: "step-cod-wa",
          order: 1,
          title: {
            en: "Enable WhatsApp COD Confirmation",
            ar: "تفعيل تأكيد طلبات الدفع عند الاستلام عبر واتساب",
          },
          description: {
            en: "Confirm first-time COD orders above 450 EGP before courier pickup.",
            ar: "تأكيد طلبات الدفع عند الاستلام للعملاء الجدد فوق 450 جنيه قبل الشحن.",
          },
          playbookId: "cod-whatsapp-confirmation",
          playbookVersion: 1,
          successMetricKey: "return_rate",
          baselineValue: toDecimal128("0.22"),
          targetValue: toDecimal128("0.14"),
          status: "in_progress",
          startedAt: new Date(),
        },
        {
          stepId: "step-budget-shift",
          order: 2,
          title: {
            en: "Shift 25% of Cold Meta Spend to Retargeting & WhatsApp",
            ar: "نقل 25% من ميزانية الاستحواذ البارد إلى إعادة الاستهداف وواتساب",
          },
          description: {
            en: "Reallocate spend toward higher marginal return channels.",
            ar: "إعادة توجيه الإنفاق نحو القنوات ذات العائد الحدي الأعلى.",
          },
          playbookId: "meta-retargeting-budget-shift",
          playbookVersion: 1,
          successMetricKey: "monthly_net_profit",
          baselineValue: toDecimal128(computation.output.base.monthlyNetProfit),
          targetValue: toDecimal128("95000.00"),
          status: "todo",
        },
        {
          stepId: "step-moq-guard",
          order: 3,
          title: {
            en: "Review Hoodie Reorder MOQ Against Working Capital",
            ar: "مراجعة الحد الأدنى لطلب الهودي مقارنة برأس المال العامل",
          },
          description: {
            en: "Split replenishment batches to avoid tying up cash in slower sizes.",
            ar: "تقسيم دفعات التوريد لتجنب تجميد السيولة في المقاسات بطيئة الحركة.",
          },
          playbookId: "inventory-moq-cashflow-guard",
          playbookVersion: 1,
          successMetricKey: "available_working_capital",
          baselineValue: toDecimal128("180000.00"),
          targetValue: toDecimal128("200000.00"),
          status: "todo",
        },
      ],
    });
  }

  const weekStart = getWeekStart(
    new Date(),
    nileOrg.timezone,
    nileOrg.weekStartsOn,
  );
  const checkInExists = await CheckIn.forTenant(nileOrg._id).exists({
    businessId: nileBiz._id,
    weekStart,
  });
  if (!checkInExists) {
    await CheckIn.forTenant(nileOrg._id).create({
      businessId: nileBiz._id,
      planId: activePlan._id,
      weekStart,
      reportedMetrics: [
        {
          factKey: "return_rate",
          actual: toDecimal128("0.19"),
          expected: toDecimal128("0.18"),
        },
        {
          factKey: "avg_order_value",
          actual: toDecimal128("525.00"),
          expected: toDecimal128("520.00"),
        },
      ],
      stepUpdates: [{ stepId: "step-cod-wa", status: "in_progress" }],
      notes: "WhatsApp confirmation reduced first-week Cairo rejections by 3%.",
      submittedBy: nileAnalyst._id,
    });
  }

  const decExists = await DecisionLog.forTenant(nileOrg._id).exists({
    businessId: nileBiz._id,
  });
  if (!decExists) {
    await DecisionLog.forTenant(nileOrg._id).create({
      businessId: nileBiz._id,
      title: "Cap Cold Meta Spend & Require COD Confirmation",
      decision:
        "Reduce Meta cold acquisition by 4,000 EGP/month and require WhatsApp confirmation for COD orders > 450 EGP.",
      rationale:
        "Unit economics simulation shows reducing return rate from 22% to 14% adds significant net profit without extra ad spend.",
      linkedComputationId: computation._id,
      tags: ["cod", "unit_economics", "ad_spend"],
      madeBy: nileOwner._id,
      decidedAt: new Date(),
    });
  }

  // 12) Grounded AI Conversation + Verified Turn
  const convExists = await Conversation.forTenant(nileOrg._id).exists({
    businessId: nileBiz._id,
  });
  if (!convExists) {
    const conv = await conversationService.createConversation({
      organizationId: nileOrg._id,
      businessId: nileBiz._id,
      userId: nileOwner._id,
      title: "تحليل هامش الربح والمرتجعات — الربع الحالي",
      locale: "ar",
    });

    await conversationService.sendMessage({
      organizationId: nileOrg._id,
      business: nileBiz,
      conversationId: conv._id,
      user: { id: String(nileOwner._id), fullName: nileOwner.fullName },
      content: "حلّل متوسط قيمة الطلب ونسبة المرتجعات الحالية واقترح أول خطوة.",
      clientMessageId: "seed-msg-001",
    });
  }

  // 13) Market Signal (manual research per Q4)
  const signalExists = await MarketSignal.forTenant(nileOrg._id).exists({
    businessId: nileBiz._id,
  });
  if (!signalExists) {
    const competitors = [
      { name: "Cairo Streetwear Lab", rating: 4.5, reviewCount: 310, priceLevel: 2 },
      { name: "Urban Cotton EG", rating: 4.3, reviewCount: 185, priceLevel: 2 },
      { name: "Maadi Basics Studio", rating: 4.6, reviewCount: 140, priceLevel: 3 },
    ];
    await MarketSignal.forTenant(nileOrg._id).create({
      businessId: nileBiz._id,
      source: "manual",
      query: "streetwear ecommerce cairo",
      competitors,
      trendSeries: { season: "Winter/Spring 2026", demandNote: "Strong hoodie & cotton tee demand" },
      saturationIndex: toDecimal128(computeSaturationIndex({ competitors })),
      fetchedAt: new Date(),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });
  }

  // 14) Subscription + Manual Payment for Nile Apparel
  let sub = await Subscription.forTenant(nileOrg._id).findOne({
    planCode: "weekly_followup",
    isLive: true,
  });
  if (!sub) {
    const now = new Date();
    sub = await Subscription.forTenant(nileOrg._id).create({
      planCode: "weekly_followup",
      status: "active",
      isLive: true,
      amount: toDecimal128("79.00"),
      currency: "USD",
      interval: "monthly",
      currentPeriodStart: now,
      currentPeriodEnd: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
      provider: "manual",
      providerSubscriptionId: "MAN-SEED-SUB-001",
      entitlements: nileOrg.planLimits,
    });
  }

  const payExists = await Payment.unscoped("seed_check_payment").exists({
    provider: "manual",
    providerEventId: "manual:SEED-PAY-001",
  });
  if (!payExists) {
    await Payment.forTenant(nileOrg._id).create({
      subscriptionId: sub._id,
      amount: toDecimal128("79.00"),
      currency: "USD",
      status: "paid",
      provider: "manual",
      providerPaymentId: "SEED-PAY-001",
      providerEventId: "manual:SEED-PAY-001",
      paidAt: new Date(),
      metadata: { seeded: true },
    });
  }

  // 15) Sample Notification & Activity Log
  const notifExists = await Notification.unscoped("seed_check_notif").exists({
    userId: nileOwner._id,
    organizationId: nileOrg._id,
  });
  if (!notifExists) {
    await Notification.create({
      userId: nileOwner._id,
      organizationId: nileOrg._id,
      scope: "org",
      type: "plan_updated",
      titleKey: "notifications.plan_updated.title",
      bodyKey: "notifications.plan_updated.body",
      params: { businessName: nileBiz.name, version: activePlan.version },
      link: { kind: "ActionPlan", id: String(activePlan._id) },
    });
  }

  const logExists = await ActivityLog.forTenant(nileOrg._id).exists({
    action: ACTIONS.BUSINESS_CREATE,
  });
  if (!logExists) {
    await ActivityLog.create({
      organizationId: nileOrg._id,
      actorId: nileOwner._id,
      actorType: "system",
      action: ACTIONS.BUSINESS_CREATE,
      resource: { kind: "Business", id: String(nileBiz._id) },
      changes: { after: { name: nileBiz.name, seeded: true } },
      outcome: "success",
    });
  }

  summary.counts = {
    users: await User.countDocuments({}),
    organizations: await Organization.countDocuments({}),
    businesses: await Business.unscoped("seed_summary").countDocuments({}),
    facts: await Fact.unscoped("seed_summary").countDocuments({}),
    products: await Product.unscoped("seed_summary").countDocuments({}),
    channels: await MarketingChannel.unscoped("seed_summary").countDocuments({}),
    costItems: await CostItem.unscoped("seed_summary").countDocuments({}),
    computations: await Computation.unscoped("seed_summary").countDocuments({}),
    conversations: await Conversation.unscoped("seed_summary").countDocuments({}),
    messages: await Message.unscoped("seed_summary").countDocuments({}),
    actionPlans: await ActionPlan.unscoped("seed_summary").countDocuments({}),
    checkIns: await CheckIn.unscoped("seed_summary").countDocuments({}),
    decisionLogs: await DecisionLog.unscoped("seed_summary").countDocuments({}),
    marketSignals: await MarketSignal.unscoped("seed_summary").countDocuments({}),
    subscriptions: await Subscription.unscoped("seed_summary").countDocuments({}),
    payments: await Payment.unscoped("seed_summary").countDocuments({}),
  };

  return summary;
};

export default seedDemoData;

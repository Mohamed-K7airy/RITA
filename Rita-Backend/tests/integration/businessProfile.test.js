import path from "path";
import { fileURLToPath } from "url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import { syncPlaybooksFromDir } from "../../src/services/playbookService.js";
import {
  clearDatabase,
  startTestDb,
  stopTestDb,
} from "../setup/mongoSetup.js";
import { csrfHeaders, registerAgent } from "../setup/httpHelper.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLAYBOOKS_DIR = path.resolve(__dirname, "../../content/playbooks");

describe("Phase 3: Business Profile, Facts, Catalog, Channels, Costs & Playbooks", () => {
  beforeAll(async () => {
    await startTestDb();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  it("enforces maxBusinesses limit, owner-only business.delete (Q2), and soft delete recovery", async () => {
    const owner = await registerAgent({ email: "biz-owner@rita.test" });
    const admin = await registerAgent({ email: "biz-admin@rita.test" });

    // Invite and accept admin
    const inv = await request(app)
      .post("/api/v1/invitations")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ email: "biz-admin@rita.test", role: "admin" });

    await request(app)
      .post("/api/v1/invitations/accept")
      .set(csrfHeaders)
      .set("Cookie", admin.cookies)
      .send({ token: inv.body.data.inviteToken });

    // Admin can create first business
    const create1 = await request(app)
      .post("/api/v1/businesses")
      .set(csrfHeaders)
      .set("Cookie", admin.cookies)
      .send({
        name: "Cairo Fashion Co",
        niche: "ecommerce",
        baseCurrency: "EGP",
        locale: "ar",
        stage: "growth",
        bottleneck: "high_return_rate",
      });
    expect(create1.status).toBe(201);
    const bizId = create1.body.data._id;

    // 2nd business exceeds default planLimits.maxBusinesses (1) -> 409
    const create2 = await request(app)
      .post("/api/v1/businesses")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ name: "Second Store", niche: "retail" });
    expect(create2.status).toBe(409);

    // Admin CANNOT delete business (owner-only per Q2) -> 403
    const adminDelete = await request(app)
      .delete(`/api/v1/businesses/${bizId}`)
      .set(csrfHeaders)
      .set("Cookie", admin.cookies);
    expect(adminDelete.status).toBe(403);

    // Owner CAN soft-delete business -> 200
    const ownerDelete = await request(app)
      .delete(`/api/v1/businesses/${bizId}`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies);
    expect(ownerDelete.status).toBe(200);

    // Soft-deleted business returns 404
    const getDeleted = await request(app)
      .get(`/api/v1/businesses/${bizId}`)
      .set("Cookie", owner.cookies);
    expect(getDeleted.status).toBe(404);

    // Creating a new business now succeeds because active count is 0
    const createAfterDelete = await request(app)
      .post("/api/v1/businesses")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ name: "New Store", niche: "ecommerce" });
    expect(createAfterDelete.status).toBe(201);
  });

  it("manages immutable versioned facts with provenance constraints and profileVersion bump", async () => {
    const owner = await registerAgent({ email: "facts@rita.test" });

    const bizRes = await request(app)
      .post("/api/v1/businesses")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ name: "Facts Store", niche: "ecommerce", baseCurrency: "EGP" });
    const bizId = bizRes.body.data._id;

    // Reject estimated fact with confidence > 0.7
    const badEstimate = await request(app)
      .post(`/api/v1/businesses/${bizId}/facts`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        facts: [
          {
            key: "return_rate",
            valueNumber: "0.22",
            unit: "ratio",
            provenanceType: "estimated",
            sourceRef: "Initial guess",
            confidence: 0.9,
          },
        ],
      });
    expect(badEstimate.status).toBe(400);

    // Reject sourced fact missing sourceUrl
    const badSourced = await request(app)
      .post(`/api/v1/businesses/${bizId}/facts`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        facts: [
          {
            key: "market_benchmark_ctr",
            valueNumber: "0.025",
            unit: "ratio",
            provenanceType: "sourced",
            sourceRef: "Industry report",
            confidence: 0.85,
          },
        ],
      });
    expect(badSourced.status).toBe(400);

    // Upsert batch v1
    const v1 = await request(app)
      .post(`/api/v1/businesses/${bizId}/facts`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        facts: [
          {
            key: "avg_order_value",
            valueNumber: "450.50",
            unit: "currency",
            currency: "EGP",
            provenanceType: "user_data",
            sourceRef: "Owner onboarding",
            confidence: 0.95,
          },
          {
            key: "return_rate",
            valueNumber: "0.18",
            unit: "ratio",
            provenanceType: "estimated",
            sourceRef: "Owner estimate",
            confidence: 0.6,
          },
        ],
      });
    expect(v1.status).toBe(201);
    expect(v1.body.data.profileVersion).toBe(1);
    expect(v1.body.data.facts[0].valueNumber).toBe("450.50");

    // Supersede avg_order_value with v2
    const v2 = await request(app)
      .post(`/api/v1/businesses/${bizId}/facts`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        facts: [
          {
            key: "avg_order_value",
            valueNumber: "520.00",
            unit: "currency",
            currency: "EGP",
            provenanceType: "user_data",
            sourceRef: "Updated from Shopify export",
            confidence: 1,
          },
        ],
      });
    expect(v2.status).toBe(201);
    expect(v2.body.data.profileVersion).toBe(2);
    expect(v2.body.data.facts[0].version).toBe(2);

    // History returns [v2, v1] with v1.supersededBy === v2._id
    const history = await request(app)
      .get(`/api/v1/businesses/${bizId}/facts/avg_order_value/history`)
      .set("Cookie", owner.cookies);
    expect(history.status).toBe(200);
    expect(history.body.data.versions).toHaveLength(2);
    expect(history.body.data.versions[0].version).toBe(2);
    expect(history.body.data.versions[0].isCurrent).toBe(true);
    expect(history.body.data.versions[1].version).toBe(1);
    expect(history.body.data.versions[1].isCurrent).toBe(false);
    expect(history.body.data.versions[1].supersededBy).toBe(
      history.body.data.versions[0]._id,
    );

    // Filter assumptionsOnly=true returns only estimated facts
    const assumptions = await request(app)
      .get(`/api/v1/businesses/${bizId}/facts?assumptionsOnly=true`)
      .set("Cookie", owner.cookies);
    expect(assumptions.status).toBe(200);
    expect(assumptions.body.data.facts).toHaveLength(1);
    expect(assumptions.body.data.facts[0].key).toBe("return_rate");
  });

  it("handles products, marketing channels, cost items, and playbook recommendations", async () => {
    const owner = await registerAgent({ email: "catalog@rita.test" });

    const bizRes = await request(app)
      .post("/api/v1/businesses")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        name: "Catalog Store",
        niche: "ecommerce",
        baseCurrency: "EGP",
        stage: "growth",
        bottleneck: "high_cac",
        channelsUsed: ["acquisition", "retargeting"],
      });
    const bizId = bizRes.body.data._id;

    // Create product with embedded inventory & supplier
    const prodRes = await request(app)
      .post(`/api/v1/businesses/${bizId}/products`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        sku: "tee-001",
        name: { en: "Cotton Tee", ar: "تيشيرت قطن" },
        price: "349.95",
        unitCost: "120.50",
        currency: "EGP",
        expectedReturnRate: "0.12",
        inventory: { onHand: 150, reorderPoint: 30, supplierMoq: 50, leadTimeDays: 7 },
        supplier: { name: "Delta Textiles", paymentTermsDays: 30 },
      });
    expect(prodRes.status).toBe(201);
    expect(prodRes.body.data.sku).toBe("TEE-001");
    expect(prodRes.body.data.price).toBe("349.95");
    expect(prodRes.body.data.inventory.supplierMoq).toBe(50);

    // Search Arabic name safely via regex
    const searchAr = await request(app)
      .get(
        `/api/v1/businesses/${bizId}/products?search=${encodeURIComponent("قطن")}`,
      )
      .set("Cookie", owner.cookies);
    expect(searchAr.status).toBe(200);
    expect(searchAr.body.data.products).toHaveLength(1);

    // Soft-delete product and verify SKU can be reused
    const delProd = await request(app)
      .delete(`/api/v1/businesses/${bizId}/products/${prodRes.body.data._id}`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies);
    expect(delProd.status).toBe(200);

    const reuseSku = await request(app)
      .post(`/api/v1/businesses/${bizId}/products`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        sku: "TEE-001",
        name: { en: "Cotton Tee v2" },
        price: "399.00",
        unitCost: "130.00",
        currency: "EGP",
      });
    expect(reuseSku.status).toBe(201);

    // Reject non-concave responseCurve (marginalReturn increasing!)
    const nonConcave = await request(app)
      .post(`/api/v1/businesses/${bizId}/channels`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        key: "meta_ads",
        label: { en: "Meta Ads" },
        type: "acquisition",
        currentSpend: "5000",
        responseCurve: {
          model: "piecewise_linear_concave",
          segments: [
            { upTo: "3000", marginalReturn: "2.0" },
            { upTo: "8000", marginalReturn: "3.5" },
          ],
        },
      });
    expect(nonConcave.status).toBe(400);

    // Create valid concave marketing channel
    const channelRes = await request(app)
      .post(`/api/v1/businesses/${bizId}/channels`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        key: "meta_retargeting",
        label: { en: "Meta Retargeting", ar: "إعادة استهداف ميتا" },
        type: "retargeting",
        currentSpend: "4000.00",
        minSpend: "1000.00",
        maxSpend: "15000.00",
        responseCurve: {
          model: "piecewise_linear_concave",
          segments: [
            { upTo: "5000", marginalReturn: "4.2" },
            { upTo: "15000", marginalReturn: "2.5" },
          ],
        },
      });
    expect(channelRes.status).toBe(201);
    expect(channelRes.body.data.currentSpend).toBe("4000.00");

    // Link advertising cost item to the channel
    const costRes = await request(app)
      .post(`/api/v1/businesses/${bizId}/cost-items`)
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({
        name: "Meta Retargeting Monthly Budget",
        category: "advertising",
        amount: "4000.00",
        currency: "EGP",
        period: "monthly",
        channelId: channelRes.body.data._id,
        effectiveFrom: "2026-01-01T00:00:00Z",
      });
    expect(costRes.status).toBe(201);
    expect(costRes.body.data.channelId).toBe(channelRes.body.data._id);

    // Sync playbooks & fetch recommendations for business
    const syncRes = await syncPlaybooksFromDir(PLAYBOOKS_DIR);
    expect(syncRes.upserted).toBeGreaterThanOrEqual(3);

    const pbList = await request(app)
      .get("/api/v1/playbooks")
      .set("Cookie", owner.cookies);
    expect(pbList.status).toBe(200);
    expect(pbList.body.data.playbooks.length).toBeGreaterThanOrEqual(3);

    const rec = await request(app)
      .get(`/api/v1/businesses/${bizId}/playbooks/recommended`)
      .set("Cookie", owner.cookies);
    expect(rec.status).toBe(200);
    expect(rec.body.data[0].playbook.playbookId).toBe(
      "meta-retargeting-budget-shift",
    );
  });
});

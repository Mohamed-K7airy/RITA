import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import Organization from "../../src/models/modelOrganization.js";
import Business from "../../src/models/modelBusiness.js";
import Fact from "../../src/models/modelFact.js";
import Product from "../../src/models/modelProduct.js";
import MarketingChannel from "../../src/models/modelMarketingChannel.js";
import CostItem from "../../src/models/modelCostItem.js";
import {
  clearDatabase,
  startTestDb,
  stopTestDb,
} from "../setup/mongoSetup.js";
import { csrfHeaders, registerAgent } from "../setup/httpHelper.js";

describe("Phase 3 Tenant & Cross-Business Isolation Tests", () => {
  beforeAll(async () => {
    await startTestDb();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  it("blocks unscoped queries across all Phase 3 tenant-scoped models", async () => {
    await expect(Business.find({})).rejects.toThrow(/TenantScopeViolation/);
    await expect(Fact.find({})).rejects.toThrow(/TenantScopeViolation/);
    await expect(Product.find({})).rejects.toThrow(/TenantScopeViolation/);
    await expect(MarketingChannel.find({})).rejects.toThrow(
      /TenantScopeViolation/,
    );
    await expect(CostItem.find({})).rejects.toThrow(/TenantScopeViolation/);
  });

  it("returns 404 for cross-tenant access and blocks cross-tenant/cross-business channelId references (R-02)", async () => {
    const orgA = await registerAgent({
      email: "p3-a@rita.test",
      organizationName: "Org A",
    });
    const orgB = await registerAgent({
      email: "p3-b@rita.test",
      organizationName: "Org B",
    });

    // Allow 2 businesses in Org A to also test cross-business isolation
    await Organization.updateOne(
      { _id: orgA.organization._id },
      { $set: { "planLimits.maxBusinesses": 2 } },
    );

    const bizA1 = (
      await request(app)
        .post("/api/v1/businesses")
        .set(csrfHeaders)
        .set("Cookie", orgA.cookies)
        .send({ name: "OrgA Biz 1", niche: "ecommerce" })
    ).body.data;

    const bizA2 = (
      await request(app)
        .post("/api/v1/businesses")
        .set(csrfHeaders)
        .set("Cookie", orgA.cookies)
        .send({ name: "OrgA Biz 2", niche: "retail" })
    ).body.data;

    const bizB = (
      await request(app)
        .post("/api/v1/businesses")
        .set(csrfHeaders)
        .set("Cookie", orgB.cookies)
        .send({ name: "OrgB Biz", niche: "ecommerce" })
    ).body.data;

    // Create channel & product inside Org B
    const channelB = (
      await request(app)
        .post(`/api/v1/businesses/${bizB._id}/channels`)
        .set(csrfHeaders)
        .set("Cookie", orgB.cookies)
        .send({
          key: "meta_b",
          label: { en: "Meta B" },
          type: "acquisition",
          currentSpend: "1000",
        })
    ).body.data;

    const productB = (
      await request(app)
        .post(`/api/v1/businesses/${bizB._id}/products`)
        .set(csrfHeaders)
        .set("Cookie", orgB.cookies)
        .send({
          sku: "SKU-B",
          name: { en: "Secret B" },
          price: "100",
          unitCost: "40",
          currency: "USD",
        })
    ).body.data;

    // Create channel inside OrgA Biz 2
    const channelA2 = (
      await request(app)
        .post(`/api/v1/businesses/${bizA2._id}/channels`)
        .set(csrfHeaders)
        .set("Cookie", orgA.cookies)
        .send({
          key: "meta_a2",
          label: { en: "Meta A2" },
          type: "acquisition",
          currentSpend: "500",
        })
    ).body.data;

    // Org A trying to read/update/delete Org B's business -> 404
    expect(
      (
        await request(app)
          .get(`/api/v1/businesses/${bizB._id}`)
          .set("Cookie", orgA.cookies)
      ).status,
    ).toBe(404);

    expect(
      (
        await request(app)
          .get(`/api/v1/businesses/${bizB._id}/products/${productB._id}`)
          .set("Cookie", orgA.cookies)
      ).status,
    ).toBe(404);

    // Org A trying to link Org B's channelId inside Org A's cost item -> 404 (R-02)
    const crossTenantRef = await request(app)
      .post(`/api/v1/businesses/${bizA1._id}/cost-items`)
      .set(csrfHeaders)
      .set("Cookie", orgA.cookies)
      .send({
        name: "Cross-tenant channel link",
        category: "advertising",
        amount: "200",
        currency: "USD",
        period: "monthly",
        channelId: channelB._id,
        effectiveFrom: "2026-01-01T00:00:00Z",
      });
    expect(crossTenantRef.status).toBe(404);

    // Org A Biz 1 trying to link Org A Biz 2's channelId -> 404 (cross-business isolation!)
    const crossBusinessRef = await request(app)
      .post(`/api/v1/businesses/${bizA1._id}/cost-items`)
      .set(csrfHeaders)
      .set("Cookie", orgA.cookies)
      .send({
        name: "Cross-business channel link",
        category: "advertising",
        amount: "200",
        currency: "USD",
        period: "monthly",
        channelId: channelA2._id,
        effectiveFrom: "2026-01-01T00:00:00Z",
      });
    expect(crossBusinessRef.status).toBe(404);
  });
});

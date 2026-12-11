import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedDemoData } from "../../src/seed/seedDemoData.js";
import {
  clearDatabase,
  startTestDb,
  stopTestDb,
} from "../setup/mongoSetup.js";

describe("Demo Seed Idempotency & Data Integrity Test", () => {
  beforeAll(async () => {
    await startTestDb();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  it("populates all demo collections cleanly and is 100% idempotent on second run", async () => {
    const run1 = await seedDemoData();

    expect(run1.playbooksSynced).toBeGreaterThanOrEqual(3);
    expect(run1.counts.users).toBe(7);
    expect(run1.counts.organizations).toBe(2);
    expect(run1.counts.businesses).toBe(2);
    expect(run1.counts.facts).toBeGreaterThanOrEqual(10);
    expect(run1.counts.products).toBe(3);
    expect(run1.counts.channels).toBe(3);
    expect(run1.counts.costItems).toBe(3);
    expect(run1.counts.computations).toBe(1);
    expect(run1.counts.conversations).toBe(1);
    expect(run1.counts.messages).toBe(2);
    expect(run1.counts.actionPlans).toBe(1);
    expect(run1.counts.checkIns).toBe(1);
    expect(run1.counts.decisionLogs).toBe(1);
    expect(run1.counts.marketSignals).toBe(1);
    expect(run1.counts.subscriptions).toBe(1);
    expect(run1.counts.payments).toBe(1);

    // Running seed a second time must not duplicate any records
    const run2 = await seedDemoData();
    expect(run2.counts).toEqual(run1.counts);
  });
});

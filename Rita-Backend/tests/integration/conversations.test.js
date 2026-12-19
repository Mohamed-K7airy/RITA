import http from "http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { io as ioClient } from "socket.io-client";
import request from "supertest";
import app from "../../src/app.js";
import Organization from "../../src/models/modelOrganization.js";
import { closeSocket, initSocket } from "../../src/sockets/index.js";
import {
  clearDatabase,
  startTestDb,
  stopTestDb,
} from "../setup/mongoSetup.js";
import {
  ALLOWED_ORIGIN,
  csrfHeaders,
  registerAgent,
} from "../setup/httpHelper.js";

const connectSocket = (url, cookies) =>
  new Promise((resolve, reject) => {
    const client = ioClient(url, {
      transports: ["websocket"],
      extraHeaders: { Cookie: cookies, Origin: ALLOWED_ORIGIN },
      reconnection: false,
      timeout: 5000,
    });
    client.on("connect", () => resolve(client));
    client.on("connect_error", (err) => {
      client.close();
      reject(err);
    });
  });

describe("Phase 6 Integration Tests: Grounded AI Chat, Idempotency, Quota, RBAC & Socket Streaming", () => {
  let server;
  let baseUrl;

  beforeAll(async () => {
    await startTestDb();
    server = http.createServer(app);
    initSocket(server);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  afterAll(async () => {
    await closeSocket();
    await new Promise((resolve) => server.close(resolve));
    await stopTestDb();
  });

  it("grounds assistant responses in business facts, streams over tenant-isolated sockets, and enforces clientMessageId idempotency", async () => {
    const orgA = await registerAgent({ email: "chat-a@rita.test" });
    const orgB = await registerAgent({ email: "chat-b@rita.test" });

    const bizA = (
      await request(app)
        .post("/api/v1/businesses")
        .set(csrfHeaders)
        .set("Cookie", orgA.cookies)
        .send({ name: "Chat Store", niche: "ecommerce", baseCurrency: "EGP" })
    ).body.data;

    // Seed verified business fact
    await request(app)
      .post(`/api/v1/businesses/${bizA._id}/facts`)
      .set(csrfHeaders)
      .set("Cookie", orgA.cookies)
      .send({
        facts: [
          {
            key: "avg_order_value",
            valueNumber: "450.50",
            unit: "currency",
            currency: "EGP",
            provenanceType: "user_data",
            sourceRef: "Onboarding",
            confidence: 1,
          },
        ],
      });

    // Create conversation
    const convRes = await request(app)
      .post(`/api/v1/businesses/${bizA._id}/conversations`)
      .set(csrfHeaders)
      .set("Cookie", orgA.cookies)
      .send({ title: "Margin Review", locale: "en" });
    expect(convRes.status).toBe(201);
    const convId = convRes.body.data._id;

    // Connect Org A and Org B sockets
    const sockA = await connectSocket(baseUrl, orgA.cookies);
    const sockB = await connectSocket(baseUrl, orgB.cookies);

    const joinA = await new Promise((resolve) =>
      sockA.emit("conversation:join", convId, resolve),
    );
    expect(joinA.ok).toBe(true);

    // Org B attempting to join Org A's conversation room -> DENIED
    const joinB = await new Promise((resolve) =>
      sockB.emit("conversation:join", convId, resolve),
    );
    expect(joinB.ok).toBe(false);

    const eventsA = [];
    const eventsB = [];
    sockA.on("chat:stream.start", (e) => eventsA.push({ type: "start", e }));
    sockA.on("chat:stream.chunk", (e) => eventsA.push({ type: "chunk", e }));
    sockA.on("chat:stream.done", (e) => eventsA.push({ type: "done", e }));
    sockB.on("chat:stream.chunk", (e) => eventsB.push(e));

    // Send user message containing PII (raw preserved in DB per A-15, filtered before LLM)
    const msgRes = await request(app)
      .post(`/api/v1/businesses/${bizA._id}/conversations/${convId}/messages`)
      .set(csrfHeaders)
      .set("Cookie", orgA.cookies)
      .send({
        content: "Analyze my AOV. My email is founder@secret.eg",
        clientMessageId: "client-msg-uuid-1",
      });

    expect(msgRes.status).toBe(201);
    expect(msgRes.body.data.duplicate).toBe(false);
    expect(msgRes.body.data.piiDetected).toBe(true);
    expect(msgRes.body.data.userMessage.content).toContain("founder@secret.eg");
    expect(msgRes.body.data.assistantMessage.trust.state).toBe("verified");
    expect(msgRes.body.data.assistantMessage.bindings.length).toBeGreaterThan(0);

    // Org A socket received stream lifecycle; Org B received nothing
    expect(eventsA.some((x) => x.type === "start")).toBe(true);
    expect(eventsA.some((x) => x.type === "chunk")).toBe(true);
    expect(eventsA.some((x) => x.type === "done")).toBe(true);
    expect(eventsB).toHaveLength(0);

    // Re-sending same clientMessageId -> 200 duplicate without generating new turn
    const dupRes = await request(app)
      .post(`/api/v1/businesses/${bizA._id}/conversations/${convId}/messages`)
      .set(csrfHeaders)
      .set("Cookie", orgA.cookies)
      .send({
        content: "Analyze my AOV. My email is founder@secret.eg",
        clientMessageId: "client-msg-uuid-1",
      });
    expect(dupRes.status).toBe(200);
    expect(dupRes.body.data.duplicate).toBe(true);
    expect(dupRes.body.data.assistantMessage._id).toBe(
      msgRes.body.data.assistantMessage._id,
    );

    // Org B attempting HTTP read of Org A's conversation -> 404
    const crossHttp = await request(app)
      .get(`/api/v1/businesses/${bizA._id}/conversations/${convId}`)
      .set("Cookie", orgB.cookies);
    expect(crossHttp.status).toBe(404);

    sockA.close();
    sockB.close();
  });

  it("enforces viewer read-only, analyst own-delete RBAC (Q2), and monthly AI quota (R-24)", async () => {
    const owner = await registerAgent({ email: "chat-owner@rita.test" });
    const analyst = await registerAgent({ email: "chat-analyst@rita.test" });
    const viewer = await registerAgent({ email: "chat-viewer@rita.test" });

    // Invite analyst and viewer
    const invA = await request(app)
      .post("/api/v1/invitations")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ email: "chat-analyst@rita.test", role: "analyst" });
    await request(app)
      .post("/api/v1/invitations/accept")
      .set(csrfHeaders)
      .set("Cookie", analyst.cookies)
      .send({ token: invA.body.data.inviteToken });

    const invV = await request(app)
      .post("/api/v1/invitations")
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ email: "chat-viewer@rita.test", role: "viewer" });
    await request(app)
      .post("/api/v1/invitations/accept")
      .set(csrfHeaders)
      .set("Cookie", viewer.cookies)
      .send({ token: invV.body.data.inviteToken });

    const biz = (
      await request(app)
        .post("/api/v1/businesses")
        .set(csrfHeaders)
        .set("Cookie", owner.cookies)
        .send({ name: "RBAC Chat Biz", niche: "ecommerce" })
    ).body.data;

    // Owner creates conversation
    const ownerConv = (
      await request(app)
        .post(`/api/v1/businesses/${biz._id}/conversations`)
        .set(csrfHeaders)
        .set("Cookie", owner.cookies)
        .send({ title: "Owner Thread" })
    ).body.data;

    // Viewer CAN read conversation (Q2) but CANNOT send or delete
    expect(
      (
        await request(app)
          .get(`/api/v1/businesses/${biz._id}/conversations/${ownerConv._id}`)
          .set("Cookie", viewer.cookies)
      ).status,
    ).toBe(200);

    expect(
      (
        await request(app)
          .post(
            `/api/v1/businesses/${biz._id}/conversations/${ownerConv._id}/messages`,
          )
          .set(csrfHeaders)
          .set("Cookie", viewer.cookies)
          .send({ content: "Viewer message" })
      ).status,
    ).toBe(403);

    // Analyst CANNOT delete Owner's conversation (own rule!) -> 403
    expect(
      (
        await request(app)
          .delete(
            `/api/v1/businesses/${biz._id}/conversations/${ownerConv._id}`,
          )
          .set(csrfHeaders)
          .set("Cookie", analyst.cookies)
      ).status,
    ).toBe(403);

    // Analyst CAN create and delete OWN conversation
    const analystConv = (
      await request(app)
        .post(`/api/v1/businesses/${biz._id}/conversations`)
        .set(csrfHeaders)
        .set("Cookie", analyst.cookies)
        .send({ title: "Analyst Thread" })
    ).body.data;

    expect(
      (
        await request(app)
          .delete(
            `/api/v1/businesses/${biz._id}/conversations/${analystConv._id}`,
          )
          .set(csrfHeaders)
          .set("Cookie", analyst.cookies)
      ).status,
    ).toBe(200);

    // Monthly AI quota enforcement (R-24): set limit to 1
    await Organization.updateOne(
      { _id: owner.organization._id },
      { $set: { "planLimits.aiMessagesPerMonth": 1 } },
    );

    const msg1 = await request(app)
      .post(
        `/api/v1/businesses/${biz._id}/conversations/${ownerConv._id}/messages`,
      )
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ content: "First message within quota" });
    expect(msg1.status).toBe(201);

    const msg2 = await request(app)
      .post(
        `/api/v1/businesses/${biz._id}/conversations/${ownerConv._id}/messages`,
      )
      .set(csrfHeaders)
      .set("Cookie", owner.cookies)
      .send({ content: "Second message exceeds quota" });
    expect(msg2.status).toBe(429);
  });

  it("extracts Arabic facts in chat, runs unit economics automatically, and preserves memory across turns", async () => {
    const org = await registerAgent({ email: "memory-ar@rita.test" });
    const biz = (
      await request(app)
        .post("/api/v1/businesses")
        .set(csrfHeaders)
        .set("Cookie", org.cookies)
        .send({ name: "متجر النيل", niche: "ecommerce", baseCurrency: "EGP" })
    ).body.data;

    const conv = (
      await request(app)
        .post(`/api/v1/businesses/${biz._id}/conversations`)
        .set(csrfHeaders)
        .set("Cookie", org.cookies)
        .send({ title: "تحليل الأرباح", locale: "ar" })
    ).body.data;

    // Turn 1: User gives Egyptian Arabic business numbers in chat
    const turn1 = await request(app)
      .post(`/api/v1/businesses/${biz._id}/conversations/${conv._id}/messages`)
      .set(csrfHeaders)
      .set("Cookie", org.cookies)
      .send({
        content:
          "متوسط الطلب 950 جنيه، تكلفة البضاعة 360 جنيه، الشحن 65 جنيه، نسبة المرتجعات 22%، عدد الطلبات 260، ومصاريف ثابتة 30 ألف جنيه",
      });
    expect(turn1.status).toBe(201);
    expect(turn1.body.data.extractedFacts.length).toBeGreaterThanOrEqual(5);
    expect(turn1.body.data.assistantMessage.trust.state).toBe("verified");

    // Verify facts persisted in Living Business Profile + computed facts auto-created
    const factsRes = await request(app)
      .get(`/api/v1/businesses/${biz._id}/facts?limit=50`)
      .set("Cookie", org.cookies);
    expect(factsRes.status).toBe(200);
    const factKeys = factsRes.body.data.facts.map((f) => f.key);
    expect(factKeys).toContain("avg_order_value");
    expect(factKeys).toContain("cogs_per_order");
    expect(factKeys).toContain("return_rate");
    expect(factKeys).toContain("monthly_orders");
    expect(factKeys).toContain("monthly_fixed_costs");
    expect(factKeys).toContain("monthly_net_profit");

    // Verify deterministic computation was persisted
    const compsRes = await request(app)
      .get(`/api/v1/businesses/${biz._id}/computations?limit=10`)
      .set("Cookie", org.cookies);
    expect(compsRes.status).toBe(200);
    expect(compsRes.body.data.computations.length).toBeGreaterThanOrEqual(1);
    const latestComp = compsRes.body.data.computations[0];
    expect(latestComp.output?.base?.monthlyEffectiveRevenue).toBeDefined();
    expect(latestComp.output?.base?.breakevenCpa).toBeDefined();

    // Turn 2: Follow-up question with no repeated numbers -> remembers conversation context
    const turn2 = await request(app)
      .post(`/api/v1/businesses/${biz._id}/conversations/${conv._id}/messages`)
      .set(csrfHeaders)
      .set("Cookie", org.cookies)
      .send({ content: "بناءً على أرقامي السابقة إيه أهم خطوة أعملها؟" });
    expect(turn2.status).toBe(201);
    expect(turn2.body.data.assistantMessage.trust.state).toBe("verified");
    expect(turn2.body.data.assistantMessage.content).not.toContain("[غير موثق]");
  });
});

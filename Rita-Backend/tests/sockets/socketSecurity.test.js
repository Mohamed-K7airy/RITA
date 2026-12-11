import http from "http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { io as ioClient } from "socket.io-client";
import request from "supertest";
import app from "../../src/app.js";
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

const connectSocket = (url, { cookies = "", origin = ALLOWED_ORIGIN } = {}) =>
  new Promise((resolve, reject) => {
    const extraHeaders = {};
    if (cookies) extraHeaders.Cookie = cookies;
    if (origin) extraHeaders.Origin = origin;

    const client = ioClient(url, {
      transports: ["websocket"],
      extraHeaders,
      reconnection: false,
      timeout: 5000,
    });

    client.on("connect", () => resolve(client));
    client.on("connect_error", (err) => {
      client.close();
      reject(err);
    });
  });

describe("Socket.IO Auth, Origin & Tenant Isolation Tests", () => {
  let server;
  let baseUrl;

  beforeAll(async () => {
    await startTestDb();
    server = http.createServer(app);
    initSocket(server);
    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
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

  it("rejects unauthenticated sockets and disallowed origins (CSWSH protection)", async () => {
    const orgA = await registerAgent({ email: "sock-a@rita.test" });

    // No cookie -> rejected
    await expect(
      connectSocket(baseUrl, { origin: ALLOWED_ORIGIN }),
    ).rejects.toThrow();

    // Disallowed Origin -> rejected even with valid cookie
    await expect(
      connectSocket(baseUrl, {
        cookies: orgA.cookies,
        origin: "https://evil.example.com",
      }),
    ).rejects.toThrow();
  });

  it("allows own org room, denies cross-tenant org room, and disconnects on logout", async () => {
    const orgA = await registerAgent({ email: "sock-own@rita.test" });
    const orgB = await registerAgent({ email: "sock-other@rita.test" });

    const client = await connectSocket(baseUrl, {
      cookies: orgA.cookies,
      origin: ALLOWED_ORIGIN,
    });

    const ownAck = await new Promise((resolve) =>
      client.emit("org:join", orgA.organization._id, resolve),
    );
    expect(ownAck.ok).toBe(true);

    const crossAck = await new Promise((resolve) =>
      client.emit("org:join", orgB.organization._id, resolve),
    );
    expect(crossAck.ok).toBe(false);

    const disconnected = new Promise((resolve) =>
      client.on("disconnect", (reason) => resolve(reason)),
    );

    // Logging out must immediately disconnect active sockets for that session
    const logoutRes = await request(app)
      .post("/api/v1/auth/logout")
      .set(csrfHeaders)
      .set("Cookie", orgA.cookies)
      .send({});
    expect(logoutRes.status).toBe(200);

    const reason = await disconnected;
    expect(reason).toBeTruthy();
    client.close();
  });
});

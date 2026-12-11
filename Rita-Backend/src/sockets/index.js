import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import env from "../config/env.js";
import { isOriginAllowed } from "../config/cors.js";
import { createRedisClient } from "../config/redis.js";
import logger from "../utils/logger.js";
import Conversation from "../models/modelConversation.js";
import socketAuthMiddleware from "./socketAuth.js";
import {
  conversationRoom,
  orgRoom,
  sessionRoom,
  userRoom,
} from "./rooms.js";

let io = null;
let pubClient = null;
let subClient = null;

export const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: (origin, cb) => {
        if (isOriginAllowed(origin)) return cb(null, true);
        return cb(new Error("Origin not allowed"));
      },
      credentials: true,
    },
    // Protect against Cross-Site WebSocket Hijacking (Architecture §5)
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      if (!origin || !isOriginAllowed(origin)) {
        return callback("Origin not allowed", false);
      }
      return callback(null, true);
    },
  });

  if (env.REDIS_URL) {
    pubClient = createRedisClient(env.REDIS_URL);
    subClient = pubClient.duplicate();
    io.adapter(createAdapter(pubClient, subClient));
    logger.info("Socket.IO Redis adapter enabled");
  }

  io.use(socketAuthMiddleware);

  io.on("connection", (socket) => {
    const { userId, sessionId, organizationId } = socket.data;
    socket.join(userRoom(userId));
    socket.join(sessionRoom(sessionId));
    if (organizationId) {
      socket.join(orgRoom(organizationId));
    }

    socket.on("org:join", (requestedOrgId, ack) => {
      if (
        !socket.data.organizationId ||
        String(requestedOrgId) !== String(socket.data.organizationId)
      ) {
        if (typeof ack === "function") {
          ack({ ok: false, error: "Forbidden: cross-tenant room access denied" });
        }
        return;
      }
      socket.join(orgRoom(socket.data.organizationId));
      if (typeof ack === "function") {
        ack({ ok: true, room: orgRoom(socket.data.organizationId) });
      }
    });

    socket.on("conversation:join", async (conversationId, ack) => {
      try {
        if (!socket.data.organizationId || !conversationId) {
          if (typeof ack === "function") {
            ack({ ok: false, error: "Forbidden" });
          }
          return;
        }
        const exists = await Conversation.forTenant(
          socket.data.organizationId,
        ).exists({ _id: conversationId });

        if (!exists) {
          if (typeof ack === "function") {
            ack({ ok: false, error: "Conversation not found" });
          }
          return;
        }
        const room = conversationRoom(
          socket.data.organizationId,
          conversationId,
        );
        socket.join(room);
        if (typeof ack === "function") {
          ack({ ok: true, room });
        }
      } catch {
        if (typeof ack === "function") {
          ack({ ok: false, error: "Invalid conversation id" });
        }
      }
    });

    socket.on("conversation:leave", (conversationId) => {
      if (socket.data.organizationId && conversationId) {
        socket.leave(
          conversationRoom(socket.data.organizationId, conversationId),
        );
      }
    });
  });

  return io;
};

export const getIO = () => io;

export const emitToOrg = (organizationId, event, payload) => {
  if (!io || !organizationId) return;
  io.to(orgRoom(organizationId)).emit(event, payload);
};

export const emitToConversation = (
  organizationId,
  conversationId,
  event,
  payload,
) => {
  if (!io || !organizationId || !conversationId) return;
  io.to(conversationRoom(organizationId, conversationId)).emit(event, payload);
};

export const disconnectSessionSockets = async (sessionId) => {
  if (!io || !sessionId) return;
  io.in(sessionRoom(sessionId)).disconnectSockets(true);
};

export const disconnectUserSockets = async (userId) => {
  if (!io || !userId) return;
  io.in(userRoom(userId)).disconnectSockets(true);
};

export const disconnectUserOrgSockets = async (userId, organizationId) => {
  if (!io || !userId) return;
  const sockets = await io.in(userRoom(userId)).fetchSockets();
  for (const sock of sockets) {
    if (
      !organizationId ||
      String(sock.data?.organizationId) === String(organizationId)
    ) {
      sock.disconnect(true);
    }
  }
};

export const closeSocket = async () => {
  if (io) {
    await new Promise((resolve) => io.close(() => resolve()));
    io = null;
  }
  if (pubClient) {
    await pubClient.quit().catch(() => pubClient.disconnect());
    pubClient = null;
  }
  if (subClient) {
    await subClient.quit().catch(() => subClient.disconnect());
    subClient = null;
  }
};

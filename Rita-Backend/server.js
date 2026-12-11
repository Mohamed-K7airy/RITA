import http from "http";
import env from "./src/config/env.js";
import { connectDB, disconnectDB } from "./src/config/db.js";
import { closeRedis, getRedisClient } from "./src/config/redis.js";
import { closeQueues } from "./src/jobs/queues.js";
import app from "./src/app.js";
import { closeSocket, initSocket } from "./src/sockets/index.js";
import logger from "./src/utils/logger.js";

let httpServer = null;
let shuttingDown = false;

const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Graceful shutdown initiated");

  try {
    await closeSocket();
    await closeQueues();
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await closeRedis();
    await disconnectDB();
    logger.info("Shutdown complete");
    process.exit(0);
  } catch (err) {
    logger.error({ err }, "Error during graceful shutdown");
    process.exit(1);
  }
};

const start = async () => {
  try {
    await connectDB();
    getRedisClient();

    httpServer = http.createServer(app);
    initSocket(httpServer);

    httpServer.listen(env.PORT, () => {
      logger.info({ port: env.PORT, env: env.NODE_ENV }, "Rita Backend started");
    });

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
  } catch (err) {
    logger.fatal({ err }, "Failed to start Rita Backend");
    process.exit(1);
  }
};

start();

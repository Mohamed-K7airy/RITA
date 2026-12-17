import http from "http";
import dotenv from "dotenv";
import { MongoMemoryReplSet } from "mongodb-memory-server";

dotenv.config({ quiet: true });

let replSet = null;
let httpServer = null;

async function main() {
  // Boot an embedded MongoDB Replica Set so multi-document transactions work with zero external setup
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  process.env.MONGO_URL = replSet.getUri();

  // Dynamically import after MONGO_URL is populated so env.js picks it up
  const { default: env } = await import("../src/config/env.js");
  const { connectDB, disconnectDB } = await import("../src/config/db.js");
  const { default: app } = await import("../src/app.js");
  const { initSocket, closeSocket } = await import("../src/sockets/index.js");
  const { seedDemoData } = await import("../src/seed/seedDemoData.js");
  const { default: logger } = await import("../src/utils/logger.js");

  await connectDB();
  const seed = await seedDemoData();
  logger.info(
    {
      accounts: seed.accounts?.length ?? 0,
      playbooksSynced: seed.playbooksSynced,
      llmProvider: env.LLM_PROVIDER,
      llmModel: env.LLM_MODEL,
    },
    "Local MongoDB ReplicaSet seeded & ready",
  );

  httpServer = http.createServer(app);
  initSocket(httpServer);

  httpServer.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, llmProvider: env.LLM_PROVIDER, llmModel: env.LLM_MODEL },
      "Rita Backend (Local Dev + Live LLM) started",
    );
    console.log(`\n✅ Rita Backend listening on http://localhost:${env.PORT}`);
    console.log(`✅ LLM Provider: ${env.LLM_PROVIDER} (${env.LLM_MODEL})`);
    console.log(`✅ Seeded Demo Login: owner@rita.demo / ${seed.demoPassword}\n`);
  });

  const shutdown = async () => {
    try {
      await closeSocket();
      if (httpServer) await new Promise((r) => httpServer.close(r));
      await disconnectDB();
      if (replSet) await replSet.stop();
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Failed to start local Rita Backend:", err);
  process.exit(1);
});

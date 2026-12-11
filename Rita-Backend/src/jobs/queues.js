import { Queue } from "bullmq";
import env from "../config/env.js";
import { createRedisClient } from "../config/redis.js";

export const QUEUE_NAMES = Object.freeze({
  DATASET_ANALYSIS: "dataset-analysis",
  REPORT_RENDER: "report-render",
  MARKET_RESEARCH: "market-research",
  DATA_REQUESTS: "data-requests",
  RETENTION_SWEEPER: "retention-sweeper",
});

const queues = new Map();
let queueConnection = null;

export const isBullMqEnabled = () => Boolean(env.REDIS_URL);

export const getQueue = (name) => {
  if (!isBullMqEnabled()) return null;
  if (!queues.has(name)) {
    if (!queueConnection) {
      queueConnection = createRedisClient(env.REDIS_URL);
    }
    queues.set(name, new Queue(name, { connection: queueConnection }));
  }
  return queues.get(name);
};

export const closeQueues = async () => {
  for (const queue of queues.values()) {
    await queue.close().catch(() => {});
  }
  queues.clear();
  if (queueConnection) {
    await queueConnection.quit().catch(() => queueConnection.disconnect());
    queueConnection = null;
  }
};

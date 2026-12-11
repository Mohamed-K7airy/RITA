import Redis from "ioredis";
import env from "./env.js";
import logger from "../utils/logger.js";

let sharedClient = null;

export const createRedisClient = (url = env.REDIS_URL) => {
  if (!url) return null;

  const client = new Redis(url, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: false,
  });

  client.on("connect", () => {
    logger.info("Redis connected");
  });

  client.on("error", (err) => {
    logger.error({ err }, "Redis client error");
  });

  return client;
};

export const getRedisClient = () => {
  if (!env.REDIS_URL) return null;
  if (!sharedClient) {
    sharedClient = createRedisClient(env.REDIS_URL);
  }
  return sharedClient;
};

export const closeRedis = async () => {
  if (sharedClient) {
    const client = sharedClient;
    sharedClient = null;
    await client.quit().catch(() => client.disconnect());
  }
};

export default getRedisClient;

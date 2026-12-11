import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import env, { isProd } from "./config/env.js";
import corsOptions from "./config/cors.js";
import logger from "./utils/logger.js";
import { send } from "./utils/respond.js";
import requestId from "./middleware/requestId.js";
import sanitize from "./middleware/sanitize.js";
import csrfGuard from "./middleware/csrfGuard.js";
import dbGuard from "./middleware/dbGuard.js";
import { apiLimiter } from "./middleware/rateLimiters.js";
import notFound from "./middleware/notFound.js";
import errorHandler from "./middleware/errorHandler.js";
import apiV1Router from "./routers/index.js";
import controllerBilling from "./controllers/controllerBilling.js";

export const createApp = () => {
  const app = express();

  app.set("trust proxy", env.TRUST_PROXY);
  app.disable("x-powered-by");

  // Request correlation and structured logging
  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.requestId,
      autoLogging: env.NODE_ENV !== "test",
    }),
  );

  // Security headers and strict CORS allow-list
  app.use(
    helmet({
      hsts: isProd()
        ? { maxAge: 31536000, includeSubDomains: true, preload: true }
        : false,
    }),
  );
  app.use((_req, res, next) => {
    res.vary("Origin");
    next();
  });
  app.use(cors(corsOptions));

  // Health probe (available even before DB middleware)
  app.get("/health", (_req, res) => {
    send(res, { status: "ok", env: env.NODE_ENV });
  });

  // Raw-body payment webhooks MUST mount BEFORE express.json() for HMAC verification (Architecture §7)
  app.post(
    "/api/v1/webhooks/payments/:provider",
    dbGuard,
    express.raw({ type: "application/json", limit: "512kb" }),
    controllerBilling.handleWebhook,
  );

  // Parsing and request hardening
  app.use(cookieParser());
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: false, limit: "1mb" }));
  app.use(sanitize);
  app.use(csrfGuard);
  app.use(apiLimiter);

  // Database guard and versioned API routes
  app.use("/api/v1", dbGuard, apiV1Router);

  app.use(notFound);
  app.use(errorHandler);

  return app;
};

const app = createApp();
export default app;

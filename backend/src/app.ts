import express from "express";
import cors from "cors";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env.js";
import { createLoginRateLimiter } from "./middleware/rateLimit.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import { createSlotsRouter } from "./modules/slots/slots.routes.js";
import { createBookingsRouter } from "./modules/bookings/bookings.routes.js";
import { createWaitlistRouter } from "./modules/waitlist/waitlist.routes.js";
import { createAdminRouter } from "./modules/admin/admin.routes.js";
import { openApiSpec } from "./docs/openapi.js";
import { NotFoundError } from "./lib/errors.js";

export interface AppOptions {
  loginRateLimitWindowMs?: number;
  loginRateLimitMaxAttempts?: number;
}

export function createApp(options: AppOptions = {}) {
  const app = express();

  const loginRateLimiter = createLoginRateLimiter({
    windowMs: options.loginRateLimitWindowMs ?? env.LOGIN_RATE_LIMIT_WINDOW_MS,
    maxAttempts: options.loginRateLimitMaxAttempts ?? env.LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
  });

  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(",").map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => {
    res.json({
      message: "Interview Scheduling API is running!",
      docs: "/api-docs",
    });
  });

  app.get("/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      service: "interview-scheduling-api",
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/api-docs.json", (_req, res) => {
    res.status(200).json(openApiSpec);
  });
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));

  app.use("/api/auth", createAuthRouter(loginRateLimiter.middleware));
  app.use("/api/slots", createSlotsRouter());
  app.use("/api/bookings", createBookingsRouter());
  app.use("/api/waitlist", createWaitlistRouter());
  app.use("/api/admin", createAdminRouter());

  app.use((req, _res, next) => {
    next(new NotFoundError(`Route not found: ${req.method} ${req.originalUrl}`, "ROUTE_NOT_FOUND"));
  });

  app.use(errorHandler);

  return { app, loginRateLimiter };
}

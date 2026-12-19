import { Router } from "express";
import { authenticate, requireRole } from "../../middleware/auth.js";
import { UserRole } from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";
import { triggerPendingOutboxRemote } from "../waitlist/waitlist.client.js";

export function createAdminRouter(): Router {
  const router = Router();

  router.use(authenticate, requireRole(UserRole.ADMIN));

  router.get("/outbox", async (_req, res, next) => {
    try {
      const events = await prisma.outboxEvent.findMany({
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      res.status(200).json({ events });
    } catch (error) {
      next(error);
    }
  });

  router.post("/outbox/process", async (_req, res, next) => {
    try {
      const result = await triggerPendingOutboxRemote();
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  });

  router.get("/notifications", async (_req, res, next) => {
    try {
      const notifications = await prisma.notificationLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      res.status(200).json({ notifications });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

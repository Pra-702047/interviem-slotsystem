import { Router } from "express";
import { authenticate, requireRole, type AuthenticatedRequest } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { UserRole } from "../../generated/prisma/enums.js";
import { createSlotSchema, listSlotsQuerySchema, slotIdParamsSchema } from "./slots.schema.js";
import {
  cancelInterviewSlot,
  createInterviewSlot,
  listAllSlotsForAdmin,
  listAvailableSlots,
} from "./slots.service.js";

export function createSlotsRouter(): Router {
  const router = Router();

  router.get(
    "/",
    authenticate,
    validate({ query: listSlotsQuerySchema }),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const includeAll = Boolean(res.locals.query?.includeAll);
        if (includeAll && req.user!.role === UserRole.ADMIN) {
          const slots = await listAllSlotsForAdmin();
          res.status(200).json({ slots });
          return;
        }
        const slots = await listAvailableSlots();
        res.status(200).json({ slots });
      } catch (error) {
        next(error);
      }
    }
  );

  router.get("/available", authenticate, async (_req, res, next) => {
    try {
      const slots = await listAvailableSlots();
      res.status(200).json({ slots });
    } catch (error) {
      next(error);
    }
  });

  router.get(
    "/admin",
    authenticate,
    requireRole(UserRole.ADMIN),
    async (_req, res, next) => {
      try {
        const slots = await listAllSlotsForAdmin();
        res.status(200).json({ slots });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/",
    authenticate,
    requireRole(UserRole.ADMIN),
    validate({ body: createSlotSchema }),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const slot = await createInterviewSlot(req.user!.sub, req.body);
        res.status(201).json({ slot });
      } catch (error) {
        next(error);
      }
    }
  );

  router.patch(
    "/:id/cancel",
    authenticate,
    requireRole(UserRole.ADMIN),
    validate({ params: slotIdParamsSchema }),
    async (_req, res, next) => {
      try {
        const slot = await cancelInterviewSlot(String(res.locals.params.id));
        res.status(200).json({ slot });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}

import { Router } from "express";
import { authenticate, requireRole, type AuthenticatedRequest } from "../../middleware/auth.js";
import { UserRole } from "../../generated/prisma/enums.js";
import {
  getWaitlistStatusRemote,
  joinWaitlistRemote,
  leaveWaitlistRemote,
  listWaitlistRemote,
} from "./waitlist.client.js";

export function createWaitlistRouter(): Router {
  const router = Router();

  router.post(
    "/join",
    authenticate,
    requireRole(UserRole.CANDIDATE),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const result = await joinWaitlistRemote(req.user!.sub);
        res.status(201).json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  const handleLeave = async (
    req: AuthenticatedRequest,
    res: import("express").Response,
    next: import("express").NextFunction
  ) => {
    try {
      const result = await leaveWaitlistRemote(req.user!.sub);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  router.delete("/leave", authenticate, requireRole(UserRole.CANDIDATE), handleLeave);
  router.post("/leave", authenticate, requireRole(UserRole.CANDIDATE), handleLeave);

  router.get(
    "/me",
    authenticate,
    requireRole(UserRole.CANDIDATE),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const result = await getWaitlistStatusRemote(req.user!.sub);
        res.status(200).json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  router.get(
    "/",
    authenticate,
    requireRole(UserRole.ADMIN),
    async (_req, res, next) => {
      try {
        const result = await listWaitlistRemote();
        res.status(200).json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}

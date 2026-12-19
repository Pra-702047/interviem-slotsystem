import { Router } from "express";
import { validate } from "../../middleware/validate.js";
import { authenticate, type AuthenticatedRequest } from "../../middleware/auth.js";
import {
  forgotPasswordSchema,
  loginSchema,
  logoutSchema,
  refreshSchema,
  resetPasswordSchema,
  signupSchema,
} from "./auth.schema.js";
import {
  getCurrentUser,
  loginUser,
  logoutUser,
  requestPasswordReset,
  resetPassword,
  rotateRefreshToken,
  signupCandidate,
} from "./auth.service.js";
import type { RequestHandler } from "express";

export function createAuthRouter(loginRateLimitMiddleware: RequestHandler): Router {
  const router = Router();

  router.post("/signup", validate({ body: signupSchema }), async (req, res, next) => {
    try {
      const result = await signupCandidate(req.body);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/login",
    validate({ body: loginSchema }),
    loginRateLimitMiddleware,
    async (req, res, next) => {
      try {
        const result = await loginUser(req.body);
        res.status(200).json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  router.post("/refresh", validate({ body: refreshSchema }), async (req, res, next) => {
    try {
      const result = await rotateRefreshToken(req.body);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  });

  router.post("/logout", validate({ body: logoutSchema }), async (req, res, next) => {
    try {
      await logoutUser(req.body);
      res.status(200).json({ message: "Logged out successfully" });
    } catch (error) {
      next(error);
    }
  });

  router.post("/forgot-password", validate({ body: forgotPasswordSchema }), async (req, res, next) => {
    try {
      await requestPasswordReset(req.body);
      res.status(200).json({
        message: "If an active account exists for that email, password reset instructions have been logged.",
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/reset-password", validate({ body: resetPasswordSchema }), async (req, res, next) => {
    try {
      await resetPassword(req.body);
      res.status(200).json({ message: "Password has been reset successfully" });
    } catch (error) {
      next(error);
    }
  });

  router.get("/me", authenticate, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = await getCurrentUser(req.user!.sub);
      res.status(200).json({ user });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

import { Router } from "express";
import { authenticate, requireRole, type AuthenticatedRequest } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { UserRole } from "../../generated/prisma/enums.js";
import {
  bookingIdParamsSchema,
  createBookingSchema,
  rescheduleBookingSchema,
} from "./bookings.schema.js";
import {
  cancelBooking,
  createBooking,
  getBookingById,
  listAllBookingsForAdmin,
  listCandidateBookings,
  rescheduleBooking,
} from "./bookings.service.js";

export function createBookingsRouter(): Router {
  const router = Router();

  router.get("/me", authenticate, async (req: AuthenticatedRequest, res, next) => {
    try {
      const bookings = await listCandidateBookings(req.user!.sub);
      res.status(200).json({ bookings });
    } catch (error) {
      next(error);
    }
  });

  router.get(
    "/",
    authenticate,
    requireRole(UserRole.ADMIN),
    async (_req, res, next) => {
      try {
        const bookings = await listAllBookingsForAdmin();
        res.status(200).json({ bookings });
      } catch (error) {
        next(error);
      }
    }
  );

  router.get(
    "/:id",
    authenticate,
    validate({ params: bookingIdParamsSchema }),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const booking = await getBookingById(
          String(res.locals.params.id),
          req.user!.sub,
          req.user!.role
        );
        res.status(200).json({ booking });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/",
    authenticate,
    requireRole(UserRole.CANDIDATE),
    validate({ body: createBookingSchema }),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const booking = await createBooking(req.user!.sub, req.body);
        res.status(201).json({ booking });
      } catch (error) {
        next(error);
      }
    }
  );

  const handleReschedule = async (req: AuthenticatedRequest, res: import("express").Response, next: import("express").NextFunction) => {
    try {
      const booking = await rescheduleBooking(
        String(res.locals.params.id),
        req.user!.sub,
        req.body
      );
      res.status(200).json({ booking });
    } catch (error) {
      next(error);
    }
  };

  router.post(
    "/:id/reschedule",
    authenticate,
    requireRole(UserRole.CANDIDATE),
    validate({ params: bookingIdParamsSchema, body: rescheduleBookingSchema }),
    handleReschedule
  );

  router.patch(
    "/:id/reschedule",
    authenticate,
    requireRole(UserRole.CANDIDATE),
    validate({ params: bookingIdParamsSchema, body: rescheduleBookingSchema }),
    handleReschedule
  );

  const handleCancel = async (req: AuthenticatedRequest, res: import("express").Response, next: import("express").NextFunction) => {
    try {
      const result = await cancelBooking(
        String(res.locals.params.id),
        req.user!.sub,
        req.user!.role
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  router.post(
    "/:id/cancel",
    authenticate,
    validate({ params: bookingIdParamsSchema }),
    handleCancel
  );

  router.delete(
    "/:id",
    authenticate,
    validate({ params: bookingIdParamsSchema }),
    handleCancel
  );

  return router;
}

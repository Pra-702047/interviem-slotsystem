import { z } from "zod";

export const createBookingSchema = z.object({
  slotId: z.string().uuid("Invalid slot ID format"),
  notes: z.string().trim().max(500).optional(),
});

export const rescheduleBookingSchema = z.object({
  newSlotId: z.string().uuid("Invalid new slot ID format"),
  notes: z.string().trim().max(500).optional(),
});

export const bookingIdParamsSchema = z.object({
  id: z.string().uuid("Invalid booking ID format"),
});

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type RescheduleBookingInput = z.infer<typeof rescheduleBookingSchema>;

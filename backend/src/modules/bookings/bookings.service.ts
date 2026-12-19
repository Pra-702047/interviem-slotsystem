import crypto from "node:crypto";
import { prisma } from "../../lib/prisma.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../lib/errors.js";
import { writeNotificationLog } from "../../lib/logger.js";
import {
  BookingSource,
  BookingStatus,
  NotificationChannel,
  OutboxStatus,
  SlotStatus,
  UserRole,
  WaitlistStatus,
} from "../../generated/prisma/enums.js";
import { notifyWaitlistOutboxEvent } from "../waitlist/waitlist.client.js";
import type { CreateBookingInput, RescheduleBookingInput } from "./bookings.schema.js";

interface LockedSlotRow {
  id: string;
  status: SlotStatus;
  startTime: Date;
  endTime: Date;
  interviewerName: string;
  interviewerEmail: string;
  title: string;
}

interface LockedBookingRow {
  id: string;
  slotId: string;
  candidateId: string;
  status: BookingStatus;
}

export async function listCandidateBookings(candidateId: string) {
  return prisma.booking.findMany({
    where: { candidateId },
    orderBy: { createdAt: "desc" },
    include: {
      slot: true,
    },
  });
}

export async function listAllBookingsForAdmin() {
  return prisma.booking.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      slot: true,
      candidate: {
        select: { id: true, name: true, email: true },
      },
    },
  });
}

export async function getBookingById(bookingId: string, requesterId: string, requesterRole: UserRole) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      slot: true,
      candidate: {
        select: { id: true, name: true, email: true },
      },
    },
  });

  if (!booking) {
    throw new NotFoundError("Booking not found", "BOOKING_NOT_FOUND");
  }

  if (requesterRole !== UserRole.ADMIN && booking.candidateId !== requesterId) {
    throw new ForbiddenError(
      "You are not authorized to access another candidate's booking",
      "BOOKING_ACCESS_DENIED"
    );
  }

  return booking;
}

export async function createBooking(candidateId: string, input: CreateBookingInput) {
  const now = new Date();

  const { booking, slot, candidate } = await prisma.$transaction(async (tx) => {
    const slots = await tx.$queryRaw<LockedSlotRow[]>`
      SELECT id, status, "startTime", "endTime", "interviewerName", "interviewerEmail", title
      FROM "InterviewSlot"
      WHERE id = ${input.slotId}::uuid
      FOR UPDATE
    `;

    const lockedSlot = slots[0];
    if (!lockedSlot) {
      throw new NotFoundError("Interview slot not found", "SLOT_NOT_FOUND");
    }

    if (lockedSlot.status !== SlotStatus.AVAILABLE) {
      throw new ConflictError("This interview slot is no longer available", "SLOT_NOT_AVAILABLE");
    }

    if (lockedSlot.startTime <= now) {
      throw new BadRequestError("Cannot book an interview slot in the past", "PAST_SLOT_NOT_ALLOWED");
    }

    const existingActiveBookings = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM "Booking"
      WHERE "candidateId" = ${candidateId}::uuid AND status = 'ACTIVE'
      FOR UPDATE
    `;

    if (existingActiveBookings.length > 0) {
      throw new ConflictError(
        "Each candidate can have only one active booking at a time",
        "CANDIDATE_ALREADY_HAS_ACTIVE_BOOKING"
      );
    }

    const candidateRecord = await tx.user.findUnique({
      where: { id: candidateId },
      select: { id: true, name: true, email: true },
    });

    if (!candidateRecord) {
      throw new NotFoundError("Candidate not found", "USER_NOT_FOUND");
    }

    const createdBooking = await tx.booking.create({
      data: {
        slotId: lockedSlot.id,
        candidateId,
        status: BookingStatus.ACTIVE,
        source: BookingSource.DIRECT,
        notes: input.notes,
      },
      include: { slot: true },
    });

    await tx.interviewSlot.update({
      where: { id: lockedSlot.id },
      data: { status: SlotStatus.BOOKED },
    });

    // Cancel any active waitlist entry if the candidate booked directly.
    await tx.waitlistEntry.updateMany({
      where: { candidateId, status: WaitlistStatus.WAITING },
      data: { status: WaitlistStatus.CANCELLED },
    });

    return { booking: createdBooking, slot: lockedSlot, candidate: candidateRecord };
  });

  await writeNotificationLog({
    channel: NotificationChannel.BOOKING_CONFIRMATION,
    recipientEmail: candidate.email,
    subject: "Interview Slot Confirmed",
    message: `Booking confirmed for ${candidate.name} with ${slot.interviewerName} (${slot.title}) on ${slot.startTime.toISOString()}.`,
    metadata: {
      bookingId: booking.id,
      slotId: slot.id,
      candidateId,
    },
  });

  return booking;
}

export async function rescheduleBooking(
  bookingId: string,
  requesterId: string,
  input: RescheduleBookingInput
) {
  const now = new Date();

  const { newBooking, outboxEventId, candidate, newSlot } = await prisma.$transaction(async (tx) => {
    const bookingRows = await tx.$queryRaw<LockedBookingRow[]>`
      SELECT id, "slotId", "candidateId", status
      FROM "Booking"
      WHERE id = ${bookingId}::uuid
      FOR UPDATE
    `;

    const existingBooking = bookingRows[0];
    if (!existingBooking) {
      throw new NotFoundError("Booking not found", "BOOKING_NOT_FOUND");
    }

    if (existingBooking.candidateId !== requesterId) {
      throw new ForbiddenError(
        "You are not authorized to reschedule another candidate's booking",
        "BOOKING_ACCESS_DENIED"
      );
    }

    if (existingBooking.status !== BookingStatus.ACTIVE) {
      throw new ConflictError("Only active bookings can be rescheduled", "BOOKING_NOT_ACTIVE");
    }

    if (existingBooking.slotId === input.newSlotId) {
      throw new BadRequestError("New slot must be different from your current slot", "SAME_SLOT_RESCHEDULE");
    }

    // Lock old and new slots in deterministic UUID order to prevent deadlocks.
    const slotIds = [existingBooking.slotId, input.newSlotId].sort();
    const lockedSlots = await tx.$queryRaw<LockedSlotRow[]>`
      SELECT id, status, "startTime", "endTime", "interviewerName", "interviewerEmail", title
      FROM "InterviewSlot"
      WHERE id IN (${slotIds[0]}::uuid, ${slotIds[1]}::uuid)
      ORDER BY id ASC
      FOR UPDATE
    `;

    const oldSlot = lockedSlots.find((s) => s.id === existingBooking.slotId);
    const targetSlot = lockedSlots.find((s) => s.id === input.newSlotId);

    if (!oldSlot || !targetSlot) {
      throw new NotFoundError("Target interview slot not found", "SLOT_NOT_FOUND");
    }

    if (targetSlot.status !== SlotStatus.AVAILABLE) {
      throw new ConflictError("Target interview slot is not available", "SLOT_NOT_AVAILABLE");
    }

    if (targetSlot.startTime <= now) {
      throw new BadRequestError("Cannot reschedule to a past interview slot", "PAST_SLOT_NOT_ALLOWED");
    }

    await tx.booking.update({
      where: { id: existingBooking.id },
      data: {
        status: BookingStatus.RESCHEDULED,
        cancelledAt: now,
      },
    });

    let freedOutboxId: string | null = null;
    if (oldSlot.status !== SlotStatus.CANCELLED && oldSlot.startTime > now) {
      await tx.interviewSlot.update({
        where: { id: oldSlot.id },
        data: { status: SlotStatus.AVAILABLE },
      });

      const outbox = await tx.outboxEvent.create({
        data: {
          id: crypto.randomUUID(),
          eventType: "SLOT_FREED",
          aggregateType: "InterviewSlot",
          aggregateId: oldSlot.id,
          idempotencyKey: `slot_freed:${existingBooking.id}:${oldSlot.id}`,
          status: OutboxStatus.PENDING,
          payload: {
            slotId: oldSlot.id,
            previousBookingId: existingBooking.id,
            cancelledByUserId: requesterId,
            reason: "RESCHEDULED",
            occurredAt: now.toISOString(),
          },
        },
      });
      freedOutboxId = outbox.id;
    }

    const createdBooking = await tx.booking.create({
      data: {
        slotId: targetSlot.id,
        candidateId: requesterId,
        status: BookingStatus.ACTIVE,
        source: BookingSource.DIRECT,
        notes: input.notes,
        rescheduledFromBookingId: existingBooking.id,
      },
      include: { slot: true },
    });

    await tx.interviewSlot.update({
      where: { id: targetSlot.id },
      data: { status: SlotStatus.BOOKED },
    });

    const candidateRecord = await tx.user.findUnique({
      where: { id: requesterId },
      select: { id: true, name: true, email: true },
    });

    return {
      newBooking: createdBooking,
      outboxEventId: freedOutboxId,
      candidate: candidateRecord!,
      newSlot: targetSlot,
    };
  });

  await writeNotificationLog({
    channel: NotificationChannel.BOOKING_CONFIRMATION,
    recipientEmail: candidate.email,
    subject: "Interview Rescheduled",
    message: `Booking rescheduled for ${candidate.name} to ${newSlot.title} with ${newSlot.interviewerName} on ${newSlot.startTime.toISOString()}.`,
    metadata: {
      bookingId: newBooking.id,
      slotId: newSlot.id,
      candidateId: requesterId,
    },
  });

  if (outboxEventId) {
    await notifyWaitlistOutboxEvent(outboxEventId);
  }

  return newBooking;
}

export async function cancelBooking(
  bookingId: string,
  requesterId: string,
  requesterRole: UserRole
) {
  const now = new Date();

  const { cancelledBooking, outboxEventId, candidate, slot } = await prisma.$transaction(async (tx) => {
    const bookingRows = await tx.$queryRaw<LockedBookingRow[]>`
      SELECT id, "slotId", "candidateId", status
      FROM "Booking"
      WHERE id = ${bookingId}::uuid
      FOR UPDATE
    `;

    const existingBooking = bookingRows[0];
    if (!existingBooking) {
      throw new NotFoundError("Booking not found", "BOOKING_NOT_FOUND");
    }

    if (requesterRole !== UserRole.ADMIN && existingBooking.candidateId !== requesterId) {
      throw new ForbiddenError(
        "You are not authorized to cancel another candidate's booking",
        "BOOKING_ACCESS_DENIED"
      );
    }

    if (existingBooking.status !== BookingStatus.ACTIVE) {
      throw new ConflictError("Booking is not active", "BOOKING_NOT_ACTIVE");
    }

    const slotRows = await tx.$queryRaw<LockedSlotRow[]>`
      SELECT id, status, "startTime", "endTime", "interviewerName", "interviewerEmail", title
      FROM "InterviewSlot"
      WHERE id = ${existingBooking.slotId}::uuid
      FOR UPDATE
    `;

    const lockedSlot = slotRows[0];
    if (!lockedSlot) {
      throw new NotFoundError("Associated interview slot not found", "SLOT_NOT_FOUND");
    }

    const updatedBooking = await tx.booking.update({
      where: { id: existingBooking.id },
      data: {
        status: BookingStatus.CANCELLED,
        cancelledAt: now,
      },
      include: { slot: true },
    });

    let createdOutboxId: string | null = null;
    if (lockedSlot.status !== SlotStatus.CANCELLED && lockedSlot.startTime > now) {
      await tx.interviewSlot.update({
        where: { id: lockedSlot.id },
        data: { status: SlotStatus.AVAILABLE },
      });

      const outbox = await tx.outboxEvent.create({
        data: {
          id: crypto.randomUUID(),
          eventType: "SLOT_FREED",
          aggregateType: "InterviewSlot",
          aggregateId: lockedSlot.id,
          idempotencyKey: `slot_freed:${existingBooking.id}:${lockedSlot.id}`,
          status: OutboxStatus.PENDING,
          payload: {
            slotId: lockedSlot.id,
            previousBookingId: existingBooking.id,
            cancelledByUserId: requesterId,
            reason: "CANCELLED",
            occurredAt: now.toISOString(),
          },
        },
      });
      createdOutboxId = outbox.id;
    }

    const candidateRecord = await tx.user.findUnique({
      where: { id: existingBooking.candidateId },
      select: { id: true, name: true, email: true },
    });

    return {
      cancelledBooking: updatedBooking,
      outboxEventId: createdOutboxId,
      candidate: candidateRecord!,
      slot: lockedSlot,
    };
  });

  await writeNotificationLog({
    channel: NotificationChannel.BOOKING_CANCELLATION,
    recipientEmail: candidate.email,
    subject: "Interview Booking Cancelled",
    message: `Booking for ${candidate.name} (${slot.title} on ${slot.startTime.toISOString()}) was cancelled.`,
    metadata: {
      bookingId: cancelledBooking.id,
      slotId: slot.id,
      outboxEventId,
    },
  });

  if (outboxEventId) {
    await notifyWaitlistOutboxEvent(outboxEventId);
  }

  return { booking: cancelledBooking, outboxEventId };
}

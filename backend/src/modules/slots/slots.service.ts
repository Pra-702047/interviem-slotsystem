import { prisma } from "../../lib/prisma.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors.js";
import { BookingStatus, NotificationChannel, SlotStatus } from "../../generated/prisma/enums.js";
import { writeNotificationLog } from "../../lib/logger.js";
import type { CreateSlotInput } from "./slots.schema.js";

export async function createInterviewSlot(adminId: string, input: CreateSlotInput) {
  const now = new Date();
  if (input.startTime <= now) {
    throw new BadRequestError("Slot startTime must be in the future", "PAST_SLOT_NOT_ALLOWED");
  }
  if (input.endTime <= input.startTime) {
    throw new BadRequestError("Slot endTime must be after startTime", "INVALID_TIME_RANGE");
  }

  // Application-level check for friendly message; DB exclusion constraint enforces atomicity under concurrency.
  const overlapping = await prisma.interviewSlot.findFirst({
    where: {
      interviewerEmail: input.interviewerEmail,
      status: { not: SlotStatus.CANCELLED },
      startTime: { lt: input.endTime },
      endTime: { gt: input.startTime },
    },
  });

  if (overlapping) {
    throw new ConflictError(
      `Interviewer ${input.interviewerEmail} already has an overlapping active slot`,
      "SLOT_OVERLAP_CONFLICT"
    );
  }

  return prisma.interviewSlot.create({
    data: {
      interviewerName: input.interviewerName,
      interviewerEmail: input.interviewerEmail,
      title: input.title,
      startTime: input.startTime,
      endTime: input.endTime,
      status: SlotStatus.AVAILABLE,
      createdById: adminId,
    },
  });
}

export async function listAvailableSlots() {
  return prisma.interviewSlot.findMany({
    where: {
      status: SlotStatus.AVAILABLE,
      startTime: { gt: new Date() },
    },
    orderBy: { startTime: "asc" },
  });
}

export async function listAllSlotsForAdmin() {
  return prisma.interviewSlot.findMany({
    orderBy: { startTime: "asc" },
    include: {
      bookings: {
        where: { status: BookingStatus.ACTIVE },
        include: {
          candidate: {
            select: { id: true, name: true, email: true },
          },
        },
      },
    },
  });
}

export async function cancelInterviewSlot(slotId: string) {
  const result = await prisma.$transaction(async (tx) => {
    const slot = await tx.interviewSlot.findUnique({ where: { id: slotId } });
    if (!slot) {
      throw new NotFoundError("Interview slot not found", "SLOT_NOT_FOUND");
    }
    if (slot.status === SlotStatus.CANCELLED) {
      throw new ConflictError("Interview slot is already cancelled", "SLOT_ALREADY_CANCELLED");
    }

    const activeBooking = await tx.booking.findFirst({
      where: { slotId: slot.id, status: BookingStatus.ACTIVE },
      include: { candidate: { select: { id: true, name: true, email: true } } },
    });

    const updatedSlot = await tx.interviewSlot.update({
      where: { id: slot.id },
      data: { status: SlotStatus.CANCELLED },
    });

    if (activeBooking) {
      await tx.booking.update({
        where: { id: activeBooking.id },
        data: {
          status: BookingStatus.CANCELLED,
          cancelledAt: new Date(),
        },
      });
    }

    return { updatedSlot, activeBooking };
  });

  if (result.activeBooking) {
    await writeNotificationLog({
      channel: NotificationChannel.BOOKING_CANCELLATION,
      recipientEmail: result.activeBooking.candidate.email,
      subject: "Interview Slot Cancelled by Admin",
      message: `Your interview booking (${result.updatedSlot.title} at ${result.updatedSlot.startTime.toISOString()}) was cancelled by an administrator.`,
      metadata: {
        slotId: result.updatedSlot.id,
        bookingId: result.activeBooking.id,
      },
    });
  }

  return result.updatedSlot;
}

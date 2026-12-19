import bcrypt from "bcrypt";
import request from "supertest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { UserRole } from "../src/generated/prisma/enums.js";
import { resetTestDatabase } from "./setup.js";

describe("Transactional Outbox Resilience When Python Waitlist Service Is Down", () => {
  const { app, loginRateLimiter } = createApp();

  beforeEach(async () => {
    await resetTestDatabase();
    loginRateLimiter.resetAll();
  });

  it("persists a PENDING OutboxEvent on booking cancel and reschedule even when Python is unreachable", async () => {
    const passwordHash = await bcrypt.hash("AdminPass123!", 4);
    await prisma.user.create({
      data: {
        name: "Admin",
        email: "admin.outbox@test.local",
        passwordHash,
        role: UserRole.ADMIN,
      },
    });
    const adminLogin = await request(app).post("/api/auth/login").send({
      email: "admin.outbox@test.local",
      password: "AdminPass123!",
    });
    const adminToken = adminLogin.body.accessToken as string;

    const slot1Res = await request(app)
      .post("/api/slots")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        interviewerName: "Priya",
        interviewerEmail: "priya@test.local",
        startTime: new Date(Date.now() + 3 * 3600_000).toISOString(),
        endTime: new Date(Date.now() + 4 * 3600_000).toISOString(),
      });
    const slot2Res = await request(app)
      .post("/api/slots")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        interviewerName: "Priya",
        interviewerEmail: "priya@test.local",
        startTime: new Date(Date.now() + 5 * 3600_000).toISOString(),
        endTime: new Date(Date.now() + 6 * 3600_000).toISOString(),
      });

    const cand = await request(app).post("/api/auth/signup").send({
      name: "Outbox Candidate",
      email: "cand.outbox@test.local",
      password: "Password123!",
    });

    const booking1 = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${cand.body.accessToken}`)
      .send({ slotId: slot1Res.body.slot.id });
    expect(booking1.status).toBe(201);

    // Reschedule while Python is down -> old slot becomes AVAILABLE and SLOT_FREED outbox event is queued.
    const rescheduled = await request(app)
      .post(`/api/bookings/${booking1.body.booking.id}/reschedule`)
      .set("Authorization", `Bearer ${cand.body.accessToken}`)
      .send({ newSlotId: slot2Res.body.slot.id });
    expect(rescheduled.status).toBe(200);

    // Cancel new booking while Python is down -> slot2 becomes AVAILABLE and second SLOT_FREED event is queued.
    const cancelled = await request(app)
      .post(`/api/bookings/${rescheduled.body.booking.id}/cancel`)
      .set("Authorization", `Bearer ${cand.body.accessToken}`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.outboxEventId).toBeTruthy();

    const outboxEvents = await prisma.outboxEvent.findMany({
      orderBy: { createdAt: "asc" },
    });
    expect(outboxEvents).toHaveLength(2);
    expect(outboxEvents.every((e) => e.status === "PENDING" && e.eventType === "SLOT_FREED")).toBe(
      true
    );
  });
});

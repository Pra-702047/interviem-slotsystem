import bcrypt from "bcrypt";
import request from "supertest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { UserRole } from "../src/generated/prisma/enums.js";
import { resetTestDatabase } from "./setup.js";

describe("IDOR & Cross-Candidate Booking Authorization", () => {
  const { app, loginRateLimiter } = createApp();

  beforeEach(async () => {
    await resetTestDatabase();
    loginRateLimiter.resetAll();
  });

  it("blocks Candidate A from viewing, rescheduling, or cancelling Candidate B's booking by ID", async () => {
    const passwordHash = await bcrypt.hash("AdminPass123!", 4);
    await prisma.user.create({
      data: {
        name: "Admin",
        email: "admin.idor@test.local",
        passwordHash,
        role: UserRole.ADMIN,
      },
    });
    const adminLogin = await request(app).post("/api/auth/login").send({
      email: "admin.idor@test.local",
      password: "AdminPass123!",
    });
    const adminToken = adminLogin.body.accessToken as string;

    const slot1 = await request(app)
      .post("/api/slots")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        interviewerName: "Interviewer",
        interviewerEmail: "int@test.local",
        startTime: new Date(Date.now() + 2 * 3600_000).toISOString(),
        endTime: new Date(Date.now() + 3 * 3600_000).toISOString(),
      });
    const slot2 = await request(app)
      .post("/api/slots")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        interviewerName: "Interviewer",
        interviewerEmail: "int@test.local",
        startTime: new Date(Date.now() + 4 * 3600_000).toISOString(),
        endTime: new Date(Date.now() + 5 * 3600_000).toISOString(),
      });

    const candA = await request(app).post("/api/auth/signup").send({
      name: "Candidate A",
      email: "a.idor@test.local",
      password: "Password123!",
    });
    const candB = await request(app).post("/api/auth/signup").send({
      name: "Candidate B",
      email: "b.idor@test.local",
      password: "Password123!",
    });

    const bookingBRes = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${candB.body.accessToken}`)
      .send({ slotId: slot1.body.slot.id });
    expect(bookingBRes.status).toBe(201);
    const bookingBId = bookingBRes.body.booking.id as string;

    // Candidate A substitutes Candidate B's booking ID in GET, reschedule, and cancel requests.
    const getRes = await request(app)
      .get(`/api/bookings/${bookingBId}`)
      .set("Authorization", `Bearer ${candA.body.accessToken}`);
    expect(getRes.status).toBe(403);

    const rescheduleRes = await request(app)
      .post(`/api/bookings/${bookingBId}/reschedule`)
      .set("Authorization", `Bearer ${candA.body.accessToken}`)
      .send({ newSlotId: slot2.body.slot.id });
    expect(rescheduleRes.status).toBe(403);

    const cancelRes = await request(app)
      .post(`/api/bookings/${bookingBId}/cancel`)
      .set("Authorization", `Bearer ${candA.body.accessToken}`);
    expect(cancelRes.status).toBe(403);

    const dbBooking = await prisma.booking.findUnique({ where: { id: bookingBId } });
    expect(dbBooking?.status).toBe("ACTIVE");
  });
});

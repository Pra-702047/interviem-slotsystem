import bcrypt from "bcrypt";
import request from "supertest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { UserRole } from "../src/generated/prisma/enums.js";
import { resetTestDatabase } from "./setup.js";

describe("Concurrency Protection & Slot Overlap Constraints", () => {
  const { app, loginRateLimiter } = createApp();

  beforeEach(async () => {
    await resetTestDatabase();
    loginRateLimiter.resetAll();
  });

  async function createAdminAndLogin() {
    const passwordHash = await bcrypt.hash("AdminPass123!", 4);
    await prisma.user.create({
      data: {
        name: "Test Admin",
        email: "admin@test.local",
        passwordHash,
        role: UserRole.ADMIN,
      },
    });
    const login = await request(app).post("/api/auth/login").send({
      email: "admin@test.local",
      password: "AdminPass123!",
    });
    return login.body.accessToken as string;
  }

  it("allows exactly ONE winner when two candidates concurrently book the last available slot", async () => {
    const adminToken = await createAdminAndLogin();

    const startTime = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const endTime = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

    const slotRes = await request(app)
      .post("/api/slots")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        interviewerName: "Priya",
        interviewerEmail: "priya@test.local",
        title: "Last Available Slot",
        startTime,
        endTime,
      });
    expect(slotRes.status).toBe(201);
    const slotId = slotRes.body.slot.id as string;

    const [c1, c2] = await Promise.all([
      request(app).post("/api/auth/signup").send({
        name: "Candidate A",
        email: "cand.a@test.local",
        password: "Password123!",
      }),
      request(app).post("/api/auth/signup").send({
        name: "Candidate B",
        email: "cand.b@test.local",
        password: "Password123!",
      }),
    ]);

    const [b1, b2] = await Promise.all([
      request(app)
        .post("/api/bookings")
        .set("Authorization", `Bearer ${c1.body.accessToken}`)
        .send({ slotId }),
      request(app)
        .post("/api/bookings")
        .set("Authorization", `Bearer ${c2.body.accessToken}`)
        .send({ slotId }),
    ]);

    const statuses = [b1.status, b2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const activeBookings = await prisma.booking.findMany({
      where: { slotId, status: "ACTIVE" },
    });
    expect(activeBookings).toHaveLength(1);

    const updatedSlot = await prisma.interviewSlot.findUnique({ where: { id: slotId } });
    expect(updatedSlot?.status).toBe("BOOKED");
  });

  it("enforces at most one active booking per candidate", async () => {
    const adminToken = await createAdminAndLogin();

    const t1 = new Date(Date.now() + 4 * 60 * 60 * 1000);
    const t2 = new Date(Date.now() + 5 * 60 * 60 * 1000);
    const t3 = new Date(Date.now() + 6 * 60 * 60 * 1000);

    const slot1 = await request(app)
      .post("/api/slots")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        interviewerName: "Priya",
        interviewerEmail: "priya@test.local",
        startTime: t1.toISOString(),
        endTime: t2.toISOString(),
      });
    const slot2 = await request(app)
      .post("/api/slots")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        interviewerName: "Priya",
        interviewerEmail: "priya@test.local",
        startTime: t2.toISOString(),
        endTime: t3.toISOString(),
      });
    expect(slot1.status).toBe(201);
    expect(slot2.status).toBe(201);

    const cand = await request(app).post("/api/auth/signup").send({
      name: "Single Booking Cand",
      email: "single@test.local",
      password: "Password123!",
    });

    const first = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${cand.body.accessToken}`)
      .send({ slotId: slot1.body.slot.id });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${cand.body.accessToken}`)
      .send({ slotId: slot2.body.slot.id });
    expect(second.status).toBe(409);
  });

  it("rejects overlapping slots for the same interviewer and allows adjacent or different interviewer slots", async () => {
    const adminToken = await createAdminAndLogin();

    const base = Date.now() + 10 * 60 * 60 * 1000;
    const s1Start = new Date(base).toISOString();
    const s1End = new Date(base + 60 * 60 * 1000).toISOString();

    const first = await request(app)
      .post("/api/slots")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        interviewerName: "Rohan",
        interviewerEmail: "rohan@test.local",
        startTime: s1Start,
        endTime: s1End,
      });
    expect(first.status).toBe(201);

    // Overlapping for same interviewer -> 409
    const overlap = await request(app)
      .post("/api/slots")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        interviewerName: "Rohan",
        interviewerEmail: "rohan@test.local",
        startTime: new Date(base + 30 * 60 * 1000).toISOString(),
        endTime: new Date(base + 90 * 60 * 1000).toISOString(),
      });
    expect(overlap.status).toBe(409);

    // Adjacent back-to-back slot for same interviewer -> 201
    const adjacent = await request(app)
      .post("/api/slots")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        interviewerName: "Rohan",
        interviewerEmail: "rohan@test.local",
        startTime: s1End,
        endTime: new Date(base + 120 * 60 * 1000).toISOString(),
      });
    expect(adjacent.status).toBe(201);

    // Past slot -> 400
    const pastSlot = await request(app)
      .post("/api/slots")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        interviewerName: "Rohan",
        interviewerEmail: "rohan@test.local",
        startTime: new Date(Date.now() - 3600_000).toISOString(),
        endTime: new Date(Date.now() - 1800_000).toISOString(),
      });
    expect(pastSlot.status).toBe(400);
  });
});

import request from "supertest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { resetTestDatabase } from "./setup.js";

describe("Authentication, Authorization, Rotation & Rate Limiting", () => {
  const { app, loginRateLimiter } = createApp({
    loginRateLimitMaxAttempts: 3,
    loginRateLimitWindowMs: 60_000,
  });

  beforeEach(async () => {
    await resetTestDatabase();
    loginRateLimiter.resetAll();
  });

  it("public signup always creates CANDIDATE even if role=ADMIN is supplied and never exposes passwordHash", async () => {
    const res = await request(app).post("/api/auth/signup").send({
      name: "Sneha Test",
      email: "sneha@example.com",
      password: "Password123!",
      role: "ADMIN",
    });

    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe("CANDIDATE");
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.refreshToken).toBeTruthy();

    const dbUser = await prisma.user.findUnique({ where: { email: "sneha@example.com" } });
    expect(dbUser?.role).toBe("CANDIDATE");
    expect(dbUser?.passwordHash).not.toBe("Password123!");
    expect(dbUser?.passwordHash.startsWith("$2")).toBe(true);
  });

  it("blocks candidates from admin-only endpoints with 403", async () => {
    const signup = await request(app).post("/api/auth/signup").send({
      name: "Candidate One",
      email: "cand1@example.com",
      password: "Password123!",
    });

    const start = new Date(Date.now() + 3600_000).toISOString();
    const end = new Date(Date.now() + 7200_000).toISOString();

    const createSlotRes = await request(app)
      .post("/api/slots")
      .set("Authorization", `Bearer ${signup.body.accessToken}`)
      .send({
        interviewerName: "Interviewer",
        interviewerEmail: "int@company.test",
        startTime: start,
        endTime: end,
      });

    expect(createSlotRes.status).toBe(403);
  });

  it("rotates refresh tokens, detects token reuse, and revokes on logout", async () => {
    const signup = await request(app).post("/api/auth/signup").send({
      name: "Token User",
      email: "tokens@example.com",
      password: "Password123!",
    });

    const oldRefresh = signup.body.refreshToken as string;

    const refresh1 = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: oldRefresh });

    expect(refresh1.status).toBe(200);
    expect(refresh1.body.refreshToken).not.toBe(oldRefresh);

    // Reusing the already-rotated old refresh token triggers reuse detection and revokes the family.
    const reuseAttempt = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: oldRefresh });
    expect(reuseAttempt.status).toBe(401);

    // Even the newer token in the same family must now be revoked.
    const afterReuse = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: refresh1.body.refreshToken });
    expect(afterReuse.status).toBe(401);

    // Fresh login + logout revocation check.
    const login = await request(app).post("/api/auth/login").send({
      email: "tokens@example.com",
      password: "Password123!",
    });
    expect(login.status).toBe(200);

    const logout = await request(app)
      .post("/api/auth/logout")
      .send({ refreshToken: login.body.refreshToken });
    expect(logout.status).toBe(200);

    const refreshAfterLogout = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: login.body.refreshToken });
    expect(refreshAfterLogout.status).toBe(401);
  });

  it("enforces login rate limiting after repeated attempts", async () => {
    await request(app).post("/api/auth/signup").send({
      name: "Rate User",
      email: "rate@example.com",
      password: "Password123!",
    });

    for (let i = 0; i < 3; i += 1) {
      const attempt = await request(app).post("/api/auth/login").send({
        email: "rate@example.com",
        password: "WrongPassword!",
      });
      expect(attempt.status).toBe(401);
    }

    const blocked = await request(app).post("/api/auth/login").send({
      email: "rate@example.com",
      password: "Password123!",
    });
    expect(blocked.status).toBe(429);
    expect(blocked.headers["retry-after"]).toBeDefined();
  });

  it("logs single-use password reset token and blocks token reuse", async () => {
    await request(app).post("/api/auth/signup").send({
      name: "Reset User",
      email: "reset@example.com",
      password: "OldPassword123!",
    });

    const forgotRes = await request(app).post("/api/auth/forgot-password").send({
      email: "reset@example.com",
    });
    expect(forgotRes.status).toBe(200);

    const logRecord = await prisma.notificationLog.findFirst({
      where: { recipientEmail: "reset@example.com", channel: "PASSWORD_RESET" },
      orderBy: { createdAt: "desc" },
    });
    expect(logRecord).not.toBeNull();
    const metadata = logRecord!.metadata as { resetToken: string };
    expect(metadata.resetToken).toBeTruthy();

    const resetRes = await request(app).post("/api/auth/reset-password").send({
      token: metadata.resetToken,
      newPassword: "NewPassword123!",
    });
    expect(resetRes.status).toBe(200);

    // Reusing the same reset token must fail.
    const reuseReset = await request(app).post("/api/auth/reset-password").send({
      token: metadata.resetToken,
      newPassword: "AnotherPassword123!",
    });
    expect(reuseReset.status).toBe(400);

    const oldLogin = await request(app).post("/api/auth/login").send({
      email: "reset@example.com",
      password: "OldPassword123!",
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app).post("/api/auth/login").send({
      email: "reset@example.com",
      password: "NewPassword123!",
    });
    expect(newLogin.status).toBe(200);
  });
});

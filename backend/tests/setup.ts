import "dotenv/config";
import { jest } from "@jest/globals";

function buildTestDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) {
    return process.env.TEST_DATABASE_URL;
  }
  const baseUrl = process.env.DATABASE_URL;
  if (!baseUrl) {
    throw new Error("DATABASE_URL or TEST_DATABASE_URL must be set in backend/.env to run tests");
  }
  const parsed = new URL(baseUrl);
  parsed.pathname = "/interview_scheduling_test";
  return parsed.toString();
}

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = buildTestDatabaseUrl();
process.env.JWT_ACCESS_SECRET =
  process.env.TEST_JWT_ACCESS_SECRET || "test-jwt-secret-key-at-least-32-characters";
process.env.WAITLIST_SERVICE_URL = "http://127.0.0.1:59999";
process.env.INTERNAL_API_KEY = process.env.TEST_INTERNAL_API_KEY || "test-internal-api-key";
process.env.BCRYPT_ROUNDS = "4";
process.env.NOTIFICATION_LOG_PATH = "logs/test-notifications.log";

import { prisma, pool } from "../src/lib/prisma.js";

jest.setTimeout(30000);

export async function resetTestDatabase(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "NotificationLog",
      "OutboxEvent",
      "WaitlistEntry",
      "Booking",
      "InterviewSlot",
      "PasswordResetToken",
      "RefreshToken",
      "User"
    CASCADE;
  `);
}

afterAll(async () => {
  await prisma.$disconnect();
  await pool.end();
});

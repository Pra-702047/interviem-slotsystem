import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../config/env.js";
import { prisma } from "./prisma.js";
import type { NotificationChannel } from "../generated/prisma/enums.js";
import type { Prisma } from "../generated/prisma/client.js";

export function logInfo(message: string, context?: Record<string, unknown>): void {
  if (env.NODE_ENV === "test") return;
  const line = JSON.stringify({ level: "info", timestamp: new Date().toISOString(), message, ...context });
  console.log(line);
}

export function logWarn(message: string, context?: Record<string, unknown>): void {
  if (env.NODE_ENV === "test") return;
  const line = JSON.stringify({ level: "warn", timestamp: new Date().toISOString(), message, ...context });
  console.warn(line);
}

export function logError(message: string, context?: Record<string, unknown>): void {
  const line = JSON.stringify({ level: "error", timestamp: new Date().toISOString(), message, ...context });
  console.error(line);
}

export async function writeNotificationLog(params: {
  channel: NotificationChannel;
  recipientEmail: string;
  subject: string;
  message: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const logPath = path.resolve(process.cwd(), env.NOTIFICATION_LOG_PATH);
  await fs.mkdir(path.dirname(logPath), { recursive: true });

  const entry = {
    timestamp: new Date().toISOString(),
    channel: params.channel,
    recipientEmail: params.recipientEmail,
    subject: params.subject,
    message: params.message,
    metadata: params.metadata ?? null,
  };

  await fs.appendFile(logPath, `${JSON.stringify(entry)}\n`, "utf8");

  await prisma.notificationLog.create({
    data: {
      channel: params.channel,
      recipientEmail: params.recipientEmail,
      subject: params.subject,
      message: params.message,
      metadata: (params.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });

  logInfo(`Notification logged [${params.channel}] for ${params.recipientEmail}`);
}

import { env } from "../../config/env.js";
import { logWarn } from "../../lib/logger.js";
import { AppError } from "../../lib/errors.js";

async function callWaitlistService<T>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  body?: Record<string, unknown>
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);

  try {
    const response = await fetch(`${env.WAITLIST_SERVICE_URL}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Api-Key": env.INTERNAL_API_KEY,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      const detail =
        typeof data.detail === "string"
          ? data.detail
          : typeof data.message === "string"
          ? data.message
          : "Waitlist service request failed";
      throw new AppError(response.status, "WAITLIST_SERVICE_ERROR", detail);
    }

    return data as T;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      503,
      "WAITLIST_SERVICE_UNAVAILABLE",
      "Python waitlist service is currently unavailable"
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function notifyWaitlistOutboxEvent(eventId: string): Promise<void> {
  try {
    await callWaitlistService("POST", "/internal/events/process", { eventId });
  } catch (error) {
    // Graceful degradation: OutboxEvent remains PENDING in PostgreSQL and Python worker picks it up on recovery.
    logWarn("Could not notify waitlist service immediately; outbox event remains queued", {
      eventId,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function joinWaitlistRemote(candidateId: string) {
  return callWaitlistService("POST", "/internal/waitlist/join", { candidateId });
}

export async function leaveWaitlistRemote(candidateId: string) {
  return callWaitlistService("POST", "/internal/waitlist/leave", { candidateId });
}

export async function getWaitlistStatusRemote(candidateId: string) {
  return callWaitlistService("GET", `/internal/waitlist/status/${candidateId}`);
}

export async function listWaitlistRemote() {
  return callWaitlistService("GET", "/internal/waitlist");
}

export async function triggerPendingOutboxRemote() {
  return callWaitlistService("POST", "/internal/events/process-pending");
}

import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { AppError } from "../lib/errors.js";
import { logError } from "../lib/logger.js";
import { env } from "../config/env.js";

function extractPgCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const errObj = error as Record<string, unknown>;

  if (typeof errObj.code === "string" && /^\d{2}[A-Z0-9]{3}$/.test(errObj.code)) {
    return errObj.code;
  }

  const meta = errObj.meta as Record<string, unknown> | undefined;
  if (meta && typeof meta.code === "string") {
    return meta.code;
  }
  const driverAdapterError = meta?.driverAdapterError as Record<string, unknown> | undefined;
  const cause = (driverAdapterError?.cause ?? errObj.cause) as Record<string, unknown> | undefined;
  if (cause && typeof cause.code === "string") {
    return cause.code;
  }
  if (cause && typeof cause.originalCode === "string") {
    return cause.originalCode;
  }
  return undefined;
}

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (error instanceof AppError) {
    res.status(error.statusCode).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
    });
    return;
  }

  if (error instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        details: error.flatten(),
      },
    });
    return;
  }

  const errObj = (typeof error === "object" && error !== null ? error : {}) as Record<string, unknown>;
  const prismaCode = typeof errObj.code === "string" ? errObj.code : undefined;
  const pgCode = extractPgCode(error);

  if (prismaCode === "P2002" || pgCode === "23505") {
    res.status(409).json({
      error: {
        code: "UNIQUE_CONSTRAINT_VIOLATION",
        message: "Resource conflict: a conflicting active record already exists",
      },
    });
    return;
  }

  if (prismaCode === "P2025") {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Requested record was not found",
      },
    });
    return;
  }

  if (pgCode === "23P01") {
    res.status(409).json({
      error: {
        code: "SLOT_OVERLAP_CONFLICT",
        message: "Interviewer already has an overlapping active slot",
      },
    });
    return;
  }

  if (pgCode === "23514") {
    res.status(400).json({
      error: {
        code: "CHECK_CONSTRAINT_VIOLATION",
        message: "Invalid field values violated database constraints",
      },
    });
    return;
  }

  logError("Unhandled server error", {
    message: error instanceof Error ? error.message : String(error),
    stack: env.NODE_ENV === "production" ? undefined : error instanceof Error ? error.stack : undefined,
  });

  res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected internal error occurred",
    },
  });
}

import crypto from "node:crypto";
import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "../config/env.js";
import { UnauthorizedError } from "./errors.js";
import type { UserRole } from "../generated/prisma/enums.js";

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
  name: string;
}

export function signAccessToken(payload: AccessTokenPayload): string {
  const options: SignOptions = {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions["expiresIn"],
    algorithm: "HS256",
  };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, options);
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ["HS256"],
    });
    if (typeof decoded !== "object" || decoded === null || typeof decoded.sub !== "string") {
      throw new UnauthorizedError("Invalid access token", "INVALID_TOKEN");
    }
    return {
      sub: decoded.sub,
      email: String(decoded.email),
      role: decoded.role as UserRole,
      name: String(decoded.name ?? ""),
    };
  } catch (error) {
    if (error instanceof UnauthorizedError) throw error;
    throw new UnauthorizedError("Access token is invalid or expired", "INVALID_TOKEN");
  }
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(48).toString("hex");
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

import crypto from "node:crypto";
import bcrypt from "bcrypt";
import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import { generateOpaqueToken, hashToken, signAccessToken } from "../../lib/jwt.js";
import { BadRequestError, ConflictError, NotFoundError, UnauthorizedError } from "../../lib/errors.js";
import { writeNotificationLog } from "../../lib/logger.js";
import { NotificationChannel, UserRole } from "../../generated/prisma/enums.js";
import type {
  ForgotPasswordInput,
  LoginInput,
  LogoutInput,
  RefreshInput,
  ResetPasswordInput,
  SignupInput,
} from "./auth.schema.js";

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: Date;
}

function sanitizeUser(user: {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: Date;
}): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt,
  };
}

function refreshExpiryDate(): Date {
  return new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
}

async function issueAuthSession(user: {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: Date;
}) {
  const accessToken = signAccessToken({
    sub: user.id,
    email: user.email,
    role: user.role,
    name: user.name,
  });

  const rawRefreshToken = generateOpaqueToken();
  const tokenHash = hashToken(rawRefreshToken);

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash,
      familyId: crypto.randomUUID(),
      expiresAt: refreshExpiryDate(),
    },
  });

  return {
    user: sanitizeUser(user),
    accessToken,
    refreshToken: rawRefreshToken,
  };
}

export async function signupCandidate(input: SignupInput) {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) {
    throw new ConflictError("An account with this email already exists", "EMAIL_ALREADY_EXISTS");
  }

  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);

  // Public sign-up always forces CANDIDATE role regardless of extra fields.
  const user = await prisma.user.create({
    data: {
      name: input.name,
      email: input.email,
      passwordHash,
      role: UserRole.CANDIDATE,
    },
  });

  return issueAuthSession(user);
}

export async function loginUser(input: LoginInput) {
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  if (!user || !user.isActive) {
    throw new UnauthorizedError("Invalid email or password", "INVALID_CREDENTIALS");
  }

  const passwordMatches = await bcrypt.compare(input.password, user.passwordHash);
  if (!passwordMatches) {
    throw new UnauthorizedError("Invalid email or password", "INVALID_CREDENTIALS");
  }

  return issueAuthSession(user);
}

export async function rotateRefreshToken(input: RefreshInput) {
  const incomingHash = hashToken(input.refreshToken);

  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash: incomingHash },
    include: { user: true },
  });

  if (!existing) {
    throw new UnauthorizedError("Invalid refresh token", "INVALID_REFRESH_TOKEN");
  }

  if (existing.revokedAt !== null) {
    // Reuse detection: revoke all active tokens in this token family.
    await prisma.refreshToken.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw new UnauthorizedError(
      "Refresh token reuse detected. All tokens in this session have been revoked.",
      "REFRESH_TOKEN_REUSE"
    );
  }

  if (existing.expiresAt <= new Date() || !existing.user.isActive) {
    throw new UnauthorizedError("Refresh token has expired", "REFRESH_TOKEN_EXPIRED");
  }

  const nextRawRefreshToken = generateOpaqueToken();
  const nextTokenHash = hashToken(nextRawRefreshToken);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const updated = await tx.refreshToken.updateMany({
      where: { id: existing.id, revokedAt: null },
      data: {
        revokedAt: now,
        replacedByTokenHash: nextTokenHash,
      },
    });

    if (updated.count !== 1) {
      throw new UnauthorizedError("Refresh token was already consumed", "INVALID_REFRESH_TOKEN");
    }

    await tx.refreshToken.create({
      data: {
        userId: existing.user.id,
        tokenHash: nextTokenHash,
        familyId: existing.familyId,
        expiresAt: refreshExpiryDate(),
      },
    });
  });

  const accessToken = signAccessToken({
    sub: existing.user.id,
    email: existing.user.email,
    role: existing.user.role,
    name: existing.user.name,
  });

  return {
    user: sanitizeUser(existing.user),
    accessToken,
    refreshToken: nextRawRefreshToken,
  };
}

export async function logoutUser(input: LogoutInput): Promise<void> {
  const tokenHash = hashToken(input.refreshToken);
  const existing = await prisma.refreshToken.findUnique({ where: { tokenHash } });
  if (!existing) {
    return;
  }

  await prisma.refreshToken.updateMany({
    where: { familyId: existing.familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function requestPasswordReset(input: ForgotPasswordInput): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  if (!user || !user.isActive) {
    return;
  }

  const rawResetToken = generateOpaqueToken();
  const tokenHash = hashToken(rawResetToken);
  const expiresAt = new Date(Date.now() + env.PASSWORD_RESET_TTL_MINUTES * 60 * 1000);

  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash,
      expiresAt,
    },
  });

  const resetUrl = `${env.CORS_ORIGIN}/reset-password?token=${rawResetToken}`;
  await writeNotificationLog({
    channel: NotificationChannel.PASSWORD_RESET,
    recipientEmail: user.email,
    subject: "Password Reset Instructions",
    message: `Password reset requested for ${user.email}. Use token=${rawResetToken} or visit ${resetUrl} (expires at ${expiresAt.toISOString()}).`,
    metadata: {
      userId: user.id,
      resetToken: rawResetToken,
      resetUrl,
      expiresAt: expiresAt.toISOString(),
    },
  });
}

export async function resetPassword(input: ResetPasswordInput): Promise<void> {
  const tokenHash = hashToken(input.token);
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!record || record.usedAt !== null || record.expiresAt <= new Date() || !record.user.isActive) {
    throw new BadRequestError("Password reset token is invalid, expired, or already used", "INVALID_RESET_TOKEN");
  }

  const newPasswordHash = await bcrypt.hash(input.newPassword, env.BCRYPT_ROUNDS);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const consumed = await tx.passwordResetToken.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: now },
    });

    if (consumed.count !== 1) {
      throw new BadRequestError("Password reset token has already been used", "INVALID_RESET_TOKEN");
    }

    await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash: newPasswordHash },
    });

    // Invalidate all existing refresh sessions after password reset.
    await tx.refreshToken.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: now },
    });
  });
}

export async function getCurrentUser(userId: string): Promise<PublicUser> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) {
    throw new NotFoundError("User account not found", "USER_NOT_FOUND");
  }
  return sanitizeUser(user);
}

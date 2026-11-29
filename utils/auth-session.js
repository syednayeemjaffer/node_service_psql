import { redisClient } from "../config/redis.js";
import {
  createAccessToken,
  createSessionId,
  createRefreshToken,
  hashToken,
} from "./tokens.js";

const refreshTokenTtlSeconds = Number(
  process.env.REFRESH_TOKEN_TTL_SECONDS,
);

export const refreshCookieOptions = {
  httpOnly: true,
  secure: process.env.COOKIE_SECURE === "true",
  sameSite: process.env.COOKIE_SAME_SITE || "lax",
  maxAge: refreshTokenTtlSeconds * 1000,
  path: "/api/auth",
};

export async function createTokensAndSession(userId, role) {
  const sessionId = createSessionId();
  const accessToken = createAccessToken(userId, role);
  const refreshToken = createRefreshToken(userId, sessionId);

  await redisClient.set(
    `refresh_session:${sessionId}`,
    hashToken(refreshToken),
    { EX: refreshTokenTtlSeconds },
  );

  return { accessToken, refreshToken };
}
import jwt from "jsonwebtoken";
import crypto from "node:crypto";

const issuer = "auth-node-service";
const audience = "auth-node-service-client";

export function createAccessToken(userId, role) {
  return jwt.sign(
    {
      sub: userId,
      type: "access",
      role,
    },
    process.env.ACCESS_TOKEN_SECRET,
    {
      expiresIn: process.env.ACCESS_TOKEN_TTL || "15m",
      issuer,
      audience,
    },
  );
}

export function createRefreshToken(userId, sessionId) {
  return jwt.sign(
    {
      sub: userId,
      jti: sessionId,
      type: "refresh",
      // Makes each rotated token unique, even when issued in the same second.
      nonce: crypto.randomUUID(),
    },
    process.env.REFRESH_TOKEN_SECRET,
    {
      expiresIn: `${process.env.REFRESH_TOKEN_TTL_SECONDS}s`,
      issuer,
      audience,
    },
  );
}

export function verifyRefreshToken(token) {
  return jwt.verify(token, process.env.REFRESH_TOKEN_SECRET, {
    issuer,
    audience,
    algorithms: ["HS256"],
  });
}

export function verifyAccessToken(token) {
  return jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, {
    issuer,
    audience,
    algorithms: ["HS256"],
  });
}

export function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function createSessionId() {
  return crypto.randomUUID();
}

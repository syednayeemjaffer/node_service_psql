import bcrypt from "bcrypt";
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { users } from "../db/schema.ts";
import { redisClient } from "../config/redis.js";
import { createMailTransport } from "../config/mailer.js";
import {
  createAccessToken,
  createSessionId,
  createRefreshToken,
  hashToken,
  verifyRefreshToken,
} from "../utils/tokens.js";
import {
  createTokensAndSession,
  refreshCookieOptions,
} from "../utils/auth-session.js";

const refreshTokenTtlSeconds = Number(process.env.REFRESH_TOKEN_TTL_SECONDS);

const refreshCookieOptions = {
  httpOnly: true,
  secure: process.env.COOKIE_SECURE === "true",
  sameSite: process.env.COOKIE_SAME_SITE || "lax",
  maxAge: refreshTokenTtlSeconds * 1000,
  path: "/api/auth",
};

function isValidEmail(email) {
  return typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function registrationOtpKey(email) {
  return `registration_otp:${email}`;
}

async function createTokensAndSession(userId, role) {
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

export async function requestRegistrationOtp(req, res, next) {
  try {
    const { email } = req.body ?? {};

    if (!isValidEmail(email)) {
      return res.status(400).json({
        success: false,
        message: "Provide a valid email address",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const [existingUser] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email already exists",
      });
    }

    const otpTtlSeconds = Number(
      process.env.REGISTRATION_OTP_TTL_SECONDS || 600,
    );

    if (!Number.isInteger(otpTtlSeconds) || otpTtlSeconds <= 0) {
      throw new Error(
        "REGISTRATION_OTP_TTL_SECONDS must be a positive integer",
      );
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpKey = registrationOtpKey(normalizedEmail);

    await redisClient.set(otpKey, hashToken(otp), { EX: otpTtlSeconds });

    try {
      const transport = createMailTransport();
      const from = process.env.SMTP_FROM || process.env.SMTP_USER;

      if (!from) {
        throw new Error("SMTP_FROM or SMTP_USER must be configured");
      }

      await transport.sendMail({
        from,
        to: normalizedEmail,
        subject: "Your account verification code",
        text: `Your verification code is ${otp}. It expires in ${Math.ceil(
          otpTtlSeconds / 60,
        )} minutes.`,
      });
    } catch (error) {
      await redisClient.del(otpKey);
      console.error("Registration OTP email failed:", error.message);

      return res.status(503).json({
        success: false,
        message: "Unable to send verification code. Try again later.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Verification code sent",
    });
  } catch (error) {
    return next(error);
  }
}

export async function register(req, res, next) {
  try {
    const { name, address = "", email, password, otp } = req.body ?? {};

    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.trim().length > 100 ||
      typeof address !== "string" ||
      address.trim().length > 250
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Provide a name (up to 100 characters) and an address (up to 250 characters)",
      });
    }

    if (!isValidEmail(email)) {
      return res.status(400).json({
        success: false,
        message: "Provide a valid email address",
      });
    }

    // bcrypt handles passwords up to 72 bytes.
    if (
      typeof password !== "string" ||
      password.length < 12 ||
      Buffer.byteLength(password, "utf8") > 72
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Password must be at least 12 characters and no more than 72 bytes",
      });
    }

    if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({
        success: false,
        message: "A valid 6-digit verification code is required",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const otpKey = registrationOtpKey(normalizedEmail);
    const storedOtpHash = await redisClient.get(otpKey);

    if (!storedOtpHash || storedOtpHash !== hashToken(otp)) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired verification code",
      });
    }

    const existingUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existingUsers.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Email already exists",
      });
    }

    // Store a hash instead of the original password.
    const hashedPassword = await bcrypt.hash(password, 12);

    // Check and consume the OTP atomically so it cannot verify two registrations.
    const otpConsumed = await redisClient.eval(
      `if redis.call("GET", KEYS[1]) == ARGV[1] then
         return redis.call("DEL", KEYS[1])
       else
         return 0
       end`,
      {
        keys: [otpKey],
        arguments: [hashToken(otp)],
      },
    );

    if (otpConsumed !== 1) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired verification code",
      });
    }

    // Return only safe fields; never send the password hash to the client.
    await db.insert(users).values({
      name: name.trim(),
      address: address.trim(),
      email: normalizedEmail,
      password: hashedPassword,
    });

    return res.status(201).json({
      success: true,
      message: "Account created. Please log in.",
    });
  } catch (error) {
    // PostgreSQL error code 23505 means a unique constraint was violated.
    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "Email already exists",
      });
    }

    return next(error);
  }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body ?? {};

    if (
      typeof email !== "string" ||
      !email.trim() ||
      typeof password !== "string" ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    const passwordMatches = user?.password
      ? await bcrypt.compare(password, user.password)
      : false;

    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    const { accessToken, refreshToken } = await createTokensAndSession(
      user.id,
      user.role,
    );

    res.cookie("refreshToken", refreshToken, refreshCookieOptions);

    return res.status(200).json({
      success: true,
      accessToken,
      user: {
        id: user.id,
        name: user.name,
        address: user.address,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function refresh(req, res, next) {
  try {
    const oldRefreshToken = req.cookies?.refreshToken;

    if (!oldRefreshToken) {
      return res.status(401).json({
        success: false,
        message: "Refresh token required",
      });
    }

    let payload;

    try {
      payload = verifyRefreshToken(oldRefreshToken);
    } catch {
      res.clearCookie("refreshToken", refreshCookieOptions);

      return res.status(401).json({
        success: false,
        message: "Invalid or expired refresh token",
      });
    }

    if (
      payload.type !== "refresh" ||
      typeof payload.sub !== "string" ||
      typeof payload.jti !== "string"
    ) {
      res.clearCookie("refreshToken", refreshCookieOptions);

      return res.status(401).json({
        success: false,
        message: "Invalid refresh token",
      });
    }

    const key = `refresh_session:${payload.jti}`;
    const storedTokenHash = await redisClient.get(key);

    if (storedTokenHash !== hashToken(oldRefreshToken)) {
      await redisClient.del(key);
      res.clearCookie("refreshToken", refreshCookieOptions);

      return res.status(401).json({
        success: false,
        message: "Refresh token is no longer valid",
      });
    }

    // Check that the user still exists and get their current role.
    const [user] = await db
      .select({
        id: users.id,
        role: users.role,
      })
      .from(users)
      .where(eq(users.id, payload.sub))
      .limit(1);

    if (!user) {
      await redisClient.del(key);
      res.clearCookie("refreshToken", refreshCookieOptions);

      return res.status(401).json({
        success: false,
        message: "User no longer exists",
      });
    }

    // Consume this session first. Only one refresh request can delete it.
    const deletedSessions = await redisClient.del(key);

    if (deletedSessions !== 1) {
      res.clearCookie("refreshToken", refreshCookieOptions);
      return res.status(401).json({
        success: false,
        message: "Refresh token is no longer valid",
      });
    }

    const { accessToken, refreshToken } = await createTokensAndSession(
      user.id,
      user.role,
    );

    res.cookie("refreshToken", refreshToken, refreshCookieOptions);

    return res.status(200).json({
      success: true,
      accessToken,
    });
  } catch (error) {
    return next(error);
  }
}

export async function logout(req, res, next) {
  try {
    const token = req.cookies?.refreshToken;

    if (token) {
      try {
        const payload = verifyRefreshToken(token);

        if (typeof payload.jti === "string") {
          await redisClient.del(`refresh_session:${payload.jti}`);
        }
      } catch {
        // The cookie is cleared even if the token is already invalid or expired.
      }
    }

    res.clearCookie("refreshToken", refreshCookieOptions);

    return res.status(200).json({
      success: true,
      message: "Logged out",
    });
  } catch (error) {
    return next(error);
  }
}

export async function getMe(req, res, next) {
  try {
    const [user] = await db
      .select({
        id: users.id,
        name: users.name,
        address: users.address,
        email: users.email,
        role: users.role,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, req.user.id))
      .limit(1);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    return res.status(200).json({
      success: true,
      user,
    });
  } catch (error) {
    return next(error);
  }
}

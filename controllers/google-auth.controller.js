import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { users } from "../db/schema.ts";
import { redisClient } from "../config/redis.js";
import { googleOAuthClient } from "../config/google-oauth.js";
import {
  createTokensAndSession,
  refreshCookieOptions,
} from "../utils/auth-session.js";

export async function startGoogleOAuth(req, res, next) {
  try {
    const state = crypto.randomBytes(32).toString("hex");

    await redisClient.set(`google_oauth_state:${state}`, "valid", {
      EX: 600,
    });

    const googleUrl = googleOAuthClient.generateAuthUrl({
      response_type: "code",
      scope: ["openid", "email", "profile"],
      state,
      prompt: "select_account",
    });

    return res.redirect(googleUrl);
  } catch (error) {
    return next(error);
  }
}

export async function googleCallback(req, res, next) {
  try {
    const { code, state, error } = req.query;

    if (error || typeof code !== "string" || typeof state !== "string") {
      return res.status(400).json({
        success: false,
        message: "Google sign-in was cancelled or could not be completed",
      });
    }

    // Consume the state once to prevent callback replay/CSRF.
    const savedState = await redisClient.getDel(`google_oauth_state:${state}`);

    if (!savedState) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired Google sign-in request",
      });
    }

    let googleProfile;

    try {
      const { tokens } = await googleOAuthClient.getToken(code);

      if (!tokens.id_token) {
        throw new Error("Google did not return an ID token");
      }

      const ticket = await googleOAuthClient.verifyIdToken({
        idToken: tokens.id_token,
        audience: process.env.GOOGLE_CLIENT_ID,
      });

      googleProfile = ticket.getPayload();
    } catch {
      return res.status(401).json({
        success: false,
        message: "Unable to verify your Google account",
      });
    }

    if (
      !googleProfile?.sub ||
      !googleProfile.email ||
      googleProfile.email_verified !== true
    ) {
      return res.status(401).json({
        success: false,
        message: "Google account email must be verified",
      });
    }

    const normalizedEmail = googleProfile.email.trim().toLowerCase();

    // First find an account already linked to this Google identity.
    let [user] = await db
      .select({
        id: users.id,
        role: users.role,
      })
      .from(users)
      .where(eq(users.googleId, googleProfile.sub))
      .limit(1);

    if (!user) {
      // If this verified email already has an account, link that account.
      const [emailUser] = await db
        .select({
          id: users.id,
          role: users.role,
          googleId: users.googleId,
        })
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);

      if (emailUser?.googleId && emailUser.googleId !== googleProfile.sub) {
        return res.status(409).json({
          success: false,
          message: "This email is linked to another Google account",
        });
      }

      if (emailUser) {
        [user] = await db
          .update(users)
          .set({ googleId: googleProfile.sub })
          .where(eq(users.id, emailUser.id))
          .returning({
            id: users.id,
            role: users.role,
          });
      } else {
        const name =
          googleProfile.name?.trim() ||
          normalizedEmail.split("@")[0];

        [user] = await db
          .insert(users)
          .values({
            name: name.slice(0, 100),
            email: normalizedEmail,
            password: null,
            googleId: googleProfile.sub,
          })
          .returning({
            id: users.id,
            role: users.role,
          });
      }
    }

    const { refreshToken } = await createTokensAndSession(
      user.id,
      user.role,
    );

    res.cookie("refreshToken", refreshToken, refreshCookieOptions);

    // Do not put either token in the redirect URL.
    const frontendUrl = new URL(
      "/",
      process.env.FRONTEND_ORIGIN || "http://localhost:5173",
    );
    frontendUrl.searchParams.set("oauth", "google-success");

    return res.redirect(frontendUrl.toString());
  } catch (error) {
    return next(error);
  }
}
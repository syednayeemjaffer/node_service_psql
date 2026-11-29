import nodemailer from "nodemailer";

export function createMailTransport() {
  const { SMTP_HOST, SMTP_USER, SMTP_PASSWORD } = process.env;

  if (!SMTP_HOST) {
    throw new Error("SMTP_HOST is not configured");
  }

  if (Boolean(SMTP_USER) !== Boolean(SMTP_PASSWORD)) {
    throw new Error("Configure both SMTP_USER and SMTP_PASSWORD, or neither");
  }

  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASSWORD } : undefined,
  });
}

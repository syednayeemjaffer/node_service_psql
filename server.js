import "dotenv/config";

import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import cors from "cors";

import { redisClient } from "./config/redis.js";
import { pool } from "./db/index.js";
import authRoutes from "./routes/auth.routes.js";
import requestLogger from "./middleware/request-logger.middleware.js";
import productRoutes from "./routes/product.routes.js";
import orderRoutes from "./routes/order.routes.js";

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Add security-related HTTP headers.
app.use(requestLogger);
app.use(helmet());

// Allow the frontend origin to send and receive the refresh-token cookie.
app.use(
  cors({
    origin: process.env.FRONTEND_ORIGIN || "http://localhost:5173",
    credentials: true,
  }),
);

// Parse incoming JSON request bodies.
app.use(express.json({ limit: "10kb" }));
app.use(cookieParser());

// Check that the API server is running.
app.get("/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Auth service is running",
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/orders", orderRoutes);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
});

// Keep the error handler after all routes so it can catch their errors.
app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }
  
  console.error(error);

  const statusCode = error.statusCode || 500;

  res.status(statusCode).json({
    success: false,
    message:
      statusCode < 500 ? error.message : "Internal server error",
  });
});

async function startServer() {
  try {
    const requiredEnv = [
      "DATABASE_URL",
      "REDIS_URL",
      "ACCESS_TOKEN_SECRET",
      "REFRESH_TOKEN_SECRET",
      "REFRESH_TOKEN_TTL_SECONDS",
    ];
    const missingEnv = requiredEnv.filter((name) => !process.env[name]);

    if (missingEnv.length > 0) {
      throw new Error(`Missing environment variables: ${missingEnv.join(", ")}`);
    }

    const refreshTtl = Number(process.env.REFRESH_TOKEN_TTL_SECONDS);
    if (!Number.isInteger(refreshTtl) || refreshTtl <= 0) {
      throw new Error("REFRESH_TOKEN_TTL_SECONDS must be a positive integer");
    }

    await pool.query("SELECT 1");
    console.log("PostgreSQL connected");

    await redisClient.connect();
    console.log("Redis connected");

    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error("Unable to start server:", error.message);
    if (redisClient.isOpen) {
      await redisClient.quit().catch(() => {});
    }
    await pool.end().catch(() => {});
    process.exit(1);
  }
}

startServer();

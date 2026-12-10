import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import router from "./routes";
import paymentsRouter from "./routes/payments";
import { logger } from "./lib/logger";

const app: Express = express();

// Trust the first proxy hop so express-rate-limit and req.ip see the real client IP
// (Replit deployments sit behind a reverse proxy).
app.set("trust proxy", 1);

const allowedOrigins = new Set<string>([
  "https://pbclubladder.com",
  "https://www.pbclubladder.com",
  // Extra origins for staging/Railway preview URLs, set via env var (comma-separated)
  ...( process.env.EXTRA_ALLOWED_ORIGINS
    ? process.env.EXTRA_ALLOWED_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean)
    : []
  ),
]);

const corsOptions = {
  origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
    // Allow same-origin / server-to-server / curl (no Origin header)
    if (!origin) return cb(null, true);
    if (allowedOrigins.has(origin)) return cb(null, true);
    // In non-production, allow Replit and localhost domains for local iteration.
    if (process.env.NODE_ENV !== "production") {
      if (
        origin.endsWith(".replit.dev") ||
        origin.endsWith(".replit.app") ||
        origin.startsWith("http://localhost") ||
        origin.startsWith("http://127.0.0.1")
      ) {
        return cb(null, true);
      }
    }
    cb(new Error(`Origin ${origin} is not allowed by CORS`));
  },
  credentials: true,
};

// Strict per-IP rate limits on auth endpoints to make brute-forcing impractical.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // 20 attempts per window per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Please wait a few minutes and try again." },
});

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors(corsOptions));

// Stripe webhook needs the raw body — mount it BEFORE express.json().
// The route itself uses express.raw() and is exposed at /api/payments/webhook.
app.use("/api", paymentsRouter);

// Logo uploads carry an image, so they get a larger body limit than the default.
app.use(/^\/api\/clubs\/[^/]+\/logo$/, express.json({ limit: "700kb" }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Rate-limit the brute-forceable auth endpoints.
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register", authLimiter);
app.use("/api/auth/forgot-password", authLimiter);
app.use("/api/auth/reset-password", authLimiter);

app.use("/api", router);

app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction): void => {
  if (res.headersSent) { next(err); return; }
  const code = err?.code ?? err?.cause?.code;
  if (code === "22P02") { res.status(404).json({ error: "Not found" }); return; }
  if (code === "22007" || code === "22008") { res.status(400).json({ error: "That date is not valid." }); return; }
  if (err?.type === "entity.too.large") { res.status(413).json({ error: "That file is too large." }); return; }
  if (err?.type === "entity.parse.failed") { res.status(400).json({ error: "The request could not be read." }); return; }
  if (String(err?.message ?? "").includes("not allowed by CORS")) { next(err); return; }
  (_req as any).log?.error({ err }, "Unhandled error");
  res.status(500).json({ error: "Something went wrong on our side. Please try again." });
});

export default app;

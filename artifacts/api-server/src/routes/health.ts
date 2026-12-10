import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { emailConfigured } from "../lib/email";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

// Standard /health alias for uptime monitors
router.get("/health", (_req, res) => {
  res.json({ status: "ok", email: emailConfigured() ? "configured" : "not configured" });
});

export default router;

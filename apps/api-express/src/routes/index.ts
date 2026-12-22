import { Router, Request, Response } from "express";
import { getHealth } from "../controllers/health.controller.js";
import {
  listScenarios,
  getScenario,
  createScenario,
  simulateScenario,
  simulateCustomScenario,
} from "../controllers/scenarios.controller.js";
import {
  getEnvironmentalData,
  getEnvironmentalSummary,
} from "../controllers/environmental.controller.js";
import {
  generateRecommendation,
  getRecommendation,
  listRecommendations,
} from "../controllers/recommendations.controller.js";
import { upload, uploadFile, listFiles, deleteFile } from "../controllers/files.controller.js";
import { handleChatMessage } from "../controllers/chat.controller.js";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";
import { AppError } from "../middleware/errorHandler.js";
import {
  analyzeInfraRequest,
  parseInfraRequest,
  simulateInfra,
  getTreeSpecies,
  getClimateRules,
  listInfraRequests,
  getInfraRequest,
  approveInfraRequest,
  deleteInfraRequest,
  listHistoricalProjects,
} from "../controllers/infra.controller.js";

const router = Router();

// ---- Lightweight Keep-Alive Ping (no DB/Redis calls) ----
router.get("/ping", (_req: Request, res: Response) => {
  res.status(200).send("ok");
});

// ---- Health Check ----
router.get("/health", getHealth);

// ---- Municipal Regions Registry (DB-derived) ----
router.get("/api/v1/regions", async (_req: Request, res: Response) => {
  const [sensorCount, histCount] = await Promise.all([
    pool.query("SELECT COUNT(*)::int AS cnt FROM environmental.data_points"),
    pool.query("SELECT COUNT(*)::int AS cnt FROM projects.historical"),
  ]);

  res.json({
    success: true,
    data: [
      {
        id: "pune-pcmc",
        name: "PCMC Municipal Area, Pune",
        state: "Maharashtra",
        basin: "Pavana-Mula-Indrayani Basin",
        primary_hazards: ["Urban Flash Flooding", "Urban Heat Island", "Groundwater Depletion"],
        budget_benchmark_crores: 50,
        baseline_rainfall_annual_mm: 1250,
        active_sensors: sensorCount.rows[0]?.cnt ?? 0,
        historical_projects: histCount.rows[0]?.cnt ?? 0,
      },
    ],
  });
});

// ---- Municipal File & Document Ingestion ----
router.post("/api/v1/files/upload", upload.single("file"), uploadFile);
router.get("/api/v1/files", listFiles);
router.delete("/api/v1/files/:id", deleteFile);

// ---- Decision Intelligence AI Chat ----
router.post("/api/v1/chat", handleChatMessage);
router.post("/api/v1/decision/chat", handleChatMessage);

// ---- Environmental Data Points ----
router.get("/api/v1/environmental/data", getEnvironmentalData);
router.get("/api/v1/environmental/summary", getEnvironmentalSummary);

// ---- Intervention Scenarios ----
router.get("/api/v1/scenarios", listScenarios);
router.post("/api/v1/scenarios", createScenario);
router.get("/api/v1/scenarios/:id", getScenario);
router.post("/api/v1/scenarios/:id/simulate", simulateScenario);
router.post("/api/v1/scenarios/simulate", simulateCustomScenario);

// ---- Decision Recommendations ----
router.get("/api/v1/recommendations", listRecommendations);
router.post("/api/v1/recommendations/generate", generateRecommendation);
router.get("/api/v1/recommendations/:id", getRecommendation);

// Direct optimization evaluation proxy
router.post("/api/v1/decision/recommend", async (req: Request, res: Response) => {
  const mlRes = await fetch(`${env.ML_SERVICE_URL}/optimization/recommend`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req.body),
    signal: AbortSignal.timeout(10000),
  });
  if (!mlRes.ok) {
    throw new AppError(mlRes.status, await mlRes.text());
  }
  const data = await mlRes.json();
  res.json({ success: true, data });
});

// ---- Full Decision Intelligence Pipeline ----
router.post("/api/v1/decision/pipeline", async (req: Request, res: Response) => {
  const mlRes = await fetch(`${env.ML_SERVICE_URL}/api/v1/decision/pipeline`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req.body),
    signal: AbortSignal.timeout(15000),
  });
  if (!mlRes.ok) {
    throw new AppError(mlRes.status, await mlRes.text());
  }
  const data = await mlRes.json();
  res.json({ success: true, data });
});

// ---- PCMC Infrastructure Decision Intelligence ----
router.post("/api/v1/infra/analyze", analyzeInfraRequest);
router.post("/api/v1/infra/parse", parseInfraRequest);
router.post("/api/v1/infra/simulate", simulateInfra);
router.get("/api/v1/infra/requests", listInfraRequests);
router.get("/api/v1/infra/requests/:id", getInfraRequest);
router.post("/api/v1/infra/requests/:id/approve", approveInfraRequest);
router.delete("/api/v1/infra/requests/:id", deleteInfraRequest);
router.get("/api/v1/infra/historical", listHistoricalProjects);
router.get("/api/v1/infra/tree-species", getTreeSpecies);
router.get("/api/v1/infra/climate-rules/:projectType", getClimateRules);

export default router;

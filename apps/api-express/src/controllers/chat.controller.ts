import { Request, Response } from "express";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";
import { AppError } from "../middleware/errorHandler.js";

interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

interface ChatRequestBody {
  message: string;
  history?: ChatMessage[];
  region?: string;
  budget?: number;
  priorities?: string[];
  active_project?: Record<string, unknown>;
}

export async function handleChatMessage(req: Request, res: Response): Promise<void> {
  const {
    message,
    history = [],
    region = "PCMC Municipal Area, Pune",
    budget = 25,
    priorities = [],
    active_project,
  } = req.body as ChatRequestBody;

  if (!message || typeof message !== "string" || !message.trim()) {
    res.status(400).json({ success: false, error: "A message string is required." });
    return;
  }

  const filesRes = await pool.query(
    "SELECT original_name FROM environmental.uploaded_files ORDER BY uploaded_at DESC LIMIT 10",
  );
  const fileNames = filesRes.rows.map((r: any) => r.original_name);

  let mlRes: globalThis.Response;
  try {
    mlRes = await fetch(`${env.ML_SERVICE_URL}/api/v1/decision/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        history,
        region,
        budget,
        priorities,
        uploaded_files_context: fileNames,
        active_project,
      }),
      signal: AbortSignal.timeout(45000),
    });
  } catch (err: any) {
    throw new AppError(502, `ML Chat service unavailable: ${err.message}`);
  }

  if (!mlRes.ok) {
    throw new AppError(mlRes.status, await mlRes.text());
  }

  const mlData = (await mlRes.json()) as any;
  res.json({
    success: true,
    data: {
      reply: mlData.reply,
      metrics: mlData.metrics,
      suggestedFollowups: mlData.suggested_followups,
      structured_intent: mlData.structured_intent,
      region: mlData.region,
      budget: mlData.budget,
      timestamp: mlData.timestamp,
    },
  });
}

import { Request, Response } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";
import { AppError } from "../middleware/errorHandler.js";

const analyzeSchema = z.object({
  raw_request: z.string().min(3, "Project request text is required"),
  officer_name: z.string().min(1).default("PCMC Officer"),
  officer_email: z.string().email().optional(),
});

const approveSchema = z.object({
  candidate_id: z.string().uuid().optional(),
  rank: z.number().int().positive().optional(),
  officer_name: z.string().min(1).default("PCMC Officer"),
  approval_notes: z.string().optional(),
});

function formatRequestRow(reqRow: any, candRows: any[], chosenRow?: any) {
  const candidates = candRows.map((c) => ({
    id: c.id,
    rank: c.candidate_rank,
    is_recommended: Boolean(c.is_recommended),
    design_title: c.design_title || c.design_summary,
    road_width_increase_m: c.road_width_increase_m !== null ? Number(c.road_width_increase_m) : undefined,
    tree_strip_width_m: c.tree_strip_width_m !== null ? Number(c.tree_strip_width_m) : undefined,
    tree_species: c.tree_species_name || undefined,
    tree_species_id: c.tree_species_id || undefined,
    permeable_paving_pct: c.permeable_paving_pct !== null ? Number(c.permeable_paving_pct) : 0,
    estimated_cost_crores: Number(c.estimated_cost_crores),
    cost_headroom_crores: c.cost_headroom_crores !== null ? Number(c.cost_headroom_crores) : undefined,
    heat_reduction_c: Number(c.heat_reduction_c),
    traffic_change_pct: Number(c.traffic_change_pct),
    carbon_offset_t_per_yr: Number(c.carbon_offset_t_per_yr),
    flood_risk_change_pct: Number(c.flood_risk_change_pct),
    trees_count: c.trees_count !== null ? Number(c.trees_count) : 0,
    brief: c.nugen_ai_brief || c.design_summary || "",
    score: c.overall_score !== null ? Number(c.overall_score) : undefined,
  }));

  const recommended = candidates.find((c) => c.is_recommended) || candidates[0] || undefined;

  return {
    success: true,
    request_id: reqRow.id,
    status: reqRow.status,
    officer_name: reqRow.officer_name,
    raw_request: reqRow.raw_request,
    created_at: reqRow.created_at,
    approved_candidate_id: chosenRow?.candidate_id || null,
    approved_at: chosenRow?.approved_at || null,
    approved_by: chosenRow?.officer_name || null,
    parsed_request: {
      project_type: reqRow.project_type,
      location_description: reqRow.location_description,
      budget_crores: reqRow.budget_crores !== null ? Number(reqRow.budget_crores) : undefined,
      deadline_months: reqRow.deadline_months !== null ? Number(reqRow.deadline_months) : undefined,
      green_infra_requested: Boolean(reqRow.green_infra_requested),
      special_constraints: reqRow.special_constraints || {},
    },
    location: reqRow.location_meta || {},
    climate_rules_applied: reqRow.climate_rules || {},
    summary: reqRow.summary || "",
    candidates,
    recommended,
  };
}

/**
 * POST /api/v1/infra/analyze
 * Full pipeline: ML analysis -> persist projects.requests + decisions.project_candidates
 */
export async function analyzeInfraRequest(req: Request, res: Response): Promise<void> {
  const payload = analyzeSchema.parse(req.body);

  let mlRes: globalThis.Response;
  try {
    mlRes = await fetch(`${env.ML_SERVICE_URL}/api/v1/infra/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30000),
    });
  } catch (err: any) {
    throw new AppError(502, `ML Decision Engine unavailable: ${err.message}`);
  }

  if (!mlRes.ok) {
    const errText = await mlRes.text();
    throw new AppError(mlRes.status, errText || "ML Decision Engine analysis failed");
  }

  const mlData = (await mlRes.json()) as any;
  if (!mlData.success) {
    throw new AppError(400, mlData.error || "Analysis did not succeed");
  }

  const parsed = mlData.parsed_request || {};
  const loc = mlData.location || {};
  const startCoords = Array.isArray(loc.start_coords) && loc.start_coords.length === 2 ? loc.start_coords : null;
  const endCoords = Array.isArray(loc.end_coords) && loc.end_coords.length === 2 ? loc.end_coords : null;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Avoid duplicate clutter when re-running an identical unapproved proposal
    await client.query(
      `DELETE FROM projects.requests
       WHERE status != 'approved'
         AND LOWER(COALESCE(location_description, '')) = LOWER($1)
         AND project_type = $2
         AND COALESCE(budget_crores, -1) = COALESCE($3::numeric, -1)`,
      [
        parsed.location_description || loc.corridor || "PCMC Area",
        parsed.project_type || "road",
        parsed.budget_crores ?? null,
      ],
    );

    const reqInsert = await client.query(
      `INSERT INTO projects.requests (
        officer_name, officer_email, raw_request, project_type, location_description,
        start_point, end_point, budget_crores, deadline_months, green_infra_requested,
        special_constraints, location_meta, climate_rules, summary, status
      ) VALUES (
        $1, $2, $3, $4, $5,
        CASE WHEN $6::float IS NOT NULL AND $7::float IS NOT NULL THEN ST_SetSRID(ST_MakePoint($6, $7), 4326) ELSE NULL END,
        CASE WHEN $8::float IS NOT NULL AND $9::float IS NOT NULL THEN ST_SetSRID(ST_MakePoint($8, $9), 4326) ELSE NULL END,
        $10, $11, $12, $13, $14, $15, $16, 'complete'
      ) RETURNING *`,
      [
        payload.officer_name,
        payload.officer_email ?? null,
        payload.raw_request,
        parsed.project_type || "road",
        parsed.location_description || loc.corridor || "PCMC Area",
        startCoords ? startCoords[0] : null,
        startCoords ? startCoords[1] : null,
        endCoords ? endCoords[0] : null,
        endCoords ? endCoords[1] : null,
        parsed.budget_crores ?? null,
        parsed.deadline_months ?? null,
        parsed.green_infra_requested ?? true,
        JSON.stringify(parsed.special_constraints || {}),
        JSON.stringify(loc),
        JSON.stringify(mlData.climate_rules_applied || {}),
        mlData.summary || "",
      ],
    );

    const savedReq = reqInsert.rows[0];
    const savedCandidates: any[] = [];

    for (const c of mlData.candidates || []) {
      const candInsert = await client.query(
        `INSERT INTO decisions.project_candidates (
          request_id, candidate_rank, design_title, design_summary,
          road_width_increase_m, tree_strip_width_m, tree_species_id, tree_species_name,
          trees_count, permeable_paving_pct, estimated_cost_crores, cost_headroom_crores,
          flood_risk_change_pct, heat_reduction_c, traffic_change_pct, carbon_offset_t_per_yr,
          implementation_months, resilience_score, environment_score, cost_score, overall_score,
          nugen_ai_brief, is_recommended
        ) VALUES (
          $1, $2, $3, $4,
          $5, $6, $7, $8,
          $9, $10, $11, $12,
          $13, $14, $15, $16,
          $17, $18, $19, $20, $21,
          $22, $23
        ) RETURNING *`,
        [
          savedReq.id,
          c.rank ?? 1,
          c.design_title || `Option ${c.rank ?? 1}`,
          c.design_title || c.brief || "",
          c.road_width_increase_m ?? 0,
          c.tree_strip_width_m ?? 0,
          c.tree_species_id ?? null,
          c.tree_species ?? null,
          c.trees_count ?? 0,
          c.permeable_paving_pct ?? 0,
          c.estimated_cost_crores ?? 0,
          c.cost_headroom_crores ?? null,
          c.flood_risk_change_pct ?? 0,
          c.heat_reduction_c ?? 0,
          c.traffic_change_pct ?? 0,
          c.carbon_offset_t_per_yr ?? 0,
          parsed.deadline_months ?? 12,
          c.flood_score ?? null,
          c.heat_score ?? null,
          c.cost_score ?? null,
          c.score ?? null,
          c.brief || "",
          Boolean(c.is_recommended),
        ],
      );
      savedCandidates.push(candInsert.rows[0]);
    }

    await client.query("COMMIT");

    res.status(201).json(formatRequestRow(savedReq, savedCandidates));
  } catch (dbErr) {
    await client.query("ROLLBACK");
    throw dbErr;
  } finally {
    client.release();
  }
}

/**
 * GET /api/v1/infra/requests
 * List persisted project requests with candidates & approval state
 */
export async function listInfraRequests(_req: Request, res: Response): Promise<void> {
  const reqRes = await pool.query(
    `SELECT * FROM projects.requests ORDER BY created_at DESC LIMIT 20`,
  );

  if (reqRes.rows.length === 0) {
    res.json({ success: true, data: [] });
    return;
  }

  const ids = reqRes.rows.map((r) => r.id);
  const [candRes, chosenRes] = await Promise.all([
    pool.query(
      `SELECT * FROM decisions.project_candidates WHERE request_id = ANY($1::uuid[]) ORDER BY candidate_rank ASC`,
      [ids],
    ),
    pool.query(
      `SELECT DISTINCT ON (request_id) * FROM decisions.chosen WHERE request_id = ANY($1::uuid[]) ORDER BY request_id, approved_at DESC`,
      [ids],
    ),
  ]);

  const candByReq = new Map<string, any[]>();
  for (const c of candRes.rows) {
    const list = candByReq.get(c.request_id) || [];
    list.push(c);
    candByReq.set(c.request_id, list);
  }

  const chosenByReq = new Map<string, any>();
  for (const ch of chosenRes.rows) {
    chosenByReq.set(ch.request_id, ch);
  }

  const formatted = reqRes.rows.map((r) =>
    formatRequestRow(r, candByReq.get(r.id) || [], chosenByReq.get(r.id)),
  );

  res.json({ success: true, data: formatted });
}

/**
 * GET /api/v1/infra/requests/:id
 */
export async function getInfraRequest(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const reqRes = await pool.query(`SELECT * FROM projects.requests WHERE id = $1`, [id]);
  if (reqRes.rowCount === 0) throw new AppError(404, "Project request not found");

  const [candRes, chosenRes] = await Promise.all([
    pool.query(
      `SELECT * FROM decisions.project_candidates WHERE request_id = $1 ORDER BY candidate_rank ASC`,
      [id],
    ),
    pool.query(
      `SELECT * FROM decisions.chosen WHERE request_id = $1 ORDER BY approved_at DESC LIMIT 1`,
      [id],
    ),
  ]);

  res.json(formatRequestRow(reqRes.rows[0], candRes.rows, chosenRes.rows[0]));
}

/**
 * POST /api/v1/infra/requests/:id/approve
 * Persists official approval into decisions.chosen & updates projects.requests.status
 */
export async function approveInfraRequest(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const body = approveSchema.parse(req.body);

  const reqCheck = await pool.query(`SELECT id FROM projects.requests WHERE id = $1`, [id]);
  if (reqCheck.rowCount === 0) throw new AppError(404, "Project request not found");

  let candQuery;
  if (body.candidate_id) {
    candQuery = await pool.query(
      `SELECT * FROM decisions.project_candidates WHERE id = $1 AND request_id = $2`,
      [body.candidate_id, id],
    );
  } else {
    candQuery = await pool.query(
      `SELECT * FROM decisions.project_candidates WHERE request_id = $1 AND candidate_rank = $2`,
      [id, body.rank ?? 1],
    );
  }

  if (candQuery.rowCount === 0) {
    throw new AppError(404, "Candidate design not found for this request");
  }

  const candidate = candQuery.rows[0];
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const chosen = await client.query(
      `INSERT INTO decisions.chosen (request_id, candidate_id, officer_name, approval_notes)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [id, candidate.id, body.officer_name, body.approval_notes ?? null],
    );
    await client.query(
      `UPDATE projects.requests SET status = 'approved' WHERE id = $1`,
      [id],
    );
    await client.query("COMMIT");

    res.status(201).json({
      success: true,
      data: {
        chosen_id: chosen.rows[0].id,
        request_id: id,
        candidate_id: candidate.id,
        rank: candidate.candidate_rank,
        officer_name: chosen.rows[0].officer_name,
        approved_at: chosen.rows[0].approved_at,
      },
    });
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/**
 * DELETE /api/v1/infra/requests/:id
 */
export async function deleteInfraRequest(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  await pool.query(`DELETE FROM decisions.chosen WHERE request_id = $1`, [id]);
  const del = await pool.query(`DELETE FROM projects.requests WHERE id = $1 RETURNING id`, [id]);
  if (del.rowCount === 0) throw new AppError(404, "Project request not found");
  res.json({ success: true, id });
}

/**
 * GET /api/v1/infra/historical
 * Returns completed PCMC projects from projects.historical with GeoJSON LineString
 */
export async function listHistoricalProjects(_req: Request, res: Response): Promise<void> {
  const result = await pool.query(`
    SELECT
      id,
      project_name,
      project_type,
      location_description,
      ward_no,
      ST_AsGeoJSON(geometry)::json AS geometry,
      length_km::float,
      budget_crores::float,
      actual_cost_crores::float,
      duration_months,
      trees_planted,
      heat_reduction_c::float,
      traffic_change_pct::float,
      flood_risk_change_pct::float,
      carbon_offset_t_per_yr::float,
      completed_at,
      notes
    FROM projects.historical
    ORDER BY completed_at DESC
  `);

  res.json({ success: true, data: result.rows });
}

/**
 * POST /api/v1/infra/parse
 */
export async function parseInfraRequest(req: Request, res: Response): Promise<void> {
  const mlRes = await fetch(`${env.ML_SERVICE_URL}/api/v1/infra/parse`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req.body),
    signal: AbortSignal.timeout(10000),
  });
  if (!mlRes.ok) {
    throw new AppError(mlRes.status, await mlRes.text());
  }
  res.json(await mlRes.json());
}

/**
 * POST /api/v1/infra/simulate
 */
export async function simulateInfra(req: Request, res: Response): Promise<void> {
  let mlRes: globalThis.Response;
  try {
    mlRes = await fetch(`${env.ML_SERVICE_URL}/api/v1/infra/simulate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req.body),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err: any) {
    throw new AppError(502, `ML Simulator unavailable: ${err.message}`);
  }

  if (!mlRes.ok) {
    throw new AppError(mlRes.status, await mlRes.text());
  }
  res.json(await mlRes.json());
}

/**
 * GET /api/v1/infra/tree-species
 */
export async function getTreeSpecies(_req: Request, res: Response): Promise<void> {
  const result = await pool.query(`
    SELECT
      id,
      species_name,
      local_name,
      cost_per_sapling_inr::float AS cost_per_sapling,
      mature_canopy_radius_m::float AS canopy_radius_m,
      heat_reduction_factor::float AS heat_factor,
      co2_sequestration_kg_per_yr::float AS co2_kg_yr,
      water_requirement_lt_per_day::float AS water_lt_day,
      suitable_for_roads,
      suitable_for_metro,
      native_to_maharashtra
    FROM infrastructure.tree_species
    ORDER BY heat_reduction_factor DESC
  `);

  const data = result.rows.map((r) => {
    const shortName = (r.local_name || r.species_name).split("/")[0].trim();
    return {
      ...r,
      slug: shortName.toLowerCase().replace(/\s+/g, "_"),
      name: shortName,
    };
  });

  res.json({ success: true, data });
}

/**
 * GET /api/v1/infra/climate-rules/:projectType
 */
export async function getClimateRules(req: Request, res: Response): Promise<void> {
  const { projectType } = req.params;
  const result = await pool.query(
    `
    SELECT
      rule_name,
      project_type,
      min_tree_strip_m::float,
      min_green_cover_pct::float,
      max_impervious_pct::float,
      max_road_width_m::float,
      required_permeable_paving_pct::float AS required_permeable_pct,
      min_carbon_offset_t_per_km::float,
      max_flood_risk_increase_pct::float,
      notes
    FROM climate.rules
    WHERE project_type = $1
    LIMIT 1
    `,
    [projectType],
  );
  if (result.rowCount === 0) {
    throw new AppError(404, `No climate rules found for project type '${projectType}'`);
  }
  res.json({ success: true, project_type: projectType, rules: result.rows[0] });
}

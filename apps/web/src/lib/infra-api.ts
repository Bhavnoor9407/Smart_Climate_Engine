// PCMC Infrastructure API client (backed by Express + PostgreSQL + FastAPI)

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export interface InfraRequest {
  raw_request: string;
  officer_name: string;
  officer_email?: string;
}

export interface ParsedRequest {
  project_type: string;
  location_description: string;
  start_location?: string;
  end_location?: string;
  budget_crores?: number;
  deadline_months?: number;
  green_infra_requested: boolean;
  road_width_target_m?: number;
  special_constraints: Record<string, unknown>;
}

export interface NearbySensor {
  source: string;
  variable: string;
  value: number;
  unit: string;
  distance_km: number;
}

export interface DesignCandidate {
  id?: string;
  rank: number;
  is_recommended: boolean;
  design_title?: string;
  road_width_increase_m?: number;
  tree_strip_width_m?: number;
  tree_species?: string;
  tree_species_id?: string;
  permeable_paving_pct?: number;
  estimated_cost_crores: number;
  cost_headroom_crores?: number;
  heat_reduction_c: number;
  traffic_change_pct: number;
  carbon_offset_t_per_yr: number;
  flood_risk_change_pct: number;
  trees_count?: number;
  brief: string;
  score?: number;
}

export interface AnalysisResult {
  success: boolean;
  error?: string;
  request_id?: string;
  status?: string;
  officer_name?: string;
  raw_request?: string;
  created_at?: string;
  approved_candidate_id?: string | null;
  approved_at?: string | null;
  approved_by?: string | null;
  parsed_request?: ParsedRequest;
  location?: {
    corridor?: string;
    start_coords?: [number, number] | null;
    end_coords?: [number, number] | null;
    estimated_length_km?: number;
    uhi_baseline_severity_c?: number;
    flood_vulnerability?: string;
    nearby_sensors?: NearbySensor[];
  };
  climate_rules_applied?: Record<string, unknown>;
  candidates: DesignCandidate[];
  recommended?: DesignCandidate;
  summary?: string;
}

export interface TreeSpecies {
  id: string;
  slug: string;
  name: string;
  species_name: string;
  local_name: string;
  cost_per_sapling: number;
  canopy_radius_m: number;
  heat_factor: number;
  co2_kg_yr: number;
  water_lt_day: number;
  suitable_for_roads: boolean;
  suitable_for_metro: boolean;
  native_to_maharashtra: boolean;
}

export interface HistoricalProject {
  id: string;
  project_name: string;
  project_type: string;
  location_description: string;
  ward_no: string;
  geometry: {
    type: "LineString";
    coordinates: [number, number][];
  } | null;
  length_km: number;
  budget_crores: number;
  actual_cost_crores: number;
  duration_months: number;
  trees_planted: number;
  heat_reduction_c: number;
  traffic_change_pct: number | null;
  flood_risk_change_pct: number | null;
  carbon_offset_t_per_yr: number;
  completed_at: string;
  notes: string;
}

export interface SimulateInput {
  project_type: string;
  length_km: number;
  area_hectares?: number;
  spatial_form?: "corridor" | "site";
  custom_label?: string;
  budget_crores: number;
  deadline_months?: number;
  green_infra_requested: boolean;
  road_width_target_m?: number;
  tree_strip_width_m?: number;
  permeable_paving_pct?: number;
  tree_species?: string;
  weights: {
    priority_flood: number;
    priority_heat: number;
    priority_traffic: number;
    priority_cost: number;
  };
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json.error || json.detail || `Request failed (${res.status})`);
  }
  return json as T;
}

export const infraApi = {
  analyze(payload: InfraRequest): Promise<AnalysisResult> {
    return requestJson<AnalysisResult>(`${API_BASE}/api/v1/infra/analyze`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  listRequests(): Promise<{ success: boolean; data: AnalysisResult[] }> {
    return requestJson(`${API_BASE}/api/v1/infra/requests`);
  },

  deleteRequest(requestId: string): Promise<{ success: boolean; id: string }> {
    return requestJson(`${API_BASE}/api/v1/infra/requests/${requestId}`, {
      method: "DELETE",
    });
  },

  approveRequest(
    requestId: string,
    payload: { candidate_id?: string; rank?: number; officer_name: string; approval_notes?: string },
  ): Promise<{
    success: boolean;
    data: { chosen_id: string; request_id: string; candidate_id: string; rank: number; approved_at: string };
  }> {
    return requestJson(`${API_BASE}/api/v1/infra/requests/${requestId}/approve`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  simulate(payload: SimulateInput): Promise<{ success: boolean; data: { candidates: DesignCandidate[] } }> {
    return requestJson(`${API_BASE}/api/v1/infra/simulate`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getTreeSpecies(): Promise<{ success: boolean; data: TreeSpecies[] }> {
    return requestJson(`${API_BASE}/api/v1/infra/tree-species`);
  },

  getHistoricalProjects(): Promise<{ success: boolean; data: HistoricalProject[] }> {
    return requestJson(`${API_BASE}/api/v1/infra/historical`);
  },

  getClimateRules(projectType: string): Promise<{ success: boolean; rules: Record<string, unknown> }> {
    return requestJson(`${API_BASE}/api/v1/infra/climate-rules/${projectType}`);
  },
};

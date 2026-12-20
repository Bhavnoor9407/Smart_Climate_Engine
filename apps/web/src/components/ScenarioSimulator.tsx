"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { RefreshCw, ArrowRight, AlertCircle } from "lucide-react";
import {
  infraApi,
  type AnalysisResult,
  type DesignCandidate,
  type TreeSpecies,
} from "../lib/infra-api";

interface ScenarioSimulatorProps {
  activeProject?: AnalysisResult | null;
  onNavigateToChat?: (query: string) => void;
}

const SITE_TYPES = new Set(["park", "campus", "ecological"]);

export function ScenarioSimulator({ activeProject, onNavigateToChat }: ScenarioSimulatorProps) {
  const parsed = activeProject?.parsed_request;
  const recommended = activeProject?.recommended;

  const [projectType, setProjectType] = useState<string>(parsed?.project_type || "corridor");
  const [customLabel, setCustomLabel] = useState<string>("Civic Infrastructure Project");
  const [customSpatialForm, setCustomSpatialForm] = useState<"corridor" | "site">("corridor");
  const [corridorName, setCorridorName] = useState<string>(
    parsed?.location_description || "PCMC Project Site / Corridor",
  );
  const [lengthKm, setLengthKm] = useState<number>(activeProject?.location?.estimated_length_km || 1.5);
  const [areaHectares, setAreaHectares] = useState<number>(2.5);
  const [widthIncreaseM, setWidthIncreaseM] = useState<number>(
    recommended?.road_width_increase_m || parsed?.road_width_target_m || 4.0,
  );
  const [treeStripWidthM, setTreeStripWidthM] = useState<number>(
    recommended?.tree_strip_width_m ?? 2.0,
  );
  const [permeablePavingPct, setPermeablePavingPct] = useState<number>(
    recommended?.permeable_paving_pct ?? 25,
  );
  const [budgetCr, setBudgetCr] = useState<number>(parsed?.budget_crores || 25);

  const [speciesList, setSpeciesList] = useState<TreeSpecies[]>([]);
  const [selectedSpecies, setSelectedSpecies] = useState<string>(
    recommended?.tree_species || "",
  );

  // Objective weights (0-100)
  const [floodWeight, setFloodWeight] = useState<number>(25);
  const [heatWeight, setHeatWeight] = useState<number>(30);
  const [trafficWeight, setTrafficWeight] = useState<number>(25);
  const [costWeight, setCostWeight] = useState<number>(20);

  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [simCandidates, setSimCandidates] = useState<DesignCandidate[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isSiteBased =
    SITE_TYPES.has(projectType) || (projectType === "custom" && customSpatialForm === "site");

  // Load tree species catalog from PostgreSQL via Express
  useEffect(() => {
    infraApi
      .getTreeSpecies()
      .then((res) => {
        if (res.data && res.data.length > 0) {
          setSpeciesList(res.data);
          setSelectedSpecies((prev) => prev || res.data[0].slug);
        }
      })
      .catch((err) => {
        console.error("Failed to fetch tree species:", err);
      });
  }, []);

  const runSimulation = useCallback(async () => {
    setIsSimulating(true);
    setError(null);
    try {
      const totalW = Math.max(1, floodWeight + heatWeight + trafficWeight + costWeight);
      const effectiveForm: "corridor" | "site" = isSiteBased ? "site" : "corridor";
      const res = await infraApi.simulate({
        project_type: projectType,
        length_km: lengthKm,
        area_hectares: isSiteBased ? areaHectares : undefined,
        spatial_form: effectiveForm,
        custom_label: projectType === "custom" ? customLabel.trim() || "Custom Infrastructure" : undefined,
        budget_crores: budgetCr,
        green_infra_requested: treeStripWidthM > 0,
        road_width_target_m: projectType === "road" ? widthIncreaseM : undefined,
        tree_strip_width_m: treeStripWidthM,
        permeable_paving_pct: permeablePavingPct,
        tree_species: selectedSpecies || undefined,
        weights: {
          priority_flood: floodWeight / totalW,
          priority_heat: heatWeight / totalW,
          priority_traffic: trafficWeight / totalW,
          priority_cost: costWeight / totalW,
        },
      });
      if (res.data?.candidates?.length > 0) {
        setSimCandidates(res.data.candidates);
        setSelectedIdx(0);
      } else {
        setSimCandidates([]);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Simulation request failed.");
    } finally {
      setIsSimulating(false);
    }
  }, [
    projectType,
    customLabel,
    isSiteBased,
    lengthKm,
    areaHectares,
    widthIncreaseM,
    treeStripWidthM,
    permeablePavingPct,
    budgetCr,
    selectedSpecies,
    floodWeight,
    heatWeight,
    trafficWeight,
    costWeight,
  ]);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      void runSimulation();
    }, 250);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [runSimulation]);

  const simCandidate = simCandidates[selectedIdx] || simCandidates[0] || null;
  const headroom =
    simCandidate?.cost_headroom_crores ??
    (simCandidate ? budgetCr - simCandidate.estimated_cost_crores : 0);
  const scorePct = simCandidate?.score !== undefined ? Math.round(simCandidate.score * 100) : null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="max-w-xl">
          <p className="page-kicker">Simulate</p>
          <h1 className="page-title mt-1">Try a different design</h1>
          <p className="text-sm text-notion-secondary mt-2 leading-relaxed">
            Pick a broad infrastructure model or a custom project type, adjust parameters, and compare generated options.
          </p>
        </div>

        <button
          type="button"
          onClick={runSimulation}
          disabled={isSimulating}
          className="btn-quiet px-3 py-1.5 text-xs flex items-center gap-1.5 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSimulating ? "animate-spin" : ""}`} />
          <span>{isSimulating ? "Updating…" : "Recalculate"}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Controls Column */}
        <div className="lg:col-span-2 space-y-5">
          {/* Parameters */}
          <div className="panel p-5 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-notion-secondary mb-1.5">
                  Project Category
                </label>
                <select
                  value={projectType}
                  onChange={(e) => setProjectType(e.target.value)}
                  className="field w-full px-3 py-2 text-sm cursor-pointer"
                >
                  <optgroup label="Broad Infrastructure Models">
                    <option value="corridor">Linear Corridor / Street / Transit</option>
                    <option value="campus">Civic Site / Campus / Building</option>
                    <option value="water_infra">Water / Drainage / Utility Network</option>
                    <option value="ecological">Green Zone / Riverfront / Wetland</option>
                    <option value="custom">Custom Infrastructure Project…</option>
                  </optgroup>
                  <optgroup label="PCMC Specific Presets">
                    <option value="road">Road Widening</option>
                    <option value="metro">Metro Corridor</option>
                    <option value="drainage">Storm Drainage</option>
                    <option value="park">Urban Sponge Park</option>
                    <option value="bridge">Bridge / Crossing</option>
                    <option value="water_line">Water Supply Line</option>
                  </optgroup>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-notion-secondary mb-1.5">
                  Project Location / Name
                </label>
                <input
                  type="text"
                  value={corridorName}
                  onChange={(e) => setCorridorName(e.target.value)}
                  className="field w-full px-3 py-2 text-sm"
                />
              </div>

              {projectType === "custom" && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-notion-secondary mb-1.5">
                      Custom Project Type
                    </label>
                    <input
                      type="text"
                      value={customLabel}
                      onChange={(e) => setCustomLabel(e.target.value)}
                      placeholder="e.g. Bus Terminal, Hospital Campus, Cycle Track"
                      className="field w-full px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-notion-secondary mb-1.5">
                      Spatial Footprint
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setCustomSpatialForm("corridor")}
                        className={`px-3 py-2 rounded-md border text-xs cursor-pointer ${
                          customSpatialForm === "corridor"
                            ? "bg-accent-soft text-accent border-accent/30 font-medium"
                            : "field text-notion-secondary"
                        }`}
                      >
                        Linear (km)
                      </button>
                      <button
                        type="button"
                        onClick={() => setCustomSpatialForm("site")}
                        className={`px-3 py-2 rounded-md border text-xs cursor-pointer ${
                          customSpatialForm === "site"
                            ? "bg-accent-soft text-accent border-accent/30 font-medium"
                            : "field text-notion-secondary"
                        }`}
                      >
                        Site Area (ha)
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {isSiteBased ? (
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-notion-secondary">Site Area</span>
                    <span className="font-mono text-notion-text">{areaHectares} ha</span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="25.0"
                    step="0.5"
                    value={areaHectares}
                    onChange={(e) => setAreaHectares(Number(e.target.value))}
                    className="w-full appearance-none cursor-pointer"
                  />
                </div>
              ) : (
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-notion-secondary">Corridor Length</span>
                    <span className="font-mono text-notion-text">{lengthKm} km</span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="10.0"
                    step="0.1"
                    value={lengthKm}
                    onChange={(e) => setLengthKm(Number(e.target.value))}
                    className="w-full appearance-none cursor-pointer"
                  />
                </div>
              )}

              {projectType === "road" && (
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-notion-secondary">Width Expansion</span>
                    <span className="font-mono text-notion-text">+{widthIncreaseM} m</span>
                  </div>
                  <input
                    type="range"
                    min="2"
                    max="10"
                    step="1"
                    value={widthIncreaseM}
                    onChange={(e) => setWidthIncreaseM(Number(e.target.value))}
                    className="w-full appearance-none cursor-pointer"
                  />
                </div>
              )}

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-notion-secondary">Green Buffer / Canopy Strip</span>
                  <span className="font-mono text-notion-text">{treeStripWidthM} m</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="5"
                  step="0.5"
                  value={treeStripWidthM}
                  onChange={(e) => setTreeStripWidthM(Number(e.target.value))}
                  className="w-full appearance-none cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-notion-secondary">Permeable Paving</span>
                  <span className="font-mono text-notion-text">{permeablePavingPct}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="60"
                  step="5"
                  value={permeablePavingPct}
                  onChange={(e) => setPermeablePavingPct(Number(e.target.value))}
                  className="w-full appearance-none cursor-pointer"
                />
              </div>

              <div className="sm:col-span-2">
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-notion-secondary">Sanctioned Budget Ceiling</span>
                  <span className="font-mono text-notion-text">Rs {budgetCr} Cr</span>
                </div>
                <input
                  type="range"
                  min="5"
                  max="500"
                  step="5"
                  value={budgetCr}
                  onChange={(e) => setBudgetCr(Number(e.target.value))}
                  className="w-full appearance-none cursor-pointer"
                />
              </div>
            </div>

            {/* Priority Weights */}
            <div className="pt-4 border-t border-notion-border">
              <div className="text-xs font-medium text-notion-text mb-3">Objective Priority Weights</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {[
                  { label: "Flood", val: floodWeight, set: setFloodWeight },
                  { label: "Cooling", val: heatWeight, set: setHeatWeight },
                  { label: "Mobility", val: trafficWeight, set: setTrafficWeight },
                  { label: "Cost", val: costWeight, set: setCostWeight },
                ].map((w) => (
                  <div key={w.label}>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-notion-secondary">{w.label}</span>
                      <span className="font-mono text-notion-text">{w.val}%</span>
                    </div>
                    <input
                      type="range"
                      min="5"
                      max="80"
                      step="5"
                      value={w.val}
                      onChange={(e) => w.set(Number(e.target.value))}
                      className="w-full appearance-none cursor-pointer"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Tree Species Catalog from PostgreSQL */}
          <div className="space-y-3">
            <div className="flex items-baseline justify-between">
              <h2 className="font-serif text-lg text-notion-text">Tree species</h2>
              <span className="text-xs text-notion-secondary">{speciesList.length} in catalog</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {speciesList.map((sp) => {
                const isActive =
                  selectedSpecies.toLowerCase() === sp.slug.toLowerCase() ||
                  selectedSpecies.toLowerCase() === sp.name.toLowerCase();
                return (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => setSelectedSpecies(sp.slug)}
                    className={`p-3 rounded-md border text-left transition-colors cursor-pointer bg-notion-sidebar ${
                      isActive
                        ? "border-accent"
                        : "border-notion-border hover:border-notion-secondary"
                    }`}
                  >
                    <div className="text-xs font-medium text-notion-text truncate">{sp.name}</div>
                    <div className="text-[11px] font-mono text-notion-secondary mt-1">
                      {sp.canopy_radius_m} m canopy · {sp.co2_kg_yr} kg/yr
                    </div>
                    <div className="text-[10px] text-notion-secondary mt-0.5">
                      {sp.native_to_maharashtra ? "Native" : "Ornamental"} · Rs. {sp.cost_per_sapling}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Live Scorecard Column */}
        <div className="space-y-5">
          <div className="panel p-5 space-y-4 lg:sticky lg:top-6">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs text-notion-secondary">
                  {projectType === "custom" ? customLabel : projectType.replace("_", " ")}
                </p>
                <h3 className="font-serif text-lg text-notion-text mt-0.5">{corridorName}</h3>
              </div>
              {isSimulating && <RefreshCw className="w-3.5 h-3.5 text-notion-secondary animate-spin shrink-0 mt-1" />}
            </div>

            {simCandidates.length > 1 && (
              <div className="flex items-center gap-1.5">
                {simCandidates.map((cand, idx) => (
                  <button
                    key={cand.rank || idx}
                    type="button"
                    onClick={() => setSelectedIdx(idx)}
                    className={`px-2.5 py-1 rounded text-[11px] border transition-colors cursor-pointer ${
                      selectedIdx === idx
                        ? "bg-accent-soft text-accent border-accent/30 font-medium"
                        : "border-notion-border text-notion-secondary hover:text-notion-text"
                    }`}
                  >
                    {idx === 0 ? "Option 1 ★" : `Option ${idx + 1}`}
                  </button>
                ))}
              </div>
            )}

            {error && (
              <div className="flex items-center gap-2 text-xs text-danger bg-danger-soft border border-danger rounded-md p-2.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {simCandidate ? (
              <>
                <div className="border-b border-notion-border pb-4">
                  {simCandidate.design_title && (
                    <div className="text-xs font-medium text-notion-text mb-1">
                      {simCandidate.design_title}
                    </div>
                  )}
                  <div className="font-serif text-3xl text-notion-text">
                    Rs {simCandidate.estimated_cost_crores.toFixed(2)}
                    <span className="text-base text-notion-secondary"> Cr</span>
                  </div>
                  <div className="text-xs text-notion-secondary mt-1">
                    <span className={`font-mono ${headroom >= 0 ? "text-notion-text" : "text-danger"}`}>
                      {headroom >= 0 ? `${headroom.toFixed(2)} Cr under budget` : `${Math.abs(headroom).toFixed(2)} Cr over budget`}
                    </span>
                    {scorePct !== null ? ` · ${scorePct}/100` : ""}
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between gap-3">
                    <span className="text-notion-secondary">Cooling</span>
                    <span className="font-mono text-notion-text">-{simCandidate.heat_reduction_c}°C</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-notion-secondary">Mobility / Access</span>
                    <span className="font-mono text-notion-text">+{simCandidate.traffic_change_pct}%</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-notion-secondary">Flood change</span>
                    <span className="font-mono text-notion-text">{simCandidate.flood_risk_change_pct}%</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-notion-secondary">Trees</span>
                    <span className="font-mono text-notion-text text-right">
                      {(simCandidate.trees_count ?? 0).toLocaleString()} {simCandidate.tree_species || ""}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-notion-secondary">Carbon</span>
                    <span className="font-mono text-notion-text">{simCandidate.carbon_offset_t_per_yr} t/yr</span>
                  </div>
                </div>

                {simCandidate.brief && (
                  <div className="pt-3 border-t border-notion-border text-xs text-notion-secondary leading-relaxed whitespace-pre-wrap">
                    {simCandidate.brief}
                  </div>
                )}

                {onNavigateToChat && (
                  <button
                    type="button"
                    onClick={() =>
                      onNavigateToChat(
                        `Evaluate this simulated ${projectType === "custom" ? customLabel : projectType} scenario for ${corridorName}: Rs. ${simCandidate.estimated_cost_crores} Cr cost, -${simCandidate.heat_reduction_c}°C cooling, ${simCandidate.flood_risk_change_pct}% flood risk change, ${simCandidate.trees_count ?? 0} trees.`,
                      )
                    }
                    className="btn-quiet w-full px-3 py-2 text-xs flex items-center justify-center gap-1.5"
                  >
                    <span>Discuss in Assistant</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </>
            ) : (
              <div className="text-xs text-notion-secondary py-6 text-center">
                Adjust parameters to run simulation.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";

import React, { useState, useMemo } from "react";
import { ArrowRight, Printer } from "lucide-react";
import type { AnalysisResult, DesignCandidate } from "../lib/infra-api";

interface DecisionMatrixProps {
  activeProject?: AnalysisResult | null;
  onApprove?: (candidate: DesignCandidate) => Promise<void>;
  isApproving?: boolean;
  onNavigateToTab?: (tab: string) => void;
  onNavigateToChat?: (query: string) => void;
}

type SortKey = "default" | "cost" | "heat" | "traffic" | "flood" | "carbon" | "permeable" | "trees";

function hasDistinctValues(nums: Array<number | undefined | null>): boolean {
  const clean = nums.map((n) => Number(n ?? 0));
  return new Set(clean).size > 1;
}

export function DecisionMatrix({
  activeProject,
  onApprove,
  isApproving,
  onNavigateToTab,
  onNavigateToChat,
}: DecisionMatrixProps) {
  const candidates = useMemo(() => activeProject?.candidates || [], [activeProject]);
  const parsed = activeProject?.parsed_request;

  const [selectedRank, setSelectedRank] = useState<number>(activeProject?.recommended?.rank || 1);
  const [sortBy, setSortBy] = useState<SortKey>("default");

  const showTraffic = candidates.some((c) => c.traffic_change_pct !== 0);
  const showHeat = candidates.some((c) => c.heat_reduction_c > 0);
  const showFlood = candidates.some((c) => c.flood_risk_change_pct !== 0);
  const showCarbon = candidates.some((c) => c.carbon_offset_t_per_yr > 0);
  const showTrees = candidates.some((c) => (c.trees_count ?? 0) > 0);

  const sortOptions = useMemo(() => {
    const opts: Array<{ id: SortKey; label: string }> = [{ id: "default", label: "Rank" }];

    if (hasDistinctValues(candidates.map((c) => c.estimated_cost_crores))) {
      opts.push({ id: "cost", label: "Lowest cost" });
    }
    if (showHeat && hasDistinctValues(candidates.map((c) => c.heat_reduction_c))) {
      opts.push({ id: "heat", label: "Most cooling" });
    }
    if (showFlood && hasDistinctValues(candidates.map((c) => c.flood_risk_change_pct))) {
      opts.push({ id: "flood", label: "Best flood mitigation" });
    }
    if (showTraffic && hasDistinctValues(candidates.map((c) => c.traffic_change_pct))) {
      opts.push({ id: "traffic", label: "Best traffic" });
    }
    if (showCarbon && hasDistinctValues(candidates.map((c) => c.carbon_offset_t_per_yr))) {
      opts.push({ id: "carbon", label: "Most carbon offset" });
    }
    if (hasDistinctValues(candidates.map((c) => c.permeable_paving_pct))) {
      opts.push({ id: "permeable", label: "Most permeable" });
    }
    if (showTrees && hasDistinctValues(candidates.map((c) => c.trees_count))) {
      opts.push({ id: "trees", label: "Most trees" });
    }

    return opts;
  }, [candidates, showHeat, showFlood, showTraffic, showCarbon, showTrees]);

  if (!activeProject || candidates.length === 0) {
    return (
      <div className="max-w-md space-y-3">
        <p className="page-kicker">Compare</p>
        <h2 className="page-title">No file open</h2>
        <p className="text-sm text-notion-secondary leading-relaxed">
          Run an analysis first. Options from that file show up here side by side.
        </p>
        {onNavigateToTab && (
          <button
            type="button"
            onClick={() => onNavigateToTab("infra")}
            className="btn-primary px-4 py-2 text-sm"
          >
            Go to Analyze
          </button>
        )}
      </div>
    );
  }

  const effectiveSort = sortOptions.some((o) => o.id === sortBy) ? sortBy : "default";

  const sortedCandidates = [...candidates].sort((a, b) => {
    if (effectiveSort === "cost") return a.estimated_cost_crores - b.estimated_cost_crores;
    if (effectiveSort === "heat") return b.heat_reduction_c - a.heat_reduction_c;
    if (effectiveSort === "flood") return a.flood_risk_change_pct - b.flood_risk_change_pct;
    if (effectiveSort === "traffic") return b.traffic_change_pct - a.traffic_change_pct;
    if (effectiveSort === "carbon") return b.carbon_offset_t_per_yr - a.carbon_offset_t_per_yr;
    if (effectiveSort === "permeable") return (b.permeable_paving_pct ?? 0) - (a.permeable_paving_pct ?? 0);
    if (effectiveSort === "trees") return (b.trees_count ?? 0) - (a.trees_count ?? 0);
    return a.rank - b.rank;
  });

  const selectedCandidate = candidates.find((c) => c.rank === selectedRank) || candidates[0];

  const inspectorSpecs: Array<{ label: string; value: string }> = [];
  if (selectedCandidate.road_width_increase_m) {
    inspectorSpecs.push({ label: "Carriageway", value: `+${selectedCandidate.road_width_increase_m} m` });
  }
  if (selectedCandidate.cost_headroom_crores !== undefined && selectedCandidate.cost_headroom_crores !== null) {
    inspectorSpecs.push({
      label: "Budget headroom",
      value:
        selectedCandidate.cost_headroom_crores >= 0
          ? `+Rs ${selectedCandidate.cost_headroom_crores.toFixed(2)} Cr`
          : `-Rs ${Math.abs(selectedCandidate.cost_headroom_crores).toFixed(2)} Cr`,
    });
  }
  if (selectedCandidate.tree_strip_width_m || selectedCandidate.tree_species) {
    inspectorSpecs.push({
      label: "Green buffer",
      value: selectedCandidate.tree_strip_width_m
        ? `${selectedCandidate.tree_strip_width_m} m ${selectedCandidate.tree_species || ""}`.trim()
        : selectedCandidate.tree_species || "Standard",
    });
  }
  if (selectedCandidate.permeable_paving_pct !== undefined) {
    inspectorSpecs.push({ label: "Permeable", value: `${selectedCandidate.permeable_paving_pct}%` });
  }
  if (showCarbon) {
    inspectorSpecs.push({ label: "CO₂ offset", value: `${selectedCandidate.carbon_offset_t_per_yr} t/yr` });
  }
  if (showFlood) {
    inspectorSpecs.push({ label: "Flood delta", value: `${selectedCandidate.flood_risk_change_pct}%` });
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="page-kicker">
            Compare · {parsed?.project_type?.replace("_", " ") || "project"}
          </p>
          <h1 className="page-title mt-1">
            {parsed?.location_description || "Project"}
          </h1>
          <p className="text-sm text-notion-secondary mt-2">
            {candidates.length} options compared on parameters relevant to this project.
          </p>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          {parsed?.budget_crores && (
            <div className="text-right">
              <div className="text-xs text-notion-secondary">Sanction</div>
              <div className="font-mono text-sm text-notion-text">Rs {parsed.budget_crores} Cr</div>
            </div>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="btn-quiet px-3 py-1.5 text-xs flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Dynamic Sort Controls */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className="text-notion-secondary">Sort by:</span>
        {sortOptions.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setSortBy(opt.id)}
            className={`cursor-pointer ${
              effectiveSort === opt.id
                ? "text-notion-text font-medium underline underline-offset-4"
                : "text-notion-secondary hover:text-notion-text"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <div className="panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="text-notion-secondary text-xs border-b border-notion-border">
              <tr>
                <th className="px-5 py-3 font-medium">Option</th>
                <th className="px-4 py-3 font-medium">Capex</th>
                {showHeat && <th className="px-4 py-3 font-medium">Cooling</th>}
                {showTraffic && <th className="px-4 py-3 font-medium">Traffic</th>}
                {showFlood && <th className="px-4 py-3 font-medium">Flood Delta</th>}
                {showCarbon && <th className="px-4 py-3 font-medium">CO₂ Offset</th>}
                {showTrees && <th className="px-4 py-3 font-medium">Trees</th>}
                <th className="px-5 py-3 font-medium text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-notion-border">
              {sortedCandidates.map((c) => {
                const isSelected = selectedRank === c.rank;
                const isApproved = Boolean(
                  activeProject.approved_candidate_id && activeProject.approved_candidate_id === c.id,
                );
                return (
                  <tr
                    key={c.id || c.rank}
                    onClick={() => setSelectedRank(c.rank)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? "bg-notion-hover/70" : "hover:bg-notion-hover/40"
                    }`}
                  >
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-notion-text">{c.design_title || `Option ${c.rank}`}</div>
                      <div className="text-xs text-notion-secondary">
                        {c.is_recommended ? "Top Ranked" : `Rank ${c.rank}`}
                        {c.permeable_paving_pct ? ` · ${c.permeable_paving_pct}% permeable` : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-notion-text whitespace-nowrap">
                      Rs {c.estimated_cost_crores.toFixed(2)} Cr
                    </td>
                    {showHeat && (
                      <td className="px-4 py-3.5 font-mono text-notion-text whitespace-nowrap">
                        -{c.heat_reduction_c}°C
                      </td>
                    )}
                    {showTraffic && (
                      <td className="px-4 py-3.5 font-mono text-notion-text whitespace-nowrap">
                        +{c.traffic_change_pct}%
                      </td>
                    )}
                    {showFlood && (
                      <td className="px-4 py-3.5 font-mono text-notion-text whitespace-nowrap">
                        {c.flood_risk_change_pct}%
                      </td>
                    )}
                    {showCarbon && (
                      <td className="px-4 py-3.5 font-mono text-notion-text whitespace-nowrap">
                        {c.carbon_offset_t_per_yr} t/yr
                      </td>
                    )}
                    {showTrees && (
                      <td className="px-4 py-3.5 font-mono text-notion-text whitespace-nowrap">
                        {(c.trees_count ?? 0).toLocaleString()}
                      </td>
                    )}
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      {isApproved ? (
                        <span className="text-xs text-accent">Approved</span>
                      ) : activeProject.request_id && onApprove ? (
                        <button
                          type="button"
                          disabled={isApproving}
                          onClick={(e) => {
                            e.stopPropagation();
                            onApprove(c);
                          }}
                          className="btn-quiet px-3 py-1 text-xs"
                        >
                          Approve
                        </button>
                      ) : (
                        <span className="text-xs text-notion-secondary">Inspect</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Selected Option Inspector */}
      {selectedCandidate && (
        <div className="space-y-4 pt-2">
          <div className="flex items-baseline justify-between gap-3 border-b border-notion-border pb-3">
            <h3 className="font-serif text-xl text-notion-text">
              {selectedCandidate.design_title || `Option ${selectedCandidate.rank}`}
            </h3>
            <span className="text-xs text-notion-secondary">
              {selectedCandidate.rank} of {candidates.length}
            </span>
          </div>

          <p className="text-xs sm:text-sm text-notion-secondary leading-relaxed whitespace-pre-wrap">
            {selectedCandidate.brief}
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {inspectorSpecs.slice(0, 4).map((spec) => (
              <div key={spec.label}>
                <span className="text-notion-secondary block">{spec.label}</span>
                <strong className="text-notion-text font-mono font-medium">{spec.value}</strong>
              </div>
            ))}
          </div>

          {onNavigateToChat && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() =>
                  onNavigateToChat(
                    `Compare ${selectedCandidate.design_title || `Option ${selectedCandidate.rank}`} against the other candidates for ${parsed?.location_description || "this corridor"}.`,
                  )
                }
                className="btn-quiet px-3 py-1.5 text-xs flex items-center gap-1.5"
              >
                <span>Ask Assistant about this option</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

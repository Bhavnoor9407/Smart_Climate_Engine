"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronUp, AlertCircle } from "lucide-react";
import {
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  ResponsiveContainer,
  Tooltip,
  Legend,
} from "recharts";
import type { AnalysisResult, DesignCandidate } from "../lib/infra-api";

interface Props {
  result: AnalysisResult | null;
  onApprove?: (candidate: DesignCandidate) => Promise<void>;
  isApproving?: boolean;
}

const RULE_LABELS: Record<string, string> = {
  min_tree_strip_m: "Min tree strip",
  min_green_cover_pct: "Min green cover",
  max_impervious_pct: "Max impervious",
  max_road_width_m: "Max carriageway",
  required_permeable_pct: "Permeable paving",
  min_carbon_offset_t_per_km: "Min CO₂ offset/km",
  max_flood_risk_increase_pct: "Max flood delta",
};

const RULE_UNITS: Record<string, string> = {
  min_tree_strip_m: "m",
  min_green_cover_pct: "%",
  max_impervious_pct: "%",
  max_road_width_m: "m",
  required_permeable_pct: "%",
  min_carbon_offset_t_per_km: " t",
  max_flood_risk_increase_pct: "%",
};

function MetricBar({
  label,
  displayValue,
  pct,
}: {
  label: string;
  displayValue: string;
  pct: number;
}) {
  return (
    <div>
      <div className="flex justify-between items-center mb-1">
        <span className="text-xs text-notion-secondary">{label}</span>
        <span className="text-xs font-medium font-mono text-notion-text">{displayValue}</span>
      </div>
      <div className="w-full bg-notion-hover rounded-full h-1 overflow-hidden">
        <div
          className="h-1 rounded-full transition-all duration-300 bg-accent"
          style={{ width: `${Math.min(100, Math.max(4, pct))}%`, opacity: 0.85 }}
        />
      </div>
    </div>
  );
}

function CandidateCard({
  candidate,
  index,
  isApproved,
  isFocused,
  onFocus,
  onApprove,
  isApproving,
}: {
  candidate: DesignCandidate;
  index: number;
  isApproved: boolean;
  isFocused: boolean;
  onFocus: () => void;
  onApprove?: (candidate: DesignCandidate) => Promise<void>;
  isApproving?: boolean;
}) {
  const [expanded, setExpanded] = useState(candidate.is_recommended);
  const floodReduction = candidate.flood_risk_change_pct <= 0 ? Math.abs(candidate.flood_risk_change_pct) : 0;

  return (
    <div
      onClick={onFocus}
      className={`panel p-5 flex flex-col justify-between gap-4 cursor-pointer transition-colors ${
        isFocused
          ? "border-accent ring-1 ring-accent/20"
          : isApproved || candidate.is_recommended
          ? "border-accent/60"
          : "hover:border-notion-secondary"
      }`}
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className={`text-xs ${candidate.is_recommended ? "text-accent" : "text-notion-secondary"}`}>
              {candidate.is_recommended ? "Recommended" : `Option ${index + 1}`}
              {isApproved ? " · Approved" : ""}
            </div>
            <div className="font-serif text-lg leading-snug text-notion-text mt-0.5">
              {candidate.design_title || `Option ${index + 1}`}
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-sm font-medium font-mono text-notion-text">
              Rs {candidate.estimated_cost_crores.toFixed(2)} Cr
            </div>
            {candidate.cost_headroom_crores !== undefined && candidate.cost_headroom_crores !== null && (
              <div
                className={`text-[11px] font-mono mt-0.5 ${
                  candidate.cost_headroom_crores >= 0 ? "text-notion-secondary" : "text-danger"
                }`}
              >
                {candidate.cost_headroom_crores >= 0
                  ? `${candidate.cost_headroom_crores.toFixed(1)} Cr under`
                  : `${Math.abs(candidate.cost_headroom_crores).toFixed(1)} Cr over`}
              </div>
            )}
          </div>
        </div>

        {(candidate.trees_count ?? 0) > 0 && (
          <p className="text-xs text-notion-secondary">
            {candidate.tree_strip_width_m ? `${candidate.tree_strip_width_m} m ` : ""}
            {candidate.tree_species || "Native"} · {candidate.trees_count?.toLocaleString()} trees
          </p>
        )}

        <div className="space-y-2.5">
          <MetricBar
            label="Traffic"
            displayValue={`${candidate.traffic_change_pct >= 0 ? "+" : ""}${candidate.traffic_change_pct}%`}
            pct={(Math.abs(candidate.traffic_change_pct) / 50) * 100}
          />
          <MetricBar
            label="Cooling"
            displayValue={`-${candidate.heat_reduction_c}°C`}
            pct={(candidate.heat_reduction_c / 2.5) * 100}
          />
          <MetricBar
            label="Carbon"
            displayValue={`${candidate.carbon_offset_t_per_yr} t/yr`}
            pct={(candidate.carbon_offset_t_per_yr / 40) * 100}
          />
          <MetricBar
            label="Flood change"
            displayValue={`${candidate.flood_risk_change_pct}%`}
            pct={(floodReduction / 40) * 100}
          />
        </div>

        {(candidate.permeable_paving_pct ?? 0) > 0 && (
          <p className="text-xs text-notion-secondary">{candidate.permeable_paving_pct}% permeable paving</p>
        )}
      </div>

      <div className="pt-3 border-t border-notion-border space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded(!expanded);
            }}
            className="text-xs text-notion-secondary hover:text-notion-text flex items-center gap-1 cursor-pointer transition-colors"
          >
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{expanded ? "Hide brief" : "View brief"}</span>
          </button>

          {onApprove && (
            <button
              type="button"
              disabled={isApproving || isApproved}
              onClick={(e) => {
                e.stopPropagation();
                onApprove(candidate);
              }}
              className={`px-3 py-1 text-xs ${isApproved ? "text-accent" : "btn-quiet"}`}
            >
              {isApproved ? "Approved" : "Approve"}
            </button>
          )}
        </div>

        {expanded && candidate.brief && (
          <div className="text-xs text-notion-secondary leading-relaxed whitespace-pre-wrap">
            {candidate.brief}
          </div>
        )}
      </div>
    </div>
  );
}

function TradeoffRadar({
  candidates,
  focusedIdx,
  onSelectIdx,
}: {
  candidates: DesignCandidate[];
  focusedIdx: number | null;
  onSelectIdx: (idx: number | null) => void;
}) {
  const items = candidates.slice(0, 3);
  const labels = items.map((c, i) => (c.is_recommended ? "Recommended" : `Option ${i + 1}`));
  const COLORS = ["#1e4636", "#8a6232", "#2563eb"];

  const data = [
    { axis: "Traffic" },
    { axis: "Cooling" },
    { axis: "Carbon" },
    { axis: "Cost Fit" },
    { axis: "Flood Safety" },
  ].map((d) => {
    const row: Record<string, string | number> = { axis: d.axis };
    items.forEach((c, i) => {
      const label = labels[i];
      if (d.axis === "Traffic") row[label] = Math.round(Math.min(100, Math.abs(c.traffic_change_pct) * 2.2));
      if (d.axis === "Cooling") row[label] = Math.round(Math.min(100, c.heat_reduction_c * 45));
      if (d.axis === "Carbon") row[label] = Math.round(Math.min(100, c.carbon_offset_t_per_yr * 3.0));
      if (d.axis === "Cost Fit") row[label] = Math.round(Math.min(100, Math.max(10, (c.cost_headroom_crores ?? 0) * 4 + 55)));
      if (d.axis === "Flood Safety") row[label] = Math.round(Math.min(100, Math.abs(c.flood_risk_change_pct) * 4));
    });
    return row;
  });

  const activeCand = focusedIdx !== null ? items[focusedIdx] : null;
  const baseline = items[0];

  return (
    <div className="panel p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-serif text-lg text-notion-text">Trade-offs</h3>
          <p className="text-xs text-notion-secondary">
            Click an option below or on the legend to inspect its trade-offs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => onSelectIdx(null)}
            className={`px-2.5 py-1 rounded border cursor-pointer transition-colors ${
              focusedIdx === null
                ? "bg-accent-soft text-accent border-accent/30 font-medium"
                : "border-notion-border text-notion-secondary hover:text-notion-text"
            }`}
          >
            All
          </button>
          {labels.map((label, i) => (
            <button
              key={label}
              type="button"
              onClick={() => onSelectIdx(focusedIdx === i ? null : i)}
              className={`px-2.5 py-1 rounded border cursor-pointer transition-colors flex items-center gap-1.5 ${
                focusedIdx === i
                  ? "bg-accent-soft text-accent border-accent/30 font-medium"
                  : "border-notion-border text-notion-secondary hover:text-notion-text"
              }`}
            >
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: COLORS[i] }} />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-center">
        <div className="lg:col-span-2">
          <ResponsiveContainer width="100%" height={260}>
            <RadarChart data={data}>
              <PolarGrid stroke="var(--notion-border)" />
              <PolarAngleAxis dataKey="axis" tick={{ fill: "var(--notion-secondary)", fontSize: 11 }} />
              {items.map((c, i) => {
                const label = labels[i];
                const isFocused = focusedIdx === null || focusedIdx === i;
                return (
                  <Radar
                    key={label}
                    name={label}
                    dataKey={label}
                    stroke={COLORS[i]}
                    strokeWidth={focusedIdx === i ? 2.5 : 1.5}
                    strokeOpacity={isFocused ? 1 : 0.2}
                    fill={COLORS[i]}
                    fillOpacity={focusedIdx === i ? 0.28 : isFocused ? 0.1 : 0.02}
                  />
                );
              })}
              <Legend
                wrapperStyle={{ fontSize: "11px", cursor: "pointer" }}
                onClick={(entry) => {
                  const idx = labels.findIndex((l) => l === entry.value);
                  if (idx >= 0) onSelectIdx(focusedIdx === idx ? null : idx);
                }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "var(--notion-bg)",
                  border: "1px solid var(--notion-border)",
                  borderRadius: "8px",
                  fontSize: "11px",
                  color: "var(--notion-text)",
                }}
              />
            </RadarChart>
          </ResponsiveContainer>
        </div>

        {/* Focused Option Trade-off Readout */}
        <div className="border border-notion-border rounded-lg p-4 space-y-3 text-xs bg-notion-bg">
          {activeCand ? (
            <>
              <div>
                <span className="text-[11px] text-notion-secondary uppercase">
                  {labels[focusedIdx!]}
                </span>
                <div className="font-medium text-notion-text text-sm mt-0.5">
                  {activeCand.design_title || labels[focusedIdx!]}
                </div>
              </div>

              <div className="space-y-1.5 font-mono text-[11px] pt-2 border-t border-notion-border">
                <div className="flex justify-between">
                  <span className="text-notion-secondary font-sans">Cost vs Recommended</span>
                  <span className="text-notion-text">
                    {activeCand.estimated_cost_crores - baseline.estimated_cost_crores >= 0 ? "+" : ""}
                    {(activeCand.estimated_cost_crores - baseline.estimated_cost_crores).toFixed(2)} Cr
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-notion-secondary font-sans">Cooling delta</span>
                  <span className="text-notion-text">
                    {activeCand.heat_reduction_c - baseline.heat_reduction_c >= 0 ? "+" : ""}
                    {(activeCand.heat_reduction_c - baseline.heat_reduction_c).toFixed(2)}°C
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-notion-secondary font-sans">Traffic delta</span>
                  <span className="text-notion-text">
                    {activeCand.traffic_change_pct - baseline.traffic_change_pct >= 0 ? "+" : ""}
                    {(activeCand.traffic_change_pct - baseline.traffic_change_pct).toFixed(1)}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-notion-secondary font-sans">Flood delta</span>
                  <span className="text-notion-text">
                    {activeCand.flood_risk_change_pct - baseline.flood_risk_change_pct >= 0 ? "+" : ""}
                    {(activeCand.flood_risk_change_pct - baseline.flood_risk_change_pct).toFixed(1)}%
                  </span>
                </div>
              </div>

              {activeCand.brief && (
                <p className="text-notion-secondary leading-relaxed pt-2 border-t border-notion-border line-clamp-5">
                  {activeCand.brief}
                </p>
              )}
            </>
          ) : (
            <p className="text-notion-secondary leading-relaxed py-6 text-center">
              Select <strong>Recommended</strong>, <strong>Option 2</strong>, or <strong>Option 3</strong> to isolate its radar shape and compare exact deltas.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function InfraResultDashboard({ result, onApprove, isApproving }: Props) {
  const [focusedIdx, setFocusedIdx] = useState<number | null>(null);

  if (!result) {
    return null;
  }

  if (!result.success) {
    return (
      <div className="bg-danger-soft border border-danger rounded-md p-4 flex items-center gap-3">
        <AlertCircle className="w-4 h-4 text-danger shrink-0" />
        <span className="text-sm text-danger">{result.error || "Analysis failed. Please try again."}</span>
      </div>
    );
  }

  const parsed = result.parsed_request;
  const candidates = result.candidates || [];
  const sensors = result.location?.nearby_sensors || [];
  const rulesEntries = Object.entries(result.climate_rules_applied || {}).filter(([k]) => k in RULE_LABELS);

  return (
    <div className="space-y-5">
      {/* Parsed request + Summary */}
      <header className="space-y-3 border-b border-notion-border pb-5">
        {parsed && (
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="page-kicker capitalize">
                {parsed.project_type.replace("_", " ")}
                {result.approved_candidate_id ? " · Approved" : ""}
              </p>
              <h2 className="font-serif text-2xl text-notion-text mt-1">
                {parsed.location_description}
              </h2>
            </div>
            <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-notion-secondary font-mono">
              {parsed.budget_crores ? <div>Rs {parsed.budget_crores} Cr</div> : null}
              {parsed.deadline_months ? <div>{parsed.deadline_months} months</div> : null}
              {result.location?.estimated_length_km ? <div>{result.location.estimated_length_km} km</div> : null}
            </dl>
          </div>
        )}

        {result.summary && (
          <p className="text-sm text-notion-text leading-relaxed max-w-3xl">{result.summary}</p>
        )}

        {rulesEntries.length > 0 && (
          <p className="text-xs text-notion-secondary leading-relaxed">
            {rulesEntries.map(([k, v], i) => (
              <span key={k}>
                {i > 0 ? " · " : ""}
                {RULE_LABELS[k]}{" "}
                <span className="font-mono text-notion-text">
                  {String(v)}
                  {RULE_UNITS[k] || ""}
                </span>
              </span>
            ))}
          </p>
        )}

        {sensors.length > 0 && (
          <p className="text-xs text-notion-secondary">
            Nearby readings:{" "}
            {sensors.slice(0, 3).map((s, idx) => (
              <span key={idx}>
                {idx > 0 ? " · " : ""}
                {s.source}{" "}
                <span className="font-mono text-notion-text">
                  {s.value} {s.unit}
                </span>
              </span>
            ))}
          </p>
        )}
      </header>

      {/* Candidate cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {candidates.map((c, i) => (
          <CandidateCard
            key={c.id || i}
            candidate={c}
            index={i}
            isApproved={Boolean(result.approved_candidate_id && result.approved_candidate_id === c.id)}
            isFocused={focusedIdx === i}
            onFocus={() => setFocusedIdx(focusedIdx === i ? null : i)}
            onApprove={result.request_id ? onApprove : undefined}
            isApproving={isApproving}
          />
        ))}
      </div>

      {candidates.length >= 2 && (
        <TradeoffRadar
          candidates={candidates}
          focusedIdx={focusedIdx}
          onSelectIdx={setFocusedIdx}
        />
      )}
    </div>
  );
}

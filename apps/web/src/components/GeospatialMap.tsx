"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import dynamic from "next/dynamic";
import { RefreshCw, AlertCircle, Crosshair, Globe, CloudRain, Droplets, Thermometer, Wind } from "lucide-react";
import { infraApi, type AnalysisResult, type HistoricalProject } from "../lib/infra-api";
import { climateApi } from "../lib/api";
import type { EnvironmentalDataPoint } from "../lib/types";
import type { InspectorItem } from "./LeafletMap";

const LeafletMap = dynamic(() => import("./LeafletMap"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center text-xs text-notion-secondary">
      Loading map tiles…
    </div>
  ),
});

interface GeospatialMapProps {
  activeProject?: AnalysisResult | null;
}

function haversineKm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function GeospatialMap({ activeProject }: GeospatialMapProps) {
  const [sensors, setSensors] = useState<EnvironmentalDataPoint[]>([]);
  const [historical, setHistorical] = useState<HistoricalProject[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [focusMode, setFocusMode] = useState<"corridor" | "region">(
    activeProject?.location?.start_coords ? "corridor" : "region",
  );

  const [layers, setLayers] = useState({
    corridor: true,
    sensors: true,
    historical: true,
    hazards: true,
  });

  const [selected, setSelected] = useState<InspectorItem | null>(null);

  const loadSpatialData = () => {
    setLoading(true);
    setError(null);
    Promise.all([climateApi.getEnvironmentalData(), infraApi.getHistoricalProjects()])
      .then(([sensorData, histRes]) => {
        setSensors(sensorData || []);
        setHistorical(histRes.data || []);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Failed to load PostGIS spatial layers.");
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let active = true;
    Promise.all([climateApi.getEnvironmentalData(), infraApi.getHistoricalProjects()])
      .then(([sensorData, histRes]) => {
        if (!active) return;
        setSensors(sensorData || []);
        setHistorical(histRes.data || []);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load PostGIS spatial layers.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Compute live KPI insights from PostGIS telemetry
  const insights = useMemo(() => {
    const byVar = (v: string) => sensors.filter((s) => s.variable === v);
    const maxOf = (list: EnvironmentalDataPoint[]) =>
      list.length ? list.reduce((a, b) => (b.value > a.value ? b : a)) : null;
    const minOf = (list: EnvironmentalDataPoint[]) =>
      list.length ? list.reduce((a, b) => (b.value < a.value ? b : a)) : null;

    const peakRain = maxOf(byVar("rainfall"));
    const peakRiver = maxOf(byVar("water_level"));
    const peakHeat = maxOf(byVar("surface_temperature"));
    const coolHeat = minOf(byVar("surface_temperature"));
    const peakAqi = maxOf(byVar("air_quality"));

    return {
      peakRain,
      peakRiver,
      peakHeat,
      uhiSpread: peakHeat && coolHeat ? +(peakHeat.value - coolHeat.value).toFixed(1) : null,
      peakAqi,
    };
  }, [sensors]);

  // Nearest 3 PostGIS sensors to the active project's midpoint
  const nearbySensors = useMemo(() => {
    const s = activeProject?.location?.start_coords;
    const e = activeProject?.location?.end_coords;
    if (!s || !e || sensors.length === 0) return [];
    const midLon = (s[0] + e[0]) / 2;
    const midLat = (s[1] + e[1]) / 2;
    return sensors
      .filter((pt) => pt.location?.coordinates)
      .map((pt) => ({
        ...pt,
        distanceKm: haversineKm(midLon, midLat, pt.location!.coordinates[0], pt.location!.coordinates[1]),
      }))
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 4);
  }, [activeProject, sensors]);

  const defaultInspector: InspectorItem | null = useMemo(() => {
    if (!activeProject?.parsed_request) return null;
    const loc = activeProject.location;
    const rec = activeProject.recommended;
    return {
      title: loc?.corridor || activeProject.parsed_request.location_description,
      subtitle: `${activeProject.parsed_request.project_type.replace("_", " ").toUpperCase()} · ${loc?.estimated_length_km || "—"} km`,
      domain: "Active Project Corridor",
      badge:
        activeProject.status === "approved"
          ? { label: "Approved", tone: "ok" }
          : { label: "Proposed", tone: "warn" },
      details: [
        { label: "Sanctioned Budget", value: `Rs. ${activeProject.parsed_request.budget_crores || "—"} Cr` },
        { label: "Recommended Capex", value: rec ? `Rs. ${rec.estimated_cost_crores} Cr` : "—" },
        { label: "Projected Cooling", value: rec ? `-${rec.heat_reduction_c}°C` : "—" },
        { label: "UHI Baseline", value: loc?.uhi_baseline_severity_c ? `+${loc.uhi_baseline_severity_c}°C` : "—" },
        { label: "Flood Vulnerability", value: loc?.flood_vulnerability || "—" },
      ],
      description: activeProject.summary || "Active project corridor loaded from PostGIS.",
    };
  }, [activeProject]);

  const activeInspector = selected ?? defaultInspector;
  const handleSelectFeature = useCallback((item: InspectorItem) => {
    setSelected(item);
  }, []);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="max-w-xl">
          <p className="page-kicker">Map</p>
          <h1 className="page-title mt-1">Corridor and climate risk</h1>
          <p className="text-sm text-notion-secondary mt-2 leading-relaxed">
            Real-street spatial view combining {sensors.length} live PostGIS sensors, hazard zones, and {historical.length} historical PCMC corridors.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeProject?.location?.start_coords && (
            <button
              type="button"
              onClick={() => setFocusMode((m) => (m === "corridor" ? "region" : "corridor"))}
              className="btn-quiet px-3 py-1.5 text-xs flex items-center gap-1.5"
            >
              {focusMode === "corridor" ? (
                <>
                  <Globe className="w-3.5 h-3.5" />
                  <span>Full PCMC view</span>
                </>
              ) : (
                <>
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>Focus corridor</span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={loadSpatialData}
            disabled={loading}
            className="btn-quiet px-3 py-1.5 text-xs flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Live Telemetry Insight Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="panel p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-notion-secondary">
            <span>Peak 24h Rainfall</span>
            <CloudRain className="w-3.5 h-3.5 text-blue-600" />
          </div>
          <div className="text-lg font-mono font-semibold text-notion-text">
            {insights.peakRain ? `${insights.peakRain.value} mm` : "—"}
          </div>
          <div className="text-[11px] text-notion-secondary truncate">
            {insights.peakRain?.source || "No rain gauge"}
          </div>
        </div>

        <div className="panel p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-notion-secondary">
            <span>Peak River Stage</span>
            <Droplets className="w-3.5 h-3.5 text-cyan-600" />
          </div>
          <div className="text-lg font-mono font-semibold text-notion-text">
            {insights.peakRiver ? `${insights.peakRiver.value} m` : "—"}
          </div>
          <div className="text-[11px] text-notion-secondary truncate">
            {insights.peakRiver
              ? `${insights.peakRiver.source} (danger 4.5m)`
              : "No river gauge"}
          </div>
        </div>

        <div className="panel p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-notion-secondary">
            <span>Surface Heat Peak</span>
            <Thermometer className="w-3.5 h-3.5 text-red-600" />
          </div>
          <div className="text-lg font-mono font-semibold text-notion-text">
            {insights.peakHeat ? `${insights.peakHeat.value} °C` : "—"}
          </div>
          <div className="text-[11px] text-notion-secondary truncate">
            {insights.uhiSpread !== null
              ? `+${insights.uhiSpread}°C vs green zone`
              : insights.peakHeat?.source || "No thermal sensor"}
          </div>
        </div>

        <div className="panel p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-notion-secondary">
            <span>Peak Air Quality</span>
            <Wind className="w-3.5 h-3.5 text-amber-600" />
          </div>
          <div className="text-lg font-mono font-semibold text-notion-text">
            {insights.peakAqi ? `${insights.peakAqi.value} AQI` : "—"}
          </div>
          <div className="text-[11px] text-notion-secondary truncate">
            {insights.peakAqi?.source || "No AQI sensor"}
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-danger-soft border border-danger rounded-md p-3 flex items-center gap-2 text-xs text-danger">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
        {/* Interactive Map Column */}
        <div className="lg:col-span-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-1.5 cursor-pointer text-notion-text">
                <input
                  type="checkbox"
                  checked={layers.corridor}
                  onChange={() => setLayers((p) => ({ ...p, corridor: !p.corridor }))}
                />
                <span>Active Corridor</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-notion-text">
                <input
                  type="checkbox"
                  checked={layers.sensors}
                  onChange={() => setLayers((p) => ({ ...p, sensors: !p.sensors }))}
                />
                <span>Sensors ({sensors.length})</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-notion-text">
                <input
                  type="checkbox"
                  checked={layers.hazards}
                  onChange={() => setLayers((p) => ({ ...p, hazards: !p.hazards }))}
                />
                <span>Risk Zones</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-notion-text">
                <input
                  type="checkbox"
                  checked={layers.historical}
                  onChange={() => setLayers((p) => ({ ...p, historical: !p.historical }))}
                />
                <span>Historical ({historical.length})</span>
              </label>
            </div>

            <div className="flex items-center gap-3 text-[11px] text-notion-secondary">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-600 inline-block" />Rain</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-cyan-600 inline-block" />River</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-600 inline-block" />AQI</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-600 inline-block" />Heat</span>
            </div>
          </div>

          <div className="panel h-[480px] overflow-hidden relative">
            <LeafletMap
              sensors={sensors}
              historical={historical}
              activeProject={activeProject}
              layers={layers}
              focusMode={focusMode}
              onSelectFeature={handleSelectFeature}
            />
          </div>
        </div>

        {/* Inspector & Proximity Context Column */}
        <div className="space-y-4">
          <div className="panel p-4 space-y-3">
            {activeInspector ? (
              <>
                <div className="flex items-start justify-between gap-2 border-b border-notion-border pb-3">
                  <div className="min-w-0">
                    <span className="page-kicker block">{activeInspector.domain}</span>
                    <h3 className="font-serif text-base text-notion-text mt-0.5 leading-snug">
                      {activeInspector.title}
                    </h3>
                    <span className="text-[11px] font-mono text-notion-secondary">
                      {activeInspector.subtitle}
                    </span>
                  </div>
                  {activeInspector.badge && (
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-medium shrink-0 ${
                        activeInspector.badge.tone === "ok"
                          ? "bg-accent-soft text-accent"
                          : activeInspector.badge.tone === "alert"
                          ? "bg-danger-soft text-danger"
                          : "bg-notion-hover text-notion-text"
                      }`}
                    >
                      {activeInspector.badge.label}
                    </span>
                  )}
                </div>

                <p className="text-xs text-notion-secondary leading-relaxed">
                  {activeInspector.description}
                </p>

                <div className="pt-2 border-t border-notion-border space-y-2 text-xs">
                  {activeInspector.details.map((d) => (
                    <div key={d.label} className="flex justify-between gap-2">
                      <span className="text-notion-secondary">{d.label}</span>
                      <span className="font-mono text-notion-text text-right">{d.value}</span>
                    </div>
                  ))}
                </div>

                {selected && defaultInspector && (
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    className="btn-quiet w-full py-1.5 text-xs mt-1"
                  >
                    Back to corridor summary
                  </button>
                )}
              </>
            ) : (
              <p className="text-xs text-notion-secondary py-6 text-center leading-relaxed">
                Click any sensor, risk zone, or corridor line on the map to inspect details.
              </p>
            )}
          </div>

          {nearbySensors.length > 0 && (
            <div className="panel p-4 space-y-2.5">
              <div className="text-xs font-medium text-notion-text">
                Nearest Sensors to Corridor
              </div>
              <div className="divide-y divide-notion-border text-xs">
                {nearbySensors.map((ns) => (
                  <button
                    key={ns.id}
                    type="button"
                    onClick={() =>
                      setSelected({
                        title: ns.source,
                        subtitle: ns.variable.replace("_", " ").toUpperCase(),
                        domain: "Nearby PostGIS Sensor",
                        details: [
                          { label: "Reading", value: `${ns.value} ${ns.unit}` },
                          { label: "Distance", value: `${ns.distanceKm.toFixed(2)} km` },
                        ],
                        description: `Located ${ns.distanceKm.toFixed(2)} km from corridor midpoint.`,
                      })
                    }
                    className="w-full py-2 text-left flex items-center justify-between gap-2 hover:bg-notion-hover/50 px-1 rounded cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-notion-text truncate">{ns.source}</div>
                      <div className="text-[11px] text-notion-secondary">
                        {ns.distanceKm.toFixed(1)} km away · {ns.variable.replace("_", " ")}
                      </div>
                    </div>
                    <span className="font-mono font-medium text-notion-text shrink-0">
                      {ns.value} {ns.unit}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

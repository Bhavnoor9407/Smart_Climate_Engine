"use client";

import React, { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { AnalysisResult, HistoricalProject } from "../lib/infra-api";
import type { EnvironmentalDataPoint } from "../lib/types";

export interface InspectorItem {
  title: string;
  subtitle: string;
  domain: string;
  badge?: { label: string; tone: "ok" | "warn" | "alert" };
  details: Array<{ label: string; value: string }>;
  description: string;
}

interface LeafletMapProps {
  sensors: EnvironmentalDataPoint[];
  historical: HistoricalProject[];
  activeProject?: AnalysisResult | null;
  layers: {
    corridor: boolean;
    sensors: boolean;
    historical: boolean;
    hazards: boolean;
  };
  focusMode: "corridor" | "region";
  onSelectFeature: (item: InspectorItem) => void;
}

const VARIABLE_COLORS: Record<string, string> = {
  rainfall: "#2563eb",
  water_level: "#0891b2",
  air_quality: "#d97706",
  surface_temperature: "#dc2626",
};

function getSensorSeverity(pt: EnvironmentalDataPoint): { label: string; tone: "ok" | "warn" | "alert" } {
  if (pt.variable === "rainfall") {
    if (pt.value >= 120) return { label: "Heavy Rainfall", tone: "alert" };
    if (pt.value >= 90) return { label: "Elevated Rain", tone: "warn" };
    return { label: "Normal", tone: "ok" };
  }
  if (pt.variable === "water_level") {
    if (pt.value >= 4.2) return { label: "Near Danger (4.5m)", tone: "alert" };
    if (pt.value >= 3.5) return { label: "Elevated Stage", tone: "warn" };
    return { label: "Safe Stage", tone: "ok" };
  }
  if (pt.variable === "surface_temperature") {
    if (pt.value >= 36.5) return { label: "High Heat Island", tone: "alert" };
    if (pt.value >= 34.0) return { label: "Moderate Heat", tone: "warn" };
    return { label: "Cool Baseline", tone: "ok" };
  }
  if (pt.variable === "air_quality") {
    if (pt.value >= 150) return { label: "Unhealthy AQI", tone: "alert" };
    if (pt.value >= 100) return { label: "Moderate AQI", tone: "warn" };
    return { label: "Good AQI", tone: "ok" };
  }
  return { label: "Active", tone: "ok" };
}

export default function LeafletMap({
  sensors,
  historical,
  activeProject,
  layers,
  focusMode,
  onSelectFeature,
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const groupsRef = useRef<{
    hazards: L.LayerGroup;
    historical: L.LayerGroup;
    corridor: L.LayerGroup;
    sensors: L.LayerGroup;
  } | null>(null);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [18.61, 73.81],
      zoom: 12,
      zoomControl: true,
      attributionControl: true,
    });

    const isDark = document.documentElement.classList.contains("dark");
    const tileUrl = isDark
      ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
      : "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png";

    const tile = L.tileLayer(tileUrl, {
      attribution: "&copy; OpenStreetMap &copy; CARTO",
      maxZoom: 18,
    }).addTo(map);

    const hazards = L.layerGroup().addTo(map);
    const histGroup = L.layerGroup().addTo(map);
    const corridor = L.layerGroup().addTo(map);
    const sensorGroup = L.layerGroup().addTo(map);

    mapRef.current = map;
    tileRef.current = tile;
    groupsRef.current = {
      hazards,
      historical: histGroup,
      corridor,
      sensors: sensorGroup,
    };

    // Watch theme changes on <html>
    const observer = new MutationObserver(() => {
      const darkNow = document.documentElement.classList.contains("dark");
      tileRef.current?.setUrl(
        darkNow
          ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
          : "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
      );
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    return () => {
      observer.disconnect();
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      groupsRef.current = null;
    };
  }, []);

  // Render layers whenever data, toggles, or activeProject change
  useEffect(() => {
    const map = mapRef.current;
    const groups = groupsRef.current;
    if (!map || !groups) return;

    groups.hazards.clearLayers();
    groups.historical.clearLayers();
    groups.corridor.clearLayers();
    groups.sensors.clearLayers();

    // 1. Hazard Influence Zones
    if (layers.hazards) {
      sensors.forEach((s) => {
        if (!s.location?.coordinates) return;
        const [lon, lat] = s.location.coordinates;
        const sev = getSensorSeverity(s);
        if (sev.tone === "ok") return;

        const color = VARIABLE_COLORS[s.variable] || "#f59e0b";
        L.circle([lat, lon], {
          radius: sev.tone === "alert" ? 1350 : 950,
          color,
          weight: 1,
          opacity: 0.35,
          fillColor: color,
          fillOpacity: sev.tone === "alert" ? 0.14 : 0.08,
          interactive: false,
        }).addTo(groups.hazards);
      });
    }

    // 2. Historical Projects
    if (layers.historical) {
      historical.forEach((proj) => {
        const coords = proj.geometry?.coordinates;
        if (!coords || coords.length < 2) return;
        const latLngs: [number, number][] = coords.map(([lon, lat]) => [lat, lon]);
        const line = L.polyline(latLngs, {
          color: "#64748b",
          weight: 4,
          opacity: 0.75,
        }).addTo(groups.historical);

        line.bindTooltip(
          `<strong>${proj.project_name}</strong><br/>${proj.ward_no} · Rs ${proj.actual_cost_crores} Cr · -${proj.heat_reduction_c}°C`,
          { sticky: true },
        );

        line.on("click", () => {
          onSelectFeature({
            title: proj.project_name,
            subtitle: `${proj.project_type.replace("_", " ").toUpperCase()} · ${proj.ward_no}`,
            domain: "Completed Historical Project",
            badge: { label: "Completed", tone: "ok" },
            details: [
              { label: "Corridor", value: proj.location_description },
              { label: "Actual Cost", value: `Rs. ${proj.actual_cost_crores} Cr` },
              { label: "Cooling Achieved", value: `-${proj.heat_reduction_c}°C` },
              { label: "Trees Planted", value: proj.trees_planted.toLocaleString() },
              { label: "Flood Delta", value: proj.flood_risk_change_pct !== null ? `${proj.flood_risk_change_pct}%` : "—" },
            ],
            description: proj.notes || "Completed PCMC infrastructure benchmark project.",
          });
        });
      });
    }

    // 3. Active Project Corridor
    const startCoords = activeProject?.location?.start_coords;
    const endCoords = activeProject?.location?.end_coords;
    if (layers.corridor && startCoords && endCoords) {
      const startLL: [number, number] = [startCoords[1], startCoords[0]];
      const endLL: [number, number] = [endCoords[1], endCoords[0]];
      const corridorTitle = activeProject?.location?.corridor || activeProject?.parsed_request?.location_description || "Active Corridor";
      const rec = activeProject?.recommended;

      // Tree canopy buffer halo
      L.polyline([startLL, endLL], {
        color: "#1e4636",
        weight: 16,
        opacity: 0.2,
        lineCap: "round",
        interactive: false,
      }).addTo(groups.corridor);

      // Core alignment
      const core = L.polyline([startLL, endLL], {
        color: "#1e4636",
        weight: 4.5,
        opacity: 0.95,
        lineCap: "round",
      }).addTo(groups.corridor);

      core.bindTooltip(
        `<strong>${corridorTitle}</strong><br/>${activeProject?.location?.estimated_length_km || "—"} km · Rs ${rec?.estimated_cost_crores || "—"} Cr`,
        { sticky: true },
      );

      const handleSelectCorridor = () => {
        onSelectFeature({
          title: corridorTitle,
          subtitle: `${activeProject?.parsed_request?.project_type?.replace("_", " ").toUpperCase()} · ${activeProject?.location?.estimated_length_km || "—"} km`,
          domain: "Active Project Corridor",
          badge: activeProject?.status === "approved"
            ? { label: "Approved", tone: "ok" }
            : { label: "Proposed", tone: "warn" },
          details: [
            { label: "Sanctioned Budget", value: `Rs. ${activeProject?.parsed_request?.budget_crores || "—"} Cr` },
            { label: "Recommended Capex", value: rec ? `Rs. ${rec.estimated_cost_crores} Cr` : "—" },
            { label: "Projected Cooling", value: rec ? `-${rec.heat_reduction_c}°C` : "—" },
            { label: "UHI Baseline", value: activeProject?.location?.uhi_baseline_severity_c ? `+${activeProject.location.uhi_baseline_severity_c}°C` : "—" },
            { label: "Flood Vulnerability", value: activeProject?.location?.flood_vulnerability || "—" },
          ],
          description: activeProject?.summary || "Active infrastructure alignment evaluated by the decision engine.",
        });
      };

      core.on("click", handleSelectCorridor);

      L.circleMarker(startLL, {
        radius: 6,
        color: "#ffffff",
        weight: 2,
        fillColor: "#1e4636",
        fillOpacity: 1,
      })
        .bindTooltip("Start")
        .on("click", handleSelectCorridor)
        .addTo(groups.corridor);

      L.circleMarker(endLL, {
        radius: 6,
        color: "#ffffff",
        weight: 2,
        fillColor: "#0891b2",
        fillOpacity: 1,
      })
        .bindTooltip("End")
        .on("click", handleSelectCorridor)
        .addTo(groups.corridor);
    }

    // 4. Live PostGIS Sensors
    if (layers.sensors) {
      sensors.forEach((s) => {
        if (!s.location?.coordinates) return;
        const [lon, lat] = s.location.coordinates;
        const color = VARIABLE_COLORS[s.variable] || "#1e4636";
        const sev = getSensorSeverity(s);

        const marker = L.circleMarker([lat, lon], {
          radius: sev.tone === "alert" ? 8 : 6.5,
          color: "#ffffff",
          weight: 2,
          fillColor: color,
          fillOpacity: 0.95,
        }).addTo(groups.sensors);

        marker.bindTooltip(
          `<strong>${s.source}</strong><br/>${s.variable.replace("_", " ")}: <strong>${s.value} ${s.unit}</strong> (${sev.label})`,
          { direction: "top", offset: [0, -6] },
        );

        marker.on("click", () => {
          onSelectFeature({
            title: s.source,
            subtitle: s.variable.replace("_", " ").toUpperCase(),
            domain: "Live PostGIS Sensor",
            badge: sev,
            details: [
              { label: "Current Reading", value: `${s.value} ${s.unit}` },
              { label: "Status", value: sev.label },
              { label: "Coordinates", value: `${lat.toFixed(4)}°N, ${lon.toFixed(4)}°E` },
              { label: "Updated", value: new Date(s.recorded_at).toLocaleString() },
            ],
            description: `Live environmental telemetry stored in PostGIS (environmental.data_points).`,
          });
        });
      });
    }
  }, [sensors, historical, activeProject, layers, onSelectFeature]);

  // Fit bounds when focusMode or activeProject changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const startCoords = activeProject?.location?.start_coords;
    const endCoords = activeProject?.location?.end_coords;

    if (focusMode === "corridor" && startCoords && endCoords) {
      const bounds = L.latLngBounds(
        [startCoords[1], startCoords[0]],
        [endCoords[1], endCoords[0]],
      );
      map.fitBounds(bounds.pad(0.65), { maxZoom: 14, animate: true });
      return;
    }

    const pts: [number, number][] = [];
    sensors.forEach((s) => {
      if (s.location?.coordinates) pts.push([s.location.coordinates[1], s.location.coordinates[0]]);
    });
    historical.forEach((h) => {
      h.geometry?.coordinates?.forEach(([lon, lat]) => pts.push([lat, lon]));
    });
    if (pts.length > 0) {
      map.fitBounds(L.latLngBounds(pts).pad(0.12), { maxZoom: 13, animate: true });
    }
  }, [focusMode, activeProject, sensors, historical]);

  return <div ref={containerRef} className="w-full h-full z-0" />;
}

"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  RefreshCw,
  AlertCircle,
  Paperclip,
  FileText,
  X,
  ChevronDown,
  Check,
  Plus,
  Pencil,
} from "lucide-react";
import { infraApi, type AnalysisResult } from "../lib/infra-api";
import { climateApi } from "../lib/api";
import type { UploadedFile } from "../lib/types";

interface Props {
  mode: "new" | "existing";
  onModeChange: (mode: "new" | "existing") => void;
  activeProject: AnalysisResult | null;
  onResult: (result: AnalysisResult) => void;
  recentProjects: AnalysisResult[];
  onSelectProject: (project: AnalysisResult) => void;
  onRefreshProjects?: () => void;
  isLoading: boolean;
  setIsLoading: (v: boolean) => void;
}

const QUICK_FILLS = [
  {
    label: "Road Widening",
    text: "Widen the road between Nigdi and Akurdi by 6 metres, budget Rs 25 crore, complete in 12 months with tree plantation",
  },
  {
    label: "Metro Extension",
    text: "Extend metro line from Pimpri to Bhosari, 3 km, budget Rs 500 crore, 24 months",
  },
  {
    label: "Urban Park",
    text: "Create a new biodiversity park in Wakad near the Pavana river, budget Rs 5 crore, within 8 months",
  },
  {
    label: "Storm Drainage",
    text: "Upgrade storm drainage in Hinjawadi IT Park area, 2 km network, budget Rs 8 crore, 6 months",
  },
];

function ProjectDetailCard({ proj }: { proj: AnalysisResult }) {
  const parsed = proj.parsed_request;
  const rec = proj.recommended;
  const isApproved = Boolean(proj.approved_candidate_id || proj.status === "approved");

  return (
    <div className="panel p-3.5 shadow-lg space-y-2.5 text-xs w-72 bg-notion-sidebar">
      <div className="flex items-start justify-between gap-2 border-b border-notion-border pb-2">
        <div className="min-w-0">
          <div className="font-medium text-notion-text truncate">
            {parsed?.location_description || "PCMC Project"}
          </div>
          <div className="text-[11px] text-notion-secondary capitalize mt-0.5">
            {parsed?.project_type?.replace("_", " ") || "infrastructure"} ·{" "}
            {parsed?.budget_crores ? `Rs ${parsed.budget_crores} Cr` : "Budget open"}
            {parsed?.deadline_months ? ` · ${parsed.deadline_months} mo` : ""}
          </div>
        </div>
        <span
          className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${
            isApproved
              ? "bg-accent-soft text-accent"
              : "bg-notion-hover text-notion-secondary"
          }`}
        >
          {isApproved ? "Approved" : "Analyzed"}
        </span>
      </div>

      {rec && (
        <div className="space-y-1.5">
          <div className="text-[11px] text-notion-secondary">
            Top option: <span className="text-notion-text font-medium">{rec.design_title}</span>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px]">
            <span className="text-notion-secondary">
              Cost: <strong className="text-notion-text">Rs {rec.estimated_cost_crores} Cr</strong>
            </span>
            <span className="text-notion-secondary">
              Cooling: <strong className="text-notion-text">-{rec.heat_reduction_c}°C</strong>
            </span>
            <span className="text-notion-secondary">
              Traffic: <strong className="text-notion-text">+{rec.traffic_change_pct}%</strong>
            </span>
            <span className="text-notion-secondary">
              Flood: <strong className="text-notion-text">{rec.flood_risk_change_pct}%</strong>
            </span>
          </div>
        </div>
      )}

      {proj.raw_request && (
        <p className="text-[11px] text-notion-secondary line-clamp-2 pt-1.5 border-t border-notion-border leading-relaxed">
          {proj.raw_request}
        </p>
      )}
    </div>
  );
}

export function InfraRequestForm({
  mode,
  onModeChange,
  activeProject,
  onResult,
  recentProjects,
  onSelectProject,
  onRefreshProjects,
  isLoading,
  setIsLoading,
}: Props) {
  const [query, setQuery] = useState("");
  const [officerName, setOfficerName] = useState("PCMC Officer");
  const [attachedFiles, setAttachedFiles] = useState<UploadedFile[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [isTriggerHovered, setIsTriggerHovered] = useState(false);
  const [hoveredProject, setHoveredProject] = useState<AnalysisResult | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
        setHoveredProject(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const activeProjectId = activeProject?.request_id;
  const activeSaved =
    recentProjects.find((p) => p.request_id === activeProjectId) || recentProjects[0] || null;

  const startNewProject = (prefillText = "") => {
    setQuery(prefillText);
    setAttachedFiles([]);
    setError(null);
    onModeChange("new");
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setIsUploading(true);
    setError(null);

    try {
      if (
        !query.trim() &&
        (file.type.startsWith("text/") || /\.(txt|md)$/i.test(file.name)) &&
        file.size <= 100 * 1024
      ) {
        const text = await file.text();
        if (text.trim()) {
          setQuery(text.trim().slice(0, 2000));
        }
      }

      const uploaded = await climateApi.uploadFile(file, "PCMC Municipal Area");
      setAttachedFiles((prev) => [uploaded, ...prev.filter((f) => f.id !== uploaded.id)]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to upload file.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemoveFile = async (id: string) => {
    try {
      await climateApi.deleteFile(id);
      setAttachedFiles((prev) => prev.filter((f) => f.id !== id));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to remove file.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!query.trim() && attachedFiles.length === 0) || isLoading) return;
    setIsLoading(true);
    setError(null);
    try {
      const fileContext = attachedFiles
        .map((f) => `[Attached: ${f.original_name} — ${f.summary}]`)
        .join(" ");
      const rawRequest = query.trim()
        ? fileContext
          ? `${query.trim()}\n${fileContext}`
          : query.trim()
        : fileContext;

      const result = await infraApi.analyze({
        raw_request: rawRequest,
        officer_name: officerName.trim() || "PCMC Officer",
      });
      setQuery("");
      setAttachedFiles([]);
      onResult(result);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to analyze project request.");
    } finally {
      setIsLoading(false);
    }
  };

  const savedDropdown = recentProjects.length > 0 && (
    <div ref={dropdownRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          const next = !dropdownOpen;
          setDropdownOpen(next);
          if (next) onRefreshProjects?.();
        }}
        onMouseEnter={() => setIsTriggerHovered(true)}
        onMouseLeave={() => setIsTriggerHovered(false)}
        aria-haspopup="listbox"
        aria-expanded={dropdownOpen}
        className="field px-3 py-1.5 text-xs text-notion-text flex items-center justify-between gap-2.5 min-w-[200px] max-w-[250px] cursor-pointer hover:bg-notion-hover transition-colors"
      >
        <span className="truncate">
          {activeSaved?.parsed_request?.location_description || "Saved projects"}
          {activeSaved?.parsed_request?.budget_crores
            ? ` · Rs ${activeSaved.parsed_request.budget_crores} Cr`
            : ""}
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-notion-secondary shrink-0" />
      </button>

      {!dropdownOpen && isTriggerHovered && activeSaved && (
        <div className="absolute right-0 top-full mt-1.5 z-40 pointer-events-none">
          <ProjectDetailCard proj={activeSaved} />
        </div>
      )}

      {dropdownOpen && (
        <div className="absolute right-0 top-full mt-1.5 z-50 flex flex-col sm:flex-row-reverse items-start gap-2">
          <div
            role="listbox"
            className="panel shadow-lg py-1 w-64 max-h-64 overflow-y-auto bg-notion-sidebar"
          >
            {recentProjects.map((proj) => {
              const isSelected = proj.request_id === activeProjectId && mode === "existing";
              const loc = proj.parsed_request?.location_description || "Project";
              const type = proj.parsed_request?.project_type?.replace("_", " ") || "";
              const budget = proj.parsed_request?.budget_crores;
              return (
                <button
                  key={proj.request_id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHoveredProject(proj)}
                  onMouseLeave={() => setHoveredProject(null)}
                  onClick={() => {
                    onSelectProject(proj);
                    onModeChange("existing");
                    setDropdownOpen(false);
                    setHoveredProject(null);
                  }}
                  className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-accent-soft text-accent font-medium"
                      : "text-notion-text hover:bg-notion-hover"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{loc}</div>
                    <div className="text-[11px] text-notion-secondary capitalize">
                      {type}
                      {budget ? ` · Rs ${budget} Cr` : ""}
                      {proj.status === "approved" ? " · Approved" : ""}
                    </div>
                  </div>
                  {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>

          {hoveredProject && (
            <div className="pointer-events-none">
              <ProjectDetailCard proj={hoveredProject} />
            </div>
          )}
        </div>
      )}
    </div>
  );

  // EXISTING PROJECT VIEW (Read-only prompt + clear switch to New Project)
  if (mode === "existing" && activeProject) {
    const isApproved = Boolean(activeProject.approved_candidate_id || activeProject.status === "approved");
    return (
      <section className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="page-kicker">{isApproved ? "Approved project" : "Saved project"}</p>
            <h1 className="page-title mt-1 truncate">
              {activeProject.parsed_request?.location_description || "Project overview"}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {savedDropdown}
            <button
              type="button"
              onClick={() => startNewProject(activeProject.raw_request || "")}
              className="btn-quiet px-3 py-1.5 text-xs font-medium flex items-center gap-1.5"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Duplicate &amp; edit</span>
            </button>
            <button
              type="button"
              onClick={() => startNewProject("")}
              className="btn-primary px-3.5 py-1.5 text-xs flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New project</span>
            </button>
          </div>
        </div>

        {activeProject.raw_request && (
          <div className="panel px-4 py-3 text-xs text-notion-secondary leading-relaxed">
            <span className="text-notion-text font-medium mr-1.5">Proposal brief:</span>
            <span>{activeProject.raw_request}</span>
          </div>
        )}
      </section>
    );
  }

  // NEW PROJECT COMPOSER VIEW
  return (
    <section className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="max-w-xl">
          <p className="page-kicker">New project</p>
          <h1 className="page-title mt-1">Describe the proposal</h1>
          <p className="text-sm text-notion-secondary mt-2 leading-relaxed">
            Write it the way you would in a note or attach a supporting file. Location, budget, and timeline are read from the input.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {savedDropdown}
          {activeProject && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                onModeChange("existing");
              }}
              className="btn-quiet px-3 py-1.5 text-xs font-medium"
            >
              Back to saved project
            </button>
          )}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="panel p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {QUICK_FILLS.map((qf) => (
            <button
              key={qf.label}
              type="button"
              onClick={() => {
                setQuery(qf.text);
                setError(null);
              }}
              className="text-xs text-notion-secondary hover:text-notion-text underline-offset-2 hover:underline cursor-pointer"
            >
              {qf.label}
            </button>
          ))}
        </div>

        <textarea
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          rows={4}
          className="field w-full p-3 text-sm placeholder-notion-secondary resize-none leading-relaxed"
          placeholder="Widen the road between Nigdi and Akurdi by 6 metres, budget Rs 25 crore, complete in 12 months with tree plantation"
        />

        {attachedFiles.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {attachedFiles.map((f) => (
              <span
                key={f.id}
                title={f.summary}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-notion-border bg-notion-hover/60 text-xs text-notion-text"
              >
                <FileText className="w-3.5 h-3.5 text-notion-secondary shrink-0" />
                <span className="max-w-[200px] truncate">{f.original_name}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveFile(f.id)}
                  title="Remove file"
                  className="text-notion-secondary hover:text-notion-text cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 text-xs text-danger bg-danger-soft border border-danger rounded-md px-3 py-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="officer-name-input" className="text-xs text-notion-secondary whitespace-nowrap">
                Officer
              </label>
              <input
                id="officer-name-input"
                type="text"
                value={officerName}
                onChange={(e) => setOfficerName(e.target.value)}
                className="field px-3 py-1.5 text-xs w-40"
                placeholder="Officer name"
              />
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.geojson,.json,.csv,.xlsx,.xls,.kml,.txt"
              onChange={handleFileSelected}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading || isLoading}
              title="Upload supporting file (PDF, GeoJSON, CSV, XLSX, TXT)"
              className="btn-quiet px-3 py-1.5 text-xs font-medium flex items-center gap-1.5"
            >
              {isUploading ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Paperclip className="w-3.5 h-3.5" />
              )}
              <span>{isUploading ? "Uploading..." : "Upload file"}</span>
            </button>
          </div>

          <button
            type="submit"
            disabled={isLoading || (!query.trim() && attachedFiles.length === 0)}
            className="btn-primary px-4 py-2 text-sm flex items-center justify-center gap-2"
          >
            {isLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
            <span>{isLoading ? "Reading…" : "Run analysis"}</span>
          </button>
        </div>
      </form>
    </section>
  );
}

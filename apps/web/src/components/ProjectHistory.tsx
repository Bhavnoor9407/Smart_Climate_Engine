"use client";

import React, { useState, useEffect } from "react";
import { RefreshCw, Trash2, ArrowUpRight, Search, CheckCircle2 } from "lucide-react";
import { infraApi, type AnalysisResult, type HistoricalProject } from "../lib/infra-api";

interface ProjectHistoryProps {
  recentProjects: AnalysisResult[];
  activeProjectId?: string;
  onSelectProject: (project: AnalysisResult) => void;
  onDeleteProject: (requestId: string) => Promise<void>;
  onRefreshProjects: () => void;
}

export function ProjectHistory({
  recentProjects,
  activeProjectId,
  onSelectProject,
  onDeleteProject,
  onRefreshProjects,
}: ProjectHistoryProps) {
  const [historical, setHistorical] = useState<HistoricalProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"all" | "proposals" | "completed">("all");

  const loadAll = () => {
    setLoading(true);
    onRefreshProjects();
    infraApi
      .getHistoricalProjects()
      .then((res) => {
        setHistorical(res.data || []);
      })
      .catch((err) => {
        console.error("Failed to fetch historical projects:", err);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let active = true;
    infraApi
      .getHistoricalProjects()
      .then((res) => {
        if (active) setHistorical(res.data || []);
      })
      .catch((err) => {
        console.error("Failed to fetch historical projects:", err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const q = search.trim().toLowerCase();

  const filteredProposals = recentProjects.filter((p) => {
    if (!q) return true;
    return (
      (p.parsed_request?.location_description || "").toLowerCase().includes(q) ||
      (p.parsed_request?.project_type || "").toLowerCase().includes(q) ||
      (p.raw_request || "").toLowerCase().includes(q) ||
      (p.officer_name || "").toLowerCase().includes(q)
    );
  });

  const filteredHistorical = historical.filter((h) => {
    if (!q) return true;
    return (
      h.project_name.toLowerCase().includes(q) ||
      h.location_description.toLowerCase().includes(q) ||
      h.project_type.toLowerCase().includes(q) ||
      (h.ward_no || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="page-kicker">History</p>
          <h1 className="page-title mt-1">All projects</h1>
          <p className="text-sm text-notion-secondary mt-2">
            {recentProjects.length} analyzed proposals and {historical.length} completed PCMC projects.
          </p>
        </div>

        <button
          type="button"
          onClick={loadAll}
          disabled={loading}
          className="btn-quiet px-3 py-1.5 text-xs font-medium flex items-center gap-1.5 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Filter & Search bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-xs">
          {[
            { id: "all", label: `All (${filteredProposals.length + filteredHistorical.length})` },
            { id: "proposals", label: `Analyzed Proposals (${filteredProposals.length})` },
            { id: "completed", label: `Completed PCMC (${filteredHistorical.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setView(tab.id as typeof view)}
              className={`px-3 py-1.5 rounded-md border text-xs transition-colors cursor-pointer ${
                view === tab.id
                  ? "bg-accent-soft text-accent border-accent/20 font-medium"
                  : "border-transparent text-notion-secondary hover:text-notion-text hover:bg-notion-hover"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-notion-secondary absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search corridor, type, ward..."
            className="field w-full pl-8 pr-3 py-1.5 text-xs placeholder-notion-secondary"
          />
        </div>
      </div>

      {/* Section 1: Analyzed Proposals */}
      {(view === "all" || view === "proposals") && (
        <div className="space-y-3">
          <h2 className="text-xs font-medium text-notion-secondary uppercase tracking-wider">
            Analyzed Proposals
          </h2>

          {filteredProposals.length === 0 ? (
            <div className="panel p-6 text-center text-xs text-notion-secondary">
              No analyzed proposals match your search.
            </div>
          ) : (
            <div className="panel overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="border-b border-notion-border text-notion-secondary text-xs">
                    <tr>
                      <th className="px-4 py-3 font-medium">Corridor</th>
                      <th className="px-4 py-3 font-medium">Type</th>
                      <th className="px-4 py-3 font-medium">Budget</th>
                      <th className="px-4 py-3 font-medium">Recommended</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-notion-border">
                    {filteredProposals.map((proj) => {
                      const isActive = proj.request_id === activeProjectId;
                      const isApproved = Boolean(proj.approved_candidate_id || proj.status === "approved");
                      return (
                        <tr key={proj.request_id} className="hover:bg-notion-hover/50 transition-colors">
                          <td className="px-4 py-3">
                            <div className="font-medium text-notion-text">
                              {proj.parsed_request?.location_description || "PCMC Project"}
                            </div>
                            <div className="text-[11px] text-notion-secondary truncate max-w-[260px]">
                              {proj.officer_name || "PCMC Officer"}
                              {proj.created_at
                                ? ` · ${new Date(proj.created_at).toLocaleDateString()}`
                                : ""}
                            </div>
                          </td>
                          <td className="px-4 py-3 capitalize text-notion-secondary whitespace-nowrap">
                            {proj.parsed_request?.project_type?.replace("_", " ") || "—"}
                          </td>
                          <td className="px-4 py-3 font-mono text-notion-text whitespace-nowrap">
                            {proj.parsed_request?.budget_crores
                              ? `Rs ${proj.parsed_request.budget_crores} Cr`
                              : "—"}
                          </td>
                          <td className="px-4 py-3">
                            <div className="text-notion-text text-xs">
                              {proj.recommended?.design_title || "—"}
                            </div>
                            {proj.recommended && (
                              <div className="text-[11px] font-mono text-notion-secondary">
                                Rs {proj.recommended.estimated_cost_crores} Cr · -{proj.recommended.heat_reduction_c}°C
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {isApproved ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-accent-soft text-accent text-[11px] font-medium">
                                <CheckCircle2 className="w-3 h-3" /> Approved
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-notion-hover text-notion-secondary text-[11px]">
                                Analyzed
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onSelectProject(proj)}
                                className={`btn-quiet px-2.5 py-1 text-xs inline-flex items-center gap-1 ${
                                  isActive ? "border-accent text-accent" : ""
                                }`}
                              >
                                <span>{isActive ? "Open" : "Open"}</span>
                                <ArrowUpRight className="w-3 h-3" />
                              </button>
                              {proj.request_id && (
                                <button
                                  type="button"
                                  title="Delete saved proposal"
                                  onClick={() => void onDeleteProject(proj.request_id!)}
                                  className="p-1.5 rounded text-notion-secondary hover:text-danger hover:bg-danger-soft cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Section 2: Completed PCMC Historical Projects */}
      {(view === "all" || view === "completed") && (
        <div className="space-y-3">
          <h2 className="text-xs font-medium text-notion-secondary uppercase tracking-wider">
            Completed PCMC Projects (Baseline Catalog)
          </h2>

          {filteredHistorical.length === 0 ? (
            <div className="panel p-6 text-center text-xs text-notion-secondary">
              {loading ? "Loading completed projects..." : "No completed projects match your search."}
            </div>
          ) : (
            <div className="panel overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="border-b border-notion-border text-notion-secondary text-xs">
                    <tr>
                      <th className="px-4 py-3 font-medium">Project</th>
                      <th className="px-4 py-3 font-medium">Type</th>
                      <th className="px-4 py-3 font-medium">Ward</th>
                      <th className="px-4 py-3 font-medium">Actual Cost</th>
                      <th className="px-4 py-3 font-medium">Cooling</th>
                      <th className="px-4 py-3 font-medium">Trees</th>
                      <th className="px-4 py-3 font-medium">Completed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-notion-border">
                    {filteredHistorical.map((h) => (
                      <tr key={h.id} className="hover:bg-notion-hover/50 transition-colors">
                        <td className="px-4 py-3">
                          <div className="font-medium text-notion-text">{h.project_name}</div>
                          <div className="text-[11px] text-notion-secondary">{h.location_description}</div>
                        </td>
                        <td className="px-4 py-3 capitalize text-notion-secondary whitespace-nowrap">
                          {h.project_type.replace("_", " ")}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-notion-secondary whitespace-nowrap">
                          {h.ward_no}
                        </td>
                        <td className="px-4 py-3 font-mono text-notion-text whitespace-nowrap">
                          Rs {h.actual_cost_crores} Cr
                        </td>
                        <td className="px-4 py-3 font-mono text-notion-text whitespace-nowrap">
                          -{h.heat_reduction_c}°C
                        </td>
                        <td className="px-4 py-3 font-mono text-notion-text whitespace-nowrap">
                          {h.trees_planted.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-notion-secondary whitespace-nowrap">
                          {h.completed_at ? new Date(h.completed_at).toLocaleDateString() : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

"use client";

import React, { useState, useEffect } from "react";
import { Navbar } from "../components/Navbar";
import { DecisionMatrix } from "../components/DecisionMatrix";
import { ScenarioSimulator } from "../components/ScenarioSimulator";
import { OfficialChat } from "../components/OfficialChat";
import { GeospatialMap } from "../components/GeospatialMap";
import { InfraRequestForm } from "../components/InfraRequestForm";
import { InfraResultDashboard } from "../components/InfraResultDashboard";
import { ProjectHistory } from "../components/ProjectHistory";
import { infraApi, type AnalysisResult, type DesignCandidate } from "../lib/infra-api";

export default function Home() {
  const [activeTab, setActiveTab] = useState<string>("infra");
  const [recentProjects, setRecentProjects] = useState<AnalysisResult[]>([]);
  const [activeProject, setActiveProject] = useState<AnalysisResult | null>(null);
  const [analyzeMode, setAnalyzeMode] = useState<"new" | "existing">("new");
  const [infraLoading, setInfraLoading] = useState<boolean>(false);
  const [isApproving, setIsApproving] = useState<boolean>(false);
  const [chatInitialPrompt, setChatInitialPrompt] = useState<string | null>(null);

  useEffect(() => {
    infraApi
      .listRequests()
      .then((res) => {
        if (res.data && res.data.length > 0) {
          setRecentProjects(res.data);
          setActiveProject(res.data[0]);
          setAnalyzeMode("existing");
        }
      })
      .catch((err) => {
        console.error("Failed to load recent requests:", err);
      });
  }, []);

  const handleProjectResult = (result: AnalysisResult) => {
    if (result && result.success) {
      setActiveProject(result);
      setAnalyzeMode("existing");
      infraApi
        .listRequests()
        .then((res) => {
          if (res.data) setRecentProjects(res.data);
        })
        .catch(() => {
          setRecentProjects((prev) => [
            result,
            ...prev.filter((p) => p.request_id !== result.request_id),
          ]);
        });
    }
  };

  const handleApprove = async (candidate: DesignCandidate) => {
    if (!activeProject?.request_id || isApproving) return;
    setIsApproving(true);
    try {
      const res = await infraApi.approveRequest(activeProject.request_id, {
        candidate_id: candidate.id,
        rank: candidate.rank,
        officer_name: activeProject.officer_name || "PCMC Officer",
      });

      const updated: AnalysisResult = {
        ...activeProject,
        status: "approved",
        approved_candidate_id: res.data.candidate_id,
        approved_at: res.data.approved_at,
      };
      setActiveProject(updated);
      setRecentProjects((prev) =>
        prev.map((p) => (p.request_id === updated.request_id ? updated : p)),
      );
    } catch (err) {
      console.error("Approval failed:", err);
    } finally {
      setIsApproving(false);
    }
  };

  const handleDeleteProject = async (requestId: string) => {
    try {
      await infraApi.deleteRequest(requestId);
      setRecentProjects((prev) => {
        const next = prev.filter((p) => p.request_id !== requestId);
        if (activeProject?.request_id === requestId) {
          const fallback = next[0] || null;
          setActiveProject(fallback);
          if (!fallback) setAnalyzeMode("new");
        }
        return next;
      });
    } catch (err) {
      console.error("Failed to delete request:", err);
    }
  };

  const handleRefreshProjects = () => {
    infraApi
      .listRequests()
      .then((res) => {
        if (res.data) setRecentProjects(res.data);
      })
      .catch(() => {});
  };

  const handleNavigateToChat = (query: string) => {
    setChatInitialPrompt(query);
    setActiveTab("chat");
  };

  return (
    <div className="min-h-screen lg:flex bg-notion-bg text-notion-text font-sans">
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        activeProject={activeProject}
      />

      <div className="flex-1 min-w-0 flex flex-col">
      <main className="flex-1 max-w-5xl w-full mx-auto px-5 sm:px-8 py-8">
        {activeTab === "infra" && (
          <div className="space-y-5">
            <InfraRequestForm
              mode={analyzeMode}
              onModeChange={setAnalyzeMode}
              activeProject={activeProject}
              onResult={handleProjectResult}
              recentProjects={recentProjects}
              onSelectProject={(proj) => {
                setActiveProject(proj);
                setAnalyzeMode("existing");
              }}
              onRefreshProjects={handleRefreshProjects}
              isLoading={infraLoading}
              setIsLoading={setInfraLoading}
            />
            {analyzeMode === "existing" && (
              <InfraResultDashboard
                result={activeProject}
                onApprove={handleApprove}
                isApproving={isApproving}
              />
            )}
          </div>
        )}

        {activeTab === "matrix" && (
          <DecisionMatrix
            key={activeProject?.request_id || "matrix-empty"}
            activeProject={activeProject}
            onApprove={handleApprove}
            isApproving={isApproving}
            onNavigateToTab={setActiveTab}
            onNavigateToChat={handleNavigateToChat}
          />
        )}

        {activeTab === "simulator" && (
          <ScenarioSimulator
            key={activeProject?.request_id || "sim-default"}
            activeProject={activeProject}
            onNavigateToChat={handleNavigateToChat}
          />
        )}

        {activeTab === "gis" && <GeospatialMap activeProject={activeProject} />}

        {activeTab === "chat" && (
          <OfficialChat
            activeProject={activeProject}
            initialPrompt={chatInitialPrompt}
            onClearInitialPrompt={() => setChatInitialPrompt(null)}
          />
        )}

        {activeTab === "history" && (
          <ProjectHistory
            recentProjects={recentProjects}
            activeProjectId={activeProject?.request_id}
            onSelectProject={(proj) => {
              setActiveProject(proj);
              setAnalyzeMode("existing");
              setActiveTab("infra");
            }}
            onDeleteProject={handleDeleteProject}
            onRefreshProjects={handleRefreshProjects}
          />
        )}
      </main>

      <footer className="px-5 sm:px-8 py-5 text-[11px] text-notion-secondary">
        Pimpri-Chinchwad Municipal Corporation
      </footer>
      </div>
    </div>
  );
}

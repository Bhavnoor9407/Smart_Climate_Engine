"use client";

import React, { useSyncExternalStore } from "react";
import { Sun, Moon, History } from "lucide-react";
import type { AnalysisResult } from "../lib/infra-api";

interface NavbarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  activeProject: AnalysisResult | null;
}

const TABS = [
  { id: "infra", label: "Analyze" },
  { id: "matrix", label: "Compare" },
  { id: "simulator", label: "Simulate" },
  { id: "gis", label: "Map" },
  { id: "chat", label: "Assistant" },
];

function subscribeToTheme(onChange: () => void) {
  const root = document.documentElement;
  try {
    const theme = localStorage.getItem("theme");
    if (theme === "light" || theme === "dark") {
      root.classList.toggle("dark", theme === "dark");
    }
  } catch {
    // Storage may be disabled. Keep the current theme.
  }

  const observer = new MutationObserver(onChange);
  observer.observe(root, { attributeFilter: ["class"] });
  return () => observer.disconnect();
}

export function Navbar({ activeTab, setActiveTab, activeProject }: NavbarProps) {
  const isDark = useSyncExternalStore(
    subscribeToTheme,
    () => document.documentElement.classList.contains("dark"),
    () => false,
  );

  const toggleTheme = () => {
    const dark = document.documentElement.classList.toggle("dark");
    try {
      localStorage.setItem("theme", dark ? "dark" : "light");
    } catch {
      // The selection still applies to this page.
    }
  };

  const corridor = activeProject?.parsed_request?.location_description;
  const budget = activeProject?.parsed_request?.budget_crores;
  const isApproved = Boolean(activeProject?.approved_candidate_id || activeProject?.status === "approved");

  return (
    <aside className="bg-rail border-b lg:border-b-0 lg:border-r border-notion-border lg:sticky lg:top-0 lg:h-screen lg:w-[220px] shrink-0 flex flex-col">
      <div className="px-5 pt-5 pb-4 border-b border-notion-border flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-serif text-[1.15rem] leading-tight text-notion-text">
            Smart Climate Engine
          </div>
          <div className="text-[11px] text-notion-secondary mt-1">Pimpri-Chinchwad</div>
        </div>
        <div className="flex items-center gap-1 lg:hidden">
          <button
            type="button"
            onClick={() => setActiveTab("history")}
            title="Project History"
            className={`p-1.5 rounded cursor-pointer ${
              activeTab === "history"
                ? "bg-accent-soft text-accent"
                : "text-notion-secondary hover:text-notion-text"
            }`}
          >
            <History className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            title={isDark ? "Switch to light mode" : "Switch to dark mode"}
            className="p-1.5 text-notion-secondary hover:text-notion-text cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <nav className="flex lg:flex-col gap-1 px-3 pt-3 pb-3 overflow-x-auto" aria-label="Primary navigation">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={isActive ? "page" : undefined}
              onClick={() => setActiveTab(tab.id)}
              className={`nav-item flex items-center gap-2.5 text-left px-3 py-2 text-sm whitespace-nowrap border ${
                isActive
                  ? "nav-item-active border-accent/20"
                  : "border-transparent"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 transition-opacity ${
                  isActive ? "bg-accent opacity-100" : "opacity-0"
                }`}
              />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="mt-auto hidden lg:block px-5 py-5 border-t border-notion-border space-y-4">
        {corridor ? (
          <div className="space-y-1">
            <div className="text-[11px] text-notion-secondary">
              {isApproved ? "Approved file" : "Open file"}
            </div>
            <div className="text-sm text-notion-text leading-snug">{corridor}</div>
            {budget ? (
              <div className="font-mono text-xs text-notion-secondary">Rs {budget} Cr</div>
            ) : null}
          </div>
        ) : (
          <div className="text-xs text-notion-secondary leading-relaxed">
            No file open. Start from Analyze.
          </div>
        )}
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setActiveTab("history")}
            aria-current={activeTab === "history" ? "page" : undefined}
            className={`btn-quiet flex items-center gap-2 px-2.5 py-1.5 text-xs w-full ${
              activeTab === "history"
                ? "bg-accent-soft text-accent border-accent/20 font-semibold"
                : "text-notion-secondary hover:text-notion-text"
            }`}
          >
            <History className="w-3.5 h-3.5 shrink-0" />
            <span>History</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="btn-quiet flex items-center gap-2 px-2.5 py-1.5 text-xs text-notion-secondary hover:text-notion-text w-full"
          >
            {isDark ? <Sun className="w-3.5 h-3.5 shrink-0" /> : <Moon className="w-3.5 h-3.5 shrink-0" />}
            <span>{isDark ? "Light mode" : "Dark mode"}</span>
          </button>
        </div>
      </div>
    </aside>
  );
}

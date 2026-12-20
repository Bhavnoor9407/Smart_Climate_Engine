"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { Copy, Check, RefreshCw, Paperclip, FileText, X } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { climateApi } from "../lib/api";
import type { ChatMessage, UploadedFile } from "../lib/types";
import type { AnalysisResult } from "../lib/infra-api";

interface OfficialChatProps {
  activeProject?: AnalysisResult | null;
  initialPrompt?: string | null;
  onClearInitialPrompt?: () => void;
}

const WELCOME_MESSAGE: ChatMessage = {
  id: "msg-welcome",
  role: "assistant",
  content:
    "Ask about the open file, uploaded documents, nearby readings, climate rules, or an approval note.",
  timestamp: "",
  suggestedFollowups: [
    "Compare the options on the open file",
    "Summarize nearby sensor readings",
    "Which climate rules apply?",
  ],
};

export function OfficialChat({
  activeProject,
  initialPrompt,
  onClearInitialPrompt,
}: OfficialChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [attachedFiles, setAttachedFiles] = useState<UploadedFile[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeRegion =
    activeProject?.parsed_request?.location_description || "PCMC Municipal Area, Pune";
  const activeBudget = activeProject?.parsed_request?.budget_crores || 25;

  // Load existing uploaded files from PostgreSQL
  useEffect(() => {
    let active = true;
    climateApi
      .getFiles()
      .then((files) => {
        if (active && Array.isArray(files)) {
          setAttachedFiles(files);
        }
      })
      .catch(() => {
        // Ignore silent fetch errors on initial load
      });
    return () => {
      active = false;
    };
  }, []);

  // Scroll only inside the chat message container, never on initial empty render
  useEffect(() => {
    if (messages.length <= 1 && !isLoading) return;
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [messages.length, isLoading]);

  const sendMessage = useCallback(
    async (textToSend?: string) => {
      const query = (textToSend || input).trim();
      if (!query || isLoading) return;

      const userMessage: ChatMessage = {
        id: `usr-${Date.now()}`,
        role: "user",
        content: query,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };

      setMessages((prev) => [...prev, userMessage]);
      setInput("");
      setIsLoading(true);

      try {
        const historyPayload = messages.map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const res = await climateApi.sendChatMessage(
          query,
          historyPayload,
          activeRegion,
          activeBudget,
          ["flood", "heat", "traffic", "cost"],
          activeProject ? (activeProject as unknown as Record<string, unknown>) : undefined,
        );

        setMessages((prev) => [
          ...prev,
          {
            id: `ast-${Date.now()}`,
            role: "assistant",
            content: res.reply,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            suggestedFollowups: res.suggestedFollowups || [],
          },
        ]);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Failed to reach Assistant service.";
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: "assistant",
            content: `Error: ${msg}`,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        ]);
      } finally {
        setIsLoading(false);
      }
    },
    [input, isLoading, messages, activeRegion, activeBudget, activeProject],
  );

  // Handle prompt forwarded from Compare / Simulate tabs
  useEffect(() => {
    if (initialPrompt && initialPrompt.trim()) {
      const prompt = initialPrompt;
      const timer = setTimeout(() => {
        onClearInitialPrompt?.();
        void sendMessage(prompt);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [initialPrompt, onClearInitialPrompt, sendMessage]);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setIsUploading(true);
    setFileError(null);
    try {
      const uploaded = await climateApi.uploadFile(file, activeRegion);
      setAttachedFiles((prev) => [uploaded, ...prev.filter((f) => f.id !== uploaded.id)]);
      setMessages((prev) => [
        ...prev,
        {
          id: `file-${Date.now()}`,
          role: "assistant",
          content: `Attached **${uploaded.original_name}**: ${uploaded.summary}`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } catch (err: unknown) {
      setFileError(err instanceof Error ? err.message : "Failed to upload file.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemoveFile = async (id: string) => {
    try {
      await climateApi.deleteFile(id);
      setAttachedFiles((prev) => prev.filter((f) => f.id !== id));
    } catch (err: unknown) {
      setFileError(err instanceof Error ? err.message : "Failed to remove file.");
    }
  };

  const handleCopy = (content: string, id: string) => {
    navigator.clipboard.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="page-kicker">Assistant</p>
          <h1 className="page-title mt-1">Ask about this file</h1>
        </div>
      </div>

      <div className="panel flex flex-col h-[calc(100vh-15rem)] min-h-[480px] max-h-[680px] overflow-hidden">
        {/* Chatbot top bar */}
        <div className="px-4 py-3 border-b border-notion-border flex items-center justify-between gap-3 bg-notion-sidebar">
          <p className="text-xs text-notion-secondary truncate">
            <span className="text-notion-text font-medium">{activeRegion}</span> · Rs {activeBudget} Cr
          </p>
          <button
            type="button"
            onClick={() => setMessages([WELCOME_MESSAGE])}
            className="btn-quiet px-3 py-1 text-xs font-medium shrink-0"
          >
            Clear
          </button>
        </div>

        {/* Messages */}
        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto space-y-4 p-4 sm:p-5">
          {messages.map((m) => {
            const isUser = m.role === "user";
            return (
              <div
                key={m.id}
                className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
              >
                <div
                  className={`text-sm leading-relaxed max-w-2xl ${
                    isUser
                      ? "msg-user px-4 py-2.5"
                      : "border border-notion-border rounded-xl px-4 py-3 bg-notion-bg text-notion-text"
                  }`}
                >
                {isUser ? (
                  <div className="whitespace-pre-wrap">{m.content}</div>
                ) : (
                  <div className="space-y-2">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        h3: ({ children }) => (
                          <h3 className="font-serif text-lg text-notion-text mb-1.5">{children}</h3>
                        ),
                        p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
                        ul: ({ children }) => <ul className="list-disc pl-5 space-y-1 mb-2">{children}</ul>,
                        ol: ({ children }) => <ol className="list-decimal pl-5 space-y-1 mb-2">{children}</ol>,
                        table: ({ children }) => (
                          <div className="overflow-x-auto my-2 rounded-lg border border-notion-border">
                            <table className="w-full text-left text-xs border-collapse">{children}</table>
                          </div>
                        ),
                        thead: ({ children }) => (
                          <thead className="bg-notion-sidebar border-b border-notion-border">{children}</thead>
                        ),
                        tbody: ({ children }) => <tbody className="divide-y divide-notion-border">{children}</tbody>,
                        th: ({ children }) => <th className="px-3 py-1.5 font-medium">{children}</th>,
                        td: ({ children }) => <td className="px-3 py-1.5">{children}</td>,
                      }}
                    >
                      {m.content}
                    </ReactMarkdown>
                  </div>
                )}

                {!isUser && m.suggestedFollowups && m.suggestedFollowups.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-notion-border flex flex-wrap gap-3">
                    {m.suggestedFollowups.map((f, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => sendMessage(f)}
                        className="text-xs text-notion-secondary hover:text-notion-text underline underline-offset-2 cursor-pointer"
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                )}

                {!isUser && m.id !== "msg-welcome" && (
                  <div className="mt-2.5 pt-2 border-t border-notion-border flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleCopy(m.content, m.id)}
                      className="flex items-center gap-1 text-[11px] text-notion-secondary hover:text-notion-text cursor-pointer"
                    >
                      {copiedId === m.id ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}

          {isLoading && (
            <div className="flex items-center gap-2 text-xs text-notion-secondary">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              <span>Looking that up…</span>
            </div>
          )}
        </div>

        {/* Attached files strip + Input */}
        <div className="px-4 py-3 border-t border-notion-border bg-notion-sidebar space-y-2.5">
        {fileError && (
          <div className="text-xs text-danger bg-danger-soft border border-danger rounded-md px-3 py-1.5 flex items-center justify-between">
            <span>{fileError}</span>
            <button type="button" onClick={() => setFileError(null)} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {attachedFiles.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {attachedFiles.map((f) => (
              <span
                key={f.id}
                title={f.summary}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-notion-border bg-notion-hover/60 text-xs text-notion-text"
              >
                <FileText className="w-3 h-3 text-notion-secondary shrink-0" />
                <span className="max-w-[160px] truncate">{f.original_name}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveFile(f.id)}
                  title="Remove file"
                  className="text-notion-secondary hover:text-notion-text cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="flex items-center gap-2"
        >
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
            title="Add file (PDF, GeoJSON, CSV, XLSX)"
            className="btn-quiet px-3 py-2.5 text-sm flex items-center gap-1.5 shrink-0"
          >
            {isUploading ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Paperclip className="w-4 h-4" />
            )}
            <span className="hidden sm:inline text-xs font-medium">
              {isUploading ? "Uploading..." : "Add file"}
            </span>
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about the corridor, attached files, readings, or rules"
            disabled={isLoading}
            className="field flex-1 px-3.5 py-2.5 text-sm placeholder-notion-secondary"
          />
          <button
            type="submit"
            disabled={isLoading || !input.trim()}
            className="btn-primary px-4 py-2.5 text-sm shrink-0"
          >
            Send
          </button>
        </form>
        </div>
      </div>
    </div>
  );
}

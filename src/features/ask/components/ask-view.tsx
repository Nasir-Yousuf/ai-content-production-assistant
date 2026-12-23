"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  MessageSquareText,
  Send,
  Sparkles,
  Trash2,
  User,
  Wrench,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DbSetupBanner } from "@/components/ui/db-setup-banner";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import type { EpisodeDto, PodcastDto } from "@/lib/db/models";
import type {
  AssistantStreamEvent,
  RagContextStats,
  RagSourceDto,
  RagStreamEvent,
  ToolTraceEntry,
} from "@/lib/validation";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: RagSourceDto[];
  toolTrace?: ToolTraceEntry[];
  activeTools?: string[];
  insufficientEvidence?: boolean;
  contextStats?: RagContextStats;
  model?: string;
  error?: string;
  streaming?: boolean;
}

interface AskViewProps {
  mongoConfigured: boolean;
  geminiConfigured: boolean;
  generationModel: string;
}

export function AskView({
  mongoConfigured,
  geminiConfigured,
  generationModel,
}: AskViewProps) {
  const [podcasts, setPodcasts] = useState<PodcastDto[]>([]);
  const [episodes, setEpisodes] = useState<EpisodeDto[]>([]);
  const [podcastId, setPodcastId] = useState("");
  const [episodeId, setEpisodeId] = useState("");

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [mode, setMode] = useState<"assistant" | "rag">("assistant");
  const [isLoading, setIsLoading] = useState(false);
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({});
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!mongoConfigured) return;

    const queryEpisodeId =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("episodeId") ?? ""
        : "";

    let cancelled = false;
    Promise.all([
      fetch("/api/podcasts", { cache: "no-store" }),
      fetch("/api/episodes", { cache: "no-store" }),
    ])
      .then(async ([podRes, epRes]) => {
        if (cancelled) return;
        const [podJson, epJson] = await Promise.all([
          podRes.json().catch(() => null),
          epRes.json().catch(() => null),
        ]);
        if (podRes.ok && Array.isArray(podJson?.data)) {
          setPodcasts(podJson.data);
        }
        if (epRes.ok && Array.isArray(epJson?.data)) {
          const eps = epJson.data as EpisodeDto[];
          setEpisodes(eps);
          if (queryEpisodeId) {
            setEpisodeId(queryEpisodeId);
            const matched = eps.find((e) => e.id === queryEpisodeId);
            if (matched) setPodcastId(matched.podcastId);
          }
        }
      })
      .catch(() => {
        // Non-blocking preload failure.
      });

    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [mongoConfigured]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, isLoading]);

  const filteredEpisodes = podcastId
    ? episodes.filter((ep) => ep.podcastId === podcastId)
    : episodes;

  const toggleSources = (messageId: string) => {
    setExpandedSources((prev) => ({ ...prev, [messageId]: !prev[messageId] }));
  };

  const handleClearChat = () => {
    abortRef.current?.abort();
    setMessages([]);
    setExpandedSources({});
    setIsLoading(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (trimmed.length < 3 || isLoading) return;

    const history = messages
      .filter((m) => !m.error && m.content.trim().length > 0)
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: trimmed,
    };
    const assistantId = `assistant-${Date.now()}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      streaming: true,
    };

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setQuestion("");
    setIsLoading(true);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const endpoint = mode === "assistant" ? "/api/assistant" : "/api/ask";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: trimmed,
          ...(podcastId ? { podcastId } : {}),
          ...(episodeId ? { episodeId } : {}),
          history,
          ...(mode === "rag" ? { limit: 6, minScore: 0.45 } : {}),
          stream: true,
        }),
        signal: controller.signal,
      });

      const contentType = res.headers.get("content-type") ?? "";
      if (!res.ok || !contentType.includes("application/x-ndjson")) {
        const json = await res.json().catch(() => null);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  streaming: false,
                  error:
                    json?.error?.message ??
                    `Request failed with HTTP ${res.status}.`,
                }
              : m
          )
        );
        return;
      }

      if (!res.body) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, streaming: false, error: "Empty stream returned." }
              : m
          )
        );
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const applyEvent = (event: RagStreamEvent | AssistantStreamEvent) => {
        if (event.type === "tool_call") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    activeTools: [...(m.activeTools ?? []), event.toolName],
                  }
                : m
            )
          );
        } else if (event.type === "tool_result") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    activeTools: (m.activeTools ?? []).filter(
                      (name) => name !== event.entry.toolName
                    ),
                    toolTrace: [...(m.toolTrace ?? []), event.entry],
                  }
                : m
            )
          );
        } else if (event.type === "sources") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    sources: event.sources,
                    insufficientEvidence: event.insufficientEvidence,
                    contextStats: event.contextStats,
                  }
                : m
            )
          );
          if (event.sources.length > 0) {
            setExpandedSources((prev) => ({ ...prev, [assistantId]: true }));
          }
        } else if (event.type === "chunk") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: m.content + event.text }
                : m
            )
          );
        } else if (event.type === "done") {
          const normalizedSources: RagSourceDto[] =
            "toolTrace" in event
              ? event.sources.map((src, idx) => ({
                  citationNumber: idx + 1,
                  chunkId: src.chunkId,
                  transcriptId: "",
                  episodeId: src.episodeId,
                  episodeTitle: src.episodeTitle,
                  podcastId: src.podcastId,
                  podcastTitle: src.podcastTitle,
                  chunkIndex: src.chunkIndex,
                  text: src.text,
                  score: src.score ?? 0,
                  startTimestamp: src.startTimestamp,
                  endTimestamp: src.endTimestamp,
                  speaker: src.speaker,
                }))
              : event.sources;

          if (normalizedSources.length > 0) {
            setExpandedSources((prev) => ({ ...prev, [assistantId]: true }));
          }

          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: event.answer,
                    sources: normalizedSources,
                    toolTrace: "toolTrace" in event ? event.toolTrace : m.toolTrace,
                    insufficientEvidence:
                      "insufficientEvidence" in event
                        ? event.insufficientEvidence
                        : false,
                    contextStats:
                      "contextStats" in event
                        ? event.contextStats
                        : m.contextStats,
                    model: event.model,
                    activeTools: [],
                    streaming: false,
                  }
                : m
            )
          );
        } else if (event.type === "error") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, activeTools: [], streaming: false, error: event.message }
                : m
            )
          );
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const raw of lines) {
          const line = raw.trim();
          if (!line) continue;
          try {
            applyEvent(JSON.parse(line) as RagStreamEvent);
          } catch {
            // Skip malformed NDJSON frame.
          }
        }
      }

      if (buffer.trim()) {
        try {
          applyEvent(JSON.parse(buffer.trim()) as RagStreamEvent);
        } catch {
          // Ignore trailing partial line.
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                streaming: false,
                error: "Network error while contacting the RAG assistant.",
              }
            : m
        )
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ask AI"
        badge={
          <Badge variant={mongoConfigured && geminiConfigured ? "success" : "warning"}>
            {mode === "assistant" ? "Tool Calling" : "Direct RAG"} ({generationModel})
          </Badge>
        }
        description="Ask natural-language questions — the assistant automatically uses approved backend tools (searchEpisodes, getEpisodeDetails, searchTranscript, getTranscriptExcerpt) or direct streaming RAG."
        actions={
          messages.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={handleClearChat}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Clear Chat
            </Button>
          ) : (
            <ButtonLink href="/search" variant="outline" size="md">
              Semantic Search
            </ButtonLink>
          )
        }
      />

      {!mongoConfigured ? <DbSetupBanner /> : null}

      {/* Scope & Mode Bar */}
      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-3">
          <div>
            <p className="mb-1 text-xs font-medium text-foreground">
              Assistant mode
            </p>
            <div className="flex gap-1.5">
              <Button
                type="button"
                variant={mode === "assistant" ? "primary" : "outline"}
                size="sm"
                onClick={() => setMode("assistant")}
                className="flex-1"
              >
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                Auto Tools
              </Button>
              <Button
                type="button"
                variant={mode === "rag" ? "primary" : "outline"}
                size="sm"
                onClick={() => setMode("rag")}
                className="flex-1"
              >
                Direct RAG
              </Button>
            </div>
          </div>
          <div>
            <label
              htmlFor="rag-podcast-scope"
              className="mb-1 block text-xs font-medium text-foreground"
            >
              Podcast scope
            </label>
            <select
              id="rag-podcast-scope"
              value={podcastId}
              onChange={(e) => {
                setPodcastId(e.target.value);
                setEpisodeId("");
              }}
              className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-xs text-foreground"
            >
              <option value="">All podcasts in library</option>
              {podcasts.map((pod) => (
                <option key={pod.id} value={pod.id}>
                  {pod.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="rag-episode-scope"
              className="mb-1 block text-xs font-medium text-foreground"
            >
              Episode scope
            </label>
            <select
              id="rag-episode-scope"
              value={episodeId}
              onChange={(e) => setEpisodeId(e.target.value)}
              className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-xs text-foreground"
            >
              <option value="">All episodes in scope</option>
              {filteredEpisodes.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  {ep.title}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Chat Thread */}
      <div className="space-y-4">
        {messages.length === 0 ? (
          <EmptyState
            icon={MessageSquareText}
            statusLabel="Evidence-grounded"
            title="Ask anything about your indexed episodes"
            description="Every answer retrieves relevant transcript chunks from MongoDB Atlas Vector Search, cites sources inline as [1], [2], and admits when transcripts lack enough evidence."
          />
        ) : (
          messages.map((msg) =>
            msg.role === "user" ? (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-2xl rounded-2xl rounded-br-sm bg-primary px-4 py-3 text-sm leading-relaxed text-primary-foreground">
                  {msg.content}
                </div>
              </div>
            ) : (
              <Card key={msg.id} className="max-w-3xl">
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent-muted text-accent">
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <span className="text-xs font-semibold text-foreground">
                        CastCraft Assistant
                      </span>
                      {msg.insufficientEvidence ? (
                        <Badge variant="warning">Insufficient Evidence</Badge>
                      ) : msg.sources && msg.sources.length > 0 ? (
                        <Badge variant="success">
                          {msg.sources.length}{" "}
                          {msg.sources.length === 1 ? "source" : "sources"}
                        </Badge>
                      ) : null}
                    </div>
                    {msg.streaming ? (
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin text-accent"
                        aria-hidden="true"
                      />
                    ) : null}
                  </div>

                  {(msg.toolTrace && msg.toolTrace.length > 0) ||
                  (msg.activeTools && msg.activeTools.length > 0) ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {msg.activeTools?.map((tool, idx) => (
                        <Badge key={`${tool}-${idx}`} variant="accent">
                          <Loader2
                            className="h-3 w-3 animate-spin"
                            aria-hidden="true"
                          />
                          {tool}
                        </Badge>
                      ))}
                      {msg.toolTrace?.map((entry) => (
                        <Badge
                          key={entry.callId}
                          variant={
                            entry.status === "ok"
                              ? "neutral"
                              : entry.status === "denied"
                                ? "danger"
                                : "warning"
                          }
                          title={entry.summary}
                        >
                          <Wrench className="h-3 w-3" aria-hidden="true" />
                          {entry.toolName} • {entry.durationMs}ms
                        </Badge>
                      ))}
                    </div>
                  ) : null}

                  {msg.error ? (
                    <div className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-muted px-3 py-2 text-xs text-danger">
                      <AlertCircle
                        className="mt-0.5 h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{msg.error}</span>
                    </div>
                  ) : msg.content ? (
                    <div className="whitespace-pre-line text-sm leading-relaxed text-foreground">
                      {msg.content}
                    </div>
                  ) : (
                    <p className="text-xs text-foreground-muted">
                      {mode === "assistant"
                        ? "Selecting approved tools and querying your podcast library..."
                        : "Retrieving supporting transcript evidence..."}
                    </p>
                  )}

                  {msg.sources && msg.sources.length > 0 ? (
                    <div className="border-t border-border pt-3">
                      <button
                        type="button"
                        onClick={() => toggleSources(msg.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
                      >
                        {expandedSources[msg.id] ? (
                          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {expandedSources[msg.id] ? "Hide" : "Show"} supporting
                        excerpts ({msg.sources.length})
                      </button>

                      {expandedSources[msg.id] ? (
                        <ul className="mt-3 space-y-2.5">
                          {msg.sources.map((src) => (
                            <li
                              key={src.chunkId}
                              className="rounded-lg border border-border bg-surface-muted/40 p-3 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Badge variant="accent">
                                    [{src.citationNumber}]
                                  </Badge>
                                  <Link
                                    href={`/episodes/${src.episodeId}`}
                                    className="font-semibold text-foreground hover:text-accent"
                                  >
                                    {src.episodeTitle ?? "Episode"}
                                  </Link>
                                  <Badge variant="outline">
                                    {Math.round(src.score * 100)}% match
                                  </Badge>
                                </div>
                                <Link
                                  href={`/episodes/${src.episodeId}`}
                                  className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                                >
                                  Open Episode
                                  <ArrowRight
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                </Link>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-foreground-subtle">
                                {src.podcastTitle ? (
                                  <span>{src.podcastTitle}</span>
                                ) : null}
                                {src.startTimestamp ? (
                                  <span className="inline-flex items-center gap-1 font-mono text-accent">
                                    <Clock
                                      className="h-3 w-3"
                                      aria-hidden="true"
                                    />
                                    {src.startTimestamp}
                                    {src.endTimestamp
                                      ? ` – ${src.endTimestamp}`
                                      : ""}
                                  </span>
                                ) : null}
                                {src.speaker ? (
                                  <span className="inline-flex items-center gap-1">
                                    <User
                                      className="h-3 w-3"
                                      aria-hidden="true"
                                    />
                                    {src.speaker}
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-2 leading-relaxed text-foreground-muted">
                                {src.text}
                              </p>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}

                  {msg.contextStats && !msg.streaming ? (
                    <p className="text-[11px] text-foreground-subtle">
                      Evidence: {msg.contextStats.usedChunks}/
                      {msg.contextStats.retrievedChunks} chunks (~
                      {msg.contextStats.estimatedContextTokens} tokens)
                      {msg.model ? ` • ${msg.model}` : ""}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            )
          )
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="sticky bottom-4 flex items-center gap-2 rounded-xl border border-border bg-surface p-2.5 shadow-sm"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask a question about your indexed podcast transcripts..."
          maxLength={1000}
          disabled={!mongoConfigured || !geminiConfigured || isLoading}
          className="h-10 flex-1 rounded-lg border-0 bg-transparent px-3 text-sm text-foreground placeholder:text-foreground-subtle focus:outline-none"
        />
        <Button
          type="submit"
          variant="primary"
          size="md"
          disabled={
            isLoading ||
            !mongoConfigured ||
            !geminiConfigured ||
            question.trim().length < 3
          }
        >
          {isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="h-4 w-4" aria-hidden="true" />
          )}
          Ask
        </Button>
      </form>
    </div>
  );
}

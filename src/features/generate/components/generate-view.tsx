"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Clapperboard,
  Copy,
  FileText,
  Heading,
  Loader2,
  MessageSquareQuote,
  RefreshCw,
  Save,
  Share2,
  Sparkles,
  Square,
  Video,
  type LucideIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { GenerationResult } from "@/features/generate/components/generation-result";
import {
  CONTENT_FORMAT_SPECS,
  PLATFORM_OPTIONS,
  SAMPLE_TRANSCRIPT,
  TONE_OPTIONS,
} from "@/features/generate/constants";
import { formatGenerationForCopy } from "@/features/generate/format-output";
import {
  TRANSCRIPT_MAX_CHARS,
  TRANSCRIPT_MIN_CHARS,
  type ContentTone,
  type GenerationStreamEvent,
  type GenerationSuccessPayload,
  type GenerationTaskType,
  type SocialPlatform,
} from "@/lib/validation";
import type { EpisodeDto, TranscriptDto } from "@/lib/db/models";
import { cn } from "@/lib/utils/cn";

const FORMAT_ICONS: Record<GenerationTaskType, LucideIcon> = {
  summary: FileText,
  youtube_titles: Heading,
  youtube_description: Video,
  social_captions: Share2,
  key_quotes: MessageSquareQuote,
  video_clip_ideas: Clapperboard,
};

interface GenerateErrorState {
  code?: string;
  message: string;
  retryable?: boolean;
  setupGuide?: string;
  issues?: string[];
}

interface GenerateViewProps {
  geminiConfigured: boolean;
  geminiModel: string;
  mongoConfigured: boolean;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy selection copy.
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function GenerateView({
  geminiConfigured,
  geminiModel,
  mongoConfigured,
}: GenerateViewProps) {
  const [generationType, setGenerationType] =
    useState<GenerationTaskType>("summary");
  const [transcript, setTranscript] = useState("");
  const [tone, setTone] = useState<ContentTone>("professional");
  const [platforms, setPlatforms] = useState<SocialPlatform[]>([
    "linkedin",
    "x",
    "instagram",
    "tiktok",
  ]);
  const [targetAudience, setTargetAudience] = useState("");
  const [additionalInstructions, setAdditionalInstructions] = useState("");
  const [useStreaming, setUseStreaming] = useState(true);

  const [isLoading, setIsLoading] = useState(false);
  const [streamPreview, setStreamPreview] = useState("");
  const [streamModel, setStreamModel] = useState<string | null>(null);
  const [result, setResult] = useState<GenerationSuccessPayload | null>(null);
  const [error, setError] = useState<GenerateErrorState | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [episodes, setEpisodes] = useState<EpisodeDto[]>([]);
  const [selectedEpisodeId, setSelectedEpisodeId] = useState("");
  const [loadedTranscriptId, setLoadedTranscriptId] = useState<string | undefined>(
    undefined
  );
  const [loadingEpisodeTranscript, setLoadingEpisodeTranscript] = useState(false);
  const [savingAsset, setSavingAsset] = useState(false);
  const [savedAssetId, setSavedAssetId] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!mongoConfigured) return;

    const queryEpisodeId =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("episodeId") ?? ""
        : "";

    let cancelled = false;
    fetch("/api/episodes", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled) return;
        if (Array.isArray(json?.data)) {
          setEpisodes(json.data as EpisodeDto[]);
        }
        if (queryEpisodeId) {
          setSelectedEpisodeId(queryEpisodeId);
        }
      })
      .catch(() => {
        // Ignore non-blocking episode list load failures; direct paste still works.
      });

    return () => {
      cancelled = true;
    };
  }, [mongoConfigured]);

  const handleLoadEpisodeTranscript = async () => {
    if (!selectedEpisodeId) return;
    setLoadingEpisodeTranscript(true);
    setError(null);
    setSaveMessage(null);
    try {
      const res = await fetch(
        `/api/transcripts?episodeId=${encodeURIComponent(selectedEpisodeId)}`,
        { cache: "no-store" }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError({
          message: json?.error?.message ?? "Failed to load episode transcript.",
        });
        return;
      }
      const list = Array.isArray(json?.data)
        ? (json.data as TranscriptDto[])
        : [];
      if (list.length === 0) {
        setError({
          message:
            "This episode does not have a stored transcript yet. Paste one below or upload it on the episode page.",
        });
        return;
      }
      setTranscript(list[0].rawText);
      setLoadedTranscriptId(list[0].id);
      setSaveMessage(
        `Loaded saved transcript (${list[0].wordCount.toLocaleString("en-US")} words).`
      );
    } catch {
      setError({ message: "Network error while loading episode transcript." });
    } finally {
      setLoadingEpisodeTranscript(false);
    }
  };

  const handleSaveToEpisode = async () => {
    if (!result || !selectedEpisodeId) return;
    setSavingAsset(true);
    setSaveMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/generated-assets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          episodeId: selectedEpisodeId,
          ...(loadedTranscriptId ? { transcriptId: loadedTranscriptId } : {}),
          generationType: result.generationType,
          model: result.model,
          tone,
          ...(generationType === "social_captions" ? { platforms } : {}),
          ...(targetAudience.trim()
            ? { targetAudience: targetAudience.trim() }
            : {}),
          ...(additionalInstructions.trim()
            ? { additionalInstructions: additionalInstructions.trim() }
            : {}),
          ...(result.usage ? { usage: result.usage } : {}),
          data: result.data,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError({
          code: json?.error?.code,
          message: json?.error?.message ?? "Failed to save generated content.",
          setupGuide: json?.error?.setupGuide,
        });
        return;
      }
      setSavedAssetId(json?.data?.id ?? "saved");
      setSaveMessage("Saved to episode in MongoDB Atlas.");
    } catch {
      setError({ message: "Network error while saving generated content." });
    } finally {
      setSavingAsset(false);
    }
  };

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const selectedSpec =
    CONTENT_FORMAT_SPECS.find((spec) => spec.id === generationType) ??
    CONTENT_FORMAT_SPECS[0];

  const trimmedLength = transcript.trim().length;
  const isTooShort = trimmedLength > 0 && trimmedLength < TRANSCRIPT_MIN_CHARS;
  const isTooLong = trimmedLength > TRANSCRIPT_MAX_CHARS;
  const canSubmit =
    !isLoading &&
    trimmedLength >= TRANSCRIPT_MIN_CHARS &&
    !isTooLong &&
    (generationType !== "social_captions" || platforms.length > 0);

  const handleCopyText = useCallback(async (key: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (!ok) return;
    setCopiedKey(key);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopiedKey((current) => (current === key ? null : current));
    }, 2000);
  }, []);

  const togglePlatform = (platform: SocialPlatform) => {
    setPlatforms((prev) =>
      prev.includes(platform)
        ? prev.filter((item) => item !== platform)
        : [...prev, platform]
    );
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsLoading(false);
    setStreamPreview("");
  };

  const handleResetOutput = () => {
    setResult(null);
    setError(null);
    setStreamPreview("");
    setStreamModel(null);
  };

  const runGeneration = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const trimmed = transcript.trim();
    if (trimmed.length < TRANSCRIPT_MIN_CHARS) {
      setError({
        code: "INVALID_INPUT",
        message: `Please paste a transcript of at least ${TRANSCRIPT_MIN_CHARS} characters before generating.`,
      });
      return;
    }

    if (trimmed.length > TRANSCRIPT_MAX_CHARS) {
      setError({
        code: "INVALID_INPUT",
        message: `Transcript exceeds the ${TRANSCRIPT_MAX_CHARS.toLocaleString("en-US")} character limit.`,
      });
      return;
    }

    if (generationType === "social_captions" && platforms.length === 0) {
      setError({
        code: "INVALID_INPUT",
        message: "Select at least one social platform.",
      });
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsLoading(true);
    setError(null);
    setResult(null);
    setSavedAssetId(null);
    setSaveMessage(null);
    setStreamPreview("");
    setStreamModel(null);

    const requestBody = {
      transcript: trimmed,
      generationType,
      tone,
      ...(generationType === "social_captions" ? { platforms } : {}),
      ...(targetAudience.trim() ? { targetAudience: targetAudience.trim() } : {}),
      ...(additionalInstructions.trim()
        ? { additionalInstructions: additionalInstructions.trim() }
        : {}),
      stream: useStreaming,
    };

    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      const contentType = response.headers.get("content-type") ?? "";

      // JSON error or non-streaming response
      if (!response.ok || !contentType.includes("application/x-ndjson")) {
        const json = await response.json().catch(() => null);
        if (!response.ok) {
          const errPayload = json?.error;
          setError({
            code: errPayload?.code,
            message:
              errPayload?.message ??
              `Generation failed with HTTP status ${response.status}.`,
            retryable: Boolean(errPayload?.retryable),
            setupGuide: errPayload?.setupGuide,
            issues: Array.isArray(errPayload?.issues)
              ? errPayload.issues
              : undefined,
          });
          return;
        }
        setResult(json as GenerationSuccessPayload);
        return;
      }

      // NDJSON streaming response
      if (!response.body) {
        setError({
          code: "INVALID_RESPONSE",
          message: "The server returned an empty stream response.",
          retryable: true,
        });
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let receivedFinalEvent = false;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;

          let event: GenerationStreamEvent;
          try {
            event = JSON.parse(line) as GenerationStreamEvent;
          } catch {
            continue;
          }

          if (event.type === "start") {
            setStreamModel(event.model);
          } else if (event.type === "chunk") {
            setStreamPreview((prev) => prev + event.text);
          } else if (event.type === "result") {
            receivedFinalEvent = true;
            setResult({
              generationType: event.generationType,
              model: event.model,
              generatedAt: event.generatedAt,
              usage: event.usage,
              data: event.data,
            });
            setStreamPreview("");
          } else if (event.type === "error") {
            receivedFinalEvent = true;
            setError({
              code: event.code,
              message: event.message,
              retryable: event.retryable,
              setupGuide: event.setupGuide,
            });
          }
        }
      }

      // Handle any trailing buffered NDJSON line
      const trailing = buffer.trim();
      if (trailing && !receivedFinalEvent) {
        try {
          const event = JSON.parse(trailing) as GenerationStreamEvent;
          if (event.type === "result") {
            receivedFinalEvent = true;
            setResult({
              generationType: event.generationType,
              model: event.model,
              generatedAt: event.generatedAt,
              usage: event.usage,
              data: event.data,
            });
            setStreamPreview("");
          } else if (event.type === "error") {
            receivedFinalEvent = true;
            setError({
              code: event.code,
              message: event.message,
              retryable: event.retryable,
              setupGuide: event.setupGuide,
            });
          }
        } catch {
          // Handled below as incomplete stream.
        }
      }

      if (!receivedFinalEvent) {
        setError({
          code: "INVALID_RESPONSE",
          message:
            "The generation stream ended before delivering a validated result. Please retry.",
          retryable: true,
        });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError({
          code: "ABORTED",
          message: "Generation canceled.",
          retryable: true,
        });
        return;
      }
      setError({
        code: "NETWORK_ERROR",
        message: "Unable to reach the generation API. Check your connection and try again.",
        retryable: true,
      });
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Generate Content"
        badge={
          <Badge variant={geminiConfigured ? "success" : "warning"}>
            {geminiConfigured ? `Gemini Ready (${geminiModel})` : "API Key Required"}
          </Badge>
        }
        description="Paste a podcast transcript and generate structured, transcript-grounded content using Google Gemini."
        actions={
          <ButtonLink href="/settings" variant="outline" size="md">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Environment Status
          </ButtonLink>
        }
      />

      {!geminiConfigured ? (
        <Card className="border-warning-border bg-warning-muted/60">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-warning"
                aria-hidden="true"
              />
              <div className="text-xs leading-relaxed text-foreground">
                <p className="font-semibold">
                  GEMINI_API_KEY is not configured on the server
                </p>
                <p className="mt-0.5 text-foreground-muted">
                  Copy <code className="font-mono">.env.example</code> to{" "}
                  <code className="font-mono">.env.local</code>, add your{" "}
                  <code className="font-mono">GEMINI_API_KEY</code> (and
                  optional <code className="font-mono">GEMINI_MODEL</code>), and
                  restart the server. Submitting a request without a key will
                  return a clear <code className="font-mono">503</code> error —
                  CastCraft never simulates AI responses.
                </p>
              </div>
            </div>
            <Badge variant="warning" className="w-fit shrink-0">
              No Mock Output
            </Badge>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Input Composer */}
        <form onSubmit={runGeneration} className="space-y-5 lg:col-span-5">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>1. Output Type</CardTitle>
              <CardDescription>
                Choose what to produce from your transcript.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-2">
              {CONTENT_FORMAT_SPECS.map((spec) => {
                const Icon = FORMAT_ICONS[spec.id];
                const active = spec.id === generationType;
                return (
                  <button
                    key={spec.id}
                    type="button"
                    onClick={() => setGenerationType(spec.id)}
                    aria-pressed={active}
                    className={cn(
                      "flex flex-col items-start gap-1.5 rounded-lg border p-3 text-left transition-colors",
                      active
                        ? "border-accent-border bg-accent-muted/60 text-accent"
                        : "border-border bg-surface text-foreground-muted hover:border-border-strong hover:bg-surface-muted/40 hover:text-foreground"
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="text-xs font-semibold leading-tight text-foreground">
                      {spec.shortLabel}
                    </span>
                  </button>
                );
              })}
              <p className="col-span-2 mt-1 text-xs leading-relaxed text-foreground-muted">
                {selectedSpec.description}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle>2. Podcast Transcript</CardTitle>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTranscript(SAMPLE_TRANSCRIPT)}
                    className="text-xs font-medium text-accent hover:underline"
                  >
                    Load sample
                  </button>
                  {transcript ? (
                    <button
                      type="button"
                      onClick={() => setTranscript("")}
                      className="text-xs font-medium text-foreground-subtle hover:text-foreground"
                    >
                      Clear
                    </button>
                  ) : null}
                </div>
              </div>
              <CardDescription>
                Include speaker names or timestamps if available — Gemini will
                never invent missing ones.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {mongoConfigured && episodes.length > 0 ? (
                <div className="mb-3 space-y-2 rounded-lg border border-border bg-surface-muted/40 p-3">
                  <label
                    htmlFor="episode-link-select"
                    className="block text-xs font-medium text-foreground"
                  >
                    Link to episode{" "}
                    <span className="font-normal text-foreground-subtle">
                      (optional — load transcript &amp; save output)
                    </span>
                  </label>
                  <div className="flex gap-2">
                    <select
                      id="episode-link-select"
                      value={selectedEpisodeId}
                      onChange={(e) => {
                        setSelectedEpisodeId(e.target.value);
                        setLoadedTranscriptId(undefined);
                        setSavedAssetId(null);
                      }}
                      className="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface px-2.5 text-xs text-foreground"
                    >
                      <option value="">No episode linked</option>
                      {episodes.map((ep) => (
                        <option key={ep.id} value={ep.id}>
                          {ep.podcastTitle ? `${ep.podcastTitle} — ` : ""}
                          {ep.title}
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!selectedEpisodeId || loadingEpisodeTranscript}
                      onClick={handleLoadEpisodeTranscript}
                    >
                      {loadingEpisodeTranscript ? (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        "Load"
                      )}
                    </Button>
                  </div>
                </div>
              ) : null}
              <textarea
                id="transcript-input"
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                rows={10}
                placeholder="Paste your podcast transcript here..."
                className={cn(
                  "w-full resize-y rounded-lg border bg-surface px-3 py-2.5 text-sm leading-relaxed text-foreground placeholder:text-foreground-subtle",
                  isTooLong || isTooShort
                    ? "border-danger"
                    : "border-border focus:border-accent"
                )}
              />
              <div className="flex items-center justify-between gap-2 text-xs">
                <span
                  className={cn(
                    isTooLong || isTooShort
                      ? "font-medium text-danger"
                      : "text-foreground-subtle"
                  )}
                >
                  {isTooShort
                    ? `Minimum ${TRANSCRIPT_MIN_CHARS} characters required`
                    : isTooLong
                      ? `Exceeds ${TRANSCRIPT_MAX_CHARS.toLocaleString("en-US")} character limit`
                      : `Min ${TRANSCRIPT_MIN_CHARS} characters`}
                </span>
                <span className="font-mono tabular-nums text-foreground-subtle">
                  {trimmedLength.toLocaleString("en-US")} /{" "}
                  {TRANSCRIPT_MAX_CHARS.toLocaleString("en-US")}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle>3. Options</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <label
                  htmlFor="tone-select"
                  className="mb-1.5 block text-xs font-medium text-foreground"
                >
                  Tone
                </label>
                <select
                  id="tone-select"
                  value={tone}
                  onChange={(e) => setTone(e.target.value as ContentTone)}
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                >
                  {TONE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {generationType === "social_captions" ? (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-foreground">
                    Target Platforms
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {PLATFORM_OPTIONS.map((opt) => {
                      const active = platforms.includes(opt.value);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => togglePlatform(opt.value)}
                          aria-pressed={active}
                          className={cn(
                            "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                            active
                              ? "border-accent-border bg-accent-muted text-accent"
                              : "border-border bg-surface text-foreground-muted hover:bg-surface-muted"
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div>
                <label
                  htmlFor="audience-input"
                  className="mb-1.5 block text-xs font-medium text-foreground"
                >
                  Target audience{" "}
                  <span className="font-normal text-foreground-subtle">
                    (optional)
                  </span>
                </label>
                <input
                  id="audience-input"
                  type="text"
                  maxLength={160}
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(e.target.value)}
                  placeholder="e.g., B2B SaaS founders, video editors"
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground placeholder:text-foreground-subtle"
                />
              </div>

              <div>
                <label
                  htmlFor="instructions-input"
                  className="mb-1.5 block text-xs font-medium text-foreground"
                >
                  Additional instructions{" "}
                  <span className="font-normal text-foreground-subtle">
                    (optional)
                  </span>
                </label>
                <textarea
                  id="instructions-input"
                  rows={2}
                  maxLength={500}
                  value={additionalInstructions}
                  onChange={(e) => setAdditionalInstructions(e.target.value)}
                  placeholder="e.g., Emphasize practical takeaways; avoid jargon."
                  className="w-full resize-none rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-foreground-subtle"
                />
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border bg-surface-muted/40 px-3 py-2.5">
                <span className="text-xs">
                  <span className="block font-medium text-foreground">
                    Stream response
                  </span>
                  <span className="block text-foreground-subtle">
                    Shows live output progress before final Zod validation
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={useStreaming}
                  onChange={(e) => setUseStreaming(e.target.checked)}
                  className="h-4 w-4 accent-accent"
                />
              </label>

              <div className="flex items-center gap-2 pt-1">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={!canSubmit}
                  className="flex-1"
                >
                  {isLoading ? (
                    <>
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                      Generating...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      Generate {selectedSpec.shortLabel}
                    </>
                  )}
                </Button>
                {isLoading ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={handleCancel}
                  >
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                    Cancel
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </form>

        {/* Right: Output Panel */}
        <div className="lg:col-span-7">
          {error ? (
            <Card className="border-danger-border">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <AlertCircle
                      className="h-4 w-4 shrink-0 text-danger"
                      aria-hidden="true"
                    />
                    <CardTitle className="text-danger">
                      Generation Failed
                    </CardTitle>
                  </div>
                  {error.code ? (
                    <Badge variant="danger">{error.code}</Badge>
                  ) : null}
                </div>
                <CardDescription className="text-foreground">
                  {error.message}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {error.issues && error.issues.length > 0 ? (
                  <ul className="space-y-1 rounded-lg border border-border bg-surface-muted/60 p-3 text-xs text-foreground-muted">
                    {error.issues.map((issue) => (
                      <li key={issue} className="font-mono">
                        • {issue}
                      </li>
                    ))}
                  </ul>
                ) : null}

                {error.setupGuide ? (
                  <div className="rounded-lg border border-border bg-surface-muted/60 p-3.5 text-xs leading-relaxed text-foreground-muted">
                    <p className="font-semibold text-foreground">
                      How to configure Gemini
                    </p>
                    <p className="mt-1">{error.setupGuide}</p>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2">
                  {error.retryable ? (
                    <Button
                      type="button"
                      variant="primary"
                      size="md"
                      onClick={() => runGeneration()}
                    >
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      Try Again
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    onClick={handleResetOutput}
                  >
                    Dismiss
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : isLoading ? (
            <Card>
              <CardHeader className="border-b border-border pb-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Loader2
                      className="h-4 w-4 animate-spin text-accent"
                      aria-hidden="true"
                    />
                    <div>
                      <CardTitle className="text-base">
                        Generating {selectedSpec.title}...
                      </CardTitle>
                      <p className="text-xs text-foreground-subtle">
                        {streamModel
                          ? `Streaming from ${streamModel}`
                          : "Calling server-side Gemini endpoint"}
                      </p>
                    </div>
                  </div>
                  <Badge variant="accent">
                    {useStreaming ? "Streaming" : "Waiting"}
                  </Badge>
                </div>
                {saveMessage ? (
                  <p className="mt-2 text-xs font-medium text-success">
                    {saveMessage}
                    {savedAssetId && selectedEpisodeId ? (
                      <>
                        {" "}
                        <a
                          href={`/episodes/${selectedEpisodeId}`}
                          className="underline"
                        >
                          View episode
                        </a>
                      </>
                    ) : null}
                  </p>
                ) : null}
              </CardHeader>
              <CardContent className="pt-5">
                {streamPreview ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs text-foreground-subtle">
                      <span>Live JSON stream (validating on completion)</span>
                      <span className="font-mono tabular-nums">
                        {streamPreview.length.toLocaleString("en-US")} chars
                      </span>
                    </div>
                    <pre className="max-h-96 overflow-auto rounded-lg border border-border bg-surface-muted/60 p-3.5 font-mono text-xs leading-relaxed text-foreground-muted">
                      {streamPreview}
                    </pre>
                  </div>
                ) : (
                  <p className="py-10 text-center text-sm text-foreground-muted">
                    Processing transcript against grounding rules and output
                    schema...
                  </p>
                )}
              </CardContent>
            </Card>
          ) : result ? (
            <Card>
              <CardHeader className="border-b border-border pb-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-base">
                        {CONTENT_FORMAT_SPECS.find(
                          (s) => s.id === result.generationType
                        )?.title ?? "Generated Content"}
                      </CardTitle>
                      <Badge variant="success">Zod Validated</Badge>
                    </div>
                    <p className="mt-1 text-xs text-foreground-subtle">
                      Model: <code className="font-mono">{result.model}</code>
                      {result.usage?.totalTokens
                        ? ` • ${result.usage.totalTokens.toLocaleString("en-US")} tokens`
                        : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {mongoConfigured && selectedEpisodeId ? (
                      <Button
                        type="button"
                        variant={savedAssetId ? "secondary" : "primary"}
                        size="sm"
                        disabled={savingAsset || Boolean(savedAssetId)}
                        onClick={handleSaveToEpisode}
                      >
                        {savingAsset ? (
                          <>
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                            Saving...
                          </>
                        ) : savedAssetId ? (
                          <>
                            <Check
                              className="h-3.5 w-3.5 text-success"
                              aria-hidden="true"
                            />
                            Saved
                          </>
                        ) : (
                          <>
                            <Save className="h-3.5 w-3.5" aria-hidden="true" />
                            Save to Episode
                          </>
                        )}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        handleCopyText(
                          "full-output",
                          formatGenerationForCopy(result)
                        )
                      }
                    >
                      {copiedKey === "full-output" ? (
                        <>
                          <Check
                            className="h-3.5 w-3.5 text-success"
                            aria-hidden="true"
                          />
                          Copied All
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          Copy All
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => runGeneration()}
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      Regenerate
                    </Button>
                  </div>
                </div>
                {saveMessage ? (
                  <p className="mt-2 text-xs font-medium text-success">
                    {saveMessage}
                    {savedAssetId && selectedEpisodeId ? (
                      <>
                        {" "}
                        <a
                          href={`/episodes/${selectedEpisodeId}`}
                          className="underline"
                        >
                          View episode
                        </a>
                      </>
                    ) : null}
                  </p>
                ) : null}
              </CardHeader>
              <CardContent className="pt-5">
                <GenerationResult
                  payload={result}
                  copiedKey={copiedKey}
                  onCopyText={handleCopyText}
                />
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              <EmptyState
                icon={Sparkles}
                statusLabel={selectedSpec.basisLabel}
                title={`Ready to generate ${selectedSpec.title.toLowerCase()}`}
                description="Paste a transcript on the left (or load the labeled sample excerpt to test layout/validation), pick your tone, and submit. All outputs are validated with Zod before display."
              />
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle>Grounding & Integrity Rules</CardTitle>
                  <CardDescription>
                    Enforced in every server-side Gemini system instruction.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-2 text-xs text-foreground-muted sm:grid-cols-2">
                  <p>• Uses the pasted transcript as sole factual source.</p>
                  <p>• Never fabricates quotes or speaker names.</p>
                  <p>• Omits timestamps unless explicitly in transcript.</p>
                  <p>• Labels creative suggestions separately from facts.</p>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

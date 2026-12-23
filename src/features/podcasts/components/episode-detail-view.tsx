"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Database,
  FileText,
  Loader2,
  Pencil,
  Save,
  Sparkles,
  Trash2,
  Upload,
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
import { formatGenerationForCopy } from "@/features/generate/format-output";
import type {
  EpisodeDto,
  GeneratedAssetDto,
  TranscriptDto,
} from "@/lib/db/models";
import type { EpisodeStatus, TranscriptSourceFormat } from "@/lib/validation";

interface EpisodeDetailViewProps {
  episodeId: string;
}

export function EpisodeDetailView({ episodeId }: EpisodeDetailViewProps) {
  const router = useRouter();
  const [episode, setEpisode] = useState<EpisodeDto | null>(null);
  const [transcript, setTranscript] = useState<TranscriptDto | null>(null);
  const [assets, setAssets] = useState<GeneratedAssetDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [editingEpisode, setEditingEpisode] = useState(false);
  const [epTitle, setEpTitle] = useState("");
  const [epStatus, setEpStatus] = useState<EpisodeStatus>("draft");
  const [epDescription, setEpDescription] = useState("");

  const [transcriptMode, setTranscriptMode] = useState<"view" | "edit">("view");
  const [rawText, setRawText] = useState("");
  const [sourceFormat, setSourceFormat] =
    useState<TranscriptSourceFormat>("txt");
  const [savingTranscript, setSavingTranscript] = useState(false);
  const [indexingTranscript, setIndexingTranscript] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleIndexTranscript = async () => {
    if (!transcript) return;
    setIndexingTranscript(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/transcripts/${transcript.id}/index`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          force: transcript.indexingStatus === "indexed",
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Failed to index transcript.");
        await fetchEpisode();
        return;
      }
      const r = json?.data;
      setFeedback(
        r?.status === "skipped"
          ? `Already indexed (${r.chunkCount} chunks).`
          : `Indexed ${r.chunkCount} chunks for semantic search.`
      );
      await fetchEpisode();
    } catch {
      setError("Network error while indexing transcript.");
    } finally {
      setIndexingTranscript(false);
    }
  };

  const fetchEpisode = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/episodes/${episodeId}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Failed to load episode.");
        return;
      }
      const ep = json.data.episode as EpisodeDto;
      const tr = (json.data.transcript as TranscriptDto | null) ?? null;
      setEpisode(ep);
      setEpTitle(ep.title);
      setEpStatus(ep.status);
      setEpDescription(ep.description ?? "");
      setTranscript(tr);
      if (tr) {
        setRawText(tr.rawText);
        setSourceFormat(tr.sourceFormat);
      } else {
        setRawText("");
        setTranscriptMode("edit");
      }
      setAssets(
        Array.isArray(json.data.generatedAssets)
          ? json.data.generatedAssets
          : []
      );
    } catch {
      setError("Network error while loading episode.");
    } finally {
      setLoading(false);
    }
  }, [episodeId]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/episodes/${episodeId}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok) {
          setError(json?.error?.message ?? "Failed to load episode.");
          return;
        }
        const ep = json.data.episode as EpisodeDto;
        const tr = (json.data.transcript as TranscriptDto | null) ?? null;
        setEpisode(ep);
        setEpTitle(ep.title);
        setEpStatus(ep.status);
        setEpDescription(ep.description ?? "");
        setTranscript(tr);
        if (tr) {
          setRawText(tr.rawText);
          setSourceFormat(tr.sourceFormat);
        } else {
          setRawText("");
          setTranscriptMode("edit");
        }
        setAssets(
          Array.isArray(json.data.generatedAssets)
            ? json.data.generatedAssets
            : []
        );
      })
      .catch(() => {
        if (!cancelled) setError("Network error while loading episode.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [episodeId]);

  const handleSaveEpisode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    const res = await fetch(`/api/episodes/${episodeId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: epTitle.trim(),
        status: epStatus,
        description: epDescription.trim() || null,
      }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      setError(json?.error?.message ?? "Failed to update episode.");
      return;
    }
    setEpisode(json.data);
    setEditingEpisode(false);
    setFeedback("Episode updated.");
  };

  const handleDeleteEpisode = async () => {
    if (
      !episode ||
      !window.confirm(
        `Delete "${episode.title}" along with its transcript and saved content?`
      )
    ) {
      return;
    }
    const res = await fetch(`/api/episodes/${episodeId}`, { method: "DELETE" });
    if (res.ok) {
      router.push(`/podcasts/${episode.podcastId}`);
    } else {
      const json = await res.json().catch(() => null);
      setError(json?.error?.message ?? "Failed to delete episode.");
    }
  };

  const handleSaveTranscript = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTranscript(true);
    setError(null);
    setFeedback(null);
    try {
      const res = transcript
        ? await fetch(`/api/transcripts/${transcript.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rawText, sourceFormat }),
          })
        : await fetch("/api/transcripts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ episodeId, rawText, sourceFormat }),
          });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Failed to save transcript.");
        return;
      }
      setTranscriptMode("view");
      setFeedback("Transcript saved to MongoDB Atlas.");
      await fetchEpisode();
    } catch {
      setError("Network error while saving transcript.");
    } finally {
      setSavingTranscript(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSavingTranscript(true);
    setError(null);
    setFeedback(null);
    try {
      const formData = new FormData();
      formData.append("episodeId", episodeId);
      formData.append("file", file);
      const res = await fetch("/api/transcripts", {
        method: "POST",
        body: formData,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Failed to upload transcript file.");
        return;
      }
      setTranscriptMode("view");
      setFeedback(`Uploaded and saved "${file.name}".`);
      await fetchEpisode();
    } catch {
      setError("Network error while uploading transcript.");
    } finally {
      setSavingTranscript(false);
      e.target.value = "";
    }
  };

  const handleDeleteTranscript = async () => {
    if (!transcript || !window.confirm("Delete this episode's transcript?")) {
      return;
    }
    const res = await fetch(`/api/transcripts/${transcript.id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const json = await res.json().catch(() => null);
      setError(json?.error?.message ?? "Failed to delete transcript.");
      return;
    }
    setFeedback("Transcript deleted.");
    await fetchEpisode();
  };

  const handleDeleteAsset = async (assetId: string) => {
    if (!window.confirm("Delete this saved content item?")) return;
    const res = await fetch(`/api/generated-assets/${assetId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setAssets((prev) => prev.filter((item) => item.id !== assetId));
      setFeedback("Saved content deleted.");
    }
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 2000);
    } catch {
      // ignore
    }
  };

  if (loading) {
    return (
      <Card className="flex items-center justify-center gap-2 py-16 text-sm text-foreground-muted">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Loading episode...
      </Card>
    );
  }

  if (!episode) {
    return (
      <div className="space-y-4">
        <ButtonLink href="/podcasts" variant="outline" size="sm">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to My Podcasts
        </ButtonLink>
        <EmptyState
          icon={AlertCircle}
          title="Episode not found"
          description={error ?? "This episode could not be loaded."}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ButtonLink
        href={`/podcasts/${episode.podcastId}`}
        variant="ghost"
        size="sm"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {episode.podcastTitle ?? "Back to Podcast"}
      </ButtonLink>

      <PageHeader
        title={episode.title}
        badge={<Badge variant="accent">{episode.status}</Badge>}
        description={
          episode.description ??
          "Manage transcript and saved Gemini-generated content for this episode."
        }
        actions={
          <>
            <ButtonLink
              href={`/ask?episodeId=${episode.id}`}
              variant="outline"
            >
              Ask AI
            </ButtonLink>
            <ButtonLink
              href={`/generate?episodeId=${episode.id}`}
              variant="primary"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Generate Content
            </ButtonLink>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditingEpisode((prev) => !prev)}
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              Edit
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleDeleteEpisode}
              className="text-danger hover:bg-danger-muted hover:text-danger"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete
            </Button>
          </>
        }
      />

      {feedback ? (
        <div className="flex items-center gap-2 rounded-lg border border-success-border bg-success-muted px-4 py-2.5 text-xs font-medium text-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{feedback}</span>
        </div>
      ) : null}

      {error ? (
        <div className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-muted px-4 py-2.5 text-xs text-danger">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {editingEpisode ? (
        <Card className="border-accent-border">
          <CardHeader>
            <CardTitle>Edit Episode Details</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveEpisode} className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-foreground">
                  Title
                </label>
                <input
                  required
                  value={epTitle}
                  onChange={(e) => setEpTitle(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-foreground">
                  Status
                </label>
                <select
                  value={epStatus}
                  onChange={(e) => setEpStatus(e.target.value as EpisodeStatus)}
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm"
                >
                  <option value="draft">draft</option>
                  <option value="transcribed">transcribed</option>
                  <option value="indexed">indexed</option>
                  <option value="published">published</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-foreground">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={epDescription}
                  onChange={(e) => setEpDescription(e.target.value)}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                />
              </div>
              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit" variant="primary">
                  Save Episode
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingEpisode(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Transcript panel */}
      <Card>
        <CardHeader className="flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="h-4 w-4 text-accent" aria-hidden="true" />
              <CardTitle className="text-base">Episode Transcript</CardTitle>
              {transcript ? (
                <>
                  <Badge variant="outline">.{transcript.sourceFormat}</Badge>
                  <Badge variant="neutral">
                    {transcript.wordCount.toLocaleString("en-US")} words
                  </Badge>
                  {transcript.hasTimestamps ? (
                    <Badge variant="success">Timestamps preserved</Badge>
                  ) : null}
                  <Badge
                    variant={
                      transcript.indexingStatus === "indexed"
                        ? "success"
                        : transcript.indexingStatus === "failed"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {transcript.indexingStatus === "indexed"
                      ? `Indexed (${transcript.chunkCount} chunks)`
                      : transcript.indexingStatus === "failed"
                        ? "Index failed"
                        : "Not indexed"}
                  </Badge>
                </>
              ) : null}
            </div>
            <CardDescription className="mt-1">
              Paste text or upload a .txt, .srt, .vtt, or .json file (max 2 MB).
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {transcript ? (
              <Button
                type="button"
                variant={
                  transcript.indexingStatus === "indexed"
                    ? "outline"
                    : "primary"
                }
                size="sm"
                disabled={indexingTranscript}
                onClick={handleIndexTranscript}
              >
                {indexingTranscript ? (
                  <>
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      aria-hidden="true"
                    />
                    Indexing...
                  </>
                ) : (
                  <>
                    <Database className="h-3.5 w-3.5" aria-hidden="true" />
                    {transcript.indexingStatus === "indexed"
                      ? "Re-index"
                      : "Index for Search"}
                  </>
                )}
              </Button>
            ) : null}
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground hover:bg-surface-muted">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload File
              <input
                type="file"
                accept=".txt,.srt,.vtt,.json"
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
            {transcript ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setTranscriptMode((m) => (m === "view" ? "edit" : "view"))
                  }
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  {transcriptMode === "view" ? "Edit" : "Preview"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleDeleteTranscript}
                  className="text-danger hover:bg-danger-muted hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Delete
                </Button>
              </>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="pt-5">
          {transcript && transcriptMode === "view" ? (
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-surface-muted/50 p-4 font-mono text-xs leading-relaxed text-foreground">
              {transcript.rawText}
            </pre>
          ) : (
            <form onSubmit={handleSaveTranscript} className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-medium text-foreground">
                  Format:
                </label>
                <select
                  value={sourceFormat}
                  onChange={(e) =>
                    setSourceFormat(e.target.value as TranscriptSourceFormat)
                  }
                  className="h-8 rounded-lg border border-border bg-surface px-2.5 text-xs"
                >
                  <option value="txt">.txt (Plain text)</option>
                  <option value="srt">.srt (SubRip)</option>
                  <option value="vtt">.vtt (WebVTT)</option>
                  <option value="json">.json (Structured JSON)</option>
                </select>
              </div>
              <textarea
                rows={10}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Paste transcript here (minimum 50 characters)..."
                className="w-full rounded-lg border border-border bg-surface px-3 py-2.5 font-mono text-xs leading-relaxed text-foreground"
              />
              <Button
                type="submit"
                variant="primary"
                disabled={savingTranscript || rawText.trim().length < 50}
              >
                {savingTranscript ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    Saving...
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" aria-hidden="true" />
                    Save Transcript
                  </>
                )}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Saved Generated Assets */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-foreground">
            Saved Generated Content ({assets.length})
          </h2>
          <ButtonLink
            href={`/generate?episodeId=${episode.id}`}
            variant="outline"
            size="sm"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Generate New
          </ButtonLink>
        </div>

        {assets.length === 0 ? (
          <EmptyState
            icon={Sparkles}
            title="No generated content saved yet"
            description="Generate summaries, YouTube titles, descriptions, social captions, quotes, or clip ideas and save them directly to this episode."
            action={
              <ButtonLink
                href={`/generate?episodeId=${episode.id}`}
                variant="primary"
              >
                Open Generate Studio
              </ButtonLink>
            }
          />
        ) : (
          <div className="space-y-4">
            {assets.map((asset) => {
              const payload = {
                generationType: asset.generationType,
                model: asset.model,
                generatedAt: asset.createdAt,
                usage: asset.usage,
                data: asset.data,
              } as Parameters<typeof formatGenerationForCopy>[0];

              return (
                <Card key={asset.id}>
                  <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="accent">
                        {asset.generationType.replaceAll("_", " ")}
                      </Badge>
                      <span className="font-mono text-xs text-foreground-subtle">
                        {asset.model}
                      </span>
                      <span className="text-xs text-foreground-subtle">
                        • {new Date(asset.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          handleCopyText(
                            asset.id,
                            formatGenerationForCopy(payload)
                          )
                        }
                      >
                        {copiedKey === asset.id ? (
                          <>
                            <Check
                              className="h-3.5 w-3.5 text-success"
                              aria-hidden="true"
                            />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            Copy
                          </>
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteAsset(asset.id)}
                        className="text-danger hover:bg-danger-muted hover:text-danger"
                        aria-label="Delete saved content"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-4">
                    <GenerationResult
                      payload={payload}
                      copiedKey={copiedKey}
                      onCopyText={handleCopyText}
                    />
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

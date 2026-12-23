"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Eye,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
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
import { DbSetupBanner } from "@/components/ui/db-setup-banner";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import type { EpisodeDto, TranscriptDto } from "@/lib/db/models";
import type { TranscriptSourceFormat } from "@/lib/validation";

interface TranscriptsViewProps {
  mongoConfigured: boolean;
}

export function TranscriptsView({ mongoConfigured }: TranscriptsViewProps) {
  const [transcripts, setTranscripts] = useState<TranscriptDto[]>([]);
  const [episodes, setEpisodes] = useState<EpisodeDto[]>([]);
  const [loading, setLoading] = useState(mongoConfigured);
  const [dbUnavailable, setDbUnavailable] = useState(!mongoConfigured);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [mode, setMode] = useState<"paste" | "upload">("paste");
  const [selectedEpisodeId, setSelectedEpisodeId] = useState("");
  const [sourceFormat, setSourceFormat] =
    useState<TranscriptSourceFormat>("txt");
  const [rawText, setRawText] = useState("");
  const [language, setLanguage] = useState("en");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [viewing, setViewing] = useState<TranscriptDto | null>(null);
  const [editing, setEditing] = useState<TranscriptDto | null>(null);
  const [editRawText, setEditRawText] = useState("");
  const [editFormat, setEditFormat] = useState<TranscriptSourceFormat>("txt");
  const [indexingId, setIndexingId] = useState<string | null>(null);

  const handleIndexTranscript = async (tr: TranscriptDto, force = false) => {
    setIndexingId(tr.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/transcripts/${tr.id}/index`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Failed to index transcript.");
        await loadLibrary();
        return;
      }
      const result = json?.data;
      setFeedback(
        result?.status === "skipped"
          ? `Transcript already indexed (${result.chunkCount} chunks, no changes detected).`
          : `Indexed ${result.chunkCount} chunks (${result.embeddedChunks} newly embedded, ${result.reusedChunks} reused).`
      );
      await loadLibrary();
    } catch {
      setError("Network error while indexing transcript.");
    } finally {
      setIndexingId(null);
    }
  };

  const loadLibrary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [trRes, epRes] = await Promise.all([
        fetch("/api/transcripts", { cache: "no-store" }),
        fetch("/api/episodes", { cache: "no-store" }),
      ]);
      const trJson = await trRes.json().catch(() => null);
      const epJson = await epRes.json().catch(() => null);

      if (!trRes.ok) {
        if (trJson?.error?.code === "DATABASE_NOT_CONFIGURED") {
          setDbUnavailable(true);
        }
        setError(trJson?.error?.message ?? "Failed to load transcripts.");
        return;
      }

      setDbUnavailable(false);
      setTranscripts(Array.isArray(trJson?.data) ? trJson.data : []);
      const eps = Array.isArray(epJson?.data) ? (epJson.data as EpisodeDto[]) : [];
      setEpisodes(eps);
      if (eps.length > 0 && !selectedEpisodeId) {
        setSelectedEpisodeId(eps[0].id);
      }
    } catch {
      setError("Network error while loading transcript library.");
    } finally {
      setLoading(false);
    }
  }, [selectedEpisodeId]);

  useEffect(() => {
    if (!mongoConfigured) return;
    let cancelled = false;
    Promise.all([
      fetch("/api/transcripts", { cache: "no-store" }),
      fetch("/api/episodes", { cache: "no-store" }),
    ])
      .then(async ([trRes, epRes]) => {
        const trJson = await trRes.json().catch(() => null);
        const epJson = await epRes.json().catch(() => null);
        if (cancelled) return;
        if (!trRes.ok) {
          if (trJson?.error?.code === "DATABASE_NOT_CONFIGURED") {
            setDbUnavailable(true);
          }
          setError(trJson?.error?.message ?? "Failed to load transcripts.");
          return;
        }
        setDbUnavailable(false);
        setTranscripts(Array.isArray(trJson?.data) ? trJson.data : []);
        const eps = Array.isArray(epJson?.data)
          ? (epJson.data as EpisodeDto[])
          : [];
        setEpisodes(eps);
        if (eps.length > 0) {
          setSelectedEpisodeId((prev) => prev || eps[0].id);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError("Network error while loading transcript library.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mongoConfigured]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEpisodeId) {
      setError("Select an episode before saving a transcript.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      let res: Response;
      if (mode === "upload") {
        if (!uploadFile) {
          setError("Please select a .txt, .srt, .vtt, or .json file.");
          setSubmitting(false);
          return;
        }
        const formData = new FormData();
        formData.append("episodeId", selectedEpisodeId);
        formData.append("language", language.trim() || "en");
        formData.append("file", uploadFile);
        res = await fetch("/api/transcripts", { method: "POST", body: formData });
      } else {
        res = await fetch("/api/transcripts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            episodeId: selectedEpisodeId,
            sourceFormat,
            rawText,
            language: language.trim() || "en",
          }),
        });
      }

      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Failed to save transcript.");
        return;
      }

      setFormOpen(false);
      setRawText("");
      setUploadFile(null);
      setFeedback("Transcript saved to MongoDB Atlas.");
      await loadLibrary();
    } catch {
      setError("Network error while saving transcript.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/transcripts/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawText: editRawText,
          sourceFormat: editFormat,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Failed to update transcript.");
        return;
      }
      setEditing(null);
      setFeedback("Transcript updated.");
      await loadLibrary();
    } catch {
      setError("Network error while updating transcript.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (tr: TranscriptDto) => {
    if (
      !window.confirm(
        `Delete transcript for "${tr.episodeTitle ?? "this episode"}"?`
      )
    ) {
      return;
    }
    const res = await fetch(`/api/transcripts/${tr.id}`, { method: "DELETE" });
    if (!res.ok) {
      const json = await res.json().catch(() => null);
      setError(json?.error?.message ?? "Failed to delete transcript.");
      return;
    }
    if (viewing?.id === tr.id) setViewing(null);
    setTranscripts((prev) => prev.filter((item) => item.id !== tr.id));
    setFeedback("Transcript deleted.");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transcript Library"
        badge={
          <Badge variant={dbUnavailable ? "warning" : "success"}>
            {dbUnavailable ? "Database Not Set" : `${transcripts.length} stored`}
          </Badge>
        }
        description="Paste or upload .txt, .srt, .vtt, and .json podcast transcripts (max 2 MB). Original timestamps and wording are preserved."
        actions={
          <Button
            type="button"
            variant="primary"
            disabled={dbUnavailable || episodes.length === 0}
            onClick={() => {
              setFormOpen(true);
              setError(null);
              setFeedback(null);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Transcript
          </Button>
        }
      />

      {dbUnavailable ? <DbSetupBanner /> : null}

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

      {formOpen ? (
        <Card className="border-accent-border">
          <CardHeader className="flex-row items-center justify-between border-b border-border pb-3">
            <div>
              <CardTitle className="text-base">Add Transcript</CardTitle>
              <CardDescription>
                One active transcript per episode; saving replaces any existing
                transcript for the selected episode.
              </CardDescription>
            </div>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg p-1.5 text-foreground-muted hover:bg-surface-muted"
              aria-label="Close form"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </CardHeader>
          <CardContent className="space-y-4 pt-5">
            <div className="flex gap-2">
              <Button
                type="button"
                variant={mode === "paste" ? "primary" : "outline"}
                size="sm"
                onClick={() => setMode("paste")}
              >
                Paste Transcript
              </Button>
              <Button
                type="button"
                variant={mode === "upload" ? "primary" : "outline"}
                size="sm"
                onClick={() => setMode("upload")}
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Upload File
              </Button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-foreground">
                    Episode *
                  </label>
                  <select
                    required
                    value={selectedEpisodeId}
                    onChange={(e) => setSelectedEpisodeId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm"
                  >
                    {episodes.map((ep) => (
                      <option key={ep.id} value={ep.id}>
                        {ep.podcastTitle ? `${ep.podcastTitle} — ` : ""}
                        {ep.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-foreground">
                    Language
                  </label>
                  <input
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm"
                  />
                </div>
              </div>

              {mode === "upload" ? (
                <div className="rounded-lg border border-dashed border-border-strong bg-surface-muted/40 p-5 text-center">
                  <input
                    id="transcript-file-upload"
                    type="file"
                    accept=".txt,.srt,.vtt,.json"
                    onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                    className="mx-auto block text-xs text-foreground-muted file:mr-3 file:rounded-md file:border file:border-border file:bg-surface file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-foreground"
                  />
                  <p className="mt-2 text-xs text-foreground-subtle">
                    Allowed: .txt, .srt, .vtt, .json • Max size: 2 MB
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-foreground">
                      Format
                    </label>
                    <select
                      value={sourceFormat}
                      onChange={(e) =>
                        setSourceFormat(
                          e.target.value as TranscriptSourceFormat
                        )
                      }
                      className="h-9 rounded-lg border border-border bg-surface px-3 text-sm"
                    >
                      <option value="txt">.txt (Plain text)</option>
                      <option value="srt">.srt (SubRip)</option>
                      <option value="vtt">.vtt (WebVTT)</option>
                      <option value="json">.json (Structured JSON)</option>
                    </select>
                  </div>
                  <textarea
                    required
                    rows={8}
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    placeholder="Paste transcript text here (timestamps preserved verbatim)..."
                    className="w-full rounded-lg border border-border bg-surface px-3 py-2.5 font-mono text-xs leading-relaxed text-foreground"
                  />
                </div>
              )}

              <div className="flex gap-2">
                <Button type="submit" variant="primary" disabled={submitting}>
                  {submitting ? (
                    <>
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                      Saving...
                    </>
                  ) : (
                    "Save Transcript"
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setFormOpen(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {editing ? (
        <Card className="border-accent-border">
          <CardHeader className="flex-row items-center justify-between border-b border-border pb-3">
            <CardTitle className="text-base">
              Edit Transcript — {editing.episodeTitle ?? "Episode"}
            </CardTitle>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-lg p-1.5 text-foreground-muted hover:bg-surface-muted"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </CardHeader>
          <CardContent className="pt-4">
            <form onSubmit={handleEditSave} className="space-y-3">
              <select
                value={editFormat}
                onChange={(e) =>
                  setEditFormat(e.target.value as TranscriptSourceFormat)
                }
                className="h-8 rounded-lg border border-border bg-surface px-2.5 text-xs"
              >
                <option value="txt">.txt</option>
                <option value="srt">.srt</option>
                <option value="vtt">.vtt</option>
                <option value="json">.json</option>
              </select>
              <textarea
                rows={10}
                value={editRawText}
                onChange={(e) => setEditRawText(e.target.value)}
                className="w-full rounded-lg border border-border bg-surface px-3 py-2.5 font-mono text-xs leading-relaxed"
              />
              <div className="flex gap-2">
                <Button type="submit" variant="primary" disabled={submitting}>
                  Save Changes
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditing(null)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {viewing ? (
        <Card>
          <CardHeader className="flex-row items-center justify-between border-b border-border pb-3">
            <div>
              <CardTitle className="text-base">
                {viewing.episodeTitle ?? "Transcript"}
              </CardTitle>
              <CardDescription>
                {viewing.podcastTitle ? `${viewing.podcastTitle} • ` : ""}.
                {viewing.sourceFormat} •{" "}
                {viewing.wordCount.toLocaleString("en-US")} words
              </CardDescription>
            </div>
            <button
              type="button"
              onClick={() => setViewing(null)}
              className="rounded-lg p-1.5 text-foreground-muted hover:bg-surface-muted"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </CardHeader>
          <CardContent className="pt-4">
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-surface-muted/50 p-4 font-mono text-xs leading-relaxed text-foreground">
              {viewing.rawText}
            </pre>
          </CardContent>
        </Card>
      ) : null}

      {loading ? (
        <Card className="flex items-center justify-center gap-2 py-12 text-sm text-foreground-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading transcripts...
        </Card>
      ) : transcripts.length === 0 ? (
        <EmptyState
          icon={FileText}
          statusLabel={dbUnavailable ? "Database required" : "Library empty"}
          title={
            dbUnavailable
              ? "Configure MongoDB Atlas to store transcripts"
              : episodes.length === 0
                ? "Create a podcast & episode first"
                : "No transcripts stored yet"
          }
          description={
            dbUnavailable
              ? "Add MONGODB_URI to .env.local and restart the server to persist transcripts."
              : episodes.length === 0
                ? "Transcripts belong to episodes. Head to My Podcasts to add your first show and episode."
                : "Paste or upload your first transcript to preserve timestamps and power Gemini generation."
          }
          action={
            !dbUnavailable && episodes.length === 0 ? (
              <ButtonLink href="/podcasts" variant="primary">
                Go to My Podcasts
              </ButtonLink>
            ) : !dbUnavailable ? (
              <Button
                type="button"
                variant="primary"
                onClick={() => setFormOpen(true)}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add First Transcript
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {transcripts.map((tr) => (
            <Card key={tr.id}>
              <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/episodes/${tr.episodeId}`}
                      className="text-sm font-semibold text-foreground hover:text-accent"
                    >
                      {tr.episodeTitle ?? "Episode"}
                    </Link>
                    <Badge variant="outline">.{tr.sourceFormat}</Badge>
                    {tr.hasTimestamps ? (
                      <Badge variant="success">Timestamps</Badge>
                    ) : null}
                    {tr.speakerLabelsIncluded ? (
                      <Badge variant="neutral">Speakers</Badge>
                    ) : null}
                    <Badge
                      variant={
                        tr.indexingStatus === "indexed"
                          ? "success"
                          : tr.indexingStatus === "failed"
                            ? "danger"
                            : "warning"
                      }
                    >
                      {tr.indexingStatus === "indexed"
                        ? `Indexed (${tr.chunkCount})`
                        : tr.indexingStatus === "failed"
                          ? "Index failed"
                          : "Not indexed"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-foreground-subtle">
                    {tr.podcastTitle ? `${tr.podcastTitle} • ` : ""}
                    {tr.wordCount.toLocaleString("en-US")} words
                    {tr.originalFilename ? ` • ${tr.originalFilename}` : ""} •
                    Updated {new Date(tr.updatedAt).toLocaleDateString()}
                  </p>
                  {tr.indexingError ? (
                    <p className="mt-1 text-xs text-danger">
                      Last index error: {tr.indexingError}
                    </p>
                  ) : null}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    variant={tr.indexingStatus === "indexed" ? "outline" : "primary"}
                    size="sm"
                    disabled={indexingId === tr.id}
                    onClick={() =>
                      handleIndexTranscript(
                        tr,
                        tr.indexingStatus === "indexed"
                      )
                    }
                  >
                    {indexingId === tr.id ? (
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
                        {tr.indexingStatus === "indexed" ? "Re-index" : "Index"}
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setViewing(tr)}
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    View
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditing(tr);
                      setEditRawText(tr.rawText);
                      setEditFormat(tr.sourceFormat);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDelete(tr)}
                    className="text-danger hover:bg-danger-muted hover:text-danger"
                    aria-label="Delete transcript"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

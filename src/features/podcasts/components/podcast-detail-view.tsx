"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileText,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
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
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import type { EpisodeDto, PodcastDto } from "@/lib/db/models";
import type { EpisodeStatus } from "@/lib/validation";

interface PodcastDetailViewProps {
  podcastId: string;
}

const STATUS_BADGE_VARIANT: Record<
  EpisodeStatus,
  "neutral" | "accent" | "success" | "warning"
> = {
  draft: "neutral",
  transcribed: "accent",
  indexed: "warning",
  published: "success",
};

export function PodcastDetailView({ podcastId }: PodcastDetailViewProps) {
  const router = useRouter();
  const [podcast, setPodcast] = useState<PodcastDto | null>(null);
  const [episodes, setEpisodes] = useState<EpisodeDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [episodeNumber, setEpisodeNumber] = useState("");
  const [seasonNumber, setSeasonNumber] = useState("");
  const [description, setDescription] = useState("");
  const [durationSeconds, setDurationSeconds] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingEpisodeId, setDeletingEpisodeId] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/podcasts/${podcastId}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Failed to load podcast.");
        return;
      }
      setPodcast(json?.data?.podcast ?? null);
      setEpisodes(Array.isArray(json?.data?.episodes) ? json.data.episodes : []);
    } catch {
      setError("Network error while loading podcast details.");
    } finally {
      setLoading(false);
    }
  }, [podcastId]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/podcasts/${podcastId}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok) {
          setError(json?.error?.message ?? "Failed to load podcast.");
          return;
        }
        setPodcast(json?.data?.podcast ?? null);
        setEpisodes(Array.isArray(json?.data?.episodes) ? json.data.episodes : []);
      })
      .catch(() => {
        if (!cancelled) setError("Network error while loading podcast details.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [podcastId]);

  const handleCreateEpisode = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/episodes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          podcastId,
          title: title.trim(),
          ...(episodeNumber ? { episodeNumber: Number(episodeNumber) } : {}),
          ...(seasonNumber ? { seasonNumber: Number(seasonNumber) } : {}),
          ...(description.trim() ? { description: description.trim() } : {}),
          ...(durationSeconds
            ? { durationSeconds: Number(durationSeconds) }
            : {}),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const issues = Array.isArray(json?.error?.issues)
          ? ` (${json.error.issues.join("; ")})`
          : "";
        setError(
          `${json?.error?.message ?? "Failed to create episode."}${issues}`
        );
        return;
      }
      setCreateOpen(false);
      setTitle("");
      setEpisodeNumber("");
      setSeasonNumber("");
      setDescription("");
      setDurationSeconds("");
      setFeedback("Episode created.");
      await fetchData();
    } catch {
      setError("Network error while creating episode.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteEpisode = async (ep: EpisodeDto) => {
    if (
      !window.confirm(
        `Delete episode "${ep.title}" and its transcript / saved content?`
      )
    ) {
      return;
    }
    setDeletingEpisodeId(ep.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/episodes/${ep.id}`, { method: "DELETE" });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Failed to delete episode.");
        return;
      }
      setEpisodes((prev) => prev.filter((item) => item.id !== ep.id));
      setFeedback(`Deleted "${ep.title}".`);
    } catch {
      setError("Network error while deleting episode.");
    } finally {
      setDeletingEpisodeId(null);
    }
  };

  const handleDeletePodcast = async () => {
    if (
      !podcast ||
      !window.confirm(
        `Delete "${podcast.title}" and all ${episodes.length} associated episode(s)?`
      )
    ) {
      return;
    }
    const res = await fetch(`/api/podcasts/${podcast.id}`, {
      method: "DELETE",
    });
    if (res.ok) {
      router.push("/podcasts");
    } else {
      const json = await res.json().catch(() => null);
      setError(json?.error?.message ?? "Failed to delete podcast.");
    }
  };

  if (loading) {
    return (
      <Card className="flex items-center justify-center gap-2 py-16 text-sm text-foreground-muted">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Loading podcast...
      </Card>
    );
  }

  if (!podcast) {
    return (
      <div className="space-y-4">
        <ButtonLink href="/podcasts" variant="outline" size="sm">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to My Podcasts
        </ButtonLink>
        <EmptyState
          icon={AlertCircle}
          title="Podcast unavailable"
          description={error ?? "This podcast could not be found."}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ButtonLink href="/podcasts" variant="ghost" size="sm">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        My Podcasts
      </ButtonLink>

      <PageHeader
        title={podcast.title}
        badge={
          <Badge variant="accent">
            {episodes.length} {episodes.length === 1 ? "episode" : "episodes"}
          </Badge>
        }
        description={
          podcast.description ??
          `Hosted by ${podcast.hostName} • ${podcast.language.toUpperCase()}`
        }
        actions={
          <>
            <Button
              type="button"
              variant="primary"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Episode
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleDeletePodcast}
              className="text-danger hover:bg-danger-muted hover:text-danger"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete Show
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

      {createOpen ? (
        <Card className="border-accent-border">
          <CardHeader className="flex-row items-center justify-between border-b border-border pb-3">
            <div>
              <CardTitle className="text-base">New Episode</CardTitle>
              <CardDescription>
                Add an episode to {podcast.title}.
              </CardDescription>
            </div>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg p-1.5 text-foreground-muted hover:bg-surface-muted"
              aria-label="Close form"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </CardHeader>
          <CardContent className="pt-5">
            <form
              onSubmit={handleCreateEpisode}
              className="grid gap-4 sm:grid-cols-2"
            >
              <div className="sm:col-span-2">
                <label
                  htmlFor="ep-title"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Episode title *
                </label>
                <input
                  id="ep-title"
                  required
                  minLength={2}
                  maxLength={180}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="EP 12: Building Reliable Content Workflows"
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                />
              </div>

              <div>
                <label
                  htmlFor="ep-season"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Season #
                </label>
                <input
                  id="ep-season"
                  type="number"
                  min={1}
                  value={seasonNumber}
                  onChange={(e) => setSeasonNumber(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                />
              </div>

              <div>
                <label
                  htmlFor="ep-number"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Episode #
                </label>
                <input
                  id="ep-number"
                  type="number"
                  min={1}
                  value={episodeNumber}
                  onChange={(e) => setEpisodeNumber(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                />
              </div>

              <div>
                <label
                  htmlFor="ep-duration"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Duration (seconds)
                </label>
                <input
                  id="ep-duration"
                  type="number"
                  min={1}
                  max={86400}
                  value={durationSeconds}
                  onChange={(e) => setDurationSeconds(e.target.value)}
                  placeholder="2400"
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="ep-desc"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Description
                </label>
                <textarea
                  id="ep-desc"
                  rows={2}
                  maxLength={2000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                />
              </div>

              <div className="flex items-center gap-2 sm:col-span-2">
                <Button type="submit" variant="primary" disabled={submitting}>
                  {submitting ? (
                    <>
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                      Creating...
                    </>
                  ) : (
                    "Create Episode"
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateOpen(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {episodes.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No episodes added yet"
          description="Add your first episode to attach a transcript and save generated Gemini content."
          action={
            <Button
              type="button"
              variant="primary"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add First Episode
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {episodes.map((ep) => (
            <Card key={ep.id}>
              <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/episodes/${ep.id}`}
                      className="text-sm font-semibold text-foreground hover:text-accent"
                    >
                      {ep.seasonNumber ? `S${ep.seasonNumber} ` : ""}
                      {ep.episodeNumber ? `E${ep.episodeNumber} — ` : ""}
                      {ep.title}
                    </Link>
                    <Badge variant={STATUS_BADGE_VARIANT[ep.status]}>
                      {ep.status}
                    </Badge>
                    {ep.hasTranscript ? (
                      <Badge variant="outline">Transcript</Badge>
                    ) : null}
                    {ep.generatedAssetCount > 0 ? (
                      <Badge variant="outline">
                        {ep.generatedAssetCount} saved{" "}
                        {ep.generatedAssetCount === 1 ? "asset" : "assets"}
                      </Badge>
                    ) : null}
                  </div>
                  {ep.description ? (
                    <p className="mt-1 line-clamp-1 text-xs text-foreground-muted">
                      {ep.description}
                    </p>
                  ) : null}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <ButtonLink
                    href={`/generate?episodeId=${ep.id}`}
                    variant="outline"
                    size="sm"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    Generate
                  </ButtonLink>
                  <ButtonLink
                    href={`/episodes/${ep.id}`}
                    variant="secondary"
                    size="sm"
                  >
                    Details
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </ButtonLink>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={deletingEpisodeId === ep.id}
                    onClick={() => handleDeleteEpisode(ep)}
                    className="text-danger hover:bg-danger-muted hover:text-danger"
                    aria-label={`Delete ${ep.title}`}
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

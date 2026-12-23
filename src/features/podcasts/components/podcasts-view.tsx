"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Mic,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import type { PodcastDto } from "@/lib/db/models";

interface PodcastsViewProps {
  mongoConfigured: boolean;
}

interface PodcastFormState {
  title: string;
  hostName: string;
  description: string;
  category: string;
  language: string;
  rssFeedUrl: string;
  tags: string;
}

const EMPTY_FORM: PodcastFormState = {
  title: "",
  hostName: "",
  description: "",
  category: "",
  language: "en",
  rssFeedUrl: "",
  tags: "",
};

function parseTagsInput(raw: string): string[] {
  return raw
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 20);
}

export function PodcastsView({ mongoConfigured }: PodcastsViewProps) {
  const [podcasts, setPodcasts] = useState<PodcastDto[]>([]);
  const [loading, setLoading] = useState(mongoConfigured);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [dbUnavailable, setDbUnavailable] = useState(!mongoConfigured);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<PodcastFormState>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchPodcasts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/podcasts", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        if (json?.error?.code === "DATABASE_NOT_CONFIGURED") {
          setDbUnavailable(true);
        }
        setError(json?.error?.message ?? "Failed to load podcasts.");
        return;
      }
      setDbUnavailable(false);
      setPodcasts(Array.isArray(json?.data) ? json.data : []);
    } catch {
      setError("Network error while loading podcasts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!mongoConfigured) return;
    let cancelled = false;
    fetch("/api/podcasts", { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok) {
          if (json?.error?.code === "DATABASE_NOT_CONFIGURED") {
            setDbUnavailable(true);
          }
          setError(json?.error?.message ?? "Failed to load podcasts.");
          return;
        }
        setDbUnavailable(false);
        setPodcasts(Array.isArray(json?.data) ? json.data : []);
      })
      .catch(() => {
        if (!cancelled) setError("Network error while loading podcasts.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mongoConfigured]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormOpen(true);
    setFeedback(null);
    setError(null);
  };

  const openEdit = (podcast: PodcastDto) => {
    setEditingId(podcast.id);
    setForm({
      title: podcast.title,
      hostName: podcast.hostName,
      description: podcast.description ?? "",
      category: podcast.category ?? "",
      language: podcast.language,
      rssFeedUrl: podcast.rssFeedUrl ?? "",
      tags: podcast.tags.join(", "),
    });
    setFormOpen(true);
    setFeedback(null);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setFeedback(null);

    const payload = {
      title: form.title.trim(),
      hostName: form.hostName.trim(),
      language: form.language.trim() || "en",
      tags: parseTagsInput(form.tags),
      ...(editingId
        ? {
            description: form.description.trim() || null,
            category: form.category.trim() || null,
            rssFeedUrl: form.rssFeedUrl.trim() || null,
          }
        : {
            ...(form.description.trim()
              ? { description: form.description.trim() }
              : {}),
            ...(form.category.trim()
              ? { category: form.category.trim() }
              : {}),
            ...(form.rssFeedUrl.trim()
              ? { rssFeedUrl: form.rssFeedUrl.trim() }
              : {}),
          }),
    };

    try {
      const url = editingId ? `/api/podcasts/${editingId}` : "/api/podcasts";
      const method = editingId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const issues = Array.isArray(json?.error?.issues)
          ? ` (${json.error.issues.join("; ")})`
          : "";
        setError(
          `${json?.error?.message ?? "Could not save podcast."}${issues}`
        );
        return;
      }

      setFormOpen(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      setFeedback(
        editingId
          ? "Podcast updated in MongoDB Atlas."
          : "Podcast created in MongoDB Atlas."
      );
      await fetchPodcasts();
    } catch {
      setError("Network error while saving podcast.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (podcast: PodcastDto) => {
    const confirmed = window.confirm(
      `Delete "${podcast.title}"? This will also delete its ${podcast.episodeCount} episode(s), transcripts, and saved generated content.`
    );
    if (!confirmed) return;

    setDeletingId(podcast.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/podcasts/${podcast.id}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Failed to delete podcast.");
        return;
      }
      setPodcasts((prev) => prev.filter((item) => item.id !== podcast.id));
      setFeedback(`Deleted "${podcast.title}" and associated records.`);
    } catch {
      setError("Network error while deleting podcast.");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Podcasts"
        badge={
          <Badge variant={dbUnavailable ? "warning" : "success"}>
            {dbUnavailable ? "Database Not Set" : "MongoDB Atlas Connected"}
          </Badge>
        }
        description="Create and manage podcast shows, inspect episode counts, and drill into each show's episodes, transcripts, and generated content."
        actions={
          <Button
            type="button"
            variant="primary"
            size="md"
            disabled={dbUnavailable}
            onClick={openCreate}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Podcast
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
              <CardTitle className="text-base">
                {editingId ? "Edit Podcast" : "Create Podcast"}
              </CardTitle>
              <CardDescription>
                All fields are validated with Zod before writing to MongoDB.
              </CardDescription>
            </div>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setEditingId(null);
              }}
              className="rounded-lg p-1.5 text-foreground-muted hover:bg-surface-muted hover:text-foreground"
              aria-label="Close form"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </CardHeader>
          <CardContent className="pt-5">
            <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="podcast-title"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Title *
                </label>
                <input
                  id="podcast-title"
                  required
                  minLength={2}
                  maxLength={140}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Signal & Craft"
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                />
              </div>

              <div>
                <label
                  htmlFor="podcast-host"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Host name *
                </label>
                <input
                  id="podcast-host"
                  required
                  minLength={2}
                  maxLength={100}
                  value={form.hostName}
                  onChange={(e) =>
                    setForm({ ...form, hostName: e.target.value })
                  }
                  placeholder="Maya Lin"
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="podcast-desc"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Description
                </label>
                <textarea
                  id="podcast-desc"
                  rows={2}
                  maxLength={1000}
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                  placeholder="Short description of the show and audience..."
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                />
              </div>

              <div>
                <label
                  htmlFor="podcast-category"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Category
                </label>
                <input
                  id="podcast-category"
                  maxLength={80}
                  value={form.category}
                  onChange={(e) =>
                    setForm({ ...form, category: e.target.value })
                  }
                  placeholder="Technology, Marketing, Design..."
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                />
              </div>

              <div>
                <label
                  htmlFor="podcast-lang"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Language
                </label>
                <input
                  id="podcast-lang"
                  required
                  minLength={2}
                  maxLength={16}
                  value={form.language}
                  onChange={(e) =>
                    setForm({ ...form, language: e.target.value })
                  }
                  placeholder="en"
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                />
              </div>

              <div>
                <label
                  htmlFor="podcast-rss"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  RSS feed URL
                </label>
                <input
                  id="podcast-rss"
                  type="url"
                  value={form.rssFeedUrl}
                  onChange={(e) =>
                    setForm({ ...form, rssFeedUrl: e.target.value })
                  }
                  placeholder="https://example.com/feed.xml"
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                />
              </div>

              <div>
                <label
                  htmlFor="podcast-tags"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Tags (comma-separated)
                </label>
                <input
                  id="podcast-tags"
                  value={form.tags}
                  onChange={(e) => setForm({ ...form, tags: e.target.value })}
                  placeholder="b2b, SaaS, interviews"
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                />
              </div>

              <div className="flex items-center gap-2 pt-2 sm:col-span-2">
                <Button type="submit" variant="primary" disabled={submitting}>
                  {submitting ? (
                    <>
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                      Saving...
                    </>
                  ) : editingId ? (
                    "Save Changes"
                  ) : (
                    "Create Podcast"
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setFormOpen(false);
                    setEditingId(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {loading ? (
        <Card className="flex items-center justify-center gap-2 py-12 text-sm text-foreground-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading podcasts...
        </Card>
      ) : podcasts.length === 0 ? (
        <EmptyState
          icon={Mic}
          statusLabel={dbUnavailable ? "Database required" : "0 podcasts"}
          title={
            dbUnavailable
              ? "Configure MongoDB Atlas to store podcasts"
              : "No podcasts created yet"
          }
          description={
            dbUnavailable
              ? "Once MONGODB_URI is configured in .env.local, you can create shows, add episodes, upload transcripts, and save generated Gemini assets."
              : "Create your first podcast show to organize episodes, transcripts, and AI-generated content."
          }
          action={
            !dbUnavailable ? (
              <Button type="button" variant="primary" onClick={openCreate}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create First Podcast
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {podcasts.map((podcast) => (
            <Card key={podcast.id} className="flex flex-col">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <CardTitle className="truncate text-base">
                      {podcast.title}
                    </CardTitle>
                    <p className="mt-0.5 text-xs text-foreground-subtle">
                      Host: {podcast.hostName}
                      {podcast.category ? ` • ${podcast.category}` : ""} •{" "}
                      {podcast.language.toUpperCase()}
                    </p>
                  </div>
                  <Badge variant="accent">
                    {podcast.episodeCount}{" "}
                    {podcast.episodeCount === 1 ? "episode" : "episodes"}
                  </Badge>
                </div>
                {podcast.description ? (
                  <CardDescription className="mt-2 line-clamp-2">
                    {podcast.description}
                  </CardDescription>
                ) : null}
              </CardHeader>
              <CardContent className="mt-auto space-y-3 pt-2">
                {podcast.tags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {podcast.tags.slice(0, 6).map((tag) => (
                      <Badge key={tag} variant="neutral">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                  <Link
                    href={`/podcasts/${podcast.id}`}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground hover:text-accent"
                  >
                    Manage Episodes
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => openEdit(podcast)}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={deletingId === podcast.id}
                      onClick={() => handleDelete(podcast)}
                      className="text-danger hover:bg-danger-muted hover:text-danger"
                    >
                      {deletingId === podcast.id ? (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Delete
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

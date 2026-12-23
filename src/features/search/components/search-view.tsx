"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Database,
  Loader2,
  Search,
  Sparkles,
  User,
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
import type { VectorSearchIndexStatus } from "@/lib/db/indexes";
import type { EpisodeDto, PodcastDto, SearchResultDto } from "@/lib/db/models";

interface SearchViewProps {
  mongoConfigured: boolean;
  geminiConfigured: boolean;
  embeddingModel: string;
  embeddingDimensions: number;
  vectorIndexName: string;
}

export function SearchView({
  mongoConfigured,
  geminiConfigured,
  embeddingModel,
  embeddingDimensions,
  vectorIndexName,
}: SearchViewProps) {
  const [query, setQuery] = useState("");
  const [podcastId, setPodcastId] = useState("");
  const [episodeId, setEpisodeId] = useState("");
  const [limit, setLimit] = useState(8);

  const [podcasts, setPodcasts] = useState<PodcastDto[]>([]);
  const [episodes, setEpisodes] = useState<EpisodeDto[]>([]);
  const [indexStatus, setIndexStatus] =
    useState<VectorSearchIndexStatus | null>(null);
  const [creatingIndex, setCreatingIndex] = useState(false);

  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [results, setResults] = useState<SearchResultDto[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mongoConfigured) return;
    let cancelled = false;
    Promise.all([
      fetch("/api/podcasts", { cache: "no-store" }),
      fetch("/api/episodes", { cache: "no-store" }),
      fetch("/api/transcripts/index-status", { cache: "no-store" }),
    ])
      .then(async ([podRes, epRes, idxRes]) => {
        if (cancelled) return;
        const [podJson, epJson, idxJson] = await Promise.all([
          podRes.json().catch(() => null),
          epRes.json().catch(() => null),
          idxRes.json().catch(() => null),
        ]);
        if (podRes.ok && Array.isArray(podJson?.data)) {
          setPodcasts(podJson.data);
        }
        if (epRes.ok && Array.isArray(epJson?.data)) {
          setEpisodes(epJson.data);
        }
        if (idxRes.ok && idxJson?.data) {
          setIndexStatus(idxJson.data);
        }
      })
      .catch(() => {
        // Ignore non-blocking filter preload error.
      });

    return () => {
      cancelled = true;
    };
  }, [mongoConfigured]);

  const filteredEpisodes = podcastId
    ? episodes.filter((ep) => ep.podcastId === podcastId)
    : episodes;

  const handleCreateIndex = async () => {
    setCreatingIndex(true);
    setError(null);
    try {
      const res = await fetch("/api/transcripts/index-status", {
        method: "POST",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(
          json?.error?.message ?? "Failed to create Atlas Vector Search index."
        );
        return;
      }
      setIndexStatus(json?.data?.status ?? null);
    } catch {
      setError("Network error while creating Atlas Vector Search index.");
    } finally {
      setCreatingIndex(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setError("Enter at least 2 characters to search.");
      return;
    }

    setSearching(true);
    setError(null);
    setHasSearched(true);
    try {
      const res = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: trimmed,
          ...(podcastId ? { podcastId } : {}),
          ...(episodeId ? { episodeId } : {}),
          limit,
          minScore: 0.45,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Semantic search failed.");
        setResults([]);
        return;
      }
      setResults(
        Array.isArray(json?.data?.results) ? json.data.results : []
      );
    } catch {
      setError("Network error while running semantic search.");
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Semantic Search"
        badge={
          <Badge variant={indexStatus?.queryable ? "success" : "warning"}>
            {indexStatus?.queryable
              ? `Vector Index Ready`
              : indexStatus?.exists
                ? `Index: ${indexStatus.status}`
                : "Vector Index Setup"}
          </Badge>
        }
        description={`Search across indexed podcast transcripts by meaning using ${embeddingModel} (${embeddingDimensions} dims) and MongoDB Atlas Vector Search (${vectorIndexName}).`}
        actions={
          <ButtonLink href="/transcripts" variant="outline" size="md">
            Manage Transcripts
          </ButtonLink>
        }
      />

      {!mongoConfigured ? <DbSetupBanner /> : null}

      {mongoConfigured && indexStatus && !indexStatus.exists ? (
        <Card className="border-warning-border bg-warning-muted/50">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs leading-relaxed">
              <p className="font-semibold text-foreground">
                Atlas Vector Search index &ldquo;{vectorIndexName}&rdquo; is not
                created yet
              </p>
              <p className="mt-0.5 text-foreground-muted">
                Create the cosine similarity index ({embeddingDimensions} dims)
                on <code className="font-mono">transcript_chunks</code> before
                querying.
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={creatingIndex}
              onClick={handleCreateIndex}
            >
              {creatingIndex ? (
                <>
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  Creating...
                </>
              ) : (
                <>
                  <Database className="h-3.5 w-3.5" aria-hidden="true" />
                  Create Index
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {/* Search Form */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Ask a Question or Search Concepts</CardTitle>
          <CardDescription>
            Natural-language queries match related ideas even when exact words
            differ.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSearch} className="space-y-4">
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-foreground-subtle"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g., How do small teams repurpose episodes after the rough cut?"
                  className="h-10 w-full rounded-lg border border-border bg-surface pr-3 pl-9 text-sm text-foreground placeholder:text-foreground-subtle"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={
                  searching ||
                  !mongoConfigured ||
                  !geminiConfigured ||
                  query.trim().length < 2
                }
              >
                {searching ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    Searching...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    Search
                  </>
                )}
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="search-podcast-filter"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Filter by podcast
                </label>
                <select
                  id="search-podcast-filter"
                  value={podcastId}
                  onChange={(e) => {
                    setPodcastId(e.target.value);
                    setEpisodeId("");
                  }}
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-xs text-foreground"
                >
                  <option value="">All podcasts</option>
                  {podcasts.map((pod) => (
                    <option key={pod.id} value={pod.id}>
                      {pod.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="search-episode-filter"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Filter by episode
                </label>
                <select
                  id="search-episode-filter"
                  value={episodeId}
                  onChange={(e) => setEpisodeId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-xs text-foreground"
                >
                  <option value="">All episodes</option>
                  {filteredEpisodes.map((ep) => (
                    <option key={ep.id} value={ep.id}>
                      {ep.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="search-limit"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Max results
                </label>
                <select
                  id="search-limit"
                  value={limit}
                  onChange={(e) => setLimit(Number(e.target.value))}
                  className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-xs text-foreground"
                >
                  <option value={5}>Top 5</option>
                  <option value={8}>Top 8</option>
                  <option value={12}>Top 12</option>
                  <option value={20}>Top 20</option>
                </select>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      {error ? (
        <div className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-muted px-4 py-3 text-xs text-danger">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {searching ? (
        <Card className="flex items-center justify-center gap-2 py-12 text-sm text-foreground-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Generating query embedding &amp; searching Atlas Vector Search...
        </Card>
      ) : !hasSearched ? (
        <EmptyState
          icon={Search}
          statusLabel="Atlas Vector Search"
          title="Search your podcast knowledge base"
          description="Index one or more transcripts from Transcript Library or an episode detail page, then enter a natural-language question above."
        />
      ) : results.length === 0 ? (
        <EmptyState
          icon={Search}
          statusLabel="0 matches"
          title="No matching transcript excerpts found"
          description="Try broadening your query, removing podcast/episode filters, or ensuring transcripts have been indexed for search."
          action={
            <ButtonLink href="/transcripts" variant="outline">
              Check Indexed Transcripts
            </ButtonLink>
          }
        />
      ) : (
        <div className="space-y-3">
          <p className="text-xs font-medium text-foreground-muted">
            Showing {results.length} relevant{" "}
            {results.length === 1 ? "excerpt" : "excerpts"} ranked by cosine
            similarity
          </p>
          {results.map((hit) => (
            <Card key={hit.chunkId}>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 pb-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/episodes/${hit.episodeId}`}
                      className="text-sm font-semibold text-foreground hover:text-accent"
                    >
                      {hit.episodeTitle ?? "Episode"}
                    </Link>
                    <Badge variant="success">
                      {Math.round(hit.score * 100)}% match
                    </Badge>
                    <Badge variant="outline">Chunk #{hit.chunkIndex + 1}</Badge>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-foreground-subtle">
                    {hit.podcastTitle ? <span>{hit.podcastTitle}</span> : null}
                    {hit.startTimestamp ? (
                      <span className="inline-flex items-center gap-1 font-mono text-accent">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {hit.startTimestamp}
                        {hit.endTimestamp ? ` – ${hit.endTimestamp}` : ""}
                      </span>
                    ) : null}
                    {hit.speaker ? (
                      <span className="inline-flex items-center gap-1">
                        <User className="h-3 w-3" aria-hidden="true" />
                        {hit.speaker}
                      </span>
                    ) : null}
                  </div>
                </div>
                <ButtonLink
                  href={`/episodes/${hit.episodeId}`}
                  variant="outline"
                  size="sm"
                >
                  Open Episode
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </ButtonLink>
              </CardHeader>
              <CardContent>
                <p className="rounded-lg border border-border bg-surface-muted/40 p-3.5 text-sm leading-relaxed text-foreground">
                  {hit.text}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

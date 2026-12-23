import type { Metadata } from "next";
import { Suspense } from "react";

import { ProtectedPageGate } from "@/components/layout/protected-page-gate";
import { EpisodeDetailView } from "@/features/podcasts/components/episode-detail-view";

export const metadata: Metadata = {
  title: "Episode Details",
};

interface PageProps {
  params: Promise<{ id: string }>;
}

async function EpisodeDetailLoader({ params }: PageProps) {
  const { id } = await params;
  return (
    <ProtectedPageGate nextPath={`/episodes/${id}`}>
      <EpisodeDetailView episodeId={id} />
    </ProtectedPageGate>
  );
}

export default function EpisodeDetailPage({ params }: PageProps) {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-border bg-surface p-12 text-center text-sm text-foreground-muted">
          Loading episode...
        </div>
      }
    >
      <EpisodeDetailLoader params={params} />
    </Suspense>
  );
}

import type { Metadata } from "next";
import { Suspense } from "react";

import { EpisodeDetailView } from "@/features/podcasts/components/episode-detail-view";

export const metadata: Metadata = {
  title: "Episode Details",
};

interface PageProps {
  params: Promise<{ id: string }>;
}

async function EpisodeDetailLoader({ params }: PageProps) {
  const { id } = await params;
  return <EpisodeDetailView episodeId={id} />;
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

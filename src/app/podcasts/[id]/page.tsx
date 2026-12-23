import type { Metadata } from "next";
import { Suspense } from "react";

import { ProtectedPageGate } from "@/components/layout/protected-page-gate";
import { PodcastDetailView } from "@/features/podcasts/components/podcast-detail-view";

export const metadata: Metadata = {
  title: "Podcast Details",
};

interface PageProps {
  params: Promise<{ id: string }>;
}

async function PodcastDetailLoader({ params }: PageProps) {
  const { id } = await params;
  return (
    <ProtectedPageGate nextPath={`/podcasts/${id}`}>
      <PodcastDetailView podcastId={id} />
    </ProtectedPageGate>
  );
}

export default function PodcastDetailPage({ params }: PageProps) {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-border bg-surface p-12 text-center text-sm text-foreground-muted">
          Loading podcast...
        </div>
      }
    >
      <PodcastDetailLoader params={params} />
    </Suspense>
  );
}

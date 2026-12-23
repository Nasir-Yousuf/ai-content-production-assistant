import type { Metadata } from "next";
import { Suspense } from "react";

import { PodcastDetailView } from "@/features/podcasts/components/podcast-detail-view";

export const metadata: Metadata = {
  title: "Podcast Details",
};

interface PageProps {
  params: Promise<{ id: string }>;
}

async function PodcastDetailLoader({ params }: PageProps) {
  const { id } = await params;
  return <PodcastDetailView podcastId={id} />;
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

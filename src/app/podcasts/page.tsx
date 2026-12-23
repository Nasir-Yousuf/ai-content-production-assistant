import type { Metadata } from "next";

import { ProtectedPageGate } from "@/components/layout/protected-page-gate";
import { PodcastsView } from "@/features/podcasts/components/podcasts-view";
import { isMongoConfigured } from "@/lib/db/mongodb";

export const metadata: Metadata = {
  title: "My Podcasts",
};

export default function PodcastsPage() {
  return (
    <ProtectedPageGate nextPath="/podcasts">
      <PodcastsView mongoConfigured={isMongoConfigured()} />
    </ProtectedPageGate>
  );
}

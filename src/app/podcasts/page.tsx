import type { Metadata } from "next";

import { PodcastsView } from "@/features/podcasts/components/podcasts-view";
import { isMongoConfigured } from "@/lib/db/mongodb";

export const metadata: Metadata = {
  title: "My Podcasts",
};

export default function PodcastsPage() {
  return <PodcastsView mongoConfigured={isMongoConfigured()} />;
}
